import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { TICKET_PRIORITIES, TICKET_TYPES } from '@fleex/shared';
import type { FactoryLayout, WebhookSpec, WebhookState } from './types.js';
import type { WebhookCallRow, WebhookKeyRow, WebhookStorePort } from './webhook-store.port.js';

/**
 * The webhooks of the floor: a machine that creates a ticket for every `POST /hooks/factory/<identifier>`
 * that carries its key, and hands it over to the Factory on the machine, as a desk does. What it keeps outside the
 * layout (its key, hashed; its log; its counters; what each `external_id` created) is here, behind `WebhookStorePort`.
 *
 * The endpoint sits outside the auth middleware: the key is the only thing that lets a call in, whatever the auth mode.
 */

export const KEY_PREFIX = 'fx_wh_';
/** What the popup shows of a key: `fx_wh_` and four characters. */
const SHOWN = KEY_PREFIX.length + 4;
export const MAX_BODY_BYTES = 64 * 1024;
export const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
export const LOG_KEEP = 50;
const LOG_DAYS = 7;
const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
/** How long a call waits for another one with the same `external_id` to finish creating its ticket. */
const CLAIM_WAIT_MS = 5_000, CLAIM_POLL_MS = 50;
/** A claim still empty after this long was left by a call that died (the server stopped mid-creation): it is taken over. */
const CLAIM_STALE_MS = 30_000;

export const TITLE_MAX = 200, EXTERNAL_ID_MAX = 200, URL_MAX = 2000, TAGS_MAX = 20, TAG_MAX = 64;
/** Tags only Fleex sets on what a webhook creates: what a caller sends of them is ignored. */
const RESERVED_TAG = /^(source|webhook):/;

/** A key's hash: the same as a personal token's (`ApiTokenEntity.hashToken`). */
export const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');
/** Compared in constant time: how long a refusal takes says nothing of how close a guess was. */
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex'), y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export interface WebhookPayload { title: string; description?: string; type?: string; priority?: string; tags: string[]; externalId?: string; url?: string }
export type Validation = { ok: true; payload: WebhookPayload } | { ok: false; field: string; message: string; reason: string; allowed?: readonly string[] };

/** What a body says, checked against the contract (§3.1): the first error in the order title, type, priority, tags, external_id, url. */
export function validatePayload(body: Record<string, unknown>): Validation {
  const opt = (k: string) => (body[k] === null ? undefined : body[k]);
  const title = opt('title');
  if (title !== undefined && typeof title !== 'string') return { ok: false, field: 'title', message: 'title is required.', reason: 'title missing' };
  const t = typeof title === 'string' ? title.trim() : '';
  if (!t) return { ok: false, field: 'title', message: 'title is required.', reason: 'title missing' };
  if (t.length > TITLE_MAX) return { ok: false, field: 'title', message: `title is longer than ${TITLE_MAX} characters.`, reason: 'title too long' };
  const type = opt('type');
  if (type !== undefined && !(typeof type === 'string' && (TICKET_TYPES as readonly string[]).includes(type))) {
    return { ok: false, field: 'type', message: `type "${String(type)}" is not valid.`, reason: `unknown type "${String(type).slice(0, 40)}"`, allowed: TICKET_TYPES };
  }
  const priority = opt('priority');
  if (priority !== undefined && !(typeof priority === 'string' && (TICKET_PRIORITIES as readonly string[]).includes(priority))) {
    return { ok: false, field: 'priority', message: `priority "${String(priority)}" is not valid.`, reason: `unknown priority "${String(priority).slice(0, 40)}"`, allowed: TICKET_PRIORITIES };
  }
  const tags = opt('tags');
  if (tags !== undefined && !(Array.isArray(tags) && tags.length <= TAGS_MAX && tags.every((x) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= TAG_MAX))) {
    return { ok: false, field: 'tags', message: 'tags must be a list of text.', reason: 'tags not a list of text' };
  }
  const externalId = opt('external_id');
  if (externalId !== undefined && !(typeof externalId === 'string' && externalId.length >= 1 && externalId.length <= EXTERNAL_ID_MAX)) {
    return { ok: false, field: 'external_id', message: `external_id must be text of 1 to ${EXTERNAL_ID_MAX} characters.`, reason: 'bad external_id' };
  }
  const url = opt('url');
  if (url !== undefined && !(typeof url === 'string' && url.length <= URL_MAX && isHttpUrl(url))) {
    return { ok: false, field: 'url', message: 'url must be an http(s) link.', reason: 'bad url' };
  }
  const description = opt('description');
  return {
    ok: true,
    payload: {
      title: t,
      ...(typeof description === 'string' ? { description } : {}),
      ...(typeof type === 'string' ? { type } : {}),
      ...(typeof priority === 'string' ? { priority } : {}),
      tags: [...new Set(((tags as string[] | undefined) ?? []).map((x) => x.trim()).filter((x) => !RESERVED_TAG.test(x)))],
      ...(typeof externalId === 'string' ? { externalId } : {}),
      ...(typeof url === 'string' ? { url } : {}),
    },
  };
}
function isHttpUrl(v: string): boolean {
  try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}

/** A call as the route hands it over. The body is read only once the call is let in (`readBody`). */
export interface WebhookCall {
  identifier: string;
  authorization: string | undefined;
  contentType: string | undefined;
  /** Where the caller reached Fleex: the link to the ticket is built on it. */
  origin: string;
  /** The body, or `too_large` past `limit` bytes. */
  readBody(limit: number): Promise<Buffer | 'too_large'>;
}
export interface WebhookAnswer { status: number; body: Record<string, unknown>; headers?: Record<string, string> }

export interface WebhookServiceDeps {
  store: WebhookStorePort;
  /** The Factory is on in this workspace. */
  enabled(): boolean;
  /** The floor is loaded: read without loading it (a workspace with the Factory off never reads its tables). */
  loaded(): boolean;
  ready(): Promise<void>;
  floor(): { id: string; layout: FactoryLayout };
  boardExists(boardId: string): Promise<boolean>;
  /** A ticket's number, archived or not; null once it is deleted. */
  ticketNumber(ticketId: string): Promise<number | null>;
  createTicket(input: { boardId: string; title: string; description?: string; type?: string; priority?: string; tags: string[]; actorName: string }): Promise<{ id: string; displayId: number }>;
  /** Hand the ticket over on the webhook; without a machine, to Inbound. */
  transfer(ticketId: string, machineId?: string): Promise<void>;
  logger: { warn(msg: string, meta?: Record<string, unknown>): void };
  now?: () => number;
}

const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): WebhookAnswer => ({ status, body: { error, message, ...extra } });
const hourOf = (ms: number) => new Date(ms).toISOString().slice(0, 13);
const minuteOf = (ms: number) => new Date(ms).toISOString().slice(0, 16);

export class WebhookService {
  private readonly now: () => number;
  /** The authenticated calls of the last minute, by machine: in memory, so it starts over with the server (P16). */
  private readonly hits = new Map<string, number[]>();
  /** Hour by hour, by machine: what was received and refused (loaded once, then kept here and written through). */
  private stats: Map<string, Map<string, { received: number; refused: number }>> | null = null;
  /** Which machines have a key, as the snapshot tells the page. */
  private keys = new Map<string, true>();
  /** Each machine's log, latest first, once read. */
  private readonly logs = new Map<string, WebhookCallRow[]>();
  private loading: Promise<void> | null = null;
  /** One write of a machine's log at a time: two refusals of one minute are merged into one line. */
  private readonly writing = new Map<string, Promise<void>>();

  constructor(private readonly deps: WebhookServiceDeps) { this.now = deps.now ?? (() => Date.now()); }

  /** Read the keys and the counters of the last 24 hours. */
  load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const since = hourOf(this.now() - DAY_MS);
        const [keys, stats] = await Promise.all([this.deps.store.listWebhookKeys(this.deps.floor().id), this.deps.store.listWebhookStats(since)]);
        this.keys = new Map(keys.map((k) => [k.machineId, true as const]));
        const map = new Map<string, Map<string, { received: number; refused: number }>>();
        for (const s of stats) { if (!map.has(s.machineId)) map.set(s.machineId, new Map()); map.get(s.machineId)!.set(s.hour, { received: s.received, refused: s.refused }); }
        this.stats = map;
      })().catch((e) => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  /** Read the keys again: a webhook that came from another floor brought its own. */
  reload(): Promise<void> { this.loading = null; return this.load(); }

  /** What the snapshot says of a webhook. */
  state(machineId: string): WebhookState {
    const since = hourOf(this.now() - DAY_MS + HOUR_MS);
    let received = 0, refused = 0;
    for (const [hour, c] of this.stats?.get(machineId) ?? []) if (hour >= since) { received += c.received; refused += c.refused; }
    return { hasKey: this.keys.has(machineId), received24h: received, refused24h: refused };
  }

  private webhook(machineId: string): WebhookSpec | null {
    return (this.deps.floor().layout.machines.find((m) => m.id === machineId && m.kind === 'webhook') as WebhookSpec | undefined) ?? null;
  }
  private byIdentifier(identifier: string): WebhookSpec | null {
    return (this.deps.floor().layout.machines.find((m) => m.kind === 'webhook' && m.identifier === identifier) as WebhookSpec | undefined) ?? null;
  }

  // ---------- the key ----------

  /** A new key for a webhook, replacing the one it had in the same write. The only time the key is told whole. */
  async generateKey(machineId: string): Promise<{ key: string; prefix: string; createdAt: string }> {
    const m = this.webhook(machineId);
    if (!m) throw new WebhookError(404, 'No webhook with this id on the floor');
    if (!m.defaults?.boardId) throw new WebhookError(400, 'Choose a board before generating a key.');
    await this.load();
    const key = `${KEY_PREFIX}${randomBytes(16).toString('hex')}`, createdAt = new Date(this.now()).toISOString();
    const row: WebhookKeyRow = { machineId, floorId: this.deps.floor().id, keyHash: hashKey(key), keyPrefix: key.slice(0, SHOWN), createdAt, lastUsedAt: null };
    await this.deps.store.saveWebhookKey(row);
    this.keys.set(machineId, true);
    return { key, prefix: row.keyPrefix, createdAt };
  }

  async revokeKey(machineId: string): Promise<void> {
    await this.load();
    await this.deps.store.deleteWebhookKey(machineId);
    this.keys.delete(machineId);
  }

  /** What the popup shows: the log, the counters, and the key without its secret. */
  async calls(machineId: string): Promise<{ calls: WebhookCallRow[]; received24h: number; refused24h: number; key: { prefix: string; createdAt: string; lastUsedAt: string | null } | null }> {
    await this.load();
    const [calls, key] = await Promise.all([this.log(machineId), this.deps.store.getWebhookKey(machineId)]);
    const { received24h, refused24h } = this.state(machineId);
    return { calls: calls.filter((c) => Date.parse(c.at) >= this.now() - LOG_DAYS * DAY_MS), received24h, refused24h, key: key ? { prefix: key.keyPrefix, createdAt: key.createdAt, lastUsedAt: key.lastUsedAt } : null };
  }

  // ---------- a call ----------

  /** A call to `/hooks/factory/<identifier>`, checked in the order of the spec (§3.2): the first check that fails answers. */
  async receive(call: WebhookCall): Promise<WebhookAnswer> {
    /* 1. the Factory is off: logged on the machine only when the floor is already loaded, never loading it for that */
    if (!this.deps.enabled()) {
      const m = this.deps.loaded() ? this.byIdentifier(call.identifier) : null;
      if (m) await this.record(m.id, 503, 'factory off');
      return err(503, 'unavailable', 'The Factory is off. Nothing was created; retry later.');
    }
    await this.deps.ready();
    await this.load();
    /* 2. no such webhook: logged nowhere (T6) */
    const m = this.byIdentifier(call.identifier);
    if (!m) return err(404, 'not_found', `No webhook "${call.identifier}" on this Fleex. Check the identifier in the URL.`);
    /* 3 and 4: the key, before anything of the body is read */
    const key = await this.deps.store.getWebhookKey(m.id);
    if (!key) return this.refuse(m, 401, 'no key on this webhook', err(401, 'unauthorized', 'This webhook has no key. Ask its owner to generate one.'));
    const sent = /^Bearer\s+(\S+)\s*$/i.exec(call.authorization ?? '')?.[1];
    if (!sent || !sameHash(hashKey(sent), key.keyHash)) {
      return this.refuse(m, 401, 'invalid key', err(401, 'unauthorized', 'Invalid key. Send it as "Authorization: Bearer <key>". If it was regenerated, ask for the new one.'));
    }
    void this.deps.store.touchWebhookKey(m.id, new Date(this.now()).toISOString()).catch(() => undefined);
    const name = m.name || 'Webhook';
    /* 5. paused, or no board to write in (P15) */
    if (m.off) return this.refuse(m, 503, 'paused', err(503, 'unavailable', `The webhook "${name}" is paused. Nothing was created; retry later.`));
    const boardId = m.defaults?.boardId;
    if (!boardId || !(await this.deps.boardExists(boardId))) return this.refuse(m, 503, 'no board', err(503, 'unavailable', `The webhook "${name}" has no board. Nothing was created.`));
    /* 6. the rate: authenticated calls only (P16) */
    const wait = this.hit(m.id);
    if (wait > 0) {
      const answer = err(429, 'rate_limited', `More than ${RATE_LIMIT} calls in a minute. Retry after ${wait} s.`, { retry_after: wait });
      return this.refuse(m, 429, 'rate limited', { ...answer, headers: { 'Retry-After': String(wait) } });
    }
    /* 7 to 10: the body */
    const raw = await call.readBody(MAX_BODY_BYTES);
    if (raw === 'too_large') return this.refuse(m, 413, 'body too large', err(413, 'payload_too_large', 'The body is over 64 KB.'));
    if (!/^application\/json\b/i.test((call.contentType ?? '').trim())) return this.refuse(m, 415, 'not JSON', err(415, 'unsupported_media_type', 'Send the body as JSON (Content-Type: application/json).'));
    let body: unknown;
    try { body = JSON.parse(raw.toString('utf8')); } catch { body = undefined; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return this.refuse(m, 422, 'not JSON', err(422, 'invalid_payload', 'The body is not a JSON object.'));
    const v = validatePayload(body as Record<string, unknown>);
    if (!v.ok) return this.refuse(m, 422, v.reason, err(422, 'invalid_payload', v.message, { field: v.field, ...(v.allowed ? { allowed: v.allowed } : {}) }));
    /* 11 and 12 */
    try { return await this.create(m, boardId, v.payload, call.origin); } catch (e) {
      this.deps.logger.warn('Factory: a webhook could not create its ticket', { machineId: m.id, error: String(e) });
      return this.refuse(m, 500, 'internal error', err(500, 'internal', 'Fleex could not create the ticket. Nothing was created; retry later.'));
    }
  }

  /** Seconds to wait before the next call is let in, or 0 when it is (and it is counted). */
  private hit(machineId: string): number {
    const now = this.now(), list = (this.hits.get(machineId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (list.length >= RATE_LIMIT) { this.hits.set(machineId, list); return Math.max(1, Math.ceil((list[0]! + RATE_WINDOW_MS - now) / 1000)); }
    list.push(now); this.hits.set(machineId, list);
    return 0;
  }

  private async create(m: WebhookSpec, boardId: string, p: WebhookPayload, origin: string): Promise<WebhookAnswer> {
    const ext = p.externalId, nowIso = new Date(this.now()).toISOString();
    /* an external_id already known: its ticket, unless that one was deleted since (T4) */
    if (ext && !(await this.deps.store.claimWebhookTicket(m.id, ext, nowIso))) {
      const known = await this.settled(m.id, ext);
      /* the call that claimed it gave up meanwhile, or died long ago: claim it again */
      if (known === null) return this.create(m, boardId, p, origin);
      if (known === '') throw new Error(`another call with external_id ${ext} is still creating its ticket`);
      const number = await this.deps.ticketNumber(known);
      if (number !== null) {
        await this.record(m.id, 200, `external_id ${ext}`, { id: known, displayId: number });
        return { status: 200, body: { id: known, number, url: `${origin}/work/${known}`, duplicate: true } };
      }
      /* its ticket is gone: take the external_id over, unless another call just did */
      if (!(await this.deps.store.swapWebhookTicket(m.id, ext, known, '', nowIso))) return this.create(m, boardId, p, origin);
    }
    let ticket: { id: string; displayId: number };
    try {
      const description = p.url ? `${p.description ? `${p.description}\n\n` : ''}Source: ${p.url}` : p.description;
      ticket = await this.deps.createTicket({
        boardId, title: p.title, ...(description !== undefined ? { description } : {}),
        type: p.type ?? m.defaults?.type, priority: p.priority ?? m.defaults?.priority ?? 'none',
        tags: [...p.tags, 'source:webhook', `webhook:${m.identifier}`], actorName: `Webhook · ${m.name || 'Webhook'}`,
      });
    } catch (e) {
      /* nothing was created: the external_id is free again */
      if (ext) await this.deps.store.releaseWebhookTicket(m.id, ext).catch(() => undefined);
      throw e;
    }
    /* the ticket exists: whatever happens to what follows, the call succeeded (P7) */
    if (ext) {
      /* not remembered: a retry will not find this ticket and, once the claim is stale, will create another */
      await this.deps.store.swapWebhookTicket(m.id, ext, '', ticket.id)
        .catch((e) => this.deps.logger.warn('Factory: a webhook could not remember the external_id of its ticket', { machineId: m.id, ticketId: ticket.id, error: String(e) }));
    }
    let reason = p.title;
    try { await this.deps.transfer(ticket.id, m.id); } catch {
      await this.deps.transfer(ticket.id).catch((e) => this.deps.logger.warn('Factory: a webhook ticket could not be handed over', { ticketId: ticket.id, error: String(e) }));
      reason = 'created, sent to Inbound';
    }
    await this.record(m.id, 201, reason, ticket);
    return { status: 201, body: { id: ticket.id, number: ticket.displayId, url: `${origin}/work/${ticket.id}`, duplicate: false } };
  }

  /**
   * The ticket of an external_id, once the call that claimed it has created it: null when the claim is gone (that call
   * failed, or died and its claim was dropped as stale), '' when it is still in progress after a few seconds.
   */
  private async settled(machineId: string, ext: string): Promise<string | null> {
    const until = Date.now() + CLAIM_WAIT_MS, staleBefore = new Date(this.now() - CLAIM_STALE_MS).toISOString();
    for (let first = true; ; first = false) {
      const id = await this.deps.store.getWebhookTicket(machineId, ext);
      if (id === null || id !== '') return id;
      if (first && await this.deps.store.releaseStaleWebhookClaim(machineId, ext, staleBefore)) return null;
      if (Date.now() >= until) return '';
      await new Promise((r) => setTimeout(r, CLAIM_POLL_MS));
    }
  }

  private async refuse(m: WebhookSpec, status: number, reason: string, answer: WebhookAnswer): Promise<WebhookAnswer> {
    await this.record(m.id, status, reason);
    return answer;
  }

  // ---------- the log and the counters ----------

  private async log(machineId: string): Promise<WebhookCallRow[]> {
    const cached = this.logs.get(machineId);
    if (cached) return cached;
    const rows = await this.deps.store.listWebhookCalls(machineId, LOG_KEEP);
    this.logs.set(machineId, rows);
    return rows;
  }

  /** A line in the machine's log and one more in its counters. A failure to write is logged, never the caller's. */
  private record(machineId: string, status: number, reason: string, ticket?: { id: string; displayId: number }): Promise<void> {
    const prev = this.writing.get(machineId) ?? Promise.resolve();
    const next = prev.then(() => this.write(machineId, status, reason, ticket)).catch((e) => this.deps.logger.warn('Factory: could not log a webhook call', { machineId, error: String(e) }));
    this.writing.set(machineId, next);
    return next;
  }

  private async write(machineId: string, status: number, reason: string, ticket?: { id: string; displayId: number }): Promise<void> {
    const now = this.now(), at = new Date(now).toISOString(), minute = minuteOf(now), ok = status === 200 || status === 201;
    /* counters first: they are what the floor shows */
    if (!this.stats) this.stats = new Map();
    const hour = hourOf(now), byHour = this.stats.get(machineId) ?? new Map<string, { received: number; refused: number }>();
    const c = byHour.get(hour) ?? { received: 0, refused: 0 };
    if (ok) c.received++; else c.refused++;
    byHour.set(hour, c); this.stats.set(machineId, byHour);
    for (const h of byHour.keys()) if (h < hourOf(now - DAY_MS)) byHour.delete(h);
    await this.deps.store.saveWebhookStat({ machineId, hour, received: c.received, refused: c.refused });

    const rows = await this.log(machineId);
    /* refusals of the same code and reason within one minute are one line (T5, P11) */
    const same = ok ? undefined : rows.find((r) => r.minute === minute && r.status === status && r.reason === reason);
    let row: WebhookCallRow;
    if (same) { same.repeat += 1; same.at = at; row = same; rows.sort((a, b) => b.at.localeCompare(a.at)); }
    else { row = { id: randomUUID(), machineId, at, status, reason, ticketId: ticket?.id ?? null, ticketDisplayId: ticket?.displayId ?? null, repeat: 1, minute }; rows.unshift(row); }
    await this.deps.store.saveWebhookCall(row);
    /* the last 50 of the last 7 days */
    const drop = rows.filter((r, i) => i >= LOG_KEEP || Date.parse(r.at) < now - LOG_DAYS * DAY_MS);
    if (drop.length) {
      this.logs.set(machineId, rows.filter((r) => !drop.includes(r)));
      await this.deps.store.deleteWebhookCalls(drop.map((r) => r.id));
    }
  }
}

/** A refused management action (generate, revoke): its HTTP status and why. */
export class WebhookError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
