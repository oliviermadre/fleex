/**
 * What an arm lets through, as the page needs it: reading an arm's conditions,
 * naming them, and listing what each field can be compared to. The engine
 * decides what a ticket does (`conditions.ts` on the server); this only reads
 * and describes.
 */
import { armLabel } from './armLetters';
import { TICKET_COMPLEXITIES, TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { compareTag, type TagCompare } from './tags';
import { ANY_REPO, evaluateLink, isLinkField, linkSentence, linkShort, type Verdict } from './linkRules';
import { evaluateTime, isTimeField, localZone, timeIncomplete, timeSentence, timeShort } from './timeRules';
import { QUESTION_OUTCOME, type ArmCondition, type ArmField, type ArmOp, type ArmSpec, type FactoryLayout, type FactoryTicketInfo } from './types';

export const NONE = 'none';

/** An arm's conditions, from the current shape or from the single `filter` of older floors. */
export function conditionsOf(arm: ArmSpec): ArmCondition[] {
  if (Array.isArray(arm.when)) return arm.when;
  const f = arm.filter;
  return f && Array.isArray(f.values) && f.values.length ? [{ field: f.field as ArmField, op: 'is', values: f.values }] : [];
}
export const isConditional = (arm: ArmSpec): boolean => conditionsOf(arm).length > 0;
/**
 * The colour of an arm, of its quay and of the arrow under it: the one it was given by hand, or its own, which says
 * whether it sorts (`sorts`, amber) or takes whatever comes (`plain`, grey).
 */
export const armColor = (arm: ArmSpec, own: { plain: string; sorts: string }): string => (arm.color && /^#[0-9a-f]{6}$/i.test(arm.color) ? arm.color : isConditional(arm) ? own.sorts : own.plain);

/** Whether an arm is the way out for an outcome of its station: it asks about the outcome, and accepts this one. */
export function acceptsOutcome(arm: ArmSpec, outcome: string): boolean {
  const on = conditionsOf(arm).filter((c) => c.field === 'outcome');
  return on.length > 0 && on.every((c) => c.values.includes(outcome) !== (c.op === 'is_not'));
}
export const takesQuestions = (arm: ArmSpec): boolean => conditionsOf(arm).some((c) => c.field === 'outcome' && c.op === 'is' && c.values.includes(QUESTION_OUTCOME));

const SCALES: Partial<Record<ArmField, readonly string[]>> = { priority: TICKET_PRIORITIES, complexity: TICKET_COMPLEXITIES };
/**
 * Whether one condition holds for a ticket and the outcome it carries. The engine decides (`conditions.ts` on the
 * server, which this mirrors); the page only needs it to show, before the arm moves, which arm a ticket will leave by.
 */
export function holds(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string): boolean { return evaluate(c, info, outcome) === 'yes'; }
/** Yes, no, or not known yet: only a condition on pull requests can be unknown (GitHub has not answered). */
export function evaluate(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string, now = Date.now(), since?: string | null): Verdict {
  if (isLinkField(c.field)) return evaluateLink(c, info, now);
  /* `since` is when the ticket came to stand where it is: without it, nothing has waited */
  if (isTimeField(c.field)) return evaluateTime(c, now, since) ? 'yes' : 'no';
  return holdsPlain(c, info, outcome) ? 'yes' : 'no';
}
/** All of them: one that does not hold wins over one not known. */
export function evaluateAll(list: readonly ArmCondition[], info: FactoryTicketInfo | null, outcome: string, now = Date.now(), since?: string | null): Verdict {
  let unknown = false;
  for (const c of list) { const v = evaluate(c, info, outcome, now, since); if (v === 'no') return 'no'; if (v === 'unknown') unknown = true; }
  return unknown ? 'unknown' : 'yes';
}
function holdsPlain(c: ArmCondition, info: FactoryTicketInfo | null, outcome: string): boolean {
  const not = c.op === 'is_not';
  if (c.field === 'outcome') return c.values.includes(outcome) !== not;
  if (!info) return false;
  if (c.field === 'favorite') return info.favorite !== not;
  if (c.field === 'tag') return info.tags.some((tag) => c.values.includes(tag)) !== not;
  if (c.field === 'tagkey') return compareTag(info.tags, c.values[0] ?? '', c.op as TagCompare, c.values[1] ?? '');
  if (c.field === 'board') return c.values.includes(info.boardId) !== not;
  const value = c.field === 'type' ? info.type || NONE : c.field === 'priority' ? info.priority || NONE : info.complexity ?? NONE;
  if (c.op === 'is' || c.op === 'is_not') return c.values.includes(value) !== not;
  /* "no priority" is the bottom of its scale; "not estimated" is on no scale, so neither above nor below anything */
  const scale = SCALES[c.field] ?? [], at = scale.indexOf(value), a = scale.indexOf(c.values[0] ?? ''), b = scale.indexOf(c.values[1] ?? '');
  if (at < 0 || a < 0) return false;
  return c.op === 'gte' ? at >= a : c.op === 'lte' ? at <= a : c.op === 'gt' ? at > a : c.op === 'lt' ? at < a : c.op === 'between' ? b >= 0 && at >= Math.min(a, b) && at <= Math.max(a, b) : false;
}
/** True when every condition of the arm holds. An arm with no condition matches everything. */
export const matches = (arm: ArmSpec, info: FactoryTicketInfo | null, outcome: string): boolean => evaluateAll(conditionsOf(arm), info, outcome) === 'yes';
/**
 * Whether an arm takes a ticket, among the arms that take from the same place: one with no condition takes only what
 * the conditions of the others leave; and none takes it while one of them cannot tell yet (GitHub has not answered).
 */
export function wants(arm: ArmSpec, takers: readonly ArmSpec[], info: FactoryTicketInfo | null, outcome: string, since?: string | null): boolean {
  const mine = evaluateAll(conditionsOf(arm), info, outcome, Date.now(), since);
  if (mine === 'no') return false;
  const theirs = takers.filter((o) => o !== arm && isConditional(o)).map((o) => evaluateAll(conditionsOf(o), info, outcome, Date.now(), since));
  if (mine === 'unknown' || theirs.includes('unknown')) return false;
  return isConditional(arm) || !theirs.includes('yes');
}

export const FIELD_LABEL: Record<ArmField, string> = {
  outcome: 'Outcome of the station', type: 'Type', priority: 'Priority', complexity: 'Complexity', board: 'Board', favorite: 'Favourite', tag: 'Tag', tagkey: 'Tag value',
  repo: 'Repository', pr: 'Pull request', prcount: 'Number of PRs', issue: 'GitHub issue', slack: 'Slack message',
  waited: 'Time waited here', clock: 'Day and hour',
};
/** The fields read from the ticket's links, offered in their own group (not in a dispatch station: it cannot wait for GitHub). */
export const LINK_FIELD_LIST: ArmField[] = ['repo', 'pr', 'prcount', 'issue', 'slack'];
export const FIELDS: ArmField[] = ['outcome', 'type', 'priority', 'complexity', 'board', 'favorite', 'tag', 'tagkey'];

const ORDERED: ArmOp[] = ['is', 'is_not', 'gte', 'lte', 'gt', 'lt', 'between'];
const PLAIN: ArmOp[] = ['is', 'is_not'];
const KEYED: ArmOp[] = ['is', 'is_not', 'gte', 'lte', 'gt', 'lt'];
export const OPS_BY_FIELD: Record<ArmField, readonly ArmOp[]> = {
  type: PLAIN, board: PLAIN, favorite: PLAIN, tag: PLAIN, tagkey: KEYED, outcome: PLAIN, priority: ORDERED, complexity: ORDERED,
  repo: ['any_of', 'all_of', 'exactly', 'none_of', 'count_is', 'count_gte', 'count_lte'], pr: ['some', 'every', 'no'], prcount: ['is', 'gte', 'lte', 'between'], issue: PLAIN, slack: PLAIN,
  waited: ['gte'], clock: PLAIN,
};

export function opLabel(field: ArmField, op: ArmOp): string {
  if (field === 'favorite') return op === 'is_not' ? 'is not a favourite' : 'is a favourite';
  if (field === 'tag') return op === 'is_not' ? 'has none of' : 'has any of';
  if (field === 'waited') return 'is at least (≥)';
  if (field === 'clock') return op === 'is_not' ? 'is outside' : 'is inside';
  if (field === 'issue' || field === 'slack') return op === 'is_not' ? 'is not linked' : 'is linked';
  if (field === 'repo') return { any_of: 'has any of', all_of: 'has all of', exactly: 'has exactly', none_of: 'has none of', count_is: 'number of repos is (=)', count_gte: 'number of repos is at least (≥)', count_lte: 'number of repos is at most (≤)' }[op as string] ?? op;
  if (field === 'pr') return { some: 'at least one PR', every: 'every PR', no: 'no PR' }[op as string] ?? op;
  if (field === 'prcount') return { is: 'is (=)', gte: 'is at least (≥)', lte: 'is at most (≤)', between: 'is between' }[op as string] ?? op;
  return ({ is: 'is', is_not: 'is not', gte: 'is at least (≥)', lte: 'is at most (≤)', gt: 'is above (>)', lt: 'is below (<)', between: 'is between' } as Record<string, string>)[op] ?? op;
}
/** How many values an operator compares to: any number, exactly one, a pair, none, or a key and what its value is compared to. */
export type Arity = 'many' | 'one' | 'two' | 'none' | 'keyed' | 'tokens' | 'count' | 'count2' | 'duration' | 'clock';
export const arity = (field: ArmField, op: ArmOp): Arity => {
  if (field === 'pr') return 'tokens';
  if (field === 'waited') return 'duration';
  if (field === 'clock') return 'clock';
  if (field === 'issue' || field === 'slack') return 'none';
  if (field === 'prcount') return op === 'between' ? 'count2' : 'count';
  if (field === 'repo') return op.startsWith('count_') ? 'count' : 'many';
  return field === 'tagkey' ? 'keyed' : field === 'favorite' ? 'none' : op === 'between' ? 'two' : op === 'is' || op === 'is_not' ? 'many' : 'one';
};

const PRIORITY_NAME: Record<string, string> = { none: 'No priority', low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
const complexityName = (v: string): string => (v === NONE ? 'Not estimated' : v === 'inf' ? '∞' : `${v} pts`);

export interface Option { value: string; label: string }
/**
 * What a field can be compared to, when the list is finite. Tags have none (any text). Outcomes are those of the
 * stations on the floor, the arm's own source first, plus `question`. An ordered operator leaves out "not estimated",
 * which is neither above nor below anything.
 */
export function optionsFor(field: ArmField, op: ArmOp, ctx: { boards: { id: string; name: string }[]; layout: FactoryLayout; source: string[]; repos?: string[] }): Option[] | null {
  const plain = op === 'is' || op === 'is_not';
  switch (field) {
    case 'type': return [...TICKET_TYPES.map((t) => ({ value: t as string, label: TICKET_TYPE_LABELS[t] ?? t })), { value: NONE, label: 'No type' }];
    case 'priority': return [...TICKET_PRIORITIES].reverse().map((p) => ({ value: p as string, label: PRIORITY_NAME[p] ?? p }));
    case 'complexity': return [...(plain ? [NONE] : []), ...TICKET_COMPLEXITIES].map((v) => ({ value: v as string, label: complexityName(v) }));
    case 'board': return ctx.boards.map((b) => ({ value: b.id, label: b.name }));
    /* "any repo" is no answer to "has exactly": "number of repos is 1" says that without ambiguity */
    case 'repo': return [...(op === 'exactly' ? [] : [{ value: ANY_REPO, label: 'any repo' }]), ...(ctx.repos ?? []).map((r) => ({ value: r.toLowerCase(), label: r.split('/').pop() ?? r }))];
    case 'outcome': {
      const all = new Set<string>(ctx.source);
      for (const m of ctx.layout.machines) if (m.kind === 'station') for (const o of m.outcomes) all.add(o);
      all.add(QUESTION_OUTCOME);
      return [...all].map((o) => ({ value: o, label: o === QUESTION_OUTCOME ? 'question (the agent asked one)' : o }));
    }
    default: return null;
  }
}

const SIGN: Partial<Record<ArmOp, string>> = { is: '=', is_not: '≠', gte: '≥', lte: '≤', gt: '>', lt: '<' };
/** A condition in a few characters, for the tag an arm carries on the floor. */
export function shortCondition(c: ArmCondition, boardName: (id: string) => string = (id) => id): string {
  const name = (v: string): string => (c.field === 'board' ? boardName(v) : c.field === 'complexity' ? (v === NONE ? 'no estimate' : v === 'inf' ? '∞' : v) : c.field === 'priority' && v === NONE ? 'no priority' : c.field === 'type' && v === NONE ? 'no type' : c.field === 'tag' ? `#${v}` : v);
  if (c.field === 'favorite') return c.op === 'is_not' ? 'not ★' : '★';
  if (isLinkField(c.field)) return linkShort(c);
  if (isTimeField(c.field)) return timeShort(c);
  if (c.field === 'tagkey') return `${c.values[0] ?? ''} ${SIGN[c.op] ?? '='} ${c.values[1] ?? ''}`;
  const [a = '', b = ''] = c.values;
  /* an outcome is what arms are mostly sorted on: it is written bare; the rest says what it is about when a bare value would not */
  const about = c.field === 'complexity' ? 'cx ' : c.field === 'priority' && c.op !== 'is' ? 'prio ' : '';
  switch (c.op) {
    case 'is': return `${about}${c.values.map(name).join(' · ')}`;
    case 'is_not': return `${about}≠ ${c.values.map(name).join(' · ')}`;
    case 'gte': return `${about}≥ ${name(a)}`;
    case 'lte': return `${about}≤ ${name(a)}`;
    case 'gt': return `${about}> ${name(a)}`;
    case 'lt': return `${about}< ${name(a)}`;
    default: return `${about}${name(a)}–${name(b)}`;
  }
}

/** What an arm lets through, in a few words: its conditions, or "else" when it takes what conditional neighbours leave. */
export function armTag(arm: ArmSpec, siblings: ArmSpec[], boardName?: (id: string) => string): string {
  const mine = conditionsOf(arm);
  if (mine.length) return mine.map((c) => shortCondition(c, boardName)).join(' + ');
  return siblings.some((s) => s.id !== arm.id && isConditional(s)) ? 'else' : '';
}

/** How an arm reads wherever it is listed: its letter out of a zone, its name, then what it takes ("A · Splitter · type is Fix"). */
export function armCaption(arm: ArmSpec, siblings: ArmSpec[], letter?: string, boardName?: (id: string) => string): string {
  return [armLabel(arm, letter), armTag(arm, siblings, boardName)].filter(Boolean).join(' · ');
}

/** A condition as a sentence fragment, for the console: "priority is at least High". */
export function longCondition(c: ArmCondition, boardName: (id: string) => string = (id) => id): string {
  if (c.field === 'favorite') return opLabel(c.field, c.op);
  if (isLinkField(c.field)) return linkSentence(c);
  if (isTimeField(c.field)) return timeSentence(c);
  if (c.field === 'tagkey') return `tag ${c.values[0] ?? ''} ${opLabel(c.field, c.op).replace(/ \(.\)$/, '')} ${c.values[1] ?? ''}`;
  const name = (v: string): string => (c.field === 'board' ? boardName(v) : c.field === 'complexity' ? complexityName(v) : c.field === 'priority' ? PRIORITY_NAME[v] ?? v : c.field === 'type' ? (v === NONE ? 'No type' : TICKET_TYPE_LABELS[v] ?? v) : v);
  const values = c.op === 'between' ? `${name(c.values[0] ?? '')} and ${name(c.values[1] ?? '')}` : c.values.map(name).join(' or ');
  return `${FIELD_LABEL[c.field].toLowerCase()} ${opLabel(c.field, c.op).replace(/ \(.\)$/, '')} ${values}`;
}

/** A blank condition for a field, ready to be filled in. */
export function blank(field: ArmField): ArmCondition {
  if (field === 'issue' || field === 'slack') return { field, op: 'is', values: ['linked'] };
  if (field === 'repo') return { field, op: 'any_of', values: [] };
  if (field === 'pr') return { field, op: 'some', values: [] };
  if (field === 'prcount') return { field, op: 'gte', values: [] };
  if (field === 'waited') return { field, op: 'gte', values: ['1h'] };
  /* office hours where the page is read: the commonest window, ready to be changed */
  if (field === 'clock') return { field, op: 'is', values: ['mon,tue,wed,thu,fri', '09:00', '18:00', localZone()] };
  return { field, op: 'is', values: field === 'favorite' ? ['true'] : [] };
}

/** Change a condition's operator, keeping as many of its values as the new one takes. */
export function withOp(c: ArmCondition, op: ArmOp): ArmCondition {
  const n = arity(c.field, op), was = arity(c.field, c.op);
  if (n === 'keyed' || n === 'tokens' || n === 'duration' || n === 'clock') return { ...c, op };
  if (n === 'none' && isLinkField(c.field)) return { ...c, op, values: ['linked'] };
  /* a repository list and a count do not carry over to each other; a count keeps its first number */
  if (n === 'count' || n === 'count2') return { ...c, op, values: was === 'count' || was === 'count2' ? c.values.slice(0, n === 'count' ? 1 : 2) : [] };
  if (c.field === 'repo') return { ...c, op, values: was === 'many' ? c.values.filter((v) => op !== 'exactly' || v !== ANY_REPO) : [] };
  const values = n === 'none' ? ['true'] : n === 'one' ? c.values.filter((v) => v !== NONE).slice(0, 1) : n === 'two' ? c.values.filter((v) => v !== NONE).slice(0, 2) : c.values;
  return { ...c, op, values };
}

/** A condition the engine would drop when the floor is saved: it has nothing to compare to yet. */
export const incomplete = (c: ArmCondition): boolean => {
  const n = arity(c.field, c.op), num = (v: string | undefined) => !!v && /^\d+$/.test(v);
  if (n === 'tokens' || n === 'none') return false;
  if (n === 'duration' || n === 'clock') return timeIncomplete(c);
  if (n === 'count') return !num(c.values[0]);
  if (n === 'count2') return !(num(c.values[0]) && num(c.values[1]));
  if (c.field === 'repo') return !c.values.some((v) => v && (c.op !== 'exactly' || v !== ANY_REPO));
  return n === 'keyed' ? !(c.values[0] && c.values[1]) : n === 'two' ? c.values.filter(Boolean).length < 2 : c.values.filter(Boolean).length === 0;
};
