/**
 * The Factory's statistics, from run rows alone: what each machine ran, how
 * long it took, how long a human was waited for, and what it cost.
 */
import { describe, it, expect } from 'vitest';
import { computeSeries, computeStats, computeStatsWithPrevious, defaultBucket, type ExecutionCost, type SeriesPoint } from '../../src/factory/stats.js';
import { mergeExitLogs, mergeSeries, mergeStats } from '../../src/factory/allFloors.js';
import type { FactoryLayout, FactoryRunRow, MachineSpec, SchedulerRunRow } from '../../src/factory/types.js';

const at = (hhmm: string) => `2026-11-15T${hhmm}:00.000Z`;
const SINCE = '2026-11-08T12:00:00.000Z', UNTIL = at('12:00');
const run = (id: string, over: Partial<FactoryRunRow> = {}): FactoryRunRow => ({
  id, ticketId: 't1', floorId: 'default', machineId: 'spec', machineName: 'Spec', executor: 'agent', status: 'completed',
  outcome: 'ok', executionId: null, error: null, startedAt: at('09:00'), finishedAt: at('09:10'), ...over,
});
const exec = (id: string, costUsd: number | null, over: Partial<ExecutionCost> = {}): ExecutionCost => ({ id, ticketId: 't1', startedAt: at('09:00'), costUsd, ...over });
const layout: FactoryLayout = { w: 10, h: 10, machines: [{ id: 'spec', kind: 'station', x: 0, y: 0, w: 3, h: 3, name: 'Spec writer', exec: 'agent', outcomes: ['ok'], cap: 8 } as MachineSpec] };
const stats = (runs: FactoryRunRow[], executions: ExecutionCost[] = []) => computeStats({ runs, executions, layout, since: SINCE, until: UNTIL, days: 7 });
const of = (s: ReturnType<typeof stats>, id: string) => s.machines.find((m) => m.machineId === id)!;

describe('computeStats', () => {
  it('is empty on a floor that has not run', () => {
    const s = stats([]);
    expect(s.machines).toEqual([]);
    expect(s.totals).toEqual({ runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null, humanMs: 0 });
  });

  it('counts runs, failures and outcomes per machine, and averages the time of finished runs', () => {
    const s = stats([
      run('r1', { finishedAt: at('09:10') }),
      run('r2', { ticketId: 't2', outcome: 'rework', startedAt: at('10:00'), finishedAt: at('10:30') }),
      run('r3', { ticketId: 't3', status: 'failed', outcome: null, error: 'boom', startedAt: at('11:00'), finishedAt: at('11:02') }),
      run('r4', { ticketId: 't4', status: 'running', outcome: null, startedAt: at('11:50'), finishedAt: null }),
    ]);
    const m = of(s, 'spec');
    expect(m).toMatchObject({ name: 'Spec writer', onFloor: true, runs: 4, completed: 2, failed: 1, questions: 0, outcomes: { ok: 1, rework: 1 } });
    expect(m.avgRunMs).toBe(14 * 60_000);   // (10 + 30 + 2) / 3, the run in flight does not count
    expect(m.avgHumanMs).toBeNull();
    expect(s.totals).toMatchObject({ runs: 4, failed: 1 });
  });

  it('prices a run by its execution, once', () => {
    const s = stats(
      [run('r1', { executionId: 'e1' }), run('r2', { ticketId: 't2', executionId: 'e2', startedAt: at('10:00'), finishedAt: at('10:05') }), run('r3', { ticketId: 't3', executionId: 'gone' })],
      [exec('e1', 0.4), exec('e2', 1.25, { ticketId: 't2' }), exec('other', 9, { startedAt: at('09:05') })],
    );
    expect(of(s, 'spec').costUsd).toBe(1.65);
    expect(s.totals.costUsd).toBe(1.65);
  });

  it('counts at an exit the items archived there with the tickets it shipped, not as shipped tickets', () => {
    const s = computeStats({ runs: [run('x1', { machineId: 'out', executor: 'exit', outcome: 'shipped' })], executions: [], layout, since: SINCE, until: UNTIL, days: 7, exitItems: [{ machineId: 'out' }, { machineId: 'out' }, { machineId: null }] });
    expect(s.exits).toEqual({ out: 3 });
    expect(s.totals.shipped).toBe(1);
  });

  it('prices a visit to an item by its execution, which has no ticket', () => {
    const s = stats([run('v1', { ticketId: 'item-1', executionId: 'e9' })], [exec('e9', 0.3, { ticketId: null })]);
    expect(of(s, 'spec')).toMatchObject({ runs: 1, costUsd: 0.3 });
  });

  it('a panel run also takes the executions its personas started while it ran', () => {
    const s = stats(
      [
        run('p1', { machineId: 'panel', machineName: 'Review panel', executor: 'panel', executionId: 'synth', startedAt: at('09:00'), finishedAt: at('09:20') }),
        run('r2', { executionId: 'later', startedAt: at('10:00'), finishedAt: at('10:05') }),
      ],
      [exec('synth', 0.5, { startedAt: at('09:15') }), exec('alice', 0.2, { startedAt: at('09:01') }), exec('bob', 0.3, { startedAt: at('09:02') }), exec('later', 2, { startedAt: at('10:00') }), exec('elsewhere', 7, { ticketId: 't9', startedAt: at('09:05') })],
    );
    expect(of(s, 'panel')).toMatchObject({ costUsd: 1, onFloor: false, name: 'Review panel' });
    expect(of(s, 'spec').costUsd).toBe(2);
    expect(s.machines.map((m) => m.machineId)).toEqual(['spec', 'panel']);   // costliest first
  });

  it('a gate’s human time is how long the decision took; an undecided one runs until now', () => {
    const gate = { machineId: 'gate', machineName: 'Go / no go', executor: 'human_gate' as const };
    const s = stats([
      run('g1', { ...gate, outcome: 'approve', startedAt: at('09:00'), finishedAt: at('10:00') }),
      run('g2', { ...gate, ticketId: 't2', status: 'needs_review', outcome: null, startedAt: at('11:30'), finishedAt: null }),
    ]);
    const m = of(s, 'gate');
    expect(m).toMatchObject({ runs: 2, humanWaits: 2, humanMs: 90 * 60_000, avgHumanMs: 45 * 60_000, avgRunMs: null, outcomes: { approve: 1 } });
    expect(s.totals.humanMs).toBe(90 * 60_000);
  });

  it('a question waits for a human from the moment it is asked to the next run of the ticket', () => {
    const s = stats([
      run('q1', { status: 'question', outcome: null, startedAt: at('09:00'), finishedAt: at('09:05') }),
      run('q2', { startedAt: at('09:35'), finishedAt: at('09:40') }),
      run('q3', { ticketId: 't2', status: 'question', outcome: null, startedAt: at('11:00'), finishedAt: at('11:10') }),
    ]);
    const m = of(s, 'spec');
    expect(m).toMatchObject({ runs: 3, questions: 2, humanWaits: 2 });
    expect(m.humanMs).toBe((30 + 50) * 60_000);   // answered after 30 min; the other still waits at 12:00
    expect(s.totals.questions).toBe(2);
  });

  it('counts shipments and their lead time apart from the machines', () => {
    const s = stats([
      run('x1', { machineId: 'out', machineName: 'Exit', executor: 'exit', outcome: 'shipped', startedAt: at('08:00'), finishedAt: at('10:00') }),
      run('x2', { ticketId: 't2', machineId: 'out', machineName: 'Exit', executor: 'exit', outcome: 'shipped', startedAt: at('07:00'), finishedAt: at('11:00') }),
      run('r1'),
    ]);
    expect(s.totals).toMatchObject({ shipped: 2, avgLeadMs: 3 * 3_600_000, runs: 1 });
    expect(s.machines.map((m) => m.machineId)).toEqual(['spec']);
  });

  it('says how many tickets left by each exit: the counter an exit carries on the floor', () => {
    const ship = (id: string, machineId: string) => run(id, { ticketId: id, machineId, machineName: 'Exit', executor: 'exit', outcome: 'shipped' });
    const s = stats([ship('x1', 'out'), ship('x2', 'out'), ship('x3', 'archive'), run('r1')]);
    expect(s.exits).toEqual({ out: 2, archive: 1 });
    expect(s.totals.shipped).toBe(3);
    expect(stats([run('r1')]).exits).toEqual({});
  });

  it('leaves what an exit cancelled out of Shipped and the lead time, but counts it on its exit (an older run, no outcome, shipped)', () => {
    const left = (id: string, machineId: string, outcome: string | null, from: string, to: string) => run(id, { ticketId: id, machineId, machineName: 'Exit', executor: 'exit', outcome, startedAt: at(from), finishedAt: at(to) });
    const s = stats([
      left('x1', 'out', 'shipped', '08:00', '10:00'), left('x2', 'out', null, '08:00', '12:00'), left('x3', 'out', 'shipped', '08:00', '11:00'),
      left('c1', 'bin', 'cancelled', '00:00', '12:00'), left('c2', 'out', 'cancelled', '00:00', '12:00'),
    ]);
    expect(s.totals).toMatchObject({ shipped: 3, avgLeadMs: 3 * 3_600_000 });
    expect(s.exits).toEqual({ out: 4, bin: 1 });
    expect(s.machines).toEqual([]);
  });

  it('counts a Scheduler as a machine: its runs, failures and cost; slots skipped or missed ran nothing (CA-20)', () => {
    const sched = (id: string, outcome: SchedulerRunRow['outcome'], executionId: string | null, over: Partial<SchedulerRunRow> = {}): SchedulerRunRow => ({
      id, floorId: 'default', machineId: 'pm', trigger: 'scheduled', outcome, dueAt: null, startedAt: at('04:00'), finishedAt: at('04:04'), ticketId: null, reason: null, executionId, deliverableId: null, ...over,
    });
    const withPm: FactoryLayout = { ...layout, machines: [...layout.machines, { id: 'pm', kind: 'scheduler', x: 5, y: 0, w: 3, h: 3, name: 'Fleex PM' } as MachineSpec] };
    const s = computeStats({
      runs: [run('r1', { executionId: 'e1' })], layout: withPm, since: SINCE, until: UNTIL, days: 7,
      executions: [exec('e1', 1), exec('s1', 0.4, { ticketId: null }), exec('s2', 0.1, { ticketId: null })],
      schedulerRuns: [sched('a', 'ticket', 's1'), sched('b', 'failed', 's2'), sched('c', 'skipped', null), sched('d', 'missed', null), sched('e', 'nothing', null, { finishedAt: at('04:02') })],
    });
    expect(of(s, 'pm')).toMatchObject({ name: 'Fleex PM', onFloor: true, executor: 'agent', runs: 3, completed: 2, failed: 1, costUsd: 0.5, outcomes: { ticket: 1, failed: 1, nothing: 1 } });
    expect(of(s, 'pm').avgRunMs).toBe(Math.round((4 + 4 + 2) / 3 * 60_000));
    /* what the factory spent includes what its Schedulers spent */
    expect(s.totals).toMatchObject({ runs: 4, failed: 1, costUsd: 1.5 });
  });
});

describe('the period before (a trend on each total)', () => {
  const NOW = Date.parse(UNTIL), H = 3_600_000, D = 24 * H;
  const iso = (ms: number) => new Date(ms).toISOString();
  /** A run started `from` ago and finished `to` ago (null: still running). */
  const ago = (id: string, from: number, to: number | null, over: Partial<FactoryRunRow> = {}) => run(id, { ticketId: id, startedAt: iso(NOW - from), finishedAt: to === null ? null : iso(NOW - to), ...over });
  const both = (runs: FactoryRunRow[], more: Partial<Parameters<typeof computeStatsWithPrevious>[0]> = {}) => computeStatsWithPrevious({ runs, executions: [], layout, now: NOW, days: 7, ...more });

  it('counts each run in the week it ran: three days ago now, ten days ago the week before (CA1)', () => {
    const s = both([ago('now', 3 * D, 3 * D - H), ago('before', 10 * D, 10 * D - H), ago('too-old', 15 * D, 15 * D - H)]);
    expect(s.totals.runs).toBe(1);
    expect(s.previous).toMatchObject({ runs: 1 });
    expect(Object.keys(s.previous!).sort()).toEqual(Object.keys(s.totals).sort());
  });

  it('counts a run across the boundary in both weeks, as each counts what started or finished in it; one of day 8 in the week before only (CA2)', () => {
    const s = both([ago('across', 7 * D + H, 7 * D - H), ago('day8', 8 * D, 8 * D - H)]);
    expect(s.totals.runs).toBe(1);
    expect(s.previous!.runs).toBe(2);
  });

  it('gives the current period exactly what it gave alone, the rows of the week before left out (CA3)', () => {
    const rows = [
      ago('a', 2 * D, 2 * D - H, { executionId: 'e1' }), ago('b', 7 * D + H, 7 * D - H, { status: 'failed', outcome: null }),
      ago('c', 9 * D, 9 * D - H, { executionId: 'e2' }), ago('x', 3 * D, 2 * D, { machineId: 'out', executor: 'exit', outcome: 'shipped' }),
      ago('g', 1 * D, null, { machineId: 'gate', executor: 'human_gate', status: 'running', outcome: null }),
    ];
    const executions = [exec('e1', 0.5, { ticketId: 'a' }), exec('e2', 2, { ticketId: 'c' })];
    const exitItems = [{ machineId: 'out', archivedAt: iso(NOW - D) }, { machineId: 'out', archivedAt: iso(NOW - 9 * D) }];
    const schedulerRuns = [{ startedAt: iso(NOW - D) }, { startedAt: iso(NOW - 8 * D) }].map((r, i) => ({ id: `s${i}`, floorId: 'default', machineId: 'sched', ticketId: null, executionId: null, outcome: 'nothing', reason: null, finishedAt: null, ...r }) as unknown as SchedulerRunRow);
    const s = both(rows, { executions, exitItems, schedulerRuns });
    const since = iso(NOW - 7 * D);
    const alone = computeStats({ runs: rows.filter((r) => r.startedAt >= since || (r.finishedAt ?? '') >= since), executions, layout, since, until: UNTIL, days: 7, exitItems: exitItems.slice(0, 1), schedulerRuns: schedulerRuns.slice(0, 1) });
    const { previous, ...current } = s;
    expect(current).toEqual(alone);
    expect(previous).toMatchObject({ runs: 3, costUsd: 2, shipped: 0, failed: 1 });
  });

  it('bounds what a gate still undecided waited, in the week before, to the end of that week, not to now', () => {
    const s = both([ago('g', 8 * D, null, { machineId: 'gate', executor: 'human_gate', status: 'running', outcome: null })]);
    expect(s.previous!.humanMs).toBe(D);
  });
});

describe('the whole factory (?floor=all)', () => {
  const totals = (over: Partial<ReturnType<typeof stats>['totals']>) => ({ runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null, humanMs: 0, ...over });
  const floor = (machineId: string, t: Partial<ReturnType<typeof stats>['totals']>, exits: Record<string, number> = {}) => ({ since: SINCE, until: UNTIL, days: 7, machines: [{ ...of(stats([run('r1')]), 'spec'), machineId }], totals: totals(t), exits });

  it('adds the floors up, weighs the mean lead time by what each shipped, and says the floor of each machine', () => {
    const s = mergeStats([
      { floorId: 'default', floor: 'Home', value: floor('a', { runs: 3, failed: 1, costUsd: 1.5, shipped: 1, avgLeadMs: 1000, humanMs: 10 }, { 'out-a': 2 }) },
      { floorId: 'f-1', floor: 'Dev', value: floor('b', { runs: 2, questions: 1, costUsd: 0.5, shipped: 3, avgLeadMs: 3000, humanMs: 5 }, { 'out-b': 4 }) },
      { floorId: 'f-2', floor: 'Idle', value: floor('c', {}) },
    ], 7, SINCE, UNTIL);
    expect(s.totals).toEqual({ runs: 5, failed: 1, questions: 1, costUsd: 2, shipped: 4, avgLeadMs: 2500, humanMs: 15 });
    expect(s.machines.map((m) => [m.machineId, m.floorId, m.floor])).toEqual([['a', 'default', 'Home'], ['b', 'f-1', 'Dev'], ['c', 'f-2', 'Idle']]);
    expect(s.exits).toEqual({ 'out-a': 2, 'out-b': 4 });
  });

  it('adds up the period before by the same rule: 2 and 3 shipped in 1h and 2h are 5 in 1h36m (CA5)', () => {
    const s = mergeStats([
      { floorId: 'default', floor: 'Home', value: { ...floor('a', {}), previous: totals({ runs: 4, shipped: 2, avgLeadMs: 3_600_000 }) } },
      { floorId: 'f-1', floor: 'Dev', value: { ...floor('b', {}), previous: totals({ runs: 1, shipped: 3, avgLeadMs: 7_200_000 }) } },
    ], 7, SINCE, UNTIL);
    expect(s.previous).toEqual(totals({ runs: 5, shipped: 5, avgLeadMs: 96 * 60_000 }));
  });

  it('gives no period before when a floor does not give it: a part of the factory would be a false comparison', () => {
    const s = mergeStats([
      { floorId: 'default', floor: 'Home', value: { ...floor('a', {}), previous: totals({ runs: 4 }) } },
      { floorId: 'f-1', floor: 'Dev', value: floor('b', {}) },
    ], 7, SINCE, UNTIL);
    expect(s.previous).toBeUndefined();
  });

  it('has no lead time when nothing shipped anywhere', () => {
    expect(mergeStats([{ floorId: 'default', floor: 'Home', value: floor('a', {}) }], 7, SINCE, UNTIL).totals.avgLeadMs).toBeNull();
  });

  it('lists what left by every exit of every floor, the latest first', () => {
    const ticket = (machineId: string, shippedAt: string) => ({ machineId, ticketId: machineId, displayId: 1, title: 't', type: '', priority: '', boardId: null, status: 'done', archived: false, tags: [], handedAt: at('08:00'), shippedAt, outcome: 'shipped' as const });
    const log = mergeExitLogs([
      { floorId: 'default', floor: 'Home', value: { machineId: null, days: 7, since: SINCE, exits: [{ machineId: 'x', name: 'Out', onFloor: true }], tickets: [ticket('x', at('09:00'))], items: [] } },
      { floorId: 'f-1', floor: 'Dev', value: { machineId: null, days: 7, since: SINCE, exits: [{ machineId: 'y', name: 'Out', onFloor: true }], tickets: [ticket('y', at('10:00'))], items: [] } },
    ], 7, SINCE);
    expect(log.exits).toEqual([{ machineId: 'x', name: 'Out', onFloor: true, floorId: 'default', floor: 'Home' }, { machineId: 'y', name: 'Out', onFloor: true, floorId: 'f-1', floor: 'Dev' }]);
    expect(log.tickets.map((t) => t.machineId)).toEqual(['y', 'x']);
  });
});

describe('the series: the period bucket by bucket (the production graph)', () => {
  const H = 3_600_000, D = 24 * H;
  const iso = (ms: number) => new Date(ms).toISOString();
  const series = (runs: FactoryRunRow[], over: Partial<Parameters<typeof computeSeries>[0]> = {}) =>
    computeSeries({ runs, executions: [], layout, since: '2026-12-01T10:00:00.000Z', until: '2026-12-08T10:00:00.000Z', bucket: 'day', ...over });
  const sum = (s: SeriesPoint[], k: 'shipped' | 'runs' | 'failed' | 'costUsd' | 'humanMs') => s.reduce((n, p) => n + p[k], 0);

  it('cuts 7 days by the UTC day: 8 buckets when the window straddles 8 days, each at midnight, every one there even empty', () => {
    const s = series([]);
    expect(s.map((p) => p.t)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08'].map((d) => `2026-12-${d}T00:00:00.000Z`));
    /* an empty bucket is 0 everywhere, with no lead time */
    expect(s[3]).toEqual({ t: '2026-12-04T00:00:00.000Z', shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null });
    /* a window starting on midnight has 7 days and the day `until` falls in */
    expect(series([], { since: '2026-12-01T00:00:00.000Z', until: '2026-12-07T23:59:00.000Z' })).toHaveLength(7);
  });

  it('cuts by the hour and by the ISO week (Monday 00:00 UTC)', () => {
    const hours = series([], { since: '2026-12-07T10:30:00.000Z', until: '2026-12-08T10:30:00.000Z', bucket: 'hour' });
    expect(hours).toHaveLength(25);
    expect(hours[0]!.t).toBe('2026-12-07T10:00:00.000Z');
    const weeks = series([], { since: iso(Date.parse('2026-12-08T10:00:00.000Z') - 90 * D), until: '2026-12-08T10:00:00.000Z', bucket: 'week' });
    expect(weeks.length).toBeGreaterThanOrEqual(13);
    expect(weeks.length).toBeLessThanOrEqual(14);
    for (const p of weeks) { expect(new Date(p.t).getUTCDay()).toBe(1); expect(p.t.endsWith('T00:00:00.000Z')).toBe(true); }
  });

  it('counts a run whole in the bucket it started in: one across midnight in the first day only (CA3)', () => {
    const s = series([run('r1', { startedAt: '2026-12-02T23:59:59.000Z', finishedAt: '2026-12-03T00:00:30.000Z', status: 'failed', outcome: null })]);
    expect(s[1]).toMatchObject({ t: '2026-12-02T00:00:00.000Z', runs: 1, failed: 1 });
    expect(s[2]).toMatchObject({ runs: 0, failed: 0 });
  });

  it('counts a run started before the period in its first bucket, and a shipment on the day it reached its exit (CA4)', () => {
    const s = series([
      run('early', { startedAt: '2026-12-01T09:00:00.000Z', finishedAt: '2026-12-01T10:30:00.000Z' }),
      run('x1', { machineId: 'out', executor: 'exit', outcome: 'shipped', startedAt: '2026-12-02T08:00:00.000Z', finishedAt: '2026-12-03T10:00:00.000Z' }),
    ]);
    expect(s[0]).toMatchObject({ runs: 1 });
    expect(s[1]).toMatchObject({ shipped: 0 });
    expect(s[2]).toMatchObject({ t: '2026-12-03T00:00:00.000Z', shipped: 1, avgLeadMs: 26 * H });
  });

  it('a bucket\'s lead time is the mean of what shipped in it: 1h and 3h make 2h (CA6)', () => {
    const ship = (id: string, from: string) => run(id, { ticketId: id, machineId: 'out', executor: 'exit', outcome: 'shipped', startedAt: from, finishedAt: '2026-12-05T12:00:00.000Z' });
    expect(series([ship('a', '2026-12-05T11:00:00.000Z'), ship('b', '2026-12-05T09:00:00.000Z')])[4]).toMatchObject({ shipped: 2, avgLeadMs: 2 * H });
  });

  it('adds up to the totals, whatever crosses a boundary: a panel, a gate, a question answered the next day, a Scheduler, a cancelled exit (CA5)', () => {
    const NOW = Date.parse('2026-12-08T10:00:00.000Z');
    const runs = [
      run('a1', { ticketId: 'a', executionId: 'ea', startedAt: '2026-12-02T23:50:00.000Z', finishedAt: '2026-12-03T00:10:00.000Z' }),
      run('q1', { ticketId: 'q', status: 'question', outcome: 'question', executionId: 'eq', startedAt: '2026-12-03T22:00:00.000Z', finishedAt: '2026-12-03T23:00:00.000Z' }),
      run('q2', { ticketId: 'q', executionId: 'eq2', startedAt: '2026-12-04T09:00:00.000Z', finishedAt: '2026-12-04T09:30:00.000Z' }),
      run('q3', { ticketId: 'u', status: 'question', outcome: 'question', startedAt: '2026-12-07T08:00:00.000Z', finishedAt: '2026-12-07T08:05:00.000Z' }),
      run('p1', { ticketId: 'p', machineId: 'panel', executor: 'panel', executionId: 'synth', startedAt: '2026-12-05T23:55:00.000Z', finishedAt: '2026-12-06T00:20:00.000Z' }),
      run('g1', { ticketId: 'g', machineId: 'gate', executor: 'human_gate', outcome: 'approve', startedAt: '2026-12-05T10:00:00.000Z', finishedAt: '2026-12-06T10:00:00.000Z' }),
      run('g2', { ticketId: 'h', machineId: 'gate', executor: 'human_gate', status: 'running', outcome: null, startedAt: '2026-12-08T09:00:00.000Z', finishedAt: null }),
      run('f1', { ticketId: 'f', status: 'interrupted', outcome: null, startedAt: '2026-12-01T09:00:00.000Z', finishedAt: '2026-12-01T11:00:00.000Z' }),
      run('x1', { ticketId: 'a', machineId: 'out', executor: 'exit', outcome: 'shipped', startedAt: '2026-12-03T01:00:00.000Z', finishedAt: '2026-12-04T01:00:00.000Z' }),
      run('x2', { ticketId: 'c', machineId: 'bin', executor: 'exit', outcome: 'cancelled', startedAt: '2026-12-03T01:00:00.000Z', finishedAt: '2026-12-04T01:00:00.000Z' }),
    ];
    const executions = [
      exec('ea', 0.33333, { ticketId: 'a' }), exec('eq', 0.1, { ticketId: 'q' }), exec('eq2', 0.2, { ticketId: 'q' }),
      exec('synth', 0.5, { ticketId: 'p', startedAt: '2026-12-06T00:15:00.000Z' }), exec('alice', 0.25, { ticketId: 'p', startedAt: '2026-12-05T23:56:00.000Z' }),
      exec('s1', 0.07777, { ticketId: null }),
    ];
    const schedulerRuns = [{ id: 's1', floorId: 'default', machineId: 'pm', trigger: 'scheduled', outcome: 'failed', dueAt: null, startedAt: '2026-12-06T04:00:00.000Z', finishedAt: '2026-12-06T04:01:00.000Z', ticketId: null, reason: null, executionId: 's1', deliverableId: null } as SchedulerRunRow];
    const full = computeStatsWithPrevious({ runs, executions, layout, now: NOW, days: 7, schedulerRuns, bucket: 'day' });
    const s = full.series!;
    expect(full.bucket).toBe('day');
    expect(s).toHaveLength(8);
    expect(sum(s, 'shipped')).toBe(full.totals.shipped);
    expect(sum(s, 'runs')).toBe(full.totals.runs);
    expect(sum(s, 'failed')).toBe(full.totals.failed);
    expect(Math.abs(sum(s, 'costUsd') - full.totals.costUsd)).toBeLessThanOrEqual(0.0001);
    expect(Math.abs(sum(s, 'humanMs') - full.totals.humanMs)).toBeLessThanOrEqual(1);
    /* the question's wait, which ends the next day, stays with the run that asked; the panel's personas with the panel */
    expect(s[2]!.humanMs).toBe(10 * H);
    expect(s[4]).toMatchObject({ t: '2026-12-05T00:00:00.000Z', costUsd: 0.75 });
    expect(full.totals).toMatchObject({ shipped: 1, failed: 2 });
  });

  it('gives no series unless a bucket is asked: the stats stay what they were for an older caller', () => {
    const s = computeStatsWithPrevious({ runs: [], executions: [], layout, now: Date.parse(UNTIL), days: 7 });
    expect(s.series).toBeUndefined();
    expect(s.bucket).toBeUndefined();
  });

  it('cuts by the hour up to 2 days, by the day up to 60, by the week beyond', () => {
    expect([1, 2, 7, 30, 60, 90].map(defaultBucket)).toEqual(['hour', 'hour', 'day', 'day', 'day', 'week']);
  });
});

describe('the whole factory\'s series (?floor=all)', () => {
  const H = 3_600_000, J1 = '2026-12-01T00:00:00.000Z', J2 = '2026-12-02T00:00:00.000Z';
  const point = (t: string, over: Partial<SeriesPoint> = {}): SeriesPoint => ({ t, shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null, ...over });
  const totals = { runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null, humanMs: 0 };
  const floor = (series?: SeriesPoint[]) => ({ since: SINCE, until: UNTIL, days: 7, machines: [], totals, exits: {}, ...(series ? { bucket: 'day' as const, series } : {}) });

  it('merges the floors bucket by bucket by their start, adding counts and weighing the lead time by what shipped (CA7)', () => {
    const s = mergeStats([
      { floorId: 'a', floor: 'A', value: floor([point(J1, { shipped: 2, avgLeadMs: H, costUsd: 0.1, runs: 1 })]) },
      { floorId: 'b', floor: 'B', value: floor([point(J1, { shipped: 1, avgLeadMs: 4 * H, costUsd: 0.2 }), point(J2, { shipped: 3, avgLeadMs: H })]) },
    ], 7, SINCE, UNTIL);
    expect(s.bucket).toBe('day');
    expect(s.series).toEqual([point(J1, { shipped: 3, avgLeadMs: 2 * H, costUsd: 0.3, runs: 1 }), point(J2, { shipped: 3, avgLeadMs: H })]);
    expect(mergeSeries([[point(J2)], [point(J1)]]).map((p) => p.t)).toEqual([J1, J2]);
  });

  it('gives no series when a floor gives none: part of the factory would be a false graph', () => {
    const s = mergeStats([{ floorId: 'a', floor: 'A', value: floor([point(J1, { shipped: 2 })]) }, { floorId: 'b', floor: 'B', value: floor() }], 7, SINCE, UNTIL);
    expect(s.series).toBeUndefined();
    expect(s.bucket).toBeUndefined();
  });
});
