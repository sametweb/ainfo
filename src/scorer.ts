import type { ExtensionKind, Grade, SecurityFinding, ToolSummary } from './types.js';

export const GENERIC_COLLISION_TOOL_NAMES = new Set([
  'search',
  'query',
  'fetch',
  'get',
  'list',
  'create',
  'update',
  'delete',
  'read_file',
  'write_file',
  'edit_file',
  'list_files',
  'run_command',
  'execute',
  'get_issue',
  'create_issue',
  'list_issues',
  'get_user',
  'list_projects',
  'send_message',
]);

export function computeEfficiencyScore(kind: ExtensionKind, startupTokens: number, activationTokens: number): number {
  if (kind === 'mcp') {
    // MCP tool schemas are injected on EVERY turn (startupTokens)
    if (startupTokens <= 350) return 100;
    if (startupTokens <= 700) return 90;
    if (startupTokens <= 1500) return 78;
    if (startupTokens <= 3000) return 64;
    if (startupTokens <= 6000) return 48;
    if (startupTokens <= 12000) return 32;
    return Math.max(10, Math.round(30 - (startupTokens - 12000) / 2000));
  }

  // Skills / Agents / Plugins use progressive disclosure:
  // Startup cost = metadata (name + description); Activation cost = full SKILL.md body
  let score = 100;
  if (startupTokens > 80) score -= Math.min(25, Math.round((startupTokens - 80) / 10));
  if (activationTokens > 5000) score -= 30;
  else if (activationTokens > 3000) score -= 18;
  else if (activationTokens > 1500) score -= 10;
  else if (activationTokens > 800) score -= 4;
  return Math.max(15, Math.min(100, score));
}

export function computeErgonomicsScore(
  kind: ExtensionKind,
  toolCount: number,
  collisionTools: string[],
  hasDescription: boolean,
  hasSourceUrl: boolean,
  activationTokens: number,
): number {
  let score = 78;

  if (hasDescription) score += 8;
  else score -= 10;

  if (hasSourceUrl) score += 6;
  else score -= 6;

  if (kind === 'mcp') {
    if (toolCount > 60) score -= 35;
    else if (toolCount > 35) score -= 22;
    else if (toolCount > 20) score -= 12;
    else if (toolCount >= 2 && toolCount <= 12) score += 8;
    else if (toolCount === 1) score += 4;
    else if (toolCount === 0) score -= 8;
  } else {
    // Approaching 24 KB (~6,500 tokens) rule truncation cap
    if (activationTokens > 5800) score -= 20;
    else if (activationTokens > 0 && activationTokens <= 2000) score += 6;
  }

  score -= Math.min(24, collisionTools.length * 6);
  return Math.max(10, Math.min(100, Math.round(score)));
}

export function scoreToGrade(score: number): Grade {
  if (score >= 94) return 'A+';
  if (score >= 86) return 'A';
  if (score >= 74) return 'B';
  if (score >= 62) return 'C';
  if (score >= 48) return 'D';
  return 'F';
}

export function computeScores(params: {
  kind: ExtensionKind;
  startupTokens: number;
  activationTokens: number;
  tools: ToolSummary[];
  securityScore: number;
  findings: SecurityFinding[];
  hasDescription: boolean;
  hasSourceUrl: boolean;
  estimated?: boolean;
}): {
  efficiencyScore: number;
  ergonomicsScore: number;
  overallScore: number;
  grade: Grade;
  collisionTools: string[];
  verdict: string;
} {
  const collisionTools = params.tools
    .filter((t) => GENERIC_COLLISION_TOOL_NAMES.has(t.name.toLowerCase()))
    .map((t) => t.name);

  const efficiencyScore = computeEfficiencyScore(
    params.kind,
    params.startupTokens,
    params.activationTokens,
  );
  const ergonomicsScore = computeErgonomicsScore(
    params.kind,
    params.tools.length,
    collisionTools,
    params.hasDescription,
    params.hasSourceUrl,
    params.activationTokens,
  );

  // Weighted composite: Efficiency 40%, Security 35%, Ergonomics 25%
  let overallScore = Math.round(
    efficiencyScore * 0.4 + params.securityScore * 0.35 + ergonomicsScore * 0.25,
  );

  // Unprobed / estimated MCPs cannot earn Grade A or A+ (capped at 82 / Grade B)
  if (params.estimated) {
    overallScore = Math.min(overallScore, 82);
  }

  // Critical security finding caps overall score at 45 (Grade F)
  if (params.findings.some((f) => f.severity === 'critical')) {
    overallScore = Math.min(overallScore, 45);
  }

  const grade = scoreToGrade(overallScore);

  let verdict = 'Moderate context footprint in this static snapshot.';
  if (params.findings.some((f) => f.severity === 'critical')) {
    verdict = 'Critical-tier static pattern matched (may be a false positive) — inspect upstream source before use.';
  } else if (params.kind === 'mcp' && params.startupTokens >= 8000) {
    verdict = `High startup token footprint (${params.startupTokens.toLocaleString('en-US')} tok/turn) — consider selective or lazy loading.`;
  } else if (params.kind === 'mcp' && params.startupTokens <= 1500 && params.securityScore >= 85) {
    verdict = 'Low startup token footprint with no flagged static patterns in this snapshot.';
  } else if (params.kind !== 'mcp' && params.startupTokens <= 90 && params.activationTokens <= 2500) {
    verdict = 'Progressive-disclosure footprint with compact startup metadata.';
  } else if (params.kind !== 'mcp' && params.activationTokens > 5500) {
    verdict = 'Large activation body — consider splitting references to reduce context usage.';
  }

  return {
    efficiencyScore,
    ergonomicsScore,
    overallScore,
    grade,
    collisionTools,
    verdict,
  };
}

/**
 * Normalizes legacy baseline snapshot verdict strings to neutral heuristic wording.
 */
export function sanitizeLegacyVerdict(
  verdict: string,
  rec: { kind: ExtensionKind; startupTokens: number },
): string {
  const v = (verdict || '').trim();
  if (!v) return 'Moderate context footprint in this static snapshot.';

  if (/critical security|prompt-injection risk detected/i.test(v)) {
    return 'Critical-tier static pattern matched (may be a false positive) — inspect upstream source before use.';
  }
  if (/heavy context hog/i.test(v)) {
    return `High startup token footprint (${rec.startupTokens.toLocaleString('en-US')} tok/turn) — consider selective or lazy loading.`;
  }
  if (/safe to keep enabled globally|ultra-lean, agent-friendly mcp/i.test(v)) {
    return 'Low startup token footprint with no flagged static patterns in this snapshot.';
  }
  if (/clean progressive-disclosure skill/i.test(v)) {
    return 'Progressive-disclosure footprint with compact startup metadata.';
  }
  if (/large instruction body/i.test(v)) {
    return 'Large activation body — consider splitting references to reduce context usage.';
  }
  if (/balanced context footprint and clean architecture/i.test(v)) {
    return 'Moderate context footprint in this static snapshot.';
  }
  if (/malicious|backdoor|compromised|risk detected|unsafe/i.test(v)) {
    return 'Static heuristic pattern matched in this snapshot — inspect upstream source before use.';
  }
  return v;
}
