import type { SqliteConnection } from '../infrastructure/adapters/sqlite/connection.js';
import type { ChiefStorePort, FactoryStorePort, LotStorePort, SchedulerStorePort } from './factory-store.port.js';
import type { WebhookCallRow, WebhookKeyRow, WebhookStatRow, WebhookStorePort } from './webhook-store.port.js';
import type { GithubClaimRow, GithubLogKind, GithubLogRow, GithubStateRow, GithubStatRow, GithubStorePort } from './github-store.port.js';
import type { ChiefCaseQuery, ChiefCaseRow, ChiefCaseKind, ChiefCaseStatus, FactoryLotRow, LotStatus, LotTrigger, RunMachineRow, FactoryFloorRow, FactoryItemRow, FactoryRunRow, FactoryTicketRow, ItemSource, RunExecutor, FactoryRunStatus, IntakePullRow, ItemBody, SchedulerRunRow, SchedulerStateRow, SchedulerOutcome, SchedulerTrigger } from './types.js';

interface FloorRow { id: string; name: string; layout: string; settings: string; created_at: string; updated_at: string }
interface TicketRow { ticket_id: string; floor_id: string; machine_id: string | null; state: string; created_at: string; updated_at: string }
interface RunRow {
  id: string; ticket_id: string; floor_id: string; machine_id: string; machine_name: string; executor: string; status: string;
  outcome: string | null; execution_id: string | null; error: string | null; started_at: string; finished_at: string | null;
}

export interface ItemDbRow {
  id: string; floor_id: string; source: string; source_key: string; title: string; author: string; excerpt: string; url: string | null;
  tags: string | string[]; fields?: unknown; messages: number; last_activity_at: string; intake_id: string | null; machine_id: string | null; state: unknown;
  archived_at: string | null; archived_reason: string | null; created_at: string; updated_at: string;
}
const iso = (v: string | null): string | null => (v ? new Date(v).toISOString() : null);
/** A row of `factory_items` as either driver returns it: JSON columns as text (SQLite) or already parsed (Postgres). */
export function itemFromRow(r: ItemDbRow): FactoryItemRow {
  const parse = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;
  return {
    id: r.id, floorId: r.floor_id, source: r.source as ItemSource, sourceKey: r.source_key, title: r.title, author: r.author, excerpt: r.excerpt,
    url: r.url, tags: parse<string[]>(r.tags) ?? [], fields: (r.fields == null ? {} : parse(r.fields)) ?? {}, messages: Number(r.messages) || 1, lastActivityAt: iso(r.last_activity_at)!,
    intakeId: r.intake_id, machineId: r.machine_id, state: r.state == null ? null : parse(r.state),
    archivedAt: iso(r.archived_at), archivedReason: (r.archived_reason as FactoryItemRow['archivedReason']) ?? null,
    createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
  };
}
export function itemToRow(i: FactoryItemRow, json: (v: unknown) => unknown): ItemDbRow {
  return {
    id: i.id, floor_id: i.floorId, source: i.source, source_key: i.sourceKey, title: i.title, author: i.author, excerpt: i.excerpt, url: i.url,
    tags: json(i.tags) as string, fields: json(i.fields ?? {}), messages: i.messages, last_activity_at: i.lastActivityAt, intake_id: i.intakeId, machine_id: i.machineId,
    state: i.state == null ? null : json(i.state), archived_at: i.archivedAt, archived_reason: i.archivedReason, created_at: i.createdAt, updated_at: i.updatedAt,
  };
}

export interface IntakePullDbRow { intake_id: string; floor_id: string; last_pulled_at: string | null; error: string | null; updated_at: string }
export const pullFromRow = (r: IntakePullDbRow): IntakePullRow => ({ intakeId: r.intake_id, floorId: r.floor_id, lastPulledAt: iso(r.last_pulled_at), error: r.error, updatedAt: iso(r.updated_at)! });
export const pullToRow = (r: IntakePullRow): IntakePullDbRow => ({ intake_id: r.intakeId, floor_id: r.floorId, last_pulled_at: r.lastPulledAt, error: r.error, updated_at: r.updatedAt });

/* the webhooks' tables, as either driver returns them */
export interface WebhookKeyDbRow { machine_id: string; floor_id: string; key_hash: string; key_prefix: string; created_at: string; last_used_at: string | null }
export const keyFromRow = (r: WebhookKeyDbRow): WebhookKeyRow => ({ machineId: r.machine_id, floorId: r.floor_id, keyHash: r.key_hash, keyPrefix: r.key_prefix, createdAt: iso(r.created_at)!, lastUsedAt: iso(r.last_used_at) });
export const keyToRow = (r: WebhookKeyRow): WebhookKeyDbRow => ({ machine_id: r.machineId, floor_id: r.floorId, key_hash: r.keyHash, key_prefix: r.keyPrefix, created_at: r.createdAt, last_used_at: r.lastUsedAt });
export interface WebhookCallDbRow { id: string; machine_id: string; at: string; status: number; reason: string | null; ticket_id: string | null; ticket_display_id: number | null; repeat: number; minute: string }
export const callFromRow = (r: WebhookCallDbRow): WebhookCallRow => ({
  id: r.id, machineId: r.machine_id, at: iso(r.at)!, status: Number(r.status), reason: r.reason, ticketId: r.ticket_id,
  ticketDisplayId: r.ticket_display_id == null ? null : Number(r.ticket_display_id), repeat: Number(r.repeat) || 1, minute: r.minute,
});
export const callToRow = (r: WebhookCallRow): WebhookCallDbRow => ({ id: r.id, machine_id: r.machineId, at: r.at, status: r.status, reason: r.reason, ticket_id: r.ticketId, ticket_display_id: r.ticketDisplayId, repeat: r.repeat, minute: r.minute });
export interface WebhookStatDbRow { machine_id: string; hour: string; received: number; refused: number }
export const statFromRow = (r: WebhookStatDbRow): WebhookStatRow => ({ machineId: r.machine_id, hour: r.hour, received: Number(r.received) || 0, refused: Number(r.refused) || 0 });

/* the GitHub Intakes' tables, as either driver returns them */
export interface GithubStateDbRow {
  machine_id: string; floor_id: string; known: string | string[]; config_key: string; started_at: string | null; last_pull_at: string | null;
  last_pull_ok: number | boolean | null; last_error: string | null; rate_limited_until: string | null;
  import_total: number | null; import_done: number; import_failed: number; updated_at: string;
}
export const githubStateFromRow = (r: GithubStateDbRow): GithubStateRow => ({
  machineId: r.machine_id, floorId: r.floor_id, known: (typeof r.known === 'string' ? JSON.parse(r.known) : r.known) ?? [], configKey: r.config_key ?? '',
  startedAt: iso(r.started_at), lastPullAt: iso(r.last_pull_at), lastPullOk: r.last_pull_ok == null ? null : Boolean(Number(r.last_pull_ok)), lastError: r.last_error,
  rateLimitedUntil: iso(r.rate_limited_until), importTotal: r.import_total == null ? null : Number(r.import_total), importDone: Number(r.import_done) || 0, importFailed: Number(r.import_failed) || 0,
  updatedAt: iso(r.updated_at)!,
});
export const githubStateToRow = (r: GithubStateRow): GithubStateDbRow => ({
  machine_id: r.machineId, floor_id: r.floorId, known: JSON.stringify(r.known), config_key: r.configKey, started_at: r.startedAt, last_pull_at: r.lastPullAt,
  last_pull_ok: r.lastPullOk == null ? null : r.lastPullOk ? 1 : 0, last_error: r.lastError, rate_limited_until: r.rateLimitedUntil,
  import_total: r.importTotal, import_done: r.importDone, import_failed: r.importFailed, updated_at: r.updatedAt,
});
export interface GithubLogDbRow { id: string; machine_id: string; at: string; kind: string; text: string | null; ticket_id: string | null; ticket_display_id: number | null; issue_key: string | null; issue_title: string | null; repeat: number }
export const githubLogFromRow = (r: GithubLogDbRow): GithubLogRow => ({
  id: r.id, machineId: r.machine_id, at: iso(r.at)!, kind: r.kind as GithubLogKind, text: r.text, ticketId: r.ticket_id,
  ticketDisplayId: r.ticket_display_id == null ? null : Number(r.ticket_display_id), issueKey: r.issue_key, issueTitle: r.issue_title, repeat: Number(r.repeat) || 1,
});
export const githubLogToRow = (r: GithubLogRow): GithubLogDbRow => ({
  id: r.id, machine_id: r.machineId, at: r.at, kind: r.kind, text: r.text, ticket_id: r.ticketId, ticket_display_id: r.ticketDisplayId, issue_key: r.issueKey, issue_title: r.issueTitle, repeat: r.repeat,
});
export interface GithubStatDbRow { machine_id: string; hour: string; created: number; skipped: number }
export const githubStatFromRow = (r: GithubStatDbRow): GithubStatRow => ({ machineId: r.machine_id, hour: r.hour, created: Number(r.created) || 0, skipped: Number(r.skipped) || 0 });
export interface GithubClaimDbRow { issue_key: string; machine_id: string; ticket_id: string; created_at: string }
export const githubClaimFromRow = (r: GithubClaimDbRow): GithubClaimRow => ({ issueKey: r.issue_key, machineId: r.machine_id, ticketId: r.ticket_id, createdAt: iso(r.created_at)! });

/** A run's verdict as it is stored (JSON text), and read back; what cannot be read is no verdict. */
export const verdictToRow = (r: FactoryRunRow): string | null => (r.verdict ? JSON.stringify(r.verdict) : null);
function verdictFromRow(v: unknown): FactoryRunRow['verdict'] {
  if (typeof v !== 'string' || !v) return null;
  try { return JSON.parse(v) as FactoryRunRow['verdict']; } catch { return null; }
}
export function runFromRow(r: RunRow & { item_id?: string; reply?: string | null; deliverable_id?: string | null; verdict?: string | null }): FactoryRunRow {
  return {
    ...(r.verdict ? { verdict: verdictFromRow(r.verdict) } : {}),
    ...(r.item_id ? { reply: r.reply ?? null, deliverableId: r.deliverable_id ?? null } : {}),
    id: r.id, ticketId: r.item_id ?? r.ticket_id, floorId: r.floor_id, machineId: r.machine_id, machineName: r.machine_name,
    executor: r.executor as RunExecutor, status: r.status as FactoryRunStatus, outcome: r.outcome, executionId: r.execution_id,
    error: r.error, startedAt: new Date(r.started_at).toISOString(), finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
  };
}

export interface SchedulerStateDbRow { machine_id: string; floor_id: string; next_run_at: string | null; consecutive_failures: number; paused_at: string | null; paused_reason: string | null; updated_at: string }
export const schedulerStateFromRow = (r: SchedulerStateDbRow): SchedulerStateRow => ({
  machineId: r.machine_id, floorId: r.floor_id, nextRunAt: iso(r.next_run_at), consecutiveFailures: Number(r.consecutive_failures) || 0,
  pausedAt: iso(r.paused_at), pausedReason: r.paused_reason, updatedAt: iso(r.updated_at)!,
});
export const schedulerStateToRow = (r: SchedulerStateRow): SchedulerStateDbRow => ({
  machine_id: r.machineId, floor_id: r.floorId, next_run_at: r.nextRunAt, consecutive_failures: r.consecutiveFailures, paused_at: r.pausedAt, paused_reason: r.pausedReason, updated_at: r.updatedAt,
});
export interface SchedulerRunDbRow {
  id: string; floor_id: string; machine_id: string; trigger: string; outcome: string; due_at: string | null; started_at: string; finished_at: string | null;
  ticket_id: string | null; reason: string | null; execution_id: string | null; deliverable_id: string | null;
}
export interface LotDbRow {
  id: string; floor_id: string; machine_id: string; machine_name: string; trigger: string; status: string; ticket_ids: string;
  due_at: string | null; attempts: number; created_at: string; started_at: string | null; finished_at: string | null;
  execution_id: string | null; error: string | null; reply: string | null;
}
export const lotFromRow = (r: LotDbRow): FactoryLotRow => {
  let ids: unknown = []; try { ids = JSON.parse(r.ticket_ids); } catch { ids = []; }
  return {
    id: r.id, floorId: r.floor_id, machineId: r.machine_id, machineName: r.machine_name ?? '', trigger: r.trigger as LotTrigger, status: r.status as LotStatus,
    ticketIds: Array.isArray(ids) ? ids.map(String) : [], dueAt: iso(r.due_at), attempts: Number(r.attempts) || 0,
    createdAt: iso(r.created_at)!, startedAt: iso(r.started_at), finishedAt: iso(r.finished_at), executionId: r.execution_id, error: r.error, reply: r.reply,
  };
};
export const lotToRow = (r: FactoryLotRow): LotDbRow => ({
  id: r.id, floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, trigger: r.trigger, status: r.status, ticket_ids: JSON.stringify(r.ticketIds),
  due_at: r.dueAt, attempts: r.attempts, created_at: r.createdAt, started_at: r.startedAt, finished_at: r.finishedAt, execution_id: r.executionId, error: r.error, reply: r.reply,
});
export const schedulerRunFromRow = (r: SchedulerRunDbRow): SchedulerRunRow => ({
  id: r.id, floorId: r.floor_id, machineId: r.machine_id, trigger: r.trigger as SchedulerTrigger, outcome: r.outcome as SchedulerOutcome, dueAt: iso(r.due_at),
  startedAt: iso(r.started_at)!, finishedAt: iso(r.finished_at), ticketId: r.ticket_id, reason: r.reason, executionId: r.execution_id, deliverableId: r.deliverable_id,
});
export const schedulerRunToRow = (r: SchedulerRunRow): SchedulerRunDbRow => ({
  id: r.id, floor_id: r.floorId, machine_id: r.machineId, trigger: r.trigger, outcome: r.outcome, due_at: r.dueAt, started_at: r.startedAt, finished_at: r.finishedAt,
  ticket_id: r.ticketId, reason: r.reason, execution_id: r.executionId, deliverable_id: r.deliverableId,
});

export interface ChiefCaseDbRow {
  id: string; floor_id: string; chief_id: string; chief_name: string; kind: string; ticket_id: string | null; machine_id: string | null; status: string;
  payload: unknown; cost_usd: number | null; execution_id: string | null; created_at: string; updated_at: string;
}
export const chiefCaseFromRow = (r: ChiefCaseDbRow): ChiefCaseRow => ({
  id: r.id, floorId: r.floor_id, chiefId: r.chief_id, chiefName: r.chief_name, kind: r.kind as ChiefCaseKind, ticketId: r.ticket_id, machineId: r.machine_id,
  status: r.status as ChiefCaseStatus, payload: (typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload) as Record<string, unknown> ?? {},
  costUsd: r.cost_usd == null ? null : Number(r.cost_usd), executionId: r.execution_id, createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
});
export const chiefCaseToRow = (c: ChiefCaseRow, json: (v: unknown) => unknown): ChiefCaseDbRow => ({
  id: c.id, floor_id: c.floorId, chief_id: c.chiefId, chief_name: c.chiefName, kind: c.kind, ticket_id: c.ticketId, machine_id: c.machineId, status: c.status,
  payload: json(c.payload ?? {}), cost_usd: c.costUsd, execution_id: c.executionId, created_at: c.createdAt, updated_at: c.updatedAt,
});

export class SqliteFactoryStore implements FactoryStorePort, LotStorePort, SchedulerStorePort, WebhookStorePort, GithubStorePort, ChiefStorePort {
  constructor(private readonly conn: SqliteConnection) {}

  async getFloor(id: string): Promise<FactoryFloorRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_floors WHERE id = ?').get(id) as FloorRow | undefined;
    return r ? { id: r.id, name: r.name, layout: JSON.parse(r.layout), settings: JSON.parse(r.settings), createdAt: r.created_at, updatedAt: r.updated_at } : null;
  }

  async listFloors(): Promise<FactoryFloorRow[]> {
    const rows = this.conn.db.prepare('SELECT * FROM factory_floors ORDER BY created_at ASC, id ASC').all() as FloorRow[];
    return rows.map((r) => ({ id: r.id, name: r.name, layout: JSON.parse(r.layout), settings: JSON.parse(r.settings), createdAt: r.created_at, updatedAt: r.updated_at }));
  }

  async saveFloor(f: FactoryFloorRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_floors (id, name, layout, settings, created_at, updated_at)
      VALUES (@id, @name, @layout, @settings, @created_at, @updated_at)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, layout = excluded.layout, settings = excluded.settings, updated_at = excluded.updated_at
    `).run({ id: f.id, name: f.name, layout: JSON.stringify(f.layout), settings: JSON.stringify(f.settings), created_at: f.createdAt, updated_at: f.updatedAt });
  }

  async listTickets(floorId: string): Promise<FactoryTicketRow[]> {
    const rows = this.conn.db.prepare('SELECT * FROM factory_tickets WHERE floor_id = ? ORDER BY created_at ASC').all(floorId) as TicketRow[];
    return rows.map((r) => ({ ticketId: r.ticket_id, floorId: r.floor_id, machineId: r.machine_id, state: JSON.parse(r.state), createdAt: r.created_at, updatedAt: r.updated_at }));
  }

  async saveTicket(t: FactoryTicketRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_tickets (ticket_id, floor_id, machine_id, state, created_at, updated_at)
      VALUES (@ticket_id, @floor_id, @machine_id, @state, @created_at, @updated_at)
      ON CONFLICT(ticket_id) DO UPDATE SET floor_id = excluded.floor_id, machine_id = excluded.machine_id, state = excluded.state, updated_at = excluded.updated_at
    `).run({ ticket_id: t.ticketId, floor_id: t.floorId, machine_id: t.machineId, state: JSON.stringify(t.state), created_at: t.createdAt, updated_at: t.updatedAt });
  }

  async removeTicket(ticketId: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_tickets WHERE ticket_id = ?').run(ticketId);
  }

  async listManagedTicketIds(): Promise<string[]> {
    return (this.conn.db.prepare('SELECT ticket_id FROM factory_tickets').all() as { ticket_id: string }[]).map((r) => r.ticket_id);
  }

  async listItems(floorId: string): Promise<FactoryItemRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_items WHERE floor_id = ? AND archived_at IS NULL ORDER BY created_at ASC').all(floorId) as ItemDbRow[]).map(itemFromRow);
  }

  async getItemByKey(source: string, sourceKey: string): Promise<FactoryItemRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_items WHERE source = ? AND source_key = ?').get(source, sourceKey) as ItemDbRow | undefined;
    return r ? itemFromRow(r) : null;
  }

  async saveItem(i: FactoryItemRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_items (id, floor_id, source, source_key, title, author, excerpt, url, tags, fields, messages, last_activity_at, intake_id, machine_id, state, archived_at, archived_reason, created_at, updated_at)
      VALUES (@id, @floor_id, @source, @source_key, @title, @author, @excerpt, @url, @tags, @fields, @messages, @last_activity_at, @intake_id, @machine_id, @state, @archived_at, @archived_reason, @created_at, @updated_at)
      ON CONFLICT(id) DO UPDATE SET floor_id = excluded.floor_id, title = excluded.title, author = excluded.author, excerpt = excluded.excerpt, url = excluded.url, tags = excluded.tags, fields = excluded.fields,
        messages = excluded.messages, last_activity_at = excluded.last_activity_at, intake_id = excluded.intake_id, machine_id = excluded.machine_id,
        state = excluded.state, archived_at = excluded.archived_at, archived_reason = excluded.archived_reason, updated_at = excluded.updated_at
    `).run(itemToRow(i, (v) => JSON.stringify(v)) as unknown as Record<string, unknown>);
  }

  async listExitItems(floorId: string, machineId: string | null, sinceIso: string): Promise<FactoryItemRow[]> {
    const rows = machineId
      ? this.conn.db.prepare("SELECT * FROM factory_items WHERE floor_id = ? AND machine_id = ? AND archived_reason = 'exit' AND archived_at >= ? ORDER BY archived_at DESC LIMIT 1000").all(floorId, machineId, sinceIso)
      : this.conn.db.prepare("SELECT * FROM factory_items WHERE floor_id = ? AND machine_id IS NOT NULL AND archived_reason = 'exit' AND archived_at >= ? ORDER BY archived_at DESC LIMIT 1000").all(floorId, sinceIso);
    return (rows as ItemDbRow[]).map(itemFromRow);
  }

  async saveItemBody(itemId: string, b: ItemBody): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_item_bodies (item_id, text, html, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(item_id) DO UPDATE SET text = excluded.text, html = excluded.html, updated_at = excluded.updated_at
    `).run(itemId, b.text, b.html, new Date().toISOString());
  }

  async getItemBody(itemId: string): Promise<ItemBody | null> {
    const r = this.conn.db.prepare('SELECT text, html FROM factory_item_bodies WHERE item_id = ?').get(itemId) as { text: string; html: string | null } | undefined;
    return r ? { text: r.text, html: r.html } : null;
  }

  async getItem(id: string): Promise<FactoryItemRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_items WHERE id = ?').get(id) as ItemDbRow | undefined;
    return r ? itemFromRow(r) : null;
  }

  async listArchivedItems(floorId: string, sinceIso: string): Promise<FactoryItemRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_items WHERE floor_id = ? AND archived_at IS NOT NULL AND archived_at >= ? ORDER BY archived_at DESC LIMIT 2000').all(floorId, sinceIso) as ItemDbRow[]).map(itemFromRow);
  }

  async countDropped(floorId: string, sinceIso: string): Promise<Record<string, number>> {
    const rows = this.conn.db.prepare("SELECT intake_id, COUNT(*) AS n FROM factory_items WHERE floor_id = ? AND archived_reason = 'dropped' AND archived_at >= ? GROUP BY intake_id").all(floorId, sinceIso) as { intake_id: string | null; n: number }[];
    return Object.fromEntries(rows.filter((r) => r.intake_id).map((r) => [r.intake_id!, r.n]));
  }

  async listIntakePulls(floorId: string): Promise<IntakePullRow[]> {
    const rows = this.conn.db.prepare('SELECT * FROM factory_intake_pulls WHERE floor_id = ?').all(floorId) as IntakePullDbRow[];
    return rows.map(pullFromRow);
  }

  async saveIntakePull(r: IntakePullRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_intake_pulls (intake_id, floor_id, last_pulled_at, error, updated_at) VALUES (@intake_id, @floor_id, @last_pulled_at, @error, @updated_at)
      ON CONFLICT(intake_id) DO UPDATE SET floor_id = excluded.floor_id, last_pulled_at = excluded.last_pulled_at, error = excluded.error, updated_at = excluded.updated_at
    `).run(pullToRow(r) as unknown as Record<string, unknown>);
  }

  async saveRun(r: FactoryRunRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_runs (id, ticket_id, floor_id, machine_id, machine_name, executor, status, outcome, execution_id, error, verdict, started_at, finished_at)
      VALUES (@id, @ticket_id, @floor_id, @machine_id, @machine_name, @executor, @status, @outcome, @execution_id, @error, @verdict, @started_at, @finished_at)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, outcome = excluded.outcome, execution_id = excluded.execution_id, error = excluded.error, verdict = excluded.verdict, finished_at = excluded.finished_at
    `).run({
      id: r.id, ticket_id: r.ticketId, floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, executor: r.executor, status: r.status,
      outcome: r.outcome, execution_id: r.executionId, error: r.error, verdict: verdictToRow(r), started_at: r.startedAt, finished_at: r.finishedAt,
    });
  }

  async saveItemRun(r: FactoryRunRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_item_runs (id, item_id, floor_id, machine_id, machine_name, executor, status, outcome, execution_id, error, reply, deliverable_id, verdict, started_at, finished_at)
      VALUES (@id, @item_id, @floor_id, @machine_id, @machine_name, @executor, @status, @outcome, @execution_id, @error, @reply, @deliverable_id, @verdict, @started_at, @finished_at)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, outcome = excluded.outcome, execution_id = excluded.execution_id, error = excluded.error,
        reply = excluded.reply, deliverable_id = excluded.deliverable_id, verdict = excluded.verdict, finished_at = excluded.finished_at
    `).run({
      id: r.id, item_id: r.ticketId, floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, executor: r.executor, status: r.status,
      outcome: r.outcome, execution_id: r.executionId, error: r.error, reply: r.reply ?? null, deliverable_id: r.deliverableId ?? null, verdict: verdictToRow(r), started_at: r.startedAt, finished_at: r.finishedAt,
    });
  }

  async listItemRuns(itemId: string): Promise<FactoryRunRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_item_runs WHERE item_id = ? ORDER BY started_at ASC').all(itemId) as (RunRow & { item_id: string })[]).map(runFromRow);
  }

  async listRecentItemRuns(floorId: string, limit: number, machineId?: string): Promise<FactoryRunRow[]> {
    const sql = `SELECT r.*, i.title AS item_title, i.source AS item_source FROM factory_item_runs r LEFT JOIN factory_items i ON i.id = r.item_id
      WHERE r.floor_id = ?${machineId ? ' AND r.machine_id = ?' : ''} ORDER BY r.started_at DESC LIMIT ?`;
    const rows = (machineId ? this.conn.db.prepare(sql).all(floorId, machineId, limit) : this.conn.db.prepare(sql).all(floorId, limit)) as (RunRow & { item_id: string; item_title: string | null; item_source: string | null })[];
    return rows.map((r) => ({ ...runFromRow(r), item: r.item_title !== null ? { title: r.item_title, source: r.item_source as ItemSource } : null }));
  }

  async listItemRunsSince(floorId: string, sinceIso: string): Promise<FactoryRunRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_item_runs WHERE floor_id = ? AND (started_at >= ? OR finished_at >= ?) ORDER BY started_at ASC LIMIT 10000').all(floorId, sinceIso, sinceIso) as (RunRow & { item_id: string })[]).map(runFromRow);
  }

  async listRunsByTicket(ticketId: string): Promise<FactoryRunRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_runs WHERE ticket_id = ? ORDER BY started_at ASC').all(ticketId) as RunRow[]).map(runFromRow);
  }

  async listRecentRuns(floorId: string, limit: number, machineId?: string): Promise<FactoryRunRow[]> {
    const rows = machineId
      ? this.conn.db.prepare('SELECT * FROM factory_runs WHERE floor_id = ? AND machine_id = ? ORDER BY started_at DESC LIMIT ?').all(floorId, machineId, limit)
      : this.conn.db.prepare('SELECT * FROM factory_runs WHERE floor_id = ? ORDER BY started_at DESC LIMIT ?').all(floorId, limit);
    return (rows as RunRow[]).map(runFromRow);
  }

  async listRunsSince(floorId: string, sinceIso: string): Promise<FactoryRunRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_runs WHERE floor_id = ? AND (started_at >= ? OR finished_at >= ?) ORDER BY started_at ASC LIMIT 10000').all(floorId, sinceIso, sinceIso) as RunRow[]).map(runFromRow);
  }

  async countRunsSince(floorId: string, sinceIso: string): Promise<number> {
    const r = this.conn.db.prepare("SELECT COUNT(*) AS n FROM factory_runs WHERE floor_id = ? AND started_at >= ? AND executor IN ('agent', 'skill', 'panel')").get(floorId, sinceIso) as { n: number };
    return r.n;
  }

  async interruptRunningRuns(nowIso: string): Promise<FactoryRunRow[]> {
    const rows = [
      ...this.conn.db.prepare("SELECT * FROM factory_runs WHERE status = 'running'").all() as RunRow[],
      ...this.conn.db.prepare("SELECT * FROM factory_item_runs WHERE status = 'running'").all() as RunRow[],
    ];
    if (rows.length) {
      this.conn.db.prepare("UPDATE factory_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'").run(nowIso);
      this.conn.db.prepare("UPDATE factory_item_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'").run(nowIso);
    }
    return rows.map(runFromRow).map((r) => ({ ...r, status: 'interrupted' as const, finishedAt: nowIso }));
  }

  async rehomeMachines(floorId: string, machineIds: string[]): Promise<number> {
    let moved = 0;
    for (let i = 0; i < machineIds.length; i += 200) {
      const ids = machineIds.slice(i, i + 200), marks = ids.map(() => '?').join(', ');
      for (const table of RUN_TABLES) moved += (this.conn.db.prepare(`UPDATE ${table} SET floor_id = ? WHERE machine_id IN (${marks}) AND floor_id <> ? RETURNING id`).all(floorId, ...ids, floorId) as unknown[]).length;
      for (const table of MACHINE_STATE_TABLES) this.conn.db.prepare(`UPDATE ${table} SET floor_id = ? WHERE machine_id IN (${marks}) AND floor_id <> ?`).run(floorId, ...ids, floorId);
      this.conn.db.prepare(`UPDATE factory_items SET floor_id = ? WHERE machine_id IN (${marks}) AND floor_id <> ? AND archived_reason = 'exit'`).run(floorId, ...ids, floorId);
    }
    return moved;
  }

  async listRunMachines(): Promise<RunMachineRow[]> {
    const read = (sql: string) => this.conn.db.prepare(sql).all() as RunMachineDbRow[];
    return groupRunMachines([
      ...read('SELECT floor_id, machine_id, machine_name, executor, started_at FROM factory_runs'),
      ...read('SELECT floor_id, machine_id, machine_name, executor, started_at FROM factory_item_runs'),
      ...read('SELECT floor_id, machine_id, started_at FROM factory_scheduler_runs'),
    ]);
  }

  async moveMachineRuns(fromMachineId: string, toMachineId: string, toFloorId: string): Promise<number> {
    let moved = 0;
    for (const table of RUN_TABLES) moved += (this.conn.db.prepare(`UPDATE ${table} SET machine_id = ?, floor_id = ? WHERE machine_id = ? RETURNING id`).all(toMachineId, toFloorId, fromMachineId) as unknown[]).length;
    this.conn.db.prepare("UPDATE factory_items SET machine_id = ?, floor_id = ? WHERE machine_id = ? AND archived_reason = 'exit'").run(toMachineId, toFloorId, fromMachineId);
    return moved;
  }

  async listSchedulerStates(floorId: string): Promise<SchedulerStateRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_scheduler_states WHERE floor_id = ?').all(floorId) as SchedulerStateDbRow[]).map(schedulerStateFromRow);
  }

  async getSchedulerState(machineId: string): Promise<SchedulerStateRow | null> {
    const row = this.conn.db.prepare('SELECT * FROM factory_scheduler_states WHERE machine_id = ?').get(machineId) as SchedulerStateDbRow | undefined;
    return row ? schedulerStateFromRow(row) : null;
  }

  async saveSchedulerStatus(r: SchedulerStateRow): Promise<void> {
    /* never `next_run_at` on a row that exists: only the claim moves it */
    this.conn.db.prepare(`
      INSERT INTO factory_scheduler_states (machine_id, floor_id, next_run_at, consecutive_failures, paused_at, paused_reason, updated_at)
      VALUES (@machine_id, @floor_id, @next_run_at, @consecutive_failures, @paused_at, @paused_reason, @updated_at)
      ON CONFLICT(machine_id) DO UPDATE SET consecutive_failures = excluded.consecutive_failures,
        paused_at = excluded.paused_at, paused_reason = excluded.paused_reason, updated_at = excluded.updated_at
    `).run(schedulerStateToRow(r) as unknown as Record<string, unknown>);
  }

  async claimSchedulerSlot(r: SchedulerStateRow, expected: string | null): Promise<boolean> {
    /* the signal is the row returned, in SQL, as `claimDue` does for routines: not what the bound sqlite build returns from run() */
    const row = schedulerStateToRow(r) as unknown as Record<string, unknown>;
    const inserted = this.conn.db.prepare(`
      INSERT INTO factory_scheduler_states (machine_id, floor_id, next_run_at, consecutive_failures, paused_at, paused_reason, updated_at)
      VALUES (@machine_id, @floor_id, @next_run_at, @consecutive_failures, @paused_at, @paused_reason, @updated_at) ON CONFLICT(machine_id) DO NOTHING RETURNING machine_id
    `).get(row);
    if (inserted) return true;
    const moved = this.conn.db.prepare('UPDATE factory_scheduler_states SET next_run_at = @next_run_at, updated_at = @updated_at WHERE machine_id = @machine_id AND next_run_at IS @expected RETURNING machine_id')
      .get({ next_run_at: row['next_run_at'], updated_at: row['updated_at'], machine_id: row['machine_id'], expected });
    return moved !== undefined && moved !== null;
  }

  async saveLot(r: FactoryLotRow): Promise<void> {
    /* the members, the trigger and the zone are written once: an update only moves the run on */
    this.conn.db.prepare(`
      INSERT INTO factory_lots (id, floor_id, machine_id, machine_name, trigger, status, ticket_ids, due_at, attempts, created_at, started_at, finished_at, execution_id, error, reply)
      VALUES (@id, @floor_id, @machine_id, @machine_name, @trigger, @status, @ticket_ids, @due_at, @attempts, @created_at, @started_at, @finished_at, @execution_id, @error, @reply)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, attempts = excluded.attempts, started_at = excluded.started_at, finished_at = excluded.finished_at,
        execution_id = excluded.execution_id, error = excluded.error, reply = excluded.reply
    `).run(lotToRow(r) as unknown as Record<string, unknown>);
  }

  async listOpenLots(floorId: string): Promise<FactoryLotRow[]> {
    return (this.conn.db.prepare("SELECT * FROM factory_lots WHERE floor_id = ? AND status <> 'done' ORDER BY created_at").all(floorId) as LotDbRow[]).map(lotFromRow);
  }

  async listLots(machineId: string, limit: number): Promise<FactoryLotRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_lots WHERE machine_id = ? ORDER BY created_at DESC LIMIT ?').all(machineId, limit) as LotDbRow[]).map(lotFromRow);
  }

  async saveSchedulerRun(r: SchedulerRunRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_scheduler_runs (id, floor_id, machine_id, trigger, outcome, due_at, started_at, finished_at, ticket_id, reason, execution_id, deliverable_id)
      VALUES (@id, @floor_id, @machine_id, @trigger, @outcome, @due_at, @started_at, @finished_at, @ticket_id, @reason, @execution_id, @deliverable_id)
      ON CONFLICT(id) DO UPDATE SET outcome = excluded.outcome, finished_at = excluded.finished_at, ticket_id = excluded.ticket_id, reason = excluded.reason,
        execution_id = excluded.execution_id, deliverable_id = excluded.deliverable_id
    `).run(schedulerRunToRow(r) as unknown as Record<string, unknown>);
  }

  async listSchedulerRuns(machineId: string, limit: number, beforeIso?: string): Promise<SchedulerRunRow[]> {
    const rows = beforeIso
      ? this.conn.db.prepare('SELECT * FROM factory_scheduler_runs WHERE machine_id = ? AND started_at < ? ORDER BY started_at DESC LIMIT ?').all(machineId, beforeIso, limit)
      : this.conn.db.prepare('SELECT * FROM factory_scheduler_runs WHERE machine_id = ? ORDER BY started_at DESC LIMIT ?').all(machineId, limit);
    return (rows as SchedulerRunDbRow[]).map(schedulerRunFromRow);
  }

  async listSchedulerRunsSince(floorId: string, sinceIso: string): Promise<SchedulerRunRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_scheduler_runs WHERE floor_id = ? AND started_at >= ? ORDER BY started_at').all(floorId, sinceIso) as SchedulerRunDbRow[]).map(schedulerRunFromRow);
  }

  async interruptSchedulerRuns(floorId: string, nowIso: string, reason: string): Promise<number> {
    return (this.conn.db.prepare("UPDATE factory_scheduler_runs SET outcome = 'failed', finished_at = ?, reason = ? WHERE floor_id = ? AND outcome = 'running' RETURNING id").all(nowIso, reason, floorId) as unknown[]).length;
  }

  // ---------- chiefs ----------

  async saveChiefCase(c: ChiefCaseRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_chief_cases (id, floor_id, chief_id, chief_name, kind, ticket_id, machine_id, status, payload, cost_usd, execution_id, created_at, updated_at)
      VALUES (@id, @floor_id, @chief_id, @chief_name, @kind, @ticket_id, @machine_id, @status, @payload, @cost_usd, @execution_id, @created_at, @updated_at)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload = excluded.payload, cost_usd = excluded.cost_usd, execution_id = excluded.execution_id,
        chief_name = excluded.chief_name, machine_id = excluded.machine_id, updated_at = excluded.updated_at
    `).run(chiefCaseToRow(c, (v) => JSON.stringify(v)) as unknown as Record<string, unknown>);
  }

  async getChiefCase(id: string): Promise<ChiefCaseRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_chief_cases WHERE id = ?').get(id) as ChiefCaseDbRow | undefined;
    return r ? chiefCaseFromRow(r) : null;
  }

  async listChiefCases(q: ChiefCaseQuery): Promise<ChiefCaseRow[]> {
    const where: string[] = [], args: unknown[] = [];
    if (q.floorId) { where.push('floor_id = ?'); args.push(q.floorId); }
    if (q.chiefId) { where.push('chief_id = ?'); args.push(q.chiefId); }
    if (q.kind) { where.push('kind = ?'); args.push(q.kind); }
    if (q.ticketId) { where.push('ticket_id = ?'); args.push(q.ticketId); }
    if (q.machineId) { where.push('machine_id = ?'); args.push(q.machineId); }
    if (q.sinceIso) { where.push('created_at >= ?'); args.push(q.sinceIso); }
    const sql = `SELECT * FROM factory_chief_cases${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`;
    return (this.conn.db.prepare(sql).all(...args, Math.max(1, Math.min(5000, q.limit ?? 500))) as ChiefCaseDbRow[]).map(chiefCaseFromRow);
  }

  // ---------- webhooks ----------

  async getWebhookKey(machineId: string): Promise<WebhookKeyRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_webhook_keys WHERE machine_id = ?').get(machineId) as WebhookKeyDbRow | undefined;
    return r ? keyFromRow(r) : null;
  }

  async listWebhookKeys(floorId: string): Promise<WebhookKeyRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_webhook_keys WHERE floor_id = ?').all(floorId) as WebhookKeyDbRow[]).map(keyFromRow);
  }

  async saveWebhookKey(r: WebhookKeyRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_webhook_keys (machine_id, floor_id, key_hash, key_prefix, created_at, last_used_at) VALUES (@machine_id, @floor_id, @key_hash, @key_prefix, @created_at, @last_used_at)
      ON CONFLICT(machine_id) DO UPDATE SET floor_id = excluded.floor_id, key_hash = excluded.key_hash, key_prefix = excluded.key_prefix, created_at = excluded.created_at, last_used_at = excluded.last_used_at
    `).run(keyToRow(r) as unknown as Record<string, unknown>);
  }

  async deleteWebhookKey(machineId: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_webhook_keys WHERE machine_id = ?').run(machineId);
  }

  async touchWebhookKey(machineId: string, atIso: string): Promise<void> {
    this.conn.db.prepare('UPDATE factory_webhook_keys SET last_used_at = ? WHERE machine_id = ?').run(atIso, machineId);
  }

  async listWebhookCalls(machineId: string, limit: number): Promise<WebhookCallRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_webhook_calls WHERE machine_id = ? ORDER BY at DESC LIMIT ?').all(machineId, limit) as WebhookCallDbRow[]).map(callFromRow);
  }

  async saveWebhookCall(r: WebhookCallRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_webhook_calls (id, machine_id, at, status, reason, ticket_id, ticket_display_id, repeat, minute) VALUES (@id, @machine_id, @at, @status, @reason, @ticket_id, @ticket_display_id, @repeat, @minute)
      ON CONFLICT(id) DO UPDATE SET at = excluded.at, status = excluded.status, reason = excluded.reason, ticket_id = excluded.ticket_id, ticket_display_id = excluded.ticket_display_id, repeat = excluded.repeat, minute = excluded.minute
    `).run(callToRow(r) as unknown as Record<string, unknown>);
  }

  async deleteWebhookCalls(ids: string[]): Promise<void> {
    const del = this.conn.db.prepare('DELETE FROM factory_webhook_calls WHERE id = ?');
    for (const id of ids) del.run(id);
  }

  async listWebhookStats(sinceHour: string): Promise<WebhookStatRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_webhook_stats WHERE hour >= ?').all(sinceHour) as WebhookStatDbRow[]).map(statFromRow);
  }

  async saveWebhookStat(r: WebhookStatRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_webhook_stats (machine_id, hour, received, refused) VALUES (?, ?, ?, ?)
      ON CONFLICT(machine_id, hour) DO UPDATE SET received = excluded.received, refused = excluded.refused
    `).run(r.machineId, r.hour, r.received, r.refused);
  }

  async getWebhookTicket(machineId: string, externalId: string): Promise<string | null> {
    const r = this.conn.db.prepare('SELECT ticket_id FROM factory_webhook_tickets WHERE machine_id = ? AND external_id = ?').get(machineId, externalId) as { ticket_id: string } | undefined;
    return r ? r.ticket_id : null;
  }

  async claimWebhookTicket(machineId: string, externalId: string, atIso: string): Promise<boolean> {
    return !!this.conn.db.prepare("INSERT OR IGNORE INTO factory_webhook_tickets (machine_id, external_id, ticket_id, created_at) VALUES (?, ?, '', ?) RETURNING machine_id").get(machineId, externalId, atIso);
  }

  async swapWebhookTicket(machineId: string, externalId: string, from: string, to: string, atIso?: string): Promise<boolean> {
    return !!this.conn.db.prepare('UPDATE factory_webhook_tickets SET ticket_id = ?, created_at = COALESCE(?, created_at) WHERE machine_id = ? AND external_id = ? AND ticket_id = ? RETURNING machine_id').get(to, atIso ?? null, machineId, externalId, from);
  }

  async releaseStaleWebhookClaim(machineId: string, externalId: string, beforeIso: string): Promise<boolean> {
    return !!this.conn.db.prepare("DELETE FROM factory_webhook_tickets WHERE machine_id = ? AND external_id = ? AND ticket_id = '' AND created_at < ? RETURNING machine_id").get(machineId, externalId, beforeIso);
  }

  async releaseWebhookTicket(machineId: string, externalId: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_webhook_tickets WHERE machine_id = ? AND external_id = ?').run(machineId, externalId);
  }

  // ---------- GitHub Intakes ----------

  async listGithubStates(floorId: string): Promise<GithubStateRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_github_state WHERE floor_id = ?').all(floorId) as GithubStateDbRow[]).map(githubStateFromRow);
  }

  async saveGithubState(r: GithubStateRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_github_state (machine_id, floor_id, known, config_key, started_at, last_pull_at, last_pull_ok, last_error, rate_limited_until, import_total, import_done, import_failed, updated_at)
      VALUES (@machine_id, @floor_id, @known, @config_key, @started_at, @last_pull_at, @last_pull_ok, @last_error, @rate_limited_until, @import_total, @import_done, @import_failed, @updated_at)
      ON CONFLICT(machine_id) DO UPDATE SET floor_id = excluded.floor_id, known = excluded.known, config_key = excluded.config_key, started_at = excluded.started_at,
        last_pull_at = excluded.last_pull_at, last_pull_ok = excluded.last_pull_ok, last_error = excluded.last_error, rate_limited_until = excluded.rate_limited_until,
        import_total = excluded.import_total, import_done = excluded.import_done, import_failed = excluded.import_failed, updated_at = excluded.updated_at
    `).run(githubStateToRow(r) as unknown as Record<string, unknown>);
  }

  async deleteGithubMachine(machineId: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_github_state WHERE machine_id = ?').run(machineId);
    this.conn.db.prepare('DELETE FROM factory_github_log WHERE machine_id = ?').run(machineId);
  }

  async listGithubLog(machineId: string, sinceIso: string): Promise<GithubLogRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_github_log WHERE machine_id = ? AND at >= ? ORDER BY at DESC').all(machineId, sinceIso) as GithubLogDbRow[]).map(githubLogFromRow);
  }

  async saveGithubLog(r: GithubLogRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_github_log (id, machine_id, at, kind, text, ticket_id, ticket_display_id, issue_key, issue_title, repeat)
      VALUES (@id, @machine_id, @at, @kind, @text, @ticket_id, @ticket_display_id, @issue_key, @issue_title, @repeat)
      ON CONFLICT(id) DO UPDATE SET at = excluded.at, text = excluded.text, repeat = excluded.repeat
    `).run(githubLogToRow(r) as unknown as Record<string, unknown>);
  }

  async deleteGithubLogBefore(beforeIso: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_github_log WHERE at < ?').run(beforeIso);
  }

  async listGithubStats(sinceHour: string): Promise<GithubStatRow[]> {
    return (this.conn.db.prepare('SELECT * FROM factory_github_stats WHERE hour >= ?').all(sinceHour) as GithubStatDbRow[]).map(githubStatFromRow);
  }

  async saveGithubStat(r: GithubStatRow): Promise<void> {
    this.conn.db.prepare(`
      INSERT INTO factory_github_stats (machine_id, hour, created, skipped) VALUES (?, ?, ?, ?)
      ON CONFLICT(machine_id, hour) DO UPDATE SET created = excluded.created, skipped = excluded.skipped
    `).run(r.machineId, r.hour, r.created, r.skipped);
  }

  async getGithubClaim(issueKey: string): Promise<GithubClaimRow | null> {
    const r = this.conn.db.prepare('SELECT * FROM factory_github_claims WHERE issue_key = ?').get(issueKey) as GithubClaimDbRow | undefined;
    return r ? githubClaimFromRow(r) : null;
  }

  async claimGithubIssue(issueKey: string, machineId: string, atIso: string): Promise<boolean> {
    return !!this.conn.db.prepare("INSERT OR IGNORE INTO factory_github_claims (issue_key, machine_id, ticket_id, created_at) VALUES (?, ?, '', ?) RETURNING issue_key").get(issueKey, machineId, atIso);
  }

  async swapGithubClaim(issueKey: string, from: string, to: string, atIso: string): Promise<boolean> {
    return !!this.conn.db.prepare('UPDATE factory_github_claims SET ticket_id = ?, created_at = ? WHERE issue_key = ? AND ticket_id = ? RETURNING issue_key').get(to, atIso, issueKey, from);
  }

  async releaseGithubClaim(issueKey: string): Promise<void> {
    this.conn.db.prepare('DELETE FROM factory_github_claims WHERE issue_key = ?').run(issueKey);
  }
}

/** Where a machine's visits are written: a ticket's, an item's, a Scheduler's. Each row names its floor and its machine. */
export const RUN_TABLES = ['factory_runs', 'factory_item_runs', 'factory_scheduler_runs'] as const;
/** What a machine keeps outside the layout, one row a machine, with the floor it stands on. */
export const MACHINE_STATE_TABLES = ['factory_scheduler_states', 'factory_webhook_keys', 'factory_github_state', 'factory_lots'] as const;

/** A run as `listRunMachines` reads it; a Scheduler's has neither name nor executor. */
export interface RunMachineDbRow { floor_id: string; machine_id: string; machine_name?: string | null; executor?: string | null; started_at: string }

/** One line per floor and machine, from their runs: how many, from when to when, and the name the latest one carries. */
export function groupRunMachines(rows: RunMachineDbRow[]): RunMachineRow[] {
  const out = new Map<string, RunMachineRow>();
  for (const r of rows) {
    const key = `${r.floor_id}\u0000${r.machine_id}`, at = new Date(r.started_at).toISOString();
    const g = out.get(key);
    if (!g) { out.set(key, { floorId: r.floor_id, machineId: r.machine_id, machineName: r.machine_name ?? '', executor: r.executor ?? 'scheduler', runs: 1, firstAt: at, lastAt: at }); continue; }
    g.runs++;
    if (at < g.firstAt) g.firstAt = at;
    if (at >= g.lastAt) { g.lastAt = at; g.machineName = r.machine_name ?? ''; g.executor = r.executor ?? 'scheduler'; }
  }
  return [...out.values()];
}
