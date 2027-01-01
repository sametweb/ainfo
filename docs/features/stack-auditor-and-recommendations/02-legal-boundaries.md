# Legal & Compliance Boundaries: Stack Auditor, Score Improvement Checklist & Related Lower-Token Entries

## Executive Summary
- **Overall Posture:** **Conditional Go** — `ainfo.dev` can ship `/audit`, the `/item/:slug` score-improvement checklist, and neutral lower-token related entries **only after satisfying 6 Hard Blockers** (on top of maintaining all 6 baseline blockers from [ship-and-scale-ainfo-dev/02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/02-legal-boundaries.md)).
- **Top 3 New Risk Surfaces & Mitigations:** (1) **Config-paste secret & PII exposure on `/audit`** requires strict allowlist-based client-side extraction, secret/path/private-host stripping, zero auto-submit on paste (explicit preview + user click), zero Web Storage persistence, server-side rejection of raw config/credential fields, and zero request-body logging (`logger.ts` update required); (2) **Comparative steering on `/item/:slug`** requires neutral objective wording, exact canonical provider/repo matching (no substring spoofing), opt-out / `under-review` / critical-flag exclusions, zero paid placement, and an explicit non-endorsement disclaimer; (3) **Score-improvement checklist claims** must label point deltas as deterministic rubric weights on the **exact scored axis vs weighted overall score** (code-verified drift caught vs brief: `LICENSE` is `+6` security = `~+2.1` overall, not `+6` overall) and preserve the `/dispute` false-positive path.
- **Trademark Nuances Verified:** Plain-text nominative fair use only (zero third-party logos) with non-affiliation footer on `/audit`; call Cursor strictly **`"Cursor"`** (never `"Cursor AI"` or `"Cursor Code"`); attribute **Windsurf** to **Cognition AI, Inc.** (acquired July 2025) if listed in legal notices; keep **Antigravity** (`Google LLC`), **Claude / Claude Code** (`Anthropic, PBC`), and **VS Code / GitHub Copilot** (`Microsoft Corp. / GitHub, Inc.`) strictly as compatibility modifiers.
- **Cross-Department Handoff:** Actionable checklists are split into **UX** (Section 5), **Sales/GTM** (Section 6), and **SWE** (Section 7), with **6 VP Risk-Acceptance Items** flagged in Section 8.
- **Disclaimer:** This document is practical internal compliance guidance grounded in codebase inspection and cited authorities; it is **not formal legal advice**—outside counsel review is recommended for flagged items before commercial Pro launch or adding server-stored/CI config features.

---

## 1. Scope, Baseline Inheritance & Code-Verified Evidence

This boundary spec covers the `stack-auditor-and-recommendations` initiative in [00-brief.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/00-brief.md) and extends (without relaxing) the baseline framework in [ship-and-scale-ainfo-dev/02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/02-legal-boundaries.md).

- **Active Institutional Policies Verified:**
  - **`[G-002]`** Concise `## Executive Summary` placed immediately under `# Title`.
  - **`[G-001]`** Native app screenshot rule (N/A for this web-only release; applies if native companion screenshots are ever produced).
  - **`[P-SW-001]`** All Node/npm/tsx commands prefixed with `fnm exec --using=22`.
  - **`[P-UX-001]`–`[P-UX-009]`** Copy recommendations below avoid em-dashes (`—`), middle dots (`·`), appended arrows (`→`), ALL-CAPS labels, and tracking cookies, and respect Light+Dark mode + `localStorage` strictly for `ainfo-theme` (zero pasted config in Web Storage).
- **Code-Verified Baseline Findings (Relevant to This Feature):**
  - **CSP & Client Scripts ([index.ts:53-54](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts#L53-L54)):** `HTML_CSP` already enforces `script-src 'self'` and `connect-src 'self'`, which strongly limits third-party client-side exfiltration of pasted configs. However, `/audit` does not yet exist, and `Referrer-Policy` defaults to `strict-origin-when-cross-origin` (recommend tightening to `no-referrer` on `/audit` + adding `Permissions-Policy: clipboard-read=()`).
  - **CORS on Mutation Routes ([index.ts:434-443,761-828](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts#L761-L828)):** `POST /api/v1/check-stack` currently responds with `Access-Control-Allow-Origin: *`, unlike `POST /api/v1/waitlist` which enforces `isAllowedWaitlistOrigin()`.
  - **Logging Redaction Gap ([logger.ts:1-24](file:///Users/sametmutevelli/dev/ainfo/src/server/logger.ts#L1-L24)):** `FORBIDDEN_NORMALIZED_KEYS` blocks `email`, `ip`, `token`, `authorization`, `secret`, `password`, `apikey`, etc., but does **not** yet block `env`, `headers`, `args`, `command`, `url`, `serverurl`, `remoteurl`, `rawconfig`, `rawbody`, `payload`, `body`, `unmatched`, `entries`, `dsn`, `connectionstring`, `credentials`, `bearer`, `privatekey`, `accesskey`, `clientsecret`, `filepath`, `cwd`, `homedir`, `username`, `oauth`, `sessiontoken`, `xapikey`.
  - **JSON Parse Error Leak Risk ([index.ts:809-814,1443](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts#L1443)):** `check-stack` catches `JSON.parse` errors cleanly with a static `'Invalid JSON body'` string (good), but the global catch logs `err.message`—new `/api/v1/audit-match` code must **never** let V8 `SyntaxError` messages (which can quote input slices) reach `logEvent()` or responses.
  - **Checklist Point-Delta Precision Gap ([00-brief.md:27](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/00-brief.md#L27) vs [security.ts:141-148](file:///Users/sametmutevelli/dev/ainfo/src/security.ts#L141-L148) & [scorer.ts:26-130](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts#L26-L130)):**
    - Declaring an SPDX `LICENSE` adds **`+6` Security rubric points** (`× 0.35` = **`+2.1` overall weighted points**), *not* `+6` overall points.
    - Eliminating generic `collisionTools` adds **`+6` Ergonomics rubric points each** (capped at `+24` Ergonomics = **`+6` overall weighted points** max).
    - Skill `activationTokens` efficiency penalties actually step at `>800` (`-4`), `>1,500` (`-10`), `>3,000` (`-18`), `>5,000` (`-30`), plus ergonomics `-20` at `>5,800` (and `+6` at `1–2,000`).
    - Lifting the `Estimated` cap (`82` / Grade `B`) **does not** lift the `critical` static-finding cap (`45` / Grade `F`).
  - **Provider Field Mismatch ([discover.ts:231,361](file:///Users/sametmutevelli/dev/ainfo/src/pipeline/discover.ts#L231)):** MCP records store `provider` as the reverse-DNS prefix (`com.stripe`, `dev.expo`), while Skills/Plugins/Agents store `provider` as the GitHub owner (`stripe`, `expo`). Naive substring matching would enable spoofing (`com.evil.stripe` → `stripe`).
  - **Opt-Out & Contested Plumbing ([catalog-store.ts:363-370,451-480](file:///Users/sametmutevelli/dev/ainfo/src/server/catalog-store.ts#L363-L370), [overrides.ts](file:///Users/sametmutevelli/dev/ainfo/src/overrides.ts)):** Existing `CatalogStore` already filters `optOutCfg` and applies `reviewStatus` overlays; any new `getRelatedLowerTokenEntries()` query must reuse these exact guards.

---

## 2. Risk Summary Table

| # | Domain | Risk / Finding | Severity | Classification | Required Mitigation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Privacy / Security (GDPR, CCPA, CWE-532) | **Secret & PII egress from pasted configs on `/audit`** (`env`, `headers`, URL creds/query/fragment, `/Users/<name>` paths, CLI flags, API keys, private internal hostnames, `.env` lines) | **Blocker** | Hard Blocker | Strict **allowlist-only** browser parsing & stripping before user-initiated submit; live outbound payload preview + row opt-out; zero auto-submit on paste; server-side rejection of raw config/credential keys + zero persistence/logging. |
| 2 | Privacy / Storage / ePrivacy | **Accidental retention of pasted config in Web Storage, URLs, logs, or copyable reports** (`localStorage`/`sessionStorage` trigger ePrivacy Art. 5(3); CWE-532 log leaks; Slack/PR leaks of internal hostnames) | **Blocker** | Hard Blocker | Volatile JS memory only (never `localStorage`, `sessionStorage`, `IndexedDB`, cookies, or URL params); `no-store` headers; update `logger.ts` `FORBIDDEN_NORMALIZED_KEYS`; safe `JSON.parse` errors; mask/exclude unmatched private entries in copyable Markdown report by default. |
| 3 | Privacy / Transparency (GDPR Art. 13, CCPA) | **Missing pre-paste notice & outdated `/privacy` / `/terms`** (users need clear notice before pasting sensitive developer config files) | **Blocker** | Hard Blocker | Inline privacy/security notice directly above the paste box; update `/privacy` and `/terms` to cover `/audit` zero-storage processing, rate-limit HMAC keys, and client-side disclaimer. |
| 4 | Comparative Advertising / Trade Libel / Tortious Interference | **Competitor steering via "Related Lower-Token Entries"** on `/item/:slug` (EU Directive 2006/114/EC Art. 4, 16 CFR § 14.15, Lanham Act § 43(a), Restatement § 772) | **Blocker** | Hard Blocker | Neutral heading + non-endorsement subtext; objective deterministic ranking (exact canonical provider/repo first, then FTS5 keyword match with lower `startupTokens`, zero paid placement); exclude opted-out, `under-review`, and uncontested `critical`/`high`-flagged items; never steer away solely due to a contested security flag. |
| 5 | FTC § 5 / Substantiation / Liability | **Implied score guarantees or security certification in "How to Improve This Score" checklist** (ambiguous axis vs overall point gains; false-positive static matches) | **Blocker** | Hard Blocker | Derive every delta dynamically from `scorer.ts`/`security.ts`; distinguish rubric-axis pts vs approximate weighted overall pts; frame as illustrative under current formula; include non-certification disclaimer and `/dispute` false-positive link. |
| 6 | Trademark / Nominative Fair Use | **Improper client branding or logo use** (`Claude`, `Cursor`, `Windsurf`, `Antigravity`, `VS Code`, `GitHub Copilot`) | **Blocker** | Hard Blocker | Plain-text nominative fair use only; zero third-party logos; strictly **`"Cursor"`** (no `"Cursor AI"` / `"Cursor Code"`); do not prefix product name with `"VS Code"`; non-affiliation footer on `/audit`. |
| 7 | Security / Spoofing | **Same-provider hijacking in Tier 1 recommendations** (MCP `provider` is reverse-DNS; Skill `provider` is GitHub owner) | **High** | Mitigable Risk | Match Tier 1 strictly via exact normalized `owner/repo` or allowlisted `RECOGNIZED_REVERSE_DNS_PREFIXES` ↔ `OFFICIAL_SKILL_REPOS` mapping table—never substring matching. |
| 8 | Security / Abuse / Cross-Site | **Unrestricted CORS (`*`) or DoS on `POST /api/v1/audit-match`** | **High** | Mitigable Risk | Enforce same-origin `Origin` allowlist on `/api/v1/audit-match` (matching `/api/v1/waitlist`, or separate VP-approved API stance); cap body `≤ 32 KB` (max `40` entries) and apply rate limit (`check-stack` tier: `30 req/min/HMAC-IP`). |
| 9 | Privacy / Clipboard UX | **Invasive clipboard-read permission & hijacking risk** (`navigator.clipboard.readText()`) | **Medium** | Mitigable Risk | Use standard `<textarea>` / drag-drop file input (`FileReader` strictly local) instead of `readText()`; set `Permissions-Policy: clipboard-read=()`; use `writeText()` only on explicit user click. |
| 10 | Consumer Protection / Accuracy | **Token cost & context-window % misinterpretation** (`128k`/`200k`/`1M` selector; `~` estimates; excl. prompt caching) | **Medium** | Mitigable Risk | Prefix sums with `~` and `(est.)` whenever any matched entry is `Estimated`; label cost figures `"Illustrative input spend (excl. prompt caching)"` and cite Sonnet `$3/1M` / Opus `$15/1M` rates + snapshot date. |
| 11 | Baseline Regression | **Unintentional bypass of baseline blockers** (SSRF, self-audit floor, `Estimated` badges, neutral verdicts, non-AI disclosure) | **Medium** | Mitigable Risk | Re-verify baseline `/methodology` discloses zero-LLM deterministic logic for `/audit`, checklist, and related-entry ranking; keep `mcp-ainfo-dev` self-measured with zero score floor. |

---

## 3. Hard Blockers (Do Not Ship Without)

1. **HB-1 — Allowlist-Only Client-Side Secret & PII Stripping + Explicit User Submit (`/audit`):** Do **not** ship `/audit` if any raw config JSON, `env`, `headers`, `Authorization`, cookies, URL credentials (`user:pass@`), URL query strings (`?...`), URL fragments (`#...`), OS filesystem paths (`/Users/...`, `C:\Users\...`), CLI secret-flag values, private/local hostnames, or high-entropy/known-prefix secrets can leave the browser. Parsing must run strictly locally on paste with **zero automatic network calls**—the browser must display the sanitized outbound preview and wait for the user's explicit click to send.
2. **HB-2 — Zero Persistence, Zero Request-Body Logging & CWE-532 Hardening:** Do **not** persist pasted configs or audit results in any database, GCS bucket, cookie, `localStorage`, `sessionStorage`, `IndexedDB`, or URL query/fragment. On the server, `POST /api/v1/audit-match` must enforce a strict descriptor allowlist (rejecting raw `mcpServers`/`servers`/`env`/`headers`/`args`/`url` wrappers with `HTTP 400` and static non-echoing messages), emit `Cache-Control: no-store`, keep `JSON.parse` `SyntaxError` text out of logs, and never log request bodies, unmatched strings, `name`, `urlOriginPath`, `packageId`, or `slug` values.
3. **HB-3 — Inline Pre-Paste Notice + Updated `/privacy` and `/terms`:** Do **not** launch `/audit` without a plain-language privacy/security notice rendered directly above the paste box explaining local stripping, zero server storage, and a warning not to paste production secrets—plus updated `/privacy` and `/terms` copy covering `/audit`.
4. **HB-4 — Neutral Comparative Framing & Safety/Opt-Out Filtering (`/item/:slug`):** Do **not** ship `"Related lower-token entries"` if it uses disparaging/steering copy (`"Replace X with Y"`, `"Better alternative"`, `"Too bloated"`), accepts paid placement, lacks the mandatory non-endorsement/compatibility disclaimer, or can display: (a) opted-out entries, (b) `under-review` entries, or (c) entries with uncontested `critical`/`high` static flags. Do **not** trigger the section solely because of a **contested / `under-review`** security flag.
5. **HB-5 — Non-Guarantee / Non-Certification Checklist Copy (`/item/:slug`):** Do **not** ship `"How to improve this score"` with promised overall score increases (must separate rubric-axis pts from weighted overall pts and derive numbers from `scorer.ts`/`security.ts`), implied security certifications, or without the `/dispute` false-positive link.
6. **HB-6 — Nominative Fair Use Trademark Hygiene:** Do **not** ship third-party logos/icons on `/audit` or launch graphics, `"Cursor AI"` / `"Cursor Code"` labels, `"VS Code ..."` product-name prefixes, or `/audit` without the global non-affiliation footer.

*(All 6 Hard Blockers from [ship-and-scale-ainfo-dev/02-legal-boundaries.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/02-legal-boundaries.md) remain in force.)*

---

## 4. Deep-Dive Compliance Specifications

### 4.1 Surface A — Config-Paste Secret & PII Exposure (`/audit`)

Developer MCP config files (`claude_desktop_config.json`, Cursor `mcp.json`, Antigravity `mcp_config.json`, Windsurf config, VS Code `.vscode/mcp.json`) routinely embed **personal data** under GDPR Art. 4(1) / Cal. Civ. Code § 1798.140(v)(1) (`/Users/<real-name>/...`, `C:\Users\<real-name>\...`, internal hostnames, individual API keys) and **sensitive credentials** (`§ 1798.140(ae)` / CWE-532). Keeping raw configs exclusively in transient browser memory with zero backend collection avoids server-side personal data holdings and practically prevents server-side GDPR Art. 33/34 and CCPA § 1798.150 exfiltration triggers.

#### Required Client-Side Sanitization Pipeline (Fail-Closed Allowlist)
1. **Parse Locally Only (Zero Egress on Paste):** Read pasted text or dropped `.json` file (`FileReader` strictly local, size cap `≤ 256 KB` in browser) into volatile JS variables only. **Never** call `fetch()` inside `input`/`paste`/`change` handlers.
2. **Allowlist Structural Extraction (Drop Everything Else Immediately):**
   - For JSON formats (`mcpServers`, `servers`): iterate entries and extract **only** `{ command, args, url | serverUrl | httpUrl }` (keep the map key `serverKey` **locally in browser RAM for display**, assigning an opaque index `entry_0`, `entry_1` internally—omit `serverKey` from outbound lookup if `packageId`, `slug`, or `urlOriginPath` already exists, or let users uncheck it in the preview!).
   - Unconditionally **discard** (never inspect/echo/store/send) all other keys, including: `env`, `environment`, `headers`, `httpHeaders`, `auth`, `authorization`, `oauth`, `bearer`, `token`, `accessToken`, `refreshToken`, `apiKey`, `api_key`, `key`, `secret`, `clientSecret`, `client_secret`, `password`, `passwd`, `pwd`, `cookie`, `cookies`, `session`, `credentials`, `creds`, `dsn`, `connectionString`, `connection_string`, `privateKey`, `private_key`, `cert`, `certificate`, `tls`, `proxy`, `cwd`.
3. **URL Sanitization & Private/Internal Host Blocking:**
   - Parse with `new URL(...)`; require `https:` or `http:` only.
   - Strip **credentials** (`user:pass@`), **entire query string** (`?...`), and **entire fragment** (`#...`).
   - Block/suppress **non-public hostnames** from outbound requests (mark locally as `"Private or local endpoint (kept offline)"`): `localhost`, single-label intranet hostnames (no dot), `*.local`, `*.internal`, `*.corp`, `*.lan`, `*.home`, `*.ts.net`, IPv4 loopback/private/link-local/CGNAT (`127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `100.64-127.*`, `0.*`), IPv6 loopback/ULA/link-local (`::1`, `fc00::/7`, `fe80::/10`).
   - Strip path segments containing secret prefixes or high-entropy/UUID/hex tokens (`>= 24` chars) — e.g., `/sse/<api-token>` becomes origin-only or is omitted.
4. **Command & `args` Sanitization (Extract Package ID Only — Never Send Raw `args`):**
   - For runners (`npx`, `uvx`, `pipx`, `bunx`, `pnpx`, `docker`, `node`, `python`, `python3`), extract **only** the public package identifier (e.g., `@scope/pkg`, `pkg-name`, or OCI image `owner/repo` stripped of registry auth/tags/digests). Never transmit raw `args` arrays.
   - Skip values following any sensitive/local flag (and `--flag=value` variants): `-e`, `--env`, `--env-file`, `--token`, `--api-key`, `--apikey`, `--key`, `--secret`, `--password`, `--pass`, `-p`, `--auth`, `--authorization`, `--header`, `-H`, `--cookie`, `--dsn`, `--database-url`, `--connection-string`, `--bearer`, `--client-secret`, `--access-token`, `--private-key`, `--cert`, `--config`, `--cwd`, `--root`, `--dir`, `--project`, `-v`, `--volume`, `--mount`.
   - Strip/drop **all local filesystem paths** (`/Users/...`, `/home/...`, `/root/...`, `/var/...`, `/tmp/...`, `/opt/...`, `C:\Users\...`, `\\server\share\...`, `~/...`, `file:///...`).
5. **Plain-Text / Unknown Input Handling & Final Secret-Prefix / Entropy Gate:**
   - For plain newline/comma lists, accept only shapes matching: (a) a valid slug (`^[a-z0-9][a-z0-9-]{1,119}$`), (b) a public `github.com/<owner>/<repo>` URL (stripped of query/fragment), (c) a scoped/unscoped npm/PyPI package name, or (d) a public HTTPS/HTTP MCP endpoint URL (sanitized per step 3). Reject `.env` lines (`^[A-Za-z_][A-Za-z0-9_]*=`).
   - Before adding **any** string to the outbound descriptor payload, run a final fail-closed scan blocking:
     - Known secret prefixes: `sk-` (`sk-proj-`, `sk-ant-`, `sk-live-`, `sk-test-`), `pk_live_`, `pk_test_`, `rk_live_`, `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `glpat-`, `xoxb-`, `xoxp-`, `xoxa-`, `xoxr-`, `xapp-`, `AIza`, `AKIA`, `ASIA`, `ABIA`, `ACCA`, `ya29.`, `eyJ` (JWT), `npm_`, `pypi-`, `hf_`, `re_`, `whsec_`, `fc-`, `tvly-`, `pplx-`, `gsk_`, `csk-`, `sq0atp-`, `sq0csp-`, `SG.`, `-----BEGIN`, `Bearer `, `Basic `, URI `://user:pass@`, and `KEY=VALUE`.
     - High-entropy strings: any contiguous token `>= 24` chars with mixed character classes and Shannon entropy `>= 3.5` bits/char (excluding verified `github.com` / npm scoped package shapes), or hex strings `>= 32` chars.
   - Any blocked value is dropped locally and increments a counter (`redactedCount`) **without echoing the secret value** in the UI, toast, or payload.
6. **Transparent Outbound Preview & Per-Row Opt-Out:**
   - Before submission, display the summary pill (e.g., `"0 secrets sent. Ready to match 6 sanitized entries"` + count of local/redacted items stripped), an expandable read-only view of the **exact JSON payload** that will be POSTed, and a checkbox/remove button per entry so users can exclude proprietary internal names before clicking **`"Audit sanitized stack"`**.

#### Defense-in-Depth Server-Side Requirements (`POST /api/v1/audit-match`)
- **Reject** (`HTTP 400`, static non-echoing message) any payload containing forbidden raw-config/credential keys (`mcpServers`, `servers`, `env`, `environment`, `headers`, `authorization`, `args`, `command`, `url`, `serverUrl`, `httpUrl`, `cwd`, `token`, `secret`, `apiKey`, `password`, `cookie`, `dsn`, `connectionString`, `privateKey`).
- **Re-sanitize** every allowed descriptor field (`id`, `slug`, `name`, `packageId`, `urlOriginPath`) using the same secret-prefix/path/query/private-host rules server-side (silently drop offending field before FTS/lookup; never reflect secrets back in error responses or `unmatched` output).
- **Zero Persistence, Zero Body Logging:** Do not write inputs or unmatched values to disk, DB, GCS, or stdout. Return `Cache-Control: no-store`.

---

### 4.2 Surface B — Comparative Steering / Trade Libel ("Related Lower-Token Entries")

Displaying competitor extensions on another vendor's `/item/:slug` page implicates **EU Directive 2006/114/EC Art. 4** (cumulative comparative-evaluation rules: objective, verifiable, representative, non-misleading, non-denigrating), **US FTC 16 CFR § 14.15**, **Lanham Act § 43(a) (15 U.S.C. § 1125(a))**, ***Bose Corp. v. Consumers Union***, ***Milkovich v. Lorain Journal Co.***, and **Restatement (Second) of Torts § 772** (truthful information is privileged against tortious interference).

1. **Trigger Rule (Objective Threshold Only):**
   - Show the section on entries where `startupTokens >= 2000` OR `grade` is `C`/`D`/`F` (and optionally `B` when `estimated === false`).
   - **Critical Contested-Item Rule:** Do **not** display `"Related lower-token entries"` solely because an entry has an `under-review` / contested security flag (`reviewStatus?.status === 'under-review'`). If the entry's token footprint alone qualifies (`startupTokens >= 2000`), it may still show factual lower-token entries without referencing the contested security flag.
2. **Neutral Deterministic Ranking (Zero Paid Placement):**
   - **Tier 1 (Same Provider / Repo First — Anti-Spoofing):** Match strictly via exact normalized GitHub `owner/repo` extracted from `sourceUrl`, or an explicit verified cross-map between `OFFICIAL_SKILL_REPOS` and `RECOGNIZED_REVERSE_DNS_PREFIXES` (e.g., `com.stripe` ↔ `stripe/ai`), OR exact lowercase string equality on `provider` only when both share the same `kind` namespace system. **Never** use substring matching (`"stripe"` inside `"com.evil.stripe"`). Label factually as `"Same repository"` or `"Same provider"` (never `"Official replacement"` unless backed by the curated allowlist).
   - **Tier 2 (Neutral Keyword Fallback):** Up to `4–6` total entries where `candidate.startupTokens < current.startupTokens` AND `candidate.overallScore >= current.overallScore` (or higher grade), matched strictly via safe FTS5 keywords from name/description/tags.
   - **Zero Commercial Bias:** Strictly no sponsored/paid placement, affiliate links, or boosted ranking for `ainfo.dev` Pro waitlisters (if `mcp-ainfo-dev` appears organically via FTS5 keyword match, disclose transparently).
3. **Mandatory Exclusion Filters (Reuse `CatalogStore` Guards):**
   - Exclude any candidate matching `isOptedOutSlug` / `isOptedOutCandidate` (`slug`, `registryId`, `sourceUrl`, `remoteUrl`).
   - Exclude any candidate with `reviewStatus?.status === 'under-review'`.
   - Exclude any candidate with uncontested `critical` or `high` static security findings (never steer users toward an entry carrying an active high/critical heuristic flag).
   - Exclude the current item itself (`candidate.slug !== current.slug`).
4. **Estimated vs Measured Honesty:**
   - Clearly render **`~N tok (est.)`** whenever a suggested entry uses `registry-metadata` (`2.4×` estimate) and note when comparing a `Measured` entry against an `Estimated` entry (avoid asserting exact `% savings` when either side is `Estimated`—prefix with `~` and `(est.)`).

---

### 4.3 Surface C — Author Guidance & Point-Gain Claims ("How to Improve This Score")

Under **FTC Act § 5 (15 U.S.C. § 45)** and *Thompson Medical Co.*, every express or implied numeric claim requires prior substantiation, and publishers remain responsible for implied security-efficacy claims.

1. **Code-Coupled Axis vs Weighted Overall Deltas:** Every point figure must be computed directly from the active constants/functions in [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts) and [src/security.ts](file:///Users/sametmutevelli/dev/ainfo/src/security.ts) (never hardcoded drift!). Show **rubric axis** and **approximate weighted overall impact** side by side:
   - Efficiency (`40%` weight): MCP tier steps (`<=350`, `<=700`, `<=1500`, `<=3000`, `<=6000`, `<=12000`); Skill `activationTokens` steps (`>800: -4`, `>1500: -10`, `>3000: -18`, `>5000: -30` efficiency; `>5800: -20` ergonomics).
   - Measurement Cap (`Estimated`): State clearly that unprobed `registry-metadata` MCPs are capped at **`82` (`B` max)** under the current formula, and that exposing unauthenticated read-only `initialize` + `tools/list` (or requesting a re-scan via `/dispute`) lifts **only the estimate cap** (not any uncontested `critical` finding cap of `45`).
   - Ergonomics (`25%` weight): tool count thresholds (`>20: -12`, `>35: -22`, `>60: -35`), generic `collisionTools` (`+6` ergonomics each, capped at `+24` ergonomics = `~+6` overall weighted pts).
   - Security (`35%` weight): SPDX `LICENSE` (`+6` security = `~+2.1` overall weighted pts), local STDIO vs hosted HTTPS note (`-12` vs `+6` security = `~6.3` overall swing, framed strictly as a deployment/host-exposure trade-off, not `"STDIO is unsafe"`), bundled `scripts/` (`-8` security), matched static regex patterns (always paired with the false-positive note and `/dispute` link!).
2. **Non-Guarantee & Non-Certification Framing:** Never say `"Earn Grade A+ by doing X"` or `"Makes your server secure."` Always label checklist impact as:
   > *"Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety."*
3. **Under-Review / Contested Items:** If a finding code is marked `under-review`, do **not** tell the author to `"remove it to regain +45 points"`; render a neutral `"Currently under maintainer review"` note linking to `/dispute`.

---

### 4.4 Surface D — Trademark & Compatibility Names (Nominative Fair Use)

Under *New Kids on the Block v. News America Publishing*, 971 F.2d 302 (9th Cir. 1992) and *Toyota Motor Sales v. Tabari*, 610 F.3d 1171 (9th Cir. 2010), plain-text compatibility references on `/audit` are lawful **only** with zero logos, minimal text use, and explicit non-affiliation notice.

| Client / Format Label | Verified Trademark Owner | Required Compliant Phrasing | Forbidden Phrasing / Visuals |
| :--- | :--- | :--- | :--- |
| `Claude Desktop` / `Claude Code` | Anthropic, PBC | `"Claude Desktop / Claude Code (.mcp.json)"` | Anthropic/Claude logos; implying endorsement or official plugin |
| `Cursor` | Anysphere, Inc. | **`"Cursor"`** (e.g., `"Cursor (mcp.json)"`) | **`"Cursor AI"`**, **`"Cursor Code"`** (explicitly prohibited by Anysphere brand guidelines); Cursor logo |
| `Windsurf` | **Cognition AI, Inc.** (acquired July 14, 2025; evolved toward Devin Desktop in 2026) | `"Windsurf (mcp_config.json)"` | Attributing to Exafunction/Codeium/OpenAI/Google; Windsurf/Codeium/Devin logos |
| `Google Antigravity` | Google LLC | `"Google Antigravity (mcp_config.json)"` or `"Antigravity"` | Prefixing `ainfo.dev` with `"Antigravity"`; Google/Antigravity logos; implying partnership |
| `VS Code` / `GitHub Copilot` | Microsoft Corp. / GitHub, Inc. | `"mcp.json format for VS Code / GitHub Copilot"` | **`"VS Code Auditor"`** / prefixing product name; legacy/Insiders icons; Octocat/VS Code logos |

*(Note: Keep the global non-affiliation footer visible on `/audit`; if naming trademark owners individually on `/terms`, ensure Windsurf is attributed accurately to Cognition AI, Inc.)*

---

## 5. Requirements for UX (`ux-manager`)

### 5.1 Dedicated `/audit` Page & Navigation
- **Header & Homepage Entry Points:** Clean plain link (`Audit` or `Audit stack`) in global header and hero sub-links (keeping `/` uncluttered and search-first). Include canonical URL `https://ainfo.dev/audit` and global footer with non-affiliation notice on `/audit`.
- **Mandatory Pre-Paste Privacy & Security Notice** (directly above the `<textarea>` / file drop zone, visible *before* user pastes):
  > *"Processed locally in your browser. Passwords, API keys, env, headers, URL query parameters, local file paths, and private hostnames are stripped before you choose to send anything. Do not paste production secrets. Only the sanitized lookup preview below is sent when you click Audit sanitized stack. Nothing is logged or saved."*
- **Two-Step Transparent Flow (Zero Auto-Submit):**
  1. User pastes config or drops local `.json` file (`<textarea>` / `input[type="file"]` — **no** `navigator.clipboard.readText()` button!).
  2. Live preview panel displays:
     - Status pill (plain sentence-case, no emoji/glow/left-border per `[P-UX-001]`–`[P-UX-003]`): e.g., **`"0 secrets sent. Ready to match 6 sanitized entries"`** (plus count of redacted/dropped fields and private/local endpoints kept offline, **never** echoing stripped secret values).
     - Expandable `"Preview outbound payload"` displaying the exact sanitized JSON to be POSTed.
     - Per-entry checkbox/remove control so users can drop any private internal server name before submitting.
     - Clear primary CTA (matching toast/confirmation per `[P-UX-005]`): **`"Audit sanitized stack"`** → toast/status `"Audited 6 sanitized entries"` (plus secondary **`"Clear input"`** that wipes volatile JS state immediately).
- **Empty / Error / Partial-Redaction States:**
  - If pasted text looks like a `.env` file, raw API key, or yields 0 safe public entries after stripping: show clear non-echoing message (`"No public extension identifiers found. Sensitive values or local paths were kept offline and not sent."`) and disable `"Audit sanitized stack"`.
  - If server returns `400` / `413` / `429`: show direct next-step copy without echoing input.
- **Copyable Markdown Summary Report Safety:**
  - Provide an explicit unchecked-by-default toggle or **omit unmatched/private entries by default** in `"Copy Markdown report"` (`"Unmatched entries excluded from copied report by default to avoid sharing internal names."`), and always include a footer line: `"Generated locally via ainfo.dev automated static snapshot (YYYY-MM-DD). Not a security audit."`
- **Context-Window & Cost Disclosures:**
  - Clearly label cost output: `"Illustrative input cost per 1,000 turns (excl. prompt caching). Sonnet $3/1M, Opus $15/1M."` Prefix with `~` and `(est.)` whenever any matched entry is `Estimated`.
- **Supported Formats List:** Plain text only (zero third-party logos!): `Claude Desktop / Claude Code`, `Cursor` (never `"Cursor AI"` / `"Cursor Code"`), `Google Antigravity`, `Windsurf`, `VS Code / GitHub Copilot`, or plain slug/URL/package list.

### 5.2 `/item/:slug` Checklist & Related Lower-Token Entries
- **"How to improve this score" Section:**
  - Subtext directly under heading: `"Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety."`
  - Every item displays axis + weighted overall delta (e.g., `"Security +6 (about +2 overall)"`), never promised final grades.
  - Any static regex checklist item includes `"May be a false positive in docs or setup guides"` and links to `/dispute`.
  - Contested (`under-review`) items show neutral `"Under maintainer review"` state without remediation pressure.
- **"Related lower-token entries" Section:**
  - Heading: **`"Related lower-token entries"`**
  - Mandatory inline subtext: `"Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement."`
  - Show snapshot date, `Measured` vs `Estimated` (`~N tok (est.)`), and factual source badge (`"Same repository"` / `"Same provider"` / `"Keyword match"`). Never use `"Replace"`, `"Switch to"`, `"Better"`, or `"Alternative to"` disparaging labels.

### 5.3 Legal Page Updates (`/privacy`, `/terms`, `/methodology`)
- **`/privacy`:** Add a `"Stack auditor (/audit)"` section documenting: client-side allowlist stripping before user-initiated submission, volatile JS memory only (no cookies/`localStorage`/`sessionStorage`), zero server persistence or request-body logging, `no-store` responses, and volatile HMAC-SHA256 rate limiting.
- **`/terms`:** Add a concise sentence clarifying that `/audit` suggestions, checklists, and `"Related lower-token entries"` are automated informational metadata matches, not endorsements, compatibility warranties, or security certifications; note Windsurf trademark ownership (Cognition AI, Inc.) if adding an owner-attribution list.
- **`/methodology`:** Document `/audit` client-side stripping overview, checklist deterministic formula coupling, and neutral `"Related lower-token entries"` ranking/exclusion criteria (zero paid placement).

### 5.4 Forbidden vs Compliant Copy Rules (Aligned with `[P-UX-002]` & `[P-UX-005]`)

| Forbidden / High-Risk Copy | Required Compliant Alternative |
| :--- | :--- |
| `"Replace X with Y"` / `"Drop-in replacement"` / `"Better alternative"` | `"Related lower-token entries"` + `"Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement."` |
| `"100% private / mathematically impossible to leak secrets"` | `"Stripped locally in your browser before you click Audit. Do not paste production secrets."` |
| `"Fix these items to make your MCP secure"` / `"Gain +6 points guaranteed"` | `"Illustrative impact under ainfo.dev's current deterministic formula. Actual score depends on a full re-scan. Not a security certification."` |
| `"Missing LICENSE (-6 overall)"` (inaccurate!) | `"License not declared in metadata. Adding an SPDX LICENSE adds +6 Security rubric points (about +2 overall weighted points)."` |
| `"Cursor AI"` / `"Cursor Code"` / `"VS Code Stack Auditor"` | `"Cursor"` / `"mcp.json format for VS Code / GitHub Copilot"` |
| `"STDIO is insecure — switch to HTTP"` | `"Local STDIO runs with host process access. Hosted HTTPS MCPs run remotely; trade-off reflects transport exposure (+6 vs -12 Security rubric points)."` |
| `"Submit"` / `"Learn more"` (also `[P-UX-005]`) | `"Audit sanitized stack"` / `"Read scoring formula"` |

---

## 6. Requirements for Sales / GTM (`sales-manager`)

- **Forbidden Claims:**
  - Never promise `/audit` is `"100% leak-proof"`, `"guarantees zero secrets"`, `"audits your security"`, `"certifies compliance"`, or `"finds every vulnerability"`. State factually: `"Client-side secret stripping keeps env, headers, query parameters, and local paths in your browser before you choose to submit sanitized identifiers."`
  - Never claim a vendor's MCP is `"bloated garbage"`, `"unsafe"`, or `"should be replaced by [Competitor]"`. Do not publish social posts shaming a specific third-party vendor's `D`/`F` grade or calling out a vendor's static regex flag as a vulnerability. If sharing an aggregate benchmark insight, verify against the live snapshot and link to `/methodology`.
  - Never claim `"follow this checklist to jump +25 points"` or `"get certified A+"`.
  - Never claim `"sponsored"` or `"recommended replacement"`—explicitly state `"zero paid placement"`.
- **Trademark Rules in Listings, Social Posts & Graphics:**
  - Plain text only—**zero** logos of Anthropic/Claude, Anysphere/Cursor, Cognition/Windsurf, Google/Antigravity, Microsoft/VS Code/GitHub, Stripe, Cloudflare, etc.
  - Refer to Cursor strictly as **`"Cursor"`** (never `"Cursor AI"` or `"Cursor Code"`).
  - Never attribute Windsurf to Codeium, Exafunction, OpenAI, or Google (owned by Cognition AI, Inc.).
  - Never prefix a feature/product name with `"VS Code"` or `"Antigravity"` (use `"for VS Code"`, `"for Google Antigravity"`).
- **Screenshots & Demo Data:**
  - **Never** capture real developer configs, real `/Users/<name>` paths, real internal hostnames, or real/looks-real API keys in screenshots or demo videos—even fake-looking `sk-proj-...` strings risk confusion or scanner alerts. Use obviously synthetic placeholder examples (e.g., `example.com`, public official MCPs, and dummy redaction notice `"REDACTED_BY_CLIENT"` / `"2 env values stripped locally"`).
  - Reflect the real `/audit` pre-paste notice, transparent preview pill, and `/item/:slug` neutral disclaimer accurately (never advertise unbuilt features).
  - If any native mobile/tablet/TV screenshot is ever created later, obey **`[G-001]`** (real native target only).
- **Required Fine Print** (Product Hunt, social launch posts, README, blog):
  > *"Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners."*
- **Executive Summary `[G-002]`:** Include `## Executive Summary` immediately under `# Title` in `04-gtm-launch-kit.md`.

---

## 7. Requirements for Engineering (`swe-manager`)

> **Node Runtime Reminder `[P-SW-001]`:** Prefix all Node/npm/tsx commands with `fnm exec --using=22`.

### 7.1 Client-Side Sanitizer Module (Dedicated Pure Helper + Browser Bundle)
- Implement client-side parsing/sanitization as a pure, unit-testable module (shared or mirrored cleanly into `/app.js` or dedicated `/audit.js` served with `script-src 'self'` — zero inline `<script>`!).
- Must cover **every** rule in Section 4.1:
  - Allowlist-only key extraction (`mcpServers` / `servers` → `command`, `args`, `url`/`serverUrl`/`httpUrl` only; discard everything else immediately).
  - Strip URL auth/query/fragment; block private/local/single-label hostnames; strip secret-like path segments.
  - Extract runner package IDs only (never send raw `args` or OS paths `/Users/...`, `/home/...`, `C:\Users\...`, `~/...`, `file://`).
  - Final secret-prefix + Shannon-entropy (`>= 3.5`, length `>= 24`) + hex (`>= 32`) + `.env` (`KEY=VALUE`) fail-closed gate on every outbound field.
  - Browser input size cap (`<= 256 KB`), max `40` entries processed per audit.
  - **Zero** `fetch()` calls on paste/input/drop; only on explicit `"Audit sanitized stack"` click.
  - **Zero** writes to `localStorage`, `sessionStorage`, `IndexedDB`, `document.cookie`, or `window.history` / URL params (`ainfo-theme` remains the sole `localStorage` key).
  - Keep pasted config **out** of `try/catch` `console.error` output (log only fixed static error codes if needed).
- Required **`node:test`** unit tests covering: Claude/Cursor/Antigravity/Windsurf/VS Code formats, `env`/`headers`/`Authorization`/`Bearer`, URL creds & `?token=`, `/Users/jane/...` & `C:\Users\jane\...`, `-e KEY=VAL` / `--token foo`, `sk-`, `ghp_`, `xoxb-`, `AIza`, `AKIA`, `eyJ` JWT, PEM blocks, `.env` raw paste, private hostnames (`192.168.1.10`, `mcp.corp`, `internal.local`), and high-entropy tokens—asserting **zero sensitive bytes appear in outbound descriptor JSON or preview error text**.

### 7.2 Server-Side Defense-in-Depth (`POST /api/v1/audit-match`, `src/server/index.ts`)
- **Strict JSON Schema Validation:**
  - Read body capped at **`32 KB`** (`readBody(req, 32 * 1024)`), max `40` entries per request.
  - Require `Content-Type: application/json`.
  - Wrap `JSON.parse` locally and return static `{ error: 'Invalid JSON body' }` (`400`) — **never** include `err.message` in HTTP responses or `logEvent()`.
  - Reject (`400`, static message `"Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only."`) if **any** forbidden key appears anywhere in the JSON tree (case-insensitive normalized): `mcpservers`, `servers`, `env`, `environment`, `headers`, `httpheaders`, `auth`, `authorization`, `oauth`, `bearer`, `token`, `accesstoken`, `refreshtoken`, `apikey`, `key`, `secret`, `clientsecret`, `password`, `passwd`, `pwd`, `cookie`, `cookies`, `session`, `credentials`, `creds`, `dsn`, `connectionstring`, `privatekey`, `cert`, `certificate`, `tls`, `proxy`, `args`, `command`, `url`, `serverurl`, `httpurl`, `remoteurl`, `cwd`, `rawconfig`.
  - Re-run server-side descriptor sanitizer on allowed fields (`id`, `slug`, `name`, `packageId`, `urlOriginPath`): strip URL creds/query/fragment, drop private/local hostnames, drop OS paths, drop secret-prefix/high-entropy strings. **Do not echo dropped/secret strings back** in `unmatched` or errors!
- **CORS / Origin Hardening:**
  - Enforce `isAllowedWaitlistOrigin(req)` (same-origin allowlist, no `Access-Control-Allow-Origin: *`, `Vary: Origin`) on `POST /api/v1/audit-match` by default. *(See VP-1 in Section 8 if public cross-origin browser calls are ever wanted; CLI `curl` without `Origin` header can be handled only if VP explicitly approves.)*
- **Security & Privacy Response Headers:**
  - On `/audit` HTML: keep `HTML_CSP` (`script-src 'self'`, `connect-src 'self'`), add **`Referrer-Policy: no-referrer`**, **`Permissions-Policy: clipboard-read=()`**, and `Cache-Control: no-store` (or `public, max-age=300` only on the static shell itself, never user results).
  - On `POST /api/v1/audit-match`: set **`Cache-Control: no-store`**, `Referrer-Policy: no-referrer`, and apply rate limit (`check-stack` tier: `30 req/min/HMAC-IP` — add dedicated `auditMatchPerMin` constant if tuned separately).
- **Logging (`src/server/logger.ts` & `src/server/index.ts`):**
  - Extend `FORBIDDEN_NORMALIZED_KEYS` in [logger.ts:1-24](file:///Users/sametmutevelli/dev/ainfo/src/server/logger.ts#L1-L24) with: `env`, `environment`, `headers`, `httpheaders`, `args`, `command`, `url`, `serverurl`, `httpurl`, `remoteurl`, `rawconfig`, `rawbody`, `payload`, `body`, `unmatched`, `queries`, `identifiers`, `entries`, `dsn`, `connectionstring`, `credentials`, `creds`, `bearer`, `privatekey`, `accesskey`, `clientsecret`, `filepath`, `cwd`, `homedir`, `username`, `oauth`, `sessiontoken`, `xapikey`, `packageid`, `urloriginpath`.
  - Log event `ainfo.audit_match` **strictly with aggregate non-PII counts only**: `{ entryCount, matchedCount, unmatchedCount, collisionCount, hasEstimated, stackGrade, durationMs }` — **zero** raw input, `slug`, `name`, `packageId`, `urlOriginPath`, `id`, IP, or email.
- **No Request-Body Persistence:** Confirm Cloud Run / proxy request logging does **not** record HTTP POST bodies (standard Cloud Run access logs record method/path/status/latency only—keep it that way; zero body-logging middleware!).

### 7.3 Pillar 2 & Pillar 3 Backend Logic (`src/scorer.ts`, `src/server/catalog-store.ts`)
- **Checklist Helper (`buildImprovementChecklist(item)`):**
  - Pure deterministic function consuming `item` + shared exported constants from `scorer.ts` and `security.ts` (avoid duplicating magic numbers!).
  - Emit both axis delta (`axis: 'efficiency' | 'security' | 'ergonomics' | 'cap'`, `axisDelta`) and computed weighted overall delta (`Math.round(axisDelta * weight * 10) / 10` or clear `~+N overall`).
  - Suppress remediation prompts for `reviewStatus.findingCodes` currently `under-review` (emit neutral `underReview: true` note instead).
  - Never promise lifting `82` (`Estimated`) lifts the `45` (`critical`) cap.
- **Related Entries Helper (`store.getRelatedLowerTokenEntries(item, limit = 6)`):**
  - Reuse `this.optedOutSlugsInDb` and `isOptedOutCandidate()` (`slug`, `registryId`, `sourceUrl`, `remoteUrl`) in **both** SQL and post-filter.
  - Exclude `reviewStatus?.status === 'under-review'` and any record whose uncontested `findings` include `severity === 'critical' || severity === 'high'`.
  - **Tier 1 (Same Repo / Canonical Provider):** Match exact normalized GitHub `owner/repo` first, then explicit `OFFICIAL_SKILL_REPOS` ↔ `RECOGNIZED_REVERSE_DNS_PREFIXES` mapping (verified exact prefix only—zero substring matching!). Tag `matchReason: 'same-repo' | 'same-provider'`.
  - **Tier 2 (Neutral FTS5 Keyword Fallback):** Safe parameterized FTS5 query (reuse `search()` sanitization), enforce `e.startup_tokens < current.startupTokens` and `(e.overall_score > current.overallScore OR gradeRank better)` and `e.slug != current.slug`. Tag `matchReason: 'keyword'`.
  - **No `under-review` steering trigger:** Do not emit `"security flag"` reasoning; pass metadata + `disclaimer: HEURISTIC_DISCLAIMER` on JSON responses if exposed via API.
- **Discovery / SEO Updates:**
  - Add `https://ainfo.dev/audit` to `/sitemap.xml` ([index.ts:1003](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts#L1003)) and `/llms.txt` (documenting that `/audit` strips secrets client-side and `/api/v1/audit-match` rejects raw configs).

### 7.4 Retention TTLs & Audit Logging Summary

| Data Category | Retention TTL | Storage |
| :--- | :--- | :--- |
| Pasted raw MCP config JSON / `.env` / local paths | **0 ms persisted** (cleared on Clear/tab close) | Client volatile JS memory only |
| Sanitized `/api/v1/audit-match` request & response | **0 ms persisted** (`Cache-Control: no-store`) | In-flight RAM only |
| Aggregate `ainfo.audit_match` metrics (counts only) | Standard Cloud Run log retention (zero PII) | Cloud Logging |
| Rate-limit HMAC-SHA256 client keys | `<= 24 hours` (daily-rotating secret) | Volatile server RAM only |
| `catalog.sqlite` / GCS `releases/*` | 30 days (unchanged baseline; zero PII) | Public GCS bucket |

---

## 8. VP Risk-Acceptance Items (Explicit Sign-Off Needed)

| # | Decision / Risk Item | Current Recommendation | Residual Risk if Accepted | Outside Counsel Recommended? |
| :--- | :--- | :--- | :--- | :--- |
| **VP-1** | **Same-Origin Only vs Public API Access on `POST /api/v1/audit-match`** | Default to strict same-origin `Origin` check (matching `/api/v1/waitlist`) for browser safety; document CLI users on existing `POST /api/v1/check-stack` (slugs only). | Opening `ACAO: *` on `/audit-match` raises cross-site abuse/scraping surface; keeping it strict may require a separate CLI token/endpoint later. | No |
| **VP-2** | **Client-Side Secret Scanner False-Negative Residual Risk** (novel/proprietary token formats without known prefix, low-entropy passwords, custom internal server aliases) | Enforce allowlist structural extraction + prefix/entropy gate + **no auto-submit** + transparent payload preview + explicit `"Do not paste production secrets"` warning. | A user pasting a custom low-entropy secret into an arbitrary server *alias* name or plain-text line could still click submit if they ignore the preview. Zero server logging/persistence limits blast radius. | No (re-review if adding server storage or history!) |
| **VP-3** | **Comparative Listings on Commercial / High-Traffic Vendor Pages** (EU Directive 2006/114/EC & Lanham Act § 43(a)) | Ship strictly with neutral wording, non-endorsement disclaimer, `Measured`/`Estimated` labels, opt-out honoring, contested/high-flag exclusions, and zero paid placement. | Residual vendor complaints alleging apples-to-oranges feature parity (e.g., comparing a 40-tool MCP against a narrow 1-skill `SKILL.md`). Mitigated by disclaimer + 5-day opt-out/re-scan SLA. | **Yes** (before monetizing featured slots or launching Pro tier) |
| **VP-4** | **Internal/Private MCP Names in User-Copied Markdown Reports** | Omit/mask `unmatched` entries by default in `"Copy Markdown report"` with an optional opt-in toggle and warning. | Users who opt in to include unmatched names and paste them to public PRs/Slack may inadvertently disclose internal tool names. | No |
| **VP-5** | **Windsurf / Cursor / Antigravity Trademark Notices** | Plain-text only, zero logos, strictly `"Cursor"` (never `"Cursor AI"`/`"Cursor Code"`), Windsurf attributed to Cognition AI, Inc. if owners are enumerated. | Low nominative-fair-use risk; verify brand guidelines again prior to any paid ads or press kit. | No (unless launching branded integrations/logos) |
| **VP-6** | **Future Server-Side / CI Config Upload Scope** | Out of scope for this release. Any future Pro / GitHub Action that parses raw configs **server-side** requires a fresh GDPR/DPA/security legal review (new Art. 28/32/33 obligations). | Shipping server-side raw config upload under this client-side spec would invalidate HB-1/HB-2 and create breach-notification exposure. | **Yes** (mandatory before Pro CI config upload) |

---

## 9. Key Legal, Regulatory & Technical Authorities Referenced
- **GDPR (Regulation (EU) 2016/679)** Arts. 4(1), 4(2), 4(7), 6(1)(f), 13, 33 & 34 ([EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj)); CJEU *Breyer* (dynamic IPs as personal data).
- **CCPA / CPRA**, Cal. Civ. Code §§ 1798.140(v), 1798.140(ae), 1798.150, 1798.81.5 ([California Legislative Information](https://leginfo.legislature.ca.gov/)).
- **ePrivacy Directive 2002/58/EC** Art. 5(3) ([EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02002L0058-20091219)) & **EDPB Guidelines 2/2023 v2.0** (Oct 2024) ([PDF](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacy_directive_v2_en.pdf)) (Web Storage regulated identically to cookies).
- **CWE-532** ([MITRE](https://cwe.mitre.org/data/definitions/532.html)), **OWASP Logging Cheat Sheet** ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)), **OWASP Secrets Management Cheat Sheet** ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)), **MDN `Referrer-Policy`** ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy)) & **`navigator.clipboard`** ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/clipboard)).
- **EU Directive 2006/114/EC** Art. 4 (Misleading & Comparative Advertising) ([EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32006L0114)).
- **FTC Comparative Advertising Policy** (16 CFR § 14.15) ([eCFR](https://www.ecfr.gov/current/title-16/chapter-I/subchapter-A/part-14/section-14.15)), **FTC Act § 5** (15 U.S.C. § 45) ([Cornell LII](https://www.law.cornell.edu/uscode/text/15/45)), *Thompson Medical Co.*, 104 F.T.C. 648, 839 (1984).
- **Lanham Act § 43(a)** (15 U.S.C. § 1125(a)) ([Cornell LII](https://www.law.cornell.edu/uscode/text/15/1125)); *Bose Corp. v. Consumers Union*, 466 U.S. 485 (1984); *Milkovich v. Lorain Journal Co.*, 497 U.S. 1 (1990); **Restatement (Second) of Torts § 772**.
- **Nominative Fair Use:** *New Kids on the Block v. News America Publishing*, 971 F.2d 302 (9th Cir. 1992); *Toyota Motor Sales v. Tabari*, 610 F.3d 1171 (9th Cir. 2010).
- **Vendor Brand Policies:** [Anthropic Legal](https://www.anthropic.com/legal), [Cursor Brand Guidelines](https://www.cursor.com/brand), [Cognition AI Windsurf Acquisition](https://cognition.ai/blog/windsurf), [Google Brand Resource Center](https://www.google.com/about/brand-resource-center/), [Microsoft Trademarks](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks), [VS Code Brand](https://code.visualstudio.com/brand), [GitHub Logo Policy](https://docs.github.com/en/site-policy/other-site-policies/github-logo-policy).
