import type { ArmCondition, FactoryTicketInfo } from './types.js';
import { holds, LINK_FIELDS, normaliseList, QUESTION_OUTCOME } from './conditions.js';

/**
 * A dispatch station: no agent, no run. It reads what the stations before it set on the ticket (complexity, type,
 * tags such as `needs:spec`, the repositories they linked show up as nothing here: it is the ticket's fields that
 * count) and sends it to a lane. Its rules are tried in order and the first one whose conditions all hold names the
 * lane; when none does, the ticket goes to the fallback. A lane is an outcome: it leaves by the arm that takes it, so
 * the lanes themselves stay what they are on the floor.
 *
 * Pure functions, shared by the engine (to route) and the layout check (to normalise).
 */

/** One line of the table: when all of `when` holds, the ticket goes to the lane `to`. An empty `when` takes anything. */
export interface DispatchRule { when: ArmCondition[]; to: string }
/** The lane of a dispatch station that has nothing else to say. */
export const DEFAULT_FALLBACK = 'triage';
export const MAX_RULES = 24;

const lane = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 40) : '');

/** Keep what can be evaluated: a rule with no lane is dropped, a lane named after the reserved `question` too. */
export function normaliseRules(raw: unknown): DispatchRule[] {
  const out: DispatchRule[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!r || typeof r !== 'object') continue;
    const to = lane((r as { to?: unknown }).to);
    if (!to || to === QUESTION_OUTCOME) continue;
    /* the links of a ticket are left to arms: a dispatch decides at once, it cannot wait for GitHub */
    out.push({ when: normaliseList(((r as { when?: unknown }).when ?? []) as ArmCondition[]).filter((c) => !LINK_FIELDS.includes(c.field) && c.field !== 'waited'), to });
  }
  return out.slice(0, MAX_RULES);
}

export function normaliseFallback(raw: unknown): string {
  const to = lane(raw);
  return to && to !== QUESTION_OUTCOME ? to : DEFAULT_FALLBACK;
}

/** Its ways out: every lane its rules name, in their order, then the fallback. */
export function dispatchOutcomes(rules: readonly DispatchRule[], fallback: string): string[] {
  return [...new Set([...rules.map((r) => r.to), fallback])];
}

/**
 * Where the ticket goes, and by which rule (its index, or -1 for the fallback). `outcome` is what the station before
 * concluded, so a rule can send what a qualifying agent was unsure of (`outcome is unsure`) to a human.
 */
export function dispatch(rules: readonly DispatchRule[], fallback: string, info: FactoryTicketInfo | null, outcome: string): { to: string; rule: number } {
  const i = rules.findIndex((r) => r.when.every((c) => holds(c, info, outcome)));
  return i >= 0 ? { to: rules[i]!.to, rule: i } : { to: fallback, rule: -1 };
}

const OP_WORD: Record<string, string> = { is: 'is', is_not: 'is not', gte: '≥', lte: '≤', gt: '>', lt: '<', between: 'between' };
/** A condition in a few words, for the line the dispatch writes in the ticket's thread ("complexity ≤ 2"). */
export function describeCondition(c: ArmCondition): string {
  if (c.field === 'favorite') return c.op === 'is_not' ? 'not a favourite' : 'a favourite';
  if (c.field === 'tagkey') return `${c.values[0]} ${OP_WORD[c.op] ?? c.op} ${c.values[1]}`;
  if (c.op === 'between') return `${c.field} between ${c.values[0]} and ${c.values[1]}`;
  const field = c.field === 'outcome' ? 'previous outcome' : c.field;
  return `${field} ${OP_WORD[c.op] ?? c.op} ${c.values.join(' or ')}`;
}

/** Why the ticket went where it went, in one line. */
export function describeChoice(rules: readonly DispatchRule[], rule: number): string {
  if (rule < 0) return 'no rule held: fallback';
  const r = rules[rule];
  if (!r) return '';
  return `rule ${rule + 1}${r.when.length ? `: ${r.when.map(describeCondition).join(', ')}` : ' (anything)'}`;
}
