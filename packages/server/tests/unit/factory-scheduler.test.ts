import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FactoryEngine, normaliseLayout } from '../../src/factory/engine.js';
import type { FactoryStorePort, SchedulerStorePort } from '../../src/factory/factory-store.port.js';
import { SchedulerService, schedulerTicketTags, previewRuns, upcomingRuns, readAnswer, schedulerBrief, schedulerGap, CATCH_UP_MS, type SchedulerView } from '../../src/factory/scheduler.js';
import type { AgentRunResult, StationRunResult } from '../../src/factory/station-runner.js';
import type { FactoryFloorRow, FactoryRunRow, FactoryTicketInfo, FactoryTicketRow, MachineSpec, SchedulerRunRow, SchedulerSpec, SchedulerStateRow } from '../../src/factory/types.js';

/** The factory tables and the Schedulers' in memory; reads hand out copies, as a database does. */
class MemoryStore implements FactoryStorePort, SchedulerStorePort {
  floors = new Map<string, FactoryFloorRow>();
  tickets = new Map<string, FactoryTicketRow>();
  states = new Map<string, SchedulerStateRow>();
  runs = new Map<string, SchedulerRunRow>();
  async getFloor(id: string) { return structuredClone(this.floors.get(id) ?? null); }
  async saveFloor(f: FactoryFloorRow) { this.floors.set(f.id, structuredClone(f)); }
  async listFloors() { return [...this.floors.values()].map((f) => structuredClone(f)); }
  async listTickets() { return [...this.tickets.values()].map((t) => structuredClone(t)); }
  async saveTicket(t: FactoryTicketRow) { this.tickets.set(t.ticketId, structuredClone(t)); }
  async removeTicket(id: string) { this.tickets.delete(id); }
  async listManagedTicketIds() { return [...this.tickets.keys()]; }
  async listItems() { return []; }
  async getItemByKey() { return null; }
  async saveItem() {}
  async getItem() { return null; }
  async listArchivedItems() { return []; }
  async saveItemBody() {}
  async getItemBody() { return null; }
  async listExitItems() { return []; }
  async countDropped() { return {}; }
  async listIntakePulls() { return []; }
  async saveIntakePull() {}
  async saveRun(_r: FactoryRunRow) {}
  async saveItemRun() {}
  async listItemRuns() { return []; }
  async listRecentItemRuns() { return []; }
  async listItemRunsSince() { return []; }
  async listRunsByTicket() { return []; }
  async listRecentRuns() { return []; }
  async listRunsSince() { return []; }
  async countRunsSince() { return 0; }
  async interruptRunningRuns() { return []; }
  async listSchedulerStates() { return [...this.states.values()].map((s) => structuredClone(s)); }
  async getSchedulerState(machineId: string) { return structuredClone(this.states.get(machineId) ?? null); }
  /* as the real stores: never `nextRunAt` on a row that exists */
  async saveSchedulerStatus(r: SchedulerStateRow) {
    const was = this.states.get(r.machineId);
    this.states.set(r.machineId, was ? { ...was, consecutiveFailures: r.consecutiveFailures, pausedAt: r.pausedAt, pausedReason: r.pausedReason, updatedAt: r.updatedAt } : structuredClone(r));
  }
  async claimSchedulerSlot(r: SchedulerStateRow, expected: string | null) {
    const was = this.states.get(r.machineId);
    if (!was) { this.states.set(r.machineId, structuredClone(r)); return true; }
    if (was.nextRunAt !== expected) return false;
    this.states.set(r.machineId, { ...was, nextRunAt: r.nextRunAt, updatedAt: r.updatedAt });
    return true;
  }
  async saveSchedulerRun(r: SchedulerRunRow) { this.runs.set(r.id, structuredClone(r)); }
  async listSchedulerRuns(machineId: string, limit: number) {
    return [...this.runs.values()].filter((r) => r.machineId === machineId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit).map((r) => structuredClone(r));
  }
  async listSchedulerRunsSince(floorId: string, sinceIso: string) { return [...this.runs.values()].filter((r) => r.floorId === floorId && r.startedAt >= sinceIso).map((r) => structuredClone(r)); }
  async interruptSchedulerRuns(floorId: string, nowIso: string, reason: string) {
    let n = 0;
    for (const r of this.runs.values()) if (r.floorId === floorId && r.outcome === 'running') { r.outcome = 'failed'; r.finishedAt = nowIso; r.reason = reason; n++; }
    return n;
  }
}

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

const SCHED: SchedulerSpec = {
  id: 'pm', kind: 'scheduler', x: 0, y: 0, w: 3, h: 3, name: 'Fleex continuous improvement', persona: 'product-manager', prompt: 'Find one improvement.',
  repos: ['oliviermadre/fleex'], schedule: { mode: 'daily', time: '04:00' }, timezone: 'Europe/Paris', defaults: { boardId: 'fleex', type: 'build', priority: 'none' }, on: true,
};
/* the dock is 0..2 × 0..2; an arm on its east side takes to a zone */
const ARM: MachineSpec = { id: 'arm', kind: 'arm', x: 3, y: 1, w: 1, h: 1, dir: 0 };
const ZONE: MachineSpec = { id: 'qualify', kind: 'zone', x: 4, y: 0, w: 3, h: 3, name: 'Qualify', release: 'manual' };

let store: MemoryStore;
let clock: number;
let engine: FactoryEngine;
let svc: SchedulerService;
let infos: Map<string, FactoryTicketInfo>;
let created: { boardId: string; title: string; type: string; priority: string; tags: string[]; repos: string[] }[];
let origins: [string, string][];
let cancelled: string[];
/** The agent runs waiting for an answer, in the order they started. */
let agents: { brief: string; resolve: (r: AgentRunResult) => void; started: (id: string) => void }[];

const answer = (fields: Record<string, unknown>): AgentRunResult => ({ status: 'completed', fields, executionId: 'exec', error: null, reply: null, deliverableId: null });
const view = (id = 'pm'): SchedulerView => (engine.snapshot().schedulers as Record<string, SchedulerView>)[id]!;

async function boot(machines: MachineSpec[] = [SCHED, ARM, ZONE], settings?: { maxRunsPerHour?: number; maxConcurrentRuns?: number }, opts: { timeoutMs?: number; costs?: Record<string, number | null>; unreadable?: string[] } = {}): Promise<void> {
  engine = new FactoryEngine({
    store, now: () => clock, logger: { warn: () => {}, info: () => {} }, timing: { armSwing: 0.2, stationRestMs: 0, teleportRestMs: 0 },
    loadTicket: async (id) => infos.get(id) ?? null, setStatus: async () => {},
    runner: { run: () => new Promise<StationRunResult>(() => {}) },
  });
  await engine.init();
  await engine.setLayout({ w: 10, h: 5, machines });
  if (settings) await engine.setSettings(settings);
  svc = new SchedulerService({
    engine, store, floorId: () => engine.floorId(), now: () => clock, logger: { warn: () => {}, info: () => {} }, timeoutMs: opts.timeoutMs,
    runAgent: (run, started) => new Promise<AgentRunResult>((resolve) => { agents.push({ brief: run.brief, resolve, started }); }),
    createTicket: async (t) => {
      created.push(t);
      const id = `t${created.length}`;
      infos.set(id, { id, displayId: 850 + created.length, title: t.title, type: t.type, priority: t.priority, status: 'doing', tags: t.tags, boardId: t.boardId, complexity: null, favorite: false, blocked: false });
      return { id, displayId: 850 + created.length };
    },
    writeOrigin: async (ticketId, _author, body) => { origins.push([ticketId, body]); },
    cancelExecution: async (id) => { cancelled.push(id); },
    ...(opts.unreadable ? { readRepository: async (ref: string) => { if (opts.unreadable!.includes(ref)) throw new Error("Cloning into bare repository '/x/gone.git'...\nERROR: Repository not found.\nfatal: Could not read from remote repository.\n"); } } : {}),
    ...(opts.costs ? { executionCosts: async (ids: string[]) => new Map(ids.filter((id) => id in opts.costs!).map((id) => [id, opts.costs![id]!])) } : {}),
  });
  engine.schedulerViews = () => svc.views() as unknown as Record<string, unknown>;
  await svc.init();
}

beforeEach(() => {
  store = new MemoryStore(); infos = new Map(); created = []; origins = []; cancelled = []; agents = [];
  clock = Date.parse('2026-11-29T21:14:00.000Z'); // 22:14 in Paris
});

describe('Scheduler layout', () => {
  it('is a 3 by 3 dock whose slug is fixed by the first name and survives a rename (T3)', () => {
    const placed = normaliseLayout({ w: 3, h: 3, machines: [{ ...SCHED, name: 'Scheduler', slug: undefined, w: 9, h: 1 } as MachineSpec] }).machines[0] as SchedulerSpec;
    expect([placed.w, placed.h, placed.slug]).toEqual([3, 3, undefined]);
    const named = normaliseLayout({ w: 3, h: 3, machines: [{ ...placed, name: 'Fleex continuous improvement' }] }).machines[0] as SchedulerSpec;
    expect(named.slug).toBe('fleex-continuous-improvement');
    const renamed = normaliseLayout({ w: 3, h: 3, machines: [{ ...named, name: 'Fleex PM' }] }).machines[0] as SchedulerSpec;
    expect(renamed.slug).toBe('fleex-continuous-improvement');
  });

  it('gives two Schedulers of the same name two slugs, so their tags never mix', () => {
    const out = normaliseLayout({ w: 9, h: 3, machines: [{ ...SCHED, slug: undefined }, { ...SCHED, id: 'b', x: 4, slug: undefined }] }).machines as SchedulerSpec[];
    expect(out.map((m) => m.slug)).toEqual(['fleex-continuous-improvement', 'fleex-continuous-improvement-2']);
  });

  it('is placed off, and is not set up until persona, prompt, board and a valid schedule are there (T8, CA-01)', () => {
    const placed = normaliseLayout({ w: 3, h: 3, machines: [{ id: 's', kind: 'scheduler', x: 0, y: 0, w: 3, h: 3, name: 'Scheduler' } as MachineSpec] }).machines[0] as SchedulerSpec;
    expect(placed.on).toBeUndefined();
    expect(schedulerGap(placed)).toBe('no persona');
    expect(schedulerGap({ ...SCHED, schedule: { mode: 'cron', cron: '0 25 * * *' } })).toMatch(/not a valid expression/);
    expect(schedulerGap(SCHED)).toBeNull();
  });

  it('previews the next weekday runs in the chosen zone, and changes with the zone (CA-03)', () => {
    const from = new Date('2026-11-29T12:00:00Z'); // a Sunday
    expect(previewRuns({ mode: 'cron', cron: '30 4 * * 1-5' }, 'Europe/Paris', from)).toEqual(['2026-11-30T03:30:00.000Z', '2026-12-01T03:30:00.000Z', '2026-12-02T03:30:00.000Z']);
    expect(previewRuns({ mode: 'cron', cron: '30 4 * * 1-5' }, 'America/New_York', from)[0]).toBe('2026-11-30T09:30:00.000Z');
    expect(previewRuns({ mode: 'cron', cron: '0 25 * * *' }, 'Europe/Paris', from)).toEqual([]);
  });

  it('gives the slots of the next 24 hours from the next one, for the dock to lay them on its day', () => {
    const now = Date.parse('2026-11-29T21:14:00Z'), cron = { schedule: { mode: 'cron' as const, cron: '0 9,13,17 * * *' }, timezone: 'Europe/Paris' };
    expect(upcomingRuns(cron, '2026-11-30T08:00:00.000Z', now)).toEqual(['2026-11-30T08:00:00.000Z', '2026-11-30T12:00:00.000Z', '2026-11-30T16:00:00.000Z']);
    expect(upcomingRuns({ schedule: { mode: 'daily', time: '04:00' }, timezone: 'Europe/Paris' }, '2026-11-30T03:00:00.000Z', now)).toEqual(['2026-11-30T03:00:00.000Z']);
    expect(upcomingRuns({ schedule: { mode: 'cron', cron: '* * * * *' }, timezone: 'UTC' }, '2026-11-29T21:15:00.000Z', now)).toHaveLength(48);
    /* a slot overdue (the server was off) stays first: the catch-up runs it */
    expect(upcomingRuns(cron, '2026-11-29T16:00:00.000Z', now)[0]).toBe('2026-11-29T16:00:00.000Z');
    expect(upcomingRuns(cron, '2026-12-05T08:00:00.000Z', now)).toEqual([]);
  });
});

describe('Scheduler tags', () => {
  const norm = (m: Partial<SchedulerSpec>) => normaliseLayout({ w: 3, h: 3, machines: [{ ...SCHED, ...m } as MachineSpec] }).machines[0] as SchedulerSpec;

  it('keeps the tag a Scheduler always had while its tags were never edited: no migration (RG2, CA2)', () => {
    expect(schedulerTicketTags({ slug: 'veille-a' })).toEqual(['source:scheduler', 'scheduler:veille-a']);
    expect(schedulerTicketTags({})).toEqual(['source:scheduler']);
    expect(norm({}).tags).toBeUndefined();
  });

  it('carries the tags set on a copy, not the original\'s, and an emptied list stays empty (RG3, RG4, CA3, CA4)', () => {
    expect(schedulerTicketTags({ slug: 'veille-a', tags: ['scheduler:veille-b', 'team:growth'] })).toEqual(['source:scheduler', 'scheduler:veille-b', 'team:growth']);
    expect(schedulerTicketTags({ slug: 'veille-a', tags: [] })).toEqual(['source:scheduler']);
    expect(norm({ tags: [] }).tags).toEqual([]);
  });

  it('never lets a source: tag in, and keeps the list short and clean whatever the API sends (RG6, RG7, CA7)', () => {
    const long = 'x'.repeat(100);
    const many = Array.from({ length: 25 }, (_, i) => `t${i}`);
    const tags = norm({ tags: [' a ', 'a', '', 'source:manual', long, 3 as unknown as string, ...many] }).tags!;
    expect(tags.slice(0, 2)).toEqual(['a', 'x'.repeat(80)]);
    expect(tags).toHaveLength(20);
    expect(tags.some((t) => t.startsWith('source:'))).toBe(false);
    expect(schedulerTicketTags({ tags: ['source:scheduler', 'x'] })).toEqual(['source:scheduler', 'x']);
  });

  it('keeps its tags through a rename (RG8, CA8)', () => {
    expect(norm({ name: 'Veille C', tags: ['scheduler:veille-b'] }).tags).toEqual(['scheduler:veille-b']);
  });
});

describe('the agent answer', () => {
  it('holds one ticket at most, or nothing with a reason; anything else cannot be used', () => {
    expect(readAnswer({ ticket: { title: '  Show  gate waits ', description: 'x' } })).toEqual({ kind: 'ticket', ticket: { title: 'Show gate waits', description: 'x', type: null, priority: null } });
    expect(readAnswer({ reason: 'Already ticketed' })).toEqual({ kind: 'nothing', reason: 'Already ticketed' });
    expect(readAnswer({ ticket: { title: '', description: 'x' } })).toEqual({ kind: 'invalid', reason: 'the ticket has no title' });
    expect(readAnswer({})).toEqual({ kind: 'invalid', reason: 'neither a ticket nor a reason' });
  });

  it('is asked for with a brief that says nothing of earlier tickets and forbids the CLI (CA-21, S3)', () => {
    const brief = schedulerBrief(SCHED, new Date('2026-11-30T03:00:00Z'));
    expect(brief).toContain('Do not create a ticket yourself with the CLI');
    expect(brief).toContain('04:00');
    expect(brief).not.toMatch(/#\d+/);
  });
});

describe('Scheduler runs', () => {
  it('runs at its slot and the ticket it proposes is born on the dock, tagged, then taken by an arm (CA-05)', async () => {
    await boot();
    await svc.tick();
    expect(view().nextRunAt).toBe('2026-11-30T03:00:00.000Z');
    expect(view().upcoming).toEqual(['2026-11-30T03:00:00.000Z']);
    clock = Date.parse('2026-11-30T03:00:05Z');
    await svc.tick();
    expect(agents).toHaveLength(1);
    expect(view().running).toHaveLength(1);
    expect(engine.snapshot().running).toBe(1);
    agents[0]!.resolve(answer({ ticket: { title: 'Show how long a ticket waited at each gate', description: 'At each gate…', type: 'nonsense' } }));
    await settle();
    expect(created).toEqual([{ boardId: 'fleex', title: 'Show how long a ticket waited at each gate', description: 'At each gate…', type: 'build', priority: 'none', tags: ['source:scheduler', 'scheduler:fleex-continuous-improvement'], repos: ['oliviermadre/fleex'], author: 'Factory → Fleex continuous improvement' }]);
    expect(origins[0]![1]).toContain('Proposed by Fleex continuous improvement, run of Mon 30 Nov, 04:00 (Scheduled)');
    const t = engine.snapshot().tickets.find((x) => x.ticketId === 't1')!;
    expect([t.machineId, t.phase, t.released]).toEqual(['pm', 'zone', true]);
    const v = view();
    expect([v.last?.outcome, v.last?.reason, v.today, v.running.length, engine.snapshot().running]).toEqual(['ticket', 'type set to default: build', 1, 0, 0]);
    for (let i = 0; i < 20; i++) { clock += 100; engine.tick(0.1); await settle(); }
    expect(engine.snapshot().tickets.find((x) => x.ticketId === 't1')!.machineId).toBe('qualify');
  });

  it('tags the ticket a run creates with the tags set on the Scheduler, after source:scheduler (CA3)', async () => {
    await boot([{ ...SCHED, tags: ['scheduler:veille', 'team:growth'] } as MachineSpec, ARM, ZONE]);
    await svc.runNow('pm');
    agents[0]!.resolve(answer({ ticket: { title: 'T', description: 'D' } }));
    await settle();
    expect(created[0]!.tags).toEqual(['source:scheduler', 'scheduler:veille', 'team:growth']);
  });

  it('lets nothing in from the floor: a ticket cannot be dropped on it', async () => {
    await boot();
    infos.set('x', { id: 'x', displayId: 1, title: 'x', type: 'build', priority: 'none', status: 'todo', tags: [], boardId: 'fleex', complexity: null, favorite: false, blocked: false });
    await engine.transfer('x', { machineId: 'qualify' });
    await expect(engine.move('x', { machineId: 'pm' })).rejects.toThrow(/only holds the tickets its runs created/);
  });

  it('starts a run on each Run now, beside those running, even switched off; the floor limit refuses one and queues nothing (CA-06, CA-07, CA-15)', async () => {
    await boot([{ ...SCHED, on: false }, ARM, ZONE], { maxConcurrentRuns: 3 });
    await svc.runNow('pm'); await svc.runNow('pm'); await svc.runNow('pm');
    expect(view().running).toHaveLength(3);
    await expect(svc.runNow('pm')).rejects.toThrow('Run now refused. Floor limit: 3 runs at once (3 from this Scheduler, 0 from other stations). Nothing was queued.');
    expect(agents).toHaveLength(3);
    expect([...store.runs.values()]).toHaveLength(3);
    for (const a of agents) a.resolve(answer({ ticket: { title: 'One', description: 'd' } }));
    await settle();
    expect(created).toHaveLength(3);
    expect(view().today).toBe(3);
  });

  it('gives the page each run in flight with its agent execution once started, so its live log can be opened', async () => {
    await boot();
    await svc.runNow('pm');
    expect(view().running).toEqual([expect.objectContaining({ trigger: 'run_now', executionId: null })]);
    agents[0]!.started('exec-42');
    expect(view().running[0]!.executionId).toBe('exec-42');
  });

  it('skips a slot while one of its runs (a Run now) is still running, and says so (D7, CA-08)', async () => {
    await boot();
    await svc.tick();
    clock = Date.parse('2026-11-30T02:52:00Z');
    await svc.runNow('pm');
    clock = Date.parse('2026-11-30T03:00:10Z');
    await svc.tick();
    expect(agents).toHaveLength(1);
    expect(view().last).toMatchObject({ outcome: 'skipped', reason: 'still running', trigger: 'scheduled' });
    expect(view().nextRunAt).toBe('2026-12-01T03:00:00.000Z');
  });

  it('skips a slot when the floor has used its runs of the hour, without counting a failure (CA-09)', async () => {
    await boot(undefined, { maxRunsPerHour: 0 });
    await svc.tick();
    clock = Date.parse('2026-11-30T03:00:10Z');
    await svc.tick();
    expect(agents).toHaveLength(0);
    expect(view().last).toMatchObject({ outcome: 'skipped', reason: 'floor limit' });
    expect(view().failures).toBe(0);
  });

  it('counts nothing proposed as a success, and an unusable answer as a failure (CA-10, CA-11)', async () => {
    await boot();
    await svc.runNow('pm');
    agents[0]!.resolve(answer({ ticket: { title: '', description: 'x' } }));
    await settle();
    expect(view()).toMatchObject({ failures: 1, last: { outcome: 'failed', reason: "The agent's answer could not be used: the ticket has no title" } });
    await svc.runNow('pm');
    agents[1]!.resolve(answer({ reason: 'The two areas I looked at already have open tickets (#845, #846).' }));
    await settle();
    expect(view()).toMatchObject({ failures: 0, last: { outcome: 'nothing' } });
    expect(created).toHaveLength(0);
  });

  it('fails a run whose repository cannot be read, before any agent is paid for (RG-13)', async () => {
    await boot([{ ...SCHED, repos: ['oliviermadre/gone'] }, ARM, ZONE], undefined, { unreadable: ['oliviermadre/gone'] });
    await svc.runNow('pm');
    await settle();
    expect(agents).toHaveLength(0);
    expect(view()).toMatchObject({ failures: 1, running: [], last: { outcome: 'failed', reason: 'The repository oliviermadre/gone could not be read: ERROR: Repository not found' } });
  });

  it('stops a run past the time allowed and counts it as a failure (CA-12)', async () => {
    await boot(undefined, undefined, { timeoutMs: 20 });
    await svc.runNow('pm');
    agents[0]!.started('exec-1');
    await new Promise((r) => setTimeout(r, 40));
    await settle();
    expect(cancelled).toEqual(['exec-1']);
    expect(view().last).toMatchObject({ outcome: 'failed', reason: 'hit the time allowed (0 min)' });
    agents[0]!.resolve(answer({ ticket: { title: 'late', description: 'd' } }));
    await settle();
    expect(created).toHaveLength(0);
  });

  it('pauses after 3 failures in a row, Run now on Off included; Resume runs nothing and keeps the switch (CA-13, CA-14, T10)', async () => {
    await boot([{ ...SCHED, on: false }, ARM, ZONE]);
    for (let i = 0; i < 3; i++) {
      await svc.runNow('pm');
      agents[i]!.resolve({ status: 'failed', fields: {}, executionId: null, error: 'repository oliviermadre/fleex cannot be read', reply: null, deliverableId: null });
      await settle();
    }
    expect(view().paused).toMatchObject({ reason: 'repository oliviermadre/fleex cannot be read' });
    await expect(svc.runNow('pm')).rejects.toThrow(/paused after 3 failures/);
    await svc.resume('pm');
    expect(view()).toMatchObject({ paused: null, failures: 0, running: [] });
    expect(agents).toHaveLength(3);
    expect((engine.snapshot().floor.layout.machines.find((m) => m.id === 'pm') as SchedulerSpec).on).toBeUndefined();
    await svc.runNow('pm');
    expect(agents).toHaveLength(4);
  });

  it('skips slots while paused, and nothing runs while switched off (RG-02, RG-16)', async () => {
    await boot([{ ...SCHED, on: false }, ARM, ZONE]);
    await svc.tick();
    expect(view().nextRunAt).toBeNull();
    clock = Date.parse('2026-11-30T03:00:10Z');
    await svc.tick();
    expect([...store.runs.values()]).toHaveLength(0);
  });

  it('refuses Run now and skips slots under the emergency stop (CA-23)', async () => {
    await boot();
    await svc.tick();
    await engine.setHalted(true);
    await expect(svc.runNow('pm')).rejects.toThrow('Run now refused: Factory halted');
    clock = Date.parse('2026-11-30T03:00:10Z');
    await svc.tick();
    expect(view().last).toMatchObject({ outcome: 'skipped', reason: 'Factory halted' });
  });

  it('sends the tickets waiting on a removed Scheduler\'s dock to Inbound: they were never routed (CA-24, RG-20)', async () => {
    await boot([SCHED, ZONE]);   // no arm: its tickets wait on the dock
    await svc.runNow('pm');
    agents[0]!.resolve(answer({ ticket: { title: 'Waits', description: 'd' } }));
    await settle();
    expect(engine.snapshot().tickets.find((t) => t.ticketId === 't1')!.machineId).toBe('pm');
    await engine.setLayout({ w: 10, h: 5, machines: [ZONE] });
    const inbound = engine.snapshot().floor.layout.machines.find((m) => m.kind === 'zone' && (m as { inbound?: boolean }).inbound)!;
    expect(inbound).toBeDefined();
    expect(engine.snapshot().tickets.find((t) => t.ticketId === 't1')!.machineId).toBe(inbound.id);
  });

  it('shows in its history what each run cost, from its agent execution (CA-18)', async () => {
    await boot(undefined, undefined, { costs: { 'exec-1': 0.42 } });
    await svc.runNow('pm');
    agents[0]!.started('exec-1');
    agents[0]!.resolve({ ...answer({ reason: 'Nothing tonight' }), executionId: 'exec-1' });
    await settle();
    clock = Date.parse('2026-11-30T03:00:10Z');
    await boot([{ ...SCHED, on: false }, ARM, ZONE], { maxRunsPerHour: 0 });
    await svc.runNow('pm').catch(() => undefined);
    const rows = await svc.history('pm');
    expect(rows.map((r) => [r.outcome, r.costUsd])).toEqual([['nothing', null]]);   // this instance has no pricing
    await boot(undefined, undefined, { costs: { 'exec-1': 0.42 } });
    expect((await svc.history('pm')).map((r) => [r.outcome, r.executionId, r.costUsd])).toEqual([['nothing', 'exec-1', 0.42]]);
  });

  it('stops the runs of a Scheduler removed: they create no ticket (CA-24)', async () => {
    await boot();
    await svc.runNow('pm');
    agents[0]!.started('exec-9');
    await engine.setLayout({ w: 10, h: 5, machines: [ARM, ZONE] });
    await svc.tick();
    expect(cancelled).toEqual(['exec-9']);
    agents[0]!.resolve(answer({ ticket: { title: 'x', description: 'd' } }));
    await settle();
    expect(created).toHaveLength(0);
  });
});

describe('two instances on the same storage', () => {
  it('never runs a slot twice when an instance whose cache is behind counts a failure (multi-instance)', async () => {
    await boot([{ ...SCHED }, ARM, ZONE]);
    const a = svc;
    await boot([{ ...SCHED }, ARM, ZONE]);
    const b = svc;
    await a.tick(); await b.tick();
    expect(store.states.get('pm')!.nextRunAt).toBe('2026-11-30T03:00:00.000Z');
    /* A takes the 04:00 slot; B has not ticked since */
    clock = Date.parse('2026-11-30T03:00:05Z');
    await a.tick();
    expect(agents).toHaveLength(1);
    expect(store.states.get('pm')!.nextRunAt).toBe('2026-12-01T03:00:00.000Z');
    /* a Run now on B fails: B writes the failure, and must not put the 04:00 slot back */
    await b.runNow('pm');
    agents[1]!.resolve({ status: 'failed', fields: {}, executionId: null, error: 'boom', reply: null, deliverableId: null });
    await settle();
    expect(store.states.get('pm')).toMatchObject({ nextRunAt: '2026-12-01T03:00:00.000Z', consecutiveFailures: 1 });
    await b.tick();
    expect(agents).toHaveLength(2);
  });

  it('counts failures from the storage: a pause set by one instance is not erased by the other', async () => {
    await boot([{ ...SCHED, on: false }, ARM, ZONE]);
    const a = svc;
    await boot([{ ...SCHED, on: false }, ARM, ZONE]);
    const b = svc;
    /* B starts a run before A fails three times */
    await b.runNow('pm');
    for (let i = 0; i < 3; i++) {
      await a.runNow('pm');
      agents[i + 1]!.resolve({ status: 'failed', fields: {}, executionId: null, error: `fail ${i}`, reply: null, deliverableId: null });
      await settle();
    }
    expect(store.states.get('pm')!.pausedAt).not.toBeNull();
    agents[0]!.resolve({ status: 'failed', fields: {}, executionId: null, error: 'fail on B', reply: null, deliverableId: null });
    await settle();
    expect(store.states.get('pm')).toMatchObject({ consecutiveFailures: 4, pausedReason: 'fail 2' });
  });
});

describe('after the server was off', () => {
  it('runs the last missed slot once when it is under 12 hours old, with one run for two instances (CA-16)', async () => {
    store.states.set('pm', { machineId: 'pm', floorId: 'default', nextRunAt: '2026-11-30T03:00:00.000Z', consecutiveFailures: 0, pausedAt: null, pausedReason: null, updatedAt: '' });
    clock = Date.parse('2026-11-30T06:12:00Z');
    await boot();
    const first = svc;
    await boot();
    expect(first).not.toBe(svc);
    expect(agents).toHaveLength(1);
    expect([...store.runs.values()][0]).toMatchObject({ trigger: 'catch_up', dueAt: '2026-11-30T03:00:00.000Z' });
    expect(store.states.get('pm')!.nextRunAt).toBe('2026-12-01T03:00:00.000Z');
  });

  it('writes one missed line, and runs nothing, for a slot 12 hours old or more', async () => {
    store.states.set('pm', { machineId: 'pm', floorId: 'default', nextRunAt: '2026-11-30T03:00:00.000Z', consecutiveFailures: 0, pausedAt: null, pausedReason: null, updatedAt: '' });
    clock = Date.parse('2026-11-30T03:00:00Z') + CATCH_UP_MS + 3_600_000;
    await boot();
    expect(agents).toHaveLength(0);
    expect([...store.runs.values()]).toEqual([expect.objectContaining({ outcome: 'missed', dueAt: '2026-11-30T03:00:00.000Z' })]);
  });

  it('fails the runs a previous process left running', async () => {
    store.runs.set('r', { id: 'r', floorId: 'default', machineId: 'pm', trigger: 'run_now', outcome: 'running', dueAt: null, startedAt: '2026-11-29T20:00:00.000Z', finishedAt: null, ticketId: null, reason: null, executionId: null, deliverableId: null });
    await boot();
    expect(store.runs.get('r')).toMatchObject({ outcome: 'failed', reason: 'Run interrupted by a server restart' });
  });
});

describe('what the page is told, several times a second', () => {
  it('builds no date formatter once warm (each one leaks native memory on Bun 1.3)', async () => {
    await boot();
    await svc.tick();
    view();
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    try { for (let i = 0; i < 20; i++) view(); expect(built).not.toHaveBeenCalled(); } finally { built.mockRestore(); }
  });
});
