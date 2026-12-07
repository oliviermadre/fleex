/**
 * The tickets on the map level of the 3D skin (`zoomLevel.ts`): which get a pin of their own and which share one. The
 * tickets at rest in one box (a zone, a station, a dock…) make one pin with a count, at the box's centre; some are never
 * grouped, as finding a ticket must not mean opening a "+7": those that wait for you, those a filter finds or names, and
 * those on the move. The selected ones of a box are spread round its centre (`fanAt`), each a pin to take alone: a
 * group pin clicked selects its tickets, so it opens that way. No three.js, no DOM.
 */

export interface PinIn {
  id: string;
  /** The box that holds it at rest; null on the move (a belt, an arm, a bridge, a toll, lying loose). */
  box: string | null;
  /** Where it is on the floor. */
  x: number; y: number;
  /** Never grouped: it waits for you, or a filter finds or names it. */
  alone: boolean;
  selected: boolean;
}

export interface Pin {
  /** A ticket's id, or `box:<id>` for the tickets of a box together. */
  key: string;
  ids: string[];
  x: number; y: number;
  box: string | null;
  /** Spread round the box's centre: its place among the selected of that box; null where it stands. */
  fan: number | null;
}

export function pinsOf(tickets: readonly PinIn[], centre: (box: string) => { x: number; y: number }): Pin[] {
  const rest = new Map<string, string[]>(), chosen = new Map<string, string[]>();
  for (const t of tickets) {
    if (!t.box || t.alone) continue;
    const m = t.selected ? chosen : rest;
    m.set(t.box, [...(m.get(t.box) ?? []), t.id]);
  }
  const out: Pin[] = [], done = new Set<string>();
  for (const t of tickets) {
    if (!t.box || t.alone) { out.push({ key: t.id, ids: [t.id], x: t.x, y: t.y, box: t.box, fan: null }); continue; }
    const c = centre(t.box), others = rest.get(t.box) ?? [], sel = chosen.get(t.box) ?? [];
    if (t.selected) {
      const fans = sel.length > 1 || others.length > 0;
      out.push({ key: t.id, ids: [t.id], x: c.x, y: c.y, box: t.box, fan: fans ? sel.indexOf(t.id) : null });
    } else if (!done.has(t.box)) {
      done.add(t.box);
      out.push(others.length > 1
        ? { key: `box:${t.box}`, ids: others, x: c.x, y: c.y, box: t.box, fan: null }
        : { key: t.id, ids: [t.id], x: c.x, y: c.y, box: t.box, fan: null });
    }
  }
  return out;
}

/** Where the i-th of n spread pins goes round the centre, on a circle of radius 1: the first straight up. */
export function fanAt(i: number, n: number): { dx: number; dy: number } {
  const a = (i / Math.max(1, n)) * Math.PI * 2;
  return { dx: Math.sin(a), dy: -Math.cos(a) };
}
