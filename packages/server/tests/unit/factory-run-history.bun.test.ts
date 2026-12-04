/**
 * Integration — a station keeps its runs, its costs and its place in the stats when it changes floor or is built
 * again: the real module and its real routes over a real SQLite database. Runs under Bun only (`bun run test:bun`).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { SqliteConnection } from '../../src/infrastructure/adapters/sqlite/connection.js';
import { SqliteFactoryStore } from '../../src/factory/sqlite-factory-store.js';
import { runPendingMigrations } from '../../src/infrastructure/migrations/run-migrations.js';
import { EventBus } from '../../src/application/event-bus.js';
import { FactoryModule, createFactoryModule } from '../../src/factory/factory.module.js';
import { factoryRoutes } from '../../src/factory/factory.routes.js';
import { registerErrorHandler } from '../../src/infrastructure/http/error-handler.js';
import type { FactoryStats } from '../../src/factory/stats.js';
import type { FactoryLayout, FactoryRunRow, MachineSpec } from '../../src/factory/types.js';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
const station = (id: string, name: string): MachineSpec => ({ id, kind: 'station', x: 20, y: 20, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8 } as MachineSpec);

let conn: SqliteConnection, store: SqliteFactoryStore, factory: FactoryModule, app: FastifyInstance;
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => app.inject({ method, url, ...(payload !== undefined ? { payload: payload as object } : {}) });
const layoutOf = async (floor: string) => ((await call('GET', `/api/factory/layout?floor=${floor}`)).json() as { layout: FactoryLayout }).layout;
const put = (floor: string, layout: FactoryLayout) => call('PUT', `/api/factory/layout?floor=${floor}`, { layout });
const add = async (floor: string, m: MachineSpec) => { const l = await layoutOf(floor); return put(floor, { ...l, machines: [...l.machines, m] }); };
const remove = async (floor: string, id: string) => { const l = await layoutOf(floor); return put(floor, { ...l, machines: l.machines.filter((m) => m.id !== id) }); };
/** What the cost layer reads: each machine on the floor, with its runs and what they cost. */
const costs = async (floor: string) => ((await call('GET', `/api/factory/stats?floor=${floor}&days=7`)).json() as FactoryStats).machines.map((m) => [m.machineId, m.onFloor, m.runs, m.costUsd]);
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const ran = (id: string, machineId: string, machineName: string, hours: number): FactoryRunRow =>
  ({ id, ticketId: 't-1', floorId: 'default', machineId, machineName, executor: 'agent', status: 'completed', outcome: 'ok', executionId: `e-${id}`, error: null, startedAt: ago(hours), finishedAt: ago(hours - 0.5) });

beforeEach(async () => {
  conn = new SqliteConnection(':memory:');
  await conn.init();
  await runPendingMigrations('sqlite', conn, silent as never);
  conn.db.exec(`
    INSERT INTO boards (id, name, emoji, created_at, updated_at) VALUES ('b-1', 'Board', '', datetime('now'), datetime('now'));
    INSERT INTO tickets (id, board_id, display_id, title, description, status, priority, position, tags, links, status_changed_at, created_at, updated_at)
    VALUES ('t-1', 'b-1', 1, 'Ticket', '', 'todo', 'none', 0, '[]', '[]', datetime('now'), datetime('now'), datetime('now'));
  `);
  store = new SqliteFactoryStore(conn);
  factory = createFactoryModule({
    store, eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
    ticketStore: { getTicketById: async () => null } as never,
    skillStore: {} as never, personaStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
    /* every run cost a dollar and a half */
    agentEventStore: { getExecutionsByTicket: async () => ['r1', 'r2', 'r3'].map((r) => ({ id: `e-${r}`, ticketId: 't-1', startedAt: ago(1), costUsd: 1.5 })) } as never,
    applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
    logger: { warn: () => {}, info: () => {} },
  })!;
  await factory.ensureReady();
  app = Fastify({ logger: false });
  registerErrorHandler(app);
  await app.register(factoryRoutes(factory));
});
afterEach(async () => { await app.close(); conn.close(); });

describe('a station and its runs', () => {
  it('cut from a floor and put down on another under its id: its costs are shown there, at once', async () => {
    const lab = ((await call('POST', '/api/factory/floors', { name: 'Lab' })).json() as { floor: { id: string } }).floor.id;
    expect((await add('default', station('dev', 'Dev'))).statusCode).toBe(200);
    await store.saveRun(ran('r1', 'dev', 'Dev', 30));
    await store.saveRun(ran('r2', 'dev', 'Dev', 20));
    expect(await costs('default')).toEqual([['dev', true, 2, 3]]);
    expect(await costs(lab)).toEqual([]);

    expect((await remove('default', 'dev')).statusCode).toBe(200);
    expect((await add(lab, station('dev', 'Dev'))).statusCode).toBe(200);
    /* no wait for the stats kept a minute: they were counted again */
    expect(await costs(lab)).toEqual([['dev', true, 2, 3]]);
    expect(await costs('default')).toEqual([]);
  });

  it('built again under a new id (what a paste did before): reattach shows the plan, then gives the runs back', async () => {
    const lab = ((await call('POST', '/api/factory/floors', { name: 'Lab' })).json() as { floor: { id: string } }).floor.id;
    await store.saveRun(ran('r1', 'old-dev', 'Dev', 30));
    await store.saveRun(ran('r2', 'old-dev', 'Dev', 20));
    await store.saveRun(ran('r3', 'old-qa', 'QA', 10));
    await add(lab, station('new-dev', 'Dev'));
    /* the bug as it was lived: the runs are there, on a machine that is on no floor, and the station shows nothing */
    expect(await costs('default')).toEqual([['old-dev', false, 2, 3], ['old-qa', false, 1, 1.5]]);
    expect(await costs(lab)).toEqual([]);

    const dry = (await call('POST', '/api/factory/runs/reattach', {})).json() as { applied: boolean; moved: number; moves: { from: { machineId: string; runs: number }; to: { id: string; floor: string }; why: string }[]; left: { from: { machineId: string }; reason: string }[] };
    expect(dry).toMatchObject({ applied: false, moved: 0 });
    expect(dry.moves.map((m) => [m.from.machineId, m.from.runs, m.to.id, m.to.floor, m.why])).toEqual([['old-dev', 2, 'new-dev', 'Lab', 'name']]);
    expect(dry.left.map((l) => [l.from.machineId, l.reason])).toEqual([['old-qa', 'no machine of this name on any floor']]);
    expect(await costs(lab)).toEqual([]);

    expect((await call('POST', '/api/factory/runs/reattach', { map: ['nope'] })).statusCode).toBe(400);
    const done = (await call('POST', '/api/factory/runs/reattach', { apply: true })).json() as { applied: boolean; moved: number };
    expect(done).toMatchObject({ applied: true, moved: 2 });
    expect(await costs(lab)).toEqual([['new-dev', true, 2, 3]]);
    expect(await costs('default')).toEqual([['old-qa', false, 1, 1.5]]);
  });
});
