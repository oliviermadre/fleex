/**
 * The Inbound drawn as on the canvas "Inbound — parachute": a parachute painted faint on its ground, and a ticket
 * that lands there coming down under a small canopy of its own, swaying, onto the parachute's crate; the canopy folds
 * and the ticket goes to its place in the stock. Pure: the page keeps which tickets each Inbound held at the last frame
 * (`InboundMemo`), to see one land.
 */

/** How long a ticket takes to come down onto the crate, then how long the whole landing shows (it then goes to its place). */
export const FALL_MS = 1500;
export const DROP_MS = 2300;
/** How long the canopy takes to fold once the ticket is down. */
const FOLD_MS = 300;

/** What the page keeps of an Inbound between two frames: the tickets it held, and when each of those still landing came. */
export interface InboundMemo { seen: ReadonlySet<string>; drops: ReadonlyMap<string, number> }

/**
 * The Inbound's memo now. The first time it is seen, what it holds was there before: nothing lands. Afterwards a
 * ticket it did not hold at the last frame has just landed; a landing is forgotten once it is over, or when its ticket
 * has left.
 */
export function inboundDrops(memo: InboundMemo | undefined, ids: readonly string[], now: number): InboundMemo {
  const seen = new Set(ids), drops = new Map<string, number>();
  if (!memo) return { seen, drops };
  for (const [id, at] of memo.drops) if (seen.has(id) && now - at < DROP_MS) drops.set(id, at);
  for (const id of ids) if (!memo.seen.has(id)) drops.set(id, now);
  return { seen, drops };
}

export interface Pt { x: number; y: number }

/**
 * Where a landing ticket is, `age` ms after it came: from `from` (above the zone) down onto `land` (the crate),
 * swaying by `sway` either side and less as it nears the ground, then from there to `to`, its place. `canopy`: how open
 * its canopy is (1 open, 0 folded), `tilt`: how it leans, in radians. Null once it is over.
 */
export function dropPose(age: number, from: Pt, land: Pt, to: Pt, sway: number): { x: number; y: number; canopy: number; tilt: number } | null {
  if (age < 0 || age >= DROP_MS) return null;
  if (age < FALL_MS) {
    const k = age / FALL_MS, e = 1 - (1 - k) ** 2, s = Math.sin(k * Math.PI * 2.5) * (1 - k);
    return { x: from.x + (land.x - from.x) * e + sway * s, y: from.y + (land.y - from.y) * e, canopy: 1, tilt: 0.2 * s };
  }
  const k = (age - FALL_MS) / (DROP_MS - FALL_MS), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
  return { x: land.x + (to.x - land.x) * e, y: land.y + (to.y - land.y) * e, canopy: Math.max(0, 1 - (age - FALL_MS) / FOLD_MS), tilt: 0 };
}
