import type { SchedulerRun, SchedulerSpec, SchedulerState, SchedulerTrigger } from './types';

/** How a Scheduler's lamp is lit: off, set up and waiting, at work, waiting on something, or in trouble. */
export type SchedulerLamp = 'none' | 'ok' | 'run' | 'warn' | 'bad';
export interface SchedulerDockLines { lamp: SchedulerLamp; line1: string; line2: string; tone2: 'plain' | 'warn' | 'bad'; dim: boolean }

/** `HH:MM` in a zone. */
export function hhmm(iso: string, tz: string | undefined): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
const day = (iso: string, tz: string | undefined) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' }).format(new Date(iso));
/** `04:00` today or tomorrow, `MON 04:00` beyond. */
export function slotLabel(iso: string, tz: string | undefined, now: number): string {
  const d = day(iso, tz), today = day(new Date(now).toISOString(), tz), tomorrow = day(new Date(now + 86_400_000).toISOString(), tz);
  if (d === today || d === tomorrow) return hhmm(iso, tz);
  const wd = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', weekday: 'short' }).format(new Date(iso)).toUpperCase();
  return `${wd} ${hhmm(iso, tz)}`;
}
const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const TRIGGER_LABEL: Record<SchedulerTrigger, string> = { scheduled: 'Scheduled', run_now: 'Run now', catch_up: 'Catch-up' };

/** What a finished run says on the dock: `1 TICKET`, `NOTHING PROPOSED`, `RUN FAILED`… */
export function outcomeWord(r: Pick<SchedulerRun, 'outcome' | 'reason' | 'dueAt'>, tz: string | undefined): string {
  if (r.outcome === 'ticket') return '1 TICKET';
  if (r.outcome === 'nothing') return 'NOTHING PROPOSED';
  if (r.outcome === 'failed') return 'RUN FAILED';
  if (r.outcome === 'missed') return 'MISSED';
  if (r.outcome === 'skipped') {
    const why = r.reason === 'still running' ? `${r.dueAt ? `${hhmm(r.dueAt, tz)}: ` : ''}STILL RUNNING` : r.reason === 'floor limit' ? 'FLOOR LIMIT' : r.reason === 'Factory halted' ? 'FACTORY HALTED' : (r.reason ?? '').toUpperCase();
    return `SKIPPED ${why}`.trim();
  }
  return 'RUNNING';
}

/** The dock's two lines and its lamp (spec, section 5). */
export function schedulerDock(m: SchedulerSpec, s: SchedulerState | null | undefined, now: number): SchedulerDockLines {
  const tz = m.timezone;
  if (!s) return { lamp: 'none', line1: m.on ? 'ON' : 'OFF', line2: '', tone2: 'plain', dim: !m.on };
  const running = s.running;
  if (running.length) {
    const first = running.reduce((a, b) => (a.startedAt < b.startedAt ? a : b));
    const skipped = s.last?.outcome === 'skipped' && s.last.reason === 'still running' ? outcomeWord(s.last, tz) : null;
    return running.length === 1
      ? { lamp: 'run', line1: `RUNNING · ${clock(now - Date.parse(first.startedAt))}`, line2: skipped ?? `STARTED ${hhmm(first.startedAt, tz)}`, tone2: skipped ? 'warn' : 'plain', dim: false }
      : { lamp: 'run', line1: `RUNNING ×${running.length}`, line2: skipped ?? `SINCE ${hhmm(first.startedAt, tz)}`, tone2: skipped ? 'warn' : 'plain', dim: false };
  }
  if (s.paused) return { lamp: 'warn', line1: 'PAUSED', line2: 'PAUSED AFTER 3 FAILURES', tone2: 'bad', dim: false };
  if (s.gap) return { lamp: 'none', line1: 'NOT SET UP', line2: '', tone2: 'plain', dim: true };
  if (!m.on) return { lamp: 'none', line1: 'OFF', line2: '', tone2: 'plain', dim: true };
  const next = s.nextRunAt ? `NEXT ${slotLabel(s.nextRunAt, tz, now)}` : 'NEXT —';
  const last = s.last;
  if (!last) return { lamp: 'ok', line1: next, line2: 'NO RUN YET', tone2: 'plain', dim: false };
  if (last.trigger === 'catch_up' && last.outcome !== 'skipped') {
    return { lamp: 'ok', line1: `RAN LATE ${hhmm(last.startedAt, tz)}`, line2: `(DUE ${last.dueAt ? hhmm(last.dueAt, tz) : '—'}) · ${outcomeWord(last, tz)}`, tone2: last.outcome === 'failed' ? 'bad' : 'plain', dim: false };
  }
  if (last.outcome === 'ticket') return { lamp: 'ok', line1: next, line2: `1 TICKET · TODAY ${s.today}`, tone2: 'plain', dim: false };
  if (last.outcome === 'skipped') return { lamp: 'warn', line1: next, line2: outcomeWord(last, tz), tone2: 'warn', dim: false };
  if (last.outcome === 'failed') return { lamp: 'bad', line1: next, line2: 'RUN FAILED', tone2: 'bad', dim: false };
  return { lamp: 'ok', line1: next, line2: `LAST · ${outcomeWord(last, tz)}`, tone2: 'plain', dim: false };
}

/** What the dial of a Scheduler's dock shows: off, not set up, waiting for its next slot, at work, or paused. */
export type SchedulerFace = 'off' | 'gap' | 'wait' | 'run' | 'paused';
export interface SchedulerDial {
  face: SchedulerFace;
  /** The big line: the time left to the next slot, the run's clock, OFF, PAUSED… */
  big: string;
  /** The line under it, in the tone `tone`. */
  small: string;
  tone: 'plain' | 'warn' | 'bad';
  /** How full its ring is, from the last slot (0) to the next (1). */
  ring: number;
  /** Its day, in its time zone: where now stands and where its slots of the next 24 hours fall, each from 0 (midnight) to 1. */
  day: { now: number; slots: number[] } | null;
}

/** Where `ms` falls in its day, in a zone: 0 at midnight, 1 at the next one. */
export function dayAt(ms: number, tz: string | undefined): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(ms));
  const n = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return ((n('hour') % 24) * 3600 + n('minute') * 60 + n('second')) / 86_400;
}

/** `2:14:05` to the next slot, `2d 04:10:00` beyond a day. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return d ? `${d}d ${p(h)}:${p(m)}:${p(ss)}` : `${h}:${p(m)}:${p(ss)}`;
}

/** The dial of a Scheduler's dock (piste B): its face, its two lines, its ring and its day. */
export function schedulerDial(m: SchedulerSpec, s: SchedulerState | null | undefined, now: number): SchedulerDial {
  const tz = m.timezone, lines = schedulerDock(m, s, now);
  const off = (face: SchedulerFace, big: string, small: string, tone: SchedulerDial['tone'] = 'plain'): SchedulerDial => ({ face, big, small, tone, ring: 0, day: null });
  if (!s) return m.on ? off('wait', 'ON', '') : off('off', 'OFF', 'NOTHING RUNS AT ITS SLOTS');
  const slots = (s.upcoming?.length ? s.upcoming : s.nextRunAt ? [s.nextRunAt] : []).map((iso) => dayAt(Date.parse(iso), tz));
  const day = slots.length ? { now: dayAt(now, tz), slots } : null;
  if (s.running.length) {
    const first = s.running.reduce((a, b) => (a.startedAt < b.startedAt ? a : b));
    const big = s.running.length === 1 ? clock(now - Date.parse(first.startedAt)) : `RUNNING ×${s.running.length}`;
    return { face: 'run', big, small: lines.tone2 === 'warn' ? lines.line2 : `RUNNING · SINCE ${hhmm(first.startedAt, tz)}`, tone: lines.tone2 === 'warn' ? 'warn' : 'plain', ring: 0, day };
  }
  if (s.paused) return off('paused', 'PAUSED', `AFTER ${Math.max(s.failures, 3)} FAILURES`, 'bad');
  if (s.gap) return off('gap', 'NOT SET UP', s.gap.toUpperCase());
  if (!m.on) return off('off', 'OFF', 'NOTHING RUNS AT ITS SLOTS');
  if (!s.nextRunAt) return { face: 'wait', big: 'NEXT —', small: lines.line2, tone: lines.tone2, ring: 0, day };
  const next = Date.parse(s.nextRunAt), up = s.upcoming ?? [];
  const lastAt = s.last ? Date.parse(s.last.dueAt ?? s.last.startedAt) : NaN;
  /* the ring fills from the last slot; with none known, from one period before the next (the gap between its next two slots, or a day) */
  const from = lastAt < next && next - lastAt < 7 * 86_400_000 ? lastAt : next - (up.length > 1 ? Date.parse(up[1]!) - Date.parse(up[0]!) : 86_400_000);
  const ring = Math.min(1, Math.max(0, (now - from) / (next - from)));
  const small = lines.line1.startsWith('RAN LATE') ? `${lines.line1} ${lines.line2}` : `NEXT ${slotLabel(s.nextRunAt, tz, now)}${lines.line2 ? ` · ${lines.line2.replace(/^LAST · /, '')}` : ''}`;
  const tone = lines.line1.startsWith('RAN LATE') && lines.tone2 !== 'bad' ? 'warn' : lines.tone2;
  return { face: 'wait', big: countdown(next - now), small, tone, ring, day };
}
