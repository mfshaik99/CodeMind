export type SeverityLevel = 'Critical' | 'High' | 'Medium' | 'Low' | 'Informational';

export type ReviewCategory =
  | 'Bugs and Logical Errors'
  | 'Security Vulnerabilities'
  | 'Performance Issues'
  | 'Code Quality'
  | 'Maintainability'
  | 'Readability'
  | 'Best-Practice Violations'
  | 'Team Coding Standard Violations';

export type ReviewerDimension = 'Security' | 'Bugs' | 'Performance' | 'Code Quality';

export type FindingOrigin =
  | 'static_analysis'
  | 'ai_review'
  | 'memory_standard'
  | 'combined_ast_ai_memory';

export type TrustTier =
  | 'ai_suggestion'
  | 'observation'
  | 'developer_reviewed'
  | 'verified_standard'
  | 'rejected';

export interface StaticAnalysisFinding {
  ruleId: string;
  title: string;
  category: ReviewCategory;
  reviewerDimension?: ReviewerDimension;
  severity: SeverityLevel;
  line: number;
  endLine?: number;
  column?: number;
  snippet: string;
  explanation: string;
  whyItMatters: string;
  recommendation: string;
  suggestedCode?: string;
  confirmed: boolean;
  confidence: 'Confirmed' | 'High' | 'Medium';
}

export interface PythonAstMetrics {
  validSyntax: boolean;
  syntaxError?: {
    message: string;
    line: number;
    offset: number;
  };
  linesOfCode: number;
  nonEmptyLines: number;
  functions: Array<{
    name: string;
    line: number;
    endLine: number;
    argsCount: number;
    complexity: number;
    maxNesting: number;
    hasDocstring: boolean;
  }>;
  classes: Array<{
    name: string;
    line: number;
    endLine: number;
    methodsCount: number;
  }>;
  imports: string[];
  findings: StaticAnalysisFinding[];
}

export interface RecalledMemory {
  id: string;
  text: string;
  type: string;
  context?: string;
  tags?: string[];
  score?: number;
  relevanceReason?: string;
  source: 'hindsight' | 'verified_standard';
  occurredAt?: string;
  localProposalId?: string;
  sourceReviewId?: string;
  approvedAt?: string;
}

export interface AppliedMemoryExplanation {
  memoryId?: string;
  memoryTitle: string;
  isVerifiedStandard: boolean;
  whyApplied: string;
  influence: string;
  sourceLabel: string;
  sourceReviewId?: string;
  approvedAt?: string;
}

export interface ReviewFinding {
  id: string;
  ruleId?: string;
  title: string;
  category: ReviewCategory;
  reviewerDimension?: ReviewerDimension;
  severity: SeverityLevel;
  fileName: string;
  line: number;
  endLine?: number;
  evidence?: string;
  explanation: string;
  whyItMatters: string;
  recommendation: string;
  suggestedCode?: string;
  recalledMemoryRef?: string;
  appliedMemory?: AppliedMemoryExplanation;
  origin: FindingOrigin;
  confirmedStatic: boolean;
  confidence: 'Confirmed' | 'High' | 'Medium' | 'Low';
  developerStatus: 'pending' | 'approved' | 'rejected' | 'corrected';
  developerNote?: string;
}

export interface AutoFixValidation {
  validSyntax: boolean;
  syntaxError?: string;
  staticIssuesBefore: number;
  staticIssuesAfter: number;
  targetRuleResolved: boolean;
  remainingStaticRules: string[];
  checkedAt: string;
}

export interface AutoFixRecord {
  id: string;
  reviewId: string;
  findingId: string;
  findingTitle: string;
  findingRuleId?: string;
  findingCategory: ReviewCategory;
  createdAt: string;
  updatedAt: string;
  originalCode: string;
  correctedCode: string;
  explanation: string;
  changeSummary: string;
  modelUsed: string | null;
  status: 'generated' | 'accepted' | 'rejected' | 'edited';
  resolutionState: 'pending_recheck' | 'resolved_by_review' | 'unresolved_by_review';
  resolvedByReviewId?: string;
  developerNote?: string;
  validation: AutoFixValidation;
}

export interface SeverityBreakdown {
  Critical: number;
  High: number;
  Medium: number;
  Low: number;
  Informational: number;
}

export interface ReviewPassStat {
  reviewer: ReviewerDimension;
  findingsCount: number;
  confirmedStaticCount: number;
}

export interface ReviewSummary {
  overallSummary: string;
  riskAssessment: 'Critical Risk' | 'Elevated Risk' | 'Moderate Risk' | 'Low Risk' | 'Clean';
  totalFindings: number;
  severityBreakdown: SeverityBreakdown;
  staticFindingsCount: number;
  aiFindingsCount: number;
  memoriesAppliedCount: number;
}

export interface ReviewRecord {
  id: string;
  createdAt: string;
  fileName: string;
  language: 'python';
  contextDescription: string;
  sourceCode: string;
  staticAnalysis: PythonAstMetrics;
  recalledMemories: RecalledMemory[];
  findings: ReviewFinding[];
  summary: ReviewSummary;
  modelUsed: string | null;
  groqStatus: 'completed' | 'requires_credentials' | 'failed';
  groqError?: string;
  hindsightStatus: 'recalled' | 'empty' | 'requires_credentials' | 'failed';
  hindsightError?: string;
  status: 'reviewed' | 'feedback_recorded' | 'partial_static_only';
  reviewDurationMs?: number;
  reviewPasses?: ReviewPassStat[];
  parentReviewId?: string;
  sourceAutoFixId?: string;
  resolvedFindingCount?: number;
}

export interface MemoryApprovalHistoryEntry {
  action: 'created' | 'approved' | 'updated' | 'strengthened' | 'rejected' | 'observed';
  timestamp: string;
  note?: string;
  previousContent?: string;
}

export interface MemoryProposal {
  id: string;
  createdAt: string;
  updatedAt: string;
  reviewId?: string;
  findingId?: string;
  title: string;
  content: string;
  originalProblem?: string;
  correctedRecommendation?: string;
  developerExplanation?: string;
  technology?: string;
  language: string;
  category: ReviewCategory;
  severity: SeverityLevel;
  sourceContext: string;
  trustTier: TrustTier;
  hindsightSynced: boolean;
  hindsightDocumentId?: string;
  hindsightError?: string;
  approvalHistory?: MemoryApprovalHistoryEntry[];
  reflectFacts?: Array<{ id: string; text: string; type: string }>;
}

export interface DuplicateMemoryCandidate {
  proposal: MemoryProposal;
  similarity: number;
  reason: string;
}

export interface MemoryActivityEntry {
  id: string;
  createdAt: string;
  operation: 'retain' | 'recall' | 'reflect' | 'approve' | 'reject' | 'edit' | 'autofix';
  status: 'succeeded' | 'requires_credentials' | 'failed';
  summary: string;
  bankId: string;
  reviewId?: string;
  details?: string;
}

export interface IntegrationStatus {
  groq: {
    configured: boolean;
    defaultModel: string;
    availableModels: string[];
  };
  hindsight: {
    configured: boolean;
    baseUrlConfigured: boolean;
    baseUrlDisplay: string | null;
    bankId: string;
  };
  database: {
    engine: 'postgresql' | 'sqlite';
    configuredUrl: boolean;
  };
  analyzers: {
    pythonAst: { available: boolean; version: string };
    ruff: { available: boolean };
    bandit: { available: boolean };
  };
}
