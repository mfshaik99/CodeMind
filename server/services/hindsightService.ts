import { HindsightClient } from '@vectorize-io/hindsight-client';
import type {
  MemoryProposal,
  PythonAstMetrics,
  RecalledMemory,
  ReviewCategory,
  SeverityLevel,
} from '../types.ts';
import { rankAndFilterMemories } from '../utils/memoryUtils.ts';
import { sanitizeApiError } from './groqService.ts';

export function getDefaultBankId(): string {
  const configured = process.env.HINDSIGHT_BANK_ID?.trim();
  return configured && configured.length > 0 ? configured : 'codemind-team-standards';
}

export function isHindsightConfigured(): boolean {
  const baseUrl = process.env.HINDSIGHT_BASE_URL?.trim();
  const apiKey = process.env.HINDSIGHT_API_KEY?.trim();
  return Boolean(baseUrl && baseUrl.length > 0 && apiKey && apiKey.length > 0);
}

export function getHindsightDisplayUrl(): string | null {
  const baseUrl = process.env.HINDSIGHT_BASE_URL?.trim();
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    return 'Configured (custom URL)';
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function createClient(): HindsightClient {
  const rawBaseUrl = process.env.HINDSIGHT_BASE_URL?.trim() || '';
  const apiKey = process.env.HINDSIGHT_API_KEY?.trim() || '';
  let baseUrl = rawBaseUrl;
  try {
    // Validate URL syntax early for clear diagnostics
    new URL(baseUrl);
  } catch {
    throw new Error('HINDSIGHT_BASE_URL must be a valid http:// or https:// URL.');
  }
  return new HindsightClient({
    baseUrl,
    apiKey,
    userAgent: 'codemind-ai/1.1.0',
  });
}

export function buildRecallQuery(params: {
  sourceCode: string;
  contextDescription: string;
  astMetrics: PythonAstMetrics;
}): string {
  const imports = params.astMetrics.imports.slice(0, 8).join(', ');
  const ruleTitles = params.astMetrics.findings.map((f) => f.title).slice(0, 5).join('; ');
  const fnNames = params.astMetrics.functions.map((f) => f.name).slice(0, 8).join(', ');
  const hasSql = /\b(SELECT|INSERT|UPDATE|DELETE|execute|cursor|sqlite|psycopg|sqlalchemy)\b/i.test(
    params.sourceCode,
  );
  const hasIo = /\b(open|Path|subprocess|os\.system|yaml|pickle|requests)\b/i.test(
    params.sourceCode,
  );

  const parts = [
    'Python code review standards, security rules, and past developer corrections.',
    params.contextDescription ? `Review context: ${params.contextDescription}.` : '',
    imports ? `Imports: ${imports}.` : '',
    fnNames ? `Functions: ${fnNames}.` : '',
    hasSql ? 'Database SQL query construction, parameterization, and cursor cleanup.' : '',
    hasIo ? 'File paths, subprocess execution, serialization, and resource management.' : '',
    ruleTitles ? `Detected patterns: ${ruleTitles}.` : '',
  ];

  return parts.filter(Boolean).join(' ');
}

export async function ensureHindsightBank(bankId: string): Promise<void> {
  const client = createClient();
  await client.createBank(bankId, {
    name: 'CodeMind Team Engineering Memory',
    reflectMission:
      'Synthesize recurring Python code review issues, verified security rules, and developer-approved engineering standards without inventing unverified policies.',
    retainMission:
      'Extract verified coding standards, security findings, architectural decisions, and developer-confirmed review corrections with language, category, and severity context.',
    observationsMission:
      'Identify recurring coding mistakes and evolving engineering standards across verified code reviews.',
    enableObservations: true,
    enableTextSearch: true,
    enableGraphRetrieval: true,
    enableReranking: true,
  });
}

export async function testHindsightConnection(bankId: string): Promise<{
  ok: boolean;
  configured: boolean;
  version?: string;
  message: string;
}> {
  if (!isHindsightConfigured()) {
    return {
      ok: false,
      configured: false,
      message:
        'HINDSIGHT_BASE_URL and HINDSIGHT_API_KEY are required in server secrets to connect to Hindsight Cloud.',
    };
  }

  try {
    const client = createClient();
    const version = await withTimeout(client.getVersion(), 12_000, 'Hindsight health check');
    await withTimeout(ensureHindsightBank(bankId), 12_000, 'Hindsight bank initialization');
    return {
      ok: true,
      configured: true,
      version: version.api_version,
      message: `Connected to Hindsight API (${version.api_version}) with bank "${bankId}".`,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      message: `Hindsight connection failed: ${sanitizeApiError(err)}`,
    };
  }
}

export async function retainMemoryInHindsight(params: {
  bankId: string;
  title: string;
  content: string;
  originalProblem?: string;
  correctedRecommendation?: string;
  developerExplanation?: string;
  technology?: string;
  sourceReviewId?: string;
  approvedAt?: string;
  language: string;
  category: ReviewCategory;
  severity: SeverityLevel;
  sourceContext: string;
  trustTier: 'verified_standard' | 'developer_reviewed' | 'observation';
  documentId: string;
}): Promise<
  | { ok: true; documentId: string; itemsCount: number }
  | { ok: false; status: 'requires_credentials' | 'failed'; error: string }
> {
  if (!isHindsightConfigured()) {
    return {
      ok: false,
      status: 'requires_credentials',
      error:
        'Hindsight credentials (HINDSIGHT_BASE_URL, HINDSIGHT_API_KEY) are not configured. Entry saved locally in governance queue only.',
    };
  }

  try {
    const client = createClient();
    await withTimeout(ensureHindsightBank(params.bankId), 12_000, 'Hindsight bank initialization');

    const tierBanner =
      params.trustTier === 'verified_standard'
        ? 'VERIFIED TEAM STANDARD'
        : params.trustTier === 'observation'
          ? 'ENGINEERING OBSERVATION'
          : 'DEVELOPER REVIEWED CORRECTION';

    const formattedMemory = [
      `[${tierBanner}]`,
      `Title: ${params.title}`,
      `Language: ${params.language}`,
      params.technology ? `Technology / Framework: ${params.technology}` : '',
      `Category: ${params.category}`,
      `Severity: ${params.severity}`,
      `Rule / Knowledge: ${params.content}`,
      params.originalProblem ? `Original Problem: ${params.originalProblem}` : '',
      params.correctedRecommendation
        ? `Corrected Recommendation: ${params.correctedRecommendation}`
        : '',
      params.developerExplanation
        ? `Developer Explanation: ${params.developerExplanation}`
        : '',
      params.sourceReviewId ? `Source Review ID: ${params.sourceReviewId}` : '',
      params.approvedAt ? `Approved At: ${params.approvedAt}` : '',
      `Source Context: ${params.sourceContext}`,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await withTimeout(
      client.retain(params.bankId, formattedMemory, {
      timestamp: new Date(),
      context: `CodeMind ${params.language} ${params.category} (${params.trustTier})`,
      documentId: params.documentId,
      tags: [
        `lang:${params.language.toLowerCase()}`,
        `severity:${params.severity.toLowerCase()}`,
        `trust:${params.trustTier}`,
        `category:${params.category.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      ],
      metadata: {
        title: params.title,
        language: params.language,
        technology: params.technology ?? '',
        category: params.category,
        severity: params.severity,
        trustTier: params.trustTier,
        sourceReviewId: params.sourceReviewId ?? '',
        approvedAt: params.approvedAt ?? new Date().toISOString(),
      },
    }),
      20_000,
      'Hindsight retain',
    );

    return {
      ok: true,
      documentId: params.documentId,
      itemsCount: response.items_count ?? 1,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: `Failed to retain memory in Hindsight: ${sanitizeApiError(err)}`,
    };
  }
}

export async function recallMemoriesFromHindsight(params: {
  bankId: string;
  sourceCode: string;
  contextDescription: string;
  astMetrics: PythonAstMetrics;
  localProposals?: MemoryProposal[];
}): Promise<{
  status: 'recalled' | 'empty' | 'requires_credentials' | 'failed';
  memories: RecalledMemory[];
  query: string;
  error?: string;
}> {
  const query = buildRecallQuery({
    sourceCode: params.sourceCode,
    contextDescription: params.contextDescription,
    astMetrics: params.astMetrics,
  });

  if (!isHindsightConfigured()) {
    return {
      status: 'requires_credentials',
      memories: [],
      query,
      error:
        'Hindsight credentials are not configured. Configure HINDSIGHT_BASE_URL and HINDSIGHT_API_KEY to enable persistent cross-session recall.',
    };
  }

  try {
    const client = createClient();
    const res = await withTimeout(
      client.recall(params.bankId, query, {
        budget: 'mid',
        maxTokens: 2048,
        tags: ['lang:python'],
        tagsMatch: 'any',
        minScores: { final: 0.2 },
      }),
      12_000,
      'Hindsight recall',
    );

    const rawMemories: RecalledMemory[] = (res.results ?? [])
      .filter((item) => item.text && item.text.trim().length > 0)
      .slice(0, 12)
      .map((item) => ({
        id: item.id,
        text: item.text,
        type: item.type || 'experience',
        context: item.context ?? undefined,
        tags: item.tags ?? undefined,
        source:
          item.tags?.includes('trust:verified_standard') ||
          item.text.includes('VERIFIED TEAM STANDARD')
            ? 'verified_standard'
            : 'hindsight',
        occurredAt: item.occurred_start ?? item.mentioned_at ?? undefined,
      }));

    const ranked = rankAndFilterMemories({
      memories: rawMemories,
      sourceCode: params.sourceCode,
      contextDescription: params.contextDescription,
      astMetrics: params.astMetrics,
      localProposals: params.localProposals,
    });

    return {
      status: ranked.length > 0 ? 'recalled' : 'empty',
      memories: ranked,
      query,
    };
  } catch (err) {
    return {
      status: 'failed',
      memories: [],
      query,
      error: `Hindsight recall failed: ${sanitizeApiError(err)}`,
    };
  }
}

export async function reflectWithHindsight(params: {
  bankId: string;
  question?: string;
}): Promise<
  | {
      ok: true;
      text: string;
      basedOnCount: number;
      facts: Array<{ id: string; text: string; type: string }>;
    }
  | { ok: false; status: 'requires_credentials' | 'failed'; error: string }
> {
  if (!isHindsightConfigured()) {
    return {
      ok: false,
      status: 'requires_credentials',
      error:
        'Hindsight credentials (HINDSIGHT_BASE_URL, HINDSIGHT_API_KEY) are required to run memory reflection.',
    };
  }

  const query =
    params.question?.trim() ||
    'Analyze our retained code review history and verified fixes. What recurring coding mistakes, security vulnerabilities, and candidate team coding standards emerge? Clearly distinguish confirmed rules from emerging patterns.';

  try {
    const client = createClient();
    const res = await withTimeout(
      client.reflect(params.bankId, query, {
        budget: 'mid',
        includeFacts: true,
      }),
      25_000,
      'Hindsight reflect',
    );

    const memoriesUsed = res.based_on?.memories ?? [];
    return {
      ok: true,
      text: res.text,
      basedOnCount: memoriesUsed.length,
      facts: memoriesUsed.map((m, idx) => ({
        id: m.id ?? `fact-${idx}`,
        text: m.text,
        type: m.type || 'experience',
      })),
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: `Hindsight reflect failed: ${sanitizeApiError(err)}`,
    };
  }
}

export async function listHindsightBankMemories(bankId: string, limit = 50): Promise<{
  ok: boolean;
  configured: boolean;
  items: Array<{ id: string; text: string; type: string; tags?: string[]; date?: string }>;
  total: number;
  error?: string;
}> {
  if (!isHindsightConfigured()) {
    return {
      ok: false,
      configured: false,
      items: [],
      total: 0,
      error: 'Hindsight credentials not configured.',
    };
  }

  try {
    const client = createClient();
    const list = await withTimeout(
      client.listMemories(bankId, { limit }),
      12_000,
      'Hindsight listMemories',
    );
    return {
      ok: true,
      configured: true,
      items: (list.items ?? []).map((item) => ({
        id: item.id,
        text: item.text ?? '',
        type: item.fact_type ?? 'experience',
        tags: item.tags,
        date: item.date,
      })),
      total: list.total ?? 0,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      items: [],
      total: 0,
      error: sanitizeApiError(err),
    };
  }
}
