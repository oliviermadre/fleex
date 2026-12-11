import type { DeliverableStatus } from '@fleex/shared';
import {
  DeliverableVersionTakenError,
  type DeliverableVersionRecord,
  type DeliverableVersionStorePort,
  type DeliverableVersionSummary,
} from '../../../application/ports/deliverable-version-store.port.js';
import type { SqliteConnection } from './connection.js';
import { isUniqueViolation } from '../todo-rows.js';
import {
  VERSION_SUMMARY_COLUMNS,
  rowToVersion,
  rowToVersionSummary,
  versionToRow,
  type DeliverableVersionRow,
} from '../deliverable-version-rows.js';

export class SqliteDeliverableVersionStoreAdapter implements DeliverableVersionStorePort {
  constructor(private readonly conn: SqliteConnection) {}

  async list(deliverableId: string): Promise<DeliverableVersionSummary[]> {
    const rows = this.conn.db
      .prepare(`SELECT ${VERSION_SUMMARY_COLUMNS} FROM deliverable_versions WHERE deliverable_id = ? ORDER BY version DESC`)
      .all(deliverableId) as DeliverableVersionRow[];
    return rows.map(rowToVersionSummary);
  }

  async get(deliverableId: string, version: number): Promise<DeliverableVersionRecord | null> {
    const row = this.conn.db
      .prepare('SELECT * FROM deliverable_versions WHERE deliverable_id = ? AND version = ?')
      .get(deliverableId, version) as DeliverableVersionRow | undefined;
    return row ? rowToVersion(row) : null;
  }

  async insert(record: DeliverableVersionRecord): Promise<void> {
    try {
      this.conn.db
        .prepare(`INSERT INTO deliverable_versions
          (id, deliverable_id, version, title, content, status, name, author_kind, author_name, restored_from, created_at)
          VALUES (@id, @deliverable_id, @version, @title, @content, @status, @name, @author_kind, @author_name, @restored_from, @created_at)`)
        .run(versionToRow(record));
    } catch (err) {
      if (isUniqueViolation(err)) throw new DeliverableVersionTakenError(record.deliverableId, record.version);
      throw err;
    }
  }

  async updateStatus(deliverableId: string, version: number, status: DeliverableStatus): Promise<void> {
    this.conn.db
      .prepare('UPDATE deliverable_versions SET status = ? WHERE deliverable_id = ? AND version = ?')
      .run(status, deliverableId, version);
  }
}
