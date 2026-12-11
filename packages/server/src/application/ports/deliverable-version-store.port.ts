import type { DeliverableStatus, DeliverableVersionAuthorKind } from '@fleex/shared';

/** One stored version row (see migration 058). */
export interface DeliverableVersionRecord {
  id: string;
  deliverableId: string;
  version: number;
  title: string;
  content: string;
  status: DeliverableStatus;
  name: string | null;
  authorKind: DeliverableVersionAuthorKind;
  authorName: string;
  restoredFrom: number | null;
  createdAt: Date;
}

/** A version without its content — what the version list carries. */
export type DeliverableVersionSummary = Omit<DeliverableVersionRecord, 'content'>;

/** Raised by `insert` when (deliverable, version) already exists: someone else wrote that number first. */
export class DeliverableVersionTakenError extends Error {
  constructor(deliverableId: string, version: number) {
    super(`Version ${version} of deliverable ${deliverableId} already exists`);
    this.name = 'DeliverableVersionTakenError';
  }
}

export interface DeliverableVersionStorePort {
  /** Every version of a deliverable, newest first, without content. */
  list(deliverableId: string): Promise<DeliverableVersionSummary[]>;
  get(deliverableId: string, version: number): Promise<DeliverableVersionRecord | null>;
  /** Throws {@link DeliverableVersionTakenError} when the number is already used. */
  insert(record: DeliverableVersionRecord): Promise<void>;
  /** The only mutation of a written version: its status (RG-3, current version only). */
  updateStatus(deliverableId: string, version: number, status: DeliverableStatus): Promise<void>;
}
