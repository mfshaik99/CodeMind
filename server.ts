import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  analyzePythonAst,
  buildStaticFindings,
  computeReviewPasses,
  computeReviewSummary,
  MAX_CODE_BYTES,
  mergeFindings,
  normalizeCategory,
  normalizeSeverity,
} from './server/analyzer/pythonAst.ts';
import {
  AVAILABLE_GROQ_MODELS,
  getDefaultGroqModel,
  isGroqConfigured,
  runGroqCodeReview,
  sanitizeApiError,
} from './server/services/groqService.ts';
import {
  generateGroqAutoFix,
  validatePythonAutoFix,
} from './server/services/autoFixService.ts';
import {
  getDefaultBankId,
  getHindsightDisplayUrl,
  isHindsightConfigured,
  listHindsightBankMemories,
  recallMemoriesFromHindsight,
  reflectWithHindsight,
  retainMemoryInHindsight,
  testHindsightConnection,
} from './server/services/hindsightService.ts';
import { findSimilarMemories } from './server/utils/memoryUtils.ts';
import { store } from './server/db/store.ts';
import type {
  AutoFixRecord,
  IntegrationStatus,
  MemoryProposal,
  ReviewFinding,
  ReviewRecord,
  TrustTier,
} from './server/types.ts';

const PORT = Number(process.env.PORT) || 3000;

// Prevent accidental double-click duplicate submissions
const inFlightSubmissions = new Map<string, Promise<ReviewRecord>>();

function detectTechnologies(imports: string[], sourceCode: string): string {
  const detected = new Set<string>();
  const joined = `${imports.join(' ')} ${sourceCode}`.toLowerCase();
  if (joined.includes('sqlite')) detected.add('SQLite');
  if (joined.includes('psycopg') || joined.includes('postgres')) detected.add('PostgreSQL');
  if (joined.includes('sqlalchemy')) detected.add('SQLAlchemy');
  if (joined.includes('fastapi')) detected.add('FastAPI');
  if (joined.includes('flask')) detected.add('Flask');
  if (joined.includes('django')) detected.add('Django');
  if (joined.includes('subprocess')) detected.add('subprocess');
  if (joined.includes('yaml')) detected.add('PyYAML');
  if (joined.includes('pickle')) detected.add('pickle');
  if (joined.includes('requests')) detected.add('requests');
  return detected.size > 0 ? Array.from(detected).join(', ') : 'Python Standard Library';
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

async function getIntegrationStatus(opts?: { checkDb?: boolean }): Promise<IntegrationStatus> {
  let groqModel = getDefaultGroqModel();
  let bankId = getDefaultBankId();
  try {
    const settings = await store.getSettings();
    groqModel = settings.groqModel;
    bankId = settings.hindsightBankId;
  } catch (err) {
    if (!opts?.checkDb) throw err;
  }
  return {
    groq: {
      configured: isGroqConfigured(),
      defaultModel: groqModel,
      availableModels: [...AVAILABLE_GROQ_MODELS],
    },
    hindsight: {
      configured: isHindsightConfigured(),
      baseUrlConfigured: Boolean(process.env.HINDSIGHT_BASE_URL?.trim()),
      baseUrlDisplay: getHindsightDisplayUrl(),
      bankId,
    },
    database: {
      engine: store.getEngine(),
      configuredUrl: Boolean(process.env.DATABASE_URL?.trim()),
    },
    analyzers: {
      pythonAst: { available: true, version: 'Python 3.11 AST' },
      ruff: { available: false },
      bandit: { available: false },
    },
  };
}

async function createApp() {
  void store.init().catch((err) => {
    console.error('Database initialization warning:', err);
  });
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const [status, dbCheck] = await Promise.all([
        getIntegrationStatus({ checkDb: true }),
        store.ping(),
      ]);
      res.json({
        ok: true,
        databaseConnected: dbCheck.connected,
        ...(dbCheck.error ? { databaseError: sanitizeApiError(dbCheck.error) } : {}),
        status,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: sanitizeApiError(err) });
    }
  });

  app.get('/api/dashboard', async (_req, res) => {
    try {
      const [reviews, proposals, activity, autoFixes, integrationStatus] = await Promise.all([
        store.listReviews(),
        store.listMemoryProposals(),
        store.listActivity(200),
        store.listAllAutoFixes(),
        getIntegrationStatus(),
      ]);

      let issuesIdentified = 0;
      let securityFindings = 0;
      const severityTotals = {
        Critical: 0,
        High: 0,
        Medium: 0,
        Low: 0,
        Informational: 0,
      };
      const categoryCounts = new Map<string, number>();
      const titleFrequency = new Map<string, { title: string; count: number; category: string }>();

      for (const r of reviews) {
        issuesIdentified += r.summary.totalFindings;
        severityTotals.Critical += r.summary.severityBreakdown.Critical;
        severityTotals.High += r.summary.severityBreakdown.High;
        severityTotals.Medium += r.summary.severityBreakdown.Medium;
        severityTotals.Low += r.summary.severityBreakdown.Low;
        severityTotals.Informational += r.summary.severityBreakdown.Informational;

        for (const f of r.findings) {
          if (f.category === 'Security Vulnerabilities') securityFindings += 1;
          categoryCounts.set(f.category, (categoryCounts.get(f.category) ?? 0) + 1);
          const normTitle = f.title.trim();
          const existing = titleFrequency.get(normTitle.toLowerCase());
          if (existing) {
            existing.count += 1;
          } else {
            titleFrequency.set(normTitle.toLowerCase(), {
              title: normTitle,
              count: 1,
              category: f.category,
            });
          }
        }
      }

      const memoriesRetained = proposals.filter(
        (p) => p.hindsightSynced && p.trustTier !== 'rejected',
      ).length;
      const verifiedStandardsCount = proposals.filter(
        (p) => p.trustTier === 'verified_standard',
      ).length;
      const acceptedFixes = autoFixes.filter((f) => f.status === 'accepted').length;
      const resolvedFindings = autoFixes.filter(
        (f) => f.status === 'accepted' && f.resolutionState === 'resolved_by_review',
      ).length;
      const memoryRecallsCount = activity.filter(
        (a) => a.operation === 'recall' && a.status === 'succeeded',
      ).length;
      const reflectEventsCount = activity.filter(
        (a) => a.operation === 'reflect' && a.status === 'succeeded',
      ).length;

      const commonCategories = Array.from(categoryCounts.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

      const recurringPatterns = Array.from(titleFrequency.values())
        .filter((item) => item.count >= 2)
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      const issueTrends = reviews
        .slice(0, 10)
        .reverse()
        .map((r) => ({
          id: r.id,
          fileName: r.fileName,
          createdAt: r.createdAt,
          totalFindings: r.summary.totalFindings,
          securityCount: r.findings.filter((f) => f.category === 'Security Vulnerabilities').length,
          memoriesAppliedCount: r.summary.memoriesAppliedCount,
        }));

      res.json({
        metrics: {
          totalReviews: reviews.length,
          issuesIdentified,
          securityFindings,
          acceptedFixes,
          resolvedFindings,
          memoriesRetained,
          verifiedStandardsCount,
          memoryRecallsCount,
          reflectEventsCount,
        },
        analytics: {
          findingsBySeverity: severityTotals,
          commonCategories,
          recurringPatterns,
          issueTrends,
        },
        recentReviews: reviews.slice(0, 6).map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          fileName: r.fileName,
          language: r.language,
          overallSummary: r.summary.overallSummary,
          riskAssessment: r.summary.riskAssessment,
          totalFindings: r.summary.totalFindings,
          memoriesAppliedCount: r.summary.memoriesAppliedCount,
          status: r.status,
          reviewDurationMs: r.reviewDurationMs,
        })),
        recentActivity: activity.slice(0, 10),
        integrationStatus,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.get('/api/reviews', async (_req, res) => {
    try {
      const reviews = await store.listReviews();
      res.json({
        reviews: reviews.map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          fileName: r.fileName,
          language: r.language,
          contextDescription: r.contextDescription,
          summary: r.summary,
          modelUsed: r.modelUsed,
          groqStatus: r.groqStatus,
          hindsightStatus: r.hindsightStatus,
          status: r.status,
          reviewDurationMs: r.reviewDurationMs,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.get('/api/reviews/:id', async (req, res) => {
    try {
      const review = await store.getReview(req.params.id);
      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }
      const autoFixes = await store.listAutoFixesByReview(req.params.id);
      res.json({ review, autoFixes });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/reviews', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const sourceCode = typeof body.sourceCode === 'string' ? body.sourceCode : '';
      const rawFileName =
        typeof body.fileName === 'string' && body.fileName.trim()
          ? path.basename(body.fileName.trim())
          : 'submitted_module.py';
      const fileName = rawFileName.endsWith('.py') ? rawFileName : `${rawFileName}.py`;
      const language = body.language === 'python' || !body.language ? 'python' : null;
      const contextDescription =
        typeof body.contextDescription === 'string'
          ? body.contextDescription.trim().slice(0, 1000)
          : '';
      const parentReviewId =
        typeof body.parentReviewId === 'string' && body.parentReviewId.trim()
          ? body.parentReviewId.trim()
          : undefined;
      const sourceAutoFixId =
        typeof body.sourceAutoFixId === 'string' && body.sourceAutoFixId.trim()
          ? body.sourceAutoFixId.trim()
          : undefined;

      if (!language) {
        res.status(400).json({ error: 'Only Python ("python") is currently supported.' });
        return;
      }
      if (!sourceCode.trim()) {
        res.status(400).json({ error: 'Source code cannot be empty.' });
        return;
      }
      if (Buffer.byteLength(sourceCode, 'utf8') > MAX_CODE_BYTES) {
        res.status(413).json({ error: `Source code exceeds ${MAX_CODE_BYTES / 1000} KB limit.` });
        return;
      }

      const submissionKey = createHash('sha256')
        .update(`${fileName}::${contextDescription}::${sourceCode}::${sourceAutoFixId ?? ''}`)
        .digest('hex');

      const existingFlight = inFlightSubmissions.get(submissionKey);
      if (existingFlight) {
        const review = await existingFlight;
        const resolvedAutoFix = sourceAutoFixId
          ? await store.getAutoFix(sourceAutoFixId)
          : null;
        res.status(200).json({ review, resolvedAutoFix, deduplicated: true });
        return;
      }

      const runReviewPipeline = async (): Promise<ReviewRecord> => {
        const startTime = Date.now();
        const settings = await store.getSettings();
        const reviewId = `rev_${randomUUID().slice(0, 12)}`;
        const now = new Date().toISOString();

        const [astMetrics, localProposals] = await Promise.all([
          analyzePythonAst(sourceCode),
          store.listMemoryProposals(),
        ]);

        const recallResult = settings.autoRecall
          ? await recallMemoriesFromHindsight({
              bankId: settings.hindsightBankId,
              sourceCode,
              contextDescription,
              astMetrics,
              localProposals,
            })
          : {
              status: 'empty' as const,
              memories: [],
              query: '',
            };

        if (settings.autoRecall) {
          await store.logActivity({
            id: `act_${randomUUID().slice(0, 10)}`,
            createdAt: now,
            operation: 'recall',
            status:
              recallResult.status === 'requires_credentials'
                ? 'requires_credentials'
                : recallResult.status === 'failed'
                  ? 'failed'
                  : 'succeeded',
            summary:
              recallResult.status === 'recalled'
                ? `Recalled ${recallResult.memories.length} relevant team memories for ${fileName}`
                : recallResult.status === 'empty'
                  ? `No matching prior memories found in bank for ${fileName}`
                  : recallResult.error || 'Hindsight recall skipped',
            bankId: settings.hindsightBankId,
            reviewId,
            details:
              recallResult.memories.length > 0
                ? recallResult.memories.map((m) => m.text.split('\n')[0]).join(' | ')
                : undefined,
          });
        }

        const staticFindings = buildStaticFindings(
          astMetrics,
          fileName,
          recallResult.memories,
        );

        const groqResult = await runGroqCodeReview({
          sourceCode,
          fileName,
          contextDescription,
          astMetrics,
          recalledMemories: recallResult.memories,
          model: settings.groqModel,
        });

        const aiFindings = groqResult.ok ? groqResult.review.findings : [];
        const findings = mergeFindings(staticFindings, aiFindings);
        const summary = computeReviewSummary(
          findings,
          recallResult.memories.length,
          groqResult.ok ? groqResult.review.overallSummary : undefined,
        );
        const reviewPasses = computeReviewPasses(findings);
        const reviewDurationMs = Math.max(1, Date.now() - startTime);

        let resolvedFindingCount: number | undefined;
        if (sourceAutoFixId) {
          const autoFix = await store.getAutoFix(sourceAutoFixId);
          if (autoFix) {
            const stillPresent = findings.some((f) => {
              if (autoFix.findingRuleId && f.ruleId) {
                if (f.ruleId === autoFix.findingRuleId) return true;
                if (
                  autoFix.findingRuleId === 'CM-BUG-RESOURCE-LEAK' &&
                  f.ruleId === 'CM-BUG-SQLITE-CURSOR-WITH'
                ) {
                  return true;
                }
                return false;
              }
              return (
                f.category === autoFix.findingCategory &&
                f.title.toLowerCase() === autoFix.findingTitle.toLowerCase()
              );
            });
            const resolutionState = stillPresent
              ? 'unresolved_by_review'
              : 'resolved_by_review';
            resolvedFindingCount = stillPresent ? 0 : 1;

            const verifiedAt = new Date().toISOString();
            await store.saveAutoFix({
              ...autoFix,
              updatedAt: verifiedAt,
              resolutionState,
              resolvedByReviewId: reviewId,
            });

            await store.logActivity({
              id: `act_${randomUUID().slice(0, 10)}`,
              createdAt: verifiedAt,
              operation: 'autofix',
              status: 'succeeded',
              summary: stillPresent
                ? `Verification failed for "${autoFix.findingTitle}" — issue still present in review ${reviewId.slice(0, 8)}`
                : `Verification passed for "${autoFix.findingTitle}" — Verified resolved in review ${reviewId.slice(0, 8)}`,
              bankId: settings.hindsightBankId,
              reviewId,
            });
          }
        }

        const record: ReviewRecord = {
          id: reviewId,
          createdAt: now,
          fileName,
          language: 'python',
          contextDescription,
          sourceCode,
          staticAnalysis: astMetrics,
          recalledMemories: recallResult.memories,
          findings,
          summary,
          modelUsed: groqResult.ok ? groqResult.modelUsed : null,
          groqStatus: groqResult.ok ? 'completed' : groqResult.status,
          groqError: groqResult.ok ? undefined : groqResult.error,
          hindsightStatus: recallResult.status,
          hindsightError: recallResult.error,
          status: groqResult.ok ? 'reviewed' : 'partial_static_only',
          reviewDurationMs,
          reviewPasses,
          parentReviewId,
          sourceAutoFixId,
          resolvedFindingCount,
        };

        await store.saveReview(record);
        return record;
      };

      const promise = runReviewPipeline();
      inFlightSubmissions.set(submissionKey, promise);
      let succeeded = false;
      try {
        const record = await promise;
        succeeded = true;
        const resolvedAutoFix = sourceAutoFixId
          ? await store.getAutoFix(sourceAutoFixId)
          : null;
        res.status(201).json({ review: record, resolvedAutoFix });
      } finally {
        if (succeeded) {
          windowLikeDelayDelete(submissionKey);
        } else {
          inFlightSubmissions.delete(submissionKey);
        }
      }
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  // AutoFix Endpoints
  app.get('/api/reviews/:id/autofixes', async (req, res) => {
    try {
      const autoFixes = await store.listAutoFixesByReview(req.params.id);
      res.json({ autoFixes });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/reviews/:id/findings/:findingId/autofix', async (req, res) => {
    try {
      const { id, findingId } = req.params;
      const body = asRecord(req.body);
      const developerHint =
        typeof body.developerHint === 'string'
          ? body.developerHint.trim().slice(0, 600)
          : undefined;

      const review = await store.getReview(id);
      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }
      const finding = review.findings.find((f) => f.id === findingId);
      if (!finding) {
        res.status(404).json({ error: 'Finding not found.' });
        return;
      }

      const settings = await store.getSettings();
      const generated = await generateGroqAutoFix({
        sourceCode: review.sourceCode,
        fileName: review.fileName,
        finding,
        recalledMemories: review.recalledMemories,
        model: settings.groqModel,
        developerHint,
      });

      if (!generated.ok) {
        res
          .status(generated.status === 'requires_credentials' ? 428 : 502)
          .json({ error: generated.error, status: generated.status });
        return;
      }

      const validation = await validatePythonAutoFix({
        originalAst: review.staticAnalysis,
        correctedCode: generated.correctedCode,
        targetRuleId: finding.ruleId,
      });

      const now = new Date().toISOString();
      const fix: AutoFixRecord = {
        id: `fix_${randomUUID().slice(0, 10)}`,
        reviewId: review.id,
        findingId: finding.id,
        findingTitle: finding.title,
        findingRuleId: finding.ruleId,
        findingCategory: finding.category,
        createdAt: now,
        updatedAt: now,
        originalCode: review.sourceCode,
        correctedCode: generated.correctedCode,
        explanation: generated.explanation,
        changeSummary: generated.changeSummary,
        modelUsed: generated.modelUsed,
        status: 'generated',
        resolutionState: 'pending_recheck',
        validation,
      };

      await store.saveAutoFix(fix);
      await store.logActivity({
        id: `act_${randomUUID().slice(0, 10)}`,
        createdAt: now,
        operation: 'autofix',
        status: 'succeeded',
        summary: `Generated AI AutoFix for "${finding.title}" (${validation.validSyntax ? 'valid Python syntax' : 'syntax warning'})`,
        bankId: settings.hindsightBankId,
        reviewId: review.id,
      });

      res.status(201).json({ fix });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/reviews/:id/findings/:findingId/autofix/:fixId/decision', async (req, res) => {
    try {
      const { id, findingId, fixId } = req.params;
      const body = asRecord(req.body);
      const action = body.action;

      if (action !== 'accept' && action !== 'reject' && action !== 'edit') {
        res.status(400).json({ error: 'Invalid AutoFix decision action.' });
        return;
      }

      if (
        action === 'edit' &&
        (typeof body.correctedCode !== 'string' || !body.correctedCode.trim())
      ) {
        res.status(400).json({ error: 'Edited fix code cannot be empty.' });
        return;
      }

      const [review, existingFix] = await Promise.all([
        store.getReview(id),
        store.getAutoFix(fixId),
      ]);

      if (!review || !existingFix || existingFix.reviewId !== id || existingFix.findingId !== findingId) {
        res.status(404).json({ error: 'AutoFix record not found.' });
        return;
      }

      const now = new Date().toISOString();
      const correctedCode =
        typeof body.correctedCode === 'string' && body.correctedCode.trim()
          ? body.correctedCode.replace(/\r\n/g, '\n')
          : existingFix.correctedCode;
      if (Buffer.byteLength(correctedCode, 'utf8') > MAX_CODE_BYTES) {
        res.status(413).json({ error: `AutoFix code exceeds ${MAX_CODE_BYTES / 1000} KB limit.` });
        return;
      }
      const developerNote =
        typeof body.developerNote === 'string' && body.developerNote.trim()
          ? body.developerNote.trim().slice(0, 800)
          : existingFix.developerNote;

      // Re-validate Python syntax & AST whenever edited or accepted
      const validation =
        action === 'reject'
          ? existingFix.validation
          : await validatePythonAutoFix({
              originalAst: review.staticAnalysis,
              correctedCode,
              targetRuleId: existingFix.findingRuleId,
            });

      const nextStatus: AutoFixRecord['status'] =
        action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'edited';

      const updated: AutoFixRecord = {
        ...existingFix,
        updatedAt: now,
        correctedCode,
        developerNote,
        status: nextStatus,
        // Editing or accepting resets verification until an actual follow-up review evaluates the accepted code
        resolutionState: 'pending_recheck',
        resolvedByReviewId: undefined,
        validation,
      };

      await store.saveAutoFix(updated);

      const settings = await store.getSettings();
      await store.logActivity({
        id: `act_${randomUUID().slice(0, 10)}`,
        createdAt: now,
        operation: 'autofix',
        status: 'succeeded',
        summary:
          action === 'accept'
            ? `Developer accepted AutoFix for "${existingFix.findingTitle}" (awaiting verification)`
            : action === 'reject'
              ? `Developer rejected AutoFix for "${existingFix.findingTitle}" (original source preserved)`
              : `Developer edited AutoFix for "${existingFix.findingTitle}" (awaiting developer approval)`,
        bankId: settings.hindsightBankId,
        reviewId: id,
      });

      res.json({ fix: updated });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/reviews/:id/findings/:findingId/feedback', async (req, res) => {
    try {
      const { id, findingId } = req.params;
      const body = asRecord(req.body);
      const action = body.action;
      if (action !== 'approve' && action !== 'reject' && action !== 'correct') {
        res.status(400).json({ error: 'Invalid feedback action.' });
        return;
      }

      const review = await store.getReview(id);
      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }
      const finding = review.findings.find((f) => f.id === findingId);
      if (!finding) {
        res.status(404).json({ error: 'Finding not found.' });
        return;
      }

      const developerNote =
        typeof body.developerNote === 'string' ? body.developerNote.trim().slice(0, 1000) : undefined;
      const correctedRecommendation =
        typeof body.correctedRecommendation === 'string' && body.correctedRecommendation.trim()
          ? body.correctedRecommendation.trim().slice(0, 1500)
          : undefined;
      const strengthenProposalId =
        typeof body.strengthenProposalId === 'string' && body.strengthenProposalId.trim()
          ? body.strengthenProposalId.trim()
          : undefined;

      const developerStatus: ReviewFinding['developerStatus'] =
        action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'corrected';

      const updatedReview = await store.updateFindingFeedback(id, findingId, {
        developerStatus,
        developerNote,
        recommendation: correctedRecommendation,
      });

      const settings = await store.getSettings();
      const now = new Date().toISOString();
      let proposal: MemoryProposal | null = null;

      if (action === 'approve' || action === 'correct') {
        const shouldRetainAsStandard = body.retainToMemory !== false;
        const standardContent =
          typeof body.standardRule === 'string' && body.standardRule.trim()
            ? body.standardRule.trim()
            : `${finding.title}: ${correctedRecommendation || finding.recommendation}${
                developerNote ? ` (Developer note: ${developerNote})` : ''
              }`;

        let trustTier: TrustTier = 'developer_reviewed';
        if (body.trustTier === 'observation') {
          trustTier = 'observation';
        } else if (body.promoteToStandard === true) {
          trustTier = 'verified_standard';
        }

        const existingToStrengthen = strengthenProposalId
          ? await store.getMemoryProposal(strengthenProposalId)
          : null;

        const docId = existingToStrengthen?.hindsightDocumentId || `codemind_${id}_${findingId}`;
        const technology = detectTechnologies(review.staticAnalysis.imports, review.sourceCode);

        let hindsightSynced = false;
        let hindsightError: string | undefined;

        if (shouldRetainAsStandard) {
          const retainRes = await retainMemoryInHindsight({
            bankId: settings.hindsightBankId,
            title: existingToStrengthen ? existingToStrengthen.title : finding.title,
            content: standardContent,
            originalProblem: finding.explanation,
            correctedRecommendation: correctedRecommendation || finding.recommendation,
            developerExplanation: developerNote,
            technology,
            sourceReviewId: review.id,
            approvedAt: now,
            language: review.language,
            category: finding.category,
            severity: finding.severity,
            sourceContext: `${review.fileName} line ${finding.line} (${review.contextDescription || 'Code Review'})`,
            trustTier:
              trustTier === 'verified_standard' || trustTier === 'observation'
                ? trustTier
                : 'developer_reviewed',
            documentId: docId,
          });

          if (retainRes.ok) {
            hindsightSynced = true;
          } else {
            hindsightError = retainRes.error;
          }

          await store.logActivity({
            id: `act_${randomUUID().slice(0, 10)}`,
            createdAt: now,
            operation: 'retain',
            status: retainRes.ok ? 'succeeded' : retainRes.status,
            summary: retainRes.ok
              ? existingToStrengthen
                ? `Strengthened existing standard "${existingToStrengthen.title}" from ${review.fileName}`
                : `Retained ${trustTier === 'verified_standard' ? 'verified team standard' : trustTier === 'observation' ? 'engineering observation' : 'developer correction'}: ${finding.title}`
              : retainRes.error,
            bankId: settings.hindsightBankId,
            reviewId: id,
          });
        }

        if (existingToStrengthen) {
          const prevHistory = existingToStrengthen.approvalHistory ?? [
            {
              action: 'created',
              timestamp: existingToStrengthen.createdAt,
            },
          ];
          proposal = {
            ...existingToStrengthen,
            updatedAt: now,
            content: standardContent,
            originalProblem: finding.explanation,
            correctedRecommendation: correctedRecommendation || finding.recommendation,
            developerExplanation: developerNote ?? existingToStrengthen.developerExplanation,
            technology,
            trustTier,
            hindsightSynced,
            hindsightDocumentId: hindsightSynced ? docId : existingToStrengthen.hindsightDocumentId,
            hindsightError,
            approvalHistory: [
              ...prevHistory,
              {
                action: 'strengthened',
                timestamp: now,
                note: `Reinforced from review ${review.id} (${review.fileName}:${finding.line})`,
                previousContent: existingToStrengthen.content,
              },
            ],
          };
        } else {
          proposal = {
            id: `mem_${randomUUID().slice(0, 10)}`,
            createdAt: now,
            updatedAt: now,
            reviewId: id,
            findingId,
            title: finding.title,
            content: standardContent,
            originalProblem: finding.explanation,
            correctedRecommendation: correctedRecommendation || finding.recommendation,
            developerExplanation: developerNote,
            technology,
            language: review.language,
            category: finding.category,
            severity: finding.severity,
            sourceContext: `${review.fileName}:${finding.line}`,
            trustTier,
            hindsightSynced,
            hindsightDocumentId: hindsightSynced ? docId : undefined,
            hindsightError,
            approvalHistory: [
              {
                action: trustTier === 'observation' ? 'observed' : 'approved',
                timestamp: now,
                note: developerNote || `Approved from ${review.fileName}:${finding.line}`,
              },
            ],
          };
        }

        await store.saveMemoryProposal(proposal);
      } else {
        await store.logActivity({
          id: `act_${randomUUID().slice(0, 10)}`,
          createdAt: now,
          operation: 'reject',
          status: 'succeeded',
          summary: `Developer rejected finding "${finding.title}"${developerNote ? `: ${developerNote}` : ''}`,
          bankId: settings.hindsightBankId,
          reviewId: id,
        });
      }

      res.json({ review: updatedReview, proposal });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/memories/check-duplicates', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const content = typeof body.content === 'string' ? body.content.trim() : '';
      const excludeId = typeof body.excludeId === 'string' ? body.excludeId.trim() : undefined;

      if (!title && !content) {
        res.json({ duplicates: [] });
        return;
      }

      const proposals = await store.listMemoryProposals();
      const duplicates = findSimilarMemories(title, content, proposals, excludeId);
      res.json({ duplicates });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.get('/api/memories', async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const [proposals, activity, hindsightBank] = await Promise.all([
        store.listMemoryProposals(),
        store.listActivity(60),
        listHindsightBankMemories(settings.hindsightBankId, 50),
      ]);

      res.json({
        proposals,
        activity,
        hindsightBank,
        bankId: settings.hindsightBankId,
        hindsightConfigured: isHindsightConfigured(),
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/memories', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const content = typeof body.content === 'string' ? body.content.trim() : '';
      if (!title || !content) {
        res.status(400).json({ error: 'Title and rule content are required.' });
        return;
      }

      const category = normalizeCategory(body.category);
      const severity = normalizeSeverity(body.severity);
      const trustTier: TrustTier =
        body.trustTier === 'ai_suggestion'
          ? 'ai_suggestion'
          : body.trustTier === 'observation'
            ? 'observation'
            : 'verified_standard';
      const sourceContext =
        typeof body.sourceContext === 'string' && body.sourceContext.trim()
          ? body.sourceContext.trim()
          : 'Team Coding Standards Console';

      const strengthenProposalId =
        typeof body.strengthenProposalId === 'string' && body.strengthenProposalId.trim()
          ? body.strengthenProposalId.trim()
          : undefined;
      const existingToStrengthen = strengthenProposalId
        ? await store.getMemoryProposal(strengthenProposalId)
        : null;

      const settings = await store.getSettings();
      const now = new Date().toISOString();
      const id = existingToStrengthen?.id || `mem_${randomUUID().slice(0, 10)}`;
      const docId = existingToStrengthen?.hindsightDocumentId || `codemind_std_${id}`;

      let hindsightSynced = false;
      let hindsightError: string | undefined;

      if (trustTier === 'verified_standard' || trustTier === 'observation') {
        const retainRes = await retainMemoryInHindsight({
          bankId: settings.hindsightBankId,
          title: existingToStrengthen ? existingToStrengthen.title : title,
          content,
          approvedAt: now,
          language: 'python',
          category,
          severity,
          sourceContext,
          trustTier,
          documentId: docId,
        });

        if (retainRes.ok) {
          hindsightSynced = true;
        } else {
          hindsightError = retainRes.error;
        }

        await store.logActivity({
          id: `act_${randomUUID().slice(0, 10)}`,
          createdAt: now,
          operation: 'retain',
          status: retainRes.ok ? 'succeeded' : retainRes.status,
          summary: retainRes.ok
            ? existingToStrengthen
              ? `Strengthened existing standard "${existingToStrengthen.title}"`
              : `Retained ${trustTier === 'observation' ? 'observation' : 'verified standard'}: ${title}`
            : retainRes.error,
          bankId: settings.hindsightBankId,
        });
      }

      const proposal: MemoryProposal = existingToStrengthen
        ? {
            ...existingToStrengthen,
            updatedAt: now,
            content,
            category,
            severity,
            trustTier,
            hindsightSynced,
            hindsightDocumentId: hindsightSynced ? docId : existingToStrengthen.hindsightDocumentId,
            hindsightError,
            approvalHistory: [
              ...(existingToStrengthen.approvalHistory && existingToStrengthen.approvalHistory.length > 0
                ? existingToStrengthen.approvalHistory
                : [
                    {
                      action: 'approved' as const,
                      timestamp: existingToStrengthen.createdAt,
                      note: `Initial standard (${existingToStrengthen.sourceContext})`,
                    },
                  ]),
              {
                action: 'strengthened',
                timestamp: now,
                note: sourceContext || 'Strengthened via Team Coding Standards Console',
                previousContent:
                  content !== existingToStrengthen.content ? existingToStrengthen.content : undefined,
              },
            ],
          }
        : {
            id,
            createdAt: now,
            updatedAt: now,
            title,
            content,
            language: 'python',
            category,
            severity,
            sourceContext,
            trustTier,
            hindsightSynced,
            hindsightDocumentId: hindsightSynced ? docId : undefined,
            hindsightError,
            approvalHistory: [
              {
                action: trustTier === 'observation' ? 'observed' : 'created',
                timestamp: now,
                note: sourceContext,
              },
            ],
          };
      await store.saveMemoryProposal(proposal);
      res.status(existingToStrengthen ? 200 : 201).json({ proposal });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.patch('/api/memories/:id', async (req, res) => {
    try {
      const existing = await store.getMemoryProposal(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Memory entry not found.' });
        return;
      }

      const body = asRecord(req.body);
      if (typeof body.title === 'string' && !body.title.trim()) {
        res.status(400).json({ error: 'Memory title cannot be empty.' });
        return;
      }
      if (typeof body.content === 'string' && !body.content.trim()) {
        res.status(400).json({ error: 'Memory rule content cannot be empty.' });
        return;
      }
      const settings = await store.getSettings();
      const now = new Date().toISOString();

      const updatedTitle =
        typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title;
      const updatedContent =
        typeof body.content === 'string' && body.content.trim()
          ? body.content.trim()
          : existing.content;
      const updatedCategory = body.category ? normalizeCategory(body.category) : existing.category;
      const updatedSeverity = body.severity ? normalizeSeverity(body.severity) : existing.severity;
      const updateNote =
        typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 800) : undefined;
      const updatedCorrectedRec =
        typeof body.correctedRecommendation === 'string' && body.correctedRecommendation.trim()
          ? body.correctedRecommendation.trim().slice(0, 1500)
          : existing.correctedRecommendation;
      const updatedDevExplanation =
        typeof body.developerExplanation === 'string' && body.developerExplanation.trim()
          ? body.developerExplanation.trim().slice(0, 1000)
          : existing.developerExplanation;

      let nextTier: TrustTier = existing.trustTier;
      if (
        body.trustTier === 'verified_standard' ||
        body.trustTier === 'developer_reviewed' ||
        body.trustTier === 'observation' ||
        body.trustTier === 'rejected' ||
        body.trustTier === 'ai_suggestion'
      ) {
        nextTier = body.trustTier;
      }

      let hindsightSynced = existing.hindsightSynced;
      let hindsightDocumentId = existing.hindsightDocumentId;
      let hindsightError = existing.hindsightError;

      if (
        nextTier === 'verified_standard' ||
        nextTier === 'developer_reviewed' ||
        nextTier === 'observation'
      ) {
        const docId = existing.hindsightDocumentId || `codemind_std_${existing.id}`;
        const retainRes = await retainMemoryInHindsight({
          bankId: settings.hindsightBankId,
          title: updatedTitle,
          content: updatedContent,
          originalProblem: existing.originalProblem,
          correctedRecommendation: updatedCorrectedRec,
          developerExplanation: updatedDevExplanation || updateNote,
          technology: existing.technology,
          sourceReviewId: existing.reviewId,
          approvedAt: now,
          language: existing.language,
          category: updatedCategory,
          severity: updatedSeverity,
          sourceContext: existing.sourceContext,
          trustTier: nextTier,
          documentId: docId,
        });

        if (retainRes.ok) {
          hindsightSynced = true;
          hindsightDocumentId = docId;
          hindsightError = undefined;
        } else {
          hindsightSynced = false;
          hindsightError = retainRes.error;
        }

        await store.logActivity({
          id: `act_${randomUUID().slice(0, 10)}`,
          createdAt: now,
          operation: nextTier === 'verified_standard' && existing.trustTier !== 'verified_standard' ? 'approve' : 'edit',
          status: retainRes.ok ? 'succeeded' : retainRes.status,
          summary: retainRes.ok
            ? `${body.action === 'strengthen' ? 'Strengthened' : nextTier === 'verified_standard' && existing.trustTier === 'verified_standard' ? 'Corrected & retained' : 'Promoted & retained'} "${updatedTitle}" as ${nextTier.replace('_', ' ')}`
            : retainRes.error,
          bankId: settings.hindsightBankId,
        });
      } else if (nextTier === 'rejected') {
        await store.logActivity({
          id: `act_${randomUUID().slice(0, 10)}`,
          createdAt: now,
          operation: 'reject',
          status: 'succeeded',
          summary: `Rejected memory candidate: ${updatedTitle}`,
          bankId: settings.hindsightBankId,
        });
      }

      const prevHistory =
        existing.approvalHistory && existing.approvalHistory.length > 0
          ? existing.approvalHistory
          : [
              {
                action: (existing.trustTier === 'verified_standard' ? 'approved' : 'created') as 'approved' | 'created',
                timestamp: existing.createdAt,
                note: `Initial ${existing.trustTier.replace('_', ' ')} (${existing.sourceContext})`,
              },
            ];
      const historyAction =
        nextTier === 'rejected'
          ? 'rejected'
          : body.action === 'strengthen'
            ? 'strengthened'
            : nextTier === 'verified_standard' && existing.trustTier !== 'verified_standard'
              ? 'approved'
              : 'updated';

      const updated: MemoryProposal = {
        ...existing,
        updatedAt: now,
        title: updatedTitle,
        content: updatedContent,
        correctedRecommendation: updatedCorrectedRec,
        developerExplanation: updatedDevExplanation,
        category: updatedCategory,
        severity: updatedSeverity,
        trustTier: nextTier,
        hindsightSynced,
        hindsightDocumentId,
        hindsightError,
        approvalHistory: [
          ...prevHistory,
          {
            action: historyAction,
            timestamp: now,
            note: updateNote,
            previousContent:
              updatedContent !== existing.content ? existing.content : undefined,
          },
        ],
      };

      await store.saveMemoryProposal(updated);
      res.json({ proposal: updated });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/memories/reflect', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const question =
        typeof body.question === 'string' && body.question.trim()
          ? body.question.trim()
          : undefined;
      const settings = await store.getSettings();
      const now = new Date().toISOString();

      const reflectRes = await reflectWithHindsight({
        bankId: settings.hindsightBankId,
        question,
      });

      await store.logActivity({
        id: `act_${randomUUID().slice(0, 10)}`,
        createdAt: now,
        operation: 'reflect',
        status: reflectRes.ok ? 'succeeded' : reflectRes.status,
        summary: reflectRes.ok
          ? `Hindsight reflect synthesized patterns across ${reflectRes.basedOnCount} memories`
          : reflectRes.error,
        bankId: settings.hindsightBankId,
      });

      if (!reflectRes.ok) {
        res.status(reflectRes.status === 'requires_credentials' ? 428 : 502).json({
          ok: false,
          status: reflectRes.status,
          error: reflectRes.error,
        });
        return;
      }

      const proposal: MemoryProposal = {
        id: `mem_${randomUUID().slice(0, 10)}`,
        createdAt: now,
        updatedAt: now,
        title: 'Reflection Insight (Requires Developer Approval)',
        content: reflectRes.text,
        language: 'python',
        category: 'Team Coding Standard Violations',
        severity: 'Medium',
        sourceContext: `Hindsight Reflect (${reflectRes.basedOnCount} source memories)`,
        trustTier: 'ai_suggestion',
        hindsightSynced: false,
        reflectFacts: reflectRes.facts,
        approvalHistory: [
          {
            action: 'created',
            timestamp: now,
            note: `Generated via Hindsight Reflect (${reflectRes.basedOnCount} memories)`,
          },
        ],
      };
      await store.saveMemoryProposal(proposal);

      res.json({
        ok: true,
        reflection: reflectRes,
        proposedCandidate: proposal,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.get('/api/settings', async (_req, res) => {
    try {
      const [settings, status] = await Promise.all([
        store.getSettings(),
        getIntegrationStatus(),
      ]);
      res.json({ settings, status });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.patch('/api/settings', async (req, res) => {
    try {
      const body = asRecord(req.body);
      const rawModel = typeof body.groqModel === 'string' ? body.groqModel.trim() : undefined;
      const rawBankId =
        typeof body.hindsightBankId === 'string' ? body.hindsightBankId.trim() : undefined;

      if (rawModel !== undefined && (!rawModel || rawModel.length > 120)) {
        res.status(400).json({ error: 'Invalid Groq model identifier.' });
        return;
      }
      if (rawBankId !== undefined && (!rawBankId || rawBankId.length > 120 || !/^[a-zA-Z0-9._-]+$/.test(rawBankId))) {
        res.status(400).json({ error: 'Hindsight Bank ID must be 1-120 characters (letters, numbers, ".", "_", or "-").' });
        return;
      }

      const updated = await store.updateSettings({
        groqModel: rawModel,
        hindsightBankId: rawBankId,
        autoRecall: typeof body.autoRecall === 'boolean' ? body.autoRecall : undefined,
      });
      const status = await getIntegrationStatus();
      res.json({ settings: updated, status });
    } catch (err) {
      res.status(500).json({ error: sanitizeApiError(err) });
    }
  });

  app.post('/api/settings/test-hindsight', async (_req, res) => {
    try {
      const settings = await store.getSettings();
      const result = await testHindsightConnection(settings.hindsightBankId);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: sanitizeApiError(err) });
    }
  });

  // Ensure unknown /api/* routes always return JSON 404 rather than HTML SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  // Global Express error handler so malformed JSON bodies or payload limits return clean JSON
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const expressErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
      if (expressErr?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (expressErr?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload exceeds maximum allowed size (512 KB).' });
        return;
      }
      const status = expressErr?.status || expressErr?.statusCode || 500;
      if (req.path.startsWith('/api')) {
        res.status(status).json({ error: sanitizeApiError(err) });
        return;
      }
      res.status(status).send('Internal server error.');
    },
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CodeMind AI server listening on http://localhost:${PORT}`);
  });
}

function windowLikeDelayDelete(key: string) {
  setTimeout(() => {
    inFlightSubmissions.delete(key);
  }, 3000);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', sanitizeApiError(reason));
});

createApp().catch((err) => {
  console.error('Failed to start CodeMind AI server:', err);
  process.exit(1);
});
