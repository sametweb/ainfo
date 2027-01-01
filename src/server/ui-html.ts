import { estimateCostPer1kTurns } from '../tokenizer.js';
import type { CatalogManifest, ExtensionRecord, Grade } from '../types.js';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function gradeBadgeClass(g: Grade): string {
  if (g === 'A+' || g === 'A') return 'grade-a';
  if (g === 'B') return 'grade-b';
  if (g === 'C') return 'grade-c';
  if (g === 'D') return 'grade-d';
  return 'grade-f';
}

const SHARED_CSS = `
:root {
  --bg: #070B12;
  --surface: #0E1522;
  --surface-2: #141E30;
  --border: #1F2D45;
  --text: #F1F5F9;
  --muted: #94A3B8;
  --dim: #64748B;
  --emerald: #10B981;
  --blue: #38BDF8;
  --amber: #F59E0B;
  --orange: #F97316;
  --red: #EF4444;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: radial-gradient(900px 420px at 50% -10%, rgba(16,185,129,0.12), transparent 70%), var(--bg);
  color: var(--text);
  font-family: var(--sans);
  line-height: 1.55;
  min-height: 100vh;
}
a { color: inherit; text-decoration: none; }
.wrap { max-width: 1180px; margin: 0 auto; padding: 0 20px; }
header {
  position: sticky; top: 0; z-index: 30;
  background: rgba(7,11,18,0.88); backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.nav { display: flex; align-items: center; justify-content: space-between; height: 60px; gap: 16px; }
.logo { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 17px; letter-spacing: -0.02em; }
.logo-mark {
  width: 28px; height: 28px; border-radius: 8px;
  background: linear-gradient(135deg, #10B981, #38BDF8);
  color: #070B12; display: grid; place-items: center; font-family: var(--mono); font-size: 13px; font-weight: 900;
}
.nav-links { display: flex; align-items: center; gap: 14px; font-size: 13px; color: var(--muted); }
.nav-links a:hover { color: var(--text); }
.pill-mcp {
  font-family: var(--mono); font-size: 12px; color: var(--emerald);
  background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.35);
  padding: 5px 10px; border-radius: 999px; cursor: pointer;
}
.hero { padding: 42px 0 26px; }
.eyebrow {
  display: inline-flex; align-items: center; gap: 8px; font-family: var(--mono);
  font-size: 12px; color: var(--emerald); background: rgba(16,185,129,0.08);
  border: 1px solid rgba(16,185,129,0.28); padding: 4px 12px; border-radius: 999px; margin-bottom: 14px;
}
h1 { font-size: clamp(28px, 4.2vw, 44px); font-weight: 850; letter-spacing: -0.03em; line-height: 1.12; }
.hero p { color: var(--muted); font-size: 16px; max-width: 720px; margin-top: 10px; }
.stats-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px; margin: 24px 0;
}
.stat-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px;
}
.stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); font-weight: 700; }
.stat-val { font-size: 24px; font-weight: 800; font-family: var(--mono); margin-top: 4px; }
.toolbar {
  display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
  background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 12px; margin-bottom: 18px;
}
.search-input {
  flex: 1; min-width: 220px; background: var(--bg); border: 1px solid var(--border);
  border-radius: 10px; padding: 10px 14px; color: var(--text); font-size: 14px; outline: none;
}
.search-input:focus { border-color: var(--emerald); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  padding: 7px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;
  background: var(--bg); border: 1px solid var(--border); color: var(--muted); cursor: pointer;
}
.chip.active { background: var(--emerald); border-color: var(--emerald); color: #070B12; }
select.sort-select {
  background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 10px; padding: 8px 12px; font-size: 13px;
}
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(335px, 1fr)); gap: 14px; margin-bottom: 48px; }
.card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
  padding: 16px; display: flex; flex-direction: column; gap: 10px; transition: border-color .15s;
}
.card:hover { border-color: #334C73; }
.card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.kind-tag {
  font-family: var(--mono); font-size: 10px; font-weight: 800; text-transform: uppercase;
  padding: 3px 8px; border-radius: 6px; background: var(--surface-2); color: var(--blue); border: 1px solid var(--border);
}
.kind-skill { color: #A78BFA; }
.kind-plugin { color: #F59E0B; }
.kind-agent { color: #34D399; }
.grade {
  font-family: var(--mono); font-size: 13px; font-weight: 900; padding: 4px 10px; border-radius: 8px;
}
.grade-a { background: rgba(16,185,129,0.16); color: #34D399; border: 1px solid rgba(16,185,129,0.4); }
.grade-b { background: rgba(56,189,248,0.16); color: #38BDF8; border: 1px solid rgba(56,189,248,0.4); }
.grade-c { background: rgba(245,158,11,0.16); color: #FBBF24; border: 1px solid rgba(245,158,11,0.4); }
.grade-d { background: rgba(249,115,22,0.16); color: #FB923C; border: 1px solid rgba(249,115,22,0.4); }
.grade-f { background: rgba(239,68,68,0.16); color: #F87171; border: 1px solid rgba(239,68,68,0.4); }
.card-title { font-size: 16px; font-weight: 750; color: var(--text); }
.card-provider { font-size: 12px; color: var(--dim); font-family: var(--mono); }
.card-desc { font-size: 13px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.metrics {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
  background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 9px 10px;
}
.m-label { font-size: 10px; color: var(--dim); text-transform: uppercase; font-weight: 700; }
.m-val { font-family: var(--mono); font-size: 13px; font-weight: 800; margin-top: 2px; }
.card-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: auto; padding-top: 4px; }
.btn-sm {
  font-size: 12px; font-weight: 700; padding: 6px 11px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
}
.btn-sm:hover { border-color: var(--emerald); color: var(--emerald); }
.btn-sm.added { background: rgba(16,185,129,0.18); border-color: var(--emerald); color: var(--emerald); }
.stack-dock {
  position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 40;
  width: min(940px, calc(100% - 24px)); background: #0C1422; border: 1px solid var(--emerald);
  border-radius: 16px; padding: 14px 18px; box-shadow: 0 20px 50px rgba(0,0,0,0.65); display: none;
}
.stack-dock.open { display: block; }
.code-box {
  background: var(--bg); border: 1px solid var(--border); border-radius: 10px;
  padding: 12px 14px; font-family: var(--mono); font-size: 12.5px; color: #CBD5E1;
  overflow-x: auto; white-space: pre-wrap; word-break: break-all;
}
.detail-grid { display: grid; grid-template-columns: 2fr 1fr; gap: 18px; margin: 24px 0 60px; }
@media (max-width: 820px) { .detail-grid { grid-template-columns: 1fr; } }
.panel { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 20px; }
.bar-track { height: 8px; border-radius: 999px; background: var(--bg); overflow: hidden; margin-top: 6px; }
.bar-fill { height: 100%; border-radius: 999px; background: var(--emerald); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); }
th { font-size: 11px; text-transform: uppercase; color: var(--dim); }
footer { border-top: 1px solid var(--border); padding: 28px 0 90px; color: var(--dim); font-size: 13px; }
`;

export function renderHomeHtml(manifest: CatalogManifest | null, initialItems: ExtensionRecord[]): string {
  const stats = manifest?.stats;
  const total = stats?.total || initialItems.length;
  const mcpCount = stats?.byKind.mcp || 0;
  const skillCount = stats?.byKind.skill || 0;
  const avgStartup = stats?.avgStartupTokens || 0;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ainfo.dev — AI Agent Extension Token-Tax &amp; Security Registry (MCPs, Skills &amp; Agents)</title>
  <meta name="description" content="Audit exact startup token tax, security risk, and tool collisions across ${total}+ MCP servers, Agent Skills (SKILL.md), Plugins, and Subagents. Exposed via REST API and a <350-token Remote MCP." />
  <link rel="canonical" href="https://ainfo.dev/" />
  <style>${SHARED_CSS}</style>
</head>
<body>
  <header>
    <div class="wrap nav">
      <a href="/" class="logo">
        <span class="logo-mark">ai</span>
        <span>ainfo.dev</span>
      </a>
      <div class="nav-links">
        <a href="/api/v1/stats" target="_blank">REST API</a>
        <a href="/llms.txt" target="_blank">llms.txt</a>
        <button class="pill-mcp" onclick="copyMcpUrl()">MCP: https://ainfo.dev/mcp</button>
      </div>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <div class="eyebrow">GCS Snapshot · ${esc(manifest?.version.slice(0, 10) || 'Live')} · o200k_base Tokenizer</div>
      <h1>Bundlephobia + Snyk for MCPs, Skills &amp; Agents</h1>
      <p>
        Stop burning 15,000 tokens before your first prompt. Inspect exact startup context tax, security posture,
        and tool-name collisions across <strong>${total}</strong> audited MCP servers, Agent Skills, Plugins, and Subagents —
        or query them directly from your coding agent via our Grade A+ remote MCP.
      </p>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Audited Extensions</div>
          <div class="stat-val">${total.toLocaleString('en-US')}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">MCP Servers</div>
          <div class="stat-val" style="color:var(--blue)">${mcpCount.toLocaleString('en-US')}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Agent Skills (SKILL.md)</div>
          <div class="stat-val" style="color:#A78BFA">${skillCount.toLocaleString('en-US')}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Avg Startup Context Tax</div>
          <div class="stat-val" style="color:var(--emerald)">${avgStartup.toLocaleString('en-US')} tok</div>
        </div>
      </div>

      <div class="code-box" style="margin-top:8px">Connect ainfo.dev Remote MCP (Grade A+ · ~280 tokens total):
{"mcpServers": {"ainfo": {"url": "https://ainfo.dev/mcp"}}}</div>
    </section>

    <section class="toolbar">
      <input id="q" class="search-input" type="search" placeholder="Search MCPs, Skills, providers, tools (e.g. cloudflare, stripe, expo, postgres)..." />
      <div class="chips" id="kindChips">
        <button class="chip active" data-kind="">All</button>
        <button class="chip" data-kind="mcp">MCP (${mcpCount})</button>
        <button class="chip" data-kind="skill">Skills (${skillCount})</button>
        <button class="chip" data-kind="plugin">Plugins (${stats?.byKind.plugin || 0})</button>
        <button class="chip" data-kind="agent">Agents (${stats?.byKind.agent || 0})</button>
      </div>
      <select id="sort" class="sort-select">
        <option value="score">Sort: Highest Score</option>
        <option value="bloated">Sort: Most Bloated (Token Tax)</option>
        <option value="lean">Sort: Leanest First</option>
        <option value="security">Sort: Security Score</option>
      </select>
    </section>

    <div id="resultMeta" style="font-size:13px;color:var(--dim);margin-bottom:12px">Showing top ${initialItems.length} of ${total} audited extensions</div>

    <section id="grid" class="grid">
      ${initialItems.map(renderCardHtml).join('')}
    </section>
  </main>

  <div id="stackDock" class="stack-dock">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <div style="font-size:11px;font-family:var(--mono);color:var(--emerald);text-transform:uppercase;font-weight:800">My Agent Stack Context Tax</div>
        <div id="stackSummary" style="font-size:15px;font-weight:750;margin-top:2px">Calculating...</div>
        <div id="stackAdvice" style="font-size:12px;color:var(--muted);margin-top:3px"></div>
      </div>
      <button class="btn-sm" onclick="clearStack()">Clear Stack</button>
    </div>
  </div>

  <footer>
    <div class="wrap" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px">
      <div><strong>ainfo.dev</strong> · Automated GCS Snapshot + Cloud Run SQLite FTS5 Engine</div>
      <div><a href="/api/v1/search?limit=10">API</a> · <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">Sitemap</a></div>
    </div>
  </footer>

  <script>
    const stack = new Set();
    let activeKind = '';
    let debounceTimer = null;

    function copyMcpUrl() {
      navigator.clipboard?.writeText('https://ainfo.dev/mcp');
      alert('Copied https://ainfo.dev/mcp to clipboard!');
    }

    function escHtml(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function gradeCls(g) {
      if (g === 'A+' || g === 'A') return 'grade-a';
      if (g === 'B') return 'grade-b';
      if (g === 'C') return 'grade-c';
      if (g === 'D') return 'grade-d';
      return 'grade-f';
    }

    function renderCard(item) {
      const inStack = stack.has(item.slug);
      return '<article class="card">' +
        '<div class="card-top">' +
          '<div><span class="kind-tag kind-' + item.kind + '">' + item.kind + '</span> ' +
          '<span class="card-provider">' + escHtml(item.provider) + '</span></div>' +
          '<span class="grade ' + gradeCls(item.grade) + '">' + escHtml(item.grade) + ' · ' + item.overallScore + '</span>' +
        '</div>' +
        '<a href="/item/' + encodeURIComponent(item.slug) + '" class="card-title">' + escHtml(item.name) + '</a>' +
        '<p class="card-desc">' + escHtml(item.description) + '</p>' +
        '<div class="metrics">' +
          '<div><div class="m-label">Startup Tax</div><div class="m-val">' + item.startupTokens.toLocaleString() + ' tok</div></div>' +
          '<div><div class="m-label">On-Load</div><div class="m-val">' + item.activationTokens.toLocaleString() + ' tok</div></div>' +
          '<div><div class="m-label">Security</div><div class="m-val">' + item.securityScore + '/100</div></div>' +
        '</div>' +
        '<div class="card-foot">' +
          '<span class="card-provider">' + escHtml(item.measurementMethod) + '</span>' +
          '<div style="display:flex;gap:6px">' +
            '<button class="btn-sm ' + (inStack ? 'added' : '') + '" onclick="toggleStack(\\'' + escHtml(item.slug) + '\\', this)">' + (inStack ? '✓ In Stack' : '+ Stack') + '</button>' +
            '<a class="btn-sm" href="/item/' + encodeURIComponent(item.slug) + '">Audit →</a>' +
          '</div>' +
        '</div>' +
      '</article>';
    }

    async function loadResults() {
      const q = document.getElementById('q').value.trim();
      const sort = document.getElementById('sort').value;
      const params = new URLSearchParams({ limit: '48', sort });
      if (q) params.set('q', q);
      if (activeKind) params.set('kind', activeKind);
      const res = await fetch('/api/v1/search?' + params.toString());
      const data = await res.json();
      document.getElementById('resultMeta').textContent = 'Showing ' + data.items.length + ' of ' + data.total + ' audited extensions';
      document.getElementById('grid').innerHTML = data.items.map(renderCard).join('') || '<p style="color:var(--muted)">No matching extensions found.</p>';
    }

    async function toggleStack(slug, btn) {
      if (stack.has(slug)) stack.delete(slug);
      else stack.add(slug);
      if (btn) {
        btn.classList.toggle('added', stack.has(slug));
        btn.textContent = stack.has(slug) ? '✓ In Stack' : '+ Stack';
      }
      await refreshStackDock();
    }

    async function clearStack() {
      stack.clear();
      await refreshStackDock();
      await loadResults();
    }

    async function refreshStackDock() {
      const dock = document.getElementById('stackDock');
      if (stack.size === 0) { dock.classList.remove('open'); return; }
      dock.classList.add('open');
      const res = await fetch('/api/v1/check-stack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slugs: Array.from(stack) })
      });
      const r = await res.json();
      document.getElementById('stackSummary').textContent =
        stack.size + ' selected · ' + r.totalStartupTokens.toLocaleString() + ' startup tokens/turn · ~$' +
        r.estCostPer1kTurnsSonnetUsd + '/1k Sonnet turns · Grade ' + r.stackGrade;
      document.getElementById('stackAdvice').textContent = (r.recommendations || [])[0] || '';
    }

    document.getElementById('q').addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadResults, 180);
    });
    document.getElementById('sort').addEventListener('change', loadResults);
    document.querySelectorAll('#kindChips .chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#kindChips .chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeKind = btn.getAttribute('data-kind') || '';
        loadResults();
      });
    });
  </script>
</body>
</html>`;
}

function renderCardHtml(item: ExtensionRecord): string {
  return `<article class="card">
    <div class="card-top">
      <div><span class="kind-tag kind-${esc(item.kind)}">${esc(item.kind)}</span> <span class="card-provider">${esc(item.provider)}</span></div>
      <span class="grade ${gradeBadgeClass(item.grade)}">${esc(item.grade)} · ${item.overallScore}</span>
    </div>
    <a href="/item/${encodeURIComponent(item.slug)}" class="card-title">${esc(item.name)}</a>
    <p class="card-desc">${esc(item.description)}</p>
    <div class="metrics">
      <div><div class="m-label">Startup Tax</div><div class="m-val">${item.startupTokens.toLocaleString('en-US')} tok</div></div>
      <div><div class="m-label">On-Load</div><div class="m-val">${item.activationTokens.toLocaleString('en-US')} tok</div></div>
      <div><div class="m-label">Security</div><div class="m-val">${item.securityScore}/100</div></div>
    </div>
    <div class="card-foot">
      <span class="card-provider">${esc(item.measurementMethod)}</span>
      <div style="display:flex;gap:6px">
        <button class="btn-sm" onclick="toggleStack('${esc(item.slug)}', this)">+ Stack</button>
        <a class="btn-sm" href="/item/${encodeURIComponent(item.slug)}">Audit →</a>
      </div>
    </div>
  </article>`;
}

export function renderDetailHtml(item: ExtensionRecord): string {
  const costs = estimateCostPer1kTurns(item.startupTokens);
  const badgeMd = `[![ainfo.dev](https://ainfo.dev/badge/${item.slug}.svg)](https://ainfo.dev/item/${item.slug})`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(item.name)} Token Tax &amp; Security Audit (${item.startupTokens} tok · Grade ${item.grade}) | ainfo.dev</title>
  <meta name="description" content="${esc(item.name)} (${item.kind}) uses ${item.startupTokens} startup tokens, Security ${item.securityScore}/100, Overall Grade ${item.grade}. ${esc(item.verdict)}" />
  <link rel="canonical" href="https://ainfo.dev/item/${encodeURIComponent(item.slug)}" />
  <style>${SHARED_CSS}</style>
</head>
<body>
  <header>
    <div class="wrap nav">
      <a href="/" class="logo"><span class="logo-mark">ai</span><span>ainfo.dev</span></a>
      <div class="nav-links">
        <a href="/">← All Extensions</a>
        <a href="/api/v1/items/${encodeURIComponent(item.slug)}" target="_blank">JSON</a>
      </div>
    </div>
  </header>

  <main class="wrap">
    <div style="margin-top:26px;display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px">
      <div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
          <span class="kind-tag kind-${esc(item.kind)}">${esc(item.kind)}</span>
          <span class="card-provider">${esc(item.provider)} · ${esc(item.transport)} · ${esc(item.measurementMethod)}</span>
        </div>
        <h1>${esc(item.name)}</h1>
        <p style="color:var(--muted);margin-top:8px;max-width:740px">${esc(item.description)}</p>
      </div>
      <div style="text-align:right">
        <div class="grade ${gradeBadgeClass(item.grade)}" style="font-size:22px;padding:8px 16px;display:inline-block">Grade ${esc(item.grade)} · ${item.overallScore}/100</div>
        <div style="margin-top:8px"><img src="/badge/${encodeURIComponent(item.slug)}.svg" alt="ainfo.dev badge" /></div>
      </div>
    </div>

    <div class="detail-grid">
      <div style="display:flex;flex-direction:column;gap:16px">
        <section class="panel">
          <h2 style="font-size:16px;margin-bottom:10px">Verdict &amp; Token Footprint</h2>
          <p style="color:var(--emerald);font-weight:600;margin-bottom:14px">${esc(item.verdict)}</p>
          <div class="stats-grid" style="margin:0">
            <div class="stat-card">
              <div class="stat-label">Startup Context Tax</div>
              <div class="stat-val">${item.startupTokens.toLocaleString('en-US')}</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">On-Load Tokens</div>
              <div class="stat-val">${item.activationTokens.toLocaleString('en-US')}</div>
            </div>
            <div class="stat-card">
              <div class="stat-label">Est. Cost / 1k Turns</div>
              <div class="stat-val" style="font-size:18px">$${costs.sonnetUsd} / $${costs.opusUsd}</div>
              <div style="font-size:11px;color:var(--dim)">Sonnet / Opus input</div>
            </div>
          </div>
        </section>

        ${
          item.tools.length > 0
            ? `<section class="panel">
          <h2 style="font-size:16px;margin-bottom:10px">Live-Probed Tools (${item.tools.length})</h2>
          <table>
            <thead><tr><th>Tool Name</th><th>Tokens</th><th>Notes</th></tr></thead>
            <tbody>
              ${item.tools
                .map(
                  (t) => `<tr>
                <td style="font-family:var(--mono);font-weight:700">${esc(t.name)}</td>
                <td style="font-family:var(--mono)">${t.tokens}</td>
                <td style="color:var(--muted)">${t.isCollisionProne ? '<span style="color:var(--amber);font-weight:700">⚠ Generic name collision risk</span> · ' : ''}${esc(t.description)}</td>
              </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </section>`
            : ''
        }

        <section class="panel">
          <h2 style="font-size:16px;margin-bottom:10px">Security &amp; Supply-Chain Findings</h2>
          ${
            item.findings.length > 0
              ? `<ul style="list-style:none;display:flex;flex-direction:column;gap:8px">${item.findings
                  .map(
                    (f) => `<li style="padding:10px 12px;border-radius:10px;background:var(--bg);border:1px solid var(--border);font-size:13px">
                  <strong style="font-family:var(--mono);text-transform:uppercase;color:${
                    f.severity === 'critical' || f.severity === 'high'
                      ? 'var(--red)'
                      : f.severity === 'medium'
                        ? 'var(--amber)'
                        : 'var(--emerald)'
                  }">[${esc(f.severity)}] ${esc(f.code)}</strong><br/>
                  <span style="color:var(--muted)">${esc(f.message)}</span>
                </li>`,
                  )
                  .join('')}</ul>`
              : '<p style="color:var(--emerald);font-size:13px">No risk patterns detected in static scan.</p>'
          }
        </section>
      </div>

      <aside style="display:flex;flex-direction:column;gap:16px">
        <section class="panel">
          <h2 style="font-size:15px;margin-bottom:12px">Score Breakdown</h2>
          ${[
            { label: 'Context Efficiency (40%)', val: item.efficiencyScore },
            { label: 'Security & Trust (35%)', val: item.securityScore },
            { label: 'Agent Ergonomics (25%)', val: item.ergonomicsScore },
          ]
            .map(
              (s) => `<div style="margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;font-size:13px"><span>${s.label}</span><strong style="font-family:var(--mono)">${s.val}/100</strong></div>
            <div class="bar-track"><div class="bar-fill" style="width:${s.val}%"></div></div>
          </div>`,
            )
            .join('')}
        </section>

        <section class="panel">
          <h2 style="font-size:15px;margin-bottom:10px">Install / Endpoint</h2>
          <div class="code-box">${esc(item.installCommand)}</div>
          <div style="margin-top:12px;font-size:12px"><a href="${esc(item.sourceUrl)}" target="_blank" style="color:var(--blue)">View Source / Registry →</a></div>
        </section>

        <section class="panel">
          <h2 style="font-size:15px;margin-bottom:10px">Embed README Badge</h2>
          <div class="code-box">${esc(badgeMd)}</div>
        </section>
      </aside>
    </div>
  </main>
</body>
</html>`;
}
