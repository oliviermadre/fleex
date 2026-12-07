import { describe, expect, it, vi } from 'vitest';
import { FloorScene, LINGER_S, type DockView, type ExitView, type StationView } from './scene';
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
