/**
 * The suggestion list replaces typing repo names from memory. These tests pin
 * what makes it trustworthy: most-used repos first, no archived repo, a full
 * list even for light contributors, and fleex in one predictable place.
 */
import { describe, it, expect } from 'vitest';
import {
  rankSuggestions,
  formatActivityHint,
  sixMonthsBefore,
  FLEEX_REPO,
  type ContributionEntry,
  type OrgRepo,
} from '../src/lib/suggestions.ts';

const NOW = new Date('2026-12-13T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const contrib = (name: string, count: number, isArchived = false): ContributionEntry => ({
  nameWithOwner: name,
  count,
  isArchived,
});
const org = (name: string, pushedDaysAgo: number, archived = false): OrgRepo => ({
  fullName: name,
  pushedAt: daysAgo(pushedDaysAgo),
  archived,
});

/** The spec's "fixture nominal": 12 contributed repos, one archived, and 5 org repos. */
const nominalContribs = [
  ...[42, 31, 18, 12, 9, 7, 4, 3, 2].map((n, i) => contrib(`lumen-travel/repo-${String.fromCharCode(97 + i)}`, n)),
  contrib('lumen-travel/zz-last', 1),
  contrib('lumen-travel/aa-first', 1),
  contrib('lumen-travel/archived', 50, true),
];
const nominalOrgs = [1, 2, 3, 4, 5].map((d) => org(`lumen-travel/org-${d}`, d));

describe('rankSuggestions', () => {
  it('lists the ten most active repos, then fleex as the 11th row', () => {
    const list = rankSuggestions({ contributions: nominalContribs, orgRepos: nominalOrgs, now: NOW });
    expect(list).toHaveLength(11);
    expect(list.slice(0, 10).every((s) => s.source === 'contributed')).toBe(true);
    expect(list.map((s) => s.name).slice(0, 2)).toEqual(['lumen-travel/repo-a', 'lumen-travel/repo-b']);
    // Ties at 1 contribution are broken by name: aa-first makes the cut, zz-last does not.
    expect(list[9]!.name).toBe('lumen-travel/aa-first');
    expect(list[10]).toEqual({ name: FLEEX_REPO, source: 'fleex' });
  });

  it('never suggests an archived repo, however active it was', () => {
    const list = rankSuggestions({ contributions: nominalContribs, orgRepos: nominalOrgs, now: NOW });
    expect(list.map((s) => s.name)).not.toContain('lumen-travel/archived');
  });

  it('adds up commits, PRs, reviews and issues of the same repo, whatever the case', () => {
    const list = rankSuggestions({
      contributions: [contrib('acme/api', 3), contrib('ACME/API', 4), contrib('acme/web', 5)],
      orgRepos: [],
      now: NOW,
    });
    expect(list[0]).toEqual({ name: 'acme/api', source: 'contributed', contributions: 7 });
  });

  it('tops up a light contributor with recent, unarchived org repos, most recent push first', () => {
    const orgs = [
      ...Array.from({ length: 17 }, (_, i) => org(`acme/org-${String(i).padStart(2, '0')}`, i)),
      org('acme/archived', 0, true),
      org('acme/old-1', 240),
      org('acme/old-2', 250),
      org('acme/api', 0), // already contributed: listed once
    ];
    const list = rankSuggestions({
      contributions: [contrib('acme/api', 5), contrib('acme/web', 3), contrib('acme/cli', 1)],
      orgRepos: orgs,
      now: NOW,
    });
    expect(list.map((s) => s.source)).toEqual([
      ...Array(3).fill('contributed'),
      ...Array(7).fill('org'),
      'fleex',
    ]);
    expect(list.slice(3, 10).map((s) => s.name)).toEqual(
      ['00', '01', '02', '03', '04', '05', '06'].map((n) => `acme/org-${n}`),
    );
  });

  it('falls back to org repos alone when there are no contributions', () => {
    const list = rankSuggestions({ contributions: [], orgRepos: nominalOrgs, now: NOW });
    expect(list.map((s) => s.source)).toEqual(['org', 'org', 'org', 'org', 'org', 'fleex']);
  });

  it('shows fleex once, last, even when the user contributed to it the most', () => {
    const list = rankSuggestions({
      contributions: [contrib('oliviermadre/fleex', 80), ...nominalContribs],
      orgRepos: [org('OlivierMadre/Fleex', 0)],
      now: NOW,
    });
    expect(list.filter((s) => s.name.toLowerCase() === FLEEX_REPO)).toHaveLength(1);
    expect(list.at(-1)!.source).toBe('fleex');
    expect(list).toHaveLength(11);
  });

  it('suggests nothing at all, not even fleex, when GitHub has nothing', () => {
    expect(rankSuggestions({ contributions: [], orgRepos: [], now: NOW })).toEqual([]);
  });

  it('keeps forks: a fork is just a repo name here, nothing filters it', () => {
    const list = rankSuggestions({ contributions: [contrib('me/forked-lib', 2)], orgRepos: [], now: NOW });
    expect(list[0]!.name).toBe('me/forked-lib');
  });
});

describe('sixMonthsBefore', () => {
  it('goes back six calendar months in UTC, clamping to the end of a short month', () => {
    expect(sixMonthsBefore(new Date('2026-12-13T12:00:00Z')).toISOString()).toBe('2026-06-13T12:00:00.000Z');
    expect(sixMonthsBefore(new Date('2026-08-31T00:00:00Z')).toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(sixMonthsBefore(new Date('2026-03-15T00:00:00Z')).toISOString()).toBe('2025-09-15T00:00:00.000Z');
  });
});

describe('formatActivityHint', () => {
  const orgHint = (d: number) => formatActivityHint({ name: 'a/b', source: 'org', pushedAt: daysAgo(d) }, NOW);

  it('counts contributions with the right plural', () => {
    expect(formatActivityHint({ name: 'a/b', source: 'contributed', contributions: 1 }, NOW)).toBe('1 contribution');
    expect(formatActivityHint({ name: 'a/b', source: 'contributed', contributions: 42 }, NOW)).toBe('42 contributions');
  });

  it('says how recently an org repo was pushed, in human steps', () => {
    expect(orgHint(0)).toBe('pushed today');
    expect(orgHint(1)).toBe('pushed yesterday');
    expect(orgHint(2)).toBe('pushed 2 days ago');
    expect(orgHint(6)).toBe('pushed 6 days ago');
    expect(orgHint(7)).toBe('pushed 1 week ago');
    expect(orgHint(13)).toBe('pushed 1 week ago');
    expect(orgHint(14)).toBe('pushed 2 weeks ago');
    expect(orgHint(29)).toBe('pushed 4 weeks ago');
    expect(orgHint(30)).toBe('pushed 1 month ago');
    expect(orgHint(59)).toBe('pushed 1 month ago');
    expect(orgHint(60)).toBe('pushed 2 months ago');
    expect(orgHint(150)).toBe('pushed 5 months ago');
  });

  it('tells why fleex is in the list', () => {
    expect(formatActivityHint({ name: FLEEX_REPO, source: 'fleex' }, NOW)).toBe('to contribute');
  });
});
