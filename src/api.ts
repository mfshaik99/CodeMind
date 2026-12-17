import type {
  AppSettingsPayload,
  AutoFixRecord,
  DashboardData,
  DuplicateMemoryCandidate,
  MemoriesPayload,
  ReviewListItem,
  ReviewRecord,
} from './types';
import type { MemoryProposal, ReviewCategory, SeverityLevel, TrustTier } from '../server/types';

async function requestJson<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const { timeoutMs = 20_000, ...fetchInit } = init ?? {};
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      ...fetchInit,
      signal: fetchInit.signal ?? controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(fetchInit.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. The server or AI provider took too long to respond.');
    }
    throw new Error('Unable to reach the CodeMind AI server. Please check your connection and try again.');
  } finally {
    window.clearTimeout(timer);
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? ((await res.json().catch(() => ({}))) as Record<string, unknown>)
    : {};

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed (${res.status}${res.statusText ? ` ${res.statusText}` : ''})`;
    throw new Error(message);
  }

  if (!contentType.includes('application/json')) {
    throw new Error('Received an unexpected non-JSON response from the server.');
  }

  return data as T;
}

export function fetchDashboard(): Promise<DashboardData> {
  return requestJson<DashboardData>('/api/dashboard');
}

export async function submitReview(payload: {
  sourceCode: string;
  fileName: string;
  language: 'python';
  contextDescription: string;
  parentReviewId?: string;
  sourceAutoFixId?: string;
}): Promise<ReviewRecord> {
  const res = await requestJson<{ review: ReviewRecord }>('/api/reviews', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 65_000,
  });
  return res.review;
}

export async function fetchReviews(): Promise<ReviewListItem[]> {
  const res = await requestJson<{ reviews: ReviewListItem[] }>('/api/reviews');
  return res.reviews;
}

export async function fetchReviewWithFixes(
  id: string,
): Promise<{ review: ReviewRecord; autoFixes: AutoFixRecord[] }> {
  return requestJson<{ review: ReviewRecord; autoFixes: AutoFixRecord[] }>(
    `/api/reviews/${encodeURIComponent(id)}`,
  );
}

export async function fetchReviewById(id: string): Promise<ReviewRecord> {
  const res = await fetchReviewWithFixes(id);
  return res.review;
}

export async function generateFindingAutoFix(
  reviewId: string,
  findingId: string,
  developerHint?: string,
): Promise<AutoFixRecord> {
  const res = await requestJson<{ fix: AutoFixRecord }>(
    `/api/reviews/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}/autofix`,
    {
      method: 'POST',
      body: JSON.stringify({ developerHint }),
      timeoutMs: 65_000,
    },
  );
  return res.fix;
}

export async function submitAutoFixDecision(
  reviewId: string,
  findingId: string,
  fixId: string,
  payload: {
    action: 'accept' | 'reject' | 'edit';
    correctedCode?: string;
    developerNote?: string;
  },
): Promise<AutoFixRecord> {
  const res = await requestJson<{ fix: AutoFixRecord }>(
    `/api/reviews/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}/autofix/${encodeURIComponent(fixId)}/decision`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return res.fix;
}

export function submitFindingFeedback(
  reviewId: string,
  findingId: string,
  payload: {
    action: 'approve' | 'reject' | 'correct';
    developerNote?: string;
    correctedRecommendation?: string;
    standardRule?: string;
    promoteToStandard?: boolean;
    trustTier?: TrustTier;
    retainToMemory?: boolean;
    strengthenProposalId?: string;
  },
): Promise<{ review: ReviewRecord; proposal: MemoryProposal | null }> {
  return requestJson<{ review: ReviewRecord; proposal: MemoryProposal | null }>(
    `/api/reviews/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}/feedback`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function checkDuplicateMemories(payload: {
  title: string;
  content: string;
  excludeId?: string;
}): Promise<DuplicateMemoryCandidate[]> {
  const res = await requestJson<{ duplicates: DuplicateMemoryCandidate[] }>(
    '/api/memories/check-duplicates',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return res.duplicates;
}

export function fetchMemories(): Promise<MemoriesPayload> {
  return requestJson<MemoriesPayload>('/api/memories');
}

export async function createMemoryProposal(payload: {
  title: string;
  content: string;
  category: ReviewCategory;
  severity: SeverityLevel;
  sourceContext?: string;
  trustTier?: 'verified_standard' | 'observation' | 'ai_suggestion';
  strengthenProposalId?: string;
}): Promise<MemoryProposal> {
  const res = await requestJson<{ proposal: MemoryProposal }>('/api/memories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.proposal;
}

export async function updateMemoryProposal(
  id: string,
  payload: {
    title?: string;
    content?: string;
    category?: ReviewCategory;
    severity?: SeverityLevel;
    trustTier?: TrustTier;
    note?: string;
    action?: 'strengthen';
    correctedRecommendation?: string;
    developerExplanation?: string;
  },
): Promise<MemoryProposal> {
  const res = await requestJson<{ proposal: MemoryProposal }>(
    `/api/memories/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return res.proposal;
}

export function triggerReflect(question?: string): Promise<{
  ok: boolean;
  reflection: {
    text: string;
    basedOnCount: number;
    facts: Array<{ id: string; text: string; type: string }>;
  };
  proposedCandidate: MemoryProposal;
}> {
  return requestJson('/api/memories/reflect', {
    method: 'POST',
    body: JSON.stringify({ question }),
    timeoutMs: 65_000,
  });
}

export function fetchSettings(): Promise<AppSettingsPayload> {
  return requestJson<AppSettingsPayload>('/api/settings');
}

export function updateSettings(payload: {
  groqModel?: string;
  hindsightBankId?: string;
  autoRecall?: boolean;
}): Promise<AppSettingsPayload> {
  return requestJson<AppSettingsPayload>('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function testHindsightConnection(): Promise<{
  ok: boolean;
  configured: boolean;
  version?: string;
  message: string;
}> {
  return requestJson('/api/settings/test-hindsight', {
    method: 'POST',
  });
}
