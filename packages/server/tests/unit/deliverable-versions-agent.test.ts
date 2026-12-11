/**
 * Agents revising a document instead of duplicating it (#992).
 *
 * Before: an agent saw the ticket's deliverables without their ids, and its output always created a new one —
 * so revisions piled up as "Spec v2", "Spec v3" cards. Now the prompt shows each deliverable's id and version,
 * and an output with `revises: <id>` becomes the next version of that document. A wrong id must never fail the
 * run nor overwrite a document elsewhere: it falls back to a new deliverable, and the run log says why.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { TicketDeliverableEntity } from '../../src/domain/entities/ticket-deliverable.entity.js';
import { DeliverableVersionsUseCase } from '../../src/application/use-cases/deliverable-versions.js';
import { SubmitDeliverableUseCase } from '../../src/application/use-cases/submit-deliverable.js';
import {
  DeliverableVersionTakenError,
  type DeliverableVersionRecord,
  type DeliverableVersionStorePort,
} from '../../src/application/ports/deliverable-version-store.port.js';
import { persistAgentDeliverable } from '../../src/application/utils/persist-agent-deliverable.js';
import { buildStandardOutputSchema } from '../../src/application/utils/merge-output-schemas.js';
import { parseAgentOutput } from '../../src/application/utils/parse-agent-output.js';
import { buildStructuredOutputInstructions } from '../../src/application/use-cases/execute-agent.js';
import { agentDeliverablesRoutes } from '../../src/infrastructure/http/agent-deliverables.routes.js';
import { deliverableVersionsRoutes, resolveVersionAuthor } from '../../src/infrastructure/http/deliverable-versions.routes.js';
import { registerErrorHandler } from '../../src/infrastructure/http/error-handler.js';
import { DEFAULT_DELIVERABLE_TYPES } from '@fleex/shared';
import { FakeConfigPort, FakeLoggerPort } from '../helpers/fakes.js';

class MemoryVersions implements DeliverableVersionStorePort {
  rows: DeliverableVersionRecord[] = [];
  async list(id: string) { return this.rows.filter((r) => r.deliverableId === id).sort((a, b) => b.version - a.version); }
  async get(id: string, v: number) { return this.rows.find((r) => r.deliverableId === id && r.version === v) ?? null; }
  async insert(r: DeliverableVersionRecord) {
    if (this.rows.some((x) => x.deliverableId === r.deliverableId && x.version === r.version)) throw new DeliverableVersionTakenError(r.deliverableId, r.version);
    this.rows.push({ ...r });
  }
  async updateStatus(id: string, v: number, status: 'draft' | 'final') {
    const row = this.rows.find((r) => r.deliverableId === id && r.version === v);
    if (row) row.status = status;
  }
}

const SPEC_ID = '7f3c2a91-0000-4000-8000-000000000001';
const OTHER_TICKET_ID = '7f3c2a91-0000-4000-8000-000000000002';
const SUMMARY_ID = '7f3c2a91-0000-4000-8000-000000000003';

let store: Map<string, TicketDeliverableEntity>;
let versions: MemoryVersions;
let useCase: DeliverableVersionsUseCase;
let submit: SubmitDeliverableUseCase;
let events: Record<string, unknown>[];
let logger: FakeLoggerPort;

function seed(id: string, ticketId: string, type = 'spec', agentName = 'Factory → Cadrage') {
  const d = TicketDeliverableEntity.create({ id, ticketId, agentName, type, title: 'Spec', content: 'v1 body', status: 'draft' });
  store.set(id, d);
  return d;
}

beforeEach(() => {
  store = new Map();
  versions = new MemoryVersions();
  events = [];
  logger = new FakeLoggerPort();
  const deliverableStore = {
    getById: async (id: string) => store.get(id) ?? null,
    save: async (d: TicketDeliverableEntity) => { store.set(d.id, d); },
  };
  const ticketStore = { saveActivity: async () => {} };
  const eventBus = { emit: (e: Record<string, unknown>) => { events.push(e); } };
  useCase = new DeliverableVersionsUseCase(deliverableStore as never, versions, ticketStore as never, new FakeConfigPort(), logger, eventBus as never);
  submit = new SubmitDeliverableUseCase(deliverableStore as never, ticketStore as never, new FakeConfigPort(), logger, versions);
  seed(SPEC_ID, 't-1');
  seed(OTHER_TICKET_ID, 't-2');
  seed(SUMMARY_ID, 't-1', 'ticket-summary', 'system');
});

const deps = () => ({ submitDeliverable: submit, versions: useCase, eventBus: { emit: (e: never) => { events.push(e); } }, logger });
const output = (over: Record<string, unknown> = {}) => ({ title: 'Spec', markdown: 'v2 body', type: 'spec', status: 'final' as const, ...over });

describe('an agent output with `revises`', () => {
  it('becomes the next version of that deliverable, even when another agent wrote it — no new card, no created event', async () => {
    const r = await persistAgentDeliverable(deps(), {
      output: output({ revises: SPEC_ID, versionName: "Ajout de l'encodage UTF-8" }),
      ticketId: 't-1', agentName: 'Factory → Spec', executionId: 'ex-1',
    });

    expect(r).toMatchObject({ deliverableId: SPEC_ID, outcome: 'revised' });
    expect(store.size).toBe(3);
    expect(store.get(SPEC_ID)).toMatchObject({ version: 2, content: 'v2 body', status: 'final' });
    const [latest] = await versions.list(SPEC_ID);
    expect(latest).toMatchObject({ version: 2, name: "Ajout de l'encodage UTF-8", authorKind: 'agent', authorName: 'Factory → Spec' });
    expect(events.some((e) => e.type === 'deliverable.created')).toBe(false);
    // draft → final still triggers the auto-review listener, which reads deliverable.updated.
    expect(events.find((e) => e.type === 'deliverable.updated')).toMatchObject({ oldStatus: 'draft', newStatus: 'final', newVersion: 2 });
  });

  it('keeps the document type when the agent picked another one', async () => {
    await persistAgentDeliverable(deps(), { output: output({ revises: SPEC_ID, type: 'report' }), ticketId: 't-1', agentName: 'A' });
    expect(store.get(SPEC_ID)!.type).toBe('spec');
    expect(logger.logs.some((l) => l.level === 'warn' && l.msg.includes('type "report" ignored'))).toBe(true);
  });

  it.each([
    ['an unknown id', '7f3c2a91-0000-4000-8000-00000000dead', 'unknown deliverable'],
    ['a deliverable of another ticket', OTHER_TICKET_ID, 'belongs to another ticket'],
    ['a system summary', SUMMARY_ID, 'system deliverable'],
    ['something that is not an id', 'Spec v1', 'not a deliverable id'],
  ])('pointing at %s creates a new deliverable and says why in the run log, leaving the target untouched', async (_label, revises, reason) => {
    const before = store.get(OTHER_TICKET_ID)!.content;
    const r = await persistAgentDeliverable(deps(), { output: output({ revises }), ticketId: 't-1', agentName: 'A', executionId: 'ex-1' });

    expect(r.outcome).toBe('created');
    expect(store.size).toBe(4);
    expect(store.get(OTHER_TICKET_ID)!.content).toBe(before);
    expect(logger.logs).toContainEqual(expect.objectContaining({
      level: 'warn',
      msg: `revises ${revises} ignored: ${reason}. Created a new deliverable instead.`,
      data: expect.objectContaining({ executionId: 'ex-1' }),
    }));
    expect(events.some((e) => e.type === 'deliverable.created')).toBe(true);
  });

  it('with identical content creates nothing', async () => {
    const r = await persistAgentDeliverable(deps(), { output: output({ revises: SPEC_ID, markdown: 'v1 body', status: 'draft' }), ticketId: 't-1', agentName: 'A' });
    expect(r.outcome).toBe('unchanged');
    expect(store.get(SPEC_ID)!.version).toBe(1);
  });
});

describe('what the agent is told', () => {
  it('the output schema and the parser carry `revises` and `versionName`', () => {
    const schema = buildStandardOutputSchema(['spec']) as unknown as { schema: { properties: { deliverable: { oneOf: { properties?: Record<string, unknown> }[] } } } };
    expect(Object.keys(schema.schema.properties.deliverable.oneOf[0]!.properties!)).toEqual(expect.arrayContaining(['revises', 'versionName']));

    const parsed = parseAgentOutput(JSON.stringify({ deliverable: { ...output(), revises: ` ${SPEC_ID} `, versionName: 'Fix' }, comment: null }));
    expect(parsed?.deliverable).toMatchObject({ revises: SPEC_ID, versionName: 'Fix' });
  });

  it('the instructions explain when to revise and forbid "v2" titles', () => {
    const text = buildStructuredOutputInstructions(DEFAULT_DELIVERABLE_TYPES);
    expect(text).toContain('deliverable.revises');
    expect(text).toContain('Never add "v2"');
  });
});

describe('PATCH by an agent (D8)', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = Fastify({ logger: false });
    registerErrorHandler(app);
    app.addHook('onRequest', async (req) => { (req as unknown as { agent: { name: string } }).agent = { name: 'Factory → Spec' }; });
    await app.register(agentDeliverablesRoutes({
      deliverableStore: { getById: async (id: string) => store.get(id) ?? null },
      deliverableVersions: useCase,
      eventBus: { emit: () => {} },
    } as never));
    await app.ready();
  });

  it('lets any agent of the ticket version a deliverable it did not write', async () => {
    const res = await app.inject({ method: 'PATCH', url: `/tickets/t-1/deliverables/${SPEC_ID}`, payload: { content: 'fixed', versionName: 'Fix' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ version: 2, content: 'fixed' });
  });

  it('refuses a deliverable of another ticket', async () => {
    const res = await app.inject({ method: 'PATCH', url: `/tickets/t-1/deliverables/${OTHER_TICKET_ID}`, payload: { content: 'x' } });
    expect(res.statusCode).toBe(403);
    expect(store.get(OTHER_TICKET_ID)!.version).toBe(1);
  });
});

describe('web routes', () => {
  let app: FastifyInstance;
  let aiAvailable: boolean;
  beforeEach(async () => {
    aiAvailable = false;
    app = Fastify({ logger: false });
    registerErrorHandler(app);
    await app.register(deliverableVersionsRoutes({
      deliverableVersions: useCase,
      config: { get: () => ({ humanDisplayName: 'NaS' }) },
      isActionsAiAvailable: async () => aiAvailable,
      suggestVersionName: { execute: async () => 'Correction intro' },
      logger,
    } as never));
    await app.ready();
  });

  it('a stale base version answers 409 with who saved the current one, so the editor can say it', async () => {
    await useCase.execute({ deliverableId: SPEC_ID, content: 'agent', author: { kind: 'agent', name: 'Factory → Cadrage' } });
    const res = await app.inject({ method: 'POST', url: `/api/deliverables/${SPEC_ID}/versions`, payload: { content: 'mine', baseVersion: 1, source: 'web' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'VERSION_CONFLICT', currentVersion: 2, current: { version: 2, authorName: 'Factory → Cadrage' } });
  });

  it('a web save is signed by the operator, as on their comments', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/deliverables/${SPEC_ID}/versions`, payload: { content: 'mine', name: 'Fix', baseVersion: 1, source: 'web' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().version).toMatchObject({ version: 2, authorKind: 'human', authorName: 'NaS', name: 'Fix' });
  });

  it('the name suggestion is 503 without AI, so the modal saves without a name instead of waiting', async () => {
    const payload = { baseVersion: 1, title: 'Spec', content: 'x' };
    expect((await app.inject({ method: 'POST', url: `/api/deliverables/${SPEC_ID}/version-name-suggestion`, payload })).statusCode).toBe(503);
    aiAvailable = true;
    expect((await app.inject({ method: 'POST', url: `/api/deliverables/${SPEC_ID}/version-name-suggestion`, payload })).json()).toEqual({ name: 'Correction intro' });
  });

  it('the CLI signs `cli` (or --agent-name), an agent driving the CLI signs as itself', () => {
    expect(resolveVersionAuthor({ 'x-fleex-source': 'cli' }, { source: 'cli' }, 'NaS')).toEqual({ kind: 'cli', name: 'cli' });
    expect(resolveVersionAuthor({}, { source: 'cli', authorName: 'Factory → Cadrage' }, 'NaS')).toEqual({ kind: 'cli', name: 'Factory → Cadrage' });
    expect(resolveVersionAuthor({ 'x-fleex-source': 'cli', 'x-fleex-actor-type': 'agent', 'x-fleex-actor-name': 'builder' }, { source: 'cli' }, 'NaS'))
      .toEqual({ kind: 'agent', name: 'builder' });
    expect(resolveVersionAuthor({}, { source: 'web' }, 'NaS')).toEqual({ kind: 'human', name: 'NaS' });
  });
});
