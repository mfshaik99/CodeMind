import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Info,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Shield,
  Sun,
} from 'lucide-react';
import { testHindsightConnection, updateSettings } from '../api';
import type { AppSettingsPayload } from '../types';
import type { ThemeMode } from '../utils/theme';
import type { ToastMessage } from './Toast';

interface SettingsViewProps {
  data: AppSettingsPayload | null;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onUpdated: (next: AppSettingsPayload) => void;
  onNotify: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function SettingsView({
  data,
  loading,
  error,
  onRetry,
  theme,
  onChangeTheme,
  onUpdated,
  onNotify,
}: SettingsViewProps) {
  const [groqModel, setGroqModel] = useState(
    data?.settings.groqModel ?? 'openai/gpt-oss-120b',
  );
  const [bankId, setBankId] = useState(
    data?.settings.hindsightBankId ?? 'codemind-team-standards',
  );
  const [autoRecall, setAutoRecall] = useState(data?.settings.autoRecall ?? true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (data?.settings) {
      setGroqModel(data.settings.groqModel);
      setBankId(data.settings.hindsightBankId);
      setAutoRecall(data.settings.autoRecall);
    }
  }, [data?.settings]);

  if (loading && !data) {
    return (
      <div className="space-y-4 max-w-4xl">
        <div className="h-44 rounded-xl surface-panel animate-pulse" />
        <div className="h-64 rounded-xl surface-panel animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="surface-panel rounded-xl p-6 max-w-4xl border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-red-700 dark:text-red-400">
            Failed to load settings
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

  const status = data?.status;
  const availableModels = status?.groq.availableModels ?? [
    'openai/gpt-oss-120b',
    'qwen/qwen3-32b',
    'llama-3.3-70b-versatile',
  ];

  const handleThemeSelect = (next: ThemeMode) => {
    onChangeTheme(next);
    onNotify({
      type: 'info',
      title: next === 'dark' ? 'Dark Theme Enabled' : 'Light Glass UI Enabled',
      description:
        next === 'dark'
          ? 'VS Code-inspired monochrome developer workspace active.'
          : 'Warm translucent Light Glass workspace active.',
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedBank = bankId.trim() || 'codemind-team-standards';
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(trimmedBank)) {
      const msg =
        'Hindsight Bank ID must be 1-120 characters (letters, numbers, ".", "_", or "-").';
      setSaveMessage({ type: 'error', text: msg });
      onNotify({ type: 'warning', title: 'Invalid Bank ID', description: msg });
      return;
    }

    setSaving(true);
    setSaveMessage(null);
    try {
      const next = await updateSettings({
        groqModel,
        hindsightBankId: trimmedBank,
        autoRecall,
      });
      onUpdated(next);
      setSaveMessage({ type: 'success', text: 'Configuration preferences saved.' });
      onNotify({
        type: 'success',
        title: 'Preferences Saved',
        description: `Model ${next.settings.groqModel} · Bank ${next.settings.hindsightBankId}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save settings.';
      setSaveMessage({ type: 'error', text: message });
      onNotify({
        type: 'error',
        title: 'Save Failed',
        description: message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestHindsight = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testHindsightConnection();
      setTestResult({ ok: res.ok, message: res.message });
      onNotify({
        type: res.ok ? 'success' : 'warning',
        title: res.ok ? 'Hindsight Connected' : 'Hindsight Setup Required',
        description: res.message,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Hindsight connection check failed.';
      setTestResult({ ok: false, message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl animate-page-enter">
      {error && (
        <div
          role="alert"
          className="surface-panel rounded-xl px-5 py-3.5 border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <span className="text-red-700 dark:text-red-400 font-medium">
            Could not refresh settings: {error}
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
      {/* 1. Appearance & Theme Selection */}
      <section className="surface-panel rounded-xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Palette className="h-4 w-4 text-teal-600 dark:text-[#3794FF] mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Appearance &amp; Editor Theme
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Choose between the frosted Light Glass workspace and the monochrome VS Code Default dark theme. Saved automatically in your browser.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => handleThemeSelect('light')}
            aria-pressed={theme === 'light'}
            className={`text-left rounded-xl p-4 border transition-all ${
              theme === 'light'
                ? 'border-teal-500 bg-teal-50/50 dark:bg-[#252526] ring-1 ring-teal-500/40'
                : 'border-stone-200 dark:border-[#3E3E42] bg-white/70 dark:bg-[#252526] hover:border-stone-300 dark:hover:border-[#55555B]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Sun className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <span>Light Theme — Premium Glass UI</span>
              </span>
              {theme === 'light' && (
                <span className="text-[11px] font-medium text-teal-700">Active</span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-[#9D9D9D]">
              Warm ivory canvas, frosted glass panels, teal &amp; sky accents.
            </p>
            <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
              <span className="h-3.5 w-8 rounded bg-[#F7F6F2] border border-stone-300" />
              <span className="h-3.5 w-8 rounded bg-white border border-stone-200" />
              <span className="h-3.5 w-5 rounded bg-teal-600" />
              <span className="h-3.5 w-5 rounded bg-sky-600" />
              <span className="h-3.5 w-5 rounded bg-amber-500" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleThemeSelect('dark')}
            aria-pressed={theme === 'dark'}
            className={`text-left rounded-xl p-4 border transition-all ${
              theme === 'dark'
                ? 'border-[#007ACC] bg-[#252526] ring-1 ring-[#007ACC]/60'
                : 'border-stone-200 dark:border-[#3E3E42] bg-white/70 dark:bg-[#252526] hover:border-stone-300 dark:hover:border-[#55555B]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Moon className="h-4 w-4 text-sky-600 dark:text-[#3794FF]" aria-hidden="true" />
                <span>Dark Theme — VS Code Default</span>
              </span>
              {theme === 'dark' && (
                <span className="text-[11px] font-medium text-[#3794FF]">Active</span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-[#9D9D9D]">
              Monochrome #1E1E1E workspace with Dark+ Python syntax colors.
            </p>
            <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
              <span className="h-3.5 w-8 rounded bg-[#1E1E1E] border border-[#3E3E42]" />
              <span className="h-3.5 w-8 rounded bg-[#252526] border border-[#3E3E42]" />
              <span className="h-3.5 w-5 rounded bg-[#569CD6]" />
              <span className="h-3.5 w-5 rounded bg-[#CE9178]" />
              <span className="h-3.5 w-5 rounded bg-[#DCDCAA]" />
            </div>
          </button>
        </div>
      </section>

      {/* 2. Groq AI Model & Hindsight Memory Bank */}
      <form onSubmit={handleSave} className="surface-panel rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <Cpu className="h-4 w-4 text-teal-600 dark:text-[#3794FF] mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Groq AI Inference &amp; Hindsight Memory Bank
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Configure the Groq model used for semantic reviews and the Hindsight memory bank identifier.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-groq-model"
              className="block text-xs font-medium text-slate-700 dark:text-[#D4D4D4] mb-1.5"
            >
              Groq Inference Model
            </label>
            <select
              id="settings-groq-model"
              value={groqModel}
              onChange={(e) => setGroqModel(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white/90 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-900 dark:text-[#D4D4D4] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-bank-id"
              className="block text-xs font-medium text-slate-700 dark:text-[#D4D4D4] mb-1.5"
            >
              Hindsight Memory Bank ID
            </label>
            <input
              id="settings-bank-id"
              type="text"
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono bg-white/90 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg text-slate-900 dark:text-[#D4D4D4] focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-[#D4D4D4]">
          <input
            type="checkbox"
            checked={autoRecall}
            onChange={(e) => setAutoRecall(e.target.checked)}
            className="rounded border-stone-300 dark:border-[#3E3E42] text-teal-600 focus:ring-teal-500"
          />
          <span>
            Automatically recall relevant Hindsight team memories before every code review
          </span>
        </label>

        {saveMessage && (
          <div
            className={`text-xs font-medium ${
              saveMessage.type === 'error'
                ? 'text-red-700 dark:text-red-400'
                : 'text-teal-700 dark:text-emerald-400'
            }`}
            role="status"
          >
            {saveMessage.text}
          </div>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] rounded-lg disabled:opacity-50 transition-colors"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
          </button>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestHindsight}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-[#D4D4D4] bg-white/85 dark:bg-[#3C3C3C] border border-stone-200 dark:border-[#3E3E42] rounded-lg hover:bg-white dark:hover:bg-[#46464A] disabled:opacity-50 transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Test Hindsight Connection</span>
          </button>
        </div>

        {testResult && (
          <div
            role="status"
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              testResult.ok
                ? 'border-teal-200 bg-teal-50/90 text-teal-900 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-300'
            }`}
          >
            {testResult.message}
          </div>
        )}
      </form>

      {/* 3. Integration, Database & Analyzer Status */}
      <section className="surface-panel rounded-xl divide-y divide-stone-200/70 dark:divide-[#3E3E42] overflow-hidden">
        <div className="px-6 py-4 flex items-start gap-3">
          <Database className="h-4 w-4 text-sky-600 dark:text-[#3794FF] mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Integration, Database &amp; Analyzer Status
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              All API keys live exclusively in server-side environment secrets and are never exposed to the browser.
            </p>
          </div>
        </div>

        <div className="px-6 py-4 flex items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">Groq Inference API</div>
            <div className="text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Requires server secret <span className="font-mono">GROQ_API_KEY</span>
            </div>
          </div>
          {status?.groq.configured ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Configured (Key Redacted)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <span>Configuration Required</span>
            </span>
          )}
        </div>

        <div className="px-6 py-4 flex items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Hindsight Persistent Memory (@vectorize-io/hindsight-client)
            </div>
            <div className="text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Requires <span className="font-mono">HINDSIGHT_BASE_URL</span>
              {status?.hindsight.baseUrlDisplay ? ` (${status.hindsight.baseUrlDisplay})` : ''} and{' '}
              <span className="font-mono">HINDSIGHT_API_KEY</span>
            </div>
          </div>
          {status?.hindsight.configured ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Configured (Key Redacted)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <span>Configuration Required</span>
            </span>
          )}
        </div>

        <div className="px-6 py-4 flex items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Application Persistence Database
            </div>
            <div className="text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Active engine:{' '}
              <span className="font-mono">
                {status?.database.engine === 'postgresql'
                  ? 'PostgreSQL (DATABASE_URL)'
                  : 'SQLite (.data/codemind.sqlite)'}
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>Operational</span>
          </span>
        </div>

        <div className="px-6 py-4 flex items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Deterministic Static Analysis
            </div>
            <div className="text-slate-500 dark:text-[#9D9D9D] mt-0.5">
              Python 3.11 AST structural &amp; security parser active. Ruff / Bandit binaries are not installed in this container.
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>Python 3.11 AST Ready</span>
          </span>
        </div>
      </section>

      {/* 4. Application Info & Server Secrets Setup */}
      <section className="surface-panel rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Shield className="h-4 w-4 text-teal-600 dark:text-[#3794FF]" aria-hidden="true" />
            <span>Server Secrets &amp; Application Information</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-[#9D9D9D] font-mono">
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            <span>CodeMind AI · Python AST + Groq + Hindsight</span>
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-[#9D9D9D] leading-relaxed">
          Configure these environment variables in your server secrets panel or deployment runtime, then restart the server:
        </p>

        <pre className="p-4 rounded-lg bg-[#FCFBF9] dark:bg-[#1E1E1E] border border-stone-200 dark:border-[#3E3E42] text-slate-800 dark:text-[#D4D4D4] text-xs font-mono overflow-x-auto leading-relaxed">
{`GROQ_API_KEY=gsk_...
GROQ_MODEL=openai/gpt-oss-120b
HINDSIGHT_BASE_URL=https://api.hindsight.ai
HINDSIGHT_API_KEY=...
HINDSIGHT_BANK_ID=codemind-team-standards
DATABASE_URL=postgresql://...   # Optional; defaults to local SQLite`}
        </pre>
      </section>
    </div>
  );
}
