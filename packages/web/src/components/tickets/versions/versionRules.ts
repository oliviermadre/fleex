/**
 * The rules of the deliverable editor and comparator (#992), kept pure so they are tested without a DOM.
 */
import type { DeliverableStatus, DeliverableVersionList, DiffRow } from '@fleex/shared';

/** The version an edit starts from: what the draft is compared to, and the `baseVersion` sent on save. */
export interface VersionBase {
  version: number;
  title: string;
  content: string;
  status: DeliverableStatus;
}

export interface DraftCheck {
  /** Something differs from the base (the title as the server stores it, trimmed; or the content). */
  dirty: boolean;
  /** RG-7: an empty title blocks Save and flags the field. */
  titleError: string | null;
  canSave: boolean;
}

/**
 * RG-5, RG-7, RG-8: Save is enabled only when the title or the content changed, the title is not empty and the
 * content is not whitespace only. The title is compared trimmed because that is what the server stores: a
 * trailing space alone would come back as "unchanged".
 */
export function checkDraft(base: Pick<VersionBase, 'title' | 'content'>, title: string, content: string): DraftCheck {
  const dirty = title !== base.title || content !== base.content;
  const changed = title.trim() !== base.title || content !== base.content;
  const titleError = title.trim() ? null : 'Title is required';
  return { dirty, titleError, canSave: changed && !titleError && content.trim().length > 0 };
}

/** `v3 · Correction intro`, or `v3` when the version has no name (U2). */
export function versionLabel(version: number, name: string | null | undefined): string {
  return name ? `v${version} · ${name}` : `v${version}`;
}

/**
 * Why "Versions (n)" is greyed, or null when there is something to compare. A deliverable migrated with its
 * counter at 4 keeps only v4: say the earlier ones were not kept rather than "No other version".
 */
export function versionsDisabledReason(list: Pick<DeliverableVersionList, 'versions' | 'historyStartsAt'>): string | null {
  if (list.versions.length > 1) return null;
  const start = list.historyStartsAt;
  if (start <= 1) return 'No other version';
  const lost = start === 2 ? 'v1 was' : `v1–v${start - 1} were`;
  return `v${start} is the oldest version kept. ${lost} not kept.`;
}

/** `Mark as final` help (U7), worded from the base version's status. */
export function markAsFinalHelp(baseVersion: number, baseStatus: DeliverableStatus): string {
  return baseStatus === 'final'
    ? `v${baseVersion} is final. Uncheck to save this version as a draft.`
    : `v${baseVersion} is draft. Unchecked keeps this version a draft.`;
}

/**
 * The lines to tint in a Source / Source comparison (U14), as 0-based line indexes of each side: exactly the lines
 * `computeLineDiff` marks as removed (left) or added (right). A changed pair that the index fallback aligns on one
 * row counts on both sides.
 */
export function highlightedLines(rows: readonly DiffRow[]): { left: Set<number>; right: Set<number> } {
  const left = new Set<number>();
  const right = new Set<number>();
  let l = 0;
  let r = 0;
  for (const row of rows) {
    if (row.left !== null) {
      if (row.type !== 'same') left.add(l);
      l++;
    }
    if (row.right !== null) {
      if (row.type !== 'same') right.add(r);
      r++;
    }
  }
  return { left, right };
}

/** `10 Dec`, the date of a version in the picker. */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** `18h ago`, as the overlay footer has always said it. */
export function relativeTime(dateStr: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(dateStr).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
