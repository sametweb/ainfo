# Feature Brief: Ship & Scale `ainfo.dev` (GCS Snapshot + Cloud Run + Remote MCP)

## Executive Summary
- **Goal:** Productionize, harden, and launch **https://ainfo.dev** as "Bundlephobia + Snyk for the AI Agent Ecosystem"—an automated token-tax, security, and tool-collision registry for MCP servers, Agent Skills (`SKILL.md`), Plugins, and Subagents served via SSR Web UI, REST API, dynamic SVG badges, and an ultra-slim Grade `A+` Remote Streamable-HTTP MCP (`/mcp`).
- **Track:** `full-org` (public launch, third-party security/prompt-injection grading, public API + Remote MCP, custom domain cutover, abuse protection, and GTM launch).
- **Key VP Decisions:** Hold live GCP mutations until billing is linked (prepare & verify all code, Docker/Cloud Run configs, and deploy runbooks/scripts now); full cutover to the new registry with clean 301/410 handling and removal of legacy static LLM HTML pages from git; launch with public methodology + heuristic framing + GitHub/email dispute/re-scan/opt-out path; launch free public registry with lightweight rate limiting/abuse protection + Pro/CI GitHub Action waitlist.
- **Next Gate:** Wave 1 (`pm-manager` + `legal-manager`) → Gate 1 → Wave 2 (`ux-manager` + `sales-manager`) → Gate 2 → **Mandatory VP Sign-Off Pause** before SWE writes any implementation code.

## 1. Context & Current Architecture
- **Repository:** `/Users/sametmutevelli/dev/ainfo` (latest commit `6217d52`, Node 22 via `fnm exec --using=22`, TypeScript, built-in `node:sqlite` FTS5, `js-tiktoken` `o200k_base`, `@google-cloud/storage`).
- **Existing Pipeline (`src/pipeline/`):**
  - `discover.ts`: Discovers live MCP servers from `https://registry.modelcontextprotocol.io/v0.1/servers` and `SKILL.md`, `plugin.json`, and `agents/*.md` from official GitHub repos (Anthropic, Cloudflare, Expo, Google, Vercel, Stripe, Supabase, Angular, Firebase).
  - `extract.ts`: Safely probes public remote HTTP MCPs via JSON-RPC `initialize` → `tools/list` (zero local code execution) and fetches raw `SKILL.md`/agent markdown; counts exact `startupTokens` vs `activationTokens` with `o200k_base`.
  - `security.ts` & `scorer.ts`: Static prompt-injection & supply-chain risk scanner (`0–100`), tool-name collision detector, and weighted `A+`–`F` composite grade (Efficiency 40%, Security 35%, Ergonomics 25%).
  - `storage.ts`: Publishes atomic immutable snapshots (`releases/<ts>/catalog.sqlite` with FTS5 + `catalog.json.gz` + `latest.json` pointer) to `./data/latest/` and to GCS when `GCS_BUCKET` is set.
  - **Baseline live crawl:** 388 real extensions (`209` MCPs, `144` Skills, `30` Plugins, `5` Agents) in `22.1s` → `1.4 MB` `catalog.sqlite` + `139 KB` `catalog.json.gz` (already uncovered real bloat up to `167,058` tokens/turn).
- **Existing Serving Tier (`src/server/`):**
  - `catalog-store.ts`: Downloads `latest.json` + `catalog.sqlite` from `gs://$GCS_BUCKET` into `/tmp` (with local fallback) and hot-reloads every 5 min for sub-2 ms SQLite FTS5 reads.
  - `mcp-handler.ts`: Streamable-HTTP MCP at `POST /mcp` (`ainfo_search`, `ainfo_get`, `ainfo_check_stack`, <300 startup tokens, Grade `A+`).
  - `badge-svg.ts`: Dynamic SVG README badges at `GET /badge/:slug.svg`.
  - `ui-html.ts` & `index.ts`: Listens on `0.0.0.0:$PORT` (`8080`); serves `/`, `/item/:slug`, `/api/v1/health`, `/api/v1/stats`, `/api/v1/search`, `/api/v1/items/:slug`, `POST /api/v1/check-stack`, `/mcp`, `/badge/:slug.svg`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`.

## 2. Target Infrastructure & GCP State
- **GCP Project:** `ainfo-dev-2027` (`ainfo dev`)
- **Region:** `us-west1`
- **Target GCS Bucket:** `gs://ainfo-dev-catalog-2027` (uniform bucket-level access)
- **Target APIs (to enable once VP links billing):** `storage.googleapis.com`, `run.googleapis.com`, `cloudbuild.googleapis.com`, `artifactregistry.googleapis.com`, `cloudscheduler.googleapis.com`.
- **Execution Guardrail:** Hold live GCP mutations until VP confirms billing is linked at `https://console.cloud.google.com/billing/linkedaccount?project=ainfo-dev-2027`. Prepare verified, non-destructive deploy scripts, Cloud Run service + Cloud Run Job / Cloud Scheduler runbooks, and `gcloud` validation checklists so live deployment is a one-step execution once billing is ready. Never run `gcloud billing *`.

## 3. Locked VP Decisions (Phase 0)
1. **GCP Billing & Deployment Scope:** Prepare and verify all specs, production code hardening, tests, containerization, and exact deploy runbooks/scripts now; **hold live GCP resource creation/deployment mutations** until VP confirms billing is linked on `ainfo-dev-2027`.
2. **Domain Cutover (`ainfo.dev`):** Full cutover from legacy static GitHub Pages site to the new registry. Remove legacy static LLM comparison HTML/CSS/JS files (`index.html`, `deepseek-v3.html`, `llama-4.html`, etc., `script.js`, `style.css`, `CNAME`, static `robots.txt`/`sitemap.xml`) from git cleanly, and implement deliberate HTTP `301`/`410` handling for legacy `/*.html` paths so search engines and stale links degrade cleanly.
3. **Third-Party Security Grading & Trust:** Launch with full **heuristic transparency**, a dedicated **public `/methodology` page** (explaining token counting, static security heuristics, and composite grade weighting), and a clear **GitHub issue / email dispute, re-scan, and opt-out process** so third-party authors can contest findings or request re-crawls. Frame security flags strictly as automated static heuristic indicators, never legal/definitive accusations of malice.
4. **Monetization & Abuse Protection:** Keep the registry, REST API, SVG badges, and Remote MCP **100% free and public** at launch, add **lightweight rate limiting & abuse protection** (per-IP / route limits, payload size caps, safe headers, SSRF/crawl guardrails), and add a **waitlist capture path for Pro / CI GitHub Action** (token-budget & security-gate PR checks) without blocking v1 public usage.

## 4. Active Institutional Policies (Must Obey)
- **[G-001]** (global, ux, sales, swe): Never capture mobile, tablet, or TV app screenshots from a headless browser/web build (N/A for web-only unless mobile/native assets are proposed).
- **[G-002]** (global, director, pm, legal, ux, sales, swe): **Always include a concise `## Executive Summary` section at the very top of every artifact immediately under `# Title`.**
- **[P-SW-001]** (project, swe, director): Always use Node 22 in this repo by prefixing Node/npm/tsx commands with `fnm exec --using=22`.
