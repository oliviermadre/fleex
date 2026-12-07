/** Pure edits of a Factory layout: every function returns a new layout, or null when the edit cannot be done. */
import { DX, DY, type Dir, type FactoryLayout, type MachineSpec, type StationExec, type ArmCondition } from './types';
import { relink } from './teleport';
import { freeIdentifier, identifiersOf, slugify } from './webhook';
import { areasOf, fits, nameBox, resize, type Handle, type Rect } from './areas';
import { DEFAULT_FALLBACK, dispatchOutcomes, STARTER_RULES } from './dispatch';
import { JEV_STARTER, jevOutcomes, normaliseJev } from './jev';
import { QUALIFY_PROMPT } from './qualifyPrompt';

/** What takes no tile: a label and an area are written or laid on the floor, machines stand on them. */
export const decor = (m: Pick<MachineSpec, 'kind'>): boolean => m.kind === 'label' || m.kind === 'area';

export type Tool = 'select' | 'belt' | 'fastbelt' | 'bridge' | 'arm' | 'fastarm' | 'agent' | 'skill' | 'panel' | 'script' | 'jev' | 'split' | 'gate' | 'dispatch' | 'qualify' | 'native' | 'zone' | 'exit' | 'label' | 'area' | 'teleporter' | 'desk' | 'intake' | 'scheduler' | 'webhook' | 'github' | 'chief' | 'set' | 'toll' | 'erase' | 'paste';

export const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export function machineAt(layout: FactoryLayout, x: number, y: number): MachineSpec | null {
  for (const m of layout.machines) if (m.kind !== 'area' && x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h) return m;
  return null;
}

/**
 * Which way an arm put down here should work, read from what is round it (an arm takes from the tile behind it and
 * drops on the tile in front). It takes from what gives: a station, a zone, a desk, an intake, an arrival, or a belt
 * that ends on it; and drops away from it. With nothing that gives, it drops into what takes only: an exit, a
 * departure. When several ways fit, the one asked for (`dir`) if it is one of them, else one that drops onto
 * something; when nothing tells, `dir`.
 */
export function armFacing(layout: FactoryLayout, x: number, y: number, dir: Dir): Dir {
  const at = (d: number) => machineAt(layout, x + DX[d]!, y + DY[d]!);
  const gives = (d: number) => {
    const m = at(d);
    if (!m) return false;
    if (m.kind === 'station' || m.kind === 'zone' || m.kind === 'desk' || m.kind === 'intake' || m.kind === 'scheduler' || m.kind === 'webhook' || m.kind === 'github') return true;
    if (m.kind === 'teleporter') return m.role === 'arrival';
    /* a belt that ends on this tile: it points back here */
    return m.kind === 'belt' && m.dir === (d + 2) % 4;
  };
  const takes = (d: number) => { const m = at(d); return !!m && m.kind !== 'label' && !(m.kind === 'belt' && m.dir === (d + 2) % 4); };
  /* facing f, it takes from the side opposite f */
  const fits = ([0, 1, 2, 3] as Dir[]).filter((f) => gives((f + 2) % 4));
  if (fits.length === 1) return fits[0]!;
  if (fits.length > 1) return fits.includes(dir) ? dir : fits.find((f) => takes(f)) ?? fits[0]!;
  const sinks = ([0, 1, 2, 3] as Dir[]).filter((f) => { const m = at(f); return !!m && (m.kind === 'exit' || (m.kind === 'teleporter' && m.role !== 'arrival')); });
  return sinks.length === 1 ? sinks[0]! : dir;
}

/** The machine a tool would place with its top-left corner chosen so the cursor sits near its middle. */
/**
 * A station is a machine of 5 by 5 tiles: room for its places, its tray and its bay, and a middle row for its arm out.
 * Odd, so that what goes in and out lines up with it (`docs`: sizes are odd, but for zones and exits, sized by hand).
 * One built before keeps its 5 by 4 until it is resized (Size, in its popup).
 */
export const STATION_W = 5, STATION_H = 5;
/** How many tickets a machine can be asked to work on at once: as many places as it can show. */
export const MAX_PLACES = 6;
/** A desk or an intake is a dock of 3 by 3 tiles (3 by 2 for one built before, until it is resized). */
export const DESK_W = 3, DESK_H = 3;

export function specFor(tool: Tool, x: number, y: number, dir: Dir): MachineSpec | null {
  const id = newId();
  switch (tool) {
    case 'belt': return { id, kind: 'belt', x, y, w: 1, h: 1, dir };
    case 'fastbelt': return { id, kind: 'belt', x, y, w: 1, h: 1, dir, fast: true };
    case 'arm': return { id, kind: 'arm', x, y, w: 1, h: 1, dir, when: [] };
    case 'fastarm': return { id, kind: 'arm', x, y, w: 1, h: 1, dir, when: [], fast: true };
    case 'bridge': return { id, kind: 'bridge', x, y, w: 1, h: 1 };
    case 'agent': case 'skill': case 'panel':
      return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: tool === 'agent' ? 'Agent' : tool === 'skill' ? 'Skill' : 'Panel', exec: tool as StationExec, ref: '', mode: 'edit', outcomes: ['ok'], cap: 2 };
    case 'script': return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: 'Script', exec: 'script', outcomes: ['ok', 'ko'], cap: 2, script: { lines: [], missing: 'ignore', onFail: 'all' } };
    case 'jev': { const jev = normaliseJev(JEV_STARTER, 'Jev'); return { id, kind: 'station', x: x - 3, y: y - 2, w: 7, h: STATION_H, name: 'Jev', exec: 'jev', jev, outcomes: jevOutcomes(jev), cap: 2 }; }
    /* its ways out are its own: what it made of the ticket */
    case 'split': return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: 'Splitter', exec: 'split', ref: '', outcomes: ['promoted', 'split', 'pass'], cap: 2, split: { max: 8, epic: 'auto' } };
    case 'gate': return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: 'Gate', exec: 'human_gate', outcomes: ['approve', 'reject'], cap: 8 };
    case 'dispatch': return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: 'Dispatch', exec: 'dispatch', rules: STARTER_RULES.map((r) => ({ ...r, when: r.when.map((c) => ({ ...c, values: [...c.values] })) })), fallback: DEFAULT_FALLBACK, outcomes: dispatchOutcomes(STARTER_RULES, DEFAULT_FALLBACK), cap: 8 };
    /* an agent station with its instructions written: it qualifies the ticket (repositories, complexity, needs) for a dispatch further on */
    case 'qualify': return { id, kind: 'station', x: x - 2, y: y - 2, w: STATION_W, h: STATION_H, name: 'Qualify', exec: 'agent', ref: '', mode: 'edit', prompt: QUALIFY_PROMPT, outcomes: ['qualified', 'unsure'], cap: 2 };
    case 'native': return { id, kind: 'station', x, y, w: 2, h: 2, name: 'Set status', exec: 'native', outcomes: ['ok'], cap: 3, sets: 'doing' };
    case 'zone': return { id, kind: 'zone', x: x - 1, y: y - 1, w: 4, h: 4, name: 'Zone', status: '', release: 'manual' };
    case 'exit': return { id, kind: 'exit', x: x - 1, y: y - 1, w: 3, h: 3, name: 'Exit' };
    case 'label': return { id, kind: 'label', x, y, w: 1, h: 1, text: 'Zone' };
    /* a departure until its popup says otherwise: that is the one that has something to set */
    /* a gantry is carried by a belt: on bare floor it comes with its own, see `gantryAt` for a belt that is already there */
    case 'set': return { id, kind: 'belt', x, y, w: 1, h: 1, dir, set: [] };
    /* a toll rejects to its right, as one goes along the belt, until its popup says otherwise */
    case 'toll': return { id, kind: 'belt', x, y, w: 1, h: 1, dir, set: [], toll: { when: [], out: ((dir + 1) % 4) as Dir } };
    case 'teleporter': return { id, kind: 'teleporter', x, y, w: 1, h: 1, name: '', role: 'departure' };
    /* a dock of three by two, its mouth on the right: where a ticket created at it waits for an arm */
    case 'desk': return { id, kind: 'desk', x: x - 1, y: y - 1, w: DESK_W, h: DESK_H, name: 'Desk' };
    /* Slack until its popup says otherwise; a conversation must be quiet two minutes before its item leaves */
    /* placed off, in the browser's time zone (D5, T8): it runs nothing until it is set up and switched on */
    case 'scheduler': return { id, kind: 'scheduler', x: x - 1, y: y - 1, w: DESK_W, h: DESK_H, name: 'Scheduler', schedule: { mode: 'daily', time: '04:00' }, timezone: browserZone() };
    case 'intake': return { id, kind: 'intake', x: x - 1, y: y - 1, w: DESK_W, h: DESK_H, name: '', source: 'slack', quietSec: 120, drop: [] };
    /* a dock as a desk is; its identifier is given by the server, from its name, the first one free */
    case 'webhook': return { id, kind: 'webhook', x: x - 1, y: y - 1, w: DESK_W, h: DESK_H, name: 'Webhook', identifier: '' };
    /* a dock of 3 by 3, as a webhook is: not set up until it has a project and is started from its popup */
    case 'github': return { id, kind: 'github', x: x - 1, y: y - 1, w: DESK_W, h: DESK_H, name: 'GitHub Intake' };
    /* a chief: a dock of 3 by 3 that holds no ticket. Placed preparing (it answers nothing by itself), covering its floor */
    case 'chief': return { id, kind: 'chief', x: x - 1, y: y - 1, w: 3, h: 3, name: 'Chief', duty: 'prepare', cover: { floor: true } };
    default: return null;
  }
}

/** A machine may land on belt tiles (it takes their place), on nothing else. The floor has no edge. `ignore`: machines being moved. */
export function canPlace(layout: FactoryLayout, spec: Pick<MachineSpec, 'x' | 'y' | 'w' | 'h'>, ignore?: string | ReadonlySet<string>): boolean {
  const skip = (id: string) => (typeof ignore === 'string' ? ignore === id : !!ignore && ignore.has(id));
  for (const m of layout.machines) {
    if (skip(m.id) || m.kind === 'belt' || decor(m)) continue;
    if (m.x < spec.x + spec.w && spec.x < m.x + m.w && m.y < spec.y + spec.h && spec.y < m.y + m.h) return false;
  }
  return true;
}

const overlaps = (m: MachineSpec, s: Pick<MachineSpec, 'x' | 'y' | 'w' | 'h'>) => m.x < s.x + s.w && s.x < m.x + m.w && m.y < s.y + s.h && s.y < m.y + m.h;

export function place(layout: FactoryLayout, spec: MachineSpec): FactoryLayout | null {
  if (!canPlace(layout, spec)) return null;
  const kept = decor(spec) ? layout.machines : layout.machines.filter((m) => !(m.kind === 'belt' && overlaps(m, spec)));
  return { ...layout, machines: [...kept, spec] };
}

/**
 * Put a Set gantry on a tile: on the belt that is there, which keeps its direction and its speed, or on bare floor
 * with a belt of its own. Null where something else stands, or where the belt already has one.
 */
export function gantryAt(layout: FactoryLayout, x: number, y: number, dir: Dir, toll = false): { layout: FactoryLayout; id: string } | null {
  const there = layout.machines.find((m) => !decor(m) && x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
  if (!there) { const spec = specFor(toll ? 'toll' : 'set', x, y, dir)!; return { layout: { ...layout, machines: [...layout.machines, spec] }, id: spec.id }; }
  /* a gantry becomes a toll, keeping what it sets; a toll is already both */
  if (there.kind !== 'belt' || there.toll || (there.set !== undefined && !toll)) return null;
  const next = { ...there, set: there.set ?? [], ...(toll ? { toll: { when: [], out: ((there.dir + 1) % 4) as Dir } } : {}) };
  return { layout: { ...layout, machines: layout.machines.map((m) => (m === there ? next : m)) }, id: there.id };
}
/** A belt's fields once it points another way: the arm of a toll turns with its belt, so it still reaches across it. */
const turned = <T extends { dir: Dir; toll?: { when: ArmCondition[]; out: Dir } }>(m: T, dir: Dir): T => ({ ...m, dir, ...(m.toll ? { toll: { ...m.toll, out: ((m.toll.out + dir - m.dir + 4) % 4) as Dir } } : {}) });

/** A belt's own fields for a speed: a fast belt carries the flag, a plain one does not. */
const speedOf = (fast: boolean): { fast?: true } => (fast ? { fast: true } : {});

/** Lay one belt tile, or re-aim the one that is there and give it this speed; leaves any other machine alone. */
export function setBelt(layout: FactoryLayout, x: number, y: number, dir: Dir, fast = false): FactoryLayout {
  const there = layout.machines.find((m) => !decor(m) && x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
  if (there && there.kind !== 'belt') return layout;
  if (there) {
    if (there.dir === dir && !!there.fast === fast) return layout;
    const { fast: _was, ...rest } = there;
    return { ...layout, machines: layout.machines.map((m) => (m === there ? { ...turned(rest, dir), ...speedOf(fast) } : m)) };
  }
  return { ...layout, machines: [...layout.machines, { id: newId(), kind: 'belt', x, y, w: 1, h: 1, dir, ...speedOf(fast) }] };
}

/** Make belts and arms fast, or plain again; anything else is left alone. */
export function setSpeed(layout: FactoryLayout, ids: ReadonlySet<string>, fast: boolean): FactoryLayout {
  return { ...layout, machines: layout.machines.map((m) => {
    if ((m.kind !== 'belt' && m.kind !== 'arm') || !ids.has(m.id) || !!m.fast === fast) return m;
    const { fast: _was, ...rest } = m;
    return { ...rest, ...speedOf(fast) } as MachineSpec;
  }) };
}

/** Belts from one tile to another, each pointing at the next: what a drag paints. Painted over belts, it re-aims them and gives them the speed painted with. */
export function paintBelts(layout: FactoryLayout, from: { x: number; y: number }, to: { x: number; y: number }, fast = false): { layout: FactoryLayout; dir: Dir | null } {
  let l = layout, x = from.x, y = from.y, dir: Dir | null = null, guard = 0;
  while ((x !== to.x || y !== to.y) && guard++ < 400) {
    const d: Dir = x < to.x ? 0 : x > to.x ? 2 : y < to.y ? 1 : 3;
    l = setBelt(l, x, y, d, fast); x += DX[d]; y += DY[d]; l = setBelt(l, x, y, d, fast); dir = d;
  }
  return { layout: l, dir };
}

export const erase = (layout: FactoryLayout, id: string): FactoryLayout => ({ ...layout, machines: layout.machines.filter((m) => m.id !== id) });
/**
 * The sizes a machine of a fixed size can be given, odd so that what comes in and goes out lines up on its middle: a
 * station (but a status one), a desk, an intake. One built before keeps its size until it is given another.
 */
export const sizesOf = (m: MachineSpec): [number, number][] | null =>
  m.kind === 'station' ? (m.exec === 'native' ? null : [[5, 5], [5, 3], [7, 5]])
    : m.kind === 'desk' || m.kind === 'intake' ? [[3, 3]] : null;

/** The largest side a zone or an exit takes, as their Width and Height say. */
export const MAX_SIDE = 30;

/**
 * How a machine is resized by its handles in build mode: a zone or an exit freely (1 to 30 a side), a station among its
 * sizes; null for what has one size only (a desk, an intake, a status station, a dock…), which shows no handle.
 */
export function resizable(m: MachineSpec): 'free' | [number, number][] | null {
  if (m.kind === 'zone' || m.kind === 'exit') return 'free';
  const list = sizesOf(m);
  return list && list.length > 1 ? list : null;
}

/**
 * A machine with that handle dragged to a point: on whole tiles, the opposite side staying where it is. A station takes
 * the size of its list nearest the drag, the side pulled first (`7 × 5` pulled up to 3 is `5 × 3`). Null when it cannot be resized.
 */
export function resizedMachine(m: MachineSpec, h: Handle, px: number, py: number): Rect | null {
  const how = resizable(m); if (!how) return null;
  const r = resize(m, h, px, py);
  if (how === 'free') {
    const w = Math.min(r.w, MAX_SIDE), hh = Math.min(r.h, MAX_SIDE);
    return { x: h.includes('w') ? r.x + r.w - w : r.x, y: h.includes('n') ? r.y + r.h - hh : r.y, w, h: hh };
  }
  const pullsW = h.includes('e') || h.includes('w'), pullsH = h.includes('n') || h.includes('s');
  const score = ([w, hh]: [number, number]) => {
    const pulled = (pullsW ? Math.abs(w - r.w) : 0) + (pullsH ? Math.abs(hh - r.h) : 0);
    return pulled * 100 + Math.abs(w - r.w) + Math.abs(hh - r.h);
  };
  const [w, hh] = [...how].sort((a, b) => score(a) - score(b))[0]!;
  /* the opposite side stays: a handle on the left or the top moves the corner */
  return { x: h.includes('w') ? m.x + m.w - w : m.x, y: h.includes('n') ? m.y + m.h - hh : m.y, w, h: hh };
}

/** A machine given another place and size, if it fits there: as for a move, the belts it lands on make way. */
export function reshape(layout: FactoryLayout, id: string, r: Rect): FactoryLayout | null {
  const m = layout.machines.find((q) => q.id === id);
  if (!m || decor(m) || !canPlace(layout, r, id)) return null;
  const next = { ...m, x: r.x, y: r.y, w: r.w, h: r.h } as MachineSpec;
  return { ...layout, machines: layout.machines.filter((q) => q.id !== id && !(q.kind === 'belt' && overlaps(q, next))).concat(next) };
}

export const update = (layout: FactoryLayout, id: string, patch: Partial<MachineSpec>): FactoryLayout =>
  ({ ...layout, machines: layout.machines.map((m) => (m.id === id ? ({ ...m, ...patch } as MachineSpec) : m)) });

export function move(layout: FactoryLayout, id: string, x: number, y: number): FactoryLayout | null {
  const m = layout.machines.find((q) => q.id === id);
  if (!m || !canPlace(layout, { x, y, w: m.w, h: m.h }, id)) return null;
  const target = { x, y, w: m.w, h: m.h };
  return { ...layout, machines: layout.machines.filter((q) => q.id === id || q.kind !== 'belt' || decor(m) || !overlaps(q, target)).map((q) => (q.id === id ? ({ ...q, x, y } as MachineSpec) : q)) };
}

/** Move several machines by the same offset, all or none. Belts under where they land give way; the moved ones keep their tickets. */
export function moveMany(layout: FactoryLayout, ids: ReadonlySet<string>, dx: number, dy: number): FactoryLayout | null {
  if (!dx && !dy) return layout;
  const moved = layout.machines.filter((m) => ids.has(m.id)).map((m) => ({ ...m, x: m.x + dx, y: m.y + dy }) as MachineSpec);
  for (const m of moved) if (!decor(m) && !canPlace(layout, m, ids)) return null;
  if (!areasFit(layout, moved.filter((m) => m.kind === 'area'), ids)) return null;
  const solid = moved.filter((m) => !decor(m));
  const rest = layout.machines.filter((m) => !ids.has(m.id) && !(m.kind === 'belt' && solid.some((q) => overlaps(m, q))));
  return { ...layout, machines: [...rest, ...moved] };
}
export const eraseMany = (layout: FactoryLayout, ids: ReadonlySet<string>): FactoryLayout => ({ ...layout, machines: layout.machines.filter((m) => !ids.has(m.id)) });
/** Ids of the machines that touch a rectangle given in world units. An area is taken when the rectangle touches its name, the part of it that answers the pointer: the rest of it is floor. */
export function machinesIn(layout: FactoryLayout, x0: number, y0: number, x1: number, y1: number): string[] {
  const ax = Math.min(x0, x1), ay = Math.min(y0, y1), bx = Math.max(x0, x1), by = Math.max(y0, y1);
  const touched = (r: { x: number; y: number; w: number; h: number }) => r.x < bx && ax < r.x + r.w && r.y < by && ay < r.y + r.h;
  return layout.machines.filter((m) => touched(m.kind === 'area' ? nameBox(m) : m)).map((m) => m.id);
}

/** Machines lifted off the floor to be put down elsewhere: positions are relative to the group's top-left corner. */
export interface Clip {
  w: number; h: number; machines: MachineSpec[];
  /** Cut, not copied, and not put down yet: these are the machines themselves, on their way to another place. */
  cut?: boolean;
}

/** Copy machines, settings included, tickets not. Null when none of the ids is on the floor. */
export function copyOf(layout: FactoryLayout, ids: ReadonlySet<string>): Clip | null {
  const picked = layout.machines.filter((m) => ids.has(m.id));
  if (!picked.length) return null;
  const x0 = Math.min(...picked.map((m) => m.x)), y0 = Math.min(...picked.map((m) => m.y));
  return {
    w: Math.max(...picked.map((m) => m.x + m.w)) - x0, h: Math.max(...picked.map((m) => m.y + m.h)) - y0,
    machines: picked.map((m) => ({ ...structuredClone(m), x: m.x - x0, y: m.y - y0 }) as MachineSpec),
  };
}

/** Where each machine of a clip lands when the group is centred on a tile. */
export function clipAt(clip: Clip, x: number, y: number): MachineSpec[] {
  const ox = x - Math.floor(clip.w / 2), oy = y - Math.floor(clip.h / 2);
  return clip.machines.map((m) => ({ ...m, x: m.x + ox, y: m.y + oy }) as MachineSpec);
}
export const canPaste = (layout: FactoryLayout, clip: Clip, x: number, y: number): boolean => {
  const at = clipAt(clip, x, y);
  return at.every((m) => decor(m) || canPlace(layout, m)) && areasFit(layout, at.filter((m) => m.kind === 'area'));
};
/** Whether areas may stand where they are given, among those of the floor (but `ignore`) and one another: they nest or keep apart, never cross. */
export function areasFit(layout: FactoryLayout, areas: readonly MachineSpec[], ignore?: ReadonlySet<string>): boolean {
  const others = areasOf(layout.machines).filter((a) => !ignore?.has(a.id));
  return areas.every((a, i) => fits(a, [...others, ...areas.slice(0, i)], 'nest'));
}

/** Whether a clip is put down as the machines it was cut from, ids kept: a cut not put down yet, none of whose machines is back on this floor (an undo). */
export const movesMachines = (layout: FactoryLayout, clip: Clip): boolean => {
  if (!clip.cut) return false;
  const here = new Set(layout.machines.map((m) => m.id));
  return !clip.machines.some((m) => here.has(m.id));
};

/**
 * Put a clip down centred on a tile, all or none. Copies get new ids (returned, to select them); what was cut is put
 * down as itself the first time, with its ids, on this floor or another: a station is the same station where it
 * stands, and its runs, its costs and its times stay its own (the server tells them by id). Belts under where they
 * land give way; a pasted Inbound zone is an ordinary zone where the floor already has one.
 */
export function pasteAt(layout: FactoryLayout, clip: Clip, x: number, y: number): { layout: FactoryLayout; ids: string[] } | null {
  if (!canPaste(layout, clip, x, y)) return null;
  const ids = new Map<string, string>(), same = movesMachines(layout, clip);
  /* the Inbound zone cut and put down where there is none stays the Inbound zone */
  const hasInbound = layout.machines.some((m) => m.kind === 'zone' && m.inbound);
  const copies = relink(clipAt(clip, x, y).map((m) => { const id = same ? m.id : newId(); ids.set(m.id, id); return { ...structuredClone(m), id, ...(m.kind === 'zone' && !(same && !hasInbound) ? { inbound: false } : {}) } as MachineSpec; }), ids);
  /* a webhook's identifier is its address: a copy gets the next free one (and an imported one says which it had) */
  const taken = identifiersOf(layout.machines);
  for (const m of copies) if (m.kind === 'webhook') {
    const was = m.identifier, now = freeIdentifier(was || slugify(m.name || 'webhook'), taken);
    taken.add(now); m.identifier = now;
    if (m.imported && now !== was && was) m.imported = { from: was };
  }
  const solid = copies.filter((m) => !decor(m));
  const rest = layout.machines.filter((m) => !(m.kind === 'belt' && solid.some((q) => overlaps(m, q))));
  return { layout: { ...layout, machines: [...rest, ...copies] }, ids: copies.map((m) => m.id) };
}

export function rotate(layout: FactoryLayout, id: string): FactoryLayout {
  return { ...layout, machines: layout.machines.map((m) => (m.id === id && m.kind === 'belt' ? turned(m, ((m.dir + 1) % 4) as Dir) : m.id === id && m.kind === 'arm' ? { ...m, dir: ((m.dir + 1) % 4) as Dir } : m)) };
}

/** The browser's time zone: where a Scheduler's "4:00" is read, until it is changed. */
export function browserZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}
