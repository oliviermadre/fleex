/**
 * Integration — the chiefs' registry through a real SQLite database (migration 055 + adapter). Runs under Bun only
 * (`bun run test:bun`): `bun:sqlite`. What only the database can prove: the migration applies (with every migration
 * before it) and its `down()` drops the table, a case is a real upsert, and the filters read what they say.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteConnection } from '../../src/infrastructure/adapters/sqlite/connection.js';
import { SqliteFactoryStore } from '../../src/factory/sqlite-factory-store.js';
import { runPendingMigrations } from '../../src/infrastructure/migrations/run-migrations.js';
import chiefMigration from '../../src/infrastructure/migrations/migrations/057_factory_chief_cases.js';
import type { ChiefCaseRow } from '../../src/factory/types.js';

let conn: SqliteConnection;
let store: SqliteFactoryStore;
const at = (m: number) => new Date(Date.parse('2026-12-06T10:00:00.000Z') + m * 60_000).toISOString();
const row = (id: string, over: Partial<ChiefCaseRow> = {}): ChiefCaseRow => ({
  id, floorId: 'default', chiefId: 'c1', chiefName: 'Ada', kind: 'andon', ticketId: 't1', machineId: 's1', status: 'thinking',
  payload: { question: 'SQLite or Postgres?' }, costUsd: null, executionId: null, createdAt: at(0), updatedAt: at(0), ...over,
});

beforeEach(async () => {
  conn = new SqliteConnection(':memory:');
  await conn.init();
  await runPendingMigrations('sqlite', conn, { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never);
  store = new SqliteFactoryStore(conn);
});
afterEach(() => conn.close());

describe('factory_chief_cases (SQLite)', () => {
  it('is created by the migrations, and saves a case as an upsert with its payload as JSON', async () => {
    await store.saveChiefCase(row('a'));
    await store.saveChiefCase(row('a', { status: 'answered', payload: { question: 'SQLite or Postgres?', answer: 'SQLite' }, costUsd: 0.0123, executionId: 'e1', updatedAt: at(1) }));
    const got = await store.getChiefCase('a');
    expect(got).toMatchObject({ status: 'answered', payload: { answer: 'SQLite' }, costUsd: 0.0123, executionId: 'e1', chiefName: 'Ada' });
    expect(await store.getChiefCase('nope')).toBeNull();
  });
  it('lists the latest first, filtered by kind, ticket, machine, chief and date', async () => {
    await store.saveChiefCase(row('a', { createdAt: at(0) }));
    await store.saveChiefCase(row('b', { kind: 'gate', machineId: 'g1', createdAt: at(5) }));
    await store.saveChiefCase(row('c', { ticketId: 't2', chiefId: 'c2', createdAt: at(10) }));
    expect((await store.listChiefCases({})).map((c) => c.id)).toEqual(['c', 'b', 'a']);
    expect((await store.listChiefCases({ kind: 'gate' })).map((c) => c.id)).toEqual(['b']);
    expect((await store.listChiefCases({ ticketId: 't1' })).map((c) => c.id)).toEqual(['b', 'a']);
    expect((await store.listChiefCases({ machineId: 's1', chiefId: 'c1' })).map((c) => c.id)).toEqual(['a']);
    expect((await store.listChiefCases({ sinceIso: at(4) })).map((c) => c.id)).toEqual(['c', 'b']);
    expect((await store.listChiefCases({ limit: 1 })).map((c) => c.id)).toEqual(['c']);
  });
  it('down() drops the table', async () => {
    await chiefMigration.down!({ adapter: 'sqlite', exec: async (sql: string) => { conn.db.exec(sql); } } as never);
    expect(conn.db.prepare("SELECT name FROM sqlite_master WHERE name = 'factory_chief_cases'").get()).toBeNull();
  });
});
