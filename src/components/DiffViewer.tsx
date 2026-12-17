import { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import {
  Check,
  CheckCircle2,
  Copy,
  Maximize2,
  Minimize2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { computeLineDiff, type DiffRow } from '../../server/utils/diff';
import type { AutoFixValidation } from '../types';
import { DARK_EDITOR_EXTENSIONS, LIGHT_EDITOR_EXTENSIONS } from '../utils/editorThemes';
import { tokenizePythonLine, type PythonTokenType, type ThemeMode } from '../utils/theme';

function tokenClass(type: PythonTokenType): string {
  switch (type) {
    case 'keyword':
      return 'text-teal-700 dark:text-[#569CD6] font-medium dark:font-normal';
    case 'string':
      return 'text-amber-700 dark:text-[#CE9178]';
    case 'comment':
      return 'text-slate-500 dark:text-[#6A9955] italic';
    case 'number':
      return 'text-sky-700 dark:text-[#B5CEA8]';
    case 'function':
      return 'text-sky-800 dark:text-[#DCDCAA]';
    case 'variable':
      return 'text-slate-800 dark:text-[#9CDCFE]';
    default:
      return 'text-slate-600 dark:text-[#D4D4D4]';
  }
}

function HighlightedLine({ text }: { text: string }) {
  if (!text) return <span>{'\u00A0'}</span>;
  const tokens = tokenizePythonLine(text);
  return (
    <>
      {tokens.map((tok, idx) => (
        <span key={idx} className={tokenClass(tok.type)}>
          {tok.value}
        </span>
      ))}
    </>
  );
}

function leftRowBg(type: DiffRow['type']): string {
  if (type === 'remove') return 'bg-red-50/90 dark:bg-red-950/35';
  if (type === 'modify') return 'bg-amber-50/80 dark:bg-amber-950/25';
  return '';
}

function rightRowBg(type: DiffRow['type']): string {
  if (type === 'add') return 'bg-emerald-50/90 dark:bg-emerald-950/35';
  if (type === 'modify') return 'bg-emerald-50/65 dark:bg-emerald-950/25';
  return '';
}

interface DiffViewerProps {
  originalCode: string;
  correctedCode: string;
  fileName: string;
  theme: ThemeMode;
  editable?: boolean;
  onChangeCorrectedCode?: (nextCode: string) => void;
  validation?: AutoFixValidation;
}

export function DiffViewer({
  originalCode,
  correctedCode,
  fileName,
  theme,
  editable = false,
  onChangeCorrectedCode,
  validation,
}: DiffViewerProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const diff = useMemo(
    () => computeLineDiff(originalCode, correctedCode),
    [originalCode, correctedCode],
  );

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(correctedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const renderViewer = (isModal: boolean) => (
    <div
      className={`rounded-lg border border-stone-200/90 dark:border-[#3E3E42] bg-[#FCFBF9] dark:bg-[#1E1E1E] overflow-hidden flex flex-col ${
        isModal ? 'w-full max-w-6xl max-h-[88vh]' : ''
      }`}
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-stone-200/80 dark:border-[#3E3E42] bg-[#F5F3EE] dark:bg-[#252526]">
        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
          <span className="font-mono font-semibold text-slate-800 dark:text-white">
            {fileName}
          </span>
          <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            +{diff.addedLines} added
          </span>
          <span className="font-mono tabular-nums text-red-700 dark:text-red-400">
            -{diff.removedLines} removed
          </span>
          <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
            ~{diff.modifiedLines} modified
          </span>

          {validation && (
            <>
              <span className="text-slate-300 dark:text-[#6A6A6A]" aria-hidden="true">·</span>
              {validation.validSyntax ? (
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    AST Valid ({validation.staticIssuesBefore} → {validation.staticIssuesAfter} static)
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>AST Syntax Warning</span>
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Copied Fix</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy Corrected Code</span>
              </>
            )}
          </button>

          {isModal ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Close expanded diff"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Close</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Expand diff view"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-stone-200 dark:border-[#3E3E42] bg-white/80 dark:bg-[#3C3C3C] text-slate-700 dark:text-[#D4D4D4] hover:bg-white dark:hover:bg-[#46464A] transition-colors"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>Expand</span>
            </button>
          )}
        </div>
      </div>

      {/* Editor Mode OR Side-by-Side Diff Mode */}
      {editable ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-stone-200/80 dark:divide-[#3E3E42]">
          <div className="flex flex-col min-w-0">
            <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 dark:text-[#9D9D9D] bg-[#F8F7F3] dark:bg-[#252526] border-b border-stone-200/70 dark:border-[#3E3E42]">
              Original Source (Read-Only)
            </div>
            <div className="overflow-auto max-h-[380px] p-2.5 text-xs font-mono leading-relaxed bg-[#FCFBF9] dark:bg-[#1E1E1E]">
              <table className="w-full border-collapse">
                <tbody>
                  {originalCode.split('\n').map((line, idx) => (
                    <tr key={idx}>
                      <td className="select-none pr-2.5 text-right text-[11px] text-slate-400 dark:text-[#6A6A6A] tabular-nums w-8 align-top">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre text-slate-800 dark:text-[#D4D4D4]">
                        <HighlightedLine text={line} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col min-w-0" data-testid="autofix-code-editor">
            <div className="px-3 py-1.5 text-[11px] font-medium text-teal-700 dark:text-[#4EC9B0] bg-[#F8F7F3] dark:bg-[#252526] border-b border-stone-200/70 dark:border-[#3E3E42]">
              Editable Suggested Fix (Synchronized Editor)
            </div>
            <div className="bg-[#FCFBF9] dark:bg-[#1E1E1E]">
              <CodeMirror
                value={correctedCode}
                height="380px"
                theme="none"
                extensions={[
                  python(),
                  ...(theme === 'dark' ? DARK_EDITOR_EXTENSIONS : LIGHT_EDITOR_EXTENSIONS),
                ]}
                onChange={(val) => onChangeCorrectedCode?.(val)}
                basicSetup={{
                  lineNumbers: true,
                  highlightActiveLineGutter: true,
                  foldGutter: false,
                  autocompletion: false,
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`overflow-y-auto text-xs font-mono leading-relaxed ${
            isModal ? 'flex-1' : 'max-h-[420px]'
          }`}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-stone-200/80 dark:divide-[#3E3E42]">
            {/* Left Column Header + Lines */}
            <div className="min-w-0 flex flex-col overflow-hidden">
              <div className="sticky top-0 z-10 px-3 py-1.5 text-[11px] font-medium text-slate-600 dark:text-[#9D9D9D] bg-[#F8F7F3] dark:bg-[#252526] border-b border-stone-200/70 dark:border-[#3E3E42]">
                Before (Original Code)
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full w-max border-collapse">
                  <tbody>
                    {diff.rows.map((row, idx) => (
                      <tr key={`l-${idx}`} className={leftRowBg(row.type)}>
                        <td className="select-none px-2 text-right text-[11px] text-slate-400 dark:text-[#6A6A6A] tabular-nums w-9 align-top border-r border-stone-200/50 dark:border-[#2D2D30]">
                          {row.leftLineNumber ?? ''}
                        </td>
                        <td className="select-none px-1.5 w-5 text-center text-[11px] align-top">
                          {row.type === 'remove' ? (
                            <span className="text-red-600 dark:text-red-400 font-bold">-</span>
                          ) : row.type === 'modify' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">~</span>
                          ) : (
                            ''
                          )}
                        </td>
                        <td className="pr-4 whitespace-pre text-slate-800 dark:text-[#D4D4D4]">
                          {row.leftLineNumber !== null ? (
                            <HighlightedLine text={row.leftText} />
                          ) : (
                            <span className="text-slate-300 dark:text-[#3E3E42]">{'\u00A0'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right Column Header + Lines */}
            <div className="min-w-0 flex flex-col overflow-hidden">
              <div className="sticky top-0 z-10 px-3 py-1.5 text-[11px] font-medium text-teal-700 dark:text-[#4EC9B0] bg-[#F8F7F3] dark:bg-[#252526] border-b border-stone-200/70 dark:border-[#3E3E42]">
                After (AI-Proposed Fix)
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full w-max border-collapse">
                  <tbody>
                    {diff.rows.map((row, idx) => (
                      <tr key={`r-${idx}`} className={rightRowBg(row.type)}>
                        <td className="select-none px-2 text-right text-[11px] text-slate-400 dark:text-[#6A6A6A] tabular-nums w-9 align-top border-r border-stone-200/50 dark:border-[#2D2D30]">
                          {row.rightLineNumber ?? ''}
                        </td>
                        <td className="select-none px-1.5 w-5 text-center text-[11px] align-top">
                          {row.type === 'add' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">+</span>
                          ) : row.type === 'modify' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">~</span>
                          ) : (
                            ''
                          )}
                        </td>
                        <td className="pr-4 whitespace-pre text-slate-800 dark:text-[#D4D4D4]">
                          {row.rightLineNumber !== null ? (
                            <HighlightedLine text={row.rightText} />
                          ) : (
                            <span className="text-slate-300 dark:text-[#3E3E42]">{'\u00A0'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {renderViewer(false)}
      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Expanded diff for ${fileName}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 dark:bg-black/70"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExpanded(false);
          }}
        >
          {renderViewer(true)}
        </div>
      )}
    </>
  );
}
