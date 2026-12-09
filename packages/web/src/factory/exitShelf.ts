import type { ExitRow } from './FactoryExitLog';
import { refOf } from './items';
import type { FactoryTicketInfo } from './types';

/**
 * The shelf of an exit: the tickets (or items) that left by it over the stats' period, over its mark, filling it as a
 * box is filled: from its top left corner (the latest out) to its bottom right (the oldest it has room for, or « +N »).
 * They are drawn whole but small and grey: done, they must not draw the eye.
 */
export interface ShelfEntry {
  /** The ticket's (or the item's) id: what a live departure and the next read of the log are matched by. */
  id: string;
  /** Its type, as a token is drawn by (`src:<source>` for an item). */
  type: string;
  /** `#954`, the source of an item (`Gmail`), or `Deleted ticket`. */
  ref: string;
  title: string;
  /** When it left (ISO). */
  shippedAt: string;
}

/** The size of a token on a shelf, in tiles: under a ticket on a belt (about 0.55), what left must not draw the eye. */
export const SHELF_T = 0.4;
/** From one place of the shelf to the next, in tiles. */
export const SHELF_STEP = 0.52;
/** Seconds a newcomer takes to settle in the first place while the others move along a place. */
export const SHELF_S = 0.35;
/** The room an exit's frame keeps: on the sides, under its name (top), over its count (bottom), in tiles. */
const SIDE = 0.3, TOP = 0.55, BOTTOM = 0.75;

/** What a line of the exits' log puts on a shelf. */
export function shelfEntry(r: ExitRow): ShelfEntry {
  return { id: r.info.id, type: r.info.type, ref: r.source ?? (r.ticketId ? refOf(r.info) : 'Deleted ticket'), title: r.info.title, shippedAt: r.shippedAt };
}

/** What a ticket seen leaving puts on its exit's shelf, at the server's time of the snapshot it left in. */
export function liveEntry(id: string, type: string, info: FactoryTicketInfo | null, at: string): ShelfEntry {
  return { id, type, ref: info ? refOf(info) : '', title: info?.title ?? '', shippedAt: at };
}

/** Each exit's shelf, from the lines of the exits' log (`exitRows`, the latest first): all that left by it over the period, tickets and items alike, computed once on receipt. */
export function shelvesOf(rows: readonly ExitRow[]): Record<string, ShelfEntry[]> {
  const out: Record<string, ShelfEntry[]> = {};
  for (const r of rows) (out[r.machineId] ?? (out[r.machineId] = [])).push(shelfEntry(r));
  return out;
}

/** Live ones on top of what the server said, one entry a ticket (the server's wins), the latest first. */
export function mergeShelf(server: readonly ShelfEntry[], live: readonly ShelfEntry[]): readonly ShelfEntry[] {
  if (!live.length) return server;
  const ids = new Set(server.map((e) => e.id));
  return [...live.filter((e) => !ids.has(e.id)), ...server].sort((a, b) => b.shippedAt.localeCompare(a.shippedAt));
}

/** The places of a shelf: `cols` × `rows` of them, one every `step` tiles, the first (the latest out) centred on (`x0`, `y0`), each `T` tiles. */
export interface ShelfGrid { cols: number; rows: number; x0: number; y0: number; step: number; T: number }

/**
 * The places of a shelf in an exit: a grid filled as a box is, from its top left corner, row by row, clear of its name
 * (top) and its count (bottom left). Tokens are `SHELF_T` whatever the size of the exit: a larger one holds more.
 * Null when not even one fits: the exit shows its mark alone.
 */
export function shelfGrid(m: { x: number; y: number; w: number; h: number }): ShelfGrid | null {
  const W = m.w - 2 * SIDE, H = m.h - TOP - BOTTOM;
  if (W < SHELF_T || H < SHELF_T) return null;
  const fit = (room: number) => Math.floor((room - SHELF_T) / SHELF_STEP + 1e-9) + 1;
  return { cols: fit(W), rows: fit(H), x0: m.x + SIDE + SHELF_T / 2, y0: m.y + TOP + SHELF_T / 2, step: SHELF_STEP, T: SHELF_T };
}

/** The centre of a place of the grid; between two (a token moving along), on the straight line from one to the next. */
export function slotAt(g: ShelfGrid, slot: number): { x: number; y: number } {
  const at = (n: number) => ({ x: g.x0 + (n % g.cols) * g.step, y: g.y0 + Math.floor(n / g.cols) * g.step });
  const i = Math.floor(slot), f = slot - i, a = at(i);
  if (f < 1e-9) return a;
  const b = at(i + 1);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** A token drawn on a shelf: at a place (fractional while it moves), at `grow` of its size (a newcomer swells into its place). */
export interface ShelfToken { e: ShelfEntry; slot: number; grow: number }
/** What a shelf shows: its tokens, and how many more left than it has places for (written « +N » in its last place). */
export interface ShelfView { tokens: readonly ShelfToken[]; more: number }

/**
 * A shelf of `places`, `k` of the way (0 to 1) through the arrival of `fresh`: the newcomer swells into the first place,
 * the others move along a place (the last of a row to the first of the next). When more left than there are places,
 * the last place says how many more (« +N »). Settled (`fresh` null or k = 1), each stands whole at its place.
 */
export function shelfView(entries: readonly ShelfEntry[], places: number, fresh: string | null, k: number): ShelfView {
  const over = entries.length > places, shown = over ? Math.max(0, places - 1) : entries.length;
  const more = over ? entries.length - shown : 0;
  if (!fresh || k >= 1) return { tokens: entries.slice(0, shown).map((e, i) => ({ e, slot: i, grow: 1 })), more };
  const e = k * k * (3 - 2 * k), at = entries.findIndex((x) => x.id === fresh), tokens: ShelfToken[] = [];
  for (let i = 0; i < shown; i++) {
    const x = entries[i]!;
    tokens.push(i === at ? { e: x, slot: i, grow: e } : { e: x, slot: at >= 0 && i > at ? i - 1 + e : i, grow: 1 });
  }
  return { tokens, more };
}

/** What a token says on hover: `#954 Title` (an item: `Gmail Title`), and when it left (`today 11:42`). */
export function shelfHead(e: ShelfEntry): string { return [e.ref, e.title].filter(Boolean).join(' '); }

/** The entry of a shelf under a point of the floor (in tiles); null off its tokens. */
export function shelfHit(m: { x: number; y: number; w: number; h: number }, tokens: readonly ShelfToken[], px: number, py: number): ShelfEntry | null {
  if (!tokens.length) return null;
  const g = shelfGrid(m);
  if (!g) return null;
  for (const t of tokens) {
    const at = slotAt(g, t.slot);
    if (t.grow > 0.5 && Math.abs(px - at.x) <= g.T / 2 && Math.abs(py - at.y) <= g.T / 2) return t.e;
  }
  return null;
}

/** A colour as the grey of the same lightness: a shelf keeps each type's shape, not its hue. Takes `#rrggbb`. */
export function greyOf(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1]!, 16), l = Math.round(0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255));
  const h = l.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}
