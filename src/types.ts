export type ExtensionKind = 'mcp' | 'skill' | 'plugin' | 'agent';

export type TransportType = 'remote-http' | 'stdio' | 'markdown' | 'bundle';

export type MeasurementMethod =
  | 'live-mcp-probe'
  | 'static-skill-md'
  | 'static-ast'
  | 'registry-metadata';

export type Grade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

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
  installCommand: string;
  remoteUrl?: string;
  license?: string;
  stars?: number;

  // Token tax metrics (measured via o200k_base / cl100k_base)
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
  estCostPer1kTurnsSonnetUsd: number;
  estCostPer1kTurnsOpusUsd: number;
  collisions: Array<{ toolName: string; extensions: string[] }>;
  stackGrade: Grade;
  recommendations: string[];
}
