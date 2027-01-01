import {
  extractFromArgs,
  extractGitHubRepo,
  normalizePackageId,
  sanitizePublicUrl,
} from './audit-sanitizer.js';
import {
  COLLISION_PENALTY_CAP,
  COLLISION_PENALTY_PER_TOOL,
  CRITICAL_SCORE_CAP,
  EFFICIENCY_WEIGHT,
  ERGONOMICS_WEIGHT,
  ESTIMATED_SCORE_CAP,
  MCP_EFFICIENCY_TIERS,
  MCP_TOOL_COUNT_PENALTIES,
  MISSING_DESCRIPTION_ERGONOMICS_SWING,
  MISSING_SOURCE_URL_ERGONOMICS_SWING,
  SECURITY_WEIGHT,
  SKILL_ACTIVATION_PENALTIES,
  SKILL_TRUNCATION_ERGONOMICS_PENALTY,
  SKILL_TRUNCATION_THRESHOLD,
  computeEfficiencyScore,
  gradeRank,
  scoreToGrade,
} from './scorer.js';
import {
  BUNDLED_SCRIPTS_PENALTY,
  DECLARED_LICENSE_BONUS,
  INSECURE_HTTP_PENALTY,
  LOCAL_STDIO_PENALTY,
  REMOTE_HTTPS_BONUS,
  RISK_PATTERN_PENALTIES,
} from './security.js';
import type { ExtensionRecord, ImprovementChecklist, ImprovementStep } from './types.js';

export const RELATED_TRIGGER_TOKENS = 1500;
export const RELATED_LIMIT_ITEM_PAGE = 4;
export const RELATED_LIMIT_AUDIT_ROW = 2;

export const NON_SPECIFIC_HUB_HOSTS = new Set<string>(['registry.modelcontextprotocol.io']);
export const NON_SPECIFIC_GITHUB_REPOS = new Set<string>(['modelcontextprotocol/registry']);

export const CURATED_PROVIDER_CROSS_MAP: Readonly<Record<string, readonly string[]>> = {
  'com.anthropic': ['anthropics'],
  'com.cloudflare': ['cloudflare'],
  'com.google': ['google'],
  'com.vercel': ['vercel-labs'],
  'dev.expo': ['expo'],
  'com.stripe': ['stripe'],
  'com.github': ['github'],
  'com.supabase': ['supabase'],
  'com.firebase': ['firebase'],
  'com.openai': ['openai'],
  'com.microsoft': ['microsoft'],
  'io.prisma': ['prisma'],
  'io.sentry': ['getsentry'],
};

export const GENERIC_PROVIDER_DENYLIST = new Set<string>([
  'github',
  'io.github',
  'mcp',
  'server',
  'org',
  'com',
  'dev',
  'app',
  'ai',
]);

const STOPWORDS_AND_GENERIC_WORDS = new Set<string>([
  // Generic extension terms
  'mcp',
  'server',
  'servers',
  'skill',
  'skills',
  'plugin',
  'plugins',
  'agent',
  'agents',
  'tool',
  'tools',
  'api',
  'cli',
  'http',
  'https',
  'stdio',
  'remote',
  'local',
  'official',
  'model',
  'context',
  'protocol',
  'markdown',
  'bundle',
  'live',
  'verified',
  'lean',
  'heavy',
  'estimated',
  'self',
  'measured',
  'code',
  'data',
  'file',
  'files',
  // Common English stopwords & generic software tokens
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'you',
  'are',
  'was',
  'will',
  'can',
  'use',
  'using',
  'into',
  'onto',
  'about',
  'more',
  'all',
  'any',
  'not',
  'but',
  'out',
  'via',
  'per',
  'has',
  'have',
  'had',
  'its',
  'their',
  'our',
  'when',
  'where',
  'which',
  'who',
  'how',
  'what',
  'why',
  'also',
  'only',
  'just',
  'most',
  'some',
  'such',
  'than',
  'then',
  'them',
  'they',
  'were',
  'been',
  'being',
  'over',
  'under',
  'between',
  'through',
  'before',
  'after',
  'above',
  'below',
  'each',
  'other',
  'both',
  'very',
  'like',
  'make',
  'get',
  'set',
  'run',
  'new',
  'app',
  'dev',
  'org',
  'com',
  'github',
  'json',
  'yaml',
  'xml',
  'html',
  'css',
  'src',
  'lib',
  'pkg',
  'npm',
  'npx',
  'uvx',
  'pip',
  'docker',
]);

function getContestedCodeSet(item: Pick<ExtensionRecord, 'reviewStatus'>): Set<string> {
  if (item.reviewStatus?.status !== 'under-review') {
    return new Set<string>();
  }
  return new Set(item.reviewStatus.findingCodes.map((c) => c.trim().toUpperCase()));
}

export function hasUncontestedHighOrCritical(item: ExtensionRecord): boolean {
  const contested = getContestedCodeSet(item);
  return item.findings.some(
    (f) => (f.severity === 'critical' || f.severity === 'high') && !contested.has(f.code.toUpperCase()),
  );
}

export function shouldShowRelatedLeaner(item: ExtensionRecord): boolean {
  if (item.startupTokens >= RELATED_TRIGGER_TOKENS || item.estimated === true) {
    return true;
  }

  if (item.grade === 'C' || item.grade === 'D' || item.grade === 'F') {
    if (item.reviewStatus?.status === 'under-review' && item.reviewStatus.findingCodes.length > 0) {
      const contested = getContestedCodeSet(item);
      let contestedPenaltySum = 0;
      let hasUncontestedCritical = false;

      for (const f of item.findings) {
        const code = f.code.toUpperCase();
        if (contested.has(code)) {
          if (code === 'INSECURE_HTTP_ENDPOINT') {
            contestedPenaltySum += INSECURE_HTTP_PENALTY;
          } else if (code === 'BUNDLED_SCRIPTS') {
            contestedPenaltySum += BUNDLED_SCRIPTS_PENALTY;
          } else {
            const rule = RISK_PATTERN_PENALTIES[code];
            if (rule) contestedPenaltySum += rule.penalty;
          }
        } else if (f.severity === 'critical') {
          hasUncontestedCritical = true;
        }
      }

      const securityWithoutContested = Math.min(100, item.securityScore + contestedPenaltySum);
      let hypotheticalScore = Math.round(
        item.efficiencyScore * EFFICIENCY_WEIGHT +
          securityWithoutContested * SECURITY_WEIGHT +
          item.ergonomicsScore * ERGONOMICS_WEIGHT,
      );
      if (item.estimated) {
        hypotheticalScore = Math.min(hypotheticalScore, ESTIMATED_SCORE_CAP);
      }
      if (hasUncontestedCritical) {
        hypotheticalScore = Math.min(hypotheticalScore, CRITICAL_SCORE_CAP);
      }

      const hypotheticalGrade = scoreToGrade(hypotheticalScore);
      if (gradeRank(hypotheticalGrade) >= gradeRank('B')) {
        return false;
      }
    }
    return true;
  }

  return false;
}

export function extractNormalizedRepo(sourceUrl?: string): string | null {
  if (!sourceUrl) return null;
  const repo = extractGitHubRepo(sourceUrl);
  if (!repo || NON_SPECIFIC_GITHUB_REPOS.has(repo)) {
    return null;
  }
  return repo;
}

export function extractNormalizedRemoteUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const res = sanitizePublicUrl(rawUrl);
  if (res.privateOffline || !res.urlOriginPath) {
    return null;
  }
  try {
    const parsed = new URL(res.urlOriginPath);
    if (NON_SPECIFIC_HUB_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
  } catch {
    return null;
  }
  return res.urlOriginPath;
}

function splitShellArgs(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < commandLine.length; i++) {
    const ch = commandLine[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

export function extractPackageIdsFromRecord(
  rec: Pick<ExtensionRecord, 'installCommand' | 'registryId'>,
): string[] {
  const out = new Set<string>();

  const installCmd = (rec.installCommand || '').trim();
  if (installCmd && !/^https?:\/\//i.test(installCmd)) {
    const firstLine = installCmd.split(/\r?\n/)[0]?.trim() || '';
    const tokens = splitShellArgs(firstLine);
    if (tokens.length > 0) {
      const cmd = tokens[0];
      const baseCmd = cmd
        .split(/[\\/]/)
        .pop()!
        .toLowerCase()
        .replace(/\.(?:exe|cmd|bat)$/i, '');

      if (
        baseCmd === 'npm' &&
        (tokens[1]?.toLowerCase() === 'install' || tokens[1]?.toLowerCase() === 'i')
      ) {
        const res = extractFromArgs('npx', tokens.slice(2));
        if (res.packageId) out.add(res.packageId);
      } else if (tokens.length > 1) {
        const res = extractFromArgs(cmd, tokens.slice(1));
        if (res.packageId) out.add(res.packageId);
      } else {
        const pkg = normalizePackageId(tokens[0]);
        if (pkg) out.add(pkg);
      }
    }
  }

  const regId = (rec.registryId || '').trim();
  if (regId.startsWith('@')) {
    const pkg = normalizePackageId(regId);
    if (pkg) out.add(pkg);
  }

  return Array.from(out);
}

export function extractRelatedKeywords(item: ExtensionRecord): string[] {
  const keywords: string[] = [];
  const seen = new Set<string>();

  const sources = [
    item.name || '',
    ...(Array.isArray(item.tags) ? item.tags : []),
    item.description || '',
  ];

  for (const src of sources) {
    const tokens = src.toLowerCase().split(/[^a-z0-9]+/);
    for (const tok of tokens) {
      if (tok.length < 3) continue;
      if (/^\d+$/.test(tok)) continue;
      if (STOPWORDS_AND_GENERIC_WORDS.has(tok)) continue;
      if (seen.has(tok)) continue;
      seen.add(tok);
      keywords.push(tok);
      if (keywords.length >= 4) {
        return keywords;
      }
    }
  }

  return keywords;
}

function getCanonicalVendorKey(provider: string): string | null {
  const p = provider.trim().toLowerCase();
  if (!p) return null;
  if (Object.prototype.hasOwnProperty.call(CURATED_PROVIDER_CROSS_MAP, p)) {
    return p;
  }
  for (const [rdns, owners] of Object.entries(CURATED_PROVIDER_CROSS_MAP)) {
    if (owners.includes(p)) {
      return rdns;
    }
  }
  return null;
}

export function getProviderMatchReason(
  source: Pick<ExtensionRecord, 'provider' | 'sourceUrl'>,
  candidate: Pick<ExtensionRecord, 'provider' | 'sourceUrl'>,
): 'same-repo' | 'same-provider' | null {
  const repoA = extractNormalizedRepo(source.sourceUrl);
  const repoB = extractNormalizedRepo(candidate.sourceUrl);
  if (repoA && repoB && repoA === repoB) {
    return 'same-repo';
  }

  const canonA = getCanonicalVendorKey(source.provider || '');
  const canonB = getCanonicalVendorKey(candidate.provider || '');
  if (canonA && canonB && canonA === canonB) {
    return 'same-provider';
  }

  const provA = (source.provider || '').trim().toLowerCase();
  const provB = (candidate.provider || '').trim().toLowerCase();
  if (
    provA &&
    provA === provB &&
    provA.length >= 3 &&
    !GENERIC_PROVIDER_DENYLIST.has(provA) &&
    provA.includes('.') === provB.includes('.')
  ) {
    if (provA.startsWith('io.github.') && provA.length <= 'io.github.'.length) {
      return null;
    }
    return 'same-provider';
  }

  return null;
}

function round1(val: number): number {
  return Math.round(val * 10 + (val >= 0 ? 1e-9 : -1e-9)) / 10;
}

export function computeImprovementChecklist(item: ExtensionRecord): ImprovementChecklist {
  const steps: ImprovementStep[] = [];
  const contestedCodes = getContestedCodeSet(item);

  const disputeParams = new URLSearchParams({ slug: item.slug });
  if (item.version) disputeParams.set('version', item.version);
  if (item.sourceUrl) disputeParams.set('source', item.sourceUrl);
  const disputeHref = `/dispute?${disputeParams.toString()}`;

  const hasUncontestedCritical = item.findings.some(
    (f) => f.severity === 'critical' && !contestedCodes.has(f.code.toUpperCase()),
  );
  const hasEstimatedCap = item.estimated === true;

  let capNotice: string | null = null;
  if (hasEstimatedCap && hasUncontestedCritical) {
    capNotice =
      `Overall score is capped at ${CRITICAL_SCORE_CAP} (Grade F) by an active critical static finding and at ${ESTIMATED_SCORE_CAP} (Grade B) by Estimated status. ` +
      `Lifting the ${ESTIMATED_SCORE_CAP} Estimated cap does not lift any active ${CRITICAL_SCORE_CAP} critical-finding cap.`;
  } else if (hasUncontestedCritical) {
    capNotice =
      `Overall score is capped at ${CRITICAL_SCORE_CAP} (Grade F) due to an uncontested critical static finding. ` +
      `Sub-score gains will not raise the headline grade until the finding is resolved or contested.`;
  } else if (hasEstimatedCap) {
    capNotice =
      `Overall score is capped at ${ESTIMATED_SCORE_CAP} (Grade B) because metrics are estimated from registry metadata. ` +
      `Lifting the ${ESTIMATED_SCORE_CAP} Estimated cap does not lift any active ${CRITICAL_SCORE_CAP} critical-finding cap.`;
  }

  // 1. Measurement cap (Estimated)
  if (hasEstimatedCap) {
    steps.push({
      id: 'lift-estimated-cap',
      category: 'measurement',
      title: 'Provide a live MCP endpoint or request a re-scan',
      detail:
        `Estimated entries from registry metadata are capped at ${ESTIMATED_SCORE_CAP} (Grade B). ` +
        `Expose unauthenticated read-only initialize and tools/list over HTTPS or request a re-scan. ` +
        `Lifting the ${ESTIMATED_SCORE_CAP} Estimated cap does not lift any active ${CRITICAL_SCORE_CAP} critical-finding cap.`,
      axisLabel: `Lifts ${ESTIMATED_SCORE_CAP} cap only`,
      categoryDelta: 0,
      estimatedOverallDelta: 0,
      cappedBy: 'estimated',
      status: 'actionable',
      actionHref: disputeHref,
      actionLabel: 'Request live probe',
    });
  }

  // 2. Security findings (contested vs actionable)
  const handledFindingCodes = new Set<string>();
  const skipInFindingLoop = new Set<string>([
    'DECLARED_LICENSE',
    'CURATED_OFFICIAL_REPO',
    'RECOGNIZED_NAMESPACE',
    'REMOTE_HTTPS_TRANSPORT',
    'LOCAL_STDIO_EXECUTION',
    'UTF8_BOM_PRESENT',
    'UTF8_BOM',
  ]);

  for (const finding of item.findings) {
    const code = finding.code.toUpperCase();
    if (handledFindingCodes.has(code) || skipInFindingLoop.has(code)) continue;
    handledFindingCodes.add(code);

    if (contestedCodes.has(code)) {
      const since = item.reviewStatus?.since || 'recent snapshot';
      steps.push({
        id: `under-review-${code.toLowerCase()}`,
        category: 'security',
        title: `Review pending for ${code}`,
        detail: `Finding under maintainer review since ${since}. Outcome pending.`,
        axisLabel: 'Pending review',
        categoryDelta: 0,
        estimatedOverallDelta: 0,
        status: 'under-review',
        actionHref: disputeHref,
        actionLabel: 'View dispute process',
      });
      continue;
    }

    if (code === 'INSECURE_HTTP_ENDPOINT') {
      steps.push({
        id: 'use-https-endpoint',
        category: 'security',
        title: 'Serve the remote MCP endpoint over HTTPS',
        detail: `Remote HTTP endpoints lose ${INSECURE_HTTP_PENALTY} Security points compared with HTTPS.`,
        axisLabel: `+${INSECURE_HTTP_PENALTY} Security`,
        categoryDelta: INSECURE_HTTP_PENALTY,
        estimatedOverallDelta: round1(INSECURE_HTTP_PENALTY * SECURITY_WEIGHT),
        status: 'actionable',
        actionHref: disputeHref,
        actionLabel: 'Request re-scan',
      });
      continue;
    }

    if (code === 'BUNDLED_SCRIPTS') {
      steps.push({
        id: 'review-bundled-scripts',
        category: 'security',
        title: 'Remove unnecessary helper scripts or keep them minimal',
        detail: `Pure markdown skills receive no script penalty; bundling scripts under scripts/ deducts ${BUNDLED_SCRIPTS_PENALTY} Security points.`,
        axisLabel: `+${BUNDLED_SCRIPTS_PENALTY} Security`,
        categoryDelta: BUNDLED_SCRIPTS_PENALTY,
        estimatedOverallDelta: round1(BUNDLED_SCRIPTS_PENALTY * SECURITY_WEIGHT),
        status: 'actionable',
      });
      continue;
    }

    const rule = RISK_PATTERN_PENALTIES[code];
    if (rule) {
      const overall = round1(rule.penalty * SECURITY_WEIGHT);
      const isCritical = rule.severity === 'critical';
      steps.push({
        id: `finding-${code.toLowerCase()}`,
        category: 'security',
        title: isCritical
          ? `Inspect or contest critical static match (${code})`
          : `Inspect or contest static match (${code})`,
        detail: isCritical
          ? `Static regex matched ${code} (-${rule.penalty} Security) and caps overall score at ${CRITICAL_SCORE_CAP} (Grade F). This may be a false positive in defensive docs or test fixtures. Inspect upstream source or contest via dispute.`
          : `Static regex matched ${code} (-${rule.penalty} Security). This may be a false positive in benign setup docs or installer guides. Inspect context or contest via dispute.`,
        axisLabel: isCritical
          ? `+${rule.penalty} Security and lifts ${CRITICAL_SCORE_CAP} cap`
          : `+${rule.penalty} Security`,
        categoryDelta: rule.penalty,
        estimatedOverallDelta: overall,
        cappedBy: isCritical ? 'critical' : undefined,
        status: 'actionable',
        actionHref: disputeHref,
        actionLabel: 'Contest finding',
      });
    }
  }

  // 3. Efficiency
  if (item.kind === 'mcp') {
    const leanCutoff = MCP_EFFICIENCY_TIERS[0].maxTokens;
    if (item.startupTokens > leanCutoff) {
      const currentEff = computeEfficiencyScore('mcp', item.startupTokens, item.activationTokens);
      let nextTier: (typeof MCP_EFFICIENCY_TIERS)[number] | null = null;
      for (let i = MCP_EFFICIENCY_TIERS.length - 1; i >= 0; i--) {
        if (MCP_EFFICIENCY_TIERS[i].score > currentEff) {
          nextTier = MCP_EFFICIENCY_TIERS[i];
          break;
        }
      }
      if (nextTier) {
        const delta = nextTier.score - currentEff;
        const overall = round1(delta * EFFICIENCY_WEIGHT);
        steps.push({
          id: 'reduce-mcp-startup-tokens',
          category: 'efficiency',
          title: `Trim tool schemas below ${nextTier.maxTokens.toLocaleString('en-US')} startup tokens`,
          detail:
            `Current startup footprint is ${item.startupTokens.toLocaleString('en-US')} tokens ` +
            `(about ${item.avgTokensPerTool} tokens per tool). Trim verbose descriptions or split optional tools ` +
            `to reach the ${nextTier.maxTokens.toLocaleString('en-US')}-token tier (${nextTier.score}/100 Efficiency).`,
          axisLabel: `+${delta} Efficiency`,
          categoryDelta: delta,
          estimatedOverallDelta: overall,
          status: 'actionable',
        });
      }
    }
  } else {
    if (item.startupTokens > 80) {
      const delta = Math.min(25, Math.round((item.startupTokens - 80) / 10));
      if (delta > 0) {
        steps.push({
          id: 'trim-skill-frontmatter',
          category: 'efficiency',
          title: 'Shorten frontmatter name and description to 80 tokens or fewer',
          detail:
            `Current idle metadata uses ${item.startupTokens.toLocaleString('en-US')} startup tokens. ` +
            `Keeping frontmatter at or below 80 tokens preserves progressive disclosure.`,
          axisLabel: `+${delta} Efficiency`,
          categoryDelta: delta,
          estimatedOverallDelta: round1(delta * EFFICIENCY_WEIGHT),
          status: 'actionable',
        });
      }
    }

    const lowestActivationTier = SKILL_ACTIVATION_PENALTIES[SKILL_ACTIVATION_PENALTIES.length - 1];
    if (item.activationTokens > lowestActivationTier.minExclusive) {
      let activePenalty = 0;
      for (const tier of SKILL_ACTIVATION_PENALTIES) {
        if (item.activationTokens > tier.minExclusive) {
          activePenalty = tier.penalty;
          break;
        }
      }
      if (activePenalty > 0) {
        steps.push({
          id: 'trim-skill-activation-body',
          category: 'efficiency',
          title: 'Split verbose reference sections into linked sub-files',
          detail:
            `Activation body uses ${item.activationTokens.toLocaleString('en-US')} tokens ` +
            `(Efficiency deducts at >800: -4, >1,500: -10, >3,000: -18, >5,000: -30). ` +
            `Moving examples and reference tables into linked files regains up to +${activePenalty} Efficiency.`,
          axisLabel: `+${activePenalty} Efficiency`,
          categoryDelta: activePenalty,
          estimatedOverallDelta: round1(activePenalty * EFFICIENCY_WEIGHT),
          status: 'actionable',
        });
      }
    }

    if (item.activationTokens > SKILL_TRUNCATION_THRESHOLD) {
      steps.push({
        id: 'avoid-rule-truncation-cap',
        category: 'ergonomics',
        title: `Keep activation body below ${SKILL_TRUNCATION_THRESHOLD.toLocaleString('en-US')} tokens`,
        detail:
          `Activation body exceeds ${SKILL_TRUNCATION_THRESHOLD.toLocaleString('en-US')} tokens, ` +
          `approaching the ~6,500-token (24 KB) rule truncation cap (-${SKILL_TRUNCATION_ERGONOMICS_PENALTY} Ergonomics).`,
        axisLabel: `+${SKILL_TRUNCATION_ERGONOMICS_PENALTY} Ergonomics`,
        categoryDelta: SKILL_TRUNCATION_ERGONOMICS_PENALTY,
        estimatedOverallDelta: round1(SKILL_TRUNCATION_ERGONOMICS_PENALTY * ERGONOMICS_WEIGHT),
        status: 'actionable',
      });
    }
  }

  // 4. Generic tool-name collisions
  if (item.collisionTools.length > 0) {
    const delta = Math.min(
      COLLISION_PENALTY_CAP,
      item.collisionTools.length * COLLISION_PENALTY_PER_TOOL,
    );
    const overall = round1(delta * ERGONOMICS_WEIGHT);
    steps.push({
      id: 'prefix-collision-tools',
      category: 'ergonomics',
      title: 'Add a provider prefix to generic tool names',
      detail:
        `Generic tool names (${item.collisionTools.join(', ')}) deduct ${COLLISION_PENALTY_PER_TOOL} Ergonomics points each ` +
        `(capped at ${COLLISION_PENALTY_CAP}). Namespace them with a provider prefix such as myservice_search.`,
      axisLabel: `+${delta} Ergonomics`,
      categoryDelta: delta,
      estimatedOverallDelta: overall,
      status: 'actionable',
    });
  }

  // 5. MCP tool count ergonomics
  if (item.kind === 'mcp' && item.toolCount > 20) {
    let penalty = 0;
    for (const tier of MCP_TOOL_COUNT_PENALTIES) {
      if (item.toolCount > tier.minExclusive) {
        penalty = tier.penalty;
        break;
      }
    }
    if (penalty > 0) {
      steps.push({
        id: 'consolidate-mcp-tools',
        category: 'ergonomics',
        title: 'Consolidate overlapping tools or offer scoped profiles',
        detail:
          `Exposing ${item.toolCount} tools deducts ${penalty} Ergonomics points. ` +
          `Staying at 20 tools or fewer removes this penalty, and 2 to 12 tools earns +8 Ergonomics (about +2.0 overall).`,
        axisLabel: `+${penalty} Ergonomics`,
        categoryDelta: penalty,
        estimatedOverallDelta: round1(penalty * ERGONOMICS_WEIGHT),
        status: 'actionable',
      });
    }
  }

  // 6. Missing / invalid SPDX license
  if (!item.license || !item.license.trim() || item.license.trim().toUpperCase() === 'NOASSERTION') {
    steps.push({
      id: 'declare-spdx-license',
      category: 'security',
      title: 'Declare an SPDX license in frontmatter or repository metadata',
      detail:
        `No penalty is currently applied; declaring an SPDX license adds +${DECLARED_LICENSE_BONUS} Security rubric points ` +
        `(about +${round1(DECLARED_LICENSE_BONUS * SECURITY_WEIGHT)} overall).`,
      axisLabel: `+${DECLARED_LICENSE_BONUS} Security`,
      categoryDelta: DECLARED_LICENSE_BONUS,
      estimatedOverallDelta: round1(DECLARED_LICENSE_BONUS * SECURITY_WEIGHT),
      status: 'actionable',
    });
  }

  // 7. Missing metadata (description / sourceUrl)
  if (!item.description || !item.description.trim()) {
    steps.push({
      id: 'add-description',
      category: 'metadata',
      title: 'Add a concise description in registry metadata',
      detail: `Providing a non-empty description swings Ergonomics by +${MISSING_DESCRIPTION_ERGONOMICS_SWING} points (+8 vs -10).`,
      axisLabel: `+${MISSING_DESCRIPTION_ERGONOMICS_SWING} Ergonomics`,
      categoryDelta: MISSING_DESCRIPTION_ERGONOMICS_SWING,
      estimatedOverallDelta: round1(MISSING_DESCRIPTION_ERGONOMICS_SWING * ERGONOMICS_WEIGHT),
      status: 'actionable',
    });
  }

  if (!item.sourceUrl || !item.sourceUrl.trim()) {
    steps.push({
      id: 'add-source-url',
      category: 'metadata',
      title: 'Add a public repository URL in registry metadata',
      detail: `Providing a source repository URL swings Ergonomics by +${MISSING_SOURCE_URL_ERGONOMICS_SWING} points (+6 vs -6).`,
      axisLabel: `+${MISSING_SOURCE_URL_ERGONOMICS_SWING} Ergonomics`,
      categoryDelta: MISSING_SOURCE_URL_ERGONOMICS_SWING,
      estimatedOverallDelta: round1(MISSING_SOURCE_URL_ERGONOMICS_SWING * ERGONOMICS_WEIGHT),
      status: 'actionable',
    });
  }

  // 8. Local STDIO transport trade-off (informational)
  if (item.transport === 'stdio') {
    const swing = REMOTE_HTTPS_BONUS + LOCAL_STDIO_PENALTY;
    const overallSwing = round1(swing * SECURITY_WEIGHT);
    steps.push({
      id: 'stdio-transport-tradeoff',
      category: 'security',
      title: 'Understand local STDIO vs hosted HTTPS transport scoring',
      detail:
        `Local STDIO runs with host process access. Hosted HTTPS MCPs run remotely; the ${swing}-point Security swing ` +
        `(+${REMOTE_HTTPS_BONUS} vs -${LOCAL_STDIO_PENALTY}, about ${overallSwing} overall) reflects transport exposure.`,
      axisLabel: `${swing} Security swing`,
      categoryDelta: swing,
      estimatedOverallDelta: overallSwing,
      status: 'info',
    });
  }

  function stepSortGroup(s: ImprovementStep): number {
    if (s.status === 'actionable' && s.category === 'measurement') return 0;
    if (s.status === 'actionable') return 1;
    if (s.status === 'under-review') return 2;
    return 3;
  }

  steps.sort((a, b) => {
    const groupDiff = stepSortGroup(a) - stepSortGroup(b);
    if (groupDiff !== 0) return groupDiff;
    if (b.estimatedOverallDelta !== a.estimatedOverallDelta) {
      return b.estimatedOverallDelta - a.estimatedOverallDelta;
    }
    if (b.categoryDelta !== a.categoryDelta) {
      return b.categoryDelta - a.categoryDelta;
    }
    return a.id.localeCompare(b.id);
  });

  const isOptimal =
    item.grade === 'A+' && steps.filter((s) => s.status === 'actionable').length === 0;

  return {
    isOptimal,
    currentGrade: item.grade,
    currentScore: item.overallScore,
    capNotice,
    steps,
  };
}
