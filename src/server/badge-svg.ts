import type { ExtensionRecord, Grade } from '../types.js';

function gradeColor(grade: Grade): string {
  switch (grade) {
    case 'A+':
    case 'A':
      return '#10B981';
    case 'B':
      return '#3B82F6';
    case 'C':
      return '#F59E0B';
    case 'D':
      return '#F97316';
    default:
      return '#EF4444';
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderBadgeSvg(rec: ExtensionRecord | null): string {
  const left = 'ainfo.dev';
  const right = rec
    ? `${rec.startupTokens.toLocaleString('en-US')} tok · Grade ${rec.grade}`
    : 'not indexed';
  const color = rec ? gradeColor(rec.grade) : '#64748B';

  const leftW = 68;
  const rightW = Math.max(106, right.length * 6.8 + 18);
  const totalW = Math.round(leftW + rightW);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${escapeXml(left)}: ${escapeXml(right)}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".08"/>
    <stop offset="1" stop-opacity=".15"/>
  </linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="20" rx="4" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftW}" height="20" fill="#0F172A"/>
    <rect x="${leftW}" width="${Math.round(rightW)}" height="20" fill="${color}"/>
    <rect width="${totalW}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="600">
    <text x="${leftW / 2}" y="14">${escapeXml(left)}</text>
    <text x="${leftW + rightW / 2}" y="14">${escapeXml(right)}</text>
  </g>
</svg>`;
}
