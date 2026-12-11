import { randomUUID } from 'node:crypto';
import type {
  DeliverableStatus,
  DeliverableVersion,
  DeliverableVersionAuthorKind,
  DeliverableVersionList,
  DeliverableVersionMeta,
} from '@fleex/shared';
import {
  DELIVERABLE_VERSION_NAME_MAX,
  isSystemDeliverableType,
  normalizeDeliverableTypes,
  rendererForType,
  sanitizeForStorage,
  stripHtmlCodeFence,
} from '@fleex/shared';
import type { TicketDeliverableEntity } from '../../domain/entities/ticket-deliverable.entity.js';
import { TicketActivityEntity } from '../../domain/entities/ticket-activity.entity.js';
import {
  DeliverableContentEmptyError,
  DeliverableNotFoundError,
  DeliverableVersionConflictError,
  DeliverableVersionNotFoundError,
  SystemDeliverableError,
} from '../../domain/errors.js';
import type { DeliverableStorePort } from '../ports/deliverable-store.port.js';
import {
  DeliverableVersionTakenError,
  type DeliverableVersionRecord,
  type DeliverableVersionStorePort,
  type DeliverableVersionSummary,
} from '../ports/deliverable-version-store.port.js';
import type { TicketStorePort } from '../ports/ticket-store.port.js';
import type { ConfigPort } from '../ports/config.port.js';
import type { LoggerPort } from '../ports/logger.port.js';
import type { EventBus } from '../event-bus.js';

export interface VersionAuthor {
  kind: DeliverableVersionAuthorKind;
  name: string;
}

/** Author of a row written before versioning, or by a path that only knows the deliverable's `agentName`. */
export function authorFromAgentName(agentName: string): VersionAuthor {
  return {
    kind: agentName === 'user' ? 'human' : agentName === 'cli' ? 'cli' : 'agent',
    name: agentName,
  };
}

/** Trim, empty → null, cut at 120 characters. */
export function normalizeVersionName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed.slice(0, DELIVERABLE_VERSION_NAME_MAX) : null;
}

export function toVersionMeta(v: DeliverableVersionSummary, current: number): DeliverableVersionMeta {
  return {
    version: v.version,
    name: v.name,
    title: v.title,
    status: v.status,
    authorKind: v.authorKind,
    authorName: v.authorName,
    restoredFrom: v.restoredFrom,
    createdAt: v.createdAt.toISOString(),
    isCurrent: v.version === current,
  };
}

/**
 * The v1 row of a freshly created deliverable. Never throws: a creation must not fail on its history, and the
 * version list backfills a missing row from the deliverable anyway.
 */
export async function recordInitialVersion(
  versionStore: DeliverableVersionStorePort,
  deliverable: TicketDeliverableEntity,
  logger: LoggerPort,
): Promise<void> {
  const author = authorFromAgentName(deliverable.agentName);
  try {
    await versionStore.insert({
      id: randomUUID(),
      deliverableId: deliverable.id,
      version: deliverable.version,
      title: deliverable.title,
      content: deliverable.content,
      status: deliverable.status,
      name: null,
      authorKind: author.kind,
      authorName: author.name,
      restoredFrom: null,
      createdAt: deliverable.createdAt,
    });
  } catch (err) {
    if (err instanceof DeliverableVersionTakenError) return;
    logger.warn('Could not record the first version of a deliverable', {
      deliverableId: deliverable.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export interface CreateVersionInput {
  deliverableId: string;
  /** Omitted fields keep the current version's value. */
  title?: string;
  content?: string;
  status?: DeliverableStatus;
  name?: string | null;
  /** The version the edit started from. A stale one is refused (409) instead of silently overwritten. */
  baseVersion?: number;
  restoredFrom?: number | null;
  author: VersionAuthor;
}

export type CreateVersionResult =
  | { outcome: 'created'; deliverable: TicketDeliverableEntity; version: DeliverableVersionMeta }
  /** Title, content and status identical: nothing written. */
  | { outcome: 'unchanged'; deliverable: TicketDeliverableEntity }
  /** Only the status changed: the current version's status was changed in place (RG-3). */
  | { outcome: 'status'; deliverable: TicketDeliverableEntity };

/**
 * The single write path of a deliverable's content (#992): web editor, CLI, agent PATCH and an agent's
 * `revises` output all land here. A change of title or content freezes a new full version `n+1` and makes the
 * deliverable row a copy of it; nothing already written is ever rewritten, except the current version's status.
 */
export class DeliverableVersionsUseCase {
  constructor(
    private readonly deliverableStore: DeliverableStorePort,
    private readonly versionStore: DeliverableVersionStorePort,
    private readonly ticketStore: TicketStorePort,
    private readonly config: ConfigPort,
    private readonly logger: LoggerPort,
    private readonly eventBus: EventBus | null = null,
  ) {}

  /**
   * May an agent's output on this ticket (or routine run) be a new version of `id`? Only a deliverable of the
   * same ticket — or of the same routine run when there is no ticket — that is not a system summary (RG-13, S7).
   */
  async checkRevisionTarget(
    id: string,
    scope: { ticketId: string | null; workflowRunId?: string | null },
  ): Promise<{ ok: true; deliverable: TicketDeliverableEntity } | { ok: false; reason: string }> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { ok: false, reason: 'not a deliverable id' };
    const deliverable = await this.deliverableStore.getById(id);
    if (!deliverable) return { ok: false, reason: 'unknown deliverable' };
    const sameScope = scope.ticketId
      ? deliverable.ticketId === scope.ticketId
      : !!scope.workflowRunId && deliverable.ticketId === null && deliverable.workflowRunId === scope.workflowRunId;
    if (!sameScope) return { ok: false, reason: scope.ticketId ? 'belongs to another ticket' : 'belongs to another run' };
    if (isSystemDeliverableType(deliverable.type)) return { ok: false, reason: 'system deliverable' };
    return { ok: true, deliverable };
  }

  async list(deliverableId: string): Promise<DeliverableVersionList> {
    const deliverable = await this.load(deliverableId);
    const rows = await this.rowsOf(deliverable);
    const current = deliverable.version;
    return {
      current,
      historyStartsAt: rows.length > 0 ? rows[rows.length - 1]!.version : current,
      versions: rows.map((r) => toVersionMeta(r, current)),
    };
  }

  async get(deliverableId: string, version: number): Promise<DeliverableVersion> {
    const deliverable = await this.load(deliverableId);
    if (isSystemDeliverableType(deliverable.type) || version === deliverable.version) {
      // The current version is the deliverable row itself — always there, even before any row was written.
      const meta = (await this.rowsOf(deliverable)).find((r) => r.version === version);
      if (meta) return { ...toVersionMeta(meta, deliverable.version), content: deliverable.content };
    }
    const row = await this.versionStore.get(deliverableId, version);
    if (!row) throw new DeliverableVersionNotFoundError(deliverableId, version);
    return { ...toVersionMeta(row, deliverable.version), content: row.content };
  }

  async execute(input: CreateVersionInput): Promise<CreateVersionResult> {
    try {
      return await this.attempt(input);
    } catch (err) {
      // RG-4: two writers raced for the same number. Without a base version the caller accepted "last write
      // wins": replay once on the new current version. With one, the race is a conflict.
      if (!(err instanceof DeliverableVersionTakenError)) throw err;
      if (input.baseVersion !== undefined) {
        const deliverable = await this.load(input.deliverableId);
        throw await this.conflict(input.baseVersion, deliverable);
      }
      return this.attempt(input);
    }
  }

  private async attempt(input: CreateVersionInput): Promise<CreateVersionResult> {
    const deliverable = await this.load(input.deliverableId);
    if (isSystemDeliverableType(deliverable.type)) throw new SystemDeliverableError();
    if (input.baseVersion !== undefined && input.baseVersion !== deliverable.version) {
      throw await this.conflict(input.baseVersion, deliverable);
    }

    const title = input.title === undefined ? deliverable.title : sanitizeForStorage(input.title.trim());
    const content = input.content === undefined ? deliverable.content : sanitizeForStorage(this.cleanContent(deliverable, input.content));
    const status = input.status ?? deliverable.status;
    if (!content.trim()) throw new DeliverableContentEmptyError();

    const textChanged = title !== deliverable.title || content !== deliverable.content;
    if (!textChanged && status === deliverable.status) return { outcome: 'unchanged', deliverable };

    // Make sure the current version has its row before anything builds on it (rows written before #992, or by a
    // creation path that skipped `recordInitial`).
    await this.rowsOf(deliverable);

    const oldStatus = deliverable.status;
    if (!textChanged) {
      await this.versionStore.updateStatus(deliverable.id, deliverable.version, status);
      deliverable.setStatus(status);
      await this.deliverableStore.save(deliverable);
      this.emitUpdated(deliverable, oldStatus, input.author, null, null, null);
      return { outcome: 'status', deliverable };
    }

    const record: DeliverableVersionRecord = {
      id: randomUUID(),
      deliverableId: deliverable.id,
      version: deliverable.version + 1,
      title,
      content,
      status,
      name: normalizeVersionName(input.name),
      authorKind: input.author.kind,
      authorName: input.author.name,
      restoredFrom: input.restoredFrom ?? null,
      createdAt: new Date(),
    };
    await this.versionStore.insert(record);
    deliverable.applyVersion(record);
    await this.deliverableStore.save(deliverable);

    if (deliverable.ticketId) {
      await this.ticketStore.saveActivity(TicketActivityEntity.create({
        id: randomUUID(),
        ticketId: deliverable.ticketId,
        action: 'deliverable_versioned',
        changes: {
          deliverableId: { from: null, to: deliverable.id },
          version: { from: record.version - 1, to: record.version },
          versionName: { from: null, to: record.name },
          authorKind: { from: null, to: record.authorKind },
        },
        actorType: record.authorKind === 'agent' ? 'agent' : 'user',
        actorName: record.authorName,
        source: record.authorKind === 'human' ? 'web' : 'api',
      })).catch((err) => this.logger.warn('Could not record the version activity', {
        deliverableId: deliverable.id,
        error: err instanceof Error ? err.message : String(err),
      }));
    }

    this.emitUpdated(deliverable, oldStatus, input.author, record.version, record.name, record.restoredFrom);
    this.logger.info('Deliverable version created', {
      deliverableId: deliverable.id,
      version: record.version,
      authorKind: record.authorKind,
    });
    return { outcome: 'created', deliverable, version: toVersionMeta(record, record.version) };
  }

  private async load(id: string): Promise<TicketDeliverableEntity> {
    const deliverable = await this.deliverableStore.getById(id);
    if (!deliverable) throw new DeliverableNotFoundError(id);
    return deliverable;
  }

  /**
   * The rows of a deliverable, newest first. A system summary has no history: it is shown as its single current
   * version (RG-12). For any other deliverable, a missing row for the current version is written from the
   * deliverable itself, so the history never lacks what the reader sees.
   */
  private async rowsOf(deliverable: TicketDeliverableEntity): Promise<DeliverableVersionSummary[]> {
    if (isSystemDeliverableType(deliverable.type)) {
      return [this.recordOf(deliverable, authorFromAgentName(deliverable.agentName))];
    }
    const rows = await this.versionStore.list(deliverable.id);
    if (rows.some((r) => r.version === deliverable.version)) return rows;
    const baseline = this.recordOf(deliverable, authorFromAgentName(deliverable.agentName));
    try {
      await this.versionStore.insert(baseline);
    } catch (err) {
      if (!(err instanceof DeliverableVersionTakenError)) throw err;
      return this.versionStore.list(deliverable.id);
    }
    return [baseline, ...rows].sort((a, b) => b.version - a.version);
  }

  private recordOf(deliverable: TicketDeliverableEntity, author: VersionAuthor): DeliverableVersionRecord {
    return {
      id: randomUUID(),
      deliverableId: deliverable.id,
      version: deliverable.version,
      title: deliverable.title,
      content: deliverable.content,
      status: deliverable.status,
      name: null,
      authorKind: author.kind,
      authorName: author.name,
      restoredFrom: null,
      createdAt: deliverable.updatedAt,
    };
  }

  /** Same clean-up as a submission: an html deliverable is raw HTML, never a fenced block. */
  private cleanContent(deliverable: TicketDeliverableEntity, content: string): string {
    const types = normalizeDeliverableTypes(this.config.get().deliverableTypes);
    return rendererForType(deliverable.type, types) === 'html' ? stripHtmlCodeFence(content) : content;
  }

  private async conflict(baseVersion: number, deliverable: TicketDeliverableEntity): Promise<DeliverableVersionConflictError> {
    const rows = await this.rowsOf(deliverable);
    const current = rows.find((r) => r.version === deliverable.version);
    return new DeliverableVersionConflictError(baseVersion, {
      current: current ? toVersionMeta(current, deliverable.version) : null,
      currentVersion: deliverable.version,
    });
  }

  private emitUpdated(
    deliverable: TicketDeliverableEntity,
    oldStatus: DeliverableStatus,
    author: VersionAuthor,
    newVersion: number | null,
    versionName: string | null,
    restoredFrom: number | null,
  ): void {
    this.eventBus?.emit({
      type: 'deliverable.updated',
      deliverableId: deliverable.id,
      ticketId: deliverable.ticketId,
      workflowRunId: deliverable.workflowRunId,
      agentName: deliverable.agentName,
      oldStatus,
      newStatus: deliverable.status,
      oldType: deliverable.type,
      newType: deliverable.type,
      title: deliverable.title,
      newVersion,
      versionName,
      authorKind: author.kind,
      authorName: author.name,
      restoredFrom,
      occurredAt: new Date(),
    });
  }
}
