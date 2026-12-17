import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAndValidateGroqResponse,
  sanitizeApiError,
} from './groqService.ts';
import { parseAutoFixResponse, validatePythonAutoFix } from './autoFixService.ts';
import { buildRecallQuery } from './hindsightService.ts';
import { analyzePythonAst } from '../analyzer/pythonAst.ts';

test('parseAndValidateGroqResponse grounds memory attribution in recalledMemories', () => {
  const payload = JSON.stringify({
    overallSummary: 'SQL concatenation detected and memory rule applied.',
    findings: [
      {
        title: 'Unparameterized SQL query',
        category: 'Team Coding Standard Violations',
        reviewerDimension: 'Security',
        severity: 'Critical',
        line: 4,
        explanation: 'Constructs SQL using string formatting.',
        whyItMatters: 'Allows SQL injection.',
        recommendation: 'Use parameterized cursor.execute.',
        recalledMemoryRef: '[Memory #1] Team requires parameterized SQL queries.',
        whyMemoryApplied: 'Matches SQL cursor.execute call in repository.',
        confidence: 'Confirmed', // Should be downgraded for AI-only finding
      },
    ],
  });

  const parsed = parseAndValidateGroqResponse(payload, 'queries.py', [
    {
      id: 'mem-1',
      text: 'Team requires parameterized SQL queries.',
      type: 'world',
      source: 'verified_standard',
      sourceReviewId: 'rev-001',
    },
  ]);
  assert.equal(parsed.overallSummary, 'SQL concatenation detected and memory rule applied.');
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0].confirmedStatic, false);
  assert.equal(parsed.findings[0].confidence, 'Medium');
  assert.equal(parsed.findings[0].origin, 'memory_standard');
  assert.equal(parsed.findings[0].appliedMemory?.isVerifiedStandard, true);
  assert.equal(parsed.findings[0].appliedMemory?.sourceReviewId, 'rev-001');
});

test('parseAndValidateGroqResponse strips fabricated memory refs when no memories were recalled', () => {
  const payload = JSON.stringify({
    overallSummary: 'Review completed.',
    findings: [
      {
        title: 'Bare except clause',
        category: 'Bugs and Logical Errors',
        severity: 'High',
        line: 3,
        explanation: 'Catches everything.',
        recommendation: 'Catch specific exceptions.',
        recalledMemoryRef: '[Memory #99] Fabricated memory',
      },
    ],
  });

  const parsed = parseAndValidateGroqResponse(payload, 'app.py', []);
  assert.equal(parsed.findings[0].origin, 'ai_review');
  assert.equal(parsed.findings[0].recalledMemoryRef, undefined);
  assert.equal(parsed.findings[0].appliedMemory, undefined);
});

test('parseAndValidateGroqResponse strips markdown code fences', () => {
  const fenced = '```json\n{"overallSummary":"Clean","findings":[]}\n```';
  const parsed = parseAndValidateGroqResponse(fenced, 'app.py');
  assert.equal(parsed.overallSummary, 'Clean');
  assert.equal(parsed.findings.length, 0);
});

test('parseAndValidateGroqResponse rejects malformed JSON', () => {
  assert.throws(() => parseAndValidateGroqResponse('not json {', 'app.py'));
});

test('parseAutoFixResponse parses valid AutoFix JSON and rejects empty code', () => {
  const raw = JSON.stringify({
    correctedCode: 'def safe(cursor, uid):\n    cursor.execute("SELECT * FROM u WHERE id = ?", (uid,))\n',
    explanation: 'Replaced f-string SQL with bound parameter tuple.',
    changeSummary: 'Parameterized SQL query',
  });
  const parsed = parseAutoFixResponse(raw);
  assert.ok(parsed.correctedCode.includes('cursor.execute'));
  assert.equal(parsed.changeSummary, 'Parameterized SQL query');

  assert.throws(() => parseAutoFixResponse('{"correctedCode":"   "}'));
});

test('validatePythonAutoFix confirms SQLi AST rule is resolved after parameterization', async () => {
  const beforeCode = `
def get_user(cursor, username):
    cursor.execute(f"SELECT id FROM users WHERE username = '{username}'")
`;
  const afterCode = `
def get_user(cursor, username):
    cursor.execute("SELECT id FROM users WHERE username = ?", (username,))
`;
  const beforeAst = await analyzePythonAst(beforeCode);
  assert.ok(beforeAst.findings.some((f) => f.ruleId === 'CM-SEC-SQLI'));

  const validation = await validatePythonAutoFix({
    originalAst: beforeAst,
    correctedCode: afterCode,
    targetRuleId: 'CM-SEC-SQLI',
  });
  assert.equal(validation.validSyntax, true);
  assert.equal(validation.targetRuleResolved, true);
  assert.equal(validation.staticIssuesAfter, 0);
});

test('sanitizeApiError redacts API keys and Bearer tokens', () => {
  const msg = sanitizeApiError(new Error('Failed with key gsk_1234567890abcdef and Bearer secret.jwt.token'));
  assert.equal(msg.includes('gsk_1234567890abcdef'), false);
  assert.equal(msg.includes('secret.jwt.token'), false);
  assert.ok(msg.includes('[REDACTED_KEY]'));
});

test('buildRecallQuery constructs focused semantic query from AST and SQL usage', () => {
  const query = buildRecallQuery({
    sourceCode: 'cursor.execute(f"SELECT * FROM users WHERE id = {uid}")',
    contextDescription: 'User lookup endpoint',
    astMetrics: {
      validSyntax: true,
      linesOfCode: 5,
      nonEmptyLines: 5,
      functions: [{ name: 'fetch_user', line: 1, endLine: 5, argsCount: 1, complexity: 1, maxNesting: 0, hasDocstring: false }],
      classes: [],
      imports: ['sqlite3'],
      findings: [],
    },
  });
  assert.ok(query.includes('User lookup endpoint'));
  assert.ok(query.includes('sqlite3'));
  assert.ok(query.includes('parameterization'));
});

test('validatePythonAutoFix rejects sqlite3 with conn.cursor() regression and accepts try/finally cursor.close()', async () => {
  const beforeCode = `
import sqlite3

def get_user(username: str):
    with sqlite3.connect("users.db") as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
        return cursor.fetchone()
`;
  const badFix = `
import sqlite3

def get_user(username: str):
    with sqlite3.connect("users.db") as conn:
        with conn.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
            return cursor.fetchone()
`;
  const goodFix = `
import sqlite3

def get_user(username: str):
    with sqlite3.connect("users.db") as conn:
        cursor = conn.cursor()
        try:
            cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
            return cursor.fetchone()
        finally:
            cursor.close()
`;

  const beforeAst = await analyzePythonAst(beforeCode);
  const badValidation = await validatePythonAutoFix({
    originalAst: beforeAst,
    correctedCode: badFix,
    targetRuleId: 'CM-BUG-RESOURCE-LEAK',
  });
  assert.equal(badValidation.targetRuleResolved, false);
  assert.ok(badValidation.remainingStaticRules.includes('CM-BUG-SQLITE-CURSOR-WITH'));

  const goodValidation = await validatePythonAutoFix({
    originalAst: beforeAst,
    correctedCode: goodFix,
    targetRuleId: 'CM-BUG-RESOURCE-LEAK',
  });
  assert.equal(goodValidation.validSyntax, true);
  assert.equal(goodValidation.targetRuleResolved, true);
  assert.equal(goodValidation.staticIssuesAfter, 0);
});

test('parseAndValidateGroqResponse strips <think> blocks and clamps out-of-range lines', () => {
  const raw = `<think>Reasoning about lines...</think>\nHere is the review:\n{"overallSummary":"Checked.","findings":[{"title":"Bad line","category":"Code Quality","severity":"Low","line":9999,"endLine":-5,"explanation":"Out of range line.","recommendation":"Fix it."}]}`;
  const parsed = parseAndValidateGroqResponse(raw, 'sample.py', [], 'line1\nline2\nline3');
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0].line, 3);
  assert.equal(parsed.findings[0].endLine, 3);
});

test('validatePythonAutoFix handles null-byte correctedCode without throwing', async () => {
  const beforeAst = await analyzePythonAst('x = 1\n');
  const res = await validatePythonAutoFix({
    originalAst: beforeAst,
    correctedCode: 'x = "\x00"\n',
    targetRuleId: 'CM-SEC-SQLI',
  });
  assert.equal(res.validSyntax, false);
  assert.ok(res.syntaxError);
  assert.equal(res.targetRuleResolved, false);
});

