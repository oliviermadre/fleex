import { describe, it, expect } from 'vitest';
import { schedulerDock, slotLabel, outcomeWord } from './schedulerDock';
import type { SchedulerSpec, SchedulerState } from './types';

const M: SchedulerSpec = { id: 'pm', kind: 'scheduler', x: 0, y: 0, w: 3, h: 3, name: 'PM', timezone: 'Europe/Paris', on: true };
const base: SchedulerState = { nextRunAt: '2026-11-30T03:00:00.000Z', gap: null, paused: null, failures: 0, running: [], last: null, today: 0 };
const NOW = Date.parse('2026-11-29T21:14:00Z'); // 22:14 in Paris

describe('the dock of a Scheduler (spec, section 5)', () => {
  it('shows the next slot in its zone, and NO RUN YET before the first run', () => {
    expect(schedulerDock(M, base, NOW)).toMatchObject({ lamp: 'ok', line1: 'NEXT 04:00', line2: 'NO RUN YET' });
  });

  it('names the day of a slot that is neither today nor tomorrow', () => {
    expect(slotLabel('2026-12-07T03:00:00.000Z', 'Europe/Paris', NOW)).toBe('MON 04:00');
  });

  it('counts the runs in flight, and keeps saying a slot was skipped because one still ran', () => {
    const running = [{ runId: 'a', trigger: 'run_now' as const, startedAt: '2026-11-29T21:12:00Z' }];
    expect(schedulerDock(M, { ...base, running }, NOW)).toMatchObject({ lamp: 'run', line1: 'RUNNING · 2:00', line2: 'STARTED 22:12' });
    const three = [...running, { ...running[0]!, runId: 'b' }, { ...running[0]!, runId: 'c' }];
    expect(schedulerDock(M, { ...base, running: three }, NOW).line1).toBe('RUNNING ×3');
    const skipped = { id: 's', trigger: 'scheduled' as const, outcome: 'skipped' as const, dueAt: '2026-11-30T03:00:00Z', startedAt: '', finishedAt: '', ticketId: null, reason: 'still running' };
    expect(schedulerDock(M, { ...base, running, last: skipped }, NOW).line2).toBe('SKIPPED 04:00: STILL RUNNING');
  });

  it('tells a pause from Off, and a Scheduler not set up from both (T9)', () => {
    expect(schedulerDock(M, { ...base, paused: { at: '', reason: 'x' } }, NOW)).toMatchObject({ line1: 'PAUSED', line2: 'PAUSED AFTER 3 FAILURES', tone2: 'bad' });
    expect(schedulerDock({ ...M, on: false }, base, NOW)).toMatchObject({ line1: 'OFF', dim: true, lamp: 'none' });
    expect(schedulerDock(M, { ...base, gap: 'no persona' }, NOW)).toMatchObject({ line1: 'NOT SET UP', dim: true });
  });

  it('says a catch-up ran late, and when it was due', () => {
    const last = { id: 'c', trigger: 'catch_up' as const, outcome: 'ticket' as const, dueAt: '2026-11-30T03:00:00Z', startedAt: '2026-11-30T06:12:00Z', finishedAt: '', ticketId: 't', reason: null };
    expect(schedulerDock(M, { ...base, last }, NOW)).toMatchObject({ line1: 'RAN LATE 07:12', line2: '(DUE 04:00) · 1 TICKET' });
  });

  it('words the outcome of each run', () => {
    expect(outcomeWord({ outcome: 'skipped', reason: 'floor limit', dueAt: null }, 'UTC')).toBe('SKIPPED FLOOR LIMIT');
    expect(outcomeWord({ outcome: 'nothing', reason: 'x', dueAt: null }, 'UTC')).toBe('NOTHING PROPOSED');
  });
});
