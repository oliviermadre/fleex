/**
 * The Factory's webhooks (#843): another tool creates a ticket in Fleex with one HTTP call, to an address and with a
 * key the owner of the floor gives it. The tool never sees Fleex, only the answers: each refusal must say what is
 * wrong. And the address is public: nothing but the key may let a call in, whatever the auth mode of the instance.
 *
 * Through the real routes, the real auth middleware and the real engine; the stores are in memory.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { EventBus } from '../../src/application/event-bus.js';
import { CreateTicketUseCase } from '../../src/application/use-cases/create-ticket.js';
import { createFactoryModule, type FactoryModule } from '../../src/factory/factory.module.js';
import { factoryRoutes } from '../../src/factory/factory.routes.js';
import { createAuthMiddleware } from '../../src/infrastructure/http/auth-middleware.js';
import { ApiTokenEntity } from '../../src/domain/entities/api-token.entity.js';
import { TicketEntity } from '../../src/domain/entities/ticket.entity.js';
import { normaliseLayout, FactoryError } from '../../src/factory/engine.js';
import { hashKey, validatePayload } from '../../src/factory/webhooks.js';
import type { FactoryStorePort } from '../../src/factory/factory-store.port.js';
import type { WebhookCallRow, WebhookKeyRow, WebhookStatRow, WebhookStorePort } from '../../src/factory/webhook-store.port.js';
import type { FactoryFloorRow, FactoryLayout, FactoryTicketRow, MachineSpec } from '../../src/factory/types.js';

function floorStore(): FactoryStorePort {
  const floors = new Map<string, FactoryFloorRow>(), tickets = new Map<string, FactoryTicketRow>();
  return {
    getFloor: async (id) => structuredClone(floors.get(id) ?? null),
    saveFloor: async (f) => { floors.set(f.id, structuredClone(f)); },
    listFloors: async () => [...floors.values()],
    listTickets: async () => [...tickets.values()],
    saveTicket: async (t) => { tickets.set(t.ticketId, structuredClone(t)); },
    removeTicket: async (id) => { tickets.delete(id); },
    listManagedTicketIds: async () => [...tickets.keys()],
    listItems: async () => [], getItemByKey: async () => null, saveItem: async () => {}, countDropped: async () => ({}), listIntakePulls: async () => [], listExitItems: async () => [],
    saveItemBody: async () => {}, getItemBody: async () => null, saveIntakePull: async () => {}, saveItemRun: async () => {}, listItemRuns: async () => [],
    saveRun: async () => {}, listRunsByTicket: async () => [], listRecentRuns: async () => [], listRunsSince: async () => [], countRunsSince: async () => 0,
    interruptRunningRuns: async () => [],
  } as FactoryStorePort;
}

/** The webhooks' tables, in memory, with what a database would decide: one key per machine, one ticket per external_id. */
class MemoryWebhookStore implements WebhookStorePort {
  keys = new Map<string, WebhookKeyRow>();
  calls = new Map<string, WebhookCallRow>();
  stats = new Map<string, WebhookStatRow>();
  tickets = new Map<string, string>();
  claimedAt = new Map<string, string>();
  async getWebhookKey(id: string) { return structuredClone(this.keys.get(id) ?? null); }
  async listWebhookKeys(floorId: string) { return [...this.keys.values()].filter((k) => k.floorId === floorId); }
  async saveWebhookKey(r: WebhookKeyRow) { this.keys.set(r.machineId, { ...r }); }
  async deleteWebhookKey(id: string) { this.keys.delete(id); }
  async touchWebhookKey(id: string, at: string) { const k = this.keys.get(id); if (k) k.lastUsedAt = at; }
  async listWebhookCalls(id: string, limit: number) { return [...this.calls.values()].filter((c) => c.machineId === id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map((c) => ({ ...c })); }
  async saveWebhookCall(r: WebhookCallRow) { this.calls.set(r.id, { ...r }); }
  async deleteWebhookCalls(ids: string[]) { for (const id of ids) this.calls.delete(id); }
  async listWebhookStats(since: string) { return [...this.stats.values()].filter((s) => s.hour >= since); }
  async saveWebhookStat(r: WebhookStatRow) { this.stats.set(`${r.machineId}|${r.hour}`, { ...r }); }
  async getWebhookTicket(id: string, ext: string) { return this.tickets.get(`${id}|${ext}`) ?? null; }
  async claimWebhookTicket(id: string, ext: string, at: string) { const k = `${id}|${ext}`; if (this.tickets.has(k)) return false; this.tickets.set(k, ''); this.claimedAt.set(k, at); return true; }
  async swapWebhookTicket(id: string, ext: string, from: string, to: string, at?: string) { const k = `${id}|${ext}`; if (this.tickets.get(k) !== from) return false; this.tickets.set(k, to); if (at) this.claimedAt.set(k, at); return true; }
  async releaseStaleWebhookClaim(id: string, ext: string, before: string) { const k = `${id}|${ext}`; if (this.tickets.get(k) !== '' || !(this.claimedAt.get(k)! < before)) return false; this.tickets.delete(k); return true; }
  async releaseWebhookTicket(id: string, ext: string) { this.tickets.delete(`${id}|${ext}`); }
}

/** Tickets and boards, as `CreateTicketUseCase` and the Factory read them. */
function ticketStore() {
  const tickets = new Map<string, TicketEntity>(), boards = new Set(['b1', 'b2']), activities: { ticketId: string; actorType?: string; actorName?: string | null; source?: string }[] = [];
  let next = 850;
  return {
    tickets, boards, activities,
    getBoardById: async (id: string) => (boards.has(id) ? { id } : null),
    getTicketsByStatus: async () => [],
    createTicket: async (t: TicketEntity) => { t.displayId = ++next; tickets.set(t.id, t); },
    saveActivity: async (a: { ticketId: string; actorType?: string; actorName?: string | null; source?: string }) => { activities.push(a); },
    getTicketById: async (id: string) => tickets.get(id) ?? null,
  };
}

const HOOK: MachineSpec = { id: 'w1', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Projet A', identifier: 'ticket-projet-a', defaults: { boardId: 'b1', type: 'fix', priority: 'medium' } };
/* an arm on the east side of the webhook, dropping into a zone */
const LAYOUT: FactoryLayout = { w: 8, h: 3, machines: [HOOK, { id: 'a1', kind: 'arm', x: 3, y: 1, w: 1, h: 1, dir: 0 }, { id: 'z1', kind: 'zone', x: 4, y: 0, w: 3, h: 3, release: 'manual' }] };
const URL = '/hooks/factory/ticket-projet-a';

let app: FastifyInstance, factory: FactoryModule, hooks: MemoryWebhookStore, store: ReturnType<typeof ticketStore>, enabled: boolean, key: string;
const savedEnv = { ...process.env };

/** An app as `main.ts` builds it: the auth middleware on every route, then the Factory's. `mode` is the auth mode. */
async function build(mode: 1 | 2 | 3): Promise<void> {
  if (mode === 3) { process.env['GITHUB_CLIENT_ID'] = 'x'; process.env['GITHUB_CLIENT_SECRET'] = 'y'; }
  else { delete process.env['GITHUB_CLIENT_ID']; delete process.env['GITHUB_CLIENT_SECRET']; delete process.env['GOOGLE_CLIENT_ID']; delete process.env['GOOGLE_CLIENT_SECRET']; }
  const pat = ApiTokenEntity.hashToken('fleex_pat_valid');
  const container = {
    sessionManager: mode === 1 ? null : { getSession: async () => ({ userId: 'u1' }), validateSession: async () => ({ userId: 'u1' }) },
    agentTokenStore: { getByHash: async (h: string) => (h === pat ? { markUsed: () => {} } : null), save: async () => {} },
  };
  app = Fastify();
  app.addHook('preHandler', createAuthMiddleware(container as never));
  await app.register(factoryRoutes(factory));
  await app.ready();
}

beforeEach(async () => {
  enabled = true; hooks = new MemoryWebhookStore(); store = ticketStore();
  const bus = new EventBus();
  factory = createFactoryModule({
    store: floorStore(), webhookStore: hooks, createTicket: new CreateTicketUseCase(store as never, bus), eventBus: bus,
    config: { get: () => ({ factoryEnabled: enabled }) } as never,
    ticketStore: store as never,
    skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
    applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
    logger: { warn: () => {}, info: () => {} },
  })!;
  await factory.ensureReady();
  await factory.engine.setLayout(structuredClone(LAYOUT));
  key = (await factory.webhooks!.generateKey('w1')).key;
  await build(2);
});
afterEach(async () => { await app.close(); process.env = { ...savedEnv }; });

const call = (body: unknown, opts: { key?: string | null; url?: string; type?: string; raw?: string } = {}) => app.inject({
  method: 'POST', url: opts.url ?? URL,
  headers: { ...(opts.key === null ? {} : { authorization: `Bearer ${opts.key ?? key}` }), 'content-type': opts.type ?? 'application/json' },
  payload: opts.raw ?? JSON.stringify(body),
});
const log = async () => (await factory.webhooks!.calls('w1')).calls;
const onFloor = (id: string) => factory.engine.snapshot().tickets.find((t) => t.ticketId === id);

describe('a call creates a ticket, born on the webhook', () => {
  it('answers 201 with the ticket, on the machine\'s board, in backlog, tagged with where it came from, and on the dock (CA1, CA26)', async () => {
    const r = await call({ title: '  Payment page blank on Safari 17  ', description: 'Seen by 14 users', tags: ['front', 'payment'], url: 'https://sentry.io/issues/4492' });
    expect(r.statusCode).toBe(201);
    const body = r.json();
    expect(body).toEqual({ id: expect.any(String), number: 851, url: `http://localhost:80/work/${body.id}`, duplicate: false });
    const t = store.tickets.get(body.id)!.toDTO();
    expect(t).toMatchObject({ boardId: 'b1', status: 'backlog', title: 'Payment page blank on Safari 17', type: 'fix', priority: 'medium', description: 'Seen by 14 users\n\nSource: https://sentry.io/issues/4492' });
    expect(t.tags).toEqual(['front', 'payment', 'source:webhook', 'webhook:ticket-projet-a']);
    /* no person is its author: its creation is told as the webhook's (T1) */
    expect(store.activities).toEqual([expect.objectContaining({ ticketId: body.id, actorType: 'agent', actorName: 'Webhook · Projet A', source: 'api' })]);
    expect(onFloor(body.id)).toMatchObject({ machineId: 'w1', phase: 'zone', released: true });
    expect(await log()).toEqual([expect.objectContaining({ status: 201, reason: 'Payment page blank on Safari 17', ticketDisplayId: 851 })]);
    expect(factory.state().webhooks?.['w1']).toEqual({ hasKey: true, received24h: 1, refused24h: 0 });
  });

  it('builds the ticket\'s link on where the caller reached Fleex, behind a proxy too', async () => {
    const r = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'fleex.acme-tools.io' }, payload: '{"title":"x"}' });
    expect(r.json().url).toBe(`https://fleex.acme-tools.io/work/${r.json().id}`);
  });

  it('takes the machine\'s type and priority unless the caller sends valid ones (CA2), and ignores unknown fields (CA5)', async () => {
    const own = (await call({ title: 'a', type: 'build', priority: 'urgent', foo: 1 })).json();
    expect(store.tickets.get(own.id)!.toDTO()).toMatchObject({ type: 'build', priority: 'urgent' });
  });

  it('lets an arm take the ticket out, and lets nothing else put one in (CA27)', async () => {
    const { id } = (await call({ title: 'a' })).json();
    for (let i = 0; i < 20; i++) factory.engine.tick(0.5);
    expect(onFloor(id)?.machineId).toBe('z1');
    await expect(factory.engine.move(id, { machineId: 'w1' })).rejects.toThrow('A webhook only holds the tickets created by its calls');
  });

  it('still creates the ticket under the emergency stop: it waits on the dock (CA18)', async () => {
    await factory.engine.setHalted(true);
    const r = await call({ title: 'a' });
    expect(r.statusCode).toBe(201);
    factory.engine.tick(5);
    expect(onFloor(r.json().id)?.machineId).toBe('w1');
  });

  it('drops the reserved tags a caller sends: only Fleex says where a ticket came from (CA6)', async () => {
    const { id } = (await call({ title: 'a', tags: ['source:email', 'doc', 'webhook:other', 'doc'] })).json();
    expect(store.tickets.get(id)!.toDTO().tags).toEqual(['doc', 'source:webhook', 'webhook:ticket-projet-a']);
  });
});

describe('the key is the only way in, in every auth mode', () => {
  for (const mode of [1, 2, 3] as const) {
    it(`refuses a call without the key, with a wrong one, or with it in the URL (mode ${mode}, CA10)`, async () => {
      await app.close(); await build(mode);
      for (const r of [await call({ title: 'a' }, { key: null }), await call({ title: 'a' }, { key: 'fx_wh_wrong' }), await call({ title: 'a' }, { key: null, url: `${URL}?key=${key}` })]) {
        expect(r.statusCode).toBe(401);
        expect(r.json()).toEqual({ error: 'unauthorized', message: 'Invalid key. Send it as "Authorization: Bearer <key>". If it was regenerated, ask for the new one.' });
      }
      expect((await call({ title: 'a' })).statusCode).toBe(201);
      expect(store.tickets.size).toBe(1);
    });
  }

  it('lets neither a Fleex session nor a Fleex token stand for the key (CA11)', async () => {
    await app.close(); await build(3);
    const cookie = await app.inject({ method: 'POST', url: URL, headers: { cookie: 'fleex_session=s1', 'content-type': 'application/json' }, payload: '{"title":"a"}' });
    expect(cookie.statusCode).toBe(401);
    expect((await call({ title: 'a' }, { key: 'fleex_pat_valid' })).statusCode).toBe(401);
    expect(store.tickets.size).toBe(0);
  });

  it('keeps the key itself out of every answer but the one that made it, and keeps only its hash (CA21)', async () => {
    expect(key).toMatch(/^fx_wh_[0-9a-f]{32}$/);
    expect([...hooks.keys.values()]).toEqual([expect.objectContaining({ keyHash: hashKey(key), keyPrefix: key.slice(0, 10) })]);
    const everything = JSON.stringify([factory.state(), await factory.webhooks!.calls('w1'), (await app.inject({ method: 'GET', url: '/api/factory/layout' })).json()]);
    expect(everything).not.toContain(key);
    expect(everything).toContain(key.slice(0, 10));
  });

  it('stops the old key at once on regenerate (CA12), and every call on revoke (CA13)', async () => {
    const fresh = (await app.inject({ method: 'POST', url: '/api/factory/webhooks/w1/key' })).json();
    expect(fresh.key).not.toBe(key);
    expect((await call({ title: 'a' })).statusCode).toBe(401);
    expect((await call({ title: 'a' }, { key: fresh.key })).statusCode).toBe(201);
    await app.inject({ method: 'DELETE', url: '/api/factory/webhooks/w1/key' });
    const r = await call({ title: 'a' }, { key: fresh.key });
    expect(r.statusCode).toBe(401);
    expect(r.json().message).toBe('This webhook has no key. Ask its owner to generate one.');
    expect(factory.state().webhooks?.['w1']?.hasKey).toBe(false);
    expect((await log())[0]).toMatchObject({ status: 401, reason: 'no key on this webhook' });
  });

  it('refuses to make a key for a webhook with no board: a call would have nowhere to write (CA23)', async () => {
    await factory.engine.setLayout({ ...LAYOUT, machines: [{ ...HOOK, defaults: undefined } as MachineSpec] });
    const r = await app.inject({ method: 'POST', url: '/api/factory/webhooks/w1/key' });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toBe('Choose a board before generating a key.');
  });
});

describe('what the caller is told when nothing is created', () => {
  it('answers 404 for an identifier no webhook has, and logs it nowhere (CA14)', async () => {
    const r = await call({ title: 'a' }, { url: '/hooks/factory/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ error: 'not_found', message: 'No webhook "nope" on this Fleex. Check the identifier in the URL.' });
    expect(hooks.calls.size).toBe(0);
  });

  it('follows a new identifier at once, and forgets the old one (CA15)', async () => {
    await factory.engine.setLayout({ ...LAYOUT, machines: LAYOUT.machines.map((m) => (m.id === 'w1' ? { ...m, identifier: 'projet-a-bugs' } : m)) });
    expect((await call({ title: 'a' })).statusCode).toBe(404);
    const r = await call({ title: 'a' }, { url: '/hooks/factory/projet-a-bugs' });
    expect(r.statusCode).toBe(201);
    expect(store.tickets.get(r.json().id)!.toDTO().tags).toContain('webhook:projet-a-bugs');
  });

  it('answers 422 with the field and the values it takes, and logs why (CA3, CA4)', async () => {
    const bad = await call({ title: 'Export CSV broken', type: 'bugg' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toEqual({ error: 'invalid_payload', message: 'type "bugg" is not valid.', field: 'type', allowed: ['build', 'fix', 'review', 'ops', 'lead', 'think'] });
    for (const body of [{ description: 'x' }, { title: '   ' }]) expect((await call(body)).json()).toMatchObject({ field: 'title', message: 'title is required.' });
    expect(store.tickets.size).toBe(0);
    expect((await log()).map((c) => c.reason)).toEqual(['title missing', 'unknown type "bugg"']);
  });

  it('says 413 for a body over 64 KB, 415 for one that is not JSON, 422 for JSON that is not an object (CA20)', async () => {
    expect((await call(null, { raw: JSON.stringify({ title: 'x'.repeat(66 * 1024) }) })).statusCode).toBe(413);
    expect((await call(null, { raw: 'title=a', type: 'text/plain' })).statusCode).toBe(415);
    expect((await call(null, { raw: '[1,2]' })).json()).toEqual({ error: 'invalid_payload', message: 'The body is not a JSON object.' });
    expect((await call(null, { raw: '{oops' })).statusCode).toBe(422);
  });

  it('answers 503 when paused or when the Factory is off, and creates nothing (CA17)', async () => {
    await factory.engine.setPower('w1', false);
    const paused = await call({ title: 'a' });
    expect(paused.statusCode).toBe(503);
    expect(paused.json().message).toBe('The webhook "Projet A" is paused. Nothing was created; retry later.');
    await factory.engine.setPower('w1', true);
    enabled = false;
    const off = await call({ title: 'a' });
    expect(off.json()).toEqual({ error: 'unavailable', message: 'The Factory is off. Nothing was created; retry later.' });
    expect(store.tickets.size).toBe(0);
    expect((await log()).map((c) => c.reason)).toEqual(['factory off', 'paused']);
  });

  it('answers 503 once its board is gone, rather than write anywhere else (P15)', async () => {
    store.boards.delete('b1');
    expect((await call({ title: 'a' })).json().message).toBe('The webhook "Projet A" has no board. Nothing was created.');
  });

  it('refuses the 61st call of a minute with when to retry, on one line of the log (CA19)', async () => {
    for (let i = 0; i < 60; i++) expect((await call({ title: `t${i}` })).statusCode).toBe(201);
    const r = await call({ title: 'late' });
    expect(r.statusCode).toBe(429);
    expect(r.headers['retry-after']).toMatch(/^\d+$/);
    expect(r.json()).toMatchObject({ error: 'rate_limited', retry_after: Number(r.headers['retry-after']) });
    await call({ title: 'later' });
    const limited = (await log()).filter((c) => c.status === 429);
    expect(limited).toEqual([expect.objectContaining({ reason: 'rate limited', repeat: 2 })]);
  });

  it('does not count calls without the key against the caller\'s quota (P16)', async () => {
    for (let i = 0; i < 70; i++) await call({ title: 'a' }, { key: 'fx_wh_wrong' });
    expect((await call({ title: 'a' })).statusCode).toBe(201);
    /* 70 refusals of one minute are one line */
    expect((await log()).filter((c) => c.status === 401)).toEqual([expect.objectContaining({ repeat: 70 })]);
    expect(factory.state().webhooks?.['w1']).toEqual({ hasKey: true, received24h: 1, refused24h: 70 });
  });

  it('keeps the last 50 lines of the log, without any body (CA24)', async () => {
    for (let i = 0; i < 55; i++) await call({ title: `t${i}`, description: 'a secret body' });
    const calls = await log();
    expect(calls).toHaveLength(50);
    expect(hooks.calls.size).toBe(50);
    expect(JSON.stringify([...hooks.calls.values()])).not.toContain('a secret body');
  });
});

describe('a retried call creates no second ticket', () => {
  it('answers 200 with the first ticket for an external_id already seen (CA7)', async () => {
    const first = (await call({ title: 'Checkout 500 on /api/cart', external_id: 'sentry-4471' })).json();
    const again = await call({ title: 'Checkout 500 on /api/cart', external_id: 'sentry-4471' });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ ...first, duplicate: true });
    expect(store.tickets.size).toBe(1);
    expect((await log())[0]).toMatchObject({ status: 200, reason: 'external_id sentry-4471', ticketDisplayId: first.number });
  });

  it('creates a new one once the first was deleted (CA8)', async () => {
    const first = (await call({ title: 'a', external_id: 'x' })).json();
    store.tickets.delete(first.id);
    const again = await call({ title: 'a', external_id: 'x' });
    expect(again.statusCode).toBe(201);
    expect(again.json().id).not.toBe(first.id);
  });

  it('makes one ticket of two calls sent at once (CA9)', async () => {
    const [a, b] = await Promise.all([call({ title: 'a', external_id: 'same' }), call({ title: 'a', external_id: 'same' })]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(store.tickets.size).toBe(1);
  });

  it('takes over an external_id whose creation died with the server, instead of refusing it for ever', async () => {
    /* the server stopped between the claim and the ticket: the claim is empty, and a minute old */
    hooks.tickets.set('w1|sentry-9', ''); hooks.claimedAt.set('w1|sentry-9', new Date(Date.now() - 60_000).toISOString());
    const r = await call({ title: 'retried after the crash', external_id: 'sentry-9' });
    expect(r.statusCode).toBe(201);
    expect(store.tickets.size).toBe(1);
    /* and it is remembered again: the next retry is a duplicate */
    expect((await call({ title: 'retried after the crash', external_id: 'sentry-9' })).json()).toMatchObject({ id: r.json().id, duplicate: true });
  });

  it('answers 201 when the ticket exists, even if its external_id could not be remembered (P7)', async () => {
    const swap = hooks.swapWebhookTicket.bind(hooks);
    hooks.swapWebhookTicket = async () => { throw new Error('database is locked'); };
    const r = await call({ title: 'created all the same', external_id: 'sentry-10' });
    hooks.swapWebhookTicket = swap;
    /* saying "Nothing was created" here would make the caller create it twice */
    expect(r.statusCode).toBe(201);
    expect(store.tickets.get(r.json().id)!.toDTO().title).toBe('created all the same');
    expect((await log())[0]).toMatchObject({ status: 201, ticketDisplayId: r.json().number });
  });
});

describe('the layout keeps identifiers apart', () => {
  it('refuses two webhooks with one identifier (CA16) and one that is not a slug', () => {
    expect(() => normaliseLayout({ w: 0, h: 0, machines: [HOOK, { ...HOOK, id: 'w2', x: 10 } as MachineSpec] })).toThrow(new FactoryError('Another webhook on this floor already uses "ticket-projet-a".'));
    expect(() => normaliseLayout({ w: 0, h: 0, machines: [{ ...HOOK, identifier: 'Projet A' } as MachineSpec] })).toThrow(FactoryError);
  });

  it('gives one made without an identifier (the CLI) its name\'s, suffixed when taken', () => {
    const out = normaliseLayout({ w: 0, h: 0, machines: [HOOK, { ...HOOK, id: 'w2', x: 10, name: 'Ticket Projet À', identifier: '' } as MachineSpec] });
    expect(out.machines.map((m) => (m as { identifier?: string }).identifier)).toEqual(['ticket-projet-a', 'ticket-projet-a-2']);
  });
});

describe('validatePayload', () => {
  it('checks the fields in the order of the contract, one error at a time', () => {
    expect(validatePayload({ type: 'x', priority: 'y' })).toMatchObject({ ok: false, field: 'title' });
    expect(validatePayload({ title: 'a', priority: 'Fix', type: 'Fix' })).toMatchObject({ ok: false, field: 'type' });
    expect(validatePayload({ title: 'a', tags: 'doc' })).toMatchObject({ ok: false, message: 'tags must be a list of text.' });
    expect(validatePayload({ title: 'a', url: 'javascript:alert(1)' })).toMatchObject({ ok: false, field: 'url' });
    expect(validatePayload({ title: 'a', external_id: '' })).toMatchObject({ ok: false, field: 'external_id' });
    expect(validatePayload({ title: 'a', type: null, tags: null })).toEqual({ ok: true, payload: { title: 'a', tags: [] } });
  });
});
