export type DiffRowType = 'same' | 'add' | 'del';

export interface DiffRow {
  /** Old (left) line, null when the line only exists on the right. */
  left: string | null;
  /** New (right) line, null when the line only exists on the left. */
  right: string | null;
  type: DiffRowType;
}

/** Above this line count we skip the O(n·m) LCS and align by index instead. */
const LCS_LINE_CAP = 1500;

/**
 * Line diff from `before` (left) to `after` (right). Uses LCS for an accurate alignment on reasonably sized
 * texts, falling back to index alignment for very large inputs.
 */
export function computeLineDiff(before: string, after: string): DiffRow[] {
  const a = before.split('\n');
  const b = after.split('\n');

  if (a.length > LCS_LINE_CAP || b.length > LCS_LINE_CAP) {
    return alignByIndex(a, b);
  }
  return alignByLcs(a, b);
}

function alignByIndex(a: string[], b: string[]): DiffRow[] {
  const rows: DiffRow[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    const left = i < a.length ? a[i]! : null;
    const right = i < b.length ? b[i]! : null;
    rows.push({ left, right, type: left === right ? 'same' : left === null ? 'add' : right === null ? 'del' : 'del' });
  }
  return rows;
}

function alignByLcs(a: string[], b: string[]): DiffRow[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i:] and b[j:]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ left: a[i]!, right: b[j]!, type: 'same' });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      rows.push({ left: a[i]!, right: null, type: 'del' });
      i++;
    } else {
      rows.push({ left: null, right: b[j]!, type: 'add' });
      j++;
    }
  }
  while (i < n) rows.push({ left: a[i++]!, right: null, type: 'del' });
  while (j < m) rows.push({ left: null, right: b[j++]!, type: 'add' });
  return rows;
}

/** One line of a unified diff: a changed line, a kept context line, or a fold of hidden unchanged lines. */
export type UnifiedLine =
  | { kind: 'add' | 'del' | 'same'; text: string }
  | { kind: 'fold'; hidden: number };

/**
 * Unified view of a line diff: removed then added lines, with at most `context` unchanged lines kept on each
 * side of a change; longer unchanged runs fold into one marker (RG-15). A diff with no change is all folded.
 */
export function unifiedLines(rows: DiffRow[], context = 3): UnifiedLine[] {
  const flat: { kind: 'add' | 'del' | 'same'; text: string }[] = [];
  for (const r of rows) {
    if (r.type === 'same') flat.push({ kind: 'same', text: r.left ?? '' });
    else {
      if (r.left !== null) flat.push({ kind: 'del', text: r.left });
      if (r.right !== null) flat.push({ kind: 'add', text: r.right });
    }
  }
  const keep = flat.map(() => false);
  flat.forEach((l, i) => {
    if (l.kind === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(flat.length - 1, i + context); k++) keep[k] = true;
  });
  const out: UnifiedLine[] = [];
  let hidden = 0;
  flat.forEach((l, i) => {
    if (keep[i]) {
      if (hidden) out.push({ kind: 'fold', hidden });
      hidden = 0;
      out.push(l);
    } else hidden++;
  });
  if (hidden) out.push({ kind: 'fold', hidden });
  return out;
}

/** `+a −r` counts of a line diff. */
export function diffStats(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const r of rows) {
    if (r.type === 'same') continue;
    if (r.left !== null) removed++;
    if (r.right !== null) added++;
  }
  return { added, removed };
}

/** Plain-text unified diff (`+`/`-`/` ` prefixes, `⋯ n unchanged lines` folds), title change first (T2). */
export function formatUnifiedDiff(
  before: { title: string; content: string },
  after: { title: string; content: string },
  context = 3,
): string {
  const lines: string[] = [];
  if (before.title !== after.title) lines.push(`Title: ${before.title} → ${after.title}`);
  for (const l of unifiedLines(computeLineDiff(before.content, after.content), context)) {
    if (l.kind === 'fold') lines.push(`⋯ ${l.hidden} unchanged line${l.hidden > 1 ? 's' : ''}`);
    else lines.push(`${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '} ${l.text}`);
  }
  return lines.join('\n');
}
