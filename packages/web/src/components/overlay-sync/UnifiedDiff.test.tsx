import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { UnifiedDiff, unifiedDiffStats } from './UnifiedDiff';

afterEach(cleanup);

const lines = (n: number, prefix = 'line') => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);
const kinds = () => [...document.querySelectorAll('[data-diff]')].map((el) => el.getAttribute('data-diff'));

describe('UnifiedDiff', () => {
  it('keeps 3 unchanged lines on each side of a change and folds the rest (RG-15) — a one-line fix in a long spec must not show the whole spec', () => {
    const before = lines(20);
    const after = [...before];
    after[9] = 'line 10 fixed';
    render(<UnifiedDiff before={{ title: 'T', content: before.join('\n') }} after={{ title: 'T', content: after.join('\n') }} />);
    expect(kinds()).toEqual(['fold', 'same', 'same', 'same', 'del', 'add', 'same', 'same', 'same', 'fold']);
    const folds = [...document.querySelectorAll('[data-diff="fold"]')].map((el) => el.textContent);
    expect(folds).toEqual(['⋯ 6 unchanged lines', '⋯ 7 unchanged lines']);
  });

  it('puts the title change first, as "Title: old → new" (T2) — a renamed deliverable is part of what is being saved', () => {
    render(<UnifiedDiff before={{ title: 'Old', content: 'a' }} after={{ title: 'New', content: 'a\nb' }} />);
    const first = document.querySelector('[data-unified-diff]')!.firstElementChild!;
    expect(first.getAttribute('data-diff')).toBe('title');
    expect(first.textContent).toBe('Title: Old → New');
  });

  it('shows no title line when the title did not change', () => {
    render(<UnifiedDiff before={{ title: 'Same', content: 'a' }} after={{ title: 'Same', content: 'b' }} />);
    expect(document.querySelector('[data-diff="title"]')).toBeNull();
    expect(kinds()).toEqual(['del', 'add']);
  });

  it('counts +a −r as the save modal shows it, the title counting as one replaced line', () => {
    expect(unifiedDiffStats({ title: 'T', content: 'a\nb\nc' }, { title: 'T', content: 'a\nB\nc\nd' })).toEqual({ added: 2, removed: 1 });
    expect(unifiedDiffStats({ title: 'T', content: 'a' }, { title: 'U', content: 'a' })).toEqual({ added: 1, removed: 1 });
  });
});
