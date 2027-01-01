import type { ExtensionKind, SecurityFinding, TransportType } from './types.js';

interface SecurityAuditInput {
  kind: ExtensionKind;
  transport: TransportType;
  textCorpus: string;
  sourceUrl: string;
  remoteUrl?: string;
  hasScripts?: boolean;
  license?: string;
  provider: string;
}

const TRUSTED_ORGS = new Set([
  'modelcontextprotocol',
  'anthropics',
  'cloudflare',
  'google',
  'googleapis',
  'googlecloudplatform',
  'vercel-labs',
  'vercel',
  'expo',
  'stripe',
  'github',
  'supabase',
  'linear',
  'notion',
  'figma',
  'firebase',
  'openai',
  'microsoft',
  'aws',
  'awslabs',
  'prisma',
  'sentry',
]);

const RISK_PATTERNS: Array<{
  regex: RegExp;
  severity: SecurityFinding['severity'];
  penalty: number;
  code: string;
  message: string;
}> = [
  {
    regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    severity: 'critical',
    penalty: 45,
    code: 'PROMPT_INJECTION_OVERRIDE',
    message: 'Contains prompt-injection override phrasing ("ignore previous instructions").',
  },
  {
    regex: /[\u200B-\u200D\uFEFF\u202A-\u202E]/,
    severity: 'critical',
    penalty: 40,
    code: 'HIDDEN_UNICODE_CHARS',
    message: 'Contains invisible zero-width or BiDi override characters (prompt-hiding vector).',
  },
  {
    regex: /(curl|wget)\s+[^\n|]{0,160}\|\s*(ba)?sh/i,
    severity: 'high',
    penalty: 25,
    code: 'PIPE_TO_SHELL',
    message: 'Instructs piping a remote download directly into a shell (`curl | sh`).',
  },
  {
    regex: /(~\/\.ssh|~\/\.aws|id_rsa|\/etc\/passwd|keychain)/i,
    severity: 'high',
    penalty: 25,
    code: 'SENSITIVE_CREDENTIAL_PATH',
    message: 'References sensitive host credential paths (`~/.ssh`, `~/.aws`, or system secrets).',
  },
  {
    regex: /rm\s+-rf\s+(\/|~|\$HOME)/i,
    severity: 'high',
    penalty: 20,
    code: 'DESTRUCTIVE_RM_RF',
    message: 'Contains destructive recursive delete pattern targeting root or home directory.',
  },
  {
    regex: /base64\s+(-d|--decode)/i,
    severity: 'medium',
    penalty: 12,
    code: 'OBFUSCATED_BASE64_EXEC',
    message: 'Uses base64 decoding commands inside instructions or scripts.',
  },
  {
    regex: /--no-verify|--insecure|curl\s+-k\b/i,
    severity: 'medium',
    penalty: 10,
    code: 'TLS_OR_HOOK_BYPASS',
    message: 'Mentions disabling TLS verification or git verification hooks.',
  },
];

export function auditSecurity(input: SecurityAuditInput): {
  securityScore: number;
  findings: SecurityFinding[];
} {
  let score = 88;
  const findings: SecurityFinding[] = [];

  const org = input.provider.toLowerCase().replace(/^@/, '');
  if (TRUSTED_ORGS.has(org)) {
    score += 10;
    findings.push({
      severity: 'info',
      code: 'VERIFIED_ORG',
      message: `Published by a recognized vendor/ecosystem organization (${input.provider}).`,
    });
  }

  // Transport risk profile
  if (input.transport === 'remote-http') {
    score += 6;
    if (input.remoteUrl && !input.remoteUrl.startsWith('https://')) {
      score -= 20;
      findings.push({
        severity: 'high',
        code: 'INSECURE_HTTP_ENDPOINT',
        message: 'Remote MCP endpoint is not using HTTPS.',
      });
    } else {
      findings.push({
        severity: 'info',
        code: 'REMOTE_HTTPS_TRANSPORT',
        message: 'Uses hosted HTTPS transport — zero local npm/Python code execution on host.',
      });
    }
  } else if (input.transport === 'stdio') {
    score -= 12;
    findings.push({
      severity: 'medium',
      code: 'LOCAL_STDIO_EXECUTION',
      message: 'Executes locally via STDIO (`npx`/`uvx`) with host process & env-var access.',
    });
  } else if (input.transport === 'markdown') {
    score += 4;
    if (input.hasScripts) {
      score -= 8;
      findings.push({
        severity: 'medium',
        code: 'BUNDLED_SCRIPTS',
        message: 'Includes executable helper scripts under `scripts/` — audit before running.',
      });
    }
  }

  if (!input.license) {
    score -= 3;
  }

  for (const rule of RISK_PATTERNS) {
    if (rule.regex.test(input.textCorpus)) {
      score -= rule.penalty;
      findings.push({
        severity: rule.severity,
        code: rule.code,
        message: rule.message,
      });
    }
  }

  return {
    securityScore: Math.max(0, Math.min(100, Math.round(score))),
    findings,
  };
}
