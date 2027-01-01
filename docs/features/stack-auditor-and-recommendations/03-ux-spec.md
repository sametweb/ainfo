# UX Specification: Paste-Your-Config Stack Auditor, Score Improvement Checklist & Related Lower-Token Entries

## Executive Summary
- **Goal:** Integrate three calm, Daylight Utility (Direction A) experiences into live `ainfo.dev` (`df14df7`, `MCP 304 tok`): a dedicated `/audit` two-step client-side stack auditor, a deterministic `"How to improve this score"` checklist on `/item/:slug`, and neutral `"Related lower-token entries"` on heavy or suboptimal `/item/:slug` pages.
- **Design & Privacy Posture:** Reuses live Light + Dark mode tokens (`prefers-color-scheme` + `localStorage` key `ainfo-theme`, zero cookies), flat backgrounds, strict `4px` spacing grid, and WCAG AA `>= 4.5:1` contrast in both themes; enforces **zero auto-submit on paste**, inline pre-paste privacy notice, live sanitized preview + `<details>` exact JSON payload, per-row opt-out checkboxes, and unchecked-by-default `"Include unmatched entry labels"` Markdown export.
- **Deliverables & Verification:** Two self-contained interactive standalone HTML mockups (`[UX-001]`) are ready for VP visual review: [audit.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/audit.html) and [item-detail-recommendations.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/item-detail-recommendations.html). Both passed `vm.Script` syntax verification, craft/policy checks (`[P-UX-001]` through `[P-UX-009]`), WCAG AA contrast checks, and functional secret-stripping tests against synthetic configs.
- **Reconciled Tensions / Next Steps:** Four minor PRD-vs-Legal alignment items are flagged in Section 6.3 (`startupTokens >= 1500` vs `>= 2000` trigger, `limit = 4` vs `6` related entries, `ainfo.audit_run` vs `ainfo.audit_match` telemetry name, and existing em-dash in `src/constants.ts:188` `HEURISTIC_DISCLAIMER`). Zero production files under `src/` were touched; ready for Gate 2 review and VP sign-off pause.

---

## 1. Integration Map (Existing App)

### 1.1 Entry Points & Navigation Changes

All changes extend the existing sticky `<header>`, hero sub-links, detail layout, and global `<footer>` in [ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts) without redesigning `/` or adding clutter.

| Route | Existing Header Links (`ui-html.ts`) | Proposed Header Links | Additional Entry Point |
| :--- | :--- | :--- | :--- |
| `/` (Home) | `Methodology`, `Waitlist`, `MCP 304 tok`, `Dark mode` | `Audit stack` (`/audit`), `Methodology`, `Waitlist`, `MCP 304 tok`, `Dark mode` | Quiet secondary link `"Audit your config"` inside `.hero-sub` beside `"Copy MCP endpoint"` and `"Pro CI waitlist"` |
| `/audit` (New) | N/A | `Audit stack` (`aria-current="page"`), `Methodology`, `MCP 304 tok`, `Dark mode` | Canonical URL `https://ainfo.dev/audit`, linked from `/sitemap.xml` and `/llms.txt` |
| `/item/:slug` | `Back to registry`, `Methodology`, `JSON`, `Dark mode` | `Back to registry`, `Audit stack` (`/audit`), `Methodology`, `JSON`, `Dark mode` | Links to `#badge-h` and pre-filled `/dispute?slug=...&version=...&source=...` from checklist |
| `/methodology`, `/dispute`, `/privacy`, `/terms` | `Back to registry`, sibling link, `Waitlist`, `Dark mode` | Add `Audit stack` (`/audit`) where header width permits (`<= 4` text links) | Inline prose links to `/audit` on `/methodology` and `/privacy` |

### 1.2 Reused Live Codebase Files & Design Tokens

Verified directly from repository source (`[P-UX-007]`):

- **Shared CSS & SSR document shell:** [src/server/ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts#L84-L595) (`SHARED_CSS`, `renderHeader()`, `renderFooter()`, `renderDocument()`, `renderDetailHtml()`).
- **Theme initialization & toggle logic:** [src/server/theme-init-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/theme-init-js.ts#L1-L9) (`localStorage` key `'ainfo-theme'` only, zero cookies) and [src/server/app-js.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/app-js.ts#L31-L55) (`isDarkNow()`, `syncThemeBtn()`, `showToast()`, `copyText()`).
- **Badge rendering:** [src/server/badge-svg.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/badge-svg.ts#L1-L66) (left `#1E293B`, right grade fills `#047857`, `#1D4ED8`, `#B45309`, `#C2410C`, `#B91C1C`).
- **Scoring, security, and cost logic:** [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts#L1-L199) (`computeEfficiencyScore()`, `computeErgonomicsScore()`, `scoreToGrade()`, `GENERIC_COLLISION_TOOL_NAMES`), [src/tokenizer.ts](file:///Users/sametmutevelli/dev/ainfo/src/tokenizer.ts#L29-L40) (`estimateCostPer1kTurns()`), [src/constants.ts](file:///Users/sametmutevelli/dev/ainfo/src/constants.ts#L1-L213) (`NON_AFFILIATION_NOTICE`, `HEURISTIC_DISCLAIMER`, `SECURITY_RULES_DOC`, `OFFICIAL_SKILL_REPOS`, `RECOGNIZED_REVERSE_DNS_PREFIXES`, `RATE_LIMITS`).
- **CSP & HTTP headers:** [src/server/index.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts#L53-L82) (`HTML_CSP`: `script-src 'self'; connect-src 'self'`).
- **Live MCP startup tokens:** Verified via `fnm exec --using=22 npx tsx` as **`304`** (`MCP 304 tok`).

| Token | Light Mode (`:root`) | Dark Mode (`prefers-color-scheme: dark` / `[data-theme="dark"]`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg` | `#FFFFFF` | `#0F172A` | Page background, input backgrounds, nested note boxes |
| `--surface` | `#F8FAFC` | `#1E293B` | Input panel, checklist card, related list, export card |
| `--surface-2` | `#F1F5F9` | `#273449` | Progress tracks, mockup-only preview bar |
| `--border` | `#E2E8F0` | `#334155` | 4-sided card borders, row separators, header/footer rules |
| `--border-strong` | `#CBD5E1` | `#475569` | Textarea border, secondary buttons, warning/review borders |
| `--text` | `#0F172A` | `#F8FAFC` | Headings, entry titles, numeric totals, toast background |
| `--muted` | `#475569` | `#CBD5E1` | Body prose, descriptions, table cells, secondary nav |
| `--dim` | `#58677E` | `#94A3B8` | Labels, metadata, footer copy, helper hints |
| `--accent` | `#2563EB` | `#60A5FA` | Primary CTA fill (Light), active nav link, focus ring, progress fill |
| `--accent-ink` | `#FFFFFF` | `#0F172A` | Primary CTA text, logo mark text |
| `--accent-soft` | `rgba(37, 99, 235, 0.08)` | `rgba(96, 165, 250, 0.14)` | Selected window button, Tier 1 `"Same provider"` tag |
| `--ok` / `--ok-soft` | `#047857` / `#ECFDF5` | `#34D399` / `#132A2E` | Grade A/A+, `"0 secrets sent"` pill, axis delta text |
| `--info` / `--info-soft` | `#1D4ED8` / `#EFF6FF` | `#7DD3FC` / `#1A2C42` | Grade B, `Under review` pill/banner, package/URL tags |
| `--warn` / `--warn-soft` | `#92400E` / `#FFFBEB` | `#FBBF24` / `#2E2718` | Grade C, `Estimated` token text, `82` cap notice, `429` alert |
| `--d-tone` / `--d-soft` | `#9A3412` / `#FFF7ED` | `#FB923C` / `#2F211B` | Grade D pill |
| `--bad` / `--bad-soft` | `#B91C1C` / `#FEF2F2` | `#FCA5A5` / `#311D25` | Grade F pill, parse/validation errors |

*(Flat backgrounds only: zero gradients, zero `box-shadow`, zero left-only card accent borders per `[P-UX-001]` and `[P-UX-003]`.)*

### 1.3 Live Global Footer (Reused Verbatim)

All pages including `/audit` and `/item/:slug` retain the exact 7 footer links and verbatim `NON_AFFILIATION_NOTICE` from [ui-html.ts:552-565](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts#L552-L565):

- Links: `Methodology`, `Dispute / Opt-Out`, `Privacy Policy`, `Terms & Disclaimers`, `REST API`, `llms.txt`, `Sitemap`
- Legal text: `"All product names, logos, and trademarks are property of their respective owners. ainfo.dev is an independent project and is not affiliated with or endorsed by any listed vendor or registry. Grades are point-in-time automated static heuristics, not security audits or endorsements."`

---

## 2. End-to-End User Flows

### 2.1 Pillar 1: `/audit` Two-Step Stack Auditor

```mermaid
flowchart TD
  Start["User visits /audit from header, hero, or direct URL"] --> ReadNotice["Reads inline pre-paste privacy notice above textarea"]
  ReadNotice --> Input["Pastes JSON / JSONC / plain list, clicks Load sample config, or selects local .json file"]
  Input --> LocalParse["Client-side allowlist parser runs in volatile JS memory (ZERO fetch calls)"]
  LocalParse --> ParseCheck{"Valid input and <= 256 KB?"}
  ParseCheck -- "No (malformed JSON / .env / > 256 KB)" --> ErrState["Inline error with direct next step; CTA disabled"]
  ParseCheck -- "Yes" --> Strip["Drops env, headers, auth, query/hash, OS paths, private hosts, secret args, high-entropy strings"]
  Strip --> Preview["Live status pill: '0 secrets sent; N sanitized entries ready' + row checkboxes + JSON payload details"]
  Preview --> OptOut["User optionally unchecks private aliases or inspects exact JSON payload"]
  OptOut --> ClickAudit["User clicks primary CTA: 'Audit sanitized stack'"]
  ClickAudit --> Post["Same-origin POST /api/v1/audit-match (<= 32 KB, <= 40 entries, no-store)"]
  Post --> ApiStatus{"HTTP response?"}
  ApiStatus -- "400 / 413 / 429 / 503 / network" --> KeepInput["Retain textarea and preview; show actionable error + retry guidance"]
  ApiStatus -- "200 OK" --> Render["Toast 'Audited N sanitized entries'; render Summary, Matched, Fuzzy (excluded), Collisions, Unmatched, Swaps"]
  Render --> Window["Optional: switch context window (128k / 200k / 1M) live client-side"]
  Render --> FuzzyToggle["Optional: toggle name-fuzzy candidate into total client-side"]
  Render --> Export["Optional: Copy Markdown report (unmatched excluded by default) -> Toast 'Markdown report copied'"]
```

### 2.2 Pillars 2 & 3: `/item/:slug` Checklist & Related Lower-Token Entries

```mermaid
flowchart TD
  Visit["User or maintainer opens /item/:slug"] --> ScoreRender["Render header, grade pill, SVG badge, footprint metrics"]
  ScoreRender --> Checklist["computeImprovementChecklist(item) renders 'How to improve this score'"]
  Checklist --> CheckBranch{"State check"}
  CheckBranch -- "Grade A+ & zero deductions" --> Optimal["Show optimal confirmation box + README badge & methodology links"]
  CheckBranch -- "Under review finding" --> ReviewRow["Render contested code as 'Pending maintainer review' (neutral, no removal pressure)"]
  CheckBranch -- "Estimated 82 cap active" --> CapBox["Render cap notice stating lifting 82 does not lift 45 critical cap"]
  CheckBranch -- "Actionable deductions" --> StepRows["Render deterministic rows: axis pts vs weighted overall pts + /dispute link"]

  ScoreRender --> RelGate{"Eligible for Related lower-token entries?"}
  RelGate -- "No (lean A/A+ OR sole trigger is contested security flag)" --> HideRel["Hide entire section cleanly (zero heading or empty card)"]
  RelGate -- "Yes (heavy startupTokens or non-contested C/D/F or Estimated)" --> QueryRel["findRelatedLeaner(item): exclude self, opted-out, under-review, uncontested critical/high"]
  QueryRel --> RelEmpty{"Matches found?"}
  RelEmpty -- "0 matches" --> HideRel
  RelEmpty -- "1..N matches" --> ShowRel["Tier 1 same-provider/repo first, then Tier 2 keyword match + Legal disclaimer"]
```

---

## 3. Screen-by-Screen Specification

### 3.1 Screen A: `/audit` Dedicated Stack Auditor

Mockup reference: [mockups/audit.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/audit.html)

#### Layout Hierarchy (`.wrap`, `max-width: 880px`)
1. **Header (`.wrap-wide`, `64px` desktop, wraps cleanly `<= 720px`):** `ainfo.dev` logo, `Audit stack` (`aria-current="page"`), `Methodology`, `MCP 304 tok` copy button, `Dark mode` toggle.
2. **Page Heading (`.page-head`, `max-width: 680px`):**
   - `h1`: `"Audit your MCP stack locally"`
   - Lead (`<p>`): `"Paste an MCP config JSON or list of slugs, repo URLs, or package names to check combined startup tokens, context-window share, and tool-name collisions."`
   - Supported formats (`<p class="formats-line">`, plain text only, zero third-party logos): `"Supports Claude Desktop, Claude Code, Cursor, Google Antigravity, Windsurf, mcp.json format for VS Code / GitHub Copilot, or plain slug and URL lists."`
3. **Input Panel (`.panel`, flat `--surface`, `1px solid --border`, `border-radius: 12px`, `padding: 20px`):**
   - **Pre-paste privacy notice** (`role="note"`, directly above `<textarea>`): exact verbatim wording in Section 4.1.
   - Label + limit hint: `"MCP config JSON or entry list"` / `"Max 256 KB local input, up to 40 entries"`.
   - `<textarea id="configInput">` (`min-height: 200px`, monospace `13px/20px`, `spellcheck="false"`).
   - Action row: `"Load sample config"` (secondary), `"Open local .json file"` (`<label>` wrapping `<input type="file" accept=".json,.txt">`, strictly `FileReader`, zero `clipboard.readText()`), `"Clear input"` (ghost), plus right-aligned hint `"Zero auto-submit on paste"`.
   - Inline alert slot (`role="alert"`, `aria-live="assertive"`).
4. **Live Sanitized Preview Card (`.preview-card`, flat `--bg`, `1px solid --border`, `border-radius: 12px`, `padding: 20px`):**
   - Status pill (`role="status"`, `aria-live="polite"`): **`"0 secrets sent; N sanitized entries ready"`**.
   - Meta summary line reporting stripped field count, offline local endpoint count, and row opt-out instruction (never echoing stripped values).
   - Per-row checklist (`<ul class="entry-check-list">`) with checkbox (`checked` by default on public entries, `disabled` + `"Kept offline"` tag on private/local hosts), sanitized label, extracted descriptor (`urlOriginPath` / `packageId` / `slug` / alias), and dropped-field summary (e.g., `"Dropped: headers, URL params stripped"`).
   - Collapsible `<details>`: **`"Inspect exact JSON payload"`** rendering pretty-printed JSON of the exact outbound `POST /api/v1/audit-match` body.
   - Submit bar: primary CTA **`"Audit sanitized stack"`** (disabled when `0` sendable entries) + inline note `"Same-origin request to POST /api/v1/audit-match with no-store headers, zero body logging, and volatile memory only."`
5. **Audit Results Section (revealed after explicit click, `border-top: 1px solid --border`):**
   - Heading: `"Stack audit results"` + snapshot date (`"Snapshot YYYY-MM-DD (o200k_base)"`).
   - **Summary strip (4 columns desktop, 2 columns `<= 820px`):**
     - Combined startup tax (`~N tok` when mixed with Estimated; `"Includes Estimated entries"` vs `"All included entries Measured"`).
     - Context window share (`%` + flat `<progress>` bar + segmented buttons **`128k` / `200k` / `1M`**, default `200k`).
     - Illustrative cost / `1k` turns (`$Sonnet / $Opus` prefixed with `~` if estimated; `"Sonnet $3/1M, Opus $15/1M (excl. prompt caching)"`).
     - Stack grade badge (`A+` to `F`).
   - **Matched entries table (`.table-scroll`):** Columns `Entry` (linked to `/item/:slug`), `Kind`, `Startup tokens`, `Security`, `Grade`, `Match basis` (`exact`, `url`, `package`, or `name-fuzzy (opted in)`).
   - **Needs confirmation (`name-fuzzy`) panel:** Shown only when fuzzy matches exist; **excluded from totals by default**. Toggle button `"Include in total"` / `"Exclude from total"` recalculates totals, `%`, cost, collisions, and grade live client-side.
   - **Two-column details:** `"Detected tool-name collisions"` (shared generic names + server list) and `"Unmatched entries"` (`"Not found in current snapshot. Request indexing"` link to `/dispute`, never revealing opt-out status).
   - **Neutral lower-token suggestions grid:** Shown only when any included match has related lower-token suggestions; verbatim Legal §5 disclaimer above cards; `~` and `(est.)` whenever either side is estimated.
   - **Copyable Markdown report panel:**
     - Primary button **`"Copy Markdown report"`** → matched toast **`"Markdown report copied"`**.
     - Unchecked-by-default checkbox **`"Include unmatched entry labels"`** with helper copy `"(excluded by default to avoid sharing internal server names in PRs or Slack)"`.
     - Collapsible `<details>`: `"Preview generated Markdown report"`.
     - Footer note: `"Illustrative input cost per 1,000 turns (excl. prompt caching). Sonnet $3/1M, Opus $15/1M. Snapshot YYYY-MM-DD."`

#### `/audit` State Matrix

| State | Visual Treatment | Exact Copy / Next Step |
| :--- | :--- | :--- |
| **Empty (initial)** | Neutral pill (`--surface`), CTA disabled | `"Paste a config or load the sample config to preview sanitized entries"` |
| **Sample config loaded** | Green pill (`--ok-soft`), synthetic placeholders stripped live, CTA enabled | Toast: `"Sample config loaded"`. Pill: `"0 secrets sent; 5 sanitized entries ready"`. |
| **Sanitized preview (partial redact)** | Green pill + meta counts; private host row disabled with `"Kept offline"` tag | `"N secret fields or values stripped locally. 1 local endpoint kept offline. Uncheck any row to omit it before sending."` |
| **0 safe entries after stripping** | Amber pill (`--warn-soft`), CTA disabled | `"No public extension identifiers found. Sensitive values or local paths were kept offline and not sent."` |
| **Malformed JSON / `.env` paste / `> 256 KB`** | Alert box (`--bad-soft`), CTA disabled, zero `fetch()` | JSON: `"Could not parse JSON. Check for missing quotes or braces, or paste one slug or URL per line."` / `.env`: `"No public extension identifiers found. Environment assignment lines were kept offline and not sent."` / Size: `"Input exceeds 256 KB. Trim your file to 40 servers or fewer and try again."` |
| **`> 40` entries parsed** | Amber inline notice, first 40 kept in preview | `"Only the first 40 entries are included per audit. Uncheck or trim extras to audit the rest separately."` |
| **Submitting (loading)** | CTA disabled + label `"Auditing stack"`, preview retained | Prevents duplicate clicks while awaiting `POST /api/v1/audit-match`. |
| **HTTP `400` / `403` / `413`** | Alert box (`--bad-soft`), textarea + preview retained | Static non-echoing messages (e.g., `"Audit requests must come from this site. Reload the page and try again."`). |
| **HTTP `429` Rate limit** | Amber notice (`--warn-soft`), reads `Retry-After` | `"Rate limit reached (HTTP 429). Wait N seconds and click Audit sanitized stack again."` |
| **HTTP `503` / network error** | Alert box (`--bad-soft`), textarea + preview retained | `"Catalog snapshot is temporarily unavailable. Your config stays in this browser; try again shortly."` |
| **All unmatched** | Summary shows `0 tok` + `"No matched entries included in totals yet."` | Lists unmatched labels neutrally with link to `/` search and `/dispute`. |
| **Only `name-fuzzy` matches** | Headline total remains `0 tok` until user toggles `"Include in total"` | Prevents speculative guesses from distorting the Stack Grade. |
| **Clipboard blocked on copy** | Fallback toast + open preview instruction | `"Clipboard blocked. Open preview and press Ctrl+C or Cmd+C."` |

---

### 3.2 Screen B: `/item/:slug` (Detail Page Additions)

Mockup reference: [mockups/item-detail-recommendations.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/item-detail-recommendations.html)

#### Placement in Existing `.layout` Main Column
Existing section order stays intact, with both new sections inserted right after `"Summary and token footprint"` (before `"Extracted tool definitions"` and `"Security and supply-chain findings"`), so maintainers and stack builders immediately see actionable next steps after reading the grade and metrics:

1. `Summary and token footprint` (existing)
2. **`How to improve this score`** *(NEW, Pillar 2)*
3. **`Related lower-token entries`** *(NEW, Pillar 3, conditionally hidden)*
4. `Extracted tool definitions` (existing, when `tools.length > 0`)
5. `Security and supply-chain findings` (existing)

#### `"How to improve this score"` Component Design
- Subtext directly under `<h2>`: exact Legal §5 non-guarantee / non-certification paragraph (Section 4.2).
- Optional `.note-cap` box (amber `--warn-soft`, 4-sided `--border-strong`) when `estimated === true` (`82` cap) or an uncontested `critical` finding (`45` cap) is active; explicitly clarifies **`"Lifting the 82 Estimated cap does not lift any active 45 critical-finding cap."`**
- Checklist container (`<ul>` inside `--surface`, `1px solid --border`, `border-radius: 12px`):
  - Left side: category pill (`Measurement`, `Efficiency`, `Ergonomics`, `Security`, `Metadata`, `Under review`), plain active-voice sentence-case title, and concrete metric/target explanation grounded in `scorer.ts`/`security.ts`.
  - Right side (stacks left on `<= 720px`): tabular mono **axis delta** (`+16 Efficiency`, `+18 Ergonomics`, `+6 Security`, `Lifts 82 cap only`, `Pending review`) above muted **approximate weighted overall delta** (`about +6.4 overall`, `about +4.5 overall`, `about +2.1 overall`, `Uncapped score: 91 (A)`, `0 pending outcome`).
- Footer action links: `"Request a re-scan"` (`/dispute?slug=...&version=...&source=...`), `"Copy README badge"` (`#badge-h`), `"Read scoring formula"` (`/methodology`).

#### `"Related lower-token entries"` Component Design
- Heading: **`"Related lower-token entries"`**
- Verbatim Legal §5 disclaimer directly under `<h2>` (Section 4.2).
- Flat bordered list (`--surface`, `1px solid --border`, `border-radius: 12px`), Tier 1 entries first (`"Same provider"` / `"Same repository"` tinted with `--accent` on `--accent-soft`), followed by Tier 2 neutral keyword matches (`"Keyword match"`).
- Each row shows linked name (`/item/:slug`), `kind`, `provider`, `Measured` vs `Estimated` label, startup tokens (`~` in `--warn` if estimated), neutral token delta (`"~7,460 fewer startup tokens (est.)"` when either entry is estimated), and compact grade badge.

#### `/item/:slug` State Matrix

| Mockup / Production State | `"How to improve this score"` | `"Related lower-token entries"` |
| :--- | :--- | :--- |
| **Heavy MCP (`D`, `8,420 tok`, `38 tools`, `3 collisions`, `STDIO`, no `LICENSE`)** | 5 deterministic rows (`+16 Efficiency / ~+6.4`, `+18 Ergonomics / ~+4.5`, `+10 Ergonomics / ~+2.5`, `+6 Security / ~+2.1`, `18 Security swing / ~6.3` framed as deployment trade-off) | Visible: 2 Tier 1 `"Same provider"` Skills + 2 Tier 2 `"Keyword match"` MCPs (`~` on Estimated match) |
| **Estimated MCP (`B`, `82` cap, uncapped `91 A`)** | Amber `.note-cap` (`82` cap does not lift `45` critical cap) + `"Lifts 82 cap only"` row + optional Efficiency row | Visible: 1 Tier 1 Skill + 1 Tier 2 MCP, all deltas prefixed with `~` and `(est.)` |
| **Under Review (`64 tok` skill, contested `PROMPT_INJECTION_OVERRIDE`)** | `.note-cap` review notice + neutral `Pending review` checklist row (`0` removal demand) + optional activation-body row | **Hidden cleanly** (`startupTokens < 1500` and contested security flag must never trigger comparative suggestions) |
| **Already `A+` (`42 tok` skill, `99/100`, `0` deductions)** | Green `.optimal-box`: `"No actionable deductions in this snapshot."` + badge/methodology links | **Hidden cleanly** (zero heading, zero empty box) |

---

## 4. Legal & Trust Integration (`02-legal-boundaries.md` §5 Compliance)

### 4.1 `/audit` Mandatory Disclosures & Controls
- **Inline Pre-Paste Notice (directly above `<textarea>`, `HB-3`):**
  > `"Processed locally in your browser. Passwords, API keys, env, headers, URL query parameters, local file paths, and private hostnames are stripped before you choose to send anything. Do not paste production secrets. Only the sanitized lookup preview below is sent when you click Audit sanitized stack. Nothing is logged or saved."`
- **Two-Step Consent Gate (`HB-1`, `HB-2`):** Zero `fetch()` on paste/input/file select; live preview pill (`"0 secrets sent; N sanitized entries ready"`), per-row opt-out checkboxes, expandable exact JSON payload, and explicit `"Audit sanitized stack"` button. Volatile JS memory only (`ainfo-theme` stays the sole `localStorage` key; zero cookies, zero `sessionStorage`, zero `IndexedDB`, zero URL query params).
- **Clipboard Safety:** `<textarea>` + local `<input type="file">` (`FileReader`) only; zero `navigator.clipboard.readText()`; `Permissions-Policy: clipboard-read=()` header on `/audit`.
- **Markdown Report Safety (`VP-4`):** `"Include unmatched entry labels"` checkbox is **unchecked by default**. Report appends `"Generated locally via ainfo.dev automated static snapshot (YYYY-MM-DD). Not a security audit."`
- **Cost & Estimate Disclosure:** `"Illustrative input cost per 1,000 turns (excl. prompt caching). Sonnet $3/1M, Opus $15/1M."` Prefix totals/costs with `~` and `(est.)` whenever any included match is `Estimated`.
- **Nominative Fair Use Trademarks (`HB-6`):** Plain text only, zero third-party logos; strictly **`"Cursor"`** (never `"Cursor AI"` / `"Cursor Code"`); **`"mcp.json format for VS Code / GitHub Copilot"`**; Windsurf attributed to Cognition AI, Inc. if owners are enumerated on `/terms`; global non-affiliation footer present on `/audit`.
- **Synthetic Sample Config:** Uses `example.com`/`example.org`, `YOUR_API_KEY_HERE`, `YOUR_TOKEN_HERE`, `EXAMPLE_PLACEHOLDER` only (zero looks-real `sk-proj-...`, `ghp_...`, or real `/Users/<name>` paths).

### 4.2 `/item/:slug` Mandatory Disclosures (`HB-4`, `HB-5`)
- **`"How to improve this score"` subtext (verbatim):**
  > `"Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety."`
- **`"Estimated"` cap interaction wording:**
  > `"Lifting the 82 Estimated cap does not lift any active 45 critical-finding cap."`
- **`"Related lower-token entries"` subtext (verbatim):**
  > `"Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement."`
- **Static regex false-positive note:** Every regex-triggered checklist row notes `"may occur in defensive docs or test fixtures"` / `"May be a false positive in docs or setup guides"` and links to `/dispute`.
- **Disallowed terms verified absent:** Zero `"Replace X with Y"`, `"Drop-in replacement"`, `"Better alternative"`, `"STDIO is unsafe"`, `"100% leak-proof"`, `"guaranteed"`, `"Submit"`, `"Learn more"`, `"Cursor AI"`, `"Cursor Code"`, or `"VS Code Auditor"`.

### 4.3 Trust Page Updates Required in Implementation
- **`/privacy`:** Add `"Stack auditor (/audit)"` documenting local allowlist stripping, volatile JS memory only, zero server persistence/body logging, `no-store` responses, and `<= 24h` HMAC rate limiting.
- **`/terms`:** Clarify `/audit`, checklists, and `"Related lower-token entries"` are automated informational heuristics (not endorsements, parity warranties, or security certifications); attribute Windsurf to Cognition AI, Inc. if listing owners.
- **`/methodology`:** Document `/audit` sanitization, deterministic checklist coupling to `scorer.ts`/`security.ts`, and neutral Tier 1/Tier 2 ranking + exclusions (zero paid placement).

---

## 5. Accessibility & Responsiveness

### 5.1 Contrast Verification (WCAG AA `>= 4.5:1` Checked Programmatically)

| Token Pair | Light Mode Ratio | Dark Mode Ratio | Status |
| :--- | :--- | :--- | :--- |
| `--text` / `--bg` | `17.85:1` | `17.06:1` | Pass AA |
| `--muted` / `--bg` | `7.58:1` | `12.02:1` | Pass AA |
| `--dim` / `--bg` | `5.74:1` | `6.96:1` | Pass AA |
| `--dim` / `--surface` | `5.49:1` | `5.71:1` | Pass AA |
| `--dim` / `--surface-2` | `5.24:1` | `4.89:1` | Pass AA |
| `--accent` / `--bg` | `5.17:1` | `7.02:1` | Pass AA |
| `--accent` / `--surface` | `4.94:1` | `5.75:1` | Pass AA |
| `--accent` / `--accent-soft` (blended) | `4.65:1` | `5.58:1` (`4.52:1` on `--surface`) | Pass AA |
| `--accent-ink` / `--accent` | `5.17:1` | `7.02:1` | Pass AA |
| `--ok` / `--ok-soft` | `5.21:1` | `7.81:1` | Pass AA |
| `--warn` / `--warn-soft` | `6.84:1` | `8.86:1` | Pass AA |
| `--d-tone` / `--d-soft` | `6.88:1` | `6.85:1` | Pass AA |
| `--info` / `--info-soft` | `6.16:1` | `8.49:1` | Pass AA |
| `--bad` / `--bad-soft` | `5.91:1` | `8.30:1` | Pass AA |

### 5.2 Keyboard, Screen-Reader & Mobile Ergonomics
- **Skip link & landmarks:** `<a href="#main-content" class="skip-link">`, semantic `<header>`, `<nav aria-label="Primary">`, `<main tabindex="-1">`, `<section aria-labelledby="...">`, `<footer>`, `<nav aria-label="Footer">`.
- **Live regions:** Sanitized preview pill uses `role="status" aria-live="polite"`; parse/input errors use `role="alert" aria-live="assertive"`; toast uses `role="status" aria-live="polite" aria-atomic="true"`.
- **Form & toggle semantics:** Explicit `<label for="...">` on textarea, file input, and checkboxes; `aria-pressed` on theme toggle, `128k`/`200k`/`1M` window buttons, and fuzzy `"Include in total"` toggle; `aria-current="page"` on active `Audit stack` header link; `:focus-within` outline on styled `.file-label` button; `:focus-visible` `2px solid var(--accent)` ring everywhere.
- **Mobile (`<= 720px`) & tablet (`<= 820px`):**
  - Header wraps into clean two-row bar with `>= 44px` minimum height on all links/buttons (`theme-btn`, `nav-mcp`, `btn-primary`, `btn-secondary`, `btn-ghost`, `win-btn`, `btn-copy`, nav links).
  - `/audit` summary strip collapses `4 -> 2` columns (`<= 820px`), two-column collisions/unmatched and swap grid collapse `2 -> 1`, entry preview rows stack vertically, and matched entries table scrolls horizontally inside `.table-scroll`.
  - `/item/:slug` `.layout` collapses `1.85fr 1fr -> 1fr` (`<= 820px`), checklist rows and related rows stack cleanly with left-aligned deltas (`<= 720px`).
- **Craft Rules (`[P-UX-001]`–`[P-UX-009]`):** Strict `4px` spacing grid (all margins/paddings/gaps/radii multiples of `4px`), nested radii (`12px` card with `4px` inner controls), zero `linear-gradient`/`box-shadow`/single-side card borders/italics/`text-transform: uppercase`/weights `800+`/em-dashes/en-dashes/middle-dots/arrows/emojis, `text-wrap: balance` on headings, `text-wrap: pretty` on `<p>`, `cubic-bezier(0.22, 1, 0.36, 1)` on toast/button opacity/transform only, full `prefers-reduced-motion: reduce` support.

---

## 6. Engineering Handoff Notes

### 6.1 Reusable Modules & New Assets
- **No new image assets, third-party fonts, or icon libraries needed.** Reuse inline `ai` logo mark, existing CSS variables/classes from [ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts), and `renderBadgeSvg()` from [badge-svg.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/badge-svg.ts).
- **New client script:** Serve `/audit` JS strictly from `'self'` (e.g., `src/server/audit-js.ts` mounted at `GET /audit.js`) so `HTML_CSP` (`script-src 'self'; connect-src 'self'`) stays airtight with zero inline scripts.
- **Security headers on `GET /audit`:** Add `Referrer-Policy: no-referrer`, `Permissions-Policy: clipboard-read=()`, and `Cache-Control: no-store`.
- **New server/pure modules:** `src/recommendations.ts` (`computeImprovementChecklist()` consuming shared `scorer.ts`/`security.ts` constants), `CatalogStore.matchConfigEntries()`, `CatalogStore.findRelatedLeaner()`, `POST /api/v1/audit-match` (same-origin `isAllowedWaitlistOrigin()`, no `*`, `Vary: Origin`, `Cache-Control: no-store`, `<= 32 KB`, `<= 40` entries, static non-echoing `400` messages), and expanded `FORBIDDEN_NORMALIZED_KEYS` in `src/server/logger.ts`.

### 6.2 Implementation Gotcha Caught During Mockup Smoke Testing
- **Version-pin entropy false positive:** During functional testing of `mockups/audit.html`, `uvx example-issues-mcp==1.4.0` was initially dropped by the Shannon-entropy check because `length >= 24 && entropy >= 3.5` ran *before* `normalizePackage()` stripped the PyPI pin `==1.4.0` (and before distinguishing `==` from a `KEY=VALUE` `.env` assignment!).
- **Required SWE behavior:** In `extractFromArgs()`, identify runner package pins (`==`, `>=`, `<=`, `~=`, `@version`), strip them inside `normalizePackage()`, validate strictly against the safe package regex (`^[a-z0-9][a-z0-9._-]*$` or `@scope/pkg`), and apply the secret-prefix + entropy gate to the normalized identifier and all non-package tokens.

### 6.3 PRD / Legal / Codebase Tensions Flagged for Gate 2 & VP Review

| # | Item | Sources | UX Spec Handling / Recommendation |
| :--- | :--- | :--- | :--- |
| 1 | **`Related lower-token entries` trigger threshold** | `01-prd.md` §2.4 says `startupTokens >= 1500` or `C/D/F` or `estimated`; `00-brief.md` & `02-legal-boundaries.md` §4.2 say `>= 2000` or `C/D/F` (optionally `B` measured) | Mockups work for both (`8,420 tok` and `Estimated B`); recommend locking **`>= 1500` or non-contested `C/D/F` or `estimated`** (matching PRD §2.4) in SWE build. |
| 2 | **`findRelatedLeaner()` max count** | `01-prd.md` §2.4 specifies `limit = 4`; `02-legal-boundaries.md` §4.2/§7.3 specifies `4 to 6` (`limit = 6`) | Recommend **`limit = 4`** on `/item/:slug` (matches mockup, keeps detail page calm per `[UX-001]`) and `limit = 2` per matched item on `/audit`. |
| 3 | **Structured log event name** | `01-prd.md` uses `ainfo.audit_run` (`exactCount`, `urlCount`, `packageCount`, `fuzzyCount`, ...); `02-legal-boundaries.md` §7.2 uses `ainfo.audit_match` (`matchedCount`, ...) | Both emit strictly aggregate counts (zero PII). Align on one canonical name (`ainfo.audit_run` preferred for consistency with `ainfo.waitlist_signup`). |
| 4 | **Markdown copy CTA label** | Director brief specifies `"Copy Markdown report"` / `"Markdown report copied"`; `01-prd.md` says `"Copy markdown summary"` | Mockup and UX spec lock **`"Copy Markdown report"`** with matched toast **`"Markdown report copied"`** (`[P-UX-005]`). |
| 5 | **Existing em-dash in `HEURISTIC_DISCLAIMER`** | [src/constants.ts:188](file:///Users/sametmutevelli/dev/ainfo/src/constants.ts#L188) uses `"snapshot — informational only"` (and `src/scorer.ts` verdicts contain `—`) | Mockups use clean punctuation without em-dashes per `[P-UX-002]`. Optional minor cleanup for SWE during build if desired (avoiding scope creep otherwise). |
| 6 | **Mobile header link count** | `/` adds `Audit stack` (`5` controls including `MCP 304 tok` + `Dark mode`) | Tested CSS wraps cleanly at `<= 720px` with `>= 44px` targets; visually verify rendered `/` and `/audit` at `390px` viewport post-build (`[P-UX-007]`). |

### 6.4 Mockup Deliverables (Standalone Interactive HTML)
- **Pillar 1 (`/audit`):** [docs/features/stack-auditor-and-recommendations/mockups/audit.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/audit.html) — interactive states (`Empty`, `Sanitized preview`, `Audit results`, `Parse error`, `HTTP 429`), live client-side allowlist sanitizer, row opt-outs, `<details>` JSON payload, `128k`/`200k`/`1M` switcher, opt-in fuzzy candidate toggle, Markdown report preview/copy with default-omitted unmatched checkbox, and live Light/Dark mode toggle.
- **Pillars 2 & 3 (`/item/:slug`):** [docs/features/stack-auditor-and-recommendations/mockups/item-detail-recommendations.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/stack-auditor-and-recommendations/mockups/item-detail-recommendations.html) — interactive states (`Heavy MCP (D)`, `Estimated MCP (B)`, `Under Review`, `Already A+`), exact `scorer.ts`/`security.ts` math, inline SVG badge, suppression proof for `Under Review` and `Already A+`, and live Light/Dark mode toggle.
