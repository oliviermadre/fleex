import type { DeliverableStatus, DeliverableVersionAuthorKind } from '@fleex/shared';
import type {
  DeliverableVersionRecord,
  DeliverableVersionSummary,
} from '../../application/ports/deliverable-version-store.port.js';

/** Columns of `deliverable_versions` (migration 058), shared by the three adapters. */
export interface DeliverableVersionRow {
  id: string;
  deliverable_id: string;
  version: number;
  title: string;
  content?: string;
  status: DeliverableStatus;
  name: string | null;
  author_kind: DeliverableVersionAuthorKind;
  author_name: string;
  restored_from: number | null;
  created_at: string | Date;
}

/** Every column but `content` — the version list never needs the bodies. */
export const VERSION_SUMMARY_COLUMNS =
  'id, deliverable_id, version, title, status, name, author_kind, author_name, restored_from, created_at';

export function rowToVersionSummary(r: DeliverableVersionRow): DeliverableVersionSummary {
  return {
    id: r.id,
    deliverableId: r.deliverable_id,
    version: Number(r.version),
    title: r.title,
    status: r.status,
    name: r.name ?? null,
    authorKind: r.author_kind,
    authorName: r.author_name,
    restoredFrom: r.restored_from === null || r.restored_from === undefined ? null : Number(r.restored_from),
    createdAt: new Date(r.created_at),
  };
}

export function rowToVersion(r: DeliverableVersionRow): DeliverableVersionRecord {
  return { ...rowToVersionSummary(r), content: r.content ?? '' };
}

export function versionToRow(v: DeliverableVersionRecord): Required<DeliverableVersionRow> {
  return {
    id: v.id,
    deliverable_id: v.deliverableId,
    version: v.version,
    title: v.title,
    content: v.content,
    status: v.status,
    name: v.name,
    author_kind: v.authorKind,
    author_name: v.authorName,
    restored_from: v.restoredFrom,
    created_at: v.createdAt.toISOString(),
  };
}
