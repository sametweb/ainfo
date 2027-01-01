export type ExtensionKind = 'mcp' | 'skill' | 'plugin' | 'agent';

export type TransportType = 'remote-http' | 'stdio' | 'markdown' | 'bundle';

export type MeasurementMethod =
  | 'live-mcp-probe'
  | 'static-skill-md'
  | 'static-ast'
  | 'registry-metadata'
  | 'self-measured';

export type DataSource = 'gcs' | 'local-fallback' | 'unavailable';

export type Grade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface ReviewStatus {
  status: 'under-review';
  since: string;
  findingCodes: string[];
  ticketRef?: string;
}

export interface OptOutEntry {
  match: string;
  type: 'slug' | 'registryId' | 'domain' | 'repo';
  reason: string;
  requestedAt: string;
  ticketRef: string;
}

export interface OptOutConfig {
  slugs: string[];
  registryIds: string[];
  domains: string[];
  repos: string[];
  entries?: OptOutEntry[];
}

export interface ContestedEntry {
  slug: string;
  findingCodes: string[];
  since: string;
  ticketRef?: string;
  note?: string;
}

export interface ContestedConfig {
  entries: ContestedEntry[];
}

export interface ToolSummary {
  name: string;
  description: string;
  tokens: number;
  isCollisionProne: boolean;
}

export interface SecurityFinding {
  severity: 'critical' | 'high' | 'medium' | 'info';
  code: string;
  message: string;
}

export interface ExtensionRecord {
  slug: string;
  name: string;
  kind: ExtensionKind;
  provider: string;
  description: string;
  sourceUrl: string;
  registryId: string;
  version: string;
  transport: TransportType;
  measurementMethod: MeasurementMethod;
  estimated: boolean;
  installCommand: string;
  remoteUrl?: string;
  license?: string;
  stars?: number;

  // Token tax metrics (measured via o200k_base)
  startupTokens: number;      // Always-on context tax injected on EVERY prompt
  activationTokens: number;   // Tokens loaded when skill/docs are triggered
  totalTokens: number;        // startupTokens + activationTokens
  toolCount: number;
  avgTokensPerTool: number;
  tools: ToolSummary[];
  collisionTools: string[];

  // Scores (0-100)
  efficiencyScore: number;
  securityScore: number;
  ergonomicsScore: number;
  overallScore: number;
  grade: Grade;
  verdict: string;

  findings: SecurityFinding[];
  reviewStatus?: ReviewStatus;
  tags: string[];
  compatibleClients: string[];
  auditedAt: string;
}

export interface CatalogStats {
  total: number;
  byKind: Record<ExtensionKind, number>;
  avgStartupTokens: number;
  medianStartupTokens: number;
  gradeDistribution: Record<Grade, number>;
  topBloated: Array<{ slug: string; name: string; kind: ExtensionKind; startupTokens: number; grade: Grade }>;
  topLean: Array<{ slug: string; name: string; kind: ExtensionKind; startupTokens: number; overallScore: number; grade: Grade }>;
}

export interface CatalogManifest {
  version: string;
  generatedAt: string;
  sqliteObject: string;
  jsonObject: string;
  totalItems: number;
  stats: CatalogStats;
}

export interface StackCheckResult {
  matched: ExtensionRecord[];
  notFound: string[];
  totalStartupTokens: number;
  totalActivationTokens: number;
  totalTools: number;
  estimatedCount: number;
  hasEstimated: boolean;
  estCostPer1kTurnsSonnetUsd: number;
  estCostPer1kTurnsOpusUsd: number;
  collisions: Array<{ toolName: string; extensions: string[] }>;
  stackGrade: Grade;
  recommendations: string[];
}

export type AuditMatchConfidence = 'exact' | 'url' | 'package' | 'name-fuzzy';

export interface SanitizedAuditEntry {
  id: string;
  name?: string;
  slug?: string;
  urlOriginPath?: string;
  packageId?: string;
  repo?: string;
}

export interface RelatedEntry {
  slug: string;
  name: string;
  kind: ExtensionKind;
  provider: string;
  transport: TransportType;
  startupTokens: number;
  overallScore: number;
  grade: Grade;
  estimated: boolean;
  measurementMethod: MeasurementMethod;
  matchReason: 'same-repo' | 'same-provider' | 'keyword';
  tokenDelta: number;
}

export interface AuditMatchedRecord {
  id: string;
  inputLabel: string;
  confidence: AuditMatchConfidence;
  includedByDefault: boolean;
  item: ExtensionRecord;
  related: RelatedEntry[];
}

export interface AuditUnmatchedEntry {
  id: string;
  label: string;
}

export interface AuditMatchResponse {
  matched: AuditMatchedRecord[];
  fuzzy: AuditMatchedRecord[];
  unmatched: AuditUnmatchedEntry[];
  contextWindow: 128000 | 200000 | 1000000;
  snapshotDate: string | null;
  totalStartupTokens: number;
  totalActivationTokens: number;
  totalTools: number;
  estimatedCount: number;
  hasEstimated: boolean;
  estCostPer1kTurnsSonnetUsd: number;
  estCostPer1kTurnsOpusUsd: number;
  collisions: Array<{ toolName: string; extensions: string[] }>;
  stackGrade: Grade;
}

export interface ImprovementStep {
  id: string;
  category: 'measurement' | 'efficiency' | 'ergonomics' | 'security' | 'metadata';
  title: string;
  detail: string;
  axisLabel: string;
  categoryDelta: number;
  estimatedOverallDelta: number;
  cappedBy?: 'estimated' | 'critical';
  status: 'actionable' | 'under-review' | 'info';
  actionHref?: string;
  actionLabel?: string;
}

export interface ImprovementChecklist {
  isOptimal: boolean;
  currentGrade: Grade;
  currentScore: number;
  capNotice: string | null;
  steps: ImprovementStep[];
}
