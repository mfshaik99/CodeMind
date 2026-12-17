import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { tokenizePythonLine, type PythonTokenType } from '../utils/theme';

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

interface CodeBlockProps {
  code: string;
  label?: string;
}

export function CodeBlock({ code, label }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const lines = code.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="rounded-lg border border-stone-200/90 dark:border-[#3E3E42] bg-[#FCFBF9] dark:bg-[#1E1E1E] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-stone-200/80 dark:border-[#3E3E42] bg-[#F5F3EE] dark:bg-[#252526]">
        <span className="text-[11px] font-medium text-slate-600 dark:text-[#9D9D9D] font-mono">
          {label || 'Python'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy suggested code"
          className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-[#D4D4D4] hover:text-slate-900 dark:hover:text-white rounded hover:bg-white/70 dark:hover:bg-[#3C3C3C] transition-colors"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-teal-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3 text-xs font-mono leading-relaxed">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, lineIdx) => {
              const tokens = tokenizePythonLine(line);
              return (
                <tr key={lineIdx}>
                  <td
                    className="select-none pr-3 text-right text-[11px] text-slate-400 dark:text-[#6A6A6A] tabular-nums w-8 align-top"
                    aria-hidden="true"
                  >
                    {lineIdx + 1}
                  </td>
                  <td className="whitespace-pre text-slate-800 dark:text-[#D4D4D4]">
                    {tokens.length === 0 ? (
                      '\u00A0'
                    ) : (
                      tokens.map((tok, tokIdx) => (
                        <span key={tokIdx} className={tokenClass(tok.type)}>
                          {tok.value}
                        </span>
                      ))
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
