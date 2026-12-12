import { describe, expect, it } from 'vitest';
import { costSince, costWindows, dayStart, spendsOf, zoneOf, type Spend } from '../../src/factory/cost.js';
import type { FactoryLotRow, FactoryRunRow, SchedulerRunRow } from '../../src/factory/types.js';

const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

describe('the day a zone is in', () => {
  it('starts at that zone\'s midnight, not UTC\'s', () => {
    /* 12 Dec 2026, 00:30 in Paris (UTC+1) is still the 11th in UTC */
    const now = at('2026-12-11T23:30:00Z');
    expect(iso(dayStart(now, 'Europe/Paris'))).toBe('2026-12-11T23:00:00.000Z');
    expect(iso(dayStart(now, 'UTC'))).toBe('2026-12-11T00:00:00.000Z');
    expect(iso(dayStart(now, 'America/New_York'))).toBe('2026-12-11T05:00:00.000Z');
    expect(iso(dayStart(now, 'Europe/Paris', 6))).toBe('2026-12-05T23:00:00.000Z');
    /* whatever the millisecond now is */
    expect(iso(dayStart(now + 987, 'Europe/Paris'))).toBe('2026-12-11T23:00:00.000Z');
    /* tomorrow's */
    expect(iso(dayStart(now, 'Europe/Paris', -1))).toBe('2026-12-12T23:00:00.000Z');
  });

  it('keeps midnight across a change of hour: the day is 23 or 25 hours long', () => {
    /* Paris goes to summer time on 29 March 2026 (02:00 → 03:00) and back on 25 October */
    const spring = at('2026-03-29T12:00:00Z');
    expect(iso(dayStart(spring, 'Europe/Paris'))).toBe('2026-03-28T23:00:00.000Z');
    expect(iso(dayStart(spring, 'Europe/Paris', -1))).toBe('2026-03-29T22:00:00.000Z');
    const autumn = at('2026-10-25T12:00:00Z');
    expect(iso(dayStart(autumn, 'Europe/Paris'))).toBe('2026-10-24T22:00:00.000Z');
    expect(iso(dayStart(autumn, 'Europe/Paris', -1))).toBe('2026-10-25T23:00:00.000Z');
    expect(iso(dayStart(autumn, 'Europe/Paris', 1))).toBe('2026-10-23T22:00:00.000Z');
  });

  it('reads a zone it does not know as UTC', () => {
    expect(zoneOf('Europe/Paris')).toBe('Europe/Paris');
    expect(zoneOf('Mars/Olympus')).toBe('UTC');
    expect(zoneOf(undefined)).toBe('UTC');
    expect(zoneOf('x'.repeat(80))).toBe('UTC');
  });
});

describe('what the factory spent', () => {
  const now = at('2026-12-12T14:00:00Z'), zone = 'Europe/Paris';       // 15:00 in Paris
  const spend = (when: string, costUsd: number): Spend => ({ at: when, machineId: 'm', costUsd });

  it('counts today from midnight, the week as 6 whole days and today, the month as 29 and today', () => {
    const c = costWindows([
      spend('2026-12-12T13:00:00Z', 1),        // today
      spend('2026-12-11T23:30:00Z', 2),        // today too: 00:30 in Paris
      spend('2026-12-11T22:30:00Z', 4),        // yesterday, 23:30 in Paris
      spend('2026-12-05T23:30:00Z', 8),        // the first day of the week, just after its midnight
      spend('2026-12-05T22:30:00Z', 16),       // the day before: out of the week, in the month
      spend('2026-11-12T23:30:00Z', 32),       // the first day of the month
      spend('2026-11-12T22:30:00Z', 64),       // out of the month
    ], now, zone);
    expect(c.today.usd).toBe(3);
    expect(c.week.usd).toBe(15);
    expect(c.month.usd).toBe(63);
    expect(c.dayStart).toBe('2026-12-11T23:00:00.000Z');
    expect(c.dayEnd).toBe('2026-12-12T23:00:00.000Z');
  });

  it('compares each with the same stretch one period earlier, up to this same hour', () => {
    const c = costWindows([
      spend('2026-12-11T10:00:00Z', 5),        // yesterday, before this hour
      spend('2026-12-11T20:00:00Z', 50),       // yesterday, after it: not in today's previous
      spend('2026-12-05T10:00:00Z', 7),        // 7 days ago, before this hour: the end of the week before
      spend('2026-12-05T20:00:00Z', 70),       // 7 days ago, after it: in no week
      spend('2026-11-29T23:30:00Z', 3),        // the first day of the week before
    ], now, zone);
    expect(c.today.previous).toBe(5);
    expect(c.week.usd).toBe(55);
    expect(c.week.previous).toBe(10);
    expect(c.month.previous).toBe(0);
  });

  it('reads far enough back for the month before', () => {
    expect(iso(costSince(now, zone))).toBe('2026-10-13T22:00:00.000Z');
  });
});

describe('the runs that cost', () => {
  const run = (over: Partial<FactoryRunRow>): FactoryRunRow => ({ id: 'r', ticketId: 't', floorId: 'f', machineId: 'st', machineName: 'St', executor: 'agent', status: 'completed', outcome: null, executionId: null, error: null, startedAt: '2026-12-11T22:50:00Z', finishedAt: '2026-12-11T23:10:00Z', ...over }) as FactoryRunRow;
  const exec = (id: string, costUsd: number | null, ticketId: string | null = null, startedAt = '2026-12-11T22:55:00Z') => ({ id, ticketId, startedAt, costUsd });

  it('are the stations\', the Schedulers\' and the zones\' agents\', each dated by its end, an execution priced once', () => {
    const sched = { id: 's1', floorId: 'f', machineId: 'sc', trigger: 'slot', outcome: 'ticket', dueAt: null, startedAt: '2026-12-10T04:00:00Z', finishedAt: '2026-12-10T04:05:00Z', ticketId: null, reason: null, executionId: 'e2', deliverableId: null } as unknown as SchedulerRunRow;
    const lot = { id: 'l1', floorId: 'f', machineId: 'zn', machineName: 'Zone', trigger: 'release', status: 'done', ticketIds: ['t'], dueAt: null, attempts: 1, createdAt: '2026-12-09T00:00:00Z', startedAt: '2026-12-09T01:00:00Z', finishedAt: '2026-12-09T01:02:00Z', executionId: 'e3', error: null, reply: null } as unknown as FactoryLotRow;
    const out = spendsOf({
      runs: [run({ id: 'r1', executionId: 'e1' }), run({ id: 'r2', executionId: 'e1' }), run({ id: 'r3', executor: 'exit', executionId: 'e9' }), run({ id: 'r4', executionId: 'e4', finishedAt: null }), run({ id: 'r5', executionId: 'free' })],
      schedulerRuns: [sched], lots: [lot],
      executions: [exec('e1', 0.42), exec('e2', 1.5), exec('e3', 0.08), exec('e4', 0.2), exec('e9', 9), exec('free', 0)],
      until: '2026-12-12T00:00:00Z',
    });
    expect(out).toEqual([
      { at: '2026-12-11T23:10:00Z', machineId: 'st', costUsd: 0.42 },
      /* still running: dated by its start */
      { at: '2026-12-11T22:50:00Z', machineId: 'st', costUsd: 0.2 },
      { at: '2026-12-10T04:05:00Z', machineId: 'sc', costUsd: 1.5 },
      { at: '2026-12-09T01:02:00Z', machineId: 'zn', costUsd: 0.08 },
    ]);
  });

  it('price a panel\'s run by its ticket\'s executions started during it', () => {
    const out = spendsOf({
      runs: [run({ executor: 'panel', ticketId: 't1' })],
      executions: [exec('a', 0.3, 't1'), exec('b', 0.2, 't1'), exec('late', 5, 't1', '2026-12-11T23:30:00Z'), exec('other', 7, 't2')],
      until: '2026-12-12T00:00:00Z',
    });
    expect(out).toEqual([{ at: '2026-12-11T23:10:00Z', machineId: 'st', costUsd: 0.5 }]);
  });
});
