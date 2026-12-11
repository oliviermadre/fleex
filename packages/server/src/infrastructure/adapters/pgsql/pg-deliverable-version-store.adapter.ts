import type { DeliverableStatus } from '@fleex/shared';
import {
  DeliverableVersionTakenError,
  type DeliverableVersionRecord,
  type DeliverableVersionStorePort,
  type DeliverableVersionSummary,
} from '../../../application/ports/deliverable-version-store.port.js';
import type { PgConnection } from './connection.js';
import { isUniqueViolation } from '../todo-rows.js';
import {
  VERSION_SUMMARY_COLUMNS,
  rowToVersion,
  rowToVersionSummary,
  versionToRow,
  type DeliverableVersionRow,
} from '../deliverable-version-rows.js';

export class PgDeliverableVersionStore implements DeliverableVersionStorePort {
  constructor(private readonly db: PgConnection) {}

  async list(deliverableId: string): Promise<DeliverableVersionSummary[]> {
    const { rows } = await this.db.query(
      `SELECT ${VERSION_SUMMARY_COLUMNS} FROM deliverable_versions WHERE deliverable_id = $1 ORDER BY version DESC`,
      [deliverableId],
    );
    return (rows as DeliverableVersionRow[]).map(rowToVersionSummary);
  }

  async get(deliverableId: string, version: number): Promise<DeliverableVersionRecord | null> {
    const { rows } = await this.db.query(
      'SELECT * FROM deliverable_versions WHERE deliverable_id = $1 AND version = $2',
      [deliverableId, version],
    );
    const row = rows[0] as DeliverableVersionRow | undefined;
    return row ? rowToVersion(row) : null;
  }

  async insert(record: DeliverableVersionRecord): Promise<void> {
    const r = versionToRow(record);
    try {
      await this.db.query(
        `INSERT INTO deliverable_versions
          (id, deliverable_id, version, title, content, status, name, author_kind, author_name, restored_from, created_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [r.id, r.deliverable_id, r.version, r.title, r.content, r.status, r.name, r.author_kind, r.author_name, r.restored_from, r.created_at],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new DeliverableVersionTakenError(record.deliverableId, record.version);
      throw err;
    }
  }

  async updateStatus(deliverableId: string, version: number, status: DeliverableStatus): Promise<void> {
    await this.db.query(
      'UPDATE deliverable_versions SET status = $1 WHERE deliverable_id = $2 AND version = $3',
      [status, deliverableId, version],
    );
  }
}
