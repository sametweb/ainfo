# ainfo.dev Production Deployment & Operations Runbook

## Executive Summary
- **Goal:** Provide a safe, repeatable Phase A (pre-billing local verification) and Phase B (post-billing GCP rollout) guide for `ainfo.dev` on Cloud Run (`us-west1`), Cloud Run Jobs + Scheduler, and two isolated GCS buckets (`ainfo-dev-catalog-2027` and private `ainfo-dev-waitlist-2027`).
- **Billing Gate:** Link billing manually in the Cloud Console at `https://console.cloud.google.com/billing/linkedaccount?project=ainfo-dev-2027` before running `deploy/deploy.sh --apply`.
- **Cutover Safety:** Hold pushing the `CNAME` removal to GitHub `main` until the simultaneous DNS cutover + GitHub Pages teardown window to prevent downtime or dangling subdomain takeover.
- **Compliance & Incident Ops:** Covers `deploy/lifecycle.json` (`30`-day `releases/` pruning), manual GCS purge for opt-out/DMCA takedowns, waitlist retention/erasure (`5` bd target, `30` days max), and `curl -I` launch smoke checks.

---

## 1. Prerequisites & Runtime

Always run Node/npm/tsx commands with Node 22 via `fnm` (`[P-SW-001]`):

```bash
fnm exec --using=22 node -v
```

Required tooling:
- `fnm` with Node `22.x`
- `gcloud` CLI (authenticated to project `ainfo-dev-2027`)
- Docker (optional for local image verification)

---

## 2. Phase A — Pre-Billing Verification (Local / Zero GCP Mutations)

Run all local checks before linking billing or applying changes:

```bash
fnm exec --using=22 npm ci
fnm exec --using=22 npm run typecheck
fnm exec --using=22 npm run build
fnm exec --using=22 npm test
bash -n deploy/deploy.sh
./deploy/deploy.sh --dry-run --map-domain
```

Verify `deploy/deploy.sh` dry-run output prints:
- 6 enabled APIs (`storage`, `run`, `cloudbuild`, `artifactregistry`, `cloudscheduler`, `secretmanager`)
- `gs://ainfo-dev-catalog-2027` with uniform bucket-level access and `deploy/lifecycle.json` (`30`-day delete rule on `releases/` while preserving `latest.json`)
- Separate private `gs://ainfo-dev-waitlist-2027` with `--public-access-prevention`
- Dedicated least-privilege SAs (`ainfo-server-sa`, `ainfo-pipeline-sa`)
- Daily Cloud Run Job (`MCP_PAGES=50`, `MAX_SKILLS_PER_REPO=100`, `GITHUB_CONCURRENCY=3`, `--task-timeout=1800s`, `--memory=1Gi`, `--max-retries=1`) and Cloud Scheduler (`SCHEDULER_CRON="0 6 * * *"` UTC)
- `WAITLIST_ENABLED=false` fail-closed default until transactional email + `POSTAL_ADDRESS` are configured

---

## 3. Phase B — Post-Billing Rollout

### Step 1: Link Billing in Cloud Console
Open the billing link for `ainfo-dev-2027` and attach an active billing account (and optional monthly budget alert, e.g. `$15/mo`):
- https://console.cloud.google.com/billing/linkedaccount?project=ainfo-dev-2027

### Step 2: Build Production Artifacts Locally
```bash
fnm exec --using=22 npm run typecheck
fnm exec --using=22 npm run build
fnm exec --using=22 npm test
```

### Step 3: Optional — Store a Read-Only Public GitHub PAT in Secret Manager (`ainfo-github-token`)
Unauthenticated GitHub API requests are capped at `60 req/hr`, which limits daily skill/plugin repository discovery. Storing a **fine-grained, read-only public-repo GitHub PAT** (zero write scopes, zero private repo access) in GCP Secret Manager unlocks **`5,000 req/hr`** for deep daily crawls:

1. Create a fine-grained PAT on GitHub with **Public Repositories (read-only)** access only.
2. Store it in Secret Manager (never pass tokens on the shell history or commit to git):
   ```bash
   printf '%s' 'YOUR_READONLY_PUBLIC_PAT' | gcloud secrets create ainfo-github-token \
     --project=ainfo-dev-2027 \
     --replication-policy="automatic" \
     --data-file=-
   ```
3. Deploy with `--use-github-secret` (which grants `roles/secretmanager.secretAccessor` strictly to `ainfo-pipeline-sa`, never to `ainfo-server-sa`, and injects `--set-secrets="GITHUB_TOKEN=ainfo-github-token:latest"` on the Cloud Run Job).

### Step 4: Execute Deployment
Inspect the dry-run once more, then apply with `CONFIRM_DEPLOY=yes`:

```bash
CONFIRM_DEPLOY=yes \
CONTACT_EMAIL="legal@ainfo.dev" \
MAX_INSTANCES=5 \
./deploy/deploy.sh --apply --map-domain --use-github-secret
```

To enable the Pro / CI GitHub Action waitlist later (note: `src/server/index.ts` currently ships **without** a concrete `EmailSender` wired, so `WAITLIST_ENABLED=true` stays fail-closed `503` until a transactional email processor implementing `EmailSender` with an executed DPA + valid CAN-SPAM `POSTAL_ADDRESS` is wired in code):

```bash
CONFIRM_DEPLOY=yes \
CONTACT_EMAIL="legal@ainfo.dev" \
POSTAL_ADDRESS="ainfo.dev, P.O. Box XXXX, City, ST ZIP" \
WAITLIST_ENABLED="true" \
./deploy/deploy.sh --apply --use-github-secret
```

### Step 5: Trigger Initial Pipeline Crawl & Verify GCS Snapshot
Run the Cloud Run Job once immediately after deploy so `gs://ainfo-dev-catalog-2027/latest.json` and `releases/<ts>/catalog.sqlite` are populated:

```bash
gcloud run jobs execute ainfo-pipeline \
  --project=ainfo-dev-2027 \
  --region=us-west1 \
  --wait
```

**Daily Intake Estimates & Safety Checks:**
- **Official MCP Registry (`MCP_PAGES=50`):** Drains paginated registry entries cleanly until `nextCursor` is empty, bounded by SSRF checks, `robots.txt`, and `4.5s` / `2 MB` per-probe caps.
- **Skill / Plugin / Agent Repos (`MAX_SKILLS_PER_REPO=100`, `GITHUB_CONCURRENCY=3`):** With `ainfo-github-token` (`5,000 req/hr`) + `If-None-Match` ETag caching, a full daily crawl fits well inside the `1800s` (`30 min`) timeout and `1Gi` memory budget (`--max-retries=1` prevents hammering upstream origins on failure).
- **Shrink Guard & Lifecycle:** `publishSnapshot()` aborts if item count drops below `50` or by `> 50%` vs `latest.json`. `deploy/lifecycle.json` deletes `releases/` objects older than `30` days (`latest.json` at bucket root is never deleted by the prefix rule), retaining ~30 daily releases (`10+` minimum under normal daily runs).

---

## 4. Simultaneous DNS & GitHub Pages Cutover Warning

**CRITICAL SEQUENCING WARNING:** Do **NOT** push the removal of `CNAME` to `main` (or disable GitHub Pages custom domain) before the Cloud Run DNS cutover window! Pushing `CNAME` deletion prematurely while `ainfo.dev` still points to GitHub Pages risks **downtime** or **dangling subdomain takeover** by another GitHub Pages repository.

Perform these steps **simultaneously** during the cutover window:
1. Run `gcloud beta run domain-mappings describe --domain=ainfo.dev --project=ainfo-dev-2027 --region=us-west1` to get the required `A` / `AAAA` / `CNAME` DNS records.
2. Update DNS records at your registrar for `ainfo.dev` to point to Cloud Run's target IPs/host.
3. Immediately remove the custom domain in **GitHub Repository Settings → Pages** and merge/push the commit that removes the root `CNAME` and legacy static files.
4. Wait for Google-managed TLS certificate provisioning on Cloud Run (`Ready: True`).

---

## 5. Smoke-Test Checklist (`curl -I`)

Once TLS is active on `https://ainfo.dev`, run:

```bash
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/                    # expect 200
curl -sS -I https://ainfo.dev/index.html | head -n 5                           # expect 301 -> /
curl -sS -I https://ainfo.dev/deepseek-v4.html | head -n 5                     # expect 410
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/methodology         # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/dispute             # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/privacy             # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/terms               # expect 200
curl -sS -o /dev/null -w "%{http_code}\n" https://ainfo.dev/mcp                 # expect 200
curl -sS -I https://ainfo.dev/badge/mcp-ainfo-dev.svg | head -n 5              # expect 200 (image/svg+xml)
curl -sS https://ainfo.dev/healthz                                             # expect 200 {"dataSource":"gcs","degraded":false,...}
```

---

## 6. Opt-Out / DMCA Historical GCS Purge Procedure

When honoring an opt-out or DMCA § 512 takedown (SLA: acknowledge `≤ 2` business days, honor `≤ 5` business days; `24–48h` for emergency suppression):

1. Add the target slug, registry ID, domain, or GitHub repo to `config/opt-out.json` with `reason`, `requestedAt`, and `ticketRef`.
2. Deploy updated `config/opt-out.json` and run `ainfo-pipeline` so `latest.json` and the active `catalog.sqlite` exclude the item (and direct `/item/<slug>` returns `410 Gone`).
3. Purge historical snapshots under `releases/` that still contain the removed record so old immutable objects cannot be fetched directly:

```bash
# List historical releases
gcloud storage ls "gs://ainfo-dev-catalog-2027/releases/"

# Remove historical release prefixes older than the clean snapshot
gcloud storage rm --recursive "gs://ainfo-dev-catalog-2027/releases/<OLD_RELEASE_TIMESTAMP>/"
```

---

## 7. Waitlist Retention TTLs & GDPR/CCPA Erasure CLI Procedure

Waitlist records live exclusively in the **private** `gs://ainfo-dev-waitlist-2027` bucket (`--public-access-prevention` enabled, isolated from `gs://ainfo-dev-catalog-2027`).

**Bucket Object Layout (`WaitlistStore`):**
- `records/<emailHash>.json` — normalized email, consent metadata, status (`pending_doi` | `confirmed` | `unsubscribed`), `doiTokenHash`, `unsubscribeTokenHash`
- `tokens/doi/<doiTokenHash>.json` — Double Opt-In verification index
- `tokens/unsub/<unsubscribeTokenHash>.json` — one-click unsubscribe index

> **Fail-Closed Reminder:** `src/server/index.ts` ships **without** a concrete `EmailSender` wired yet, so `WaitlistStore.isEnabled()` stays `false` (`503`) even if `WAITLIST_ENABLED=true` until a transactional email processor (`EmailSender`) with DPA + `POSTAL_ADDRESS` is wired.

**Retention Policy:**
- **`pending_doi` (unconfirmed):** Hard-delete after **7 days**.
- **`confirmed`:** Retain until Pro / CI GitHub Action launch **+ 90 days**, or delete immediately upon erasure request.
- **`unsubscribed`:** Retain minimal 30-day SHA-256 suppression entry so unsubscribed addresses are not re-emailed, then purge.

**GDPR Art. 17 / CCPA Erasure Procedure (Target: 5 business days; Max: 30 days):**
1. Compute the normalized lowercase SHA-256 identifier used for object lookup (never log the raw email to stdout/Cloud Logging):
   ```bash
   EMAIL_NORM="$(printf '%s' 'user@example.com' | tr '[:upper:]' '[:lower:]')"
   HASH="$(printf '%s' "${EMAIL_NORM}" | shasum -a 256 | awk '{print $1}')"
   ```
2. Read `records/${HASH}.json` to extract its referenced `doiTokenHash` and `unsubscribeTokenHash`, then delete the record and both token index objects from the private waitlist bucket:
   ```bash
   RECORD_JSON="$(gcloud storage cat "gs://ainfo-dev-waitlist-2027/records/${HASH}.json")"
   DOI_HASH="$(printf '%s' "${RECORD_JSON}" | fnm exec --using=22 node -e "const r=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(r.doiTokenHash||'')")"
   UNSUB_HASH="$(printf '%s' "${RECORD_JSON}" | fnm exec --using=22 node -e "const r=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(r.unsubscribeTokenHash||'')")"

   gcloud storage rm "gs://ainfo-dev-waitlist-2027/records/${HASH}.json"
   [ -n "${DOI_HASH}" ] && gcloud storage rm "gs://ainfo-dev-waitlist-2027/tokens/doi/${DOI_HASH}.json"
   [ -n "${UNSUB_HASH}" ] && gcloud storage rm "gs://ainfo-dev-waitlist-2027/tokens/unsub/${UNSUB_HASH}.json"
   ```
3. To prune expired `pending_doi` records (`> 7` days) and expired `unsubscribed` suppression records (`> 30` days), inspect `records/` or invoke `WaitlistStore.pruneExpired()`:
   ```bash
   gcloud storage ls -l "gs://ainfo-dev-waitlist-2027/records/"
   ```
   When pruning manually, delete each expired `records/<emailHash>.json` along with its referenced `tokens/doi/<doiTokenHash>.json` and `tokens/unsub/<unsubscribeTokenHash>.json`.
4. Confirm erasure completion to the requester via `CONTACT_EMAIL` without echoing personal data into public issue threads.
