import { describe, expect, it } from 'vitest';
import { dropPlace, factoryContents, factoryCounts, farPorts, floorHolding, floorLine, floorViews, needsEverywhere, newFloorName, sameFar, selectionFloor, stepFloor, ticketAnywhere } from './floors';
import { arrivalOf, destinationName, leadsAway, portColor, portDrop, portLine, portState, relink } from './teleport';
import type { FactoryFloorSummary, FactoryLayout, FactorySnapshot, FactoryTicket, MachineSpec, TeleporterSpec } from './types';

const port = (id: string, role: 'departure' | 'arrival', over: Partial<TeleporterSpec> = {}): TeleporterSpec => ({ id, kind: 'teleporter', x: 0, y: 0, w: 1, h: 1, name: id, role, ...over });
const ticket = (id: string, machineId: string | null, over: Partial<FactoryTicket> = {}): FactoryTicket => ({ ticketId: id, machineId, info: null, x: 0, y: 0, phase: 'belt', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '2026-11-15T09:00:00.000Z', runId: null, note: '', handedAt: '', ...over });
const snap = (id: string, name: string, machines: MachineSpec[], tickets: FactoryTicket[] = []): FactorySnapshot => ({
  floor: { id, name, layout: { w: 300, h: 150, machines }, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } },
  tickets, arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T10:00:00.000Z', epoch: 'e', seq: 1,
});
const summary = (id: string, name: string, position: number, over: Partial<FactoryFloorSummary> = {}): FactoryFloorSummary => ({ id, name, color: ['#60a5fa', '#f59e0b', '#34d399'][position - 1]!, position, home: id === 'default', machines: 0, tickets: 0, items: 0, running: 0, needs: 0, ...over });

/* three floors: Product (ground, shown), Dev, QA. A departure of Product leads to Dev's arrival, one of QA leads back to Product's */
const back = port('back', 'arrival', { x: 2, y: 2 }), toDev = port('to-dev', 'departure', { to: 'dev-in', toFloor: 'f-dev', x: 6, y: 2 }), local = port('local', 'departure', { to: 'back' });
const devIn = port('dev-in', 'arrival', { color: '#f472b6', name: 'Dev in' }), qaOut = port('qa-out', 'departure', { to: 'back', toFloor: 'default', name: 'QA out' });
const product = snap('default', 'Product', [back, toDev, local], [ticket('t1', 'back', { phase: 'review', since: '2026-11-15T09:30:00.000Z' }), ticket('t2', 'local')]);
const dev = snap('f-dev', 'Dev', [devIn], [ticket('t3', 'dev-in', { phase: 'failed', since: '2026-11-15T08:00:00.000Z' }), ticket('i1', null, { item: { url: null } as FactoryTicket['item'] })]);
const qa = snap('f-qa', 'QA', [qaOut], [ticket('t4', 'qa-out', { phase: 'running' })]);
const list = [summary('f-qa', 'QA', 3), summary('default', 'Product', 1), summary('f-dev', 'Dev', 2, { tickets: 9 })];
const views = () => floorViews(list, { 'f-dev': dev, 'f-qa': qa }, product, product.floor.layout);

describe('the floors as the page lists them', () => {
  it('counts a Scheduler\'s runs in flight among the floor\'s runs: they have no ticket, and light the rail all the same', () => {
    const sched = { nextRunAt: null, gap: null, paused: null, failures: 0, last: null, today: 0 };
    const routines = { ...snap('f-r', 'Routines', []), schedulers: { s1: { ...sched, running: [{ runId: 'r1', trigger: 'slot', startedAt: '2026-11-15T09:59:00.000Z' }] }, s2: { ...sched, running: [] } } } as unknown as FactorySnapshot;
    const [f] = floorViews([summary('f-r', 'Routines', 1)], {}, routines);
    expect(f!.running).toBe(1);
    expect(floorLine(f!)).toBe('0 tickets · 1 running');
  });

  it('from the ground up, numbered from 1, counted from what the page holds', () => {
    const v = views();
    expect(v.map((f) => [f.n, f.name, f.shown])).toEqual([[1, 'Product', true], [2, 'Dev', false], [3, 'QA', false]]);
    /* Dev: one ticket and one item, whatever the server last counted; one of them failed */
    expect(v.map((f) => [f.tickets, f.items, f.running, f.needs])).toEqual([[2, 0, 0, 1], [1, 1, 0, 1], [1, 0, 1, 0]]);
    /* the rail's badge turns red where a run failed, and only there */
    expect(v.map((f) => f.bad)).toEqual([false, true, false]);
    expect(floorLine(v[1]!)).toBe('1 ticket · 1 item · 1 needs you');
    expect(floorLine(v[2]!)).toBe('1 ticket · 1 running');
    expect(newFloorName(v)).toBe('Floor 4');
  });

  it('keeps the server\'s counts for a floor it has not read yet', () => {
    const v = floorViews(list, {}, product, null);
    expect([v[1]!.state, v[1]!.tickets, v[0]!.tickets]).toEqual([null, 9, 2]);
  });

  it('the HUD counts the tickets and items of every floor, not the floor shown', () => {
    /* Product 2 tickets, Dev 1 ticket + 1 item, QA 1 ticket */
    expect(factoryCounts(views(), product)).toEqual({ tickets: 4, items: 1 });
    /* the same wherever the page stands */
    expect(factoryCounts(floorViews(list, { default: product, 'f-dev': dev }, qa, null), qa)).toEqual({ tickets: 4, items: 1 });
    /* a floor not read yet counts with the server's figures (Dev: 9) */
    expect(factoryCounts(floorViews(list, {}, product, null), product)).toEqual({ tickets: 11, items: 0 });
    /* a ticket born on another floor moves the total, so its +1 shows */
    const more = { ...dev, tickets: [...dev.tickets, ticket('t5', 'dev-in')] };
    expect(factoryCounts(floorViews(list, { 'f-dev': more, 'f-qa': qa }, product, null), product).tickets).toBe(5);
    /* no list of floors yet: the floor shown */
    expect(factoryCounts([], dev)).toEqual({ tickets: 1, items: 1 });
  });

  it('counts the floor shown on the layout the page holds, ahead of the server while it is edited', () => {
    const editing: FactoryLayout = { ...product.floor.layout, machines: [back] };
    expect(floorViews(list, {}, product, editing)[0]!.machines).toBe(1);
  });

  it('PgUp and PgDn stop at the top and at the ground: they do not wrap', () => {
    const v = views();
    expect([stepFloor(v, 1)?.name, stepFloor(v, -1)]).toEqual(['Dev', null]);
    const top = floorViews(list, { default: product, 'f-dev': dev }, qa, null);
    expect([stepFloor(top, 1), stepFloor(top, -1)?.name]).toEqual([null, 'Dev']);
    expect(stepFloor([], 1)).toBeNull();
  });
});

describe('a floor dragged in the rail, listed from the top floor down', () => {
  /* four floors: rows 0..3 are floors 4, 3, 2, 1; gaps 0..4, the last one under the ground floor */
  it('lands where it is dropped, its place counted from the ground', () => {
    /* the top floor (row 0) dropped under the ground floor becomes the ground floor */
    expect(dropPlace(4, 0, 4)).toBe(1);
    /* the ground floor (row 3) dropped above every other becomes the top one */
    expect(dropPlace(4, 3, 0)).toBe(4);
    /* floor 3 (row 1) dropped between floors 2 and 1 becomes floor 2; floor 2 (row 2) between 4 and 3 becomes floor 3 */
    expect([dropPlace(4, 1, 3), dropPlace(4, 2, 1)]).toEqual([2, 3]);
  });

  it('stays where it was when dropped in one of the two gaps beside it', () => {
    expect([dropPlace(4, 1, 1), dropPlace(4, 1, 2), dropPlace(4, 0, 0), dropPlace(4, 3, 4)]).toEqual([null, null, null, null]);
  });

  it('moves nothing for a row that is not there, and keeps a drop past the ends inside the pile', () => {
    expect([dropPlace(4, -1, 2), dropPlace(4, 4, 0)]).toEqual([null, null]);
    expect([dropPlace(4, 2, 9), dropPlace(4, 2, -3)]).toEqual([1, 4]);
  });
});

describe('what waits for someone, over the whole factory', () => {
  it('is one list, longest wait first, each need with its floor', () => {
    const needs = needsEverywhere(views(), product.floor.layout.machines);
    expect(needs.map((n) => [n.ticket.ticketId, n.kind, n.floor?.name, n.floor?.n])).toEqual([['t3', 'failed', 'Dev', 2], ['t1', 'decision', 'Product', 1]]);
    expect(needs[0]!.where).toBe('Dev in');
  });

  it('finds the floor a ticket went to, among those that are not shown', () => {
    const v = views();
    expect([floorHolding(v, 't3')?.id, floorHolding(v, 't1'), floorHolding(v, 'nope')]).toEqual(['f-dev', null, null]);
  });
});

describe('a teleporter that leads to another floor', () => {
  const far = farPorts(views()), find = (id: string) => product.floor.layout.machines.find((m) => m.id === id);

  it('knows the arrivals of the other floors, and their departures that lead here', () => {
    expect([...far.arrivals.keys()]).toEqual(['dev-in']);
    expect(far.arrivals.get('dev-in')).toMatchObject({ floorId: 'f-dev', floorName: 'Dev', holds: true });
    expect(far.leading.get('back')).toEqual([{ id: 'qa-out', name: 'QA out', floorId: 'f-qa', floorName: 'QA' }]);
    expect(sameFar(far, farPorts(views()))).toBe(true);
    /* the arrival is free again: not the same reading */
    expect(sameFar(far, farPorts(floorViews(list, { 'f-dev': { ...dev, tickets: [] }, 'f-qa': qa }, product, null)))).toBe(false);
    expect(sameFar(far, farPorts(floorViews(list, { 'f-dev': { ...dev, floor: { ...dev.floor, name: 'Build' } }, 'f-qa': qa }, product, null)))).toBe(false);
  });

  it('reads as linked: its line names the floor, it takes the far arrival\'s colour, and waits while that one is busy', () => {
    const arrival = arrivalOf(toDev, find, far);
    expect([leadsAway(toDev), leadsAway(local), arrival?.id]).toEqual([true, false, 'dev-in']);
    expect(destinationName(toDev, arrival, far)).toBe('Dev › Dev in');
    expect(portLine(toDev, 'ok', arrival, 0, far)).toBe('→ Dev › Dev in');
    expect(portColor(toDev, find, far)).toBe('#f472b6');
    expect(portDrop(toDev, false, arrival, far)).toEqual({ ok: true, text: 'Send to Dev › Dev in' });
    expect(portState(toDev, { arrival, arrivalHolds: far.arrivals.get('dev-in')!.holds, holds: ticket('t9', 'to-dev'), takers: [] })).toBe('waiting');
  });

  it('stays linked before the other floor is read: the server only keeps a floor that still has that arrival', () => {
    const arrival = arrivalOf(toDev, find, null);
    expect(arrival?.id).toBe('dev-in');
    expect(portLine(toDev, 'ok', arrival, 0, null)).toBe('→ another floor › Arrival');
    expect(portState(toDev, { arrival, arrivalHolds: false, holds: null, takers: [] })).toBe('ok');
  });

  it('an arrival counts the departures of other floors with its own', () => {
    expect(portLine(back, 'ok', null, 1 + (far.leading.get('back')?.length ?? 0), far)).toBe('← 2 departures');
  });

  it('pasted with an arrival of this floor, a departure leads to the copy and to no other floor', () => {
    const [copy] = relink([{ ...toDev, to: 'back' }], new Map([['back', 'back-2']]));
    expect([copy!.to, copy!.toFloor]).toEqual(['back-2', undefined]);
    /* pasted alone, it still leads where it led, floor included */
    expect(relink([toDev], new Map())[0]).toBe(toDev);
  });
});

describe('a ticket wherever it is in the factory', () => {
  const t = (id: string) => ({ ticketId: id, machineId: null, phase: 'zone' }) as unknown as FactoryTicket;
  const ground = snap('g', 'Ground', [], [t('a')]), up = snap('u', 'Upstairs', [], [t('b')]);
  it('is found on the floor shown first, then on another as last read', () => {
    expect(ticketAnywhere(ground, { u: up, g: ground }, 'a')).toMatchObject({ here: true, state: { floor: { id: 'g' } } });
    expect(ticketAnywhere(ground, { u: up }, 'b')).toMatchObject({ here: false, state: { floor: { id: 'u' } }, ticket: { ticketId: 'b' } });
    expect(ticketAnywhere(ground, { u: up }, 'zz')).toBeNull();
  });
  it('is not found on a stale copy of the floor shown', () => {
    const stale = snap('g', 'Ground', [], [t('gone')]);
    expect(ticketAnywhere(ground, { g: stale }, 'gone')).toBeNull();
  });
});

describe('a saved selection, recalled on any floor', () => {
  const states = { default: product, 'f-dev': dev, 'f-qa': qa };

  it('is seen where it is: on the floor shown, it does not go anywhere', () => {
    expect(selectionFloor({ machine: 'back' }, product, states)).toBeNull();
    expect(selectionFloor({ tickets: ['t1', 't3'] }, product, states)).toBeNull();
  });

  it('names the floor that holds it, for a machine or a ticket of another floor', () => {
    expect(selectionFloor({ machine: 'qa-out' }, product, states)).toBe('f-qa');
    expect(selectionFloor({ tickets: ['t3'] }, product, states)).toBe('f-dev');
    expect(selectionFloor({ ticket: 't1' }, dev, states)).toBe('default');
  });

  it('goes nowhere for what is no longer anywhere, or for nothing', () => {
    expect(selectionFloor({ machines: ['gone'] }, product, states)).toBeNull();
    expect(selectionFloor(null, product, states)).toBeNull();
  });
});

describe('what the whole factory holds, for the saved selections', () => {
  it('has the tickets and the machines of every floor, the floor shown first, each ticket once', () => {
    const all = factoryContents(dev, { default: product, 'f-dev': dev, 'f-qa': qa });
    expect(all.tickets.map((t) => t.ticketId)).toEqual(['t3', 'i1', 't1', 't2', 't4']);
    expect(all.machines.map((m) => m.id)).toEqual(['dev-in', 'back', 'to-dev', 'local', 'qa-out']);
  });
});
