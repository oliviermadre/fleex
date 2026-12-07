/**
 * The chiefs (`chief.ts`, `chief-layout.ts`): where each one covers, what it does with a question (answer, draft,
 * pass), at a gate (shadow, sampled, delegated, rule), when contested, what it proposes (Kaizen), the receipt, the
 * deposit, and above all: the mode off leaves the floor exactly as it was.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FactoryEngine, normaliseLayout } from '../../src/factory/engine.js';
import { ChiefService, ticketLanguage, type ChiefFloor, type ThreadComment } from '../../src/factory/chief.js';
import { coverOf, deciders } from '../../src/factory/chief-layout.js';
import type { FactoryStorePort, ChiefStorePort } from '../../src/factory/factory-store.port.js';
import type { StationRunResult } from '../../src/factory/station-runner.js';
import { CHIEF_FEATURES, type ChiefFeatures } from '../../src/factory/types.js';
import type { ChiefCaseQuery, ChiefCaseRow, ChiefSpec, FactoryFloorRow, FactoryItemRow, FactoryLayout, FactoryRunRow, FactoryTicketInfo, FactoryTicketRow, MachineSpec, StationSpec } from '../../src/factory/types.js';

class MemoryStore implements FactoryStorePort, ChiefStorePort {
  floors = new Map<string, FactoryFloorRow>();
  tickets = new Map<string, FactoryTicketRow>();
  runs = new Map<string, FactoryRunRow>();
  cases = new Map<string, ChiefCaseRow>();
  async getFloor(id: string) { return this.floors.get(id) ?? null; }
  async saveFloor(f: FactoryFloorRow) { this.floors.set(f.id, structuredClone(f)); }
  async listFloors() { return [...this.floors.values()]; }
  async listTickets() { return [...this.tickets.values()].map((t) => structuredClone(t)); }
  async saveTicket(t: FactoryTicketRow) { this.tickets.set(t.ticketId, structuredClone(t)); }
  async removeTicket(id: string) { this.tickets.delete(id); }
  async listManagedTicketIds() { return [...this.tickets.keys()]; }
  async listItems() { return [] as FactoryItemRow[]; }
  async getItemByKey() { return null; }
  async saveItem() {}
  async countDropped() { return {}; }
  async listExitItems() { return []; }
  async getItem() { return null; }
  async listArchivedItems() { return []; }
  async saveItemBody() {}
  async getItemBody() { return null; }
  async listIntakePulls() { return []; }
  async saveIntakePull() {}
  async saveRun(r: FactoryRunRow) { this.runs.set(r.id, structuredClone(r)); }
  async saveItemRun() {}
  async listItemRuns() { return []; }
  async listRecentItemRuns() { return []; }
  async listItemRunsSince() { return []; }
  async listRunsByTicket(id: string) { return [...this.runs.values()].filter((r) => r.ticketId === id); }
  async listRecentRuns(_f: string, _l: number, machineId?: string) { return [...this.runs.values()].filter((r) => !machineId || r.machineId === machineId); }
  async listRunsSince() { return [...this.runs.values()]; }
  async countRunsSince() { return 0; }
  async interruptRunningRuns() { return []; }
  async rehomeMachines() { return 0; }
  async listRunMachines() { return []; }
  async moveMachineRuns() { return 0; }
  async saveChiefCase(c: ChiefCaseRow) { this.cases.set(c.id, structuredClone(c)); }
  async getChiefCase(id: string) { const c = this.cases.get(id); return c ? structuredClone(c) : null; }
  async listChiefCases(q: ChiefCaseQuery) {
    return [...this.cases.values()].filter((c) => (!q.kind || c.kind === q.kind) && (!q.ticketId || c.ticketId === q.ticketId) && (!q.machineId || c.machineId === q.machineId) && (!q.chiefId || c.chiefId === q.chiefId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => structuredClone(c));
  }
}

const belt = (id: string, x: number, y: number, dir: 0 | 1 | 2 | 3 = 0): MachineSpec => ({ id, kind: 'belt', x, y, w: 1, h: 1, dir });
const arm = (id: string, x: number, y: number, dir: 0 | 1 | 2 | 3, when?: MachineSpec extends never ? never : { field: 'outcome'; op: 'is'; values: string[] }[]): MachineSpec => ({ id, kind: 'arm', x, y, w: 1, h: 1, dir, ...(when ? { when } : {}) } as MachineSpec);
const zone = (id: string, x: number, y: number, over: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'zone', x, y, w: 2, h: 2, name: id, release: 'manual', ...over } as MachineSpec);
const station = (id: string, x: number, y: number, over: Partial<StationSpec> = {}): MachineSpec => ({ id, kind: 'station', x, y, w: 3, h: 3, name: id, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8, ...over });
const chief = (id: string, x: number, y: number, over: Partial<ChiefSpec> = {}): MachineSpec => ({ id, kind: 'chief', x, y, w: 3, h: 3, name: id, persona: 'cos', duty: 'on', ...over } as MachineSpec);
const area = (id: string, x: number, y: number, w: number, h: number, name = id): MachineSpec => ({ id, kind: 'area', x, y, w, h, name, color: '#60a5fa' } as MachineSpec);
const exit = (id: string, x: number, y: number): MachineSpec => ({ id, kind: 'exit', x, y, w: 1, h: 1, name: id });

let store: MemoryStore;
let engine: FactoryEngine;
let infos: Map<string, FactoryTicketInfo>;
let pending: { station: string; ticketId: string; resolve: (r: StationRunResult) => void }[];
let decisions: [string, string, string, string, string | undefined][];
let posts: { ticketId: string; author: string; type: string; body: string }[];
let agentAnswers: Record<string, unknown>[];
let agentCalls: { name: string; persona: string; brief: string; prompt?: string }[];
let created: { title: string; tags: string[] }[];
let clock: number;
let svc: ChiefService;
let draw: number;

const info = (id: string, over: Partial<FactoryTicketInfo> = {}): FactoryTicketInfo => ({ id, displayId: Number(id.replace(/\D/g, '')) || 1, title: `Ticket ${id}`, type: 'feature', priority: 'medium', status: 'todo', tags: [], boardId: 'b1', complexity: null, favorite: false, blocked: false, ...over });
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const run = async (seconds: number) => { for (let i = 0; i < seconds * 10; i++) { clock += 100; engine.tick(0.1); await settle(); } };
const where = (id: string) => { const t = engine.snapshot().tickets.find((x) => x.ticketId === id); return t ? `${t.machineId ?? 'floor'}:${t.phase}` : 'gone'; };
const floor = (): ChiefFloor => ({ id: 'default', name: 'Factory', engine, stats: async () => ({ since: '', until: '', days: 7, machines: [], totals: { runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null } } as never), runsByTicket: (id) => store.listRunsByTicket(id), recentRuns: (m, l) => store.listRecentRuns('default', l, m) });
const tickChief = async () => { await svc.tick(); for (let i = 0; i < 5; i++) await settle(); };

/** Every feature on: what the tests of each piste run with (each feature has its own switch, tested apart). */
const ALL: ChiefFeatures = Object.fromEntries(CHIEF_FEATURES.map((k) => [k, true]));

async function boot(machines: MachineSpec[], chiefOn = true, features: ChiefFeatures = ALL): Promise<void> {
  engine = new FactoryEngine({
    store, now: () => clock, logger: { warn: () => {}, info: () => {} }, timing: { armSwing: 0.45, stationRestMs: 0, teleportRestMs: 0 }, random: () => draw,
    loadTicket: async (id) => infos.get(id) ?? null,
    setStatus: async () => {},
    runner: { run: (s, ticketId) => new Promise<StationRunResult>((resolve) => { pending.push({ station: s.id, ticketId, resolve }); }) },
    recordDecision: async (ticketId, gate, outcome, reason, by) => { decisions.push([ticketId, gate, outcome, reason, by]); },
    gateResolved: (e) => { void svc.gateResolved(e); },
  });
  await engine.init();
  await engine.setLayout({ w: 40, h: 20, machines } as FactoryLayout);
  if (chiefOn) await engine.setSettings({ chief: true, chiefFeatures: features });
  svc = new ChiefService({
    store, logger: { warn: () => {}, info: () => {} }, now: () => clock, random: () => draw,
    floors: () => [floor()], ready: () => true,
    runAgent: async (r) => { agentCalls.push({ name: r.name, persona: r.persona, brief: r.brief, prompt: r.prompt }); const fields = agentAnswers.shift() ?? {}; return { status: 'completed', fields, executionId: `exec-${agentCalls.length}`, error: null, reply: null, deliverableId: null }; },
    executionCost: async () => 0.02,
    readTicket: async (id) => {
      const i = infos.get(id); if (!i) return null;
      const comments: ThreadComment[] = [{ authorType: 'agent', author: 'Factory → build', body: 'Which database should I use, SQLite or Postgres?', at: new Date(clock).toISOString() }];
      return { id, displayId: i.displayId, title: i.title, description: 'Add the export', boardId: 'b1', type: i.type, priority: i.priority, comments, deliverables: [{ type: 'plan', title: 'Plan v1', content: 'Old plan', at: '2026-01-01T00:00:00Z' }, { type: 'plan', title: 'Plan v2', content: 'SQLite, CSV, unit tests', at: '2026-01-02T00:00:00Z' }] };
    },
    post: async (ticketId, author, body) => { posts.push({ ticketId, author: author.name, type: author.type, body }); },
    humanName: () => 'Olivia',
    createTicket: async (input) => { created.push({ title: input.title, tags: input.tags }); const id = `n${created.length + 10}`; infos.set(id, info(id, { title: input.title })); return { id, displayId: created.length + 10 }; },
    defaultBoard: async () => 'b1',
    personaExists: async (name) => name !== 'ghost',
  });
}

/** A floor where `build` asks a question: the ticket is set aside in it. */
async function question(machines: MachineSpec[], ticketId = 't1', features: ChiefFeatures = ALL): Promise<void> {
  store = new MemoryStore(); pending = []; agentCalls = []; posts = [];
  await boot(machines, true, features);
  await engine.transfer(ticketId, { machineId: 'build' });
  await run(0.5);
  pending.shift()!.resolve({ status: 'question', outcome: '', executionId: 'e1', error: null });
  await settle();
  expect(where(ticketId)).toBe('build:question');
}

beforeEach(() => {
  store = new MemoryStore(); infos = new Map(); pending = []; decisions = []; posts = []; agentAnswers = []; agentCalls = []; created = []; draw = 0;
  clock = Date.parse('2026-12-06T10:00:00.000Z');
  for (const id of ['t1', 't2', 't3']) infos.set(id, info(id));
});

describe('coverage', () => {
  const layout = (extra: MachineSpec[]): FactoryLayout => normaliseLayout({ w: 40, h: 20, machines: [area('lane', 0, 0, 12, 6, 'Build lane'), station('build', 1, 1), station('review', 6, 1), station('mail', 20, 1), ...extra] });
  it('a station named by a chief wins over an area, an area over the floor', () => {
    const l = layout([chief('hall', 30, 10, { cover: { floor: true } }), chief('lane-chief', 30, 14, { cover: { areas: ['lane'] } }), chief('solo', 34, 10, { cover: { stations: ['review'] } })]);
    expect(coverOf(l, 'build').chief?.id).toBe('lane-chief');
    expect(coverOf(l, 'build')).toMatchObject({ by: 'area', area: 'Build lane' });
    expect(coverOf(l, 'review').chief?.id).toBe('solo');
    expect(coverOf(l, 'mail').chief?.id).toBe('hall');
  });
  it('an exception takes a station out, a chief out of office is skipped, a mandate filters', () => {
    const l = layout([chief('hall', 30, 10, { cover: { floor: true, except: ['mail'] } }), chief('lane-chief', 30, 14, { cover: { areas: ['lane'] }, duty: 'off' })]);
    expect(coverOf(l, 'mail').chief).toBeNull();
    expect(coverOf(l, 'build').chief?.id).toBe('hall');
    const m = layout([chief('hall', 30, 10, { cover: { floor: true }, mandate: { gates: false } })]);
    expect(coverOf(m, 'build', 'gates').chief).toBeNull();
    expect(coverOf(m, 'build', 'andon').chief?.id).toBe('hall');
  });
  it('a chief placed with nothing said covers its floor, prepares, and has every mandate', () => {
    const l = normaliseLayout({ w: 10, h: 10, machines: [{ id: 'c', kind: 'chief', x: 0, y: 0, w: 1, h: 1 } as MachineSpec] });
    expect(l.machines[0]).toMatchObject({ kind: 'chief', w: 3, h: 3, name: 'Chief', duty: 'prepare', cover: { floor: true }, mandate: { andon: true, gates: true, atelier: true, kaizen: true, deposit: true } });
  });
  it('the lens says who decides where, and says "you" everywhere with the mode off', () => {
    const l = layout([chief('hall', 30, 10, { cover: { floor: true } }), station('gate', 20, 8, { exec: 'human_gate', outcomes: ['go', 'no'], delegate: { level: 'delegated' } })]);
    expect(deciders(l, true)).toMatchObject({ build: { who: 'chief', chief: 'hall' }, gate: { who: 'chief' } });
    expect(Object.values(deciders(l, false)).every((d) => d.who === 'you')).toBe(true);
  });
});

const lane = (extra: MachineSpec[] = []): MachineSpec[] => [station('build', 0, 0), arm('a1', 3, 1, 0), belt('b1', 4, 1), exit('out', 5, 1), ...extra];

describe('piste 1: Andon', () => {
  it('a chief on duty answers in the thread, signed, and the station runs again', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]));
    agentAnswers.push({ decision: 'answer', answer: 'SQLite: the export runs on the desktop app.', why: 'the ticket says desktop', confidence: 0.9 });
    await tickChief();
    expect(posts[0]).toMatchObject({ ticketId: 't1', author: 'Chief → cos', type: 'agent' });
    expect(posts[0]!.body).toContain('SQLite');
    await run(0.3);
    expect(where('t1')).toBe('build:running');
    const [c] = await store.listChiefCases({ kind: 'andon' });
    expect(c).toMatchObject({ status: 'answered', chiefName: 'cos', costUsd: 0.02 });
    expect(agentCalls[0]!.brief).toContain('Which database should I use');
  });
  it('a chief that prepares leaves a draft; the human sends it, and the case says sent', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true }, duty: 'prepare' })]));
    agentAnswers.push({ decision: 'answer', answer: 'SQLite.', why: 'desktop', confidence: 0.95 });
    await tickChief();
    expect(posts).toHaveLength(0);
    expect(where('t1')).toBe('build:question');
    const view = svc.view(floor());
    expect(view.drafts['t1']).toMatchObject({ chief: 'cos', answer: 'SQLite.' });
    expect(engine.snapshot().tickets[0]!.note).toContain('prepared an answer');
    await svc.sendDraft(view.drafts['t1']!.caseId);
    expect(posts[0]).toMatchObject({ type: 'user', author: 'Olivia', body: 'SQLite.' });
    expect((await store.listChiefCases({ kind: 'andon' }))[0]!.status).toBe('sent');
  });
  it('the human who writes another answer replaces the draft, and it becomes a precedent', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true }, duty: 'prepare' })]));
    agentAnswers.push({ decision: 'prepare', answer: 'SQLite.', why: 'guess', confidence: 0.5 });
    await tickChief();
    await svc.humanWrote('t1', 'Postgres, we deploy on the server.');
    const [c] = await store.listChiefCases({ kind: 'andon' });
    expect(c).toMatchObject({ status: 'replaced', payload: expect.objectContaining({ human: 'Postgres, we deploy on the server.' }) });
    expect(svc.precedents('build', 'other')[0]).toMatchObject({ answer: 'Postgres, we deploy on the server.' });
  });
  it('a chief passes what only the human can answer; a low confidence only drafts even on duty', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]));
    agentAnswers.push({ decision: 'pass', answer: '', why: 'a budget decision', confidence: 0.2 });
    await tickChief();
    expect((await store.listChiefCases({ kind: 'andon' }))[0]!.status).toBe('passed');
    expect(engine.snapshot().tickets[0]!.note).toContain('passed it to you: a budget decision');
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]), 't2');
    agentAnswers.push({ decision: 'answer', answer: 'SQLite?', why: 'unsure', confidence: 0.4 });
    await tickChief();
    expect(posts).toHaveLength(0);
    expect((await store.listChiefCases({ kind: 'andon', ticketId: 't2' }))[0]!.status).toBe('draft');
  });
  it('no chief looks where the mode is off, where the cord says human, or where an arm takes the questions', async () => {
    await boot(lane([chief('cos', 20, 10, { cover: { floor: true } })]), false);
    await engine.transfer('t1', { machineId: 'build' }); await run(0.5);
    pending.shift()!.resolve({ status: 'question', outcome: '', executionId: 'e1', error: null }); await settle();
    await tickChief();
    expect(agentCalls).toHaveLength(0);
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]).map((m) => (m.id === 'build' ? { ...m, andon: 'human' } as MachineSpec : m)), 't2');
    await tickChief();
    expect(agentCalls).toHaveLength(0);
    await question([station('build', 0, 0), arm('q', 1, 3, 1, [{ field: 'outcome', op: 'is', values: ['question'] }]), zone('humans', 0, 4), chief('cos', 20, 10, { cover: { floor: true } })], 't3');
    await tickChief();
    expect(agentCalls).toHaveLength(0);
  });
  it('past its daily budget, a chief passes to the human without running', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true }, budgetUsdPerDay: 0.01 })]));
    await store.saveChiefCase({ id: 'old', floorId: 'default', chiefId: 'cos', chiefName: 'cos', kind: 'andon', ticketId: 'x', machineId: 'build', status: 'answered', payload: {}, costUsd: 0.5, executionId: null, createdAt: new Date(clock).toISOString(), updatedAt: new Date(clock).toISOString() });
    await tickChief();
    expect(agentCalls).toHaveLength(0);
    expect((await store.listChiefCases({ kind: 'andon', ticketId: 't1' }))[0]).toMatchObject({ status: 'passed', payload: expect.objectContaining({ why: expect.stringContaining('budget') }) });
  });
  it('a contested answer sets the ticket aside again, with a line in the thread', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]));
    agentAnswers.push({ decision: 'answer', answer: 'SQLite.', why: 'desktop', confidence: 0.9 });
    await tickChief(); await run(0.3);
    expect(where('t1')).toBe('build:running');
    const [c] = await store.listChiefCases({ kind: 'andon' });
    await svc.contest(c!.id, 'we deploy on the server');
    expect(where('t1')).toBe('build:aside');
    expect(posts.at(-1)!.body).toContain('contested');
    expect((await store.getChiefCase(c!.id))!.status).toBe('contested');
  });
  it('a contested answer whose ticket already went out comes back to the station that asked, set aside', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]));
    agentAnswers.push({ decision: 'answer', answer: 'SQLite.', why: 'desktop', confidence: 0.9 });
    await tickChief(); await run(0.3);
    pending.shift()!.resolve({ status: 'completed', outcome: 'ok', executionId: 'e2', error: null });
    await settle(); await run(6);
    expect(where('t1')).toBe('gone');
    const [c] = await store.listChiefCases({ kind: 'andon' });
    const after = await svc.contest(c!.id, 'we deploy on the server');
    expect(after.payload).toMatchObject({ returned: true });
    expect(where('t1')).toBe('build:aside');
    expect(posts.at(-1)!.body).toContain('back at the station that asked');
  });
});

const gated = (level: string, extra: Partial<StationSpec> = {}, chiefOver: Partial<ChiefSpec> = {}): MachineSpec[] => [
  station('gate', 0, 0, { exec: 'human_gate', outcomes: ['approve', 'reject'], ...(level === 'manual' ? {} : { delegate: { level: level as 'shadow' } }), ...extra }),
  arm('a1', 3, 1, 0), belt('b1', 4, 1), exit('out', 5, 1), chief('cos', 20, 10, { cover: { floor: true }, ...chiefOver }),
];

describe('piste 2: the delegation ladder', () => {
  it('in shadow, the chief says what it would decide; the human decides, and agreement is counted', async () => {
    await boot(gated('shadow'));
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'tests pass', confidence: 0.9 });
    await tickChief();
    expect(where('t1')).toBe('gate:review');
    expect(svc.view(floor()).shadows['t1']).toMatchObject({ outcome: 'approve' });
    await engine.resolveGate('t1', 'approve');
    await settle();
    expect((await store.listChiefCases({ kind: 'gate' }))[0]!.status).toBe('agreed');
    expect(decisions[0]![4]).toBeUndefined();
    /* what the stations produced is read with the thread: the latest plan, not the old one */
    expect(agentCalls[0]!.brief).toContain('SQLite, CSV, unit tests');
    expect(agentCalls[0]!.brief).not.toContain('Old plan');
    /* the language to write in, said last: the ticket title's, without its type and priority */
    expect(agentCalls[0]!.prompt).toMatch(/(Write every field of your answer in the language of this ticket title, whatever the language of the brief: "[^"(]+"|The ticket is written in (English|French): write every field of your answer in \2, whatever the language of the brief)\.$/);
  });
  it('ten agreements in shadow make a proposal to go up to sampled; accepted, the gate moves up', async () => {
    await boot(gated('shadow'));
    for (let i = 0; i < 10; i++) await store.saveChiefCase({ id: `g${i}`, floorId: 'default', chiefId: 'cos', chiefName: 'cos', kind: 'gate', ticketId: `x${i}`, machineId: 'gate', status: 'agreed', payload: { outcome: 'approve', human: 'approve', type: 'feature' }, costUsd: 0, executionId: null, createdAt: new Date(clock - i).toISOString(), updatedAt: new Date(clock).toISOString() });
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
    await tickChief();
    await engine.resolveGate('t1', 'approve'); await settle(); await settle();
    const [p] = await store.listChiefCases({ kind: 'proposal' });
    expect(p).toMatchObject({ status: 'open', payload: expect.objectContaining({ type: 'promote', from: 'shadow', to: 'sampled' }) });
    await svc.decideProposal(p!.id, true);
    expect((engine.layout().machines.find((m) => m.id === 'gate') as StationSpec).delegate).toMatchObject({ level: 'sampled' });
  });
  it('delegated, the chief decides, signed with its name; urgent stays the human\'s', async () => {
    await boot(gated('delegated'));
    infos.set('t2', info('t2', { priority: 'urgent' }));
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'reject', why: 'no tests', confidence: 0.85 });
    await tickChief();
    expect(decisions[0]).toEqual(['t1', 'gate', 'reject', 'no tests (85% sure)', 'cos']);
    expect(where('t1')).not.toBe('gate:review');
    await engine.transfer('t2', { machineId: 'gate' });
    await tickChief();
    expect(where('t2')).toBe('gate:review');
    expect((await store.listChiefCases({ kind: 'gate', ticketId: 't2' }))[0]!.status).toBe('deferred');
  });
  it('sampled: the human checks the share `sample` says, the chief decides the rest; urgent stays the human\'s', async () => {
    await boot(gated('sampled', { delegate: { level: 'sampled', sample: 0.3 } }));
    draw = 0.1;
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
    await tickChief();
    expect(where('t1')).toBe('gate:review');
    draw = 0.9;
    await engine.transfer('t2', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
    await tickChief();
    expect(decisions.map((d) => d[0])).toEqual(['t2']);
    infos.set('u9', info('u9', { priority: 'urgent' }));
    await engine.transfer('u9', { machineId: 'gate' });
    await tickChief();
    expect(where('u9')).toBe('gate:review');
    expect((await store.listChiefCases({ ticketId: 'u9' }))[0]).toMatchObject({ status: 'deferred' });
  });
  it('a chief that only prepares never decides, whatever the rung', async () => {
    await boot(gated('delegated', {}, { duty: 'prepare' }));
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.99 });
    await tickChief();
    expect(decisions).toHaveLength(0);
    expect(where('t1')).toBe('gate:review');
  });
  it('a chief whose persona is missing here hands the gate back with a note, and its dock says why before any ticket comes', async () => {
    await boot(gated('delegated', {}, { persona: 'ghost' }));
    await tickChief();
    expect(svc.view(floor()).chiefs[0]!.gap).toBe('no persona "ghost" here');
    await engine.transfer('t1', { machineId: 'gate' });
    await tickChief(); await settle();
    expect(decisions).toHaveLength(0);
    expect(where('t1')).toBe('gate:review');
    expect(engine.snapshot().tickets.find((t) => t.ticketId === 't1')!.note).toMatch(/cannot read it \(no persona "ghost" here\): you decide/);
  });
  it('the rule rung decides with no agent by what it learnt; what no rule takes is the human\'s', async () => {
    await boot(gated('rule', { delegate: { level: 'rule', rules: [{ when: [{ field: 'type', op: 'is', values: ['chore'] }], to: 'approve' }] } }));
    infos.set('t1', info('t1', { type: 'chore' }));
    await engine.transfer('t1', { machineId: 'gate' });
    await engine.transfer('t2', { machineId: 'gate' });
    await tickChief();
    expect(agentCalls).toHaveLength(0);
    expect(decisions.map((d) => [d[0], d[2], d[4]])).toEqual([['t1', 'approve', 'cos']]);
    expect(where('t2')).toBe('gate:review');
  });
  it('a contested decision takes the gate down a rung and brings the ticket back to it', async () => {
    await boot([station('gate', 0, 0, { exec: 'human_gate', outcomes: ['approve', 'reject'], delegate: { level: 'delegated' } }), arm('a1', 3, 1, 0), belt('b1', 4, 1), zone('done', 5, 0), chief('cos', 20, 10, { cover: { floor: true } })]);
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'fine', confidence: 0.9 });
    await tickChief(); await run(3);
    expect(where('t1')).toBe('done:zone');
    const [c] = await store.listChiefCases({ kind: 'gate' });
    const after = await svc.contest(c!.id, 'it had no tests');
    expect(after.payload).toMatchObject({ demoted: { from: 'delegated', to: 'sampled' }, returned: true });
    expect(where('t1')).toBe('gate:review');
    expect((engine.layout().machines.find((m) => m.id === 'gate') as StationSpec).delegate?.level).toBe('sampled');
  });
  it('a contested decision whose ticket already went out by an exit hands it back to the floor, at the gate', async () => {
    await boot([station('gate', 0, 0, { exec: 'human_gate', outcomes: ['approve', 'reject'], delegate: { level: 'delegated' } }), arm('a1', 3, 1, 0), { id: 'x', kind: 'exit', x: 4, y: 0, w: 3, h: 3, name: 'Shipped' } as MachineSpec, chief('cos', 20, 10, { cover: { floor: true } })]);
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'fine', confidence: 0.9 });
    await tickChief(); await run(4);
    expect(where('t1')).toBe('gone');
    const [c] = await store.listChiefCases({ kind: 'gate' });
    const after = await svc.contest(c!.id, 'PDF goes through design review');
    expect(after.payload).toMatchObject({ demoted: { from: 'delegated', to: 'sampled' }, returned: true });
    expect(where('t1')).toBe('gate:review');
    expect(posts.at(-1)!.body).toContain('back at the gate');
  });
  it('the rules a gate learnt: one per type that always ended the same way, three times at least', async () => {
    await boot(gated('delegated'));
    const add = async (i: number, type: string, out: string) => store.saveChiefCase({ id: `r${i}`, floorId: 'default', chiefId: 'cos', chiefName: 'cos', kind: 'gate', ticketId: `x${i}`, machineId: 'gate', status: 'decided', payload: { outcome: out, type }, costUsd: 0, executionId: null, createdAt: new Date(clock - i).toISOString(), updatedAt: new Date(clock).toISOString() });
    for (let i = 0; i < 3; i++) await add(i, 'chore', 'approve');
    for (let i = 3; i < 6; i++) await add(i, 'feature', i === 5 ? 'reject' : 'approve');
    await svc.refresh();
    expect(svc.deriveRules('gate', ['approve', 'reject'])).toEqual([{ when: [{ field: 'type', op: 'is', values: ['chore'] }], to: 'approve' }]);
  });
  it('ten decisions without a contest at delegated: Kaizen proposes the rule rung with the rules it learnt', async () => {
    await boot(gated('delegated'));
    for (let i = 0; i < 10; i++) await store.saveChiefCase({ id: `r${i}`, floorId: 'default', chiefId: 'cos', chiefName: 'cos', kind: 'gate', ticketId: `x${i}`, machineId: 'gate', status: 'decided', payload: { outcome: i < 5 ? 'approve' : 'reject', type: i < 5 ? 'fix' : 'ops' }, costUsd: 0, executionId: null, createdAt: new Date(clock - i).toISOString(), updatedAt: new Date(clock).toISOString() });
    await svc.kaizen('default');
    const [p] = (await store.listChiefCases({ kind: 'proposal' }));
    expect(p).toMatchObject({ status: 'open', payload: expect.objectContaining({ type: 'promote', from: 'delegated', to: 'rule' }) });
    expect((p!.payload['rules'] as unknown[]).length).toBe(2);
    await svc.decideProposal(p!.id, true);
    expect((engine.layout().machines.find((m) => m.id === 'gate') as StationSpec).delegate).toMatchObject({ level: 'rule', rules: expect.any(Array) });
  });
});

describe('piste 3 and 7: receipt and deposit', () => {
  it('a receipt reads the way ahead to the exit, the gates and who decides there', async () => {
    await boot([zone('in', 0, 0, { inbound: true, release: 'auto' }), arm('a0', 2, 0, 0), station('build', 3, 0), arm('a1', 6, 0, 0), station('gate', 7, 0, { exec: 'human_gate', outcomes: ['go', 'no'], delegate: { level: 'delegated' } }), arm('a2', 10, 0, 0), exit('out', 11, 0), chief('cos', 20, 10, { cover: { floor: true }, desk: 'in' })]);
    const res = await svc.deposit(floor(), 'cos', { title: 'Export to CSV', description: 'From the bot' }, async () => 0);
    expect(res.ticket.displayId).toBe(11);
    expect(res.receipt.ahead.map((s) => s.name)).toEqual(['build', 'gate', 'out']);
    expect(res.receipt.gatesAhead).toEqual([{ name: 'gate', who: 'chief', chief: 'cos' }]);
    expect(posts[0]!.body).toContain('Taken by cos');
    expect(created[0]!.tags).toContain('chief:cos');
  });
  it('a chief whose mandate excludes deposits, or out of office, refuses them', async () => {
    await boot([zone('in', 0, 0, { inbound: true }), chief('cos', 20, 10, { mandate: { deposit: false } }), chief('away', 20, 14, { duty: 'off' })]);
    await expect(svc.deposit(floor(), 'cos', { title: 'x' }, async () => 0)).rejects.toThrow(/mandate/);
    await expect(svc.deposit(floor(), 'away', { title: 'x' }, async () => 0)).rejects.toThrow(/out of office/);
  });
});

describe('the language a chief writes in', () => {
  it('is the ticket\'s, told by its words: English, French, or unsure', () => {
    expect(ticketLanguage('Ticket #19: Add private notes to a booking\n\nDescription:\nAgents want to keep notes on a booking.')).toBe('English');
    expect(ticketLanguage('Ticket #3: Ajouter des notes privées à une réservation\n\nLes agents veulent garder des notes sur la réservation.')).toBe('French');
    expect(ticketLanguage('Ticket #4: CSV')).toBeNull();
  });
});

describe('piste 4: the workbench', () => {
  it('each persona speaks in turn, the chief writes the synthesis, splits it, and lets the ticket go', async () => {
    await boot([zone('bench', 0, 0, { bench: { personas: ['pm', 'dev'] } }), chief('cos', 20, 10, { cover: { floor: true } })]);
    await engine.transfer('t1', { machineId: 'bench' });
    agentAnswers.push({ contribution: 'Users want CSV.' }, { contribution: 'Two endpoints.' }, { summary: 'Agreed: CSV export.', tickets: [{ title: 'API endpoint', description: 'GET /export' }, { title: 'Button', description: 'In the menu' }] });
    await tickChief(); await settle();
    expect(agentCalls.map((c) => c.persona)).toEqual(['pm', 'dev', 'cos']);
    expect(agentCalls[1]!.brief).toContain('Users want CSV.');
    expect(posts.map((p) => p.author)).toEqual(['Atelier → pm', 'Atelier → dev', 'Chief → cos']);
    expect(created.map((c) => c.title)).toEqual(['API endpoint', 'Button']);
    const [c] = await store.listChiefCases({ kind: 'atelier' });
    expect(c).toMatchObject({ status: 'done', costUsd: 0.06 });
    expect(engine.snapshot().tickets.find((t) => t.ticketId === 't1')!.released).toBe(true);
    const r = await svc.receipt(floor(), 't1', async () => 0.5);
    expect(r).toMatchObject({ chiefUsd: 0.06, byChief: [{ kind: 'atelier', chief: 'cos', status: 'done', what: 'workbench (pm, dev)' }] });
    expect(r.costUsd).toBeCloseTo(0.56);
  });
});

describe('piste 6: Kaizen', () => {
  it('a station where tickets wait in line gets a proposal of one more place; accepted, its capacity grows', async () => {
    await boot([zone('in', 0, 1, { release: 'auto' }), arm('a0', 2, 1, 0), belt('b1', 3, 1), belt('b2', 4, 1), belt('b3', 5, 1), arm('a1', 6, 1, 0), station('build', 7, 0, { cap: 1 }), chief('cos', 20, 10, { cover: { floor: true } })]);
    for (const id of ['t1', 't2', 't3', 'u4']) { infos.set(id, info(id)); await engine.transfer(id, { machineId: 'in' }); }
    await run(12);
    expect(engine.backlog('build')).toBeGreaterThanOrEqual(2);
    const [p] = await svc.kaizen('default');
    expect(p).toMatchObject({ kind: 'proposal', status: 'open', payload: expect.objectContaining({ type: 'capacity', from: 1, to: 2 }) });
    expect(svc.view(floor()).proposals[0]).toMatchObject({ type: 'capacity', machineId: 'build', ghost: { cap: 2 } });
    await svc.decideProposal(p!.id, true);
    expect((engine.layout().machines.find((m) => m.id === 'build') as StationSpec).cap).toBe(2);
  });
  it('tickets waiting in a zone that feeds a full station straight count as its line too', async () => {
    await boot([zone('in', 0, 0, { release: 'auto' }), arm('a1', 2, 1, 0), station('build', 3, 0, { cap: 1 }), chief('cos', 20, 10, { cover: { floor: true } })]);
    for (const id of ['t1', 't2', 't3', 'u4']) { infos.set(id, info(id)); await engine.transfer(id, { machineId: 'in' }); }
    await run(6);
    expect(engine.backlog('build')).toBe(3);
    const [p] = await svc.kaizen('default');
    expect(p).toMatchObject({ payload: expect.objectContaining({ type: 'capacity', from: 1, to: 2 }) });
  });
  it('a variant on trial takes its share of runs, named apart; adopted, it becomes the station', async () => {
    await boot([station('build', 0, 0, { prompt: 'Old', variant: { prompt: 'New', share: 0.5 } }), chief('cos', 20, 10)]);
    draw = 0.2;
    await engine.transfer('t1', { machineId: 'build' }); await run(0.5);
    expect([...store.runs.values()][0]!.machineName).toBe('build · B');
    draw = 0.8;
    await engine.transfer('t2', { machineId: 'build' }); await run(0.5);
    expect([...store.runs.values()].map((r) => r.machineName).sort()).toEqual(['build', 'build · B']);
    await svc.endTrial('default', 'build', true);
    expect(engine.layout().machines.find((m) => m.id === 'build')).toMatchObject({ prompt: 'New' });
    expect((engine.layout().machines.find((m) => m.id === 'build') as StationSpec).variant).toBeUndefined();
  });
});

describe('a restart', () => {
  it('closes the cases a restart cut while they were thinking, and takes their ticket up again', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]));
    const runId = engine.ticketStates().find((t) => t.ticketId === 't1')!.runId;
    await store.saveChiefCase({ id: 'k1', floorId: 'default', chiefId: 'cos', chiefName: 'cos', kind: 'andon', ticketId: 't1', machineId: 'build', status: 'thinking', payload: { runId }, costUsd: null, executionId: null, createdAt: new Date(clock).toISOString(), updatedAt: new Date(clock).toISOString() });
    expect(await svc.sweep()).toBe(1);
    expect(await store.getChiefCase('k1')).toMatchObject({ status: 'failed', payload: expect.objectContaining({ error: 'interrupted by a server restart' }) });
    agentAnswers.push({ decision: 'answer', answer: 'SQLite', why: 'on record', confidence: 0.9 });
    await tickChief(); await settle();
    expect((await store.listChiefCases({ ticketId: 't1', kind: 'andon' })).map((c) => c.status).sort()).toEqual(['answered', 'failed']);
  });
});

describe('the switch', () => {
  it('with the mode off, a covered floor runs exactly as a floor without chiefs', async () => {
    const trace = async (withChief: boolean, on: boolean) => {
      store = new MemoryStore(); posts = []; decisions = []; agentCalls = []; pending = [];
      await boot([station('gate', 0, 0, { exec: 'human_gate', outcomes: ['approve', 'reject'], delegate: { level: 'delegated' } }), arm('a1', 3, 1, 0), belt('b1', 4, 1), exit('out', 5, 1), ...(withChief ? [chief('cos', 20, 10, { cover: { floor: true } })] : [])], on);
      await engine.transfer('t1', { machineId: 'gate' });
      agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
      await tickChief(); await run(1);
      return { where: where('t1'), decisions: decisions.length, calls: agentCalls.length };
    };
    const without = await trace(false, false), off = await trace(true, false);
    expect(off).toEqual(without);
    expect(off).toEqual({ where: 'gate:review', decisions: 0, calls: 0 });
    const on = await trace(true, true);
    expect(on.decisions).toBe(1);
  });
});

describe('one switch per feature', () => {
  const gated = (): MachineSpec[] => [station('gate', 0, 0, { exec: 'human_gate', outcomes: ['approve', 'reject'], delegate: { level: 'delegated' } }), arm('a1', 3, 1, 0), belt('b1', 4, 1), exit('out', 5, 1), chief('cos', 20, 10, { cover: { floor: true } })];
  it('with the mode on and no feature on, no chief does anything', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]), 't1', {});
    agentAnswers.push({ decision: 'answer', answer: 'SQLite', why: 'x', confidence: 0.9 });
    await tickChief();
    expect(agentCalls).toHaveLength(0);
    expect(where('t1')).toBe('build:question');
    expect(svc.view(floor())).toMatchObject({ on: true, features: { andon: false, gates: false, multi: false } });
    expect(Object.values(svc.view(floor()).deciders).every((d) => d.who === 'you')).toBe(true);
  });
  it('Andon alone: the chief answers the questions and leaves the gates to the human', async () => {
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]), 't1', { andon: true });
    agentAnswers.push({ decision: 'answer', answer: 'SQLite', why: 'x', confidence: 0.9 });
    await tickChief();
    expect(posts[0]).toMatchObject({ author: 'Chief → cos' });
    store = new MemoryStore(); decisions = []; agentCalls = [];
    await boot(gated(), true, { andon: true });
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
    await tickChief(); await run(1);
    expect({ where: where('t1'), decisions: decisions.length, calls: agentCalls.length }).toEqual({ where: 'gate:review', decisions: 0, calls: 0 });
    expect(svc.view(floor()).deciders['gate']).toEqual({ who: 'you' });
  });
  it('the gates alone: the chief decides where it is delegated, and leaves the questions to the human', async () => {
    await boot(gated(), true, { gates: true });
    await engine.transfer('t1', { machineId: 'gate' });
    agentAnswers.push({ outcome: 'approve', why: 'ok', confidence: 0.9 });
    await tickChief(); await run(1);
    expect(decisions).toHaveLength(1);
    await question(lane([chief('cos', 20, 10, { cover: { floor: true } })]), 't2', { gates: true });
    await tickChief();
    expect(agentCalls.filter((c) => c.name.includes('Andon'))).toHaveLength(0);
    expect(where('t2')).toBe('build:question');
  });
  it('receipt, workbench, handover and Kaizen off: what they would do is refused, said rather than done', async () => {
    await boot([zone('in', 0, 0, { inbound: true }), chief('cos', 20, 10, { cover: { floor: true } })], true, { andon: true });
    await expect(svc.deposit(floor(), 'cos', { title: 'x' }, async () => 0)).rejects.toThrow(/"receipt" feature is off/);
    for (const f of ['atelier', 'handover', 'kaizen'] as const) expect(() => svc.need(f)).toThrow(new RegExp(`"${f}" feature is off`));
    expect(await svc.kaizen('default')).toEqual([]);
    store = new MemoryStore();
    await boot([zone('in', 0, 0, { inbound: true }), chief('cos', 20, 10, { cover: { floor: true } })], false, ALL);
    expect(() => svc.need('receipt')).toThrow(/chief mode is off/);
  });
  it('Kaizen off: a variant on trial takes no run, the station runs as it is', async () => {
    await boot([station('build', 0, 0, { prompt: 'Old', variant: { prompt: 'New', share: 0.5 } }), chief('cos', 20, 10)], true, { andon: true });
    draw = 0.2;
    await engine.transfer('t1', { machineId: 'build' }); await run(0.5);
    expect([...store.runs.values()][0]!.machineName).toBe('build');
  });
  it('several chiefs off: the first chief placed is the only one that acts, the others are idle', async () => {
    const two = lane([chief('first', 20, 10, { cover: { floor: true } }), chief('second', 20, 14, { cover: { stations: ['build'] } })]);
    await question(two, 't1', { andon: true });
    agentAnswers.push({ decision: 'answer', answer: 'SQLite', why: 'x', confidence: 0.9 });
    await tickChief();
    expect(posts[0]).toMatchObject({ author: 'Chief → first' });
    expect(svc.view(floor()).chiefs.map((c) => [c.id, c.idle])).toEqual([['first', false], ['second', true]]);
    await question(two, 't2', { andon: true, multi: true });
    agentAnswers.push({ decision: 'answer', answer: 'SQLite', why: 'x', confidence: 0.9 });
    await tickChief();
    expect(posts[0]).toMatchObject({ author: 'Chief → second' });
    expect(svc.view(floor()).chiefs.every((c) => !c.idle)).toBe(true);
  });
  it('the features are kept on the floor: those on, and nothing for the rest', async () => {
    await boot([], true, { andon: true, nope: true, gates: false } as ChiefFeatures);
    expect(engine.identity().settings.chiefFeatures).toEqual({ andon: true });
    await engine.setSettings({ chiefFeatures: {} });
    expect(engine.identity().settings.chiefFeatures).toBeUndefined();
  });
});
