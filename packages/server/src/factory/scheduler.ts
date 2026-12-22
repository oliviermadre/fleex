/**
 * The Factory's Schedulers: docks that have a clock and an agent (`SchedulerSpec`). At each slot of its schedule, or on
 * Run now, a Scheduler runs its persona on its prompt with no ticket. The agent answers with one ticket at most (the
 * answer's shape allows no second one); the Factory creates it, tags it `source:scheduler` and its own tags (`schedulerTicketTags`),
 * writes where it comes from at the top of its thread, and it is born on the Scheduler's dock, released at once: the
 * first arm that wants it takes it into the floor's flow (`FactoryEngine.transfer`, as at a desk).
 *
 * The clock is the routines' (`routine-schedule.ts`: cron in an IANA zone, the same parser) and so is the multi-instance
 * lock: a slot is taken by the instance whose compare-and-set moves `next_run_at` on (`claimSchedulerSlot`), and nothing
 * else ever writes `next_run_at`: failures and the pause are written apart (`saveSchedulerStatus`). Slots are
 * never replayed; after the server was off, only the last missed slot runs, once, if it is under 12 hours old.
 *
 * A Scheduler knows nothing of what became of its tickets. Its runs count in the floor's limits as a station's do.
 */
import { randomUUID } from 'node:crypto';
import { CronExpressionParser } from 'cron-parser';
import { TICKET_PRIORITIES, TICKET_TYPES, type RoutineTrigger } from '@fleex/shared';
import { assertTriggerValid, nextRunTimes } from '../domain/services/routine-schedule.js';
import type { FactoryEngine } from './engine.js';
import { FactoryError } from './engine.js';
import type { SchedulerStorePort } from './factory-store.port.js';
import type { AgentRunResult } from './station-runner.js';
import type { SchedulerRunRow, SchedulerSchedule, SchedulerSpec, SchedulerStateRow, SchedulerTrigger } from './types.js';
import { dateTimeFormat } from '../domain/services/date-time-format.js';

/** How long a run may take before it is stopped and counted as a failure. */
export const RUN_TIMEOUT_MS = 15 * 60_000;
/** A slot missed while the server was off is run late only under this age. */
export const CATCH_UP_MS = 12 * 3_600_000;
/** Failures in a row that pause a Scheduler. */
export const MAX_FAILURES = 3;
const REMOVED = 'The Scheduler was removed';
/* how often due slots are looked for */
const SCAN_MS = 20_000;
/* runs and skipped slots kept in memory per Scheduler, for the dock and the "today" count */
const RECENT = 50;

export const SCHEDULER_OUTPUT_SCHEMA = {
  type: 'object' as const,
  properties: {
    ticket: {
      type: 'object' as const,
      description: 'The one ticket you propose, or leave it out when nothing is worth a ticket. The Factory creates it: never create a ticket yourself with the CLI.',
      properties: {
        title: { type: 'string' as const, description: 'A title a user understands.' },
        description: { type: 'string' as const, description: 'Markdown: the problem, who has it, and what done looks like.' },
        type: { type: 'string' as const, enum: [...TICKET_TYPES], description: 'Optional: the Scheduler\'s default is used otherwise.' },
        priority: { type: 'string' as const, enum: [...TICKET_PRIORITIES], description: 'Optional: the Scheduler\'s default is used otherwise.' },
      },
    },
    reason: { type: 'string' as const, description: 'Required when you give no ticket: why nothing was worth one this time.' },
  },
};

/**
 * The tags a Scheduler's tickets carry: `source:scheduler` first, always, then its tags. A Scheduler whose tags were
 * never edited carries `scheduler:<slug>` (nothing more when it has no slug yet); an empty list is kept as a choice.
 */
export function schedulerTicketTags(spec: Pick<SchedulerSpec, 'slug' | 'tags'>): string[] {
  const own = spec.tags ?? (spec.slug ? [`scheduler:${spec.slug}`] : []);
  return [...new Set(['source:scheduler', ...own])];
}

/** A Scheduler's schedule as a routine trigger, or null when it has none. */
export function schedulerTrigger(schedule: SchedulerSchedule | undefined, timezone: string | undefined): RoutineTrigger | null {
  if (!schedule || !timezone) return null;
  if (schedule.mode === 'daily') {
    const [h, m] = schedule.time.split(':').map(Number);
    return { kind: 'cron', cron: `${m} ${h} * * *`, timezone };
  }
  return { kind: 'cron', cron: schedule.cron, timezone };
}

/* the page reads each Scheduler several times a second, and reading a cron is costly: what only depends on the schedule is kept */
const errorCache = new Map<string, string | null>(), slotsCache = new Map<string, string[]>();
function remember<T>(cache: Map<string, T>, key: string, read: () => T): T {
  if (cache.has(key)) return cache.get(key) as T;
  const value = read();
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

/** Why a schedule cannot be used, in words; null when it can. */
export function scheduleError(schedule: SchedulerSchedule | undefined, timezone: string | undefined): string | null {
  if (!schedule) return 'no schedule';
  if (!timezone) return 'no time zone';
  return remember(errorCache, `${JSON.stringify(schedule)}|${timezone}`, () => {
    try { assertTriggerValid(schedulerTrigger(schedule, timezone)!); return null; } catch (err) { return err instanceof Error ? err.message : String(err); }
  });
}

/** What a Scheduler lacks to run, in a few words; null when it is set up (persona, prompt, schedule, board). */
export function schedulerGap(spec: SchedulerSpec): string | null {
  if (!spec.persona) return 'no persona';
  if (!spec.prompt?.trim()) return 'no prompt';
  if (!spec.defaults?.boardId) return 'no board';
  return scheduleError(spec.schedule, spec.timezone);
}

/** The next `count` runs of a schedule after `from`; empty when it cannot be used. */
export function previewRuns(schedule: SchedulerSchedule | undefined, timezone: string | undefined, from: Date, count = 3): string[] {
  const trigger = schedulerTrigger(schedule, timezone);
  if (!trigger || scheduleError(schedule, timezone)) return [];
  return nextRunTimes(trigger, from, count).map((d) => d.toISOString());
}

/** The slots from `nextRunAt` to a day after `now` (48 at most): the next slot first, those after it by the schedule. */
export function upcomingRuns(spec: Pick<SchedulerSpec, 'schedule' | 'timezone'>, nextRunAt: string, now: number): string[] {
  const end = now + 86_400_000, first = Date.parse(nextRunAt);
  if (!(first <= end)) return [];
  const slots = remember(slotsCache, `${JSON.stringify(spec.schedule)}|${spec.timezone}|${first}`, () => previewRuns(spec.schedule, spec.timezone, new Date(first), 47));
  const after = slots.filter((iso) => Date.parse(iso) <= end);
  return [new Date(first).toISOString(), ...after];
}

/** The latest slot at or before `at`, or null. */
export function lastSlotAtOrBefore(trigger: RoutineTrigger, at: Date): Date | null {
  if (trigger.kind !== 'cron') return null;
  try {
    const it = CronExpressionParser.parse(trigger.cron.trim(), { currentDate: new Date(at.getTime() + 1000), tz: trigger.timezone });
    return it.prev().toDate();
  } catch { return null; }
}

export interface ProposedTicket { title: string; description: string; type: string | null; priority: string | null }
/** What the agent's answer gives: one ticket, nothing with a reason, or an answer that cannot be used (a failure). */
export type ReadAnswer = { kind: 'ticket'; ticket: ProposedTicket } | { kind: 'nothing'; reason: string } | { kind: 'invalid'; reason: string };

/** Read the agent's answer (RG-07, RG-08). Type and priority are kept as given: the caller falls back to the defaults. */
export function readAnswer(fields: Record<string, unknown>): ReadAnswer {
  const raw = fields['ticket'], reason = typeof fields['reason'] === 'string' ? fields['reason'].trim() : '';
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length) {
    const t = raw as Record<string, unknown>;
    const title = typeof t['title'] === 'string' ? t['title'].replace(/\s+/g, ' ').trim() : '';
    const description = typeof t['description'] === 'string' ? t['description'].trim() : '';
    if (!title) return { kind: 'invalid', reason: 'the ticket has no title' };
    if (title.length > 200) return { kind: 'invalid', reason: 'the ticket title is longer than 200 characters' };
    if (!description) return { kind: 'invalid', reason: 'the ticket has no description' };
    return { kind: 'ticket', ticket: { title, description, type: typeof t['type'] === 'string' ? t['type'] : null, priority: typeof t['priority'] === 'string' ? t['priority'] : null } };
  }
  if (reason) return { kind: 'nothing', reason: reason.slice(0, 2000) };
  return { kind: 'invalid', reason: 'neither a ticket nor a reason' };
}

/** The brief of a run (RG-06): what it is for, when, and how to answer. Nothing about earlier tickets. */
export function schedulerBrief(spec: SchedulerSpec, at: Date): string {
  const when = dateTimeFormat('en-GB', { timeZone: spec.timezone || 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
  return [
    `You are the agent of the Factory Scheduler "${spec.name || 'Scheduler'}". This run is on ${when} (${spec.timezone || 'UTC'}).`,
    spec.repos?.length ? `Repositories you can read: ${spec.repos.join(', ')}.` : '',
    `Tickets you propose go to the board ${spec.defaults?.boardId ?? ''}.`,
    '',
    'How to answer:',
    '- Give at most one ticket, in the `ticket` field of your answer: a title, a description, and optionally a type and a priority.',
    '- If nothing is worth a ticket this time, give no ticket and say why in `reason`.',
    '- Do not create a ticket yourself with the CLI: the Factory creates the one you give.',
  ].filter((l, i, all) => l || all[i - 1]).join('\n');
}

/** A line of the history as the page reads it: with what the run's agent execution cost, when it is known. */
export type SchedulerHistoryRow = SchedulerRunRow & { costUsd: number | null };

export interface SchedulerView {
  /** Next slot, null when off, paused or not set up. */
  nextRunAt: string | null;
  /** Its slots in the next 24 hours (48 at most), the first being `nextRunAt`: the dock lays them on its day. Empty with no next slot. */
  upcoming: string[];
  gap: string | null;
  paused: { at: string; reason: string | null } | null;
  failures: number;
  /** Runs in flight, each with its agent execution once it has started (null before): the page opens its live log. */
  running: { runId: string; trigger: SchedulerTrigger; startedAt: string; executionId: string | null }[];
  last: Pick<SchedulerRunRow, 'id' | 'trigger' | 'outcome' | 'dueAt' | 'startedAt' | 'finishedAt' | 'ticketId' | 'reason'> | null;
  /** Tickets born on this dock since midnight in the Scheduler's time zone. */
  today: number;
}

interface Running { row: SchedulerRunRow; executionId: string | null; cancelled: string | null; timer: ReturnType<typeof setTimeout> | null }

export interface SchedulerServiceDeps {
  engine: Pick<FactoryEngine, 'schedulers' | 'roomForRun' | 'outsideRunStarted' | 'outsideRunEnded' | 'transfer'> & Partial<Pick<FactoryEngine, 'spent'>> & { readonly halted: boolean };
  /** What the agent executions cost, by id (an unknown one is left out). Without it the history shows no cost. */
  executionCosts?(executionIds: string[]): Promise<Map<string, number | null>>;
  store: SchedulerStorePort;
  floorId: () => string;
  runAgent(run: Parameters<import('./station-runner.js').StationRunner['runAgent']>[0], onExecutionStarted: (executionId: string) => void): Promise<AgentRunResult>;
  /** Create the ticket the agent proposed (on the board, with its type, priority, tags and repositories); returns its id. */
  createTicket(input: { boardId: string; title: string; description: string; type: string; priority: string; tags: string[]; repos: string[]; author: string }): Promise<{ id: string; displayId: number }>;
  /** Write where the ticket comes from at the top of its thread (no mention is created from it). */
  writeOrigin(ticketId: string, author: string, body: string): Promise<void>;
  /** Make sure a repository of the Scheduler can be read (cloned if it never was); throws when it cannot. Without it, repositories are not checked. */
  readRepository?(ref: string): Promise<void>;
  cancelExecution?(executionId: string): Promise<unknown>;
  logger: { warn(msg: string, meta?: Record<string, unknown>): void; info(msg: string, meta?: Record<string, unknown>): void };
  now?: () => number;
  timeoutMs?: number;
  /** Called when something the page shows changed outside the floor's own tick (a run started or ended). */
  changed?: () => void;
}

export class SchedulerService {
  private states = new Map<string, SchedulerStateRow>();
  private recent = new Map<string, SchedulerRunRow[]>();
  private running = new Map<string, Running>();
  /** The schedule each Scheduler's next slot was counted from: a change counts it again. */
  private keys = new Map<string, string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private ready: Promise<void> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: SchedulerServiceDeps) { this.now = deps.now ?? Date.now; }

  // ---------- lifecycle ----------

  /** Runs left `running` by a previous process failed; then the state and the latest history are read, and missed slots caught up. */
  init(): Promise<void> {
    if (!this.ready) this.ready = this.load().catch((err) => { this.ready = null; throw err; });
    return this.ready;
  }

  private async load(): Promise<void> {
    const nowIso = this.iso();
    await this.deps.store.interruptSchedulerRuns(this.deps.floorId(), nowIso, 'Run interrupted by a server restart');
    for (const s of await this.deps.store.listSchedulerStates(this.deps.floorId())) this.states.set(s.machineId, s);
    for (const spec of this.deps.engine.schedulers()) {
      this.recent.set(spec.id, await this.deps.store.listSchedulerRuns(spec.id, RECENT));
      await this.catchUp(spec);
    }
  }

  start(active: () => boolean): void {
    if (this.timer) return;
    this.timer = setInterval(() => { if (active()) void this.init().then(() => this.tick()).catch((err) => this.deps.logger.warn('Factory: a Scheduler tick failed', { error: String(err) })); }, SCAN_MS);
    this.timer.unref?.();
  }

  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }

  // ---------- the clock ----------

  /** Look at every Scheduler: arm its next slot, run what is due, stop the runs of one that was removed. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const specs = this.deps.engine.schedulers(), ids = new Set(specs.map((s) => s.id));
      /* a Scheduler removed: its runs are stopped and create nothing (RG-20) */
      for (const r of this.running.values()) if (!ids.has(r.row.machineId) && !r.cancelled) this.cancel(r, REMOVED);
      for (const spec of specs) await this.tickOne(spec);
    } finally { this.ticking = false; }
  }

  private async tickOne(spec: SchedulerSpec): Promise<void> {
    const now = this.now(), state = this.state(spec.id), armed = this.armedFor(spec);
    if (!armed) {
      /* off or not set up: no slot (RG-02). Through the claim, as every move of `next_run_at` */
      if (state.nextRunAt !== null) await this.claim(spec.id, state.nextRunAt, null);
      return;
    }
    /* a new schedule or time zone counts from now */
    const key = `${JSON.stringify(spec.schedule)}|${spec.timezone}`;
    if (!state.nextRunAt || (this.keys.has(spec.id) && this.keys.get(spec.id) !== key)) {
      this.keys.set(spec.id, key);
      await this.claim(spec.id, state.nextRunAt, this.nextAfter(spec, now)); return;
    }
    this.keys.set(spec.id, key);
    const due = Date.parse(state.nextRunAt);
    if (due > now) return;
    const next = this.nextAfter(spec, now);
    if (!(await this.claim(spec.id, state.nextRunAt, next))) return;
    await this.fire(spec, 'scheduled', state.nextRunAt);
  }

  /** A Scheduler that has slots: switched on, and set up. A paused one keeps its slots: they are skipped, and say so. */
  private armedFor(spec: SchedulerSpec): boolean { return spec.on === true && !schedulerGap(spec); }

  private nextAfter(spec: SchedulerSpec, at: number): string | null {
    const trigger = schedulerTrigger(spec.schedule, spec.timezone);
    return trigger ? nextRunTimes(trigger, new Date(at), 1)[0]?.toISOString() ?? null : null;
  }

  private async claim(machineId: string, expected: string | null, next: string | null): Promise<boolean> {
    const before = this.state(machineId), row = { ...before, nextRunAt: next, updatedAt: this.iso() };
    const won = await this.deps.store.claimSchedulerSlot(row, expected);
    if (won) this.states.set(machineId, row);
    else {
      /* another instance took it: read where it stands now */
      await this.fresh(machineId);
    }
    return won;
  }

  /** Read a Scheduler's state again from the storage another instance may have written to, and keep it. */
  private async fresh(machineId: string): Promise<SchedulerStateRow> {
    const row = await this.deps.store.getSchedulerState(machineId);
    if (row) this.states.set(machineId, row);
    return this.state(machineId);
  }

  /** A slot came (or is caught up): run it, or write why it is skipped (RG-03). */
  private async fire(spec: SchedulerSpec, trigger: SchedulerTrigger, dueAt: string): Promise<void> {
    const why = this.slotRefusal(spec);
    if (why) { await this.record(spec.id, { trigger, outcome: 'skipped', dueAt, reason: why }); return; }
    this.startRun(spec, trigger, dueAt);
  }

  /** Why a slot cannot run now, in the order RG-03 checks; null when it can. */
  private slotRefusal(spec: SchedulerSpec): string | null {
    if (this.deps.engine.halted) return 'Factory halted';
    if (spec.on !== true) return 'switched off';
    const st = this.state(spec.id);
    if (st.pausedAt) return `paused after ${MAX_FAILURES} failures`;
    const gap = schedulerGap(spec); if (gap) return `not set up (${gap})`;
    if (this.runsOf(spec.id).length) return 'still running';
    const room = this.deps.engine.roomForRun();
    return room ? (room.reason === 'halted' ? 'Factory halted' : 'floor limit') : null;
  }

  /**
   * After a restart: only the last slot missed is considered. Under 12 hours old it runs once, late (`catch_up`); older,
   * a `missed` line says so. Either way the next slot is counted from now. The claim keeps two instances to one.
   */
  private async catchUp(spec: SchedulerSpec): Promise<void> {
    const state = this.state(spec.id), now = this.now();
    if (!this.armedFor(spec) || !state.nextRunAt || Date.parse(state.nextRunAt) > now) return;
    const trigger = schedulerTrigger(spec.schedule, spec.timezone)!;
    const last = lastSlotAtOrBefore(trigger, new Date(now)) ?? new Date(state.nextRunAt);
    const lastIso = (last.getTime() < Date.parse(state.nextRunAt) ? new Date(state.nextRunAt) : last).toISOString();
    if (!(await this.claim(spec.id, state.nextRunAt, this.nextAfter(spec, now)))) return;
    if (now - Date.parse(lastIso) >= CATCH_UP_MS) {
      await this.record(spec.id, { trigger: 'scheduled', outcome: 'missed', dueAt: lastIso, reason: `server was off at ${lastIso}` });
      return;
    }
    if (state.pausedAt) { await this.record(spec.id, { trigger: 'catch_up', outcome: 'skipped', dueAt: lastIso, reason: `paused after ${MAX_FAILURES} failures` }); return; }
    await this.fire(spec, 'catch_up', lastIso);
  }

  // ---------- what a human does ----------

  /** Run now (RG-04): another run of its own, beside those running, even when switched off. Refused with the reason. */
  async runNow(machineId: string): Promise<SchedulerRunRow> {
    await this.init();
    const spec = this.spec(machineId);
    if (this.deps.engine.halted) throw new FactoryError('Run now refused: Factory halted');
    if (this.state(machineId).pausedAt) throw new FactoryError(`Run now refused: ${spec.name || 'the Scheduler'} is paused after ${MAX_FAILURES} failures. Resume it first.`);
    const gap = schedulerGap(spec);
    if (gap) throw new FactoryError(`Run now refused: ${spec.name || 'the Scheduler'} is not set up (${gap})`);
    const room = this.deps.engine.roomForRun();
    if (room) {
      const mine = this.runsOf(machineId).length;
      throw new FactoryError(room.reason === 'concurrent' ? `Run now refused. ${room.text} (${mine} from this Scheduler, ${Math.max(0, room.used - mine)} from other stations). Nothing was queued.` : `Run now refused. ${room.text}. Nothing was queued.`);
    }
    return this.startRun(spec, 'run_now', null);
  }

  /** Resume (RG-16): the failures go back to 0 and the pause is lifted. Nothing runs; the switch stays as it was. */
  async resume(machineId: string): Promise<void> {
    await this.init();
    this.spec(machineId);
    const st = await this.fresh(machineId);
    await this.saveStatus({ ...st, consecutiveFailures: 0, pausedAt: null, pausedReason: null });
    this.deps.changed?.();
  }

  /** A Scheduler's history, the latest first (50 at a time), each run with what its agent execution cost (CA-18). */
  async history(machineId: string, limit = 50, beforeIso?: string): Promise<SchedulerHistoryRow[]> {
    await this.init();
    const rows = await this.deps.store.listSchedulerRuns(machineId, Math.max(1, Math.min(200, limit)), beforeIso);
    const ids = [...new Set(rows.map((r) => r.executionId).filter((id): id is string => !!id))];
    const costs = ids.length && this.deps.executionCosts
      ? await this.deps.executionCosts(ids).catch((err) => { this.deps.logger.warn('Factory: could not price Scheduler runs', { error: String(err) }); return new Map<string, number | null>(); })
      : new Map<string, number | null>();
    return rows.map((r) => ({ ...r, costUsd: r.executionId ? costs.get(r.executionId) ?? null : null }));
  }

  // ---------- a run ----------

  private startRun(spec: SchedulerSpec, trigger: SchedulerTrigger, dueAt: string | null): SchedulerRunRow {
    /* the configuration is the one of the moment the run starts (S12) */
    const conf: SchedulerSpec = structuredClone(spec);
    const row: SchedulerRunRow = {
      id: randomUUID(), floorId: this.deps.floorId(), machineId: spec.id, trigger, outcome: 'running', dueAt,
      startedAt: this.iso(), finishedAt: null, ticketId: null, reason: null, executionId: null, deliverableId: null,
    };
    const r: Running = { row, executionId: null, cancelled: null, timer: null };
    this.running.set(row.id, r);
    this.deps.engine.outsideRunStarted();
    this.remember(row);
    void this.deps.store.saveSchedulerRun(row).catch((err) => this.deps.logger.warn('Factory: could not save a Scheduler run', { error: String(err) }));
    this.deps.changed?.();
    void this.execute(conf, r);
    return row;
  }

  private async execute(spec: SchedulerSpec, r: Running): Promise<void> {
    const name = spec.name || 'Scheduler';
    let res: AgentRunResult;
    try {
      const timeout = new Promise<AgentRunResult>((resolve) => {
        r.timer = setTimeout(() => {
          resolve({ status: 'failed', fields: {}, executionId: r.executionId, error: `hit the time allowed (${Math.round((this.deps.timeoutMs ?? RUN_TIMEOUT_MS) / 60_000)} min)`, reply: null, deliverableId: null });
          if (r.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(r.executionId).catch(() => undefined);
        }, this.deps.timeoutMs ?? RUN_TIMEOUT_MS);
        r.timer.unref?.();
      });
      res = await Promise.race([
        this.unreadable(spec).then((why) => why ? { status: 'failed' as const, fields: {}, executionId: null, error: why, reply: null, deliverableId: null } : this.deps.runAgent({
          runId: r.row.id, name, persona: spec.persona!, model: spec.model ?? null, prompt: spec.prompt ?? '',
          heading: `Factory scheduler: ${name}`, brief: schedulerBrief(spec, new Date(Date.parse(r.row.startedAt))),
          repos: spec.repos ?? [], boardId: spec.defaults?.boardId, outputSchema: SCHEDULER_OUTPUT_SCHEMA,
        }, (executionId) => { r.executionId = executionId; r.row.executionId = executionId; void this.deps.store.saveSchedulerRun(r.row).catch(() => undefined); })),
        timeout,
      ]);
    } catch (err) {
      res = { status: 'failed', fields: {}, executionId: r.executionId, error: err instanceof Error ? err.message : String(err), reply: null, deliverableId: null };
    }
    if (r.timer) clearTimeout(r.timer);
    const row = r.row;
    row.executionId = res.executionId ?? row.executionId; row.deliverableId = res.deliverableId ?? null;
    try {
      if (r.cancelled) { row.outcome = 'failed'; row.reason = r.cancelled; }
      else if (res.status === 'failed') { row.outcome = 'failed'; row.reason = res.error ?? 'The run failed'; }
      else {
        const answer = readAnswer(res.fields);
        if (answer.kind === 'invalid') { row.outcome = 'failed'; row.reason = `The agent's answer could not be used: ${answer.reason}`; }
        else if (answer.kind === 'nothing') { row.outcome = 'nothing'; row.reason = answer.reason; }
        else await this.createTicket(spec, row, answer.ticket);
      }
    } catch (err) {
      row.outcome = 'failed'; row.reason = `The ticket could not be created: ${err instanceof Error ? err.message : String(err)}`;
    }
    row.finishedAt = this.iso();
    this.running.delete(row.id);
    this.deps.engine.outsideRunEnded();
    this.deps.engine.spent?.(row.machineId, row.executionId);
    await this.deps.store.saveSchedulerRun(row).catch((err) => this.deps.logger.warn('Factory: could not save a Scheduler run', { error: String(err) }));
    this.remember(row);
    if (r.cancelled !== REMOVED) await this.countOutcome(spec, row);
    this.deps.changed?.();
  }

  /** Why a run cannot read one of its repositories (RG-13), or null: checked before the agent starts, which would run without it. */
  private async unreadable(spec: SchedulerSpec): Promise<string | null> {
    if (!this.deps.readRepository) return null;
    for (const ref of spec.repos ?? []) {
      try { await this.deps.readRepository(ref); }
      catch (err) {
        /* git says it on several lines: the one that names the error is kept */
        const lines = (err instanceof Error ? err.message : String(err)).split('\n').map((l) => l.trim()).filter(Boolean);
        const why = lines.find((l) => /^(error|fatal):/i.test(l)) ?? lines[lines.length - 1] ?? 'unknown error';
        return `The repository ${ref} could not be read: ${why.slice(0, 300).replace(/\.$/, '')}`;
      }
    }
    return null;
  }

  /** Created by the Factory from the answer: once per run (RG-10), born on the dock, the origin at the top of its thread. */
  private async createTicket(spec: SchedulerSpec, row: SchedulerRunRow, t: ProposedTicket): Promise<void> {
    if (row.ticketId) return;
    const name = spec.name || 'Scheduler', notes: string[] = [];
    const type = t.type && (TICKET_TYPES as readonly string[]).includes(t.type) ? t.type : (spec.defaults?.type ?? '');
    if (t.type && type !== t.type) notes.push(`type set to default: ${type || 'none'}`);
    const priority = t.priority && (TICKET_PRIORITIES as readonly string[]).includes(t.priority) ? t.priority : (spec.defaults?.priority ?? '');
    if (t.priority && priority !== t.priority) notes.push(`priority set to default: ${priority || 'none'}`);
    const author = `Factory → ${name}`;
    const created = await this.deps.createTicket({
      boardId: spec.defaults!.boardId!, title: t.title, description: t.description, type, priority,
      tags: schedulerTicketTags(spec), repos: spec.repos ?? [], author,
    });
    row.ticketId = created.id; row.outcome = 'ticket'; row.reason = notes.length ? notes.join('; ') : null;
    /* written now: a crash after this point never makes a second ticket for the same run */
    await this.deps.store.saveSchedulerRun(row).catch(() => undefined);
    const when = dateTimeFormat('en-GB', { timeZone: spec.timezone || 'UTC', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(Date.parse(row.dueAt ?? row.startedAt)));
    const how = row.trigger === 'run_now' ? 'Run now' : row.trigger === 'catch_up' ? 'Catch-up' : 'Scheduled';
    const origin = `**Proposed by ${name}, run of ${when} (${how})**\n\nCreated by the Factory from the agent's answer.${row.deliverableId ? ` The run also produced a deliverable: open it from the History tab of ${name}, on the floor.` : ''}`;
    await this.deps.writeOrigin(created.id, author, origin).catch((err) => this.deps.logger.warn('Factory: could not write a ticket\'s origin', { ticketId: created.id, error: String(err) }));
    /* born on the dock; a Scheduler removed meanwhile: in Inbound */
    const here = this.deps.engine.schedulers().some((s) => s.id === spec.id);
    await this.deps.engine.transfer(created.id, here ? { machineId: spec.id } : {});
  }

  /** Failures in a row, in the order runs end (RG-15); at 3 the Scheduler pauses. */
  private async countOutcome(spec: SchedulerSpec, row: SchedulerRunRow): Promise<void> {
    if (row.outcome !== 'failed' && row.outcome !== 'ticket' && row.outcome !== 'nothing') return;
    /* counted from the storage: another instance may have counted, paused or resumed since this one last read */
    const st = await this.fresh(spec.id).catch(() => this.state(spec.id));
    if (row.outcome === 'failed') {
      const n = st.consecutiveFailures + 1;
      const pause = n >= MAX_FAILURES && !st.pausedAt;
      await this.saveStatus({ ...st, consecutiveFailures: n, ...(pause ? { pausedAt: this.iso(), pausedReason: row.reason } : {}) });
    } else if (st.consecutiveFailures) await this.saveStatus({ ...st, consecutiveFailures: 0 });
  }

  private cancel(r: Running, why: string): void {
    r.cancelled = why;
    if (r.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(r.executionId).catch(() => undefined);
  }

  // ---------- state ----------

  private spec(machineId: string): SchedulerSpec {
    const spec = this.deps.engine.schedulers().find((s) => s.id === machineId);
    if (!spec) throw new FactoryError('No Scheduler with this id on the floor');
    return spec;
  }

  private state(machineId: string): SchedulerStateRow {
    return this.states.get(machineId) ?? { machineId, floorId: this.deps.floorId(), nextRunAt: null, consecutiveFailures: 0, pausedAt: null, pausedReason: null, updatedAt: this.iso() };
  }

  /** Write the failures in a row and the pause; never `next_run_at`, which only the claim moves. */
  private async saveStatus(row: SchedulerStateRow): Promise<void> {
    const next = { ...row, updatedAt: this.iso() };
    this.states.set(row.machineId, next);
    await this.deps.store.saveSchedulerStatus(next);
  }

  private async record(machineId: string, r: Pick<SchedulerRunRow, 'trigger' | 'outcome' | 'dueAt' | 'reason'>): Promise<void> {
    const nowIso = this.iso();
    const row: SchedulerRunRow = { id: randomUUID(), floorId: this.deps.floorId(), machineId, ...r, startedAt: nowIso, finishedAt: nowIso, ticketId: null, executionId: null, deliverableId: null };
    this.remember(row);
    await this.deps.store.saveSchedulerRun(row);
    this.deps.changed?.();
  }

  private remember(row: SchedulerRunRow): void {
    const list = (this.recent.get(row.machineId) ?? []).filter((x) => x.id !== row.id);
    list.unshift({ ...row });
    this.recent.set(row.machineId, list.slice(0, RECENT));
  }

  private runsOf(machineId: string): Running[] { return [...this.running.values()].filter((r) => r.row.machineId === machineId && !r.cancelled); }

  private iso(): string { return new Date(this.now()).toISOString(); }

  /** What the page is told of each Scheduler beside the layout. */
  views(): Record<string, SchedulerView> {
    const out: Record<string, SchedulerView> = {};
    for (const spec of this.deps.engine.schedulers()) {
      const st = this.state(spec.id), recent = this.recent.get(spec.id) ?? [];
      const done = recent.find((x) => x.outcome !== 'running') ?? null;
      const day = (iso: string) => dateTimeFormat('en-CA', { timeZone: spec.timezone || 'UTC' }).format(new Date(iso));
      const today = day(this.iso()), nextRunAt = this.armedFor(spec) && !st.pausedAt ? st.nextRunAt : null;
      out[spec.id] = {
        nextRunAt,
        upcoming: nextRunAt ? upcomingRuns(spec, nextRunAt, this.now()) : [],
        gap: schedulerGap(spec),
        paused: st.pausedAt ? { at: st.pausedAt, reason: st.pausedReason } : null,
        failures: st.consecutiveFailures,
        running: this.runsOf(spec.id).map((r) => ({ runId: r.row.id, trigger: r.row.trigger, startedAt: r.row.startedAt, executionId: r.executionId })),
        last: done ? { id: done.id, trigger: done.trigger, outcome: done.outcome, dueAt: done.dueAt, startedAt: done.startedAt, finishedAt: done.finishedAt, ticketId: done.ticketId, reason: done.reason } : null,
        today: recent.filter((x) => x.outcome === 'ticket' && x.finishedAt && day(x.finishedAt) === today).length,
      };
    }
    return out;
  }
}
