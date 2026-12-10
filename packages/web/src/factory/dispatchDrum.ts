import { DEFAULT_FALLBACK } from './dispatch';
import type { ArmCondition, FactoryTicket, StationSpec } from './types';

/**
 * A dispatch station drawn as a drum: its rules, then its fallback, on a band that turns behind a window. When a
 * ticket is sent on, the band is thrown and runs at least once round before it slows down onto the rule that held,
 * the way a wheel of fortune stops. Pure: the page keeps where each drum last stopped (`DrumMemo`), the rest comes
 * from the station and the tickets on it.
 */

/** How long the band runs, and how long it shows where it stopped before it rests. */
export const SPIN_MS = 2400, LANDED_MS = 2600;
/** A decision older than this when first seen (a page opened after it) is not played again: the drum just rests on it. */
const STALE_MS = 6000;

/** One line of the band: a rule (its number from 1) or the fallback (`index` -1), and the lane it sends to. */
export interface DrumRow { index: number; lane: string; cond: string }
export type DrumFace = 'unset' | 'idle' | 'spin' | 'landed' | 'stuck';
export interface Drum {
  face: DrumFace;
  rows: DrumRow[];
  /** Which row stands in the window, in rows from the first: fractional while the band runs, and it may be past the last (it wraps). */
  pos: number;
  /** The row it stopped on (landed, stuck, or at rest after a decision), null before any. */
  pick: number | null;
  /** The line under the name, and the two under the window. */
  head: string; line: string; note: string;
}

/** What the page keeps of a drum between two frames: the decision it last played, from where, and when it saw it. */
export interface DrumMemo { key: string; from: number; to: number; at: number; label: string }

const SIGN: Record<string, string> = { gte: '≥', lte: '≤', gt: '>', lt: '<' };
/** A condition of a rule as it reads on the band: `type is build`, `has needs:spec`, `complexity 0–3`. */
export function ruleCondition(c: ArmCondition): string {
  const v = c.values.join(' or '), not = c.op === 'is_not';
  if (c.field === 'favorite') return not ? 'not a favourite' : 'a favourite';
  if (c.field === 'tag') return not ? `has none of ${v}` : `has ${v}`;
  if (c.field === 'tagkey') return `${c.values[0] ?? ''} ${SIGN[c.op] ?? (not ? '≠' : '=')} ${c.values[1] ?? ''}`;
  if (c.op === 'between') return `${c.field} ${c.values[0] ?? ''}–${c.values[1] ?? ''}`;
  if (SIGN[c.op]) return `${c.field} ${SIGN[c.op]} ${c.values[0] ?? ''}`;
  return `${c.field} ${not ? 'is not' : 'is'} ${v}`;
}

/** The band's rows: each rule in order, then the fallback. */
export function drumRows(m: StationSpec): DrumRow[] {
  const rows = (m.rules ?? []).map((r, i) => ({ index: i + 1, lane: r.to.trim(), cond: r.when.length ? r.when.map(ruleCondition).join(', ') : 'anything' }));
  return [...rows, { index: -1, lane: m.fallback?.trim() || DEFAULT_FALLBACK, cond: 'else' }];
}

/** The wheel's slowing down: fast at first, settling softly. */
export const easeOut = (x: number): number => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;

/** Which row a ticket was sent by: the rule the server says held, else (an older server) the first one naming its lane. */
function rowOf(rows: DrumRow[], t: FactoryTicket): number {
  if (typeof t.dispatchRule === 'number') return t.dispatchRule < 0 ? rows.length - 1 : Math.min(t.dispatchRule, rows.length - 1);
  const i = rows.findIndex((r) => r.lane === t.outcome);
  return i < 0 ? rows.length - 1 : i;
}

const label = (t: FactoryTicket): string => (t.info ? `#${t.info.displayId}` : 'a ticket');

/**
 * The drum of a dispatch station now. `stuck` are its tickets sent to a lane no arm takes; `memo` is what was kept for
 * this station, which this updates (a new decision seen); `still` asks for no motion (the band stops at once).
 */
export function dispatchDrum(m: StationSpec, tickets: readonly FactoryTicket[], stuck: readonly FactoryTicket[], memo: DrumMemo | undefined, now: number, still = false): { drum: Drum; memo: DrumMemo | undefined } {
  const rows = drumRows(m), n = rows.length, rules = n - 1;
  if (!rules) {
    const held = tickets.filter((t) => t.phase === 'wait').length;
    return { drum: { face: 'unset', rows: [], pos: 0, pick: null, head: held ? `NOT SET UP · HOLDS ${held}` : 'NOT SET UP', line: held ? `HOLDS ${held} · SENDS NOTHING ON` : 'NO RULE YET', note: 'add a rule to open its lanes' }, memo };
  }
  /* the latest decision still on it: what was sent on and has not been taken yet */
  const sent = tickets.filter((t) => t.phase === 'out').sort((a, b) => (a.since < b.since ? 1 : a.since > b.since ? -1 : 0))[0];
  if (sent) {
    const key = `${sent.ticketId}@${sent.since}`;
    if (memo?.key !== key) {
      const to = rowOf(rows, sent), from = memo ? memo.to % n : 0, old = now - Date.parse(sent.since) > STALE_MS;
      memo = { key, from, to, at: old ? now - SPIN_MS - LANDED_MS : now, label: label(sent) };
    }
  }
  const pick = memo ? Math.min(memo.to, n - 1) : null;
  const ruleOf = (i: number) => (rows[i]!.index < 0 ? 'NO RULE HELD' : `RULE ${rows[i]!.index}`);
  const stuckLane = stuck[0]?.outcome;
  if (stuckLane) {
    const i = Math.max(0, rows.findIndex((r) => r.lane === stuckLane));
    return { drum: { face: 'stuck', rows, pos: i, pick: i, head: `${stuck.length} STUCK · NO ARM TAKES ${stuckLane.toUpperCase()}`, line: `${stuck.length} WAITING FOR ${stuckLane.toUpperCase()}`, note: 'no arm takes this lane' }, memo };
  }
  const idle: Drum = {
    face: 'idle', rows, pos: pick ?? 0, pick,
    head: `${rules} RULE${rules > 1 ? 'S' : ''} · FIRST MATCH WINS`,
    line: memo && pick !== null ? `LAST · ${memo.label} → ${rows[pick]!.lane.toUpperCase()}` : 'WAITING FOR A TICKET', note: 'first match wins',
  };
  if (!memo || pick === null) return { drum: idle, memo };
  const age = now - memo.at;
  if (age >= SPIN_MS + LANDED_MS) return { drum: idle, memo };
  const landedOn: Drum = {
    ...idle, face: 'landed', pos: pick,
    head: `${memo.label} → ${rows[pick]!.lane.toUpperCase()} · ${ruleOf(pick)}`,
    line: rows[pick]!.index < 0 ? 'NO RULE HELD · ELSE' : `${ruleOf(pick)} · ${rows[pick]!.cond.toUpperCase()} ✓`, note: `${memo.label} → ${rows[pick]!.lane}`,
  };
  if (age >= SPIN_MS || still) return { drum: landedOn, memo };
  /* thrown from where it stood, at least once round, slowing down onto the row that held */
  const travel = n + ((pick - memo.from + n) % n);
  return { drum: { ...idle, face: 'spin', pos: memo.from + travel * easeOut(age / SPIN_MS), head: `${memo.label} · TRYING THE RULES`, line: 'TRYING THE RULES…', note: 'first match wins' }, memo };
}
