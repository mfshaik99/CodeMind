import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Cpu,
  Edit3,
  Loader2,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  checkDuplicateMemories,
  generateFindingAutoFix,
  submitAutoFixDecision,
  submitFindingFeedback,
} from '../api';
import type {
  AutoFixRecord,
  DuplicateMemoryCandidate,
  ReviewFinding,
  ReviewRecord,
} from '../types';
import { CodeBlock } from './CodeBlock';
import { DiffViewer } from './DiffViewer';
import { SeverityIndicator, riskTextColor } from './SeverityTag';
import type { ToastMessage } from './Toast';
import type { ThemeMode } from '../utils/theme';

interface ReviewReportViewProps {
  review: ReviewRecord;
  initialAutoFixes?: AutoFixRecord[];
  theme: ThemeMode;
  onReviewUpdated: (updated: ReviewRecord) => void;
  onNavigateNewReview: () => void;
  onRunFollowUpReview: (params: {
    fileName: string;
    sourceCode: string;
    contextDescription: string;
    parentReviewId: string;
    sourceAutoFixId: string;
  }) => Promise<void>;
  onNotify: (toast: Omit<ToastMessage, 'id'>) => void;
}

function detectionSourceLabel(finding: ReviewFinding): string {
  if (finding.origin === 'combined_ast_ai_memory') {
    return 'Combined AST + AI + Memory';
  }
  if (finding.confirmedStatic && (finding.appliedMemory || finding.recalledMemoryRef)) {
    return 'AST + Memory Standard';
  }
  if (finding.confirmedStatic) {
    return 'Confirmed Static AST';
  }
  if (finding.origin === 'memory_standard' || finding.appliedMemory) {
    return 'Memory Standard + AI';
  }
  return 'AI Semantic Review';
}

function formatDuration(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function ReviewReportView({
  review,
  initialAutoFixes = [],
  theme,
  onReviewUpdated,
  onNavigateNewReview,
  onRunFollowUpReview,
  onNotify,
}: ReviewReportViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(review.findings.slice(0, 4).map((f) => f.id)),
  );
  const [activeActionFinding, setActiveActionFinding] = useState<{
    id: string;
    mode: 'approve-confirm' | 'correct';
  } | null>(null);
  const [developerNote, setDeveloperNote] = useState('');
  const [correctedRec, setCorrectedRec] = useState('');
  const [standardRule, setStandardRule] = useState('');
  const [selectedTrustTier, setSelectedTrustTier] = useState<
    'verified_standard' | 'observation'
  >('verified_standard');
  const [duplicateCandidates, setDuplicateCandidates] = useState<DuplicateMemoryCandidate[]>([]);
  const [strengthenProposalId, setStrengthenProposalId] = useState<string>('');
  const [busyFindingId, setBusyFindingId] = useState<string | null>(null);

  // AutoFix state keyed by findingId
  const [autoFixesByFinding, setAutoFixesByFinding] = useState<Record<string, AutoFixRecord>>(() => {
    const map: Record<string, AutoFixRecord> = {};
    for (const fix of initialAutoFixes) {
      map[fix.findingId] = fix;
    }
    return map;
  });
  const [generatingFixId, setGeneratingFixId] = useState<string | null>(null);
  const [editingFixFindingId, setEditingFixFindingId] = useState<string | null>(null);
  const [editedCodeDraft, setEditedCodeDraft] = useState<string>('');
  const [busyFixId, setBusyFixId] = useState<string | null>(null);
  const [runningVerificationId, setRunningVerificationId] = useState<string | null>(null);
  const activeFeedbackTargetRef = useRef<string | null>(null);

  const findingsList = review.findings ?? [];
  const recalledMemoriesList = review.recalledMemories ?? [];

  useEffect(() => {
    const map: Record<string, AutoFixRecord> = {};
    for (const fix of initialAutoFixes) {
      map[fix.findingId] = fix;
    }
    setAutoFixesByFinding(map);
    setExpandedIds(new Set((review.findings ?? []).slice(0, 4).map((f) => f.id)));
    setEditingFixFindingId(null);
    setActiveActionFinding(null);
    activeFeedbackTargetRef.current = null;
  }, [review.id, initialAutoFixes]);

  const filteredFindings = findingsList.filter((f) => {
    if (categoryFilter === 'all') return true;
    if (categoryFilter === 'security') {
      return f.reviewerDimension === 'Security' || f.category === 'Security Vulnerabilities';
    }
    if (categoryFilter === 'bugs') {
      return f.reviewerDimension === 'Bugs' || f.category === 'Bugs and Logical Errors';
    }
    if (categoryFilter === 'performance') {
      return f.reviewerDimension === 'Performance' || f.category === 'Performance Issues';
    }
    if (categoryFilter === 'quality') {
      return (
        f.reviewerDimension === 'Code Quality' ||
        (f.category !== 'Security Vulnerabilities' &&
          f.category !== 'Bugs and Logical Errors' &&
          f.category !== 'Performance Issues')
      );
    }
    return true;
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setExpandedIds(new Set(filteredFindings.map((f) => f.id)));
  const collapseAll = () => setExpandedIds(new Set());

  const openApprovalConfirm = async (
    f: ReviewFinding,
    mode: 'approve-confirm' | 'correct',
  ) => {
    activeFeedbackTargetRef.current = f.id;
    setExpandedIds((prev) => new Set(prev).add(f.id));
    setActiveActionFinding({ id: f.id, mode });
    setDeveloperNote(f.developerNote ?? '');
    setCorrectedRec(f.recommendation);
    const ruleText = `${f.title}: ${f.recommendation}`;
    setStandardRule(ruleText);
    setSelectedTrustTier('verified_standard');
    setStrengthenProposalId('');
    setDuplicateCandidates([]);

    try {
      const dups = await checkDuplicateMemories({
        title: f.title,
        content: ruleText,
      });
      if (activeFeedbackTargetRef.current === f.id) {
        setDuplicateCandidates(dups);
      }
    } catch {
      if (activeFeedbackTargetRef.current === f.id) {
        setDuplicateCandidates([]);
      }
    }
  };

  const handleFeedback = async (
    finding: ReviewFinding,
    action: 'approve' | 'reject' | 'correct',
    opts?: {
      note?: string;
      corrected?: string;
      rule?: string;
      trustTier?: 'verified_standard' | 'observation';
      strengthenId?: string;
    },
  ) => {
    setBusyFindingId(finding.id);
    try {
      const res = await submitFindingFeedback(review.id, finding.id, {
        action,
        developerNote: opts?.note,
        correctedRecommendation: opts?.corrected,
        standardRule: opts?.rule,
        promoteToStandard: opts?.trustTier !== 'observation',
        trustTier: opts?.trustTier,
        retainToMemory: action !== 'reject',
        strengthenProposalId: opts?.strengthenId || undefined,
      });
      if (res.review) {
        onReviewUpdated(res.review);
      }
      setActiveActionFinding(null);
      setDeveloperNote('');
      setCorrectedRec('');
      setStandardRule('');
      setDuplicateCandidates([]);
      setStrengthenProposalId('');

      if (action === 'reject') {
        onNotify({
          type: 'info',
          title: 'Finding rejected',
          description: `Marked "${finding.title}" as rejected. No standard was retained.`,
        });
      } else if (res.proposal?.hindsightSynced) {
        onNotify({
          type: 'success',
          title: opts?.strengthenId
            ? 'Existing standard strengthened'
            : opts?.trustTier === 'observation'
              ? 'Observation retained in Hindsight'
              : 'Verified standard retained in Hindsight',
          description: `"${res.proposal.title}" is now part of active team memory.`,
        });
      } else {
        onNotify({
          type: 'warning',
          title: 'Saved to local governance queue',
          description:
            res.proposal?.hindsightError ||
            'Configure Hindsight Cloud credentials to sync across sessions.',
        });
      }
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Feedback failed',
        description: err instanceof Error ? err.message : 'Unable to save developer feedback.',
      });
    } finally {
      setBusyFindingId(null);
    }
  };

  const handleGenerateFix = async (finding: ReviewFinding) => {
    setExpandedIds((prev) => new Set(prev).add(finding.id));
    setGeneratingFixId(finding.id);
    setEditingFixFindingId(null);
    try {
      const fix = await generateFindingAutoFix(review.id, finding.id);
      setAutoFixesByFinding((prev) => ({ ...prev, [finding.id]: fix }));
      onNotify({
        type: fix.validation.validSyntax ? 'success' : 'warning',
        title: 'AI AutoFix generated',
        description: fix.validation.validSyntax
          ? `${fix.changeSummary} (${fix.validation.staticIssuesBefore} → ${fix.validation.staticIssuesAfter} static AST issues)`
          : 'AutoFix generated with AST syntax warning. Inspect before accepting.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'AutoFix generation failed',
        description: err instanceof Error ? err.message : 'Unable to generate AI fix.',
      });
    } finally {
      setGeneratingFixId(null);
    }
  };

  const handleFixDecision = async (
    findingId: string,
    fix: AutoFixRecord,
    action: 'accept' | 'reject' | 'edit',
    correctedCode?: string,
  ) => {
    if (action === 'edit' && (!correctedCode || !correctedCode.trim())) {
      onNotify({
        type: 'warning',
        title: 'Corrected code required',
        description: 'Enter non-empty Python code before saving an edited AutoFix.',
      });
      return;
    }
    setBusyFixId(fix.id);
    try {
      const updated = await submitAutoFixDecision(review.id, findingId, fix.id, {
        action,
        correctedCode,
      });
      setAutoFixesByFinding((prev) => ({ ...prev, [findingId]: updated }));
      if (action === 'edit') {
        setEditingFixFindingId(null);
      }
      onNotify({
        type: action === 'reject' ? 'info' : 'success',
        title:
          action === 'accept'
            ? 'Accepted — Awaiting verification'
            : action === 'edit'
              ? 'Edited — Awaiting developer approval'
              : 'AutoFix rejected',
        description:
          action === 'accept'
            ? 'Original code preserved. Run verification review to confirm the issue is resolved.'
            : action === 'edit'
              ? 'Your edited fix has been AST-validated. Click Accept Fix when ready to verify.'
              : 'Rejected proposed patch.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'AutoFix action failed',
        description: err instanceof Error ? err.message : 'Unable to update AutoFix.',
      });
    } finally {
      setBusyFixId(null);
    }
  };

  const handleRunVerification = async (fix: AutoFixRecord) => {
    setRunningVerificationId(fix.id);
    try {
      await onRunFollowUpReview({
        fileName: review.fileName,
        sourceCode: fix.correctedCode,
        contextDescription: `Verification review of accepted AutoFix for "${fix.findingTitle}" (parent review ${review.id})`,
        parentReviewId: review.id,
        sourceAutoFixId: fix.id,
      });
    } finally {
      setRunningVerificationId(null);
    }
  };

  const breakdown = review.summary.severityBreakdown;
  const durationLabel = formatDuration(review.reviewDurationMs);

  return (
    <div className="space-y-6 animate-page-enter">
      {/* Follow-Up Verification Banner */}
      {review.parentReviewId && (
        <div className="surface-panel rounded-xl px-5 py-3.5 text-xs flex flex-wrap items-center justify-between gap-2 border-teal-200/80 dark:border-emerald-900/60">
          <div className="flex items-center gap-2 text-teal-800 dark:text-emerald-300 font-medium">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Follow-Up Verification Review (comparing against prior review{' '}
              <span className="font-mono">{review.parentReviewId.slice(0, 8)}</span>)
            </span>
          </div>
          <span
            className={`font-semibold tabular-nums ${
              (review.resolvedFindingCount ?? 0) > 0
                ? 'text-teal-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {(review.resolvedFindingCount ?? 0) > 0
              ? 'Verified resolved'
              : 'Verification failed — original finding still present'}
          </span>
        </div>
      )}

      {/* Integration Notices */}
      {review.groqStatus !== 'completed' && (
        <div className="surface-panel rounded-xl px-5 py-3.5 text-xs border-amber-200/80 dark:border-amber-900/60">
          <div className="font-semibold text-amber-800 dark:text-amber-300">
            {review.groqStatus === 'requires_credentials'
              ? 'Groq AI Inference Not Configured — Showing Deterministic Python AST Analysis'
              : 'Groq AI Inference Failed — Showing Deterministic Python AST Analysis'}
          </div>
          <p className="mt-1 text-slate-600 dark:text-[#9D9D9D]">{review.groqError}</p>
        </div>
      )}

      {review.hindsightStatus === 'requires_credentials' && (
        <div className="surface-panel rounded-xl px-5 py-3.5 text-xs flex items-start gap-2.5 text-slate-700 dark:text-[#D4D4D4]">
          <AlertTriangle
            className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div>
            <span className="font-semibold text-slate-900 dark:text-white">
              Hindsight Memory Recall Inactive:{' '}
            </span>
            <span>{review.hindsightError}</span>
          </div>
        </div>
      )}

      {/* Top Auditing Summary Card */}
      <section className="surface-panel rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9D9D9D] tabular-nums">
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {review.fileName}
              </span>
              <span aria-hidden="true">·</span>
              <span>Python 3.11</span>
              <span aria-hidden="true">·</span>
              <span>{review.staticAnalysis?.linesOfCode ?? 0} lines</span>
              {durationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{durationLabel}</span>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{review.summary.memoriesAppliedCount} memories applied</span>
              {review.modelUsed && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Model: {review.modelUsed}</span>
                </>
              )}
            </div>
            <h2 className={`text-xl font-semibold ${riskTextColor(review.summary.riskAssessment)}`}>
              {review.summary.riskAssessment} — {review.summary.totalFindings}{' '}
              {review.summary.totalFindings === 1 ? 'Finding' : 'Findings'}
            </h2>
            <p className="text-sm text-slate-700 dark:text-[#D4D4D4] leading-relaxed">
              {review.summary.overallSummary}
            </p>
          </div>

          <button
            type="button"
            onClick={onNavigateNewReview}
            className="px-4 py-2 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] transition-colors whitespace-nowrap shrink-0"
          >
            Submit New Code Review
          </button>
        </div>

        {/* Severity Breakdown Strip */}
        <div className="mt-6 pt-5 border-t border-stone-200/70 dark:border-[#3E3E42] grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Critical</div>
            <div className="mt-1 text-xl font-semibold text-red-700 dark:text-red-400 font-mono tabular-nums">
              {breakdown.Critical}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">High</div>
            <div className="mt-1 text-xl font-semibold text-orange-700 dark:text-orange-400 font-mono tabular-nums">
              {breakdown.High}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Medium</div>
            <div className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
              {breakdown.Medium}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Low</div>
            <div className="mt-1 text-xl font-semibold text-sky-700 dark:text-sky-400 font-mono tabular-nums">
              {breakdown.Low}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Informational</div>
            <div className="mt-1 text-xl font-semibold text-slate-700 dark:text-[#D4D4D4] font-mono tabular-nums">
              {breakdown.Informational}
            </div>
          </div>
        </div>

        {/* Multi-Pass Reviewer Breakdown */}
        {review.reviewPasses && review.reviewPasses.length > 0 && (
          <div className="mt-5 pt-4 border-t border-stone-200/60 dark:border-[#3E3E42] grid grid-cols-2 lg:grid-cols-4 gap-3">
            {review.reviewPasses.map((pass) => (
              <div
                key={pass.reviewer}
                className="rounded-lg surface-subtle px-3.5 py-2.5 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-800 dark:text-white">
                    {pass.reviewer} Pass
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#9D9D9D] tabular-nums">
                    {pass.confirmedStaticCount} static AST
                  </div>
                </div>
                <span className="font-mono text-sm font-semibold text-slate-900 dark:text-[#D4D4D4] tabular-nums">
                  {pass.findingsCount}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recalled Hindsight Memories Panel */}
      <section className="surface-panel rounded-xl p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-teal-600 dark:text-[#569CD6] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recalled Hindsight Team Memories ({recalledMemoriesList.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-[#9D9D9D]">
            {review.hindsightStatus === 'recalled'
              ? 'Relevance-Ranked & Applied'
              : review.hindsightStatus === 'requires_credentials'
                ? 'Credentials Required'
                : 'No Matching Memories'}
          </span>
        </div>

        {recalledMemoriesList.length === 0 ? (
          <p className="mt-2 text-xs text-slate-600 dark:text-[#9D9D9D]">
            No prior team memories matched this code context. Approve verified standards below so future reviews recall and cite them automatically.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-stone-200/60 dark:divide-[#3E3E42] border-t border-stone-200/60 dark:border-[#3E3E42]">
            {recalledMemoriesList.map((mem) => (
              <div key={mem.id} className="py-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-teal-700 dark:text-[#4EC9B0]">
                  <span>
                    {mem.source === 'verified_standard'
                      ? 'Verified Team Standard'
                      : 'Hindsight Experience'}
                  </span>
                  <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                  <span className="text-slate-500 dark:text-[#9D9D9D] font-normal">{mem.type}</span>
                  {mem.relevanceReason && (
                    <>
                      <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-[#9D9D9D] font-normal">
                        {mem.relevanceReason}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-slate-700 dark:text-[#D4D4D4] whitespace-pre-line leading-relaxed">
                  {mem.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Findings Controls & Expandable Cards */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Detailed Review Findings ({filteredFindings.length})
            </h3>
            {filteredFindings.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={expandAll}
                  className="text-teal-700 dark:text-[#3794FF] hover:underline"
                >
                  Expand all
                </button>
                <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="text-slate-600 dark:text-[#9D9D9D] hover:underline"
                >
                  Collapse all
                </button>
              </div>
            )}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg surface-subtle overflow-x-auto">
            {[
              { id: 'all', label: 'All' },
              { id: 'security', label: 'Security' },
              { id: 'bugs', label: 'Bugs' },
              { id: 'performance', label: 'Performance' },
              { id: 'quality', label: 'Code Quality' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  categoryFilter === tab.id
                    ? 'bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                    : 'text-slate-600 dark:text-[#9D9D9D] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredFindings.length === 0 ? (
          <div className="surface-panel rounded-xl p-10 text-center">
            <CheckCircle2
              className="h-7 w-7 text-teal-600 dark:text-emerald-400 mx-auto"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-medium text-slate-900 dark:text-white">
              No findings in this category
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D]">
              Switch filters or submit another Python module to inspect.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredFindings.map((finding) => {
              const isExpanded = expandedIds.has(finding.id);
              const activeMode =
                activeActionFinding?.id === finding.id ? activeActionFinding.mode : null;
              const isBusy = busyFindingId === finding.id;
              const autoFix = autoFixesByFinding[finding.id];
              const isGeneratingFix = generatingFixId === finding.id;
              const isEditingFix = editingFixFindingId === finding.id;

              return (
                <article key={finding.id} className="surface-panel rounded-xl overflow-hidden">
                  {/* Finding Header Row */}
                  <div className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9D9D9D]">
                        <SeverityIndicator severity={finding.severity} badge />
                        <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                        <span>{finding.reviewerDimension || finding.category}</span>
                        <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-[#D4D4D4]">
                          {finding.fileName}:{finding.line}
                        </span>
                        <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-[#D4D4D4]">
                          {finding.confirmedStatic ? (
                            <Cpu
                              className="h-3.5 w-3.5 text-teal-600 dark:text-[#4EC9B0]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Code2
                              className="h-3.5 w-3.5 text-sky-600 dark:text-[#569CD6]"
                              aria-hidden="true"
                            />
                          )}
                          <span>{detectionSourceLabel(finding)}</span>
                          <span className="text-slate-400 dark:text-[#6A6A6A]">
                            ({finding.confidence})
                          </span>
                        </span>
                      </div>
                      <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                        {finding.title}
                      </h4>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-xs font-medium">
                        {finding.developerStatus === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400">
                            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                            <span>Verified &amp; Retained</span>
                          </span>
                        )}
                        {finding.developerStatus === 'corrected' && (
                          <span className="inline-flex items-center gap-1 text-sky-700 dark:text-[#569CD6]">
                            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                            <span>Corrected &amp; Retained</span>
                          </span>
                        )}
                        {finding.developerStatus === 'rejected' && (
                          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-[#9D9D9D]">
                            <X className="h-4 w-4" aria-hidden="true" />
                            <span>Rejected</span>
                          </span>
                        )}
                        {finding.developerStatus === 'pending' && (
                          <span className="text-slate-500 dark:text-[#9D9D9D]">
                            Unverified Finding
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpand(finding.id)}
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded ? `Collapse ${finding.title}` : `Expand ${finding.title}`
                        }
                        className="p-1.5 rounded-md border border-stone-200 dark:border-[#3E3E42] text-slate-600 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#3C3C3C] transition-colors"
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-5 pb-5 pt-1 space-y-4 border-t border-stone-200/60 dark:border-[#3E3E42]">
                      {/* Code Evidence Snippet */}
                      {finding.evidence && (
                        <div className="mt-3 rounded-lg border border-stone-200/80 dark:border-[#3E3E42] bg-[#F8F7F3] dark:bg-[#1E1E1E] px-3.5 py-2 text-xs font-mono overflow-x-auto">
                          <span className="text-slate-400 dark:text-[#6A6A6A] mr-3 select-none tabular-nums">
                            L{finding.line}
                          </span>
                          <span className="text-slate-800 dark:text-[#D4D4D4]">
                            {finding.evidence}
                          </span>
                        </div>
                      )}

                      {/* Explainable Memory Attribution: "Why CodeMind Flagged This" */}
                      {(finding.appliedMemory || finding.recalledMemoryRef) && (
                        <div className="rounded-lg border border-teal-200 dark:border-[#3E3E42] bg-teal-50/70 dark:bg-[#252526] p-3.5 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800 dark:text-[#4EC9B0]">
                              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Why CodeMind Flagged This (Hindsight Memory)</span>
                            </span>
                            {finding.appliedMemory && (
                              <span className="text-[11px] font-medium text-teal-700 dark:text-[#9CDCFE]">
                                {finding.appliedMemory.sourceLabel}
                              </span>
                            )}
                          </div>
                          {finding.appliedMemory ? (
                            <div className="space-y-1 text-slate-700 dark:text-[#D4D4D4] leading-relaxed">
                              <div>
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  Matched Memory:{' '}
                                </span>
                                <span>{finding.appliedMemory.memoryTitle}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  Why Relevant:{' '}
                                </span>
                                <span>{finding.appliedMemory.whyApplied}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  Review Influence:{' '}
                                </span>
                                <span>{finding.appliedMemory.influence}</span>
                              </div>
                              {(finding.appliedMemory.sourceReviewId ||
                                finding.appliedMemory.approvedAt) && (
                                <div className="text-[11px] text-slate-500 dark:text-[#9D9D9D] pt-0.5 tabular-nums">
                                  {finding.appliedMemory.sourceReviewId && (
                                    <span>
                                      Source Review:{' '}
                                      <span className="font-mono">
                                        {finding.appliedMemory.sourceReviewId.slice(0, 8)}
                                      </span>
                                    </span>
                                  )}
                                  {finding.appliedMemory.sourceReviewId &&
                                    finding.appliedMemory.approvedAt &&
                                    ' · '}
                                  {finding.appliedMemory.approvedAt && (
                                    <span>
                                      Approved{' '}
                                      {new Date(
                                        finding.appliedMemory.approvedAt,
                                      ).toLocaleDateString()}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <p className="text-teal-950 dark:text-[#D4D4D4]">
                              {finding.recalledMemoryRef}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 text-xs leading-relaxed">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white mb-1">
                            Problem Explanation
                          </div>
                          <p className="text-slate-600 dark:text-[#D4D4D4]">{finding.explanation}</p>
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white mb-1">
                            Why It Matters
                          </div>
                          <p className="text-slate-600 dark:text-[#D4D4D4]">{finding.whyItMatters}</p>
                        </div>
                      </div>

                      <div className="text-xs leading-relaxed">
                        <div className="font-semibold text-slate-900 dark:text-white mb-1">
                          Recommended Correction
                        </div>
                        <p className="text-slate-700 dark:text-[#D4D4D4]">{finding.recommendation}</p>
                      </div>

                      {finding.suggestedCode && !autoFix && (
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white mb-1.5">
                            Suggested Pattern
                          </div>
                          <CodeBlock
                            code={finding.suggestedCode}
                            label={`${finding.fileName} (Reference)`}
                          />
                        </div>
                      )}

                      {/* AI AutoFix Engine Section */}
                      <div className="pt-3 border-t border-stone-200/60 dark:border-[#3E3E42] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                            <Wrench
                              className="h-3.5 w-3.5 text-teal-600 dark:text-[#4EC9B0]"
                              aria-hidden="true"
                            />
                            <span>AI AutoFix Engine</span>
                            {autoFix && (
                              <span
                                className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                                  autoFix.status === 'accepted' &&
                                  autoFix.resolutionState === 'resolved_by_review'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900/70 dark:text-emerald-300'
                                    : autoFix.status === 'accepted' &&
                                        autoFix.resolutionState === 'unresolved_by_review'
                                      ? 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900/70 dark:text-red-300'
                                      : autoFix.status === 'accepted'
                                        ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/70 dark:text-amber-300'
                                        : autoFix.status === 'rejected'
                                          ? 'bg-stone-100 border-stone-200 text-slate-600 dark:bg-[#3C3C3C] dark:border-[#3E3E42] dark:text-[#9D9D9D]'
                                          : 'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/40 dark:border-sky-900/70 dark:text-sky-300'
                                }`}
                              >
                                {autoFix.status === 'accepted' &&
                                autoFix.resolutionState === 'resolved_by_review'
                                  ? 'Verified resolved'
                                  : autoFix.status === 'accepted' &&
                                      autoFix.resolutionState === 'unresolved_by_review'
                                    ? 'Verification failed'
                                    : autoFix.status === 'accepted'
                                      ? 'Accepted · Awaiting verification'
                                      : autoFix.status === 'edited'
                                        ? 'Edited · Awaiting developer approval'
                                        : autoFix.status === 'rejected'
                                          ? 'Rejected'
                                          : 'Generated · Awaiting developer approval'}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isGeneratingFix}
                            onClick={() => handleGenerateFix(finding)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-800 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] disabled:opacity-50 transition-colors"
                          >
                            {isGeneratingFix ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span>Generating Fix...</span>
                              </>
                            ) : autoFix ? (
                              <>
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Regenerate Fix</span>
                              </>
                            ) : (
                              <>
                                <Sparkles
                                  className="h-3.5 w-3.5 text-teal-600 dark:text-[#4EC9B0]"
                                  aria-hidden="true"
                                />
                                <span>Generate AI Fix</span>
                              </>
                            )}
                          </button>
                        </div>

                        {autoFix && (
                          <div className="space-y-3">
                            <div className="text-xs text-slate-700 dark:text-[#D4D4D4] flex flex-wrap items-center justify-between gap-2">
                              <span>
                                <strong className="text-slate-900 dark:text-white">
                                  Patch Summary:
                                </strong>{' '}
                                {autoFix.explanation}
                              </span>
                              {autoFix.modelUsed && (
                                <span className="text-[11px] font-mono text-slate-500 dark:text-[#9D9D9D]">
                                  {autoFix.modelUsed}
                                </span>
                              )}
                            </div>

                            <DiffViewer
                              originalCode={autoFix.originalCode}
                              correctedCode={isEditingFix ? editedCodeDraft : autoFix.correctedCode}
                              fileName={review.fileName}
                              theme={theme}
                              editable={isEditingFix}
                              onChangeCorrectedCode={setEditedCodeDraft}
                              validation={autoFix.validation}
                            />

                            {/* Developer-Controlled AutoFix Actions */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {isEditingFix ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busyFixId === autoFix.id}
                                      onClick={() =>
                                        handleFixDecision(
                                          finding.id,
                                          autoFix,
                                          'edit',
                                          editedCodeDraft,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
                                    >
                                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Save Edited Fix</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingFixFindingId(null)}
                                      className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-[#9D9D9D]"
                                    >
                                      Cancel Edit
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={
                                        busyFixId === autoFix.id || autoFix.status === 'accepted'
                                      }
                                      onClick={() =>
                                        handleFixDecision(finding.id, autoFix, 'accept')
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>
                                        {autoFix.status === 'accepted' ? 'Accepted' : 'Accept Fix'}
                                      </span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={busyFixId === autoFix.id}
                                      onClick={() => {
                                        setEditingFixFindingId(finding.id);
                                        setEditedCodeDraft(autoFix.correctedCode);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A]"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Edit Suggested Fix</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={busyFixId === autoFix.id}
                                      onClick={() =>
                                        handleFixDecision(finding.id, autoFix, 'reject')
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-600 dark:text-[#9D9D9D] hover:text-red-700 dark:hover:text-red-400"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Reject Fix</span>
                                    </button>
                                  </>
                                )}
                              </div>

                              {autoFix.status === 'accepted' &&
                                autoFix.resolutionState !== 'resolved_by_review' && (
                                  <button
                                    type="button"
                                    disabled={runningVerificationId === autoFix.id}
                                    onClick={() => handleRunVerification(autoFix)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
                                  >
                                    {runningVerificationId === autoFix.id ? (
                                      <>
                                        <Loader2
                                          className="h-3.5 w-3.5 animate-spin"
                                          aria-hidden="true"
                                        />
                                        <span>Verifying...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>
                                          {autoFix.resolutionState === 'unresolved_by_review'
                                            ? 'Re-run Verification Review'
                                            : 'Run Verification Review on Accepted Code'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                )}
                            </div>
                          </div>
                        )}
                      </div>

                      {finding.developerNote && (
                        <div className="text-xs text-slate-600 dark:text-[#9D9D9D] pt-2 border-t border-stone-200/60 dark:border-[#3E3E42]">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Developer Rationale:{' '}
                          </span>
                          <span>{finding.developerNote}</span>
                        </div>
                      )}

                      {/* Developer Governance Actions */}
                      <div className="pt-3 border-t border-stone-200/60 dark:border-[#3E3E42] flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openApprovalConfirm(finding, 'approve-confirm')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50 transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Approve &amp; Retain Team Standard</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openApprovalConfirm(finding, 'correct')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] disabled:opacity-50 transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Correct / Customize Rule</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleFeedback(finding, 'reject', {
                              note: 'Marked false positive or not applicable by developer.',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-600 dark:text-[#9D9D9D] hover:text-red-700 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900/60 disabled:opacity-50 transition-colors"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reject Finding</span>
                        </button>
                      </div>

                      {/* Confirmation & Duplicate Memory Detection Drawer */}
                      {activeMode && (
                        <div className="mt-3 rounded-lg surface-subtle p-4 space-y-3 animate-page-enter">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {activeMode === 'approve-confirm'
                                ? 'Confirm Standard Retention to Hindsight'
                                : 'Customize Recommendation & Retain Rule'}
                            </span>
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Explicit developer confirmation required
                            </span>
                          </div>

                          {duplicateCandidates.length > 0 && (
                            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs space-y-2">
                              <div className="font-semibold text-amber-900 dark:text-amber-300">
                                Similar Standard Detected in Team Memory
                              </div>
                              <p className="text-slate-700 dark:text-[#D4D4D4]">
                                Choose an existing standard to strengthen and preserve its approval history, or retain as a separate rule:
                              </p>
                              <div className="space-y-1.5">
                                <label className="flex items-center gap-2 text-slate-800 dark:text-[#D4D4D4]">
                                  <input
                                    type="radio"
                                    name={`dup-${finding.id}`}
                                    checked={strengthenProposalId === ''}
                                    onChange={() => setStrengthenProposalId('')}
                                  />
                                  <span>Retain as a new distinct rule</span>
                                </label>
                                {duplicateCandidates.map((cand) => (
                                  <label
                                    key={cand.proposal.id}
                                    className="flex items-start gap-2 text-slate-800 dark:text-[#D4D4D4]"
                                  >
                                    <input
                                      type="radio"
                                      name={`dup-${finding.id}`}
                                      checked={strengthenProposalId === cand.proposal.id}
                                      onChange={() => setStrengthenProposalId(cand.proposal.id)}
                                      className="mt-0.5"
                                    />
                                    <span>
                                      Strengthen{' '}
                                      <strong className="text-slate-900 dark:text-white">
                                        {cand.proposal.title}
                                      </strong>{' '}
                                      ({Math.round(cand.similarity * 100)}% overlap)
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <label
                              htmlFor={`rule-${finding.id}`}
                              className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
                            >
                              Team Coding Standard to Retain
                            </label>
                            <textarea
                              id={`rule-${finding.id}`}
                              rows={2}
                              value={standardRule}
                              onChange={(e) => setStandardRule(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
                            />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor={`corr-${finding.id}`}
                                className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
                              >
                                Editable Recommendation
                              </label>
                              <input
                                id={`corr-${finding.id}`}
                                type="text"
                                value={correctedRec}
                                onChange={(e) => setCorrectedRec(e.target.value)}
                                className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`note-${finding.id}`}
                                className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
                              >
                                Developer Explanation / Rationale
                              </label>
                              <input
                                id={`note-${finding.id}`}
                                type="text"
                                value={developerNote}
                                onChange={(e) => setDeveloperNote(e.target.value)}
                                placeholder="Why this policy applies to our codebase"
                                className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-[#D4D4D4]">
                              <label className="inline-flex items-center gap-1.5">
                                <input
                                  type="radio"
                                  name={`tier-${finding.id}`}
                                  checked={selectedTrustTier === 'verified_standard'}
                                  onChange={() => setSelectedTrustTier('verified_standard')}
                                />
                                <span>Verified Team Standard</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5">
                                <input
                                  type="radio"
                                  name={`tier-${finding.id}`}
                                  checked={selectedTrustTier === 'observation'}
                                  onChange={() => setSelectedTrustTier('observation')}
                                />
                                <span>Save as Observation</span>
                              </label>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveActionFinding(null)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-[#9D9D9D] hover:text-slate-900 dark:hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleFeedback(
                                    finding,
                                    activeMode === 'approve-confirm' ? 'approve' : 'correct',
                                    {
                                      note: developerNote,
                                      corrected: correctedRec,
                                      rule: standardRule,
                                      trustTier: selectedTrustTier,
                                      strengthenId: strengthenProposalId || undefined,
                                    },
                                  )
                                }
                                className="px-3.5 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
                              >
                                {isBusy
                                  ? 'Retaining...'
                                  : strengthenProposalId
                                    ? 'Strengthen & Sync'
                                    : 'Confirm & Retain to Hindsight'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
