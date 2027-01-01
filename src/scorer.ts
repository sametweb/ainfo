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

export const EFFICIENCY_WEIGHT = 0.4;
export const SECURITY_WEIGHT = 0.35;
export const ERGONOMICS_WEIGHT = 0.25;

export const ESTIMATED_SCORE_CAP = 82;
export const CRITICAL_SCORE_CAP = 45;

export const COLLISION_PENALTY_PER_TOOL = 6;
export const COLLISION_PENALTY_CAP = 24;

export const MCP_EFFICIENCY_TIERS = [
  { maxTokens: 350, score: 100 },
  { maxTokens: 700, score: 90 },
  { maxTokens: 1500, score: 78 },
  { maxTokens: 3000, score: 64 },
  { maxTokens: 6000, score: 48 },
  { maxTokens: 12000, score: 32 },
] as const;

export const SKILL_ACTIVATION_PENALTIES = [
  { minExclusive: 5000, penalty: 30 },
  { minExclusive: 3000, penalty: 18 },
  { minExclusive: 1500, penalty: 10 },
  { minExclusive: 800, penalty: 4 },
] as const;

export const SKILL_TRUNCATION_THRESHOLD = 5800;
export const SKILL_TRUNCATION_ERGONOMICS_PENALTY = 20;

export const MCP_TOOL_COUNT_PENALTIES = [
  { minExclusive: 60, penalty: 35 },
  { minExclusive: 35, penalty: 22 },
  { minExclusive: 20, penalty: 12 },
] as const;

export const MISSING_DESCRIPTION_ERGONOMICS_SWING = 18;
export const MISSING_SOURCE_URL_ERGONOMICS_SWING = 12;

const GRADE_RANKS: Record<Grade, number> = {
  F: 0,
  D: 1,
  C: 2,
  B: 3,
  A: 4,
  'A+': 5,
};

export function gradeRank(grade: Grade): number {
  return GRADE_RANKS[grade] ?? 0;
}

export function computeEfficiencyScore(kind: ExtensionKind, startupTokens: number, activationTokens: number): number {
  if (kind === 'mcp') {
    // MCP tool schemas are injected on EVERY turn (startupTokens)
    for (const tier of MCP_EFFICIENCY_TIERS) {
      if (startupTokens <= tier.maxTokens) return tier.score;
    }
    return Math.max(10, Math.round(30 - (startupTokens - 12000) / 2000));
  }

  // Skills / Agents / Plugins use progressive disclosure:
  // Startup cost = metadata (name + description); Activation cost = full SKILL.md body
  let score = 100;
  if (startupTokens > 80) score -= Math.min(25, Math.round((startupTokens - 80) / 10));
  for (const tier of SKILL_ACTIVATION_PENALTIES) {
    if (activationTokens > tier.minExclusive) {
      score -= tier.penalty;
      break;
    }
  }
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
  else score -= MISSING_DESCRIPTION_ERGONOMICS_SWING - 8;

  if (hasSourceUrl) score += 6;
  else score -= MISSING_SOURCE_URL_ERGONOMICS_SWING - 6;

  if (kind === 'mcp') {
    let toolCountPenalty = 0;
    for (const tier of MCP_TOOL_COUNT_PENALTIES) {
      if (toolCount > tier.minExclusive) {
        toolCountPenalty = tier.penalty;
        break;
      }
    }
    if (toolCountPenalty > 0) score -= toolCountPenalty;
    else if (toolCount >= 2 && toolCount <= 12) score += 8;
    else if (toolCount === 1) score += 4;
    else if (toolCount === 0) score -= 8;
  } else {
    // Approaching 24 KB (~6,500 tokens) rule truncation cap
    if (activationTokens > SKILL_TRUNCATION_THRESHOLD) score -= SKILL_TRUNCATION_ERGONOMICS_PENALTY;
    else if (activationTokens > 0 && activationTokens <= 2000) score += 6;
  }

  score -= Math.min(COLLISION_PENALTY_CAP, collisionTools.length * COLLISION_PENALTY_PER_TOOL);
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
    efficiencyScore * EFFICIENCY_WEIGHT +
      params.securityScore * SECURITY_WEIGHT +
      ergonomicsScore * ERGONOMICS_WEIGHT,
  );

  // Unprobed / estimated MCPs cannot earn Grade A or A+ (capped at 82 / Grade B)
  if (params.estimated) {
    overallScore = Math.min(overallScore, ESTIMATED_SCORE_CAP);
  }

  // Critical security finding caps overall score at 45 (Grade F)
  if (params.findings.some((f) => f.severity === 'critical')) {
    overallScore = Math.min(overallScore, CRITICAL_SCORE_CAP);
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
