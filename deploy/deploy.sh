#!/usr/bin/env bash
set -euo pipefail

# ainfo.dev GCP Deployment Script (Cloud Run + Cloud Run Job + Cloud Scheduler + GCS)
# Defaults to --dry-run (prints every gcloud command without executing mutations).
# Pass --apply with CONFIRM_DEPLOY=yes to execute live GCP commands AFTER billing is linked.

MODE="dry-run"
MAP_DOMAIN="false"
USE_GITHUB_TOKEN_SECRET="${USE_GITHUB_TOKEN_SECRET:-false}"

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      MODE="dry-run"
      ;;
    --apply)
      MODE="apply"
      ;;
    --map-domain)
      MAP_DOMAIN="true"
      ;;
    --use-github-secret)
      USE_GITHUB_TOKEN_SECRET="true"
      ;;
    -h|--help)
      cat <<'EOF'
Usage: deploy/deploy.sh [--dry-run | --apply] [--map-domain] [--use-github-secret]

Options:
  --dry-run            Print all planned gcloud commands without executing (default).
  --apply              Execute live GCP commands (requires CONFIRM_DEPLOY=yes and PROJECT_ID).
  --map-domain         Also emit/run custom domain mapping for ainfo.dev.
  --use-github-secret  Inject GITHUB_TOKEN from Secret Manager into the pipeline Cloud Run Job.

Environment Variables:
  PROJECT_ID              GCP project ID (default: ainfo-dev-2027)
  REGION                  GCP region (default: us-west1)
  CATALOG_BUCKET          Public/catalog GCS bucket (default: ainfo-dev-catalog-2027)
  WAITLIST_BUCKET         Separate private waitlist GCS bucket (default: ainfo-dev-waitlist-2027)
  SERVICE_NAME            Cloud Run service name (default: ainfo-dev)
  JOB_NAME                Cloud Run Job name (default: ainfo-pipeline)
  SCHEDULER_NAME          Cloud Scheduler job name (default: ainfo-pipeline-schedule)
  SCHEDULER_CRON          Cron schedule UTC (default: "0 6 * * *"; fallback: SCHEDULE)
  MCP_PAGES               Max Official MCP Registry pages per run (default: 50)
  MAX_SKILLS_PER_REPO     Max skills extracted per repo (default: 100)
  GITHUB_CONCURRENCY      Max concurrent GitHub API requests (default: 3)
  USE_GITHUB_TOKEN_SECRET "true", "false", or "auto" (default: false)
  GITHUB_TOKEN_SECRET     Secret Manager secret name for GITHUB_TOKEN (default: ainfo-github-token)
  MAX_INSTANCES           Cloud Run max instances cost cap (default: 5)
  WAITLIST_ENABLED        "true" or "false" (default: false; fail-closed)
  CONTACT_EMAIL           Abuse/legal/dispute contact email (default: legal@ainfo.dev)
  POSTAL_ADDRESS          Optional CAN-SPAM postal address (required if WAITLIST_ENABLED=true)
  ORIGIN_ALLOWLIST        Allowed origin for waitlist POST (default: https://ainfo.dev)
  CONFIRM_DEPLOY          Must be "yes" when running with --apply
EOF
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

PROJECT_ID="${PROJECT_ID:-ainfo-dev-2027}"
REGION="${REGION:-us-west1}"
CATALOG_BUCKET="${CATALOG_BUCKET:-ainfo-dev-catalog-2027}"
WAITLIST_BUCKET="${WAITLIST_BUCKET:-ainfo-dev-waitlist-2027}"
AR_REPO="${AR_REPO:-ainfo-dev}"
SERVICE_NAME="${SERVICE_NAME:-ainfo-dev}"
JOB_NAME="${JOB_NAME:-ainfo-pipeline}"
SCHEDULER_NAME="${SCHEDULER_NAME:-ainfo-pipeline-schedule}"
SCHEDULER_CRON="${SCHEDULER_CRON:-${SCHEDULE:-0 6 * * *}}"
MCP_PAGES="${MCP_PAGES:-250}"
MAX_SKILLS_PER_REPO="${MAX_SKILLS_PER_REPO:-120}"
COMMUNITY_REPOS_LIMIT="${COMMUNITY_REPOS_LIMIT:-40}"
MCP_CONCURRENCY="${MCP_CONCURRENCY:-10}"
GITHUB_CONCURRENCY="${GITHUB_CONCURRENCY:-3}"
GITHUB_TOKEN_SECRET="${GITHUB_TOKEN_SECRET:-ainfo-github-token}"
MAX_INSTANCES="${MAX_INSTANCES:-5}"
WAITLIST_ENABLED="${WAITLIST_ENABLED:-false}"
CONTACT_EMAIL="${CONTACT_EMAIL:-legal@ainfo.dev}"
POSTAL_ADDRESS="${POSTAL_ADDRESS:-}"
ORIGIN_ALLOWLIST="${ORIGIN_ALLOWLIST:-https://ainfo.dev}"
DOMAIN_NAME="${DOMAIN_NAME:-ainfo.dev}"

SERVER_SA_NAME="ainfo-server-sa"
PIPELINE_SA_NAME="ainfo-pipeline-sa"
SERVER_SA="${SERVER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
PIPELINE_SA="${PIPELINE_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

IMAGE_TAG="${IMAGE_TAG:-$(date -u +%Y%m%d-%H%M%S)}"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/ainfo-dev:${IMAGE_TAG}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Error: PROJECT_ID must not be empty." >&2
  exit 1
fi

if [[ "${CATALOG_BUCKET}" == "${WAITLIST_BUCKET}" ]]; then
  echo "Error: WAITLIST_BUCKET must be strictly separate from CATALOG_BUCKET." >&2
  exit 1
fi

if [[ "${MODE}" == "apply" ]]; then
  if [[ "${CONFIRM_DEPLOY:-}" != "yes" ]]; then
    echo "Refusing --apply: set CONFIRM_DEPLOY=yes after verifying billing is linked on ${PROJECT_ID}." >&2
    exit 1
  fi
  if [[ ! -d "dist" ]]; then
    echo "Refusing --apply: dist/ not found. Run 'fnm exec --using=22 npm run build' first." >&2
    exit 1
  fi
fi

run_cmd() {
  if [[ "${MODE}" == "dry-run" ]]; then
    printf '[DRY-RUN]'
    printf ' %q' "$@"
    printf '\n'
  else
    printf '[EXEC]'
    printf ' %q' "$@"
    printf '\n'
    "$@"
  fi
}

echo "=== ainfo.dev deploy (${MODE}) | project=${PROJECT_ID} | region=${REGION} ==="

# 1. Enable required GCP APIs (6 target APIs)
run_cmd gcloud services enable \
  storage.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  cloudscheduler.googleapis.com \
  secretmanager.googleapis.com \
  --project="${PROJECT_ID}"

# 2. Create catalog GCS bucket (uniform bucket-level access + 30-day releases/ lifecycle rule)
run_cmd gcloud storage buckets create "gs://${CATALOG_BUCKET}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --uniform-bucket-level-access

run_cmd gcloud storage buckets update "gs://${CATALOG_BUCKET}" \
  --lifecycle-file="deploy/lifecycle.json" \
  --project="${PROJECT_ID}"

# 3. Create separate private waitlist GCS bucket (strictly non-public)
run_cmd gcloud storage buckets create "gs://${WAITLIST_BUCKET}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --uniform-bucket-level-access \
  --public-access-prevention

# 4. Create dedicated least-privilege service accounts
run_cmd gcloud iam service-accounts create "${SERVER_SA_NAME}" \
  --project="${PROJECT_ID}" \
  --display-name="ainfo.dev Cloud Run Server SA"

run_cmd gcloud iam service-accounts create "${PIPELINE_SA_NAME}" \
  --project="${PROJECT_ID}" \
  --display-name="ainfo.dev Crawl Pipeline SA"

# Server SA: read-only on catalog bucket + bucket-scoped read/write on private waitlist bucket
run_cmd gcloud storage buckets add-iam-policy-binding "gs://${CATALOG_BUCKET}" \
  --member="serviceAccount:${SERVER_SA}" \
  --role="roles/storage.objectViewer" \
  --project="${PROJECT_ID}"

run_cmd gcloud storage buckets add-iam-policy-binding "gs://${WAITLIST_BUCKET}" \
  --member="serviceAccount:${SERVER_SA}" \
  --role="roles/storage.objectAdmin" \
  --project="${PROJECT_ID}"

# Pipeline SA: read on catalog bucket (for shrink guard) + prefix-scoped objectAdmin on releases/ and latest.json
run_cmd gcloud storage buckets add-iam-policy-binding "gs://${CATALOG_BUCKET}" \
  --member="serviceAccount:${PIPELINE_SA}" \
  --role="roles/storage.objectViewer" \
  --project="${PROJECT_ID}"

run_cmd gcloud storage buckets add-iam-policy-binding "gs://${CATALOG_BUCKET}" \
  --member="serviceAccount:${PIPELINE_SA}" \
  --role="roles/storage.objectAdmin" \
  --condition="expression=resource.name.startsWith(\"projects/_/buckets/${CATALOG_BUCKET}/objects/releases/\") || resource.name == \"projects/_/buckets/${CATALOG_BUCKET}/objects/latest.json\",title=catalog-prefix-writer" \
  --project="${PROJECT_ID}"

# 5. Create Artifact Registry repository & build container image
run_cmd gcloud artifacts repositories create "${AR_REPO}" \
  --project="${PROJECT_ID}" \
  --repository-format="docker" \
  --location="${REGION}" \
  --description="ainfo.dev container images"

run_cmd gcloud builds submit "." \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --tag="${IMAGE_URI}"

# 6. Deploy Cloud Run serving tier
# Use ^;^ delimiter so commas or '@' inside CONTACT_EMAIL/POSTAL_ADDRESS/ORIGIN_ALLOWLIST do not split env vars.
ENV_VARS="^;^NODE_ENV=production;GCS_BUCKET=${CATALOG_BUCKET};WAITLIST_GCS_BUCKET=${WAITLIST_BUCKET};WAITLIST_ENABLED=${WAITLIST_ENABLED};TRUST_PROXY=true;CONTACT_EMAIL=${CONTACT_EMAIL};ORIGIN_ALLOWLIST=${ORIGIN_ALLOWLIST}"
if [[ -n "${POSTAL_ADDRESS}" ]]; then
  ENV_VARS="${ENV_VARS};POSTAL_ADDRESS=${POSTAL_ADDRESS}"
fi

run_cmd gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${IMAGE_URI}" \
  --service-account="${SERVER_SA}" \
  --allow-unauthenticated \
  --memory="512Mi" \
  --cpu="1" \
  --concurrency="80" \
  --min-instances="0" \
  --max-instances="${MAX_INSTANCES}" \
  --port="8080" \
  --startup-probe="httpGet.path=/healthz,httpGet.port=8080,initialDelaySeconds=2,periodSeconds=5,failureThreshold=6" \
  --liveness-probe="httpGet.path=/healthz,httpGet.port=8080,periodSeconds=30,failureThreshold=3" \
  --set-env-vars="${ENV_VARS}"

# 7. Deploy Cloud Run Job for daily high-coverage crawl pipeline (npm run pipeline:prod)
ATTACH_GITHUB_SECRET="false"
if [[ "${USE_GITHUB_TOKEN_SECRET}" == "true" ]]; then
  ATTACH_GITHUB_SECRET="true"
elif [[ "${USE_GITHUB_TOKEN_SECRET}" == "auto" ]]; then
  if [[ "${MODE}" == "apply" ]]; then
    if gcloud secrets describe "${GITHUB_TOKEN_SECRET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
      ATTACH_GITHUB_SECRET="true"
    fi
  else
    echo "[DRY-RUN] Note: USE_GITHUB_TOKEN_SECRET=auto skips live 'gcloud secrets describe' check; pass --use-github-secret or USE_GITHUB_TOKEN_SECRET=true to preview secret wiring."
  fi
fi

JOB_ARGS=(
  gcloud run jobs deploy "${JOB_NAME}"
  --project="${PROJECT_ID}"
  --region="${REGION}"
  --image="${IMAGE_URI}"
  --service-account="${PIPELINE_SA}"
  --command="npm"
  --args="run,pipeline:prod"
  --memory="1Gi"
  --cpu="1"
  --task-timeout="1800s"
  --max-retries="1"
  --set-env-vars="NODE_ENV=production,GCS_BUCKET=${CATALOG_BUCKET},CONTACT_EMAIL=${CONTACT_EMAIL},MCP_PAGES=${MCP_PAGES},MAX_SKILLS_PER_REPO=${MAX_SKILLS_PER_REPO},COMMUNITY_REPOS_LIMIT=${COMMUNITY_REPOS_LIMIT},MCP_CONCURRENCY=${MCP_CONCURRENCY},GITHUB_CONCURRENCY=${GITHUB_CONCURRENCY}"
)

if [[ "${ATTACH_GITHUB_SECRET}" == "true" ]]; then
  run_cmd gcloud secrets add-iam-policy-binding "${GITHUB_TOKEN_SECRET}" \
    --project="${PROJECT_ID}" \
    --member="serviceAccount:${PIPELINE_SA}" \
    --role="roles/secretmanager.secretAccessor"
  JOB_ARGS+=(--set-secrets="GITHUB_TOKEN=${GITHUB_TOKEN_SECRET}:latest")
fi

run_cmd "${JOB_ARGS[@]}"

# Allow pipeline SA to invoke the Cloud Run Job via Cloud Scheduler
run_cmd gcloud run jobs add-iam-policy-binding "${JOB_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${PIPELINE_SA}" \
  --role="roles/run.invoker"

# 8. Create Cloud Scheduler cron trigger for the pipeline job
SCHEDULER_URI="https://${REGION}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${PROJECT_ID}/jobs/${JOB_NAME}:run"
run_cmd gcloud scheduler jobs create http "${SCHEDULER_NAME}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --schedule="${SCHEDULER_CRON}" \
  --time-zone="Etc/UTC" \
  --uri="${SCHEDULER_URI}" \
  --http-method="POST" \
  --oauth-service-account-email="${PIPELINE_SA}"

# 9. Optional custom domain mapping
if [[ "${MAP_DOMAIN}" == "true" ]]; then
  run_cmd gcloud beta run domain-mappings create \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --service="${SERVICE_NAME}" \
    --domain="${DOMAIN_NAME}"
fi

echo "=== Done (${MODE}) ==="
