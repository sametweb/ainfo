# Engineering Delivery: Paste-Your-Config Stack Auditor, Score Improvement Checklist & Related Lower-Token Entries

## Executive Summary
- **Status:** **Complete — QA Critic `VERDICT: PASS`** (`16/16` `node:test` tests passing, `0` failures, `0` skipped; `tsc --noEmit` and `tsc` build green under Node 22 via `fnm exec --using=22`).
- **Delivered Scope:** All `P0` requirements across `/audit` + `POST /api/v1/audit-match` (100% client-side allowlist sanitizer, zero auto-submit, volatile memory only, strict same-origin CORS, zero-PII `ainfo.audit_run` telemetry), deterministic `computeImprovementChecklist()` on `/item/:slug`, neutral `CatalogStore.findRelatedLeaner()` (`limit = 4` on `/item/:slug`, `limit = 2` on `/audit`, trigger `startupTokens >= 1500` or non-contested `C`/`D`/`F` or `estimated`), plus `/privacy`, `/terms`, `/methodology`, `/sitemap.xml`, and `/llms.txt` updates.
- **Compliance & Security:** All 6 Legal Hard Blockers (`HB-1`–`HB-6`), locked Director decisions, and active Direction A policies (`[P-SW-001]`, `[P-UX-001]`–`[P-UX-009]`) verified; `POST /api/v1/check-stack` (`ACAO: *`) and `MCP_TOOLS` (`304` startup tokens) remain 100% backward-compatible.
- **Adversarial QA Loop:** Pass 1 of independent `qa-critic` caught **3 High** defects (`shouldShowRelatedLeaner` contested `INSECURE_HTTP_ENDPOINT`/`BUNDLED_SCRIPTS`, percent-encoded URL path segments in `sanitizePublicUrl`, unknown CLI flag values + private `mcp-remote` offline handling in `extractFromArgs`) and **1 Medium** global-`500` CORS gap; all were fixed, locked with regression `Test 16`, and re-verified to **`VERDICT: PASS`** (`TOTAL FAILURES: 0`).
- **Next Step:** Ready for Gate 3 Director review, `v4` Docker/Cloud Run deployment, and `git push` (not executed by SWE per handoff contract).

---

## 1. Architecture Summary

Implementation was executed across 4 non-overlapping tracks (pure domain logic, server store/logger hardening, browser script/SSR/routes, and comprehensive `node:test` coverage) followed by independent adversarial `qa-critic` verification and regression hardening:

- **Single-Source-of-Truth Sanitizer ([src/audit-sanitizer.ts](file:///Users/sametmutevelli/dev/ainfo/src/audit-sanitizer.ts)):** Implemented inside a zero-dependency, self-contained `createAuditSanitizer()` factory (using plain ES2020/2023 object-method helpers so `createAuditSanitizer.toString()` contains no outer closure references or esbuild `__name` helpers). The Node server/test suite imports typed wrappers from `dist/audit-sanitizer.js`, and [src/server/audit-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/audit-js.ts) embeds `(${createAuditSanitizer.toString()})()` directly into `GET /audit.js`. Covers JSONC comment/trailing-comma tokenization, allowlist structural extraction, version-pin stripping before Shannon-entropy filtering (`03-ux-spec.md` §6.2), iterative percent-decoding on URL path segments (up to 2 passes), private/local/mapped-IPv6/multicast hostname blocking, OS-path & CLI-flag/unknown-flag stripping, `mcp-remote` offline handling, `.env`/PEM/secret-prefix/`SHORT_SK_RE` filtering, deduplication, `40`-entry / `256 KB` caps, recursive `hasForbiddenAuditKeys()`, and server-side `sanitizeServerDescriptor()`.
- **Deterministic Rubric & Recommendation Engine ([src/recommendations.ts](file:///Users/sametmutevelli/dev/ainfo/src/recommendations.ts)):** Reuses shared exported constants from [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts) and [src/security.ts](file:///Users/sametmutevelli/dev/ainfo/src/security.ts) (no duplicated magic numbers, unchanged scoring formula weights). Implements `computeImprovementChecklist()` (axis vs weighted overall deltas, `round1()` decimal rounding so `45 * 0.35 = 15.8`, `82` vs `45` cap interaction, neutral `under-review` items, STDIO deployment trade-off framing, optimal `A+` confirmation), `shouldShowRelatedLeaner()` (`>= 1500` tok, `estimated`, or non-contested `C`/`D`/`F` — accounting for `RISK_PATTERN_PENALTIES`, `INSECURE_HTTP_PENALTY`, and `BUNDLED_SCRIPTS_PENALTY`), and anti-spoofing `getProviderMatchReason()` using exact normalized repo matching + bidirectional `CURATED_PROVIDER_CROSS_MAP` (zero substring matching, zero `io.github.*` splitting, generic hubs excluded).
- **Compact In-Memory Catalog Lookup Index & Logger Hardening ([src/server/catalog-store.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/catalog-store.ts), [src/server/logger.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/logger.ts)):** Builds `Map`-based `slugIndex`, `registryIdIndex`, `remoteUrlIndex`, `repoIndex`, `packageIdIndex`, and compact `IndexedCatalogEntry` metadata atomically in `swapDatabase()` (skipping opted-out slugs/repos/domains/registryIds and hub URLs; cleared in `close()`). Reaches `< 2 ms` matching for 40 entries and `~2–9 ms` for `findRelatedLeaner()` against local `data/latest`. `matchConfigEntries()` runs Priority 1 (`exact`) → 2 (`url`) → 3 (`package`) → 4 (`name-fuzzy`, FTS5 with expanded `FUZZY_STOPWORDS` including TLDs `'com'`, `'org'`, `'io'`, `'net'`, `'id'`, `'co'`, `'github'`, excluded from totals until opted in) and shares `computeStackAggregate()` (with per-server tool-name deduplication) with `checkStack()`. `logger.ts` adds all 35 new normalized forbidden keys.
- **Browser Audit Client, Direction A SSR UI & Hardened Routes ([src/server/audit-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/audit-js.ts), [src/server/ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts), [src/server/index.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts)):** Serves `GET /audit` with strict `HTML_CSP` (`script-src 'self'; connect-src 'self'`), `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, and `Cache-Control: no-store`. Serves `POST /api/v1/audit-match` with `isAllowedWaitlistOrigin()` (no `ACAO: *` on `200`/`204`/`400`/`403`/`405`/`413`/`429`/`500`/`503`), `Vary: Origin`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, shared `check-stack` rate limit bucket (`30/min`), `<= 32 KB` body cap, `1..40` entries allowlist, non-echoing static errors (including global `500` catch), and aggregate-only `ainfo.audit_run` stdout logging. Browser UI uses volatile JS memory only, zero auto-submit, live preview + `<details>` JSON payload + row opt-out checkboxes, `128k`/`200k`/`1M` switcher, opt-in fuzzy toggles, `mdCell()`-escaped Markdown export (`"Copy Markdown report"` → `"Markdown report copied"`, unmatched omitted by default), and Direction A Light + Dark mode tokens.

---

## 2. Files Changed

### New Files
| File | Role |
| :--- | :--- |
| [src/audit-sanitizer.ts](file:///Users/sametmutevelli/dev/ainfo/src/audit-sanitizer.ts) | Single-source-of-truth client/server parser, secret/path/private-host/CLI-flag/entropy sanitizer, `hasForbiddenAuditKeys()`, `sanitizeServerDescriptor()`. |
| [src/recommendations.ts](file:///Users/sametmutevelli/dev/ainfo/src/recommendations.ts) | Pure `computeImprovementChecklist()`, `shouldShowRelatedLeaner()`, curated provider cross-map, URL/repo/package/keyword helpers. |
| [src/server/audit-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/audit-js.ts) | CSP-safe browser bundle (`GET /audit.js`) embedding `createAuditSanitizer.toString()`, volatile state, explicit submit, client recalculation, and Markdown export. |

### Modified Files (`9 files, +3,674 / -82`)
| File | Summary of Changes |
| :--- | :--- |
| [src/types.ts](file:///Users/sametmutevelli/dev/ainfo/src/types.ts) | Appended `AuditMatchConfidence`, `SanitizedAuditEntry`, `RelatedEntry`, `AuditMatchedRecord`, `AuditUnmatchedEntry`, `AuditMatchResponse`, `ImprovementStep`, `ImprovementChecklist`. |
| [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts) | Exported shared rubric weights, caps, tier/penalty constants, and `gradeRank()`; unchanged scoring math & verdicts. |
| [src/security.ts](file:///Users/sametmutevelli/dev/ainfo/src/security.ts) | Exported `SECURITY_BASELINE`, bonuses/penalties, and `RISK_PATTERN_PENALTIES`; unchanged security math. |
| [src/server/logger.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/logger.ts) | Expanded `FORBIDDEN_NORMALIZED_KEYS` with 35 config/credential/descriptor keys. |
| [src/server/catalog-store.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/catalog-store.ts) | Added atomic in-memory lookup indexes, `findRelatedLeaner()`, `matchConfigEntries()`, expanded `FUZZY_STOPWORDS`, and shared `computeStackAggregate()` with per-server tool dedup. |
| [src/server/ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts) | Added Direction A Light+Dark CSS, `Audit stack` header/hero links, `renderAuditHtml()`, checklist & conditional related entries on `renderDetailHtml()`, and `/privacy`, `/terms`, `/methodology` updates. |
| [src/server/index.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts) | Mounted `GET /audit.js`, `GET /audit`, `POST /api/v1/audit-match` (with hardened `enforceRateLimit()` CORS override and non-echoing `500` catch), wired `findRelatedLeaner()` on `/item/:slug`, updated `/sitemap.xml` and `/llms.txt`. |
| [tests/core.test.mjs](file:///Users/sametmutevelli/dev/ainfo/tests/core.test.mjs) | Added Tests 13, 14, 15, and 16 (sanitizer + VM execution, checklist math, related/matching/anti-spoofing, and QA regression guards). |
| [tests/server.test.mjs](file:///Users/sametmutevelli/dev/ainfo/tests/server.test.mjs) | Added Tests 12, 13, and 14 (`/audit` headers + behavioral VM sandbox, `/api/v1/audit-match` + logger spy, `/item/:slug` + trust pages + discovery + `MCP_TOOLS` + `check-stack` compatibility). |

---

## 3. Legal Constraint Verification Matrix

| Constraint | Requirement Summary | Code & Verification Evidence | Status |
| :--- | :--- | :--- | :--- |
| **HB-1** | Allowlist-only client-side secret/PII stripping, zero auto-submit, preview + explicit click | `createAuditSanitizer()` in [src/audit-sanitizer.ts](file:///Users/sametmutevelli/dev/ainfo/src/audit-sanitizer.ts) embedded into [src/server/audit-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/audit-js.ts); strips `env`/`headers`/`auth`/URL creds/query/hash/percent-encoded paths/private & multicast hosts/OS paths/CLI & unknown flags/`mcp-remote` local URLs/PEM/`.env`/prefixes/`SHORT_SK_RE`/entropy (PyPI `==` pins normalized before entropy). Tested in `core.test.mjs` Tests 13 & 16 and `server.test.mjs` Test 12 VM sandbox (`0` fetch on paste/sample load). | **PASS** |
| **HB-2** | Zero persistence, strict same-origin CORS, non-echoing errors, zero body/identifier logging, `no-store`, `clipboard-read=()` | Volatile JS memory only (zero Web Storage, cookies, URL writes, `clipboard.readText()`). `POST /api/v1/audit-match` enforces `isAllowedWaitlistOrigin()` (no `ACAO: *` even on `429`/`500`), `Vary: Origin`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `<= 32 KB`, `<= 40` entries, `hasForbiddenAuditKeys()`, static `SyntaxError`/`500` handling. `GET /audit` sets `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, `Cache-Control: no-store`, strict CSP. `logger.ts` adds 35 forbidden keys; `ainfo.audit_run` logs aggregate counts only. Verified in `server.test.mjs` Tests 12 & 13 + `qa-critic` live HTTP `500` test. | **PASS** |
| **HB-3** | Inline pre-paste notice + updated `/privacy`, `/terms`, `/methodology` | Verbatim pre-paste notice directly above `<textarea>` on `/audit`; `/privacy` adds `Stack auditor (/audit)` + `0 ms persisted` row; `/terms` adds informational-match disclaimer + rate limit note; `/methodology` documents client-side stripping, checklist coupling, and neutral Tier 1/2 ranking (zero paid placement). Verified in `server.test.mjs` Tests 12 & 14. | **PASS** |
| **HB-4** | Neutral comparative framing, safety/opt-out exclusions, zero contested-only trigger, anti-spoofing | `shouldShowRelatedLeaner()` (`>= 1500`, `estimated`, or non-contested `C`/`D`/`F`, accounting for `INSECURE_HTTP_ENDPOINT` & `BUNDLED_SCRIPTS`); `findRelatedLeaner()` excludes self, opted-out, `under-review`, and uncontested `critical`/`high` candidates; `getProviderMatchReason()` uses exact repo / curated cross-map only (`com.evil.stripe` & `io.github.randomuser` rejected); verbatim disclaimer rendered with `~` / `(est.)` labels. Verified in `core.test.mjs` Tests 15 & 16 + `server.test.mjs` Test 14. | **PASS** |
| **HB-5** | Axis vs weighted overall deltas, non-guarantee/non-certification copy, `82` vs `45` cap note, `/dispute` link | `computeImprovementChecklist()` derives all deltas from `scorer.ts`/`security.ts` (`LICENSE` `+6` Sec / `+2.1` overall; collisions `+6` Erg / `+1.5` each capped at `+24`/`+6`; Skill `activationTokens` `>800/-4`..`>5000/-30` + Erg `>5800/-20`; `round1(45 * 0.35) = 15.8`), states lifting `82` does not lift `45`, renders `under-review` neutrally, frames STDIO as trade-off, and displays mandatory Legal §5 subtext + `/dispute` & `#badge-h` links. Verified in `core.test.mjs` Tests 14 & 16 + `server.test.mjs` Test 14. | **PASS** |
| **HB-6** | Plain-text nominative fair use, zero third-party logos, `"Cursor"`, Windsurf owner `Cognition AI, Inc.` | `/audit` plain-text formats line uses `"Cursor"` (zero `"Cursor AI"`/`"Cursor Code"`/`"VS Code Auditor"`), `"mcp.json format for VS Code / GitHub Copilot"`, zero logos, global non-affiliation footer; `/terms` attributes Windsurf to `Cognition AI, Inc.`. Verified in `server.test.mjs` Tests 12 & 14 + `qa-critic` scan. | **PASS** |
| **Locked Decisions & `[P-UX-001]`–`[P-UX-009]`** | Exact thresholds, event name, CTA/toast, Light+Dark Direction A hygiene | `relatedTriggerTokens = 1500`, `relatedLimitItemPage = 4`, `relatedLimitAuditRow = 2`, `ainfo.audit_run`, `"Copy Markdown report"` → `"Markdown report copied"`, unchecked-by-default `"Include unmatched entry labels"`, `mdCell()` escaping, `MCP_TOOLS` = `304` tok, `check-stack` `ACAO: *` preserved, zero gradients/shadows/italics/uppercase/weights `800+`/em-dashes/en-dashes/middle-dots/arrows/emojis. Verified in `server.test.mjs` Tests 12–14 + `qa-critic`. | **PASS** |

---

## 4. Test Commands & Results

Command executed under Node 22 (`[P-SW-001]`):
```bash
fnm exec --using=22 npm run typecheck && fnm exec --using=22 npm run build && fnm exec --using=22 npm test
```

Result:
- `tsc --noEmit`: **exit `0`** (`0` errors)
- `tsc`: **exit `0`** (`0` errors)
- `node --no-warnings=ExperimentalWarning --test 'tests/*.test.mjs'`: **exit `0`**
  - `tests 16` | `pass 16` | `fail 0` | `cancelled 0` | `skipped 0` | `todo 0` | `duration_ms 3136.208041`
  - `tests/core.test.mjs`: `9/9` passed (Tests `1, 2, 3, 4, 12, 13, 14, 15, 16`)
  - `tests/server.test.mjs`: `7/7` passed (Tests `5 & 6, 7 & 8, 9 & 10, 11, 12, 13, 14`)

---

## 5. Independent QA Critic Sign-Off

- **Pass 1 (`qa-critic`):** Returned `VERDICT: FAIL`, surfacing 3 High / Hard-Blocker findings (`shouldShowRelatedLeaner` missing `INSECURE_HTTP_ENDPOINT` & `BUNDLED_SCRIPTS` penalties, `sanitizePublicUrl` skipping percent-decoding, `extractFromArgs` leaking unknown CLI flag values & keeping private `mcp-remote` online), 1 Medium global-`500` CORS gap, and Medium/Low hardening suggestions (`SHORT_SK_RE`, IPv6 multicast `ff00::/8`, attached short CLI flags, `round1(45 * 0.35)` rounding, Markdown `mdCell()` escaping, per-server collision tool dedup).
- **Remediation:** All High, Medium, and targeted Low items fixed across `src/recommendations.ts`, `src/audit-sanitizer.ts`, `src/server/index.ts`, `src/server/audit-js.ts`, `src/server/catalog-store.ts`, and locked with regression `Test 16` in `tests/core.test.mjs`.
- **Pass 2 (`qa-critic`):** Re-verified compiled `dist/` output, live HTTP `500` CORS path, VM XSS/`mdCell()` safety, all 15 adversarial sanitizer/checklist/contested assertions, and full `16/16` test suite → **`VERDICT: PASS` (`TOTAL FAILURES: 0`)**.

---

## 6. Follow-Up Items (Non-Blocking)
1. **Deployment & Push (Director):** Build and deploy `v4` Docker image to Cloud Run (`ainfo.dev`) and run `git push` after Gate 3 sign-off. Post-deploy smoke-check `/audit`, `/audit.js`, `POST /api/v1/audit-match`, `/item/:slug`, `/sitemap.xml`, and `/llms.txt` at desktop and `390px` mobile viewports (`[P-UX-007]`).
2. **Triple-Encoded Path Segments (Optional):** `sanitizePublicUrl()` decodes up to 2 percent-encoding passes (single and double encoding verified stripped); a future hardening pass can decode until fixed point with a small bounded cap if desired.
3. **Audit Dedup Telemetry Parity (Minor):** When duplicate pasted entries resolve to the same catalog slug, `matchConfigEntries()` skips the duplicate silently; consider adding an aggregate `dedupCount` field if match-rate ratios need exact reconciliation.
4. **Pre-Existing Local Snapshot Note:** Local `data/latest/catalog.sqlite` contains legacy row `mcp-ai-3droomdesign-3droomdesign-mcp` marked `estimated: true, overallScore: 95, grade: 'A+'` (pre-existing snapshot artifact unrelated to this change; production `10,392`-row GCS snapshot should be confirmed on next pipeline run).
5. **Deferred `P1` Scope (Per PRD):** Pipeline-level `packageIdentifier` field, optional `?include=checklist,related` flag on `GET /api/v1/items/:slug`, volatile in-session stack diff, and inline fuzzy swap picker remain deferred to `P1`.
