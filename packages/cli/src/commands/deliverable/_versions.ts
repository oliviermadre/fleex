import chalk from 'chalk';
import { computeLineDiff, unifiedLines } from '@fleex/shared';

/** What an exact-text replacement found in the current content. */
export type ReplaceResult =
  | { kind: 'not-found' }
  | { kind: 'ambiguous'; count: number }
  | { kind: 'ok'; content: string; count: number };

/**
 * Exact, case-sensitive replacement of `oldText` by `newText` in `content`.
 *
 * Refuses rather than guesses: no match is an error, and several matches are an
 * error unless `all` — replacing the first of several would silently edit a place
 * the caller may not have meant.
 */
export function replaceExact(content: string, oldText: string, newText: string, all: boolean): ReplaceResult {
  if (oldText === '') return { kind: 'not-found' };
  const count = content.split(oldText).length - 1;
  if (count === 0) return { kind: 'not-found' };
  if (count > 1 && !all) return { kind: 'ambiguous', count };
  return { kind: 'ok', content: content.split(oldText).join(newText), count };
}

/** First 8 characters of a deliverable id, as shown in the CLI messages. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

/**
 * Coloured unified diff, title change first (T2). Same shape as
 * `formatUnifiedDiff` from @fleex/shared, with colours.
 */
export function renderColouredDiff(
  before: { title: string; content: string },
  after: { title: string; content: string },
  context = 3,
): string {
  const lines: string[] = [];
  if (before.title !== after.title) lines.push(chalk.bold(`Title: ${before.title} → ${after.title}`));
  for (const l of unifiedLines(computeLineDiff(before.content, after.content), context)) {
    if (l.kind === 'fold') lines.push(chalk.dim(`⋯ ${l.hidden} unchanged line${l.hidden > 1 ? 's' : ''}`));
    else if (l.kind === 'add') lines.push(chalk.green(`+ ${l.text}`));
    else if (l.kind === 'del') lines.push(chalk.red(`- ${l.text}`));
    else lines.push(`  ${l.text}`);
  }
  return lines.join('\n');
}

/** Parse a positive integer version number, or return null. */
export function parseVersion(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const s = String(raw).trim().replace(/^v/i, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}
