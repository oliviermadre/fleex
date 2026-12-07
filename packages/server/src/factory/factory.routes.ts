import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Readable } from 'node:stream';
import { WebhookError } from './webhooks.js';
import { GithubIntakeError } from './github-intake.js';
import { GithubError } from './github-project.port.js';
import { ForbiddenError } from '../domain/errors.js';
import type { FactoryFloor, FactoryModule } from './factory.module.js';
import { FactoryError } from './engine.js';
import { CHIEF_FEATURES, type ChiefFeature, type ChiefFeatures, type FactoryLayout, type FactorySettings, type ItemInput, type SchedulerSchedule } from './types.js';
import { previewRuns, scheduleError } from './scheduler.js';
import { machine, machines, needs, overview, overviewOf, token, tokens, withMachinePatched, withMachines, withoutMachine } from './operate.js';

type Target = { machineId?: string; x?: number; y?: number };

/**
 * Everything the Factory page needs, under `/api/factory`. Every route but
 * `/status` answers 403 while the feature flag is off, and none exists at all
 * on a storage driver the Factory does not support.
 */
export function factoryRoutes(factory: FactoryModule | null) {
  return async function (app: FastifyInstance): Promise<void> {
    app.get('/api/factory/status', () => ({ supported: !!factory, enabled: !!factory && factory.enabled() }));
    if (!factory) return;

    const on = async (): Promise<FactoryModule> => {
      if (!factory.enabled()) throw new ForbiddenError('The Factory is switched off in this workspace (Settings › General, or `fleex factory enable`)');
      await factory.ensureReady();
      return factory;
    };
    /** The floor a request names (`?floor=<id>`), or null: an unknown one is refused by whoever asks for it. */
    const named = (request: FastifyRequest): string | null => {
      const q = (request.query as { floor?: unknown } | null)?.floor;
      return typeof q === 'string' && q && q !== 'all' ? q : null;
    };
    /* a floor that does not exist is said so once, here, whatever the route: 404, not a refusal of what was asked */
    app.addHook('preHandler', async (request, reply) => {
      const id = named(request);
      if (!id || !factory.enabled() || !request.url.startsWith('/api/factory')) return;
      await factory.ensureReady();
      if (!factory.hasFloor(id)) return reply.code(404).send({ error: 'NOT_FOUND', message: `No floor "${id}" in this factory` });
    });
    /**
     * The floor a request is about. What it acts on says it first: the floor that holds its ticket or its item, the
     * floor its machine stands on (a need of another floor is answered from any page). Then the floor it names
     * (`?floor=<id>`), then the home floor: an address written before the factory had several floors means that one.
     */
    const ready = async (request: FastifyRequest): Promise<FactoryFloor> => {
      const f = await on(), p = (request.params ?? {}) as { ticketId?: string; machineId?: string; itemId?: string };
      const held = p.ticketId ? f.holderOf(p.ticketId) : p.itemId ? f.holderOf(p.itemId) : p.machineId ? f.floorOfMachine(p.machineId) : null;
      if (held) return held;
      const id = named(request);
      if (id) return f.floor(id);
      /* a ticket handed over onto a machine: the floor of that machine */
      const target = (request.body as { machineId?: unknown } | null)?.machineId;
      if (p.ticketId && typeof target === 'string') { const there = f.floorOfMachine(target); if (there) return there; }
      if (p.itemId) { const there = await f.floorOfItem(p.itemId); if (there) return there; }
      return f.floor();
    };
    /** The floors a list is about: the one named, or all of them from the ground up. */
    const listed = async (request: FastifyRequest): Promise<FactoryFloor[]> => {
      const f = await on(), id = named(request);
      return id ? [f.floor(id)] : f.listFloors().map((s) => f.floor(s.id));
    };
    /** What the page that asked is looking at: the floor it names, else the one the request was about. */
    const shown = (request: FastifyRequest, f: FactoryFloor) => { const id = named(request); return (id ? factory.floor(id) : f).state(); };
    /** A refused action (unknown machine, full station…) is the caller's to fix: 400, with the reason. */
    const guard = async (request: FastifyRequest, reply: FastifyReply, fn: (f: FactoryFloor) => Promise<void>) => {
      try {
        const f = await ready(request);
        await fn(f);
        return shown(request, f);
      } catch (err) {
        if (err instanceof FactoryError) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: err.message });
        throw err;
      }
    };
    /** Each line of a list says which floor it is of, by name: what a caller that sees them all needs to tell them apart. */
    const of = <T extends object>(f: FactoryFloor, rows: T[]): (T & { floorId: string; floor: string })[] => {
      const { id, name } = f.engine.identity();
      return rows.map((r) => ({ ...r, floorId: id, floor: name }));
    };

    const refused = (reply: FastifyReply, err: unknown) => {
      if (err instanceof FactoryError) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: err.message });
      throw err;
    };

    app.get('/api/factory/state', async (request, reply) => { try { return (await ready(request)).state(); } catch (err) { return refused(reply, err); } });
    /** Ids only, for the "managed by the Factory" banner on a ticket; empty rather than 403 when off. */
    app.get('/api/factory/managed', async () => {
      if (!factory.enabled()) return { ticketIds: [] };
      await factory.ensureReady();
      return { ticketIds: [...(factory.managedTicketIds() ?? [])] };
    });

    /*
     * The floors. A factory has one (the home floor, `default`) or several; every route here takes `?floor=<id>` to
     * say which it is about. The lists (`/overview`, `/needs`, `/tickets`, `/machines`, `/runs`) cover them all when
     * none is named; `/state`, `/layout` and what adds to a floor mean the home floor then.
     */
    /** Every floor from the ground up: name, colour, position, and what stands on each in a few numbers. */
    app.get('/api/factory/floors', async () => ({ floors: (await on()).listFloors() }));
    /** Every floor as the page draws it (each one's `/state`): what the rail, the stack and the list of needs read. */
    app.get('/api/factory/floors/state', async () => { const f = await on(); return { floors: f.listFloors(), states: f.states() }; });
    /** A new floor on top of the others (`name`, `color` as #rrggbb: both optional). */
    app.post<{ Body: { name?: unknown; color?: unknown } }>('/api/factory/floors', async (request, reply) => {
      const f = await on();
      try { const floor = await f.createFloor(request.body ?? {}); return { floor, floors: f.listFloors() }; } catch (err) { return refused(reply, err); }
    });
    /** Rename a floor, repaint it, or move it among the others (`position`: 1 is the ground floor). */
    app.patch<{ Params: { floorId: string }; Body: { name?: unknown; color?: unknown; position?: unknown } }>('/api/factory/floors/:floorId', async (request, reply) => {
      const f = await on();
      try { const floor = await f.updateFloor(request.params.floorId, request.body ?? {}); return { floor, floors: f.listFloors() }; } catch (err) { return refused(reply, err); }
    });
    /** Remove a floor: what stood on it goes to the home floor's Inbound. Refused for the home floor, and while a run is in flight there. */
    app.delete<{ Params: { floorId: string } }>('/api/factory/floors/:floorId', async (request, reply) => {
      const f = await on();
      try { return { ...(await f.removeFloor(request.params.floorId)), floors: f.listFloors() }; } catch (err) { return refused(reply, err); }
    });
    /** Send a ticket or an item to another floor's Inbound, by hand (a teleporter does it on its own). */
    app.post<{ Params: { ticketId: string }; Body: { floorId?: unknown } }>('/api/factory/tickets/:ticketId/send', async (request, reply) => {
      const f = await on();
      try { await f.sendToFloor(request.params.ticketId, String(request.body?.floorId ?? '')); return shown(request, f.holderOf(request.params.ticketId) ?? f.floor()); } catch (err) { return refused(reply, err); }
    });

    /*
     * The floor for whoever operates it without the page (the CLI, the MCP, another program): the same snapshot, read
     * as answers of a few lines with no layout in them (`operate.ts`). `/state` stays what the page draws from.
     */
    /** The floor at a glance: stopped or not, how full against its limits, how many wait for someone, what is idle. */
    app.get('/api/factory/overview', async (request, reply) => {
      try {
        const floors = await listed(request);
        return floors.length === 1 ? overview(floors[0]!.engine.snapshot()) : overviewOf(floors.map((f) => f.engine.snapshot()));
      } catch (err) { return refused(reply, err); }
    });
    /** What waits for someone and for what (a decision, an answer, a failed run…), the longest wait first. */
    app.get('/api/factory/needs', async (request, reply) => {
      try { return (await listed(request)).flatMap((f) => of(f, needs(f.engine.snapshot()))).sort((a, b) => b.waitMs - a.waitMs); } catch (err) { return refused(reply, err); }
    });
    /** Every ticket and item on the floor, with where it stands in words; `kind` (ticket, item) and `machineId` narrow it. */
    app.get<{ Querystring: { kind?: string; machineId?: string } }>('/api/factory/tickets', async (request, reply) => {
      const { kind, machineId } = request.query;
      try { return (await listed(request)).flatMap((f) => of(f, tokens(f.engine.snapshot()))).filter((t) => (!kind || t.kind === kind) && (!machineId || t.machineId === machineId)); } catch (err) { return refused(reply, err); }
    });
    /** One ticket or item of the floor: where it stands, what it waits for, what can be done with it. */
    app.get<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId', async (request, reply) => {
      const f = await ready(request), found = token(f.engine.snapshot(), request.params.ticketId);
      return (found && of(f, [found])[0]) ?? reply.code(404).send({ error: 'NOT_FOUND', message: 'This ticket is not on the factory floor' });
    });
    /** The layout alone, as `PUT /api/factory/layout` takes it back: what an export is made of. */
    app.get('/api/factory/layout', async (request, reply) => { try { return { layout: (await ready(request)).engine.snapshot().floor.layout }; } catch (err) { return refused(reply, err); } });
    /** The machines of the floor without their settings, each with how much stands on it; `kind` narrows it. */
    app.get<{ Querystring: { kind?: string } }>('/api/factory/machines', async (request, reply) => {
      const { kind } = request.query;
      try { return (await listed(request)).flatMap((f) => of(f, machines(f.engine.snapshot()))).filter((m) => !kind || m.kind === kind); } catch (err) { return refused(reply, err); }
    });
    /** One machine: its settings as the layout holds them (`spec`) and what stands on it. */
    app.get<{ Params: { machineId: string } }>('/api/factory/machines/:machineId', async (request, reply) => {
      const f = await ready(request), found = machine(f.engine.snapshot(), request.params.machineId);
      return (found && of(f, [found])[0]) ?? reply.code(404).send({ error: 'NOT_FOUND', message: 'No such machine on the floor' });
    });
    /*
     * One machine at a time, where the page saves the whole layout: read and written in one go on the server, so a
     * change made here cannot undo one the page made meanwhile. Each is checked as a whole layout is (`normaliseLayout`).
     */
    /** Add a machine (its spec), or several (`{ machines: [...] }`): a line of belts is one request. Ids are given when missing. */
    app.post<{ Body: unknown }>('/api/factory/machines', async (request, reply) => {
      const body = request.body as { machines?: unknown } | null;
      try {
        const f = await ready(request);
        const { layout, ids } = withMachines(f.engine.snapshot().floor.layout, Array.isArray(body?.machines) ? body.machines : body);
        await f.engine.setLayout(layout);
        const after = f.engine.snapshot();
        return { machines: of(f, ids.map((id) => machine(after, id)).filter((m) => m !== null)) };
      } catch (err) { return refused(reply, err); }
    });
    /** Change a machine's settings: what the body names replaces what it had, a null takes a setting off. */
    app.patch<{ Params: { machineId: string }; Body: unknown }>('/api/factory/machines/:machineId', async (request, reply) => {
      const f = await ready(request);
      try {
        await f.engine.setLayout(withMachinePatched(f.engine.snapshot().floor.layout, request.params.machineId, request.body));
        const after = machine(f.engine.snapshot(), request.params.machineId);
        return after && of(f, [after])[0];
      } catch (err) { return refused(reply, err); }
    });
    /** Remove a machine. What stood on it is left on the floor where it stood. */
    app.delete<{ Params: { machineId: string } }>('/api/factory/machines/:machineId', async (request, reply) => {
      const f = await ready(request);
      try {
        await f.engine.setLayout(withoutMachine(f.engine.snapshot().floor.layout, request.params.machineId));
        return { removed: request.params.machineId };
      } catch (err) { return refused(reply, err); }
    });

    app.post('/api/factory/notice/ack', async (request) => { const f = await ready(request); f.engine.ackNotice(); return f.state(); });
    app.put<{ Body: { layout: FactoryLayout } }>('/api/factory/layout', (request, reply) => guard(request, reply, (f) => f.engine.setLayout(request.body?.layout)));
    app.post<{ Body: { on?: boolean } }>('/api/factory/halt', (request, reply) => guard(request, reply, () => factory.setHalted(request.body?.on !== false)));
    app.put<{ Body: Partial<FactorySettings> }>('/api/factory/settings', (request, reply) => guard(request, reply, () => factory.setSettings(named(request), request.body ?? {})));

    app.post<{ Params: { ticketId: string }; Body: Target }>('/api/factory/tickets/:ticketId/transfer', (request, reply) => guard(request, reply, (f) => f.engine.transfer(request.params.ticketId, request.body ?? {})));
    app.post<{ Params: { ticketId: string }; Body: Target }>('/api/factory/tickets/:ticketId/move', (request, reply) => guard(request, reply, (f) => f.engine.move(request.params.ticketId, request.body ?? {})));
    app.post<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/release', (request, reply) => guard(request, reply, (f) => f.engine.release(request.params.ticketId)));
    app.post<{ Params: { ticketId: string }; Body: { outcome: string; reason?: string } }>('/api/factory/tickets/:ticketId/resolve', (request, reply) => guard(request, reply, (f) => f.engine.resolveGate(request.params.ticketId, String(request.body?.outcome ?? ''), String(request.body?.reason ?? ''))));
    app.post<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/refresh', (request, reply) => guard(request, reply, (f) => f.engine.refreshInfo(request.params.ticketId)));
    app.post<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/retry', (request, reply) => guard(request, reply, (f) => f.engine.retry(request.params.ticketId)));
    /** Take a ticket off its station's hands (a run in progress is stopped), and put one back: run the station again, or leave it by an outcome. */
    app.post<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/aside', (request, reply) => guard(request, reply, (f) => f.engine.setAside(request.params.ticketId)));
    app.post<{ Params: { ticketId: string }; Body: { how?: string; outcome?: string } }>('/api/factory/tickets/:ticketId/put-back', (request, reply) =>
      guard(request, reply, (f) => f.engine.putBack(request.params.ticketId, request.body?.how === 'as' ? 'as' : 'again', String(request.body?.outcome ?? ''))));
    /** A station's switch: off, it takes tickets in but starts nothing on them. */
    app.post<{ Params: { machineId: string }; Body: { on?: boolean } }>('/api/factory/machines/:machineId/power', (request, reply) => guard(request, reply, (f) => f.engine.setPower(request.params.machineId, request.body?.on !== false)));
    app.delete<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId', (request, reply) => guard(request, reply, (f) => f.engine.giveBack(request.params.ticketId)));
    /** A batch zone's lot: form one now of what waits, run again the action of one that failed, or let one out as it is. */
    app.post<{ Params: { machineId: string } }>('/api/factory/zones/:machineId/lot/form', (request, reply) => guard(request, reply, (f) => f.engine.formLot(request.params.machineId)));
    app.post<{ Params: { machineId: string } }>('/api/factory/zones/:machineId/lot/retry', (request, reply) => guard(request, reply, (f) => f.engine.retryLot(request.params.machineId)));
    app.post<{ Params: { machineId: string } }>('/api/factory/zones/:machineId/lot/release', (request, reply) => guard(request, reply, (f) => f.engine.releaseLot(request.params.machineId)));
    app.get<{ Params: { machineId: string }; Querystring: { limit?: string } }>('/api/factory/zones/:machineId/lots', async (request) => ({ lots: await (await ready(request)).lotHistory(request.params.machineId, Number(request.query.limit) || 20) }));

    /**
     * A conversation moved in a source: a new item, or a new message on a known one (see `FactoryEngine.ingest`). What
     * the sources' connectors will call; until they exist, how an item is made by hand. Answers what became of it.
     */
    app.post<{ Body: ItemInput }>('/api/factory/items', async (request, reply) => {
      /* with the live feed's position, as every other answer that carries the floor */
      try {
        /* no floor named: the first one, from the ground up, that has an intake of this source */
        const all = named(request) ? [] : await listed(request), source = request.body?.source;
        const f = all.find((x) => x.engine.layout().machines.some((m) => m.kind === 'intake' && m.source === source)) ?? await ready(request);
        return { ...(await f.engine.ingest(request.body)), snapshot: f.state() };
      } catch (err) {
        if (err instanceof FactoryError) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: err.message });
        throw err;
      }
    });
    /** Whether the mailbox the Gmail intakes read can be read (gogcli installed, Gmail authorized). */
    app.get<{ Querystring: { refresh?: string } }>('/api/factory/mail/status', async (request) => {
      const f = await ready(request);
      if (!f.mail) return { provider: null, installed: false, version: null, connected: false, account: null, error: 'No mail reader on this Fleex server', setupUrl: null };
      return f.mail.status(request.query.refresh === '1' || request.query.refresh === 'true');
    });
    /** Pull a Gmail intake now, without waiting for its interval: how many messages it saw, and what became of them. */
    app.post<{ Params: { machineId: string } }>('/api/factory/intakes/:machineId/pull', async (request) => {
      const f = await ready(request);
      return { ...(await f.puller.pull(request.params.machineId)), snapshot: f.state() };
    });
    /*
     * Schedulers: Run now (a run of its own beside those running; refused with the reason, nothing queued), Resume after
     * an automatic pause, the history (50 at a time, `before` for older), and the next runs of a schedule being typed.
     */
    app.post<{ Params: { machineId: string } }>('/api/factory/schedulers/:machineId/run', async (request, reply) => {
      const f = await ready(request);
      if (!f.scheduler) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: 'Schedulers cannot run on this server' });
      try { return { run: await f.scheduler.runNow(request.params.machineId), snapshot: f.state() }; } catch (err) { return refused(reply, err); }
    });
    app.post<{ Params: { machineId: string } }>('/api/factory/schedulers/:machineId/resume', async (request, reply) => {
      const f = await ready(request);
      if (!f.scheduler) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: 'Schedulers cannot run on this server' });
      try { await f.scheduler.resume(request.params.machineId); return f.state(); } catch (err) { return refused(reply, err); }
    });
    app.get<{ Params: { machineId: string }; Querystring: { limit?: string; before?: string } }>('/api/factory/schedulers/:machineId/history', async (request) => {
      const f = await ready(request);
      return f.scheduler ? f.scheduler.history(request.params.machineId, Number(request.query.limit) || 50, request.query.before || undefined) : [];
    });
    app.post<{ Body: { schedule?: SchedulerSchedule; timezone?: string } }>('/api/factory/schedulers/preview', async (request) => {
      await on();
      const { schedule, timezone } = request.body ?? {};
      return { error: scheduleError(schedule, timezone), runs: previewRuns(schedule, timezone, new Date(), 3) };
    });
    /** What left by an exit over the last `days` days (7 by default): the tickets it shipped and the items archived there. */
    app.get<{ Querystring: { days?: string } }>('/api/factory/exits/log', async (request) => (await ready(request)).exitLog(null, Number(request.query.days) || 7));
    app.get<{ Params: { machineId: string }; Querystring: { days?: string } }>('/api/factory/exits/:machineId/log', async (request) => (await ready(request)).exitLog(request.params.machineId, Number(request.query.days) || 7));
    /**
     * The whole of an item's latest message: its text and, for a mail, its HTML part. One kept before messages were kept
     * whole is asked again from its source (`FactoryEngine.itemBody`).
     */
    app.get<{ Params: { itemId: string } }>('/api/factory/items/:itemId/body', async (request, reply) => {
      const body = await (await ready(request)).engine.itemBody(request.params.itemId);
      return body ?? reply.code(404).send({ error: 'NOT_FOUND', message: 'No such item on the floor' });
    });
    /**
     * The items archived over the last `days` days (7 by default): by hand, at an exit (which one, when it was kept),
     * dropped by a rule; the latest first.
     */
    app.get<{ Querystring: { days?: string } }>('/api/factory/items/archived', async (request) => {
      const floors = await listed(request), days = Math.max(1, Math.min(90, Math.floor(Number(request.query.days)) || 7)), since = new Date(Date.now() - days * 86_400_000).toISOString();
      const items = (await Promise.all(floors.map((f) => factory.store.listArchivedItems(f.id, since)))).flat().sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
      return {
        days, since,
        items: items.map((i) => ({ itemId: i.id, source: i.source, title: i.title, author: i.author, url: i.url, tags: i.tags, intakeId: i.intakeId, reason: i.archivedReason, exitId: i.archivedReason === 'exit' ? i.machineId : null, archivedAt: i.archivedAt, createdAt: i.createdAt, messages: i.messages, lastActivityAt: i.lastActivityAt, excerpt: i.excerpt, fields: i.fields })),
      };
    });
    /** An item, on the floor or archived (an archived one opens read only). */
    app.get<{ Params: { itemId: string } }>('/api/factory/items/:itemId', async (request, reply) => {
      const item = await (await ready(request)).engine.findItem(request.params.itemId);
      return item ?? reply.code(404).send({ error: 'NOT_FOUND', message: 'No such item' });
    });
    /** Bring an archived item back to the intake it came in by. */
    app.post<{ Params: { itemId: string } }>('/api/factory/items/:itemId/bring-back', (request, reply) => guard(request, reply, (f) => f.engine.bringBack(request.params.itemId)));
    /** What stations did with an item and what they answered, oldest first. */
    app.get<{ Params: { itemId: string } }>('/api/factory/items/:itemId/runs', async (request) => { await on(); return factory.store.listItemRuns(request.params.itemId); });
    /** Change what the Factory keeps of an item: title, author, link, text, tags, its source's fields. */
    app.patch<{ Params: { itemId: string }; Body: Record<string, unknown> }>('/api/factory/items/:itemId', (request, reply) => guard(request, reply, (f) => f.engine.editItem(request.params.itemId, request.body ?? {})));
    /** Archive an item (soft delete): it is junk, or done with. A new message in its conversation brings it back. */
    app.post<{ Params: { itemId: string } }>('/api/factory/items/:itemId/archive', (request, reply) => guard(request, reply, (f) => f.engine.archiveItem(request.params.itemId)));

    app.get<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/runs', async (request) => {
      await on();
      return factory.store.listRunsByTicket(request.params.ticketId);
    });
    /** The latest runs of the floor, or of one machine with `machineId`. */
    app.get<{ Querystring: { limit?: string; machineId?: string } }>('/api/factory/runs', async (request) => {
      const floors = await listed(request), limit = Math.max(1, Math.min(200, Number(request.query.limit) || 50)), machineId = request.query.machineId;
      /* the tickets' runs and the visits to items, together, the latest first; of every floor when none is named */
      const all = await Promise.all(floors.flatMap((f) => [factory.store.listRecentRuns(f.id, limit, machineId || undefined), factory.store.listRecentItemRuns(f.id, limit, machineId || undefined)]));
      return all.flat().sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
    });
    /*
     * The webhooks. Their key, log and counters, under `/api/factory` with the rest (the auth of the page); and the
     * address another tool calls, `/hooks/factory/<identifier>`, outside the auth middleware: its key is checked here.
     */
    if (factory.webhooks) {
      /* each floor has its webhooks: the machine says which floor's */
      const managed = async (request: FastifyRequest, reply: FastifyReply, fn: (hooks: NonNullable<FactoryFloor['webhooks']>) => Promise<unknown>) => {
        try { return await fn((await ready(request)).webhooks!); } catch (err) {
          if (err instanceof FactoryError) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: err.message });
          if (err instanceof WebhookError) return reply.code(err.status).send({ error: 'FACTORY_REFUSED', message: err.message });
          throw err;
        }
      };
      /** A new key, told whole this once (the old one stops working at once). */
      app.post<{ Params: { machineId: string } }>('/api/factory/webhooks/:machineId/key', (request, reply) => managed(request, reply, (hooks) => hooks.generateKey(request.params.machineId)));
      app.delete<{ Params: { machineId: string } }>('/api/factory/webhooks/:machineId/key', (request, reply) => managed(request, reply, async (hooks) => { await hooks.revokeKey(request.params.machineId); return { revoked: true }; }));
      app.get<{ Params: { machineId: string } }>('/api/factory/webhooks/:machineId/calls', (request, reply) => managed(request, reply, (hooks) => hooks.calls(request.params.machineId)));

      await app.register(async (pub) => {
        /* the body is read by the webhook itself, once the call is let in: not parsed (nor refused) before the key is checked */
        pub.removeAllContentTypeParsers();
        pub.addContentTypeParser('*', (_request: FastifyRequest, payload: Readable, done: (err: Error | null, body?: unknown) => void) => done(null, payload));
        pub.post<{ Params: { identifier: string } }>('/hooks/factory/:identifier', async (request, reply) => {
          /* an identifier is one address for the whole factory: the floor whose webhook has it answers (the home floor says no for the rest) */
          if (factory.enabled()) await factory.ensureReady().catch(() => undefined);
          const hooks = (factory.floorOfWebhook(request.params.identifier)?.webhooks ?? factory.webhooks)!;
          const answer = await hooks.receive({
            identifier: request.params.identifier,
            authorization: request.headers.authorization,
            contentType: request.headers['content-type'],
            origin: originOf(request),
            readBody: (limit) => readBody(request.body as Readable | undefined, Number(request.headers['content-length']), limit),
          });
          return reply.code(answer.status).headers(answer.headers ?? {}).type('application/json').send(answer.body);
        });
      });
    }

    /*
     * The GitHub Intakes: what a pasted URL names, how many issues a filter takes, their log, start, import and pull.
     * A refusal says why, and what the page needs to say it: `code` (auth, inaccessible, not_project, rate, too_many),
     * the command to run and the account when it is the authentication.
     */
    if (factory.githubIntakes) {
      type Gh = NonNullable<FactoryFloor['githubIntakes']>;
      /* each floor has its GitHub Intakes: the machine says which floor's */
      const github = async (request: FastifyRequest, reply: FastifyReply, fn: (gh: Gh) => Promise<unknown>) => {
        try { return await fn((await ready(request)).githubIntakes!); } catch (err) {
          if (err instanceof FactoryError) return reply.code(400).send({ error: 'FACTORY_REFUSED', message: err.message });
          if (err instanceof GithubIntakeError) return reply.code(err.status).send({ error: 'FACTORY_REFUSED', message: err.message, ...err.extra });
          if (err instanceof GithubError) {
            const status = err.code === 'auth' ? 401 : err.code === 'inaccessible' ? 404 : err.code === 'rate' ? 429 : 502;
            return reply.code(status).send({ error: 'FACTORY_REFUSED', message: err.message, code: err.code, ...err.extra });
          }
          throw err;
        }
      };
      type Ref = { ownerType?: string; owner?: string; number?: number };
      app.post<{ Body: { url?: string } }>('/api/factory/github/prefill', (request, reply) => github(request, reply, (gh) => gh.prefill(String(request.body?.url ?? ''))));
      app.post<{ Body: { project?: Ref; filter?: string } }>('/api/factory/github/check', (request, reply) => github(request, reply, async (gh) => {
        const p = request.body?.project;
        if (!p || (p.ownerType !== 'org' && p.ownerType !== 'user') || typeof p.owner !== 'string' || !Number.isInteger(p.number)) throw new GithubIntakeError(400, 'A project is needed: { ownerType, owner, number }.');
        return gh.check({ ownerType: p.ownerType, owner: p.owner, number: p.number! }, String(request.body?.filter ?? ''));
      }));
      app.get<{ Params: { machineId: string } }>('/api/factory/github/:machineId/pulls', (request, reply) => github(request, reply, (gh) => gh.pulls(request.params.machineId)));
      app.post<{ Params: { machineId: string } }>('/api/factory/github/:machineId/pull', (request, reply) => github(request, reply, (gh) => gh.pullNow(request.params.machineId)));
      app.post<{ Params: { machineId: string } }>('/api/factory/github/:machineId/preview', (request, reply) => github(request, reply, (gh) => gh.preview(request.params.machineId)));
      app.post<{ Params: { machineId: string }; Body: { mode?: string } }>('/api/factory/github/:machineId/start', (request, reply) => github(request, reply, (gh) => gh.begin(request.params.machineId, request.body?.mode === 'import' ? 'import' : 'new')));
      app.post<{ Params: { machineId: string } }>('/api/factory/github/:machineId/import', (request, reply) => github(request, reply, async (gh) => ({ import: await gh.importExisting(request.params.machineId) })));
      app.delete<{ Params: { machineId: string } }>('/api/factory/github/:machineId/import', (request, reply) => github(request, reply, (gh) => gh.stopImport(request.params.machineId)));
    }

    /**
     * Runs whose machine is on no floor any more (it was removed and built again under a new id): what would go to
     * which machine, and what is left alone and why. Writes only with `apply`; `map` ({ "<old id>": "<machine id>" })
     * names the machine when the name does not say it.
     */
    app.post<{ Body: { apply?: unknown; map?: unknown } }>('/api/factory/runs/reattach', async (request, reply) => {
      const f = await on(), { apply, map } = request.body ?? {};
      if (map != null && (typeof map !== 'object' || Array.isArray(map) || Object.values(map).some((v) => typeof v !== 'string'))) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'map is an object of machine ids: { "<old id>": "<machine id>" }' });
      try { return await f.reattachRuns({ apply: apply === true, map: (map ?? {}) as Record<string, string> }); } catch (err) { return refused(reply, err); }
    });

    /** Runs, failures, time and cost per machine over the last `days` days (7 by default, 90 at most). */
    app.get<{ Querystring: { days?: string } }>('/api/factory/stats', async (request) => (await ready(request)).stats(Number(request.query.days) || 7));

    /*
     * The chiefs (`chief.ts`). The mode is the factory's: off, no chief does anything and the floor behaves as before
     * chiefs. Each chief stands on a floor; a route about one is about the floor it stands on.
     */
    const chiefOf = async (reply: FastifyReply, fn: (chief: NonNullable<FactoryModule['chief']>, f: FactoryModule) => Promise<unknown>) => {
      try {
        const f = await on();
        if (!f.chief) return reply.code(404).send({ error: 'NOT_FOUND', message: 'This storage keeps no chief' });
        return await fn(f.chief, f);
      } catch (err) { return refused(reply, err); }
    };
    const floorOfChief = (f: FactoryModule, chiefId: string) => {
      const floor = f.floorOfMachine(chiefId);
      if (!floor || floor.engine.machineSpec(chiefId)?.kind !== 'chief') throw new FactoryError('No such chief in this factory');
      return floor;
    };
    app.get('/api/factory/chief', (request, reply) => chiefOf(reply, async (chief, f) => {
      await chief.refresh(); await f.scoreTrials();
      const floors = await listed(request);
      return { on: chief.isOn(), floors: floors.map((x) => ({ floorId: x.id, floor: x.engine.identity().name, ...chief.view(f.chiefFloor(x), (x.state().chief as { trials?: Record<string, never> } | undefined)?.trials ?? {}) })) };
    }));
    app.post<{ Body: { on?: boolean } }>('/api/factory/chief/mode', (request, reply) => chiefOf(reply, async (chief, f) => { await f.setChief(request.body?.on !== false); return { on: chief.isOn(), features: chief.features() }; }));
    /* the chiefs' features, one switch each: `on` and `off` name those to switch, the others stay as they are */
    app.get('/api/factory/chief/features', (request, reply) => chiefOf(reply, async (chief) => ({ on: chief.isOn(), features: chief.features() })));
    app.post<{ Body: { on?: unknown; off?: unknown } }>('/api/factory/chief/features', (request, reply) => chiefOf(reply, async (chief, f) => {
      const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
      const on = list(request.body?.on), off = list(request.body?.off), bad = [...on, ...off].filter((k) => !(CHIEF_FEATURES as readonly string[]).includes(k));
      if (bad.length) throw new FactoryError(`No such feature: ${bad.join(', ')} (features: ${CHIEF_FEATURES.join(', ')})`);
      const next: ChiefFeatures = { ...chief.features() };
      for (const k of on) next[k as ChiefFeature] = true;
      for (const k of off) delete next[k as ChiefFeature];
      await f.setChiefFeatures(next);
      return { on: chief.isOn(), features: chief.features() };
    }));
    app.get<{ Querystring: { kind?: string; ticketId?: string; machineId?: string; limit?: string } }>('/api/factory/chief/cases', (request, reply) => chiefOf(reply, async (chief) => {
      const q = request.query, kind = ['andon', 'gate', 'atelier', 'proposal', 'deposit'].includes(q.kind ?? '') ? q.kind as 'andon' : undefined;
      return { cases: await chief.cases({ ...(named(request) ? { floorId: named(request)! } : {}), ...(kind ? { kind } : {}), ...(q.ticketId ? { ticketId: q.ticketId } : {}), ...(q.machineId ? { machineId: q.machineId } : {}), limit: Math.min(1000, Number(q.limit) || 200) }) };
    }));
    app.post<{ Params: { caseId: string }; Body: { text?: string } }>('/api/factory/chief/cases/:caseId/send', (request, reply) => chiefOf(reply, async (chief) => ({ case: await chief.sendDraft(request.params.caseId, request.body?.text) })));
    app.post<{ Params: { caseId: string }; Body: { reason?: string } }>('/api/factory/chief/cases/:caseId/contest', (request, reply) => chiefOf(reply, async (chief) => ({ case: await chief.contest(request.params.caseId, String(request.body?.reason ?? '')) })));
    app.post<{ Params: { caseId: string } }>('/api/factory/chief/proposals/:caseId/accept', (request, reply) => chiefOf(reply, async (chief) => ({ case: await chief.decideProposal(request.params.caseId, true) })));
    app.post<{ Params: { caseId: string } }>('/api/factory/chief/proposals/:caseId/dismiss', (request, reply) => chiefOf(reply, async (chief) => ({ case: await chief.decideProposal(request.params.caseId, false) })));
    app.post('/api/factory/chief/kaizen', (request, reply) => chiefOf(reply, async (chief) => {
      chief.need('kaizen');
      const floors = await listed(request);
      return { proposals: (await Promise.all(floors.map((x) => chief.kaizen(x.id)))).flat() };
    }));
    app.post<{ Params: { machineId: string; how: string } }>('/api/factory/chief/trials/:machineId/:how', (request, reply) => chiefOf(reply, async (chief, f) => {
      chief.need('kaizen');
      const floor = f.floorOfMachine(request.params.machineId);
      if (!floor) throw new FactoryError('No such station');
      await chief.endTrial(floor.id, request.params.machineId, request.params.how === 'adopt');
      return floor.state();
    }));
    app.get<{ Params: { machineId: string } }>('/api/factory/chief/ladder/:machineId', (request, reply) => chiefOf(reply, async (chief, f) => {
      chief.need('gates');
      await chief.refresh();
      const floor = f.floorOfMachine(request.params.machineId), gate = floor?.engine.machineSpec(request.params.machineId);
      if (!floor || gate?.kind !== 'station') throw new FactoryError('No such gate');
      return { ...chief.ladder(gate.id), level: gate.delegate?.level ?? 'manual', rules: chief.deriveRules(gate.id, gate.outcomes) };
    }));
    app.post<{ Params: { chiefId: string }; Body: { ticketId?: string; personas?: string[] } }>('/api/factory/chief/:chiefId/convene', (request, reply) => chiefOf(reply, async (chief, f) => {
      chief.need('atelier');
      const floor = floorOfChief(f, request.params.chiefId), spec = floor.engine.machineSpec(request.params.chiefId) as import('./types.js').ChiefSpec;
      const ticketId = String(request.body?.ticketId ?? ''), personas = (Array.isArray(request.body?.personas) ? request.body!.personas : []).map(String).filter(Boolean).slice(0, 6);
      if (!ticketId || !personas.length) throw new FactoryError('Say which ticket, and which personas sit at the workbench');
      if (spec.mandate?.atelier === false) throw new FactoryError(`${spec.name} convenes no workbench: its mandate does not allow it`);
      const holder = f.holderOf(ticketId) ?? floor;
      /* a workbench takes minutes: answer as soon as its case is open, the personas speak in the thread meanwhile */
      const c = await new Promise<import('./types.js').ChiefCaseRow>((resolve, reject) => {
        chief.convene(f.chiefFloor(holder), spec, ticketId, personas, { onOpen: (opened) => resolve({ ...opened, payload: { ...opened.payload } }) }).then(resolve, reject);
      });
      return { case: c };
    }));
    app.post<{ Params: { chiefId: string }; Body: Record<string, unknown> }>('/api/factory/chief/:chiefId/deposit', (request, reply) => chiefOf(reply, async (chief, f) => {
      chief.need('receipt');
      const floor = floorOfChief(f, request.params.chiefId);
      return chief.deposit(f.chiefFloor(floor), request.params.chiefId, request.body ?? {}, (id) => f.ticketCost(id));
    }));
    app.get<{ Querystring: { since?: string; hours?: string } }>('/api/factory/chief/handover', (request, reply) => chiefOf(reply, async (chief, f) => {
      chief.need('handover');
      const hours = Math.max(1, Math.min(24 * 14, Number(request.query.hours) || 12));
      const since = request.query.since && !Number.isNaN(Date.parse(request.query.since)) ? new Date(request.query.since).toISOString() : new Date(Date.now() - hours * 3_600_000).toISOString();
      return chief.handover(since, {
        shipped: async (x) => {
          const runs = (await f.store.listRunsSince(x.id, since)).filter((r) => r.executor === 'exit' && r.finishedAt && r.finishedAt >= since);
          const states = await Promise.all(runs.map(async (r) => ({ r, t: (await f.ticketInfo(r.ticketId)) })));
          return states.map(({ r, t }) => ({ ticketId: r.ticketId, title: t?.title ?? 'A ticket', displayId: t?.displayId ?? null, at: r.finishedAt! }));
        },
        spentStations: async (x) => (await x.stats(1)).totals.costUsd,
      });
    }));
    app.get<{ Params: { ticketId: string } }>('/api/factory/tickets/:ticketId/receipt', async (request, reply) => {
      try {
        const f = await on(), floor = await ready(request);
        if (!f.chief) return reply.code(404).send({ error: 'NOT_FOUND', message: 'This storage keeps no receipt' });
        f.chief.need('receipt');
        if (!f.holderOf(request.params.ticketId) && !(await f.store.listRunsByTicket(request.params.ticketId)).length) return reply.code(404).send({ error: 'NOT_FOUND', message: 'This ticket never was on the factory floor' });
        return await f.chief.receipt(f.chiefFloor(floor), request.params.ticketId, (id) => f.ticketCost(id));
      } catch (err) { return refused(reply, err); }
    });
  };
}

/** Where the caller reached Fleex, as a proxy in front of it says it when there is one. */
function originOf(request: FastifyRequest): string {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || undefined;
  const proto = first(request.headers['x-forwarded-proto']) ?? request.protocol ?? 'http';
  const host = first(request.headers['x-forwarded-host']) ?? request.headers.host ?? 'localhost';
  return `${proto}://${host}`;
}

/** A body up to `limit` bytes, or `too_large` past it (told by its length when it says one, before reading anything). */
async function readBody(stream: Readable | undefined, length: number, limit: number): Promise<Buffer | 'too_large'> {
  if (Number.isFinite(length) && length > limit) return 'too_large';
  if (!stream || typeof (stream as { on?: unknown }).on !== 'function') return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += b.length;
    if (size > limit) return 'too_large';
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
