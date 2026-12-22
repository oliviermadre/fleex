import type { ExecutionCost } from './stats.js';
import type { FactoryLotRow, FactoryRunRow, SchedulerRunRow } from './types.js';
import { dateTimeFormat } from '../domain/services/date-time-format.js';

/**
 * What the Factory spends, read by the calendar day of whoever looks at it.
 *
 * A spend is one run of the Factory that cost something: a station's visit to a ticket or to an item, a Scheduler's
 * run, a zone's agent (a lot, or the run of a ticket on its way out). Nothing launched outside the Factory is one.
 * It is dated by the moment the run ended (by its start while it has not): that is when it is told to the pages
 * watching, so a total and what was added to it live agree.
 */
export interface Spend { at: string; machineId: string; costUsd: number }

/**
 * The spends among these rows. An execution is priced once, whichever row names it first; a panel's run has no
 * execution of its own and costs what its ticket's executions started during it cost (the rule `computeStats` reads by).
 */
export function spendsOf(input: { runs: FactoryRunRow[]; schedulerRuns?: SchedulerRunRow[]; lots?: FactoryLotRow[]; executions: ExecutionCost[]; until: string }): Spend[] {
  const execById = new Map(input.executions.map((e) => [e.id, e]));
  const execByTicket = new Map<string, ExecutionCost[]>();
  for (const e of input.executions) if (e.ticketId) { const a = execByTicket.get(e.ticketId); if (a) a.push(e); else execByTicket.set(e.ticketId, [e]); }
  const priced = new Set<string>();
  const price = (id: string): number => { if (priced.has(id)) return 0; priced.add(id); return execById.get(id)?.costUsd ?? 0; };
  const out: Spend[] = [];
  const add = (at: string, machineId: string, costUsd: number) => { if (costUsd > 0) out.push({ at, machineId, costUsd }); };
  for (const r of input.runs) {
    if (r.executor === 'exit' || r.executor === 'human_gate') continue;
    let cost = r.executionId ? price(r.executionId) : 0;
    if (r.executor === 'panel') {
      const end = r.finishedAt ?? input.until;
      for (const e of execByTicket.get(r.ticketId) ?? []) if (e.startedAt >= r.startedAt && e.startedAt <= end) cost += price(e.id);
    }
    add(r.finishedAt ?? r.startedAt, r.machineId, cost);
  }
  for (const r of input.schedulerRuns ?? []) if (r.executionId) add(r.finishedAt ?? r.startedAt, r.machineId, price(r.executionId));
  for (const l of input.lots ?? []) if (l.executionId) add(l.finishedAt ?? l.startedAt ?? l.createdAt, l.machineId, price(l.executionId));
  return out;
}

/** A time zone as the browser names it (IANA), or UTC when it cannot be read. */
export function zoneOf(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw.length > 64) return 'UTC';
  try { dateTimeFormat('en-US', { timeZone: raw }); return raw; } catch { return 'UTC'; }
}
/* the wall clock of a zone at an instant, read as if it were UTC: the difference with the instant is the zone's offset then */
function wall(ms: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const { type, value } of dateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms))) {
    if (type !== 'literal') p[type] = Number(value);
  }
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}
/**
 * The instant the day began in that zone, `daysAgo` days before the day `now` falls in (0: today's midnight). Days are
 * the calendar's: across a change of hour one is 23 or 25 hours long, and midnight is still midnight.
 */
export function dayStart(now: number, zone: string, daysAgo = 0): number {
  /* the wall clock is read to the second: so is now, or its milliseconds would be taken for a part of the zone's offset */
  now = Math.floor(now / 1000) * 1000;
  const here = new Date(wall(now, zone));
  const target = Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), here.getUTCDate() - daysAgo);
  /* the instant whose wall clock is that midnight: guessed with the offset of now, then with the offset found there */
  let at = target - (wall(now, zone) - now);
  for (let i = 0; i < 3; i++) { const off = wall(at, zone) - at, next = target - off; if (next === at) break; at = next; }
  return at;
}

export interface CostWindow { usd: number; /** The same stretch one period earlier: yesterday up to this hour, the 7 (or 30) days before, up to this hour too. */ previous: number }
export interface FactoryCost {
  zone: string; now: string;
  /** When today began, and when it ends: the page reads again then, as the oldest day leaves the week and the month. */
  dayStart: string; dayEnd: string;
  /** Since midnight; the 6 whole days before and today; the 29 whole days before and today. */
  today: CostWindow; week: CostWindow; month: CostWindow;
}
/** How far back the spends are read to answer `costWindows`: the start of the 30 days before the month. */
export const costSince = (now: number, zone: string): number => dayStart(now, zone, 59);

/**
 * What was spent today, over the week and over the month, by the days of that zone: a window opens at a midnight and
 * runs to now, so a figure only grows through the day and steps down once, at midnight. Each is given with the same
 * stretch one period earlier, ending at this same hour of its last day: a morning is compared to a morning.
 */
export function costWindows(spends: Spend[], now: number, zone: string): FactoryCost {
  const start = (d: number) => dayStart(now, zone, d), today = start(0), elapsed = now - today;
  const sum = (from: number, to: number) => { let s = 0; for (const x of spends) { const t = Date.parse(x.at); if (t >= from && t <= to) s += x.costUsd; } return Math.round(s * 10_000) / 10_000; };
  const span = (days: number): CostWindow => ({ usd: sum(start(days - 1), now), previous: sum(start(2 * days - 1), start(days) + elapsed) });
  return {
    zone, now: new Date(now).toISOString(), dayStart: new Date(today).toISOString(), dayEnd: new Date(start(-1)).toISOString(),
    today: span(1), week: span(7), month: span(30),
  };
}
