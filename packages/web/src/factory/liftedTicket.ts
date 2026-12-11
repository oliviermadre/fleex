/**
 * A ticket in hand has weight: lifted, it grows a little and casts a shadow; carried, it leans the way it goes, the
 * faster the more, a big gesture more still (never past `MAX_TILT`); put down, it settles with a small bounce. Pure: the skin keeps the clock.
 */

/** How much larger a ticket in hand is than on the floor. */
export const LIFT = 1.15;
/** The most a ticket in hand leans, in radians (20°), on a big throw. */
export const MAX_TILT = (20 * Math.PI) / 180;
/** The pointer's speed, in screen pixels a second, that sets the curve: about 8° at 450 px/s, 15° at 1000, 20° at most. */
const TILT_PX_S = 1060;
/** How quickly the speed read follows the pointer's: a jolt of the hand is not a lurch of the ticket. */
const EASE_MS = 60;
/** How long a ticket put down takes to settle. */
export const BOUNCE_MS = 180;

/** How far a ticket carried at `vx` (screen px/s, rightwards positive) leans: clockwise when it goes right. */
export function tilt(vx: number): number {
  if (!Number.isFinite(vx)) return 0;
  return MAX_TILT * Math.tanh(vx / TILT_PX_S);
}

/** The speed read eased toward the pointer's, `dtMs` later. */
export function easeVx(vx: number, raw: number, dtMs: number): number {
  if (dtMs <= 0) return vx;
  return vx + (raw - vx) * (1 - Math.exp(-dtMs / EASE_MS));
}

/**
 * The size of a ticket `age` ms after it came down, as a share of its own: from its size in hand to a hair under its
 * own, and back to it. 1 once it has settled.
 */
export function bounce(age: number): number {
  if (age < 0 || age >= BOUNCE_MS) return 1;
  const p = age / BOUNCE_MS;
  return 1 + (LIFT - 1) * (1 - p) * Math.cos(p * Math.PI * 1.5);
}

/** How long the dust a ticket raises as it comes down takes to settle. */
export const DUST_MS = 480;
export interface Puff { dx: number; dy: number; r: number; alpha: number }

/**
 * The dust a ticket of size `size` raises as it comes down, `age` ms after: puffs blown out along the ground on both
 * sides from under it, as under a rotor, swelling, rising a little and fading. Offsets from its centre, in its units.
 */
export function landingDust(age: number, size: number, n = 8): Puff[] {
  if (age < 0 || age >= DUST_MS) return [];
  const p = age / DUST_MS, out = 1 - (1 - p) * (1 - p), out2: Puff[] = [];
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, rank = Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1);
    const reach = size * (0.35 + 0.55 * out) * (0.75 + 0.45 * rank);
    out2.push({
      dx: side * reach,
      dy: size * 0.42 - size * (0.08 + 0.12 * rank) * out,
      r: size * (0.1 + 0.16 * out) * (1 - 0.3 * rank),
      alpha: 0.5 * (1 - p) * (1 - 0.35 * rank),
    });
  }
  return out2;
}
