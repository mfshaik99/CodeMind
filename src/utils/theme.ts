export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'codemind-theme';

export function getStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function persistTheme(theme: ThemeMode): void {
  applyThemeToDocument(theme);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export type PythonTokenType =
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'function'
  | 'variable'
  | 'plain';

export interface PythonToken {
  type: PythonTokenType;
  value: string;
}

const PYTHON_KEYWORDS = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
]);

/**
 * Lightweight, deterministic Python line tokenizer for VS Code-accurate
 * syntax highlighting in read-only Suggested Fix code blocks.
 */
export function tokenizePythonLine(line: string): PythonToken[] {
  const tokens: PythonToken[] = [];
  let i = 0;
  let prevKeyword = '';

  while (i < line.length) {
    const ch = line[i];

    // Comments
    if (ch === '#') {
      tokens.push({ type: 'comment', value: line.slice(i) });
      break;
    }

    // Strings (including f/r/b prefix)
    if (
      ch === '"' ||
      ch === "'" ||
      ((ch === 'f' || ch === 'r' || ch === 'b') &&
        (line[i + 1] === '"' || line[i + 1] === "'"))
    ) {
      let start = i;
      if (ch !== '"' && ch !== "'") {
        i += 1;
      }
      const quote = line[i];
      i += 1;
      while (i < line.length) {
        if (line[i] === '\\' && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (line[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ type: 'string', value: line.slice(start, i) });
      prevKeyword = '';
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < line.length && /[0-9._xXbBoOa-fA-F]/.test(line[i])) {
        i += 1;
      }
      tokens.push({ type: 'number', value: line.slice(start, i) });
      prevKeyword = '';
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < line.length && /[A-Za-z0-9_]/.test(line[i])) {
        i += 1;
      }
      const word = line.slice(start, i);
      if (PYTHON_KEYWORDS.has(word)) {
        tokens.push({ type: 'keyword', value: word });
        prevKeyword = word;
      } else if (prevKeyword === 'def' || prevKeyword === 'class' || line[i] === '(') {
        tokens.push({ type: 'function', value: word });
        prevKeyword = '';
      } else {
        tokens.push({ type: 'variable', value: word });
        prevKeyword = '';
      }
      continue;
    }

    // Whitespace & punctuation
    const start = i;
    while (
      i < line.length &&
      !/[#"'0-9A-Za-z_]/.test(line[i])
    ) {
      i += 1;
    }
    tokens.push({ type: 'plain', value: line.slice(start, i) });
  }

  return tokens;
}
