import type {
  DuplicateMemoryCandidate,
  MemoryProposal,
  PythonAstMetrics,
  RecalledMemory,
} from '../types.ts';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'when',
  'must',
  'should',
  'use',
  'using',
  'code',
  'python',
  'rule',
  'standard',
  'team',
  'review',
  'verified',
  'avoid',
  'never',
  'always',
]);

export function tokenizeMemoryText(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function overlapCoefficient(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  return intersection / Math.min(a.size, b.size);
}

/**
 * Ranks recalled Hindsight memories by contextual relevance to the code submission,
 * preferring verified team standards and filtering out unrelated low-overlap memories.
 */
export function rankAndFilterMemories(params: {
  memories: RecalledMemory[];
  sourceCode: string;
  contextDescription: string;
  astMetrics: PythonAstMetrics;
  localProposals?: MemoryProposal[];
}): RecalledMemory[] {
  const codeTokens = tokenizeMemoryText(
    [
      params.sourceCode,
      params.contextDescription,
      params.astMetrics.imports.join(' '),
      params.astMetrics.findings.map((f) => `${f.title} ${f.category}`).join(' '),
    ].join(' '),
  );

  const localProposals = params.localProposals ?? [];

  const scored = params.memories.map((mem) => {
    const memTokens = tokenizeMemoryText(`${mem.text} ${mem.context ?? ''}`);
    let overlapCount = 0;
    const matchedTerms: string[] = [];

    for (const tok of memTokens) {
      if (codeTokens.has(tok)) {
        overlapCount += 1;
        if (matchedTerms.length < 4) matchedTerms.push(tok);
      }
    }

    const jaccard = jaccardSimilarity(memTokens, codeTokens);
    // Only boost verified standards when at least one code/AST token actually overlaps
    const verifiedBoost = mem.source === 'verified_standard' && overlapCount > 0 ? 0.25 : 0;
    const baseScore = typeof mem.score === 'number' ? mem.score : 0.35;
    const combinedScore = Number((baseScore + jaccard * 0.9 + verifiedBoost).toFixed(3));

    // Enrich provenance from persisted local governance record if matching text/document exists
    const matchedProposal =
      localProposals.find(
        (p) =>
          p.trustTier !== 'rejected' &&
          (mem.text.includes(p.title) || mem.text.includes(p.content.slice(0, 60))),
      ) ?? undefined;

    const relevanceReason =
      matchedTerms.length > 0
        ? `Matches code context & patterns (${matchedTerms.join(', ')})`
        : mem.source === 'verified_standard'
          ? 'Verified Python engineering standard returned by semantic recall'
          : 'Matched semantic context from Hindsight bank';

    return {
      memory: {
        ...mem,
        score: combinedScore,
        relevanceReason,
        localProposalId: matchedProposal?.id,
        sourceReviewId: matchedProposal?.reviewId,
        approvedAt: matchedProposal?.updatedAt,
      },
      overlapCount,
      baseScore,
      combinedScore,
    };
  });

  // Require real token overlap with code/AST/context (or a genuinely high raw semantic score >= 0.72)
  return scored
    .filter((entry) => entry.overlapCount > 0 || entry.baseScore >= 0.72)
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, 6)
    .map((entry) => entry.memory);
}

/**
 * Detects potential duplicate or overlapping coding standards before retention.
 * Never auto-merges or deletes; returns ranked candidates for developer review.
 */
export function findSimilarMemories(
  candidateTitle: string,
  candidateContent: string,
  existingProposals: MemoryProposal[],
  excludeId?: string,
): DuplicateMemoryCandidate[] {
  const targetTokens = tokenizeMemoryText(`${candidateTitle} ${candidateContent}`);
  if (targetTokens.size === 0) return [];

  const matches: DuplicateMemoryCandidate[] = [];
  for (const prop of existingProposals) {
    if (prop.id === excludeId || prop.trustTier === 'rejected') continue;
    const propTokens = tokenizeMemoryText(`${prop.title} ${prop.content}`);
    let intersection = 0;
    for (const tok of targetTokens) {
      if (propTokens.has(tok)) intersection += 1;
    }
    const sim = jaccardSimilarity(targetTokens, propTokens);
    const containment = overlapCoefficient(targetTokens, propTokens);
    const exactTitleMatch =
      prop.title.trim().toLowerCase() === candidateTitle.trim().toLowerCase();

    if (exactTitleMatch || sim >= 0.34 || (intersection >= 3 && containment >= 0.55)) {
      const effectiveScore = exactTitleMatch
        ? Math.max(sim, 0.92)
        : Number(Math.max(sim, containment * 0.85).toFixed(2));
      matches.push({
        proposal: prop,
        similarity: effectiveScore,
        reason: exactTitleMatch
          ? 'Identical rule title already exists in team governance.'
          : `${Math.round(effectiveScore * 100)}% keyword & rule overlap with existing standard.`,
      });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}
