import type { ReviewListItem, SeverityLevel } from '../types';

export type DateRangeFilter = 'all' | 'today' | '7d' | '30d';
export type HistorySortOrder = 'latest' | 'oldest' | 'most-findings';

export function highestSeverityOfReview(item: ReviewListItem): SeverityLevel | 'Clean' {
  const b = item.summary.severityBreakdown;
  if (b.Critical > 0) return 'Critical';
  if (b.High > 0) return 'High';
  if (b.Medium > 0) return 'Medium';
  if (b.Low > 0) return 'Low';
  if (b.Informational > 0) return 'Informational';
  return 'Clean';
}

export function filterAndSortReviews(
  reviews: ReviewListItem[],
  options: {
    searchQuery: string;
    severityFilter: 'all' | SeverityLevel | 'Clean';
    dateRange: DateRangeFilter;
    sortBy: HistorySortOrder;
    nowMs?: number;
  },
): ReviewListItem[] {
  const q = options.searchQuery.trim().toLowerCase();
  const now = options.nowMs ?? Date.now();

  const filtered = reviews.filter((r) => {
    if (q) {
      const matchesText =
        r.fileName.toLowerCase().includes(q) ||
        r.summary.overallSummary.toLowerCase().includes(q) ||
        r.contextDescription.toLowerCase().includes(q);
      if (!matchesText) return false;
    }

    if (options.severityFilter !== 'all') {
      const highest = highestSeverityOfReview(r);
      if (options.severityFilter === 'Clean') {
        if (r.summary.totalFindings > 0) return false;
      } else {
        const count = r.summary.severityBreakdown[options.severityFilter];
        if (count === 0 && highest !== options.severityFilter) return false;
      }
    }

    if (options.dateRange !== 'all') {
      const createdMs = new Date(r.createdAt).getTime();
      if (!Number.isFinite(createdMs)) return false;
      const diffDays = (now - createdMs) / (1000 * 60 * 60 * 24);
      if (options.dateRange === 'today' && diffDays > 1) return false;
      if (options.dateRange === '7d' && diffDays > 7) return false;
      if (options.dateRange === '30d' && diffDays > 30) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'oldest') {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
    if (options.sortBy === 'most-findings') {
      return b.summary.totalFindings - a.summary.totalFindings;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}
