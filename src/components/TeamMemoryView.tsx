import { useEffect, useState, type FormEvent } from 'react';
import {
  Brain,
  Check,
  Clock,
  Edit3,
  Eye,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  checkDuplicateMemories,
  createMemoryProposal,
  triggerReflect,
  updateMemoryProposal,
} from '../api';
import type {
  DuplicateMemoryCandidate,
  MemoriesPayload,
  MemoryProposal,
  SeverityLevel,
} from '../types';
import type { ReviewCategory, TrustTier } from '../../server/types';
import { SeverityIndicator } from './SeverityTag';
import type { ToastMessage } from './Toast';

interface TeamMemoryViewProps {
  data: MemoriesPayload | null;
  loading: boolean;
  error?: string | null;
  onRefresh: () => Promise<void>;
  onOpenReview?: (reviewId: string) => void;
  onNotify: (toast: Omit<ToastMessage, 'id'>) => void;
}

function formatTimestampSafe(value?: string): string {
  if (!value) return 'Unknown date';
  const ts = Date.parse(value);
  return Number.isNaN(ts) ? 'Unknown date' : new Date(ts).toLocaleString();
}

const CATEGORIES: ReviewCategory[] = [
  'Team Coding Standard Violations',
  'Security Vulnerabilities',
  'Bugs and Logical Errors',
  'Performance Issues',
  'Code Quality',
  'Maintainability',
  'Readability',
  'Best-Practice Violations',
];

const SEVERITIES: SeverityLevel[] = ['Critical', 'High', 'Medium', 'Low', 'Informational'];

function trustTierMeta(tier: TrustTier): {
  label: string;
  badgeClass: string;
} {
  switch (tier) {
    case 'verified_standard':
      return {
        label: 'Verified Team Standard',
        badgeClass:
          'bg-teal-50 border-teal-200 text-teal-800 dark:bg-emerald-950/40 dark:border-emerald-900/70 dark:text-emerald-300',
      };
    case 'observation':
      return {
        label: 'Observation',
        badgeClass:
          'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900/70 dark:text-amber-300',
      };
    case 'developer_reviewed':
      return {
        label: 'Developer Reviewed',
        badgeClass:
          'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/40 dark:border-sky-900/70 dark:text-sky-300',
      };
    case 'ai_suggestion':
      return {
        label: 'Unverified AI Suggestion',
        badgeClass:
          'bg-stone-100 border-stone-300 text-slate-700 dark:bg-[#3C3C3C] dark:border-[#55555B] dark:text-[#D4D4D4]',
      };
    case 'rejected':
      return {
        label: 'Rejected Finding',
        badgeClass:
          'bg-stone-100 border-stone-200 text-slate-500 dark:bg-[#252526] dark:border-[#3E3E42] dark:text-[#9D9D9D]',
      };
  }
}

export function TeamMemoryView({
  data,
  loading,
  error,
  onRefresh,
  onOpenReview,
  onNotify,
}: TeamMemoryViewProps) {
  const [activeTab, setActiveTab] = useState<
    | 'all'
    | 'verified_standard'
    | 'observation'
    | 'reflections'
    | 'ai_suggestion'
    | 'rejected'
    | 'recall_activity'
    | 'timeline'
    | 'bank'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<ReviewCategory>('Security Vulnerabilities');
  const [newSeverity, setNewSeverity] = useState<SeverityLevel>('High');
  const [newTier, setNewTier] = useState<'verified_standard' | 'observation'>('verified_standard');
  const [savingNew, setSavingNew] = useState(false);
  const [newDuplicates, setNewDuplicates] = useState<DuplicateMemoryCandidate[]>([]);
  const [newDuplicateChecked, setNewDuplicateChecked] = useState(false);
  const [newStrengthenId, setNewStrengthenId] = useState<string>('');

  const [reflecting, setReflecting] = useState(false);
  const [reflectOutput, setReflectOutput] = useState<{
    text: string;
    basedOnCount: number;
    facts: Array<{ id: string; text: string; type: string }>;
  } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editNote, setEditNote] = useState('');
  const [approveDupPrompt, setApproveDupPrompt] = useState<{
    itemId: string;
    candidates: DuplicateMemoryCandidate[];
    selectedStrengthenId: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailProposal, setDetailProposal] = useState<MemoryProposal | null>(null);

  useEffect(() => {
    if (!detailProposal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailProposal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailProposal]);

  const proposals = data?.proposals ?? [];
  const activity = data?.activity ?? [];
  const hindsightBank = data?.hindsightBank;

  const verifiedCount = proposals.filter((p) => p.trustTier === 'verified_standard').length;
  const observationCount = proposals.filter((p) => p.trustTier === 'observation').length;
  const pendingCount = proposals.filter((p) => p.trustTier === 'ai_suggestion').length;
  const recallEvents = activity.filter((a) => a.operation === 'recall');

  const q = searchQuery.trim().toLowerCase();

  const filteredProposals = proposals.filter((p) => {
    if (activeTab === 'all' && p.trustTier === 'rejected') return false;
    if (activeTab === 'reflections') {
      if (!p.sourceContext.toLowerCase().includes('reflect')) return false;
    } else if (
      activeTab === 'verified_standard' ||
      activeTab === 'observation' ||
      activeTab === 'ai_suggestion' ||
      activeTab === 'rejected'
    ) {
      if (p.trustTier !== activeTab) return false;
    }
    if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
    if (q) {
      const hit =
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.sourceContext.toLowerCase().includes(q) ||
        (p.technology ?? '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  const handleAddStandard = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setSavingNew(true);
    try {
      if (!newDuplicateChecked) {
        const dups = await checkDuplicateMemories({
          title: newTitle.trim(),
          content: newContent.trim(),
        });
        if (dups.length > 0) {
          setNewDuplicates(dups);
          setNewDuplicateChecked(true);
          setNewStrengthenId(dups[0].proposal.id);
          setSavingNew(false);
          return;
        }
      }

      const created = await createMemoryProposal({
        title: newTitle.trim(),
        content: newContent.trim(),
        category: newCategory,
        severity: newSeverity,
        trustTier: newTier,
        strengthenProposalId: newStrengthenId || undefined,
      });
      setNewTitle('');
      setNewContent('');
      setNewDuplicates([]);
      setNewDuplicateChecked(false);
      setNewStrengthenId('');
      setShowAddForm(false);
      await onRefresh();
      onNotify({
        type: created.hindsightSynced ? 'success' : 'warning',
        title: newStrengthenId
          ? 'Existing standard strengthened'
          : created.hindsightSynced
            ? newTier === 'observation'
              ? 'Observation retained in Hindsight'
              : 'Standard retained in Hindsight'
            : 'Saved locally',
        description: created.hindsightSynced
          ? `"${created.title}" is now persisted in team memory.`
          : created.hindsightError || 'Configure Hindsight Cloud credentials to sync.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Failed to save standard',
        description: err instanceof Error ? err.message : 'Unable to create standard.',
      });
    } finally {
      setSavingNew(false);
    }
  };

  const handleTierAction = async (
    item: MemoryProposal,
    trustTier: TrustTier,
    override?: { title: string; content: string; note?: string; forceDistinct?: boolean },
  ) => {
    if (override) {
      if (!override.title.trim() || !override.content.trim()) {
        onNotify({
          type: 'warning',
          title: 'Missing fields',
          description: 'Standard title and rule specification cannot be blank.',
        });
        return;
      }
    }
    setBusyId(item.id);
    try {
      if (
        trustTier === 'verified_standard' &&
        item.trustTier !== 'verified_standard' &&
        !override?.forceDistinct
      ) {
        const dups = await checkDuplicateMemories({
          title: override?.title ?? item.title,
          content: override?.content ?? item.content,
          excludeId: item.id,
        });
        if (dups.length > 0) {
          setApproveDupPrompt({
            itemId: item.id,
            candidates: dups,
            selectedStrengthenId: dups[0].proposal.id,
          });
          setBusyId(null);
          return;
        }
      }

      const updated = await updateMemoryProposal(item.id, {
        trustTier,
        title: override?.title ?? item.title,
        content: override?.content ?? item.content,
        note: override?.note,
      });
      setEditingId(null);
      setEditNote('');
      setApproveDupPrompt(null);
      if (detailProposal?.id === item.id) {
        setDetailProposal(updated);
      }
      await onRefresh();
      onNotify({
        type:
          trustTier === 'rejected'
            ? 'info'
            : updated.hindsightSynced
              ? 'success'
              : 'warning',
        title:
          trustTier === 'rejected'
            ? 'Memory entry rejected'
            : updated.hindsightSynced
              ? item.trustTier === 'verified_standard'
                ? 'Standard corrected & retained in Hindsight'
                : 'Approved & retained in Hindsight'
              : 'Updated locally',
        description:
          trustTier === 'rejected'
            ? `Moved "${updated.title}" to rejected entries.`
            : updated.hindsightSynced
              ? `"${updated.title}" is synced to bank ${data?.bankId}.`
              : updated.hindsightError || 'Hindsight sync requires credentials.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update memory entry.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStrengthenFromCandidate = async (
    candidateItem: MemoryProposal,
    targetProposalId: string,
  ) => {
    setBusyId(candidateItem.id);
    try {
      const target = proposals.find((p) => p.id === targetProposalId);
      const strengthened = await updateMemoryProposal(targetProposalId, {
        action: 'strengthen',
        content: target ? target.content : candidateItem.content,
        note: `Strengthened using "${candidateItem.title}" (${candidateItem.sourceContext})`,
      });
      await updateMemoryProposal(candidateItem.id, {
        trustTier: 'rejected',
        note: `Consolidated into existing standard "${strengthened.title}"`,
      });
      setApproveDupPrompt(null);
      await onRefresh();
      onNotify({
        type: strengthened.hindsightSynced ? 'success' : 'warning',
        title: 'Existing standard strengthened',
        description: `Preserved approval history on "${strengthened.title}" without duplicating standards.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Strengthen failed',
        description: err instanceof Error ? err.message : 'Unable to strengthen standard.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReflect = async () => {
    setReflecting(true);
    try {
      const res = await triggerReflect();
      setReflectOutput({
        text: res.reflection.text,
        basedOnCount: res.reflection.basedOnCount,
        facts: res.reflection.facts ?? [],
      });
      await onRefresh();
      onNotify({
        type: 'success',
        title: 'Hindsight reflection complete',
        description: 'Added reflection insight as an unverified suggestion awaiting approval.',
      });
    } catch (err) {
      onNotify({
        type: 'warning',
        title: 'Reflection unavailable',
        description: err instanceof Error ? err.message : 'Requires Hindsight Cloud credentials.',
      });
    } finally {
      setReflecting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl surface-panel animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-20 rounded-xl surface-panel animate-pulse" />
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
            Failed to load team memory
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-[#9D9D9D]">{error}</p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-page-enter">
      {error && (
        <div
          role="alert"
          className="surface-panel rounded-xl px-5 py-3.5 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <span className="text-red-700 dark:text-red-400 font-medium">
            Could not refresh team memory: {error}
          </span>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-800 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}
      {/* Header Control Surface */}
      <div className="surface-panel rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Team Memory Intelligence Center
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
            Bank ID:{' '}
            <span className="font-mono text-slate-800 dark:text-[#D4D4D4]">
              {data?.bankId || 'codemind-team-standards'}
            </span>
            <span aria-hidden="true"> · </span>
            <span>
              Hindsight Cloud: {data?.hindsightConfigured ? 'Connected' : 'Credentials Required'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={reflecting}
            onClick={handleReflect}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {reflecting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Reflect on Patterns</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Coding Standard</span>
          </button>
        </div>
      </div>

      {/* Memory Breakdown Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-panel rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Verified Standards</div>
          <div className="mt-1 text-xl font-semibold text-teal-700 dark:text-emerald-400 font-mono tabular-nums">
            {verifiedCount}
          </div>
        </div>
        <div className="surface-panel rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Observations</div>
          <div className="mt-1 text-xl font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {observationCount}
          </div>
        </div>
        <div className="surface-panel rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Pending AI / Reflections</div>
          <div className="mt-1 text-xl font-semibold text-slate-800 dark:text-[#D4D4D4] font-mono tabular-nums">
            {pendingCount}
          </div>
        </div>
        <div className="surface-panel rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#9D9D9D]">Recall Operations</div>
          <div className="mt-1 text-xl font-semibold text-sky-700 dark:text-[#569CD6] font-mono tabular-nums">
            {recallEvents.length}
          </div>
        </div>
      </div>

      {reflectOutput && (
        <section className="surface-panel rounded-xl p-5 space-y-2.5 border-teal-200/80 dark:border-[#3E3E42]">
          <div className="flex items-center justify-between text-xs font-semibold text-teal-800 dark:text-[#4EC9B0]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                Hindsight Reflection Synthesis ({reflectOutput.basedOnCount} supporting facts)
              </span>
            </span>
            <button
              type="button"
              onClick={() => setReflectOutput(null)}
              className="text-slate-500 dark:text-[#9D9D9D] hover:text-slate-900 dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-slate-700 dark:text-[#D4D4D4] whitespace-pre-line leading-relaxed">
            {reflectOutput.text}
          </p>
          {reflectOutput.facts.length > 0 && (
            <div className="pt-2 border-t border-stone-200/60 dark:border-[#3E3E42] space-y-1">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-[#9D9D9D]">
                Supporting Provenance Memories:
              </div>
              {reflectOutput.facts.slice(0, 3).map((fact) => (
                <div key={fact.id} className="text-[11px] text-slate-600 dark:text-[#9D9D9D] truncate">
                  · [{fact.type}] {fact.text}
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Reflection outputs remain unverified suggestions until explicitly approved by a developer.
          </p>
        </section>
      )}

      {/* Add Coding Standard / Observation Drawer */}
      {showAddForm && (
        <form
          onSubmit={handleAddStandard}
          className="surface-panel rounded-xl p-5 space-y-4 animate-page-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Add Team Memory Entry
            </h3>
            <div className="flex items-center gap-4 text-xs text-slate-700 dark:text-[#D4D4D4]">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="new-memory-tier"
                  checked={newTier === 'verified_standard'}
                  onChange={() => setNewTier('verified_standard')}
                />
                <span>Verified Standard</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="new-memory-tier"
                  checked={newTier === 'observation'}
                  onChange={() => setNewTier('observation')}
                />
                <span>Observation</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="std-title"
                className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
              >
                Standard Title
              </label>
              <input
                id="std-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => {
                  setNewTitle(e.target.value);
                  setNewDuplicateChecked(false);
                  setNewDuplicates([]);
                  setNewStrengthenId('');
                }}
                placeholder="e.g., Require Parameterized SQL Queries"
                className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="std-category"
                className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
              >
                Category
              </label>
              <select
                id="std-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ReviewCategory)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="std-severity"
                className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
              >
                Severity
              </label>
              <select
                id="std-severity"
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as SeverityLevel)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="std-content"
              className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1"
            >
              Rule Specification &amp; Rationale
            </label>
            <textarea
              id="std-content"
              rows={3}
              required
              value={newContent}
              onChange={(e) => {
                setNewContent(e.target.value);
                setNewDuplicateChecked(false);
                setNewDuplicates([]);
                setNewStrengthenId('');
              }}
              placeholder="All Python database calls must pass bound parameters as tuple arguments to cursor.execute(), never f-strings or + concatenation."
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
            />
          </div>

          {newDuplicates.length > 0 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs space-y-2">
              <div className="font-semibold text-amber-900 dark:text-amber-300">
                Similar Standard Detected in Team Memory
              </div>
              <p className="text-slate-700 dark:text-[#D4D4D4]">
                Strengthening an existing standard preserves its approval history and avoids duplicate policies:
              </p>
              <div className="space-y-1.5">
                {newDuplicates.map((cand) => (
                  <label
                    key={cand.proposal.id}
                    className="flex items-start gap-2 text-slate-800 dark:text-[#D4D4D4]"
                  >
                    <input
                      type="radio"
                      name="new-dup-choice"
                      checked={newStrengthenId === cand.proposal.id}
                      onChange={() => setNewStrengthenId(cand.proposal.id)}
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
                <label className="flex items-center gap-2 text-slate-800 dark:text-[#D4D4D4]">
                  <input
                    type="radio"
                    name="new-dup-choice"
                    checked={newStrengthenId === ''}
                    onChange={() => setNewStrengthenId('')}
                  />
                  <span>Retain as a new distinct standard anyway</span>
                </label>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setNewDuplicates([]);
                setNewDuplicateChecked(false);
                setNewStrengthenId('');
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-[#9D9D9D]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingNew}
              className="px-4 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
            >
              {savingNew
                ? 'Retaining...'
                : newDuplicates.length > 0
                  ? newStrengthenId
                    ? 'Strengthen Existing Standard'
                    : 'Confirm New Distinct Standard'
                  : 'Save & Retain in Hindsight'}
            </button>
          </div>
        </form>
      )}

      {/* Navigation Tabs & Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg surface-subtle w-fit max-w-full overflow-x-auto">
          {[
            { id: 'all', label: 'All Governance' },
            { id: 'verified_standard', label: 'Verified Standards' },
            { id: 'observation', label: 'Observations' },
            { id: 'reflections', label: 'Reflections' },
            { id: 'ai_suggestion', label: 'Pending AI' },
            { id: 'rejected', label: 'Rejected' },
            { id: 'recall_activity', label: 'Recall Activity' },
            { id: 'timeline', label: 'Learning Timeline' },
            { id: 'bank', label: 'Hindsight Bank' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-[#9D9D9D] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab !== 'recall_activity' &&
          activeTab !== 'timeline' &&
          activeTab !== 'bank' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search
                  className="h-3.5 w-3.5 text-slate-400 dark:text-[#6A6A6A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="memory-search" className="sr-only">
                  Search memories
                </label>
                <input
                  id="memory-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search rules, files, tech..."
                  className="h-9 w-52 sm:w-64 pl-8 pr-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                />
              </div>

              <label htmlFor="memory-category-filter" className="sr-only">
                Filter by category
              </label>
              <select
                id="memory-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 px-2.5 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
              >
                <option value="all">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
      </div>

      {/* Tab Body */}
      {activeTab === 'recall_activity' ? (
        <div className="surface-panel rounded-xl divide-y divide-stone-200/60 dark:divide-[#3E3E42]">
          {recallEvents.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-[#9D9D9D]">
              No Hindsight memory recall operations have occurred yet. Submit a Python review to trigger context-aware recall.
            </div>
          ) : (
            recallEvents.map((act) => (
              <div
                key={act.id}
                className="px-5 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold uppercase tracking-wide font-mono text-sky-700 dark:text-[#569CD6]">
                      RECALL
                    </span>
                    <span
                      className={`font-medium ${
                        act.status === 'succeeded'
                          ? 'text-teal-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {act.status === 'succeeded' ? 'Succeeded' : 'Setup / Unavailable'}
                    </span>
                    {act.reviewId && onOpenReview && (
                      <button
                        type="button"
                        onClick={() => onOpenReview(act.reviewId!)}
                        className="text-teal-700 dark:text-[#3794FF] hover:underline font-mono"
                      >
                        Open Review {act.reviewId.slice(0, 8)}
                      </button>
                    )}
                  </div>
                  <p className="text-slate-700 dark:text-[#D4D4D4]">{act.summary}</p>
                </div>
                <div className="text-slate-500 dark:text-[#6A6A6A] tabular-nums whitespace-nowrap">
                  {formatTimestampSafe(act.createdAt)}
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'timeline' ? (
        <div className="surface-panel rounded-xl divide-y divide-stone-200/60 dark:divide-[#3E3E42]">
          {activity.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-[#9D9D9D]">
              No learning timeline events logged yet.
            </div>
          ) : (
            activity.map((act) => (
              <div
                key={act.id}
                className="px-5 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <History className="h-3.5 w-3.5 text-teal-600 dark:text-[#4EC9B0]" aria-hidden="true" />
                    <span className="font-semibold uppercase tracking-wide font-mono text-slate-900 dark:text-white">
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
                    {act.reviewId && onOpenReview && (
                      <button
                        type="button"
                        onClick={() => onOpenReview(act.reviewId!)}
                        className="text-teal-700 dark:text-[#3794FF] hover:underline font-mono"
                      >
                        Review {act.reviewId.slice(0, 8)}
                      </button>
                    )}
                  </div>
                  <p className="text-slate-700 dark:text-[#D4D4D4]">{act.summary}</p>
                </div>
                <div className="text-slate-500 dark:text-[#6A6A6A] tabular-nums whitespace-nowrap">
                  {formatTimestampSafe(act.createdAt)}
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'bank' ? (
        <div className="surface-panel rounded-xl p-5 space-y-4">
          {!hindsightBank?.configured ? (
            <div className="py-8 text-center text-xs text-slate-600 dark:text-[#9D9D9D] space-y-2">
              <ShieldAlert
                className="h-7 w-7 text-amber-600 dark:text-amber-400 mx-auto"
                aria-hidden="true"
              />
              <p>
                Hindsight Cloud credentials (<span className="font-mono">HINDSIGHT_BASE_URL</span>{' '}
                and <span className="font-mono">HINDSIGHT_API_KEY</span>) are not configured.
              </p>
              <p>Configure server secrets in Settings to inspect live world facts and observations.</p>
            </div>
          ) : !hindsightBank.ok ? (
            <div className="py-8 text-center text-xs text-red-700 dark:text-red-400">
              Failed to list Hindsight memories: {hindsightBank.error}
            </div>
          ) : hindsightBank.items.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-[#9D9D9D]">
              Bank <span className="font-mono">{data?.bankId}</span> currently holds 0 retained memory units.
            </div>
          ) : (
            <div className="divide-y divide-stone-200/60 dark:divide-[#3E3E42]">
              {hindsightBank.items.map((unit) => (
                <div key={unit.id} className="py-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-slate-500 dark:text-[#9D9D9D]">
                    <span className="font-semibold uppercase tracking-wide text-teal-700 dark:text-[#4EC9B0] font-mono">
                      {unit.type}
                    </span>
                    {unit.date && <span className="tabular-nums">{unit.date}</span>}
                  </div>
                  <p className="text-slate-800 dark:text-[#D4D4D4] whitespace-pre-line leading-relaxed">
                    {unit.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : loading && proposals.length === 0 ? (
        <div className="h-44 rounded-xl surface-panel animate-pulse" />
      ) : filteredProposals.length === 0 ? (
        <div className="surface-panel rounded-xl px-6 py-12 text-center">
          <Brain className="h-8 w-8 text-slate-400 dark:text-[#6A6A6A] mx-auto" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
            No matching memory entries
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-[#9D9D9D] max-w-sm mx-auto">
            Approve findings from a Code Review report, add a verified coding standard, or run Hindsight Reflection to build team memory.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredProposals.map((item) => {
            const tierMeta = trustTierMeta(item.trustTier);
            const isEditing = editingId === item.id;
            const isBusy = busyId === item.id;

            return (
              <article key={item.id} className="surface-panel rounded-xl p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9D9D9D]">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${tierMeta.badgeClass}`}
                      >
                        {tierMeta.label}
                      </span>
                      <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                      <SeverityIndicator severity={item.severity} />
                      <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                      <span className="font-mono">{item.language}</span>
                      {item.technology && (
                        <>
                          <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700 dark:text-[#9CDCFE]">
                            {item.technology}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.title}
                    </h3>
                  </div>

                  <div className="text-xs whitespace-nowrap">
                    {item.hindsightSynced ? (
                      <span className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-medium">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Synced to Hindsight</span>
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        Local Governance Only
                      </span>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-3 pt-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                    />
                    <textarea
                      rows={3}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Correction rationale (recorded in approval history)"
                      className="w-full h-9 px-3 text-xs rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white dark:bg-[#3C3C3C] text-slate-900 dark:text-white"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditNote('');
                        }}
                        className="px-3 py-1.5 text-xs text-slate-600 dark:text-[#9D9D9D]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleTierAction(item, 'verified_standard', {
                            title: editTitle,
                            content: editContent,
                            note: editNote.trim() || undefined,
                          })
                        }
                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB]"
                      >
                        Save &amp; Approve Standard
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 dark:text-[#D4D4D4] leading-relaxed whitespace-pre-line">
                    {item.content}
                  </p>
                )}

                {approveDupPrompt?.itemId === item.id && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs space-y-2">
                    <div className="font-semibold text-amber-900 dark:text-amber-300">
                      Similar Standard Already Exists
                    </div>
                    <div className="space-y-1">
                      {approveDupPrompt.candidates.map((cand) => (
                        <label
                          key={cand.proposal.id}
                          className="flex items-start gap-2 text-slate-800 dark:text-[#D4D4D4]"
                        >
                          <input
                            type="radio"
                            name={`approve-dup-${item.id}`}
                            checked={approveDupPrompt.selectedStrengthenId === cand.proposal.id}
                            onChange={() =>
                              setApproveDupPrompt({
                                ...approveDupPrompt,
                                selectedStrengthenId: cand.proposal.id,
                              })
                            }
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
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleStrengthenFromCandidate(
                            item,
                            approveDupPrompt.selectedStrengthenId,
                          )
                        }
                        className="px-3 py-1 text-xs font-medium rounded-md text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB]"
                      >
                        Strengthen Existing Standard
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleTierAction(item, 'verified_standard', {
                            title: item.title,
                            content: item.content,
                            forceDistinct: true,
                          })
                        }
                        className="px-3 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4]"
                      >
                        Approve as Separate Rule
                      </button>
                      <button
                        type="button"
                        onClick={() => setApproveDupPrompt(null)}
                        className="px-2 py-1 text-xs text-slate-500 dark:text-[#9D9D9D]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-2.5 border-t border-stone-200/60 dark:border-[#3E3E42] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 dark:text-[#9D9D9D] tabular-nums">
                    Source: <span className="font-mono">{item.sourceContext}</span> · Updated{' '}
                    {formatTimestampSafe(item.updatedAt)}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailProposal(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A]"
                    >
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>

                    {item.trustTier !== 'verified_standard' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTierAction(item, 'verified_standard')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>Approve Standard</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setEditingId(item.id);
                        setEditTitle(item.title);
                        setEditContent(item.content);
                        setEditNote('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A]"
                    >
                      <Edit3 className="h-3 w-3" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    {item.trustTier !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTierAction(item, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-600 dark:text-[#9D9D9D] hover:text-red-700 dark:hover:text-red-400"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Memory Detail Inspection Modal */}
      {detailProposal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Memory detail for ${detailProposal.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/70"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailProposal(null);
          }}
        >
          <div className="surface-panel rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#9D9D9D]">
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${trustTierMeta(detailProposal.trustTier).badgeClass}`}
                  >
                    {trustTierMeta(detailProposal.trustTier).label}
                  </span>
                  <SeverityIndicator severity={detailProposal.severity} />
                  <span>{detailProposal.category}</span>
                </div>
                <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-white">
                  {detailProposal.title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close memory detail"
                onClick={() => setDetailProposal(null)}
                className="p-1.5 rounded-md border border-stone-200 dark:border-[#3E3E42] text-slate-600 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#3C3C3C]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg surface-subtle p-3.5 text-xs space-y-2">
              <div className="font-semibold text-slate-900 dark:text-white">Retained Rule</div>
              <p className="text-slate-700 dark:text-[#D4D4D4] whitespace-pre-line leading-relaxed">
                {detailProposal.content}
              </p>
            </div>

            {(detailProposal.originalProblem ||
              detailProposal.correctedRecommendation ||
              detailProposal.developerExplanation) && (
              <div className="grid grid-cols-1 gap-3 text-xs">
                {detailProposal.originalProblem && (
                  <div className="rounded-lg border border-stone-200/80 dark:border-[#3E3E42] p-3">
                    <div className="font-semibold text-slate-900 dark:text-white mb-1">
                      Original Problem
                    </div>
                    <p className="text-slate-600 dark:text-[#D4D4D4]">
                      {detailProposal.originalProblem}
                    </p>
                  </div>
                )}
                {detailProposal.correctedRecommendation && (
                  <div className="rounded-lg border border-stone-200/80 dark:border-[#3E3E42] p-3">
                    <div className="font-semibold text-slate-900 dark:text-white mb-1">
                      Corrected Recommendation
                    </div>
                    <p className="text-slate-600 dark:text-[#D4D4D4]">
                      {detailProposal.correctedRecommendation}
                    </p>
                  </div>
                )}
                {detailProposal.developerExplanation && (
                  <div className="rounded-lg border border-stone-200/80 dark:border-[#3E3E42] p-3">
                    <div className="font-semibold text-slate-900 dark:text-white mb-1">
                      Developer Explanation
                    </div>
                    <p className="text-slate-600 dark:text-[#D4D4D4]">
                      {detailProposal.developerExplanation}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="text-xs text-slate-600 dark:text-[#9D9D9D] space-y-1 pt-2 border-t border-stone-200/60 dark:border-[#3E3E42]">
              <div>
                Language / Tech:{' '}
                <span className="font-mono text-slate-900 dark:text-white">
                  {detailProposal.language}
                  {detailProposal.technology ? ` (${detailProposal.technology})` : ''}
                </span>
              </div>
              <div>
                Source Context:{' '}
                <span className="font-mono text-slate-900 dark:text-white">
                  {detailProposal.sourceContext}
                </span>
              </div>
              {detailProposal.hindsightDocumentId && (
                <div>
                  Hindsight Document ID:{' '}
                  <span className="font-mono text-slate-900 dark:text-white">
                    {detailProposal.hindsightDocumentId}
                  </span>
                </div>
              )}
              {detailProposal.reviewId && onOpenReview && (
                <div>
                  Source Review:{' '}
                  <button
                    type="button"
                    onClick={() => {
                      const rid = detailProposal.reviewId!;
                      setDetailProposal(null);
                      onOpenReview(rid);
                    }}
                    className="font-mono text-teal-700 dark:text-[#3794FF] hover:underline"
                  >
                    Open Review {detailProposal.reviewId.slice(0, 8)}
                  </button>
                </div>
              )}
            </div>

            {detailProposal.reflectFacts && detailProposal.reflectFacts.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-stone-200/60 dark:border-[#3E3E42] text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Hindsight Supporting Provenance ({detailProposal.reflectFacts.length})
                </div>
                <div className="space-y-1">
                  {detailProposal.reflectFacts.map((fact) => (
                    <div
                      key={fact.id}
                      className="rounded-lg surface-subtle px-3 py-2 text-[11px] text-slate-700 dark:text-[#D4D4D4]"
                    >
                      <span className="font-mono uppercase text-teal-700 dark:text-[#4EC9B0] mr-1.5">
                        [{fact.type}]
                      </span>
                      <span>{fact.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailProposal.approvalHistory && detailProposal.approvalHistory.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-stone-200/60 dark:border-[#3E3E42]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <Clock className="h-3.5 w-3.5 text-teal-600 dark:text-[#4EC9B0]" aria-hidden="true" />
                  <span>Approval &amp; Governance History</span>
                </div>
                <div className="space-y-2">
                  {detailProposal.approvalHistory.map((h, i) => (
                    <div
                      key={i}
                      className="text-xs rounded-lg surface-subtle px-3 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <span className="font-mono uppercase font-semibold text-teal-700 dark:text-[#4EC9B0]">
                          {h.action}
                        </span>
                        {h.note && (
                          <p className="text-slate-700 dark:text-[#D4D4D4]">{h.note}</p>
                        )}
                        {h.previousContent && (
                          <p className="text-[11px] text-slate-500 dark:text-[#9D9D9D]">
                            Previous wording: {h.previousContent}
                          </p>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-[#9D9D9D] tabular-nums whitespace-nowrap">
                        {formatTimestampSafe(h.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
