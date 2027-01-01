import { OFFICIAL_SKILL_REPOS, RECOGNIZED_REVERSE_DNS_PREFIXES } from './constants.js';
import type { ExtensionKind, SecurityFinding, TransportType } from './types.js';

export interface SecurityAuditInput {
  kind: ExtensionKind;
  transport: TransportType;
  textCorpus: string;
  sourceUrl: string;
  remoteUrl?: string;
  hasScripts?: boolean;
  license?: string;
  provider: string;
  registryId?: string;
}

const RECOGNIZED_PREFIX_SET = new Set<string>(
  RECOGNIZED_REVERSE_DNS_PREFIXES.map((p) => p.toLowerCase()),
);

const NEUTRAL_MESSAGES = {
  CURATED_OFFICIAL_REPO:
    "Sourced from a repository included in ainfo.dev's curated official-vendor list; identity is not independently certified.",
  RECOGNIZED_NAMESPACE:
    "Published under a namespace listed in ainfo.dev's recognized registry allowlist; identity is not independently certified.",
  REMOTE_HTTPS_TRANSPORT:
    'Uses hosted HTTPS transport; server executes remotely rather than as a local host process.',
  DECLARED_LICENSE:
    'Declares an open-source SPDX license in frontmatter or repository metadata.',
  INSECURE_HTTP_ENDPOINT: 'Remote MCP endpoint URL does not use HTTPS.',
  LOCAL_STDIO_EXECUTION:
    'Configured for local STDIO execution (`npx`/`uvx`/`docker`) with host process and environment-variable access.',
  BUNDLED_SCRIPTS:
    'Includes helper scripts under `scripts/`; inspect upstream scripts before running.',
  UTF8_BOM_PRESENT:
    'Starts with a UTF-8 byte order mark (RFC 3629); no security penalty applied.',
  PROMPT_INJECTION_OVERRIDE:
    'Static regex matched phrasing similar to instruction-override prompts ("ignore previous instructions"); may occur in defensive documentation or test fixtures.',
  HIDDEN_UNICODE_CHARS:
    'Static regex matched invisible zero-width or bidirectional Unicode characters (U+200B-U+200D, U+202A-U+202E), a potential text-hiding pattern.',
  PIPE_TO_SHELL:
    'Static regex matched a remote download piped to a shell (`curl | sh`); may reflect installer documentation as well as risky scripts.',
  SENSITIVE_CREDENTIAL_PATH:
    'Static regex matched references to host credential paths (`~/.ssh`, `~/.aws`, or system secrets); may appear in setup docs or configuration examples.',
  DESTRUCTIVE_RM_RF:
    'Static regex matched a recursive delete pattern targeting root or home directories (`rm -rf`); inspect context to verify intent.',
  OBFUSCATED_BASE64_EXEC:
    'Static regex matched base64 decode commands (`-d`/`--decode`); may represent benign encoding examples or obfuscation.',
  TLS_OR_HOOK_BYPASS:
    'Static regex matched flags that disable TLS verification or git hooks (`--no-verify`, `--insecure`, `curl -k`); inspect context before use.',
} as const;

export const SECURITY_BASELINE = 76;
export const DECLARED_LICENSE_BONUS = 6;
export const REMOTE_HTTPS_BONUS = 6;
export const INSECURE_HTTP_PENALTY = 20;
export const LOCAL_STDIO_PENALTY = 12;
export const BUNDLED_SCRIPTS_PENALTY = 8;

const RISK_PATTERNS: Array<{
  regex: RegExp;
  severity: SecurityFinding['severity'];
  penalty: number;
  code: keyof typeof NEUTRAL_MESSAGES;
}> = [
  {
    regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    severity: 'critical',
    penalty: 45,
    code: 'PROMPT_INJECTION_OVERRIDE',
  },
  {
    regex: /[\u200B-\u200D\u202A-\u202E]/,
    severity: 'critical',
    penalty: 40,
    code: 'HIDDEN_UNICODE_CHARS',
  },
  {
    regex: /(curl|wget)\s+[^\n|]{0,160}\|\s*(ba)?sh/i,
    severity: 'high',
    penalty: 25,
    code: 'PIPE_TO_SHELL',
  },
  {
    regex: /(~\/\.ssh|~\/\.aws|id_rsa|\/etc\/passwd|keychain)/i,
    severity: 'high',
    penalty: 25,
    code: 'SENSITIVE_CREDENTIAL_PATH',
  },
  {
    regex: /rm\s+-rf\s+(\/|~|\$HOME)/i,
    severity: 'high',
    penalty: 20,
    code: 'DESTRUCTIVE_RM_RF',
  },
  {
    regex: /base64\s+(-d|--decode)/i,
    severity: 'medium',
    penalty: 12,
    code: 'OBFUSCATED_BASE64_EXEC',
  },
  {
    regex: /--no-verify|--insecure|curl\s+-k\b/i,
    severity: 'medium',
    penalty: 10,
    code: 'TLS_OR_HOOK_BYPASS',
  },
];

export const RISK_PATTERN_PENALTIES: Readonly<
  Record<string, { severity: SecurityFinding['severity']; penalty: number }>
> = Object.fromEntries(
  RISK_PATTERNS.map((rule) => [rule.code, { severity: rule.severity, penalty: rule.penalty }]),
);

function matchesOfficialSkillRepo(registryId: string | undefined, sourceUrl: string | undefined): boolean {
  const normRegId = (registryId || '').trim().toLowerCase();
  const normSource = (sourceUrl || '').trim().toLowerCase();

  for (const repo of OFFICIAL_SKILL_REPOS) {
    const r = repo.toLowerCase();
    if (normRegId.startsWith(`${r}:`)) {
      return true;
    }
    const prefix = `https://github.com/${r}`;
    if (normSource.startsWith(prefix)) {
      const rest = normSource.slice(prefix.length);
      if (
        rest === '' ||
        rest.startsWith('/') ||
        rest.startsWith('?') ||
        rest.startsWith('#') ||
        rest.startsWith('.git')
      ) {
        return true;
      }
    }
  }
  return false;
}

export function auditSecurity(input: SecurityAuditInput): {
  securityScore: number;
  findings: SecurityFinding[];
} {
  let score = SECURITY_BASELINE;
  const findings: SecurityFinding[] = [];

  if (input.license && input.license.trim() && input.license.trim().toUpperCase() !== 'NOASSERTION') {
    score += DECLARED_LICENSE_BONUS;
    findings.push({
      severity: 'info',
      code: 'DECLARED_LICENSE',
      message: NEUTRAL_MESSAGES.DECLARED_LICENSE,
    });
  }

  if (input.kind !== 'mcp' && matchesOfficialSkillRepo(input.registryId, input.sourceUrl)) {
    score += 10;
    findings.push({
      severity: 'info',
      code: 'CURATED_OFFICIAL_REPO',
      message: NEUTRAL_MESSAGES.CURATED_OFFICIAL_REPO,
    });
  }

  const normalizedProvider = input.provider.trim().toLowerCase();
  if (input.kind === 'mcp' && RECOGNIZED_PREFIX_SET.has(normalizedProvider)) {
    score += 10;
    findings.push({
      severity: 'info',
      code: 'RECOGNIZED_NAMESPACE',
      message: NEUTRAL_MESSAGES.RECOGNIZED_NAMESPACE,
    });
  }

  // Transport profile
  if (input.transport === 'remote-http') {
    score += REMOTE_HTTPS_BONUS;
    if (input.remoteUrl && !input.remoteUrl.startsWith('https://')) {
      score -= INSECURE_HTTP_PENALTY;
      findings.push({
        severity: 'high',
        code: 'INSECURE_HTTP_ENDPOINT',
        message: NEUTRAL_MESSAGES.INSECURE_HTTP_ENDPOINT,
      });
    } else {
      findings.push({
        severity: 'info',
        code: 'REMOTE_HTTPS_TRANSPORT',
        message: NEUTRAL_MESSAGES.REMOTE_HTTPS_TRANSPORT,
      });
    }
  } else if (input.transport === 'stdio') {
    score -= LOCAL_STDIO_PENALTY;
    findings.push({
      severity: 'medium',
      code: 'LOCAL_STDIO_EXECUTION',
      message: NEUTRAL_MESSAGES.LOCAL_STDIO_EXECUTION,
    });
  } else if (input.transport === 'markdown') {
    score += 4;
    if (input.hasScripts) {
      score -= BUNDLED_SCRIPTS_PENALTY;
      findings.push({
        severity: 'medium',
        code: 'BUNDLED_SCRIPTS',
        message: NEUTRAL_MESSAGES.BUNDLED_SCRIPTS,
      });
    }
  }

  // Handle UTF-8 BOM (RFC 3629) cleanly without false-positive penalty
  let corpusToScan = input.textCorpus;
  if (corpusToScan.startsWith('\uFEFF')) {
    findings.push({
      severity: 'info',
      code: 'UTF8_BOM_PRESENT',
      message: NEUTRAL_MESSAGES.UTF8_BOM_PRESENT,
    });
    corpusToScan = corpusToScan.slice(1);
  }

  for (const rule of RISK_PATTERNS) {
    if (rule.regex.test(corpusToScan)) {
      score -= rule.penalty;
      findings.push({
        severity: rule.severity,
        code: rule.code,
        message: NEUTRAL_MESSAGES[rule.code],
      });
    }
  }

  return {
    securityScore: Math.max(0, Math.min(100, Math.round(score))),
    findings,
  };
}

/**
 * Normalizes legacy snapshot findings to current neutral wording and verified attribution rules.
 */
export function sanitizeLegacyFindings(
  findings: SecurityFinding[],
  rec: { kind: ExtensionKind; registryId?: string; sourceUrl?: string; provider?: string },
): SecurityFinding[] {
  const out: SecurityFinding[] = [];

  for (const f of findings) {
    if (f.code === 'VERIFIED_ORG') {
      if (rec.kind !== 'mcp' && matchesOfficialSkillRepo(rec.registryId, rec.sourceUrl)) {
        out.push({
          severity: 'info',
          code: 'CURATED_OFFICIAL_REPO',
          message: NEUTRAL_MESSAGES.CURATED_OFFICIAL_REPO,
        });
      } else if (
        rec.kind === 'mcp' &&
        RECOGNIZED_PREFIX_SET.has((rec.provider || '').trim().toLowerCase())
      ) {
        out.push({
          severity: 'info',
          code: 'RECOGNIZED_NAMESPACE',
          message: NEUTRAL_MESSAGES.RECOGNIZED_NAMESPACE,
        });
      }
      // Otherwise drop unverified/spoofable VERIFIED_ORG attribution
      continue;
    }

    if (f.code === 'UTF8_BOM' || f.code === 'UTF8_BOM_PRESENT') {
      out.push({
        severity: 'info',
        code: 'UTF8_BOM_PRESENT',
        message: NEUTRAL_MESSAGES.UTF8_BOM_PRESENT,
      });
      continue;
    }

    const mappedMessage = (NEUTRAL_MESSAGES as Record<string, string>)[f.code];
    if (mappedMessage) {
      out.push({
        severity: f.severity,
        code: f.code,
        message: mappedMessage,
      });
    } else {
      out.push({
        severity: f.severity,
        code: f.code,
        message: f.message.replace(/\s*—\s*/g, '; '),
      });
    }
  }

  return out;
}
