import { create } from 'zustand';
import { useTicketStore } from '../stores/ticketStore';
import { toast } from '../lib/toast';
import { FactoryApiError, factoryApi, setApiFloor, type PullResult } from './factoryApi';
import { shelvesOf, type ShelfEntry } from './exitShelf';
import { exitRows } from './FactoryExitLog';
import { DEFAULT_MACHINE_SORT, type MachineSort } from './machineSort';
import type { FactoryFloorInfo, FactoryFloorSummary, FactoryLayout, FactoryPatch, FactorySettings, FactorySnapshot, FactoryStats, StatsMetric, Target } from './types';

interface FactoryState {
  /** False on a storage driver without Factory tables, or before the first status call. */
  supported: boolean;
  enabled: boolean;
  snapshot: FactorySnapshot | null;
  /**
   * The floor shown: a factory has one floor or several, and the page shows one at a time. Null until the first read
   * (the server then answers with the home floor, or with the floor this browser showed last).
   */
  floorId: string | null;
  /** Every floor of the factory, from the ground up: what the rail, the stack and the Floor menu list. */
  floors: FactoryFloorSummary[];
  /** Each floor as last read or patched, by id: what the page knows of the floors it does not show (the one shown is `snapshot`). */
  floorStates: Record<string, FactorySnapshot>;
  /** Read every floor again; not more often than every few seconds unless `force`. */
  loadFloors: (force?: boolean) => Promise<void>;
  /** Show another floor: what is held of it at once, then as the server has it. Undo starts afresh there. */
  goToFloor: (id: string) => Promise<void>;
  /** A new floor on top of the others; null when the server refused (it said why). */
  createFloor: (name?: string) => Promise<FactoryFloorInfo | null>;
  updateFloor: (id: string, patch: { name?: string; color?: string | null; position?: number }) => Promise<boolean>;
  /** Remove a floor: how many tickets and items went to the home floor's Inbound, or null when refused. */
  removeFloor: (id: string) => Promise<number | null>;
  /** Send a ticket or an item to another floor's Inbound, by hand; false when the server refused (it said why). */
  sendToFloor: (ticketId: string, floorId: string) => Promise<boolean>;
  /** Send several tickets or items to another floor's Inbound, one after the other, the floors read again once at the end: how many went. */
  sendManyToFloor: (ticketIds: readonly string[], floorId: string) => Promise<number>;
  /** When the snapshot arrived, on the page's own clock (`performance.now()`): what moves keeps moving from there. */
  receivedAt: number;
  /** The layout being edited: ahead of the server between a local edit and its save. */
  layout: FactoryLayout | null;
  /**
   * A ticket to bring into view once the floor shows it: a link `/factory?ticket=<id>` (from another app, through the
   * desktop's `fleex://factory/ticket/<id>`). One-shot: the page goes to it, opens its peek, and clears it.
   */
  focus: string | null;
  requestFocus: (ticketId: string | null) => void;
  /** Tickets handed over to the Factory, for what shows them elsewhere in Fleex (the Work view's context and thread). */
  managed: ReadonlySet<string>;
  /** What the floor did over the last `statsDays` days; null until first loaded. */
  stats: FactoryStats | null;
  statsDays: number;
  /** What the floor did over the last 7 days, whatever period the stats are shown for: a Jev station's lanes count over it. */
  week: FactoryStats | null;
  /**
   * Each exit's shelf: the last that left by it over the same period (`exitShelf.ts`), read with the stats. Null until
   * first read; a read that fails keeps the last one.
   */
  exitShelves: Readonly<Record<string, readonly ShelfEntry[]>> | null;
  loadStats: (days?: number) => Promise<void>;
  /**
   * The floor the Stats, Exits and Archived views read: null for the floor shown, `all` for the whole factory, or a
   * floor's id. One choice for the three views, kept for the session.
   */
  statsScope: string | null;
  setStatsScope: (scope: string | null) => void;
  /** The column the floor's machine table is sorted by, and which way. Kept for the session, whatever the floor or period. */
  statsSort: MachineSort;
  setStatsSort: (sort: MachineSort) => void;
  /** The total the production graph draws (the tile chosen), for the session. */
  statsMetric: StatsMetric;
  setStatsMetric: (metric: StatsMetric) => void;
  /** Day or week, as chosen over 30 and 90 days, for the session; null: as the server cuts the period. */
  statsGrain: 'day' | 'week' | null;
  setStatsGrain: (grain: 'day' | 'week') => void;
  loadStatus: () => Promise<void>;
  loadManaged: () => Promise<void>;
  refresh: () => Promise<void>;
  /** What the server pushed on the `factory` channel: applied on the floor held, or the whole floor read again on a gap. */
  applyPatch: (patch: FactoryPatch) => void;
  /** Show a layout without saving it (a drag in progress). Pair with `endEdit`. */
  previewLayout: (layout: FactoryLayout) => void;
  beginEdit: () => void;
  endEdit: () => void;
  setLayout: (layout: FactoryLayout) => Promise<void>;
  /** Settles once every layout edit made so far is saved: what the server is asked next sees them (a key for a webhook whose board was just chosen). */
  saved: () => Promise<void>;
  /** How many layout edits can be taken back, and put back. */
  undoable: number;
  redoable: number;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  setSettings: (patch: Partial<FactorySettings>) => Promise<void>;
  /** Hand a ticket over (onto a machine, or into Inbound): false when the server refused it (the API call already raised a toast). */
  transfer: (ticketId: string, target: Target, floor?: string | null) => Promise<boolean>;
  move: (ticketId: string, target: Target) => Promise<void>;
  release: (ticketId: string, arm?: string) => Promise<void>;
  /** A batch zone's lot: form one now, run its action again, or let it out as it is. */
  lot: (machineId: string, what: 'form' | 'retry' | 'release') => Promise<void>;
  /** The failed run of one ticket a zone let out: run it again, or let the ticket out without it. */
  releaseRun: (ticketId: string, what: 'retry' | 'skip') => Promise<void>;
  /** True once the decision went through: the caller may then drop the reason's draft. */
  resolve: (ticketId: string, outcome: string, reason?: string) => Promise<boolean>;
  setAside: (ticketId: string) => Promise<void>;
  /** With an outcome the ticket leaves its station by that arm; without, the station runs again. */
  putBack: (ticketId: string, outcome?: string) => Promise<void>;
  power: (machineId: string, on: boolean) => Promise<void>;
  /** The emergency stop: on, nothing moves and every run is cut; off, the floor carries on. */
  halt: (on: boolean) => Promise<void>;
  ackNotice: () => Promise<void>;
  retry: (ticketId: string) => Promise<void>;
  giveBack: (ticketId: string) => Promise<void>;
  /** Archive an item (soft delete). */
  archiveItem: (itemId: string) => Promise<void>;
  /** Bring an archived item back to the intake it came in by. */
  bringBack: (itemId: string) => Promise<void>;
  /** Change what the Factory keeps of an item (title, author, link, text, tags, its source's fields). */
  editItem: (itemId: string, patch: Parameters<typeof factoryApi.editItem>[1]) => Promise<void>;
  /** Make an item by hand, as a source would send it: what became of it, or null when the server refused it (it said why). */
  ingest: (item: Parameters<typeof factoryApi.ingest>[0]) => Promise<'new' | 'updated' | 'back' | 'dropped' | 'moved' | 'seen' | null>;
  /** Pull a Gmail intake now; null when the request itself failed. */
  pullIntake: (machineId: string) => Promise<PullResult | null>;
  /** Make a ticket a favourite, or not: a favourite carries its name on the floor. Changes the ticket itself, as the star does everywhere in Fleex. */
  star: (ticketId: string, on: boolean) => Promise<void>;
}

/** Edits in flight: while one is, a poll must not put the older server layout back. */
let pendingLayoutSaves = 0;
/** Every layout save sent so far: settled once the server holds what the page shows. */
let saving: Promise<void> = Promise.resolve();
/** The cut asked of the server: the one chosen, over 30 and 90 days only (by the hour and over 7 days, the server's). */
export const grainFor = (days: number, grain: 'day' | 'week' | null): 'day' | 'week' | undefined => (grain && days >= 30 ? grain : undefined);

/**
 * Layout history, for undo in build mode. `committed` is the last layout that was saved or received,
 * as opposed to a drag in progress. It lives for the page session only: a reload starts afresh.
 */
const HISTORY = 60;
/**
 * The last polled snapshot, but for the server's clock: a poll that brings the same floor back is dropped, so the page
 * (which renders from the whole store) is not rendered again for nothing several times a second. It is still taken
 * now and then, for the ages the page works out from the server's clock.
 */
let lastPolled = '';
let lastPolledAt = 0;
const SAME_SNAPSHOT_KEPT_MS = 10_000;
const pollKey = (s: FactorySnapshot): string => JSON.stringify({ ...s, serverTime: null });
/**
 * The live feed the floor held is at (see `FactoryPatch`): which patches it already holds. A snapshot from before the
 * last patch applied (an action's answer that crossed it) is older than what is shown, and is dropped.
 */
let feed: { epoch: string; seq: number } | null = null;
let reading: Promise<void> | null = null;
let committed: FactoryLayout | null = null;
let past: FactoryLayout[] = [];
let future: FactoryLayout[] = [];
/** When every floor was last read, and the read owed once that is long enough ago: other floors are read every few seconds at most. */
const FLOORS_EVERY_MS = 3000;
let floorsAt = -Infinity;
let floorsDue: ReturnType<typeof setTimeout> | null = null;
/** The floor this browser showed last: a reload comes back to it. */
const FLOOR_KEY = 'fleex.factory.floor';
const lastFloor = (): string | null => { try { return localStorage.getItem(FLOOR_KEY); } catch { return null; } };
const keepFloor = (id: string | null): void => { try { if (id) localStorage.setItem(FLOOR_KEY, id); else localStorage.removeItem(FLOOR_KEY); } catch { /* private mode */ } };
/** Test hook: forget the history. */
export function resetFactoryHistory(): void {
  feed = null; reading = null; lastPolled = ''; lastPolledAt = 0; committed = null; past = []; future = []; pendingLayoutSaves = 0; saving = Promise.resolve();
  floorsAt = -Infinity; if (floorsDue) clearTimeout(floorsDue); floorsDue = null; setApiFloor(null); keepFloor(null);
}

/** A floor with a patch of its live feed applied: whole tickets replaced, added or taken off, the rest as the patch says. */
export function patched(s: FactorySnapshot, p: FactoryPatch): FactorySnapshot {
  const changed = new Map(p.tickets.map((t) => [t.ticketId, t])), gone = new Set(p.removed);
  const tickets = s.tickets.filter((t) => !gone.has(t.ticketId)).map((t) => { const c = changed.get(t.ticketId); if (c) changed.delete(t.ticketId); return c ?? t; });
  tickets.push(...changed.values());
  return {
    ...s, tickets, arms: p.arms, armSwing: p.armSwing, beltSpeed: p.beltSpeed, fastBelt: p.fastBelt, ...(p.pace ? { pace: p.pace } : {}),
    runsLastHour: p.runsLastHour, running: p.running, serverTime: p.serverTime, epoch: p.epoch, seq: p.seq,
    ...(p.floor ? { floor: p.floor } : {}), ...(p.notice !== undefined ? { notice: p.notice } : {}), ...(p.github !== undefined ? { github: p.github } : {}), ...(p.intakes ? { intakes: p.intakes } : {}), ...(p.schedulers ? { schedulers: p.schedulers } : {}), ...(p.webhooks ? { webhooks: p.webhooks } : {}), ...(p.githubIntakes ? { githubIntakes: p.githubIntakes } : {}), ...(p.lots ? { lots: p.lots } : {}), ...(p.zones ? { zones: p.zones } : {}),
  };
}
/** Every ticket and item the factory holds, over all its floors: the one shown as it is now, the others as last known. */
function managedOf(shown: FactorySnapshot | null, others: Record<string, FactorySnapshot>): Set<string> {
  const out = new Set<string>();
  for (const s of Object.values(others)) if (s.floor.id !== shown?.floor.id) for (const t of s.tickets) out.add(t.ticketId);
  if (shown) for (const t of shown.tickets) out.add(t.ticketId);
  return out;
}

export const useFactoryStore = create<FactoryState>((set, get) => {
  const apply = (snapshot: FactorySnapshot) => {
    /* an answer about another floor (an action on a ticket of a floor that is not shown): not this page's floor to draw */
    const shown = get().floorId;
    if (shown && snapshot.floor.id !== shown) { void get().loadFloors(); return; }
    if (!shown) { setApiFloor(snapshot.floor.id); set({ floorId: snapshot.floor.id }); }
    if (feed && snapshot.epoch === feed.epoch && (snapshot.seq ?? 0) < feed.seq) return;
    if (snapshot.epoch !== undefined) feed = { epoch: snapshot.epoch, seq: snapshot.seq ?? 0 };
    take(snapshot);
  };
  const take = (snapshot: FactorySnapshot) => set((s) => {
    /* the same floor read again keeps the layout the page holds: what reads it is not handed a copy that changes nothing */
    if (s.layout && snapshot.floor.layout !== s.layout && JSON.stringify(snapshot.floor.layout) === JSON.stringify(s.layout)) snapshot = { ...snapshot, floor: { ...snapshot.floor, layout: s.layout } };
    if (pendingLayoutSaves === 0) committed = snapshot.floor.layout;
    return {
    snapshot, receivedAt: performance.now(), layout: pendingLayoutSaves > 0 && s.layout ? s.layout : snapshot.floor.layout,
    managed: managedOf(snapshot, s.floorStates),
    };
  });
  const send = async (layout: FactoryLayout) => {
    committed = layout;
    set({ layout, undoable: past.length, redoable: future.length });
    pendingLayoutSaves++;
    try { const snapshot = await factoryApi.setLayout(layout); pendingLayoutSaves--; apply(snapshot); }
    catch { pendingLayoutSaves--; const s = get().snapshot; if (s && pendingLayoutSaves === 0) { committed = s.floor.layout; set({ layout: s.floor.layout }); } }
  };
  const save = (layout: FactoryLayout) => { const sent = send(layout); saving = Promise.all([saving, sent]).then(() => undefined); return sent; };
  const act = async (fn: () => Promise<FactorySnapshot>) => { try { apply(await fn()); } catch { /* the API call already raised a toast */ } };
  return {
    supported: false, enabled: false, snapshot: null, receivedAt: 0, layout: null, managed: new Set<string>(), stats: null, statsDays: 7, week: null, exitShelves: null, statsScope: null, statsMetric: 'shipped', statsGrain: null,
    setStatsScope: (statsScope) => set({ statsScope }),
    statsSort: DEFAULT_MACHINE_SORT,
    setStatsSort: (statsSort) => set({ statsSort }),
    setStatsMetric: (statsMetric) => set({ statsMetric }),
    setStatsGrain: (statsGrain) => { if (statsGrain === get().statsGrain) return; set({ statsGrain }); void get().loadStats(); },
    focus: null,
    floorId: null, floors: [], floorStates: {},
    loadFloors: async (force = false) => {
      const now = performance.now(), wait = FLOORS_EVERY_MS - (now - floorsAt);
      if (!force && wait > 0) {
        /* too soon: read once that is long enough ago, so that what asked is not left with an old picture */
        floorsDue ??= setTimeout(() => { floorsDue = null; void get().loadFloors(true); }, wait);
        return;
      }
      floorsAt = now;
      if (floorsDue) { clearTimeout(floorsDue); floorsDue = null; }
      try {
        const { floors, states } = await factoryApi.floors(), floorStates = Object.fromEntries(states.map((st) => [st.floor.id, st]));
        set((s) => ({ floors, floorStates, managed: managedOf(s.snapshot, floorStates) }));
        /* the floor shown was removed (from another page): back to the home floor */
        const shown = get().floorId, home = floors.find((f) => f.home) ?? floors[0];
        if (shown && home && !floors.some((f) => f.id === shown)) await get().goToFloor(home.id);
      } catch { /* next time */ }
    },
    goToFloor: async (id) => {
      if (id === get().floorId) return;
      /* what was changed on the floor being left is saved first: its saves name the floor they are for as they are sent */
      await saving;
      /* asked twice while the saves were awaited: the first one went there */
      if (id === get().floorId) return;
      const s = get(), left = s.snapshot, held = s.floorStates[id];
      setApiFloor(id); keepFloor(id);
      feed = null; reading = null; lastPolled = ''; committed = null; past = []; future = []; pendingLayoutSaves = 0;
      set({
        floorId: id, undoable: 0, redoable: 0, stats: null, week: null, exitShelves: null,
        floorStates: left ? { ...s.floorStates, [left.floor.id]: left } : s.floorStates,
        ...(held ? {} : { snapshot: null, layout: null }),
      });
      if (held) apply(held);
      await get().refresh();
      void get().loadStats();
    },
    createFloor: async (name) => {
      try { const r = await factoryApi.createFloor(name ? { name } : {}); set({ floors: r.floors }); await get().loadFloors(true); return r.floor; } catch { return null; }
    },
    updateFloor: async (id, patch) => {
      try { const r = await factoryApi.updateFloor(id, patch); set({ floors: r.floors }); void get().refresh(); void get().loadFloors(true); return true; } catch { return false; }
    },
    removeFloor: async (id) => {
      try {
        const r = await factoryApi.removeFloor(id);
        set({ floors: r.floors });
        const home = r.floors.find((f) => f.home) ?? r.floors[0];
        if (get().floorId === id && home) await get().goToFloor(home.id);
        await get().loadFloors(true);
        return r.moved;
      } catch { return null; }
    },
    sendToFloor: async (ticketId, floorId) => {
      /* the answer is the floor it went to: this one is read again, and the others with it */
      try { await factoryApi.sendToFloor(ticketId, floorId); await Promise.all([get().refresh(), get().loadFloors(true)]); return true; } catch { return false; }
    },
    sendManyToFloor: async (ticketIds, floorId) => {
      let sent = 0;
      for (const id of ticketIds) { try { await factoryApi.sendToFloor(id, floorId); sent += 1; } catch { /* the server said why; the others still go */ } }
      await Promise.all([get().refresh(), get().loadFloors(true)]);
      return sent;
    },
    requestFocus: (ticketId) => set({ focus: ticketId }),
    loadStats: async (days) => {
      const span = days ?? get().statsDays;
      if (span !== get().statsDays) set({ statsDays: span, stats: null, exitShelves: null });
      try {
        const grain = grainFor(span, get().statsGrain);
        /* the exits' shelves over the same period, alongside: a failed read keeps the ones shown */
        const shelving = factoryApi.exitLog(null, span).then((log) => shelvesOf(exitRows(log)), () => null);
        const stats = await (grain ? factoryApi.stats(span, undefined, grain) : factoryApi.stats(span));
        const exitShelves = await shelving;
        if (grainFor(span, get().statsGrain) !== grain) return;   /* the cut changed meanwhile: its own load answers */
        if (get().statsDays === span) set({ ...(span === 7 ? { stats, week: stats } : { stats }), ...(exitShelves ? { exitShelves } : {}) });
        if (span !== 7) set({ week: await factoryApi.stats(7) });
      } catch { /* keep what we had */ }
    },
    loadStatus: async () => {
      try { set(await factoryApi.status()); } catch { set({ supported: false, enabled: false }); }
    },
    loadManaged: async () => {
      if (!get().enabled) return;
      try { set({ managed: new Set((await factoryApi.managed()).ticketIds) }); } catch { /* keep what we had */ }
    },
    /* one read at a time: a burst of patches after a gap asks for the floor once */
    refresh: () => {
      if (reading) return reading;
      /* before the first read: the floor this browser showed last, when it still exists */
      if (!get().floorId && !get().snapshot) setApiFloor(lastFloor());
      let mine: Promise<void> | null = null;
      mine = (async () => {
        try {
          const snapshot = await factoryApi.state(), key = pollKey(snapshot), now = performance.now();
          /* the page went to another floor while this was read */
          if (reading !== mine) return;
          if (key === lastPolled && pendingLayoutSaves === 0 && now - lastPolledAt < SAME_SNAPSHOT_KEPT_MS && get().snapshot) return;
          lastPolled = key; lastPolledAt = now;
          apply(snapshot);
        } catch (err) {
          /* the floor asked for is gone (removed, or another workspace's): the home floor then */
          if (err instanceof FactoryApiError && err.status === 404 && reading === mine) { setApiFloor(null); keepFloor(null); set({ floorId: null }); }
        } finally { if (reading === mine) reading = null; }
      })();
      reading = mine;
      return mine;
    },
    applyPatch: (p) => {
      const s = get().snapshot, shown = get().floorId;
      /* another floor's: kept up to date beside the one shown, for the rail, the stack and the list of what needs someone */
      if (p.floorId && shown && p.floorId !== shown) {
        const o = get().floorStates[p.floorId];
        if (!o || o.epoch !== p.epoch || p.seq > (o.seq ?? 0) + 1) { void get().loadFloors(); return; }
        if (p.seq <= (o.seq ?? 0)) return;
        set((st) => { const floorStates = { ...st.floorStates, [p.floorId!]: patched(o, p) }; return { floorStates, managed: managedOf(st.snapshot, floorStates) }; });
        return;
      }
      if (!s || !feed || p.epoch !== feed.epoch || p.seq > feed.seq + 1) { void get().refresh(); return; }
      if (p.seq <= feed.seq) return;
      feed = { epoch: p.epoch, seq: p.seq };
      take(patched(s, p));
    },
    previewLayout: (layout) => set({ layout }),
    beginEdit: () => { pendingLayoutSaves++; },
    endEdit: () => { pendingLayoutSaves = Math.max(0, pendingLayoutSaves - 1); },
    undoable: 0, redoable: 0,
    setLayout: async (layout) => {
      if (committed && committed !== layout) { past.push(committed); if (past.length > HISTORY) past.shift(); future = []; }
      await save(layout);
    },
    saved: () => saving,
    undo: async () => {
      const prev = past.pop();
      if (!prev) return;
      if (committed) future.push(committed);
      await save(prev);
    },
    redo: async () => {
      const next = future.pop();
      if (!next) return;
      if (committed) past.push(committed);
      await save(next);
    },
    setSettings: (patch) => act(() => factoryApi.setSettings(patch)),
    transfer: async (ticketId, target, floor) => { try { apply(await factoryApi.transfer(ticketId, target, floor)); return true; } catch { return false; } },
    move: (ticketId, target) => act(() => factoryApi.move(ticketId, target)),
    release: (ticketId, arm) => act(() => factoryApi.release(ticketId, arm)),
    lot: (machineId, what) => act(() => factoryApi.lot(machineId, what)),
    releaseRun: (ticketId, what) => act(() => factoryApi.releaseRun(ticketId, what)),
    resolve: async (ticketId, outcome, reason) => { try { apply(await factoryApi.resolve(ticketId, outcome, reason)); return true; } catch { return false; } },
    setAside: (ticketId) => act(() => factoryApi.setAside(ticketId)),
    putBack: (ticketId, outcome) => act(() => factoryApi.putBack(ticketId, outcome)),
    power: (machineId, on) => act(() => factoryApi.power(machineId, on)),
    halt: (on) => act(() => factoryApi.halt(on)),
    ackNotice: () => act(() => factoryApi.ackNotice()),
    retry: (ticketId) => act(() => factoryApi.retry(ticketId)),
    giveBack: (ticketId) => act(() => factoryApi.giveBack(ticketId)),
    archiveItem: (itemId) => act(() => factoryApi.archiveItem(itemId)),
    bringBack: (itemId) => act(() => factoryApi.bringBack(itemId)),
    editItem: (itemId, patch) => act(() => factoryApi.editItem(itemId, patch)),
    /* its answer carries the floor, applied as any action's is (a patch that crossed it is not undone) */
    ingest: async (item) => { try { const r = await factoryApi.ingest(item); apply(r.snapshot); return r.status; } catch { return null; } },
    pullIntake: async (machineId) => { try { const { snapshot, ...r } = await factoryApi.pullIntake(machineId); apply(snapshot); return r; } catch { return null; } },
    star: async (ticketId, on) => {
      try { await useTicketStore.getState().updateTicket(ticketId, { favorite: on }); } catch { toast.error('Could not change the favourite'); return; }
      await act(() => factoryApi.refreshTicket(ticketId));
    },
  };
});
