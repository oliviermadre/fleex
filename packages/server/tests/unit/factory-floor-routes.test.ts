/**
 * The floors of a factory over HTTP: what the page, the CLI and the MCP call. The real module and its real routes,
 * over a store that keeps floors apart as the real ones do. Every route takes `?floor=<id>`; a route about a ticket,
 * an item or a machine finds its floor by itself; the lists cover every floor when none is named.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { EventBus } from '../../src/application/event-bus.js';
import { FactoryModule, createFactoryModule } from '../../src/factory/factory.module.js';
import { factoryRoutes } from '../../src/factory/factory.routes.js';
import { registerErrorHandler } from '../../src/infrastructure/http/error-handler.js';
import type { FactoryStorePort } from '../../src/factory/factory-store.port.js';
import type { FactoryFloorRow, FactoryFloorSummary, FactoryItemRow, FactoryLayout, FactorySnapshot, FactoryTicketRow, MachineSpec } from '../../src/factory/types.js';
import type { FloorMachine, FloorOverview, FloorToken, Need } from '../../src/factory/operate.js';

function memoryStore(): FactoryStorePort {
  const floors = new Map<string, FactoryFloorRow>(), tickets = new Map<string, FactoryTicketRow>(), items = new Map<string, FactoryItemRow>();
  return {
    getFloor: async (id: string) => structuredClone(floors.get(id) ?? null),
    saveFloor: async (f: FactoryFloorRow) => { floors.set(f.id, structuredClone(f)); },
    listFloors: async () => [...floors.values()].map((f) => structuredClone(f)),
    listTickets: async (floorId: string) => [...tickets.values()].filter((t) => t.floorId === floorId).map((t) => structuredClone(t)),
    saveTicket: async (t: FactoryTicketRow) => { tickets.set(t.ticketId, structuredClone(t)); },
    removeTicket: async (id: string) => { tickets.delete(id); },
    listManagedTicketIds: async () => [...tickets.keys()],
    listItems: async (floorId: string) => [...items.values()].filter((i) => i.floorId === floorId && !i.archivedAt),
    getItem: async (id: string) => items.get(id) ?? null,
    getItemByKey: async () => null,
    saveItem: async (i: FactoryItemRow) => { items.set(i.id, structuredClone(i)); },
    countDropped: async () => ({}), listIntakePulls: async () => [], listExitItems: async () => [], listArchivedItems: async () => [],
    saveItemBody: async () => {}, getItemBody: async () => null, saveIntakePull: async () => {}, saveItemRun: async () => {}, listItemRuns: async () => [],
    listRecentItemRuns: async () => [], listItemRunsSince: async () => [],
    saveRun: async () => {},
    listRunsByTicket: async () => [], listRecentRuns: async () => [], listRunsSince: async () => [], countRunsSince: async () => 0,
    interruptRunningRuns: async () => [],
  } as unknown as FactoryStorePort;
}

const zone = (id: string, x: number, y: number, over: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'zone', x, y, w: 2, h: 2, name: id, release: 'manual', ...over } as MachineSpec);
const port = (id: string, x: number, y: number, role: 'departure' | 'arrival', over: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'teleporter', x, y, w: 1, h: 1, role, name: id, ...over } as MachineSpec);
const gate = (id: string, x: number, y: number): MachineSpec => ({ id, kind: 'station', exec: 'human_gate', x, y, w: 5, h: 5, name: id, outcomes: ['approved', 'rejected'], cap: 4 });
const layout = (...machines: MachineSpec[]): FactoryLayout => ({ w: 0, h: 0, machines });

let factory: FactoryModule;
let app: FastifyInstance;
const TICKETS: Record<string, number> = { a: 1, b: 2, c: 3 };
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, payload?: unknown) => app.inject({ method, url, ...(payload !== undefined ? { payload: payload as object } : {}) });
const get = async <T>(url: string): Promise<T> => (await call('GET', url)).json() as T;
const floors = async () => (await get<{ floors: FactoryFloorSummary[] }>('/api/factory/floors')).floors;
/** A new floor, by the route: its id. */
const add = async (name: string): Promise<string> => ((await call('POST', '/api/factory/floors', { name })).json() as { floor: { id: string } }).floor.id;

beforeEach(async () => {
  factory = createFactoryModule({
    store: memoryStore(), eventBus: new EventBus(),
    config: { get: () => ({ factoryEnabled: true, humanDisplayName: 'Ada' }) } as never,
    ticketStore: { getTicketById: async (id: string) => (TICKETS[id] ? { toDTO: () => ({ id, displayId: TICKETS[id], title: `Ticket ${id}`, status: 'todo', type: 'fix', priority: 'high', tags: [], boardId: 'b1', archivedAt: null }) } : null) } as never,
    skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
    applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never,
    postComment: { execute: async () => ({ comment: { id: 'c1' } }) } as never,
    logger: { warn: () => {}, info: () => {} },
  })!;
  await factory.ensureReady();
  app = Fastify({ logger: false });
  registerErrorHandler(app);
  await app.register(factoryRoutes(factory));
});
afterEach(async () => { await app.close(); });

describe('the floors of a factory, over HTTP', () => {
  it('starts with one floor, the home floor, and adds floors on top of it', async () => {
    expect((await floors()).map((f) => [f.id, f.position, f.home])).toEqual([['default', 1, true]]);
    const made = await call('POST', '/api/factory/floors', { name: '  Dev  ' });
    expect(made.statusCode).toBe(200);
    const body = made.json() as { floor: FactoryFloorSummary; floors: FactoryFloorSummary[] };
    expect(body.floor).toMatchObject({ name: 'Dev', position: 2, home: false });
    expect(body.floor.id).toMatch(/^f-[0-9a-f]{8}$/);
    expect(body.floors.map((f) => f.name)).toEqual([body.floors[0]!.name, 'Dev']);
    /* each floor a colour of its own, and its own Inbound */
    expect(new Set(body.floors.map((f) => f.color)).size).toBe(2);
    expect((await get<FloorMachine[]>(`/api/factory/machines?floor=${body.floor.id}`)).map((m) => m.kind)).toEqual(['zone']);
    /* unnamed, a floor is named after its place */
    expect(((await call('POST', '/api/factory/floors', {})).json() as { floor: FactoryFloorSummary }).floor.name).toBe('Floor 3');
    expect((await call('POST', '/api/factory/floors', { color: 'red' })).statusCode).toBe(400);
  });

  it('renames a floor, repaints it and moves it among the others', async () => {
    const dev = await add('Dev'), qa = await add('QA');
    const patched = await call('PATCH', `/api/factory/floors/${qa}`, { name: 'Quality', color: '#F472B6', position: 1 });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { floor: FactoryFloorSummary }).floor).toMatchObject({ name: 'Quality', color: '#f472b6', position: 1 });
    expect((await floors()).map((f) => [f.id, f.position])).toEqual([[qa, 1], ['default', 2], [dev, 3]]);
    /* the home floor is the one tickets come back to, wherever it stands in the pile */
    expect((await floors()).find((f) => f.home)?.id).toBe('default');
    expect((await call('PATCH', '/api/factory/floors/nope', { name: 'x' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/factory/floors/${dev}`, { color: 'blue' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/factory/floors/${dev}`, { position: 'top' })).statusCode).toBe(400);
  });

  it('every route answers about the floor it names, the home floor when it names none, and 404 for one that does not exist', async () => {
    const dev = await add('Dev');
    expect((await get<FactorySnapshot>('/api/factory/state')).floor.id).toBe('default');
    expect((await get<FactorySnapshot>(`/api/factory/state?floor=${dev}`)).floor).toMatchObject({ id: dev, name: 'Dev' });
    expect((await call('GET', '/api/factory/state?floor=nope')).statusCode).toBe(404);
    expect((await call('PUT', '/api/factory/layout?floor=nope', { layout: layout() })).statusCode).toBe(404);
    /* a layout saved on a floor is that floor's alone */
    const saved = await call('PUT', `/api/factory/layout?floor=${dev}`, { layout: layout(zone('Inbound', 0, 0, { inbound: true }), gate('Review', 10, 0)) });
    expect((saved.json() as FactorySnapshot).floor.layout.machines.map((m) => m.id)).toEqual(['Inbound', 'Review']);
    expect((await get<{ layout: FactoryLayout }>('/api/factory/layout')).layout.machines.some((m) => m.id === 'Review')).toBe(false);
    /* the page reads every floor at once */
    const all = await get<{ floors: FactoryFloorSummary[]; states: FactorySnapshot[] }>('/api/factory/floors/state');
    expect(all.states.map((s) => s.floor.id)).toEqual(all.floors.map((f) => f.id));
    expect(all.floors.find((f) => f.id === dev)).toMatchObject({ machines: 2, tickets: 0, needs: 0 });
  });

  it('stats and what left by the exits cover one floor, or the whole factory with ?floor=all, each exit saying its floor', async () => {
    const dev = await add('Dev');
    const exit = (id: string, x: number): MachineSpec => ({ id, kind: 'exit', x, y: 0, w: 2, h: 2, name: id } as MachineSpec);
    await call('PUT', `/api/factory/layout?floor=${dev}`, { layout: layout(zone('dev-in', 0, 0, { inbound: true }), exit('dev-out', 10)) });
    const home = (await get<{ layout: FactoryLayout }>('/api/factory/layout')).layout;
    await call('PUT', '/api/factory/layout', { layout: { ...home, machines: [...home.machines, exit('home-out', 30)] } });
    type Log = { exits: { machineId: string; floorId?: string; floor?: string }[] };
    expect((await get<Log>(`/api/factory/exits/log?floor=${dev}`)).exits.map((e) => e.machineId)).toEqual(['dev-out']);
    expect((await get<Log>('/api/factory/exits/log')).exits.map((e) => e.machineId)).toEqual(['home-out']);
    const all = await get<Log>('/api/factory/exits/log?floor=all&days=30');
    expect(all.exits.map((e) => [e.machineId, e.floorId])).toEqual([['home-out', 'default'], ['dev-out', dev]]);
    expect(all.exits.find((e) => e.machineId === 'dev-out')?.floor).toBe('Dev');
    const stats = await get<{ days: number; totals: { runs: number } }>('/api/factory/stats?floor=all&days=30');
    expect(stats).toMatchObject({ days: 30, totals: { runs: 0 } });
    /* the archived items say their floor */
    expect((await call('GET', '/api/factory/items/archived?floor=all')).statusCode).toBe(200);
  });

  it('stats carry the period bucket by bucket: by the hour, the day or the week, as asked or as the period says; anything else refused (CA1, CA2)', async () => {
    type Cut = { bucket: string; series: { t: string }[] };
    const day = await get<Cut>('/api/factory/stats?days=7');
    expect(day.bucket).toBe('day');
    expect([7, 8]).toContain(day.series.length);
    expect(day.series.every((p) => p.t.endsWith('T00:00:00.000Z'))).toBe(true);
    const hour = await get<Cut>('/api/factory/stats?days=1');
    expect(hour.bucket).toBe('hour');
    expect([24, 25]).toContain(hour.series.length);
    const week = await get<Cut>('/api/factory/stats?days=90');
    expect(week.bucket).toBe('week');
    expect([13, 14]).toContain(week.series.length);
    expect(week.series.every((p) => new Date(p.t).getUTCDay() === 1)).toBe(true);
    const asked = await get<Cut>('/api/factory/stats?days=30&bucket=week');
    expect(asked.bucket).toBe('week');
    expect([5, 6]).toContain(asked.series.length);
    for (const url of ['/api/factory/stats?days=30&bucket=hour', '/api/factory/stats?days=30&bucket=month', '/api/factory/stats?days=7&bucket=foo']) {
      const res = await call('GET', url);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    }
    /* the whole factory: every floor's buckets merged, by the same cut */
    await add('Dev');
    const all = await get<Cut>('/api/factory/stats?floor=all&days=30&bucket=week');
    expect(all.bucket).toBe('week');
    expect([5, 6]).toContain(all.series.length);
  });

  it('a machine id is unique over the factory, so a route about a machine finds its floor', async () => {
    const dev = await add('Dev');
    await call('PUT', `/api/factory/layout?floor=${dev}`, { layout: layout(zone('dev-in', 0, 0, { inbound: true }), gate('Review', 10, 0)) });
    expect((await get<FloorMachine>('/api/factory/machines/Review')).name).toBe('Review');
    /* the same id on the home floor is refused, in words */
    const home = (await get<{ layout: FactoryLayout }>('/api/factory/layout')).layout;
    const clash = await call('PUT', '/api/factory/layout', { layout: { ...home, machines: [...home.machines, gate('Review', 20, 0)] } });
    expect([clash.statusCode, (clash.json() as { message: string }).message]).toEqual([400, expect.stringMatching(/another floor/)]);
    /* the list of machines covers every floor, each machine with its floor */
    const machines = await get<(FloorMachine & { floorId: string; floor: string })[]>('/api/factory/machines');
    expect(machines.find((m) => m.id === 'Review')).toMatchObject({ floorId: dev, floor: 'Dev' });
  });

  it('a teleporter takes a ticket to another floor; lists and needs cover the whole factory', async () => {
    const dev = await add('Dev');
    await call('PUT', `/api/factory/layout?floor=${dev}`, { layout: layout(zone('dev-inbound', 0, 0, { inbound: true }), port('dev-in', 6, 0, 'arrival'), gate('Review', 12, 0)) });
    const home = (await get<{ layout: FactoryLayout }>('/api/factory/layout')).layout;
    const linked = await call('PUT', '/api/factory/layout', { layout: { ...home, machines: [...home.machines, port('to-dev', 20, 0, 'departure', { to: 'dev-in', toFloor: dev }), port('lost', 22, 0, 'departure', { to: 'nowhere', toFloor: dev })] } });
    const ports = (linked.json() as FactorySnapshot).floor.layout.machines.filter((m) => m.kind === 'teleporter') as { id: string; to?: string; toFloor?: string }[];
    /* a departure keeps a far arrival that exists, and lets go of one that does not */
    expect(ports.map((m) => [m.id, m.to, m.toFloor])).toEqual([['to-dev', 'dev-in', dev], ['lost', undefined, undefined]]);

    expect((await call('POST', '/api/factory/tickets/a/transfer', { machineId: 'to-dev' })).statusCode).toBe(200);
    /* a departure keeps its ticket a moment before it sends it (the engine's own 800 ms) */
    factory.floor().engine.tick(0.25);
    await new Promise((r) => setTimeout(r, 850));
    factory.floor().engine.tick(0.25); factory.floor(dev).engine.tick(0.25);
    expect((await get<FloorToken & { floorId: string }>('/api/factory/tickets/a')).where).toBe('dev-in');
    expect((await get<FactorySnapshot>('/api/factory/state')).tickets).toHaveLength(0);
    expect((await get<FactorySnapshot>(`/api/factory/state?floor=${dev}`)).tickets.map((t) => [t.ticketId, t.machineId])).toEqual([['a', 'dev-in']]);
    /* an action on that ticket names no floor: it is found where it is */
    expect((await call('POST', '/api/factory/tickets/a/move', { machineId: 'Review' })).statusCode).toBe(200);
    factory.floor(dev).engine.tick(0.25);
    await call('POST', '/api/factory/tickets/b/transfer', { x: 60, y: 60 });

    const tokens = await get<(FloorToken & { floorId: string; floor: string })[]>('/api/factory/tickets');
    expect(tokens.map((t) => [t.id, t.floorId]).sort()).toEqual([['a', dev], ['b', 'default']]);
    expect((await get<FloorToken[]>(`/api/factory/tickets?floor=${dev}`)).map((t) => t.id)).toEqual(['a']);
    const needs = await get<(Need & { floorId: string; floor: string })[]>('/api/factory/needs');
    expect(needs.map((n) => [n.token.id, n.kind, n.floor]).sort()).toEqual([['a', 'decision', 'Dev'], ['b', 'floor', expect.any(String)]]);
    const overview = await get<FloorOverview & { floors: { id: string; tickets: number; needs: number }[] }>('/api/factory/overview');
    expect(overview.floors.map((f) => [f.id, f.tickets, f.needs])).toEqual([['default', 1, 1], [dev, 1, 1]]);
    expect((await get<{ ticketIds: string[] }>('/api/factory/managed')).ticketIds.sort()).toEqual(['a', 'b']);
    /* a ticket the factory holds cannot be handed over again, on any floor */
    const again = await call('POST', `/api/factory/tickets/a/transfer?floor=default`, {});
    expect(again.statusCode).toBe(400);
  });

  it('sends a ticket to another floor by hand: it lands in that floor\'s Inbound', async () => {
    const dev = await add('Dev');
    await call('POST', '/api/factory/tickets/a/transfer', {});
    const sent = await call('POST', '/api/factory/tickets/a/send', { floorId: dev });
    expect(sent.statusCode).toBe(200);
    const there = await get<FactorySnapshot>(`/api/factory/state?floor=${dev}`);
    const inbound = there.floor.layout.machines.find((m) => m.kind === 'zone' && m.inbound)!;
    expect(there.tickets.map((t) => [t.ticketId, t.machineId])).toEqual([['a', inbound.id]]);
    expect((await call('POST', '/api/factory/tickets/a/send', { floorId: dev })).statusCode).toBe(400);     // already there
    expect((await call('POST', '/api/factory/tickets/a/send', { floorId: 'nope' })).statusCode).toBe(400);
    expect((await call('POST', '/api/factory/tickets/zzz/send', { floorId: dev })).statusCode).toBe(400);   // not on the floor
  });

  it('removes a floor: its tickets go to the home floor\'s Inbound; the home floor stays', async () => {
    const dev = await add('Dev');
    await call('PUT', `/api/factory/layout?floor=${dev}`, { layout: layout(zone('dev-inbound', 0, 0, { inbound: true }), port('dev-in', 6, 0, 'arrival')) });
    const home = (await get<{ layout: FactoryLayout }>('/api/factory/layout')).layout;
    await call('PUT', '/api/factory/layout', { layout: { ...home, machines: [...home.machines, port('to-dev', 20, 0, 'departure', { to: 'dev-in', toFloor: dev })] } });
    await call('POST', `/api/factory/tickets/a/transfer?floor=${dev}`, {});
    await call('POST', `/api/factory/tickets/b/transfer?floor=${dev}`, {});

    expect((await call('DELETE', '/api/factory/floors/default')).statusCode).toBe(400);
    const gone = await call('DELETE', `/api/factory/floors/${dev}`);
    expect(gone.json()).toMatchObject({ removed: dev, moved: 2 });
    expect((await floors()).map((f) => f.id)).toEqual(['default']);
    const state = await get<FactorySnapshot>('/api/factory/state');
    const inbound = state.floor.layout.machines.find((m) => m.kind === 'zone' && m.inbound)!;
    expect(state.tickets.map((t) => [t.ticketId, t.machineId]).sort()).toEqual([['a', inbound.id], ['b', inbound.id]]);
    /* what led there leads nowhere now */
    expect(state.floor.layout.machines.find((m) => m.id === 'to-dev')).not.toHaveProperty('toFloor');
    expect((await call('GET', `/api/factory/state?floor=${dev}`)).statusCode).toBe(404);
    expect((await call('DELETE', `/api/factory/floors/${dev}`)).statusCode).toBe(400);
  });

  it('the emergency stop and the run limits hold for the whole factory', async () => {
    const dev = await add('Dev');
    await call('POST', `/api/factory/halt?floor=${dev}`, { on: true });
    expect((await get<FactorySnapshot>('/api/factory/state')).floor.settings.halted).toBe(true);
    await call('POST', '/api/factory/halt', { on: false });
    expect((await get<FactorySnapshot>(`/api/factory/state?floor=${dev}`)).floor.settings.halted).toBeFalsy();
    await call('PUT', `/api/factory/settings?floor=${dev}`, { maxConcurrentRuns: 7, maxRunsPerHour: 33 });
    expect((await get<FactorySnapshot>('/api/factory/state')).floor.settings).toMatchObject({ maxConcurrentRuns: 7, maxRunsPerHour: 33 });
  });
});
