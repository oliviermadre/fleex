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
