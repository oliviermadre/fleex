import { describe, it, expect } from 'vitest';
import { computeLineDiff, type DiffRow } from '@fleex/shared';
import { checkDraft, highlightedLines, markAsFinalHelp, versionLabel, versionsDisabledReason } from './versionRules';

const base = { title: 'Spec', content: '# Spec\nbody' };

describe('checkDraft — when Save is enabled (RG-5, RG-7, RG-8, CA-12)', () => {
  it('keeps Save off while nothing changed: a version identical to the last one is noise in the history', () => {
    expect(checkDraft(base, 'Spec', '# Spec\nbody')).toMatchObject({ dirty: false, canSave: false });
  });

  it('enables Save once the content or the title changes', () => {
    expect(checkDraft(base, 'Spec', '# Spec\nbody!').canSave).toBe(true);
    expect(checkDraft(base, 'Spec v2', '# Spec\nbody').canSave).toBe(true);
  });

  it('blocks an empty title and says why, because the deliverable would have no name anywhere', () => {
    expect(checkDraft(base, '   ', '# Spec\nchanged')).toMatchObject({ canSave: false, titleError: 'Title is required' });
  });

  it('blocks whitespace-only content, which the server refuses (422 CONTENT_EMPTY)', () => {
    expect(checkDraft(base, 'Spec', ' \n\t ').canSave).toBe(false);
  });

  it('a trailing space on the title alone is a change for "leave?" but not a version: the server trims it and would answer "unchanged"', () => {
    expect(checkDraft(base, 'Spec ', base.content)).toMatchObject({ dirty: true, canSave: false });
  });
});

describe('versionsDisabledReason — the Versions (n) tooltip', () => {
  it('says "No other version" for a deliverable that only has v1', () => {
    expect(versionsDisabledReason({ versions: [{}] as never, historyStartsAt: 1 })).toBe('No other version');
  });

  it('explains a migrated deliverable whose earlier versions were never kept, instead of pretending it has none', () => {
    expect(versionsDisabledReason({ versions: [{}] as never, historyStartsAt: 4 })).toBe('v4 is the oldest version kept. v1–v3 were not kept.');
    expect(versionsDisabledReason({ versions: [{}] as never, historyStartsAt: 2 })).toBe('v2 is the oldest version kept. v1 was not kept.');
  });

  it('is null as soon as there are two versions to compare', () => {
    expect(versionsDisabledReason({ versions: [{}, {}] as never, historyStartsAt: 1 })).toBeNull();
  });
});

describe('labels', () => {
  it('shows "v3 · name", or "v3" alone when the version has no name (U2)', () => {
    expect(versionLabel(3, 'Correction intro')).toBe('v3 · Correction intro');
    expect(versionLabel(3, null)).toBe('v3');
  });

  it('words the Mark as final help from the base status (U7)', () => {
    expect(markAsFinalHelp(3, 'draft')).toBe('v3 is draft. Unchecked keeps this version a draft.');
    expect(markAsFinalHelp(3, 'final')).toBe('v3 is final. Uncheck to save this version as a draft.');
  });
});

describe('highlightedLines — what Source / Source tints (CA-18)', () => {
  it('tints exactly the lines computeLineDiff marks as removed (left) and added (right)', () => {
    const before = 'a\nColonnes : dates\nc\nd';
    const after = 'a\nColonnes : date d’arrivée, date de départ\nc\nd\ne';
    const { left, right } = highlightedLines(computeLineDiff(before, after));
    expect([...left]).toEqual([1]);
    expect([...right]).toEqual([1, 4]);
  });

  it('counts a changed pair aligned on one row (the large-file fallback) on both sides', () => {
    const rows: DiffRow[] = [{ left: 'x', right: 'x', type: 'same' }, { left: 'old', right: 'new', type: 'del' }];
    const { left, right } = highlightedLines(rows);
    expect([...left]).toEqual([1]);
    expect([...right]).toEqual([1]);
  });
});
