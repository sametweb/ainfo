# GTM Launch Kit: Ship & Scale `ainfo.dev`

## Executive Summary
- **Goal:** Launch **https://ainfo.dev** as an independent, free, public **Token-Tax & Static Security Registry for MCPs, Skills & Agents**—served via SSR Web UI, REST API, dynamic README SVG badges, and a slim Streamable-HTTP Remote MCP (`/mcp`), with an optional Double Opt-In waitlist for the upcoming Pro / CI GitHub Action.
- **Channels Covered (Developer-First):** Hacker News (`Show HN`), Product Hunt, X/Twitter launch thread, LinkedIn post, Official MCP Registry & community directories/awesome-lists, GitHub README Badge & Viral Author Outreach Kit, in-app non-blocking waitlist UX copy, and compliant DOI + CAN-SPAM email templates. *(Native iOS/Android/TV App Store listings are **N/A** for v1—web/API/MCP product; `[G-001]` noted for any future mobile companion.)*
- **Compliant Positioning:** Original trademark-free headline (**"Token-Tax & Static Security Registry for MCPs, Skills & Agents"**), neutral point-in-time `o200k_base` heuristic framing, explicit **`Measured` vs `Estimated`** provenance labels, zero third-party logos, and zero accusatory security claims.
- **Data Integrity Guardrail:** Baseline metrics reflect snapshot `2027-01-01T05-45-47-075Z` (`388` indexed extensions; `115` live-probed MCPs, `94` estimated MCPs, `179` Skills/Plugins/Agents). Self-audit copy uses **`<verified-self-tokens>`** and **`<verified-self-score>`** placeholders to be filled **only** after SWE removes the hardcoded `Math.max(96, ...)` floor and syncs `MCP_TOOLS` counts.
- **Launch Blockers / Next Steps:** Hold public launch until (1) billing is linked and live deployment completes on `ainfo-dev-2027`, (2) all `02-legal-boundaries.md` Hard Blockers (`/methodology`, `/terms`, `/privacy`, `/dispute`, SSRF/false-positive fixes) are live, (3) screenshots are captured from the shipped **Direction A ("Daylight Utility")** UI (light-first `#FFFFFF`/`#F8FAFC`/`#0F172A`/`#2563EB` with Dark mode toggle `#0F172A`/`#1E293B`/`#60A5FA`), and (4) `VP-1` (`CONTACT_EMAIL` + physical `[POSTAL_ADDRESS]`) & `VP-6` (DPA-backed email processor) are populated before enabling `WAITLIST_ENABLED=true`.

---

## 1. Positioning & Value Proposition

### 1.1 Core Brand Hook (Trademark-Safe)
- **Primary `<h1>` & Core Headline:** `Token-Tax & Static Security Registry for MCPs, Skills & Agents`
- **Short Tagline (58 chars):** `Measure MCP & Skill token tax and static signals pre-setup`
- **One-Line Elevator Pitch:** *`ainfo.dev` measures always-on `o200k_base` token overhead, generic tool-name collisions, and deterministic static heuristic patterns across public MCP servers, Agent Skills (`SKILL.md`), Plugins, and Subagents—available via web UI, REST API, README SVG badges, and a slim Remote MCP.*
- **Plain-Text Comparative Subcopy (Optional, Non-Headline Only):** *"Think package-size inspection meets automated static pattern scanning—built independently for the AI agent ecosystem. Not affiliated with or endorsed by any listed vendor or registry."*
- **Nominative Reference Rule:** Plain-text mentions of ecosystems and public repositories are permitted strictly for factual compatibility/source statements (e.g., *"Works with Claude Code, Cursor, Windsurf, Codex, and Antigravity"* or *"Indexes public repositories and registries from providers including Cloudflare, Stripe, Expo, Google, and Vercel Labs"*). **Zero third-party logos** and **never** hyphenate a vendor name into a product/feature name.

### 1.2 Target Audience Segments
| Segment | Core Job-to-Be-Done | Primary Hook | Launch Channel Priority |
| :--- | :--- | :--- | :--- |
| **AI Coding Agent Developers (Primary)** | Pick lean, low-collision MCP servers and Skills without inflating per-turn context tokens. | Know the `o200k_base` token tax (`Measured` vs `Estimated`) and tool-name collisions **before** editing your MCP config. | `Show HN`, X/Twitter, MCP directories, `awesome-mcp-servers` |
| **MCP & Skill Authors (Secondary)** | Benchmark schema size, earn a clean embeddable README badge, understand static flags, or request re-scans/opt-out. | Transparent `40% / 35% / 25%` methodology, dynamic SVG badges, 2-bd ack / 5-bd re-scan & opt-out SLAs. | GitHub README badges, 1:1 author outreach, `agentskills.io` / `skills.sh` |
| **Engineering & AppSec Leads (Tertiary — Waitlist)** | Standardize context budgets and static review gates across team PRs (future **Pro / CI GitHub Action**). | Free public registry & REST API today; optional Double Opt-In waitlist for automated PR checks coming later. | LinkedIn, Product Hunt, non-blocking in-app waitlist |

### 1.3 Neutral Ecosystem Differentiators
1. **Pre-Install `o200k_base` Token-Tax Accounting with Provenance:** Existing directories emphasize discovery, categories, and uptime. `ainfo.dev` breaks down always-on `startupTokens` vs progressive-disclosure `activationTokens` and clearly labels **`Measured`** (`live-mcp-probe` / `static-skill-md`) vs **`Estimated`** (`registry-metadata` `2.4×` heuristic)—never presenting estimates as live measurements.
2. **Whole-Stack Checking & Tool-Name Collision Detection:** Evaluate multiple extensions together (`/api/v1/check-stack` or `ainfo_check_stack`) to see combined per-turn token overhead, illustrative cost per `1,000` turns (explicitly noted *excluding prompt caching*), and overlapping generic tool names (e.g., `search`, `query`, `get`, `list`, `execute`).
3. **Deterministic Static Heuristics (No LLM/ML Inference):** Every score is reproducible from documented weights (`40%` Efficiency, `35%` Security/Trust Heuristic, `25%` Ergonomics), regex rules, and `js-tiktoken` `o200k_base` tokenization—with full transparency on `/methodology`, zero cookies/tracking, and a 5-business-day dispute/re-scan/opt-out SLA.
4. **Slim Remote Streamable-HTTP `/mcp` Endpoint:** Agents can query the registry directly (`ainfo_search`, `ainfo_get`, `ainfo_check_stack`) with zero local install and a single-source-of-truth compact schema (`<verified-self-tokens>` tokens).

### 1.4 Baseline Facts vs Launch-Day Dynamic Placeholders
> **Mandatory Pre-Publish Check:** Never ship hardcoded stale counts. Replace every `<placeholder>` below from the live post-hardening `GET /api/v1/stats` and `GET /api/v1/items/mcp-ainfo-dev` responses on launch day.

| Metric / Field | Baseline Reference (`2027-01-01T05-45-47-075Z`) | Launch-Day Placeholder | Notes / Framing Rule |
| :--- | :--- | :--- | :--- |
| Total indexed extensions | `388` (`209` MCP, `144` Skill, `30` Plugin, `5` Agent) | `<snapshot-total>` (`<mcp-count>`, `<skill-count>`, `<plugin-count>`, `<agent-count>`) | Always pair with snapshot date `<snapshot-date>`. |
| Measured vs Estimated | `294` measured (`115` `live-mcp-probe` + `179` `static-skill-md`), `94` estimated (`45%` of MCPs) | `<live-probed-count>` live-probed, `<estimated-count>` estimated | Always state `o200k_base` point-in-time snapshot. |
| All-extension startup tokens | Avg `2,067` tok, Median `404` tok | `<avg-startup>`, `<median-startup>` | Neutral descriptive statistic. |
| Live-probed MCP startup tokens | Avg `6,463` tok, Max `167,058` tok (`72` tools) | `<mcp-live-avg>`, `<mcp-live-max>` | **Do NOT name individual vendors critically**; cite anonymized aggregate range only + link `/methodology`. |
| Skills progressive disclosure | Avg `92` idle startup tok vs `2,456` activation tok (`144` skills) | `<skill-startup-avg>` vs `<skill-activation-avg>` | Shows why `SKILL.md` progressive disclosure keeps idle tax low. |
| Tool-name collisions | `12` extensions match generic tool names | `<collision-count>` | Factual count of generic names (`search`, `get`, `list`, etc.). |
| Illustrative cost @ max outlier | `~$501/1k turns` (`$3/1M` input), `~$2,506/1k turns` (`$15/1M` input) | `<outlier-sonnet-cost>` / `<outlier-opus-cost>` | **Always add:** *"illustrative input-token math, excluding prompt caching."* |
| `mcp-ainfo-dev` self-record | **HOLD** — remove hardcoded floor & sync count first | `<verified-self-tokens>`, `<verified-self-score>`, `<verified-self-grade>` | Never publish stale hardcoded counts or pre-fix self-ratings. |
| Waitlist / Legal Contact | Unconfigured in repo (`WAITLIST_ENABLED=false`) | `[CONTACT_EMAIL]`, `[POSTAL_ADDRESS]` | Required before enabling commercial waitlist emails (`VP-1`, `VP-6`). |

### 1.5 Compliant Launch Fine Print (Legal §5.2)
Append verbatim to launch posts, Product Hunt maker comment, `README.md`, social thread footer, and commercial emails:
> *Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.*

---

## 2. App Store / Play Store Status & Developer Registry Listings

### 2.1 Mobile, Tablet & TV App Stores
- **Apple App Store / Google Play / Apple TV / Android TV / Roku:** **N/A for v1.** `ainfo.dev` launches exclusively as a responsive web registry, REST API, SVG badge service, and Streamable-HTTP Remote MCP.
- **Policy Note (`[G-001]`):** If a native mobile, tablet, or TV companion app is ever shipped in a future milestone, all store and marketing screenshots **must** be captured from the real native build running on its matching native simulator/emulator or physical device (never a headless browser or web build) and visually verified before upload.

### 2.2 Web Metadata, `<title>`, Meta Description & Open Graph Draft
> *Note: Open Graph / dynamic social preview image generation is `P1-1` in `01-prd.md`; use a static verified OG image (`1200×630 px`, flat Direction A Daylight Utility light-first layout with zero third-party logos) when sharing links if added.*

- **`<title>` (66 chars):** `ainfo.dev — Token-Tax & Static Security Registry for MCPs & Skills`
- **Meta Description (151 chars):** `Inspect o200k_base startup token tax, tool-name collisions, and static heuristic signals across public MCPs, Skills, Plugins & Agents. Free API & /mcp.`
- **OG Title:** `ainfo.dev — Token-Tax & Static Security Registry for MCPs, Skills & Agents`
- **OG Description:** `Point-in-time o200k_base token budgets (Measured vs Estimated), stack collision checks, README SVG badges, and a slim Remote MCP. Independent & cookie-free.`
- **OG Image Spec (`1200×630 px`):** Light-first flat **Direction A ("Daylight Utility")** layout: `#FFFFFF` canvas, `#F8FAFC` subtle panel with `1px solid #E2E8F0` hairline border, flat `#2563EB` cobalt rounded-square `ai` logo mark (`#FFFFFF` glyph), `#0F172A` headline `"Token-tax and static security registry for MCPs, skills, and agents"`, `#475569` subcopy `"o200k_base token budgets, Measured vs Estimated provenance, free and independent"`, crisp footer fine print. *(Optional dark-mode variant: `#0F172A` canvas, `#1E293B` surface, `#334155` hairline, `#60A5FA` cobalt mark, `#F8FAFC` ink.)* **Zero gradients, zero glowing shadows, zero middle-dot or arrow separators, zero third-party logos.**

### 2.3 GitHub Release `v1.0.0` / "What's New" Release Notes
```markdown
## ainfo.dev v1.0.0 — Public Registry & Remote MCP Launch

Introducing the public launch of **https://ainfo.dev** — a free, cookie-free registry measuring startup token tax (`o200k_base`), tool-name collisions, and deterministic static heuristic patterns across public MCP servers, Agent Skills (`SKILL.md`), Plugins, and Subagents.

### What's New
- **Live Snapshot Catalog:** `<snapshot-total>` indexed public extensions (`<mcp-count>` MCPs, `<skill-count>` Skills, `<plugin-count>` Plugins, `<agent-count>` Agents) powered by SQLite FTS5.
- **Measured vs Estimated Transparency:** Clear labeling distinguishing `live-mcp-probe` and `static-skill-md` measurements from `registry-metadata` estimates (`~<N> tok (est.)`).
- **Stack Checker & Collision Detection:** Combine extensions in the UI, `POST /api/v1/check-stack`, or `ainfo_check_stack` to inspect total startup tokens, illustrative cost per 1,000 turns (excluding prompt caching), and overlapping generic tool names.
- **Remote Streamable-HTTP MCP (`https://ainfo.dev/mcp`):** Query `ainfo_search`, `ainfo_get`, and `ainfo_check_stack` directly from MCP clients (`<verified-self-tokens>` tokens; read-only snapshot).
- **Dynamic SVG Badges:** Embed `https://ainfo.dev/badge/<slug>.svg` in repository READMEs.
- **Full Transparency & Trust Pages:** Published `/methodology`, `/terms`, `/privacy`, and `/dispute` (2-bd acknowledgment, 5-bd re-scan/review/opt-out SLA, `under-review` contested state, and `410 Gone` opt-out support).
- **Upcoming (Waitlist Only):** Optional Double Opt-In waitlist for a future Pro / CI GitHub Action PR check (not yet live).

*Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.*
```

### 2.4 MCP Directory, Registry & Awesome-List Submissions

| Target | URL / Repo | Submission Method | Remote Streamable-HTTP? |
| :--- | :--- | :--- | :--- |
| **Official MCP Registry** | `https://registry.modelcontextprotocol.io` | `mcp-publisher publish server.json` (after DNS/HTTP namespace verification for `dev.ainfo/registry`) | Yes (`streamable-http`) |
| **Smithery** | `https://smithery.ai` | `npx smithery@latest mcp publish "https://ainfo.dev/mcp" -n ainfo/registry` or web form | Yes |
| **Glama** | `https://glama.ai/mcp/servers` | Web submission form (`endpoint_url`, `transport: streamable-http`, description ≤ 2,000 chars) | Yes |
| **MCP.so** | `https://mcp.so/submit` | Direct web form with endpoint URL (`https://ainfo.dev/mcp`), auth: None, repo URL | Yes |
| **PulseMCP** | `https://www.pulsemcp.com/servers` | Syncs automatically from Official MCP Registry & public GitHub repo | Yes (via sync) |
| **MCPServers.org** | `https://mcpservers.org` | Direct web Submit flow | Yes |
| **`punkpeye/awesome-mcp-servers`** | `https://github.com/punkpeye/awesome-mcp-servers` | PR to `README.md` under Ecosystem / Registry Tools | Yes |
| **`wong2/awesome-mcp-servers`** | `https://github.com/wong2/awesome-mcp-servers` | PR to `README.md` under Discovery / Developer Tools | Yes |
| **Agent Skills Directories** | `https://agenticskills.io/submit`, `https://skills.sh`, `https://skillsmp.com` | Optional later submission if publishing a companion `ainfo-dev` `SKILL.md` in a public repo (note: `skills.sh` auto-indexes via `npx skills add`; `agentskills.io` hosts the spec) | Companion Skill only |

#### Official MCP Registry `server.json` Listing Copy (Draft)
```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "dev.ainfo/registry",
  "title": "ainfo.dev Registry",
  "description": "Query o200k_base token tax, tool-name collisions, and static heuristic signals across public MCPs, Skills, Plugins, and Agents.",
  "version": "1.0.0",
  "websiteUrl": "https://ainfo.dev",
  "remotes": [
    {
      "type": "streamable-http",
      "url": "https://ainfo.dev/mcp"
    }
  ]
}
```
> *Pre-publish note:* Verify exact active schema URL and namespace ownership proof (`dev.ainfo` DNS/well-known record or GitHub `io.github.<owner>/ainfo`) at publish time via `mcp-publisher`. Keep `description` neutral and factual.

#### Directory Long Description Copy (Glama / Smithery / MCP.so / MCPServers.org — ~960 chars, fits 2,000-char caps)
```text
ainfo.dev is a free, independent, cookie-free registry that inspects always-on o200k_base startup token tax, generic tool-name collisions, and deterministic static heuristic signals across public MCP servers, Agent Skills (SKILL.md), Plugins, and Subagents.

This Remote Streamable-HTTP MCP (no auth, read-only, <verified-self-tokens> startup tokens) exposes three tools:
- ainfo_search: Filter indexed extensions by keyword, kind, max startup tokens, or heuristic score.
- ainfo_get: Fetch exact token breakdowns (Measured vs Estimated provenance), tool summaries, and static heuristic findings.
- ainfo_check_stack: Calculate combined per-turn startup tokens, illustrative cost per 1,000 turns (excluding prompt caching), and overlapping generic tool names across a list of slugs.

All scores use deterministic static rules (no LLM or ML inference). Full methodology and 5-business-day dispute/re-scan/opt-out workflows live at https://ainfo.dev/methodology and https://ainfo.dev/dispute.

Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.
```

#### Awesome-List PR Line (`punkpeye` & `wong2`)
```markdown
- [ainfo.dev](https://ainfo.dev) - Independent registry measuring `o200k_base` startup token tax (`Measured` vs `Estimated`), tool-name collisions, and deterministic static heuristics across public MCPs, Skills, Plugins, and Agents, with a free REST API, SVG badges, and Remote Streamable-HTTP `/mcp` endpoint.
```

### 2.5 Developer Discovery & SEO Keywords (Trademark-Free)
- **Primary Terms:** `MCP token tax`, `MCP token count`, `AI agent extension registry`, `SKILL.md analyzer`, `MCP context bloat`, `tool name collision detector`, `streamable http MCP server`
- **Secondary / Long-Tail Terms:** `o200k_base MCP schema tokens`, `MCP startup token overhead`, `compare MCP stack token cost`, `progressive disclosure agent skills`, `dynamic MCP README badge`, `static heuristic MCP scanner`, `free public MCP API`
- **Excluded Terms (Per Legal §5.1):** Do **not** bid on or target competitor brand marks in headlines, titles, or ads.

---

## 3. Screenshot & Demo Storyboards

> **Visual Alignment & `[G-001]` Note:** `ainfo.dev` is a web product (desktop responsive capture from real running Chromium against the production/staging build; `[G-001]` native-simulator rule applies only if mobile, tablet, or TV native companion apps are ever added). Visual tokens match the VP-selected **Direction A ("Daylight Utility")** mockup (`mockups/direction-a.html`): **Light-first** (`--bg: #FFFFFF`, `--surface: #F8FAFC`, `--surface-2: #F1F5F9`, `--border: #E2E8F0`, `--text: #0F172A`, `--muted: #475569`, calm cobalt `--accent: #2563EB`) plus a clean **Dark mode toggle** honoring `prefers-color-scheme` (`--bg: #0F172A`, `--surface: #1E293B`, `--border: #334155`, `--text: #F8FAFC`, `--accent: #60A5FA`). **Flat utility aesthetic strictly enforced (`P-UX-001`–`P-UX-009`):** zero gradients, zero glowing shadows, zero 3-column card soup, zero middle-dot or arrow UI tells, and plain sentence-case verb+outcome CTAs (`[P-UX-005]`).
> **Dimensions:** Product Hunt gallery **`1270 × 760 px`** (`< 3 MB` PNG), X/LinkedIn cards **`1200 × 675 px`** (16:9), Product Hunt thumbnail **`240 × 240 px`** (flat `#2563EB` cobalt rounded square with crisp `#FFFFFF` mono `ai` mark, zero gradients or shadows). **Zero third-party vendor logos in any frame.**

| Frame | Title / Purpose | Headline Overlay | Subcopy Overlay | Visual Focal Point (Real UI — Direction A "Daylight Utility") | Required Legal Disclaimer Footer (On-Frame) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Centered Search-First Hero & Scannable List** (`/` Light mode) | `Token-tax and static security registry for MCPs, skills, and agents` | `Check o200k_base startup tokens, Measured vs Estimated provenance, and collisions across <snapshot-total> public extensions.` | Light `#FFFFFF` canvas, sticky hairline top bar (`ai ainfo.dev`, `Waitlist`, `Methodology`, `MCP <verified-self-tokens> tok`, `Dark mode` toggle), centered search-first hero (`Search MCP servers, skills, providers, or tools`, `Copy MCP endpoint` link-button, `<verified-self-tokens> startup tokens (o200k_base)`, `Pro CI waitlist`), quiet filter tab bar (`All`, `MCP`, `Skills`, `Plugins`, `Agents` + sort select), and **spacious single-column scannable list rows** (tabular right-aligned `startupTokens`, `Measured` / amber `Estimated` label, compact grade pill, `Add` button). **NO third-party logos, NO card grid, NO gradients, NO middle dots, NO pre-fix self-score boast.** | `Point-in-time automated static heuristics, not security audits or endorsements. Independent project.` |
| **2** | **Flat Slide-Over Preview Drawer & Canonical Detail Page** (`/` drawer + `/item/:slug`) | `Every number explained, Measured vs Estimated` | `Token breakdowns, tool lists, and static heuristic notes with built-in re-scan and opt-out links.` | Light `#FFFFFF` layout pairing the **flat right-hand slide-over preview drawer** (`1px solid #E2E8F0` border, flat `#2563EB` `<progress>` score bars, zero shadow/glow) alongside the canonical **`/item/<clean-A+-slug>`** page (prefer `mcp-ainfo-dev` post-fix OR an `A+` official-list extension with clean data — **NEVER showcase a third-party `D`/`F` grade or security flag!**). Highlight: (a) `Measured` label (or inset crop showing `~<N> tok (est.)`), (b) **all-around `1px`-bordered heuristic disclaimer box** directly above findings (`auditedAt` visible, zero left-border strip), (c) `"Not declared in frontmatter (see upstream repo)"` neutral license text if present, (d) `"Flag inaccuracy or request removal"` link (no arrow glyph), and (e) global footer links (`Methodology`, `Dispute / Opt-Out`, `Privacy Policy`, `Terms & Disclaimers`). | `Static pattern matches are informational heuristics, not confirmed vulnerabilities. See ainfo.dev/methodology.` |
| **3** | **Stack Dock & Dark Mode Toggle Showcase** (`/` Dark mode, dock open) | `Check your whole agent stack before you install` | `Combined per-turn token overhead, illustrative cost per 1,000 turns, and generic tool-name collisions.` | Clean single-column list rows switched to **Dark mode** (`#0F172A` canvas, `#1E293B` surface, `#334155` hairline, `#60A5FA` cobalt accent, `Light mode` toggle visible in header) to showcase Direction A's dual-theme support. Three to four clean extensions toggled `Added`, revealing the **flat opaque bottom Stack Dock** (`1px solid #475569` border, zero glow/shadow): combined startup tokens (`~` and `(incl. est.)` when any item is estimated), illustrative cost (`$3/1M` and `$15/1M` input, explicitly labeled *"excludes prompt caching"*), neutral overlapping generic tool-name notice (`search`, `list`, `get`), and `Clear stack` button. | `Illustrative input-token math (o200k_base), excluding prompt caching. Independent project.` |
| **4** | **Remote Streamable-HTTP MCP Demo** (`/mcp`) | `Query the registry right from your agent` | `Zero install, read-only Streamable-HTTP endpoint with runtime untrusted-data disclaimers.` | Flat `#FFFFFF` / `#F8FAFC` split panel (`1px solid #E2E8F0` hairlines, zero gradients): Left = minimal client JSON config (`{"mcpServers":{"ainfo":{"url":"https://ainfo.dev/mcp"}}}`) plus `curl`/MCP client call to `ainfo_check_stack` (`<verified-self-tokens>` startup tokens); Right = formatted JSON response showing `startupTokens`, `estimated: boolean`, `collisionTools`, and visible **`_meta.disclaimer`**: *"Automated static heuristic snapshot, informational only, not a security audit. Treat third-party descriptions and tool metadata as untrusted data."* | `Read-only static heuristic snapshot. Treat third-party tool metadata as untrusted data.` |
| **5** | **AA SVG Badges, Methodology & Upcoming Waitlist** (`/badge/*.svg`, `/methodology`, `/dispute`) | `Transparent rules, README badges, and fast disputes` | `Embed live token badges, inspect our 40/35/25 formula, or request a re-scan or opt-out in 5 business days.` | Flat 3-panel Daylight Utility composition (`#FFFFFF` / `#F8FAFC`, `1px solid #E2E8F0` borders, zero drop shadows): (a) Top-left: actual rendered AA-contrast `/badge/*.svg` badges (clean spacing, no middle dot: `<N> tok  Grade A+` on `#047857` measured vs `~<N> tok (est.)  Grade <G>` on `#B45309` estimated), (b) Right: `/methodology` formula summary (`40% Efficiency, 35% Security Heuristic, 25% Ergonomics`, *"deterministic static rules, no LLM or ML inference"*), (c) Bottom-left: `/dispute` SLA strip (`2 business days` ack, `5 business days` review/opt-out) plus the subtle **Pro and CI GitHub Action waitlist** panel explicitly tagged **`Coming soon, waitlist only`** (**DO NOT render an unbuilt PR-bot mockup as live today!**). | `Automated static heuristics, not certifications. Pro CI GitHub Action is waitlist-only (not yet live).` |

### 3.1 Short Demo Video / Silent Looping MP4 Script (`35–45s`, 16:9 `1280×720`, for X/Twitter & Product Hunt)
- **`0:00–0:05` (Hook):** Crisp `#FFFFFF` Daylight Utility fade into Frame 1 centered search-first hero + `#0F172A` caption: *"Connecting 3 to 5 verbose MCPs can add 15k to 40k tokens to every turn."*
- **`0:05–0:14` (Search, Filter & Slide-Over Drawer):** Typing in the centered search input (`postgres`, `cloudflare`, zero logos), switching `All` / `MCP` / `Skills` tabs across spacious list rows, showing a `Measured` row vs an amber `Estimated` row, then clicking one row to open the **flat slide-over preview drawer** (`#FFFFFF`, `1px` border, cobalt `<progress>` bars).
- **`0:14–0:24` (Stack Check & Dark Mode Toggle):** Clicking **Add** on 3 clean extensions; flat bottom Stack Dock appears with combined startup tokens, illustrative cost per 1k turns *(excl. prompt caching)*, and neutral generic tool-name overlap note. Brief click on **`Dark mode`** toggle (`#0F172A` / `#1E293B` / `#60A5FA`) to show clean theme parity.
- **`0:24–0:33` (Transparency & MCP):** Cut to canonical `/item/<clean-slug>` showing the all-around bordered heuristic disclaimer box + `"Flag inaccuracy or request removal"` link, then brief flash of `POST /mcp` returning `ainfo_check_stack` JSON with `_meta.disclaimer`.
- **`0:33–0:40` (Outro Card):** Return to `#FFFFFF` canvas displaying live `/badge/<slug>.svg`, flat `#2563EB` `ai` mark, **`https://ainfo.dev`**, and crisp fine print: *"Automated static heuristics, not security audits. Independent project; all trademarks belong to their respective owners."* (Subtle captions only, zero stock music required.)

---

## 4. GitHub README Badge & Viral Author Outreach Kit

### 4.1 Embeddable README Badge Snippets (Copy-Paste Ready)
Replace `<slug>` with any indexed extension slug (e.g. from `https://ainfo.dev/item/<slug>`):

**Markdown:**
```markdown
[![ainfo.dev token tax](https://ainfo.dev/badge/<slug>.svg)](https://ainfo.dev/item/<slug>)
```

**HTML:**
```html
<a href="https://ainfo.dev/item/<slug>">
  <img src="https://ainfo.dev/badge/<slug>.svg" alt="ainfo.dev token tax and static heuristic grade" />
</a>
```

**Badge Rendering Note:** When an extension uses `registry-metadata` estimation (`estimated: true`), the badge automatically displays **`~<N> tok (est.)`** so readers can distinguish estimated vs live-probed measurements. Unindexed slugs render a neutral `not indexed` badge (`Cache-Control: public, max-age=300`). Badges omit `X-Frame-Options` so GitHub README `camo` proxies render cleanly.

**Optional Companion Fine-Print Line for Author READMEs:**
```markdown
<sub>Token count & grade reflect a point-in-time automated static snapshot via <a href="https://ainfo.dev/methodology">ainfo.dev</a> (`o200k_base`), not a security audit or endorsement.</sub>
```

### 4.2 Author Outreach Rules (Anti-Spam & Legal Safety)
1. **No bulk issue spam.** Send strictly 1:1 to maintainers who have opted in or via one polite, factual, non-sales contact (email listed in repo/security policy preferred for static-flag notes — **never** publicly blast a `D`/`F` or static-flag finding in a public GitHub issue or social thread!).
2. **Verify live data first.** Re-confirm the item exists in the latest snapshot, isn't already in `config/opt-out.json` or `config/contested.json`, and cite exact `snapshotDate` + `measurementMethod`.
3. **Always offer re-scan & opt-out.** Include both `https://ainfo.dev/methodology` and `https://ainfo.dev/dispute` in every message.

### 4.3 Outreach Template A — Lean Extension Badge Share (1:1 Maintainer Note)
> **Subject:** Your `<extension-name>` token footprint on `ainfo.dev` (`<N>` tok, `<Measured/Estimated>`)
>
> Hi `<maintainer-name>`,
>
> We indexed `<extension-name>` in a point-in-time snapshot (`<snapshot-date>`) on **https://ainfo.dev** — an independent, free registry that measures `o200k_base` startup token overhead, tool-name collisions, and deterministic static heuristic patterns for public MCPs, Skills, Plugins, and Agents.
>
> Your listing (`https://ainfo.dev/item/<slug>`) currently measures **`<N>` startup tokens/turn** (`<measurementMethod>`), Grade **`<grade>`**. If you'd like to display it in your README, here's a live SVG badge (updates automatically with each snapshot):
>
> ```markdown
> [![ainfo.dev token tax](https://ainfo.dev/badge/<slug>.svg)](https://ainfo.dev/item/<slug>)
> ```
>
> Full formula & limits: `https://ainfo.dev/methodology`. If anything looks off or you'd prefer a re-scan or removal/opt-out (5-business-day SLA, no questions asked), reach us at `https://ainfo.dev/dispute`.
>
> Thanks for building in the open,
> `<sender-name>`, ainfo.dev
> *Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project.*

### 4.4 Outreach Template B — Private Courtesy Note on High `startupTokens` (`live-mcp-probe`)
> **Subject:** FYI: `<extension-name>` public `tools/list` schema measures `<N>` `o200k_base` tokens on `ainfo.dev`
>
> Hi `<maintainer-name>`,
>
> Sharing this privately as a quick FYI from **https://ainfo.dev** (an independent token-tax registry for public MCPs and Agent Skills). During our read-only `initialize` / `tools/list` snapshot on `<snapshot-date>`, `<extension-name>`'s public schema measured **`<N>` `o200k_base` tokens across `<tool-count>` tools** (`https://ainfo.dev/item/<slug>`).
>
> Since MCP tool schemas are injected on every turn unless lazily loaded, trimming repetitive schema text or scoping tool count can meaningfully reduce context overhead for users (for context, `<N>` uncached input tokens adds roughly `$<sonnet-cost>` per 1,000 turns at `$3/1M` input tokens, *excluding prompt caching*).
>
> If you update the schema and want a fresh re-scan — or if you'd like us to exclude your endpoint from the registry — use `https://ainfo.dev/dispute` (2-bd acknowledgment, 5-bd re-scan/opt-out SLA). Full methodology: `https://ainfo.dev/methodology`.
>
> Best,
> `<sender-name>`, ainfo.dev
> *Point-in-time automated measurement, not a security audit or endorsement. Independent project.*

### 4.5 Outreach Template C — Private Courtesy Note on a Static Heuristic Flag
> **Subject:** Static heuristic note on `<extension-name>` listing (`ainfo.dev` — happy to review/re-scan)
>
> Hi `<maintainer-name>`,
>
> Before our latest snapshot goes wider, I wanted to send a private heads-up: our automated deterministic regex check on `<extension-name>` (`<snapshot-date>`) matched rule **`<rule-code>`** (`https://ainfo.dev/item/<slug>`).
>
> We explicitly note on the page that static pattern matches are **not** confirmed vulnerabilities or accusations—benign documentation, CLI install examples, or test strings often trigger regex heuristics. If this is a false positive or you'd like us to mark the finding `under-review` while we inspect it, request a re-scan, or remove the listing entirely, reply here or open the pre-filled form at `https://ainfo.dev/dispute`. We acknowledge within 2 business days and complete reviews/opt-outs within 5 business days (24–48h suppression for verified inaccuracies).
>
> Methodology & exact rule list: `https://ainfo.dev/methodology`.
>
> Best,
> `<sender-name>`, ainfo.dev
> *Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project.*

---

## 5. Social Media & Developer Launch Pack

> **Pre-Post Verification:** Run the grep audit in Section 7.2 and confirm every `<placeholder>` is populated with real post-hardening numbers before hitting Post.

### 5.1 Hacker News (`Show HN`)
- **URL Field:** `https://ainfo.dev`
- **Title (69 chars — limit is 80 chars including `Show HN: `):**
  `Show HN: ainfo.dev – Token-tax and heuristic registry for MCPs/Skills`
  - *Backup Title (68 chars):* `Show HN: ainfo.dev – Measure MCP & Skill startup tokens and overlaps`
- **Maker Comment (Plain-Spoken, Zero Hype, No Signup Required):**
```text
Hi HN, I built ainfo.dev — a free, cookie-free registry that inspects always-on startup token tax (o200k_base), generic tool-name collisions, and deterministic static heuristic signals across public MCP servers, Agent Skills (SKILL.md), Plugins, and Subagents.

Why I built it:
MCP tool schemas get injected into every conversation turn. In our baseline public snapshot (<snapshot-date>, <snapshot-total> indexed extensions: <mcp-count> MCPs, <skill-count> Skills, <plugin-count> Plugins, <agent-count> Agents):
- Across <live-probed-count> live-probed remote MCPs (read-only initialize + tools/list, zero local code execution), startup schemas averaged <mcp-live-avg> o200k_base tokens/turn — with public outliers reaching <mcp-live-max> tokens/turn (~$<outlier-sonnet-cost> per 1,000 turns at $3/1M input tokens, excluding prompt caching).
- By contrast, <skill-count> Skills using progressive disclosure averaged <skill-startup-avg> idle startup tokens vs <skill-activation-avg> activation tokens.
- <collision-count> indexed extensions expose generic overlapping tool names (like search, get, list, execute).

How it works & what we intentionally kept honest:
- Measured vs Estimated: Not every MCP exposes a reachable public HTTP endpoint. The <estimated-count> MCPs where we only had registry metadata are labeled "Estimated (~N tok (est.))" everywhere (UI, REST API, SVG badges, /mcp) — never mixed silently with live probes.
- Deterministic static rules (no LLM/ML inference): Composite score is 40% Efficiency, 35% Security/Trust Heuristic, 25% Ergonomics. Exact weights, regex rules, and tokenizer caveats live at https://ainfo.dev/methodology. No self-score floor on our own MCP server — it runs through the exact same scoring formula.
- Stack & cost: Node 22, built-in node:sqlite FTS5, js-tiktoken (o200k_base), immutable GCS snapshots served from Cloud Run, SSRF-guarded read-only prober honoring robots.txt and opt-outs, zero cookies or analytics pixels.
- Remote Streamable-HTTP MCP: https://ainfo.dev/mcp (<verified-self-tokens> startup tokens; ainfo_search, ainfo_get, ainfo_check_stack — responses carry an untrusted-data disclaimer).
- SVG badges: https://ainfo.dev/badge/<slug>.svg

Disputes & opt-outs: Static regexes produce false positives on benign docs/installers. Every item page links to https://ainfo.dev/dispute (2 business days ack, 5 business days re-scan/review/opt-out SLA, plus an "under-review" state and 410 Gone opt-outs).

There's no account, no paywall, and no tracking. (We may offer an optional Pro / CI GitHub Action PR check later, so there's a small optional waitlist link on the site.)

Would love feedback on the methodology weights, missing registries/sources, or edge cases where our token/heuristic logic gets things wrong.

Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.
```

### 5.2 Product Hunt Launch Pack
- **Product Name (9 chars — max 40):** `ainfo.dev`
- **Tagline — Primary (58 chars — max 60):** `Measure MCP & Skill token tax and static signals pre-setup`
- **Tagline — Alt A (53 chars — max 60):** `Token-tax & static heuristic registry for MCPs/Skills`
- **Tagline — Alt B (56 chars — max 60):** `Pre-install token budgets & collisions for MCPs & Skills`
- **Description (353 chars w/ `388` — max 500; core value ends cleanly at char 227 inside ~260-char feed fold):**
  `Stop guessing what MCPs and Agent Skills add to every prompt. ainfo.dev measures o200k_base startup tokens (Measured vs Estimated), generic tool-name collisions, and deterministic static heuristics across <snapshot-total> public extensions. Free web UI, REST API, README SVG badges, and a slim Remote MCP—no signup or cookies. Optional waitlist for future CI checks.`
- **Topics / Categories:** `Developer Tools`, `Artificial Intelligence`, `Open Source` *(verify exact PH topic picker slugs at submission time)*
- **Visual Assets:** Thumbnail `240×240 px` (flat `#2563EB` cobalt rounded square with `#FFFFFF` mono `ai` mark); 5 Gallery Images at `1270×760 px` matching Section 3 Frames 1–5 (Direction A Daylight Utility light-first + Dark mode toggle showcase, zero gradients, zero third-party logos).
- **Maker Comment (≤ 5,000 chars):**
```text
Hey Product Hunt 👋

When you connect a few MCP servers to Claude Code, Cursor, or Windsurf, their tool schemas ride along on every single turn. Yet most directories focus on discovery—not how many tokens an extension adds before your first prompt, or whether two servers expose conflicting generic tool names.

So we built ainfo.dev: a free, independent, cookie-free registry for MCP servers, Agent Skills (SKILL.md), Plugins, and Subagents.

What you can do right now (no account needed):
1. Search <snapshot-total> indexed public extensions (<mcp-count> MCPs, <skill-count> Skills, <plugin-count> Plugins, <agent-count> Agents) with sub-2ms SQLite FTS5 search.
2. See exact o200k_base startup vs activation token counts—with explicit "Measured" vs "Estimated" badges so registry-metadata estimates are never disguised as live probes.
3. Combine extensions in the Stack Dock (or POST /api/v1/check-stack) for combined per-turn tokens, illustrative cost per 1,000 turns (excluding prompt caching), and overlapping generic tool names.
4. Connect our read-only Remote Streamable-HTTP MCP (https://ainfo.dev/mcp, <verified-self-tokens> startup tokens) so your agent can inspect the registry inline.
5. Embed dynamic SVG badges (https://ainfo.dev/badge/<slug>.svg) in any README.

Why transparency matters to us:
• Deterministic static rules only (40% Efficiency, 35% Security/Trust Heuristic, 25% Ergonomics)—no LLM or ML inference.
• Full formula & limitations live at https://ainfo.dev/methodology.
• Built-in Dispute / Re-Scan / Opt-Out workflow at https://ainfo.dev/dispute (2 business days ack, 5 business days review/opt-out SLA).
• Free forever for the public registry. We're also gauging interest via an optional Double Opt-In waitlist for a future Pro / CI GitHub Action PR check (not live yet).

Question for makers & agent builders: What's the highest token count you've caught hiding in your local MCP config—and what scoring weight would you tweak first?

Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.
```
- **Day-1 Comment Moderation Playbook:**
  - *If someone asks "Is this a security audit / certified safe?":* `"No — ainfo.dev runs deterministic static regex rules on public metadata/text as a quick starting point. It does not guarantee safety, pen-test, or catch all issues. Always inspect upstream source before installing. Full rules: ainfo.dev/methodology."`
  - *If a maintainer contests a grade or static flag:* `"Happy to review immediately — open the pre-filled form at ainfo.dev/dispute with your slug. We acknowledge within 2 business days, can mark disputed items under-review right away while we check, and honor re-scans or full opt-outs within 5 business days."`
  - *If someone asks "Why isn't the CI GitHub Action live?":* `"We wanted to harden the free public registry and methodology first. The optional waitlist helps prioritize PR token-budget checks once we validate demand — no gated features today."`

### 5.3 X / Twitter Launch Thread (7 Atomic Tweets — Every Post Verified `≤ 280` chars w/ `t.co` = 23)
> Attach the `35–45s` looping MP4 (Section 3.1) to Tweet 1. Zero hashtags in Tweet 1. Keep external URL in the final tweet / reply.

- **Tweet 1 (Hook + MP4 attached — 245 chars w/ baseline values):**
  `We measured public MCP tool schemas with o200k_base.`
  ``
  `Across <live-probed-count> live-probed MCPs, average startup tax was <mcp-live-avg> tokens/turn — with public outliers up to <mcp-live-max> tokens/turn.`
  ``
  `So we built a free, cookie-free registry to check before you install.`
- **Tweet 2 (Contrast w/ Skills — 215 chars w/ baseline values):**
  `Compare that with progressive-disclosure Agent Skills (SKILL.md):`
  ``
  `• Avg idle startup tax: <skill-startup-avg> tokens/turn`
  `• Avg activation body: <skill-activation-avg> tokens (loaded on demand)`
  ``
  `How schemas load matters as much as what a tool does.`
- **Tweet 3 (Provenance Transparency — 226 chars):**
  `Many MCPs don't expose a reachable public HTTP endpoint, so guessing silently would be misleading.`
  ``
  `Every listing & SVG badge clearly labels Measured (live probe / SKILL.md) vs Estimated (~N tok (est.)) from registry metadata.`
- **Tweet 4 (Stack Check & Collisions — 218 chars w/ baseline values):**
  `Single-server listings miss combined overhead.`
  ``
  `Our Stack Check totals startup tokens across your config, estimates cost/1k turns (excl. prompt caching), and flags generic overlapping tool names (<collision-count> found in baseline).`
- **Tweet 5 (Slim Remote MCP — 205 chars w/ 1 URL = 23):**
  `You can query the registry directly from Claude Code, Cursor, or Windsurf via Streamable-HTTP MCP (<verified-self-tokens> startup tokens, read-only):`
  ``
  `https://ainfo.dev/mcp`
  `Tools: ainfo_search, ainfo_get, ainfo_check_stack`
- **Tweet 6 (Deterministic Rules & Disputes — 223 chars w/ 2 URLs = 46):**
  `Transparency rules:`
  `• Deterministic static rules only (40/35/25) — no LLM/ML inference`
  `• Zero cookies or tracking`
  `• 2bd ack / 5bd re-scan & opt-out SLA`
  ``
  `Methodology: https://ainfo.dev/methodology`
  `Disputes: https://ainfo.dev/dispute`
- **Tweet 7 (CTA + Legal §5.2 Fine Print — 257 chars w/ 1 URL = 23):**
  `Explore all <snapshot-total> indexed extensions or grab a README badge (no signup): https://ainfo.dev`
  ``
  `Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.`

*(Exact lengths verified programmatically post-write using placeholder widths; re-check final char count once real numbers substitute `<placeholders>`!)*

### 5.4 LinkedIn Launch Post (`1,576 chars` w/ baseline values, limit `3,000`; Hook = `162 chars` before `...see more`)
```text
Hidden token overhead is turning AI coding agent configs into an unexpected line item. Across <live-probed-count> live-probed public MCPs, schemas averaged <mcp-live-avg> tokens per turn.

That tax loads on every turn before a developer asks a single question—and public outliers reached <mcp-live-max> o200k_base tokens/turn (~$<outlier-sonnet-cost> per 1,000 turns at $3/1M input tokens, excluding prompt caching).

Today we're launching https://ainfo.dev — a free, independent, cookie-free registry for public MCP servers, Agent Skills (SKILL.md), Plugins, and Subagents.

What engineering teams can inspect today (no account required):
- Startup vs activation token tax (o200k_base) across <snapshot-total> public extensions (<snapshot-date> snapshot)
- Explicit "Measured" vs "Estimated" provenance labels so estimates are never mixed silently with live probes
- Multi-extension Stack Checks with combined token budgets and generic tool-name collision alerts
- Read-only Remote Streamable-HTTP MCP (/mcp, <verified-self-tokens> tokens) and embeddable README SVG badges
- Full deterministic methodology (40% Efficiency, 35% Security/Trust Heuristic, 25% Ergonomics — zero LLM/ML inference) plus a 5-business-day re-scan and opt-out SLA at /dispute

What's next: we're gauging interest via an optional waitlist for a future Pro / CI GitHub Action to check token budgets and static rules on pull requests (not yet live).

Explore the registry: https://ainfo.dev
Methodology: https://ainfo.dev/methodology

Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.
```

---

## 6. In-App & Lifecycle Promo Copy + Compliant Email Templates

> **Push Notifications:** **N/A for v1** (web registry with zero push permission prompts, zero cookies, zero pop-ups, and zero interstitials). All promotion uses non-blocking inline web UI and consented Double Opt-In email only.

### 6.1 In-App Non-Blocking Waitlist & State Copy (Aligned with `01-prd.md` AC-5.1–5.3, Legal §4.3 & `direction-a.html`)
- **Section Heading (`/` homepage & subtle links on `/item/:slug`, `/methodology`):** `Pro and CI GitHub Action waitlist`
- **Subcopy:** `Optional email updates for automated PR token-budget checks. The public registry, REST API, badges, and Remote MCP stay free.`
- **Use-Case Optional Selector (`useCase`):** `PR token-budget checks` (`ci-pr-checks`), `Team policy gates` (`team-policy`), `Badge drift alerts` (`badge-alerts`), `Other` (`other`)
- **Unbundled, Unchecked Opt-In Checkbox (required — `consent: true`):**
  `I agree to receive occasional email updates about the ainfo.dev Pro / CI GitHub Action launch. You can unsubscribe anytime.`
- **Inline GDPR Art. 13 + CCPA/CPRA Notice at Collection (directly beneath email input):**
  `We collect your email solely for the waitlist. We do not sell or share it for cross-context behavioral advertising. See Privacy Policy for retention and deletion rights.` *(Links `Privacy Policy` to `/privacy`.)*
- **Submit CTA Button (`[P-UX-005]` verb+outcome):** `Join waitlist`
- **Disabled / Fail-Closed State (`WAITLIST_ENABLED=false`):** `Waitlist opening soon — email updates are temporarily paused while we finalize confirmation delivery. The free registry, API, and /mcp are fully available.`
- **Post-Submit State (Idempotent Neutral `200`):** `Check your inbox to confirm your email — we won't add you until confirmed.`
- **Confirm Landing (`/waitlist/confirm?token=...` — `200`):** `Email confirmed. You're on the ainfo.dev Pro / CI GitHub Action waitlist. You can unsubscribe anytime from any future email or request deletion via our Privacy Policy.`
- **Confirm Invalid / Expired (`400`/`410`):** `This confirmation link is invalid or has expired (links stay valid for 7 days). Submit your email again on ainfo.dev if you'd like to join.`
- **Unsubscribe Landing (`/waitlist/unsubscribe?token=...` — `200`):** `You've been unsubscribed from the ainfo.dev Pro / CI GitHub Action waitlist. We won't send you any more waitlist emails.`

### 6.2 Double Opt-In (DOI) Confirmation Email Template
> **STRICT LEGAL RULE (Legal §5.2):** **100% administrative/transactional ONLY.** ZERO promotional copy, ZERO Product Hunt links, ZERO social media links, ZERO feature announcements, and ZERO upsells. Valid `7 days` (`pending_doi` hard-deleted if unconfirmed).

- **From:** `ainfo.dev <no-reply@ainfo.dev>` *(replace with verified DPA-covered processor domain)*
- **Subject:** `Confirm your ainfo.dev waitlist email`
- **Plain-Text Body:**
```text
Hello,

Someone requested to join the ainfo.dev Pro / CI GitHub Action email waitlist using this address.

To confirm your email address and consent to receive waitlist updates, open this link within 7 days:

{{CONFIRM_URL}}

If you did not submit this request, ignore this email and no further emails will be sent. Unconfirmed requests are automatically deleted after 7 days.

Privacy Policy: https://ainfo.dev/privacy
Contact: [CONTACT_EMAIL]
```

### 6.3 CAN-SPAM & GDPR Compliant Commercial Launch Announcement Email
> **PRE-SEND GATE (`VP-1`, `VP-6`):** Send **ONLY** to records with `status = 'confirmed'` (never unconfirmed `pending_doi` or `unsubscribed`), ONLY via a DPA-covered email processor, and ONLY after replacing **`[CONTACT_EMAIL]`** and **`[POSTAL_ADDRESS]`** with a real monitored email and valid physical street address / P.O. Box / CMRA. Keep `{{UNSUBSCRIBE_URL}}` active `>= 30 days` post-send; honor opt-outs within `10` business days (immediate in DB).

- **From:** `ainfo.dev <[CONTACT_EMAIL]>` *(accurate, monitored sender — zero spoofing)*
- **Subject (non-deceptive):** `ainfo.dev is live — plus an update on Pro / CI GitHub Action`
- **Plain-Text Body:**
```text
Hi there,

You confirmed your spot on the ainfo.dev Pro / CI GitHub Action waitlist — thank you for signing up.

The free public registry is now live at https://ainfo.dev:
- Search <snapshot-total> indexed public MCPs, Agent Skills (SKILL.md), Plugins, and Subagents
- Inspect o200k_base startup vs activation tokens (clearly labeled Measured vs Estimated)
- Run multi-extension Stack Checks for combined tokens and generic tool-name collisions
- Connect the read-only Remote Streamable-HTTP MCP: https://ainfo.dev/mcp
- Embed dynamic README SVG badges: https://ainfo.dev/badge/<slug>.svg

What about the Pro / CI GitHub Action?
We're reviewing waitlist feedback before building automated PR token-budget and static check workflows. You'll only receive occasional updates tied to that launch.

Full methodology: https://ainfo.dev/methodology
Dispute, re-scan, or opt-out: https://ainfo.dev/dispute

Grades are point-in-time automated static heuristics, not security audits or endorsements. Independent project; all trademarks belong to their respective owners.

---
You are receiving this email because you confirmed double opt-in consent at ainfo.dev.
Unsubscribe instantly: {{UNSUBSCRIBE_URL}}
Questions or data deletion requests: [CONTACT_EMAIL] | https://ainfo.dev/privacy
[OPERATING_ENTITY_NAME], [POSTAL_ADDRESS]
```

---

## 7. Legal §5 Self-Audit Checklist & Pre-Publish Gate

### 7.1 Compliance Matrix (`02-legal-boundaries.md` & Institutional Policies)

| Requirement Source | Rule / Constraint | Status | Verification Evidence in This Kit |
| :--- | :--- | :--- | :--- |
| **`[G-002]`** | Concise `## Executive Summary` immediately under `# Title` | **PASS** | Top of document directly under `# GTM Launch Kit: Ship & Scale ainfo.dev`. |
| **`[G-001]`** | Real native builds only for mobile/tablet/TV screenshots | **PASS (N/A)** | Web/API/MCP product; native stores marked N/A; `[G-001]` rule noted for any future mobile companion. |
| **Legal §5.1 (Trademarks)** | Zero competitor-comparison trademark pair in `<h1>`, `<title>`, OG tags, PH taglines, ads, or social hooks | **PASS** | Original headline: `"Token-Tax & Static Security Registry for MCPs, Skills & Agents"`. Zero prohibited marks in any copy section. |
| **Legal §5.1 (Logos & Endorsement)** | Zero third-party vendor logos; plain-text nominative references only; no hyphenated vendor-feature names | **PASS** | All storyboard frames prohibit vendor logos; plain-text ecosystem/provider mentions only; non-affiliation disclaimer included. |
| **Legal §5.1 (No Definitive/Accusatory Claims)** | Zero `"certifies"`, `"guarantees safety"`, `"pen-tests"`, `"proves vulnerable"`, `"safe globally"`, `"Heavy context hog"`, `"Malicious"` | **PASS** | Framed strictly as deterministic static heuristics; neutral copy throughout; Day-1 moderation playbook explicitly disclaims safety certification. |
| **Legal §5.1 (No Vendor Shaming)** | Never publicly single out a specific third-party vendor's `D`/`F` grade or static flag | **PASS** | Outliers cited strictly as anonymized aggregate `o200k_base` ranges; Frame 2 uses clean `A+` listing; Templates B & C are private 1:1 notes only. |
| **Legal §5.1 (Substantiation & Bias)** | Exact snapshot metrics; zero hardcoded stale `~280` or pre-fix `"Grade A+ (98/100)"` self-rating boast | **PASS** | Uses `<verified-self-tokens>`, `<verified-self-score>`, `<verified-self-grade>` placeholders gated on removing `Math.max(96, ...)` floor + single `MCP_TOOLS` source. |
| **`[P-UX-005]` / Direction A Sync** | Plain sentence-case verb+outcome CTAs, Daylight Utility palette (`#FFFFFF`/`#F8FAFC`/`#0F172A`/`#2563EB` + Dark mode toggle `#0F172A`/`#1E293B`/`#60A5FA`), zero gradients/glows/`·`/`→` UI tells | **PASS** | Synced §2.2 OG spec, §3 5-frame storyboard (centered search hero, list rows, flat slide-over preview drawer, stack dock, Dark mode toggle), §3.1 video script, §5.4 bullets, and §6.1 waitlist CTAs to `mockups/direction-a.html`. |
| **Legal §5.1 (Screenshots & Unbuilt Features)** | Screenshots match Direction A (`direction-a.html`) & `01-prd.md`; never advertise unbuilt P1 CI Action as live today | **PASS** | Frame 5 & all posts label Pro CI GitHub Action `"Coming soon, waitlist only"` (not live yet). |
| **Legal §5.2 (Fine Print)** | Standard fine print on launch posts, social, README, and commercial emails | **PASS** | Included verbatim in Release Notes, Directory copy, HN, PH, X Tweet 7, LinkedIn, Templates A–C, and launch email. |
| **Legal §5.2 (DOI Email)** | 100% administrative/transactional only — zero marketing, PH, social, or upsells | **PASS** | §6.2 contains strictly confirmation link, 7-day expiry, ignore notice, privacy link, and `[CONTACT_EMAIL]`. |
| **Legal §5.2 (CAN-SPAM / GDPR Blast)** | Accurate `From:`, non-deceptive subject, valid physical postal address, 1-click unsubscribe ≥ 30d post-send, confirmed DOI only | **PASS (Gated)** | §6.3 enforces `[POSTAL_ADDRESS]`, `{{UNSUBSCRIBE_URL}}`, confirmed-only guard; gated on `VP-1` & `VP-6`. |
| **Legal §4.3 (Waitlist UX)** | Unbundled unchecked checkbox, inline GDPR Art. 13 + CCPA Notice at Collection, fail-closed state, zero cookie banner | **PASS** | Exact text in §6.1 matches `01-prd.md` AC-5.1–5.3 and Legal §4.3. |
| **Legal §4.2 (Data Accuracy)** | `Measured` vs `Estimated` tags + prompt-caching caveat on cost math + `no LLM or ML inference` disclosure | **PASS** | Included in positioning, storyboards, HN, PH, X, LinkedIn, and directory listings. |

### 7.2 Automated Copy Hygiene Check (Run Before Launch)
Run this quick grep against the final populated launch copy (expect **zero matches** on prohibited copy phrases):
```bash
grep -E -i "bundlephobia|snyk|certif(y|ies|ied)|guarantee[sd]? safe|pen-?test|proves? vulnerable|safe to keep enabled|heavy context hog|malicious|backdoor|compromised|4lines|stripe-directory|expo-examples|PIPE_TO_SHELL|OBFUSCATED_BASE64_EXEC|~280|98/100" docs/features/ship-and-scale-ainfo-dev/04-gtm-launch-kit.md
```

### 7.3 Pre-Publish Placeholder Resolution Table
| Placeholder | Authoritative Source | Owner |
| :--- | :--- | :--- |
| `<snapshot-total>`, `<mcp-count>`, `<skill-count>`, `<plugin-count>`, `<agent-count>`, `<snapshot-date>` | Live `GET https://ainfo.dev/api/v1/stats` | Sales / Ops |
| `<live-probed-count>`, `<estimated-count>`, `<avg-startup>`, `<median-startup>`, `<mcp-live-avg>`, `<mcp-live-max>`, `<skill-startup-avg>`, `<skill-activation-avg>`, `<collision-count>`, `<outlier-sonnet-cost>`, `<outlier-opus-cost>` | Live `catalog.sqlite` / `/api/v1/stats` post-hardening crawl | Ops / SWE |
| `<verified-self-tokens>`, `<verified-self-score>`, `<verified-self-grade>` | Live `GET https://ainfo.dev/api/v1/items/mcp-ainfo-dev` (after removing `Math.max(96, ...)` floor) | SWE / Sales |
| `[CONTACT_EMAIL]`, `[OPERATING_ENTITY_NAME]`, `[POSTAL_ADDRESS]` | VP Legal Entity / `VP-1` confirmation | VP |
| `{{CONFIRM_URL}}`, `{{UNSUBSCRIBE_URL}}` | Server `EmailSender` template interpolation (DPA-covered processor, `VP-6`) | SWE / VP |

---

## 8. Rollout Sequence & KPI Instrumentation Alignment

| Window | Milestone / Channel Action | Primary KPI / Cookieless Log Event (`01-prd.md` §1.3) |
| :--- | :--- | :--- |
| **T-2 to T-1 (Pre-Launch)** | Deploy hardened Cloud Run + GCS snapshot + DNS cutover (`301`/`410`); verify `/methodology`, `/terms`, `/privacy`, `/dispute`, `/mcp`, `/badge/*`; populate placeholders; capture 5 final `1270×760 px` screenshots + 40s MP4 from shipped Direction A UI (Light-first + Frame 3 Dark mode toggle). | `ainfo.pipeline_run`, `ainfo.catalog_reload`, HTTP `5xx < 0.5%` |
| **Launch Day (D0 — AM PT)** | Submit `server.json` to Official MCP Registry (`registry.modelcontextprotocol.io`), submit Glama / Smithery / MCP.so, open PRs to `punkpeye/awesome-mcp-servers` & `wong2/awesome-mcp-servers`. Post **`Show HN`** (`https://ainfo.dev`). | `ainfo.search`, `ainfo.item_view`, `ainfo.stack_check`, `ainfo.mcp_call`, `ainfo.rate_limited` |
| **D0 (+2h) – D1** | Publish **X/Twitter 7-tweet thread** (native MP4), **LinkedIn post**, and **GitHub Release `v1.0.0`**. Monitor HN/social replies using Day-1 moderation playbook. | `ainfo.legal_page_view`, `ainfo.dispute_action` (target `≤ 2 bd` ack) |
| **D2 – D3** | Launch **Product Hunt** (all 5 `1270×760 px` real UI screenshots + maker comment). Send 5–15 tailored **1:1 Template A** badge notes to lean extension maintainers (zero bulk spam). | `ainfo.badge_render` (30d target `≥ 1,000/mo`), `ainfo.waitlist_signup` |
| **D4 – D30** | If `VP-1` & `VP-6` complete and `WAITLIST_ENABLED=true`, send §6.3 launch email to **confirmed DOI subscribers only**. Review weekly `ainfo.dispute_action`, p95 search latency (`< 100 ms`), and 30d confirmed waitlist signups (`≥ 50`). | `ainfo.waitlist_confirm`, `ainfo.waitlist_unsubscribe`, weekly crawl `≥ 98%` |
