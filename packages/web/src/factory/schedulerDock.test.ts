import { describe, it, expect } from 'vitest';
import { countdown, dayAt, schedulerDial, schedulerDock, slotLabel, outcomeWord } from './schedulerDock';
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

describe('the dial (piste B)', () => {
  const S: SchedulerState = { nextRunAt: '2026-11-30T03:00:00.000Z', upcoming: ['2026-11-30T03:00:00.000Z'], gap: null, paused: null, failures: 0, running: [], last: null, today: 0 };
  const at = Date.parse('2026-11-29T21:14:00.000Z'); // 22:14 in Paris, 5h46 before its 04:00
  it('counts down to the next slot and lays its slots on its day, in its zone', () => {
    const d = schedulerDial(M, S, at);
    expect(d).toMatchObject({ face: 'wait', big: '5:46:00', small: 'NEXT 04:00 · NO RUN YET', tone: 'plain' });
    expect(d.day!.slots).toEqual([4 / 24]);
    expect(d.day!.now).toBeCloseTo((22 + 14 / 60) / 24, 5);
    /* no run yet: the ring fills over the day before the slot */
    expect(d.ring).toBeCloseTo(1 - 5.7667 / 24, 3);
  });
  it('fills its ring from the last slot', () => {
    const last = { id: 'r', trigger: 'scheduled' as const, outcome: 'ticket' as const, dueAt: '2026-11-29T03:00:00.000Z', startedAt: '2026-11-29T03:00:02.000Z', finishedAt: null, ticketId: 't', reason: null };
    expect(schedulerDial(M, { ...S, last, today: 1 }, at)).toMatchObject({ small: 'NEXT 04:00 · 1 TICKET · TODAY 1' });
    expect(schedulerDial(M, { ...S, last }, Date.parse('2026-11-29T15:00:00.000Z')).ring).toBeCloseTo(0.5, 5);
  });
  it('shows a run by its clock, several by their number', () => {
    const running = [{ runId: 'a', trigger: 'scheduled' as const, startedAt: '2026-11-29T21:13:24.000Z' }];
    expect(schedulerDial(M, { ...S, running }, at)).toMatchObject({ face: 'run', big: '0:36', small: 'RUNNING · SINCE 22:13' });
    expect(schedulerDial(M, { ...S, running: [...running, { ...running[0]!, runId: 'b' }] }, at).big).toBe('RUNNING ×2');
  });
  it('sleeps off or not set up, and says a pause in red', () => {
    expect(schedulerDial({ ...M, on: false }, S, at)).toMatchObject({ face: 'off', big: 'OFF', ring: 0 });
    expect(schedulerDial(M, { ...S, gap: 'no persona' }, at)).toMatchObject({ face: 'gap', big: 'NOT SET UP', small: 'NO PERSONA' });
    expect(schedulerDial(M, { ...S, paused: { at: '', reason: null }, failures: 3 }, at)).toMatchObject({ face: 'paused', small: 'AFTER 3 FAILURES', tone: 'bad' });
    expect(schedulerDial({ ...M, on: false }, null, at).face).toBe('off');
  });
  it('counts days beyond one, and reads an older server without its slots', () => {
    expect(countdown(2 * 86_400_000 + 3_600_000)).toBe('2d 01:00:00');
    expect(schedulerDial(M, { ...S, upcoming: undefined }, at).day!.slots).toEqual([4 / 24]);
    expect(dayAt(Date.parse('2026-11-29T23:00:00.000Z'), 'Europe/Paris')).toBe(0);
  });
});
