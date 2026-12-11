import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { FactoryLayout, FactorySnapshot, MachineSpec } from './types';

const saved: FactoryLayout[] = [];
let failNext = false;
/** The tickets the server has: one that moves makes a poll that is not the same floor. */
let tickets: FactorySnapshot['tickets'] = [];
const snap = (layout: FactoryLayout): FactorySnapshot => ({
  floor: { id: 'default', name: 'Factory', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } },
  tickets, arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T10:00:00.000Z',
});
let server: FactoryLayout;
/** What a save waits for before the server has it (a database that is not next door). */
let slow: Promise<void> | undefined;

vi.mock('./factoryApi', () => ({
  setApiFloor: () => {}, FactoryApiError: class extends Error {},
  factoryApi: {
    state: async () => snap(server),
    setLayout: async (layout: FactoryLayout) => {
      await slow;
      if (failNext) { failNext = false; throw new Error('refused'); }
      saved.push(layout); server = structuredClone(layout);
      return snap(server);
    },
  },
}));

import { resetFactoryHistory, useFactoryStore } from './factoryStore';

const belt = (id: string, x: number): MachineSpec => ({ id, kind: 'belt', x, y: 0, w: 1, h: 1, dir: 0 });
const floor = (...ids: string[]): FactoryLayout => ({ w: 10, h: 10, machines: ids.map((id, i) => belt(id, i)) });
const ids = () => useFactoryStore.getState().layout!.machines.map((m) => m.id).join('');
const store = () => useFactoryStore.getState();

beforeEach(async () => {
  resetFactoryHistory(); saved.length = 0; failNext = false; tickets = [];
  server = floor('a');
  useFactoryStore.setState({ snapshot: null, layout: null, undoable: 0, redoable: 0 });
  await store().refresh();
});

describe('factory layout history', () => {
  it('takes back edits one by one, and puts them back', async () => {
    await store().setLayout(floor('a', 'b'));
    await store().setLayout(floor('a', 'b', 'c'));
    expect([ids(), store().undoable, store().redoable]).toEqual(['abc', 2, 0]);

    await store().undo();
    expect([ids(), store().undoable, store().redoable]).toEqual(['ab', 1, 1]);
    await store().undo();
    expect([ids(), store().undoable, store().redoable]).toEqual(['a', 0, 2]);
    await store().undo();   // nothing left to take back
    expect(ids()).toBe('a');

    await store().redo();
    await store().redo();
    expect([ids(), store().undoable, store().redoable]).toEqual(['abc', 2, 0]);
    expect(saved.map((l) => l.machines.length)).toEqual([2, 3, 2, 1, 2, 3]);
  });

  it('shows an edit, an undo and a redo at once, before the server answers: the page reads them as its own actions (buildFx.ts)', async () => {
    const edit = store().setLayout(floor('a', 'b'));
    expect(ids()).toBe('ab');
    await edit;
    const undo = store().undo();
    expect(ids()).toBe('a');
    await undo;
    const redo = store().redo();
    expect(ids()).toBe('ab');
    await redo;
  });

  it('a new edit after an undo drops what could be put back', async () => {
    await store().setLayout(floor('a', 'b'));
    await store().undo();
    await store().setLayout(floor('a', 'z'));
    expect([ids(), store().undoable, store().redoable]).toEqual(['az', 1, 0]);
    await store().redo();
    expect(ids()).toBe('az');
  });

  it('a drag is one step: what is previewed on the way is not remembered', async () => {
    store().beginEdit();
    store().previewLayout(floor('a', 'b'));
    store().previewLayout(floor('a', 'b', 'c'));
    await store().refresh();   // a poll in the middle of the drag changes nothing
    expect(ids()).toBe('abc');
    await store().setLayout(floor('a', 'b', 'c', 'd')).finally(() => store().endEdit());
    expect(store().undoable).toBe(1);
    await store().undo();
    expect(ids()).toBe('a');
  });

  it('saving the layout that is already there is not a step', async () => {
    await store().setLayout(store().layout!);
    expect(store().undoable).toBe(0);
  });

  it('a refused save falls back to what the server holds', async () => {
    failNext = true;
    await store().setLayout(floor('a', 'b'));
    expect(ids()).toBe('a');
  });

  it('saved() waits for every edit sent so far: what is asked of the server next sees them', async () => {
    /* a key asked for a webhook right after its board was chosen was refused: the server did not have the board yet */
    let arrive!: () => void;
    slow = new Promise<void>((r) => { arrive = r; });
    void store().setLayout(floor('a', 'b'));
    void store().setLayout(floor('a', 'b', 'c'));
    const settled = vi.fn();
    void store().saved().then(settled);
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).not.toHaveBeenCalled();
    arrive(); slow = undefined;
    await store().saved();
    expect(server.machines.map((m) => m.id).join('')).toBe('abc');
  });
});

describe('a poll that brings the same floor back', () => {
  it('keeps the layout the page holds, so what reads it is not handed a copy that changes nothing', async () => {
    const held = store().layout;
    /* a ticket moved: the snapshot is new, the layout comes as a fresh copy of the same floor */
    server = structuredClone(server); tickets = [{ ticketId: 't1' } as FactorySnapshot['tickets'][number]];
    await store().refresh();
    expect(store().snapshot!.tickets).toHaveLength(1);
    expect(store().layout).toBe(held);
    expect(store().snapshot!.floor.layout).toBe(held);
    /* a floor that did change is taken */
    server = floor('a', 'b'); tickets = [];
    await store().refresh();
    expect(ids()).toBe('ab');
  });
});

describe('a patch of the live feed', () => {
  it('brings where each zone with opening hours stands, and leaves it when it says nothing of it', async () => {
    const { patched } = await import('./factoryStore');
    const s: FactorySnapshot = { ...snap(floor('a')), zones: { z: { open: true, nextChange: '2026-11-15T18:00:00.000Z' } } };
    const p = { epoch: 'e', seq: 2, tickets: [], removed: [], arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T18:00:01.000Z' };
    expect(patched(s, { ...p, zones: { z: { open: false, nextChange: '2026-11-16T09:00:00.000Z' } } }).zones).toEqual({ z: { open: false, nextChange: '2026-11-16T09:00:00.000Z' } });
    expect(patched(s, p).zones).toEqual(s.zones);
  });
});
