# Engineering Delivery: Ship & Scale `ainfo.dev`

## Executive Summary
- **Status:** **Phase A Complete — Independent `qa-critic` Verdict: `PASS`** (initial audit returned `FAIL` with 2 Blockers + 6 High findings; all fixed across Tracks 1–4 and independently verified closed on re-audit).
- **Delivered Scope:** All approved `P0-1` through `P0-6` requirements from [01-prd.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/01-prd.md), all 6 Hard Blockers from [02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/02-legal-boundaries.md), **Direction A — Daylight Utility** (Light-first + Dark mode toggle, zero cookies, strict `CSP script-src 'self'`, `16/16` WCAG AA badge/hover checks `5.21:1`–`9.41:1`) from [03-ux-spec.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/03-ux-spec.md), and the VP daily high-coverage pipeline update (`0 6 * * *` UTC, `MCP_PAGES=50`, `MAX_SKILLS_PER_REPO=100`, `GITHUB_CONCURRENCY=3`, `1Gi` / `1800s`, optional Secret Manager `GITHUB_TOKEN`).
- **Verification:** `fnm exec --using=22 npm run typecheck` (`0`), `fnm exec --using=22 npm run build` (`0`), `fnm exec --using=22 npm test` (**`9/9` pass, `0` fail, `0` skipped**, `711ms`), `bash -n deploy/deploy.sh` (`0`), `./deploy/deploy.sh` dry-run (`0`), and full `388/388` baseline `data/latest/catalog.sqlite` hydration scan (`0` `VERIFIED_ORG`, `0` bad verdicts/findings).
- **Guardrails Preserved:** **ZERO** live GCP mutations, **ZERO** `gcloud billing *` invocations, **ZERO** `git push`. Waitlist remains fail-closed (`WAITLIST_ENABLED=false`, no `EmailSender` wired).
- **Critical Next Steps (Phase B Gate):** Hold pushing deletion of root `CNAME` to `main` until DNS cutover + GitHub Pages teardown window; link billing on `ainfo-dev-2027` before running `deploy/deploy.sh --apply`.

---

## 1. Architecture Summary

Implementation was executed across 4 non-overlapping ownership tracks with frozen shared contracts:

1. **Core Domain, Security, SSRF & Daily Pipeline (`Track 1`)**
   - Shared single source of truth [src/mcp-tools.ts](file:///Users/sametmutevelli/dev/ainfo/src/mcp-tools.ts) (`MCP_TOOLS` = **`304`** `o200k_base` tokens) shared across `tools/list`, `buildSelfAinfoMcpRecord()`, `GET /mcp`, SSR UI, and `/llms.txt` — zero `201`/`280`/`304`/`<350` drift. Self-audit removes `Math.max(96, ...)` floor and runs the exact same formula (`measurementMethod: 'self-measured'`, `estimated: false`, unfloored `97` `A+`, backed by root MIT [LICENSE](file:///Users/sametmutevelli/dev/ainfo/LICENSE)).
   - Hardened SSRF & crawler politeness in [src/ssrf.ts](file:///Users/sametmutevelli/dev/ainfo/src/ssrf.ts): blocks IPv4 private/reserved/RFC 5737/CGNAT/link-local (`169.254.169.254`), IPv6 private/NAT64 (`64:ff9b::/96`)/6to4 (`2002::/16`)/IPv4-mapped hex & dotted; pins resolved IP via `node:http`/`node:https` custom `lookup` preserving `Host` & TLS SNI (eliminates DNS-rebinding TOCTOU); `redirect: 'manual'` (max `2` hops, downgrading `301`/`302`/`303` non-GET/HEAD to GET); streaming `readResponseWithCap` (`2 MB` MCP, `1 MB` repo files); strict `robots.txt` UA matching (`MAX_ROBOTS_CACHE_ORIGINS = 5000`, checked concurrently inside `probeRemoteMcpTools()` rather than sequentially in discovery).
   - Attribution & false-positive fixes in [src/security.ts](file:///Users/sametmutevelli/dev/ainfo/src/security.ts) & [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts): preserves full MCP reverse-DNS namespace; guards `CURATED_OFFICIAL_REPO` (+10) strictly to `kind !== 'mcp'`; matches `RECOGNIZED_NAMESPACE` (+10) strictly by exact prefix; strips leading UTF-8 `\uFEFF` BOM as `info: UTF8_BOM_PRESENT` (`0` penalty); removes `-3` silent penalty for missing frontmatter `license`; adds `sanitizeLegacyFindings()` and `sanitizeLegacyVerdict()` so baseline `data/latest/catalog.sqlite` hydrates cleanly with zero `VERIFIED_ORG` or accusatory strings.
   - Fail-closed overrides in [src/overrides.ts](file:///Users/sametmutevelli/dev/ainfo/src/overrides.ts) (`config/opt-out.json`, `config/contested.json`) — throws on invalid JSON on cold start, returns empty only on `ENOENT`.
   - Snapshot shrink guard in [src/storage.ts](file:///Users/sametmutevelli/dev/ainfo/src/storage.ts) (`MIN_SNAPSHOT_ITEMS` default `50` and `> 50%` drop abort; ignores only `404`/`ENOENT` when reading previous `latest.json`; atomic temp-file + rename writes).

2. **Server, Rate Limiter, Waitlist DOI, Badge & MCP (`Track 2`)**
   - Non-PII structured JSON telemetry in [src/server/logger.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/logger.ts) (recursively strips `email`, `ip`, `token`, `saltedIpHash*`, `cookie`, `secret`, etc.).
   - In-memory daily-rotating HMAC-SHA256 rate limiter in [src/server/rate-limiter.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/rate-limiter.ts) (bounded `10,000` keys, rightmost `X-Forwarded-For` when `TRUST_PROXY=true`, limits `60`/`30`/`60`/`120` per min and `3/hr` waitlist, `/healthz` exempt).
   - Fail-closed Double Opt-In waitlist store in [src/server/waitlist-store.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/waitlist-store.ts) targeting separate private `WAITLIST_GCS_BUCKET` (`records/<emailHash>.json`, `tokens/doi/<tokenHash>.json`, `tokens/unsub/<tokenHash>.json`, SHA-256 token hashes only, `ifGenerationMatch: 0` / `'wx'` race guard, rollback restoring prior `unsubscribed` record on send error, full `pruneExpired()` covering `pending_doi`/`confirmed`/`unsubscribed`).
   - Hardened `CatalogStore` ([src/server/catalog-store.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/catalog-store.ts)): `dataSource` (`gcs` | `local-fallback` | `unavailable`), `sqliteObject` path-traversal validation, staging SQLite table/row check, keeps previous healthy snapshot & override configs on background reload error, Unicode-tokenized double-quoted FTS5 search (`NaN`/bounds clamping), `estimatedCount` / `hasEstimated` on `checkStack()`, runtime `opt-out` / `contested` / `mcp-ainfo-dev` hydration.
   - Streamable-HTTP MCP ([src/server/mcp-handler.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/mcp-handler.ts)): `202` on notifications, `400` `-32600`/`-32700` on malformed envelopes/JSON, runtime `_meta: { disclaimer, untrustedDataWarning: true }` inside tool outputs (not schema).
   - Native HTTP router ([src/server/index.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts)): exported `createAppServer()` for ephemeral testing, `ORIGIN_ALLOWLIST` (with `ALLOWED_ORIGINS` fallback), strict same-origin waitlist checks without `ACAO: *`, `4 KB` / `64 KB` streaming `413` caps, `400` on bad `Host`/`req.url`/URI encoding, `405` + `Allow`, tight `CSP script-src 'self'`, `X-Frame-Options: DENY` omitted on `/badge/*.svg`, `301` `/index.html -> /` & `/item/:slug/ -> /item/:slug`, `410` legacy & opted-out routes, XML-escaped `/sitemap.xml`, `/robots.txt`, dynamic `/llms.txt`, and `SIGTERM`/`SIGINT` shutdown calling `closeIdleConnections?.()`.

3. **Direction A Daylight Utility SSR UI & Client Assets (`Track 3`)**
   - Light-first + Dark mode CSS tokens (`prefers-color-scheme` + `#themeToggle` stored only in `localStorage` under `ainfo-theme`, zero cookies), opaque solid-hex soft badge surfaces passing WCAG AA in both themes including `.row:hover` (`5.21:1`–`9.41:1`), `4px` spacing grid, flat backgrounds (zero gradients/glows/shadows/single-side borders), zero `·`/`→`/`—`/ALL-CAPS eyebrows/italics.
   - External CSP-safe scripts [src/server/theme-init-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/theme-init-js.ts) and [src/server/app-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/app-js.ts) (progressive-enhancement drawer, stack dock, verb+outcome copy toasts with clipboard fallback, waitlist AJAX states, `//` URL guard, `g-d` class parity).
   - All SSR routes in [src/server/ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts): `/`, `/item/:slug`, `/methodology`, `/dispute` (with template query prefill), `/privacy`, `/terms`, `400`/`404`/`410`/`503`, and all 5 waitlist DOI status pages; global footer with all 7 required links and verbatim `NON_AFFILIATION_NOTICE`.

4. **Cutover, Container/Deploy Automation, Templates, Docs & Tests (`Track 4`)**
   - Removed all 24 legacy static root files (uncommitted in working tree; hold pushing `CNAME` deletion to `main` until DNS cutover window!).
   - Non-root [Dockerfile](file:///Users/sametmutevelli/dev/ainfo/Dockerfile) (`node:22-slim`, `USER node`, copies `dist/`, `data/latest/`, `config/`, `LICENSE` only), tightened [.gcloudignore](file:///Users/sametmutevelli/dev/ainfo/.gcloudignore), [.gitignore](file:///Users/sametmutevelli/dev/ainfo/.gitignore) (`data/waitlist/`).
   - Daily high-coverage deploy script [deploy/deploy.sh](file:///Users/sametmutevelli/dev/ainfo/deploy/deploy.sh) (default `--dry-run`, explicit `--apply` + `CONFIRM_DEPLOY=yes`, zero `gcloud billing *`, `6` APIs incl. `secretmanager.googleapis.com`, `0 6 * * *` UTC cron, `MCP_PAGES=50`, `MAX_SKILLS_PER_REPO=100`, `GITHUB_CONCURRENCY=3`, `1Gi` / `1800s` Cloud Run Job, optional `--use-github-secret` for `GITHUB_TOKEN`, separate `--public-access-prevention` waitlist bucket, [deploy/lifecycle.json](file:///Users/sametmutevelli/dev/ainfo/deploy/lifecycle.json) pruning `releases/` at `30` days), [deploy/RUNBOOK.md](file:///Users/sametmutevelli/dev/ainfo/deploy/RUNBOOK.md), GitHub Issue templates, updated [README.md](file:///Users/sametmutevelli/dev/ainfo/README.md), and zero-network `node:test` suites ([tests/core.test.mjs](file:///Users/sametmutevelli/dev/ainfo/tests/core.test.mjs), [tests/server.test.mjs](file:///Users/sametmutevelli/dev/ainfo/tests/server.test.mjs)).

---

## 2. Files Changed

- **Deleted (24 legacy static root files):** `CNAME`, `robots.txt`, `script.js`, `sitemap.xml`, `style.css`, `index.html`, `command-r-plus.html`, `deepseek-v3.html`, `deepseek-v4.html`, `gemma-3.html`, `glm-5-3.html`, `gpt-oss.html`, `grok-1.html`, `kimi-k3.html`, `llama-4.html`, `mimo-v2-6.html`, `minimax-m3.html`, `mistral-medium-3-5.html`, `mistral-small-3.html`, `nemotron-3-ultra.html`, `phi-4.html`, `qwen-3-8.html`, `qwen-3.html`, `yi-1-5.html`.
- **Modified (17 files):** `.gcloudignore`, `.gitignore`, `Dockerfile`, `README.md`, `package.json`, `src/types.ts`, `src/security.ts`, `src/scorer.ts`, `src/storage.ts`, `src/pipeline/discover.ts`, `src/pipeline/extract.ts`, `src/pipeline/run-pipeline.ts`, `src/server/badge-svg.ts`, `src/server/catalog-store.ts`, `src/server/mcp-handler.ts`, `src/server/ui-html.ts`, `src/server/index.ts`.
- **Added:** `LICENSE`, `config/opt-out.json`, `config/contested.json`, `src/constants.ts`, `src/mcp-tools.ts`, `src/overrides.ts`, `src/ssrf.ts`, `src/server/logger.ts`, `src/server/rate-limiter.ts`, `src/server/waitlist-store.ts`, `src/server/theme-init-js.ts`, `src/server/app-js.ts`, `deploy/lifecycle.json`, `deploy/deploy.sh`, `deploy/RUNBOOK.md`, `.github/ISSUE_TEMPLATE/dispute-or-rescan.yml`, `.github/ISSUE_TEMPLATE/opt-out-request.yml`, `tests/core.test.mjs`, `tests/server.test.mjs`.

---

## 3. Legal & Policy Constraint Verification Matrix

| Constraint | Source | Verification Status |
| :--- | :--- | :--- |
| **HB #1 SSRF, Redirect, Cap & `tools/list`-only** | `02-legal-boundaries.md` §3, §6.1 | **PASS** — `src/ssrf.ts` IPv4/IPv6/RFC5737/NAT64/6to4 block + `pinnedHttpRequest` DNS-pinning + `redirect: 'manual'` (max 2) + `2 MB` cap + `robots.txt` concurrent in `probeRemoteMcpTools()` |
| **HB #2 Spoofable `VERIFIED_ORG` / Reverse-DNS** | `02-legal-boundaries.md` §3, §6.2 | **PASS** — full MCP namespace kept; `CURATED_OFFICIAL_REPO` restricted to `kind !== 'mcp'`; `RECOGNIZED_NAMESPACE` exact match; `sanitizeLegacyFindings()` yields `0` `VERIFIED_ORG` across all `388` baseline rows |
| **HB #3 Neutral Heuristic Framing & BOM Fix** | `02-legal-boundaries.md` §3, §4.2 | **PASS** — `\uFEFF` stripped as `info: UTF8_BOM_PRESENT` (`0` penalty); forbidden verdicts/findings eliminated; `under-review` selective muting; `/methodology` + `/dispute` + GitHub templates live |
| **HB #4 Trademark-Safe Branding** | `02-legal-boundaries.md` §3, §5.1 | **PASS** — Zero `"Bundlephobia"`/`"Snyk"` in `<h1>`, `<title>`, meta, `README.md`, `deploy/`, `/llms.txt`; zero third-party logos |
| **HB #5 Legal Pages, Footer, `_meta` & `estimated`** | `02-legal-boundaries.md` §3, §4.1 | **PASS** — `/methodology`, `/terms`, `/privacy`, `/dispute` (`200`), 7 footer links + verbatim `NON_AFFILIATION_NOTICE`, `_meta.disclaimer` on API & `/mcp` tool outputs (not schemas), `~<N> tok (est.)` on cards/detail/dock/badges |
| **HB #6 Compliant DOI Waitlist** | `02-legal-boundaries.md` §3, §6.3 | **PASS** — Fail-closed (`WAITLIST_ENABLED=false` / no `EmailSender` -> `503`), unchecked consent, Notice at Collection, strict `ORIGIN_ALLOWLIST` (no `ACAO: *`), `4 KB` cap, `3/hr` limit, SHA-256 token hashing, safe rollback & full `pruneExpired()`, private bucket isolation |
| **Self-Audit & Snapshot Sync** | `01-prd.md` AC-1.5 | **PASS** — `Math.max(96, ...)` removed; root MIT `LICENSE`; `MCP_TOOLS` = `304` tokens everywhere |
| **UX & Dual-Theme Rules (`[P-UX-001]`–`[P-UX-009]`)** | `03-ux-spec.md` | **PASS** — Flat Daylight Utility Light+Dark toggle (zero cookies), `16/16` WCAG AA (`5.21:1`–`9.41:1`), `CSP script-src 'self'`, zero banned patterns |
| **Node 22 (`[P-SW-001]`) & Exec Summary (`[G-002]`)** | Institutional memory | **PASS** — All commands run via `fnm exec --using=22`; `## Executive Summary` at top of `deploy/RUNBOOK.md` and `05-eng-delivery.md` |

---

## 4. Exact Test & Verification Results (Post-Final-Edit)

| Command | Exit Code | Output Summary |
| :--- | :--- | :--- |
| `fnm exec --using=22 npm run typecheck` | `0` | Clean (`tsc --noEmit`) |
| `fnm exec --using=22 npm run build` | `0` | Clean (`tsc`) |
| `fnm exec --using=22 npm test` | `0` | **`9` tests, `9` passed, `0` failed, `0` skipped** (`711ms`; covers all 12 AC-6.2 areas + QA regression checks) |
| `bash -n deploy/deploy.sh && ./deploy/deploy.sh` | `0` | Dry-run clean: `6` APIs (`secretmanager.googleapis.com` incl.), `lifecycle.json`, `--public-access-prevention`, `ORIGIN_ALLOWLIST`, `MCP_PAGES=50`, `MAX_SKILLS_PER_REPO=100`, `GITHUB_CONCURRENCY=3`, `1Gi`, `1800s`, `0 6 * * *` UTC, zero `gcloud billing *` |
| `qa-critic` independent re-audit (Checks 1–7 + WCAG AA) | `0` | `388/388` baseline records clean (`0` `VERIFIED_ORG`, `0` bad verdicts/findings), `16/16` Light/Dark/hover AA pairs pass (`5.21:1`–`9.41:1`), MCP spoof/SSRF/robots/waitlist rollback/concurrent duplicate/malformed JSON/malformed `Host` all verified |
| Local Docker build & `/healthz` smoke test *(pre-QA-fix snapshot)* | `0` | `DOCKER_SMOKE=PASS` (`node:22-slim`, non-root `USER node`, `8.6s`, `/healthz` `200` `totalItems: 388` `dataSource: "local-fallback"`; re-run after Phase B cutover build) |

---

## 5. `qa-critic` Sign-Off & Residual Non-Blocking Notes

- **Final Verdict:** **`VERDICT: PASS`** (re-audit after closing 2 Blockers, 6 High findings, and all Medium/Low items from Audit 1).
- **Non-blocking notes carried forward (v1.1 / P1):**
  1. `src/ssrf.ts`: abort listener detaches on response headers; consider destroying stalled post-header response streams on `timeoutMs` in a future cleanup.
  2. Baseline `data/latest/catalog.sqlite` scores are read-cleaned via `sanitizeLegacyFindings()`; full score recomputation happens automatically on the first post-billing Cloud Run Job crawl.
  3. **GitHub Pages `CNAME` Cutover Warning:** Deletion of root `CNAME` is staged in the working tree only — **do NOT push to `main`** until DNS cutover and GitHub Pages teardown happen simultaneously (see [deploy/RUNBOOK.md](file:///Users/sametmutevelli/dev/ainfo/deploy/RUNBOOK.md)).

---

## 6. Phase B Post-Billing Deployment Checklist

1. VP links billing at `https://console.cloud.google.com/billing/linkedaccount?project=ainfo-dev-2027` (optional `$10–$25/mo` budget alert) and confirms real `CONTACT_EMAIL` (`VP-1`).
2. *(Optional deep daily crawl)* Create read-only public GitHub PAT in Secret Manager (`ainfo-github-token`) per `deploy/RUNBOOK.md` and pass `--use-github-secret` to `deploy/deploy.sh`.
3. Run `CONFIRM_DEPLOY=yes ./deploy/deploy.sh --apply` (creates GCS catalog + private waitlist buckets, lifecycle rule, SAs, Artifact Registry/Cloud Run service with `WAITLIST_ENABLED=false`, Cloud Run Job `MCP_PAGES=50`, Cloud Scheduler `0 6 * * *` UTC).
4. Trigger first Cloud Run Job crawl and confirm `latest.json` + `catalog.sqlite` published to `gs://ainfo-dev-catalog-2027`.
5. Run `--map-domain`, execute simultaneous DNS cutover + GitHub Pages teardown + `main` push (removing `CNAME`), and complete the `curl -I` smoke-test checklist in `deploy/RUNBOOK.md`.
6. *(Future, when ready)* Wire a DPA-backed `EmailSender` + `POSTAL_ADDRESS` (`VP-1`/`VP-6`) before flipping `WAITLIST_ENABLED=true`.
