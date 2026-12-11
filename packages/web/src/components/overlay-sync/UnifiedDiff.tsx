/**
 * A unified line diff between two versions of a text (#992, U5): removed lines in red, added in green, unchanged
 * runs longer than `context` lines on each side of a change folded into one `⋯` line (RG-15), and a
 * `Title: old → new` line first when the title changed (T2). Built on the same `computeLineDiff` as the overlay
 * sync preview.
 */
import { useMemo } from 'react';
import { unifiedLines, diffStats, type UnifiedLine } from '@fleex/shared';
import { computeLineDiff } from './lineDiff';
import { cn } from '../../lib/cn';
import { tintClasses } from '../../lib/tints';

export interface DiffSide {
  title: string;
  content: string;
}

/** `+a −r` of a before → after pair, the title line counted as one changed line. */
export function unifiedDiffStats(before: DiffSide, after: DiffSide): { added: number; removed: number } {
  const s = diffStats(computeLineDiff(before.content, after.content));
  return before.title !== after.title ? { added: s.added + 1, removed: s.removed + 1 } : s;
}

const RED = tintClasses('red');
const GREEN = tintClasses('green');

function Line({ line }: { line: UnifiedLine }) {
  if (line.kind === 'fold') {
    return (
      <div data-diff="fold" className="px-2 text-[var(--theme-text-faint)]">
        ⋯ {line.hidden} unchanged line{line.hidden > 1 ? 's' : ''}
      </div>
    );
  }
  const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' ';
  return (
    <div
      data-diff={line.kind}
      className={cn(
        'whitespace-pre-wrap break-words px-2',
        line.kind === 'add' && cn(GREEN.bg, GREEN.text),
        line.kind === 'del' && cn(RED.bg, RED.text),
        line.kind === 'same' && 'text-[var(--theme-text-secondary)]',
      )}
    >
      <span aria-hidden className="mr-2 select-none opacity-70">{sign}</span>
      {line.text || ' '}
    </div>
  );
}

export function UnifiedDiff({ before, after, context = 3, className }: { before: DiffSide; after: DiffSide; context?: number; className?: string }) {
  const lines = useMemo(
    () => unifiedLines(computeLineDiff(before.content, after.content), context),
    [before.content, after.content, context],
  );
  return (
    <div
      data-unified-diff
      className={cn(
        'overflow-auto rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] py-1 font-mono text-[11px] leading-[1.6]',
        className,
      )}
    >
      {before.title !== after.title && (
        <div data-diff="title" className="border-b border-[var(--theme-border)] px-2 pb-1 text-[var(--theme-text-secondary)]">
          Title: <span className={RED.text}>{before.title}</span> → <span className={GREEN.text}>{after.title}</span>
        </div>
      )}
      {lines.map((l, i) => <Line key={i} line={l} />)}
    </div>
  );
}
