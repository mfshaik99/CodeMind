import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLineDiff } from './diff.ts';
import { findSimilarMemories, rankAndFilterMemories } from './memoryUtils.ts';
import type { MemoryProposal, RecalledMemory } from '../types.ts';

test('computeLineDiff accurately detects added, removed, and modified lines', () => {
  const before = [
    'def get_user(cursor, username):',
    '    q = f"SELECT * FROM users WHERE name = \'{username}\'"',
    '    cursor.execute(q)',
    '    return cursor.fetchone()',
  ].join('\n');

  const after = [
    'def get_user(cursor, username):',
    '    cursor.execute("SELECT * FROM users WHERE name = ?", (username,))',
    '    return cursor.fetchone()',
  ].join('\n');

  const diff = computeLineDiff(before, after);
  assert.equal(diff.hasChanges, true);
  assert.ok(diff.modifiedLines + diff.removedLines + diff.addedLines >= 2);
  assert.equal(diff.rows[0].type, 'equal');
  assert.equal(diff.rows[diff.rows.length - 1].type, 'equal');
});

test('rankAndFilterMemories filters unrelated noise and prioritizes verified SQL standards', () => {
  const candidates: RecalledMemory[] = [
    {
      id: 'unrelated',
      text: 'Prefer React functional hooks over class components in frontend dashboards.',
      type: 'world',
      source: 'hindsight',
      score: 0.2,
    },
    {
      id: 'sql-std',
      text: 'Always use parameterized SQL queries with psycopg2 or sqlite3 cursor.execute.',
      type: 'world',
      source: 'verified_standard',
      score: 0.75,
    },
  ];

  const ranked = rankAndFilterMemories({
    memories: candidates,
    sourceCode: 'cursor.execute(f"SELECT * FROM users WHERE username = {username}")',
    contextDescription: 'PostgreSQL authentication query',
    astMetrics: {
      validSyntax: true,
      linesOfCode: 4,
      nonEmptyLines: 4,
      functions: [],
      classes: [],
      imports: ['sqlite3'],
      findings: [],
    },
  });

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 'sql-std');
  assert.ok(ranked[0].relevanceReason);
});

test('findSimilarMemories detects duplicate or overlapping standards', () => {
  const proposals: MemoryProposal[] = [
    {
      id: 'p-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      title: 'Require Parameterized SQL Queries',
      content: 'Use parameterized cursor.execute calls instead of string concatenation or f-strings.',
      language: 'python',
      category: 'Security Vulnerabilities',
      severity: 'Critical',
      sourceContext: 'auth.py',
      trustTier: 'verified_standard',
      hindsightSynced: true,
    },
    {
      id: 'p-2',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      title: 'Avoid bare except blocks',
      content: 'Catch specific exception subclasses instead of bare except.',
      language: 'python',
      category: 'Bugs and Logical Errors',
      severity: 'High',
      sourceContext: 'orders.py',
      trustTier: 'verified_standard',
      hindsightSynced: true,
    },
  ];

  const dups = findSimilarMemories(
    'Require Parameterized SQL Queries',
    'Never build SQL queries with f-strings; pass parameterized arguments to cursor.execute.',
    proposals,
  );

  assert.equal(dups.length, 1);
  assert.equal(dups[0].proposal.id, 'p-1');
  assert.ok(dups[0].similarity >= 0.34);
});

test('rankAndFilterMemories excludes unrelated verified standards when token overlap is zero', () => {
  const candidates: RecalledMemory[] = [
    {
      id: 'cursor-std',
      text: 'Ensure database cursors are closed using try/finally cursor.close() for sqlite3.',
      type: 'world',
      source: 'verified_standard',
      score: 0.35,
    },
  ];

  const ranked = rankAndFilterMemories({
    memories: candidates,
    sourceCode: 'def broken(:\n  pass',
    contextDescription: 'Syntax check',
    astMetrics: {
      validSyntax: false,
      linesOfCode: 2,
      nonEmptyLines: 2,
      functions: [],
      classes: [],
      imports: [],
      findings: [],
    },
  });

  assert.equal(ranked.length, 0);
});

test('findSimilarMemories detects paraphrased duplicate rules via overlap containment', () => {
  const proposals: MemoryProposal[] = [
    {
      id: 'p-cursor',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      title: 'SQLite Cursor Cleanup Standard',
      content:
        'For sqlite3, open connections with sqlite3.connect and close every cursor in a try finally cursor.close block.',
      language: 'python',
      category: 'Bugs and Logical Errors',
      severity: 'High',
      sourceContext: 'orders.py',
      trustTier: 'verified_standard',
      hindsightSynced: true,
    },
  ];

  const dups = findSimilarMemories(
    'Close SQLite Cursors Properly',
    'Close sqlite3 cursor inside try finally block.',
    proposals,
  );
  assert.equal(dups.length, 1);
  assert.equal(dups[0].proposal.id, 'p-cursor');
});

