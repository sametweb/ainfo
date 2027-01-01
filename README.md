# ainfo.dev

## Executive Summary
- **What it is:** Automated token-tax, static security heuristic, and tool-collision registry for AI agent extensions (MCP servers, Agent Skills, Plugins, and Subagents).
- **Interfaces:** SSR Web UI (`/`), JSON REST API (`/api/v1/*`), dynamic SVG README badges (`/badge/:slug.svg`), and a slim Streamable-HTTP Remote MCP (`/mcp`).
- **Methodology & Transparency:** Deterministic `o200k_base` tokenization (`js-tiktoken`) and static pattern checks—no LLM/ML inference, no security warranties, and explicit `Measured` vs `Estimated` labels.
- **Runtime:** Node 22 (`fnm exec --using=22`), SQLite FTS5 snapshots on Google Cloud Storage, Cloud Run serving tier, and Cloud Run Job + Scheduler crawl pipeline.

---

## Local Development & Verification

Use Node 22 for all commands (`[P-SW-001]`):

```bash
fnm exec --using=22 npm ci
fnm exec --using=22 npm run typecheck
fnm exec --using=22 npm run build
fnm exec --using=22 npm test
```

Start the local server (loads local `data/latest/catalog.sqlite` fallback when `GCS_BUCKET` is unset):

```bash
fnm exec --using=22 npm start
```

Run the discovery and audit pipeline locally:

```bash
fnm exec --using=22 npm run pipeline
```

---

## Public Endpoints

- **Web UI:** `/` (search, filter, stack token-budget calculator) and `/item/:slug`
- **Trust & Legal:** `/methodology`, `/dispute`, `/privacy`, `/terms`
- **Remote MCP (Streamable HTTP):** `POST /mcp` (`GET /mcp` for server info and live tool schema token count)
- **REST API:**
  - `GET /api/v1/search?q=&kind=&sort=&limit=&offset=`
  - `GET /api/v1/items/:slug`
  - `GET /api/v1/stats`
  - `POST /api/v1/check-stack`
  - `GET /healthz` & `GET /api/v1/health`
- **Badges:** `GET /badge/:slug.svg`
- **Machine-Readable Docs & SEO:** `/llms.txt`, `/robots.txt`, `/sitemap.xml`

---

## Deployment & Cutover

See [deploy/RUNBOOK.md](deploy/RUNBOOK.md) and [deploy/deploy.sh](deploy/deploy.sh) (defaults to `--dry-run`).

> **GitHub Pages Cutover Warning:** Do not push removal of the root `CNAME` or disable GitHub Pages custom-domain binding until you are ready to switch DNS records simultaneously to Cloud Run, avoiding downtime or dangling subdomain takeover.

---

## Disclaimers & License

- **Informational Heuristic Only:** Grades and flags are automated, point-in-time static heuristics—not security audits, penetration tests, or endorsements. Independent project; all third-party trademarks belong to their respective owners.
- **Disputes & Opt-Out:** Extension authors can request a re-scan, contest a finding, or opt out via `/dispute` or the GitHub Issue templates in `.github/ISSUE_TEMPLATE/`.
- **License:** [MIT](LICENSE)
