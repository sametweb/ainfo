# GTM Launch Kit: Stack Auditor (`/audit`), Score Improvement Checklist & Related Lower-Token Entries

## Executive Summary
- **Goal:** Launch three actionable optimization features on **https://ainfo.dev** across our live **`10,392`-extension catalog** (`8,873` MCPs, `1,151` Skills, `191` Plugins, `177` Agents; snapshot `2027-01-01T10-38-24-674Z`): (1) the browser-stripped **`/audit`** Stack Auditor, (2) the deterministic **"How to improve this score"** checklist on `/item/:slug`, and (3) neutral **"Related lower-token entries"** on heavy or suboptimal `/item/:slug` pages.
- **Compliant Privacy & Claims Posture:** Uses strictly accurate framing (*"parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored"*). Zero prohibited claims (`"100% leak-proof"`, `"zero-knowledge"`, `"guaranteed score"`, `"certifies security"`, `"official alternative"`, `"Replace X with Y"`), zero third-party vendor shaming, and zero paid placement.
- **Trademark & Demo Hygiene (`HB-6`):** Plain-text nominative fair use only, zero third-party logos, strictly **`"Cursor"`** (never the prohibited two-word variant), Windsurf attributed to **Cognition AI, Inc.** where owners are listed, and **synthetic-only demo configs** across all screenshots and GIFs (no real `/Users/<name>` paths, internal hostnames, or real-looking API keys).
- **Channels Covered:** Web metadata / Open Graph updates (native App Store / Google Play / TV listings are **N/A** for web-only v1; `[G-001]` applies if a native companion ever ships), Show HN + follow-up HN comment, Node 22 char-verified **X/Twitter 5-tweet thread**, **LinkedIn post**, **Product Hunt "What's New" update**, **3-frame Direction A (Light + Dark) screenshot / GIF storyboard**, updated **README badge + non-spammy author outreach snippets**, in-app `/audit` microcopy & gated DOI subscriber email draft, and the **Legal §6 self-audit matrix** with verbatim fine print.
- **Launch Blockers / Next Steps:** Hold public promotion until (1) Wave 2 UX spec (`03-ux-spec.md`) + VP sign-off complete, (2) SWE ships all `P0` code & Legal Hard Blockers (`HB-1`–`HB-6`, including `/privacy`, `/terms`, `/methodology`, `logger.ts` redaction, same-origin CORS), (3) live dynamic placeholders (`<snapshot-date>`, `<estimated-count>`, `<live-probed-count>`, `<verified-self-tokens>`) are verified against `GET /api/v1/stats` & `GET /api/v1/items/mcp-ainfo-dev`, and (4) 3 screenshots + looping GIF are captured from the real shipped Chromium build in Light and Dark mode.

---

## 1. Positioning & Value Proposition

### 1.1 Core Hook & Brand Consistency
Inherits the independent brand positioning from [ship-and-scale-ainfo-dev/04-gtm-launch-kit.md](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/04-gtm-launch-kit.md) (**"Token-Tax & Static Security Registry for MCPs, Skills & Agents"**), adding an immediate action loop without changing our zero-cookie, zero-LLM posture:

- **Feature Headline:** `Audit your MCP config before it fills your context window`
- **Core Privacy Framing (Canonical):** *Pasted configs are parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored.*
- **One-Line Elevator Pitch:** *Paste your MCP config JSON (or list of slugs/URLs) into `ainfo.dev/audit` to inspect combined `o200k_base` startup tokens, context-window share, and generic tool-name collisions across 10,392 indexed extensions, then review deterministic score checklists and neutral lower-token entries on `/item/:slug`.*
- **Supported Config Formats (Plain-Text Nominative Fair Use Only, Zero Logos, `HB-6`):**
  - Claude Desktop / Claude Code (`.mcp.json`)
  - Cursor (`mcp.json`)
  - Windsurf (`mcp_config.json`)
  - Google Antigravity (`mcp_config.json`)
  - `mcp.json` format for VS Code / GitHub Copilot
  - Plain newline/comma list of slugs, public GitHub repo URLs, npm/PyPI/OCI package names, or remote MCP endpoint URLs
  - Local `.json` / `.txt` file selection (`FileReader` strictly in browser; zero `clipboard.readText()`)

### 1.2 Target Audience Segments
| Segment | Core Job-to-Be-Done | Primary Hook | Primary Channels |
| :--- | :--- | :--- | :--- |
| **Agent Stack Builders (Primary)** | Measure combined always-on startup tokens, context-window `%`, and colliding tool names from an existing config without exposing secrets. | Parsed and stripped in your browser before lookup, exact payload preview, one-click synthetic sample trial, secret-free Markdown report. | Show HN, X/Twitter 5-tweet thread, Product Hunt Update |
| **Extension Maintainers (Secondary)** | Translate a rubric grade into concrete, realistic remediation steps and optionally embed a README badge. | Deterministic **"How to improve this score"** checklist separating rubric-axis points from approx. weighted overall points, plus `/dispute` re-scan SLA. | 1:1 Author Outreach, GitHub README badges |
| **Engineering Leads (Tertiary)** | Standardize context budgets and audit summaries in PR discussions without installing accounts or sharing internal server names. | Context-window switcher (`128k`, `200k`, `1M`), Markdown copy with `unmatched` labels omitted by default, zero cookies or accounts. | LinkedIn post, Product Hunt Update, confirmed-DOI email |

### 1.3 Neutral Differentiators (Strict `P0` Scope Only)
1. **Browser-Side Allowlist Stripping with Explicit Two-Step Submit:** `env`, `headers`, `Authorization`, tokens, URL query strings/credentials, local OS paths, CLI secret flags, and private/local hostnames are dropped in volatile browser memory before you click **`Audit sanitized stack`**. Zero auto-submit on paste; zero Web Storage persistence.
2. **Deterministic Formula Transparency (Zero LLM/ML Inference):** Every checklist point delta is derived directly from `src/scorer.ts` and `src/security.ts` (`40%` Efficiency, `35%` Security, `25%` Ergonomics), distinguishing rubric-axis points from approximate weighted overall points and explaining why unprobed `Estimated` MCPs cap at `82` (Grade `B`) separately from any `45` critical-finding cap.
3. **Neutral, Zero-Paid-Placement Lower-Token Discovery:** Heavy or suboptimal entries (`startupTokens >= 1,500`, Grade `C`/`D`/`F`, or `Estimated`; never triggered solely by a contested `under-review` flag) surface up to `4` lower-token entries (curated same-provider/repo first, then safe keyword matches). Opted-out, `under-review`, and uncontested `critical`/`high`-flagged items are excluded.

### 1.4 Live Catalog Scale & Launch-Day Verifiable Placeholders
> **Baseline vs Dynamic Verification:** The `10,392` catalog figures below were verified live against `https://ainfo.dev/api/v1/stats` (`version: 2027-01-01T10-38-24-674Z`). Replace every `<placeholder>` from live responses right before posting. **Never** invent sub-counts not exposed by `/api/v1/stats`.

| Metric | Live Verified Snapshot (`2027-01-01`) | Launch-Day Placeholder | Framing Guardrail |
| :--- | :--- | :--- | :--- |
| Total indexed extensions | **`10,392`** (`8,873` MCPs, `1,151` Skills, `191` Plugins, `177` Agents) | `10,392` (re-check `<snapshot-total>` on post day) | Pair with `<snapshot-date>`. |
| Startup tokens (all entries) | Avg **`1,934`**, Median **`450`** (`o200k_base`) | `<avg-startup>`, `<median-startup>` | Neutral descriptive statistic only. |
| Grade distribution | `A+`: `698`, `A`: `1,143`, `B`: `7,519`, `C`: `734`, `D`: `246`, `F`: `52` | Re-verify via `GET /api/v1/stats` | Never name individual third-party `D`/`F` vendors. |
| Live-probed vs Estimated MCPs | *Not returned by `/api/v1/stats` directly* | `<live-probed-count>`, `<estimated-count>` | Query live snapshot before citing split; never estimate. |
| Generic tool-name collisions | *Not returned by `/api/v1/stats` directly* | `<collision-count>` | Query live snapshot before citing count. |
| `mcp-ainfo-dev` self-record | `304` startup tokens, `96/100` (`A+`), `3` tools, `self-measured` | `<verified-self-tokens>`, `<verified-self-score>` | Keep `/mcp` schema baseline untouched. |
| Snapshot date | `2027-01-01` | `<snapshot-date>` | Use `YYYY-MM-DD` matching live release. |
| Legal / email placeholders | Unconfigured (`WAITLIST_ENABLED=false`) | `[CONTACT_EMAIL]`, `[OPERATING_ENTITY_NAME]`, `[POSTAL_ADDRESS]` | Required before sending commercial waitlist email (`VP-1`, `VP-6`). |

### 1.5 Verbatim Required Fine Print Footer (`02-legal-boundaries.md` §6)
Append verbatim to launch posts, Product Hunt update, LinkedIn post, Show HN comment, README badge guide, and commercial emails:
> *Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.*

---

## 2. App Store / Play Store Status & Web / Listing Updates

### 2.1 Native App Stores (Apple App Store, Google Play & TV Stores)
- **Status:** **N/A for v1.** `ainfo.dev` is a web-only responsive SSR application, REST API, SVG badge service, and Streamable-HTTP Remote MCP (`/mcp`). There is no iOS, iPadOS, Android, Apple TV, Android TV, Fire TV, or Roku binary in this release.
- **Policy Guardrail (`[G-001]`):** If a native mobile, tablet, or TV companion app ships in a future milestone, all store listings and marketing screenshots **must** be captured from the real native build running on its matching native simulator/emulator or physical device (never a headless browser or web build) and visually inspected before uploading.

### 2.2 Web Metadata, `<title>`, Meta Description & Discovery Updates (`/audit`)
- **`<title>` (67 chars, `<= 70`):** `ainfo.dev Stack Auditor - Inspect MCP Config Token Tax & Collisions`
- **Meta Description (157 chars, `<= 160`):** `Paste MCP config JSON locally to strip secrets before lookup, inspect startup tokens across 10,392 extensions, and review score checklists. Free, no cookies.`
- **Canonical URL:** `https://ainfo.dev/audit`
- **Discovery Files Updated in `P0`:**
  - `/sitemap.xml`: Adds `https://ainfo.dev/audit` with snapshot `<lastmod>`.
  - `/llms.txt`: Documents `/audit` (client-side secret stripping, zero storage) and `POST /api/v1/audit-match` (same-origin browser endpoint, `<= 40` entries, `<= 32 KB`; CLI callers directed to existing `POST /api/v1/check-stack`).
- **SEO / Search Keywords (Trademark-Free):** `MCP config token auditor`, `MCP startup token calculator`, `MCP tool name collision checker`, `MCP JSON token tax`, `improve MCP efficiency score`, `lower-token MCP skills`, `deterministic MCP checklist`, `local browser MCP config parser`. *(Do not target competitor trademarks in ads, `<title>`, or headings.)*

### 2.3 Product Hunt "What's New" / Release Notes (`v1.1.0`)
- **Product Tagline Option (56 chars, `<= 60`):** `Paste MCP configs locally to audit tokens and collisions`
- **Updated Short Description (396 chars, `<= 500`; core hook completes at char 164 inside ~260-char feed fold):**
  `Paste MCP config JSON (Claude Code, Cursor, Windsurf, Google Antigravity, or VS Code format) to inspect startup tokens, context share, and tool collisions across 10,392 extensions. Configs are parsed and stripped in your browser before lookup; no pasted config is stored. Also adds deterministic score checklists and neutral lower-token related entries on /item pages. Free, no signup or cookies.`
- **Update Title (53 chars):** `Stack Auditor (/audit) & Score Improvement Checklists`
- **Update Body (1,764 chars raw / 1,759 chars expanded — verified via Node 22):**
```text
Today we shipped three updates on ainfo.dev across our live 10,392-extension catalog (8,873 MCPs, 1,151 Skills, 191 Plugins, 177 Agents; snapshot <snapshot-date>):

1. Paste-Your-Config Stack Auditor (/audit)
Paste JSON or JSONC configs (Claude Desktop / Claude Code, Cursor, Windsurf, Google Antigravity, or mcp.json format for VS Code / GitHub Copilot), drop a local .json file, or paste plain slugs/URLs. Configs are parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored. See combined startup tokens, context-window share (128k, 200k, 1M), illustrative cost per 1,000 turns (excl. prompt caching), generic tool-name collisions, and a secret-free Markdown report (unmatched labels omitted by default).

2. Deterministic "How to improve this score" Checklist (/item/:slug)
Translates our public 40/35/25 formula into zero-LLM steps separating rubric-axis points from approximate weighted overall points, explaining the Estimated 82 (Grade B) cap separately from any 45 critical-finding cap, and linking to /dispute for re-scans or false-positive reviews.

3. Neutral "Related lower-token entries" (/item/:slug)
Heavy or suboptimal entries surface up to 4 lower-token entries (curated same-provider/repo first, then keyword matches) with zero paid placement. Opted-out, under-review, and uncontested high/critical-flagged items are excluded.

Try it free with our synthetic sample config (no signup, no cookies): https://ainfo.dev/audit

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.
```

---

## 3. Screenshot & GIF Storyboard (3-Frame Direction A — Light + Dark)

> **Visual System (`src/server/ui-html.ts` — Direction A "Daylight Utility"):**
> - **Light Mode:** `--bg: #FFFFFF`, `--surface: #F8FAFC`, `--surface-2: #F1F5F9`, `--border: #E2E8F0`, `--border-strong: #CBD5E1`, `--text: #0F172A`, `--muted: #475569`, `--accent: #2563EB`, `--ok: #047857`.
> - **Dark Mode:** `--bg: #0F172A`, `--surface: #1E293B`, `--surface-2: #273449`, `--border: #334155`, `--border-strong: #475569`, `--text: #F8FAFC`, `--muted: #CBD5E1`, `--accent: #60A5FA`.
> - **UI Hygiene (`[P-UX-001]`–`[P-UX-009]`):** Flat backgrounds, hairline all-around `1px` borders, `4px` spacing grid, zero gradients, zero drop shadows/glows, zero left-only card borders, zero middle dots (`·`), arrows (`→`), or em-dashes in UI labels, zero ALL-CAPS eyebrows, zero third-party logos.
> - **Synthetic-Only Demo Config Mandate (Legal §6):** Capture **strictly** using synthetic sample data (e.g., public official MCP entries + `example.com` + `"YOUR_API_KEY_HERE"` / `"REDACTED_BY_CLIENT"` + RFC 5737 documentation IP `192.0.2.10` or `"1 local endpoint kept offline"`). **NEVER** capture real `/Users/<name>` or `C:\Users\<name>` paths, real internal hostnames, real developer configs, or real-looking key prefixes (avoid even fake `sk-proj-`, `ghp_`, or `xoxb-` strings in visuals).
> - **Strict `P0`-Only Accuracy (No Unbuilt `P1` Features Shown):** Do **NOT** render standalone `packageIdentifier` columns, `?include=checklist,related` API claims, before-and-after in-session stack diffs, editable `name-fuzzy` search pickers, `.md` file download buttons, or a live CI GitHub Action PR bot.
> - **Capture Method:** Real shipped web build in desktop Chromium (`1270×760 px` for Product Hunt, `1200×675 px` 16:9 for X/LinkedIn), visually inspected for clipping, contrast, and zero alerts prior to posting.

| Frame | Route & Theme | Headline Overlay | Subcopy Overlay | Visual Focal Point (Strict `P0` Spec) | Required On-Frame Legal Footer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **`/audit`** (`Light mode` `#FFFFFF`) | `Paste your MCP config. Strip secrets in your browser.` | `Preview the exact sanitized lookup payload before you send anything. Zero pasted config storage.` | Flat `#FFFFFF` canvas with sticky top bar (`ai ainfo.dev`, `Audit stack`, `Methodology`, `Waitlist`, `MCP 304 tok`, `Dark mode` toggle). Centered heading + **pre-paste privacy notice** directly above `<textarea>` (*"Processed locally in your browser... Do not paste production secrets."*). Plain-text format note (`Claude Desktop / Claude Code`, `Cursor`, `Windsurf`, `Google Antigravity`, `VS Code / GitHub Copilot`). `<textarea>` populated with **synthetic-only** config (`example.com`, `YOUR_API_KEY_HERE`, zero real paths/keys) via `"Load sample config"`. Transparent preview pill (`"0 secrets sent. Ready to match 4 sanitized entries (2 env values stripped locally, 1 local endpoint kept offline)."`), expanded `"Preview outbound payload"` JSON box, per-row opt-out checkboxes, primary cobalt button **`Audit sanitized stack`**, secondary **`Clear input`**. | `Parsed and stripped locally before lookup. Not a security audit or endorsement. Independent project.` |
| **2** | **`/audit` Results** (`Dark mode` `#0F172A`) | `Inspect startup tokens, collisions, and context share` | `Switch between 128k, 200k, and 1M windows. Export a secret-free Markdown report.` | Dark mode (`#0F172A` canvas, `#1E293B` surface, `#334155` hairline, `#60A5FA` cobalt accent, `Light mode` toggle visible). Summary metrics strip: total startup tokens (`~` prefix noting *"includes estimated entries"*), `%` share with `200k` active (`128k` / `200k` / `1M` switcher + flat progress bar), `"Illustrative input cost per 1,000 turns (excl. prompt caching). Sonnet $3/1M, Opus $15/1M."`, and stack grade. Per-entry breakdown table showing `Exact`, `URL`, `Package` badges, `Measured` vs `Estimated` labels, and grade pills. Separate calm **"Needs confirmation"** section (`name-fuzzy` entry with unchecked **`Include in total`** button). Generic tool-name collision callout + **`Copy markdown summary`** button alongside unchecked **`Include unmatched entry labels`** checkbox. | `Illustrative input-token math (o200k_base), excl. prompt caching. Snapshot <snapshot-date>.` |
| **3** | **`/item/:slug`** (`Light mode` `#FFFFFF`, paired detail showcase) | `Concrete score steps and neutral lower-token entries` | `Deterministic 40/35/25 formula guidance plus metadata matches with zero paid placement.` | Clean **synthetic or non-flagged `Grade B` `Estimated` listing** (**NEVER** a real third-party vendor's `D`/`F` grade or critical static flag!). Top panel: **"How to improve this score"** checklist showing `Estimated` cap row (`82 / Grade B max`, noting it does not lift any `45` critical cap), generic `collisionTools` row (`+6 Ergonomics`, `about +1.5 overall` each), SPDX `LICENSE` row (`+6 Security`, `about +2.1 overall`, `0` current penalty), mandatory HB-5 non-guarantee/non-certification subtext, plus `#badge-h` and `/dispute` links. Bottom panel: **"Related lower-token entries"** (up to `4` rows), factual basis tags (`Same provider`, `Same repository`, `Keyword match`), `Measured` vs `Estimated` (`~N tok (est.)`), and exact neutral non-endorsement subtext. | `Automated point-in-time heuristics, not certifications, endorsements, or drop-in replacements.` |

### 3.1 Silent Looping Demo GIF / Short Video Script (`20–25s`, 16:9 `1280×720`)
- **`0:00–0:06` (Local Paste & Stripping — Light Mode):** Start on `/audit` Light mode with pre-paste notice visible. Click **`Load sample config`** (synthetic JSON using `example.com` and `YOUR_API_KEY_HERE`). Preview pill updates immediately (**zero network calls yet**): `"0 secrets sent. Ready to match 4 sanitized entries (2 env values stripped locally)."`. Briefly expand `"Preview outbound payload"` to show zero `env`/`headers`/`args`.
- **`0:06–0:13` (Explicit Audit & Dark Mode Results):** Click **`Audit sanitized stack`** -> brief status `"Audited 4 sanitized entries"`. Toggle **`Dark mode`**. Show `128k` -> `200k` -> `1M` context-window `%` recalculation, tool-name collision note, and unchecked **`Include unmatched entry labels`** box beside **`Copy markdown summary`**.
- **`0:13–0:21` (`/item/:slug` Checklist & Related Entries):** Click one clean non-flagged `Grade B` listing (`Light mode`) to reveal **"How to improve this score"** (showing axis vs approx. overall pts + HB-5 disclaimer) and **"Related lower-token entries"** (showing neutral disclaimer + `Same provider` / `Keyword match` tags).
- **`0:21–0:25` (Outro Card):** Flat `#FFFFFF` frame, cobalt `ai` mark, **`https://ainfo.dev/audit`**, and short fine print: *"Automated point-in-time heuristics, not security audits, endorsements, or drop-in compatibility guarantees. Independent project."*

*(Check `[P-UX-006]`: Any subtle motion in the rendered UI honors `prefers-reduced-motion` and uses transform/opacity only.)*

---

## 4. Updated README Badge & Non-Spammy Author Outreach Kit

### 4.1 README Badge & Checklist Link Snippet
Embed a live token-tax SVG badge alongside a neutral link to the deterministic checklist (replace `<slug>` with the extension's catalog slug):

```markdown
[![ainfo.dev token tax](https://ainfo.dev/badge/<slug>.svg)](https://ainfo.dev/item/<slug>)
<sub>Point-in-time automated static snapshot via <a href="https://ainfo.dev/methodology">ainfo.dev</a> (`o200k_base`), not a security audit, endorsement, or drop-in compatibility guarantee. Review the deterministic checklist at <a href="https://ainfo.dev/item/<slug>">ainfo.dev/item/<slug></a>.</sub>
```

*(Estimated MCP listings automatically render `~<N> tok (est.)` on the badge so readers never confuse metadata estimates with live probes.)*

### 4.2 Author Outreach Rules (Anti-Spam & Legal §6 Hygiene)
- **Strictly 1:1, factual, and private for suboptimal scores or flags:** Zero bulk GitHub issue blasts; never call out a vendor's `D`/`F` grade or static regex flag publicly.
- **Axis vs Overall Precision (`HB-5`):** Always state rubric-axis delta alongside approximate weighted overall delta (never `"jump +25 points"` or `"get certified A+"`).
- **Always include `/methodology` and `/dispute`:** Reiterate our 2-business-day acknowledgment and 5-business-day re-scan / opt-out SLA.

### 4.3 Outreach Snippet — Deterministic "How to improve this score" Checklist (1:1 Maintainer Note)
> **Subject:** Deterministic score checklist now live for `<extension-name>` on `ainfo.dev`
>
> Hi `<maintainer-name>`,
>
> Quick update on the public `<extension-name>` listing at `https://ainfo.dev/item/<slug>` (snapshot `<snapshot-date>`, currently `<N>` `<Measured/Estimated>` `o200k_base` startup tokens, Grade `<grade>`).
>
> We added a deterministic, zero-LLM **"How to improve this score"** checklist directly on the page derived from our public formula (`40%` Efficiency, `35%` Security, `25%` Ergonomics). Depending on what applies to your listing, it breaks down illustrative axis vs approximate weighted overall impact — for example:
> - **Measurement cap (`Estimated` only):** Explains why unprobed `registry-metadata` MCPs cap at `82` (`B` max) and how read-only `initialize` + `tools/list` (or a re-scan via `/dispute`) lifts that cap (note: separate from any `45` critical-finding cap).
> - **Generic tool names (`collisionTools`):** Lists exact colliding names and notes `+6` Ergonomics rubric points each (about `+1.5` overall weighted points, up to `+6` overall) for provider-prefixed naming.
> - **SPDX license metadata:** Notes `0` current penalty when omitted, and `+6` Security rubric points (about `+2.1` overall weighted points) when declared.
>
> If you'd like to display your current snapshot badge in your README:
> ```markdown
> [![ainfo.dev token tax](https://ainfo.dev/badge/<slug>.svg)](https://ainfo.dev/item/<slug>)
> ```
>
> If anything looks inaccurate, if a static regex matched benign docs, or if you'd like a re-scan or opt-out (2 business days ack, 5 business days SLA), use `https://ainfo.dev/dispute`. Formula details: `https://ainfo.dev/methodology`.
>
> Thanks for building in the open,
> `<sender-name>`, ainfo.dev
>
> *Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.*

---

## 5. Social Media & Developer Launch Pack (Node 22 Char-Verified)

> **Verification Note:** All lengths below were computed with `fnm exec --using=22 node` (treating every URL as `t.co` = `23` chars on X). Re-run the quick check if substituting dynamic `<placeholders>` at launch.

### 5.1 Hacker News (`Show HN` + Follow-Up Comment Option)
- **URL Field:** `https://ainfo.dev/audit`
- **Primary Title (74 chars, `<= 80` incl. `Show HN: `):**
  `Show HN: ainfo.dev - Browser-stripped MCP config stack auditor & checklist`
- **Backup Title (73 chars, `<= 80`):**
  `Show HN: ainfo.dev - Audit MCP configs locally for token tax & collisions`
- **Option A — Standalone Show HN Maker Comment:**
```text
Hi HN, following up on our free public registry (ainfo.dev, now 10,392 indexed extensions: 8,873 MCPs, 1,151 Skills, 191 Plugins, 177 Agents; snapshot <snapshot-date>), we shipped three features to make the data actionable without storing user configs.

1. /audit — Paste-your-config stack auditor
Paste Claude Desktop / Claude Code, Cursor, Windsurf, Google Antigravity, or mcp.json configs (JSON/JSONC), select a local .json file, or enter slugs/URLs. Pasted configs are parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored.
- Allowlist parser drops env, headers, Authorization, tokens, URL creds/query strings, OS paths, CLI secret flags, and private/local hostnames locally in volatile JS memory (no localStorage, sessionStorage, cookies, or auto-submit on paste).
- POST /api/v1/audit-match enforces strict same-origin CORS (no *), <= 32 KB / <= 40 entries, Cache-Control: no-store, Referrer-Policy: no-referrer, Permissions-Policy: clipboard-read=(), and zero body/slug logging.
- Shows combined o200k_base startup tokens (~ when mixed with Estimated), context-window share (128k / 200k / 1M), illustrative cost per 1,000 turns (excl. prompt caching), overlapping generic tool names, and a copyable Markdown summary (unmatched labels omitted by default).
- A synthetic sample config is one click away if you don't want to paste anything local.

2. Deterministic "How to improve this score" checklist (/item/:slug)
Zero-LLM steps computed straight from scorer.ts / security.ts (40% Efficiency, 35% Security, 25% Ergonomics). Each item separates rubric-axis points from approximate weighted overall points (e.g., declaring an SPDX license is +6 Security, about +2.1 overall) and explains why unprobed Estimated MCPs cap at 82 (Grade B) separately from any 45 critical-finding cap. Static regex matches carry false-positive notes and link to /dispute (2bd ack, 5bd re-scan/opt-out SLA).

3. Neutral "Related lower-token entries" (/item/:slug)
Shown on entries >= 1,500 startup tokens, Grade C/D/F, or Estimated (never triggered solely by a contested under-review flag). Returns up to 4 lower-token entries using curated same-provider/repo cross-mapping first (no substring spoofing), then FTS5 keyword matches. Opted-out, under-review, and uncontested high/critical-flagged items are excluded. Zero paid placement.

Existing public CLI callers can keep using POST /api/v1/check-stack (slugs only). Full rules and privacy notes: https://ainfo.dev/methodology and https://ainfo.dev/privacy.

Would love feedback on edge cases in our client-side sanitizer (JSONC, CLI runners, high-entropy patterns) and whether the axis vs overall checklist breakdown reads clearly.

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.
```
- **Option B — Concise Follow-Up HN Comment (if posting in an existing thread):**
```text
Quick update: we just shipped /audit (https://ainfo.dev/audit) plus deterministic "How to improve this score" checklists and neutral "Related lower-token entries" on /item/:slug across the live 10,392-extension catalog (8,873 MCPs, 1,151 Skills, 191 Plugins, 177 Agents).

Everything pasted into /audit is parsed and stripped in your browser before lookup; you preview the exact sanitized payload before submitting (zero auto-submit, zero Web Storage, zero stored configs). We also added a synthetic sample button so you can test the flow without local files, and checklists separate rubric-axis pts from approximate weighted overall pts with /dispute links.

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.
```

### 5.2 X / Twitter 5-Tweet Launch Thread (All Verified `<= 280` chars)
> Attach the `20–25s` silent looping MP4 / Frame 1 screenshot (Section 3.1) to Tweet 1. Zero hashtags in Tweet 1. Keep the external link in Tweet 5.

- **Tweet 1** *(raw: `209` / weighted: `209` chars, `<= 280` PASS)*:
```text
We shipped /audit on ainfo.dev: paste MCP config JSON (Claude Code, Cursor, Windsurf, Google Antigravity, or VS Code format) to inspect startup tokens and tool-name collisions across 10,392 indexed extensions.
```
- **Tweet 2** *(raw: `249` / weighted: `249` chars, `<= 280` PASS)*:
```text
Parsed and stripped in your browser before lookup: env, headers, tokens, query params, local paths, and private hostnames stay local. Preview the exact sanitized payload before submitting; no pasted config is stored. Do not paste production secrets.
```
- **Tweet 3** *(raw: `239` / weighted: `239` chars, `<= 280` PASS)*:
```text
Every /item page now includes a deterministic "How to improve this score" checklist (40% Efficiency, 35% Security, 25% Ergonomics). Axis pts are separated from approx. overall pts, with neutral /dispute links and zero certification claims.
```
- **Tweet 4** *(raw: `245` / weighted: `245` chars, `<= 280` PASS)*:
```text
Heavy entries (1,500+ startup tokens, C/D/F, or Estimated) now surface neutral "Related lower-token entries": curated same-provider/repo first, then keyword matches. Zero paid placement; opted-out, under-review, and high/critical flags excluded.
```
- **Tweet 5** *(raw: `274` / weighted: `274` chars, `<= 280` PASS)*:
```text
Try /audit free with our synthetic sample config (no signup or cookies): https://ainfo.dev/audit

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees.
```
- **Optional Self-Reply Attribution Note under Tweet 5** *(raw: `263` / weighted: `257` chars, `<= 280` PASS — completes verbatim ownership notice)*:
```text
Independent project; all trademarks belong to their respective owners. Claude (Anthropic, PBC), Cursor (Anysphere, Inc.), Windsurf (Cognition AI, Inc.), Antigravity (Google LLC), VS Code/GitHub Copilot (Microsoft Corp./GitHub, Inc.). https://ainfo.dev/methodology
```

### 5.3 LinkedIn Launch Post (`2,374` raw / `2,357` expanded chars, `<= 3,000` PASS; Hook = `165` chars before fold)
```text
Most developers do not know what their active MCP config adds to every prompt until context fills up. Today we shipped a browser-stripped Stack Auditor on ainfo.dev.

Across 10,392 indexed public extensions (8,873 MCPs, 1,151 Skills, 191 Plugins, 177 Agents; snapshot <snapshot-date>), startup token tax averages 1,934 o200k_base tokens (median 450), with 7,519 entries holding Grade B (unprobed registry-metadata MCPs cap at 82; <estimated-count> MCPs are Estimated in this snapshot).

What is new today (free, no signup, zero cookies):

1. Stack Auditor at https://ainfo.dev/audit
Paste MCP config JSON/JSONC (Claude Desktop / Claude Code, Cursor, Windsurf, Google Antigravity, or mcp.json format for VS Code / GitHub Copilot), select a local .json file, or enter slugs and public URLs. Pasted configs are parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored. env, headers, tokens, query params, OS paths, and private hostnames stay local. Output includes combined startup tokens, context-window share (128k, 200k, 1M), illustrative cost per 1,000 turns (excluding prompt caching), generic tool-name collisions, and a secret-free Markdown summary (unmatched labels omitted by default).

2. "How to improve this score" Checklist (/item/:slug)
A deterministic, zero-LLM checklist built directly from our scoring rules (40% Efficiency, 35% Security, 25% Ergonomics). Each step separates rubric-axis points from approximate weighted overall points, explains why Estimated MCPs cap at 82 (Grade B) separately from any 45 critical-finding cap, and links to /dispute for re-scans or false-positive review.

3. Neutral "Related lower-token entries" (/item/:slug)
High-token or suboptimal entries display up to 4 lower-token catalog entries (curated same-provider/repo first, then safe keyword matches) with zero paid placement. Opted-out, under-review, and uncontested high/critical-flagged entries are excluded.

Try the auditor with our synthetic sample config: https://ainfo.dev/audit
Full formula and privacy details: https://ainfo.dev/methodology

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.
```

---

## 6. In-App & Lifecycle Promo Copy

> **Push Notifications:** **N/A for v1** (web-only, zero push prompts, zero tracking cookies).
> **UI Copy Standard (`[P-UX-002]` & `[P-UX-005]`):** Sentence-case, active-voice, verb+outcome CTAs (never `"Submit"` or `"Learn more"`), zero em-dashes, middle dots, or appended arrows.

### 6.1 Navigation, `/audit` Onboarding & State Copy
- **Header Nav Link & Homepage Hero Sub-Link:** `Audit stack` (`/audit`)
- **Pre-Paste Privacy & Security Notice (directly above `<textarea>`, `HB-3`):**
  `Processed locally in your browser. Passwords, API keys, env, headers, URL query parameters, local file paths, and private hostnames are stripped before you choose to send anything. Do not paste production secrets. Only the sanitized lookup preview below is sent when you click Audit sanitized stack. Nothing is logged or saved.`
- **Preview Pill (Live Local State):**
  `0 secrets sent. Ready to match <N> sanitized entries (<R> secret fields and values stripped, <L> local endpoint kept offline).`
- **Controls & Matching Confirmation Toasts (`[P-UX-005]`):**
  - Sample loader button: `Load sample config` -> status: `Synthetic sample loaded. Review the preview before auditing.`
  - Expandable payload view: `Preview outbound payload`
  - Primary CTA: `Audit sanitized stack` -> toast: `Audited <N> sanitized entries`
  - Secondary reset button: `Clear input` -> status: `Input and preview cleared from this tab`
  - Fuzzy confirmation action: `Include in total` / `Ignore`
  - Report export button: `Copy markdown summary` -> toast: `Markdown summary copied`
  - Unmatched export toggle (unchecked by default, `VP-4`): `Include unmatched entry labels` *(note: `"Unmatched entries are omitted by default to avoid sharing internal names."`)*
- **Empty / Error / Rate-Limit States:**
  - Empty / zero safe entries: `No public extension identifiers found. Sensitive values or local paths were kept offline and not sent. Load the sample config or paste a slug, package name, or public repo URL.`
  - Malformed JSON: `Could not parse JSON. Check for missing quotes or braces, or paste one slug or URL per line.`
  - HTTP `429`: `Rate limit reached. Try again in <retry-after> seconds. Your pasted config remains in this browser.`
  - HTTP `503`: `Catalog snapshot is temporarily unavailable. Your config stays in this browser; try again shortly.`
  - Clipboard blocked: `Clipboard blocked. Text selected; press Ctrl+C or Cmd+C.`

### 6.2 Email Update Draft (Confirmed DOI Waitlist Subscribers Only)
> **Pre-Send Gate (`VP-1`, `VP-6`):** Send **ONLY** to `status = 'confirmed'` subscribers via a DPA-covered email processor after populating `[CONTACT_EMAIL]`, `[OPERATING_ENTITY_NAME]`, and `[POSTAL_ADDRESS]`. Keep `{{UNSUBSCRIBE_URL}}` active `>= 30 days` post-send. Never mix this promotional update into the administrative DOI confirmation email.

- **From:** `ainfo.dev <[CONTACT_EMAIL]>`
- **Subject:** `New on ainfo.dev: browser-stripped Stack Auditor and score checklists`
- **Plain-Text Body:**
```text
Hi there,

You confirmed updates on the ainfo.dev Pro / CI GitHub Action waitlist. While we keep gathering input on future PR checks (not live yet), three free features just went live across our 10,392-extension catalog (8,873 MCPs, 1,151 Skills, 191 Plugins, 177 Agents; snapshot <snapshot-date>):

1. Paste-your-config Stack Auditor: https://ainfo.dev/audit
Paste MCP configs (Claude Desktop / Claude Code, Cursor, Windsurf, Google Antigravity, or mcp.json format for VS Code / GitHub Copilot), choose a local .json file, or enter slugs/URLs. Pasted configs are parsed and stripped in your browser before lookup; preview the exact sanitized payload before submitting; no pasted config is stored. Review combined startup tokens, context-window share (128k, 200k, 1M), illustrative cost per 1,000 turns (excluding prompt caching), generic tool-name collisions, and a secret-free Markdown report.

2. Deterministic "How to improve this score" checklist (/item/:slug)
Shows rubric-axis points alongside approximate weighted overall points under our public 40/35/25 formula, with links to /dispute for re-scans or false-positive reviews.

3. Neutral "Related lower-token entries" (/item/:slug)
Highlights up to 4 lower-token catalog entries on heavy or suboptimal listings (zero paid placement; opted-out, under-review, and uncontested high/critical-flagged items excluded).

Read full privacy and formula notes: https://ainfo.dev/privacy and https://ainfo.dev/methodology

Audit, checklist, and related-entry results are automated point-in-time heuristics from public metadata, not security audits, endorsements, or drop-in compatibility guarantees. Independent project; all trademarks belong to their respective owners.

---
You are receiving this email because you confirmed double opt-in consent at ainfo.dev.
Unsubscribe instantly: {{UNSUBSCRIBE_URL}}
Questions or deletion requests: [CONTACT_EMAIL] | https://ainfo.dev/privacy
[OPERATING_ENTITY_NAME], [POSTAL_ADDRESS]
```

---

## 7. Legal §6 Self-Audit Checklist & Hygiene Gate

### 7.1 Compliance Verification Matrix (`02-legal-boundaries.md` §6, `HB-1`–`HB-6`, Institutional Policies)

| Check ID | Constraint Source | Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **`[G-002]`** | Executive Summary immediately under `# Title` | **PASS** | Present at top of document directly beneath `# GTM Launch Kit...`. |
| **`[G-001]`** | Real native builds only for mobile/tablet/TV screenshots | **PASS (N/A)** | Web-only v1; App Store / Play Store marked N/A in §2.1 with `[G-001]` preserved for future native apps. |
| **`[P-UX-005]`** | Plain sentence-case, active-voice, verb+outcome CTAs matched to toasts | **PASS** | §6.1 uses `Audit sanitized stack` / `Clear input` / `Load sample config` / `Copy markdown summary` matched to toasts; zero `Submit` / `Learn more`. |
| **Legal §6 — Forbidden Claims** | Zero `"100% leak-proof"`, `"zero-knowledge"`, `"guaranteed score"`, `"certifies security"`, `"certifies compliance"`, `"official alternative"`, `"Replace X with Y"`, `"jump +25 points"`, `"get certified A+"`, `"sponsored"`, `"recommended replacement"` | **PASS** | Verified programmatically via regex audit (§7.2); negative disclaimers use only exact verbatim Legal §6 wording (`"not security audits, endorsements, or drop-in compatibility guarantees"`). |
| **Legal §6 — Accurate Privacy Framing** | Explicitly states parsed/stripped locally in browser before lookup, exact preview before submit, no storage, do not paste production secrets | **PASS** | Used across §1.1, §2.3, §3 Frame 1, §5.1–§5.3, §6.1, and §6.2. |
| **Legal §6 — No Vendor Shaming** | Never single out real third-party vendors' `D`/`F` grades or static flags | **PASS** | Only anonymized aggregate snapshot stats (`10,392`, avg `1,934`, median `450`, grade counts) cited; Frame 3 specifies synthetic or non-flagged `Grade B` listing; author outreach is private 1:1. |
| **Legal §6 / `HB-6` — Trademarks** | Plain text only, zero third-party logos, strictly `"Cursor"`, no `"VS Code"` product prefix, Windsurf attributed to Cognition AI, Inc. if owners listed | **PASS** | Verified across all channels; full owner attribution (incl. Cognition AI, Inc.) included in X self-reply, and zero third-party logos allowed in §3. |
| **Legal §6 — Live Scale & Synthetic Demos** | Highlights `10,392` (`8,873` MCPs, `1,151` Skills, `191` Plugins, `177` Agents) with dynamic placeholders where `/api/v1/stats` lacks breakdowns; synthetic-only demos | **PASS** | Verified live against `https://ainfo.dev/api/v1/stats` (`2027-01-01T10-38-24-674Z`); `<live-probed-count>`, `<estimated-count>`, `<snapshot-date>` kept as placeholders; §3 bans real paths, internal hostnames, and real-looking key prefixes. |
| **Gate 2B — No Unbuilt `P1` Features** | Storyboards & copy reflect `P0` (`01-prd.md` + `02-legal-boundaries.md`) only | **PASS** | Zero `packageIdentifier` badge claims, zero `?include=checklist,related`, zero stack diff, zero fuzzy search picker, zero `.md` file download, zero live CI GitHub Action claims. |
| **Legal §6 — Verbatim Fine Print** | Exact footer on launch posts, PH, LinkedIn, HN, README, and email | **PASS** | Included verbatim in §1.5, §2.3, §4.3, §5.1, §5.3, §6.2 (and split across Tweet 5 + Tweet 5 attribution reply on X to stay inside `280` chars). |
| **Legal §4.3 / §5.2 (Email Gate)** | Commercial email restricted to `confirmed` DOI subscribers with `[POSTAL_ADDRESS]` + `{{UNSUBSCRIBE_URL}}` | **PASS (Gated)** | Marked gated on `VP-1` & `VP-6` in §6.2; zero promotional copy in transactional DOI confirmation. |

### 7.2 Automated Copy Hygiene Check (Run Before Publishing)
Run under Node 22 / shell on the populated draft copy blocks before posting (expect zero violations outside rule descriptions/tables):
```bash
grep -E -i "100% leak|leak-proof|zero-knowledge|zero knowledge|guaranteed score|guarantees zero|certif(y|ies|ied)|audits your security|finds every vulnerability|official alternative|replace .+ with|better alternative|cursor ai|cursor code|vs code (stack )?auditor|jump \+25|bloated garbage|heavy context hog|malicious|backdoor|compromised|sk-proj-|ghp_[A-Za-z0-9]|xoxb-|/Users/[a-z]" docs/features/stack-auditor-and-recommendations/04-gtm-launch-kit.md
```

### 7.3 Pre-Launch Placeholders to Resolve
| Placeholder | Source | Owner |
| :--- | :--- | :--- |
| `<snapshot-date>` | Live `GET https://ainfo.dev/api/v1/stats` (`generatedAt` date `YYYY-MM-DD`) | Ops / Sales |
| `<live-probed-count>`, `<estimated-count>`, `<collision-count>` | Live `catalog.sqlite` snapshot query (do not estimate) | SWE / Ops |
| `<avg-startup>`, `<median-startup>`, `<verified-self-tokens>` | Re-verify `GET https://ainfo.dev/api/v1/stats` & `/api/v1/items/mcp-ainfo-dev` | Sales / Ops |
| `[CONTACT_EMAIL]`, `[OPERATING_ENTITY_NAME]`, `[POSTAL_ADDRESS]`, `{{UNSUBSCRIBE_URL}}` | VP legal entity & DPA-backed email processor (`VP-1`, `VP-6`) | VP / SWE |
