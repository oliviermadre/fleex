/** What ends up watched, and what a hand-typed repo must look like. */
import { describe, it, expect } from 'vitest';
import { selectedRepos, validateRepoInput } from '../src/lib/selection.ts';
import { buildInterruptedMessage, stepsHeader } from '../src/lib/messages.ts';
import type { Suggestion } from '../src/lib/suggestions.ts';

const suggestions: Suggestion[] = [
  { name: 'acme/api', source: 'contributed', contributions: 9 },
  { name: 'acme/web', source: 'contributed', contributions: 4 },
  { name: 'acme/infra', source: 'org', pushedAt: '2026-12-01T00:00:00Z' },
  { name: 'oliviermadre/fleex', source: 'fleex' },
];

describe('selectedRepos', () => {
  it('lists picked rows in list order, then hand-typed repos in typing order', () => {
    expect(selectedRepos(suggestions, { picked: [3, 1], manual: ['x/one', 'x/two'] })).toEqual([
      'acme/api',
      'acme/infra',
      'x/one',
      'x/two',
    ]);
  });

  it('never lists a repo twice', () => {
    expect(selectedRepos(suggestions, { picked: [1], manual: ['ACME/api'] })).toEqual(['acme/api']);
  });
});

describe('validateRepoInput', () => {
  it('accepts org/repo and org/*, trimmed', () => {
    expect(validateRepoInput('  lumen-travel/booking-api ', [])).toEqual({ ok: true, repo: 'lumen-travel/booking-api' });
    expect(validateRepoInput('lumen-travel/*', [])).toEqual({ ok: true, repo: 'lumen-travel/*' });
  });

  it('refuses what is not org/repo, URLs included, with an example', () => {
    const bad = (x: string) => `“${x}” isn't a repo name. Use org/repo, like lumen-travel/web-front`;
    expect(validateRepoInput('lumen-travel', [])).toEqual({ ok: false, error: bad('lumen-travel') });
    expect(validateRepoInput('https://github.com/x/y', [])).toEqual({ ok: false, error: bad('https://github.com/x/y') });
    expect(validateRepoInput('a b/c', [])).toEqual({ ok: false, error: bad('a b/c') });
  });

  it('refuses a repo already selected, whatever its case', () => {
    expect(validateRepoInput('Lumen-Travel/Booking-API', ['lumen-travel/booking-api'])).toEqual({
      ok: false,
      error: 'Lumen-Travel/Booking-API is already in your list',
    });
  });

  it('never treats an empty Enter as "done": it explains how to leave instead', () => {
    expect(validateRepoInput('   ', [])).toEqual({
      ok: false,
      error: 'Type a repo name first. Nothing to add? Press Esc to skip',
    });
  });
});

describe('buildInterruptedMessage', () => {
  it('says what was saved and where writing stopped', () => {
    expect(buildInterruptedMessage({ completed: ['Prerequisites', 'You', 'Storage'], current: 'Repositories' }).detail).toBe(
      'Saved: Prerequisites, You, Storage. Nothing from Repositories on was written.',
    );
  });

  it('says nothing was written when no step finished', () => {
    const m = buildInterruptedMessage({ completed: [], current: 'Prerequisites' });
    expect(m.detail).toBe('Nothing was written.');
    expect(m.next).toContain('your answers will be pre-filled');
    expect(m.command).toContain('install.sh | bash');
  });
});

describe('stepsHeader', () => {
  it('marks earlier steps done, the current one current and the rest to do', () => {
    expect(stepsHeader(['A', 'B', 'C'], 1).map((s) => s.status)).toEqual(['done', 'current', 'todo']);
  });
});
