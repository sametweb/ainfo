# UX & Design Specification: Ship & Scale `ainfo.dev` (Direction A: Daylight Utility)

## Executive Summary
- **Approved Direction:** **Direction A — Daylight Utility** (VP-selected search-first minimalist direction): pure white `#FFFFFF` canvas, soft `#F8FAFC` surfaces, crisp `#E2E8F0` borders, deep slate `#0F172A` ink, and calm cobalt `#2563EB` accent in Light mode — paired with refined slate dark `#0F172A` / `#1E293B` / `#60A5FA` in Dark mode (`prefers-color-scheme` default + instant header toggle, zero cookies, WCAG AA `>= 4.5:1` in both themes).
- **Canonical Final Mockups (Self-Contained, Zero External CDNs):**
  - [index.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/index.html) — Home / Search-First Registry with centered `52px` search bar, spacious scannable list rows, slide-over quick-preview drawer, floating stack dock, and Active vs Coming Soon waitlist switcher
  - [item-detail.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/item-detail.html) — Canonical `/item/:slug` detail page with `Measured` / `Estimated (2.4x)` / `Under review` toggle, all-around bordered heuristic disclaimer, native `<progress>` cobalt bars, AA SVG badge preview, license row, and dispute link
  - [legal-and-methodology.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/legal-and-methodology.html) — `72ch` prose layout covering `/methodology`, `/dispute`, `/privacy`, and `/terms`
  - [status-and-waitlist.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/status-and-waitlist.html) — All 8 status & DOI landing screens (`410` retired legacy, `410` opted out, `404`, `503`, confirm valid/expired, unsubscribe valid/invalid)
- **Rules & Legal Compliance:** Satisfies 100% of `02-legal-boundaries.md` Hard Blockers (trademark-safe `<h1>`/`<title>`, zero third-party logos, dynamic `MCP 304 tok` count, global footer with all 7 required links + verbatim non-affiliation notice, heuristic disclaimer + `auditedAt` + dispute link, `~<N> tok (est.)`, muted `Under review` state, fail-closed DOI waitlist, zero cookie banner) and all project UX rules `P-UX-001`–`P-UX-009` (flat backgrounds, zero gradients/glows, strict `4px` spacing grid, nested radii, max weight `700`, zero italics, zero `·`/`→`/`—`/ALL-CAPS, verb+outcome CTAs matched to confirmation toasts).
- **Important CSP Note for SWE:** Mockups use a tiny inline `<head>` theme script for local file preview; in production SSR under strict `CSP script-src 'self'`, serve it as a tiny synchronous external `/theme-init.js` (or apply a per-request CSP nonce) so zero inline scripts exist without authorization.
- **Next Gate:** Ready for **Gate 2A / VP Sign-Off → `swe-manager` implementation**.

---

## 1. Integration Map (Existing App)

### 1.1 Audited Source Files & Changes Required
| Existing File | Role Today | Direction A Update |
| :--- | :--- | :--- |
| [src/server/ui-html.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/ui-html.ts) (`542` lines) | Single-file dark-only SSR templates with radial gradient, 3-column card kit, inline `<script>`, `onclick`, and `alert()`. | Replace `SHARED_CSS` with Daylight Utility Light + Dark tokens (§1.3); replace card grid with centered search-first hero + spacious horizontal list rows + slide-over quick-preview drawer (§3.2); update detail, legal, and status renderers to match `mockups/*.html`; emit `/theme-init.js` + `/app.js` defer script tags (remove inline `<script>`, `onclick`, and `alert()`). |
| [src/server/badge-svg.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/badge-svg.ts) (`54` lines) | Shields-style `height="20"` SVG badges at `GET /badge/:slug.svg`. | Replace `·` with clean double-space (`tokLabel + '  ' + gradeLabel`), left fill `#1E293B`, AA-compliant right fills (`A+/A`: `#047857`, `B`: `#1D4ED8`, `C`: `#B45309`, `D`: `#C2410C`, `F`: `#B91C1C`, neutral: `#475569`), append `~` and `(est.)` when `rec.estimated === true`, escape `'` in `escapeXml()`, and support `invalid slug` (`400`) / `rate limited` (`429`). |
| [src/server/index.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/index.ts) (`237` lines) | Native `node:http` router. | Mount `/methodology`, `/dispute`, `/privacy`, `/terms`, `/waitlist/confirm`, `/waitlist/unsubscribe`, `/theme-init.js`, `/app.js`, `POST /api/v1/waitlist`, `301 /index.html -> /`, `410` legacy & opt-out routes, `404` HTML, `503` unavailable HTML; emit tight CSP (`script-src 'self'`) + security headers; pass `dataSource`, `mcpStartupTokens`, `waitlistEnabled`, `contactEmail`, `postalAddress`, and `snapshotVersion` into renderers. |
| [src/server/mcp-handler.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/mcp-handler.ts) (`206` lines) | Streamable-HTTP MCP (`MCP_TOOLS` = **`304`** `o200k_base` tokens today). | Export `MCP_TOOLS` / `getMcpStartupTokens()` as single source of truth; attach `_meta` / `disclaimer` to tool outputs (not schemas). |
| [src/server/catalog-store.ts](file:///Users/sametmutevelli/dev/ainfo/src/server/catalog-store.ts) (`285` lines) | SQLite FTS5 store, GCS loader, `checkStack()`. | Surface `dataSource` (`"gcs" \| "local-fallback" \| "unavailable"`), `degraded`, and `estimatedCount` / `hasEstimated` on `StackCheckResult`. |
| [src/scorer.ts](file:///Users/sametmutevelli/dev/ainfo/src/scorer.ts) (`152` lines) | Composite weights (`40/35/25`), grade cutoffs, `verdict`. | Update lines `133`, `135`, `137` to Legal §4.2 neutral wording. |
| [src/security.ts](file:///Users/sametmutevelli/dev/ainfo/src/security.ts) (`169` lines) | `TRUSTED_ORGS`, `RISK_PATTERNS`, transport checks, missing-license `-3` penalty. | Strip leading `\uFEFF` BOM (or emit `info: UTF8_BOM_PRESENT`, zero penalty), rename `VERIFIED_ORG` to `CURATED_OFFICIAL_REPO`, soften rule messages to factual heuristic wording. |
| [src/pipeline/discover.ts](file:///Users/sametmutevelli/dev/ainfo/src/pipeline/discover.ts) (`298` lines) | MCP registry & 9 `OFFICIAL_SKILL_REPOS`. | Fix reverse-DNS spoofing (`lines 106-108`) and expose the 9 curated repos for `/methodology`. |
| [src/pipeline/run-pipeline.ts](file:///Users/sametmutevelli/dev/ainfo/src/pipeline/run-pipeline.ts) (`184` lines) | `buildSelfAinfoMcpRecord()`. | Remove `Math.max(96, ...)` floor, read shared `MCP_TOOLS`, label `measurementMethod: 'self-measured'`, align root `LICENSE` with `'MIT'` claim. |
| [src/types.ts](file:///Users/sametmutevelli/dev/ainfo/src/types.ts) (`95` lines) | Shared TypeScript interfaces. | Add `estimated: boolean`, `'self-measured'` in `MeasurementMethod`, optional `reviewStatus?: { status: 'under-review'; since: string; findingCodes: string[] }`, and `estimatedCount` on `StackCheckResult`. |

### 1.2 Route & Navigation Map
| Route | Method | Status | View | Header | Footer | Sitemap |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `GET` | `200` / `503` | Search-first Home + slide-over drawer (or `503` card) | Logo | — | Yes |
| `/item/:slug` | `GET` | `200` / `410` / `404` | Full permalink detail page (or opt-out `410` / `404`) | — | — | Yes (non-opted-out) |
| `/item/:slug/` | `GET` | `301` | Redirect to `/item/:slug` | — | — | No |
| `/methodology` | `GET` | `200` | Methodology prose page | Yes | Yes | Yes |
| `/dispute` | `GET` | `200` | Dispute, re-scan, opt-out (accepts `?slug=&version=&source=`) | — | Yes | Yes |
| `/privacy` | `GET` | `200` | GDPR Art. 13 & CCPA Privacy Policy | — | Yes | Yes |
| `/terms` | `GET` | `200` | Terms & Disclaimers (`#dmca`, `#rate-limits`, `#no-resale`) | — | Yes | Yes |
| `/#waitlist` | Anchor | `200` | Non-modal waitlist panel on `/` | Yes | — | No |
| `/api/v1/waitlist` | `POST` | `200`/`400`/`403`/`405`/`413`/`429`/`503` | JSON (strict same-origin, zero `ACAO: *`) | — | — | Disallow |
| `/waitlist/confirm?token=...` | `GET` | `200` / `400` / `410` | Confirmation status card | — | Yes | Disallow |
| `/waitlist/unsubscribe?token=...` | `GET` | `200` / `400` / `410` | Unsubscribe status card | — | Yes | Disallow |
| `/api/v1/stats`, `/llms.txt`, `/sitemap.xml` | `GET` | `200` | Machine-readable endpoints | — | Yes | No |
| `/index.html` | `GET`/`HEAD` | `301` | Redirect to `/` (`max-age=86400`) | — | — | No |
| `18` legacy `/*.html`, any other `/*.html` | `GET`/`HEAD` | `410` | Branded retired page | — | Footer | No |
| `/script.js`, `/style.css` | `GET`/`HEAD` | `410` | Plain text `410 Gone` | — | — | No |
| `/theme-init.js`, `/app.js` | `GET` | `200` | External CSP-safe scripts (`application/javascript`) | — | — | No |
| Unknown path | `GET` | `404` | Branded `404` card | — | Footer | No |

### 1.3 Direction A Light + Dark CSS Token System (`P-UX-001`–`P-UX-009`)
Use CSS custom properties with **Light default (`:root`)**, **OS preference (`@media (prefers-color-scheme: dark)` scoped to `:root:not([data-theme="light"])`)**, and **manual override (`:root[data-theme="dark"]`)**. Zero tracking cookies; manual override persists only in browser `localStorage` under key `ainfo-theme` (wrapped in `try/catch` for private-browsing safety).

| Token | Light Mode (`:root`) | Dark Mode (`prefers-color-scheme: dark` / `[data-theme="dark"]`) | Purpose |
| :--- | :--- | :--- | :--- |
| `--bg` | `#FFFFFF` | `#0F172A` | Primary flat page canvas |
| `--surface` | `#F8FAFC` | `#1E293B` | Subtle panel, header button, footer ribbon, waitlist box |
| `--surface-2` | `#F1F5F9` | `#273449` | Progress track, active segmented control bg |
| `--border` | `#E2E8F0` | `#334155` | All-around `1px` hairlines & row dividers |
| `--border-strong` | `#CBD5E1` | `#475569` | Search bar border, hover borders, dock border |
| `--text` | `#0F172A` | `#F8FAFC` | Primary headings & row titles |
| `--muted` | `#475569` | `#CBD5E1` | Body copy, descriptions, nav links |
| `--dim` | `#58677E` | `#94A3B8` | Meta lines, timestamps, table headers, footer |
| `--accent` | `#2563EB` | `#60A5FA` | Logo mark, primary CTA, active tab ink, focus ring, `<progress>` |
| `--accent-ink` | `#FFFFFF` | `#0F172A` | Text on `--accent` buttons |
| `--accent-soft` | `rgba(37, 99, 235, 0.08)` | `rgba(96, 165, 250, 0.14)` | Active filter tab & added-stack button tint |
| `--ok` / `--ok-soft` | `#047857` / `8%` | `#34D399` / `14%` | `A+`/`A` grade, `Info` severity, success messages |
| `--warn` / `--warn-soft` | `#B45309` / `8%` | `#FBBF24` / `14%` | `Estimated` token text, `C`/`D` grades, expired/warning tags |
| `--info` / `--info-soft` | `#1D4ED8` / `8%` | `#7DD3FC` / `14%` | `B` grade, `Under review` state & muted review box |
| `--bad` / `--bad-soft` | `#B91C1C` / `8%` | `#F87171` / `14%` | `F` grade & form error messages |
| `--overlay` | `rgba(15, 23, 42, 0.32)` | `rgba(2, 6, 23, 0.56)` | Slide-over drawer backdrop |

**Theme Switcher Spec (`/theme-init.js` + `/app.js`, Zero Cookies):**
- **`/theme-init.js`** (tiny synchronous `<script src="/theme-init.js"></script>` in `<head>` so zero flash of wrong theme occurs while obeying strict `CSP script-src 'self'`):
  ```js
  try {
    var t = localStorage.getItem('ainfo-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {}
  ```
- **Header toggle button (`#themeToggle`):** Reads current resolved theme (`data-theme` attr or `matchMedia('(prefers-color-scheme: dark)').matches`), flips between `light` and `dark`, saves to `localStorage.setItem('ainfo-theme', next)`, updates label (`"Dark mode"` when light, `"Light mode"` when dark), and sets `aria-pressed` (`"true"` when dark).

**Spacing, Radius, Typography & Motion Rules (`P-UX-001`–`P-UX-006`):**
- Flat backgrounds only — zero radial/linear gradients, zero glowing `box-shadow`, zero left-only card borders.
- Spacing strictly in **`4px` multiples** (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64`).
- Nested radius formula: outer `.seg` `8px` with `4px` padding → inner button `4px`.
- Typography scale: `12/16`, `14/20`, `16/24`, `20/28`, `24/32`, `36/40`, `40–48`; max weight `600`/`700`; zero italics; `text-wrap: balance` on `h1–h3`, `text-wrap: pretty` on `p`; prose `< 72ch`.
- Motion: only `transform` and `opacity` with `cubic-bezier(0.22, 1, 0.36, 1)` + `@media (prefers-reduced-motion: reduce)`.

---

## 2. End-to-End User Flows

```mermaid
flowchart TD
    V["Visitor or agent"] --> R{"Route"}
    R -->|"GET /"| HCheck{"Catalog loaded?"}
    HCheck -->|"No (db === null)"| P503["503 unavailable card"]
    HCheck -->|"Yes"| Home["200 Home: search-first hero + list rows + waitlist"]
    Home -->|"Search / kind / sort"| ApiSearch["GET /api/v1/search"]
    ApiSearch -->|"200"| ListUpdate["Update rows + aria-live meta"]
    ApiSearch -->|"0 rows"| Empty["Empty state + Reset filters"]
    ApiSearch -->|"429 / 503"| SearchErr["Inline error + Retry"]
    Home -->|"Click row title"| Drawer["Slide-over quick-preview drawer"]
    Drawer -->|"Open full detail page"| Detail["200 /item/:slug"]
    Drawer -->|"Flag inaccuracy or request removal"| Dispute["GET /dispute?slug=..."]
    Home -->|"Add button"| Dock["Floating stack dock + POST /api/v1/check-stack"]
    R -->|"GET /item/:slug"| DCheck{"Status"}
    DCheck -->|"Opted out"| G410Opt["410 removed at maintainer request"]
    DCheck -->|"Unknown"| G404["404 not found card"]
    DCheck -->|"Found"| Detail
    Home -->|"Toggle Light/Dark"| Theme["Flip data-theme + localStorage (no cookie)"]
    Home -->|"Submit waitlist"| WL["POST /api/v1/waitlist (DOI / fail-closed 503)"]
    WL -->|"200"| Confirm["GET /waitlist/confirm?token=..."]
    Confirm -->|"Unsubscribe"| Unsub["GET /waitlist/unsubscribe?token=..."]
    R -->|"GET /index.html"| R301["301 redirect to /"]
    R -->|"Retired /*.html"| G410Leg["410 retired legacy page"]
```

---

## 3. Screen-by-Screen Specification

### 3.1 Shared Chrome (Header & Global Footer)
- **Header (`height: 64px`, sticky flat `var(--bg)`, bottom `1px solid var(--border)`):**
  - Left: flat `var(--accent)` `24×24px` (`border-radius: 4px`) `ai` monogram + `ainfo.dev` (`/`).
  - Right: `Methodology` (`/methodology`), `Waitlist` (`/#waitlist`), dynamic `MCP <mcpStartupTokens> tok` button (`data-copy="https://ainfo.dev/mcp"`, `data-toast="MCP endpoint copied"`, `304` from shared `MCP_TOOLS`), and **`Dark mode` / `Light mode`** toggle (`#themeToggle`).
  - Detail page header: `Back to registry`, `Methodology`, `JSON`, `#themeToggle`.
- **Global Footer (ALL SSR pages — exact Legal §4.1 compliance, zero `·`):**
  - Left: `ainfo.dev` + actual snapshot source/date (`GCS snapshot 2027-01-01` or `Local snapshot fallback 2027-01-01`).
  - Links: `Methodology` (`/methodology`), `Dispute / Opt-Out` (`/dispute`), `Privacy Policy` (`/privacy`), `Terms & Disclaimers` (`/terms`), `REST API` (`/api/v1/stats`), `llms.txt` (`/llms.txt`), `Sitemap` (`/sitemap.xml`).
  - Verbatim notice: `"All product names, logos, and trademarks are property of their respective owners. ainfo.dev is an independent project and is not affiliated with or endorsed by any listed vendor or registry. Grades are point-in-time automated static heuristics, not security audits or endorsements."`
  - **No cookie banner** (zero tracking cookies, zero `Set-Cookie` headers).

### 3.2 Home / Search-First Registry (`GET /`)
*Canonical reference:* [mockups/index.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/index.html)

- **Centered Hero (`padding: 64px 0 40px`, `max-width: 880px`):**
  - `<h1>`: `Token-tax and static security registry for MCPs, skills, and agents` *(zero `"Bundlephobia + Snyk"`, zero third-party logos)*.
  - `<p class="lead">`: `Check always-on context cost, static heuristic signals, and tool collisions across ${total} indexed extensions before you install them.`
  - **Primary above-the-fold interaction:** Prominent centered `52px`-tall search input (`border-radius: 12px`, crisp inline search icon, placeholder `"Search MCP servers, skills, providers, or tools"`).
  - Quiet helper line beneath search: **`Copy MCP endpoint`** button (toast: `"MCP endpoint copied"`), `${mcpStartupTokens} startup tokens (o200k_base)`, and `Pro CI waitlist` anchor.
- **Filter Row:** Quiet inline tabs (`All`, `MCP`, `Skills`, `Plugins`, `Agents`, `aria-pressed`) + sort select (`Highest score`, `Largest startup tax`, `Leanest first`, `Security heuristic`).
- **Spacious List Rows (`.row`, `padding: 20px 8px`, `1px solid var(--border)` bottom divider, hover `var(--surface)`):**
  - Left: clickable row title (`<button>` opening slide-over quick-preview drawer — progressively enhanced link to `/item/:slug` in SSR if JS unavailable!), 1-line description (`<= 320 chars`), space-separated mono metadata (`kind`, `provider`, `Security <N>/100`).
  - Right: right-aligned tabular token count (`~1,080 tok` in `--warn` + `Estimated` sub-label when `estimated === true`; `Under review` in `--info` when contested; otherwise `Measured` / `Self-measured`), single compact grade badge (`A+`–`F`, `--info` tint when `Under review`), and `Add` / `Added` toggle button (`aria-pressed`).
- **Slide-Over Quick-Preview Drawer (`role="dialog" aria-modal="true"`, Escape closes):**
  - Right-docked `min(480px, 100%)` flat `var(--bg)` panel over subtle backdrop.
  - Shows name, mono `kind` + `provider`, description, 3-stat strip (Startup tax, Grade, Cost / 1k turns), 3 native `<progress>` bars, conditional `Under review` box, heuristic disclaimer + `auditedAt`, `License` row, copyable README badge markdown (**`Copy badge markdown`**), primary **`Open full detail page`** link (`/item/:slug`), and **`Flag inaccuracy or request removal`** link (`/dispute?slug=...`).
- **Floating Stack Dock (`#dock`):** Flat `var(--bg)` bar with `1px solid var(--border-strong)`, shows `~` and `(est.)` when any selected extension is estimated, illustrative Sonnet cost per 1,000 turns, and **`Clear stack`** (toast: `"Stack cleared"`).
- **Non-Blocking Bottom Waitlist Card (`#waitlist`):** Flat `var(--surface)` card (`border-radius: 16px`, `padding: 32px`), hidden `website` honeypot, `email`, optional `useCase`, **unchecked unbundled consent checkbox**, verbatim GDPR Art. 13 + CCPA Notice at Collection, **`Join waitlist`** primary button, full `400`/`403`/`413`/`429`/`503`/success matrix, and **fail-closed `WAITLIST_ENABLED=false` Coming soon state**.
- **Search / Network States:** Loading (`opacity: 0.55` + `"Updating results"`), Empty (`"No matching extensions found."` + `"Reset filters"`), Error (`429` with `Retry-After` / `503` retry CTA).

### 3.3 Canonical Item Detail Page (`GET /item/:slug`)
*Canonical reference:* [mockups/item-detail.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/item-detail.html)

- Matches Direction A Light/Dark chrome, sticky header, `max-width: 1080px` container, `1.85fr / 1fr` 2-column layout collapsing cleanly at `<= 820px`.
- Head block: space-separated mono meta (`mcp`, `io.example`, `remote-http`, `Measured` | `Estimated (2.4x metadata)` | `Under review`), `<h1>`, description, right-aligned grade pill (`B 83`) + AA-contrast SVG badge preview.
- Main column: neutral verdict + 3-stat footprint strip (`~<N> tok (est.)` & `~$X / ~$Y` when estimated), tool definitions table (title adapts: `Live-probed tool definitions` vs `Extracted tool definitions`; hidden when unprobed; untrusted-data caption), **all-around `1px` bordered heuristic disclaimer box** + `auditedAt`, conditional muted sky `Under review` box, findings list (`Info` / `Review` sentence-case labels), and **`Flag inaccuracy or request removal`** link (`/dispute?slug=&version=&source=`).
- Sidebar: 3 native `<progress>` score bars (`40%` / `35%` / `25%`), `Source and install` code panel (**`Copy endpoint URL`** + explicit **`License`** row showing `"Not declared in frontmatter (see upstream repo)"` linking to `sourceUrl`), `README badge` code panel (**`Copy badge markdown`**), and subtle `Join Pro waitlist` link.

### 3.4 Legal & Methodology Pages (`/methodology`, `/dispute`, `/privacy`, `/terms`)
*Canonical reference:* [mockups/legal-and-methodology.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/legal-and-methodology.html)

- `max-width: 72ch` calm prose layout with Direction A Light/Dark chrome and exact Legal content:
  - `/methodology`: No-LLM/ML deterministic disclosure, `40/35/25` weights, `A+`–`F` cutoffs, `45` critical cap, `$3/$15` illustrative rates, `o200k_base` note, `Measured` vs `Estimated` table, all 8 static rules (incl. `UTF8_BOM_PRESENT` `info` `0` penalty), 9 curated repos + exact suffix rule, self-audit disclosure (`304 tok`, no floor), link to `/dispute`.
  - `/dispute`: 3-column SLA strip (`2 business days` ack / `5 business days` review & opt-out / `24 to 48 hours` emergency suppression), 3 unnumbered action items (Re-scan, Contest finding, Opt out / DMCA) with verb+outcome GitHub Issue links + `CONTACT_EMAIL` note + optional `?slug=&version=&source=` pre-fill.
  - `/privacy`: Zero tracking cookies/ads/sold data, volatile daily-rotating HMAC-SHA256 rate-limit disclosure (`GDPR Art. 6(1)(f)`), optional DOI waitlist (`GDPR Art. 6(1)(a)`), CCPA/CPRA Notice, retention TTL table (`<= 24h`, `7d`, `launch + 90d`, `30d` suppression, `30d / latest 10` GCS snapshots), erasure rights (`5 bd` target / `30d` max).
  - `/terms`: `As-is` / non-audit disclaimer, untrusted third-party data warning, no-resale terms, published rate limits (`60/min`, `30/min`, `120/min`, `3/hr`), DMCA 512 contact, verbatim non-affiliation statement.

### 3.5 Status & Waitlist Landing Screens
*Canonical reference:* [mockups/status-and-waitlist.html](file:///Users/sametmutevelli/dev/ainfo/docs/features/ship-and-scale-ainfo-dev/mockups/status-and-waitlist.html)

- Centered flat `var(--surface)` card (`max-width: 520px`, `border-radius: 16px`, `padding: 32px`): `410` retired legacy LLM `.html`, `410` opted-out `/item/:slug` (zero requester PII), `404` not found, `503` catalog unavailable, `/waitlist/confirm` (`200` confirmed / `410` expired), and `/waitlist/unsubscribe` (`200` unsubscribed / `400` invalid).

### 3.6 Button & Toast Action-Feedback Parity (`P-UX-005`)
| Control Label | Toast / Status Message |
| :--- | :--- |
| `Copy MCP endpoint` / `MCP 304 tok` | `MCP endpoint copied` |
| `Copy endpoint URL` | `Endpoint URL copied` |
| `Copy badge markdown` | `Badge markdown copied` |
| `Clear stack` | `Stack cleared` |
| `Join waitlist` (valid `200`) | `Check your inbox to confirm your email. We will not add you until you confirm.` |
| Clipboard blocked (element present) | `Clipboard blocked. Text selected; press Ctrl+C or Cmd+C.` |
| Clipboard blocked (no element) | `Copy manually: https://ainfo.dev/mcp` |

---

## 4. Accessibility & Dual-Theme Contrast Verification

All pairs mathematically verified in Node 22 (`>= 4.5:1` WCAG AA in **both** Light and Dark modes):

| Element / Token Pair | Light Mode (`#FFFFFF` / `#F8FAFC`) | Dark Mode (`#0F172A` / `#1E293B`) | Status |
| :--- | :--- | :--- | :--- |
| `--text` on `--bg` / `--surface` | `>= 17.0:1` | `>= 13.7:1` | PASS |
| `--muted` on `--bg` / `--surface` | `>= 7.1:1` | `>= 10.2:1` | PASS |
| `--dim` on `--bg` / `--surface` | `#58677E`: `>= 5.3:1` | `#94A3B8`: `5.71:1`+ | PASS |
| `--accent-ink` on `--accent` (primary CTA) | `5.17:1` | `7.02:1` | PASS |
| `--accent` on `--bg` (links / active tab) | `5.17:1` | `7.02:1` | PASS |
| `--ok`, `--warn`, `--info`, `--bad` on `--bg`/`--surface` | All `>= 4.5:1` | All `>= 4.5:1` | PASS |
| SVG badges `#FFFFFF` on `#047857` / `#1D4ED8` / `#B45309` / `#C2410C` / `#B91C1C` / `#475569` | `5.02`–`7.58:1` | `5.02`–`7.58:1` | PASS |

- **Touch targets (`<= 680px` / `<= 720px`):** `min-height: 44px` on `.theme-btn`, `.nav-mcp`, `.btn-add`, `.tab`, `.btn-primary`, `.btn-close`, `.btn-copy`, `.btn-outline`, and `.st-tab`.
- **Keyboard & Screen Reader:** Skip-to-content link, Escape closes slide-over drawer, `:focus-visible` accent ring on all interactive elements, `aria-pressed` on filter/stack/theme buttons, `aria-selected` on legal tabs, `role="status" aria-live="polite"` on `#resultMeta`, `#toast`, `#dockSum`, and `#wlMsg`.

---

## 5. Engineering Handoff Notes (`swe-manager`)
- **Files to implement (post VP sign-off):** `src/server/ui-html.ts`, `src/server/theme-init-js.ts` (`GET /theme-init.js`), `src/server/app-js.ts` (`GET /app.js`), `src/server/badge-svg.ts`, `src/server/index.ts`, `.github/ISSUE_TEMPLATE/{dispute-or-rescan,opt-out-request}.yml`, plus domain updates (`mcp-handler.ts`, `scorer.ts`, `security.ts`, `discover.ts`, `run-pipeline.ts`, `catalog-store.ts`, `types.ts`).
- **CSP header (strict zero-unsafe-script):** `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. Note: `/theme-init.js` must be loaded synchronously in `<head>` so Light/Dark override applies before first paint without an inline `<script>`.
- **Progressive enhancement on `/`:** Render row titles as `<a href="/item/<slug>" data-open="<slug>">` in production SSR so search crawlers and no-JS users navigate directly to `/item/:slug`, while JS users intercept click to open the fast slide-over preview drawer!
- **Waitlist & Legal Config (`VP-1`, `VP-6`):** `CONTACT_EMAIL`, `POSTAL_ADDRESS`, and DOI email processor gate enabling `WAITLIST_ENABLED=true`. Sync `/methodology` license-penalty row to final P0 choice (repo SPDX check vs dropping `-3` penalty).
- **Zero external assets:** No Google Fonts, CDNs, raster images, or third-party logos (`[G-001]` N/A for web-only launch).
