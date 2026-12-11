/**
 * Integration — deliverable versions (#992) through a real SQLite database: migration 058, both stores and the
 * single write path. Runs under Bun only (`bun run test:bun`): `bun:sqlite`.
 *
 * Why it matters: NaS corrects one word of an agent's spec instead of asking an agent for a "v2" copy, and every
 * earlier state of the document stays readable. What only the database can prove: the backfill keeps the
 * numbers already quoted, a save of the deliverable row never wipes its history (the cascade), and two writers
 * can never both get the same version number.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteConnection } from '../../src/infrastructure/adapters/sqlite/connection.js';
import { SqliteDeliverableStoreAdapter } from '../../src/infrastructure/adapters/sqlite/sqlite-deliverable-store.adapter.js';
import { SqliteDeliverableVersionStoreAdapter } from '../../src/infrastructure/adapters/sqlite/sqlite-deliverable-version-store.adapter.js';
import { runPendingMigrations } from '../../src/infrastructure/migrations/run-migrations.js';
import versionsMigration from '../../src/infrastructure/migrations/migrations/058_deliverable_versions.js';
import type { MigrationContext } from '../../src/infrastructure/migrations/types.js';
import { DeliverableVersionsUseCase } from '../../src/application/use-cases/deliverable-versions.js';
import { SubmitDeliverableUseCase } from '../../src/application/use-cases/submit-deliverable.js';
import { FakeConfigPort, FakeLoggerPort } from '../helpers/fakes.js';

const NOW = '2026-11-15T10:00:00.000Z';
const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

let conn: SqliteConnection;
let deliverables: SqliteDeliverableStoreAdapter;
let versions: SqliteDeliverableVersionStoreAdapter;
let useCase: DeliverableVersionsUseCase;
let events: Record<string, unknown>[];
let activities: { action: string; changes: Record<string, { to: unknown }> }[];

const ctx = (): MigrationContext => ({
  adapter: 'sqlite',
  exec: async (sql) => { conn.db.exec(sql); },
  query: async (sql) => conn.db.prepare(sql).all() as Record<string, unknown>[],
  dialect: (v) => v.sqlite ?? null,
});

function insertLegacy(id: string, version: number, agentName = 'Factory → Cadrage', type = 'spec') {
  conn.db.prepare(`INSERT INTO deliverables (id, ticket_id, agent_name, type, title, content, version, status, created_at, updated_at)
    VALUES (?, 't-1', ?, ?, 'Spec', 'line 1\nline 2', ?, 'final', ?, ?)`).run(id, agentName, type, version, NOW, NOW);
}

beforeEach(async () => {
  conn = new SqliteConnection(':memory:');
  await conn.init();
  await runPendingMigrations('sqlite', conn, silent as never);
  conn.db.exec(`
    INSERT INTO boards (id, name, emoji, created_at, updated_at) VALUES ('b-1', 'Board', '', datetime('now'), datetime('now'));
    INSERT INTO tickets (id, board_id, display_id, title, description, status, priority, position, tags, links, status_changed_at, created_at, updated_at)
    VALUES ('t-1', 'b-1', 1, 'Ticket', '', 'todo', 'none', 0, '[]', '[]', datetime('now'), datetime('now'), datetime('now'));
  `);
  deliverables = new SqliteDeliverableStoreAdapter(conn);
  versions = new SqliteDeliverableVersionStoreAdapter(conn);
  events = [];
  activities = [];
  const ticketStore = { saveActivity: async (a: never) => { activities.push(a); } };
  useCase = new DeliverableVersionsUseCase(
    deliverables, versions, ticketStore as never, new FakeConfigPort(), new FakeLoggerPort(),
    { emit: (e: Record<string, unknown>) => { events.push(e); } } as never,
  );
});

afterEach(() => conn.close?.());

describe('migration 058 — the history starts where the counter is', () => {
  it('gives every existing deliverable one version carrying its current number, and a rerun adds nothing', async () => {
    insertLegacy('d-old', 4);
    insertLegacy('d-user', 1, 'user');
    await versionsMigration.up(ctx());
    await versionsMigration.up(ctx());

    const list = await useCase.list('d-old');
    // "v4" was already quoted in comments: renumbering to v1 would make those references lie.
    expect(list.current).toBe(4);
    expect(list.historyStartsAt).toBe(4);
    expect(list.versions).toHaveLength(1);
    expect(list.versions[0]).toMatchObject({ version: 4, authorKind: 'agent', authorName: 'Factory → Cadrage', createdAt: NOW });
    expect((await useCase.list('d-user')).versions[0]!.authorKind).toBe('human');
  });
});

describe('creating and editing', () => {
  async function submit() {
    const submitUc = new SubmitDeliverableUseCase(deliverables, { saveActivity: async () => {} } as never, new FakeConfigPort(), new FakeLoggerPort(), versions);
    return submitUc.execute({ ticketId: 't-1', agentName: 'Factory → Spec', type: 'spec', title: 'Spec', content: 'a\nb\nc' });
  }

  it('freezes v1 at creation, then each text change adds the next version without touching the older ones', async () => {
    const d = await submit();
    const r = await useCase.execute({ deliverableId: d.id, content: 'a\nB\nc', name: '  Fix b  ', author: { kind: 'human', name: 'NaS' } });

    expect(r.outcome).toBe('created');
    const list = await useCase.list(d.id);
    expect(list.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(list.versions[0]).toMatchObject({ name: 'Fix b', authorKind: 'human', authorName: 'NaS', isCurrent: true });
    expect((await useCase.get(d.id, 1)).content).toBe('a\nb\nc');
    // The deliverable row is the copy every list, prompt and search reads.
    expect((await deliverables.getById(d.id))).toMatchObject({ version: 2, content: 'a\nB\nc' });
    expect(events.at(-1)).toMatchObject({ type: 'deliverable.updated', newVersion: 2, versionName: 'Fix b', authorKind: 'human' });
    expect(activities.at(-1)).toMatchObject({ action: 'deliverable_versioned' });
  });

  it('a status-only change edits the current version in place and creates nothing', async () => {
    const d = await submit();
    await useCase.execute({ deliverableId: d.id, content: 'x', author: { kind: 'cli', name: 'cli' } });
    const r = await useCase.execute({ deliverableId: d.id, status: 'final', author: { kind: 'cli', name: 'cli' } });

    expect(r.outcome).toBe('status');
    const list = await useCase.list(d.id);
    expect(list.versions.map((v) => [v.version, v.status])).toEqual([[2, 'final'], [1, 'draft']]);
    expect(events.at(-1)).toMatchObject({ newVersion: null, oldStatus: 'draft', newStatus: 'final' });
  });

  it('identical content creates nothing', async () => {
    const d = await submit();
    const r = await useCase.execute({ deliverableId: d.id, content: 'a\nb\nc', author: { kind: 'cli', name: 'cli' } });
    expect(r.outcome).toBe('unchanged');
    expect((await useCase.list(d.id)).versions).toHaveLength(1);
  });

  it('a stale base version is a conflict that names the current version, and writes nothing', async () => {
    const d = await submit();
    await useCase.execute({ deliverableId: d.id, content: 'agent edit', author: { kind: 'agent', name: 'Factory → Cadrage' } });

    const err = await useCase.execute({ deliverableId: d.id, content: 'my edit', baseVersion: 1, author: { kind: 'human', name: 'NaS' } })
      .catch((e: unknown) => e) as { code: string; details: { current: { version: number; authorName: string } } };
    expect(err.code).toBe('VERSION_CONFLICT');
    expect(err.details.current).toMatchObject({ version: 2, authorName: 'Factory → Cadrage' });
    expect((await useCase.list(d.id)).versions).toHaveLength(2);
  });

  it('two writers racing for the same number never both get it', async () => {
    const d = await submit();
    await Promise.all([
      useCase.execute({ deliverableId: d.id, content: 'one', author: { kind: 'cli', name: 'a' } }),
      useCase.execute({ deliverableId: d.id, content: 'two', author: { kind: 'cli', name: 'b' } }),
    ]);
    const nums = (await useCase.list(d.id)).versions.map((v) => v.version);
    expect(new Set(nums).size).toBe(nums.length);
  });

  it('restoring records where it came from and keeps every version', async () => {
    const d = await submit();
    await useCase.execute({ deliverableId: d.id, content: 'v2', author: { kind: 'human', name: 'NaS' } });
    await useCase.execute({ deliverableId: d.id, content: 'a\nb\nc', restoredFrom: 1, name: 'Restored from v1', author: { kind: 'human', name: 'NaS' } });
    const list = await useCase.list(d.id);
    expect(list.versions.map((v) => [v.version, v.restoredFrom])).toEqual([[3, 1], [2, null], [1, null]]);
  });

  it('refuses empty content and system summaries', async () => {
    const d = await submit();
    await expect(useCase.execute({ deliverableId: d.id, content: '   ', author: { kind: 'cli', name: 'cli' } }))
      .rejects.toMatchObject({ code: 'CONTENT_EMPTY' });
    insertLegacy('sum', 3, 'system', 'ticket-summary');
    await expect(useCase.execute({ deliverableId: 'sum', content: 'x', author: { kind: 'cli', name: 'cli' } }))
      .rejects.toMatchObject({ code: 'SYSTEM_DELIVERABLE' });
    // A summary is regenerated in place: it shows one version, never a growing history.
    expect((await useCase.list('sum')).versions.map((v) => v.version)).toEqual([3]);
  });

  it('saving the deliverable row keeps its history; deleting the deliverable takes it along', async () => {
    const d = await submit();
    await useCase.execute({ deliverableId: d.id, content: 'v2', author: { kind: 'cli', name: 'cli' } });
    const row = (await deliverables.getById(d.id))!;
    await deliverables.save(row);
    expect(await versions.list(d.id)).toHaveLength(2);

    await deliverables.remove(d.id);
    expect(await versions.list(d.id)).toHaveLength(0);
  });

  it('a deliverable with no version row (written before versioning) gets one before it is built upon', async () => {
    insertLegacy('d-gap', 2);
    conn.db.prepare('DELETE FROM deliverable_versions WHERE deliverable_id = ?').run('d-gap');
    await useCase.execute({ deliverableId: 'd-gap', content: 'new', author: { kind: 'cli', name: 'cli' } });
    expect((await useCase.list('d-gap')).versions.map((v) => v.version)).toEqual([3, 2]);
  });
});
