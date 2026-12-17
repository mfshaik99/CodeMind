import {
  ArrowRight,
  BarChart3,
  Brain,
  CheckCircle2,
  FileCode2,
  FilePlus2,
  Layers,
  RefreshCw,
  Repeat,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type { AppPage, DashboardData } from '../types';
import { riskTextColor } from './SeverityTag';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  onNavigate: (page: AppPage) => void;
  onOpenReview: (reviewId: string) => void;
}

export function DashboardView({
  data,
  loading,
  error,
  onRetry,
  onNavigate,
  onOpenReview,
}: DashboardViewProps) {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-xl surface-panel animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="h-28 rounded-xl surface-panel animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl surface-panel animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="surface-panel rounded-xl p-6 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-red-700 dark:text-red-400">
            Failed to load dashboard
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-[#9D9D9D]">{error}</p>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  const metrics = data?.metrics ?? {
    totalReviews: 0,
    issuesIdentified: 0,
    securityFindings: 0,
    acceptedFixes: 0,
    resolvedFindings: 0,
    memoriesRetained: 0,
    verifiedStandardsCount: 0,
    memoryRecallsCount: 0,
    reflectEventsCount: 0,
  };
  const analytics = data?.analytics ?? {
    findingsBySeverity: { Critical: 0, High: 0, Medium: 0, Low: 0, Informational: 0 },
    commonCategories: [],
    recurringPatterns: [],
    issueTrends: [],
  };

  const recentReviews = data?.recentReviews ?? [];
  const recentActivity = data?.recentActivity ?? [];
  const status = data?.integrationStatus;

  const missingSecrets: string[] = [];
  if (status && !status.groq.configured) missingSecrets.push('GROQ_API_KEY');
  if (status && !status.hindsight.configured) {
    missingSecrets.push('HINDSIGHT_BASE_URL / HINDSIGHT_API_KEY');
  }

  // Real historical trend calculation only when >= 2 reviews exist
  let findingsTrend: { delta: number; label: string } | null = null;
  if (recentReviews.length >= 2) {
    const latest = recentReviews[0].totalFindings;
    const prev = recentReviews[1].totalFindings;
    const delta = latest - prev;
    findingsTrend = {
      delta,
      label:
        delta === 0
          ? 'Unchanged vs previous review'
          : delta < 0
            ? `${Math.abs(delta)} fewer vs previous`
            : `+${delta} vs previous review`,
    };
  }

  const severityRows: Array<{
    label: keyof typeof analytics.findingsBySeverity;
    colorClass: string;
    count: number;
  }> = [
    { label: 'Critical', colorClass: 'bg-red-600 dark:bg-red-500', count: analytics.findingsBySeverity.Critical },
    { label: 'High', colorClass: 'bg-orange-500 dark:bg-orange-400', count: analytics.findingsBySeverity.High },
    { label: 'Medium', colorClass: 'bg-amber-500 dark:bg-amber-400', count: analytics.findingsBySeverity.Medium },
    { label: 'Low', colorClass: 'bg-sky-600 dark:bg-sky-400', count: analytics.findingsBySeverity.Low },
    {
      label: 'Informational',
      colorClass: 'bg-slate-400 dark:bg-[#6A6A6A]',
      count: analytics.findingsBySeverity.Informational,
    },
  ];
  const maxSeverityCount = Math.max(1, ...severityRows.map((r) => r.count));
  const maxCategoryCount = Math.max(1, ...analytics.commonCategories.map((c) => c.count));
  const maxTrendIssues = Math.max(1, ...analytics.issueTrends.map((t) => t.totalFindings));

  return (
    <div className="space-y-6 animate-page-enter">
      {error && (
        <div
          role="alert"
          className="surface-panel rounded-xl px-5 py-3.5 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <span className="text-red-700 dark:text-red-400 font-medium">
            Could not refresh dashboard metrics: {error}
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-800 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
      {/* Hero Welcome Banner */}
      <section className="surface-panel rounded-xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
            Code Review That Learns Your Engineering Standards.
          </h2>
          <p className="text-sm text-slate-600 dark:text-[#9D9D9D] leading-relaxed">
            Multi-pass Python 3.11 AST analysis, AI AutoFix diffs, and Hindsight persistent team memory work together so verified standards carry forward across every review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('new-review')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>New Code Review</span>
          </button>
        </div>
      </section>

      {/* Configuration Notice when Secrets Missing */}
      {missingSecrets.length > 0 && (
        <div className="surface-panel rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-amber-200/80 dark:border-amber-900/50">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <span>External API configuration required for live Groq &amp; Hindsight Cloud</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#9D9D9D]">
              Missing server secrets:{' '}
              <span className="font-mono font-medium text-slate-800 dark:text-[#D4D4D4]">
                {missingSecrets.join(', ')}
              </span>
              . Python 3.11 AST static analysis and local workflows remain active.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-800 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Configure Integrations</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 6 Engineering Intelligence KPI Cards */}
      <section aria-label="Engineering intelligence metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              Total Code Reviews
            </span>
            <Layers className="h-4 w-4 text-teal-600 dark:text-[#9D9D9D]" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
              {metrics.totalReviews}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A]">
              4-pass AST + AI evaluations
            </div>
          </div>
        </div>

        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              Issues Identified
            </span>
            <FileCode2 className="h-4 w-4 text-sky-600 dark:text-[#9D9D9D]" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
              {metrics.issuesIdentified}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A] flex items-center gap-1">
              {findingsTrend ? (
                <>
                  {findingsTrend.delta <= 0 ? (
                    <TrendingDown className="h-3 w-3 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
                  ) : (
                    <TrendingUp className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  )}
                  <span>{findingsTrend.label}</span>
                </>
              ) : (
                <span>Across persisted reports</span>
              )}
            </div>
          </div>
        </div>

        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              Security Findings
            </span>
            <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-red-700 dark:text-red-400 font-mono tabular-nums">
              {metrics.securityFindings}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A]">
              Static AST &amp; semantic detections
            </div>
          </div>
        </div>

        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              AutoFixes Accepted &amp; Verified
            </span>
            <Wrench className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
              {metrics.acceptedFixes}{' '}
              <span className="text-sm font-normal text-slate-500 dark:text-[#9D9D9D]">
                accepted · {metrics.resolvedFindings} verified resolved
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A]">
              Resolved only after follow-up review
            </div>
          </div>
        </div>

        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              Verified Team Standards
            </span>
            <Brain className="h-4 w-4 text-teal-600 dark:text-[#4EC9B0]" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-teal-700 dark:text-white font-mono tabular-nums">
              {metrics.verifiedStandardsCount}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A] tabular-nums">
              {metrics.memoriesRetained} active retained memories
            </div>
          </div>
        </div>

        <div className="surface-panel surface-panel-hover rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
              Hindsight Recalls &amp; Reflects
            </span>
            <BarChart3 className="h-4 w-4 text-sky-600 dark:text-[#569CD6]" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl font-semibold text-sky-700 dark:text-[#569CD6] font-mono tabular-nums">
              {metrics.memoryRecallsCount}{' '}
              <span className="text-sm font-normal text-slate-500 dark:text-[#9D9D9D]">
                recalls · {metrics.reflectEventsCount} reflects
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-[#6A6A6A]">
              Live Hindsight Cloud operations
            </div>
          </div>
        </div>
      </section>

      {/* Persisted Analytics & Recurring Patterns Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Findings by Severity & Common Categories */}
        <section className="lg:col-span-6 surface-panel rounded-xl p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Findings by Severity
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Aggregated across all persisted code reviews
            </p>
          </div>

          <div className="space-y-2.5">
            {severityRows.map((row) => (
              <div key={row.label} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-700 dark:text-[#D4D4D4]">{row.label}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {row.count}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-stone-200/70 dark:bg-[#252526] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${row.colorClass}`}
                    style={{
                      width: `${row.count === 0 ? 0 : Math.max(4, Math.round((row.count / maxSeverityCount) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-stone-200/60 dark:border-[#3E3E42] space-y-3">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
              Most Common Violation Categories
            </h4>
            {analytics.commonCategories.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9D9D9D]">
                Run code reviews to populate violation category distributions.
              </p>
            ) : (
              <div className="space-y-2">
                {analytics.commonCategories.slice(0, 5).map((cat) => (
                  <div key={cat.category} className="text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 dark:text-[#D4D4D4] truncate">
                        {cat.category}
                      </span>
                      <span className="font-mono text-slate-900 dark:text-white tabular-nums">
                        {cat.count}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-200/70 dark:bg-[#252526] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600 dark:bg-[#0E639C]"
                        style={{
                          width: `${Math.max(6, Math.round((cat.count / maxCategoryCount) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Issue Trends Over Time & Recurring Violation Patterns */}
        <section className="lg:col-span-6 surface-panel rounded-xl p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Issue Trends Over Time
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Findings &amp; applied team standards across chronological reviews
            </p>
          </div>

          {analytics.issueTrends.length < 2 ? (
            <div className="rounded-lg surface-subtle p-6 text-center text-xs text-slate-500 dark:text-[#9D9D9D]">
              Submit at least 2 code reviews to visualize chronological issue trends.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-end gap-2 h-32 pt-4 px-2 rounded-lg surface-subtle">
                {analytics.issueTrends.map((point) => {
                  const totalH = Math.max(8, Math.round((point.totalFindings / maxTrendIssues) * 92));
                  const secH = Math.round((point.securityCount / maxTrendIssues) * 92);
                  return (
                    <button
                      key={point.id}
                      type="button"
                      onClick={() => onOpenReview(point.id)}
                      title={`${point.fileName}: ${point.totalFindings} findings (${point.securityCount} security, ${point.memoriesAppliedCount} recalled)`}
                      className="flex-1 min-w-0 flex flex-col items-center justify-end gap-1 group h-full"
                    >
                      <span className="text-[10px] font-mono text-slate-600 dark:text-[#9D9D9D] tabular-nums">
                        {point.totalFindings}
                      </span>
                      <div className="w-full max-w-[34px] flex flex-col justify-end rounded-t overflow-hidden bg-teal-600/80 dark:bg-[#0E639C] group-hover:opacity-90 transition-opacity" style={{ height: `${totalH}px` }}>
                        {secH > 0 && (
                          <div
                            className="w-full bg-red-500/90 dark:bg-red-500"
                            style={{ height: `${Math.min(totalH, Math.max(4, secH))}px` }}
                          />
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 dark:text-[#6A6A6A] truncate w-full text-center pb-1">
                        {point.fileName.replace(/\.py$/, '')}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-[#9D9D9D]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-teal-600 dark:bg-[#0E639C]" />
                  <span>Total Findings</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-red-500" />
                  <span>Security Portion</span>
                </span>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-stone-200/60 dark:border-[#3E3E42] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Repeat className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Recurring Violation Patterns
                </h4>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('memory')}
                className="text-[11px] font-medium text-teal-700 dark:text-[#3794FF] hover:underline"
              >
                Reflect in Team Memory
              </button>
            </div>

            {analytics.recurringPatterns.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9D9D9D]">
                No repeated violation patterns detected across multiple reviews yet.
              </p>
            ) : (
              <div className="space-y-2">
                {analytics.recurringPatterns.map((pat) => (
                  <div
                    key={pat.title}
                    className="rounded-lg surface-subtle px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-white truncate">
                        {pat.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#9D9D9D]">
                        {pat.category}
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums shrink-0">
                      {pat.count}×
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Main Two-Column Activity Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recent Code Reviews */}
        <section className="lg:col-span-7 surface-panel rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200/70 dark:border-[#3E3E42]">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Recent Code Reviews
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
                Persisted Python AST and memory-augmented review reports
              </p>
            </div>
            {recentReviews.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-teal-700 dark:text-[#3794FF] hover:underline whitespace-nowrap"
              >
                View all history
              </button>
            )}
          </div>

          {recentReviews.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <FileCode2 className="h-8 w-8 text-slate-400 dark:text-[#6A6A6A] mx-auto" aria-hidden="true" />
              <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                No code reviews recorded yet
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D] max-w-sm mx-auto">
                Submit a Python file or run one of the SQL injection presets to establish baseline review history and memory recall.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('new-review')}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] rounded-lg transition-colors"
              >
                <span>Start First Code Review</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="divide-y divide-stone-200/60 dark:divide-[#3E3E42]">
              {recentReviews.map((review) => (
                <div
                  key={review.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-white/60 dark:hover:bg-[#252526] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                      <span className="font-mono truncate">{review.fileName}</span>
                      <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                      <span className={`text-xs font-semibold ${riskTextColor(review.riskAssessment)}`}>
                        {review.riskAssessment}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-[#9D9D9D] truncate">
                      {review.overallSummary}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#6A6A6A] tabular-nums">
                      <span>{new Date(review.createdAt).toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {review.totalFindings} {review.totalFindings === 1 ? 'finding' : 'findings'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{review.memoriesAppliedCount} recalled</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {review.status === 'feedback_recorded'
                          ? 'Feedback recorded'
                          : review.status === 'partial_static_only'
                            ? 'Static AST only'
                            : 'Reviewed'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenReview(review.id)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#D4D4D4] bg-white/80 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Report
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Memory Learning Activity */}
        <section className="lg:col-span-5 surface-panel rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200/70 dark:border-[#3E3E42]">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Memory Learning Activity
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
                Hindsight retain, recall, reflect, and AutoFix events
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('memory')}
              className="text-xs font-medium text-teal-700 dark:text-[#3794FF] hover:underline whitespace-nowrap"
            >
              Team Memory
            </button>
          </div>

          {recentActivity.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Brain className="h-8 w-8 text-slate-400 dark:text-[#6A6A6A] mx-auto" aria-hidden="true" />
              <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                No memory events logged
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D] max-w-xs mx-auto">
                Recall, retain, reflect, and AutoFix operations appear here as your team reviews code and approves standards.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-200/60 dark:divide-[#3E3E42]">
              {recentActivity.map((act) => (
                <div key={act.id} className="px-5 py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-white uppercase tracking-wide font-mono">
                      {act.operation}
                    </span>
                    <span
                      className={`font-medium ${
                        act.status === 'succeeded'
                          ? 'text-teal-700 dark:text-emerald-400'
                          : act.status === 'requires_credentials'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {act.status === 'succeeded'
                        ? 'Completed'
                        : act.status === 'requires_credentials'
                          ? 'Setup Required'
                          : 'Failed'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-[#D4D4D4] leading-relaxed">
                    {act.summary}
                  </p>
                  <div className="mt-1 text-slate-500 dark:text-[#6A6A6A] tabular-nums">
                    {new Date(act.createdAt).toLocaleString()} · Bank: {act.bankId}
                  </div>
                </div>
              ))}
            </div>
          )}

          {status && (
            <div className="px-5 py-3 border-t border-stone-200/70 dark:border-[#3E3E42] bg-[#F5F3EE]/70 dark:bg-[#252526] text-xs text-slate-600 dark:text-[#9D9D9D] flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
                <span>{status.analyzers.pythonAst.version}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                {status.groq.configured ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                )}
                <span>Groq: {status.groq.configured ? status.groq.defaultModel : 'Key Required'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                {status.hindsight.configured ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                )}
                <span>Hindsight: {status.hindsight.configured ? 'Connected' : 'Setup Required'}</span>
              </span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
