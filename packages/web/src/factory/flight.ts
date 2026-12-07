/**
 * The camera on its way somewhere, as a globe app takes you to a pin: it rises while it travels when the way is longer
 * than the view, then comes down onto the place, closer and closer, and lands on it. And the camera that keeps a
 * moving ticket in the middle while it is followed. Plain maths: the view (`renderer.ts`) steps them at each frame.
 */

/** Where the camera looks (a point of the floor) and how close (pixels per tile there). */
export interface CamAt { x: number; y: number; z: number }

/** How long a flight lasts at least and at most, in seconds. */
const MIN_S = 0.55, MAX_S = 1.8;
/** How much wider than the way the view rises to see it whole, at the top of a long flight. */
const OVERVIEW = 1.6;
/** How quickly a followed ticket is caught up with: the gap shrinks by e at each 1/FOLLOW_RATE seconds. */
const FOLLOW_RATE = 10;

/** Slow at both ends, fast in the middle. */
export const easeInOut = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

/**
 * The shape of a flight from `a` to `b` in a view `viewW` pixels wide: how far it rises (in e-folds of the zoom: 0
 * when the way fits in the view) and how long it lasts.
 */
export function plan(a: CamAt, b: CamAt, viewW: number): { rise: number; seconds: number } {
  /* halfway, the zoom would be between the two ends' (on a log scale): it rises from there */
  const d = Math.hypot(b.x - a.x, b.y - a.y), mid = Math.sqrt(a.z * b.z);
  /* to the zoom at which both ends show at once, from a little higher */
  const over = d > 0 && viewW > 0 ? viewW / (d * OVERVIEW) : Infinity;
  const rise = over < mid ? Math.log(mid / over) : 0;
  const seconds = Math.min(MAX_S, MIN_S + 0.35 * Math.min(3, rise) + 0.15 * Math.abs(Math.log(b.z / a.z)));
  return { rise, seconds };
}

/** The camera at `u` (0 to 1) of a flight from `a` to `b`: the zoom moves on a log scale, minus the rise in the middle. */
export function along(a: CamAt, b: CamAt, rise: number, u: number): CamAt {
  const e = easeInOut(Math.max(0, Math.min(1, u)));
  const lz = Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * e - rise * Math.sin(Math.PI * e);
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, z: Math.exp(lz) };
}

/** One step of following: the camera comes towards the point followed, quickly but not at once. */
export function chase(cam: { x: number; y: number }, to: { x: number; y: number }, dt: number): void {
  const k = 1 - Math.exp(-dt * FOLLOW_RATE);
  cam.x += (to.x - cam.x) * k; cam.y += (to.y - cam.y) * k;
}

/** Whoever asked for less motion: the camera goes there at once. */
export function lessMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A flight under way. `to` is asked again at each step: a ticket moves while the camera comes to it, and the camera
 * lands where it is then. The flight gives way as soon as something else moves the camera (a drag, the wheel, a key):
 * the camera it finds is not the one it left.
 */
export class Flight {
  private u = 0;
  private readonly rise: number;
  private readonly seconds: number;
  private left: CamAt | null = null;
  constructor(private readonly from: CamAt, private readonly to: () => CamAt | null, first: CamAt, viewW: number) {
    ({ rise: this.rise, seconds: this.seconds } = plan(from, first, viewW));
  }
  /** One frame: moves the camera; false when the flight is over (landed, lost its target, or taken over). */
  step(cam: CamAt, dt: number): boolean {
    if (this.left && (Math.abs(cam.x - this.left.x) > 1e-6 || Math.abs(cam.y - this.left.y) > 1e-6 || Math.abs(cam.z - this.left.z) > 1e-6)) return false;
    const b = this.to();
    if (!b) return false;
    this.u = Math.min(1, this.u + dt / this.seconds);
    const c = along(this.from, b, this.rise, this.u);
    cam.x = c.x; cam.y = c.y; cam.z = c.z;
    return this.u < 1;
  }
  /** The camera as the frame left it, once the view held it to the floor: what the next step expects to find. */
  settled(cam: CamAt): void { this.left = { x: cam.x, y: cam.y, z: cam.z }; }
}
