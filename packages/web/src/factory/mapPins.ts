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
  /**
   * Spread round the box's centre: its slot among all the tickets of that box that may be grouped (`i` of `n`), so it
   * stays where it is while the selection changes (a double-click lands on it); null where it stands.
   */
  fan: { i: number; n: number } | null;
}

/** Group pins first: a ticket that must show is drawn over them, and the pointer finds it first. */
export function pinsOf(tickets: readonly PinIn[], centre: (box: string) => { x: number; y: number }): Pin[] {
  const members = new Map<string, string[]>(), rest = new Map<string, string[]>(), chosen = new Map<string, number>();
  const push = <V>(m: Map<string, V[]>, k: string, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const t of tickets) {
    if (!t.box || t.alone) continue;
    push(members, t.box, t.id);
    if (t.selected) chosen.set(t.box, (chosen.get(t.box) ?? 0) + 1); else push(rest, t.box, t.id);
  }
  const groups: Pin[] = [], singles: Pin[] = [], done = new Set<string>();
  for (const t of tickets) {
    if (!t.box || t.alone) { singles.push({ key: t.id, ids: [t.id], x: t.x, y: t.y, box: t.box, fan: null }); continue; }
    const c = centre(t.box), others = rest.get(t.box) ?? [], all = members.get(t.box)!;
    if (t.selected) {
      const fans = (chosen.get(t.box) ?? 0) > 1 || others.length > 0;
      singles.push({ key: t.id, ids: [t.id], x: c.x, y: c.y, box: t.box, fan: fans ? { i: all.indexOf(t.id), n: all.length } : null });
    } else if (!done.has(t.box)) {
      done.add(t.box);
      if (others.length > 1) groups.push({ key: `box:${t.box}`, ids: others, x: c.x, y: c.y, box: t.box, fan: null });
      else singles.push({ key: t.id, ids: [t.id], x: c.x, y: c.y, box: t.box, fan: null });
    }
  }
  return [...groups, ...singles];
}

/** The tickets a box holds that the scene does not draw (past what it has room for): by the box their ticket says. */
export function unplaced<T extends { ticketId: string; machineId: string | null }>(tickets: readonly T[], placed: ReadonlySet<string>, boxes: ReadonlySet<string>): T[] {
  return tickets.filter((t) => !placed.has(t.ticketId) && t.machineId != null && boxes.has(t.machineId));
}

/** Where the i-th of n spread pins goes round the centre, on a circle of radius 1: the first straight up. */
export function fanAt(i: number, n: number): { dx: number; dy: number } {
  const a = (i / Math.max(1, n)) * Math.PI * 2;
  return { dx: Math.sin(a), dy: -Math.cos(a) };
}

/** How far spread pins of `size` pixels stand from the centre: 30 px, or enough that `n` of them do not touch. */
export function fanRadius(n: number, size: number): number {
  return n < 2 ? 30 : Math.max(30, (size + 4) / (2 * Math.sin(Math.PI / n)));
}
