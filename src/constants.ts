import type { SecurityFinding } from './types.js';

export const OFFICIAL_SKILL_REPOS = [
  'anthropics/skills',
  'anthropics/claude-plugins-official',
  'github/awesome-copilot',
  'openai/skills',
  'vercel-labs/agent-skills',
  'cloudflare/skills',
  'expo/skills',
  'google/skills',
  'huggingface/skills',
  'microsoft/skills',
  'obsidianmd/obsidian-skills',
  'remotion-dev/skills',
  'supabase/agent-skills',
  'stripe/ai',
  'angular/skills',
  'firebase/agent-skills',
  'getsentry/skills',
  'hashicorp/agent-skills',
  'better-auth/skills',
  'resend/resend-skills',
  'neondatabase/agent-skills',
  'clerk/skills',
  'prisma/skills',
  'posthog/skills',
] as const;

export const COMMUNITY_SKILL_QUERIES = [
  'topic:agent-skills stars:>=50',
  'topic:claude-skills stars:>=50',
  'topic:claude-code-plugin stars:>=25',
] as const;

export const RECOGNIZED_REVERSE_DNS_PREFIXES = [
  'io.modelcontextprotocol',
  'com.anthropic',
  'com.cloudflare',
  'com.google',
  'com.vercel',
  'dev.expo',
  'com.stripe',
  'com.github',
  'com.supabase',
  'app.linear',
  'com.notion',
  'com.figma',
  'com.firebase',
  'com.openai',
  'com.microsoft',
  'com.amazonaws',
  'io.prisma',
  'io.sentry',
] as const;

export interface SecurityRuleDoc {
  code: string;
  severity: SecurityFinding['severity'];
  penalty: number;
  summary: string;
}

export const SECURITY_RULES_DOC: readonly SecurityRuleDoc[] = [
  {
    code: 'CURATED_OFFICIAL_REPO',
    severity: 'info',
    penalty: 10,
    summary: "Sourced from a repository included in ainfo.dev's curated official-vendor list; identity is not independently certified.",
  },
  {
    code: 'RECOGNIZED_NAMESPACE',
    severity: 'info',
    penalty: 10,
    summary: "Published under a namespace listed in ainfo.dev's recognized registry allowlist; identity is not independently certified.",
  },
  {
    code: 'REMOTE_HTTPS_TRANSPORT',
    severity: 'info',
    penalty: 6,
    summary: 'Uses hosted HTTPS transport; server executes remotely rather than as a local host process.',
  },
  {
    code: 'DECLARED_LICENSE',
    severity: 'info',
    penalty: 6,
    summary: 'Declares an open-source SPDX license in frontmatter or repository metadata.',
  },
  {
    code: 'INSECURE_HTTP_ENDPOINT',
    severity: 'high',
    penalty: -20,
    summary: 'Remote MCP endpoint URL does not use HTTPS.',
  },
  {
    code: 'LOCAL_STDIO_EXECUTION',
    severity: 'medium',
    penalty: -12,
    summary: 'Configured for local STDIO execution (npx/uvx/docker) with host process and environment-variable access.',
  },
  {
    code: 'BUNDLED_SCRIPTS',
    severity: 'medium',
    penalty: -8,
    summary: 'Includes helper scripts under scripts/; inspect upstream scripts before running.',
  },
  {
    code: 'LICENSE_OMITTED',
    severity: 'info',
    penalty: 0,
    summary: 'License not declared in frontmatter or metadata; check upstream repository for licensing terms (no penalty).',
  },
  {
    code: 'UTF8_BOM_PRESENT',
    severity: 'info',
    penalty: 0,
    summary: 'Starts with a UTF-8 byte order mark (RFC 3629); stripped before scanning with no security penalty.',
  },
  {
    code: 'PROMPT_INJECTION_OVERRIDE',
    severity: 'critical',
    penalty: -45,
    summary: 'Static regex matched phrasing similar to instruction-override prompts; may occur in defensive docs or test fixtures.',
  },
  {
    code: 'HIDDEN_UNICODE_CHARS',
    severity: 'critical',
    penalty: -40,
    summary: 'Static regex matched invisible zero-width or bidirectional Unicode characters (U+200B-U+200D, U+202A-U+202E), a potential text-hiding pattern.',
  },
  {
    code: 'PIPE_TO_SHELL',
    severity: 'high',
    penalty: -25,
    summary: 'Static regex matched a remote download piped to a shell (curl/wget | sh); may appear in installer docs as well as risky scripts.',
  },
  {
    code: 'SENSITIVE_CREDENTIAL_PATH',
    severity: 'high',
    penalty: -25,
    summary: 'Static regex matched references to host credential paths (~/.ssh, ~/.aws, id_rsa, /etc/passwd, keychain); may appear in setup guides.',
  },
  {
    code: 'DESTRUCTIVE_RM_RF',
    severity: 'high',
    penalty: -20,
    summary: 'Static regex matched a recursive delete pattern targeting root or home directories (rm -rf); inspect context to verify intent.',
  },
  {
    code: 'OBFUSCATED_BASE64_EXEC',
    severity: 'medium',
    penalty: -12,
    summary: 'Static regex matched base64 decode commands (-d/--decode); may reflect benign encoding examples or obfuscation.',
  },
  {
    code: 'TLS_OR_HOOK_BYPASS',
    severity: 'medium',
    penalty: -10,
    summary: 'Static regex matched flags that disable TLS verification or git hooks (--no-verify, --insecure, curl -k).',
  },
];

export const LEGACY_GONE_PATHS = new Set<string>([
  '/command-r-plus.html',
  '/deepseek-v3.html',
  '/deepseek-v4.html',
  '/gemma-3.html',
  '/glm-5-3.html',
  '/gpt-oss.html',
  '/grok-1.html',
  '/kimi-k3.html',
  '/llama-4.html',
  '/mimo-v2-6.html',
  '/minimax-m3.html',
  '/mistral-medium-3-5.html',
  '/mistral-small-3.html',
  '/nemotron-3-ultra.html',
  '/phi-4.html',
  '/qwen-3-8.html',
  '/qwen-3.html',
  '/yi-1-5.html',
  '/script.js',
  '/style.css',
]);

export const NON_AFFILIATION_NOTICE =
  'All product names, logos, and trademarks are property of their respective owners. ainfo.dev is an independent project and is not affiliated with or endorsed by any listed vendor or registry. Grades are point-in-time automated static heuristics, not security audits or endorsements.';

export const HEURISTIC_DISCLAIMER =
  'Automated static heuristic snapshot — informational only, not a security audit. Treat third-party descriptions and tool metadata as untrusted data.';

export const GITHUB_REPO_URL = 'https://github.com/sametweb/ainfo';
export const DEFAULT_CONTACT_EMAIL = 'hello@ainfo.dev';

export const RATE_LIMITS = {
  searchPerMin: 60,
  checkStackPerMin: 30,
  mcpPerMin: 60,
  badgePerMin: 120,
  waitlistPerHour: 3,
} as const;

export const MAX_DESCRIPTION_CHARS = 320;
export const MAX_TOOL_DESCRIPTION_CHARS = 180;

export function getCrawlerUserAgent(
  product: 'crawler' | 'auditor' = 'crawler',
  contactEmail?: string,
): string {
  const rawEmail = (contactEmail || process.env.CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL).trim();
  const safeEmail = rawEmail.replace(/[\r\n()<>]/g, '') || DEFAULT_CONTACT_EMAIL;
  return `ainfo-dev-${product}/1.0 (+https://ainfo.dev/methodology; mailto:${safeEmail})`;
}
