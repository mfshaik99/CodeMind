import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizePythonLine } from './theme';
import { filterAndSortReviews, highestSeverityOfReview } from './reviewFilters';
import type { ReviewListItem } from '../types';

function makeReview(overrides: Partial<ReviewListItem>): ReviewListItem {
  return {
    id: 'rev_1',
    createdAt: '2026-12-16T10:00:00.000Z',
    fileName: 'auth.py',
    language: 'python',
    contextDescription: 'Auth lookup',
    summary: {
      overallSummary: 'Summary',
      riskAssessment: 'Critical Risk',
      totalFindings: 2,
      severityBreakdown: { Critical: 1, High: 1, Medium: 0, Low: 0, Informational: 0 },
      staticFindingsCount: 1,
      aiFindingsCount: 1,
      memoriesAppliedCount: 0,
    },
    modelUsed: null,
    groqStatus: 'completed',
    hindsightStatus: 'empty',
    status: 'reviewed',
    ...overrides,
  };
}

test('tokenizePythonLine identifies keywords, functions, strings, and comments', () => {
  const tokens = tokenizePythonLine('def get_user(uid): # fetch row');
  assert.equal(tokens[0].type, 'keyword');
  assert.equal(tokens[0].value, 'def');
  assert.ok(tokens.some((t) => t.type === 'function' && t.value === 'get_user'));
  assert.ok(tokens.some((t) => t.type === 'comment' && t.value === '# fetch row'));

  const sqlTokens = tokenizePythonLine('cursor.execute(f"SELECT * FROM users")');
  assert.ok(sqlTokens.some((t) => t.type === 'string' && t.value.includes('SELECT')));
});

test('filterAndSortReviews filters by filename, severity, date range, and sorts properly', () => {
  const now = new Date('2026-12-16T12:00:00.000Z').getTime();
  const list: ReviewListItem[] = [
    makeReview({ id: '1', fileName: 'old_file.py', createdAt: '2026-11-01T10:00:00.000Z' }),
    makeReview({
      id: '2',
      fileName: 'orders.py',
      createdAt: '2026-12-15T10:00:00.000Z',
      summary: {
        overallSummary: 'Clean file',
        riskAssessment: 'Clean',
        totalFindings: 0,
        severityBreakdown: { Critical: 0, High: 0, Medium: 0, Low: 0, Informational: 0 },
        staticFindingsCount: 0,
        aiFindingsCount: 0,
        memoriesAppliedCount: 0,
      },
    }),
    makeReview({ id: '3', fileName: 'users.py', createdAt: '2026-12-16T11:00:00.000Z' }),
  ];

  assert.equal(highestSeverityOfReview(list[1]), 'Clean');
  assert.equal(highestSeverityOfReview(list[0]), 'Critical');

  const recentOnly = filterAndSortReviews(list, {
    searchQuery: '',
    severityFilter: 'all',
    dateRange: '7d',
    sortBy: 'latest',
    nowMs: now,
  });
  assert.deepEqual(
    recentOnly.map((r) => r.id),
    ['3', '2'],
  );

  const criticalOnly = filterAndSortReviews(list, {
    searchQuery: 'users',
    severityFilter: 'Critical',
    dateRange: 'all',
    sortBy: 'latest',
    nowMs: now,
  });
  assert.deepEqual(
    criticalOnly.map((r) => r.id),
    ['3'],
  );
});
