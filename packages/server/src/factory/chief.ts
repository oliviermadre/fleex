import { randomUUID } from 'node:crypto';
import type { WorkflowStep } from '@fleex/shared';
import type { FactoryEngine } from './engine.js';
import { VARIANT_SUFFIX } from './engine.js';
import { FactoryError } from './engine.js';
import type { AgentRunResult } from './station-runner.js';
import type { ChiefStorePort } from './factory-store.port.js';
import type { FactoryStats } from './stats.js';
import { needs, type Need } from './operate.js';
import { dispatch, describeChoice } from './dispatch.js';
import { coverOf, deciders, levelOf, coveredBy, type Decider } from './chief-layout.js';
import { CHIEF_FEATURES, RUNS, type ChiefCaseKind, type ChiefFeature, type ChiefFeatures, type FactoryLayout, type ChiefCaseRow, type ChiefCaseStatus, type ChiefSpec, type DelegationLevel, type DispatchRule, type FactoryRunRow, type MachineSpec, type StationSpec, type ZoneSpec } from './types.js';

/**
 * The chiefs of the factory: what a chief does, where it covers, when the chief mode is on.
 *
 * A chief never moves a ticket. It acts where the ticket stands:
 * - Andon (piste 1): an agent asked a question in a station it covers. It answers in the thread (then the station
 *   runs again, as after a human's answer), prepares a draft for the human to send, or passes it to the human.
 * - Gates (piste 2): at a gate delegated to it, it watches in shadow, decides a share, decides all, or applies the
 *   rules it learnt. What it decides is signed with its name, and can be contested (the gate goes down a rung).
 * - Atelier (piste 4): a ticket entering a workbench zone is read by several personas in turn, then the chief writes
 *   the synthesis and splits it into tickets.
 * - Kaizen (piste 6): it reads the floor's stats and proposes a capacity, a variant of a prompt on trial, a rung up the
 *   ladder. Nothing changes until the human accepts.
 * - Deposit (piste 7): something handed to it becomes a ticket on its desk, with a receipt (piste 3).
 *
 * Off (the factory-wide switch, or a chief out of office), it does nothing at all: the floor behaves as before chiefs.
 * Everything it does is a case in its registry (`factory_chief_cases`): what makes precedents, the handover (piste 5)
 * and the scorecard.
 */

/** One floor, as the chiefs see it. */
export interface ChiefFloor {
  id: string; name: string; engine: FactoryEngine;
  stats(days: number): Promise<FactoryStats>;
  runsByTicket(ticketId: string): Promise<FactoryRunRow[]>;
  recentRuns(machineId: string, limit: number): Promise<FactoryRunRow[]>;
}
export interface ThreadComment { authorType: 'user' | 'agent'; author: string; body: string; at: string }
export interface ChiefDeps {
  store: ChiefStorePort;
  floors(): ChiefFloor[];
  /** The Factory is on and loaded: the chiefs may look. Whether the chief mode is on is read on the floors. */
  ready(): boolean;
  runAgent(run: { runId: string; name: string; persona: string; model: string | null; prompt: string; heading: string; brief: string; repos: string[]; boardId?: string; outputSchema: NonNullable<WorkflowStep['outputSchema']> }, started: (executionId: string) => void): Promise<AgentRunResult>;
  executionCost(executionId: string): Promise<number | null>;
  /** What a ticket says: its fields, and its thread, the oldest first. */
  readTicket(ticketId: string): Promise<{ id: string; displayId: number; title: string; description: string; boardId: string; type: string; priority: string; comments: ThreadComment[]; deliverables?: { type: string; title: string; content: string; at: string }[] } | null>;
  /** Write in a ticket's thread: as an agent (no station runs on it), or as the human (it counts as their answer). */
  post(ticketId: string, author: { type: 'agent' | 'user'; name: string }, body: string): Promise<void>;
  humanName(): string;
  createTicket(input: { boardId: string; title: string; description: string; tags: string[]; type?: string; priority?: string; author: string }): Promise<{ id: string; displayId: number }>;
  defaultBoard(): Promise<string | null>;
  personaExists(name: string): Promise<boolean>;
  logger: { warn(msg: string, meta?: Record<string, unknown>): void; info(msg: string, meta?: Record<string, unknown>): void };
  now?: () => number;
  random?: () => number;
}

const ANDON_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['answer', 'prepare', 'pass'], description: 'answer: you can answer for the human; prepare: draft an answer the human should check; pass: only the human can answer (taste, money, people, risk, missing facts).' },
    answer: { type: 'string', description: 'The answer to the agent\'s question, written as the human would write it in the thread. Empty when you pass.' },
    why: { type: 'string', description: 'One sentence: why you can answer, or why the human must.' },
    confidence: { type: 'number', description: 'From 0 to 1: how sure you are the human would answer the same.' },
  },
  required: ['decision', 'answer', 'why', 'confidence'],
} as const;

const gateSchema = (outcomes: string[]): NonNullable<WorkflowStep['outputSchema']> => ({
  type: 'object' as const,
  properties: {
    outcome: { type: 'string', enum: outcomes, description: 'The decision you take at this gate.' },
    why: { type: 'string', description: 'One or two sentences the human can check: why this decision.' },
    confidence: { type: 'number', description: 'From 0 to 1: how sure you are the human would decide the same.' },
  },
  required: ['outcome', 'why', 'confidence'],
} as unknown as NonNullable<WorkflowStep['outputSchema']>);

const BENCH_SCHEMA = { type: 'object', properties: { contribution: { type: 'string', description: 'What you bring to this ticket, from your own role: findings, risks, a proposal. Markdown, at most 300 words.' } }, required: ['contribution'] } as const;
const SYNTHESIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'The synthesis of the workbench, in markdown: what was agreed, what remains open.' },
    tickets: { type: 'array', maxItems: 6, description: 'The work that follows, one ticket each (none when nothing is to be split).', items: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' } }, required: ['title', 'description'] } },
  },
  required: ['summary', 'tickets'],
} as const;
const VARIANT_SCHEMA = { type: 'object', properties: { prompt: { type: 'string', description: 'The improved instructions for the station, whole.' }, why: { type: 'string', description: 'What you changed and why, in two sentences.' } }, required: ['prompt', 'why'] } as const;

/** Two answers from a chief on one ticket at one station: past that, the human answers. */
const MAX_ANSWERS = 2;
/** Chief runs in flight at once, over the factory. */
const MAX_IN_FLIGHT = 3;
/** Below this, an answer is only prepared even by a chief on duty. */
const ANSWER_CONFIDENCE = 0.6;
const DECIDE_CONFIDENCE = 0.7;
const KAIZEN_EVERY_MS = 10 * 60_000;
const TICK_MS = 2_000;
const DAY_MS = 86_400_000;

/** How a chief's run is told to it: its persona and prompt, and how this team wants it to act. */
const FR_WORDS = new Set(['le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'ou', 'que', 'qui', 'dans', 'sur', 'pour', 'par', 'avec', 'sans', 'est', 'sont', 'au', 'aux', 'ce', 'ces', 'cette', 'nous', 'vous', 'pas', 'il', 'elle', 'on']);
const EN_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'for', 'by', 'with', 'to', 'is', 'are', 'that', 'this', 'from', 'at', 'it', 'we', 'they', 'not', 'when', 'their', 'our']);
/** English or French, the two languages a team's tickets mix here, when the words say so clearly; else null. */
export function ticketLanguage(text: string): 'English' | 'French' | null {
  const words = text.toLowerCase().split(/[^a-zà-ÿ']+/).filter(Boolean);
  const fr = words.filter((w) => FR_WORDS.has(w)).length + (text.match(/[éèêàçùâîôû]/gi)?.length ?? 0) / 2, en = words.filter((w) => EN_WORDS.has(w)).length;
  if (fr + en < 2) return null;
  return en >= fr * 2 ? 'English' : fr >= en * 2 ? 'French' : null;
}

function chiefPrompt(chief: ChiefSpec, task: string): string {
  return [
    `You are ${chief.name}, the chief of staff of a team's software factory. You act for the human where they delegated it to you, and only there.`,
    'Never invent facts. When an answer needs taste, money, people, a risk the human did not take before, or something you cannot read here, you pass it to the human.',
    'Write in the language of the ticket title and description, even when the thread, what the stations produced or the house rules use another language (a UI copy rule is about the product, not about you).',
    chief.prompt ? `How this team wants you to act:\n${chief.prompt}` : '',
    task,
  ].filter(Boolean).join('\n\n');
}

const RESTART_CUT = 'interrupted by a server restart';
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && Number.isFinite(Number(v)) ? Number(v) : d);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export interface ChiefView {
  on: boolean;
  /** The features, each on or off (`ChiefFeature`): what the page shows of the chiefs follows them. */
  features: Record<ChiefFeature, boolean>;
  deciders: Record<string, { who: Decider; chief?: string }>;
  /** `idle`: a chief that does not act, several chiefs being off and another placed first. */
  chiefs: { id: string; name: string; duty: string; idle: boolean; covers: string[]; spentToday: number; budget: number | null; overBudget: boolean; gap: string | null; open: number; today: Record<string, number> }[];
  /** Drafts waiting for the human to send, by ticket. */
  drafts: Record<string, { caseId: string; chief: string; answer: string; why: string }>;
  /** What a chief said at a gate it watches, by ticket. */
  shadows: Record<string, { caseId: string; chief: string; outcome: string; why: string }>;
  /** What the chief is busy with now, by ticket. */
  thinking: Record<string, string>;
  /** Variants on trial, by station: how A and B compare so far. */
  trials: Record<string, TrialScore>;
  /** Proposals open on this floor (Kaizen ghosts are drawn from them). */
  proposals: { id: string; type: string; machineId: string | null; title: string; ghost?: { cap?: number } }[];
}
export interface TrialScore { a: ArmScore; b: ArmScore; label: string; share: number }
export interface ArmScore { runs: number; completed: number; questions: number; failed: number; avgMs: number | null }

export class ChiefService {
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Cases being worked on, by key (`<kind>:<ticket>:<run>`): never twice at once. */
  private busy = new Set<string>();
  /** Keys already handled: a question answered is not looked at again. Kept in the registry too. */
  private handled = new Set<string>();
  private inFlight = 0;
  private lastKaizen = 0;
  /** What the views read, refreshed at each tick (the snapshot is synchronous). */
  private cache: { cases: ChiefCaseRow[]; at: number } = { cases: [], at: 0 };
  private loadedKeys = false;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(private readonly deps: ChiefDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.random = deps.random ?? Math.random;
  }

  /** The chief mode, factory-wide: on when the home floor says so (every floor is set at once). */
  isOn(): boolean {
    const floors = this.deps.floors();
    return this.deps.ready() && floors.length > 0 && floors[0]!.engine.identity().settings.chief === true;
  }

  /** The features switched on, factory-wide: the home floor's, as the mode (every floor is set at once). */
  features(): ChiefFeatures {
    const floors = this.deps.floors();
    return floors[0]?.engine.identity().settings.chiefFeatures ?? {};
  }
  /** Whether a feature acts now: the mode is on, and the feature too. */
  has(feature: ChiefFeature): boolean { return this.isOn() && this.features()[feature] === true; }
  /** Refuse what a feature off would do (a route asked for it): said, rather than done. */
  need(feature: ChiefFeature): void { if (!this.has(feature)) throw new FactoryError(!this.isOn() ? 'The chief mode is off' : `The chiefs' "${feature}" feature is off: \`fleex factory chief features --on ${feature}\``); }

  /**
   * The first chief placed in the factory (the home floor first, then the floors in their order): the only one that acts
   * while several chiefs (`multi`) is off.
   */
  private firstChief(): string | null {
    for (const f of this.deps.floors()) { const c = f.engine.layout().machines.find((m) => m.kind === 'chief'); if (c) return c.id; }
    return null;
  }
  /** A floor's layout as the chiefs act on it: without the chiefs that do not act (all but the first, while `multi` is off). */
  layoutOf(f: ChiefFloor): FactoryLayout {
    const layout = f.engine.layout();
    if (this.features().multi === true) return layout;
    const first = this.firstChief();
    return { ...layout, machines: layout.machines.filter((m) => m.kind !== 'chief' || m.id === first) };
  }

  start(): void {
    if (this.timer) return;
    void this.sweep().catch(() => undefined);
    this.timer = setInterval(() => { void this.tick().catch((err) => this.deps.logger.warn('Chief: tick failed', { error: String(err) })); }, TICK_MS);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** At start nothing is in flight: a case still thinking was cut by a restart. It is closed as failed, and its ticket is looked at again. */
  async sweep(): Promise<number> {
    const cut = (await this.deps.store.listChiefCases({ sinceIso: new Date(this.now() - 14 * DAY_MS).toISOString(), limit: 2000 })).filter((c) => c.status === 'thinking' && !this.busy.has(this.keyOf(c)));
    for (const c of cut) { c.status = 'failed'; c.payload['error'] = RESTART_CUT; await this.save(c); }
    return cut.length;
  }

  /** One look at every floor: what a chief can take on now. Exposed for the tests. */
  async tick(): Promise<void> {
    if (!this.deps.ready()) return;
    await this.refresh();
    if (!this.isOn()) return;
    const andon = this.has('andon'), gates = this.has('gates'), atelier = this.has('atelier');
    for (const f of this.deps.floors()) {
      const layout = this.layoutOf(f);
      if (!layout.machines.some((m) => m.kind === 'chief')) continue;
      /* what keeps a chief from acting (a persona missing here), for its dock, before a ticket finds out */
      for (const m of f.engine.layout().machines) if (m.kind === 'chief') await this.gap(m as ChiefSpec);
      for (const t of f.engine.ticketStates()) {
        if (t.item || !t.machineId) continue;
        const m = f.engine.machineSpec(t.machineId);
        if (!m) continue;
        if (andon && t.phase === 'question' && m.kind === 'station' && RUNS.includes(m.exec) && m.andon !== 'human' && !f.engine.hasQuestionArm(m.id)) this.launch(`andon:${t.ticketId}:${t.runId}`, () => this.andon(f, m, t.ticketId, t.runId ?? ''));
        else if (gates && t.phase === 'review' && m.kind === 'station' && m.exec === 'human_gate' && levelOf(m) !== 'manual') this.launch(`gate:${t.ticketId}:${t.runId}`, () => this.gate(f, m, t.ticketId, t.runId ?? ''));
        else if (atelier && t.phase === 'zone' && m.kind === 'zone' && m.bench && !this.benchDone(t.ticketId, m.id)) this.launch(`atelier:${t.ticketId}:${m.id}`, () => this.bench(f, m, t.ticketId));
      }
    }
    if ((this.has('kaizen') || gates) && this.now() - this.lastKaizen > KAIZEN_EVERY_MS) { this.lastKaizen = this.now(); for (const f of this.deps.floors()) void this.kaizen(f.id).catch(() => undefined); }
  }

  /** Read the registry again: what the views and the next decisions see. */
  async refresh(): Promise<void> {
    const since = new Date(this.now() - 14 * DAY_MS).toISOString();
    const cases = await this.deps.store.listChiefCases({ sinceIso: since, limit: 2000 }).catch(() => this.cache.cases);
    this.cache = { cases, at: this.now() };
    if (!this.loadedKeys) {
      this.loadedKeys = true;
      /* a case a restart cut is taken up again (`sweep`), as if it had never started */
      for (const c of cases) if (c.ticketId && c.status !== 'thinking' && c.payload['error'] !== RESTART_CUT) this.handled.add(this.keyOf(c));
    }
  }

  private keyOf(c: ChiefCaseRow): string {
    if (c.kind === 'atelier') return `atelier:${c.ticketId}:${c.machineId}`;
    return `${c.kind}:${c.ticketId}:${text(c.payload['runId'])}`;
  }

  private benchDone(ticketId: string, zoneId: string): boolean {
    return this.handled.has(`atelier:${ticketId}:${zoneId}`) || this.cache.cases.some((c) => c.kind === 'atelier' && c.ticketId === ticketId && c.machineId === zoneId && c.status !== 'thinking' && c.payload['error'] !== RESTART_CUT);
  }

  private launch(key: string, fn: () => Promise<void>): void {
    if (this.busy.has(key) || this.handled.has(key) || this.inFlight >= MAX_IN_FLIGHT) return;
    this.busy.add(key); this.inFlight++;
    void fn().catch((err) => this.deps.logger.warn('Chief: a case failed', { key, error: String(err) }))
      .finally(() => { this.busy.delete(key); this.handled.add(key); this.inFlight--; });
  }

  /** What a chief spent since midnight (UTC), from its cases. */
  spentToday(chiefId: string): number {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    return this.cache.cases.filter((c) => c.chiefId === chiefId && c.createdAt.slice(0, 10) === day).reduce((s, c) => s + (c.costUsd ?? 0), 0);
  }
  private overBudget(chief: ChiefSpec): boolean { return !!chief.budgetUsdPerDay && this.spentToday(chief.id) >= chief.budgetUsdPerDay; }

  private async save(c: ChiefCaseRow): Promise<void> {
    c.updatedAt = new Date(this.now()).toISOString();
    await this.deps.store.saveChiefCase(c);
    const i = this.cache.cases.findIndex((x) => x.id === c.id);
    if (i >= 0) this.cache.cases[i] = c; else this.cache.cases.unshift(c);
  }
  private open(floorId: string, chief: ChiefSpec, kind: ChiefCaseKind, ticketId: string | null, machineId: string | null, status: ChiefCaseStatus, payload: Record<string, unknown>): ChiefCaseRow {
    const at = new Date(this.now()).toISOString();
    return { id: randomUUID(), floorId, chiefId: chief.id, chiefName: chief.name ?? 'Chief', kind, ticketId, machineId, status, payload, costUsd: null, executionId: null, createdAt: at, updatedAt: at };
  }

  /** Run a chief's agent, its cost counted on the case. Null when it could not run. */
  private async think(chief: ChiefSpec, c: ChiefCaseRow, name: string, task: string, brief: string, heading: string, schema: NonNullable<WorkflowStep['outputSchema']>, boardId?: string): Promise<Record<string, unknown> | null> {
    /* said last (the step instructions come after the brief in the composed prompt), where it weighs most: a plan in French
       (a UI copy rule) and French precedents otherwise drag the chief into French on an English ticket */
    const title = /^Ticket #\d+: (.+?)(?: \(type [^)]*\))?$/m.exec(brief)?.[1];
    const head = brief.split(/\n\n(?:The gate|How this gate|The thread|What the stations|Said at the workbench|What the workbench|The question)/)[0] ?? '';
    const lang = ticketLanguage(head);
    const prompt = chiefPrompt(chief, task) + (lang ? `\n\nThe ticket is written in ${lang}: write every field of your answer in ${lang}, whatever the language of the brief.`
      : title ? `\n\nWrite every field of your answer in the language of this ticket title, whatever the language of the brief: "${clip(title, 160)}".` : '');
    const res = await this.deps.runAgent({
      runId: randomUUID(), name, persona: chief.persona!, model: chief.model ?? null, prompt, heading, brief, repos: [],
      ...(boardId ? { boardId } : {}), outputSchema: schema,
    }, (executionId) => { c.executionId = executionId; });
    c.executionId = res.executionId ?? c.executionId;
    if (c.executionId) c.costUsd = (c.costUsd ?? 0) + ((await this.deps.executionCost(c.executionId).catch(() => null)) ?? 0);
    if (res.status !== 'completed') { c.payload['error'] = res.error ?? 'the run failed'; return null; }
    return res.fields;
  }

  private gaps = new Map<string, string | null>();
  private async gap(chief: ChiefSpec): Promise<string | null> {
    const gap = !chief.persona ? 'no persona' : !(await this.deps.personaExists(chief.persona).catch(() => false)) ? `no persona "${chief.persona}" here` : null;
    this.gaps.set(chief.id, gap);
    return gap;
  }

  /** The thread, then what the stations produced (a plan, a spec…: deliverables, not comments), the latest of each type. */
  private threadText(t: NonNullable<Awaited<ReturnType<ChiefDeps['readTicket']>>>, last = 14): string {
    const thread = t.comments.slice(-last).map((c) => `— ${c.author} (${c.authorType}, ${c.at}):\n${clip(c.body, 2500)}`).join('\n\n');
    const latest = new Map<string, { type: string; title: string; content: string; at: string }>();
    for (const d of [...(t.deliverables ?? [])].sort((a, b) => a.at.localeCompare(b.at))) latest.set(d.type, d);
    const made = [...latest.values()].slice(-4).map((d) => `— Deliverable "${d.title}" (${d.type}, ${d.at}):\n${clip(d.content, 4000)}`).join('\n\n');
    return made ? `${thread}\n\nWhat the stations produced on this ticket:\n\n${made}` : thread;
  }

  // ---------- piste 1: Andon ----------

  /** Precedents: how this station's questions were settled before (the human's answer when they replaced the chief's). */
  precedents(machineId: string, ticketId: string, n = 4): { question: string; answer: string; by: string }[] {
    return this.cache.cases
      .filter((c) => c.kind === 'andon' && c.machineId === machineId && c.ticketId !== ticketId && ['answered', 'sent', 'replaced'].includes(c.status))
      .slice(0, n)
      .map((c) => ({ question: clip(text(c.payload['question']), 600), answer: clip(c.status === 'replaced' ? text(c.payload['human']) : text(c.payload['answer']), 600), by: c.status === 'replaced' ? 'the human (who replaced the chief\'s draft)' : c.status === 'sent' ? 'the chief, sent by the human' : 'the chief' }));
  }

  private async andon(f: ChiefFloor, station: StationSpec, ticketId: string, runId: string): Promise<void> {
    if (station.andon === 'human') return;
    const layout = this.layoutOf(f), cov = coverOf(layout, station.id, 'andon');
    const chief = cov.chief;
    if (!chief) return;
    const ticket = await this.deps.readTicket(ticketId);
    if (!ticket) return;
    const questionComment = [...ticket.comments].reverse().find((c) => c.authorType === 'agent' && c.author.includes(station.name || 'Station'));
    const question = questionComment?.body ?? '';
    const c = this.open(f.id, chief, 'andon', ticketId, station.id, 'thinking', { runId, station: station.name, question: clip(question, 4000), cover: cov.by, area: cov.area ?? null, ticket: `#${ticket.displayId} ${ticket.title}` });
    const answered = this.cache.cases.filter((x) => x.kind === 'andon' && x.ticketId === ticketId && x.machineId === station.id && x.status === 'answered').length;
    const why = answered >= MAX_ANSWERS ? `it already answered ${MAX_ANSWERS} times on this ticket here` : this.overBudget(chief) ? `its budget of $${chief.budgetUsdPerDay} for the day is spent` : await this.gap(chief);
    if (why) {
      c.status = 'passed'; c.payload['why'] = why; await this.save(c);
      f.engine.setNote(ticketId, `${chief.name} passed it to you: ${why}`);
      return;
    }
    await this.save(c);
    f.engine.setNote(ticketId, `${chief.name} is reading the question…`);
    const precedents = this.precedents(station.id, ticketId);
    const brief = [
      `Ticket #${ticket.displayId}: ${ticket.title} (type ${ticket.type || 'none'}, priority ${ticket.priority || 'none'})`,
      ticket.description ? `Description:\n${clip(ticket.description, 4000)}` : '',
      `The station "${station.name}" (persona ${station.ref ?? '?'}) stopped and asked the human a question in the thread. Its question:\n${clip(question, 4000) || '(not found in the thread: read the thread)'}`,
      station.prompt ? `What the station is told to do:\n${clip(station.prompt, 2000)}` : '',
      precedents.length ? `How this station's questions were answered before (precedents):\n${precedents.map((p, i) => `${i + 1}. Q: ${p.question}\n   A (${p.by}): ${p.answer}`).join('\n')}` : '',
      `The thread, latest last:\n${this.threadText(ticket)}`,
    ].filter(Boolean).join('\n\n');
    const out = await this.think(chief, c, `${chief.name} · Andon`, 'An agent of the factory stopped to ask the human a question. Decide whether you can answer it for them. Answer only from what the ticket, the thread and the precedents say.', brief, `Andon: #${ticket.displayId} ${ticket.title}`, ANDON_SCHEMA as unknown as NonNullable<WorkflowStep['outputSchema']>, ticket.boardId);
    /* the ticket may have moved on while it thought (the human answered first): it is told, not acted on */
    const still = f.engine.ticketStates().find((t) => t.ticketId === ticketId);
    const stillHere = !!still && still.machineId === station.id && still.phase === 'question' && still.runId === runId;
    if (!out) { c.status = 'failed'; await this.save(c); if (stillHere) f.engine.setNote(ticketId, `${chief.name} could not read it: ${text(c.payload['error'])}`); return; }
    const decision = text(out['decision']), answer = text(out['answer']).trim(), reason = text(out['why']).trim(), confidence = Math.max(0, Math.min(1, num(out['confidence'], 0)));
    Object.assign(c.payload, { decision, answer, why: reason, confidence });
    if (!stillHere) { c.status = c.payload['human'] ? (same(text(c.payload['human']), answer) ? 'sent' : 'replaced') : 'passed'; c.payload['late'] = true; await this.save(c); return; }
    if (decision === 'pass' || !answer) {
      c.status = 'passed'; await this.save(c);
      f.engine.setNote(ticketId, `${chief.name} passed it to you: ${reason}`);
      return;
    }
    const acts = chief.duty === 'on' && decision === 'answer' && confidence >= ANSWER_CONFIDENCE;
    if (!acts) {
      c.status = 'draft'; await this.save(c);
      f.engine.setNote(ticketId, `${chief.name} prepared an answer: send it, change it, or write yours`);
      return;
    }
    await this.deps.post(ticketId, { type: 'agent', name: `Chief → ${chief.name}` }, `${answer}\n\n_${chief.name} answered for you (${Math.round(confidence * 100)}% sure): ${reason} · contest it from the floor if it is wrong._`);
    c.status = 'answered'; await this.save(c);
    await f.engine.putBack(ticketId, 'again').catch((err) => this.deps.logger.warn('Chief: could not give the ticket back to its station', { ticketId, error: String(err) }));
  }

  /** The human wrote in a ticket's thread: a draft or a pass of a chief is settled by it (sent as is, or replaced). */
  async humanWrote(ticketId: string, body: string): Promise<void> {
    await this.refresh();
    const open = this.cache.cases.find((c) => c.kind === 'andon' && c.ticketId === ticketId && (c.status === 'draft' || c.status === 'passed' || c.status === 'thinking'));
    if (!open) return;
    open.payload['human'] = clip(body, 4000);
    if (open.status === 'thinking') { await this.save(open); return; }
    open.status = open.status === 'draft' && same(body, text(open.payload['answer'])) ? 'sent' : 'replaced';
    await this.save(open);
  }

  /** The human sends a chief's draft (as it is, or edited): it is posted in their name, and counts as their answer. */
  async sendDraft(caseId: string, edited?: string): Promise<ChiefCaseRow> {
    const c = await this.deps.store.getChiefCase(caseId);
    if (!c || c.kind !== 'andon' || c.status !== 'draft' || !c.ticketId) throw new FactoryError('This draft cannot be sent any more');
    const body = edited?.trim() || text(c.payload['answer']);
    if (!body) throw new FactoryError('The draft is empty');
    await this.deps.post(c.ticketId, { type: 'user', name: this.deps.humanName() }, body);
    /* the post wakes the station (as any answer of theirs), and `humanWrote` settles the case; settled here too, should it not */
    const fresh = (await this.deps.store.getChiefCase(caseId)) ?? c;
    if (fresh.status === 'draft') { fresh.status = same(body, text(c.payload['answer'])) ? 'sent' : 'replaced'; fresh.payload['human'] = body; await this.save(fresh); }
    return fresh;
  }

  // ---------- piste 2: the delegation ladder ----------

  private async gate(f: ChiefFloor, gate: StationSpec, ticketId: string, runId: string): Promise<void> {
    const layout = this.layoutOf(f), cov = coverOf(layout, gate.id, 'gates'), chief = cov.chief;
    if (!chief) return;
    const level = levelOf(gate);
    const state = f.engine.ticketStates().find((t) => t.ticketId === ticketId);
    const info = state?.info ?? null;
    const c = this.open(f.id, chief, 'gate', ticketId, gate.id, 'thinking', { runId, gate: gate.name, level, type: info?.type ?? '', priority: info?.priority ?? '', ticket: info ? `#${info.displayId} ${info.title}` : ticketId });
    /* the rule rung: what it learnt, with no agent; a ticket no rule takes is the human's */
    if (level === 'rule') {
      const rules = gate.delegate?.rules ?? [];
      const hit = dispatch(rules, '', info, '');
      if (hit.rule < 0 || chief.duty !== 'on') {
        c.status = 'deferred'; c.payload['why'] = hit.rule < 0 ? 'no rule it learnt takes this ticket' : `${chief.name} only prepares`; await this.save(c);
        f.engine.setNote(ticketId, `${chief.name}: ${text(c.payload['why'])}, you decide`);
        return;
      }
      Object.assign(c.payload, { outcome: hit.to, why: describeChoice(rules, hit.rule), viaRule: true, confidence: 1 });
      c.status = 'decided'; await this.save(c);
      await f.engine.resolveGate(ticketId, hit.to, `By rule: ${describeChoice(rules, hit.rule)}`, chief.name);
      return;
    }
    /* who decides this one: the human (the chief watches), or the chief */
    /* sampled: `sample` is the share the human checks; the chief decides the rest */
    const chiefDecides = chief.duty === 'on' && !this.overBudget(chief) && (level === 'delegated' || (level === 'sampled' && this.random() >= (gate.delegate?.sample ?? 0.3)));
    if (chiefDecides && info?.priority === 'urgent') {
      c.status = 'deferred'; c.payload['why'] = 'an urgent ticket stays yours'; await this.save(c);
      f.engine.setNote(ticketId, `${chief.name} leaves it to you: urgent`);
      return;
    }
    const gap = await this.gap(chief);
    if (gap) { c.status = 'deferred'; c.payload['why'] = gap; await this.save(c); f.engine.setNote(ticketId, `${chief.name} cannot read it (${gap}): you decide`); return; }
    await this.save(c);
    f.engine.setNote(ticketId, chiefDecides ? `${chief.name} is deciding…` : `${chief.name} is reading it (it watches, you decide)`);
    const ticket = await this.deps.readTicket(ticketId);
    const past = this.cache.cases.filter((x) => x.kind === 'gate' && x.machineId === gate.id && ['agreed', 'disagreed', 'decided'].includes(x.status)).slice(0, 6);
    const brief = [
      ticket ? `Ticket #${ticket.displayId}: ${ticket.title} (type ${ticket.type || 'none'}, priority ${ticket.priority || 'none'})` : '',
      ticket?.description ? `Description:\n${clip(ticket.description, 4000)}` : '',
      `The gate "${gate.name}" decides between: ${gate.outcomes.join(', ')}.${gate.prompt ? `\nWhat the gate checks:\n${clip(gate.prompt, 1500)}` : ''}`,
      past.length ? `How this gate decided before:\n${past.map((p) => `- ${text(p.payload['ticket'])}: ${p.status === 'disagreed' ? `${text(p.payload['human'])} (the human; you had said ${text(p.payload['outcome'])})` : text(p.payload['human']) || text(p.payload['outcome'])}`).join('\n')}` : '',
      ticket ? `The thread, latest last:\n${this.threadText(ticket)}` : '',
    ].filter(Boolean).join('\n\n');
    const out = await this.think(chief, c, `${chief.name} · Gate`, `A ticket waits at the gate "${gate.name}". Say what you would decide, as the human would.`, brief, `Gate: ${gate.name}`, gateSchema(gate.outcomes), ticket?.boardId);
    if (!out) { c.status = 'failed'; await this.save(c); return; }
    const outcome = gate.outcomes.includes(text(out['outcome'])) ? text(out['outcome']) : gate.outcomes[0]!, why = text(out['why']).trim(), confidence = Math.max(0, Math.min(1, num(out['confidence'])));
    Object.assign(c.payload, { outcome, why, confidence });
    const still = f.engine.ticketStates().find((t) => t.ticketId === ticketId);
    const stillHere = !!still && still.machineId === gate.id && still.phase === 'review' && still.runId === runId;
    if (!stillHere) {
      /* the human decided while it thought: that is the lesson */
      const human = text(c.payload['human']);
      c.status = human ? (human === outcome ? 'agreed' : 'disagreed') : 'shadow'; await this.save(c);
      if (human) await this.propose(f, gate);
      return;
    }
    if (chiefDecides && confidence >= DECIDE_CONFIDENCE) {
      c.status = 'decided'; await this.save(c);
      await f.engine.resolveGate(ticketId, outcome, `${why} (${Math.round(confidence * 100)}% sure)`, chief.name);
      /* ten decisions without a contest may have earned the rule rung */
      await this.propose(f, gate);
      return;
    }
    c.status = 'shadow';
    if (chiefDecides) c.payload['unsure'] = true;
    await this.save(c);
    f.engine.setNote(ticketId, `${chief.name} would say “${outcome}”${chiefDecides ? ' but is not sure enough: you decide' : ''}: ${clip(why, 160)}`);
  }

  /** A gate was decided. By the human: what a chief watching said is compared. By the chief: nothing more to learn. */
  async gateResolved(e: { floorId: string; ticketId: string; machineId: string; outcome: string; by: string | null }): Promise<void> {
    if (e.by) return;
    await this.refresh();
    const c = this.cache.cases.find((x) => x.kind === 'gate' && x.ticketId === e.ticketId && x.machineId === e.machineId && (x.status === 'shadow' || x.status === 'thinking' || x.status === 'deferred'));
    if (!c) return;
    c.payload['human'] = e.outcome;
    if (c.status === 'shadow') c.status = text(c.payload['outcome']) === e.outcome ? 'agreed' : 'disagreed';
    await this.save(c);
    const f = this.deps.floors().find((x) => x.id === e.floorId), gate = f?.engine.machineSpec(e.machineId);
    if (f && gate?.kind === 'station') await this.propose(f, gate);
  }

  /** How a gate's chief has done: agreement with the human, decisions taken, contests. */
  ladder(machineId: string): { compared: number; agreed: number; rate: number | null; decided: number; contested: number; deferred: number } {
    const cases = this.cache.cases.filter((c) => c.kind === 'gate' && c.machineId === machineId);
    const compared = cases.filter((c) => c.status === 'agreed' || c.status === 'disagreed').length, agreed = cases.filter((c) => c.status === 'agreed').length;
    return { compared, agreed, rate: compared ? agreed / compared : null, decided: cases.filter((c) => c.status === 'decided').length, contested: cases.filter((c) => c.status === 'contested').length, deferred: cases.filter((c) => c.status === 'deferred').length };
  }

  /** The rules a gate's history would make: per ticket type, when three cases at least all ended the same way. */
  deriveRules(machineId: string, outcomes: string[]): DispatchRule[] {
    const byType = new Map<string, string[]>();
    for (const c of this.cache.cases) {
      if (c.kind !== 'gate' || c.machineId !== machineId) continue;
      const final = c.status === 'agreed' || c.status === 'disagreed' ? text(c.payload['human']) : c.status === 'decided' ? text(c.payload['outcome']) : '';
      const type = text(c.payload['type']);
      if (!final || !type || !outcomes.includes(final)) continue;
      byType.set(type, [...(byType.get(type) ?? []), final]);
    }
    const rules: DispatchRule[] = [];
    for (const [type, finals] of byType) if (finals.length >= 3 && finals.every((o) => o === finals[0])) rules.push({ when: [{ field: 'type', op: 'is', values: [type] }], to: finals[0]! });
    return rules;
  }

  /** Propose the next rung once the gate earned it: no proposal is open for it, and the numbers say so. */
  private async propose(f: ChiefFloor, gate: StationSpec): Promise<void> {
    const level = levelOf(gate), stats = this.ladder(gate.id);
    if (!this.has('gates') || this.cache.cases.some((c) => c.kind === 'proposal' && c.machineId === gate.id && c.status === 'open')) return;
    const chief = coverOf(this.layoutOf(f), gate.id, 'gates').chief;
    if (!chief || chief.mandate?.kaizen === false) return;
    let to: DelegationLevel | null = null, rules: DispatchRule[] = [];
    if (level === 'shadow' && stats.compared >= 10 && (stats.rate ?? 0) >= 0.9) to = 'sampled';
    else if (level === 'sampled' && stats.compared >= 20 && (stats.rate ?? 0) >= 0.95) to = 'delegated';
    else if (level === 'delegated' && stats.decided >= 10 && stats.contested === 0) { rules = this.deriveRules(gate.id, gate.outcomes); if (rules.length) to = 'rule'; }
    if (!to) return;
    const c = this.open(f.id, chief, 'proposal', null, gate.id, 'open', {
      type: 'promote', from: level, to, ...(rules.length ? { rules } : {}),
      title: `${gate.name}: up to ${to}`,
      why: to === 'rule' ? `${stats.decided} decisions and no contest: ${rules.length} rule(s) would take them with no agent` : `${stats.agreed} of ${stats.compared} times it said what you decided (${Math.round((stats.rate ?? 0) * 100)}%)`,
    });
    await this.save(c);
  }

  // ---------- contest ----------

  /**
   * The human contests what a chief did. An answer: the ticket is set aside again in its station, for the human. A
   * decision at a gate: the gate goes down a rung, and the ticket goes back to it when it can. The case says why.
   */
  async contest(caseId: string, reason = ''): Promise<ChiefCaseRow> {
    const c = await this.deps.store.getChiefCase(caseId);
    if (!c || !['answered', 'decided'].includes(c.status)) throw new FactoryError('Only an answer or a decision of a chief can be contested');
    const f = this.deps.floors().find((x) => x.id === c.floorId);
    c.status = 'contested'; c.payload['contest'] = reason.trim() || 'contested'; c.payload['contestedAt'] = new Date(this.now()).toISOString();
    if (f && c.ticketId && c.kind === 'andon') {
      const t = f.engine.ticketStates().find((x) => x.ticketId === c.ticketId), note = `${c.chiefName}'s answer contested${reason ? `: ${reason}` : ''}`;
      /* what was built on the answer is not to be trusted: the ticket goes back to the station that asked, set aside for you,
         wherever it went since (further on the floor, or out by an exit) */
      try {
        if (!t && c.machineId) await f.engine.transfer(c.ticketId, { machineId: c.machineId });
        else if (t && c.machineId && t.machineId !== c.machineId) await f.engine.move(c.ticketId, { machineId: c.machineId });
        const now = f.engine.ticketStates().find((x) => x.ticketId === c.ticketId);
        if (now && now.machineId === c.machineId && ['wait', 'running', 'out'].includes(now.phase)) await f.engine.setAside(c.ticketId, note);
        c.payload['returned'] = !!now && now.machineId === c.machineId;
      } catch (err) { c.payload['returned'] = false; c.payload['returnError'] = err instanceof Error ? err.message : String(err); }
      await this.deps.post(c.ticketId, { type: 'agent', name: `Chief → ${c.chiefName}` }, `_The answer above was contested by ${this.deps.humanName()}${reason ? `: ${reason}` : ''}. It is not to be followed${c.payload['returned'] ? '; the ticket is back at the station that asked, set aside for you' : ''}._`).catch(() => undefined);
    }
    if (f && c.kind === 'gate' && c.machineId) {
      const gate = f.engine.machineSpec(c.machineId);
      if (gate?.kind === 'station' && gate.exec === 'human_gate') {
        const level = levelOf(gate), down: Record<DelegationLevel, DelegationLevel> = { manual: 'manual', shadow: 'shadow', sampled: 'shadow', delegated: 'sampled', rule: 'delegated' };
        c.payload['demoted'] = { from: level, to: down[level] };
        await f.engine.patchMachine(gate.id, (m) => ({ ...(m as StationSpec), delegate: { ...(m as StationSpec).delegate, level: down[level] } }));
        if (c.ticketId) {
          /* still on the floor: moved back to the gate; already gone out by an exit: handed back to the floor, at the gate */
          const here = f.engine.ticketStates().some((x) => x.ticketId === c.ticketId);
          try { if (here) await f.engine.move(c.ticketId, { machineId: gate.id }); else await f.engine.transfer(c.ticketId, { machineId: gate.id }); c.payload['returned'] = true; }
          catch (err) { c.payload['returned'] = false; c.payload['returnError'] = err instanceof Error ? err.message : String(err); }
          await this.deps.post(c.ticketId, { type: 'agent', name: `Chief → ${c.chiefName}` }, `_${c.chiefName}'s decision at ${gate.name} was contested by ${this.deps.humanName()}${reason ? `: ${reason}` : ''}. ${c.payload['returned'] ? 'The ticket is back at the gate for you to decide' : 'The ticket could not be brought back'}; the gate goes down to ${down[level]}._`).catch(() => undefined);
        }
      }
    }
    await this.save(c);
    return c;
  }

  // ---------- piste 4: the workbench ----------

  private async bench(f: ChiefFloor, zone: ZoneSpec, ticketId: string): Promise<void> {
    const cov = coverOf(this.layoutOf(f), zone.id, 'atelier'), chief = cov.chief;
    if (!chief || !zone.bench) return;
    await this.convene(f, chief, ticketId, zone.bench.personas, { zone, rounds: zone.bench.rounds ?? 1, budgetUsd: zone.bench.budgetUsd ?? null, split: zone.bench.split !== false });
  }

  /**
   * A workbench on a ticket: each persona reads it and what was said before, in turn, and writes in the thread; then the
   * chief writes the synthesis and, on duty, splits the work into tickets, landed on the floor's Inbound (or its desk).
   */
  async convene(f: ChiefFloor, chief: ChiefSpec, ticketId: string, personas: string[], opts: { zone?: ZoneSpec; rounds?: number; budgetUsd?: number | null; split?: boolean; onOpen?: (c: ChiefCaseRow) => void } = {}): Promise<ChiefCaseRow> {
    const started = this.now(), zone = opts.zone ?? null;
    const c = this.open(f.id, chief, 'atelier', ticketId, zone?.id ?? null, 'thinking', { zone: zone?.name ?? null, personas, contributions: [] as unknown[], rounds: opts.rounds ?? 1 });
    const gap = await this.gap(chief);
    const ticket = await this.deps.readTicket(ticketId);
    if (gap || !ticket) { c.status = 'failed'; c.payload['error'] = gap ?? 'the ticket is gone'; await this.save(c); return c; }
    await this.save(c);
    opts.onOpen?.(c);
    f.engine.setNote(ticketId, `${chief.name} convened the workbench: ${personas.join(', ')}`);
    const said: { persona: string; text: string }[] = [];
    let stopped = '';
    for (let round = 0; round < (opts.rounds ?? 1) && !stopped; round++) {
      for (const persona of personas) {
        if (opts.budgetUsd && (c.costUsd ?? 0) >= opts.budgetUsd) { stopped = `budget of $${opts.budgetUsd} reached`; break; }
        const res = await this.deps.runAgent({
          runId: randomUUID(), name: `Atelier · ${persona}`, persona, model: null,
          prompt: `You sit at a workbench with ${personas.filter((p) => p !== persona).join(', ') || 'no one else'}, convened by ${chief.name} on one ticket. Bring what your role sees, in a few paragraphs. Do not repeat what was said; build on it or disagree.`,
          heading: `Atelier: #${ticket.displayId} ${ticket.title}`,
          brief: [`Ticket #${ticket.displayId}: ${ticket.title}`, ticket.description ? clip(ticket.description, 4000) : '', said.length ? `Said at the workbench so far:\n${said.map((s) => `— ${s.persona}:\n${clip(s.text, 2000)}`).join('\n\n')}` : 'You speak first.'].filter(Boolean).join('\n\n'),
          repos: [], boardId: ticket.boardId, outputSchema: BENCH_SCHEMA as unknown as NonNullable<WorkflowStep['outputSchema']>,
        }, () => undefined);
        const cost = res.executionId ? (await this.deps.executionCost(res.executionId).catch(() => null)) ?? 0 : 0;
        c.costUsd = (c.costUsd ?? 0) + cost;
        const contribution = text(res.fields['contribution']).trim() || res.reply || '';
        (c.payload['contributions'] as unknown[]).push({ persona, round: round + 1, ok: res.status === 'completed', costUsd: cost, chars: contribution.length });
        if (res.status !== 'completed' || !contribution) continue;
        said.push({ persona, text: contribution });
        await this.deps.post(ticketId, { type: 'agent', name: `Atelier → ${persona}` }, contribution);
      }
    }
    if (!said.length) { c.status = 'failed'; c.payload['error'] = 'no persona of the workbench answered'; await this.save(c); return c; }
    const out = await this.think(chief, c, `${chief.name} · Atelier`, 'You convened a workbench on this ticket. Write its synthesis, then split the work that follows into tickets (none if nothing should be split).',
      [`Ticket #${ticket.displayId}: ${ticket.title}`, ticket.description ? clip(ticket.description, 3000) : '', `What the workbench said:\n${said.map((s) => `— ${s.persona}:\n${clip(s.text, 3000)}`).join('\n\n')}`].filter(Boolean).join('\n\n'),
      `Atelier synthesis: #${ticket.displayId}`, SYNTHESIS_SCHEMA as unknown as NonNullable<WorkflowStep['outputSchema']>, ticket.boardId);
    const summary = out ? text(out['summary']).trim() : '';
    const proposed = (out && Array.isArray(out['tickets']) ? out['tickets'] as { title?: unknown; description?: unknown }[] : []).filter((t) => text(t.title).trim()).slice(0, 6);
    const created: { id: string; displayId: number; title: string }[] = [];
    const acts = chief.duty === 'on' && opts.split !== false;
    if (acts) for (const p of proposed) {
      const t = await this.deps.createTicket({ boardId: ticket.boardId, title: clip(text(p.title).trim(), 200), description: `${text(p.description)}\n\n_From the workbench on #${ticket.displayId}, convened by ${chief.name}._`, tags: [`atelier:${(zone?.name ?? 'bench').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, `from:${ticket.displayId}`], author: `Chief → ${chief.name}` });
      created.push({ ...t, title: text(p.title) });
      await f.engine.transfer(t.id, chief.desk ? { machineId: chief.desk } : {}).catch(() => f.engine.transfer(t.id, {}).catch(() => undefined));
    }
    const body = [`**${chief.name} · workbench synthesis** (${personas.join(', ')}${stopped ? ` · stopped: ${stopped}` : ''})`, summary || '_No synthesis: the chief could not write one._',
      proposed.length ? `**${acts ? 'Split into' : 'Would split into (send it from the floor)'}:**\n${proposed.map((p, i) => `- ${acts && created[i] ? `#${created[i]!.displayId} ` : ''}${text(p.title)}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
    await this.deps.post(ticketId, { type: 'agent', name: `Chief → ${chief.name}` }, body);
    Object.assign(c.payload, { summary: clip(summary, 4000), proposed: proposed.map((p) => text(p.title)), created, durationMs: this.now() - started, stopped: stopped || null });
    c.status = out ? 'done' : 'failed';
    await this.save(c);
    /* the bench lets the ticket go on once it is done: the human releases it when the chief only prepared */
    if (zone && acts) await f.engine.release(ticketId).catch(() => undefined);
    else if (zone) f.engine.setNote(ticketId, `${chief.name} prepared the split: release it when it suits you`);
    await this.proposeBench(f, chief, personas);
    return c;
  }

  /** Three workbenches with the same personas convened by hand: a bench zone would do it by itself. */
  private async proposeBench(f: ChiefFloor, chief: ChiefSpec, personas: string[]): Promise<void> {
    const key = [...personas].sort().join(',');
    const manual = this.cache.cases.filter((c) => c.kind === 'atelier' && !c.machineId && c.status === 'done' && [...(c.payload['personas'] as string[] ?? [])].sort().join(',') === key);
    if (manual.length < 3 || this.cache.cases.some((c) => c.kind === 'proposal' && c.status === 'open' && c.payload['type'] === 'bench' && c.payload['key'] === key)) return;
    await this.save(this.open(f.id, chief, 'proposal', null, null, 'open', { type: 'bench', key, personas, title: `A workbench of ${personas.join(', ')}`, why: `You convened them by hand ${manual.length} times: a bench zone would do it for every ticket that enters it` }));
  }

  // ---------- piste 6: Kaizen ----------

  /** Read a floor and propose what would help: a capacity where tickets wait, a better prompt where agents stumble. */
  async kaizen(floorId: string): Promise<ChiefCaseRow[]> {
    const f = this.deps.floors().find((x) => x.id === floorId);
    if (!f) return [];
    await this.refresh();
    const layout = this.layoutOf(f), out: ChiefCaseRow[] = [], states = f.engine.ticketStates(), kaizen = this.has('kaizen');
    const stats = await f.stats(7).catch(() => null);
    const opened = (machineId: string, type: string) => this.cache.cases.some((c) => c.kind === 'proposal' && c.machineId === machineId && c.payload['type'] === type && c.status === 'open');
    for (const m of layout.machines) {
      if (m.kind === 'station' && m.exec === 'human_gate' && levelOf(m) !== 'manual') { await this.propose(f, m); continue; }
      if (!kaizen || m.kind !== 'station' || !RUNS.includes(m.exec) || m.exec === 'script') continue;
      const chief = coverOf(layout, m.id, 'kaizen').chief;
      if (!chief) continue;
      const busy = states.filter((t) => t.machineId === m.id && (t.phase === 'running' || t.phase === 'wait')).length, waiting = f.engine.backlog(m.id);
      if (busy >= m.cap && waiting >= 2 && !m.off && !opened(m.id, 'capacity')) {
        const c = this.open(f.id, chief, 'proposal', null, m.id, 'open', { type: 'capacity', from: m.cap, to: m.cap + 1, title: `${m.name}: one more place`, why: `${waiting} tickets wait in line for its ${m.cap} place(s), all busy` });
        await this.save(c); out.push(c);
      }
      const ms = stats?.machines.find((x) => x.machineId === m.id);
      if (ms && ms.runs >= 3 && !m.variant && !opened(m.id, 'variant') && chief.duty !== 'off' && (ms.questions / ms.runs >= 0.3 || ms.failed / ms.runs >= 0.3)) {
        const c = this.open(f.id, chief, 'proposal', null, m.id, 'thinking', { type: 'variant', title: `${m.name}: try other instructions`, why: `${ms.questions} question(s) and ${ms.failed} failure(s) in ${ms.runs} runs` });
        if (await this.gap(chief)) continue;
        const asked = this.cache.cases.filter((x) => x.kind === 'andon' && x.machineId === m.id).slice(0, 6).map((x) => `- ${clip(text(x.payload['question']), 300)}`).join('\n');
        const res = await this.think(chief, c, `${chief.name} · Kaizen`, 'A station of the factory stumbles: its agent asks questions or fails too often. Rewrite its instructions so it can do its job alone, without changing what the job is.',
          [`Station "${m.name}" (persona ${m.ref ?? '?'}).`, `Its instructions today:\n${m.prompt || '(none: the persona alone)'}`, asked ? `What it asked lately:\n${asked}` : ''].filter(Boolean).join('\n\n'), `Kaizen: ${m.name}`, VARIANT_SCHEMA as unknown as NonNullable<WorkflowStep['outputSchema']>);
        if (!res || !text(res['prompt']).trim()) { c.status = 'failed'; await this.save(c); continue; }
        Object.assign(c.payload, { prompt: text(res['prompt']), share: 0.5, change: text(res['why']) });
        c.status = 'open'; await this.save(c); out.push(c);
      }
    }
    return out;
  }

  /** How a station's variant on trial compares with the station as it was, run by run, since the trial began. */
  async trialScore(f: ChiefFloor, station: StationSpec): Promise<TrialScore | null> {
    if (!station.variant) return null;
    const runs = (await f.recentRuns(station.id, 500).catch(() => [])).filter((r) => !station.variant!.since || r.startedAt >= station.variant!.since);
    const score = (list: FactoryRunRow[]): ArmScore => {
      const done = list.filter((r) => r.finishedAt && r.status !== 'running');
      const times = done.filter((r) => r.status === 'completed').map((r) => Date.parse(r.finishedAt!) - Date.parse(r.startedAt));
      return { runs: done.length, completed: done.filter((r) => r.status === 'completed').length, questions: done.filter((r) => r.status === 'question').length, failed: done.filter((r) => r.status === 'failed').length, avgMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null };
    };
    return { a: score(runs.filter((r) => !r.machineName.endsWith(VARIANT_SUFFIX))), b: score(runs.filter((r) => r.machineName.endsWith(VARIANT_SUFFIX))), label: station.variant.label ?? 'B', share: station.variant.share };
  }

  /** Accept a proposal: what it says is done to the floor. Dismiss: nothing changes. */
  async decideProposal(caseId: string, accept: boolean): Promise<ChiefCaseRow> {
    const c = await this.deps.store.getChiefCase(caseId);
    if (!c || c.kind !== 'proposal' || c.status !== 'open') throw new FactoryError('This proposal is no longer open');
    const f = this.deps.floors().find((x) => x.id === c.floorId);
    if (!f) throw new FactoryError('The floor of this proposal is gone');
    if (accept) {
      const type = text(c.payload['type']), at = new Date(this.now()).toISOString();
      if (type === 'capacity' && c.machineId) await f.engine.patchMachine(c.machineId, (m) => ({ ...(m as StationSpec), cap: num(c.payload['to'], (m as StationSpec).cap + 1) }));
      else if (type === 'variant' && c.machineId) await f.engine.patchMachine(c.machineId, (m) => ({ ...(m as StationSpec), variant: { prompt: text(c.payload['prompt']), share: num(c.payload['share'], 0.5), label: 'B', since: at } }));
      else if (type === 'promote' && c.machineId) await f.engine.patchMachine(c.machineId, (m) => ({ ...(m as StationSpec), delegate: { ...(m as StationSpec).delegate, level: text(c.payload['to']) as DelegationLevel, ...(Array.isArray(c.payload['rules']) ? { rules: c.payload['rules'] as DispatchRule[] } : {}) } }));
      else if (type === 'bench') c.payload['placed'] = await this.placeBench(f, c.chiefId, c.payload['personas'] as string[]);
    }
    c.status = accept ? 'accepted' : 'dismissed';
    await this.save(c);
    return c;
  }

  /** A bench zone, put down beside the chief that proposed it, on the first free spot. */
  private async placeBench(f: ChiefFloor, chiefId: string, personas: string[]): Promise<string | null> {
    const layout = f.engine.layout(), chief = layout.machines.find((m) => m.id === chiefId);
    if (!chief) return null;
    const id = `bench-${randomUUID().slice(0, 6)}`;
    for (let dy = 0; dy < 12; dy++) for (let dx = 4; dx < 30; dx += 2) {
      const zone: MachineSpec = { id, kind: 'zone', x: chief.x + dx, y: chief.y + dy, w: 4, h: 3, name: 'Workbench', release: 'manual', bench: { personas, rounds: 1 } } as ZoneSpec;
      try { await f.engine.setLayout({ ...layout, machines: [...layout.machines, zone] }); return id; } catch { /* taken: next spot */ }
    }
    return null;
  }

  /** Keep the variant (its prompt and model become the station's), or let it go. */
  async endTrial(floorId: string, machineId: string, keep: boolean): Promise<void> {
    const f = this.deps.floors().find((x) => x.id === floorId);
    if (!f) throw new FactoryError('No such floor');
    await f.engine.patchMachine(machineId, (m) => {
      const s = m as StationSpec;
      if (!s.variant) throw new FactoryError('This station has no variant on trial');
      const { variant, ...rest } = s;
      return keep ? { ...rest, ...(variant.prompt ? { prompt: variant.prompt } : {}), ...(variant.model ? { model: variant.model } : {}) } : rest;
    });
  }

  // ---------- piste 3 and 7: receipts and deposits ----------

  /**
   * A ticket's receipt: what was done to it, where it stands, the way ahead to an exit with the time each station takes
   * on average, who decides at each gate ahead, and what it cost so far.
   */
  async receipt(f: ChiefFloor, ticketId: string, costOf: (ticketId: string) => Promise<number>): Promise<Receipt> {
    const t = f.engine.ticketStates().find((x) => x.ticketId === ticketId);
    const runs = await f.runsByTicket(ticketId).catch(() => []);
    const stats = await f.stats(7).catch(() => null), avg = (id: string) => stats?.machines.find((m) => m.machineId === id);
    const layout = this.layoutOf(f), on = this.isOn(), who = deciders(layout, on, (x) => this.has(x));
    const here = t?.machineId ? f.engine.machineSpec(t.machineId) : null;
    const ahead = t?.machineId ? f.engine.routeFrom(t.machineId).filter((m) => m.kind === 'station' || m.kind === 'zone' || m.kind === 'exit') : [];
    const steps: Receipt['ahead'] = ahead.map((m) => {
      const s = avg(m.id), gate = m.exec === 'human_gate';
      const ms = gate ? s?.avgHumanMs ?? null : m.kind === 'station' ? s?.avgRunMs ?? null : null;
      return { machineId: m.id, name: m.name, kind: m.kind, exec: m.exec ?? null, avgMs: ms, who: m.kind === 'station' ? who[m.id]?.who ?? 'you' : null, chief: who[m.id]?.chief ?? null };
    });
    const known = steps.filter((s) => s.avgMs != null);
    const mine = this.cache.cases.filter((c) => c.ticketId === ticketId && c.status !== 'thinking' && c.payload['error'] !== RESTART_CUT);
    /* a ticket that already went out: its number and title are read from the ticket itself */
    const off = t ? null : await this.deps.readTicket(ticketId).catch(() => null);
    const chiefUsd = mine.reduce((a, c) => a + (c.costUsd ?? 0), 0), stationsUsd = await costOf(ticketId).catch(() => 0);
    const byChief: Receipt['byChief'] = mine.map((c) => ({ kind: c.kind, chief: c.chiefName, status: c.status, at: c.createdAt,
      what: c.kind === 'atelier' ? `workbench (${((c.payload['personas'] as string[] | undefined) ?? []).join(', ')})` : c.kind === 'gate' ? `${text(c.payload['gate'])}: ${text(c.payload['outcome'])}` : c.kind === 'andon' ? 'answer' : c.kind })).reverse();
    return {
      ticketId, floorId: f.id, floor: f.name, info: t?.info ? { displayId: t.info.displayId, title: t.info.title, type: t.info.type, priority: t.info.priority } : off ? { displayId: off.displayId, title: off.title, type: off.type ?? '', priority: off.priority ?? '' } : null,
      onFloor: !!t, where: here ? { machineId: here.id, name: here.name ?? here.kind, phase: t!.phase, since: t!.since, note: t!.note } : t ? { machineId: null, name: 'On the floor', phase: t.phase, since: t.since, note: t.note } : null,
      done: runs.filter((r) => r.executor !== 'exit' || r.finishedAt).map((r) => ({ machineId: r.machineId, name: r.machineName, executor: r.executor, status: r.status, outcome: r.outcome, at: r.startedAt, ms: r.finishedAt ? Date.parse(r.finishedAt) - Date.parse(r.startedAt) : null })),
      ahead: steps,
      etaMs: known.length ? known.reduce((a, s) => a + (s.avgMs ?? 0), 0) : null,
      etaPartial: known.length < steps.filter((s) => s.kind === 'station').length,
      gatesAhead: steps.filter((s) => s.exec === 'human_gate').map((s) => ({ name: s.name, who: s.who ?? 'you', chief: s.chief })),
      costUsd: stationsUsd + chiefUsd, chiefUsd, byChief,
      chief: here ? coverOf(layout, here.id).chief?.name ?? null : null,
      handedAt: t?.createdAt ?? null,
    };
  }

  /** Something handed to a chief: a ticket born on its desk (or the Inbound), with its receipt and a line in its thread. */
  async deposit(f: ChiefFloor, chiefId: string, input: { title?: unknown; description?: unknown; boardId?: unknown; type?: unknown; priority?: unknown }, costOf: (ticketId: string) => Promise<number>): Promise<{ ticket: { id: string; displayId: number }; receipt: Receipt; caseId: string }> {
    const chief = f.engine.layout().machines.find((m): m is ChiefSpec => m.kind === 'chief' && m.id === chiefId);
    if (!chief) throw new FactoryError('No such chief on this floor');
    this.need('receipt');
    if (!this.layoutOf(f).machines.some((m) => m.id === chief.id)) throw new FactoryError(`${chief.name} does not act: several chiefs is off, and another chief was placed first`);
    if (chief.mandate?.deposit === false) throw new FactoryError(`${chief.name} takes no deposit: its mandate does not allow it`);
    if (chief.duty === 'off') throw new FactoryError(`${chief.name} is out of office`);
    const title = text(input.title).trim();
    if (!title) throw new FactoryError('A deposit needs a title');
    const boardId = text(input.boardId) || (await this.deps.defaultBoard());
    if (!boardId) throw new FactoryError('No board to create the ticket on');
    const ticket = await this.deps.createTicket({ boardId, title: clip(title, 200), description: text(input.description), tags: [`chief:${(chief.name ?? 'chief').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`], ...(text(input.type) ? { type: text(input.type) } : {}), ...(text(input.priority) ? { priority: text(input.priority) } : {}), author: `Chief → ${chief.name}` });
    await f.engine.transfer(ticket.id, chief.desk ? { machineId: chief.desk } : {}).catch(() => f.engine.transfer(ticket.id, {}));
    const receipt = await this.receipt(f, ticket.id, costOf);
    const eta = receipt.etaMs != null ? `about ${Math.max(1, Math.round(receipt.etaMs / 60_000))} min of station work${receipt.etaPartial ? ' (some stations have no history yet)' : ''}` : 'no history yet to tell how long';
    await this.deps.post(ticket.id, { type: 'agent', name: `Chief → ${chief.name}` }, [`**Taken by ${chief.name}.** Receipt:`, `- Lands on: ${receipt.where?.name ?? 'the floor'} (${f.name})`, `- Way ahead: ${receipt.ahead.map((s) => s.name).join(' → ') || 'not wired yet'}`, `- Expected: ${eta}`, receipt.gatesAhead.length ? `- Gates ahead: ${receipt.gatesAhead.map((g) => `${g.name} (${g.who === 'chief' ? `${g.chief} decides` : g.who === 'rule' ? 'by rule' : 'you decide'})`).join(', ')}` : ''].filter(Boolean).join('\n'));
    const c = this.open(f.id, chief, 'deposit', ticket.id, chief.desk ?? null, 'done', { title, displayId: ticket.displayId, eta: receipt.etaMs });
    await this.save(c);
    return { ticket, receipt, caseId: c.id };
  }

  // ---------- piste 5: the handover ----------

  /** What happened while the human was away, since `sinceIso`: out, decided for them (contestable), waiting, spent, one proposal. */
  async handover(sinceIso: string, extras: { shipped: (f: ChiefFloor) => Promise<{ ticketId: string; title: string; displayId: number | null; at: string }[]>; spentStations: (f: ChiefFloor) => Promise<number> }): Promise<Handover> {
    await this.refresh();
    const floors = this.deps.floors(), since = sinceIso;
    const cases = this.cache.cases.filter((c) => c.updatedAt >= since);
    const out = (await Promise.all(floors.map(async (f) => (await extras.shipped(f).catch(() => [])).map((s) => ({ ...s, floor: f.name }))))).flat();
    const waiting: (Need & { floor: string })[] = floors.flatMap((f) => needs(f.engine.snapshot()).map((n) => ({ ...n, floor: f.name })));
    const chiefSpent = cases.reduce((s, c) => s + (c.costUsd ?? 0), 0);
    const stationSpent = (await Promise.all(floors.map((f) => extras.spentStations(f).catch(() => 0)))).reduce((a, b) => a + b, 0);
    const proposals = this.cache.cases.filter((c) => c.kind === 'proposal' && c.status === 'open');
    return {
      since, at: new Date(this.now()).toISOString(), on: this.isOn(),
      out,
      decided: cases.filter((c) => c.status === 'answered' || c.status === 'decided' || (c.kind === 'atelier' && c.status === 'done') || c.status === 'contested').map((c) => ({ caseId: c.id, kind: c.kind, chief: c.chiefName, status: c.status, ticketId: c.ticketId, ticket: text(c.payload['ticket']), what: c.kind === 'andon' ? clip(text(c.payload['answer']), 280) : c.kind === 'gate' ? `${text(c.payload['gate'])}: ${text(c.payload['outcome'])}` : clip(text(c.payload['summary']), 280), why: clip(text(c.payload['why']), 280), at: c.updatedAt, contestable: c.status === 'answered' || c.status === 'decided' })),
      prepared: cases.filter((c) => c.status === 'draft' || c.status === 'shadow').length,
      waiting: waiting.map((n) => ({ ticketId: n.token.id, title: n.token.title, displayId: n.token.displayId, kind: n.kind, label: n.label, where: n.token.where, waitMs: n.waitMs, floor: n.floor, note: n.token.note })),
      spend: { stationsUsd: Math.round(stationSpent * 100) / 100, chiefUsd: Math.round(chiefSpent * 100) / 100 },
      proposal: proposals[0] ? { caseId: proposals[0].id, title: text(proposals[0].payload['title']), why: text(proposals[0].payload['why']), chief: proposals[0].chiefName } : null,
      proposals: proposals.length,
    };
  }

  // ---------- the views ----------

  /** What the snapshot of a floor tells the page of its chiefs (`chief` in the snapshot). */
  view(f: ChiefFloor, trials: Record<string, TrialScore> = {}): ChiefView {
    const layout = this.layoutOf(f), on = this.isOn(), day = new Date(this.now()).toISOString().slice(0, 10), features = Object.fromEntries(CHIEF_FEATURES.map((k) => [k, this.features()[k] === true])) as Record<ChiefFeature, boolean>;
    const floorCases = this.cache.cases.filter((c) => c.floorId === f.id);
    const open = (st: ChiefCaseStatus[]) => (id: string) => floorCases.find((c) => c.ticketId === id && st.includes(c.status));
    const drafts: ChiefView['drafts'] = {}, shadows: ChiefView['shadows'] = {}, thinking: ChiefView['thinking'] = {};
    const tickets = f.engine.ticketStates();
    for (const t of tickets) {
      const d = open(['draft'])(t.ticketId);
      if (d && t.phase === 'question' && features.andon) drafts[t.ticketId] = { caseId: d.id, chief: d.chiefName, answer: text(d.payload['answer']), why: text(d.payload['why']) };
      const s = floorCases.find((c) => c.ticketId === t.ticketId && c.kind === 'gate' && c.status === 'shadow' && c.payload['runId'] === t.runId);
      if (s && t.phase === 'review' && features.gates) shadows[t.ticketId] = { caseId: s.id, chief: s.chiefName, outcome: text(s.payload['outcome']), why: text(s.payload['why']) };
      const k = floorCases.find((c) => c.ticketId === t.ticketId && c.status === 'thinking');
      if (k) thinking[t.ticketId] = k.chiefName;
    }
    return {
      on, features, deciders: deciders(layout, on, (x) => this.has(x)), drafts, shadows, thinking, trials,
      chiefs: f.engine.layout().machines.filter((m): m is ChiefSpec => m.kind === 'chief').map((c) => {
        const mine = floorCases.filter((x) => x.chiefId === c.id && x.createdAt.slice(0, 10) === day && x.payload['error'] !== RESTART_CUT), today: Record<string, number> = {};
        for (const x of mine) today[x.status] = (today[x.status] ?? 0) + 1;
        const spent = this.spentToday(c.id);
        return { id: c.id, name: c.name ?? 'Chief', duty: c.duty ?? 'prepare', idle: !layout.machines.some((m) => m.id === c.id), covers: coveredBy(layout, c.id), spentToday: Math.round(spent * 10000) / 10000, budget: c.budgetUsdPerDay ?? null, overBudget: !!c.budgetUsdPerDay && spent >= c.budgetUsdPerDay, gap: this.gaps.has(c.id) ? this.gaps.get(c.id) ?? null : c.persona ? null : 'no persona', open: floorCases.filter((x) => x.chiefId === c.id && (x.status === 'draft' || x.status === 'open')).length, today };
      }),
      proposals: floorCases.filter((c) => c.kind === 'proposal' && c.status === 'open' && (c.payload['type'] === 'promote' ? features.gates : features.kaizen)).map((c) => ({ id: c.id, type: text(c.payload['type']), machineId: c.machineId, title: text(c.payload['title']), ...(c.payload['type'] === 'capacity' ? { ghost: { cap: num(c.payload['to']) } } : {}) })),
    };
  }

  /** The registry, as the Chief panel lists it. */
  cases(q: { floorId?: string; kind?: ChiefCaseKind; ticketId?: string; machineId?: string; limit?: number }): Promise<ChiefCaseRow[]> {
    return this.deps.store.listChiefCases({ ...q, limit: q.limit ?? 200 });
  }
}

export interface Receipt {
  ticketId: string; floorId: string; floor: string;
  info: { displayId: number; title: string; type: string; priority: string } | null;
  onFloor: boolean;
  where: { machineId: string | null; name: string; phase: string; since: string; note: string } | null;
  done: { machineId: string; name: string; executor: string; status: string; outcome: string | null; at: string; ms: number | null }[];
  ahead: { machineId: string; name: string; kind: string; exec: string | null; avgMs: number | null; who: Decider | null; chief: string | null }[];
  etaMs: number | null; etaPartial: boolean;
  gatesAhead: { name: string; who: Decider; chief: string | null }[];
  /** stations and chiefs together; chiefUsd is the chiefs' share (answers, gate decisions, workbenches) */
  costUsd: number; chiefUsd: number;
  byChief: { kind: ChiefCaseKind; chief: string; status: ChiefCaseStatus; what: string; at: string }[];
  chief: string | null;
  handedAt: string | null;
}
export interface Handover {
  since: string; at: string; on: boolean;
  out: { ticketId: string; title: string; displayId: number | null; at: string; floor: string }[];
  decided: { caseId: string; kind: ChiefCaseKind; chief: string; status: ChiefCaseStatus; ticketId: string | null; ticket: string; what: string; why: string; at: string; contestable: boolean }[];
  prepared: number;
  waiting: { ticketId: string; title: string; displayId: number | null; kind: string; label: string; where: string; waitMs: number; floor: string; note: string }[];
  spend: { stationsUsd: number; chiefUsd: number };
  proposal: { caseId: string; title: string; why: string; chief: string } | null;
  proposals: number;
}
