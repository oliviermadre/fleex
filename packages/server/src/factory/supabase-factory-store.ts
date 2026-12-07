import type { SupabaseConnection } from '../infrastructure/adapters/supabase/connection.js';
import type { ChiefStorePort, FactoryStorePort, LotStorePort, SchedulerStorePort } from './factory-store.port.js';
import type { ChiefCaseQuery, ChiefCaseRow, FactoryLotRow, RunMachineRow, FactoryFloorRow, FactoryItemRow, FactoryLayout, FactoryRunRow, FactorySettings, FactoryTicketRow, FactoryTicketState, IntakePullRow, ItemBody, SchedulerRunRow, SchedulerStateRow } from './types.js';
import { chiefCaseFromRow, chiefCaseToRow, type ChiefCaseDbRow, callFromRow, callToRow, itemFromRow, itemToRow, keyFromRow, keyToRow, pullFromRow, pullToRow, runFromRow, verdictToRow, statFromRow, schedulerRunFromRow, schedulerRunToRow, lotFromRow, lotToRow, type LotDbRow, schedulerStateFromRow, schedulerStateToRow, type IntakePullDbRow, type ItemDbRow, type WebhookCallDbRow, type WebhookKeyDbRow, type WebhookStatDbRow, type SchedulerRunDbRow, type SchedulerStateDbRow, githubStateFromRow, githubStateToRow, githubLogFromRow, githubLogToRow, githubStatFromRow, githubClaimFromRow, groupRunMachines, MACHINE_STATE_TABLES, RUN_TABLES, type RunMachineDbRow, type GithubStateDbRow, type GithubLogDbRow, type GithubStatDbRow, type GithubClaimDbRow } from './sqlite-factory-store.js';
import type { GithubClaimRow, GithubLogRow, GithubStateRow, GithubStatRow, GithubStorePort } from './github-store.port.js';
import type { WebhookCallRow, WebhookKeyRow, WebhookStatRow, WebhookStorePort } from './webhook-store.port.js';

interface FloorRow { id: string; name: string; layout: FactoryLayout; settings: FactorySettings; created_at: string; updated_at: string }
interface TicketRow { ticket_id: string; floor_id: string; machine_id: string | null; state: FactoryTicketState; created_at: string; updated_at: string }
type RunRow = Parameters<typeof runFromRow>[0];

/** A machine-run executor that starts an agent: what the hourly limit counts. */
const COUNTED = ['agent', 'skill', 'panel'];

export class SupabaseFactoryStore implements FactoryStorePort, LotStorePort, SchedulerStorePort, WebhookStorePort, GithubStorePort, ChiefStorePort {
  constructor(private readonly conn: SupabaseConnection) {}

  private fail(op: string, message: string): never { throw new Error(`SupabaseFactoryStore.${op} failed: ${message}`); }

  async getFloor(id: string): Promise<FactoryFloorRow | null> {
    const { data, error } = await this.conn.client.from('factory_floors').select('*').eq('id', id).maybeSingle();
    if (error) this.fail('getFloor', error.message);
    const r = data as FloorRow | null;
    return r ? { id: r.id, name: r.name, layout: r.layout, settings: r.settings, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() } : null;
  }

  async listFloors(): Promise<FactoryFloorRow[]> {
    const { data, error } = await this.conn.client.from('factory_floors').select('*').order('created_at', { ascending: true }).order('id', { ascending: true });
    if (error) this.fail('listFloors', error.message);
    return (data as FloorRow[]).map((r) => ({ id: r.id, name: r.name, layout: r.layout, settings: r.settings, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() }));
  }

  async saveFloor(f: FactoryFloorRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_floors').upsert({ id: f.id, name: f.name, layout: f.layout, settings: f.settings, created_at: f.createdAt, updated_at: f.updatedAt });
    if (error) this.fail('saveFloor', error.message);
  }

  async listTickets(floorId: string): Promise<FactoryTicketRow[]> {
    const { data, error } = await this.conn.client.from('factory_tickets').select('*').eq('floor_id', floorId).order('created_at', { ascending: true });
    if (error) this.fail('listTickets', error.message);
    return (data as TicketRow[]).map((r) => ({ ticketId: r.ticket_id, floorId: r.floor_id, machineId: r.machine_id, state: r.state, createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() }));
  }

  async saveTicket(t: FactoryTicketRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_tickets').upsert({ ticket_id: t.ticketId, floor_id: t.floorId, machine_id: t.machineId, state: t.state, created_at: t.createdAt, updated_at: t.updatedAt });
    if (error) this.fail('saveTicket', error.message);
  }

  async removeTicket(ticketId: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_tickets').delete().eq('ticket_id', ticketId);
    if (error) this.fail('removeTicket', error.message);
  }

  async listManagedTicketIds(): Promise<string[]> {
    const { data, error } = await this.conn.client.from('factory_tickets').select('ticket_id');
    if (error) this.fail('listManagedTicketIds', error.message);
    return (data as { ticket_id: string }[]).map((r) => r.ticket_id);
  }

  async listItems(floorId: string): Promise<FactoryItemRow[]> {
    const { data, error } = await this.conn.client.from('factory_items').select('*').eq('floor_id', floorId).is('archived_at', null).order('created_at', { ascending: true });
    if (error) this.fail('listItems', error.message);
    return (data as ItemDbRow[]).map(itemFromRow);
  }

  async getItemByKey(source: string, sourceKey: string): Promise<FactoryItemRow | null> {
    const { data, error } = await this.conn.client.from('factory_items').select('*').eq('source', source).eq('source_key', sourceKey).maybeSingle();
    if (error) this.fail('getItemByKey', error.message);
    return data ? itemFromRow(data as ItemDbRow) : null;
  }

  async saveItem(i: FactoryItemRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_items').upsert(itemToRow(i, (v) => v));
    if (error) this.fail('saveItem', error.message);
  }

  async listExitItems(floorId: string, machineId: string | null, sinceIso: string): Promise<FactoryItemRow[]> {
    const base = this.conn.client.from('factory_items').select('*').eq('floor_id', floorId);
    const { data, error } = await (machineId ? base.eq('machine_id', machineId) : base.not('machine_id', 'is', null)).eq('archived_reason', 'exit').gte('archived_at', sinceIso).order('archived_at', { ascending: false }).limit(1000);
    if (error) this.fail('listExitItems', error.message);
    return (data as ItemDbRow[]).map(itemFromRow);
  }

  async saveItemBody(itemId: string, b: ItemBody): Promise<void> {
    const { error } = await this.conn.client.from('factory_item_bodies').upsert({ item_id: itemId, text: b.text, html: b.html, updated_at: new Date().toISOString() }, { onConflict: 'item_id' });
    if (error) this.fail('saveItemBody', error.message);
  }

  async getItemBody(itemId: string): Promise<ItemBody | null> {
    const { data, error } = await this.conn.client.from('factory_item_bodies').select('text, html').eq('item_id', itemId).maybeSingle();
    if (error) this.fail('getItemBody', error.message);
    return data ? { text: (data as ItemBody).text, html: (data as ItemBody).html } : null;
  }

  async getItem(id: string): Promise<FactoryItemRow | null> {
    const { data, error } = await this.conn.client.from('factory_items').select('*').eq('id', id).maybeSingle();
    if (error) this.fail('getItem', error.message);
    return data ? itemFromRow(data as ItemDbRow) : null;
  }

  async listArchivedItems(floorId: string, sinceIso: string): Promise<FactoryItemRow[]> {
    const { data, error } = await this.conn.client.from('factory_items').select('*').eq('floor_id', floorId).not('archived_at', 'is', null).gte('archived_at', sinceIso).order('archived_at', { ascending: false }).limit(2000);
    if (error) this.fail('listArchivedItems', error.message);
    return (data as ItemDbRow[]).map(itemFromRow);
  }

  async countDropped(floorId: string, sinceIso: string): Promise<Record<string, number>> {
    const { data, error } = await this.conn.client.from('factory_items').select('intake_id').eq('floor_id', floorId).eq('archived_reason', 'dropped').gte('archived_at', sinceIso).limit(20000);
    if (error) this.fail('countDropped', error.message);
    const out: Record<string, number> = {};
    for (const r of data as { intake_id: string | null }[]) if (r.intake_id) out[r.intake_id] = (out[r.intake_id] ?? 0) + 1;
    return out;
  }

  async listIntakePulls(floorId: string): Promise<IntakePullRow[]> {
    const { data, error } = await this.conn.client.from('factory_intake_pulls').select('*').eq('floor_id', floorId);
    if (error) this.fail('listIntakePulls', error.message);
    return (data as IntakePullDbRow[]).map(pullFromRow);
  }

  async saveIntakePull(r: IntakePullRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_intake_pulls').upsert(pullToRow(r), { onConflict: 'intake_id' });
    if (error) this.fail('saveIntakePull', error.message);
  }

  async saveRun(r: FactoryRunRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_runs').upsert({
      id: r.id, ticket_id: r.ticketId, floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, executor: r.executor, status: r.status,
      outcome: r.outcome, execution_id: r.executionId, error: r.error, verdict: verdictToRow(r), started_at: r.startedAt, finished_at: r.finishedAt,
    });
    if (error) this.fail('saveRun', error.message);
  }

  async saveItemRun(r: FactoryRunRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_item_runs').upsert({
      id: r.id, item_id: r.ticketId, floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, executor: r.executor, status: r.status,
      outcome: r.outcome, execution_id: r.executionId, error: r.error, reply: r.reply ?? null, deliverable_id: r.deliverableId ?? null, verdict: verdictToRow(r), started_at: r.startedAt, finished_at: r.finishedAt,
    });
    if (error) this.fail('saveItemRun', error.message);
  }

  async listItemRuns(itemId: string): Promise<FactoryRunRow[]> {
    const { data, error } = await this.conn.client.from('factory_item_runs').select('*').eq('item_id', itemId).order('started_at', { ascending: true });
    if (error) this.fail('listItemRuns', error.message);
    return (data as Parameters<typeof runFromRow>[0][]).map(runFromRow);
  }

  async listRecentItemRuns(floorId: string, limit: number, machineId?: string): Promise<FactoryRunRow[]> {
    let q = this.conn.client.from('factory_item_runs').select('*, factory_items(title, source)').eq('floor_id', floorId);
    if (machineId) q = q.eq('machine_id', machineId);
    const { data, error } = await q.order('started_at', { ascending: false }).limit(limit);
    if (error) this.fail('listRecentItemRuns', error.message);
    return (data as (RunRow & { item_id: string; factory_items: { title: string; source: string } | null })[]).map((r) => ({
      ...runFromRow(r), item: r.factory_items ? { title: r.factory_items.title, source: r.factory_items.source as FactoryItemRow['source'] } : null,
    }));
  }

  async listItemRunsSince(floorId: string, sinceIso: string): Promise<FactoryRunRow[]> {
    const { data, error } = await this.conn.client.from('factory_item_runs').select('*').eq('floor_id', floorId).or(`started_at.gte.${sinceIso},finished_at.gte.${sinceIso}`).order('started_at', { ascending: true }).limit(10000);
    if (error) this.fail('listItemRunsSince', error.message);
    return (data as (RunRow & { item_id: string })[]).map(runFromRow);
  }

  async listRunsByTicket(ticketId: string): Promise<FactoryRunRow[]> {
    const { data, error } = await this.conn.client.from('factory_runs').select('*').eq('ticket_id', ticketId).order('started_at', { ascending: true });
    if (error) this.fail('listRunsByTicket', error.message);
    return (data as RunRow[]).map(runFromRow);
  }

  async listRecentRuns(floorId: string, limit: number, machineId?: string): Promise<FactoryRunRow[]> {
    let q = this.conn.client.from('factory_runs').select('*').eq('floor_id', floorId);
    if (machineId) q = q.eq('machine_id', machineId);
    const { data, error } = await q.order('started_at', { ascending: false }).limit(limit);
    if (error) this.fail('listRecentRuns', error.message);
    return (data as RunRow[]).map(runFromRow);
  }

  async listRunsSince(floorId: string, sinceIso: string): Promise<FactoryRunRow[]> {
    const { data, error } = await this.conn.client.from('factory_runs').select('*').eq('floor_id', floorId)
      .or(`started_at.gte.${sinceIso},finished_at.gte.${sinceIso}`).order('started_at', { ascending: true }).limit(10000);
    if (error) this.fail('listRunsSince', error.message);
    return (data as RunRow[]).map(runFromRow);
  }

  async countRunsSince(floorId: string, sinceIso: string): Promise<number> {
    const { count, error } = await this.conn.client.from('factory_runs').select('id', { count: 'exact', head: true }).eq('floor_id', floorId).gte('started_at', sinceIso).in('executor', COUNTED);
    if (error) this.fail('countRunsSince', error.message);
    return count ?? 0;
  }

  async interruptRunningRuns(nowIso: string): Promise<FactoryRunRow[]> {
    const { data, error } = await this.conn.client.from('factory_runs').update({ status: 'interrupted', finished_at: nowIso }).eq('status', 'running').select('*');
    if (error) this.fail('interruptRunningRuns', error.message);
    const items = await this.conn.client.from('factory_item_runs').update({ status: 'interrupted', finished_at: nowIso }).eq('status', 'running').select('*');
    if (items.error) this.fail('interruptRunningRuns', items.error.message);
    return [...(data as RunRow[]), ...(items.data as RunRow[])].map(runFromRow);
  }

  async rehomeMachines(floorId: string, machineIds: string[]): Promise<number> {
    let moved = 0;
    /* in batches: the ids travel in the address of the request */
    for (let i = 0; i < machineIds.length; i += 50) {
      const ids = machineIds.slice(i, i + 50);
      for (const table of RUN_TABLES) {
        const { data, error } = await this.conn.client.from(table).update({ floor_id: floorId }).in('machine_id', ids).neq('floor_id', floorId).select('id');
        if (error) this.fail('rehomeMachines', error.message);
        moved += (data as unknown[]).length;
      }
      for (const table of MACHINE_STATE_TABLES) {
        const { error } = await this.conn.client.from(table).update({ floor_id: floorId }).in('machine_id', ids).neq('floor_id', floorId);
        if (error) this.fail('rehomeMachines', error.message);
      }
      const { error } = await this.conn.client.from('factory_items').update({ floor_id: floorId }).in('machine_id', ids).neq('floor_id', floorId).eq('archived_reason', 'exit');
      if (error) this.fail('rehomeMachines', error.message);
    }
    return moved;
  }

  async listRunMachines(): Promise<RunMachineRow[]> {
    const rows: RunMachineDbRow[] = [];
    for (const table of RUN_TABLES) {
      const columns = table === 'factory_scheduler_runs' ? 'floor_id, machine_id, started_at' : 'floor_id, machine_id, machine_name, executor, started_at';
      /* paged: PostgREST caps a read at 1000 rows, silently */
      for (let from = 0; ; from += 1000) {
        const { data, error } = await this.conn.client.from(table).select(columns).order('started_at').order('id').range(from, from + 999);
        if (error) this.fail('listRunMachines', error.message);
        rows.push(...(data as unknown as RunMachineDbRow[]));
        if ((data as unknown[]).length < 1000) break;
      }
    }
    return groupRunMachines(rows);
  }

  async moveMachineRuns(fromMachineId: string, toMachineId: string, toFloorId: string): Promise<number> {
    let moved = 0;
    for (const table of RUN_TABLES) {
      const { data, error } = await this.conn.client.from(table).update({ machine_id: toMachineId, floor_id: toFloorId }).eq('machine_id', fromMachineId).select('id');
      if (error) this.fail('moveMachineRuns', error.message);
      moved += (data as unknown[]).length;
    }
    const { error } = await this.conn.client.from('factory_items').update({ machine_id: toMachineId, floor_id: toFloorId }).eq('machine_id', fromMachineId).eq('archived_reason', 'exit');
    if (error) this.fail('moveMachineRuns', error.message);
    return moved;
  }

  async listSchedulerStates(floorId: string): Promise<SchedulerStateRow[]> {
    const { data, error } = await this.conn.client.from('factory_scheduler_states').select('*').eq('floor_id', floorId);
    if (error) this.fail('listSchedulerStates', error.message);
    return (data as SchedulerStateDbRow[]).map(schedulerStateFromRow);
  }

  async getSchedulerState(machineId: string): Promise<SchedulerStateRow | null> {
    const { data, error } = await this.conn.client.from('factory_scheduler_states').select('*').eq('machine_id', machineId).maybeSingle();
    if (error) this.fail('getSchedulerState', error.message);
    return data ? schedulerStateFromRow(data as SchedulerStateDbRow) : null;
  }

  async saveSchedulerStatus(r: SchedulerStateRow): Promise<void> {
    /* never `next_run_at` on a row that exists: only the claim moves it. An upsert would write every column, so: update, else insert */
    const row = schedulerStateToRow(r);
    const status = { consecutive_failures: row.consecutive_failures, paused_at: row.paused_at, paused_reason: row.paused_reason, updated_at: row.updated_at };
    const updated = await this.conn.client.from('factory_scheduler_states').update(status).eq('machine_id', row.machine_id).select('machine_id');
    if (updated.error) this.fail('saveSchedulerStatus', updated.error.message);
    if ((updated.data as unknown[] | null)?.length) return;
    const inserted = await this.conn.client.from('factory_scheduler_states').upsert(row, { onConflict: 'machine_id', ignoreDuplicates: true }).select('machine_id');
    if (inserted.error) this.fail('saveSchedulerStatus', inserted.error.message);
    if ((inserted.data as unknown[] | null)?.length) return;
    /* another instance created it in between */
    const again = await this.conn.client.from('factory_scheduler_states').update(status).eq('machine_id', row.machine_id);
    if (again.error) this.fail('saveSchedulerStatus', again.error.message);
  }

  async claimSchedulerSlot(r: SchedulerStateRow, expected: string | null): Promise<boolean> {
    const row = schedulerStateToRow(r);
    const inserted = await this.conn.client.from('factory_scheduler_states').upsert(row, { onConflict: 'machine_id', ignoreDuplicates: true }).select('machine_id');
    if (inserted.error) this.fail('claimSchedulerSlot', inserted.error.message);
    if ((inserted.data as unknown[] | null)?.length) return true;
    let q = this.conn.client.from('factory_scheduler_states').update({ next_run_at: row.next_run_at, updated_at: row.updated_at }).eq('machine_id', row.machine_id);
    q = expected === null ? q.is('next_run_at', null) : q.eq('next_run_at', expected);
    const { data, error } = await q.select('machine_id');
    if (error) this.fail('claimSchedulerSlot', error.message);
    return ((data as unknown[] | null)?.length ?? 0) > 0;
  }

  async saveLot(r: FactoryLotRow): Promise<void> {
    const row = lotToRow(r);
    /* created once, with its members; afterwards only its run moves on. The unique index refuses a second open lot for the zone */
    const { data, error: readError } = await this.conn.client.from('factory_lots').select('id').eq('id', r.id).limit(1);
    if (readError) this.fail('saveLot', readError.message);
    if ((data as unknown[] | null)?.length) {
      const { error } = await this.conn.client.from('factory_lots').update({ status: row.status, attempts: row.attempts, started_at: row.started_at, finished_at: row.finished_at, execution_id: row.execution_id, error: row.error, reply: row.reply }).eq('id', r.id);
      if (error) this.fail('saveLot', error.message);
      return;
    }
    const { error } = await this.conn.client.from('factory_lots').insert(row);
    if (error) this.fail('saveLot', error.message);
  }

  async listOpenLots(floorId: string): Promise<FactoryLotRow[]> {
    const { data, error } = await this.conn.client.from('factory_lots').select('*').eq('floor_id', floorId).neq('status', 'done').order('created_at');
    if (error) this.fail('listOpenLots', error.message);
    return (data as LotDbRow[]).map(lotFromRow);
  }

  async listLots(machineId: string, limit: number): Promise<FactoryLotRow[]> {
    const { data, error } = await this.conn.client.from('factory_lots').select('*').eq('machine_id', machineId).order('created_at', { ascending: false }).limit(limit);
    if (error) this.fail('listLots', error.message);
    return (data as LotDbRow[]).map(lotFromRow);
  }

  async saveSchedulerRun(r: SchedulerRunRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_scheduler_runs').upsert(schedulerRunToRow(r), { onConflict: 'id' });
    if (error) this.fail('saveSchedulerRun', error.message);
  }

  async listSchedulerRuns(machineId: string, limit: number, beforeIso?: string): Promise<SchedulerRunRow[]> {
    let q = this.conn.client.from('factory_scheduler_runs').select('*').eq('machine_id', machineId);
    if (beforeIso) q = q.lt('started_at', beforeIso);
    const { data, error } = await q.order('started_at', { ascending: false }).limit(limit);
    if (error) this.fail('listSchedulerRuns', error.message);
    return (data as SchedulerRunDbRow[]).map(schedulerRunFromRow);
  }

  async listSchedulerRunsSince(floorId: string, sinceIso: string): Promise<SchedulerRunRow[]> {
    const out: SchedulerRunRow[] = [];
    /* paged: PostgREST caps a read at 1000 rows, silently */
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.conn.client.from('factory_scheduler_runs').select('*').eq('floor_id', floorId).gte('started_at', sinceIso).order('started_at').range(from, from + 999);
      if (error) this.fail('listSchedulerRunsSince', error.message);
      out.push(...(data as SchedulerRunDbRow[]).map(schedulerRunFromRow));
      if ((data as unknown[]).length < 1000) return out;
    }
  }

  async interruptSchedulerRuns(floorId: string, nowIso: string, reason: string): Promise<number> {
    const { data, error } = await this.conn.client.from('factory_scheduler_runs').update({ outcome: 'failed', finished_at: nowIso, reason }).eq('floor_id', floorId).eq('outcome', 'running').select('id');
    if (error) this.fail('interruptSchedulerRuns', error.message);
    return (data as unknown[]).length;
  }

  // ---------- chiefs ----------

  async saveChiefCase(c: ChiefCaseRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_chief_cases').upsert(chiefCaseToRow(c, (v) => v), { onConflict: 'id' });
    if (error) this.fail('saveChiefCase', error.message);
  }

  async getChiefCase(id: string): Promise<ChiefCaseRow | null> {
    const { data, error } = await this.conn.client.from('factory_chief_cases').select('*').eq('id', id).maybeSingle();
    if (error) this.fail('getChiefCase', error.message);
    return data ? chiefCaseFromRow(data as ChiefCaseDbRow) : null;
  }

  async listChiefCases(q: ChiefCaseQuery): Promise<ChiefCaseRow[]> {
    let query = this.conn.client.from('factory_chief_cases').select('*');
    if (q.floorId) query = query.eq('floor_id', q.floorId);
    if (q.chiefId) query = query.eq('chief_id', q.chiefId);
    if (q.kind) query = query.eq('kind', q.kind);
    if (q.ticketId) query = query.eq('ticket_id', q.ticketId);
    if (q.machineId) query = query.eq('machine_id', q.machineId);
    if (q.sinceIso) query = query.gte('created_at', q.sinceIso);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(Math.max(1, Math.min(1000, q.limit ?? 500)));
    if (error) this.fail('listChiefCases', error.message);
    return (data as ChiefCaseDbRow[]).map(chiefCaseFromRow);
  }

  // ---------- webhooks ----------

  async getWebhookKey(machineId: string): Promise<WebhookKeyRow | null> {
    const { data, error } = await this.conn.client.from('factory_webhook_keys').select('*').eq('machine_id', machineId).maybeSingle();
    if (error) this.fail('getWebhookKey', error.message);
    return data ? keyFromRow(data as WebhookKeyDbRow) : null;
  }

  async listWebhookKeys(floorId: string): Promise<WebhookKeyRow[]> {
    const { data, error } = await this.conn.client.from('factory_webhook_keys').select('*').eq('floor_id', floorId);
    if (error) this.fail('listWebhookKeys', error.message);
    return (data as WebhookKeyDbRow[]).map(keyFromRow);
  }

  async saveWebhookKey(r: WebhookKeyRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_keys').upsert(keyToRow(r), { onConflict: 'machine_id' });
    if (error) this.fail('saveWebhookKey', error.message);
  }

  async deleteWebhookKey(machineId: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_keys').delete().eq('machine_id', machineId);
    if (error) this.fail('deleteWebhookKey', error.message);
  }

  async touchWebhookKey(machineId: string, atIso: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_keys').update({ last_used_at: atIso }).eq('machine_id', machineId);
    if (error) this.fail('touchWebhookKey', error.message);
  }

  async listWebhookCalls(machineId: string, limit: number): Promise<WebhookCallRow[]> {
    const { data, error } = await this.conn.client.from('factory_webhook_calls').select('*').eq('machine_id', machineId).order('at', { ascending: false }).limit(limit);
    if (error) this.fail('listWebhookCalls', error.message);
    return (data as WebhookCallDbRow[]).map(callFromRow);
  }

  async saveWebhookCall(r: WebhookCallRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_calls').upsert(callToRow(r), { onConflict: 'id' });
    if (error) this.fail('saveWebhookCall', error.message);
  }

  async deleteWebhookCalls(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const { error } = await this.conn.client.from('factory_webhook_calls').delete().in('id', ids);
    if (error) this.fail('deleteWebhookCalls', error.message);
  }

  async listWebhookStats(sinceHour: string): Promise<WebhookStatRow[]> {
    const { data, error } = await this.conn.client.from('factory_webhook_stats').select('*').gte('hour', sinceHour).limit(10000);
    if (error) this.fail('listWebhookStats', error.message);
    return (data as WebhookStatDbRow[]).map(statFromRow);
  }

  async saveWebhookStat(r: WebhookStatRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_stats').upsert({ machine_id: r.machineId, hour: r.hour, received: r.received, refused: r.refused }, { onConflict: 'machine_id,hour' });
    if (error) this.fail('saveWebhookStat', error.message);
  }

  async getWebhookTicket(machineId: string, externalId: string): Promise<string | null> {
    const { data, error } = await this.conn.client.from('factory_webhook_tickets').select('ticket_id').eq('machine_id', machineId).eq('external_id', externalId).maybeSingle();
    if (error) this.fail('getWebhookTicket', error.message);
    return data ? (data as { ticket_id: string }).ticket_id : null;
  }

  async claimWebhookTicket(machineId: string, externalId: string, atIso: string): Promise<boolean> {
    const { error } = await this.conn.client.from('factory_webhook_tickets').insert({ machine_id: machineId, external_id: externalId, ticket_id: '', created_at: atIso });
    /* the unique key decides between two calls with the same external_id */
    if (error && (error as { code?: string }).code === '23505') return false;
    if (error) this.fail('claimWebhookTicket', error.message);
    return true;
  }

  async swapWebhookTicket(machineId: string, externalId: string, from: string, to: string, atIso?: string): Promise<boolean> {
    const { data, error } = await this.conn.client.from('factory_webhook_tickets').update({ ticket_id: to, ...(atIso ? { created_at: atIso } : {}) }).eq('machine_id', machineId).eq('external_id', externalId).eq('ticket_id', from).select('machine_id');
    if (error) this.fail('swapWebhookTicket', error.message);
    return (data as unknown[]).length === 1;
  }

  async releaseStaleWebhookClaim(machineId: string, externalId: string, beforeIso: string): Promise<boolean> {
    const { data, error } = await this.conn.client.from('factory_webhook_tickets').delete().eq('machine_id', machineId).eq('external_id', externalId).eq('ticket_id', '').lt('created_at', beforeIso).select('machine_id');
    if (error) this.fail('releaseStaleWebhookClaim', error.message);
    return (data as unknown[]).length === 1;
  }

  async releaseWebhookTicket(machineId: string, externalId: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_webhook_tickets').delete().eq('machine_id', machineId).eq('external_id', externalId);
    if (error) this.fail('releaseWebhookTicket', error.message);
  }

  // ---------- GitHub Intakes ----------

  async listGithubStates(floorId: string): Promise<GithubStateRow[]> {
    const { data, error } = await this.conn.client.from('factory_github_state').select('*').eq('floor_id', floorId);
    if (error) this.fail('listGithubStates', error.message);
    return (data as GithubStateDbRow[]).map(githubStateFromRow);
  }

  async saveGithubState(r: GithubStateRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_github_state').upsert(githubStateToRow(r), { onConflict: 'machine_id' });
    if (error) this.fail('saveGithubState', error.message);
  }

  async deleteGithubMachine(machineId: string): Promise<void> {
    const a = await this.conn.client.from('factory_github_state').delete().eq('machine_id', machineId);
    if (a.error) this.fail('deleteGithubMachine', a.error.message);
    const b = await this.conn.client.from('factory_github_log').delete().eq('machine_id', machineId);
    if (b.error) this.fail('deleteGithubMachine', b.error.message);
  }

  async listGithubLog(machineId: string, sinceIso: string): Promise<GithubLogRow[]> {
    const { data, error } = await this.conn.client.from('factory_github_log').select('*').eq('machine_id', machineId).gte('at', sinceIso).order('at', { ascending: false }).limit(5000);
    if (error) this.fail('listGithubLog', error.message);
    return (data as GithubLogDbRow[]).map(githubLogFromRow);
  }

  async saveGithubLog(r: GithubLogRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_github_log').upsert(githubLogToRow(r), { onConflict: 'id' });
    if (error) this.fail('saveGithubLog', error.message);
  }

  async deleteGithubLogBefore(beforeIso: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_github_log').delete().lt('at', beforeIso);
    if (error) this.fail('deleteGithubLogBefore', error.message);
  }

  async listGithubStats(sinceHour: string): Promise<GithubStatRow[]> {
    const { data, error } = await this.conn.client.from('factory_github_stats').select('*').gte('hour', sinceHour).limit(10000);
    if (error) this.fail('listGithubStats', error.message);
    return (data as GithubStatDbRow[]).map(githubStatFromRow);
  }

  async saveGithubStat(r: GithubStatRow): Promise<void> {
    const { error } = await this.conn.client.from('factory_github_stats').upsert({ machine_id: r.machineId, hour: r.hour, created: r.created, skipped: r.skipped }, { onConflict: 'machine_id,hour' });
    if (error) this.fail('saveGithubStat', error.message);
  }

  async getGithubClaim(issueKey: string): Promise<GithubClaimRow | null> {
    const { data, error } = await this.conn.client.from('factory_github_claims').select('*').eq('issue_key', issueKey).maybeSingle();
    if (error) this.fail('getGithubClaim', error.message);
    return data ? githubClaimFromRow(data as GithubClaimDbRow) : null;
  }

  async claimGithubIssue(issueKey: string, machineId: string, atIso: string): Promise<boolean> {
    const { error } = await this.conn.client.from('factory_github_claims').insert({ issue_key: issueKey, machine_id: machineId, ticket_id: '', created_at: atIso });
    /* the unique key decides between two intakes, or two servers, claiming the same issue */
    if (error && (error as { code?: string }).code === '23505') return false;
    if (error) this.fail('claimGithubIssue', error.message);
    return true;
  }

  async swapGithubClaim(issueKey: string, from: string, to: string, atIso: string): Promise<boolean> {
    const { data, error } = await this.conn.client.from('factory_github_claims').update({ ticket_id: to, created_at: atIso }).eq('issue_key', issueKey).eq('ticket_id', from).select('issue_key');
    if (error) this.fail('swapGithubClaim', error.message);
    return (data as unknown[]).length === 1;
  }

  async releaseGithubClaim(issueKey: string): Promise<void> {
    const { error } = await this.conn.client.from('factory_github_claims').delete().eq('issue_key', issueKey);
    if (error) this.fail('releaseGithubClaim', error.message);
  }
}
