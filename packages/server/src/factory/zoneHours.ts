import { CronExpressionParser } from 'cron-parser';
import { assertTriggerValid } from '../domain/services/routine-schedule.js';
import type { Weekday, ZoneSlot } from './types.js';
import { dateTimeFormat } from '../domain/services/date-time-format.js';

const CRON_DAY: Record<Weekday, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** A slot as a cron expression (weekdays as cron reads them, Sunday being 0). */
export function slotCron(slot: ZoneSlot): string {
  if (slot.kind === 'cron') return slot.cron;
  if (slot.kind === 'every') return `0 */${slot.hours} * * *`;
  const [h, m] = slot.time.split(':').map(Number);
  const dows = slot.days?.length ? slot.days.map((d) => CRON_DAY[d]).sort((a, b) => a - b).join(',') : '*';
  return `${m} ${h} * * ${dows}`;
}

const DAY_INDEX: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const HOUR = 3_600_000;
const SWEEP = 8 * 24 * HOUR;

const formatters = new Map<string, Intl.DateTimeFormat | null>();
/** The formatter of `tz`, or null for a time zone this runtime does not know (cached either way). */
function formatterOf(tz: string): Intl.DateTimeFormat | null {
  let f = formatters.get(tz);
  if (f === undefined) {
    try { f = dateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { f = null; }
    formatters.set(tz, f);
  }
  return f;
}
/** Whether this runtime knows the time zone `tz`. */
export const knownTimeZone = (tz: string): boolean => formatterOf(tz) !== null;
/** The weekday (Monday = 0), hour and minute at instant `at`, on the wall clock of a known formatter. */
function localParts(f: Intl.DateTimeFormat, at: number): { day: number; hour: number; minute: number } {
  const parts = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { day: DAY_INDEX[parts['weekday']!]!, hour: Number(parts['hour']), minute: Number(parts['minute']) };
}

/**
 * Whether the zone is open at `at` (ms): its grid (seven strings of 24 chars, Monday first, `1` = open) is green in `tz`.
 * No grid: always open. An unknown time zone is read as open too: a stored zone with a bad `timezone` must not make
 * the engine throw on every tick (the zone is reported as not set up elsewhere).
 */
export function isOpen(hours: string[] | undefined, tz: string, at: number): boolean {
  if (!hours) return true;
  const f = formatterOf(tz);
  if (!f) return true;
  const { day, hour } = localParts(f, at);
  return hours[day]?.[hour] === '1';
}

/** The next instant after `at` where the zone opens or closes; null with no grid, an unknown time zone, or when it never changes. */
export function nextChange(hours: string[] | undefined, tz: string, at: number): number | null {
  const f = hours ? formatterOf(tz) : null;
  if (!hours || !f) return null;
  const was = isOpen(hours, tz, at);
  // Walk from one local full hour to the next (zones at a half-hour offset have theirs at :30 UTC).
  let t = Math.floor(at / 60_000) * 60_000 + (60 - localParts(f, at).minute) * 60_000;
  for (let i = 0; i <= 7 * 24; i++, t += HOUR) if (isOpen(hours, tz, t) !== was) return t;
  return null;
}

/** The start of the red stretch holding `t` (a red instant), not looking back before `limit`. */
function stretchStart(hours: string[], tz: string, t: number, limit: number): number {
  let b = Math.floor(t / 60_000) * 60_000 - localParts(formatterOf(tz)!, t).minute * 60_000;
  while (b > limit && !isOpen(hours, tz, b - HOUR)) b -= HOUR;
  return b;
}

/**
 * Instants of one slot, walking back from `at` (included) or forward from it (excluded), up to eight days. With
 * `greenOnly`, an occurrence in red makes the walk jump to the end of the red stretch (forward) or past its start
 * (backward) instead of stepping through its occurrences, so a minute-level cron over a closed zone stays cheap.
 * Empty for an unreadable slot.
 */
function* slotInstants(slot: ZoneSlot, hours: string[] | undefined, tz: string, at: number, dir: 'prev' | 'next', greenOnly: boolean): Generator<number> {
  try {
    const cron = slotCron(slot).trim();
    const limit = dir === 'prev' ? at - SWEEP : at + SWEEP;
    const seeded = (seed: number) => CronExpressionParser.parse(cron, { currentDate: new Date(seed), tz });
    let it = seeded(dir === 'prev' ? at + 1000 : at);
    for (let i = 0; i < 2000; i++) { // a guard: the jumps keep the real count tiny
      const t = (dir === 'prev' ? it.prev() : it.next()).toDate().getTime();
      if (dir === 'prev' ? t < limit : t > limit) return;
      if (greenOnly && hours && !isOpen(hours, tz, t)) {
        const jump = dir === 'prev' ? stretchStart(hours, tz, t, limit) : nextChange(hours, tz, t);
        if (jump === null) return;
        it = seeded(dir === 'prev' ? jump : jump - 1000);
        continue;
      }
      yield t;
    }
  } catch { /* an unreadable slot gives nothing */ }
}

/** The most recent slot at or before `at` that fell in green; null if none within eight days. */
export function lastGreenSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let best: number | null = null;
  for (const slot of slots ?? []) {
    const t = slotInstants(slot, hours, tz, at, 'prev', true).next().value;
    if (t !== undefined && (best === null || t > best)) best = t;
  }
  return best;
}

/** The most recent slot at or before `at`, if it fell in red (then it is newer than any green one). */
export function lastRedSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let latest: number | null = null;
  for (const slot of slots ?? []) {
    const t = slotInstants(slot, hours, tz, at, 'prev', false).next().value;
    if (t !== undefined && (latest === null || t > latest)) latest = t;
  }
  return latest !== null && !isOpen(hours, tz, latest) ? latest : null;
}

/** The first slot after `at` that will fall in green; null if none within eight days. */
export function nextGreenSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let best: number | null = null;
  for (const slot of slots ?? []) {
    const t = slotInstants(slot, hours, tz, at, 'next', true).next().value;
    if (t !== undefined && (best === null || t < best)) best = t;
  }
  return best;
}

/** Why a slot cannot be used, in words; null when it can. */
export function slotError(slot: ZoneSlot, tz: string | undefined): string | null {
  if (!tz) return 'no time zone';
  try { assertTriggerValid({ kind: 'cron', cron: slotCron(slot), timezone: tz }); return null; } catch (err) { return err instanceof Error ? err.message : String(err); }
}
