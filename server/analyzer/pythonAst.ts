import { spawn } from 'node:child_process';
import path from 'node:path';
import type {
  AppliedMemoryExplanation,
  PythonAstMetrics,
  RecalledMemory,
  ReviewCategory,
  ReviewerDimension,
  ReviewFinding,
  ReviewPassStat,
  ReviewSummary,
  SeverityBreakdown,
  SeverityLevel,
} from '../types.ts';

const VALID_SEVERITIES: SeverityLevel[] = [
  'Critical',
  'High',
  'Medium',
  'Low',
  'Informational',
];

const VALID_CATEGORIES: ReviewCategory[] = [
  'Bugs and Logical Errors',
  'Security Vulnerabilities',
  'Performance Issues',
  'Code Quality',
  'Maintainability',
  'Readability',
  'Best-Practice Violations',
  'Team Coding Standard Violations',
];

export const MAX_CODE_BYTES = 200_000; // 200 KB limit for submitted source code

export function normalizeSeverity(raw: unknown): SeverityLevel {
  if (typeof raw !== 'string') return 'Informational';
  const lowered = raw.trim().toLowerCase();
  const match = VALID_SEVERITIES.find((s) => s.toLowerCase() === lowered);
  return match ?? 'Medium';
}

export function normalizeCategory(raw: unknown): ReviewCategory {
  if (typeof raw !== 'string') return 'Code Quality';
  const lowered = raw.trim().toLowerCase();
  const exact = VALID_CATEGORIES.find((c) => c.toLowerCase() === lowered);
  if (exact) return exact;
  if (lowered.includes('security') || lowered.includes('sql') || lowered.includes('vuln')) {
    return 'Security Vulnerabilities';
  }
  if (lowered.includes('bug') || lowered.includes('logic')) {
    return 'Bugs and Logical Errors';
  }
  if (lowered.includes('perf')) {
    return 'Performance Issues';
  }
  if (lowered.includes('maintain')) {
    return 'Maintainability';
  }
  if (lowered.includes('read')) {
    return 'Readability';
  }
  if (lowered.includes('standard') || lowered.includes('team')) {
    return 'Team Coding Standard Violations';
  }
  if (lowered.includes('best')) {
    return 'Best-Practice Violations';
  }
  return 'Code Quality';
}

export function inferReviewerDimension(
  category: ReviewCategory,
  explicit?: unknown,
): ReviewerDimension {
  if (
    explicit === 'Security' ||
    explicit === 'Bugs' ||
    explicit === 'Performance' ||
    explicit === 'Code Quality'
  ) {
    return explicit;
  }
  if (category === 'Security Vulnerabilities') return 'Security';
  if (category === 'Bugs and Logical Errors') return 'Bugs';
  if (category === 'Performance Issues') return 'Performance';
  return 'Code Quality';
}

export function sanitizeCodeForPrompt(code: string): string {
  // Neutralize closing XML delimiter tags inside untrusted source code to mitigate prompt injection
  return code
    .replace(/<\/untrusted_source_code>/gi, '<\\/untrusted_source_code>')
    .replace(/<untrusted_source_code>/gi, '<\\untrusted_source_code>');
}

export function computeReviewPasses(findings: ReviewFinding[]): ReviewPassStat[] {
  const dimensions: ReviewerDimension[] = ['Security', 'Bugs', 'Performance', 'Code Quality'];
  return dimensions.map((reviewer) => {
    const matching = findings.filter(
      (f) => inferReviewerDimension(f.category, f.reviewerDimension) === reviewer,
    );
    return {
      reviewer,
      findingsCount: matching.length,
      confirmedStaticCount: matching.filter((f) => f.confirmedStatic).length,
    };
  });
}

export function computeReviewSummary(
  findings: ReviewFinding[],
  recalledMemoriesCount: number,
  overallText?: string,
): ReviewSummary {
  const breakdown: SeverityBreakdown = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Informational: 0,
  };

  let staticCount = 0;
  let aiCount = 0;

  for (const finding of findings) {
    breakdown[finding.severity] += 1;
    if (finding.confirmedStatic) {
      staticCount += 1;
    } else {
      aiCount += 1;
    }
  }

  let riskAssessment: ReviewSummary['riskAssessment'] = 'Clean';
  if (breakdown.Critical > 0) {
    riskAssessment = 'Critical Risk';
  } else if (breakdown.High > 0) {
    riskAssessment = 'Elevated Risk';
  } else if (breakdown.Medium > 0) {
    riskAssessment = 'Moderate Risk';
  } else if (breakdown.Low > 0 || breakdown.Informational > 0) {
    riskAssessment = 'Low Risk';
  }

  const defaultSummary =
    findings.length === 0
      ? 'No static or semantic issues detected across the submitted Python module.'
      : `Identified ${findings.length} finding${findings.length === 1 ? '' : 's'} (${staticCount} static AST, ${aiCount} AI/memory review) with ${breakdown.Critical} critical and ${breakdown.High} high severity items.`;

  return {
    overallSummary: overallText && overallText.trim().length > 0 ? overallText.trim() : defaultSummary,
    riskAssessment,
    totalFindings: findings.length,
    severityBreakdown: breakdown,
    staticFindingsCount: staticCount,
    aiFindingsCount: aiCount,
    memoriesAppliedCount: recalledMemoriesCount,
  };
}

function matchMemoryForStaticRule(
  ruleId: string,
  title: string,
  recalledMemories: RecalledMemory[],
): RecalledMemory | undefined {
  return recalledMemories.find((m) => {
    const text = m.text.toLowerCase();
    if (ruleId === 'CM-SEC-SQLI' && (text.includes('parameterized') || text.includes('sql'))) {
      return true;
    }
    if (ruleId === 'CM-BUG-BARE-EXCEPT' && text.includes('except')) {
      return true;
    }
    if (
      (ruleId === 'CM-BUG-RESOURCE-LEAK' || ruleId === 'CM-BUG-SQLITE-CURSOR-WITH') &&
      (text.includes('cursor') || text.includes('context manager') || text.includes('close'))
    ) {
      return true;
    }
    if (ruleId === 'CM-SEC-PATH' && (text.includes('path') || text.includes('traversal'))) {
      return true;
    }
    if (ruleId === 'CM-SEC-CMD' && (text.includes('subprocess') || text.includes('shell'))) {
      return true;
    }
    if (title.toLowerCase().includes('mutable') && text.includes('mutable')) {
      return true;
    }
    return false;
  });
}

export function buildStaticFindings(
  astResult: PythonAstMetrics,
  fileName: string,
  recalledMemories: RecalledMemory[],
): ReviewFinding[] {
  return astResult.findings.map((f, index) => {
    const matchingMemory = matchMemoryForStaticRule(f.ruleId, f.title, recalledMemories);
    let appliedMemory: AppliedMemoryExplanation | undefined;

    if (matchingMemory) {
      appliedMemory = {
        memoryId: matchingMemory.id,
        memoryTitle: matchingMemory.text.split('\n')[0].slice(0, 140),
        isVerifiedStandard: matchingMemory.source === 'verified_standard',
        whyApplied:
          matchingMemory.relevanceReason ||
          `AST rule ${f.ruleId} aligns with recalled ${matchingMemory.source === 'verified_standard' ? 'verified team standard' : 'team memory'}.`,
        influence:
          'Corroborated deterministic AST detection with team standard enforcement.',
        sourceLabel:
          matchingMemory.source === 'verified_standard'
            ? 'Previously approved verified team standard'
            : 'Retained Hindsight engineering experience',
        sourceReviewId: matchingMemory.sourceReviewId,
        approvedAt: matchingMemory.approvedAt,
      };
    }

    return {
      id: `static-${index + 1}-${f.ruleId.toLowerCase()}`,
      ruleId: f.ruleId,
      title: f.title,
      category: f.category,
      reviewerDimension: inferReviewerDimension(f.category, f.reviewerDimension),
      severity: f.severity,
      fileName,
      line: f.line,
      endLine: f.endLine,
      evidence: f.snippet,
      explanation: f.explanation,
      whyItMatters: f.whyItMatters,
      recommendation: f.recommendation,
      suggestedCode: f.suggestedCode,
      recalledMemoryRef: matchingMemory ? matchingMemory.text : undefined,
      appliedMemory,
      origin: matchingMemory ? 'combined_ast_ai_memory' : 'static_analysis',
      confirmedStatic: f.confirmed,
      confidence: f.confidence,
      developerStatus: 'pending',
    };
  });
}

function findingTopicTokens(f: ReviewFinding): Set<string> {
  const text = `${f.title} ${f.explanation} ${f.evidence ?? ''}`.toLowerCase();
  const raw = text.replace(/[^a-z0-9_]+/g, ' ').split(/\s+/);
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'line', 'code',
    'call', 'not', 'use', 'using', 'via', 'should', 'must', 'without', 'potential',
  ]);
  const tokens = new Set<string>();
  for (const w of raw) {
    if (w.length >= 3 && !stop.has(w)) tokens.add(w);
  }
  return tokens;
}

function findingsOverlap(staticFinding: ReviewFinding, aiFinding: ReviewFinding): boolean {
  if (Math.abs(staticFinding.line - aiFinding.line) > 2) return false;

  if (
    staticFinding.category === aiFinding.category ||
    (staticFinding.reviewerDimension &&
      staticFinding.reviewerDimension === aiFinding.reviewerDimension)
  ) {
    return true;
  }

  // Cross-category overlap on near-identical line (e.g. AST Bugs vs AI Code Quality / Team Standard)
  const aTokens = findingTopicTokens(staticFinding);
  const bTokens = findingTopicTokens(aiFinding);
  let shared = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) shared += 1;
  }
  if (shared >= 2) return true;

  const combinedStatic = `${staticFinding.ruleId ?? ''} ${staticFinding.title}`.toLowerCase();
  const combinedAi = `${aiFinding.title} ${aiFinding.explanation}`.toLowerCase();
  if (
    (combinedStatic.includes('cursor') && combinedAi.includes('cursor')) ||
    (combinedStatic.includes('sql') && combinedAi.includes('sql')) ||
    (combinedStatic.includes('except') && combinedAi.includes('except'))
  ) {
    return true;
  }

  return false;
}

export function mergeFindings(
  staticFindings: ReviewFinding[],
  aiFindings: ReviewFinding[],
): ReviewFinding[] {
  const merged: ReviewFinding[] = staticFindings.map((f) => ({ ...f }));

  for (const aiItem of aiFindings) {
    const target = merged.find((st) => findingsOverlap(st, aiItem));

    if (target) {
      if (!target.recalledMemoryRef && aiItem.recalledMemoryRef) {
        target.recalledMemoryRef = aiItem.recalledMemoryRef;
      }
      if (!target.appliedMemory && aiItem.appliedMemory) {
        target.appliedMemory = aiItem.appliedMemory;
      }
      if (target.confirmedStatic && (target.appliedMemory || target.recalledMemoryRef)) {
        target.origin = 'combined_ast_ai_memory';
      }
      continue;
    }

    merged.push(aiItem);
  }

  const order: Record<ReviewFinding['severity'], number> = {
    Critical: 0,
    High: 1,
    Medium: 2,
    Low: 3,
    Informational: 4,
  };
  return merged.sort((a, b) => order[a.severity] - order[b.severity] || a.line - b.line);
}

export async function analyzePythonAst(sourceCode: string): Promise<PythonAstMetrics> {
  if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
    throw new Error('Source code must be a non-empty string.');
  }
  if (Buffer.byteLength(sourceCode, 'utf8') > MAX_CODE_BYTES) {
    throw new Error(`Submitted source code exceeds the ${MAX_CODE_BYTES / 1000} KB limit.`);
  }

  const scriptPath = path.resolve(process.cwd(), 'server', 'analyzer', 'ast_inspector.py');

  return new Promise<PythonAstMetrics>((resolve, reject) => {
    const child = spawn('python3', [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    const MAX_STREAM_BYTES = 2 * 1024 * 1024;
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const finishSuccess = (metrics: PythonAstMetrics) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(metrics);
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill failures on already-exited processes
      }
      finishError(new Error('Python AST analyzer timed out after 5 seconds.'));
    }, 5000);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_STREAM_BYTES) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_STREAM_BYTES) {
        stderr += chunk.toString('utf8');
      }
    });

    child.stdin.on('error', (err) => {
      // Prevent unhandled EPIPE if python3 exits before stdin completes
      if ((err as NodeJS.ErrnoException).code !== 'EPIPE') {
        finishError(new Error(`Failed to send code to Python AST analyzer: ${err.message}`));
      }
    });

    child.on('error', (err) => {
      finishError(new Error(`Python AST analyzer failed to launch: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        finishError(new Error(`Python AST analyzer exited with code ${code}: ${stderr.trim() || 'Unknown parser failure'}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as PythonAstMetrics;
        if (!parsed || typeof parsed !== 'object') {
          finishError(new Error('Python AST analyzer returned an invalid payload.'));
          return;
        }
        finishSuccess(parsed);
      } catch (err) {
        finishError(new Error(`Failed to parse Python AST output: ${(err as Error).message}`));
      }
    });

    child.stdin.end(sourceCode, 'utf8');
  });
}
