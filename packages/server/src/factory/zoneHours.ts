import { CronExpressionParser } from 'cron-parser';
import { assertTriggerValid } from '../domain/services/routine-schedule.js';
import type { Weekday, ZoneSlot } from './types.js';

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

const formatters = new Map<string, Intl.DateTimeFormat>();
/** The weekday (Monday = 0), hour and minute at instant `at`, on the wall clock of `tz`. */
function localParts(tz: string, at: number): { day: number; hour: number; minute: number } {
  let f = formatters.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); formatters.set(tz, f); }
  const parts = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { day: DAY_INDEX[parts['weekday']!]!, hour: Number(parts['hour']), minute: Number(parts['minute']) };
}

/** Whether the zone is open at `at` (ms): its grid (seven strings of 24 chars, Monday first, `1` = open) is green in `tz`. No grid: always open. */
export function isOpen(hours: string[] | undefined, tz: string, at: number): boolean {
  if (!hours) return true;
  const { day, hour } = localParts(tz, at);
  return hours[day]?.[hour] === '1';
}

/** The next instant after `at` where the zone opens or closes; null with no grid or when it never changes. */
export function nextChange(hours: string[] | undefined, tz: string, at: number): number | null {
  if (!hours) return null;
  const was = isOpen(hours, tz, at);
  // Walk from one local full hour to the next (zones at a half-hour offset have theirs at :30 UTC).
  let t = Math.floor(at / 60_000) * 60_000 + (60 - localParts(tz, at).minute) * 60_000;
  for (let i = 0; i <= 7 * 24; i++, t += HOUR) if (isOpen(hours, tz, t) !== was) return t;
  return null;
}

/** Instants of one slot, walking back from `at` (included) or forward from it (excluded), up to eight days; empty for an unreadable slot. */
function* slotInstants(slot: ZoneSlot, tz: string, at: number, dir: 'prev' | 'next'): Generator<number> {
  try {
    const it = CronExpressionParser.parse(slotCron(slot).trim(), { currentDate: new Date(dir === 'prev' ? at + 1000 : at), tz });
    for (let i = 0; i < 10_000; i++) {
      const t = (dir === 'prev' ? it.prev() : it.next()).toDate().getTime();
      if (dir === 'prev' ? t < at - SWEEP : t > at + SWEEP) return;
      yield t;
    }
  } catch { /* an unreadable slot gives nothing */ }
}

/** The most recent slot at or before `at` that fell in green; null if none within eight days. */
export function lastGreenSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let best: number | null = null;
  for (const slot of slots ?? []) {
    for (const t of slotInstants(slot, tz, at, 'prev')) {
      if (isOpen(hours, tz, t)) { if (best === null || t > best) best = t; break; }
    }
  }
  return best;
}

/** The most recent slot at or before `at`, if it fell in red and is more recent than the last green one. */
export function lastRedSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let latest: number | null = null;
  for (const slot of slots ?? []) {
    const t = slotInstants(slot, tz, at, 'prev').next().value;
    if (t !== undefined && (latest === null || t > latest)) latest = t;
  }
  if (latest === null || isOpen(hours, tz, latest)) return null;
  const green = lastGreenSlot(slots, hours, tz, at);
  return green === null || latest > green ? latest : null;
}

/** The first slot after `at` that will fall in green; null if none within eight days. */
export function nextGreenSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null {
  let best: number | null = null;
  for (const slot of slots ?? []) {
    for (const t of slotInstants(slot, tz, at, 'next')) {
      if (isOpen(hours, tz, t)) { if (best === null || t < best) best = t; break; }
    }
  }
  return best;
}

/** Why a slot cannot be used, in words; null when it can. */
export function slotError(slot: ZoneSlot, tz: string | undefined): string | null {
  if (!tz) return 'no time zone';
  try { assertTriggerValid({ kind: 'cron', cron: slotCron(slot), timezone: tz }); return null; } catch (err) { return err instanceof Error ? err.message : String(err); }
}
