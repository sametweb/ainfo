import {
  GITHUB_REPO_URL,
  HEURISTIC_DISCLAIMER,
  NON_AFFILIATION_NOTICE,
  OFFICIAL_SKILL_REPOS,
  RATE_LIMITS,
  RECOGNIZED_REVERSE_DNS_PREFIXES,
  SECURITY_RULES_DOC,
} from '../constants.js';
import {
  computeImprovementChecklist,
  shouldShowRelatedLeaner,
} from '../recommendations.js';
import { estimateCostPer1kTurns } from '../tokenizer.js';
import type {
  CatalogManifest,
  DataSource,
  ExtensionRecord,
  Grade,
  RelatedEntry,
  SecurityFinding,
} from '../types.js';

export interface SiteContext {
  dataSource: DataSource;
  snapshotVersion: string | null;
  generatedAt: string | null;
  totalItems: number;
  mcpStartupTokens: number;
  waitlistEnabled: boolean;
  contactEmail: string;
  postalAddress: string;
  githubRepoUrl: string;
}

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url: string): string {
  const s = String(url || '').trim();
  if (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('mailto:') ||
    (s.startsWith('/') && !s.startsWith('//')) ||
    s.startsWith('#')
  ) {
    return escHtml(s);
  }
  return '#';
}

function isEstimated(item: ExtensionRecord): boolean {
  return Boolean(item.estimated || item.measurementMethod === 'registry-metadata');
}

function isUnderReview(item: ExtensionRecord): boolean {
  return Boolean(item.reviewStatus && item.reviewStatus.status === 'under-review');
}

function gradeBadgeClass(g: Grade, underReview = false): string {
  if (underReview) return 'g-rev';
  if (g === 'A+' || g === 'A') return 'g-a';
  if (g === 'B') return 'g-b';
  if (g === 'C') return 'g-c';
  if (g === 'D') return 'g-d';
  return 'g-f';
}

function snapshotLabel(ctx: SiteContext): string {
  const datePart = (ctx.generatedAt || ctx.snapshotVersion || '').slice(0, 10);
  if (ctx.dataSource === 'gcs') {
    return datePart ? `GCS snapshot ${datePart}` : 'GCS snapshot';
  }
  if (ctx.dataSource === 'local-fallback') {
    return datePart ? `Local snapshot fallback ${datePart}` : 'Local snapshot fallback';
  }
  return 'Snapshot unavailable';
}

function toStringArray(input: unknown): string[] {
  if (Array.isArray(input)) return input.map((v) => String(v));
  if (input instanceof Set) return Array.from(input, (v) => String(v));
  if (input && typeof input === 'object') return Object.keys(input as Record<string, unknown>);
  return [];
}

const SHARED_CSS = `
:root {
  --bg: #FFFFFF;
  --surface: #F8FAFC;
  --surface-2: #F1F5F9;
  --border: #E2E8F0;
  --border-strong: #CBD5E1;
  --text: #0F172A;
  --muted: #475569;
  --dim: #58677E;
  --accent: #2563EB;
  --accent-ink: #FFFFFF;
  --accent-soft: rgba(37, 99, 235, 0.08);
  --ok: #047857;
  --ok-soft: #ECFDF5;
  --warn: #92400E;
  --warn-soft: #FFFBEB;
  --d-tone: #9A3412;
  --d-soft: #FFF7ED;
  --info: #1D4ED8;
  --info-soft: #EFF6FF;
  --bad: #B91C1C;
  --bad-soft: #FEF2F2;
  --overlay: rgba(15, 23, 42, 0.32);
  --sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0F172A;
    --surface: #1E293B;
    --surface-2: #273449;
    --border: #334155;
    --border-strong: #475569;
    --text: #F8FAFC;
    --muted: #CBD5E1;
    --dim: #94A3B8;
    --accent: #60A5FA;
    --accent-ink: #0F172A;
    --accent-soft: rgba(96, 165, 250, 0.14);
    --ok: #34D399;
    --ok-soft: #132A2E;
    --warn: #FBBF24;
    --warn-soft: #2E2718;
    --d-tone: #FB923C;
    --d-soft: #2F211B;
    --info: #7DD3FC;
    --info-soft: #1A2C42;
    --bad: #FCA5A5;
    --bad-soft: #311D25;
    --overlay: rgba(2, 6, 23, 0.56);
  }
}
:root[data-theme="dark"] {
  --bg: #0F172A;
  --surface: #1E293B;
  --surface-2: #273449;
  --border: #334155;
  --border-strong: #475569;
  --text: #F8FAFC;
  --muted: #CBD5E1;
  --dim: #94A3B8;
  --accent: #60A5FA;
  --accent-ink: #0F172A;
  --accent-soft: rgba(96, 165, 250, 0.14);
  --ok: #34D399;
  --ok-soft: #132A2E;
  --warn: #FBBF24;
  --warn-soft: #2E2718;
  --d-tone: #FB923C;
  --d-soft: #2F211B;
  --info: #7DD3FC;
  --info-soft: #1A2C42;
  --bad: #FCA5A5;
  --bad-soft: #311D25;
  --overlay: rgba(2, 6, 23, 0.56);
}

* { box-sizing: border-box; margin: 0; padding: 0; }
html { scroll-behavior: smooth; }
body {
  background: var(--bg); color: var(--text);
  font-family: var(--sans); font-size: 16px; line-height: 24px;
  min-height: 100vh; display: flex; flex-direction: column;
  -webkit-font-smoothing: antialiased;
}
a { color: inherit; text-decoration: none; }
button, input, select { font-family: inherit; font-size: inherit; color: inherit; }
h1, h2, h3 { text-wrap: balance; }
p { text-wrap: pretty; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.skip-link {
  position: absolute; left: -9999px; top: 8px;
  background: var(--surface); color: var(--text);
  padding: 8px 16px; border: 1px solid var(--border-strong); border-radius: 8px;
  z-index: 100; font-size: 14px; line-height: 20px;
}
.skip-link:focus { left: 16px; }
.wrap { max-width: 880px; margin: 0 auto; padding: 0 24px; width: 100%; }
.wrap-wide { max-width: 1080px; margin: 0 auto; padding: 0 24px; width: 100%; }
.prose-wrap { max-width: 72ch; margin: 0 auto; padding: 32px 24px 64px; width: 100%; }
.mono { font-family: var(--mono); }

header { border-bottom: 1px solid var(--border); background: var(--bg); position: sticky; top: 0; z-index: 20; }
.nav { display: flex; align-items: center; justify-content: space-between; height: 64px; gap: 16px; }
.logo { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 16px; line-height: 24px; letter-spacing: -0.02em; color: var(--text); }
.logo-mark {
  width: 24px; height: 24px; border-radius: 4px;
  background: var(--accent); color: var(--accent-ink);
  display: grid; place-items: center;
  font-family: var(--mono); font-size: 12px; line-height: 16px; font-weight: 700;
}
.nav-right { display: flex; align-items: center; gap: 20px; font-size: 14px; line-height: 20px; color: var(--muted); }
.nav-right a:hover { color: var(--text); }
.nav-right a[aria-current="page"] { color: var(--accent); font-weight: 600; }
.theme-btn, .nav-mcp {
  background: var(--surface); border: 1px solid var(--border); color: var(--text);
  font-size: 12px; line-height: 16px; font-weight: 600;
  padding: 8px 12px; border-radius: 8px; cursor: pointer; white-space: nowrap;
}
.nav-mcp { font-family: var(--mono); }
.theme-btn:hover, .nav-mcp:hover { border-color: var(--border-strong); }

main { flex: 1; }

/* Home Search-First Hero */
.hero { text-align: center; padding: 64px 0 40px; }
.hero h1 {
  font-size: clamp(28px, 4vw, 40px); line-height: 1.12; font-weight: 700;
  letter-spacing: -0.03em; max-width: 640px; margin: 0 auto;
}
.hero .lead { font-size: 16px; line-height: 24px; color: var(--muted); max-width: 560px; margin: 16px auto 0; }
.search-shell { position: relative; max-width: 640px; margin: 32px auto 0; }
.search-input {
  width: 100%; height: 52px;
  background: var(--bg); border: 1px solid var(--border-strong);
  border-radius: 12px; padding: 12px 16px 12px 44px;
  font-size: 16px; line-height: 24px; color: var(--text);
}
.search-input::placeholder { color: var(--dim); }
.search-input:focus { border-color: var(--accent); outline: none; }
.search-icon { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); color: var(--dim); pointer-events: none; }
.hero-sub {
  display: flex; justify-content: center; align-items: center; gap: 16px; flex-wrap: wrap;
  margin-top: 16px; font-size: 14px; line-height: 20px; color: var(--dim);
}
.link-btn {
  background: transparent; border: none; color: var(--accent); font-size: 14px; line-height: 20px;
  font-weight: 600; cursor: pointer; text-decoration: underline; text-underline-offset: 4px;
}
.link-plain { color: var(--muted); text-decoration: underline; text-underline-offset: 4px; }
.link-plain:hover { color: var(--text); }

/* Collapsible Quick Guide */
.guide { margin-top: 12px; }
.guide summary {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 13px; line-height: 20px; font-weight: 500;
  color: var(--muted); cursor: pointer; list-style: none;
  padding: 4px 0;
}
.guide summary::-webkit-details-marker { display: none; }
.guide summary:hover { color: var(--text); }
.guide summary::before { content: "+"; font-family: var(--mono); font-weight: 700; color: var(--accent); width: 12px; }
.guide[open] summary::before { content: "-"; }
.guide-panel {
  margin-top: 12px; padding: 20px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
}
.guide-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px 24px; }
.guide-item h3 { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.guide-item p { font-size: 13px; line-height: 20px; color: var(--muted); margin-top: 4px; }
.guide-foot { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 13px; line-height: 20px; color: var(--dim); }
.guide-foot a { color: var(--accent); text-decoration: underline; text-underline-offset: 4px; }

/* Calm Bottom Metric Explainer */
.explainer {
  margin-top: 48px; padding-top: 32px;
  border-top: 1px solid var(--border);
}
.explainer-head { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; flex-wrap: wrap; }
.explainer-head h2 { font-size: 18px; line-height: 24px; font-weight: 600; letter-spacing: -0.015em; color: var(--text); }
.explainer-head a { font-size: 14px; line-height: 20px; color: var(--accent); text-decoration: underline; text-underline-offset: 4px; }
.explainer-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 20px; }
.explainer-col h3 { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.explainer-col p { font-size: 14px; line-height: 20px; color: var(--muted); margin-top: 8px; }
.d-help { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; }

/* Quiet Filter Bar */
.filter-row {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 16px 0; border-bottom: 1px solid var(--border);
}
.tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.tab {
  background: transparent; border: none; color: var(--muted);
  font-size: 14px; line-height: 20px; font-weight: 500;
  padding: 8px 12px; border-radius: 8px; cursor: pointer;
}
.tab:hover { color: var(--text); background: var(--surface); }
.tab.active { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
.sort-select {
  background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
  padding: 8px 12px; font-size: 14px; line-height: 20px; color: var(--muted);
}

.list-meta {
  font-size: 12px; line-height: 16px; color: var(--dim);
  padding: 16px 0 8px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;
}

/* Spacious Scannable List Rows */
.row-list { list-style: none; transition: opacity 150ms var(--ease); }
.row {
  display: flex; align-items: center; justify-content: space-between; gap: 24px;
  padding: 20px 8px; border-bottom: 1px solid var(--border);
}
.row:hover { background: var(--surface); }
.row-main { min-width: 0; flex: 1; }
.row-title-link {
  display: inline-block; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--text);
}
.row-title-link:hover { color: var(--accent); }
.row-desc { font-size: 14px; line-height: 20px; color: var(--muted); margin-top: 4px; max-width: 520px; }
.row-meta {
  font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim);
  margin-top: 4px; display: flex; gap: 12px; flex-wrap: wrap;
}
.row-right { display: flex; align-items: center; gap: 20px; flex-shrink: 0; }
.tok {
  font-family: var(--mono); font-size: 14px; line-height: 20px; font-weight: 600;
  font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; min-width: 108px;
}
.tok.est { color: var(--warn); }
.tok-note { display: block; font-family: var(--sans); font-size: 12px; line-height: 16px; font-weight: 400; color: var(--dim); }
.tok-note.review { color: var(--info); }
.grade {
  font-family: var(--mono); font-size: 12px; line-height: 16px; font-weight: 700;
  padding: 4px 8px; border-radius: 4px; min-width: 36px; text-align: center;
}
.g-a { background: var(--ok-soft); color: var(--ok); }
.g-b { background: var(--info-soft); color: var(--info); }
.g-c { background: var(--warn-soft); color: var(--warn); }
.g-d { background: var(--d-soft); color: var(--d-tone); }
.g-f { background: var(--bad-soft); color: var(--bad); }
.g-rev { background: var(--info-soft); color: var(--info); }

.btn-add {
  background: transparent; border: 1px solid var(--border); color: var(--muted);
  font-size: 12px; line-height: 16px; font-weight: 600;
  padding: 8px 12px; border-radius: 8px; cursor: pointer; white-space: nowrap;
}
.btn-add:hover { border-color: var(--border-strong); color: var(--text); }
.btn-add.added { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
.empty-row { padding: 48px 0; text-align: center; color: var(--muted); }
.empty-row .btn-add { margin-top: 12px; }

/* Bottom Waitlist */
.waitlist { margin: 64px 0; padding: 32px; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; }
.waitlist h2 { font-size: 20px; line-height: 28px; font-weight: 600; }
.waitlist-lead { font-size: 14px; line-height: 20px; color: var(--muted); margin-top: 8px; max-width: 560px; }
.wl-grid { display: grid; grid-template-columns: 1.4fr 1fr auto; gap: 12px; margin-top: 20px; align-items: end; }
.field label { display: block; font-size: 12px; line-height: 16px; color: var(--muted); margin-bottom: 4px; }
.field input, .field select {
  width: 100%; height: 40px; background: var(--bg); border: 1px solid var(--border-strong);
  border-radius: 8px; padding: 8px 12px; font-size: 14px; line-height: 20px; color: var(--text);
}
.btn-primary {
  height: 40px; background: var(--accent); color: var(--accent-ink);
  border: none; border-radius: 8px; padding: 8px 16px;
  font-size: 14px; line-height: 20px; font-weight: 600; cursor: pointer; white-space: nowrap;
  display: inline-flex; align-items: center; justify-content: center;
}
.btn-primary:hover { opacity: 0.92; }
.btn-primary:disabled { opacity: 0.6; cursor: wait; }
.consent { display: flex; align-items: flex-start; gap: 8px; margin-top: 16px; font-size: 14px; line-height: 20px; color: var(--muted); cursor: pointer; }
.consent input { margin-top: 4px; accent-color: var(--accent); width: 16px; height: 16px; flex-shrink: 0; }
.notice { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 8px; }
.notice a { color: var(--muted); text-decoration: underline; text-underline-offset: 2px; }
.notice-links { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 12px; }
.wl-msg { margin-top: 12px; font-size: 14px; line-height: 20px; color: var(--ok); }
.wl-msg.err { color: var(--bad); }
.hp-field { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }

/* Slide-over Quick Preview Drawer */
.drawer-backdrop { position: fixed; inset: 0; background: var(--overlay); z-index: 50; display: none; justify-content: flex-end; }
.drawer-backdrop.open { display: flex; }
.drawer {
  width: min(480px, 100%); height: 100%; background: var(--bg);
  border-left: 1px solid var(--border); padding: 24px;
  overflow-y: auto; display: flex; flex-direction: column; gap: 24px;
}
.drawer-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.drawer h2 { font-size: 24px; line-height: 32px; font-weight: 700; letter-spacing: -0.02em; }
.d-meta { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim); margin-bottom: 4px; }
.d-desc { color: var(--muted); font-size: 14px; line-height: 20px; }
.btn-close {
  background: var(--surface); border: 1px solid var(--border); color: var(--muted);
  border-radius: 8px; padding: 8px 12px; font-size: 12px; line-height: 16px; font-weight: 600; cursor: pointer;
}
.d-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 16px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.d-lbl { font-size: 12px; line-height: 16px; color: var(--dim); }
.d-val { font-family: var(--mono); font-size: 16px; line-height: 24px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; }
.d-bars { display: flex; flex-direction: column; gap: 12px; font-size: 14px; line-height: 20px; }
.d-box { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; font-size: 14px; line-height: 20px; color: var(--muted); }
.d-box-info { background: var(--info-soft); border: 1px solid var(--border-strong); border-radius: 8px; padding: 16px; font-size: 14px; line-height: 20px; color: var(--info); }
.d-lic { font-size: 14px; line-height: 20px; color: var(--muted); }
.d-badge-lbl { margin-bottom: 8px; }
.d-badge-btn { margin-top: 8px; }
.d-dispute { font-size: 14px; line-height: 20px; }
.code-box { font-family: var(--mono); font-size: 12px; line-height: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px; word-break: break-all; color: var(--text); }
progress { width: 100%; height: 8px; appearance: none; border: none; border-radius: 4px; background: var(--surface-2); overflow: hidden; margin-top: 4px; }
progress::-webkit-progress-bar { background: var(--surface-2); border-radius: 4px; }
progress::-webkit-progress-value { background: var(--accent); border-radius: 4px; }
progress::-moz-progress-bar { background: var(--accent); border-radius: 4px; }
.drawer-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }

/* Stack Dock */
.dock {
  position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 40;
  width: min(680px, calc(100% - 32px));
  background: var(--bg); border: 1px solid var(--border-strong);
  border-radius: 12px; padding: 12px 16px;
  display: none; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
}
.dock.open { display: flex; }
.dock-sum { font-family: var(--mono); font-size: 14px; line-height: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dock-sub { font-size: 12px; line-height: 16px; color: var(--dim); }

/* Detail Page */
.detail-head {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; flex-wrap: wrap;
  padding: 24px 0 32px; border-bottom: 1px solid var(--border);
}
.meta-row { display: flex; flex-wrap: wrap; gap: 12px; font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim); }
.tag-est { color: var(--warn); }
.tag-rev { color: var(--info); }
.detail-head h1 { font-size: clamp(28px, 3.6vw, 36px); line-height: 1.12; font-weight: 700; letter-spacing: -0.025em; margin-top: 8px; }
.desc { font-size: 16px; line-height: 24px; color: var(--muted); max-width: 640px; margin-top: 8px; }
.grade-block { text-align: right; flex-shrink: 0; }
.grade-pill { font-family: var(--mono); font-size: 20px; line-height: 28px; font-weight: 700; padding: 8px 16px; border-radius: 8px; display: inline-block; }
.badge-preview { margin-top: 12px; }
.layout { display: grid; grid-template-columns: 1.85fr 1fr; gap: 48px; padding: 32px 0 64px; }
.layout section + section { margin-top: 40px; }
.layout h2 { font-size: 16px; line-height: 24px; font-weight: 600; margin-bottom: 16px; }
.verdict { font-size: 16px; line-height: 24px; color: var(--text); margin-bottom: 20px; max-width: 68ch; }
.metrics-row {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px;
  padding: 20px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);
}
.m-label { font-size: 12px; line-height: 16px; color: var(--dim); }
.m-val { font-family: var(--mono); font-size: 20px; line-height: 28px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; }
.m-sub { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; }
.caption { font-size: 12px; line-height: 16px; color: var(--dim); margin-bottom: 12px; }
.table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 16px 0 24px; }
table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 20px; }
th, td { text-align: left; padding: 12px 16px 12px 0; border-bottom: 1px solid var(--border); vertical-align: top; }
th { font-size: 12px; line-height: 16px; font-weight: 500; color: var(--dim); white-space: nowrap; }
td { color: var(--muted); }
td.mono { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--text); white-space: nowrap; font-variant-numeric: tabular-nums; }
.warn-text { color: var(--warn); font-size: 12px; line-height: 16px; }
.note-box {
  background: var(--surface); border: 1px solid var(--border); border-radius: 8px;
  padding: 16px; font-size: 14px; line-height: 20px; color: var(--muted);
  margin: 0 0 16px; max-width: 72ch;
}
.note-review {
  background: var(--info-soft); border: 1px solid var(--border-strong); border-radius: 8px;
  padding: 16px; font-size: 14px; line-height: 20px; color: var(--info);
  margin-bottom: 16px; max-width: 72ch;
}
.note-review a { text-decoration: underline; text-underline-offset: 2px; }
.findings { list-style: none; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; background: var(--surface); }
.finding { padding: 16px; border-bottom: 1px solid var(--border); display: grid; grid-template-columns: 80px 1fr; gap: 16px; align-items: baseline; }
.finding:last-child { border-bottom: none; }
.sev { font-family: var(--mono); font-size: 12px; line-height: 16px; font-weight: 600; }
.sev-info { color: var(--ok); }
.sev-medium { color: var(--warn); }
.sev-high { color: var(--d-tone); }
.sev-critical { color: var(--bad); }
.sev-review { color: var(--info); }
.finding-code { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--text); font-weight: 600; }
.finding-msg { color: var(--muted); font-size: 14px; line-height: 20px; margin-top: 4px; }
.finding.muted { opacity: 0.78; }
.dispute-link { display: inline-block; margin-top: 16px; font-size: 14px; line-height: 20px; color: var(--muted); text-decoration: underline; text-underline-offset: 4px; }
.dispute-link:hover { color: var(--text); }

aside section { padding-bottom: 24px; border-bottom: 1px solid var(--border); }
aside section + section { margin-top: 24px; }
aside section:last-child { border-bottom: none; }
.bar-row { margin-bottom: 16px; }
.bar-row:last-child { margin-bottom: 0; }
.bar-label { display: flex; justify-content: space-between; font-size: 14px; line-height: 20px; color: var(--muted); margin-bottom: 8px; }
.bar-label strong { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--text); font-weight: 600; }
.aside-link { display: inline-block; margin-top: 8px; font-size: 12px; line-height: 16px; color: var(--dim); text-decoration: underline; text-underline-offset: 2px; }
.aside-waitlist { font-size: 14px; line-height: 20px; color: var(--dim); }
.aside-waitlist a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.kv { display: flex; flex-direction: column; gap: 12px; font-size: 14px; line-height: 20px; margin-top: 20px; }
.kv-row { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
.kv-k { color: var(--dim); flex-shrink: 0; }
.kv-v { color: var(--muted); text-align: right; }
.kv-v a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.code-panel { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px; }
.code-panel .code-box { background: transparent; border: none; padding: 0; }
.code-actions { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12px; line-height: 16px; color: var(--dim); }
.btn-copy {
  background: var(--bg); border: 1px solid var(--border-strong); color: var(--text);
  font-size: 12px; line-height: 16px; font-weight: 600;
  padding: 8px 12px; border-radius: 4px; cursor: pointer;
}
.btn-copy:hover { border-color: var(--accent); color: var(--accent); }

/* Prose Legal / Methodology Pages */
.sub-label { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim); margin-bottom: 12px; }
.prose-wrap h1 { font-size: clamp(28px, 3.6vw, 36px); line-height: 1.12; font-weight: 700; letter-spacing: -0.025em; color: var(--text); }
.prose-wrap .lead { font-size: 16px; line-height: 24px; color: var(--muted); margin-top: 12px; }
.prose-wrap h2 { font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.015em; margin: 40px 0 12px; padding-top: 24px; border-top: 1px solid var(--border); color: var(--text); }
.prose-wrap p { font-size: 16px; line-height: 24px; color: var(--muted); margin-bottom: 12px; }
.prose-wrap p strong { color: var(--text); font-weight: 600; }
.prose-wrap a { color: var(--accent); text-decoration: underline; text-underline-offset: 4px; }
.prose-wrap code { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--text); background: var(--surface); border: 1px solid var(--border); padding: 0 4px; border-radius: 4px; }
.prose-wrap .note-box { margin: 24px 0; }
.sla-row {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px;
  padding: 20px 0; margin: 24px 0 32px;
  border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);
}
.sla-num { font-family: var(--mono); font-size: 20px; line-height: 28px; font-weight: 600; color: var(--text); }
.sla-lbl { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; }
.action-list { list-style: none; margin-top: 16px; }
.action-item { padding: 20px 0; border-bottom: 1px solid var(--border); }
.action-item h3 { font-size: 16px; line-height: 24px; font-weight: 600; color: var(--text); margin-bottom: 8px; }
.action-item p { font-size: 14px; line-height: 20px; margin-bottom: 12px; }
.btn-outline {
  display: inline-flex; align-items: center; background: var(--surface); border: 1px solid var(--border-strong);
  color: var(--text); font-size: 14px; line-height: 20px; font-weight: 500;
  padding: 8px 16px; border-radius: 8px; text-decoration: none;
}
.prose-wrap .btn-outline { color: var(--text); text-decoration: none; }
.btn-outline:hover { border-color: var(--accent); color: var(--accent); text-decoration: none; }
.repo-list { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 16px; }
.repo-list li { font-family: var(--mono); font-size: 12px; line-height: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 4px; padding: 4px 8px; color: var(--text); }

/* Status & Waitlist Cards */
.status-main { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px 24px 64px; }
.status-card {
  width: 100%; max-width: 520px;
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 16px; padding: 32px;
}
.code-tag { font-family: var(--mono); font-size: 12px; line-height: 16px; font-weight: 600; color: var(--dim); margin-bottom: 12px; }
.code-tag.ok { color: var(--ok); }
.code-tag.warn { color: var(--warn); }
.status-card h1 { font-size: 24px; line-height: 32px; font-weight: 700; letter-spacing: -0.02em; }
.status-card p { font-size: 14px; line-height: 20px; color: var(--muted); margin-top: 12px; }
.status-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 24px; }
.btn-secondary { background: var(--bg); border: 1px solid var(--border-strong); color: var(--text); font-size: 14px; line-height: 20px; font-weight: 500; padding: 8px 16px; border-radius: 8px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; }
.btn-secondary:hover { border-color: var(--accent); color: var(--accent); }
.btn-secondary:disabled { opacity: 0.48; cursor: not-allowed; }
.btn-ghost {
  min-height: 36px; background: transparent; border: 1px solid var(--border); color: var(--muted);
  font-size: 13px; line-height: 20px; font-weight: 500; padding: 8px 12px; border-radius: 8px; cursor: pointer; white-space: nowrap;
}
.btn-ghost:hover { border-color: var(--border-strong); color: var(--text); }
.hidden { display: none !important; }

/* Stack Auditor (/audit) */
.audit-main { flex: 1; padding: 40px 0 64px; }
.page-head { max-width: 680px; }
.page-head h1 {
  font-size: clamp(28px, 4vw, 36px); line-height: 1.15; font-weight: 700; letter-spacing: -0.025em; color: var(--text);
}
.page-head .lead { font-size: 16px; line-height: 24px; color: var(--muted); margin-top: 12px; max-width: 68ch; }
.formats-line { font-size: 13px; line-height: 20px; color: var(--dim); margin-top: 8px; max-width: 72ch; }
.panel {
  margin-top: 28px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px;
}
.privacy-note {
  background: var(--bg); border: 1px solid var(--border); border-radius: 4px; padding: 12px 16px;
  font-size: 13px; line-height: 20px; color: var(--muted);
}
.privacy-note strong { color: var(--text); font-weight: 600; }
.input-label-row {
  display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap;
  margin-top: 16px; margin-bottom: 8px;
}
.input-label { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.input-hint { font-size: 12px; line-height: 16px; color: var(--dim); }
.config-textarea {
  width: 100%; min-height: 200px; resize: vertical;
  background: var(--bg); border: 1px solid var(--border-strong); border-radius: 4px; padding: 12px 16px;
  font-family: var(--mono); font-size: 13px; line-height: 20px; color: var(--text);
}
.config-textarea::placeholder { color: var(--dim); }
.config-textarea:focus { border-color: var(--accent); outline: none; }
.input-actions {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 12px;
}
.action-group { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.file-label { position: relative; overflow: hidden; }
.file-label input[type="file"] {
  position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%;
}
.file-label:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 8px; }
.inline-msg {
  margin-top: 12px; padding: 12px 16px; border-radius: 4px;
  font-size: 13px; line-height: 20px; border: 1px solid var(--border); background: var(--bg); color: var(--muted);
}
.inline-msg.err { background: var(--bad-soft); border-color: var(--border-strong); color: var(--bad); }
.inline-msg.warn { background: var(--warn-soft); border-color: var(--border-strong); color: var(--warn); }
.preview-card {
  margin-top: 20px; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 20px;
}
.preview-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.status-pill {
  display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px; border-radius: 4px;
  font-size: 13px; line-height: 20px; font-weight: 600;
  background: var(--ok-soft); color: var(--ok); border: 1px solid var(--border);
}
.status-pill.idle { background: var(--surface); color: var(--muted); }
.status-pill.warn { background: var(--warn-soft); color: var(--warn); }
.preview-meta { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 8px; }
.entry-check-list { list-style: none; margin-top: 16px; border-top: 1px solid var(--border); }
.entry-check-row {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
  padding: 12px 0; border-bottom: 1px solid var(--border); font-size: 14px; line-height: 20px;
}
.entry-check-left { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.entry-check-left input[type="checkbox"] {
  width: 16px; height: 16px; margin-top: 4px; accent-color: var(--accent); flex-shrink: 0; cursor: pointer;
}
.entry-name { font-weight: 600; color: var(--text); word-break: break-word; }
.entry-sub { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; word-break: break-word; }
.entry-tags { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0; }
.tag {
  font-family: var(--mono); font-size: 12px; line-height: 16px; padding: 4px 8px; border-radius: 4px;
  background: var(--surface); border: 1px solid var(--border); color: var(--muted); white-space: nowrap;
}
.tag.ok { background: var(--ok-soft); color: var(--ok); }
.tag.warn { background: var(--warn-soft); color: var(--warn); }
.tag.info { background: var(--info-soft); color: var(--info); }
.payload-details { margin-top: 16px; }
.payload-details summary {
  display: inline-flex; align-items: center; gap: 8px; font-size: 13px; line-height: 20px; font-weight: 500;
  color: var(--accent); cursor: pointer; list-style: none; padding: 4px 0;
}
.payload-details summary::-webkit-details-marker { display: none; }
.payload-details summary::before { content: "+"; font-family: var(--mono); font-weight: 700; width: 12px; }
.payload-details[open] summary::before { content: "-"; }
.payload-details .code-box {
  margin-top: 8px; border-radius: 4px; padding: 12px; overflow-x: auto; white-space: pre; word-break: normal;
}
.submit-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border);
}
.submit-note { font-size: 12px; line-height: 16px; color: var(--dim); max-width: 48ch; }
.results-section {
  margin-top: 40px; padding-top: 32px; border-top: 1px solid var(--border); transition: opacity 200ms var(--ease);
}
.results-head { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; flex-wrap: wrap; }
.results-head h2 { font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.015em; }
.results-date { font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim); }
.summary-strip {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px;
  margin-top: 20px; padding: 20px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border);
}
.m-val.est { color: var(--warn); }
.window-controls { display: flex; gap: 4px; margin-top: 8px; }
.win-btn {
  background: var(--surface); border: 1px solid var(--border); color: var(--muted);
  font-family: var(--mono); font-size: 12px; line-height: 16px; padding: 4px 8px; border-radius: 4px; cursor: pointer;
}
.win-btn[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }
.grade-sm { font-size: 12px; line-height: 16px; padding: 4px 8px; min-width: 36px; display: inline-block; text-align: center; }
.sub-section { margin-top: 32px; }
.sub-section h3 { font-size: 16px; line-height: 24px; font-weight: 600; color: var(--text); }
.sub-desc { font-size: 13px; line-height: 20px; color: var(--muted); margin-top: 4px; max-width: 72ch; }
.table-link { font-weight: 600; color: var(--text); }
.table-link:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.tok-est { color: var(--warn); }
.info-panel {
  margin-top: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 20px;
}
.fuzzy-row {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 12px 0; border-bottom: 1px solid var(--border);
}
.fuzzy-row:first-child { padding-top: 0; }
.fuzzy-row:last-child { border-bottom: none; padding-bottom: 0; }
.fuzzy-title { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.fuzzy-meta { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 32px; }
.two-col .sub-section { margin-top: 0; }
.bullet-list { list-style: none; margin-top: 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.bullet-list li { padding: 12px 16px; border-bottom: 1px solid var(--border); font-size: 14px; line-height: 20px; color: var(--muted); }
.bullet-list li:last-child { border-bottom: none; }
.bullet-list strong { color: var(--text); font-weight: 600; }
.bullet-list a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.swap-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 12px; }
.swap-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
.swap-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.swap-name { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.swap-name:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.swap-meta { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 4px; font-family: var(--mono); }
.swap-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 12px; font-size: 12px; line-height: 16px; color: var(--muted); }
.export-panel { margin-top: 32px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
.export-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.cost-note { font-size: 12px; line-height: 16px; color: var(--dim); margin-top: 12px; }

/* Item Detail Checklist & Related Lower-Token Entries */
.note-sub { font-size: 13px; line-height: 20px; color: var(--dim); margin: 0 0 16px; max-width: 72ch; }
.note-cap {
  background: var(--warn-soft); border: 1px solid var(--border-strong); border-radius: 8px;
  padding: 12px 16px; font-size: 13px; line-height: 20px; color: var(--warn); margin-bottom: 16px; max-width: 72ch;
}
.checklist-card {
  list-style: none; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden;
}
.checklist-item {
  padding: 16px; border-bottom: 1px solid var(--border); display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: start;
}
.checklist-item:last-child { border-bottom: none; }
.check-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cat-tag {
  font-family: var(--mono); font-size: 12px; line-height: 16px; padding: 4px 8px; border-radius: 4px;
  background: var(--bg); border: 1px solid var(--border); color: var(--muted);
}
.cat-tag.review { background: var(--info-soft); color: var(--info); }
.cat-tag.cap { background: var(--warn-soft); color: var(--warn); }
.check-title { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); }
.check-detail { font-size: 14px; line-height: 20px; color: var(--muted); margin-top: 8px; max-width: 64ch; }
.check-detail a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.delta-box { text-align: right; font-family: var(--mono); font-size: 12px; line-height: 16px; white-space: nowrap; flex-shrink: 0; }
.delta-axis { color: var(--ok); font-weight: 600; }
.delta-axis.neutral { color: var(--info); }
.delta-axis.cap { color: var(--warn); }
.delta-overall { color: var(--dim); margin-top: 4px; font-family: var(--sans); }
.checklist-foot { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 12px; font-size: 14px; line-height: 20px; }
.checklist-foot a { color: var(--accent); text-decoration: underline; text-underline-offset: 4px; }
.optimal-box {
  background: var(--ok-soft); border: 1px solid var(--border); border-radius: 12px; padding: 16px 20px;
  color: var(--ok); font-size: 14px; line-height: 20px;
}
.optimal-box p { color: var(--text); margin-top: 4px; }
.related-list { list-style: none; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); overflow: hidden; }
.related-row {
  display: flex; justify-content: space-between; align-items: center; gap: 20px; padding: 16px; border-bottom: 1px solid var(--border);
}
.related-row:last-child { border-bottom: none; }
.related-main { min-width: 0; flex: 1; }
.related-name { font-size: 15px; line-height: 22px; font-weight: 600; color: var(--text); }
.related-name:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.related-meta {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 4px;
  font-family: var(--mono); font-size: 12px; line-height: 16px; color: var(--dim);
}
.basis-tag {
  font-family: var(--sans); font-size: 12px; line-height: 16px; font-weight: 500;
  padding: 4px 8px; border-radius: 4px; background: var(--bg); border: 1px solid var(--border); color: var(--muted);
}
.basis-tag.tier1 { color: var(--accent); background: var(--accent-soft); }
.related-right { display: flex; align-items: center; gap: 16px; flex-shrink: 0; text-align: right; }
.rel-tok { font-family: var(--mono); font-size: 14px; line-height: 20px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
.rel-tok.est { color: var(--warn); }
.rel-delta { display: block; font-family: var(--sans); font-size: 12px; line-height: 16px; color: var(--dim); font-weight: 400; }

.toast {
  position: fixed; bottom: 16px; right: 16px; z-index: 70;
  background: var(--text); color: var(--bg);
  font-size: 12px; line-height: 16px; font-weight: 600;
  padding: 12px 16px; border-radius: 8px;
  opacity: 0; transform: translateY(8px); pointer-events: none;
  transition: opacity 200ms var(--ease), transform 200ms var(--ease);
}
.toast.show { opacity: 1; transform: translateY(0); }
body.has-dock .toast { bottom: 88px; }

footer { border-top: 1px solid var(--border); padding: 32px 0 48px; font-size: 12px; line-height: 16px; color: var(--dim); }
body.has-dock footer { padding-bottom: 104px; }
.footer-top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.footer-links { display: flex; flex-wrap: wrap; gap: 16px; }
.footer-links a:hover { color: var(--text); }
.footer-legal { margin-top: 16px; max-width: 72ch; }

@media (max-width: 820px) {
  .layout { grid-template-columns: 1fr; gap: 32px; }
  .grade-block { text-align: left; }
  .summary-strip { grid-template-columns: repeat(2, 1fr); }
  .two-col, .swap-grid { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .wrap, .wrap-wide, .prose-wrap { padding-left: 16px; padding-right: 16px; }
  .nav { height: auto; flex-wrap: wrap; padding: 12px 0; }
  .nav-right { gap: 12px; width: 100%; justify-content: space-between; flex-wrap: wrap; }
  .hero { padding: 40px 0 24px; }
  .audit-main { padding: 28px 0 48px; }
  .panel, .preview-card, .export-panel { padding: 16px; }
  .summary-strip { grid-template-columns: 1fr 1fr; gap: 16px; }
  .entry-check-row { flex-direction: column; gap: 8px; }
  .entry-tags { justify-content: flex-start; }
  .row { flex-direction: column; align-items: flex-start; gap: 12px; }
  .row-right { width: 100%; justify-content: space-between; }
  .tok { text-align: left; min-width: 0; }
  .wl-grid { grid-template-columns: 1fr; }
  .guide-grid { grid-template-columns: 1fr; }
  .explainer-grid { grid-template-columns: 1fr; gap: 20px; }
  .waitlist { padding: 24px 16px; }
  .metrics-row { grid-template-columns: 1fr 1fr; }
  .checklist-item { grid-template-columns: 1fr; gap: 8px; }
  .delta-box { text-align: left; }
  .related-row { flex-direction: column; align-items: flex-start; gap: 12px; }
  .related-right { width: 100%; justify-content: space-between; text-align: left; }
  .finding { grid-template-columns: 1fr; gap: 8px; }
  .sla-row { grid-template-columns: 1fr; gap: 16px; }
  .status-card { padding: 24px 16px; }
  .theme-btn, .nav-mcp, .btn-add, .tab, .btn-primary, .btn-close, .btn-copy, .btn-outline, .btn-secondary, .btn-ghost, .win-btn {
    min-height: 44px; display: inline-flex; align-items: center; justify-content: center;
  }
  .nav-right a { min-height: 44px; display: inline-flex; align-items: center; }
}
@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; scroll-behavior: auto !important; }
}
`;

function renderHeader(navLinksHtml: string): string {
  return `<header>
    <div class="wrap-wide nav">
      <a href="/" class="logo" aria-label="ainfo.dev home"><span class="logo-mark" aria-hidden="true">ai</span><span>ainfo.dev</span></a>
      <nav class="nav-right" aria-label="Primary">
        ${navLinksHtml}
        <button type="button" class="theme-btn" id="themeToggle" aria-pressed="false">Dark mode</button>
      </nav>
    </div>
  </header>`;
}

function renderFooter(ctx: SiteContext): string {
  const legalSuffix = NON_AFFILIATION_NOTICE.includes('Grades are point-in-time')
    ? ''
    : ' Grades are point-in-time automated static heuristics, not security audits or endorsements.';
  return `<footer>
    <div class="wrap-wide">
      <div class="footer-top">
        <span><strong>ainfo.dev</strong> ${escHtml(snapshotLabel(ctx))}</span>
        <nav class="footer-links" aria-label="Footer">
          <a href="/methodology">Methodology</a>
          <a href="/dispute">Dispute / Opt-Out</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms &amp; Disclaimers</a>
          <a href="/api/v1/stats">REST API</a>
          <a href="/llms.txt">llms.txt</a>
          <a href="/sitemap.xml">Sitemap</a>
        </nav>
      </div>
      <p class="footer-legal">${escHtml(NON_AFFILIATION_NOTICE)}${escHtml(legalSuffix)}</p>
    </div>
  </footer>`;
}

function renderDocument(params: {
  title: string;
  description: string;
  canonical?: string;
  noindex?: boolean;
  navLinksHtml: string;
  mainHtml: string;
  extraAfterMainHtml?: string;
  extraScriptsHtml?: string;
  ctx: SiteContext;
}): string {
  const canonicalTag = params.canonical
    ? `\n  <link rel="canonical" href="${escHtml(params.canonical)}" />`
    : '';
  const robotsTag = params.noindex
    ? `\n  <meta name="robots" content="noindex, nofollow" />`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(params.title)}</title>
  <meta name="description" content="${escHtml(params.description)}" />${canonicalTag}${robotsTag}
  <script src="/theme-init.js"></script>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to main content</a>
  ${renderHeader(params.navLinksHtml)}
  ${params.mainHtml}
  ${params.extraAfterMainHtml || ''}
  <div class="toast" id="toast" role="status" aria-live="polite" aria-atomic="true"></div>
  ${renderFooter(params.ctx)}
  <script src="/app.js" defer></script>${params.extraScriptsHtml ? `\n  ${params.extraScriptsHtml}` : ''}
</body>
</html>`;
}

function renderRowHtml(item: ExtensionRecord): string {
  const est = isEstimated(item);
  const review = isUnderReview(item);
  const tokLabel = `${est ? '~' : ''}${item.startupTokens.toLocaleString('en-US')} tok`;
  const noteHtml = review
    ? '<span class="tok-note review">Under review</span>'
    : est
      ? '<span class="tok-note">Estimated</span>'
      : item.measurementMethod === 'self-measured'
        ? '<span class="tok-note">Self-measured</span>'
        : '<span class="tok-note">Measured</span>';

  return `<li class="row">
    <div class="row-main">
      <a href="/item/${encodeURIComponent(item.slug)}" class="row-title-link" data-open="${escHtml(item.slug)}">${escHtml(item.name)}</a>
      <p class="row-desc">${escHtml(item.description)}</p>
      <div class="row-meta">
        <span>${escHtml(item.kind)}</span>
        <span>${escHtml(item.provider)}</span>
        <span>Security ${item.securityScore}/100</span>
      </div>
    </div>
    <div class="row-right">
      <div class="tok${est ? ' est' : ''}">${tokLabel}${noteHtml}</div>
      <span class="grade ${gradeBadgeClass(item.grade, review)}">${escHtml(item.grade)}</span>
      <button type="button" class="btn-add" data-slug="${escHtml(item.slug)}" aria-pressed="false">Add</button>
    </div>
  </li>`;
}

export function renderHomeHtml(
  manifest: CatalogManifest | null,
  items: ExtensionRecord[],
  ctx: SiteContext,
): string {
  const total = manifest?.stats?.total ?? ctx.totalItems ?? items.length;
  const mcpTok = ctx.mcpStartupTokens;

  const waitlistInner = ctx.waitlistEnabled
    ? `<p class="waitlist-lead">Optional email updates for automated PR token-budget checks. The public registry, REST API, badges, and Remote MCP stay free.</p>
      <form id="waitlistForm" novalidate>
        <div class="hp-field" aria-hidden="true">
          <label for="wl-website">Website</label>
          <input id="wl-website" name="website" type="text" tabindex="-1" autocomplete="off" />
        </div>
        <div class="wl-grid">
          <div class="field">
            <label for="wl-email">Email address</label>
            <input id="wl-email" name="email" type="email" maxlength="254" autocomplete="email" placeholder="you@company.com" required />
          </div>
          <div class="field">
            <label for="wl-use">Use case (optional)</label>
            <select id="wl-use" name="useCase">
              <option value="">Select use case</option>
              <option value="ci-pr-checks">PR token-budget checks</option>
              <option value="team-policy">Team policy gates</option>
              <option value="badge-alerts">Badge drift alerts</option>
              <option value="other">Other</option>
            </select>
          </div>
          <button type="submit" class="btn-primary">Join waitlist</button>
        </div>
        <label class="consent" for="wl-consent">
          <input id="wl-consent" name="consent" type="checkbox" required />
          <span>I agree to receive occasional email updates about the ainfo.dev Pro / CI GitHub Action launch. You can unsubscribe anytime.</span>
        </label>
        <p class="notice">We collect your email solely to notify you about the Pro / CI GitHub Action waitlist. We do not sell or share your email for cross-context behavioral advertising. See our <a href="/privacy">Privacy Policy</a> for retention and deletion rights.</p>
        <div id="wlMsg" class="wl-msg" role="status" aria-live="polite"></div>
      </form>`
    : `<p class="waitlist-lead">Coming soon. Waitlist signup opens once the transactional email processor and operator postal address are configured. Zero email addresses are collected yet.</p>
      <div class="notice notice-links">
        <a href="/methodology">Read methodology</a>
        <a href="/privacy">Privacy Policy</a>
      </div>`;

  const mainHtml = `<main id="main-content" class="wrap" tabindex="-1">
    <section class="hero">
      <h1>Token-tax and static security registry for MCPs, skills, and agents</h1>
      <p class="lead">Check always-on context cost, static heuristic signals, and tool collisions across ${total.toLocaleString('en-US')} indexed extensions before you install them.</p>

      <div class="search-shell">
        <svg class="search-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <label class="sr-only" for="q">Search MCP servers, skills, plugins, and agents</label>
        <input id="q" class="search-input" type="search" maxlength="200" placeholder="Search MCP servers, skills, providers, or tools" />
      </div>

      <div class="hero-sub">
        <button type="button" class="link-btn" data-copy="https://ainfo.dev/mcp" data-toast="MCP endpoint copied">Copy MCP endpoint</button>
        <span>${mcpTok.toLocaleString('en-US')} startup tokens (o200k_base)</span>
        <a class="link-plain" href="/audit">Audit your config</a>
        <a class="link-plain" href="#waitlist">Pro CI waitlist</a>
      </div>
    </section>

    <div class="filter-row">
      <div class="tabs" role="group" aria-label="Filter by type" id="tabs">
        <button type="button" class="tab active" data-kind="" aria-pressed="true">All</button>
        <button type="button" class="tab" data-kind="mcp" aria-pressed="false">MCP</button>
        <button type="button" class="tab" data-kind="skill" aria-pressed="false">Skills</button>
        <button type="button" class="tab" data-kind="plugin" aria-pressed="false">Plugins</button>
        <button type="button" class="tab" data-kind="agent" aria-pressed="false">Agents</button>
      </div>
      <label class="sr-only" for="sort">Sort extensions</label>
      <select id="sort" class="sort-select">
        <option value="notable" selected>Featured (live-measured)</option>
        <option value="bloated">Largest startup tax</option>
        <option value="score">Highest score</option>
        <option value="lean">Leanest first</option>
        <option value="security">Security heuristic</option>
      </select>
    </div>

    <details class="guide">
      <summary>What do these numbers mean?</summary>
      <div class="guide-panel">
        <div class="guide-grid">
          <div class="guide-item">
            <h3>Startup tokens</h3>
            <p>Tokens added to your agent context on every turn (o200k_base). MCP tool schemas stay loaded every turn, while Skills load compact metadata idle and full instructions only when triggered.</p>
          </div>
          <div class="guide-item">
            <h3>Measured versus estimated</h3>
            <p>Measured entries come from read-only live MCP tools/list probes or raw SKILL.md files. Auth-gated or STDIO MCPs use a 2.4x metadata estimate and are capped at Grade B until live-probed.</p>
          </div>
          <div class="guide-item">
            <h3>Security heuristic (0 to 100)</h3>
            <p>Deterministic static checks on transport, curated provenance, declared license, and risk regex patterns starting from a neutral 76 baseline. No LLM inference and not a penetration test.</p>
          </div>
          <div class="guide-item">
            <h3>Composite grade and stack check</h3>
            <p>Grades weigh Efficiency (40%), Security (35%), and Ergonomics (25%). Click Add on multiple extensions to calculate combined per-turn token cost and spot generic tool-name collisions.</p>
          </div>
        </div>
        <div class="guide-foot">
          Want the full formula, rule penalties, and dispute policy? <a href="/methodology">Read full methodology</a>
        </div>
      </div>
    </details>

    <div class="list-meta" role="status" aria-live="polite" id="resultMeta">
      <span>Showing ${items.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} indexed extensions</span>
      <span>Select any row for quick preview</span>
    </div>
    <ul class="row-list" id="list" aria-label="Indexed extensions">
      ${items.length > 0 ? items.map(renderRowHtml).join('') : '<li class="empty-row"><p>No extensions indexed in this snapshot.</p></li>'}
    </ul>

    <section class="explainer" aria-labelledby="explainer-h">
      <div class="explainer-head">
        <h2 id="explainer-h">How to read ainfo.dev metrics</h2>
        <a href="/methodology">Full methodology</a>
      </div>
      <div class="explainer-grid">
        <div class="explainer-col">
          <h3>Why startup tokens matter</h3>
          <p>Every enabled MCP server injects its full JSON tool schema into every single prompt turn, even when you never call its tools. Large schemas silently consume context window and input-token spend; progressive-disclosure Skills keep idle overhead near zero.</p>
        </div>
        <div class="explainer-col">
          <h3>How grades are calculated</h3>
          <p>Each extension receives a composite score from Context efficiency (40%), deterministic Static security heuristics (35%, neutral base 76), and Agent ergonomics (25%, tool count and collision risk). Grades span A+ (94 to 100) down to F (below 48 or critical pattern match).</p>
        </div>
        <div class="explainer-col">
          <h3>Measured versus estimated</h3>
          <p>Public remote HTTP MCPs are probed read-only via initialize and tools/list; GitHub Skills, Plugins, and Agents are tokenized directly from markdown. Local STDIO or auth-gated MCPs are labeled Estimated and capped at Grade B (82 max) so unprobed entries never earn A or A+.</p>
        </div>
      </div>
    </section>

    <section id="waitlist" class="waitlist" aria-labelledby="wl-h">
      <h2 id="wl-h">Pro and CI GitHub Action waitlist</h2>
      ${waitlistInner}
    </section>
  </main>`;

  const extraAfterMainHtml = `
  <div class="drawer-backdrop" id="backdrop" role="dialog" aria-modal="true" aria-labelledby="dTitle">
    <div class="drawer" id="drawer"></div>
  </div>

  <div class="dock" id="dock" role="region" aria-label="Selected stack">
    <div>
      <div class="dock-sum" id="dockSum" aria-live="polite"></div>
      <div class="dock-sub" id="dockSub"></div>
    </div>
    <button type="button" class="btn-close" id="clearStack">Clear stack</button>
  </div>`;

  return renderDocument({
    title: 'ainfo.dev: Token-tax and static security registry for MCPs, skills, and agents',
    description: `Check always-on context cost, static heuristic signals, and tool collisions across ${total} indexed MCP servers, skills, plugins, and subagents via web, REST API, or ${mcpTok}-token Remote MCP.`,
    canonical: 'https://ainfo.dev/',
    navLinksHtml: `<a href="/audit">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <a href="#waitlist">Waitlist</a>
        <button type="button" class="nav-mcp" data-copy="https://ainfo.dev/mcp" data-toast="MCP endpoint copied" aria-label="Copy MCP endpoint (${mcpTok} startup tokens)">MCP ${mcpTok} tok</button>`,
    mainHtml,
    extraAfterMainHtml,
    ctx,
  });
}

export function renderAuditHtml(ctx: SiteContext): string {
  const mcpTok = ctx.mcpStartupTokens;
  const snapshotDate = (ctx.generatedAt || ctx.snapshotVersion || '').slice(0, 10) || 'current';

  const mainHtml = `<main id="main-content" class="wrap audit-main" tabindex="-1" data-snapshot-date="${escHtml(snapshotDate)}">
    <div class="page-head">
      <h1>Audit your MCP stack locally</h1>
      <p class="lead">Paste an MCP config JSON or list of slugs, repo URLs, or package names to check combined startup tokens, context-window share, and tool-name collisions.</p>
      <p class="formats-line">Supports Claude Desktop, Claude Code, Cursor, Google Antigravity, Windsurf, mcp.json format for VS Code / GitHub Copilot, or plain slug and URL lists.</p>
    </div>

    <section class="panel" aria-labelledby="input-heading">
      <div class="privacy-note" role="note">
        <strong>Local stripping before send.</strong> Processed locally in your browser. Passwords, API keys, env, headers, URL query parameters, local file paths, and private hostnames are stripped before you choose to send anything. Do not paste production secrets. Only the sanitized lookup preview below is sent when you click Audit sanitized stack. Nothing is logged or saved.
      </div>

      <div class="input-label-row">
        <label for="configInput" id="input-heading" class="input-label">MCP config JSON or entry list</label>
        <span class="input-hint">Max 256 KB local input, up to 40 entries</span>
      </div>

      <textarea
        id="configInput"
        class="config-textarea"
        spellcheck="false"
        placeholder='{&#10;  "mcpServers": {&#10;    "docs": { "url": "https://api.example.com/mcp" }&#10;  }&#10;}'
        aria-describedby="inputError"
      ></textarea>

      <div class="input-actions">
        <div class="action-group">
          <button type="button" class="btn-secondary" id="loadSampleBtn">Load sample config</button>
          <label class="btn-secondary file-label">
            <span>Open local .json file</span>
            <input type="file" id="fileInput" accept=".json,.txt" aria-label="Open local JSON or text configuration file" />
          </label>
          <button type="button" class="btn-ghost" id="clearInputBtn">Clear input</button>
        </div>
        <span class="input-hint">Zero auto-submit on paste</span>
      </div>

      <div id="inputError" class="inline-msg hidden" role="alert" aria-live="assertive"></div>
    </section>

    <section class="preview-card" aria-labelledby="preview-heading">
      <div class="preview-head">
        <div>
          <h2 id="preview-heading" class="sr-only">Sanitized outbound preview</h2>
          <div id="statusPill" class="status-pill idle" role="status" aria-live="polite">
            Paste a config or load the sample config to preview sanitized entries
          </div>
          <p id="previewMeta" class="preview-meta">No network request leaves your browser until you click Audit sanitized stack.</p>
        </div>
      </div>

      <ul id="entryList" class="entry-check-list hidden" aria-label="Sanitized entries to send"></ul>

      <details id="payloadDetails" class="payload-details hidden">
        <summary>Inspect exact JSON payload</summary>
        <pre id="payloadPreview" class="code-box"></pre>
      </details>

      <div class="submit-bar">
        <button type="button" class="btn-primary" id="auditBtn" disabled>Audit sanitized stack</button>
        <span class="submit-note">Same-origin request to POST /api/v1/audit-match with no-store headers, zero body logging, and volatile memory only.</span>
      </div>
    </section>

    <section id="resultsSection" class="results-section hidden" aria-labelledby="results-heading">
      <div class="results-head">
        <h2 id="results-heading">Stack audit results</h2>
        <span class="results-date">Snapshot ${escHtml(snapshotDate)} (o200k_base)</span>
      </div>

      <div class="summary-strip" role="region" aria-label="Audit summary metrics">
        <div>
          <div class="m-label">Combined startup tax</div>
          <div id="sumTokens" class="m-val">0 tok</div>
          <div id="sumTokensNote" class="m-sub">Every agent turn</div>
        </div>
        <div>
          <div class="m-label">Context window share</div>
          <div id="sumShare" class="m-val">0.0%</div>
          <progress id="shareBar" value="0" max="100" aria-label="Share of selected context window"></progress>
          <div class="window-controls" role="group" aria-label="Context window size">
            <button type="button" class="win-btn" data-window="128000" aria-pressed="false">128k</button>
            <button type="button" class="win-btn" data-window="200000" aria-pressed="true">200k</button>
            <button type="button" class="win-btn" data-window="1000000" aria-pressed="false">1M</button>
          </div>
        </div>
        <div>
          <div class="m-label">Illustrative cost / 1k turns</div>
          <div id="sumCost" class="m-val">$0.00</div>
          <div id="sumCostNote" class="m-sub">Sonnet $3/1M, Opus $15/1M (excl. prompt caching)</div>
        </div>
        <div>
          <div class="m-label">Stack grade</div>
          <div><span id="sumGrade" class="grade g-a">A+</span></div>
          <div id="sumGradeNote" class="m-sub">Startup tokens, tools, and collisions</div>
        </div>
      </div>

      <div class="sub-section">
        <h3>Matched entries</h3>
        <p class="sub-desc">Exact, URL, and package matches included in totals above. Token counts prefixed with ~ indicate Estimated entries (2.4x metadata heuristic).</p>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Entry</th>
                <th>Kind</th>
                <th>Startup tokens</th>
                <th>Security</th>
                <th>Grade</th>
                <th>Match basis</th>
              </tr>
            </thead>
            <tbody id="matchedTableBody"></tbody>
          </table>
        </div>
      </div>

      <div id="fuzzySection" class="sub-section hidden">
        <h3>Needs confirmation (name-fuzzy)</h3>
        <p class="sub-desc">Excluded from headline totals and stack grade until you confirm a match.</p>
        <div id="fuzzyList" class="info-panel"></div>
      </div>

      <div class="two-col">
        <div class="sub-section">
          <h3>Detected tool-name collisions</h3>
          <p class="sub-desc">Generic names shared across two or more included servers can confuse tool selection.</p>
          <ul id="collisionList" class="bullet-list"></ul>
        </div>
        <div class="sub-section">
          <h3>Unmatched entries</h3>
          <p class="sub-desc">Not found in the current public snapshot. Local, private, or unpublished servers are expected here.</p>
          <ul id="unmatchedList" class="bullet-list"></ul>
        </div>
      </div>

      <div id="swapSection" class="sub-section hidden">
        <h3>Neutral lower-token suggestions</h3>
        <p class="sub-desc">Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement.</p>
        <div id="swapGrid" class="swap-grid"></div>
      </div>

      <div class="export-panel">
        <div class="export-top">
          <div>
            <h3>Copyable Markdown report</h3>
            <p class="sub-desc">Generated strictly in your browser from sanitized metadata. Contains zero env, headers, args, or query strings.</p>
          </div>
          <button type="button" class="btn-primary" id="copyMdBtn">Copy Markdown report</button>
        </div>

        <label class="consent" for="includeUnmatched">
          <input type="checkbox" id="includeUnmatched" />
          <span>Include unmatched entry labels (excluded by default to avoid sharing internal server names in PRs or Slack)</span>
        </label>

        <details id="mdDetails" class="payload-details">
          <summary>Preview generated Markdown report</summary>
          <pre id="mdPreview" class="code-box"></pre>
        </details>

        <p class="cost-note">Illustrative input cost per 1,000 turns (excl. prompt caching). Sonnet $3/1M, Opus $15/1M. Snapshot ${escHtml(snapshotDate)}.</p>
      </div>
    </section>
  </main>`;

  return renderDocument({
    title: 'Audit your MCP stack locally | ainfo.dev',
    description: 'Paste an MCP config JSON or entry list to check startup tokens, context-window share, and tool-name collisions with local client-side secret stripping.',
    canonical: 'https://ainfo.dev/audit',
    navLinksHtml: `<a href="/audit" aria-current="page">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <button type="button" class="nav-mcp" data-copy="https://ainfo.dev/mcp" data-toast="MCP endpoint copied" aria-label="Copy MCP endpoint (${mcpTok} startup tokens)">MCP ${mcpTok} tok</button>`,
    mainHtml,
    extraScriptsHtml: '<script src="/audit.js" defer></script>',
    ctx,
  });
}

function severityLabel(sev: SecurityFinding['severity'], isMuted: boolean): { text: string; cls: string } {
  if (isMuted) return { text: 'Review', cls: 'sev-review' };
  if (sev === 'critical') return { text: 'Critical', cls: 'sev-critical' };
  if (sev === 'high') return { text: 'High', cls: 'sev-high' };
  if (sev === 'medium') return { text: 'Medium', cls: 'sev-medium' };
  return { text: 'Info', cls: 'sev-info' };
}

function formatChecklistCategory(cat: string, status: string): { label: string; cls: string } {
  if (status === 'under-review') return { label: 'Under review', cls: 'review' };
  if (cat === 'measurement') return { label: 'Measurement', cls: 'cap' };
  if (cat === 'efficiency') return { label: 'Efficiency', cls: '' };
  if (cat === 'ergonomics') return { label: 'Ergonomics', cls: '' };
  if (cat === 'security') return { label: 'Security', cls: '' };
  return { label: 'Metadata', cls: '' };
}

export function renderDetailHtml(
  item: ExtensionRecord,
  ctx: SiteContext,
  related: RelatedEntry[] = [],
): string {
  const est = isEstimated(item);
  const review = isUnderReview(item);
  const checklist = computeImprovementChecklist(item);
  const showRelated = shouldShowRelatedLeaner(item) && related.length > 0;
  const reviewCodes = new Set(
    (item.reviewStatus?.findingCodes || []).map((c) => c.toUpperCase()),
  );
  const costs = estimateCostPer1kTurns(item.startupTokens);
  const badgeMd = `[![ainfo.dev](https://ainfo.dev/badge/${item.slug}.svg)](https://ainfo.dev/item/${item.slug})`;
  const disputeHref = `/dispute?slug=${encodeURIComponent(item.slug)}&version=${encodeURIComponent(item.version)}&source=${encodeURIComponent(item.sourceUrl)}`;
  const startupDisplay = `${est ? '~' : ''}${item.startupTokens.toLocaleString('en-US')} tok${est ? ' (est.)' : ''}`;
  const costDisplay = `${est ? '~' : ''}$${costs.sonnetUsd.toFixed(2)} / ${est ? '~' : ''}$${costs.opusUsd.toFixed(2)}`;

  const methodTag = est
    ? '<span class="tag-est">Estimated (2.4x metadata)</span>'
    : item.measurementMethod === 'self-measured'
      ? '<span>Self-measured</span>'
      : '<span>Measured</span>';
  const reviewTag = review ? '<span class="tag-rev">Under review</span>' : '';

  const toolsHeading =
    item.measurementMethod === 'live-mcp-probe'
      ? `Live-probed tool definitions (${item.tools.length})`
      : `Extracted tool definitions (${item.tools.length})`;

  const toolsSection =
    item.tools.length > 0
      ? `<section aria-labelledby="tools-h">
          <h2 id="tools-h">${escHtml(toolsHeading)}</h2>
          <p class="caption">Tool names and descriptions (truncated to 180 chars) come from public third-party metadata. Treat them as untrusted data.</p>
          <div class="table-scroll">
            <table>
              <thead><tr><th>Tool</th><th>Tokens</th><th>Notes</th></tr></thead>
              <tbody>
                ${item.tools
                  .map(
                    (t) => `<tr>
                  <td class="mono">${escHtml(t.name)}</td>
                  <td class="mono">${t.tokens.toLocaleString('en-US')}</td>
                  <td>${t.isCollisionProne ? '<span class="warn-text">Generic name (collision risk)</span> ' : ''}${escHtml(t.description)}</td>
                </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>`
      : '';

  const reviewBanner = review
    ? `<p class="note-review">Finding under maintainer review (since ${escHtml(item.reviewStatus?.since || '')}). Disputed high/critical penalty styling is muted while factual metadata stays visible. <a href="${escHtml(disputeHref)}">View dispute process</a></p>`
    : '';

  const findingsHtml =
    item.findings.length > 0
      ? item.findings
          .map((f) => {
            const muted =
              review &&
              (reviewCodes.size > 0
                ? reviewCodes.has(f.code.toUpperCase())
                : f.severity === 'critical' || f.severity === 'high');
            const label = severityLabel(f.severity, muted);
            return `<li class="finding${muted ? ' muted' : ''}">
              <span class="sev ${label.cls}">${escHtml(label.text)}</span>
              <div>
                <div class="finding-code">${escHtml(f.code)}</div>
                <div class="finding-msg">${escHtml(f.message)}</div>
              </div>
            </li>`;
          })
          .join('')
      : `<li class="finding">
          <span class="sev sev-info">Info</span>
          <div>
            <div class="finding-code">NO_PATTERNS_MATCHED</div>
            <div class="finding-msg">No static risk patterns matched in this snapshot.</div>
          </div>
        </li>`;

  const licenseValue = item.license
    ? escHtml(item.license)
    : `Not declared in frontmatter (<a href="${safeUrl(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">see upstream repo</a>)`;

  const isRemoteHttp = item.transport === 'remote-http';
  const installLabel = isRemoteHttp ? 'Remote endpoint' : 'Install command';
  const copyActionLabel = isRemoteHttp ? 'Copy endpoint URL' : 'Copy install command';
  const copyToastLabel = isRemoteHttp ? 'Endpoint URL copied' : 'Install command copied';
  const snapshotDate = (item.auditedAt || ctx.generatedAt || '').slice(0, 10) || 'current';

  const checklistBodyHtml = checklist.isOptimal
    ? `<div class="optimal-box">
        <strong>No actionable deductions in this snapshot.</strong>
        <p>This entry already scores Grade A+ with compact metadata and zero static pattern matches. Keep tool schemas concise as your extension evolves.</p>
      </div>`
    : `${checklist.capNotice ? `<div class="note-cap" role="note">${escHtml(checklist.capNotice)}</div>` : ''}
      <ul class="checklist-card">
        ${checklist.steps
          .map((step) => {
            const cat = formatChecklistCategory(step.category, step.status);
            const axisCls =
              step.status === 'under-review' || step.status === 'info'
                ? ' neutral'
                : step.category === 'measurement'
                  ? ' cap'
                  : '';
            const overallText =
              step.status === 'under-review'
                ? '0 pending outcome'
                : step.status === 'info'
                  ? 'Trade-off'
                  : step.estimatedOverallDelta > 0
                    ? `about +${step.estimatedOverallDelta} overall`
                    : step.category === 'measurement'
                      ? 'Lifts 82 cap only'
                      : '0 overall';
            const stepLink =
              step.actionHref && step.actionLabel
                ? ` <a href="${safeUrl(step.actionHref)}">${escHtml(step.actionLabel)}</a>`
                : '';
            return `<li class="checklist-item">
              <div>
                <div class="check-head">
                  <span class="cat-tag${cat.cls ? ` ${cat.cls}` : ''}">${escHtml(cat.label)}</span>
                  <span class="check-title">${escHtml(step.title)}</span>
                </div>
                <p class="check-detail">${escHtml(step.detail)}${stepLink}</p>
              </div>
              <div class="delta-box">
                <div class="delta-axis${axisCls}">${escHtml(step.axisLabel)}</div>
                <div class="delta-overall">${escHtml(overallText)}</div>
              </div>
            </li>`;
          })
          .join('')}
      </ul>`;

  const checklistSection = `<section aria-labelledby="improve-h">
          <h2 id="improve-h">How to improve this score</h2>
          <p class="note-sub">Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety.</p>
          ${checklistBodyHtml}
          <div class="checklist-foot">
            <a href="${escHtml(disputeHref)}">Request a re-scan</a>
            <a href="#badge-h">Copy README badge</a>
            <a href="/methodology">Read scoring formula</a>
          </div>
        </section>`;

  const relatedSection = showRelated
    ? `<section aria-labelledby="related-h">
          <h2 id="related-h">Related lower-token entries</h2>
          <p class="note-sub">Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement.</p>
          <ul class="related-list">
            ${related
              .map((cand) => {
                const candEst = Boolean(
                  cand.estimated || cand.measurementMethod === 'registry-metadata',
                );
                const eitherEst = est || candEst;
                const basisLabel =
                  cand.matchReason === 'same-repo'
                    ? 'Same repository'
                    : cand.matchReason === 'same-provider'
                      ? 'Same provider'
                      : 'Keyword match';
                const isTier1 =
                  cand.matchReason === 'same-repo' || cand.matchReason === 'same-provider';
                const deltaCount =
                  cand.tokenDelta > 0
                    ? cand.tokenDelta
                    : Math.max(0, item.startupTokens - cand.startupTokens);
                const deltaLabel = `${eitherEst ? '~' : ''}${deltaCount.toLocaleString('en-US')} fewer startup tokens${eitherEst ? ' (est.)' : ''}`;
                const tokDisplay = `${candEst ? '~' : ''}${cand.startupTokens.toLocaleString('en-US')} tok`;
                return `<li class="related-row">
                  <div class="related-main">
                    <a class="related-name" href="/item/${encodeURIComponent(cand.slug)}">${escHtml(cand.name)}</a>
                    <div class="related-meta">
                      <span>${escHtml(cand.kind)}</span>
                      <span>${escHtml(cand.provider)}</span>
                      <span>${candEst ? 'Estimated' : 'Measured'}</span>
                      <span class="basis-tag${isTier1 ? ' tier1' : ''}">${escHtml(basisLabel)}</span>
                    </div>
                  </div>
                  <div class="related-right">
                    <div class="rel-tok${candEst ? ' est' : ''}">${escHtml(tokDisplay)}<span class="rel-delta">${escHtml(deltaLabel)}</span></div>
                    <span class="grade-sm ${gradeBadgeClass(cand.grade, false)}">${escHtml(cand.grade)}</span>
                  </div>
                </li>`;
              })
              .join('')}
          </ul>
        </section>`
    : '';

  const mainHtml = `<main id="main-content" class="wrap-wide" tabindex="-1">
    <div class="detail-head">
      <div>
        <div class="meta-row">
          <span>${escHtml(item.kind)}</span>
          <span>${escHtml(item.provider)}</span>
          <span>${escHtml(item.transport)}</span>
          ${methodTag}
          ${reviewTag}
        </div>
        <h1>${escHtml(item.name)}</h1>
        <p class="desc">${escHtml(item.description)}</p>
      </div>
      <div class="grade-block">
        <div class="grade-pill ${gradeBadgeClass(item.grade, review)}">${escHtml(item.grade)} ${item.overallScore}</div>
        <div class="badge-preview">
          <img src="/badge/${encodeURIComponent(item.slug)}.svg" alt="${escHtml(item.name)} token tax and grade badge" />
        </div>
      </div>
    </div>

    <div class="layout">
      <div>
        <section aria-labelledby="footprint-h">
          <h2 id="footprint-h">Summary and token footprint</h2>
          <p class="verdict">${escHtml(item.verdict)}</p>
          <div class="metrics-row">
            <div>
              <div class="m-label">Startup context tax</div>
              <div class="m-val">${escHtml(startupDisplay)}</div>
              <div class="m-sub">${est ? 'Estimated every turn (2.4x metadata)' : `Loaded on every turn (${escHtml(item.measurementMethod)})`}</div>
            </div>
            <div>
              <div class="m-label">On-load tokens</div>
              <div class="m-val">${item.activationTokens.toLocaleString('en-US')} tok</div>
              <div class="m-sub">${item.kind === 'mcp' ? 'Included in always-on schema' : 'Full body loaded only when triggered'}</div>
            </div>
            <div>
              <div class="m-label">Illustrative cost / 1k turns</div>
              <div class="m-val">${escHtml(costDisplay)}</div>
              <div class="m-sub">${est ? 'Estimated input spend (excl. caching)' : 'Sonnet / Opus input (excl. caching)'}</div>
            </div>
          </div>
        </section>

        ${checklistSection}

        ${relatedSection}

        ${toolsSection}

        <section aria-labelledby="findings-h">
          <h2 id="findings-h">Security and supply-chain findings</h2>
          <p class="note-box">${escHtml(HEURISTIC_DISCLAIMER)} (Last audited <span class="mono">${escHtml(item.auditedAt)}</span>.)</p>
          ${reviewBanner}
          <ul class="findings">${findingsHtml}</ul>
          <a class="dispute-link" href="${escHtml(disputeHref)}">Flag inaccuracy or request removal</a>
        </section>
      </div>

      <aside>
        <section aria-labelledby="score-h">
          <h2 id="score-h">Score breakdown</h2>
          <div class="bar-row">
            <div class="bar-label"><span>Context efficiency (40%)</span><strong>${item.efficiencyScore}/100</strong></div>
            <progress value="${item.efficiencyScore}" max="100" aria-label="Context efficiency score"></progress>
          </div>
          <div class="bar-row">
            <div class="bar-label"><span>Security heuristic (35%)</span><strong>${item.securityScore}/100</strong></div>
            <progress value="${item.securityScore}" max="100" aria-label="Security heuristic score"></progress>
          </div>
          <div class="bar-row">
            <div class="bar-label"><span>Agent ergonomics (25%)</span><strong>${item.ergonomicsScore}/100</strong></div>
            <progress value="${item.ergonomicsScore}" max="100" aria-label="Agent ergonomics score"></progress>
          </div>
          <a class="aside-link" href="/methodology">Read scoring formula</a>
        </section>

        <section aria-labelledby="src-h">
          <h2 id="src-h">Source and install</h2>
          <div class="code-panel">
            <div class="code-box" id="installBox">${escHtml(item.installCommand)}</div>
            <div class="code-actions">
              <span>${escHtml(installLabel)}</span>
              <button type="button" class="btn-copy" data-copy-target="installBox" data-toast="${escHtml(copyToastLabel)}">${escHtml(copyActionLabel)}</button>
            </div>
          </div>
          <div class="kv">
            <div class="kv-row"><span class="kv-k">License</span><span class="kv-v">${licenseValue}</span></div>
            <div class="kv-row"><span class="kv-k">Snapshot</span><span class="kv-v mono">${escHtml(snapshotDate)}</span></div>
            <div class="kv-row"><span class="kv-k">Source</span><span class="kv-v"><a href="${safeUrl(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">View repository</a></span></div>
          </div>
        </section>

        <section aria-labelledby="badge-h">
          <h2 id="badge-h">README badge</h2>
          <div class="code-panel">
            <div class="code-box" id="badgeMd">${escHtml(badgeMd)}</div>
            <div class="code-actions">
              <span>30 min cache</span>
              <button type="button" class="btn-copy" data-copy-target="badgeMd" data-toast="Badge markdown copied">Copy badge markdown</button>
            </div>
          </div>
        </section>

        <section>
          <p class="aside-waitlist">
            Want PR token-budget checks for your team?<br />
            <a href="/#waitlist">Join Pro waitlist</a>
          </p>
        </section>
      </aside>
    </div>
  </main>`;

  return renderDocument({
    title: `${item.name} token tax and heuristic summary (${startupDisplay}, Grade ${item.grade}) | ainfo.dev`,
    description: `${item.name} (${item.kind}) uses ${startupDisplay}, Security heuristic ${item.securityScore}/100, Grade ${item.grade}. ${item.verdict}`,
    canonical: `https://ainfo.dev/item/${encodeURIComponent(item.slug)}`,
    navLinksHtml: `<a href="/">Back to registry</a>
        <a href="/audit">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <a href="/api/v1/items/${encodeURIComponent(item.slug)}">JSON</a>`,
    mainHtml,
    ctx,
  });
}

export function renderMethodologyHtml(ctx: SiteContext): string {
  const repos = toStringArray(OFFICIAL_SKILL_REPOS);
  const dnsPrefixes = toStringArray(RECOGNIZED_REVERSE_DNS_PREFIXES);
  const rules = Array.isArray(SECURITY_RULES_DOC)
    ? (SECURITY_RULES_DOC as ReadonlyArray<Record<string, unknown>>)
    : [];

  const ruleRowsHtml = rules
    .map((rule) => {
      const code = String(rule.code ?? '');
      const severity = String(rule.severity ?? 'info');
      const penalty = Number(rule.penalty ?? 0);
      const note = String(rule.description ?? rule.summary ?? rule.message ?? '');
      const penDisplay = penalty > 0 ? `+${penalty}` : `${penalty}`;
      return `<tr>
        <td class="mono">${escHtml(code)}</td>
        <td>${escHtml(severity)}</td>
        <td class="mono">${escHtml(penDisplay)}</td>
        ${note ? `<td>${escHtml(note)}</td>` : ''}
      </tr>`;
    })
    .join('');

  const hasRuleNotes = rules.some((r) => Boolean(r.description ?? r.summary ?? r.message));

  const mainHtml = `<main id="main-content" class="prose-wrap" tabindex="-1">
    <div class="sub-label">Deterministic rules, o200k_base tokenizer, no LLM or ML inference</div>
    <h1>Scoring and static heuristic methodology</h1>
    <p class="lead">How ainfo.dev measures startup context tax, labels measured versus estimated values, and runs deterministic static pattern checks.</p>

    <div class="note-box">
      ainfo.dev uses deterministic tokenization and static regular-expression rules on public metadata and text. <strong>No LLM or machine-learning inference is used.</strong> Scores are point-in-time automated heuristics rather than a penetration test, code audit, or safety guarantee.
    </div>

    <h2>Composite formula and grade cutoffs</h2>
    <p>Overall score combines <strong>Context efficiency (40%)</strong>, <strong>Security heuristic (35%)</strong>, and <strong>Agent ergonomics (25%)</strong>. Unprobed <code>Estimated</code> MCP entries are capped at <code>82</code> (Grade <code>B</code> max) until live-probed. Any uncontested critical-tier static pattern match caps the overall score at <code>45</code> (Grade <code>F</code>).</p>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Grade</th><th>Score range</th><th>Illustrative notes</th></tr></thead>
        <tbody>
          <tr><td class="mono">A+</td><td>94 to 100</td><td>Measured, lean, high security (Sonnet: $3 / 1M input)</td></tr>
          <tr><td class="mono">A</td><td>86 to 93</td><td>Measured, clean footprint (Opus: $15 / 1M input)</td></tr>
          <tr><td class="mono">B</td><td>74 to 85</td><td>Balanced footprint or unprobed estimate cap (<code>o200k_base</code>)</td></tr>
          <tr><td class="mono">C</td><td>62 to 73</td><td>Elevated token cost or transport/ergonomic trade-offs</td></tr>
          <tr><td class="mono">D</td><td>48 to 61</td><td>High token footprint or notable static penalties</td></tr>
          <tr><td class="mono">F</td><td>Below 48</td><td>Uncontested critical rule or severe tax</td></tr>
        </tbody>
      </table>
    </div>

    <h2>Measured versus estimated</h2>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Label</th><th>Method</th><th>How it is computed</th></tr></thead>
        <tbody>
          <tr><td><strong>Measured</strong></td><td class="mono">live-mcp-probe</td><td>Read-only JSON-RPC <code>initialize</code> and <code>tools/list</code> (SSRF-guarded, no auth).</td></tr>
          <tr><td><strong>Measured</strong></td><td class="mono">static-skill-md</td><td>Public frontmatter and markdown body fetched via GitHub API.</td></tr>
          <tr><td><strong>Self-measured</strong></td><td class="mono">self-measured</td><td>Shared <code>MCP_TOOLS</code> JSON tokenized directly (<code>${ctx.mcpStartupTokens.toLocaleString('en-US')} tok</code>, no score floor).</td></tr>
          <tr><td><strong>Estimated</strong></td><td class="mono">registry-metadata</td><td>Unreachable or auth-gated MCP: <code>max(450, round(metaTokens * 2.4))</code>. Shown as <code>~N tok (est.)</code>.</td></tr>
        </tbody>
      </table>
    </div>

    <h2>Static pattern rules (base 76)</h2>
    <p>Unverified third-party entries start at a neutral baseline of <code>76</code> and earn points for declared open-source licenses (<code>+6</code>), remote HTTPS or static markdown transport, and curated official provenance. Benign documentation, security guides, or CLI installer commands can trigger pattern matches. Leading UTF-8 BOM (<code>\\uFEFF</code>) is logged as <code>UTF8_BOM_PRESENT</code> (<code>info</code>, <code>0</code> penalty). Missing license metadata in frontmatter incurs <code>0</code> penalty.</p>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Rule code</th><th>Severity</th><th>Penalty</th>${hasRuleNotes ? '<th>Notes</th>' : ''}</tr></thead>
        <tbody>${ruleRowsHtml}</tbody>
      </table>
    </div>

    <h2>Curated official repos, recognized namespaces, and self-audit</h2>
    <p>The <code>CURATED_OFFICIAL_REPO</code> signal (<code>+10</code>) applies exclusively to Skills, Plugins, and Subagents sourced from the ${repos.length} curated GitHub repositories listed below (additional community repositories discovered via GitHub topics are indexed neutrally without this bonus):</p>
    <ul class="repo-list" aria-label="Curated official repositories">
      ${repos.map((repo) => `<li>${escHtml(repo)}</li>`).join('')}
    </ul>
    <p>Separately, the <code>RECOGNIZED_NAMESPACE</code> signal (<code>+10</code>) applies exclusively to MCP servers whose registry ID matches an exact reverse-DNS prefix (${dnsPrefixes.map((p) => `<code>${escHtml(p)}</code>`).join(', ')}). Neither signal independently certifies vendor identity or safety.</p>
    <p><code>mcp-ainfo-dev</code> (<code>${ctx.mcpStartupTokens.toLocaleString('en-US')} tok</code>) is scored using the exact same formula with no hardcoded floor. <a href="/item/mcp-ainfo-dev">Open self-audit detail page</a></p>

    <h2>Stack auditor, checklist, and related entries</h2>
    <p>The <a href="/audit">local stack auditor</a> parses pasted configs and strips <code>env</code>, <code>headers</code>, authentication tokens, query strings, local OS paths, and private hostnames in your browser before you click to match sanitized descriptors against the snapshot via exact slug or registry ID, normalized URL, normalized package ID, or opt-in name-fuzzy lookup.</p>
    <p>Detail page checklists couple directly to the deterministic Efficiency (<code>40%</code>), Security (<code>35%</code>), and Ergonomics (<code>25%</code>) formulas as well as the <code>82</code> Estimated and <code>45</code> critical-finding caps. Neutral lower-token entries rank Tier 1 exact repository and curated provider matches ahead of Tier 2 keyword matches, accept zero paid placement, exclude opted-out, <code>under-review</code>, and uncontested high or critical flagged entries, and never trigger solely because of a contested security flag.</p>

    <p id="disputes"><a href="/dispute">Dispute a finding, request a re-scan, or opt out</a></p>
  </main>`;

  return renderDocument({
    title: 'Scoring and static heuristic methodology | ainfo.dev',
    description: 'Deterministic scoring weights, o200k_base tokenization, measured vs estimated rules, static security patterns, and curated official repository criteria.',
    canonical: 'https://ainfo.dev/methodology',
    navLinksHtml: `<a href="/">Back to registry</a>
        <a href="/audit">Audit stack</a>
        <a href="/dispute">Dispute</a>
        <a href="/#waitlist">Waitlist</a>`,
    mainHtml,
    ctx,
  });
}

export function renderDisputeHtml(
  ctx: SiteContext,
  prefill?: { slug?: string; version?: string; source?: string },
): string {
  const baseRepo = (ctx.githubRepoUrl || GITHUB_REPO_URL).replace(/\/+$/, '');
  const buildDisputeUrl = (requestType: string) => {
    const params = new URLSearchParams({
      template: 'dispute-or-rescan.yml',
      request_type: requestType,
    });
    if (prefill?.slug) {
      params.set('slug', prefill.slug);
      params.set('title', `[Dispute / Re-Scan]: ${prefill.slug}`);
    }
    if (prefill?.version) params.set('snapshot_version', prefill.version);
    if (prefill?.source) params.set('upstream_url', prefill.source);
    return safeUrl(`${baseRepo}/issues/new?${params.toString()}`);
  };
  const optOutParams = new URLSearchParams({
    template: 'opt-out-request.yml',
    request_category: 'Maintainer Opt-Out / Delisting',
  });
  const optOutTarget = prefill?.slug || prefill?.source || '';
  if (optOutTarget) {
    optOutParams.set('target_identifier', optOutTarget);
    optOutParams.set('title', `[Opt-Out / Removal]: ${optOutTarget}`);
  }

  const rescanHref = buildDisputeUrl('Request re-scan');
  const contestHref = buildDisputeUrl('Contest a finding / false positive');
  const optOutHref = safeUrl(`${baseRepo}/issues/new?${optOutParams.toString()}`);

  const prefillBox = prefill?.slug
    ? `<div class="note-box">
        Pre-filled context for <code>${escHtml(prefill.slug)}</code>${prefill.version ? ` (version <code>${escHtml(prefill.version)}</code>)` : ''}${prefill.source ? ` from <code>${escHtml(prefill.source)}</code>` : ''}.
      </div>`
    : '';

  const contactBlock = ctx.contactEmail
    ? `<p>For confidential security reports or DMCA 512 notices that should not appear in a public GitHub issue, email <a href="mailto:${escHtml(ctx.contactEmail)}">${escHtml(ctx.contactEmail)}</a>. Include the extension slug, snapshot version, upstream URL, and brief factual context.</p>`
    : `<p>Private operator email (<code>CONTACT_EMAIL</code>) is configured at launch. Include the extension slug, snapshot version, upstream URL, and brief factual context when contacting the maintainer.</p>`;

  const mainHtml = `<main id="main-content" class="prose-wrap" tabindex="-1">
    <div class="sub-label">Maintainer support and published target SLAs</div>
    <h1>Dispute, re-scan, and opt-out</h1>
    <p class="lead">Extension authors and maintainers can request a fresh crawl, contest a static heuristic finding, or opt out of indexing.</p>

    <div class="sla-row">
      <div><div class="sla-num">2 business days</div><div class="sla-lbl">Initial acknowledgment</div></div>
      <div><div class="sla-num">5 business days</div><div class="sla-lbl">Re-scan, review, or opt-out</div></div>
      <div><div class="sla-num">24 to 48 hours</div><div class="sla-lbl">Emergency suppression on verified notice</div></div>
    </div>

    ${prefillBox}

    <ul class="action-list">
      <li class="action-item">
        <h3>Request a re-scan</h3>
        <p>Updated your tool schemas, fixed an endpoint, or removed a flagged example? Request a fresh crawl for the next snapshot.</p>
        <a class="btn-outline" href="${rescanHref}" target="_blank" rel="noopener noreferrer">Open re-scan issue on GitHub</a>
      </li>
      <li class="action-item">
        <h3>Contest a finding or false positive</h3>
        <p>If a static pattern matched benign documentation or installer instructions, we mark the item <code>under-review</code> and mute disputed high/critical penalty styling while reviewing.</p>
        <a class="btn-outline" href="${contestHref}" target="_blank" rel="noopener noreferrer">Contest finding on GitHub</a>
      </li>
      <li class="action-item">
        <h3>Opt out, delisting, or DMCA</h3>
        <p>Opted-out entries are excluded from search, badges, <code>/mcp</code>, and <code>sitemap.xml</code>. Direct URLs return <code>410 Gone</code> ("Removed at maintainer request") with zero requester PII.</p>
        <a class="btn-outline" href="${optOutHref}" target="_blank" rel="noopener noreferrer">Request opt-out on GitHub</a>
      </li>
    </ul>

    <h2>Private email channel</h2>
    ${contactBlock}
  </main>`;

  return renderDocument({
    title: 'Dispute, re-scan, and opt-out | ainfo.dev',
    description: 'Request an extension re-scan, contest a static heuristic finding, or request indexing opt-out or DMCA removal with published response SLAs.',
    canonical: 'https://ainfo.dev/dispute',
    navLinksHtml: `<a href="/">Back to registry</a>
        <a href="/audit">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <a href="/#waitlist">Waitlist</a>`,
    mainHtml,
    ctx,
  });
}

export function renderPrivacyHtml(ctx: SiteContext): string {
  const contactPart = ctx.contactEmail
    ? `<a href="mailto:${escHtml(ctx.contactEmail)}">${escHtml(ctx.contactEmail)}</a>`
    : 'the operator email configured at launch (<code>CONTACT_EMAIL</code>)';
  const postalPart = ctx.postalAddress
    ? `<p>Operator mailing address: <code>${escHtml(ctx.postalAddress)}</code>.</p>`
    : '';

  const mainHtml = `<main id="main-content" class="prose-wrap" tabindex="-1">
    <div class="sub-label">GDPR Art. 13 and CCPA/CPRA Notice, zero tracking cookies</div>
    <h1>Privacy Policy</h1>
    <p class="lead">Zero analytics cookies, zero ad trackers, and zero personal data sold or shared for cross-context behavioral advertising.</p>

    <h2>Stack auditor (/audit)</h2>
    <p>When you use <a href="/audit">Stack auditor</a>, pasted configurations and local JSON files are parsed and stripped strictly inside your browser using an allowlist before you click to send anything. Fields such as <code>env</code>, <code>headers</code>, authentication tokens, URL query strings and fragments, local filesystem paths, and private or local hostnames stay in your browser.</p>
    <p>Pasted configs, sanitized previews, and audit results live only in <strong>volatile JavaScript memory</strong> and are cleared on tab close or Clear input (zero cookies, zero <code>sessionStorage</code>, zero <code>IndexedDB</code>, and zero URL parameters; <code>ainfo-theme</code> remains the sole <code>localStorage</code> key). The same-origin <code>POST /api/v1/audit-match</code> endpoint performs zero server persistence or request-body logging, returns <code>Cache-Control: no-store</code> and <code>Referrer-Policy: no-referrer</code>, and is protected by the daily-rotating HMAC-SHA256 rate limiter.</p>

    <h2>Rate limiting (volatile memory only)</h2>
    <p>To protect the free API from abuse (GDPR Art. 6(1)(f)), client IPs are hashed with a <strong>daily-rotating HMAC-SHA256 secret stored only in volatile RAM</strong> and evicted within <code>24 hours</code>. Raw IPs and hashed keys are never written to disk or application logs.</p>

    <h2>Optional waitlist (Double Opt-In)</h2>
    <p>If you choose to join the Pro / CI GitHub Action waitlist (GDPR Art. 6(1)(a)), we store only your email address, optional use case, consent timestamp/snapshot, and SHA-256-hashed verification tokens in a separate private store, never inside the public catalog snapshot.</p>
    <p>We do <strong>not</strong> sell or share your personal information for cross-context behavioral advertising.</p>

    <h2>Retention schedule</h2>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Data category</th><th>Retention TTL</th><th>Location</th></tr></thead>
        <tbody>
          <tr><td>Pasted config and sanitized /audit-match requests</td><td class="mono">0 ms persisted</td><td>Volatile memory only</td></tr>
          <tr><td>Rate-limit HMAC keys</td><td class="mono">24 hours or less</td><td>Volatile memory only</td></tr>
          <tr><td>Unconfirmed waitlist (<code>pending_doi</code>)</td><td class="mono">7 days</td><td>Private waitlist store</td></tr>
          <tr><td>Confirmed waitlist</td><td class="mono">Launch + 90 days</td><td>Private waitlist store</td></tr>
          <tr><td>Unsubscribe suppression hash</td><td class="mono">30 days</td><td>Private waitlist store</td></tr>
          <tr><td>Public catalog snapshots (<code>releases/*</code>)</td><td class="mono">30 days</td><td>Public GCS (zero PII)</td></tr>
        </tbody>
      </table>
    </div>

    <h2>Your rights and erasure</h2>
    <p>You may request access, correction, deletion, or withdraw consent anytime via ${contactPart} (target <strong>5 business days</strong>, max 30 days) or the one-click unsubscribe link in every waitlist email.</p>
    ${postalPart}
  </main>`;

  return renderDocument({
    title: 'Privacy Policy | ainfo.dev',
    description: 'GDPR Art. 13 and CCPA/CPRA privacy notice for ainfo.dev: zero tracking cookies, volatile HMAC rate limiting, and Double Opt-In waitlist retention.',
    canonical: 'https://ainfo.dev/privacy',
    navLinksHtml: `<a href="/">Back to registry</a>
        <a href="/audit">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <a href="/#waitlist">Waitlist</a>`,
    mainHtml,
    ctx,
  });
}

export function renderTermsHtml(ctx: SiteContext): string {
  const searchLimit = `${RATE_LIMITS.searchPerMin} req/min`;
  const stackLimit = `${RATE_LIMITS.checkStackPerMin} req/min`;
  const mcpLimit = `${RATE_LIMITS.mcpPerMin} req/min`;
  const badgeLimit = `${RATE_LIMITS.badgePerMin} req/min`;
  const waitlistLimit = `${RATE_LIMITS.waitlistPerHour} req/hr`;

  const contactText = ctx.contactEmail
    ? `<a href="mailto:${escHtml(ctx.contactEmail)}">${escHtml(ctx.contactEmail)}</a>`
    : '<code>CONTACT_EMAIL</code> (configured at launch)';
  const postalText = ctx.postalAddress ? ` / ${escHtml(ctx.postalAddress)}` : '';

  const mainHtml = `<main id="main-content" class="prose-wrap" tabindex="-1">
    <div class="sub-label">Informational heuristic service, terms and disclaimers</div>
    <h1>Terms and Disclaimers</h1>
    <p class="lead">Plain-English boundaries for using the ainfo.dev registry, REST API, SVG badges, and Remote MCP.</p>

    <h2>As-is and non-audit disclaimer</h2>
    <p>All scores, token counts, cost estimates, and static pattern flags are provided <strong>"as is" without warranty of any kind</strong>. ainfo.dev is an independent informational heuristic project, not a security audit, certification, penetration test, or legal advice.</p>

    <h2>Untrusted third-party data</h2>
    <p>Descriptions and tool definitions originate from public third-party registries and repositories. Humans and autonomous agents must treat third-party metadata as <strong>untrusted data</strong> and inspect upstream source code before installing or executing any extension.</p>

    <h2>Stack auditor, checklist, and related entries</h2>
    <p>Results in <a href="/audit">/audit</a>, "How to improve this score" checklists, and "Related lower-token entries" are automated informational metadata matches from a static point-in-time snapshot. They are not endorsements, drop-in compatibility warranties, or security certifications. Always inspect upstream source code and verify feature parity before switching or installing extensions.</p>

    <h2 id="no-resale">No resale and rate limits</h2>
    <p id="rate-limits">Free use and README SVG badge embeds are welcome. Do not scrape, bulk-redistribute, or resell raw upstream GitHub or MCP Registry datasets from ainfo.dev. Default limits: <code>${escHtml(searchLimit)}</code> (search, items, stats), <code>${escHtml(mcpLimit)}</code> (<code>/mcp</code>), <code>${escHtml(stackLimit)}</code> (<code>check-stack</code> and same-origin <code>audit-match</code>), <code>${escHtml(badgeLimit)}</code> (badges), and <code>${escHtml(waitlistLimit)}</code> (waitlist).</p>

    <h2 id="dmca">DMCA 512 contact and non-affiliation</h2>
    <p>To submit a copyright takedown notice under 17 U.S.C. 512(c)(3), contact the designated agent via ${contactText}${postalText} or visit <a href="/dispute">Dispute / Opt-Out</a>.</p>
    <p>Plain-text configuration format references on /audit identify compatibility strictly under nominative fair use: Claude and Claude Code (Anthropic, PBC), Cursor (Anysphere, Inc.), Google Antigravity (Google LLC), Windsurf (Cognition AI, Inc.), and VS Code / GitHub Copilot (Microsoft Corp. / GitHub, Inc.).</p>
    <p>${escHtml(NON_AFFILIATION_NOTICE)}</p>
  </main>`;

  return renderDocument({
    title: 'Terms and Disclaimers | ainfo.dev',
    description: 'Terms of use, as-is heuristic disclaimers, untrusted third-party metadata warning, published rate limits, and DMCA 512 agent details for ainfo.dev.',
    canonical: 'https://ainfo.dev/terms',
    navLinksHtml: `<a href="/">Back to registry</a>
        <a href="/audit">Audit stack</a>
        <a href="/methodology">Methodology</a>
        <a href="/#waitlist">Waitlist</a>`,
    mainHtml,
    ctx,
  });
}

export function renderStatusHtml(params: {
  status: 400 | 404 | 410 | 503;
  title: string;
  message: string;
  detail?: string;
  ctaHref?: string;
  ctaLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  ctx: SiteContext;
}): string {
  const tagCls = params.status === 503 ? ' warn' : '';
  const tagLabel =
    params.status === 410
      ? 'HTTP 410 Gone'
      : params.status === 404
        ? 'HTTP 404 Not found'
        : params.status === 503
          ? 'HTTP 503 Unavailable'
          : 'HTTP 400 Bad request';

  const ctaHref = safeUrl(params.ctaHref || '/');
  const ctaLabel = params.ctaLabel || 'Browse registry';
  const secondaryHtml =
    params.secondaryHref && params.secondaryLabel
      ? `<a class="btn-secondary" href="${safeUrl(params.secondaryHref)}">${escHtml(params.secondaryLabel)}</a>`
      : '';
  const detailHtml = params.detail ? `<p>${escHtml(params.detail)}</p>` : '';

  const mainHtml = `<main id="main-content" class="status-main" tabindex="-1">
    <article class="status-card">
      <div class="code-tag${tagCls}">${escHtml(tagLabel)}</div>
      <h1>${escHtml(params.title)}</h1>
      <p>${escHtml(params.message)}</p>
      ${detailHtml}
      <div class="status-actions">
        <a class="btn-primary" href="${ctaHref}">${escHtml(ctaLabel)}</a>
        ${secondaryHtml}
      </div>
    </article>
  </main>`;

  return renderDocument({
    title: `${params.title} | ainfo.dev`,
    description: params.message,
    noindex: true,
    navLinksHtml: '<a href="/methodology">Methodology</a>',
    mainHtml,
    ctx: params.ctx,
  });
}

export function renderWaitlistStatusHtml(params: {
  kind:
    | 'confirmed'
    | 'confirm-invalid'
    | 'confirm-expired'
    | 'unsubscribed'
    | 'unsubscribe-invalid';
  ctx: SiteContext;
}): string {
  const map: Record<
    typeof params.kind,
    { tag: string; cls: string; title: string; message: string; a1: [string, string]; a2: [string, string] }
  > = {
    confirmed: {
      tag: 'HTTP 200 Confirmed',
      cls: ' ok',
      title: 'Email confirmed',
      message:
        'You are on the ainfo.dev Pro / CI GitHub Action waitlist. We only email about launch updates, and every email includes a one-click unsubscribe link.',
      a1: ['Browse registry', '/'],
      a2: ['Privacy Policy', '/privacy'],
    },
    'confirm-invalid': {
      tag: 'HTTP 400 Invalid link',
      cls: ' warn',
      title: 'Confirmation link not recognized',
      message:
        'This confirmation link is invalid or malformed. Submit your email again on the waitlist form for a new link.',
      a1: ['Return to waitlist', '/#waitlist'],
      a2: ['Browse registry', '/'],
    },
    'confirm-expired': {
      tag: 'HTTP 410 Link expired',
      cls: ' warn',
      title: 'Confirmation link invalid or expired',
      message:
        'Confirmation links expire after 7 days or may already have been used. Submit your email again for a new link.',
      a1: ['Return to waitlist', '/#waitlist'],
      a2: ['Browse registry', '/'],
    },
    unsubscribed: {
      tag: 'HTTP 200 Unsubscribed',
      cls: ' ok',
      title: 'You have been unsubscribed',
      message:
        'Your email has been removed from the waitlist. We keep a minimal suppression hash for 30 days to prevent accidental re-emailing, then delete it. To request immediate erasure, visit our Privacy Policy.',
      a1: ['Browse registry', '/'],
      a2: ['Privacy Policy', '/privacy'],
    },
    'unsubscribe-invalid': {
      tag: 'HTTP 400 Invalid link',
      cls: ' warn',
      title: 'Unsubscribe link not recognized',
      message:
        'This link is invalid or expired. If you still need removal, use the email contact listed in our Privacy Policy.',
      a1: ['Privacy Policy', '/privacy'],
      a2: ['Browse registry', '/'],
    },
  };

  const view = map[params.kind];
  const mainHtml = `<main id="main-content" class="status-main" tabindex="-1">
    <article class="status-card">
      <div class="code-tag${view.cls}">${escHtml(view.tag)}</div>
      <h1>${escHtml(view.title)}</h1>
      <p>${escHtml(view.message)}</p>
      <div class="status-actions">
        <a class="btn-primary" href="${safeUrl(view.a1[1])}">${escHtml(view.a1[0])}</a>
        <a class="btn-secondary" href="${safeUrl(view.a2[1])}">${escHtml(view.a2[0])}</a>
      </div>
    </article>
  </main>`;

  return renderDocument({
    title: `${view.title} | ainfo.dev`,
    description: view.message,
    noindex: true,
    navLinksHtml: '<a href="/methodology">Methodology</a>',
    mainHtml,
    ctx: params.ctx,
  });
}
