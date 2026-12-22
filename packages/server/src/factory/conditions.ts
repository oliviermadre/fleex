import { TICKET_COMPLEXITIES, TICKET_PRIORITIES } from '@fleex/shared';
import type { ArmCondition, ArmField, ArmOp, ArmSpec, FactoryTicketInfo, PrSnapshot } from './types.js';
import { compareTag, type TagCompare } from './tags.js';
import { dateTimeFormat } from '../domain/services/date-time-format.js';

/**
 * What an arm lets through. An arm carries a list of conditions and takes a
 * ticket when all of them hold; with no condition it takes what its neighbours'
 * conditions leave. Pure functions: the engine routes with them, the layout
 * check validates with them.
 */

/** The outcome a run gets when the agent asks a question instead of answering. */
export const QUESTION_OUTCOME = 'question';
/** Stands for "no type", "no priority" and "not estimated" in a condition's values. */
export const NONE = 'none';

const ORDERED: ArmOp[] = ['is', 'is_not', 'gte', 'lte', 'gt', 'lt', 'between'];
const PLAIN: ArmOp[] = ['is', 'is_not'];
/** The value of a `key:value` tag is compared as a number when it is one: no "between", which nothing needs yet. */
const KEYED: ArmOp[] = ['is', 'is_not', 'gte', 'lte', 'gt', 'lt'];
const REPO_SET: ArmOp[] = ['any_of', 'all_of', 'exactly', 'none_of'];
const REPO: ArmOp[] = [...REPO_SET, 'count_is', 'count_gte', 'count_lte'];
const PR: ArmOp[] = ['some', 'every', 'no'];
const COUNT: ArmOp[] = ['is', 'gte', 'lte', 'between'];
/** Which operators make sense on which field: only priority and complexity have an order. */
export const OPS_BY_FIELD: Record<ArmField, readonly ArmOp[]> = {
  type: PLAIN, board: PLAIN, favorite: PLAIN, tag: PLAIN, tagkey: KEYED, outcome: PLAIN, priority: ORDERED, complexity: ORDERED,
  repo: REPO, pr: PR, prcount: COUNT, issue: PLAIN, slack: PLAIN,
  waited: ['gte'], clock: PLAIN,
};
/** The fields read from the clock. `waited` is counted from when the ticket came to stand where it is: only an arm knows that. */
export const TIME_FIELDS: readonly ArmField[] = ['waited', 'clock'];
export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
/** Stands for "every day" in a clock condition. */
export const ANY_DAY = '*';
const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
/** A duration as a condition writes it (`90s`, `45m`, `2h`, `3d`), in milliseconds; null when it is not one. A year at most. */
export function durationMs(text: string): number | null {
  const m = /^(\d{1,6})(s|m|h|d)$/.exec(String(text ?? '').trim().toLowerCase());
  if (!m) return null;
  const ms = Number(m[1]) * UNIT_MS[m[2]!]!;
  return ms > 0 && ms <= 366 * UNIT_MS.d! ? ms : null;
}
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validTimeZone(tz: string): boolean {
  if (!tz) return false;
  try { dateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
/** The day of the week and the minute of the day, on the clock of a time zone. */
export function wallClock(now: number, timeZone: string): { day: string; minute: number } {
  const parts = dateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: get('weekday').toLowerCase().slice(0, 3), minute: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}
const minuteOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/**
 * Whether the clock is inside a window: `days` (`mon,tue,…` or `*`), from `from` to `to` (shut before it opens: it runs
 * past midnight, and belongs to the day it opened on; the same hour twice: the whole day).
 */
export function inClockWindow(values: readonly string[], now: number): boolean {
  const [days = ANY_DAY, from = '00:00', to = '00:00', tz = 'UTC'] = values;
  if (!HOUR.test(from) || !HOUR.test(to) || !validTimeZone(tz)) return false;
  const on = (d: string) => days === ANY_DAY || days.split(',').includes(d);
  const { day, minute } = wallClock(now, tz), a = minuteOf(from), b = minuteOf(to);
  if (a === b) return on(day);
  if (a < b) return on(day) && minute >= a && minute < b;
  const before = WEEK_DAYS[(WEEK_DAYS.indexOf(day as (typeof WEEK_DAYS)[number]) + 6) % 7]!;
  return (on(day) && minute >= a) || (on(before) && minute < b);
}
/** The fields read from the ticket's links. A dispatch station does not offer them: it cannot wait for GitHub. */
export const LINK_FIELDS: readonly ArmField[] = ['repo', 'pr', 'prcount', 'issue', 'slack'];
/** Stands for "any repository" in a repository condition. */
export const ANY_REPO = '*';
/** What a pull request condition can ask of one pull request: its state, its CI, its merge state. */
export const PR_TOKENS = ['open', 'draft', 'ready', 'merged', 'closed', 'ci_passing', 'ci_failing', 'ci_running', 'ci_none', 'merge_clean', 'merge_conflicting', 'merge_behind', 'merge_blocked'] as const;
export type PrToken = (typeof PR_TOKENS)[number];
/** How long GitHub may say it is still computing a merge state before it is taken for an error. */
export const MERGE_UNKNOWN_MAX_MS = 120_000;

const SCALES: Partial<Record<ArmField, readonly string[]>> = { priority: TICKET_PRIORITIES, complexity: TICKET_COMPLEXITIES };

/** An arm's conditions, read from the current shape or from the single `filter` older floors were saved with. */
export function conditionsOf(arm: ArmSpec): ArmCondition[] {
  if (Array.isArray(arm.when)) return arm.when;
  const f = arm.filter;
  return f && Array.isArray(f.values) && f.values.length ? [{ field: f.field as ArmField, op: 'is', values: f.values }] : [];
}

/** Keep what can be evaluated, drop the rest: an unknown field, an operator the field has no use for, a condition with nothing to compare to. */
export function normaliseConditions(arm: ArmSpec): ArmCondition[] { return normaliseList(conditionsOf(arm)); }
/** The same, for any list of conditions (a toll has its own). */
export function normaliseList(list: readonly ArmCondition[]): ArmCondition[] {
  const out: ArmCondition[] = [];
  for (const raw of (Array.isArray(list) ? list : []) as ArmCondition[]) {
    const ops = OPS_BY_FIELD[raw?.field];
    if (!ops) continue;
    const op: ArmOp = ops.includes(raw.op) ? raw.op : ops[0]!;
    let values = (Array.isArray(raw.values) ? raw.values : []).map((v) => String(v).trim()).filter(Boolean);
    if (raw.field === 'tagkey') {
      /* a key, without its colon, then what its value is compared to: both are needed, and they may be equal */
      const key = (values[0] ?? '').replace(/:.*$/, ''), to = values[1] ?? '';
      if (key && to) out.push({ field: raw.field, op, values: [key, to] });
      continue;
    }
    if (raw.field === 'waited') {
      const d = (values[0] ?? '').toLowerCase();
      if (durationMs(d) !== null) out.push({ field: raw.field, op: 'gte', values: [d] });
      continue;
    }
    if (raw.field === 'clock') {
      /* the days, in the order of the week; the two hours; the time zone: all four are kept, so a reader needs no default */
      const asked = (values[0] ?? ANY_DAY).toLowerCase().split(',').map((d) => d.trim());
      const days = WEEK_DAYS.filter((d) => asked.includes(d));
      const from = values[1] ?? '', to = values[2] ?? '', tz = values[3] ?? 'UTC';
      if (!HOUR.test(from) || !HOUR.test(to) || !validTimeZone(tz)) continue;
      if (!days.length && !asked.includes(ANY_DAY)) continue;
      out.push({ field: raw.field, op, values: [days.length && days.length < 7 ? days.join(',') : ANY_DAY, from, to, tz] });
      continue;
    }
    if (raw.field === 'issue' || raw.field === 'slack') { out.push({ field: raw.field, op, values: ['linked'] }); continue; }
    if (raw.field === 'pr') { out.push({ field: raw.field, op, values: [...new Set(values.filter((v) => (PR_TOKENS as readonly string[]).includes(v)))] }); continue; }
    if (raw.field === 'repo' || raw.field === 'prcount') {
      const counted = raw.field === 'prcount' || op.startsWith('count_');
      if (counted) values = values.filter((v) => /^\d+$/.test(v)).slice(0, op === 'between' ? 2 : 1);
      else values = values.map((v) => v.toLowerCase()).filter((v) => v === ANY_REPO || v.includes('/')).filter((v) => op !== 'exactly' || v !== ANY_REPO);
      if (!values.length || (op === 'between' && values.length < 2)) continue;
      out.push({ field: raw.field, op, values: counted ? values : [...new Set(values)] });
      continue;
    }
    if (raw.field === 'favorite') values = ['true'];
    if (op !== 'is' && op !== 'is_not') values = values.slice(0, op === 'between' ? 2 : 1);
    if (!values.length || (op === 'between' && values.length < 2)) continue;
    out.push({ field: raw.field, op, values: [...new Set(values)] });
  }
  return out.slice(0, 8);
}

function ordered(field: ArmField, op: ArmOp, value: string, values: string[]): boolean {
  const scale = SCALES[field] ?? [];
  /* "no priority" is the bottom of its scale; "not estimated" is on no scale at all, so it is neither above nor below anything */
  const rank = (v: string) => scale.indexOf(v), at = rank(value), a = rank(values[0] ?? ''), b = rank(values[1] ?? '');
  if (at < 0 || a < 0) return false;
  switch (op) {
    case 'gte': return at >= a;
    case 'lte': return at <= a;
    case 'gt': return at > a;
    case 'lt': return at < a;
    case 'between': return b >= 0 && at >= Math.min(a, b) && at <= Math.max(a, b);
    default: return false;
  }
}

/**
 * Whether one condition holds: yes, no, or not known yet (a pull request GitHub has not answered for, or whose merge
 * state it is still computing). Only the conditions on pull requests can be unknown. `now` is the clock the 2 minutes
 * a merge state may stay unknown are counted on, and the one the time conditions read. `since` is when the
 * ticket came to stand where it is: without it (a toll, a dispatch station) `waited` never holds.
 */
export type Verdict = 'yes' | 'no' | 'unknown';
export function evaluate(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string, now = Date.now(), since?: string | null): Verdict {
  if (c.field === 'waited') {
    const need = durationMs(c.values[0] ?? ''), from = since ? Date.parse(since) : NaN;
    return need !== null && Number.isFinite(from) && now - from >= need ? 'yes' : 'no';
  }
  if (c.field === 'clock') return inClockWindow(c.values, now) !== (c.op === 'is_not') ? 'yes' : 'no';
  return c.field === 'pr' || c.field === 'prcount' ? evaluatePrs(c, info, now) : holdsPlain(c, info, outcome) ? 'yes' : 'no';
}
/** A condition as a yes or a no, for what cannot wait (a dispatch station): not known yet is a no. */
export function holds(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string, now = Date.now()): boolean { return evaluate(c, info, outcome, now) === 'yes'; }

/** Conditions that must all hold: one that does not wins over one not known yet, so an arm that is out anyway never waits. */
export function evaluateAll(list: readonly ArmCondition[], info: FactoryTicketInfo | null, outcome: string, now = Date.now(), since?: string | null): Verdict {
  let unknown = false;
  for (const c of list) { const v = evaluate(c, info, outcome, now, since); if (v === 'no') return 'no'; if (v === 'unknown') unknown = true; }
  return unknown ? 'unknown' : 'yes';
}
/** Conditions any of which is enough (a toll in reject mode): one that holds wins over one not known yet. */
export function evaluateAny(list: readonly ArmCondition[], info: FactoryTicketInfo | null, outcome: string, now = Date.now(), since?: string | null): Verdict {
  let unknown = false;
  for (const c of list) { const v = evaluate(c, info, outcome, now, since); if (v === 'yes') return 'yes'; if (v === 'unknown') unknown = true; }
  return unknown ? 'unknown' : 'no';
}
/** Whether a list looks at pull requests (what GitHub must be asked for), and at their merge state (a request per pull request). */
export const needsGithub = (list: readonly ArmCondition[]): boolean => list.some((c) => c.field === 'pr' || c.field === 'prcount');
/** Whether a list reads the clock: what waits on it is looked at again as time goes, with nothing else changing. */
export const needsClock = (list: readonly ArmCondition[]): boolean => list.some((c) => TIME_FIELDS.includes(c.field));
/**
 * When a `waited` condition of the list will hold for a ticket standing since `since`: the latest of them, null when
 * none is pending. What the page counts down to.
 */
export function waitedUntil(list: readonly ArmCondition[], since: string | null | undefined, now = Date.now()): number | null {
  const from = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(from)) return null;
  let at: number | null = null;
  for (const c of list) {
    if (c.field !== 'waited') continue;
    const need = durationMs(c.values[0] ?? '');
    if (need !== null && from + need > now) at = Math.max(at ?? 0, from + need);
  }
  return at;
}
export const needsMergeState = (list: readonly ArmCondition[]): boolean => list.some((c) => c.field === 'pr' && c.values.some((v) => v.startsWith('merge_')));

function holdsPlain(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string): boolean {
  const not = c.op === 'is_not';
  if (c.field === 'outcome') return c.values.includes(outcome) !== not;
  if (c.field === 'repo') return holdsRepo(c, (info?.repos ?? []).map((r) => r.toLowerCase()));
  /* an item has no link: "linked" never holds for it, "not linked" always does */
  if (c.field === 'issue') return ((info?.links?.issues ?? 0) > 0) !== not;
  if (c.field === 'slack') return ((info?.links?.slack ?? 0) > 0) !== not;
  if (!info) return false;
  if (c.field === 'favorite') return info.favorite !== not;
  if (c.field === 'tag') return info.tags.some((tag) => c.values.includes(tag)) !== not;
  if (c.field === 'tagkey') return compareTag(info.tags, c.values[0] ?? '', c.op as TagCompare, c.values[1] ?? '');
  if (c.field === 'board') return c.values.includes(info.boardId) !== not;
  const value = c.field === 'type' ? info.type || NONE : c.field === 'priority' ? info.priority || NONE : info.complexity ?? NONE;
  if (c.op === 'is' || c.op === 'is_not') return c.values.includes(value) !== not;
  return ordered(c.field, c.op, value, c.values);
}

function holdsRepo(c: ArmCondition, mine: string[]): boolean {
  const n = Number(c.values[0]);
  if (c.op === 'count_is') return mine.length === n;
  if (c.op === 'count_gte') return mine.length >= n;
  if (c.op === 'count_lte') return mine.length <= n;
  const any = c.values.includes(ANY_REPO), refs = c.values.filter((v) => v !== ANY_REPO).map((v) => v.toLowerCase());
  switch (c.op) {
    case 'any_of': return (any && mine.length > 0) || mine.some((r) => refs.includes(r));
    case 'all_of': return (!any || mine.length > 0) && refs.every((r) => mine.includes(r));
    case 'exactly': { const set = new Set(mine); return set.size === new Set(refs).size && refs.every((r) => set.has(r)); }
    case 'none_of': return any ? mine.length === 0 : !mine.some((r) => refs.includes(r));
    default: return false;
  }
}

/** Whether one state token holds on a pull request: null when it cannot be told yet (its merge state is being computed). */
function tokenHolds(t: string, pr: PrSnapshot): boolean | null {
  const open = pr.state === 'OPEN';
  switch (t) {
    case 'open': return open;
    case 'draft': return open && pr.isDraft;
    case 'ready': return open && !pr.isDraft;
    case 'merged': return pr.state === 'MERGED';
    case 'closed': return pr.state === 'CLOSED';
    case 'ci_passing': return pr.ciStatus === 'passed';
    case 'ci_failing': return pr.ciStatus === 'failed';
    case 'ci_running': return pr.ciStatus === 'running';
    case 'ci_none': return pr.ciStatus === 'none';
  }
  /* a merge state is a matter of open pull requests only */
  if (!open) return false;
  const m = pr.mergeable, s = pr.mergeStateStatus;
  if (m === undefined || s === undefined || m === 'UNKNOWN' || s === 'UNKNOWN') {
    if (t === 'merge_conflicting' && (m === 'CONFLICTING' || s === 'DIRTY')) return true;
    return null;
  }
  switch (t) {
    case 'merge_clean': return m === 'MERGEABLE' && ['CLEAN', 'HAS_HOOKS', 'UNSTABLE', 'DRAFT'].includes(s);
    case 'merge_conflicting': return m === 'CONFLICTING' || s === 'DIRTY';
    case 'merge_behind': return s === 'BEHIND';
    case 'merge_blocked': return s === 'BLOCKED';
    default: return false;
  }
}

/** Whether a merge state GitHub still computes has been so for too long: it is then taken for an error. */
export const mergeTimedOut = (pr: PrSnapshot, now: number): boolean => !!pr.unknownSince && now - Date.parse(pr.unknownSince) > MERGE_UNKNOWN_MAX_MS;

/** Whether one pull request matches every token: yes, no, unknown, or `error` (a merge state unknown for too long). */
function prMatches(tokens: readonly string[], pr: PrSnapshot, now: number): Verdict | 'error' {
  let unknown = false;
  for (const t of tokens) {
    const v = tokenHolds(t, pr);
    if (v === false) return 'no';
    if (v === null) unknown = true;
  }
  if (!unknown) return 'yes';
  return mergeTimedOut(pr, now) ? 'error' : 'unknown';
}

function evaluatePrs(c: ArmCondition, info: FactoryTicketInfo | null, now: number): Verdict {
  const refs = info?.links?.prs ?? [];
  /* no pull request linked: nothing to ask GitHub, the answer is known at once */
  if (!refs.length) {
    if (c.field === 'prcount') return countHolds(c, 0) ? 'yes' : 'no';
    return c.op === 'no' ? 'yes' : 'no';
  }
  const gh = info?.github;
  if (!gh || gh.status === 'pending') return 'unknown';
  /* GitHub could not be asked: the condition does not hold, and the ticket follows the other rules */
  if (gh.status === 'error') return 'no';
  const prs = gh.prs;
  if (c.field === 'prcount') return countHolds(c, prs.filter((p) => p.state === 'OPEN').length) ? 'yes' : 'no';
  const verdicts = prs.map((p) => prMatches(c.values, p, now));
  if (c.op === 'some') {
    if (verdicts.includes('yes')) return 'yes';
    if (verdicts.includes('error')) return 'no';
    return verdicts.includes('unknown') ? 'unknown' : 'no';
  }
  if (c.op === 'every') {
    if (!prs.length || verdicts.includes('no') || verdicts.includes('error')) return 'no';
    return verdicts.includes('unknown') ? 'unknown' : 'yes';
  }
  /* no pull request matches */
  if (verdicts.includes('yes') || verdicts.includes('error')) return 'no';
  return verdicts.includes('unknown') ? 'unknown' : 'yes';
}

function countHolds(c: ArmCondition, n: number): boolean {
  const a = Number(c.values[0]), b = Number(c.values[1]);
  switch (c.op) {
    case 'is': return n === a;
    case 'gte': return n >= a;
    case 'lte': return n <= a;
    case 'between': return n >= Math.min(a, b) && n <= Math.max(a, b);
    default: return false;
  }
}

/** True when every condition holds. An arm with no condition matches everything. */
export const matches = (arm: ArmSpec, info: FactoryTicketInfo | null, outcome: string): boolean => evaluateAll(conditionsOf(arm), info, outcome) === 'yes';
export const isConditional = (arm: ArmSpec): boolean => conditionsOf(arm).length > 0;

/**
 * Whether an arm is the way out for a given outcome of its station: it has at
 * least one condition on the outcome, and they all accept this one. Used to tell
 * an agent where each of its answers leads.
 */
export function acceptsOutcome(arm: ArmSpec, outcome: string): boolean {
  const on = conditionsOf(arm).filter((c) => c.field === 'outcome');
  return on.length > 0 && on.every((c) => holds(c, null, outcome));
}

/** Only an arm that explicitly asks for `question` takes a ticket whose agent asked one: "is not bug" does not. */
export const takesQuestions = (arm: ArmSpec): boolean => conditionsOf(arm).some((c) => c.field === 'outcome' && c.op === 'is' && c.values.includes(QUESTION_OUTCOME));
