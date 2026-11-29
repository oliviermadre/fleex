/**
 * The conditions of arms and tolls on the links of a ticket (#842): its repositories, its pull requests as GitHub
 * reads them, its GitHub issues and its Slack messages. What matters is that a floor routes on what the person
 * reads in the editor ("at least one PR open with CI failing" is one pull request with both), and that a pull
 * request GitHub has not answered for yet is "not known", never a silent no.
 */
import { describe, expect, it } from 'vitest';
import { evaluate, evaluateAll, evaluateAny, holds, normaliseList } from '../../src/factory/conditions.js';
import { normaliseRules } from '../../src/factory/dispatch.js';
import { itemInfo } from '../../src/factory/engine.js';
import type { ArmCondition, FactoryItemRow, FactoryTicketInfo, PrSnapshot } from '../../src/factory/types.js';

const NOW = Date.parse('2026-11-29T10:00:00Z');
const base: FactoryTicketInfo = { id: 't', displayId: 1, title: 't', type: 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: false, blocked: false };
const pr = (n: number, over: Partial<PrSnapshot> = {}): PrSnapshot => ({ ref: `o/r#${n}`, repo: 'o/r', number: n, state: 'OPEN', isDraft: false, ciStatus: 'passed', ...over });
/** A ticket whose pull requests GitHub has answered for. */
const withPrs = (...prs: PrSnapshot[]): FactoryTicketInfo => ({ ...base, links: { prs: prs.map((p) => p.ref), issues: 0, slack: 0 }, github: { status: 'ok', readAt: new Date(NOW).toISOString(), prs, detail: true } });
const c = (field: ArmCondition['field'], op: ArmCondition['op'], values: string[] = []): ArmCondition => ({ field, op, values });
const ev = (cond: ArmCondition, info: FactoryTicketInfo | null) => evaluate(cond, info, 'ok', NOW);

describe('normaliseList on link conditions', () => {
  it('keeps pull request, issue and Slack conditions with no value: they mean "any pull request" and "linked"', () => {
    expect(normaliseList([c('pr', 'some'), c('issue', 'is'), c('slack', 'is_not', ['whatever'])])).toEqual([c('pr', 'some'), c('issue', 'is', ['linked']), c('slack', 'is_not', ['linked'])]);
  });
  it('drops unknown pull request tokens and repeats', () => {
    expect(normaliseList([c('pr', 'every', ['merged', 'nope', 'merged'])])).toEqual([c('pr', 'every', ['merged'])]);
  });
  it('takes "any repo" out of "has exactly", which leaves it incomplete when it was all there was', () => {
    expect(normaliseList([c('repo', 'exactly', ['*', 'O/Fleex'])])).toEqual([c('repo', 'exactly', ['o/fleex'])]);
    expect(normaliseList([c('repo', 'exactly', ['*'])])).toEqual([]);
  });
  it('needs a whole number for counts, two for "between", and gives an unknown operator the field\'s first one', () => {
    expect(normaliseList([c('prcount', 'between', ['1']), c('repo', 'count_gte', ['x']), c('prcount', 'gte', ['2']), c('repo', 'is' as never, ['o/a'])]))
      .toEqual([c('prcount', 'gte', ['2']), c('repo', 'any_of', ['o/a'])]);
  });
  it('a dispatch station never keeps link conditions: it cannot wait for GitHub', () => {
    expect(normaliseRules([{ when: [c('pr', 'some', ['open']), c('type', 'is', ['bug'])], to: 'fix' }])).toEqual([{ when: [c('type', 'is', ['bug'])], to: 'fix' }]);
  });
});

describe('repository conditions', () => {
  const repos = (...r: string[]): FactoryTicketInfo => ({ ...base, repos: r });
  it.each([
    ['any_of', ['o/a', 'o/z'], ['o/A', 'o/b'], 'yes'],
    ['any_of', ['*'], [], 'no'],
    ['any_of', ['*'], ['o/b'], 'yes'],
    ['all_of', ['o/a', 'o/b'], ['o/a'], 'no'],
    ['all_of', ['o/a', 'o/b'], ['o/b', 'o/a', 'o/c'], 'yes'],
    ['exactly', ['o/a', 'o/b'], ['o/b', 'o/a', 'o/c'], 'no'],
    ['exactly', ['o/a', 'o/b'], ['O/B', 'o/a'], 'yes'],
    ['none_of', ['o/a'], ['o/b'], 'yes'],
    ['none_of', ['*'], ['o/b'], 'no'],
    ['none_of', ['*'], [], 'yes'],
    ['count_is', ['0'], [], 'yes'],
    ['count_gte', ['2'], ['o/a'], 'no'],
    ['count_lte', ['2'], ['o/a', 'o/b'], 'yes'],
  ] as const)('%s %j on %j: %s', (op, values, mine, want) => {
    expect(ev(c('repo', op, [...values]), repos(...mine))).toBe(want);
  });
});

describe('pull request conditions', () => {
  it('ticks that must hold together are asked of one same pull request', () => {
    /* one open PR, another closed with a red CI: no single PR is open with a red CI */
    const info = withPrs(pr(1), pr(2, { state: 'CLOSED', ciStatus: 'failed' }));
    expect(ev(c('pr', 'some', ['open', 'ci_failing']), info)).toBe('no');
    expect(ev(c('pr', 'some', ['open', 'ci_failing']), withPrs(pr(1, { ciStatus: 'failed' })))).toBe('yes');
  });
  it('"every PR" needs at least one, and a PR closed without merge counts against it', () => {
    expect(ev(c('pr', 'every', ['merged']), { ...base, links: { prs: [], issues: 0, slack: 0 } })).toBe('no');
    expect(ev(c('pr', 'every', ['merged']), withPrs(pr(1, { state: 'MERGED' }), pr(2, { state: 'CLOSED' })))).toBe('no');
    expect(ev(c('pr', 'every', ['merged']), withPrs(pr(1, { state: 'MERGED' }), pr(2, { state: 'MERGED' })))).toBe('yes');
  });
  it('"no PR" holds on a ticket without any, and with no tick means none linked at all', () => {
    const none: FactoryTicketInfo = { ...base, links: { prs: [], issues: 0, slack: 0 } };
    expect(ev(c('pr', 'no'), none)).toBe('yes');
    expect(ev(c('pr', 'no'), withPrs(pr(1, { state: 'CLOSED' })))).toBe('no');
    expect(ev(c('pr', 'no', ['ci_failing']), withPrs(pr(1), pr(2)))).toBe('yes');
  });
  it('with no tick, any pull request matches', () => {
    expect(ev(c('pr', 'some'), withPrs(pr(1, { state: 'CLOSED' })))).toBe('yes');
    expect(ev(c('pr', 'some'), { ...base, links: { prs: [], issues: 0, slack: 0 } })).toBe('no');
  });
  it('reads draft and ready on open pull requests only', () => {
    expect(ev(c('pr', 'some', ['draft']), withPrs(pr(1, { isDraft: true })))).toBe('yes');
    expect(ev(c('pr', 'some', ['ready']), withPrs(pr(1, { isDraft: true })))).toBe('no');
    expect(ev(c('pr', 'some', ['ready']), withPrs(pr(1, { state: 'MERGED' })))).toBe('no');
  });
  it('maps the merge state as GitHub fills it: conflicting covers DIRTY, clean covers HAS_HOOKS and UNSTABLE', () => {
    expect(ev(c('pr', 'some', ['merge_conflicting']), withPrs(pr(1, { mergeable: 'MERGEABLE', mergeStateStatus: 'DIRTY' })))).toBe('yes');
    expect(ev(c('pr', 'some', ['merge_clean']), withPrs(pr(1, { mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' })))).toBe('yes');
    expect(ev(c('pr', 'some', ['merge_behind']), withPrs(pr(1, { mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND' })))).toBe('yes');
    expect(ev(c('pr', 'some', ['merge_blocked']), withPrs(pr(1, { state: 'MERGED', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED' })))).toBe('no');
  });
  it('a merge state GitHub still computes is not known, until 2 minutes have gone: then it does not hold', () => {
    const computing = (since: number) => withPrs(pr(1, { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN', unknownSince: new Date(since).toISOString() }));
    expect(ev(c('pr', 'some', ['merge_conflicting']), computing(NOW - 60_000))).toBe('unknown');
    expect(ev(c('pr', 'some', ['merge_conflicting']), computing(NOW - 121_000))).toBe('no');
    /* a merge state not asked for (no detail) is not known either: the engine then asks for it */
    expect(ev(c('pr', 'some', ['merge_clean']), withPrs(pr(1)))).toBe('unknown');
    /* a closed PR has no merge state to wait for */
    expect(ev(c('pr', 'some', ['merge_clean']), withPrs(pr(1, { state: 'CLOSED' })))).toBe('no');
  });
  it('before GitHub answers, a ticket with pull requests is not known; once it fails, the condition does not hold', () => {
    const pending: FactoryTicketInfo = { ...base, links: { prs: ['o/r#1'], issues: 0, slack: 0 }, github: { status: 'pending', readAt: null, prs: [] } };
    expect(ev(c('pr', 'no'), pending)).toBe('unknown');
    expect(ev(c('prcount', 'is', ['0']), pending)).toBe('unknown');
    expect(ev(c('pr', 'some', ['open']), { ...pending, github: undefined })).toBe('unknown');
    const down: FactoryTicketInfo = { ...pending, github: { status: 'error', readAt: null, prs: [], error: 'down' } };
    expect([ev(c('pr', 'some'), down), ev(c('pr', 'no'), down), ev(c('prcount', 'gte', ['0']), down)]).toEqual(['no', 'no', 'no']);
    expect(holds(c('pr', 'no'), pending, 'ok', NOW)).toBe(false);
  });
});

describe('number of PRs', () => {
  it('counts open pull requests, drafts included, and neither merged nor closed ones', () => {
    const info = withPrs(pr(1), pr(2, { isDraft: true }), pr(3, { state: 'MERGED' }), pr(4, { state: 'CLOSED' }));
    expect(ev(c('prcount', 'is', ['2']), info)).toBe('yes');
    expect(ev(c('prcount', 'between', ['3', '1']), info)).toBe('yes');
    expect(ev(c('prcount', 'gte', ['3']), info)).toBe('no');
    expect(ev(c('prcount', 'lte', ['0']), { ...base, links: { prs: [], issues: 0, slack: 0 } })).toBe('yes');
  });
});

describe('issue and Slack links', () => {
  it('holds on the presence of the link only', () => {
    const linked: FactoryTicketInfo = { ...base, links: { prs: [], issues: 1, slack: 0 } };
    expect([ev(c('issue', 'is', ['linked']), linked), ev(c('slack', 'is', ['linked']), linked), ev(c('slack', 'is_not', ['linked']), linked)]).toEqual(['yes', 'no', 'yes']);
  });
});

describe('an item has no link', () => {
  const item = itemInfo({ id: 'i', floorId: 'f', source: 'slack', sourceKey: 'k', title: 'hi', author: 'a', excerpt: '', url: null, tags: [], fields: {}, messages: 1, lastActivityAt: '', intakeId: null, machineId: null, state: null, archivedAt: null, archivedReason: null, createdAt: '', updatedAt: '' } as FactoryItemRow);
  it('"linked" never holds, "not linked" and "no PR" always do, and it counts no repository nor pull request', () => {
    expect([ev(c('slack', 'is', ['linked']), item), ev(c('issue', 'is_not', ['linked']), item), ev(c('pr', 'some'), item), ev(c('pr', 'every'), item), ev(c('pr', 'no'), item), ev(c('prcount', 'is', ['0']), item), ev(c('repo', 'count_is', ['0']), item)])
      .toEqual(['no', 'yes', 'no', 'no', 'yes', 'yes', 'yes']);
  });
});

describe('lists of conditions', () => {
  const pending: FactoryTicketInfo = { ...base, type: 'build', links: { prs: ['o/r#1'], issues: 0, slack: 0 }, github: { status: 'pending', readAt: null, prs: [] } };
  it('"and": one that does not hold wins over one not known, so an arm out anyway never waits for GitHub', () => {
    expect(evaluateAll([c('pr', 'some'), c('type', 'is', ['fix'])], pending, 'ok', NOW)).toBe('no');
    expect(evaluateAll([c('pr', 'some'), c('type', 'is', ['build'])], pending, 'ok', NOW)).toBe('unknown');
    expect(evaluateAll([], pending, 'ok', NOW)).toBe('yes');
  });
  it('"or": one that holds wins over one not known', () => {
    expect(evaluateAny([c('pr', 'some'), c('type', 'is', ['build'])], pending, 'ok', NOW)).toBe('yes');
    expect(evaluateAny([c('pr', 'some'), c('type', 'is', ['fix'])], pending, 'ok', NOW)).toBe('unknown');
  });
});
