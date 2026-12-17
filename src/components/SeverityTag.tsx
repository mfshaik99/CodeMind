import { AlertOctagon, AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import type { SeverityLevel } from '../types';

export function SeverityIndicator({
  severity,
  badge = false,
}: {
  severity: SeverityLevel;
  badge?: boolean;
}) {
  const baseBadge = badge
    ? 'px-2 py-0.5 rounded border text-[11px]'
    : 'text-xs';

  switch (severity) {
    case 'Critical':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${baseBadge} ${
            badge
              ? 'bg-red-50/90 border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-900/70 dark:text-red-300'
              : 'text-red-700 dark:text-red-400'
          }`}
        >
          <AlertOctagon className="h-3.5 w-3.5 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
          <span>Critical</span>
        </span>
      );
    case 'High':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${baseBadge} ${
            badge
              ? 'bg-orange-50/90 border-orange-200 text-orange-700 dark:bg-orange-950/40 dark:border-orange-900/70 dark:text-orange-300'
              : 'text-orange-700 dark:text-orange-400'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400 shrink-0" aria-hidden="true" />
          <span>High</span>
        </span>
      );
    case 'Medium':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${baseBadge} ${
            badge
              ? 'bg-amber-50/90 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/70 dark:text-amber-300'
              : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span>Medium</span>
        </span>
      );
    case 'Low':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${baseBadge} ${
            badge
              ? 'bg-sky-50/90 border-sky-200 text-sky-800 dark:bg-sky-950/40 dark:border-sky-900/70 dark:text-sky-300'
              : 'text-sky-700 dark:text-sky-400'
          }`}
        >
          <Info className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
          <span>Low</span>
        </span>
      );
    default:
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${baseBadge} ${
            badge
              ? 'bg-stone-100 border-stone-200 text-slate-700 dark:bg-[#3C3C3C] dark:border-[#3E3E42] dark:text-[#D4D4D4]'
              : 'text-slate-600 dark:text-[#9D9D9D]'
          }`}
        >
          <Info className="h-3.5 w-3.5 text-slate-500 dark:text-[#9D9D9D] shrink-0" aria-hidden="true" />
          <span>Informational</span>
        </span>
      );
  }
}

export function riskTextColor(risk: string): string {
  switch (risk) {
    case 'Critical Risk':
      return 'text-red-700 dark:text-red-400';
    case 'Elevated Risk':
      return 'text-orange-700 dark:text-orange-400';
    case 'Moderate Risk':
      return 'text-amber-700 dark:text-amber-400';
    case 'Low Risk':
      return 'text-sky-700 dark:text-sky-400';
    default:
      return 'text-teal-700 dark:text-emerald-400';
  }
}
