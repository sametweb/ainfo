import type { ExtensionRecord, Grade } from '../types.js';

const LEFT_LABEL = 'ainfo.dev';
const LEFT_FILL = '#1E293B';
const NEUTRAL_FILL = '#475569';

function gradeColor(grade: Grade): string {
  switch (grade) {
    case 'A+':
    case 'A':
      return '#047857';
    case 'B':
      return '#1D4ED8';
    case 'C':
      return '#B45309';
    case 'D':
      return '#C2410C';
    default:
      return '#B91C1C';
  }
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildBadgeSvg(rightLabel: string, rightColor: string): string {
  const leftW = 68;
  const rightW = Math.max(106, Math.round(rightLabel.length * 6.8 + 18));
  const totalW = leftW + rightW;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${escapeXml(LEFT_LABEL)}: ${escapeXml(rightLabel)}">
  <clipPath id="r"><rect width="${totalW}" height="20" rx="4" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftW}" height="20" fill="${LEFT_FILL}"/>
    <rect x="${leftW}" width="${rightW}" height="20" fill="${escapeXml(rightColor)}"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="600">
    <text x="${leftW / 2}" y="14">${escapeXml(LEFT_LABEL)}</text>
    <text x="${leftW + rightW / 2}" y="14">${escapeXml(rightLabel)}</text>
  </g>
</svg>`;
}

export function renderStatusBadgeSvg(label: string, color = NEUTRAL_FILL): string {
  return buildBadgeSvg(label, color);
}

export function renderBadgeSvg(rec: ExtensionRecord | null): string {
  if (!rec) {
    return renderStatusBadgeSvg('not indexed', NEUTRAL_FILL);
  }

  const formattedTokens = rec.startupTokens.toLocaleString('en-US');
  const tokLabel = rec.estimated ? `~${formattedTokens} tok (est.)` : `${formattedTokens} tok`;
  const gradeLabel = `Grade ${rec.grade}`;
  const right = `${tokLabel}  ${gradeLabel}`;
  const color = gradeColor(rec.grade);

  return buildBadgeSvg(right, color);
}
