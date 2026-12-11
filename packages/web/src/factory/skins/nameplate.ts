/**
 * The nameplate (as in a strategy game): a machine's name cut short on its card ("Manual - Ja…") is written whole,
 * on a plate of its own hung above the machine, centred on it and over everything else, while the pointer is on the
 * machine or it is selected. The card itself keeps its cut name: nothing on it moves. The plate opens
 * from the width of the cut name to the full one in `OPEN_MS`; it closes at once.
 *
 * What is decided here is pure, for the checks: the skins (`fleex.ts`, `fleex3d.ts`) measure and paint.
 */

/** How long the plate takes to open, in ms. */
export const OPEN_MS = 120;
/** Room kept between a plate and the edge of the screen, in CSS pixels. */
export const EDGE = 4;
/** Room between a plate and the top of the machine it names, in CSS pixels. */
export const GAP = 4;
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

/**
 * Where a plate `w` × `h` hangs above a machine: centred on `cx`, its bottom `GAP` above `top` (the machine's top edge,
 * or the top of a plate already written on that edge), moved in from the sides as `plateX`, and down to `EDGE` from
 * the top of the screen when the machine is at it.
 */
export function plateAbove(cx: number, top: number, w: number, h: number, canvasW: number): { x: number; y: number } {
  return { x: plateX(cx, 'center', w, canvasW), y: Math.max(EDGE, top - GAP - h) };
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

/** A size in px rounded down to the 0.1 px a font is written at (`toFixed(1)`), so rounding never makes a name spill. */
const tenthDown = (px: number) => Math.floor(px * 10 + 1e-6) / 10;

/**
 * The size and text a name is written at in `room` px, from `basePx`: whole at its own size when it fits; whole at the
 * largest size down to `minScale` of it when that is enough (a name short of a letter or two: "INBOUND", not
 * "INBOU…"); cut with "…" at `minScale` otherwise, three letters kept at least, its nameplate writing it whole.
 * `measure` gives the width of a text at a size (the canvas, in the skin). At most two measures past the first.
 */
export function fitLabel(text: string, room: number, basePx: number, measure: (s: string, px: number) => number, minScale = 0.8): { px: number; text: string } {
  const w = measure(text, basePx);
  if (!isTruncated(w, room)) return { px: basePx, text };
  const least = minScale < 1 ? tenthDown(basePx * minScale) : basePx;
  if (room > 0 && least < basePx) {
    const px = Math.max(least, Math.min(basePx, tenthDown((basePx * room) / w)));
    if (measure(text, px) <= room) return { px, text };
  }
  let cut = text;
  while (cut.length > 3 && measure(`${cut}…`, least) > room) cut = cut.slice(0, -1);
  return { px: least, text: `${cut}…` };
}
