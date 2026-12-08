/**
 * The nameplate (as in a strategy game): a machine's name cut short on its card ("Manual - Ja…") is written whole,
 * on a plate of its own over everything else, while the pointer is on the machine or it is selected. The plate opens
 * from the width of the cut name to the full one in `OPEN_MS`; it closes at once.
 *
 * What is decided here is pure, for the checks: the skins (`fleex.ts`, `fleex3d.ts`) measure and paint.
 */

/** How long the plate takes to open, in ms. */
export const OPEN_MS = 120;
/** Room kept between a plate and the edge of the screen, in CSS pixels. */
export const EDGE = 4;
/** A plate's padding on each side, as a share of the size of its letters: the one of every plate (`write`). */
export const PAD = 0.45;

/** Is a name cut on its card: wider than the room it is given. The very test that cuts it. */
export function isTruncated(fullW: number, room: number): boolean {
  return fullW > room;
}

/** The width of the plate that holds the whole name: the text and its padding on both sides. */
export function nameplateWidth(fullW: number, px: number): number {
  return fullW + 2 * PAD * px;
}

/**
 * Where a plate `w` wide starts on a screen `canvasW` wide: from where its label is anchored (its left edge for a
 * label written from the left, its middle for a centred one, its right edge for one written from the right), moved
 * in to keep `EDGE` from the sides. Wider than the screen allows, it starts at `EDGE` (the caller cuts it).
 */
export function plateX(anchorX: number, align: CanvasTextAlign | undefined, w: number, canvasW: number): number {
  const x = align === 'center' ? anchorX - w / 2 : align === 'right' || align === 'end' ? anchorX - w : anchorX;
  if (w >= canvasW - 2 * EDGE) return EDGE;
  if (x + w > canvasW - EDGE) return canvasW - EDGE - w;
  return x < EDGE ? EDGE : x;
}

/** The width of a plate opening from `from` to `to`, `elapsedMs` after it began (ease-out); `still`: no motion asked, it is open at once. */
export function openWidth(from: number, to: number, elapsedMs: number, still: boolean): number {
  if (still || elapsedMs >= OPEN_MS) return to;
  if (elapsedMs <= 0) return from;
  const t = elapsedMs / OPEN_MS, e = 1 - (1 - t) ** 3;
  return from + (to - from) * e;
}

/**
 * The machines whose plate opens, in the order they are painted (the last over the others): the selected one, then
 * the one under the pointer. A selection of several machines has no single selected one, and opens nothing.
 */
export function unfolding(hover: string | null | undefined, selected: string | null | undefined): string[] {
  const ids: string[] = [];
  if (selected) ids.push(selected);
  if (hover && hover !== selected) ids.push(hover);
  return ids;
}

/**
 * When each of these machines' plate began to open: kept for those that were already open, `now` for the others.
 * One that is no longer among them is forgotten, so it opens again from the start the next time.
 */
export function openings(was: ReadonlyMap<string, number>, ids: readonly string[], now: number): Map<string, number> {
  const next = new Map<string, number>();
  for (const id of ids) next.set(id, was.get(id) ?? now);
  return next;
}
