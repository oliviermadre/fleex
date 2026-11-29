/** A webhook's key: its hash only, and the start of it to show (`fx_wh_3f9a`). At most one per machine. */
export interface WebhookKeyRow { machineId: string; floorId: string; keyHash: string; keyPrefix: string; createdAt: string; lastUsedAt: string | null }
/**
 * One line of a webhook's log: a call, or several refusals of the same code and reason within one minute (`repeat`).
 * `reason` is what the line says (the ticket's title, why it was refused); a body is never kept.
 */
export interface WebhookCallRow {
  id: string; machineId: string; at: string; status: number; reason: string | null;
  ticketId: string | null; ticketDisplayId: number | null; repeat: number;
  /** `YYYY-MM-DDTHH:MM` (UTC): what refusals are grouped by. */
  minute: string;
}
/** What a webhook received and refused in one hour (`YYYY-MM-DDTHH`, UTC). */
export interface WebhookStatRow { machineId: string; hour: string; received: number; refused: number }

/** What the webhooks keep outside the layout (`053_factory_webhooks`). */
export interface WebhookStorePort {
  getWebhookKey(machineId: string): Promise<WebhookKeyRow | null>;
  listWebhookKeys(floorId: string): Promise<WebhookKeyRow[]>;
  /** Replaces the machine's key, if it had one, in the same write: the old one stops working at once. */
  saveWebhookKey(row: WebhookKeyRow): Promise<void>;
  deleteWebhookKey(machineId: string): Promise<void>;
  touchWebhookKey(machineId: string, atIso: string): Promise<void>;

  /** A machine's log, the latest first. */
  listWebhookCalls(machineId: string, limit: number): Promise<WebhookCallRow[]>;
  saveWebhookCall(row: WebhookCallRow): Promise<void>;
  deleteWebhookCalls(ids: string[]): Promise<void>;

  listWebhookStats(sinceHour: string): Promise<WebhookStatRow[]>;
  /** Writes an hour's counters as they are now (not an increment). */
  saveWebhookStat(row: WebhookStatRow): Promise<void>;

  /** The ticket an `external_id` created on a machine, or null. An empty ticket id is a creation in progress. */
  getWebhookTicket(machineId: string, externalId: string): Promise<string | null>;
  /** Reserve an `external_id` before creating its ticket: false when it is already known (the unique key decides). */
  claimWebhookTicket(machineId: string, externalId: string, atIso: string): Promise<boolean>;
  /**
   * Point an `external_id` at another ticket, only if it still points at `from`: false when another call got there
   * first. With `atIso`, the claim is dated again: a creation that starts over is not an abandoned one.
   */
  swapWebhookTicket(machineId: string, externalId: string, from: string, to: string, atIso?: string): Promise<boolean>;
  /** Drop a claim still empty and made before `beforeIso` (the call that made it died): false when there was none. */
  releaseStaleWebhookClaim(machineId: string, externalId: string, beforeIso: string): Promise<boolean>;
  releaseWebhookTicket(machineId: string, externalId: string): Promise<void>;
}
