import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactoryFloorSummary, FactoryLayout, FactoryPatch, FactorySnapshot, FactoryTicket, MachineSpec } from './types';

/* a factory of two floors behind a fake API: what each call names as its floor is what the page showed when it was sent */
const belt = (id: string): MachineSpec => ({ id, kind: 'belt', x: 0, y: 0, w: 1, h: 1, dir: 0 });
const ticket = (id: string): FactoryTicket => ({ ticketId: id, machineId: null, info: null, x: 1, y: 1, phase: 'loose', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '', runId: null, note: '', handedAt: '' });
const snap = (id: string, name: string, machines: MachineSpec[], tickets: FactoryTicket[], seq = 1): FactorySnapshot => ({
  floor: { id, name, layout: { w: 10, h: 10, machines }, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } },
  tickets, arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T10:00:00.000Z', epoch: `e-${id}`, seq,
});
let server: Record<string, FactorySnapshot> = {};
let apiFloor: string | null = null, floorReads = 0, saves: { floor: string | null; layout: FactoryLayout }[] = [];
const summaries = (): FactoryFloorSummary[] => Object.values(server).map((s, i) => ({ id: s.floor.id, name: s.floor.name, color: '#60a5fa', position: i + 1, home: s.floor.id === 'default', machines: s.floor.layout.machines.length, tickets: s.tickets.length, items: 0, running: 0, needs: 0 }));
const here = () => server[apiFloor ?? 'default'];

vi.mock('./factoryApi', () => {
  class FactoryApiError extends Error { constructor(message: string, readonly status: number) { super(message); } }
  return {
    FactoryApiError, setApiFloor: (id: string | null) => { apiFloor = id; },
    factoryApi: {
      state: async () => { const s = here(); if (!s) throw new FactoryApiError('No such floor', 404); return structuredClone(s); },
      floors: async () => { floorReads++; return { floors: summaries(), states: structuredClone(Object.values(server)) }; },
      setLayout: async (layout: FactoryLayout) => { saves.push({ floor: apiFloor, layout }); const s = here()!; s.floor.layout = structuredClone(layout); return structuredClone(s); },
      createFloor: async ({ name }: { name?: string }) => { const id = `f-${Object.keys(server).length}`; server[id] = snap(id, name ?? 'Floor', [], []); return { floor: summaries().at(-1)!, floors: summaries() }; },
      removeFloor: async (id: string) => { const moved = server[id]!.tickets.length; server['default']!.tickets.push(...server[id]!.tickets); delete server[id]; return { removed: id, moved, floors: summaries() }; },
      stats: async () => { throw new Error('none'); },
      /* an action on a ticket answers with the floor that holds it, whatever floor the call named */
      transfer: async (ticketId: string) => structuredClone(Object.values(server).find((f) => f.tickets.some((t) => t.ticketId === ticketId))!),
    },
  };
});

import { resetFactoryHistory, useFactoryStore } from './factoryStore';

const store = () => useFactoryStore.getState();
const patch = (floorId: string, seq: number, over: Partial<FactoryPatch> = {}): FactoryPatch => ({ floorId, epoch: `e-${floorId}`, seq, tickets: [], removed: [], arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T10:00:01.000Z', ...over });

beforeEach(async () => {
  resetFactoryHistory(); floorReads = 0; saves = []; apiFloor = null;
  server = { default: snap('default', 'Product', [belt('a')], [ticket('t1')]), 'f-dev': snap('f-dev', 'Dev', [belt('d')], [ticket('t2'), ticket('t3')]) };
  useFactoryStore.setState({ snapshot: null, layout: null, floorId: null, floors: [], floorStates: {}, undoable: 0, redoable: 0 });
  await store().refresh();
  await store().loadFloors(true);
});

describe('a factory of several floors, in the page', () => {
  it('shows the home floor first, and holds the others beside it', () => {
    expect([store().floorId, apiFloor, store().snapshot?.floor.name]).toEqual(['default', 'default', 'Product']);
    expect(store().floors.map((f) => f.name)).toEqual(['Product', 'Dev']);
    expect(Object.keys(store().floorStates)).toEqual(['default', 'f-dev']);
    /* what the rest of Fleex asks: every ticket the factory holds, whatever its floor */
    expect([...store().managed].sort()).toEqual(['t1', 't2', 't3']);
  });

  it('goes to another floor: what it held of it at once, its calls name that floor, undo starts afresh', async () => {
    await store().setLayout({ w: 10, h: 10, machines: [belt('a'), belt('b')] });
    expect(store().undoable).toBe(1);
    await store().goToFloor('f-dev');
    expect([store().floorId, apiFloor, store().snapshot?.floor.name, store().layout?.machines.map((m) => m.id).join('')]).toEqual(['f-dev', 'f-dev', 'Dev', 'd']);
    expect([store().undoable, store().redoable]).toEqual([0, 0]);
    /* the floor left is kept as it was when it was left, edit included */
    expect(store().floorStates['default']?.floor.layout.machines.map((m) => m.id).join('')).toBe('ab');
    await store().setLayout({ w: 10, h: 10, machines: [belt('d'), belt('e')] });
    expect(saves.map((s) => s.floor)).toEqual(['default', 'f-dev']);
    expect(server['default']!.floor.layout.machines).toHaveLength(2);
  });

  it('keeps the other floors live from their own patches, and never draws them over the floor shown', () => {
    store().applyPatch(patch('f-dev', 2, { tickets: [ticket('t9')], removed: ['t2'] }));
    expect(store().floorStates['f-dev']?.tickets.map((t) => t.ticketId)).toEqual(['t3', 't9']);
    expect(store().snapshot?.tickets.map((t) => t.ticketId)).toEqual(['t1']);
    expect([...store().managed].sort()).toEqual(['t1', 't3', 't9']);
    /* one it already holds changes nothing */
    const held = store().floorStates;
    store().applyPatch(patch('f-dev', 2, { removed: ['t3'] }));
    expect(store().floorStates).toBe(held);
  });

  it('reads the floors again when a patch of another floor leaves a gap, or comes from a floor it does not know', async () => {
    const before = floorReads;
    server['f-dev']!.tickets = [ticket('t7')]; server['f-dev']!.seq = 9;
    store().applyPatch(patch('f-dev', 9));
    await vi.waitFor(() => expect(store().floorStates['f-dev']?.tickets.map((t) => t.ticketId)).toEqual(['t7']), { timeout: 5000 });
    expect(floorReads).toBeGreaterThan(before);
  });

  it('an answer about another floor is not drawn on this one', async () => {
    const shown = store().snapshot;
    /* an action on a ticket of Dev, from Product: the server answers with Dev */
    await store().transfer('t2', {});
    expect(store().snapshot).toBe(shown);
    /* one about this floor is */
    server['default']!.seq = 2;
    await store().transfer('t1', {});
    expect(store().snapshot).not.toBe(shown);
  });

  it('a new floor is listed at once; removing the floor shown comes back to the home floor with its tickets', async () => {
    const made = await store().createFloor('Lab');
    expect([made?.name, store().floors.map((f) => f.name)]).toEqual(['Lab', ['Product', 'Dev', 'Lab']]);
    await store().goToFloor('f-dev');
    expect(await store().removeFloor('f-dev')).toBe(2);
    expect([store().floorId, apiFloor, store().floors.map((f) => f.name)]).toEqual(['default', 'default', ['Product', 'Lab']]);
    expect(store().snapshot?.tickets.map((t) => t.ticketId)).toEqual(['t1', 't2', 't3']);
    expect(Object.keys(store().floorStates).sort()).toEqual(['default', 'f-2']);
  });

  it('falls back to the home floor when the one it showed last is gone', async () => {
    await store().goToFloor('f-dev');
    delete server['f-dev'];
    resetFactoryHistory();
    /* a reload: the browser remembers a floor that no longer exists */
    localStorage.setItem('fleex.factory.floor', 'f-dev');
    useFactoryStore.setState({ snapshot: null, layout: null, floorId: null, floors: [], floorStates: {} });
    await store().refresh();
    expect(store().snapshot).toBeNull();
    await store().refresh();
    expect([store().floorId, store().snapshot?.floor.name]).toEqual(['default', 'Product']);
  });
});
