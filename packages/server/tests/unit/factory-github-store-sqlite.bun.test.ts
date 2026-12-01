/**
 * Integration — the GitHub Intakes' tables through a real SQLite database (migration 054 + adapter). Runs under Bun only
 * (`bun run test:bun`): `bun:sqlite`.
 *
 * What only the database can prove: one claim per issue whichever intake asks (two intakes seeing the same issue create
 * one ticket), a state read back as it was written, and a removed machine leaving no state nor log behind.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteConnection } from '../../src/infrastructure/adapters/sqlite/connection.js';
import { SqliteFactoryStore } from '../../src/factory/sqlite-factory-store.js';
import { runPendingMigrations } from '../../src/infrastructure/migrations/run-migrations.js';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
const NOW = '2026-12-01T09:00:00.000Z';
let conn: SqliteConnection;
let store: SqliteFactoryStore;

beforeEach(async () => {
  conn = new SqliteConnection(':memory:');
  await conn.init();
  await runPendingMigrations('sqlite', conn, silent as never);
  store = new SqliteFactoryStore(conn);
});

describe('054_factory_github_intakes', () => {
  it('lets one intake only claim an issue, and swaps its ticket only from what it still is', async () => {
    expect(await store.claimGithubIssue('odys-travel/odys-saas#1', 'g1', NOW)).toBe(true);
    expect(await store.claimGithubIssue('odys-travel/odys-saas#1', 'g2', NOW)).toBe(false);
    expect(await store.swapGithubClaim('odys-travel/odys-saas#1', 'x', 't1', NOW)).toBe(false);
    expect(await store.swapGithubClaim('odys-travel/odys-saas#1', '', 't1', NOW)).toBe(true);
    expect(await store.getGithubClaim('odys-travel/odys-saas#1')).toEqual({ issueKey: 'odys-travel/odys-saas#1', machineId: 'g1', ticketId: 't1', createdAt: NOW });
    await store.releaseGithubClaim('odys-travel/odys-saas#1');
    expect(await store.getGithubClaim('odys-travel/odys-saas#1')).toBeNull();
  });

  it('reads a state back as written, and forgets a removed machine with its log', async () => {
    const row = { machineId: 'g1', floorId: 'default', known: ['odys-travel/odys-saas#1'], configKey: 'org:odys-travel/3|', startedAt: NOW, lastPullAt: NOW, lastPullOk: false, lastError: 'down', rateLimitedUntil: null, importTotal: 10, importDone: 3, importFailed: 1, updatedAt: NOW };
    await store.saveGithubState(row);
    await store.saveGithubState({ ...row, lastPullOk: true, lastError: null });
    expect(await store.listGithubStates('default')).toEqual([{ ...row, lastPullOk: true, lastError: null }]);
    await store.saveGithubLog({ id: 'l1', machineId: 'g1', at: NOW, kind: 'empty', text: null, ticketId: null, ticketDisplayId: null, issueKey: null, issueTitle: null, repeat: 1 });
    await store.saveGithubLog({ id: 'l1', machineId: 'g1', at: '2026-12-01T09:05:00.000Z', kind: 'empty', text: null, ticketId: null, ticketDisplayId: null, issueKey: null, issueTitle: null, repeat: 2 });
    expect((await store.listGithubLog('g1', '2026-11-01T00:00:00.000Z')).map((r) => r.repeat)).toEqual([2]);
    await store.saveGithubStat({ machineId: 'g1', hour: '2026-12-01T09', created: 2, skipped: 1 });
    expect(await store.listGithubStats('2026-12-01T00')).toEqual([{ machineId: 'g1', hour: '2026-12-01T09', created: 2, skipped: 1 }]);
    await store.deleteGithubMachine('g1');
    expect(await store.listGithubStates('default')).toEqual([]);
    expect(await store.listGithubLog('g1', '2026-11-01T00:00:00.000Z')).toEqual([]);
  });
});
