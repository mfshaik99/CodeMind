export interface DiffRow {
  type: 'equal' | 'add' | 'remove' | 'modify';
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  leftText: string;
  rightText: string;
}

export interface DiffSummary {
  rows: DiffRow[];
  addedLines: number;
  removedLines: number;
  modifiedLines: number;
  hasChanges: boolean;
}

/**
 * Computes a deterministic line-by-line diff suitable for side-by-side
 * code comparison using longest common subsequence (LCS).
 */
export function computeLineDiff(originalCode: string, modifiedCode: string): DiffSummary {
  const left = originalCode.replace(/\r\n/g, '\n').split('\n');
  const right = modifiedCode.replace(/\r\n/g, '\n').split('\n');

  const n = left.length;
  const m = right.length;

  // Guard against huge files with linear fallback if needed
  if (n * m > 250_000) {
    const rows: DiffRow[] = [];
    const maxLen = Math.max(n, m);
    let addedLines = 0;
    let removedLines = 0;
    let modifiedLines = 0;

    for (let i = 0; i < maxLen; i++) {
      const l = i < n ? left[i] : null;
      const r = i < m ? right[i] : null;
      if (l !== null && r !== null) {
        if (l === r) {
          rows.push({
            type: 'equal',
            leftLineNumber: i + 1,
            rightLineNumber: i + 1,
            leftText: l,
            rightText: r,
          });
        } else {
          modifiedLines += 1;
          rows.push({
            type: 'modify',
            leftLineNumber: i + 1,
            rightLineNumber: i + 1,
            leftText: l,
            rightText: r,
          });
        }
      } else if (l !== null) {
        removedLines += 1;
        rows.push({
          type: 'remove',
          leftLineNumber: i + 1,
          rightLineNumber: null,
          leftText: l,
          rightText: '',
        });
      } else if (r !== null) {
        addedLines += 1;
        rows.push({
          type: 'add',
          leftLineNumber: null,
          rightLineNumber: i + 1,
          leftText: '',
          rightText: r,
        });
      }
    }
    return {
      rows,
      addedLines,
      removedLines,
      modifiedLines,
      hasChanges: addedLines > 0 || removedLines > 0 || modifiedLines > 0,
    };
  }

  // Standard DP LCS matrix
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (left[i] === right[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  type Op =
    | { kind: 'equal'; li: number; ri: number; text: string }
    | { kind: 'remove'; li: number; text: string }
    | { kind: 'add'; ri: number; text: string };

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      ops.push({ kind: 'equal', li: i + 1, ri: j + 1, text: left[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'remove', li: i + 1, text: left[i] });
      i += 1;
    } else {
      ops.push({ kind: 'add', ri: j + 1, text: right[j] });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ kind: 'remove', li: i + 1, text: left[i] });
    i += 1;
  }
  while (j < m) {
    ops.push({ kind: 'add', ri: j + 1, text: right[j] });
    j += 1;
  }

  // Pair adjacent remove/add blocks into clean side-by-side rows
  const rows: DiffRow[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let modifiedLines = 0;

  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.kind === 'equal') {
      rows.push({
        type: 'equal',
        leftLineNumber: op.li,
        rightLineNumber: op.ri,
        leftText: op.text,
        rightText: op.text,
      });
      idx += 1;
      continue;
    }

    const removes: Array<{ li: number; text: string }> = [];
    const adds: Array<{ ri: number; text: string }> = [];
    while (idx < ops.length && ops[idx].kind !== 'equal') {
      const cur = ops[idx];
      if (cur.kind === 'remove') removes.push({ li: cur.li, text: cur.text });
      else if (cur.kind === 'add') adds.push({ ri: cur.ri, text: cur.text });
      idx += 1;
    }

    const paired = Math.min(removes.length, adds.length);
    for (let k = 0; k < paired; k++) {
      modifiedLines += 1;
      rows.push({
        type: 'modify',
        leftLineNumber: removes[k].li,
        rightLineNumber: adds[k].ri,
        leftText: removes[k].text,
        rightText: adds[k].text,
      });
    }
    for (let k = paired; k < removes.length; k++) {
      removedLines += 1;
      rows.push({
        type: 'remove',
        leftLineNumber: removes[k].li,
        rightLineNumber: null,
        leftText: removes[k].text,
        rightText: '',
      });
    }
    for (let k = paired; k < adds.length; k++) {
      addedLines += 1;
      rows.push({
        type: 'add',
        leftLineNumber: null,
        rightLineNumber: adds[k].ri,
        leftText: '',
        rightText: adds[k].text,
      });
    }
  }

  return {
    rows,
    addedLines,
    removedLines,
    modifiedLines,
    hasChanges: addedLines > 0 || removedLines > 0 || modifiedLines > 0,
  };
}
