import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { openSearchPanel } from '@codemirror/search';
import {
  AlertCircle,
  Eraser,
  FileCode2,
  FileUp,
  Loader2,
  Play,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { submitReview } from '../api';
import { DEMO_SNIPPETS, type ReviewRecord } from '../types';
import { DARK_EDITOR_EXTENSIONS, LIGHT_EDITOR_EXTENSIONS } from '../utils/editorThemes';
import type { ThemeMode } from '../utils/theme';

interface NewReviewViewProps {
  theme: ThemeMode;
  onReviewCompleted: (review: ReviewRecord) => void;
  hindsightConfigured: boolean;
  groqConfigured: boolean;
  activeModel: string;
}

export function NewReviewView({
  theme,
  onReviewCompleted,
  hindsightConfigured,
  groqConfigured,
  activeModel,
}: NewReviewViewProps) {
  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [fileName, setFileName] = useState('auth_repository.py');
  const [language, setLanguage] = useState<'python'>('python');
  const [contextDescription, setContextDescription] = useState(DEMO_SNIPPETS[0].context);
  const [sourceCode, setSourceCode] = useState(DEMO_SNIPPETS[0].code);
  const [submitting, setSubmitting] = useState(false);
  const [reviewStage, setReviewStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setError(null);

    try {
      if (!file.name.toLowerCase().endsWith('.py')) {
        setError('Only Python (.py) source files are currently supported.');
        return;
      }
      if (file.size > 200_000) {
        setError('Uploaded file exceeds the 200 KB size limit.');
        return;
      }

      const text = await file.text();
      setFileName(file.name);
      setSourceCode(text);
    } catch {
      setError('Failed to read the uploaded file.');
    } finally {
      inputEl.value = '';
    }
  };

  const loadDemo = (snippetId: string) => {
    const match = DEMO_SNIPPETS.find((s) => s.id === snippetId);
    if (!match) return;
    setError(null);
    setFileName(match.fileName);
    setContextDescription(match.context);
    setSourceCode(match.code);
  };

  const handleClearCode = () => {
    setError(null);
    setSourceCode('');
    setContextDescription('');
  };

  const handleOpenSearch = () => {
    const view = editorRef.current?.view;
    if (view) {
      openSearchPanel(view);
      view.focus();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    if (!sourceCode.trim()) {
      setError('Please enter or upload Python source code before running a review.');
      return;
    }
    if (new Blob([sourceCode]).size > 200_000) {
      setError('Submitted source code exceeds the 200 KB size limit.');
      return;
    }

    setSubmitting(true);
    setReviewStage('Parsing Python 3.11 AST & recalling Hindsight team memories...');
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
    }
    stageTimerRef.current = window.setTimeout(() => {
      setReviewStage('Synthesizing findings & checking team standards...');
    }, 900);

    try {
      const review = await submitReview({
        fileName: fileName.trim() || 'submitted_module.py',
        language,
        contextDescription: contextDescription.trim(),
        sourceCode,
      });
      onReviewCompleted(review);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code review failed.');
    } finally {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
        stageTimerRef.current = null;
      }
      setSubmitting(false);
      setReviewStage('');
    }
  };

  const lineCount = sourceCode ? sourceCode.split('\n').length : 0;
  const charCount = sourceCode.length;

  return (
    <form onSubmit={handleSubmit} className="space-y-5 animate-page-enter">
      {/* Top Pipeline & Sample Presets Header */}
      <div className="surface-panel rounded-xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <FileCode2 className="h-4 w-4 text-teal-600 dark:text-[#569CD6] shrink-0" aria-hidden="true" />
            <span>Python Analysis Workspace</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-[#9D9D9D]">
            Python 3.11 AST
            <span aria-hidden="true"> · </span>
            Hindsight Recall ({hindsightConfigured ? 'Active' : 'Setup Required'})
            <span aria-hidden="true"> · </span>
            Groq ({groqConfigured ? activeModel : 'Setup Required'})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {DEMO_SNIPPETS.map((snippet) => (
            <button
              key={snippet.id}
              type="button"
              onClick={() => loadDemo(snippet.id)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap"
            >
              {snippet.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="surface-panel rounded-xl border-red-200 dark:border-red-900/70 bg-red-50/90 dark:bg-red-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Review Configuration Row */}
      <div className="surface-panel rounded-xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-3">
          <label
            htmlFor="review-language"
            className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1.5"
          >
            Language
          </label>
          <select
            id="review-language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as 'python')}
            className="w-full h-9 px-3 text-xs sm:text-sm rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
          >
            <option value="python">Python 3.11</option>
          </select>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="review-filename"
            className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1.5"
          >
            File Name
          </label>
          <input
            id="review-filename"
            type="text"
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
            placeholder="module_name.py"
            className="w-full h-9 px-3 text-xs sm:text-sm font-mono rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
          />
        </div>

        <div className="md:col-span-6">
          <label
            htmlFor="review-context"
            className="block text-xs font-medium text-slate-700 dark:text-[#9D9D9D] mb-1.5"
          >
            Review Context or Pull Request Notes
          </label>
          <input
            id="review-context"
            type="text"
            value={contextDescription}
            onChange={(e) => setContextDescription(e.target.value)}
            placeholder="e.g., User authentication repository handling PostgreSQL queries"
            className="w-full h-9 px-3 text-xs sm:text-sm rounded-lg border border-stone-200 dark:border-[#3E3E42] bg-white/90 dark:bg-[#3C3C3C] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500 dark:focus:ring-[#007ACC]"
          />
        </div>
      </div>

      {/* Main Editor Surface */}
      <div className="surface-panel rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-stone-200/80 dark:border-[#3E3E42] bg-[#F5F3EE]/80 dark:bg-[#252526]">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-[#9D9D9D] tabular-nums">
            <span className="font-mono font-medium text-slate-900 dark:text-white">
              {fileName || 'submitted_module.py'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{lineCount} lines</span>
            <span aria-hidden="true">·</span>
            <span>{charCount} chars</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenSearch}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Find in Editor</span>
            </button>

            <button
              type="button"
              onClick={handleClearCode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors whitespace-nowrap"
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Code</span>
            </button>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] cursor-pointer transition-colors whitespace-nowrap">
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload .py</span>
              <input
                type="file"
                accept=".py,text/x-python"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div
          className="min-h-[380px] bg-[#FCFBF9] dark:bg-[#1E1E1E]"
          data-testid="python-code-editor"
        >
          <CodeMirror
            ref={editorRef}
            value={sourceCode}
            height="420px"
            theme="none"
            extensions={[
              python(),
              ...(theme === 'dark' ? DARK_EDITOR_EXTENSIONS : LIGHT_EDITOR_EXTENSIONS),
            ]}
            onChange={(val) => setSourceCode(val)}
            basicSetup={{
              lineNumbers: true,
              highlightActiveLineGutter: true,
              foldGutter: true,
              autocompletion: false,
            }}
          />
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#9D9D9D]">
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>
            {submitting && reviewStage
              ? reviewStage
              : 'Submitted code is parsed non-destructively via Python AST and never executed.'}
          </span>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg text-white bg-teal-600 hover:bg-teal-700 dark:bg-[#0E639C] dark:hover:bg-[#1177BB] disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Running Code Review...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Run Code Review</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
