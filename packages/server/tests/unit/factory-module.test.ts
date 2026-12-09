/**
 * What the Factory module hears from the rest of Fleex: a comment that launches
 * something, a reply to a question, a skill or a panel launched by its button,
 * and a workflow asked for on a ticket of the floor.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventBus } from '../../src/application/event-bus.js';
import { FactoryModule, createFactoryModule } from '../../src/factory/factory.module.js';
import type { FactoryStorePort } from '../../src/factory/factory-store.port.js';
import type { FactoryFloorRow, FactoryTicketRow } from '../../src/factory/types.js';
import type { MentionTargetType } from '../../src/domain/events.js';

function memoryStore(): FactoryStorePort {
  const floors = new Map<string, FactoryFloorRow>(), tickets = new Map<string, FactoryTicketRow>();
  return {
    getFloor: async (id) => floors.get(id) ?? null,
    saveFloor: async (f) => { floors.set(f.id, structuredClone(f)); },
    listFloors: async () => [...floors.values()],
    listTickets: async () => [...tickets.values()],
    saveTicket: async (t) => { tickets.set(t.ticketId, structuredClone(t)); },
    removeTicket: async (id) => { tickets.delete(id); },
    listManagedTicketIds: async () => [...tickets.keys()],
    listItems: async () => [], getItemByKey: async () => null, saveItem: async () => {}, countDropped: async () => ({}), listIntakePulls: async () => [], listExitItems: async () => [], saveItemBody: async () => {}, getItemBody: async () => null, saveIntakePull: async () => {}, saveItemRun: async () => {}, listItemRuns: async () => [],
    saveRun: async () => {},
    listRunsByTicket: async () => [], listRecentRuns: async () => [], listRunsSince: async () => [], countRunsSince: async () => 0,
    interruptRunningRuns: async () => [],
  } as FactoryStorePort;
}

let bus: EventBus;
let enabled: boolean;
let factory: FactoryModule;

const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const comment = (ticketId: string, authorType: 'user' | 'agent', mentions: MentionTargetType[] = []) => bus.emit({
  type: 'comment.posted', commentId: 'c1', ticketId, authorType, authorName: 'someone', occurredAt: new Date(),
  createdMentions: mentions.map((targetType, i) => ({ mentionId: `m${i}`, targetAgent: 'x', targetType })),
});

beforeEach(async () => {
  bus = new EventBus(); enabled = true;
  const ticket = { toDTO: () => ({ id: 'a', displayId: 1, title: 'A', status: 'todo', boardId: 'b1', archivedAt: null }) };
  factory = createFactoryModule({
    store: memoryStore(), eventBus: bus,
    config: { get: () => ({ factoryEnabled: enabled }) } as never,
    ticketStore: { getTicketById: async (id: string) => (id === 'a' ? ticket : null) } as never,
    skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
    applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
    logger: { warn: () => {}, info: () => {} },
  })!;
  await factory.ensureReady();
  await factory.engine.transfer('a');
});

describe('FactoryModule: what it hears from the ticket thread', () => {
  it('takes a comment of a person that launches an agent, a skill or a panel as a launch by hand', async () => {
    const launched = vi.spyOn(factory.engine, 'launchedByHand'), answered = vi.spyOn(factory.engine, 'answered');
    for (const kind of ['agent', 'skill', 'panel'] as const) comment('a', 'user', [kind]);
    await settle();
    expect(launched.mock.calls).toEqual([['a'], ['a'], ['a']]);
    expect(answered).not.toHaveBeenCalled();
  });

  it('takes a plain reply of a person as a possible answer, whatever else it mentions', async () => {
    const launched = vi.spyOn(factory.engine, 'launchedByHand'), answered = vi.spyOn(factory.engine, 'answered');
    comment('a', 'user');
    comment('a', 'user', ['human']);
    await settle();
    expect(answered.mock.calls).toEqual([['a'], ['a']]);
    expect(launched).not.toHaveBeenCalled();
  });

  it('ignores what an agent writes, tickets that are not on the floor, and everything when the Factory is off', async () => {
    const launched = vi.spyOn(factory.engine, 'launchedByHand'), answered = vi.spyOn(factory.engine, 'answered');
    comment('a', 'agent', ['agent']);
    comment('elsewhere', 'user', ['agent']);
    enabled = false;
    comment('a', 'user', ['agent']);
    await factory.launchedByHand('a');
    await settle();
    expect(launched).not.toHaveBeenCalled();
    expect(answered).not.toHaveBeenCalled();
  });

  it('passes on a skill or a panel launched by its button, for a ticket of the floor only', async () => {
    const launched = vi.spyOn(factory.engine, 'launchedByHand');
    await factory.launchedByHand('a');
    await factory.launchedByHand('elsewhere');
    expect(launched.mock.calls).toEqual([['a']]);
  });

  it('refuses a workflow on a ticket of the floor, and on no other', () => {
    expect(factory.refusesWorkflow('a')).toMatch(/factory floor/);
    expect(factory.refusesWorkflow('elsewhere')).toBeNull();
    enabled = false;
    expect(factory.refusesWorkflow('a')).toBeNull();
  });
});

describe('FactoryModule: an agent run launched by hand', () => {
  // WHY (#955): an @mention, a skill, a panel or a workflow launched by a person on a ticket of the floor never
  // reached the floor. The ticket stayed "waiting for you" in Needs you while an agent was working on it.
  const agentRun = (id: string) => factory.engine.snapshot().tickets.find((t) => t.ticketId === id)?.agentRun;

  it('shows on the ticket while its execution runs, and leaves once it ends, whatever way it ends', async () => {
    expect(agentRun('a')).toBeUndefined();
    factory.executionChanged({ executionId: 'e1', ticketId: 'a', status: 'running' });
    expect(agentRun('a')).toMatchObject({ executionId: 'e1' });
    factory.executionChanged({ executionId: 'e2', ticketId: 'a', status: 'running' });
    factory.executionChanged({ executionId: 'e1', ticketId: 'a', status: 'completed' });
    expect(agentRun('a')).toMatchObject({ executionId: 'e2' });       // another one still runs
    factory.executionChanged({ executionId: 'e2', ticketId: 'a', status: 'interrupted' });
    expect(agentRun('a')).toBeUndefined();
  });

  it('ignores executions with no ticket (routines) and leaves other tickets alone', () => {
    factory.executionChanged({ executionId: 'e1', ticketId: null, status: 'running' });
    factory.executionChanged({ executionId: 'e2', ticketId: 'elsewhere', status: 'running' });
    expect(agentRun('a')).toBeUndefined();
  });

  it('does not count in the factory limits', () => {
    factory.executionChanged({ executionId: 'e1', ticketId: 'a', status: 'running' });
    expect(factory.engine.snapshot().running).toBe(0);
  });
});

describe('FactoryModule: what it reads, and when', () => {
  it('re-reads a ticket of the floor when it is changed elsewhere in Fleex, and no other', async () => {
    const changed = vi.spyOn(factory.engine, 'ticketChanged');
    bus.emit({ type: 'ticket.updated', ticketId: 'a', changes: {}, occurredAt: new Date() } as never);
    bus.emit({ type: 'ticket.moved', ticketId: 'a', occurredAt: new Date() } as never);
    bus.emit({ type: 'ticket.updated', ticketId: 'elsewhere', changes: {}, occurredAt: new Date() } as never);
    await settle();
    expect(changed.mock.calls).toEqual([['a'], ['a']]);
  });

  it('loads the floor on its own once the flag is on, without waiting for the Factory page, and reads nothing while it is off', async () => {
    vi.useFakeTimers();
    try {
      enabled = false;
      const reads = vi.fn(async () => null);
      const store = { ...memoryStore(), getFloor: reads };
      const off = createFactoryModule({
        store, eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: enabled }) } as never,
        ticketStore: {} as never, skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
        applyTicketMutation: {} as never, submitDeliverable: {} as never, postComment: {} as never, logger: { warn: () => {}, info: () => {} },
      })!;
      off.start();
      await vi.advanceTimersByTimeAsync(2000);
      expect(reads).not.toHaveBeenCalled();
      enabled = true;
      await vi.advanceTimersByTimeAsync(500);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(off.managedTicketIds()).not.toBeNull();
      await off.stop();
    } finally { vi.useRealTimers(); }
  });

  it('tries a floor that could not be loaded again after a while, not at every tick', async () => {
    vi.useFakeTimers();
    try {
      const reads = vi.fn(async () => { throw new Error('down'); });
      const broken = createFactoryModule({
        store: { ...memoryStore(), getFloor: reads }, eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
        ticketStore: {} as never, skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
        applyTicketMutation: {} as never, submitDeliverable: {} as never, postComment: {} as never, logger: { warn: () => {}, info: () => {} },
      })!;
      broken.start();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(reads).toHaveBeenCalledTimes(2);
      await broken.stop();
    } finally { vi.useRealTimers(); }
  });
});

describe('FactoryModule: what left by an exit', () => {
  it('lists the tickets an exit shipped over the period, as they are now, the latest first, and the items archived there', async () => {
    const day = 86_400_000, ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const run = (ticketId: string, shipped: string, machineId = 'out', executor = 'exit') => ({ id: `r-${ticketId}-${machineId}`, ticketId, floorId: 'default', machineId, machineName: 'Out', executor, status: 'completed', outcome: 'shipped', executionId: null, error: null, startedAt: ago(3 * day), finishedAt: shipped });
    const runs = [run('a', ago(2 * day)), run('gone', ago(day)), run('a', ago(10 * day)), run('a', ago(day), 'dev', 'agent')];
    const store = factory.store as unknown as Record<string, unknown>;
    store['listRecentRuns'] = async (_f: string, _n: number, machineId: string) => runs.filter((r) => r.machineId === machineId);
    store['listExitItems'] = async (_f: string, machineId: string, since: string) => (machineId === 'out' && since < ago(day) ? [{ id: 'i1', machineId: 'out', source: 'gmail', title: 'Invoice', author: 'Ana', url: null, tags: [], createdAt: ago(2 * day), archivedAt: ago(day / 2) }] : []);
    const log = await factory.exitLog('out', 7);
    expect(log.days).toBe(7);
    expect(log.tickets.map((t) => [t.ticketId, t.displayId, t.title, t.status])).toEqual([['gone', null, 'A ticket deleted since', null], ['a', 1, 'A', 'todo']]);
    expect(log.items).toMatchObject([{ itemId: 'i1', source: 'gmail', title: 'Invoice' }]);
    expect((await factory.exitLog('out', 1)).tickets).toEqual([]);
    expect(log.exits).toEqual([{ machineId: 'out', name: 'Out', onFloor: false }]);
    expect(log.tickets[0]!.machineId).toBe('out');
    expect(log.tickets.map((t) => t.outcome)).toEqual(['shipped', 'shipped']);
    runs[0] = { ...runs[0]!, outcome: 'cancelled' };
    expect((await factory.exitLog('out', 7)).tickets.map((t) => [t.ticketId, t.outcome])).toEqual([['gone', 'shipped'], ['a', 'cancelled']]);
  });

  it('gathers every exit of the floor, each named, with those the runs only remember', async () => {
    const day = 86_400_000, ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const run = (ticketId: string, machineId: string, machineName: string) => ({ id: `r-${ticketId}-${machineId}`, ticketId, floorId: 'default', machineId, machineName, executor: 'exit', status: 'completed', outcome: 'shipped', executionId: null, error: null, startedAt: ago(3 * day), finishedAt: ago(day) });
    const store = factory.store as unknown as Record<string, unknown>;
    let asked: unknown = 'not asked';
    store['listRunsSince'] = async () => [{ ...run('a', 'x1', 'Delivery'), finishedAt: ago(day / 2) }, run('a', 'old', 'Old exit'), { ...run('a', 'dev', 'Dev'), executor: 'agent' }];
    store['listExitItems'] = async (_f: string, machineId: string | null) => { asked = machineId; return []; };
    await factory.engine.setLayout({ version: 2, w: 0, h: 0, machines: [{ id: 'x1', kind: 'exit', x: 0, y: 0, w: 3, h: 3, name: 'Delivery' }, { id: 'x2', kind: 'exit', x: 5, y: 0, w: 3, h: 3, name: '' }] } as never);
    const log = await factory.exitLog(null, 7);
    expect(asked).toBeNull();
    expect(log.machineId).toBeNull();
    expect(log.exits).toEqual([{ machineId: 'x1', name: 'Delivery', onFloor: true }, { machineId: 'x2', name: 'Exit', onFloor: true }, { machineId: 'old', name: 'Old exit', onFloor: false }]);
    expect(log.tickets.map((t) => t.machineId)).toEqual(['x1', 'old']);
  });
});

describe('FactoryModule: a script station on an item', () => {
  it('runs its workspace lines in a folder of the item\'s own, the item in the environment, and answers with what they printed', async () => {
    const ran: { command: string; cwd: string }[] = [];
    const shell = async (command: string, o: { cwd: string }) => { ran.push({ command, cwd: o.cwd }); return { stdout: command.includes('archive') ? 'Archived 1 message\n' : '', stderr: '', exitCode: 0 }; };
    const m = createFactoryModule({
      store: memoryStore(), eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
      ticketStore: { getTicketById: async () => null } as never, skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
      applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never, logger: { warn: () => {}, info: () => {} },
      host: { shell, exists: async () => true, workspacePath: (id: string) => `/ws/${id}`, workspaceRepoPath: (id: string, n: string) => `/ws/${id}/${n}` },
    })!;
    const station = { id: 's', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Archiver', exec: 'script', outcomes: ['ok', 'ko'], cap: 2,
      script: { lines: [{ target: 'workspace', kind: 'command', value: 'gog gmail archive "$FLEEX_ITEM_KEY"' }, { target: 'org/api', kind: 'command', value: 'make test' }], missing: 'ignore', onFail: 'all' } };
    const item = { id: 'i1', floorId: 'default', source: 'gmail', sourceKey: '1a20cdcfb877b396', title: 'Re: devis', author: 'Ana', excerpt: '', url: null, tags: [], fields: { labels: ['INBOX'] }, messages: 1, lastActivityAt: '', intakeId: null, machineId: null, state: null, archivedAt: null, archivedReason: null, createdAt: '', updatedAt: '' };
    const res = await (m as unknown as { home: { runScript: (s: unknown, id: string, i: unknown) => Promise<{ outcome: string; reply?: string }> } }).home.runScript(station, 'i1', item);
    expect(res.outcome).toBe('ok');
    expect(ran[0]).toEqual({ command: "mkdir -p '/ws/factory-item-i1'", cwd: '/' });
    expect(ran).toHaveLength(2);                                                 // the repository line has nothing to run for
    expect(ran[1]!.cwd).toBe('/ws/factory-item-i1');
    expect(ran[1]!.command).toContain("export FLEEX_ITEM_KEY='1a20cdcfb877b396'");
    expect(ran[1]!.command).toContain("export FLEEX_ITEM_FIELD_LABELS='INBOX'");
    expect(ran[1]!.command.endsWith('gog gmail archive "$FLEEX_ITEM_KEY"')).toBe(true);
    expect(res.reply).toContain('Archived 1 message');
  });
});

describe('FactoryModule: the links of a ticket, and its pull requests read on GitHub (#842)', () => {
  const links = [
    { type: 'repository', ref: 'o/fleex' }, { type: 'github_pr', ref: 'O/Fleex#12' }, { type: 'github_pr', ref: 'o/fleex#12' },
    { type: 'github_issue', ref: 'o/fleex#3' }, { type: 'slack_message', ref: 'C1/p1' }, { type: 'slack_message', ref: 'C1/p2' },
  ];
  const summary = (ref: string) => ({ ref, state: 'OPEN' as const, isDraft: false, ciStatus: 'failed' as const, counts: {} });
  let gh: { fetchPRCiSummaries: ReturnType<typeof vi.fn>; fetchPRCiDetail: ReturnType<typeof vi.fn> };
  let mod: FactoryModule;
  beforeEach(() => {
    gh = {
      fetchPRCiSummaries: vi.fn(async (prs: { org: string; name: string; number: number }[]) => new Map(prs.filter((p) => p.number !== 404).map((p) => { const ref = `${p.org}/${p.name}#${p.number}`; return [ref, summary(ref)]; }))),
      fetchPRCiDetail: vi.fn(async (p: { org: string; name: string; number: number }) => ({ ...summary(`${p.org}/${p.name}#${p.number}`), mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })),
    };
    const ticket = { toDTO: () => ({ id: 'a', displayId: 1, title: 'A', status: 'todo', boardId: 'b1', archivedAt: null, links }) };
    mod = createFactoryModule({
      store: memoryStore(), eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
      ticketStore: { getTicketById: async () => ticket } as never,
      skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
      applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
      logger: { warn: () => {}, info: () => {} }, github: gh as never,
    })!;
  });
  const readPrs = (refs: string[], detail: string[] = []) => (mod as unknown as { home: { readPrs(r: string[], d: string[]): Promise<Map<string, unknown>> } }).home.readPrs(refs, detail);   // a floor reads GitHub; the home floor here

  it('gives the floor the pull requests of a ticket (lowercase, once each) and how many issues and Slack messages it links', async () => {
    await mod.ensureReady(); await mod.engine.transfer('a');
    expect(mod.engine.snapshot().tickets[0]!.info!.links).toEqual({ prs: ['o/fleex#12'], issues: 1, slack: 2 });
  });

  it('asks the merge state only of the pull requests that need it, and keeps what GitHub said for a moment', async () => {
    const first = await readPrs(['o/a#1', 'o/a#2'], ['o/a#2']);
    expect(first.get('o/a#2')).toMatchObject({ mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' });
    expect(first.get('o/a#1')).toEqual({ state: 'OPEN', isDraft: false, ciStatus: 'failed' });
    expect(gh.fetchPRCiDetail).toHaveBeenCalledTimes(1);
    await readPrs(['o/a#1', 'o/a#2'], ['o/a#2']);
    expect(gh.fetchPRCiSummaries).toHaveBeenCalledTimes(1);
    expect(gh.fetchPRCiDetail).toHaveBeenCalledTimes(1);
  });

  it('fails when GitHub answered for none of them, so that the floor says GitHub cannot be reached', async () => {
    await expect(readPrs(['o/a#404'])).rejects.toThrow('GitHub did not answer');
    expect((await readPrs(['o/a#404', 'o/a#5'])).has('o/a#5')).toBe(true);
  });
});

describe('FactoryModule: a Scheduler just placed', () => {
  it('serves the floor once a Scheduler with no state yet is placed: its view must not rebuild the snapshot that asks for it', async () => {
    const empty = async () => [];
    const schedulerStore = {
      listSchedulerStates: empty, getSchedulerState: async () => null, saveSchedulerStatus: async () => {}, claimSchedulerSlot: async () => true,
      saveSchedulerRun: async () => {}, listSchedulerRuns: empty, listSchedulerRunsSince: empty, interruptSchedulerRuns: async () => 0,
    };
    const placed = createFactoryModule({
      store: memoryStore(), eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
      ticketStore: { getTicketById: async () => null } as never,
      skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
      applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
      logger: { warn: () => {}, info: () => {} },
      schedulerStore: schedulerStore as never, createTicket: { execute: async () => { throw new Error('no ticket here'); } } as never,
    })!;
    await placed.ensureReady();
    const layout = placed.engine.snapshot().floor.layout;
    await placed.engine.setLayout({ ...layout, machines: [...layout.machines, { id: 's', kind: 'scheduler', x: 20, y: 20, w: 3, h: 3, name: 'Scheduler' } as never] });
    const snap = placed.engine.snapshot();
    expect((snap.schedulers as Record<string, { gap: string | null; nextRunAt: string | null }>).s).toMatchObject({ gap: 'no persona', nextRunAt: null });
  });
});
