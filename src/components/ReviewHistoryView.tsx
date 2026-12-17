import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  FileCode2,
  Filter,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { ReviewListItem, SeverityLevel } from '../types';
import {
  filterAndSortReviews,
  highestSeverityOfReview,
  type DateRangeFilter,
  type HistorySortOrder,
} from '../utils/reviewFilters';
import { SeverityIndicator, riskTextColor } from './SeverityTag';

interface ReviewHistoryViewProps {
  reviews: ReviewListItem[];
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpenReview: (reviewId: string) => void;
  onNavigateNew: () => void;
}

export function ReviewHistoryView({
  reviews,
  loading,
  error,
  onRetry,
  onOpenReview,
  onNavigateNew,
}: ReviewHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | SeverityLevel | 'Clean'>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('all');
  const [sortBy, setSortBy] = useState<HistorySortOrder>('latest');

  const filtered = useMemo(
    () =>
      filterAndSortReviews(reviews, {
        searchQuery,
        severityFilter,
        dateRange,
        sortBy,
      }),
    [reviews, searchQuery, severityFilter, dateRange, sortBy],
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    severityFilter !== 'all' ||
    dateRange !== 'all' ||
    sortBy !== 'latest';

  const resetFilters = () => {
    setSearchQuery('');
    setSeverityFilter('all');
    setDateRange('all');
    setSortBy('latest');
  };

  if (loading && reviews.length === 0) {
    return (
      <div className="surface-panel rounded-xl p-6 space-y-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 bg-stone-200/70 dark:bg-[#3C3C3C] rounded-lg animate-pulse" />
        ))}
      </div>
    );
  }

  if (error && reviews.length === 0) {
    return (
      <div className="surface-panel rounded-xl p-6 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-red-700 dark:text-red-400">
              Failed to load review history
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-[#9D9D9D]">{error}</p>
          </div>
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

  return (
    <div className="space-y-5 animate-page-enter">
      {error && (
        <div
          role="alert"
          className="surface-panel rounded-xl px-5 py-3.5 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <span className="text-red-700 dark:text-red-400 font-medium">
            Could not refresh review history: {error}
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
      {/* Filter & Sort Controls */}
      <div className="surface-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="h-4 w-4 text-slate-400 dark:text-[#9D9D9D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="history-search" className="sr-only">
              Search review history
            </label>
            <input
              id="history-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by file name, context, or summary..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-900 dark:text-[#D4D4D4] placeholder:text-slate-400 dark:placeholder:text-[#6A6A6A] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-slate-400 dark:text-[#9D9D9D]" aria-hidden="true" />
              <label htmlFor="history-severity" className="sr-only">
                Filter by severity
              </label>
              <select
                id="history-severity"
                value={severityFilter}
                onChange={(e) =>
                  setSeverityFilter(e.target.value as 'all' | SeverityLevel | 'Clean')
                }
                className="h-9 px-2.5 text-xs bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-800 dark:text-[#D4D4D4] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
              >
                <option value="all">All Severities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
                <option value="Informational">Informational</option>
                <option value="Clean">Clean (0 findings)</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-slate-400 dark:text-[#9D9D9D]" aria-hidden="true" />
              <label htmlFor="history-date-range" className="sr-only">
                Filter by date range
              </label>
              <select
                id="history-date-range"
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as DateRangeFilter)}
                className="h-9 px-2.5 text-xs bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-800 dark:text-[#D4D4D4] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
              >
                <option value="all">All Dates</option>
                <option value="today">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </div>

            <div>
              <label htmlFor="history-sort" className="sr-only">
                Sort reviews
              </label>
              <select
                id="history-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as HistorySortOrder)}
                className="h-9 px-2.5 text-xs bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-800 dark:text-[#D4D4D4] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
              >
                <option value="latest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="most-findings">Most Findings</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 h-9 px-2.5 text-xs font-medium text-slate-600 dark:text-[#D4D4D4] bg-white/75 dark:bg-[#2D2D30] border border-stone-200 dark:border-[#3E3E42] rounded-lg hover:bg-white dark:hover:bg-[#3C3C3C] transition-colors"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9D9D9D] tabular-nums">
          <span>
            Showing {filtered.length} of {reviews.length}{' '}
            {reviews.length === 1 ? 'review' : 'reviews'}
          </span>
          <span>Persisted across sessions</span>
        </div>
      </div>

      {/* Empty State or Table */}
      {reviews.length === 0 ? (
        <div className="surface-panel rounded-xl px-6 py-14 text-center">
          <FileCode2 className="h-8 w-8 text-slate-400 dark:text-[#6A6A6A] mx-auto" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
            Review history is empty
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D] max-w-sm mx-auto">
            Completed Python code reviews are stored persistently so your team can audit past findings and feedback.
          </p>
          <button
            type="button"
            onClick={onNavigateNew}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] rounded-lg transition-colors"
          >
            <span>New Code Review</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-panel rounded-xl px-6 py-12 text-center">
          <Search className="h-7 w-7 text-slate-400 dark:text-[#6A6A6A] mx-auto" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
            No matching reviews found
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D]">
            Adjust your search query, severity filter, or date window to see past reports.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-[#D4D4D4] bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg hover:bg-white dark:hover:bg-[#46464A]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Filters</span>
          </button>
        </div>
      ) : (
        <div className="surface-panel rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200/80 dark:border-[#3E3E42] bg-[#F4F3EE]/80 dark:bg-[#252526] text-xs font-medium text-slate-500 dark:text-[#9D9D9D]">
                  <th className="py-3 px-4">File</th>
                  <th className="py-3 px-4">Highest Severity</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4 text-right">Findings</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/60 dark:divide-[#3E3E42] text-xs">
                {filtered.map((r) => {
                  const highest = highestSeverityOfReview(r);
                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-white/60 dark:hover:bg-[#252526] transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {r.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#6A6A6A] mt-0.5">
                          Python · {r.modelUsed ?? 'Static AST'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {highest === 'Clean' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold bg-teal-50 border-teal-200 text-teal-800 dark:bg-emerald-950/40 dark:border-emerald-900/70 dark:text-emerald-300">
                            Clean
                          </span>
                        ) : (
                          <SeverityIndicator severity={highest} badge />
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-[#D4D4D4] max-w-md">
                        <div className="truncate">{r.summary.overallSummary}</div>
                        {r.contextDescription && (
                          <div className="text-[11px] text-slate-500 dark:text-[#6A6A6A] truncate mt-0.5">
                            {r.contextDescription}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className={`font-semibold ${riskTextColor(r.summary.riskAssessment)}`}>
                          {r.summary.totalFindings}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-[#9D9D9D] whitespace-nowrap">
                        {r.status === 'feedback_recorded'
                          ? 'Feedback Recorded'
                          : r.status === 'partial_static_only'
                            ? 'Static AST Only'
                            : 'Reviewed'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 dark:text-[#9D9D9D] tabular-nums whitespace-nowrap">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenReview(r.id)}
                          className="px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-[#3794FF] bg-white/80 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg hover:bg-white dark:hover:bg-[#46464A] transition-colors"
                        >
                          Open Report
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
