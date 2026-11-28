/**
 * The page's side of the link conditions (#842): what an arm says on the floor, what the editor says in words, the
 * ticks that cannot hold together, and the mirror of the engine the page uses to tell which arm a ticket leaves by.
 */
import { describe, expect, it } from 'vitest';
import { arity, blank, incomplete, longCondition, optionsFor, shortCondition, wants, withOp } from './armRules';
import { contradiction, evaluateLink, linkReason } from './linkRules';
import type { ArmCondition, ArmSpec, FactoryTicketInfo, PrSnapshot } from './types';

const c = (field: ArmCondition['field'], op: ArmCondition['op'], values: string[] = []): ArmCondition => ({ field, op, values });
const base: FactoryTicketInfo = { id: 't', displayId: 1, title: 't', type: 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: false };
const pr = (n: number, over: Partial<PrSnapshot> = {}): PrSnapshot => ({ ref: `o/r#${n}`, repo: 'o/r', number: n, state: 'OPEN', isDraft: false, ciStatus: 'failed', ...over });
const withPrs = (...prs: PrSnapshot[]): FactoryTicketInfo => ({ ...base, links: { prs: prs.map((p) => p.ref), issues: 0, slack: 0 }, github: { status: 'ok', readAt: '2026-11-29T10:00:00Z', prs } });


describe('the pill an arm carries on the floor', () => {
  it.each([
    [c('pr', 'some', ['open', 'ci_failing']), 'PR open · CI ✗'],
    [c('pr', 'every', ['merged']), 'all PR merged'],
    [c('pr', 'no'), 'no PR'],
    [c('repo', 'any_of', ['oliviermadre/fleex', 'o/odys-front']), 'repo fleex|odys-front'],
    [c('repo', 'exactly', ['oliviermadre/fleex']), 'repos = fleex'],
    [c('repo', 'none_of', ['*']), 'no repo'],
    [c('repo', 'count_gte', ['2']), 'repos ≥ 2'],
    [c('prcount', 'between', ['3', '1']), '1–3 PR'],
    [c('prcount', 'gte', ['2']), '≥ 2 PR'],
    [c('issue', 'is', ['linked']), 'issue'],
    [c('slack', 'is_not', ['linked']), 'no slack'],
  ])('%j reads %s', (cond, want) => { expect(shortCondition(cond)).toBe(want); });
});

describe('what the editor says in words', () => {
  it('summarises a pull request condition as the person reads it', () => {
    expect(longCondition(c('pr', 'some', ['open', 'ci_failing']))).toBe('at least one PR open with CI failing');
    expect(longCondition(c('pr', 'every', ['merged']))).toBe('every PR merged');
    expect(longCondition(c('pr', 'some'))).toBe('at least one PR, whatever its state');
    expect(longCondition(c('repo', 'any_of', ['o/fleex', 'o/odys-front']))).toBe('repository has any of fleex or odys-front');
  });
  it('warns about ticks no pull request can have together', () => {
    expect(contradiction(['merged', 'ci_running'])).toEqual(['merged', 'running']);
    expect(contradiction(['draft', 'ready'])).toEqual(['draft', 'ready for review']);
    expect(contradiction(['open', 'ci_failing', 'merge_conflicting'])).toBeNull();
  });
});

describe('editing a link condition', () => {
  it('starts each field with the operator it is read with, and knows when it is still incomplete', () => {
    expect([blank('repo'), blank('pr'), blank('prcount'), blank('issue')]).toEqual([c('repo', 'any_of'), c('pr', 'some'), c('prcount', 'gte'), c('issue', 'is', ['linked'])]);
    expect([incomplete(blank('repo')), incomplete(blank('pr')), incomplete(blank('prcount')), incomplete(blank('slack'))]).toEqual([true, false, true, false]);
    expect(incomplete(c('repo', 'exactly', ['*']))).toBe(true);
    expect(incomplete(c('prcount', 'between', ['1', '']))).toBe(true);
  });
  it('does not carry a repository list into a count, and takes "any repo" out of "has exactly"', () => {
    expect(withOp(c('repo', 'any_of', ['*', 'o/a']), 'count_is')).toEqual(c('repo', 'count_is'));
    expect(withOp(c('repo', 'any_of', ['*', 'o/a']), 'exactly')).toEqual(c('repo', 'exactly', ['o/a']));
    expect(withOp(c('pr', 'some', ['open']), 'every')).toEqual(c('pr', 'every', ['open']));
    expect(arity('prcount', 'between')).toBe('count2');
  });
  it('offers "any repo" then the workspace\'s repositories, but not "any repo" for "has exactly"', () => {
    const ctx = { boards: [], layout: { w: 0, h: 0, machines: [] }, source: [], repos: ['oliviermadre/Fleex'] };
    expect(optionsFor('repo', 'any_of', ctx)).toEqual([{ value: '*', label: 'any repo' }, { value: 'oliviermadre/fleex', label: 'Fleex' }]);
    expect(optionsFor('repo', 'exactly', ctx)).toEqual([{ value: 'oliviermadre/fleex', label: 'Fleex' }]);
  });
});

describe('the mirror of the engine', () => {
  const arm = (id: string, when: ArmCondition[]): ArmSpec => ({ id, kind: 'arm', x: 0, y: 0, w: 1, h: 1, dir: 0, when });
  const ci = arm('ci', [c('pr', 'some', ['open', 'ci_failing'])]), plain = arm('else', []);
  it('one PR open, another closed with a red CI: "at least one PR open with CI failing" does not hold', () => {
    expect(evaluateLink(c('pr', 'some', ['open', 'ci_failing']), withPrs(pr(1, { ciStatus: 'passed' }), pr(2, { state: 'CLOSED' })))).toBe('no');
  });
  it('while GitHub has not answered, no arm of the departure takes the ticket, not even the one without condition', () => {
    const pending: FactoryTicketInfo = { ...base, links: { prs: ['o/r#1'], issues: 0, slack: 0 }, github: { status: 'pending', readAt: null, prs: [] } };
    expect([wants(ci, [ci, plain], pending, 'ok'), wants(plain, [ci, plain], pending, 'ok')]).toEqual([false, false]);
    expect([wants(ci, [ci, plain], withPrs(pr(1)), 'ok'), wants(plain, [ci, plain], withPrs(pr(1)), 'ok')]).toEqual([true, false]);
  });
  it('says why, for the ticket\'s popup', () => {
    expect(linkReason(c('pr', 'some', ['ci_failing']), withPrs(pr(412)))).toBe('holds on #412');
    expect(linkReason(c('pr', 'some', ['open']), { ...base, links: { prs: [], issues: 0, slack: 0 } })).toBe('the ticket has no PR');
    expect(linkReason(c('pr', 'some'), { ...base, links: { prs: ['o/r#1'], issues: 0, slack: 0 }, github: { status: 'error', readAt: null, prs: [] } })).toBe('GitHub unavailable: does not hold');
  });
});
