# PRD: Paste-Your-Config Stack Auditor, Score Improvement Checklist & Related Lower-Token Entries

## Executive Summary
- **Goal:** Turn `ainfo.dev`'s `10,392`-extension catalog (`df14df7`, `8,873` MCPs, `1,151` Skills, `191` Plugins, `177` Agents) into an actionable optimization tool through three cohesive pillars: a dedicated `/audit` Paste-Your-Config Stack Auditor, a deterministic "How to improve this score" checklist on `/item/:slug`, and neutral "Related lower-token entries" on heavy or suboptimal `/item/:slug` pages.
- **Target Users:** Developers and AI engineering leads configuring Claude Code, Claude Desktop, Cursor, Windsurf, Antigravity, or VS Code MCP stacks, plus extension maintainers seeking concrete steps to shrink startup token tax and improve heuristic scores.
- **Privacy & Security Posture:** **100% client-side allowlist parsing and secret stripping** before an explicit user click (zero auto-submit on paste; volatile JS memory only — no `localStorage`/`sessionStorage`/cookies/URL params), strict same-origin `POST /api/v1/audit-match` (`<= 32 KB`, `<= 40` entries, `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, `Cache-Control: no-store`, expanded `logger.ts` redaction, zero raw text/slugs/URLs logged, strict CSP `connect-src 'self'`).
- **Key Decisions & Scope:** `P0` covers `/audit` + `POST /api/v1/audit-match`, `computeImprovementChecklist()` (separating axis vs weighted overall pts), `CatalogStore.findRelatedLeaner()` (excluding opted-out, `under-review`, and uncontested `critical`/`high`-flagged items), `/privacy` + `/terms` + `/methodology` + `/sitemap.xml` + `/llms.txt` updates, plain-text nominative fair use trademarks, and `node:test` coverage; `P1` defers pipeline-level `packageIdentifier`, opt-in `?include=checklist,related`, and volatile session comparison. Explicit **Non-Goals** exclude server-side secret storage, Web Storage config persistence, LLM inference, live probing of pasted private endpoints, and user accounts.
- **Legal Alignment & Next Steps:** Reconciled with all 6 Legal Hard Blockers (`HB-1`–`HB-6`) and `VP-4` in [02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/02-legal-boundaries.md) (`OQ-1`–`OQ-4` resolved; `VP-1`–`VP-6` flagged for VP sign-off). Ready for Gate 1 approval and Wave 2 (`ux-manager` + `sales-manager`).

---

## 1. Executive Summary & Goal

### 1.1 Problem Statement
`ainfo.dev` already indexes `10,392` MCP servers, Skills, Plugins, and Subagents with deterministic `o200k_base` token counts and static security heuristics, and offers a basic `POST /api/v1/check-stack` endpoint keyed solely by catalog slug. In practice, three friction gaps prevent users and maintainers from acting on this data:
1. **Developers don't know `ainfo.dev` slugs.** They keep real configurations in Claude Desktop / Claude Code (`.mcp.json`), Cursor (`mcp.json`), Antigravity / Windsurf (`mcp_config.json`), or VS Code (`servers`), often mixed with secrets (`env`, `headers`, CLI `--api-key` flags) they must never paste into a third-party server.
2. **Maintainers see a grade without a playbook.** An `/item/:slug` detail page shows score bars and finding codes, but does not translate `src/scorer.ts` and `src/security.ts` thresholds into concrete, point-valued remediation steps.
3. **Heavy entries leave users at a dead end.** Users landing on a 6,000-token MCP or an `Estimated` Grade B/C/D entry have no neutral way to discover lower-token entries from the same provider or topic inside the snapshot.

### 1.2 Target Users
- **Agent Stack Builders (Primary):** Engineers tuning local or team IDE MCP setups who want immediate visibility into combined always-on startup tokens, context-window share, tool-name collisions, and lower-token options without leaking credentials.
- **Extension Maintainers (Secondary):** Authors of MCP servers, Skills, Plugins, and Subagents who land on `/item/:slug` and want deterministic guidance on improving context efficiency, removing the `Estimated` Grade B cap, resolving generic tool collisions, or requesting a re-scan.
- **Automated Agents & API Consumers (Tertiary):** Tooling reading `/llms.txt`, `/sitemap.xml`, and `https://ainfo.dev/mcp` (kept slim at its current startup token baseline).

### 1.3 Baseline & Real-Codebase Constraints
Audited against the current repository before drafting this PRD:
- **Catalog storage (`src/server/catalog-store.ts`):** Local fallback `data/latest/catalog.sqlite` holds `388` rows (legacy schema), while production GCS holds `10,392` rows. `extensions` indexes `kind`, `startup_tokens`, `overall_score`, and `grade`, plus `extensions_fts` (`slug UNINDEXED, name, provider, description, tags, tools_text`, `unicode61`). `remoteUrl`, `sourceUrl`, `registryId`, and `installCommand` live only inside `payload_json`.
- **Missing field note (`src/types.ts`, `src/pipeline/discover.ts`):** `ExtensionRecord` does **not** currently expose a standalone `packageIdentifier` field. Package IDs appear inside `installCommand` (`npx -y ${pkgId}`, `uvx ${pkgId}`, `docker run -i --rm ${pkgId}`) and `registryId`.
- **Provider format note (`src/pipeline/discover.ts:234`):** Newer pipeline runs store full reverse-DNS namespaces in `provider` for MCPs (e.g., `com.cloudflare`, `com.stripe`, `io.github.<user>`), whereas Skills/Plugins/Agents store the GitHub org owner (e.g., `cloudflare`, `stripe`, `anthropics`). Older local rows hold short segments (`agent-bev`, `sh`).
- **Generic hub `sourceUrl` trap:** Many MCP records set `sourceUrl` to `https://registry.modelcontextprotocol.io/v0.1/servers/...` or `https://github.com/modelcontextprotocol/registry`, which are non-specific registry hubs and must never be used for repo-URL matching.
- **Scoring & security (`src/scorer.ts`, `src/security.ts`, `src/constants.ts`):** Efficiency (40%), Security (35%, neutral baseline `76`), Ergonomics (25%); `estimated: true` caps overall score at `82` (Grade `B`); uncontested `critical` finding caps overall score at `45` (Grade `F`); `GENERIC_COLLISION_TOOL_NAMES` contains 20 tool names; `DECLARED_LICENSE` grants `+6` security (`0` penalty when omitted).
- **Security headers & CSP (`src/server/index.ts`):** Strict HTML CSP: `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. All `/audit` scripts must be served from `'self'` (zero inline JS or third-party scripts). `/audit` additionally sets `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, and `Cache-Control: no-store`.
- **Rate limits & CORS (`src/constants.ts`, `src/server/rate-limiter.ts`, `src/server/index.ts`):** `check-stack` bucket allows `30 req/min` per ephemeral daily-rotating HMAC-SHA256 IP key stored only in volatile RAM. `POST /api/v1/check-stack` keeps public `Access-Control-Allow-Origin: *` for CLI/agent scripts, whereas `POST /api/v1/audit-match` enforces strict same-origin `Origin` allowlisting (`isAllowedWaitlistOrigin()` / `ORIGIN_ALLOWLIST`, no `*`).
- **Logging redaction (`src/server/logger.ts`):** `FORBIDDEN_NORMALIZED_KEYS` must be expanded to cover config/credential/descriptor fields (`env`, `environment`, `headers`, `httpheaders`, `args`, `command`, `url`, `serverurl`, `httpurl`, `remoteurl`, `rawconfig`, `rawbody`, `payload`, `body`, `unmatched`, `queries`, `identifiers`, `entries`, `dsn`, `connectionstring`, `credentials`, `creds`, `bearer`, `privatekey`, `accesskey`, `clientsecret`, `filepath`, `cwd`, `homedir`, `username`, `oauth`, `sessiontoken`, `xapikey`, `packageid`, `urloriginpath`).
- **Existing tests (`package.json`):** `9/9` `node:test` tests (`5` in `tests/core.test.mjs`, `4` in `tests/server.test.mjs`), run under Node 22 via `fnm exec --using=22 npm test` (`[P-SW-001]`).
- **Design system (`src/server/ui-html.ts`):** Direction A ("Daylight Utility") with Light + Dark mode (`prefers-color-scheme` + `localStorage`, zero cookies), flat backgrounds, 4px spacing grid, nested radii, no gradients/glows/shadows/left-only card borders, plain sentence-case active-voice copy (`[P-UX-001]` through `[P-UX-009]`).

### 1.4 Success Metrics (KPIs)
All product telemetry uses cookieless, PII-free structured stdout logs (`src/server/logger.ts`) containing aggregate counts only.
- **Activation (`/audit`):** `>= 25%` of `/audit` page views trigger at least one `ainfo.audit_run` event (including one-click "Load sample config" trials) within 30 days post-launch.
- **Match Quality:** `>= 70%` of parsed entries in real-world JSON configs resolve to `exact`, `url`, or `package` confidence (tracked via aggregate `matchedCount / parsedCount` and `fuzzyCount`).
- **Safety Guarantee (Zero Secret Leaks):** `0` incidents of raw config text, `env`/`headers` payloads, secret CLI flag values, slugs, URLs, or package IDs appearing in server logs or network request bodies sent to `/api/v1/audit-match`.
- **Actionability (`/item/:slug`):** Measurable click-through on `/dispute` re-scan links and "Copy badge markdown" from pages displaying the improvement checklist, plus zero increase in maintainer disputes alleging unfair/disparaging recommendations.
- **Performance & Reliability:** `p95` server latency `< 50 ms` for `POST /api/v1/audit-match` (40 entries against 10,392-row catalog) and `< 10 ms` for `findRelatedLeaner(item, 4)`. `MCP_TOOLS` startup tokens remain unchanged from baseline.

---

## 2. In-Scope Requirements

### 2.1 Prioritization Summary

| Priority | Capability | Pillar |
| --- | --- | --- |
| **P0** | Dedicated SSR `/audit` route linked from header & homepage hero sub-links (plain-text nominative fair use, `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`) | Pillar 1 |
| **P0** | 100% client-side allowlist parser (JSON, JSONC, plain list, local `.json` `<input type="file">`) & secret/path/private-host/entropy stripper incl. CLI `args` | Pillar 1 |
| **P0** | **Two-step explicit submit** (zero auto-submit on paste): pre-paste notice, live sanitized preview pill, expandable exact JSON payload, per-row opt-out checkboxes, `"Audit sanitized stack"` + `"Clear input"` (volatile JS memory only) | Pillar 1 |
| **P0** | Same-origin `POST /api/v1/audit-match` (`ORIGIN_ALLOWLIST`, no `*`) with fail-closed validation (`<= 32 KB`, `<= 40` entries, static `400` errors, `no-store`, `check-stack` bucket) & `logger.ts` redaction expansion | Pillar 1 |
| **P0** | In-memory normalized lookup index + `CatalogStore.matchConfigEntries()` (`exact`, `url`, `package`, `name-fuzzy`) | Pillar 1 |
| **P0** | Audit report: startup tokens (`~`), context window (`128k`/`200k`/`1M`), illustrative cost/1k turns, stack grade, collisions, swap hints, secret-free Markdown export (`unmatched` omitted by default) | Pillar 1 |
| **P0** | Pure deterministic `computeImprovementChecklist(item)` (axis pts vs weighted overall pts, non-guarantee notice, `/dispute` link) + UI on `/item/:slug` | Pillar 2 |
| **P0** | `CatalogStore.findRelatedLeaner(item, limit = 4)` (Tier 1 curated cross-map + Tier 2 safe FTS5; excludes opted-out, `under-review`, uncontested `critical`/`high`) & neutral UI | Pillar 3 |
| **P0** | `/privacy`, `/terms`, `/methodology`, `/sitemap.xml`, and `/llms.txt` updates; `/mcp` schema untouched; `ainfo.audit_run` aggregate telemetry; `node:test` suite | Pillar 4 |
| **P1** | Add explicit normalized `packageIdentifier` column/field in pipeline snapshot (`src/pipeline/discover.ts` + `src/types.ts`) | Pillar 1 |
| **P1** | Optional `?include=checklist,related` read-only query flag on `GET /api/v1/items/:slug` (default-off for payload stability) | Pillar 2 & 3 |
| **P1** | In-session before-and-after stack diff kept **strictly in volatile JS memory** (cleared on tab close; zero Web Storage persistence) | Pillar 1 |
| **P1** | User-editable `name-fuzzy` resolution picker (search catalog inline to swap a fuzzy suggestion for another entry) | Pillar 1 |
| **P1** | Downloadable audit report `.md` file + CI GitHub Action PR token-budget check integration (ties into existing waitlist) | Pillar 4 |

---

### 2.2 Pillar 1: Dedicated `/audit` Paste-Your-Config Stack Auditor (`P0`)

#### User Stories
- **US-1.1 (P0):** As an engineer using Claude Code, Claude Desktop, Cursor, Windsurf, Antigravity, or VS Code, I want to paste my MCP config JSON (even with JSONC comments or trailing commas) into `/audit` and see total startup tokens, context-window share, cost per 1,000 turns, and tool collisions without transmitting any secrets.
- **US-1.2 (P0):** As a developer exploring `ainfo.dev` for the first time, I want to click "Load sample config" to run a realistic audit immediately without locating a local config file.
- **US-1.3 (P0):** As a security-conscious user, I want to inspect the exact sanitized descriptors that will leave my browser and confirm zero `env`, `headers`, tokens, query strings, or CLI secret flag values are transmitted.
- **US-1.4 (P0):** As a user auditing a quick list, I want to paste plain newline- or comma-separated slugs, GitHub repo URLs, npm/PyPI package names, or remote MCP endpoint URLs.
- **US-1.5 (P0):** As a team lead, I want to copy a secret-free Markdown audit summary for a PR comment or Slack thread.

#### Supported Input Formats (Plain-Text Nominative Fair Use Only — Zero Third-Party Logos, `HB-6`)
1. **Claude Desktop / Claude Code (`.mcp.json`):** `{ "mcpServers": { "<key>": { "command": "...", "args": [...], "env": {...} } } }` or `{ "type": "http" | "sse", "url": "...", "headers": {...} }`.
2. **Cursor (`mcp.json`)** *(never `"Cursor AI"` or `"Cursor Code"`)* and **mcp.json format for VS Code / GitHub Copilot** *(never prefix product name with `"VS Code"`)*: `{ "mcpServers": { ... } }` or `{ "servers": { "<key>": { "type": "...", "url": "...", "command": "...", "args": [...], "env": {...}, "envFile": "...", "headers": {...} } } }`.
3. **Google Antigravity / Windsurf (`mcp_config.json`):** `{ "mcpServers": { "<key>": { "serverUrl": "...", "httpUrl": "...", "url": "...", "command": "...", "args": [...], "headers": {...}, "env": {...} } } }` *(Windsurf owned by Cognition AI, Inc. if owners are enumerated in legal notices)*.
4. **Single server snippet or JSON array:** A bare object with `command`/`url`/`serverUrl`/`httpUrl` keys (auto-wrapped as 1 entry), or an array of plain strings.
5. **Local `.json` file selection:** Optional `<input type="file" accept=".json,.txt">` / drag-drop read strictly locally via `FileReader` (`<= 256 KB`). **Never** use `navigator.clipboard.readText()`.
6. **JSONC tolerance:** Strip single-line `// ...` comments (outside string literals), block `/* ... */` comments (outside string literals), and trailing commas before `}` or `]` via a dedicated zero-dependency browser tokenizer (never `eval` or `new Function`).
7. **Plain text list:** Newline- and/or comma-separated entries containing `ainfo.dev` slugs (`^[a-z0-9][a-z0-9-]{1,119}$`), `https://ainfo.dev/item/<slug>` URLs, public GitHub repo URLs (`https://github.com/owner/repo`), public remote MCP URLs, npm packages (`@scope/pkg` or `pkg`), PyPI packages, or OCI image references (`ghcr.io/org/image`). Reject `.env` assignment lines (`^[A-Za-z_][A-Za-z0-9_]*=`). Ignore blank lines and `#` / `//` comment lines.

#### Client-Side Parsing, Two-Step Submit & Secret-Stripping Specification (`HB-1`, `HB-2`)
Executed **100% in browser JS** (served from `'self'`, e.g., `/audit.js`, zero inline scripts) inside **volatile JS memory only** (never write pasted configs, sanitized entries, or results to `localStorage`, `sessionStorage`, `IndexedDB`, cookies, or URL query/fragment; `ainfo-theme` remains the sole `localStorage` key):
- **Zero auto-submit on paste:** Never invoke `fetch()` inside `input`, `paste`, or `change` handlers. Users inspect the sanitized preview first, can uncheck individual rows (e.g., proprietary internal aliases), and must click the explicit primary CTA **`"Audit sanitized stack"`** (confirmation toast: `"Audited N sanitized entries"`). Provide a **`"Clear input"`** button that wipes all volatile JS state immediately.
- **Pre-paste privacy notice (mandatory, directly above `<textarea>`):** *"Processed locally in your browser. Passwords, API keys, env, headers, URL query parameters, local file paths, and private hostnames are stripped before you choose to send anything. Do not paste production secrets. Only the sanitized lookup preview below is sent when you click Audit sanitized stack. Nothing is logged or saved."*
- **Allowlist structural extraction (drop everything else immediately):** For JSON objects (`mcpServers`, `servers`), extract **only** `{ command, args, url | serverUrl | httpUrl }`. Unconditionally **discard** all other keys (case-insensitive, normalized by stripping `-` and `_`): `env`, `environment`, `envfile`, `headers`, `header`, `httpheaders`, `authorization`, `auth`, `authentication`, `oauth`, `token`, `accesstoken`, `refreshtoken`, `idtoken`, `bearer`, `apikey`, `key`, `clientsecret`, `clientid`, `secret`, `password`, `passwd`, `pwd`, `credential`, `credentials`, `creds`, `cookie`, `cookies`, `session`, `sessionid`, `signature`, `privatekey`, `cert`, `certificate`, `pem`, `tls`, `proxy`, `dsn`, `connectionstring`, `cwd`, `inputs`.
- **URL sanitization & private/local host blocking:**
  - Parse via `new URL()`. Allow `http:` / `https:` only (reject `javascript:`, `file:`, `data:`).
  - **Strip** `username`, `password` (`user:pass@`), `?query` string, and `#hash` fragment. Retain only `origin + normalizedPathname` (lowercase host, strip default `:80`/`:443`, trim trailing slash unless root `/`).
  - **Block non-public/local hostnames** from outbound requests (keep offline with notice `"Private or local endpoint kept offline"`): `localhost`, single-label intranet hostnames (no dot), `*.local`, `*.internal`, `*.corp`, `*.lan`, `*.home`, `*.ts.net`, IPv4 loopback/private/link-local/CGNAT (`127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `100.64-127.*`, `0.*`), IPv6 loopback/ULA/link-local (`::1`, `fc00::/7`, `fe80::/10`).
  - Strip URL path segments containing secret prefixes, UUIDs, or high-entropy/hex tokens (`>= 24` chars).
- **CLI `args` sanitization (critical):** Never transmit raw `args` arrays. Extract only the candidate package identifier or public remote endpoint URL from recognized runners (`npx`, `npm exec`, `pnpx`, `bunx`, `uvx`, `uv run`, `pipx run`, `docker run`, `podman run`, `mcp-remote`, `node`, `python`, `python3`), **and drop/strip**:
  - Flag + value pairs (`--flag=value` and `--flag value`): `-e`, `--env`, `--env-file`, `--token`, `--api-key`, `--apikey`, `--auth`, `--authorization`, `--bearer`, `--bearer-token`, `--secret`, `--password`, `--pass`, `-p`, `--key`, `--header`, `-H`, `--cookie`, `--dsn`, `--database-url`, `--connection-string`, `--access-token`, `--client-secret`, `--client-id`, `--pat`, `--session`, `--cert`, `--ca-cert`, `--private-key`, `--proxy`, `--basic-auth`, `--config`, `--cwd`, `--root`, `--dir`, `--project`, `-v`, `--volume`, `--mount`.
  - Any positional `args` token matching `^[A-Za-z_][A-Za-z0-9_]*=` or containing secret/connection keywords (`token|key|secret|pass|auth|bearer|cookie|dsn|connection`).
  - Local OS filesystem paths (`/Users/...`, `/home/...`, `/root/...`, `/var/...`, `/tmp/...`, `/opt/...`, `C:\Users\...`, `\\server\share\...`, `~/...`, `file:///...`).
- **Final fail-closed secret-prefix & entropy gate (applied to every outbound field AND display label):**
  - Known secret prefixes: `sk-` (`sk-proj-`, `sk-ant-`, `sk-live-`, `sk-test-`), `pk_live_`, `pk_test_`, `rk_live_`, `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `glpat-`, `xox[baprs]-`, `xapp-`, `AIza`, `AKIA`, `ASIA`, `ABIA`, `ACCA`, `ya29.`, `eyJ` (JWT), `npm_`, `pypi-`, `hf_`, `re_`, `whsec_`, `fc-`, `tvly-`, `pplx-`, `gsk_`, `csk-`, `sq0atp-`, `sq0csp-`, `SG.`, `-----BEGIN`, `Bearer `, `Basic `, URI `://user:pass@`, `postgres(ql)?://`, `mysql://`, `mongodb(\+srv)?://`, `redis://`, `amqp://`, and `KEY=VALUE`.
  - High-entropy strings: any contiguous token `>= 24` chars with mixed character classes and Shannon entropy `>= 3.5` bits/char (excluding verified `github.com` / npm scoped package shapes), or hex strings `>= 32` chars.
  - Mask secret-like server key names locally as `server-<index>` (incrementing `redactedCount` without ever echoing the stripped value in UI, toast, payload, or `console.error`). Omit `name` from the outbound payload when `slug`, `packageId`, or `urlOriginPath` already exists (or keep behind per-row checkbox opt-out).
- **Sanitized outbound descriptor (`SanitizedAuditEntry`):** Strictly limited to:
  ```ts
  {
    id: string;              // Client-generated local key e.g. "e0".."e39" (never arbitrary pasted text)
    name?: string;           // Sanitized display label, <= 80 chars, secret-masked
    slug?: string;           // Candidate ainfo.dev slug, <= 120 chars
    urlOriginPath?: string;  // https://host/path (public host, no creds/query/hash), <= 200 chars
    packageId?: string;      // Normalized npm/PyPI/OCI package id, <= 160 chars
    repo?: string;           // owner/repo (lowercase GitHub repo only), <= 140 chars
  }
  ```
- **Transparent Preview Pill:** Updates locally before any network call: e.g., `"0 secrets sent. Ready to match 6 sanitized entries (14 secret fields and values stripped, 1 local endpoint kept offline)."` Includes an expandable `"Preview outbound payload"` view showing the exact JSON payload to be POSTed, plus per-row checkboxes to omit entries before clicking **`"Audit sanitized stack"`**.

#### Server-Side Endpoint: `POST /api/v1/audit-match`
- Keep `POST /api/v1/check-stack` intact with public `Access-Control-Allow-Origin: *` for existing slug-only CLI/agent callers.
- **Strict same-origin CORS & security headers (`HB-2`):**
  - Enforce `isAllowedWaitlistOrigin(req)` (`ORIGIN_ALLOWLIST` / `https://ainfo.dev`, `https://www.ainfo.dev`, plus localhost in non-prod) — **no `Access-Control-Allow-Origin: *`**, always include `Vary: Origin`. Reject disallowed/missing browser `Origin` with `403`.
  - Set `Cache-Control: no-store` and `Referrer-Policy: no-referrer` on responses.
  - On `GET /audit`, keep `HTML_CSP` (`script-src 'self'`, `connect-src 'self'`), add `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, and `Cache-Control: no-store`.
- **Fail-closed request guards:**
  - Body size cap: `<= 32 * 1024` bytes (`413 Payload too large` with `Connection: close`).
  - `Content-Type` must include `application/json` (`400`).
  - Wrap `JSON.parse` locally and return static `{ error: 'Invalid JSON body' }` (`400`) — **never** echo `SyntaxError.message` or raw body slices to HTTP responses or `logEvent()`.
  - Top-level body must be a plain object with ONLY allowed keys: `entries` (required array, `1..40` items; reject `> 40` with explicit `400`), optional `contextWindow` (`128000 | 200000 | 1000000`, default `200000`).
  - Each entry must be a plain object containing **only** allowlisted keys (`id`, `name`, `slug`, `urlOriginPath`, `packageId`, `repo`). If **any** forbidden/unexpected key appears anywhere in the JSON tree (case-insensitive normalized: `mcpservers`, `servers`, `env`, `environment`, `headers`, `httpheaders`, `auth`, `authorization`, `oauth`, `bearer`, `token`, `accesstoken`, `refreshtoken`, `apikey`, `key`, `secret`, `clientsecret`, `password`, `passwd`, `pwd`, `cookie`, `cookies`, `session`, `credentials`, `creds`, `dsn`, `connectionstring`, `privatekey`, `cert`, `certificate`, `tls`, `proxy`, `args`, `command`, `url`, `serverurl`, `httpurl`, `remoteurl`, `cwd`, `rawconfig`), reject with `400` (`{ error: 'Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only.' }`).
  - Re-sanitize allowed descriptor fields server-side (drop URL creds/query/fragment, private/local hostnames, OS paths, secret-prefix/high-entropy strings; never reflect dropped strings in responses or `unmatched`).
  - Rate limit: share `check-stack` bucket (`30 req/min` per ephemeral HMAC IP key) and return standard `X-RateLimit-*` / `Retry-After` headers (`429`).
  - Catalog unavailable: `503` `{ error: 'Catalog temporarily unavailable' }`.
- **Zero-PII telemetry & `logger.ts` hardening (`HB-2`):** Expand `FORBIDDEN_NORMALIZED_KEYS` in `src/server/logger.ts` with `env`, `environment`, `headers`, `httpheaders`, `args`, `command`, `url`, `serverurl`, `httpurl`, `remoteurl`, `rawconfig`, `rawbody`, `payload`, `body`, `unmatched`, `queries`, `identifiers`, `entries`, `dsn`, `connectionstring`, `credentials`, `creds`, `bearer`, `privatekey`, `accesskey`, `clientsecret`, `filepath`, `cwd`, `homedir`, `username`, `oauth`, `sessiontoken`, `xapikey`, `packageid`, `urloriginpath`. Emit `ainfo.audit_run` with aggregate fields ONLY: `{ route: 'audit', entryCount, exactCount, urlCount, packageCount, fuzzyCount, unmatchedCount, collisionCount, hasEstimated, stackGrade, contextWindow, durationMs }`. Never log `id`, `name`, `slug`, `urlOriginPath`, `packageId`, `repo`, or raw pasted input.

#### Deterministic Matching Pipeline (`CatalogStore.matchConfigEntries()`)
Build an in-memory normalized lookup index inside `CatalogStore.swapDatabase()` (skipping all opted-out entries via `isSlugOptedOut()` and `isOptedOutCandidate()`), invalidated automatically on snapshot reload:

1. **Priority 1 (`confidence: 'exact'`):**
   - Exact lowercase match against indexed `slug` (also stripping optional `https://ainfo.dev/item/` prefix client-side).
   - Exact lowercase match against indexed `registryId` (e.g., `com.cloudflare/mcp-server-cloudflare`).
2. **Priority 2 (`confidence: 'url'`):**
   - Exact match against normalized `remoteUrl` (`origin + pathname`, trailing slash trimmed).
   - Exact match against normalized `github.com/owner/repo` derived from `sourceUrl`, **explicitly excluding** non-specific registry hub URLs (`github.com/modelcontextprotocol/registry`, `registry.modelcontextprotocol.io`).
   - If a repo hosts multiple entries (e.g., a monorepo of skills/MCPs), prefer exact `name`/`slug` tie-break; if ambiguous across `> 1` distinct records, return the best-matching record or emit `confidence: 'name-fuzzy'` with a note.
3. **Priority 3 (`confidence: 'package'`):**
   - Exact match against normalized package IDs extracted from catalog `installCommand` (and `registryId` when matching package pattern):
     - npm: strip runner flags (`npx -y`, `--yes`, `-p`), strip version tag (`@latest`, `@1.2.3`, preserving leading `@scope/`), lowercase.
     - PyPI: strip `uvx`, `pipx run`, extras `[...]`, and version specifiers (`==`, `>=`, `@`); apply PEP 503 normalization (`[-_.]+` → `-`, lowercase).
     - OCI: strip `docker run ...`, image `:tag` and `@sha256:...`, lowercase `registry/namespace/repo`.
4. **Priority 4 (`confidence: 'name-fuzzy'`):**
   - Only when Priorities 1 to 3 miss. Run a safe, parameterized FTS5 query against `extensions_fts` using sanitized tokens (`>= 2` chars, max 4 tokens, stripping FTS5 operators/quotes, stopping generic tokens like `mcp`, `server`, `local`, `remote`, `stdio`).
   - Match **only** when the entry has meaningful descriptive tokens (never run fuzzy match on bare `"server"`, `"mcp"`, or `"server-1"`).
   - Return `confidence: 'name-fuzzy'` with **opt-in inclusion**: excluded from automatic stack totals and stack grade until the user clicks `"Include in total"` so a false guess never corrupts a user's audit!
5. **Unmatched:** Return entry `id` and sanitized label with neutral status (`"Not found in current snapshot"`). Never distinguish or reveal whether an entry was opted out vs simply absent (consistent with `/dispute` privacy policy).

#### Actionable Audit Output
- **Summary metrics strip:**
  - Total always-on startup tokens (prefixed with `~` and `"includes estimated entries"` note whenever any included match has `estimated === true`).
  - Context-window share (`%`) against a selectable switcher (`128k`, `200k` default, `1M`) plus a quiet inline progress bar (no gradients/glows).
  - Illustrative input cost per 1,000 turns (Sonnet / Opus, excluding prompt caching, matching `estimateCostPer1kTurns()`).
  - Stack Grade (`A+` to `F`) computed with the exact same `checkStack()` formula (`stackScore` deductions for startup tokens, total tools, and collisions).
- **Per-entry matched table/list:** Name (linking to `/item/:slug`), `kind`, `transport`, `startupTokens` (`~` when estimated), `Measured` / `Estimated` / `Self-measured` / `Under review` badge, `securityScore/100`, `grade`, match confidence tag (`Exact`, `URL`, `Package`, `Needs confirmation`).
- **Needs confirmation (fuzzy) section:** Separate calm section listing `name-fuzzy` candidates with `"Include in total"` / `"Ignore"` toggles (client-side recalculation, zero extra network call needed since each candidate carries its metrics!).
- **Unmatched section:** Lists sanitized unmatched entries with a direct link to `/dispute` or `/methodology` explaining why local/private/custom servers are not in the public snapshot.
- **Optimization opportunities:** Neutral, deterministic callouts derived from included matches:
  - Heaviest contributor (% share of total startup tokens).
  - Detected generic/overlapping **tool-name collisions** across enabled servers (listing tool name + colliding entry names).
  - Lower-token related entries (reusing `findRelatedLeaner(item, 2)` with the exact same neutral disclaimer and `Measured`/`Estimated` labels).
  - Local STDIO count note (noting host process execution vs hosted HTTPS transport).
  - Count of `Estimated` entries in the stack (explaining `~2.4x` metadata heuristic).
- **Copyable Markdown Summary (`VP-4`):** One-click button `"Copy markdown summary"` (toast: `"Markdown summary copied"`). Output is generated strictly client-side from sanitized labels + catalog metadata — **guaranteed zero secrets, zero `env`/`headers`/`args`, zero query strings** — **omits `unmatched` entries by default** (preventing accidental disclosure of internal private server names in public PRs/issues), provides an unchecked-by-default opt-in checkbox `"Include unmatched entry labels"` with a brief warning, and appends `"Generated locally via ainfo.dev automated static snapshot (YYYY-MM-DD). Not a security audit."`

#### Acceptance Criteria (`P0`)
- **`AC-1.1`:** `GET /audit` returns HTTP `200` SSR HTML in both Light and Dark mode with `Content-Security-Policy` (`script-src 'self'`, `connect-src 'self'`), `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, `Cache-Control: no-store`, canonical URL `https://ainfo.dev/audit`, plain-text nominative fair use format names (zero third-party logos; strictly `"Cursor"`), inline pre-paste privacy notice directly above `<textarea>`, and header/hero links from `/` plus header link from `/item/:slug`.
- **`AC-1.2`:** Client parser successfully extracts entries from Claude `.mcp.json`, Cursor `mcp.json` (including `//` comments, `/* */` block comments, and trailing commas), Google Antigravity / Windsurf `mcp_config.json` (`serverUrl`/`httpUrl`), `mcp.json` for VS Code / GitHub Copilot (`servers`), bare single-server objects, local `.json` `<input type="file">` (`FileReader`, zero `clipboard.readText()`), and plain newline/comma lists (rejecting `.env` `KEY=VALUE` lines). **Zero `fetch()` calls occur on paste/input/drop**; submission runs only on clicking `"Audit sanitized stack"`.
- **`AC-1.3`:** Secret/PII-stripping verification test: pasting a JSON config containing `env`, `headers`, `Authorization: Bearer`, URL `https://user:pass@example.com/mcp?api_key=abc#frag`, private/local hosts (`localhost`, `192.168.1.10`, `mcp.corp`, `internal.local`), OS paths (`/Users/jane/...`, `C:\Users\jane\...`), known prefixes (`sk-`, `ghp_`, `xoxb-`, `AIza`, `AKIA`, `eyJ`, PEM), high-entropy tokens (`>= 24` chars, entropy `>= 3.5`), and secret `args` (`--token`, `--api-key`, `-e SECRET=s3`, `--header`, DSNs) produces an outbound JSON body with **zero** sensitive bytes while still extracting valid public packages/URLs. Zero writes occur to `localStorage`/`sessionStorage`/`IndexedDB`/cookies/URL params.
- **`AC-1.4`:** Server-side fail-closed test: `POST /api/v1/audit-match` returns `403` for disallowed/missing browser `Origin` (no `Access-Control-Allow-Origin: *`, `Vary: Origin`); returns `400` with static non-echoing message on malformed JSON (`SyntaxError.message` never echoed or logged), forbidden raw-config/credential keys (`mcpServers`, `servers`, `env`, `headers`, `args`, `command`, `url`, `serverUrl`, `authorization`, `token`, `secret`, `password`, etc.), or `> 40` entries; returns `413` for bodies `> 32 KB`; returns `429` with `Retry-After` after exceeding `check-stack` bucket (`30 req/min`); returns `503` when catalog is unavailable; always sends `Cache-Control: no-store`.
- **`AC-1.5`:** Logging audit test: calling `POST /api/v1/audit-match` emits `ainfo.audit_run` JSON containing only aggregate counts/grade/contextWindow/durationMs — **zero** slugs, URLs, package IDs, entry names, or raw strings — and `src/server/logger.ts` strips every newly added key in `FORBIDDEN_NORMALIZED_KEYS`.
- **`AC-1.6`:** Matching priority test: exact slug/registryId returns `confidence: 'exact'`; normalized remote URL (ignoring trailing slash/case) and non-hub GitHub repo return `confidence: 'url'`; npm/PyPI/OCI package IDs (ignoring version tags, `@latest`, PEP 503 `-`/`_`/`.`, `npx -y`, `uvx`) return `confidence: 'package'`; hub URLs (`github.com/modelcontextprotocol/registry`, `registry.modelcontextprotocol.io`) do **not** falsely match unrelated entries; FTS5 fallback returns `confidence: 'name-fuzzy'` and is **excluded** from initial totals until toggled on by the user.
- **`AC-1.7`:** Opt-out integrity test: an opted-out slug/repo/domain/registryId never matches via any priority tier (returns unmatched with neutral copy and zero opt-out disclosure).
- **`AC-1.8`:** "Load sample config" populates a clearly synthetic multi-server config (public catalog entries, `example.com` / `YOUR_API_KEY_HERE` placeholder demonstrating local stripping — **no** looks-real `sk-proj-...` key strings) so visitors see the live preview pill and click `"Audit sanitized stack"` in one step.
- **`AC-1.9`:** Context-window switcher (`128k`, `200k`, `1M`) recalculates `%` share live without re-fetching. Copying the Markdown report omits `unmatched` entries by default (behind unchecked opt-in toggle), contains zero secrets, marks `~` / `(est.)` when mixed with estimated entries, and includes the heuristic disclaimer + snapshot date.
- **`AC-1.10`:** Existing `POST /api/v1/check-stack` continues to pass all existing tests unchanged with public CORS `*` for CLI/agent scripts.

---

### 2.3 Pillar 2: Auto-Generated "How to Improve This Score" Checklist (`/item/:slug`, `P0`)

#### User Stories
- **US-2.1 (P0):** As an extension maintainer viewing my `/item/:slug` page, I want an exact, zero-LLM checklist showing why points were deducted in Efficiency, Ergonomics, Security, or the `Estimated` cap, with realistic point impact per action.
- **US-2.2 (P0):** As a maintainer of an already `A+` extension with zero actionable deductions, I want a clean confirmation state with badge/monitoring links rather than noisy filler advice.
- **US-2.3 (P0):** As a maintainer with a contested (`under-review`) static finding, I want the checklist to reflect the pending review neutrally rather than accusing me of unsafe code.

#### Pure Deterministic Function: `computeImprovementChecklist(item: ExtensionRecord)`
Place pure logic in a standalone module (e.g., `src/recommendations.ts`, imported by `src/server/ui-html.ts` and `tests/core.test.mjs`) with zero HTML/IO dependencies. Each item returns:
```ts
export interface ImprovementStep {
  id: string;
  category: 'measurement' | 'efficiency' | 'ergonomics' | 'security' | 'metadata';
  title: string;                 // Plain, sentence-case, active-voice action
  detail: string;                // Concrete metric & target threshold from scorer.ts/security.ts
  categoryDelta: number;         // e.g. +6, +12, +14, 0 (note/cap lift)
  estimatedOverallDelta: number; // Weighted delta (0.40 eff / 0.35 sec / 0.25 erg), rounded
  cappedBy?: 'estimated' | 'critical';
  status: 'actionable' | 'under-review' | 'info';
  actionHref?: string;           // e.g. /dispute?slug=... or #badge-h
  actionLabel?: string;          // Verb+outcome CTA
}

export interface ImprovementChecklist {
  isOptimal: boolean;            // True when grade === 'A+' && zero actionable steps
  currentGrade: Grade;
  currentScore: number;
  capNotice: string | null;      // Explains active 82 (Estimated) or 45 (Critical) cap
  steps: ImprovementStep[];      // Ordered by estimatedOverallDelta DESC, cap lifts first
}
```

#### Exact Rule Mapping (Grounded in `src/scorer.ts` & `src/security.ts`)

| Condition | Category | Axis Delta | Weighted Overall Impact (`0.40`/`0.35`/`0.25`) | Neutral Action Guidance |
| --- | --- | --- | --- | --- |
| `item.estimated === true` | `measurement` | Lifts `82` (`B`) cap only | Enables Grade `A`/`A+` **only if** no `critical` `45` cap is active | Expose unauthenticated read-only `initialize` + `tools/list` on HTTPS, or request a re-scan via `/dispute`. Explicitly note lifting `82` does **not** lift any active `45` critical-finding cap. |
| Uncontested `critical` finding (`PROMPT_INJECTION_OVERRIDE` or `HIDDEN_UNICODE_CHARS`) | `security` | `+40` or `+45` Security; lifts `45` cap | `~+14` to `~+15.8` plus cap lift | Static regex matched phrasing or invisible characters (may occur in docs/fixtures). Inspect upstream source or contest via `/dispute`. |
| Contested (`under-review`) finding in `item.reviewStatus.findingCodes` | `security` | Pending review | `0` (pending) | Status `under-review`: `"Finding under maintainer review since <date>. Outcome pending."` Link to `/dispute`. |
| `kind === 'mcp'` and `startupTokens > 350` | `efficiency` | Next tier step (`<=1500: 78`, `<=700: 90`, `<=350: 100`) | `delta * 0.40` (rounded to `0.1`) | Show current `startupTokens` and `avgTokensPerTool`; suggest trimming verbose tool descriptions or splitting optional tools to hit the next threshold tier. |
| `kind !== 'mcp'` and `startupTokens > 80` | `efficiency` | `min(25, round((startupTokens - 80) / 10))` Efficiency | `delta * 0.40` (up to `~+10`) | Shorten frontmatter `name`/`description` to `<= 80` idle tokens (progressive disclosure). |
| `kind !== 'mcp'` and `activationTokens > 800` | `efficiency` | `+4` (`>800`), `+10` (`>1500`), `+18` (`>3000`), `+30` (`>5000`) Efficiency; `+20` Ergonomics if `>5800` | `delta * 0.40` (`~+1.6` to `~+12`), plus `~+5` if `>5800` | Move verbose reference sections into linked sub-files to stay below the next threshold (and away from the `~6,500`-token 24 KB rule cap). |
| `collisionTools.length > 0` | `ergonomics` | `+6` Ergonomics per tool (max `+24`) | **`+1.5` per tool** (max **`+6.0`** overall) | List exact generic names (e.g., `search`, `list`, `get`) and suggest adding a provider prefix (`myservice_search`). |
| `kind === 'mcp'` and `toolCount > 20` | `ergonomics` | `+12` (`>20`), `+22` (`>35`), `+35` (`>60`) Ergonomics | `+3.0`, `+5.5`, `+8.8` overall | Show current tool count; recommend consolidating overlapping operations or offering scoped server profiles (`<= 12` tools earns `+8` Ergonomics / `+2.0` overall). |
| Missing/invalid SPDX license (`!license` or `NOASSERTION`) | `security` | **`+6` Security** (`0` current penalty) | **`~+2.1` overall** | Add an SPDX `license` field in frontmatter or repository metadata (no penalty currently applied; `+6` Security rubric bonus when declared). |
| `transport === 'stdio'` | `security` | `+18` Security swing vs HTTPS (`-12` vs `+6`) | `~+6.3` overall | Neutral trade-off note: local STDIO runs with host process access; hosted HTTPS MCPs run remotely (deployment choice, not `"STDIO is unsafe"`). |
| `findings` includes `INSECURE_HTTP_ENDPOINT` | `security` | `+20` Security | `~+7.0` overall | Serve the remote MCP endpoint over HTTPS instead of plain HTTP. |
| `findings` includes `BUNDLED_SCRIPTS` | `security` | `+8` Security | `~+2.8` overall | Pure markdown Skills receive no script penalty; if helper scripts under `scripts/` are required, keep them minimal and documented. |
| Uncontested `high`/`medium` static findings (`PIPE_TO_SHELL`, `SENSITIVE_CREDENTIAL_PATH`, `DESTRUCTIVE_RM_RF`, `OBFUSCATED_BASE64_EXEC`, `TLS_OR_HOOK_BYPASS`) | `security` | `+10` to `+25` Security | `~+3.5` to `~+8.8` overall | Neutral message noting regex may match benign docs/installers; inspect context or contest via `/dispute`. |
| Missing description or missing `sourceUrl` | `metadata` | `+18` or `+12` Ergonomics | `+4.5` or `+3.0` overall | Add a concise description and public repository URL in registry metadata. |

**Mandatory checklist subtext (`HB-5`):** *"Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety."*

*(Cap note: when `item.estimated === true` or an uncontested `critical` finding is active, display `capNotice` explaining why individual sub-score gains may not raise the headline grade until the cap condition is cleared — and explicitly state that lifting the `82` `Estimated` cap does not lift the `45` critical-finding cap.)*

#### Acceptance Criteria (`P0`)
- **`AC-2.1`:** `computeImprovementChecklist()` is a pure deterministic function producing identical output for identical input with zero LLM/network calls, consuming shared constants from `src/scorer.ts`/`src/security.ts`.
- **`AC-2.2`:** An `Estimated` MCP with `overallScore === 82` emits a `measurement` step explaining the `82` (`Grade B`) cap, explicitly noting it does not lift any `45` (`critical`) cap, and linking to `/dispute?slug=...`.
- **`AC-2.3`:** An MCP with `collisionTools: ['search', 'list']` lists both tool names verbatim and displays **`+12` Ergonomics (about `+3` overall)** (capped at `+24` Ergonomics / `+6` overall).
- **`AC-2.4`:** A Skill with `activationTokens: 6100` surfaces exact efficiency tiers (`>800: -4`, `>1500: -10`, `>3000: -18`, `>5000: -30` Efficiency = `~+12` overall) and the `>5800` Ergonomics rule-truncation threshold (`-20` Ergonomics = `+5` overall).
- **`AC-2.5`:** Missing license emits an informational/actionable **`+6` Security (about `+2.1` overall)** step noting **zero** current penalty, matching `SECURITY_RULES_DOC` (`LICENSE_OMITTED = 0`, `DECLARED_LICENSE = +6`).
- **`AC-2.6`:** A contested (`under-review`) critical finding renders as `status: 'under-review'` with neutral pending phrasing and **no** accusation or removal demand.
- **`AC-2.7`:** An `A+` extension with zero actionable deductions renders a concise optimal state with README badge copy link and `/methodology` reference (no empty checklist or fake steps).
- **`AC-2.8`:** `/item/:slug` displays the mandatory non-guarantee / non-certification subtext (`HB-5`) and includes direct links to `#badge-h` and pre-filled `/dispute?slug=...&version=...&source=...`.

---

### 2.4 Pillar 3: Neutral "Related Lower-Token Entries" (`/item/:slug`, `P0`)

#### User Stories
- **US-3.1 (P0):** As a developer viewing a high-token MCP server (`>= 1,500` startup tokens, Grade `C`/`D`/`F`, or `Estimated`), I want to see up to 4 neutral, lower-token entries from the same curated provider or topic so I can evaluate progressive-disclosure options.
- **US-3.2 (P0):** As an extension author, I want any comparison referencing my extension to be strictly factual, non-disparaging, and explicitly labeled as automated metadata/keyword matching (not an endorsement or guarantee of parity).

#### Deterministic Selection Algorithm: `CatalogStore.findRelatedLeaner(item, limit = 4)`
1. **Trigger criteria (SSR & `/audit`, `HB-4`):**
   - Render section when `item.startupTokens >= 1500` OR `item.grade` is `'C' | 'D' | 'F'` (excluding when the sole cause is a contested/`under-review` security finding!) OR `item.estimated === true`.
   - **Never** trigger the `"Related lower-token entries"` section solely because of a contested / `under-review` security flag.
   - Hide the entire section cleanly (zero heading or empty box) if `findRelatedLeaner()` returns `[]`.
2. **Global exclusions (applied to both tiers, `HB-4`):**
   - Exclude `candidate.slug === item.slug`.
   - Exclude opted-out items (`isSlugOptedOut()` / `isOptedOutCandidate()`).
   - Exclude any candidate with **`reviewStatus?.status === 'under-review'`**.
   - Exclude any candidate with an **uncontested `critical` or `high`** static security finding.
   - Require `candidate.startupTokens < item.startupTokens`.
   - Strictly zero paid placement, sponsored slots, or boost for waitlisters.
3. **Tier 1 — Same Verified/Curated Provider First:**
   - Match candidates belonging to the same provider/repo using:
     1. Exact normalized GitHub `owner/repo` extracted from `sourceUrl` (excluding hub URLs like `github.com/modelcontextprotocol/registry`).
     2. Exact case-insensitive `provider` equality **only** when `provider.length >= 3`, both share the same namespace convention, and not in a generic denylist (`github`, `io.github`, `mcp`, `server`, `org`, `com`, `dev`, `app`, `ai`).
     3. Explicit **curated allowlist cross-map** linking `RECOGNIZED_REVERSE_DNS_PREFIXES` ↔ `OFFICIAL_SKILL_REPOS` org owners (e.g., `com.cloudflare` ↔ `cloudflare`, `com.stripe` ↔ `stripe`, `dev.expo` ↔ `expo`, `com.firebase` ↔ `firebase`, `com.google` ↔ `google`, `com.microsoft` ↔ `microsoft`, `com.anthropic` ↔ `anthropics`, `com.openai` ↔ `openai`, `com.supabase` ↔ `supabase`, `io.prisma` ↔ `prisma`, `io.sentry` ↔ `getsentry`).
     4. **Anti-spoofing guard:** Never use substring matching (`"stripe"` inside `"com.evil.stripe"`) or split arbitrary `io.github.<owner>` namespaces into `github`.
   - Grade filter: `gradeRank(candidate.grade) >= gradeRank(item.grade)`.
   - Sort: `Measured` before `Estimated`, progressive-disclosure (`skill`/`plugin`/`agent`) before `mcp` (when `item.kind === 'mcp'`), `overallScore DESC`, `startupTokens ASC`.
4. **Tier 2 — Neutral Keyword Fallback (fill remaining slots up to `limit`):**
   - Extract up to `4` meaningful keywords (length `>= 3`, alphanumeric) from `item.name`, `item.tags`, and `item.description`, removing stopwords and generic extension words (`mcp`, `server`, `servers`, `skill`, `skills`, `plugin`, `plugins`, `agent`, `agents`, `tool`, `tools`, `api`, `cli`, `http`, `https`, `stdio`, `remote`, `local`, `official`, `model`, `context`, `protocol`, `markdown`, `bundle`, `live`, `verified`, `lean`, `heavy`, `estimated`, `self`, `measured`, `code`, `data`, `file`, `files`).
   - Run safe parameterized FTS5 `OR` query (quotes stripped, no raw FTS syntax). When `>= 2` keywords exist, prefer candidates matching `>= 2` terms (BM25 rank + SQLite hit check) to avoid spurious single-word noise.
   - Grade filter: strictly **higher** grade (`gradeRank(candidate.grade) > gradeRank(item.grade)`).
   - Prefer `Measured` candidates over `Estimated` candidates; dedupe against Tier 1; sort by relevance, `Measured` first, `overallScore DESC`, `startupTokens ASC`.
5. **Mandatory Neutral Framing Copy (`[P-UX-002]`-clean, zero `—`/`·`/`→`, no disparagement, `HB-4`):**
   - Heading: `"Related lower-token entries"`
   - Subtext: `"Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement."`
   - Each card/row displays: linked name (`/item/:slug`), `kind`, `provider`, `Measured` / `Estimated` tag, startup tokens (`~` when estimated), grade badge, match basis badge (`"Same repository"`, `"Same provider"`, or `"Keyword match"`), and neutral token delta (e.g., `"1,820 fewer startup tokens"` or `"~1,400 fewer (est.)"` when either item is estimated).

#### Acceptance Criteria (`P0`)
- **`AC-3.1`:** Hidden cleanly on lean `A`/`A+` measured entries (`startupTokens < 1500` and `!estimated`), **never triggered solely by a contested/`under-review` security flag**, and hidden whenever zero qualifying matches exist.
- **`AC-3.2`:** Tier 1 matches cross-namespace curated vendors accurately (e.g., `com.cloudflare` MCP surfaces `cloudflare` Skills before any Tier 2 keyword fallback).
- **`AC-3.3`:** An arbitrary `io.github.randomuser` MCP or `com.evil.stripe` MCP does **not** match official `github` or `stripe` entries as Tier 1 `"Same provider"`.
- **`AC-3.4`:** Every returned candidate satisfies `startupTokens < item.startupTokens`, is non-opted-out, is **not** `under-review`, has **no uncontested `critical` or `high` finding**, and satisfies Tier 1 (`grade >=`) or Tier 2 (`grade >`).
- **`AC-3.5`:** UI renders exact neutral heading and disclaimer (`"Not an endorsement or drop-in replacement."`), zero em-dashes/middle-dots/arrows, zero paid placement, and zero disparaging language ("replace", "ditch", "bloated", "better alternative").
- **`AC-3.6`:** When either `item` or `candidate` is `Estimated`, token counts and deltas carry `~` and `"Estimated"` labeling.

---

### 2.5 Pillar 4: Discovery, API Synergy, Telemetry & Tests (`P0`)

- **Navigation, Legal Page Updates (`HB-3`) & Discovery:**
  - Add `Audit stack` link (`/audit`) to header `<nav>` on `/` and `/item/:slug` (and trust/methodology pages) plus a quiet secondary link in `/` hero sub-links. Keep `/` clean and search-first.
  - Update `/privacy` (`P0`): add `"Stack auditor (/audit)"` documenting client-side allowlist stripping before user-initiated submission, volatile JS memory only (no cookies/`localStorage`/`sessionStorage`), zero server persistence or body logging, `no-store` headers, and volatile HMAC-SHA256 rate limiting.
  - Update `/terms` (`P0`): add disclaimer that `/audit` suggestions, checklists, and `"Related lower-token entries"` are automated informational metadata matches (not endorsements, compatibility warranties, or security certifications); attribute Windsurf to Cognition AI, Inc. if trademark owners are enumerated.
  - Update `/methodology` (`P0`): document `/audit` client-side stripping overview, checklist deterministic formula coupling, and neutral `"Related lower-token entries"` ranking/exclusion criteria (zero paid placement).
  - Add `https://ainfo.dev/audit` to `/sitemap.xml` (with snapshot `<lastmod>`).
  - Add `/audit` and `POST /api/v1/audit-match` documentation to `/llms.txt` (including privacy note: client-side secret stripping, same-origin browser endpoint, max 40 entries, max 32 KB; CLI users directed to `POST /api/v1/check-stack`).
- **MCP Startup Budget Discipline:**
  - Do **not** add new tools or verbose schema text to `MCP_TOOLS` in `src/mcp-tools.ts`; verify `getMcpStartupTokens()` stays identical to pre-feature baseline.
- **No Cookie / Theme & Accessibility Discipline (`[P-UX-009]`):**
  - `/audit` inherits shared Light + Dark CSS tokens (`prefers-color-scheme` + `localStorage` toggle, zero cookies), WCAG AA contrast in both themes, skip link, semantic labels, `aria-live` status updates on sanitized preview and audit completion, keyboard-accessible tabs/toggles/buttons, and `44px` minimum mobile touch targets.
- **Automated Verification (`fnm exec --using=22 npm test`):**
  - Unit tests (`tests/core.test.mjs`): `computeImprovementChecklist()` across MCP/Skill/Estimated/critical/under-review/optimal cases (verifying axis vs weighted overall pts and `82` vs `45` cap interaction); `findRelatedLeaner()` exclusions (opted-out, `under-review`, uncontested `critical`/`high`, zero contested trigger); package ID normalization (npm/PyPI/OCI); CLI `args`, JSONC, private-host, OS path, `.env`, secret-prefix, and Shannon-entropy sanitizer tests; URL hub exclusion; curated provider cross-map vs `io.github.*` / `com.evil.stripe` anti-spoofing.
  - Integration tests (`tests/server.test.mjs`): `GET /audit` `200` + CSP + `Referrer-Policy: no-referrer` + `Permissions-Policy: clipboard-read=()` + `Cache-Control: no-store` + Light/Dark tokens + pre-paste notice; `POST /api/v1/audit-match` `403` bad/missing `Origin` (no `*`), exact/url/package/fuzzy/unmatched/opted-out/400 forbidden keys/400 malformed JSON non-echoing/400 >40 entries/413 >32KB/429 rate-limit/503 unavailable; `ainfo.audit_run` log spy + `logger.ts` `FORBIDDEN_NORMALIZED_KEYS` audit confirming zero slugs/URLs/raw text/secrets; `/item/:slug` checklist + related leaner rendering & empty-hide; `/privacy`, `/terms`, `/methodology`, `/sitemap.xml`, and `/llms.txt` updates; `MCP_TOOLS` token count regression guard; existing `POST /api/v1/check-stack` tests green with public `*` CORS.

---

## 3. Explicit Non-Goals

We are intentionally **not** building the following in this release:
- **No server-side storage or Web Storage persistence of pasted configs:** Never persist pasted JSON, raw descriptors, audit reports, or stack histories in GCS, SQLite, logs, cookies, `localStorage`, `sessionStorage`, `IndexedDB`, or URL query/fragment (`ainfo-theme` remains the sole `localStorage` key).
- **No `navigator.clipboard.readText()` permission prompts:** Paste via `<textarea>` or local `<input type="file">` (`FileReader`) only; enforce `Permissions-Policy: clipboard-read=()`.
- **No auto-submit on paste:** Users always see the sanitized preview and click `"Audit sanitized stack"`.
- **No LLM or ML inference:** All parsing, secret stripping, matching, checklist generation, and related-entry ranking are 100% deterministic.
- **No live probing of user-pasted private endpoints:** `/audit` matches strictly against the static indexed catalog snapshot; it never makes outbound HTTP requests to user-supplied URLs (avoiding SSRF risk and credential leaks).
- **No accounts, login, cookies, or team workspaces:** `/audit` stays completely anonymous and cookieless.
- **No server-generated shareable audit URLs containing user stack contents:** Prevents sensitive corporate tooling stacks from leaking via referrer headers, browser history, or public URL indexing. (Client-side Markdown copy only.)
- **No automated drop-in compatibility guarantees or endorsements:** Related lower-token entries never assert API/tool parity or endorse switching.
- **No changes to `MCP_TOOLS` or scoring formula weights:** Existing `40/35/25` weights, `76` security baseline, `82` estimated cap, and `45` critical cap remain untouched.
- **No raw file-upload server endpoints:** Paste-into-textarea or strictly local `FileReader` (`<input type="file">`) only — zero server-side file uploads.
- **No paid Pro / GitHub Action CI implementation:** Only ties into the existing optional waitlist link.

---

## 4. Edge Cases & Failure Modes

| Scenario | Expected Behavior |
| --- | --- |
| **Malformed JSON or broken syntax** | Show inline client-side error with line/column hint if available and plain next step (e.g., `"Check for missing quotes or braces, or paste one slug/URL per line."`). Never call `/api/v1/audit-match`. |
| **JSONC comments & trailing commas** (Cursor / VS Code `mcp.json`) | Cleanly strip `//`, `/* */` comments outside strings and trailing commas before parsing; succeed without user edits. |
| **Secrets inside CLI `args`** (`--api-key=sk-123`, `--token abc`, `-e KEY=VAL`, `-H "Authorization: ..."`, `postgres://u:p@h/db`) | Strip flag and value locally before preview and outbound payload; increment stripped counter; never display secret value in preview or Markdown export. |
| **Secret-like server key name** (e.g., `"sk-proj-..."` used as JSON object key) | Mask locally as `server-N` and warn user in preview notice; exclude raw key from network request and Markdown export. |
| **Huge pasted file** (e.g., > 256 KB client-side or > 32 KB request body) | Client enforces soft paste guard (`<= 256 KB` raw text before parsing, clear error message) and trims/alerts when `> 40` server entries exist (showing first 40 with a clear count warning). Server enforces hard `<= 32 KB` (`413`) and `<= 40` entries (`400`). |
| **Empty input or whitespace/comments only** | Disable primary CTA (`"Audit stack"`) or show calm inline prompt (`"Paste an MCP config JSON or list of server names, or load the sample config."`). Zero network request. |
| **All entries unmatched** | Render clean zero-match state showing sanitized unmatched list, explaining that private/custom/local servers may not be in the public snapshot, and linking to `/` search & `/dispute`. |
| **Only `name-fuzzy` matches returned** | Keep headline stack total at `0 included` until the user clicks `"Include in total"` on confirmed matches, preventing misleading grades. |
| **Opted-out item pasted in `/audit` or candidate for `findRelatedLeaner`** | Excluded from lookup index and recommendations. Appears in `/audit` as unmatched (`"Not found in current snapshot"`) with zero mention of opt-out status or maintainer identity. |
| **Contested (`under-review`) item** | Muted review badge in `/audit` and `/item/:slug` checklist; contested finding is not listed as an accusation/removal demand. |
| **Duplicate entries in pasted config** (e.g., same URL or slug pasted twice) | Deduplicate locally (or flag `"2 duplicate entries combined"`) so always-on startup tokens are not double-counted accidentally. |
| **Offline / network error** | Client retains pasted text and sanitized preview intact, shows plain error (`"Network error while matching entries. Check your connection and try again."`) with retry button. |
| **HTTP `429` Rate Limit (`check-stack` bucket)** | Read `Retry-After` header and show `"Rate limit reached. Try again in N seconds."` (or generic wait message if header missing). Keep textarea & preview intact. |
| **HTTP `503` Catalog Unavailable** | Show `"Catalog snapshot is temporarily unavailable. Your config stays in this browser; try again shortly."` |
| **Clipboard permission denied** (Markdown copy button) | Follow existing `copyText()` pattern in `src/server/app-js.ts`: select text inside a copyable block and show toast `"Clipboard blocked. Text selected; press Ctrl+C or Cmd+C."` |
| **Non-HTTP URL schemes in pasted text** (`javascript:`, `file:`, `data:`) | Reject and drop locally before preview/lookup; never render clickable `href` for unsafe schemes. |
| **Prototype pollution keys** (`__proto__`, `constructor`, `prototype`) | Create lookup maps with `Map` / `Object.create(null)` and validate own keys strictly against the allowlist on both client and server. |
| **Zero `findRelatedLeaner()` results** | Hide the `"Related lower-token entries"` section completely on `/item/:slug` (no empty card or stub copy). |

---

## 5. Dependencies & Open Questions

### 5.1 Technical Dependencies
- **Existing modules reused (no new npm dependencies required):** `node:sqlite`, `src/server/catalog-store.ts`, `src/scorer.ts`, `src/security.ts`, `src/tokenizer.ts`, `src/overrides.ts`, `src/server/rate-limiter.ts`, `src/server/logger.ts`, `src/server/ui-html.ts`, `src/server/app-js.ts`, `src/constants.ts`.
- **New/modified files expected post-VP sign-off:** Pure recommendation helper (`src/recommendations.ts`), client-side `/audit` parser/sanitizer script (e.g., `src/server/audit-js.ts` served at `/audit.js` with `script-src 'self'`), `CatalogStore` lookup index + `matchConfigEntries()` + `findRelatedLeaner()`, `POST /api/v1/audit-match` + `GET /audit` + `/sitemap.xml` + `/llms.txt` in `src/server/index.ts`, SSR markup/styles in `src/server/ui-html.ts`, unit/integration tests in `tests/core.test.mjs` and `tests/server.test.mjs`.
- **Test/build runtime:** Node 22 via `fnm exec --using=22` (`[P-SW-001]`).

### 5.2 Open Questions & Alignment Items

| ID | Owner | Question / Decision Needed | Resolution / Status |
| --- | --- | --- | --- |
| **OQ-1** | **Legal** | CORS policy on `POST /api/v1/audit-match` (`*` vs same-origin). | **Resolved (`HB-2`, `VP-1`):** Strict same-origin `ORIGIN_ALLOWLIST` (`isAllowedWaitlistOrigin()`, no `*`, `Vary: Origin`, `no-store`) on `POST /api/v1/audit-match`. `POST /api/v1/check-stack` stays public `*` for CLI/agent callers. |
| **OQ-2** | **Legal** | `/privacy`, `/terms`, and `/methodology` updates for `/audit`, checklists, and related entries. | **Resolved (`HB-3`):** All three pages updated in `P0`, plus inline pre-paste notice above `/audit` `<textarea>` and Windsurf attribution (`Cognition AI, Inc.`) if owners are enumerated. |
| **OQ-3** | **Legal** | Governance of curated vendor cross-map (`RECOGNIZED_REVERSE_DNS_PREFIXES` ↔ `OFFICIAL_SKILL_REPOS`). | **Resolved (`HB-4`):** Approved strictly via exact repo/allowlist cross-map (zero substring matching or `io.github.*` splitting), zero paid placement, plus mandatory non-endorsement subtext. |
| **OQ-4** | **Legal / UX** | Client-side stripping of loopback/private/RFC1918/single-label endpoint hostnames. | **Resolved (`HB-1`):** Mandatory `P0` client-side + server-side defense-in-depth stripping of all private/local/single-label hostnames, OS paths, `.env` lines, secret prefixes, and high-entropy tokens. |
| **OQ-5** | **UX** | Exact visual treatment of `"Audit stack"` in the mobile header (`<= 720px`) alongside `Methodology`, `Waitlist`, `MCP N tok`, and `Dark mode` (`[P-UX-001]`–`[P-UX-009]`). | Open for Wave 2 Direction A Light+Dark mockups under `docs/features/stack-auditor-and-recommendations/mockups/` (`[UX-001]`). |
| **OQ-6** | **UX** | Confirm `name-fuzzy` opt-in inclusion UX, `200k` default context window, and unchecked-by-default `"Include unmatched entry labels"` Markdown toggle (`VP-4`). | Open for Wave 2 UX spec (defaults locked to `200k`, opt-in fuzzy, default-omitted unmatched). |
| **OQ-7** | **Director / SWE** | Confirm dual legacy + reverse-DNS `provider` matching rules alongside curated cross-map, and separate `POST /api/v1/audit-match` endpoint. | Default yes; `check-stack` remains backward-compatible for CLI/agents. |
| **OQ-8** | **Director / Sales** | Confirm launch messaging avoids overclaims (`"zero-knowledge"`, `"100% leak-proof"`, `"Cursor AI"`/`"Cursor Code"`, third-party logos) per `HB-6` and `02-legal-boundaries.md` §6. | Default locked: plain factual phrasing (`"stripped locally in your browser before you click Audit"`), zero logos, strictly `"Cursor"`. |

*(See Section 8 of [02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/02-legal-boundaries.md) for the 6 explicit VP Risk-Acceptance Items: `VP-1` same-origin CORS, `VP-2` client-side scanner residual false-negative risk, `VP-3` comparative listings on vendor pages, `VP-4` unmatched names in copied Markdown, `VP-5` trademark notices, and `VP-6` future server-side/CI config upload scope.)*
