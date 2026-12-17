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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new Error(message);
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
