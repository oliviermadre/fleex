/**
 * Integration — the webhooks' tables through a real SQLite database (migration 052 + adapter). Runs under Bun only
 * (`bun run test:bun`): `bun:sqlite`.
 *
 * What only the database can prove: one key per machine (regenerating replaces it in one write), and the unique key on
 * `(machine_id, external_id)` deciding between two calls that retry the same thing.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteConnection } from '../../src/infrastructure/adapters/sqlite/connection.js';
import { SqliteFactoryStore } from '../../src/factory/sqlite-factory-store.js';
import { runPendingMigrations } from '../../src/infrastructure/migrations/run-migrations.js';
import webhooksMigration from '../../src/infrastructure/migrations/migrations/052_factory_webhooks.js';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
const NOW = '2026-11-29T10:00:00.000Z';
let conn: SqliteConnection;
let store: SqliteFactoryStore;

beforeEach(async () => {
  conn = new SqliteConnection(':memory:');
  await conn.init();
  await runPendingMigrations('sqlite', conn, silent as never);
  store = new SqliteFactoryStore(conn);
});

describe('052_factory_webhooks', () => {
  it('keeps one key per machine: a new one replaces the old', async () => {
    await store.saveWebhookKey({ machineId: 'w1', floorId: 'default', keyHash: 'aa', keyPrefix: 'fx_wh_aaaa', createdAt: NOW, lastUsedAt: null });
    await store.saveWebhookKey({ machineId: 'w1', floorId: 'default', keyHash: 'bb', keyPrefix: 'fx_wh_bbbb', createdAt: NOW, lastUsedAt: null });
    await store.touchWebhookKey('w1', '2026-11-29T11:00:00.000Z');
    expect(await store.listWebhookKeys('default')).toEqual([{ machineId: 'w1', floorId: 'default', keyHash: 'bb', keyPrefix: 'fx_wh_bbbb', createdAt: NOW, lastUsedAt: '2026-11-29T11:00:00.000Z' }]);
    await store.deleteWebhookKey('w1');
    expect(await store.getWebhookKey('w1')).toBeNull();
  });

  it('lets one call only claim an external_id, and swaps its ticket only from what it still is', async () => {
    expect(await store.claimWebhookTicket('w1', 'sentry-1', NOW)).toBe(true);
    expect(await store.claimWebhookTicket('w1', 'sentry-1', NOW)).toBe(false);
    expect(await store.claimWebhookTicket('w2', 'sentry-1', NOW)).toBe(true);
    expect(await store.getWebhookTicket('w1', 'sentry-1')).toBe('');
    expect(await store.swapWebhookTicket('w1', 'sentry-1', '', 't1')).toBe(true);
    expect(await store.swapWebhookTicket('w1', 'sentry-1', '', 't2')).toBe(false);
    expect(await store.getWebhookTicket('w1', 'sentry-1')).toBe('t1');
    await store.releaseWebhookTicket('w1', 'sentry-1');
    expect(await store.getWebhookTicket('w1', 'sentry-1')).toBeNull();
  });

  it('keeps the log latest first, and counters per hour as written', async () => {
    const call = (id: string, at: string) => ({ id, machineId: 'w1', at, status: 401, reason: 'invalid key', ticketId: null, ticketDisplayId: null, repeat: 1, minute: at.slice(0, 16) });
    await store.saveWebhookCall(call('c1', NOW));
    await store.saveWebhookCall(call('c2', '2026-11-29T10:05:00.000Z'));
    await store.saveWebhookCall({ ...call('c1', NOW), repeat: 3 });
    expect((await store.listWebhookCalls('w1', 50)).map((c) => [c.id, c.repeat])).toEqual([['c2', 1], ['c1', 3]]);
    await store.deleteWebhookCalls(['c2']);
    expect(await store.listWebhookCalls('w1', 50)).toHaveLength(1);
    await store.saveWebhookStat({ machineId: 'w1', hour: '2026-11-29T10', received: 1, refused: 0 });
    await store.saveWebhookStat({ machineId: 'w1', hour: '2026-11-29T10', received: 2, refused: 5 });
    expect(await store.listWebhookStats('2026-11-29T09')).toEqual([{ machineId: 'w1', hour: '2026-11-29T10', received: 2, refused: 5 }]);
    expect(await store.listWebhookStats('2026-11-29T11')).toEqual([]);
  });

  it('leaves nothing behind once taken down', async () => {
    await webhooksMigration.down({ adapter: 'sqlite', exec: async (sql: string) => { conn.db.exec(sql); } } as never);
    const left = conn.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'factory_webhook%'").all();
    expect(left).toEqual([]);
  });
});
