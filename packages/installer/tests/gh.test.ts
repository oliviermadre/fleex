/** Reading gh's answers, and the rule that one failing source does not hide the other (S4). */
import { describe, it, expect } from 'vitest';
import { parseContributions, parseOrgRepos, parseLogin, fetchSuggestionSources, createGhClient } from '../src/gh.ts';
import { fakeGh, fakeSystem, orgRepo, NOW } from './helpers.ts';

describe('parseContributions', () => {
  it('flattens the four categories into one entry per repo and category', () => {
    const repo = (name: string, n: number, isArchived = false) => ({ repository: { nameWithOwner: name, isArchived }, contributions: { totalCount: n } });
    const json = {
      data: {
        viewer: {
          contributionsCollection: {
            commitContributionsByRepository: [repo('a/api', 10)],
            pullRequestContributionsByRepository: [repo('a/api', 2), repo('a/old', 1, true)],
            pullRequestReviewContributionsByRepository: [],
            issueContributionsByRepository: [repo('a/web', 1)],
          },
        },
      },
    };
    expect(parseContributions(json)).toEqual([
      { nameWithOwner: 'a/api', isArchived: false, count: 10 },
      { nameWithOwner: 'a/api', isArchived: false, count: 2 },
      { nameWithOwner: 'a/old', isArchived: true, count: 1 },
      { nameWithOwner: 'a/web', isArchived: false, count: 1 },
    ]);
  });

  it('treats an unexpected answer as a failure, not as "no contribution"', () => {
    expect(() => parseContributions({ errors: [{ message: 'rate limited' }] })).toThrow();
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

  it('asks GitHub for the last six months exactly', async () => {
    const calls: string[][] = [];
    const system = fakeSystem({
      runAsync: async (_cmd, args) => {
        calls.push(args);
        return { code: 0, stdout: args[1] === 'graphql' ? '{"data":{"viewer":{"contributionsCollection":{}}}}' : '[]', stderr: '' };
      },
    });
    await fetchSuggestionSources(createGhClient(system), NOW);
    const graphql = calls.find((a) => a[1] === 'graphql')!;
    expect(graphql).toContain('from=2026-06-13T12:00:00.000Z');
    expect(graphql).toContain('to=2026-12-13T12:00:00.000Z');
    expect(calls.find((a) => a[1]!.startsWith('user/repos'))![1]).toBe(
      'user/repos?sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member&per_page=100',
    );
  });
});
