/**
 * A factory has one floor or several. The page shows one; of the others it holds what was last read or pushed
 * (`factoryStore.floorStates`). This file says what the page shows of them: each floor with what it carries right now
 * (the rail, the title plate, the stack), what waits for someone over the whole factory, where the keys PgUp and PgDn
 * lead, and what the teleporters of this floor have to do with the others. Pure: nothing here reads the store.
 */
import { needsOf, type Need } from './needs';
import { portName, type FarPorts, type FarPort } from './teleport';
import type { FactoryFloorSummary, FactoryLayout, FactorySnapshot, FactoryTicket, MachineSpec, Selection } from './types';

/** A floor as the page lists it: its place from the ground up (1 for the ground floor), and what it carries. */
export interface FloorView extends FactoryFloorSummary {
  n: number;
  /** The floor the page shows. */
  shown: boolean;
  /** One of the tickets that wait for someone there waits on a run that failed. */
  bad: boolean;
  /** The floor as last known: the one shown as it is drawn, another as last read or patched; null before it was read. */
  state: FactorySnapshot | null;
}
/** What tells a floor in a list of things that are not all on the same one. */
export interface FloorTag { id: string; name: string; color: string; n: number }

/**
 * Every floor from the ground up, counted from what the page holds: the server's own counts (read every few seconds
 * at most) are kept only for a floor the page has not read yet.
 */
export function floorViews(floors: readonly FactoryFloorSummary[], states: Readonly<Record<string, FactorySnapshot>>, shown: FactorySnapshot | null, layout?: FactoryLayout | null): FloorView[] {
  return [...floors].sort((a, b) => a.position - b.position).map((f, i) => {
    const here = shown?.floor.id === f.id, state = here ? shown : states[f.id] ?? null;
    if (!state) return { ...f, n: i + 1, shown: here, bad: false, state: null };
    const machines = here && layout ? layout.machines : state.floor.layout.machines, needs = needsOf(state.tickets, machines, state.serverTime);
    return {
      ...f, n: i + 1, shown: here, state, name: state.floor.name || f.name, machines: machines.length,
      tickets: state.tickets.filter((t) => !t.item).length, items: state.tickets.filter((t) => t.item).length,
      /* a Scheduler's runs have no ticket: counted beside the tickets at work, as the engine counts them in its limits */
      running: state.tickets.filter((t) => t.phase === 'running').length + Object.values(state.schedulers ?? {}).reduce((n, s) => n + (s.running?.length ?? 0), 0),
      needs: needs.length, bad: needs.some((n) => n.kind === 'failed'),
    };
  });
}
export const tagOf = (f: FloorView): FloorTag => ({ id: f.id, name: f.name, color: f.color, n: f.n });

/**
 * The tickets and the items of the whole factory, as the HUD's counters show them: every floor's, each counted as
 * `floorViews` counts it (live for a floor read or patched, the server's count otherwise). Without a list of floors
 * (not read yet), the floor shown.
 */
export function factoryCounts(views: readonly FloorView[], shown: FactorySnapshot | null): { tickets: number; items: number } {
  if (!views.length) return { tickets: shown?.tickets.filter((t) => !t.item).length ?? 0, items: shown?.tickets.filter((t) => t.item).length ?? 0 };
  return views.reduce((c, f) => ({ tickets: c.tickets + f.tickets, items: c.items + f.items }), { tickets: 0, items: 0 });
}

/**
 * What waits for someone over the whole factory, longest wait first: one list, each need with the floor it is on.
 * `machines` is the layout of the floor shown as the page holds it (ahead of the server while it is edited).
 */
export function needsEverywhere(views: readonly FloorView[], machines?: readonly MachineSpec[] | null): Need[] {
  const out: Need[] = [];
  for (const f of views) {
    if (!f.state) continue;
    const tag = tagOf(f);
    for (const n of needsOf(f.state.tickets, f.shown && machines ? machines : f.state.floor.layout.machines, f.state.serverTime)) out.push({ ...n, floor: tag });
  }
  return out.sort((a, b) => b.waitMs - a.waitMs || a.ticket.ticketId.localeCompare(b.ticket.ticketId));
}

/**
 * Where a floor dragged in the rail ends up. The rail lists the floors from the top one down: `from` is the row
 * taken, `slot` the gap it is dropped in (0 above the first row, `count` under the last). Gives the floor's new
 * place counted from the ground, 1 first (what the server takes), or null when the drop leaves it where it was.
 */
export function dropPlace(count: number, from: number, slot: number): number | null {
  if (from < 0 || from >= count) return null;
  const row = Math.max(0, Math.min(count - 1, slot > from ? slot - 1 : slot));
  return row === from ? null : count - row;
}

/** The floor above or under the one shown; null at the top and at the ground: the keys stop there, they do not wrap. */
export function stepFloor(views: readonly FloorView[], dir: 1 | -1): FloorView | null {
  const i = views.findIndex((f) => f.shown);
  return i < 0 ? null : views[i + dir] ?? null;
}
/** The floor that holds a ticket or an item, among those the page does not show. */
/**
 * The floor a saved selection is to be seen on, when it is not the one shown: the floor that holds the first of its
 * machines or tickets, the floor shown holding none of them. Null when it holds some of them, or when none is anywhere.
 */
export function selectionFloor(sel: Selection, shown: FactorySnapshot | null, states: Readonly<Record<string, FactorySnapshot>>): string | null {
  if (!sel) return null;
  const machines = 'machine' in sel ? [sel.machine] : 'machines' in sel ? sel.machines : [];
  const tickets = 'ticket' in sel ? [sel.ticket] : 'tickets' in sel ? sel.tickets : [];
  const holds = (s: FactorySnapshot) => machines.some((id) => s.floor.layout.machines.some((m) => m.id === id)) || tickets.some((id) => s.tickets.some((t) => t.ticketId === id));
  if (shown && holds(shown)) return null;
  return Object.values(states).find((s) => s.floor.id !== shown?.floor.id && holds(s))?.floor.id ?? null;
}

/**
 * What the whole factory holds, as the page last read each floor: the tickets and the machines of the floor shown
 * first, then the others'. What a saved selection holds is found there, whatever floor it is on.
 */
export function factoryContents(shown: FactorySnapshot | null, states: Readonly<Record<string, FactorySnapshot>>): { tickets: FactoryTicket[]; machines: MachineSpec[] } {
  const all = [...(shown ? [shown] : []), ...Object.values(states).filter((s) => s.floor.id !== shown?.floor.id)];
  const seen = new Set<string>(), tickets: FactoryTicket[] = [], machines: MachineSpec[] = [];
  for (const s of all) {
    for (const t of s.tickets) if (!seen.has(t.ticketId)) { seen.add(t.ticketId); tickets.push(t); }
    machines.push(...s.floor.layout.machines);
  }
  return { tickets, machines };
}

export function floorHolding(views: readonly FloorView[], ticketId: string): FloorView | null {
  return views.find((f) => !f.shown && !!f.state?.tickets.some((t) => t.ticketId === ticketId)) ?? null;
}

/**
 * A ticket or an item wherever it is in the factory, as the page holds it: on the floor shown first, else on another
 * floor as last read. With the floor it is on (`state`), whose machines say where it stands. A ticket can be selected,
 * peeked at and acted on from any floor: what acts on it reaches its own floor (`factoryApi`).
 */
export function ticketAnywhere(shown: FactorySnapshot | null, states: Readonly<Record<string, FactorySnapshot>>, ticketId: string): { ticket: FactoryTicket; state: FactorySnapshot; here: boolean } | null {
  const mine = shown?.tickets.find((t) => t.ticketId === ticketId);
  if (shown && mine) return { ticket: mine, state: shown, here: true };
  for (const state of Object.values(states)) {
    if (state.floor.id === shown?.floor.id) continue;
    const t = state.tickets.find((q) => q.ticketId === ticketId);
    if (t) return { ticket: t, state, here: false };
  }
  return null;
}

/**
 * What the other floors have to do with the teleporters of the one shown: their arrivals, which a departure of this
 * floor may lead to, and their departures that lead to an arrival of this one.
 */
export function farPorts(views: readonly FloorView[]): FarPorts {
  const arrivals = new Map<string, FarPort>(), leading = new Map<string, { id: string; name: string; floorId: string; floorName: string }[]>();
  const shown = views.find((f) => f.shown);
  for (const f of views) {
    if (f.shown || !f.state) continue;
    const held = new Set(f.state.tickets.map((t) => t.machineId));
    for (const m of f.state.floor.layout.machines) {
      if (m.kind !== 'teleporter') continue;
      if (m.role === 'arrival') arrivals.set(m.id, { arrival: m, floorId: f.id, floorName: f.name, holds: held.has(m.id) });
      else if (m.to && m.toFloor && shown && m.toFloor === shown.id) leading.set(m.to, [...(leading.get(m.to) ?? []), { id: m.id, name: portName(m), floorId: f.id, floorName: f.name }]);
    }
  }
  return { arrivals, leading };
}
/** Whether two readings of the other floors say the same of the teleporters: the page then keeps the one it has, and the view its picture. */
export function sameFar(a: FarPorts, b: FarPorts): boolean {
  if (a.arrivals.size !== b.arrivals.size || a.leading.size !== b.leading.size) return false;
  for (const [id, p] of a.arrivals) { const q = b.arrivals.get(id); if (!q || q.floorId !== p.floorId || q.floorName !== p.floorName || q.holds !== p.holds || q.arrival.name !== p.arrival.name || q.arrival.color !== p.arrival.color) return false; }
  for (const [id, l] of a.leading) { const q = b.leading.get(id); if (!q || q.length !== l.length || q.some((d, i) => d.id !== l[i]!.id || d.name !== l[i]!.name || d.floorName !== l[i]!.floorName)) return false; }
  return true;
}

/** The name a new floor is given until it is renamed: "Floor 3" for the third. */
export const newFloorName = (views: readonly FloorView[]): string => `Floor ${views.length + 1}`;
/** A floor in a few words, for a tooltip or a line under its name: "4 tickets · 1 needs you". */
export function floorLine(f: Pick<FloorView, 'tickets' | 'items' | 'needs' | 'running'>): string {
  const parts = [`${f.tickets} ticket${f.tickets === 1 ? '' : 's'}`];
  if (f.items) parts.push(`${f.items} item${f.items === 1 ? '' : 's'}`);
  if (f.running) parts.push(`${f.running} running`);
  if (f.needs) parts.push(`${f.needs} need${f.needs === 1 ? 's' : ''} you`);
  return parts.join(' · ');
}
