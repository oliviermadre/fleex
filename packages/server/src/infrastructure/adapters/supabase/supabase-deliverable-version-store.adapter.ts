import type { DeliverableStatus } from '@fleex/shared';
import {
  DeliverableVersionTakenError,
  type DeliverableVersionRecord,
  type DeliverableVersionStorePort,
  type DeliverableVersionSummary,
} from '../../../application/ports/deliverable-version-store.port.js';
import type { SupabaseConnection } from './connection.js';
import { isUniqueViolation } from '../todo-rows.js';
import {
  VERSION_SUMMARY_COLUMNS,
  rowToVersion,
  rowToVersionSummary,
  versionToRow,
  type DeliverableVersionRow,
} from '../deliverable-version-rows.js';

export class SupabaseDeliverableVersionStore implements DeliverableVersionStorePort {
  constructor(private readonly conn: SupabaseConnection) {}

  async list(deliverableId: string): Promise<DeliverableVersionSummary[]> {
    // A document's history stays far below PostgREST's 1000-row cap; no paging needed.
    const { data, error } = await this.conn.client
      .from('deliverable_versions')
      .select(VERSION_SUMMARY_COLUMNS)
      .eq('deliverable_id', deliverableId)
      .order('version', { ascending: false });
    if (error) throw new Error(`SupabaseDeliverableVersionStore.list failed: ${error.message}`);
    return ((data ?? []) as unknown as DeliverableVersionRow[]).map(rowToVersionSummary);
  }

  async get(deliverableId: string, version: number): Promise<DeliverableVersionRecord | null> {
    const { data, error } = await this.conn.client
      .from('deliverable_versions')
      .select('*')
      .eq('deliverable_id', deliverableId)
      .eq('version', version)
      .maybeSingle();
    if (error) throw new Error(`SupabaseDeliverableVersionStore.get failed: ${error.message}`);
    return data ? rowToVersion(data as DeliverableVersionRow) : null;
  }

  async insert(record: DeliverableVersionRecord): Promise<void> {
    const { error } = await this.conn.client.from('deliverable_versions').insert(versionToRow(record));
    if (error) {
      if (isUniqueViolation(error)) throw new DeliverableVersionTakenError(record.deliverableId, record.version);
      throw new Error(`SupabaseDeliverableVersionStore.insert failed: ${error.message}`);
    }
  }

  async updateStatus(deliverableId: string, version: number, status: DeliverableStatus): Promise<void> {
    const { error } = await this.conn.client
      .from('deliverable_versions')
      .update({ status })
      .eq('deliverable_id', deliverableId)
      .eq('version', version);
    if (error) throw new Error(`SupabaseDeliverableVersionStore.updateStatus failed: ${error.message}`);
  }
}
