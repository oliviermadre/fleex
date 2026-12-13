/** Reading gh's answers, and the rule that one failing source does not hide the other (S4). */
import { describe, it, expect } from 'vitest';
import { parsePullRequests, prSearchQueries, parseOrgRepos, parseLogin, fetchSuggestionSources, createGhClient, PR_SEARCH_WINDOWS } from '../src/gh.ts';
import { fakeGh, fakeSystem, orgRepo, NOW } from './helpers.ts';

describe('parsePullRequests', () => {
  it('counts open and merged PRs per repo, ignoring the ones closed without merge', () => {
    // A PR closed without merge is abandoned work: it must not pull a repo up the list.
    const out = [
      'acme/api\tMERGED\tfalse',
      'acme/api\tOPEN\tfalse',
      'acme/api\tCLOSED\tfalse',
      'acme/old\tMERGED\ttrue',
      'acme/abandoned\tCLOSED\tfalse',
      '',
    ].join('\n');
    expect(parsePullRequests(out)).toEqual([
      { nameWithOwner: 'acme/api', isArchived: false, count: 2 },
      { nameWithOwner: 'acme/old', isArchived: true, count: 1 },
    ]);
  });
});

describe('prSearchQueries', () => {
  it('covers the six months with contiguous, non-overlapping created ranges', () => {
    const from = new Date('2026-06-13T12:00:00Z');
    const to = new Date('2026-12-13T12:00:00Z');
    const qs = prSearchQueries(from, to, 3);
    expect(qs).toHaveLength(3);
    for (const q of qs) expect(q).toMatch(/^is:pr author:@me created:\S+\.\.\S+$/);
    const ranges = qs.map((q) => q.split('created:')[1]!.split('..').map((d) => Date.parse(d)));
    expect(ranges[0]![0]).toBe(from.getTime());
    expect(ranges[2]![1]).toBe(to.getTime());
    // Each slice starts one second after the previous one ends: no PR counted twice, none missed.
    expect(ranges[1]![0]! - ranges[0]![1]!).toBe(1000);
    expect(ranges[2]![0]! - ranges[1]![1]!).toBe(1000);
  });
});

describe('parseOrgRepos', () => {
  it('keeps the name, archived flag and last push', () => {
    expect(parseOrgRepos([{ full_name: 'a/b', archived: true, pushed_at: '2026-12-01T00:00:00Z', private: true }])).toEqual([
      { fullName: 'a/b', archived: true, pushedAt: '2026-12-01T00:00:00Z' },
    ]);
  });
});

describe('parseLogin', () => {
  it('reads the login from recent and older gh auth status outputs', () => {
    expect(parseLogin('github.com\n  ✓ Logged in to github.com account camille-d (keyring)')).toBe('camille-d');
    expect(parseLogin('✓ Logged in to github.com as camille-d (oauth_token)')).toBe('camille-d');
    expect(parseLogin('You are not logged into any GitHub hosts.')).toBeUndefined();
  });
});

describe('fetchSuggestionSources', () => {
  it('returns both sources when both answer', async () => {
    const r = await fetchSuggestionSources(fakeGh({ orgRepos: [orgRepo('a/b', 1)] }), NOW);
    expect(r).toEqual({ ok: true, contributions: [], orgRepos: [orgRepo('a/b', 1)] });
  });

  it('counts a failing source as empty when the other answers', async () => {
    const r = await fetchSuggestionSources(fakeGh({ contributions: new Error('rate limit'), orgRepos: [orgRepo('a/b', 1)] }), NOW);
    expect(r).toEqual({ ok: true, contributions: [], orgRepos: [orgRepo('a/b', 1)] });
  });

  it('fails when both fail, telling a timeout apart from an error', async () => {
    expect(await fetchSuggestionSources(fakeGh({ contributions: new Error('x'), orgRepos: new Error('y') }), NOW)).toEqual({
      ok: false,
      timedOut: false,
    });
    expect(await fetchSuggestionSources(fakeGh({ contributions: 'hang', orgRepos: 'hang' }), NOW, 20)).toEqual({ ok: false, timedOut: true });
  });

  it('searches the PRs of the last six months exactly, in parallel slices', async () => {
    const calls: string[][] = [];
    const system = fakeSystem({
      runAsync: async (_cmd, args) => {
        calls.push(args);
        return { code: 0, stdout: args[1] === 'graphql' ? 'acme/api\tMERGED\tfalse\n' : '[]', stderr: '' };
      },
    });
    const r = await fetchSuggestionSources(createGhClient(system), NOW);
    const searches = calls.filter((a) => a[1] === 'graphql');
    expect(searches).toHaveLength(PR_SEARCH_WINDOWS);
    for (const a of searches) expect(a).toContain('--paginate');
    const queries = searches.map((a) => a.find((x) => x.startsWith('q='))!);
    expect(queries[0]).toContain('created:2026-06-13T12:00:00Z..');
    expect(queries.at(-1)).toMatch(/\.\.2026-12-13T12:00:00Z$/);
    expect(r).toEqual({ ok: true, contributions: [{ nameWithOwner: 'acme/api', isArchived: false, count: PR_SEARCH_WINDOWS }], orgRepos: [] });
    expect(calls.find((a) => a[1]!.startsWith('user/repos'))![1]).toBe(
      'user/repos?sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member&per_page=100',
    );
  });

  it('treats a failing search as a failed source, not as "no PR"', async () => {
    const system = fakeSystem({
      runAsync: async (_cmd, args) =>
        args[1] === 'graphql' ? { code: 1, stdout: '', stderr: 'rate limited' } : { code: 0, stdout: '[]', stderr: '' },
    });
    expect(await fetchSuggestionSources(createGhClient(system), NOW)).toEqual({ ok: true, contributions: [], orgRepos: [] });
    // Both sources failing is what tells GitHub is unreachable; here only the PR search did.
  });
});
