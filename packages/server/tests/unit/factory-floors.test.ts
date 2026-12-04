import { describe, it, expect, beforeEach } from 'vitest';
import { FactoryEngine, FactoryError, normaliseLayout, type FactoryPeers, type OtherFloors } from '../../src/factory/engine.js';
import { createFactoryModule, type FactoryModule } from '../../src/factory/factory.module.js';
import type { FactoryStorePort } from '../../src/factory/factory-store.port.js';
import type { FactoryFloorRow, FactoryItemRow, FactoryLayout, FactoryRunRow, FactoryTicketRow, MachineSpec } from '../../src/factory/types.js';
import { groupRunMachines } from '../../src/factory/sqlite-factory-store.js';
import { planRunRepair, type RepairMachine } from '../../src/factory/run-repair.js';
import { EventBus } from '../../src/application/event-bus.js';

/** A store that keeps floors apart, as the real ones do: a ticket and an item are one floor's. */
function memoryStore() {
  const floors = new Map<string, FactoryFloorRow>(), tickets = new Map<string, FactoryTicketRow>(), items = new Map<string, FactoryItemRow>(), runs = new Map<string, FactoryRunRow>();
  const store = {
    getFloor: async (id: string) => structuredClone(floors.get(id) ?? null),
    saveFloor: async (f: FactoryFloorRow) => { floors.set(f.id, structuredClone(f)); },
    listFloors: async () => [...floors.values()].map((f) => structuredClone(f)),
    listTickets: async (floorId: string) => [...tickets.values()].filter((t) => t.floorId === floorId).map((t) => structuredClone(t)),
    saveTicket: async (t: FactoryTicketRow) => { tickets.set(t.ticketId, structuredClone(t)); },
    removeTicket: async (id: string) => { tickets.delete(id); },
    listManagedTicketIds: async () => [...tickets.keys()],
    listItems: async (floorId: string) => [...items.values()].filter((i) => i.floorId === floorId && !i.archivedAt).map((i) => structuredClone(i)),
    getItemByKey: async (source: string, key: string) => structuredClone([...items.values()].find((i) => i.source === source && i.sourceKey === key) ?? null),
    saveItem: async (i: FactoryItemRow) => { items.set(i.id, structuredClone(i)); },
    getItem: async (id: string) => structuredClone(items.get(id) ?? null),
    listArchivedItems: async () => [], saveItemBody: async () => {}, getItemBody: async () => null, listExitItems: async () => [],
    countDropped: async () => ({}), listIntakePulls: async () => [], saveIntakePull: async () => {},
    saveItemRun: async () => {}, listItemRuns: async () => [], listRecentItemRuns: async () => [], listItemRunsSince: async () => [],
    saveRun: async (r: FactoryRunRow) => { runs.set(r.id, structuredClone(r)); },
    listRunsByTicket: async () => [], listRecentRuns: async () => [], listRunsSince: async () => [], countRunsSince: async () => 0,
    interruptRunningRuns: async () => [],
    /* as the real ones: a run is told on the floor its machine stands on */
    rehomeMachines: async (floorId: string, ids: string[]) => { let n = 0; for (const r of runs.values()) if (ids.includes(r.machineId) && r.floorId !== floorId) { r.floorId = floorId; n++; } return n; },
    moveMachineRuns: async (from: string, to: string, floorId: string) => { let n = 0; for (const r of runs.values()) if (r.machineId === from) { r.machineId = to; r.floorId = floorId; n++; } return n; },
    listRunMachines: async () => groupRunMachines([...runs.values()].map((r) => ({ floor_id: r.floorId, machine_id: r.machineId, machine_name: r.machineName, executor: r.executor, started_at: r.startedAt }))),
  };
  return { store: store as unknown as FactoryStorePort, floors, tickets, items, runs };
}

const zone = (id: string, x: number, y: number, extra: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'zone', x, y, w: 2, h: 2, name: id, status: '', release: 'manual', ...extra } as MachineSpec);
const port = (id: string, x: number, y: number, role: 'departure' | 'arrival', extra: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'teleporter', x, y, w: 1, h: 1, role, name: id, ...extra } as MachineSpec);
const layout = (...machines: MachineSpec[]): FactoryLayout => ({ w: 0, h: 0, machines });
const nothing: OtherFloors = { machineIds: new Set(), webhooks: new Set(), arrivals: new Map() };

describe('normaliseLayout, among the other floors of a factory', () => {
  it('keeps a departure that leads to an arrival of another floor, and lets go of one that leads nowhere there', () => {
    const others: OtherFloors = { ...nothing, arrivals: new Map([['up', new Set(['in'])]]) };
    const out = normaliseLayout(layout(port('a', 0, 0, 'departure', { to: 'in', toFloor: 'up' }), port('b', 2, 0, 'departure', { to: 'gone', toFloor: 'up' }), port('c', 4, 0, 'departure', { to: 'in', toFloor: 'nowhere' })), { floorId: 'default', others });
    expect(out.machines.map((m) => [m.id, (m as { to?: string }).to, (m as { toFloor?: string }).toFloor])).toEqual([['a', 'in', 'up'], ['b', undefined, undefined], ['c', undefined, undefined]]);
  });

  it('takes a floor named as itself for no floor at all: the arrival is then one of its own', () => {
    const out = normaliseLayout(layout(port('a', 0, 0, 'departure', { to: 'in', toFloor: 'default' }), port('in', 2, 0, 'arrival')), { floorId: 'default', others: nothing });
    expect(out.machines[0]).toMatchObject({ to: 'in' });
    expect((out.machines[0] as { toFloor?: string }).toFloor).toBeUndefined();
  });

  it('leaves what a layout says of another floor as it is when the other floors are not known', () => {
    const out = normaliseLayout(layout(port('a', 0, 0, 'departure', { to: 'in', toFloor: 'up' })));
    expect(out.machines[0]).toMatchObject({ to: 'in', toFloor: 'up' });
  });

  it('refuses a machine id and a webhook identifier another floor already has', () => {
    const others: OtherFloors = { machineIds: new Set(['taken']), webhooks: new Set(['bugs']), arrivals: new Map() };
    expect(() => normaliseLayout(layout(zone('taken', 0, 0)), { floorId: 'default', others })).toThrow(/another floor/);
    expect(() => normaliseLayout(layout({ id: 'w', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Bugs', identifier: 'bugs' } as MachineSpec), { floorId: 'default', others })).toThrow(/another floor/);
    /* one without an identifier gets a free one, counted over every floor */
    const made = normaliseLayout(layout({ id: 'w', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Bugs' } as MachineSpec), { floorId: 'default', others });
    expect((made.machines[0] as { identifier: string }).identifier).not.toBe('bugs');
  });
});

describe('FactoryEngine: two floors of one factory', () => {
  let mem: ReturnType<typeof memoryStore>, ground: FactoryEngine, upper: FactoryEngine, engines: Map<string, FactoryEngine>;
  const info = (id: string) => ({ id, displayId: 1, title: id, type: '', priority: '', status: 'todo' as const, tags: [], boardId: 'b', complexity: null, favorite: false, blocked: false, repos: [], links: { prs: [], issues: 0, slack: 0 } });

  beforeEach(async () => {
    mem = memoryStore(); engines = new Map();
    const peers: FactoryPeers = {
      engine: (id) => engines.get(id) ?? null,
      holder: (ticketId) => [...engines.values()].find((e) => e.isManaged(ticketId)) ?? null,
      itemHolder: (source, key) => [...engines.values()].find((e) => e.holdsItem(source, key)) ?? null,
      others: (floorId) => {
        const machineIds = new Set<string>(), arrivals = new Map<string, Set<string>>();
        for (const [id, e] of engines) {
          if (id === floorId) continue;
          for (const m of e.layout().machines) machineIds.add(m.id);
          arrivals.set(id, new Set(e.layout().machines.filter((m) => m.kind === 'teleporter' && m.role === 'arrival').map((m) => m.id)));
        }
        return { machineIds, webhooks: new Set(), arrivals };
      },
      running: () => [...engines.values()].reduce((n, e) => n + e.ownRunning(), 0),
      runsLastHour: () => [...engines.values()].reduce((n, e) => n + e.ownRunsLastHour(), 0),
      interrupted: async () => new Set(),
    };
    const make = (floorId: string, name: string) => new FactoryEngine({
      store: mem.store, runner: { run: async () => ({ status: 'completed', outcome: 'ok', executionId: null }) } as never,
      loadTicket: async (id) => info(id), setStatus: async () => {}, logger: { warn: () => {}, info: () => {} },
      timing: { teleportRestMs: 0, stationRestMs: 0 }, floorId, fresh: { name }, factory: peers,
    });
    ground = make('default', 'Ground'); upper = make('up', 'Upper');
    engines.set('default', ground); engines.set('up', upper);
    await ground.init(); await upper.init();
    await upper.setLayout(layout(port('in', 0, 0, 'arrival'), zone('shelf', 4, 0)));
    await ground.setLayout(layout(zone('inbound', 0, 0, { inbound: true }), port('out', 4, 0, 'departure', { to: 'in', toFloor: 'up' })));
  });

  it('runs each floor under its own id, and saves each under it', async () => {
    expect([ground.floorId(), upper.floorId()]).toEqual(['default', 'up']);
    expect([...mem.floors.keys()].sort()).toEqual(['default', 'up']);
    expect(mem.floors.get('up')!.name).toBe('Upper');
  });

  it('sends what waits in a departure to its arrival on the other floor, where it is saved from then on', async () => {
    await ground.transfer('t1', { machineId: 'out' });
    expect(mem.tickets.get('t1')!.floorId).toBe('default');
    ground.tick(0.1);
    expect(ground.isManaged('t1')).toBe(false);
    expect(upper.isManaged('t1')).toBe(true);
    const there = upper.snapshot().tickets.find((t) => t.ticketId === 't1')!;
    expect([there.machineId, there.phase]).toEqual(['in', 'port']);
    await upper.flush();
    expect(mem.tickets.get('t1')).toMatchObject({ floorId: 'up', machineId: 'in' });
  });

  it('keeps it in the departure while the arrival over there is taken, the longest wait first once it is free', async () => {
    await upper.transfer('first', { machineId: 'shelf' });
    await ground.transfer('t1', { machineId: 'out' });
    ground.tick(0.1);
    expect(upper.isManaged('t1')).toBe(true);
    await ground.transfer('t2', { machineId: 'out' });
    ground.tick(0.1);
    /* the arrival still holds t1: t2 waits on the ground floor */
    expect(ground.isManaged('t2')).toBe(true);
    await upper.move('t1', { machineId: 'shelf' });
    ground.tick(0.1);
    expect(upper.isManaged('t2')).toBe(true);
  });

  it('refuses a ticket that already stands on another floor', async () => {
    await upper.transfer('t1', { machineId: 'shelf' });
    await expect(ground.transfer('t1')).rejects.toThrow(/another floor/);
  });

  it('counts the runs of every floor against the limits, which are the factory\'s', async () => {
    upper.outsideRunStarted(); upper.outsideRunStarted(); ground.outsideRunStarted();
    expect(ground.snapshot().running).toBe(3);
    expect(ground.roomForRun()).toMatchObject({ reason: 'concurrent', used: 3 });
    upper.outsideRunEnded();
    expect(ground.roomForRun()).toBeNull();
    expect(upper.snapshot().runsLastHour).toBe(3);
  });

  it('sends a ticket to the other floor\'s Inbound by hand, and everything it holds when it is emptied', async () => {
    await ground.transfer('t1'); await ground.transfer('t2');
    await ground.sendTo('t1', upper);
    const inbound = upper.layout().machines.find((m) => m.kind === 'zone' && m.inbound)!;
    expect(upper.snapshot().tickets.find((t) => t.ticketId === 't1')).toMatchObject({ machineId: inbound.id, phase: 'zone' });
    expect(await upper.moveAllTo(ground)).toBe(1);
    expect(ground.managedIds()).toEqual(new Set(['t1', 't2']));
    expect(mem.tickets.get('t1')!.floorId).toBe('default');
  });

  it('refuses to be emptied while a run is in flight', async () => {
    upper.outsideRunStarted();
    await expect(upper.moveAllTo(ground)).rejects.toThrow(FactoryError);
  });
});

describe('FactoryModule: the floors of a factory', () => {
  let mem: ReturnType<typeof memoryStore>, factory: FactoryModule;
  const open = (store: FactoryStorePort) => createFactoryModule({
    store, eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never,
    ticketStore: { getTicketById: async (id: string) => ({ toDTO: () => ({ id, displayId: 1, title: id, status: 'todo', boardId: 'b1', archivedAt: null }) }) } as never,
    skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
    applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never,
    logger: { warn: () => {}, info: () => {} },
  })!;

  beforeEach(async () => { mem = memoryStore(); factory = open(mem.store); await factory.ensureReady(); });

  it('starts with the home floor alone, on the ground', () => {
    expect(factory.listFloors()).toMatchObject([{ id: 'default', name: 'Factory', position: 1, home: true, tickets: 0 }]);
  });

  it('adds floors on top, each with a name, a colour of its own and the factory\'s limits', async () => {
    await factory.setSettings(null, { maxConcurrentRuns: 7 });
    const lab = await factory.createFloor({ name: 'Lab' }), qa = await factory.createFloor({});
    expect(lab).toMatchObject({ name: 'Lab', position: 2, home: false });
    expect(qa).toMatchObject({ name: 'Floor 3', position: 3 });
    expect(new Set(factory.listFloors().map((f) => f.color)).size).toBe(3);
    expect(factory.floor(lab.id).engine.snapshot().floor.settings.maxConcurrentRuns).toBe(7);
    expect(factory.floor(lab.id).engine.layout().machines.filter((m) => m.kind === 'zone' && m.inbound)).toHaveLength(1);
  });

  it('renames, repaints and reorders a floor; the others close ranks', async () => {
    const a = await factory.createFloor({ name: 'A' }), b = await factory.createFloor({ name: 'B' });
    await factory.updateFloor(b.id, { name: 'Bee', color: '#ABCDEF', position: 1 });
    expect(factory.listFloors().map((f) => [f.name, f.position, f.color])).toEqual([['Bee', 1, '#abcdef'], ['Factory', 2, expect.any(String)], ['A', 3, expect.any(String)]]);
    await expect(factory.updateFloor(a.id, { name: '  ' })).rejects.toThrow(/name/);
    await expect(factory.updateFloor(a.id, { color: 'red' })).rejects.toThrow(/#rrggbb/);
    expect(() => factory.floor('nope')).toThrow(/No floor/);
  });

  it('finds the floor of a ticket and of a machine, whichever it is', async () => {
    const lab = await factory.createFloor({ name: 'Lab' });
    await factory.floor(lab.id).engine.transfer('t1');
    expect(factory.holderOf('t1')!.id).toBe(lab.id);
    expect(factory.managedTicketIds()).toEqual(new Set(['t1']));
    const inbound = factory.floor(lab.id).engine.layout().machines[0]!;
    expect(factory.floorOfMachine(inbound.id)!.id).toBe(lab.id);
    expect(factory.refusesWorkflow('t1')).toMatch(/factory floor/);
  });

  it('stops and restarts every floor at once, and sets the limits on all of them', async () => {
    const lab = await factory.createFloor({ name: 'Lab' });
    await factory.setHalted(true);
    expect(factory.listFloors().map((f) => factory.floor(f.id).engine.snapshot().floor.settings.halted)).toEqual([true, true]);
    /* a floor made while the factory is stopped is stopped too */
    const late = await factory.createFloor({});
    expect(factory.floor(late.id).engine.snapshot().floor.settings.halted).toBe(true);
    await factory.setHalted(false);
    await factory.setSettings(lab.id, { maxRunsPerHour: 5, groups: [{ machine: 'm' }] });
    expect(factory.listFloors().map((f) => factory.floor(f.id).engine.snapshot().floor.settings.maxRunsPerHour)).toEqual([5, 5, 5]);
    expect(factory.floor(lab.id).engine.snapshot().floor.settings.groups?.[0]).toEqual({ machine: 'm' });
    expect(factory.floor().engine.snapshot().floor.settings.groups).toBeUndefined();
  });

  it('removes a floor: its tickets go to the home floor\'s Inbound, what led to it leads nowhere, its row is kept', async () => {
    const lab = await factory.createFloor({ name: 'Lab' }), top = await factory.createFloor({ name: 'Top' });
    const labEngine = factory.floor(lab.id).engine;
    await labEngine.setLayout({ ...labEngine.layout(), machines: [...labEngine.layout().machines, port('lab-in', 0, 0, 'arrival')] });
    const home = factory.floor().engine;
    await home.setLayout({ ...home.layout(), machines: [...home.layout().machines, port('to-lab', 0, 0, 'departure', { to: 'lab-in', toFloor: lab.id })] });
    expect(home.layout().machines.find((m) => m.id === 'to-lab')).toMatchObject({ to: 'lab-in', toFloor: lab.id });
    await labEngine.transfer('t1');
    await expect(factory.removeFloor('default')).rejects.toThrow(/home floor/);
    expect(await factory.removeFloor(lab.id)).toEqual({ removed: lab.id, moved: 1 });
    expect(factory.holderOf('t1')!.id).toBe('default');
    expect((home.layout().machines.find((m) => m.id === 'to-lab') as { to?: string }).to).toBeUndefined();
    expect(factory.listFloors().map((f) => [f.id, f.position])).toEqual([['default', 1], [top.id, 2]]);
    expect(mem.floors.get(lab.id)!.settings.archivedAt).toBeTruthy();
  });

  it('comes back with its floors after a restart, in their order, and without the removed ones', async () => {
    const a = await factory.createFloor({ name: 'A' }), b = await factory.createFloor({ name: 'B' });
    await factory.updateFloor(b.id, { position: 1 });
    await factory.removeFloor(a.id);
    await factory.floor(b.id).engine.transfer('t1');
    await factory.stop();
    const again = open(mem.store);
    await again.ensureReady();
    expect(again.listFloors().map((f) => [f.name, f.position, f.tickets])).toEqual([['B', 1, 1], ['Factory', 2, 0]]);
    expect(again.holderOf('t1')!.id).toBe(b.id);
  });

  it('gives one patch per floor that changed, each naming its floor', async () => {
    const lab = await factory.createFloor({ name: 'Lab' });
    factory.patches();
    expect(factory.patches()).toEqual([]);
    await factory.floor(lab.id).engine.transfer('t1');
    const patches = factory.patches();
    expect(patches.map((p) => p.floorId)).toEqual([lab.id]);
    expect(patches[0]!.tickets.map((t) => t.ticketId)).toEqual(['t1']);
  });
  describe('a station\'s name is its own in the whole factory', () => {
    const station = (id: string, name: string, over: Record<string, unknown> = {}): MachineSpec => ({ id, kind: 'station', x: 10, y: 10, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8, ...over } as MachineSpec);
    const put = (floorId: string, ...ms: MachineSpec[]) => { const e = factory.floor(floorId).engine; return e.setLayout({ ...e.layout(), machines: [...e.layout().machines.filter((m) => !ms.some((n) => n.id === m.id)), ...ms] }); };
    const nameOf = (floorId: string, id: string) => factory.floor(floorId).engine.layout().machines.find((m) => m.id === id)!.name;

    it('a station new to a floor takes the next free name, counted over every floor; a rename to a name taken is refused', async () => {
      const lab = await factory.createFloor({ name: 'Lab' });
      await put('default', station('a', 'Dev'));
      await put(lab.id, station('b', 'dev'));
      expect(nameOf(lab.id, 'b')).toBe('dev 2');
      await expect(put(lab.id, station('b', 'DEV'))).rejects.toThrow(/on the floor "Factory".*two stations cannot share a name/);
      await put(lab.id, station('b', 'Review'));
      expect(nameOf(lab.id, 'b')).toBe('Review');
    });

    it('a floor that already holds two stations of one name loads, runs and is saved; only a change to one of them waits for a new name', async () => {
      /* written as a server from before the rule wrote it */
      const row = mem.floors.get('default')!;
      mem.floors.set('default', { ...row, layout: { ...row.layout, machines: [...row.layout.machines, station('a', 'Dev'), station('b', 'Dev', { x: 20 })] } });
      const again = open(mem.store);
      await again.ensureReady();
      const e = again.floor().engine;
      expect(e.layout().machines.filter((m) => m.name === 'Dev')).toHaveLength(2);
      /* moving one, or changing anything else on the floor, is not refused */
      await e.setLayout({ ...e.layout(), machines: e.layout().machines.map((m) => (m.id === 'a' ? { ...m, y: 20 } : m)) });
      await expect(e.setLayout({ ...e.layout(), machines: e.layout().machines.map((m) => (m.id === 'a' ? { ...m, ref: 'other' } as MachineSpec : m)) })).rejects.toThrow(/on this floor/);
      await e.setLayout({ ...e.layout(), machines: e.layout().machines.map((m) => (m.id === 'a' ? { ...m, name: 'Dev back', ref: 'other' } as MachineSpec : m)) });
      await e.setLayout({ ...e.layout(), machines: e.layout().machines.map((m) => (m.id === 'b' ? { ...m, ref: 'other' } as MachineSpec : m)) });
    });

    it('suggests a name from what the station runs, never one that is taken', async () => {
      const asked: string[] = [];
      const withModel = createFactoryModule({
        store: mem.store, eventBus: new EventBus(), config: { get: () => ({ factoryEnabled: true }) } as never, ticketStore: {} as never,
        skillStore: {} as never, personaStore: {} as never, agentEventStore: {} as never, executeAgent: {} as never, runPanel: {} as never,
        applyTicketMutation: { execute: async () => {} } as never, submitDeliverable: {} as never, postComment: {} as never, logger: { warn: () => {}, info: () => {} },
        complete: async (_system, prompt) => { asked.push(prompt); return '<name>Triage</name>'; },
      })!;
      await withModel.ensureReady();
      const e = withModel.floor().engine;
      await e.setLayout({ ...e.layout(), machines: [...e.layout().machines, station('a', 'Triage'), station('b', 'Station', { x: 20, prompt: 'Sort the bug by severity.' })] });
      expect(await withModel.suggestName('b')).toEqual({ name: 'Triage 2' });
      expect(asked[0]).toContain('Sort the bug by severity.');
      expect(asked[0]).toContain('<names_taken>\nTriage\n</names_taken>');
      await expect(withModel.suggestName('nope')).rejects.toThrow(/Only a station/);
      /* no model on this server */
      await expect(factory.suggestName('b')).rejects.toThrow(/Only a station|no model/);
    });
  });

  describe('a machine keeps its runs', () => {
    const station = (id: string, name: string): MachineSpec => ({ id, kind: 'station', x: 10, y: 10, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8 } as MachineSpec);
    const ran = (id: string, machineId: string, machineName: string, startedAt: string, floorId = 'default'): FactoryRunRow =>
      ({ id, ticketId: 't1', floorId, machineId, machineName, executor: 'agent', status: 'completed', outcome: 'ok', executionId: null, error: null, startedAt, finishedAt: startedAt });
    const withMachine = (floorId: string, m: MachineSpec) => { const e = factory.floor(floorId).engine; return e.setLayout({ ...e.layout(), machines: [...e.layout().machines, m] }); };
    const without = (floorId: string, id: string) => { const e = factory.floor(floorId).engine; return e.setLayout({ ...e.layout(), machines: e.layout().machines.filter((m) => m.id !== id) }); };

    it('cut from a floor and put down on another under its id, its runs are told there', async () => {
      const lab = await factory.createFloor({ name: 'Lab' });
      await withMachine('default', station('dev', 'Dev'));
      await mem.store.saveRun(ran('r1', 'dev', 'Dev', '2026-11-10T10:00:00.000Z'));
      /* still on the home floor: the lab cannot take its id */
      await expect(withMachine(lab.id, station('dev', 'Dev'))).rejects.toThrow(/another floor/);
      await without('default', 'dev');
      await withMachine(lab.id, station('dev', 'Dev'));
      expect(mem.runs.get('r1')).toMatchObject({ machineId: 'dev', floorId: lab.id });
    });

    it('built again under a new id, its runs are given to it by name: a dry run first, then for good', async () => {
      const lab = await factory.createFloor({ name: 'Lab' });
      await mem.store.saveRun(ran('r1', 'old-dev', 'Dev', '2026-11-10T10:00:00.000Z'));
      await mem.store.saveRun(ran('r2', 'old-qa', 'QA', '2026-11-10T11:00:00.000Z'));
      await withMachine(lab.id, station('new-dev', 'dev '));
      const dry = await factory.reattachRuns();
      expect(dry).toMatchObject({ applied: false, moved: 0 });
      expect(dry.moves.map((m) => [m.from.machineId, m.from.floor, m.to.id, m.to.floor, m.why])).toEqual([['old-dev', 'Factory', 'new-dev', 'Lab', 'name']]);
      expect(dry.left.map((l) => [l.from.machineId, l.reason])).toEqual([['old-qa', 'no machine of this name on any floor']]);
      expect(mem.runs.get('r1')).toMatchObject({ machineId: 'old-dev', floorId: 'default' });

      const done = await factory.reattachRuns({ apply: true, map: { 'old-qa': 'new-dev' } });
      expect(done).toMatchObject({ applied: true, moved: 2, left: [] });
      expect([...mem.runs.values()].map((r) => [r.machineId, r.floorId])).toEqual([['new-dev', lab.id], ['new-dev', lab.id]]);
      expect(await factory.reattachRuns()).toMatchObject({ moves: [], left: [] });
    });
  });
});

describe('planRunRepair', () => {
  const row = (machineId: string, machineName: string, over: Partial<{ floorId: string; executor: string; firstAt: string; lastAt: string }> = {}) =>
    ({ floorId: 'default', machineId, machineName, executor: 'agent', runs: 3, firstAt: '2026-11-01T00:00:00.000Z', lastAt: '2026-11-10T00:00:00.000Z', ...over });
  const on = (id: string, name: string, over: Partial<RepairMachine> = {}): RepairMachine => ({ id, floorId: 'up', floor: 'Upper', name, kind: 'station', exec: 'agent', ...over });
  const floors = new Map([['default', 'Ground'], ['up', 'Upper']]);

  it('leaves alone a machine that stands where its runs say, and brings to its floor one that left it', () => {
    const plan = planRunRepair([row('a', 'A', { floorId: 'up' }), row('b', 'B')], [on('a', 'A'), on('b', 'B')], floors);
    expect(plan.moves.map((m) => [m.from.machineId, m.to.id, m.why])).toEqual([['b', 'b', 'floor']]);
    expect(plan.left).toEqual([]);
  });

  it('does not guess between several machines of one name, unless one alone runs the same way', () => {
    const two = planRunRepair([row('old', 'Dev')], [on('d1', 'Dev'), on('d2', 'Dev')], floors);
    expect(two.moves).toEqual([]);
    expect(two.left[0]).toMatchObject({ reason: '2 machines of this name', candidates: [{ id: 'd1' }, { id: 'd2' }] });
    const told = planRunRepair([row('old', 'Dev')], [on('d1', 'Dev'), on('d2', 'Dev', { exec: 'human_gate' })], floors);
    expect(told.moves.map((m) => m.to.id)).toEqual(['d1']);
  });

  it('keeps kinds apart, and does not merge two machines that ran at the same time', () => {
    const plan = planRunRepair(
      [row('old-exit', 'Done', { executor: 'exit' }), row('old', 'Dev'), row('dev', 'Dev', { floorId: 'up', firstAt: '2026-11-05T00:00:00.000Z' }), row('old-pm', '', { executor: 'scheduler' })],
      [on('done', 'Done'), on('dev', 'Dev'), on('pm', 'PM', { kind: 'scheduler', exec: undefined })], floors,
    );
    expect(plan.moves).toEqual([]);
    expect(Object.fromEntries(plan.left.map((l) => [l.from.machineId, l.reason]))).toEqual({
      'old-exit': 'no machine of this name on any floor',
      old: 'the machine of this name already ran while this one still did',
      'old-pm': "a Scheduler's runs do not keep its name",
    });
    expect(plan.left.find((l) => l.from.machineId === 'old-pm')!.candidates.map((c) => c.id)).toEqual(['pm']);
  });

  it('follows what it is told by id, and says when that machine is on no floor', () => {
    const plan = planRunRepair([row('x', 'Whatever'), row('y', 'Other')], [on('d1', 'Dev')], floors, { x: 'd1', y: 'gone' });
    expect(plan.moves.map((m) => [m.from.machineId, m.to.id, m.why])).toEqual([['x', 'd1', 'map']]);
    expect(plan.left.map((l) => l.reason)).toEqual(['no machine gone on any floor']);
  });
});
