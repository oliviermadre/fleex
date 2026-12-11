import { describe, expect, it, vi } from 'vitest';
import { FloorScene, GAIN_S, LINGER_S, runFrom, TALLY_S, type DockView, type ExitView, type StationView, type ZoneView } from './scene';
import { LEGACY_PACE } from './pace';
import type { ViewState } from './renderer';
import type { FactoryLayout, FactoryTicket, MachineSpec } from './types';

const layout = (...machines: MachineSpec[]): FactoryLayout => ({ version: 2, w: 0, h: 0, machines });
const ticket = (id: string, machineId: string | null, phase: FactoryTicket['phase'], more: Partial<FactoryTicket> = {}): FactoryTicket => ({
  ticketId: id, machineId, info: null, x: 0, y: 0, phase, p: 0.5, fx: 1, fy: 0, outcome: '', released: false, since: '2026-01-01T00:00:00Z', runId: null, note: '', handedAt: '2026-01-01T00:00:00Z', ...more,
});
const state = (L: FactoryLayout, tickets: FactoryTicket[], more: Partial<ViewState> = {}): ViewState => ({
  layout: L, tickets, arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null, ...more,
});

const agent: MachineSpec = { id: 's', kind: 'station', x: 2, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 };
const belt = (id: string, x: number, y: number): MachineSpec => ({ id, kind: 'belt', x, y, w: 1, h: 1, dir: 0 });
const exitBox: MachineSpec = { id: 'x', kind: 'exit', x: 4, y: 0, w: 3, h: 3 };

describe('the scene', () => {
  it('eases a ticket towards where it now is, instead of letting it jump there', () => {
    const sc = new FloorScene(), L = layout(agent), st = state(L, [ticket('t', 's', 'wait')]);
    sc.build(st, 1 / 60);
    const first = { ...sc.shown.get('t')! };
    /* it is moved to the floor, far away: one frame later it has only started going */
    sc.build(state(L, [ticket('t', null, 'loose', { x: 40, y: 30 })]), 1 / 60);
    const next = sc.shown.get('t')!;
    expect(next.x).toBeGreaterThan(first.x);
    expect(next.x).toBeLessThan(40);
  });

  it('puts a station\'s tickets in its places and says which ones run', () => {
    const sc = new FloorScene(), S = sc.build(state(layout(agent), [ticket('a', 's', 'running'), ticket('b', 's', 'wait')]), 1 / 60);
    const v = S.boxes.find((b): b is StationView => b.kind === 'station')!;
    expect(v.places.map((p) => p.t?.mark)).toEqual(['run', 'wait']);
    expect(v.lamp).toBe('on');
  });

  it('turns the ring of a ticket an agent launched by hand works on, though its station is not running it (#955)', () => {
    const agentRun = { executionId: 'm1', startedAt: '' };
    const sc = new FloorScene(), S = sc.build(state(layout(agent), [ticket('a', 's', 'wait', { agentRun }), ticket('b', 's', 'wait')]), 1 / 60);
    const v = S.boxes.find((b): b is StationView => b.kind === 'station')!;
    expect(v.places.map((p) => p.t?.mark)).toEqual(['run', 'wait']);
  });

  it('sees a ticket that was on its way into an exit leave by it, and counts it', () => {
    const sc = new FloorScene(), L = layout(belt('b', 3, 1), exitBox), exits = { x: 4 };
    sc.build(state(L, [ticket('t', 'b', 'belt', { p: 0.9 })], { exits }), 1 / 60);
    const S = sc.build(state(L, [], { exits }), 1 / 60);
    expect(S.leaving).toHaveLength(1);
    expect((S.boxes.find((b) => b.kind === 'exit') as ExitView).count).toBe(5);
  });

  it('counts a ticket put down on an exit by hand as soon as it leaves, from where it stood', () => {
    const sc = new FloorScene(), L = layout(agent, { ...exitBox, x: 8 }), exits = { x: 4 };
    sc.build(state(L, [ticket('t', 's', 'wait')], { exits }), 1 / 60);
    sc.handOver('t', 'x');
    const S = sc.build(state(L, [], { exits }), 1 / 60);
    expect(S.leaving).toHaveLength(1);
    expect((S.boxes.find((b) => b.kind === 'exit') as ExitView).count).toBe(5);
  });

  it('keeps what it saw leave until stats computed after it come, and lets the stats drop what grew older than the period', () => {
    const sc = new FloorScene(), L = layout(belt('b', 3, 1), exitBox), count = (S: ReturnType<FloorScene['build']>) => (S.boxes.find((b) => b.kind === 'exit') as ExitView).count;
    const before = { exits: { x: 4 }, exitsAt: '2026-12-02T10:00:00Z' };
    sc.build(state(L, [ticket('t', 'b', 'belt', { p: 0.9 })], { ...before, now: '2026-12-02T10:00:30Z' }), 1 / 60);
    expect(count(sc.build(state(L, [], { ...before, now: '2026-12-02T10:00:31Z' }), 1 / 60))).toBe(5);
    /* stats from the cache, computed before it left: it is still counted on top */
    expect(count(sc.build(state(L, [], { exits: { x: 4 }, exitsAt: '2026-12-02T10:00:00Z' }), 1 / 60))).toBe(5);
    expect(count(sc.build(state(L, [], { exits: { x: 3 }, exitsAt: '2026-12-02T10:00:20Z' }), 1 / 60))).toBe(4);
    /* computed after: it is in them, and one older than the period went out of them at the same time */
    expect(count(sc.build(state(L, [], { exits: { x: 4 }, exitsAt: '2026-12-02T10:01:30Z' }), 1 / 60))).toBe(4);
  });

  it('keeps what left by an exit while another floor is shown: that floor\'s stats say nothing of it', () => {
    const sc = new FloorScene(), L = layout(belt('b', 3, 1), exitBox), other = layout({ ...exitBox, id: 'y' }), count = (S: ReturnType<FloorScene['build']>, id: string) => (S.boxes.find((b) => b.kind === 'exit' && b.m.id === id) as ExitView).count;
    const here = { exits: { x: 4 }, exitsAt: '2026-12-02T10:00:00Z' };
    sc.build(state(L, [ticket('t', 'b', 'belt', { p: 0.9 })], { ...here, now: '2026-12-02T10:00:30Z' }), 1 / 60);
    expect(count(sc.build(state(L, [], { ...here, now: '2026-12-02T10:00:31Z' }), 1 / 60), 'x')).toBe(5);
    /* another floor, with stats of its own computed after the ticket left: nothing of it there */
    expect(count(sc.build(state(other, [], { exits: { y: 2 }, exitsAt: '2026-12-02T10:01:30Z' }), 1 / 60), 'y')).toBe(2);
    /* back, with stats from the cache, computed before it left: still counted on top; then fresh ones hold it */
    expect(count(sc.build(state(L, [], here), 1 / 60), 'x')).toBe(5);
    expect(count(sc.build(state(L, [], { exits: { x: 5 }, exitsAt: '2026-12-02T10:02:00Z' }), 1 / 60), 'x')).toBe(5);
  });

  it('forgets a hand that put a ticket down on an exit once the ticket is taken back otherwise', () => {
    const sc = new FloorScene(), L = layout(agent, { ...exitBox, x: 8 }), exits = { x: 4 };
    sc.build(state(L, [ticket('t', 's', 'wait')], { exits }), 1 / 60);
    sc.handOver('t', 'x');
    const now = Date.now(), spy = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    const S = sc.build(state(L, [], { exits }), 1 / 60);
    spy.mockRestore();
    expect(S.leaving).toHaveLength(0);
    expect((S.boxes.find((b) => b.kind === 'exit') as ExitView).count).toBe(4);
  });

  it('keeps nothing of a ticket that was taken back from the floor', () => {
    const sc = new FloorScene(), L = layout(agent);
    sc.build(state(L, [ticket('t', 's', 'wait')]), 1 / 60);
    const S = sc.build(state(L, []), 1 / 60);
    expect(sc.shown.has('t')).toBe(false);
    expect(S.leaving).toHaveLength(0);
  });

  it('stands still while the floor is stopped', () => {
    const sc = new FloorScene(), L = layout(agent);
    sc.build(state(L, []), 0.5);
    sc.build(state(L, [], { halted: true }), 0.5);
    expect(sc.clock).toBe(0.5);
  });

  it('keeps the belts turning on a floor at rest: nothing moves on it, they still turn', () => {
    const sc = new FloorScene(), L = layout(agent, belt('b', 0, 1)), st = state(L, [ticket('t', 's', 'wait')]);
    sc.build(st, 1 / 30);
    let S = sc.build(st, 1 / 30);
    for (let k = 0; k < 90; k++) S = sc.build(st, 1 / 30);
    expect(S.moving).toBe(false);
    expect(sc.build(st, 1 / 30).turn).toBeGreaterThan(S.turn);
    expect(S.turn).toBeCloseTo(S.clock, 6);
  });

  it('says the floor moves while a ticket rides a belt, and a moment after: its belts turn', () => {
    const sc = new FloorScene(), L = layout(belt('a', 0, 0), belt('b', 1, 0)), at = (id: string, p: number) => state(L, [ticket('t', id, 'belt', { p })]);
    sc.build(at('a', 0.1), 1 / 60);
    const S = sc.build(at('b', 0.5), 1 / 30);
    expect(S.moving).toBe(true);
    expect(S.turn).toBeGreaterThan(0);
    /* it has stopped at the end of the line: the floor still counts as moving for a moment, then no longer */
    let last = S;
    for (let k = 0; k < 200; k++) last = sc.build(at('b', 0.5), 1 / 30);
    expect(last.moving).toBe(false);
    expect(LINGER_S).toBeGreaterThan(0.5);
  });

  it('says the floor moves while an arm swings, and while a ticket slides to where it now is', () => {
    const arm: MachineSpec = { id: 'arm', kind: 'arm', x: 7, y: 1, w: 1, h: 1, dir: 0 } as MachineSpec;
    const sc = new FloorScene(), L = layout(agent, arm);
    sc.build(state(L, []), 1 / 30);
    expect(sc.build(state(L, [], { arms: new Map([['arm', { p: 0.2, state: 'carry' }]]), armAge: 0.1, pace: LEGACY_PACE }), 1 / 30).moving).toBe(true);
    const other = new FloorScene();
    other.build(state(L, [ticket('t', 's', 'wait')]), 1 / 30);
    expect(other.build(state(L, [ticket('t', null, 'loose', { x: 40, y: 30 })]), 1 / 30).moving).toBe(true);
  });

  it('keeps the belts still on a floor that is stopped, whatever is moved by hand on it', () => {
    const sc = new FloorScene(), L = layout(agent);
    sc.build(state(L, [ticket('t', 's', 'wait')], { halted: true }), 1 / 30);
    const S = sc.build(state(L, [ticket('t', null, 'loose', { x: 40, y: 30 })], { halted: true }), 1 / 30);
    expect(S.moving).toBe(true);
    expect(S.turn).toBe(0);
  });
});

describe('a webhook on the floor', () => {
  const hook: MachineSpec = { id: 'w', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Projet A', identifier: 'projet-a' };
  const dock = (m: MachineSpec, more: Partial<ViewState>, tickets: FactoryTicket[] = []) => new FloorScene().build(state(layout(m), tickets, more), 1 / 60).boxes.find((b): b is DockView => b.kind === 'dock')!;

  it('is a dock that holds two tickets and counts the rest, as a desk (piled-up)', () => {
    const v = dock(hook, {}, ['a', 'b', 'c', 'd'].map((id) => ticket(id, 'w', 'zone', { released: true })));
    expect(v.held).toHaveLength(2);
    expect(v.more).toBe(2);
    expect(v.noArm).toBe(true);
    /* they stand above RECEIVED and REFUSED (the bottom 0.6 tile of the dock), which piled-up tickets hid */
    for (const p of v.held) expect(p.y + p.s).toBeLessThan(hook.y + hook.h - 0.6);
  });

  it('shows its 24-hour counters, and what keeps calls out: no key, paused', () => {
    expect(dock(hook, { webhooks: { w: { hasKey: false, received24h: 12, refused24h: 7 } } }).hook).toMatchObject({ received: 12, refused: 7, noKey: true, paused: false });
    expect(dock({ ...hook, off: true } as MachineSpec, { webhooks: { w: { hasKey: true, received24h: 0, refused24h: 0 } } }).hook).toMatchObject({ noKey: false, paused: true });
    /* a server that says nothing of webhooks: no NO KEY that may not be true */
    expect(dock(hook, {}).hook?.noKey).toBe(false);
  });
});

describe('a GitHub Intake on the floor', () => {
  const gh: MachineSpec = { id: 'g', kind: 'github', x: 0, y: 0, w: 3, h: 3, name: 'Support / TMA', project: { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' } };
  const dock = (more: Partial<ViewState>, tickets: FactoryTicket[] = []) => new FloorScene().build(state(layout(gh), tickets, more), 1 / 60).boxes.find((b): b is DockView => b.kind === 'dock')!;
  const v = { started: true, lastPullAt: null, lastPullOk: null, lastError: null, rateLimitedUntil: null, nextPullAt: null, pulling: false, created24h: 3, skipped24h: 1, import: null };

  it('is a dock that holds its tickets above its counters, as a webhook, and carries what the server says of it', () => {
    const d = dock({ githubIntakes: { g: v } }, ['a', 'b', 'c'].map((id) => ticket(id, 'g', 'zone', { released: true })));
    expect(d.gh).toEqual({ view: v });
    expect(d.held).toHaveLength(2);
    expect(d.more).toBe(1);
    for (const p of d.held) expect(p.y + p.s).toBeLessThan(gh.y + gh.h - 0.6);
    expect(dock({}).gh).toEqual({ view: null });
  });
});

describe('a « +N » over an exit a ticket leaves by', () => {
  const exitOf = (S: ReturnType<FloorScene['build']>, id = 'x') => S.boxes.find((b): b is ExitView => b.kind === 'exit' && b.m.id === id)!;
  const L = layout(belt('b', 3, 1), exitBox, { ...exitBox, id: 'y', x: 10 });
  /* a ticket rides into the exit, then leaves the floor */
  const leave = (sc: FloorScene, id: string, exits?: Record<string, number>, lay = L) => {
    sc.build(state(lay, [ticket(id, 'b', 'belt', { p: 0.9 })], { exits }), 1 / 60);
    return sc.build(state(lay, [], { exits }), 1 / 60);
  };
  const wait = (sc: FloorScene, s: number, exits?: Record<string, number>, lay = L) => sc.build(state(lay, [], { exits }), s);

  it('rises over the exit the ticket left by, and over no other: the delivery is seen where it happened', () => {
    const S = leave(new FloorScene(), 't');
    expect(exitOf(S).gains).toEqual([{ n: 1, k: expect.any(Number), neutral: false }]);
    expect(exitOf(S, 'y').gains).toEqual([]);
  });

  it('shows nothing for a ticket taken back without passing an exit: only what leaves by one counts', () => {
    const sc = new FloorScene(), L2 = layout(agent, { ...exitBox, x: 8 });
    sc.build(state(L2, [ticket('t', 's', 'wait')]), 1 / 60);
    const S = sc.build(state(L2, []), 1 / 60);
    expect(exitOf(S).gains).toEqual([]);
    expect(exitOf(S).pulse).toBeNull();
  });

  it('rises for a ticket put down on an exit by hand, as for one carried there', () => {
    const sc = new FloorScene(), L2 = layout(agent, { ...exitBox, x: 8 });
    sc.build(state(L2, [ticket('t', 's', 'wait')]), 1 / 60);
    sc.handOver('t', 'x');
    expect(exitOf(sc.build(state(L2, []), 1 / 60)).gains.map((g) => g.n)).toEqual([1]);
  });

  it('adds tickets that leave close together to one « +N » instead of piling texts up', () => {
    const sc = new FloorScene();
    leave(sc, 'a');
    wait(sc, 0.3);
    expect(exitOf(leave(sc, 'b')).gains.map((g) => g.n)).toEqual([2]);
  });

  it('starts a new « +1 » for a ticket that leaves after the burst is over', () => {
    const sc = new FloorScene();
    leave(sc, 'a');
    wait(sc, 0.5);
    expect(exitOf(leave(sc, 'b')).gains.map((g) => g.n)).toEqual([1, 1]);
  });

  it('goes once its time is up, and so does the swell of the count: nothing is left to animate', () => {
    const sc = new FloorScene(), exits = { x: 4 };
    leave(sc, 't', exits);
    for (let k = 0; k < 5; k++) wait(sc, 0.25, exits);
    const S = wait(sc, 1 / 60, exits);
    expect(GAIN_S).toBeLessThan(1.25);
    expect(exitOf(S).gains).toEqual([]);
    expect(exitOf(S).pulse).toBeNull();
  });

  it('goes at once with its exit when the exit is taken off the floor', () => {
    const sc = new FloorScene();
    leave(sc, 't');
    const S = sc.build(state(layout(belt('b', 3, 1), { ...exitBox, id: 'y', x: 10 }), []), 1 / 60);
    expect(S.boxes.some((b) => b.kind === 'exit' && b.gains.length)).toBe(false);
    /* it does not come back if the exit is put back */
    expect(exitOf(sc.build(state(L, []), 1 / 60)).gains).toEqual([]);
  });

  it('is neutral over an exit that cancels: an annulment is counted, not celebrated', () => {
    const bin = layout(belt('b', 3, 1), { ...exitBox, status: 'cancelled' } as MachineSpec);
    expect(exitOf(leave(new FloorScene(), 't', undefined, bin)).gains[0]!.neutral).toBe(true);
  });

  it('swells the count in the very frame it grows, then lets it be', () => {
    const sc = new FloorScene(), exits = { x: 11 };
    const S = leave(sc, 't', exits);
    expect(exitOf(S).count).toBe(12);
    expect(exitOf(S).pulse).toBeGreaterThanOrEqual(0);
    expect(exitOf(S).pulse).toBeLessThan(1);
    expect(exitOf(wait(sc, 0.35, exits)).pulse).toBeNull();
  });

  it('does not swell a count that is not known, but still shows what left', () => {
    const S = leave(new FloorScene(), 't');
    expect(exitOf(S).count).toBeNull();
    expect(exitOf(S).pulse).toBeNull();
    expect(exitOf(S).gains).toHaveLength(1);
  });

  it('keeps the floor moving while a « +N » rises, though nothing else moves', () => {
    const sc = new FloorScene(), L2 = layout(agent, { ...exitBox, x: 8 });
    sc.build(state(L2, [ticket('t', 's', 'wait')]), 1 / 60);
    sc.handOver('t', 'x');
    sc.build(state(L2, []), 1 / 60);
    const S = sc.build(state(L2, []), 1.1);
    expect(exitOf(S).gains).toHaveLength(1);
    expect(S.moving).toBe(true);
  });
});

describe('a zone\'s count', () => {
  const todo: MachineSpec = { id: 'z', kind: 'zone', x: 0, y: 0, w: 4, h: 4, name: 'TODO', status: 'todo' } as MachineSpec;
  const zoneOf = (S: ReturnType<FloorScene['build']>, id = 'z') => S.boxes.find((b): b is ZoneView => b.kind === 'zone' && b.m.id === id)!;
  const inZone = (n: number) => Array.from({ length: n }, (_, i) => ticket(`t${i}`, 'z', 'zone'));

  it('does not run nor swell when the floor is first shown: a count seen for the first time did not change', () => {
    const S = new FloorScene().build(state(layout(todo), inZone(3)), 1 / 60);
    expect(zoneOf(S).stock).toBe(3);
    expect(zoneOf(S).tally).toBeUndefined();
  });

  it('runs from what it showed to the new stock and swells once, when a ticket comes in between two snapshots', () => {
    const sc = new FloorScene(), L = layout(todo);
    sc.build(state(L, []), 1 / 60);
    const S = sc.build(state(L, inZone(1)), 1 / 60);
    expect(zoneOf(S).tally).toEqual({ from: 0, k: 0, pulse: 0 });
    /* the floor keeps being drawn while it runs */
    expect(S.moving).toBe(true);
    /* past the swell, still running; past the run, settled */
    expect(zoneOf(sc.build(state(L, inZone(1)), 0.32)).tally?.pulse).toBeNull();
    expect(zoneOf(sc.build(state(L, inZone(1)), TALLY_S)).tally).toBeUndefined();
  });

  it('runs down as well: a ticket leaving the zone is news too', () => {
    const sc = new FloorScene(), L = layout(todo);
    sc.build(state(L, inZone(1)), 1 / 60);
    expect(zoneOf(sc.build(state(L, []), 1 / 60)).tally?.from).toBe(1);
  });

  it('forgets a zone of a floor no longer shown: back on it, its count does not run from what it was then', () => {
    const sc = new FloorScene(), A = layout(todo), B = layout({ ...todo, id: 'other' } as MachineSpec);
    sc.build(state(A, inZone(1)), 1 / 60);
    sc.build(state(B, []), 1 / 60);
    expect(zoneOf(sc.build(state(A, inZone(4)), 1 / 60)).tally).toBeUndefined();
  });
});

describe('a zone and its rules (piste A)', () => {
  const zoneOf = (S: ReturnType<FloorScene['build']>) => S.boxes.find((b): b is ZoneView => b.kind === 'zone')!;
  const hours = Array.from({ length: 7 }, (_, d) => (d < 4 ? '0'.repeat(9) + '1'.repeat(10) + '0'.repeat(5) : '0'.repeat(24)));
  const train = { id: 'z', kind: 'zone', x: 0, y: 0, w: 6, h: 4, name: 'Merge train', status: 'todo', release: 'batch', batch: { size: 10, slots: [{ kind: 'at', time: '18:00', days: ['mon', 'tue', 'wed', 'thu'] }] }, hours, timezone: 'Europe/Paris' } as MachineSpec;
  const inZone = (n: number, more: Partial<FactoryTicket> = {}) => Array.from({ length: n }, (_, i) => ticket(`t${i}`, 'z', 'zone', more));

  it('fills its stock from the top left, row after row, under its second line', () => {
    const v = zoneOf(new FloorScene().build(state(layout(train), inZone(13)), 1 / 60));
    expect(v.look).toMatchObject({ line2: 'full', rule: 'full', week: 'grid', stockTop: 1.6 });
    /* 11 to a row of 6 tiles, half a tile apart */
    expect(v.held.slice(0, 2).map((p) => [p.x, p.y])).toEqual([[0.475, 1.6], [0.975, 1.6]]);
    expect([v.held[11]!.x, v.held[11]!.y]).toEqual([0.475, 2.1]);
    expect(v.more).toBe(0);
  });

  it('stops above its bottom band and says how many more in the last place', () => {
    const v = zoneOf(new FloorScene().build(state(layout(train), inZone(30)), 1 / 60));
    /* two rows over the week and its state: 22 places, the last one for +N */
    expect(v.held).toHaveLength(21);
    expect(v.more).toBe(9);
    expect(v.moreAt).toEqual({ x: 0.475 + 10 * 0.5, y: 2.1 });
  });

  it('carries where its hours and lot stand, the cell of its week now, and whether its agent runs', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T16:30:00Z'));
    try {
      const lotView = { lot: null, nextAt: '2026-12-10T17:00:00Z', skippedAt: null, last: null, gap: null };
      const S = new FloorScene().build(state(layout(train), inZone(2), { zones: { z: { open: true, nextChange: '2026-12-10T18:00:00Z' } }, lots: { z: lotView } }), 1 / 60);
      expect(zoneOf(S)).toMatchObject({ hoursView: { open: true }, lotView, nowCell: { day: 3, hour: 17.5 } });
      expect(zoneOf(S).agentRuns).toBeUndefined();
      const run = { status: 'running' as const, attempts: 1, error: null };
      expect(zoneOf(new FloorScene().build(state(layout(train), [...inZone(1), ticket('r', 'z', 'zone', { released: true, releaseRun: run })]), 1 / 60)).agentRuns).toBe(true);
      expect(zoneOf(new FloorScene().build(state(layout(train), [], { lots: { z: { ...lotView, lot: { id: 'l', status: 'running', trigger: 'size', ticketIds: [], attempts: 1, createdAt: '', startedAt: null, error: null, executionId: null } } } }), 1 / 60)).agentRuns).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('says when its agent cannot run: a gap in its lot view (batch) or in its hours view (any other)', () => {
    const agent = { persona: 'writer', prompt: 'p' };
    const lotView = { lot: null, nextAt: null, skippedAt: null, last: null, gap: null };
    const withAgent = { ...train, onRelease: agent } as MachineSpec;
    expect(zoneOf(new FloorScene().build(state(layout(withAgent), [], { lots: { z: lotView } }), 1 / 60)).agentGap).toBeUndefined();
    expect(zoneOf(new FloorScene().build(state(layout(withAgent), [], { lots: { z: { ...lotView, gap: 'no prompt for its action' } } }), 1 / 60)).agentGap).toBe(true);
    const auto = { ...train, release: 'auto', batch: undefined, onRelease: { persona: '', prompt: 'p' } } as MachineSpec;
    expect(zoneOf(new FloorScene().build(state(layout(auto), [], { zones: { z: { open: true, nextChange: null, gap: 'no persona for its action' } } }), 1 / 60)).agentGap).toBe(true);
    /* no agent: nothing to say of it */
    expect(zoneOf(new FloorScene().build(state(layout({ ...train, release: 'auto', batch: undefined } as MachineSpec), [], { zones: { z: { open: true, nextChange: null, gap: 'unknown time zone X' } } }), 1 / 60)).agentGap).toBeUndefined();
  });

  it('calls for you on a ticket whose run on its way out failed, as on a failed run', () => {
    const failed = { status: 'failed' as const, attempts: 3, error: 'boom' };
    const v = zoneOf(new FloorScene().build(state(layout({ ...train, release: 'auto', batch: undefined } as MachineSpec), [...inZone(1), ticket('f', 'z', 'zone', { releaseRun: failed })]), 1 / 60));
    expect(v.held.find((p) => p.t.ticketId === 'f')!.call).toBe('failed');
    expect(v.held.find((p) => p.t.ticketId === 't0')!.call).toBeNull();
  });

  it('leaves the Inbound as it is: its stock from the bottom up, nothing of the rules', () => {
    const v = zoneOf(new FloorScene().build(state(layout({ ...train, inbound: true } as MachineSpec), inZone(2)), 1 / 60));
    expect(v.look).toBeUndefined();
    expect(v.ids).toEqual(['t0', 't1']);
  });
});

describe('a station at work', () => {
  it('counts from the start of its oldest run, not from when its ticket came in and waited for a place', () => {
    expect(runFrom([
      ticket('a', 's', 'running', { since: '2026-01-01T10:00:00Z', runStartedAt: '2026-01-01T10:05:00Z' }),
      ticket('b', 's', 'running', { since: '2026-01-01T10:01:00Z', runStartedAt: '2026-01-01T10:03:00Z' }),
      ticket('c', 's', 'wait', { since: '2026-01-01T09:00:00Z' }),
    ])).toBe(Date.parse('2026-01-01T10:03:00Z'));
  });

  it('falls back on when the ticket came in, for a server that does not say when its run started', () => {
    expect(runFrom([ticket('a', 's', 'running', { since: '2026-01-01T10:00:00Z' })])).toBe(Date.parse('2026-01-01T10:00:00Z'));
  });

  it('is at rest when nothing runs in it: no run clock, no sweep', () => {
    const S = new FloorScene().build(state(layout(agent), [ticket('a', 's', 'wait')]), 1 / 60);
    expect(S.boxes.find((b): b is StationView => b.kind === 'station')!.runFrom).toBeNull();
    expect(runFrom([ticket('a', 's', 'out')])).toBeNull();
  });
});

describe('arms out of a zone', () => {
  const backlog: MachineSpec = { id: 'z', kind: 'zone', x: 1, y: 1, w: 2, h: 2, name: 'Backlog', release: 'manual' };
  const right: MachineSpec = { id: 'r', kind: 'arm', x: 3, y: 1, w: 1, h: 1, dir: 0, name: 'Ship' };
  const under: MachineSpec = { id: 'u', kind: 'arm', x: 1, y: 3, w: 1, h: 1, dir: 1 };
  it('are tagged with their name, or their letter when they have none', () => {
    const S = new FloorScene().build(state(layout(backlog, right, under), []), 1 / 60);
    expect(Object.fromEntries(S.arms.map((a) => [a.m.id, a.tag]))).toEqual({ r: 'Ship', u: 'B' });
  });
  it('a ticket released by an arm picked by hand carries that arm\'s letter by its name', () => {
    const info = { id: 't', displayId: 7, title: 'T', type: 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: true, blocked: false } as unknown as NonNullable<FactoryTicket['info']>;
    const S = new FloorScene().build(state(layout(backlog, right, under), [ticket('t', 'z', 'zone', { info, released: true, releasedTo: 'u' }), ticket('k', 'z', 'zone', { info, released: false })]), 1 / 60);
    expect(Object.fromEntries(S.named.map((n) => [n.t.ticketId, n.via]))).toEqual({ t: 'B', k: undefined });
  });
  it('an arm out of anything else shows its name only', () => {
    const S = new FloorScene().build(state(layout(agent, { id: 'n', kind: 'arm', x: 7, y: 1, w: 1, h: 1, dir: 0, name: 'Out' }), []), 1 / 60);
    expect(S.arms[0]!.tag).toBe('Out');
  });
});

describe('the shelf of an exit', () => {
  const shelfOf = (S: ReturnType<FloorScene['build']>, id = 'x') => S.boxes.find((b): b is ExitView => b.kind === 'exit' && b.m.id === id)!.shelf.tokens;
  const L = layout(belt('b', 3, 1), exitBox);
  const info = (n: number) => ({ id: `t${n}`, displayId: n, title: `Ticket ${n}`, type: 'build', priority: 'medium', status: 'doing', tags: [], boardId: 'b', complexity: null, favorite: false, blocked: false }) as FactoryTicket['info'];
  const e = (n: number, at: string) => ({ id: `t${n}`, type: 'build', ref: `#${n}`, title: `Ticket ${n}`, shippedAt: at });
  const server = { x: [e(1, '2026-12-02T09:03:00Z'), e(2, '2026-12-02T09:02:00Z'), e(3, '2026-12-02T09:01:00Z')] };
  const base = { exits: { x: 3 }, exitsAt: '2026-12-02T10:00:00Z', now: '2026-12-02T10:00:05Z' };
  const leave = (sc: FloorScene, more: Partial<ViewState> = base) => {
    sc.build(state(L, [ticket('t4', 'b', 'belt', { p: 0.9, info: info(4) })], { ...more, shelves: server }), 1 / 60);
    return sc.build(state(L, [], { ...more, shelves: server }), 1 / 60);
  };

  it('keeps the mark until the log is read: nothing is known yet of what left (RG6)', () => {
    expect(shelfOf(new FloorScene().build(state(L, [], base), 1 / 60))).toEqual([]);
    expect(shelfOf(new FloorScene().build(state(L, [], { ...base, shelves: {} }), 1 / 60))).toEqual([]);
  });

  it('shows what the server says left by the exit, the latest in the first place, all whole', () => {
    const S = new FloorScene().build(state(L, [], { ...base, shelves: server }), 1 / 60);
    expect(shelfOf(S).map((t) => [t.e.ref, t.slot, t.grow])).toEqual([['#1', 0, 1], ['#2', 1, 1], ['#3', 2, 1]]);
  });

  it('fills the places the exit has, and counts the rest in its last one (« +N »)', () => {
    const many = { x: Array.from({ length: 20 }, (_, i) => e(i + 1, `2026-12-02T0${Math.floor(i / 10)}:${String(i % 10).padStart(2, '0')}:00Z`)).reverse() };
    const v = new FloorScene().build(state(L, [], { ...base, shelves: many }), 1 / 60).boxes.find((b): b is ExitView => b.kind === 'exit')!.shelf;
    /* a 3×3 exit has 4 × 3 places: 11 tokens, the 9 oldest counted */
    expect(v.tokens).toHaveLength(11);
    expect(v.tokens[0]!.e.ref).toBe('#20');
    expect(v.more).toBe(9);
  });

  it('shows as many on an exit that cancels (the bin) as on one that ships', () => {
    const bin = layout({ ...exitBox, status: 'cancelled' } as MachineSpec);
    expect(shelfOf(new FloorScene().build(state(bin, [], { ...base, shelves: server }), 1 / 60)).map((t) => t.e.ref)).toEqual(['#1', '#2', '#3']);
  });

  it('puts a ticket seen leaving in the first place only once it has faded in the frame, then the others move along (CA6)', () => {
    const sc = new FloorScene();
    let S = leave(sc);
    /* still crossing the frame: the shelf as it was */
    expect(shelfOf(S).map((t) => t.e.ref)).toEqual(['#1', '#2', '#3']);
    S = sc.build(state(L, [], { ...base, shelves: server }), 1.3);
    expect(S.moving).toBe(true);
    S = sc.build(state(L, [], { ...base, shelves: server }), 0.5);
    expect(shelfOf(S).map((t) => [t.e.ref, t.slot, t.grow])).toEqual([['#4', 0, 1], ['#1', 1, 1], ['#2', 2, 1], ['#3', 3, 1]]);
    expect(shelfOf(S)[0]!.e).toMatchObject({ title: 'Ticket 4', shippedAt: base.now });
  });

  it('shows the ticket once when the next read of the log holds it (CA7)', () => {
    const sc = new FloorScene();
    leave(sc); sc.build(state(L, [], { ...base, shelves: server }), 2);
    const read = { x: [e(4, '2026-12-02T10:00:04Z'), ...server.x] };
    const S = sc.build(state(L, [], { ...base, exitsAt: '2026-12-02T10:01:00Z', shelves: read }), 1 / 60);
    expect(shelfOf(S).map((t) => t.e.ref)).toEqual(['#4', '#1', '#2', '#3']);
  });

  it('keeps the shelf as it was when a read fails: the same shelves are given again (RG7)', () => {
    const sc = new FloorScene(), a = shelfOf(sc.build(state(L, [], { ...base, shelves: server }), 1 / 60));
    expect(shelfOf(sc.build(state(L, [], { ...base, shelves: server }), 1 / 60))).toBe(a);
  });

  it('takes its place at once for who asked for less motion (CA8)', () => {
    const was = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      const sc = new FloorScene();
      leave(sc);
      const S = sc.build(state(L, [], { ...base, shelves: server }), 1.3);
      expect(shelfOf(S).map((t) => [t.e.ref, t.slot, t.grow])).toEqual([['#4', 0, 1], ['#1', 1, 1], ['#2', 2, 1], ['#3', 3, 1]]);
    } finally { window.matchMedia = was; }
  });
});
