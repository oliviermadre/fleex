/**
 * The conditions an arm reads from the clock, as the page needs them: `waited` (how long the ticket has stood where it
 * is) and `clock` (the days and hours the arm is open). Mirrors `conditions.ts` on the server, which decides.
 */
import type { ArmCondition, ArmField } from './types';

export const TIME_FIELD_LIST: ArmField[] = ['waited', 'clock'];
export const isTimeField = (f: ArmField): boolean => f === 'waited' || f === 'clock';

export const WEEK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];
export const DAY_LABEL: Record<WeekDay, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
export const ANY_DAY = '*';
export const UNITS = [{ value: 's', label: 'seconds' }, { value: 'm', label: 'minutes' }, { value: 'h', label: 'hours' }, { value: 'd', label: 'days' }] as const;
const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A duration as a condition writes it (`45m`), split for its two inputs; a blank one is in hours. */
export function readDuration(text: string | undefined): { n: string; unit: string } {
  const m = /^(\d*)(s|m|h|d)?$/.exec((text ?? '').trim().toLowerCase());
  return { n: m?.[1] ?? '', unit: m?.[2] ?? 'h' };
}
export function durationMs(text: string | undefined): number | null {
  const m = /^(\d{1,6})(s|m|h|d)$/.exec((text ?? '').trim().toLowerCase());
  if (!m) return null;
  const ms = Number(m[1]) * UNIT_MS[m[2]!]!;
  return ms > 0 && ms <= 366 * 86_400_000 ? ms : null;
}
/** `45m` as words: "45 minutes". */
export function durationWords(text: string | undefined): string {
  const { n, unit } = readDuration(text), name = { s: 'second', m: 'minute', h: 'hour', d: 'day' }[unit] ?? unit;
  return n ? `${n} ${name}${Number(n) === 1 ? '' : 's'}` : '…';
}

/** The browser's time zone: what a new clock condition starts with. */
export const localZone = (): string => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
export function validZone(tz: string): boolean {
  if (!tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export interface ClockWindow { days: WeekDay[]; from: string; to: string; tz: string }
/** A clock condition's four values, read: no day listed (or `*`) is every day. */
export function readClock(values: readonly string[]): ClockWindow {
  const [d = ANY_DAY, from = '09:00', to = '18:00', tz = 'UTC'] = values;
  const asked = d.split(',').map((x) => x.trim().toLowerCase());
  const days = d === ANY_DAY ? [...WEEK_DAYS] : WEEK_DAYS.filter((x) => asked.includes(x));
  return { days, from, to, tz };
}
export const writeClock = (w: ClockWindow): string[] => [w.days.length === 7 ? ANY_DAY : w.days.join(','), w.from, w.to, w.tz];

/** The days of a window in a few characters: "Mon–Fri", "Sat, Sun", "every day". */
export function daysWords(days: readonly WeekDay[]): string {
  if (days.length === 7) return 'every day';
  if (!days.length) return 'no day';
  const idx = days.map((d) => WEEK_DAYS.indexOf(d)), run = idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1);
  return run && days.length > 2 ? `${DAY_LABEL[days[0]!]}–${DAY_LABEL[days[days.length - 1]!]}` : days.map((d) => DAY_LABEL[d]).join(', ');
}
const hoursWords = (w: ClockWindow): string => (w.from === w.to ? 'all day' : `${w.from}–${w.to}`);

export function timeShort(c: ArmCondition): string {
  if (c.field === 'waited') return `⏱ ≥ ${c.values[0] ?? '…'}`;
  const w = readClock(c.values);
  return `${c.op === 'is_not' ? 'not ' : ''}${daysWords(w.days)} ${hoursWords(w)}`;
}
export function timeSentence(c: ArmCondition): string {
  if (c.field === 'waited') return `it has waited at least ${durationWords(c.values[0])}`;
  const w = readClock(c.values);
  return `the clock is ${c.op === 'is_not' ? 'outside' : 'inside'} ${daysWords(w.days)}, ${hoursWords(w)} (${w.tz})`;
}
/** A time condition the engine would drop: no duration yet, no day, an hour or a zone it cannot read. */
export function timeIncomplete(c: ArmCondition): boolean {
  if (c.field === 'waited') return durationMs(c.values[0]) === null;
  const w = readClock(c.values);
  return !w.days.length || !HOUR.test(w.from) || !HOUR.test(w.to) || !validZone(w.tz);
}

function wallClock(now: number, timeZone: string): { day: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: get('weekday').toLowerCase().slice(0, 3), minute: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}
const minuteOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Whether the clock is inside a window: one that shuts before it opens runs past midnight, and belongs to the day it opened on. */
export function inClockWindow(values: readonly string[], now: number): boolean {
  const [days = ANY_DAY, from = '00:00', to = '00:00', tz = 'UTC'] = values;
  if (!HOUR.test(from) || !HOUR.test(to) || !validZone(tz)) return false;
  const on = (d: string) => days === ANY_DAY || days.split(',').includes(d);
  const { day, minute } = wallClock(now, tz), a = minuteOf(from), b = minuteOf(to);
  if (a === b) return on(day);
  if (a < b) return on(day) && minute >= a && minute < b;
  const before = WEEK_DAYS[(WEEK_DAYS.indexOf(day as WeekDay) + 6) % 7]!;
  return (on(day) && minute >= a) || (on(before) && minute < b);
}
/** Whether a time condition holds; `since` is when the ticket came to stand where it is (without it, `waited` does not). */
export function evaluateTime(c: ArmCondition, now: number, since?: string | null): boolean {
  if (c.field === 'waited') {
    const need = durationMs(c.values[0]), from = since ? Date.parse(since) : NaN;
    return need !== null && Number.isFinite(from) && now - from >= need;
  }
  return inClockWindow(c.values, now) !== (c.op === 'is_not');
}
/** When the `waited` conditions of a list will all hold for a ticket standing since `since`; null when none is pending. */
export function waitedUntil(list: readonly ArmCondition[], since: string | null | undefined, now = Date.now()): number | null {
  const from = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(from)) return null;
  let at: number | null = null;
  for (const c of list) {
    if (c.field !== 'waited') continue;
    const need = durationMs(c.values[0]);
    if (need !== null && from + need > now) at = Math.max(at ?? 0, from + need);
  }
  return at;
}
/** How long is left, in a few characters: "1h 12m", "45s". */
export function leftWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m${s % 60 && s < 600 ? ` ${s % 60}s` : ''}`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)}m` : ''}`;
  return `${Math.floor(s / 86_400)}d${Math.floor((s % 86_400) / 3600) ? ` ${Math.floor((s % 86_400) / 3600)}h` : ''}`;
}
