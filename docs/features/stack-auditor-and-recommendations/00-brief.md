# Feature Brief: Paste-Your-Config Stack Auditor, Score Improvement Checklist & Leaner Alternatives

## Executive Summary
- **Goal:** Turn `ainfo.dev`'s live 10,392-extension catalog into an immediately **actionable optimization tool** via three cohesive features: (1) a dedicated **`/audit`** Paste-Your-Config Stack Auditor with 100% client-side secret stripping, (2) a deterministic **"How to Improve This Score"** checklist on `/item/:slug`, and (3) neutral **"Related Lower-Token Entries"** (same-provider first, then keyword-matched) on heavy `/item/:slug` pages.
- **Track:** `full-org` (user-facing config-paste privacy surface handling sensitive local MCP configs, comparative third-party recommendations on `/item/:slug`, new SSR `/audit` route + matching API, Direction A Light+Dark mockups, and GTM launch updates).
- **Locked VP Decisions:** Dedicated `/audit` page linked from header & hero; **100% client-side JSON parsing & secret stripping** (never transmit `env`, `headers`, `Authorization`, query params, or API keys) supporting Claude/Cursor/Antigravity/Windsurf MCP JSON + plain slug/URL list; neutral `"Related lower-token entries — verify compatibility"` framing (same-provider Skills/MCPs first, then keyword matches — never disparaging).
- **Baseline:** Live production site at `https://ainfo.dev` (`df14df7`, Cloud Run `ainfo-dev-00003-wbs`, `10,392` real indexed extensions: `8,873` MCPs, `1,151` Skills, `191` Plugins, `177` Agents; Direction A Daylight Utility Light+Dark UI; `9/9` `node:test` passing).
- **Next Gate:** Wave 1 (`pm-manager` + `legal-manager`) → Gate 1 → Wave 2 (`ux-manager` with Direction A Light+Dark HTML mockups + `sales-manager`) → Gate 2 → **Mandatory VP Sign-Off Pause** before SWE writes any implementation code.

## 1. Feature Scope (3 Pillars)

### Pillar 1: Dedicated `/audit` — Paste-Your-Config Stack Auditor
- **Entry Points:** Linked cleanly from the global header (`Audit` or `Audit stack`) and homepage hero sub-links (keeping `/` clean and search-first) plus shareable canonical URL `https://ainfo.dev/audit`.
- **100% Client-Side Parsing & Secret Stripping (Zero Secret Transmission):**
  - Supports pasting standard agent MCP config JSON:
    - Claude Desktop / Claude Code (`mcpServers: { ... }`, `.mcp.json`)
    - Cursor (`mcpServers` / `servers`)
    - Antigravity / Windsurf (`mcpServers` with `serverUrl` / `url` / `command` + `args`)
    - VS Code / Copilot (`servers` object)
    - Plain newline/comma-separated list of slugs, GitHub repo URLs, npm/PyPI package names, or remote MCP endpoint URLs.
  - **Strict Browser-Side Sanitization:** Before ANY network call leaves the browser, `/app.js` parses the pasted text locally, **drops all `env`, `headers`, `authorization`, `auth`, `token`, `key`, `secret`, `password`, `cookies`, URL credentials (`user:pass@`), and URL query strings (`?...`)**, shows a transparent live preview pill of exactly what sanitized identifiers will be sent (e.g., `"0 secrets sent — matching 6 sanitized entries"`), and submits ONLY sanitized lookup descriptors (`name`, `urlOriginPath`, `packageId`, `slug`) to a matching endpoint (e.g. `POST /api/v1/audit-match` or enhanced `POST /api/v1/check-stack`).
- **Actionable Audit Output:**
  - Total always-on startup token tax (noting `~` when mixed with `Estimated` entries), % share of a selectable context window (`128k` / `200k` / `1M`), and illustrative cost per `1,000` turns (excluding prompt caching).
  - Stack Grade (`A+`–`F`), per-entry matched breakdown (grade, tokens, `Measured` vs `Estimated`, security score, flags), unmatched entries clearly listed, and detected **generic/overlapping tool-name collisions** across enabled servers.
  - Actionable, neutral optimization opportunities (e.g., heaviest contributor share, same-provider progressive-disclosure Skill available in catalog with estimated token reduction, colliding tool names, copyable Markdown summary report — zero secrets included!).

### Pillar 2: Auto-Generated "How to Improve This Score" Checklist (`/item/:slug`)
- Deterministic, zero-LLM checklist derived strictly from `scorer.ts` & `security.ts` inputs on every `/item/:slug` scoring below `A+` (or having any improvable signal):
  - **Efficiency:** High startup tokens / verbose average tokens per tool (`avgTokensPerTool`), or large `activationTokens` on Skills (>2,000 / >5,000 tok) with concrete target range and point impact.
  - **Measurement Cap (`Estimated`):** Explains clearly why unprobed `registry-metadata` MCPs are capped at `82` (`B` max) and how exposing unauthenticated read-only `initialize` + `tools/list` (or requesting a re-scan via `/dispute`) lifts the cap.
  - **Ergonomics / Collisions:** Lists specific generic `collisionTools` (`search`, `list`, `get`, etc.) and tool count thresholds (`>20` / `>35` / `>60` tools) with concrete namespacing guidance (`+6` per eliminated collision, up to `+24`).
  - **Security / Metadata:** Missing SPDX `LICENSE` (`+6`), local STDIO vs hosted HTTPS trade-off note, bundled scripts note, or matched static regex patterns (with neutral false-positive note + `/dispute` link).
  - Links cleanly to the dynamic README badge (`/badge/:slug.svg`) and `/dispute` re-scan flow.

### Pillar 3: Neutral "Related Lower-Token Entries" (`/item/:slug`)
- Displayed on heavy or suboptimal entries (e.g. `D`/`F` or `startupTokens >= 2000` or `grade` below `A`):
  - **Tier 1 (Same-Provider First):** Lower-token Skills, Plugins, Agents, or MCPs from the same verified `provider` / repository ecosystem (e.g., a heavy vendor MCP alongside that same vendor's progressive-disclosure `SKILL.md` entries).
  - **Tier 2 (Neutral Keyword Fallback):** Up to 4–6 total lower-token (`startupTokens < current`) higher-grade entries matched via safe FTS5 keywords on name/description/tags, strictly excluding opted-out items.
  - **Neutral Framing (Strict):** Titled `"Related lower-token entries"` with inline subtext `"Automated metadata/keyword matches from this snapshot — verify feature parity and compatibility before switching. Not an endorsement."` Never disparage the current entry or guarantee drop-in equivalence.

## 2. Active Institutional Policies (All Mandatory)
- **`[G-002]`** (global, all): Always include a concise `## Executive Summary` immediately under `# Title` in every artifact.
- **`[G-001]`** (global, ux, sales, swe): Native app screenshot rule (N/A for web-only unless native apps proposed).
- **`[UX-001]`** (global, ux, director): UX deliverables MUST include viewable standalone HTML mockups under `docs/features/stack-auditor-and-recommendations/mockups/` prioritizing a clean, simple, uncluttered UI.
- **`[P-SW-001]`** (project, swe, director): Always use Node 22 via `fnm exec --using=22`.
- **`[P-UX-001]`–`[P-UX-009]`** (project, ux, swe, sales, director): Direction A ("Daylight Utility") Light-first + Dark mode toggle (`prefers-color-scheme` + `localStorage`, zero cookies), flat backgrounds, zero gradients/glows/box-shadows/left-only borders, strict `4px` grid + nested radius, zero `·`/`→`/`—`/ALL-CAPS/italics/weights `800+`, `text-wrap: balance`/`pretty`, verb+outcome CTAs matched to toasts, WCAG AA contrast in both Light and Dark mode.
