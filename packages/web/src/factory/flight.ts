/**
 * The camera on its way somewhere on one floor, as a globe app takes you to a pin: it backs away from where it is,
 * travels, then comes down onto the place, closer and closer, and lands on it. Plain maths: the view
 * (`FactoryView.flyTo`) steps a flight at each frame. A trip that changes floor is `voyage.ts`, made of flights.
 */

/** Where the camera looks (a point of the floor) and how close (pixels per tile there). */
export interface CamAt { x: number; y: number; z: number }

/** How long a flight lasts at least and at most, in seconds. */
const MIN_S = 0.55, MAX_S = 1.8;
/** How much wider than the way the view rises to see it whole, at the top of a long flight. */
const OVERVIEW = 1.6;
/** Even over a short way, an arc backs away this much (e-folds of the zoom) past what it needs to start by going up. */
const MIN_BACK = 0.2;

/** Slow at both ends, fast in the middle. */
export const easeInOut = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

/**
 * The shape of a flight from `a` to `b` in a view `viewW` pixels wide: how far it rises (in e-folds of the zoom) and
 * how long it lasts. An `arc` backs away from where it is first, always, and far enough to see both ends at its top
 * over a long way; without one, the zoom goes straight from one end's to the other's (a camera already backed away).
 */
export function plan(a: CamAt, b: CamAt, viewW: number, arc = true): { rise: number; seconds: number } {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  let rise = 0;
  if (arc && d > 1) {
    /* halfway, the zoom would be between the two ends' (on a log scale): it rises from there to see both ends at once */
    const mid = Math.sqrt(a.z * b.z), over = viewW > 0 ? viewW / (d * OVERVIEW) : Infinity;
    const see = over < mid ? Math.log(mid / over) : 0;
    /* and at least enough to start by backing away, even when it ends closer than it starts */
    rise = Math.max(see, Math.max(0, Math.log(b.z / a.z)) / Math.PI + MIN_BACK);
  }
  const seconds = Math.min(MAX_S, MIN_S + 0.35 * Math.min(3, rise) + 0.15 * Math.abs(Math.log(b.z / a.z)));
  return { rise, seconds };
}

/** The camera at `u` (0 to 1) of a flight from `a` to `b`: the zoom moves on a log scale, minus the rise in the middle. */
export function along(a: CamAt, b: CamAt, rise: number, u: number): CamAt {
  const e = easeInOut(Math.max(0, Math.min(1, u)));
  const lz = Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * e - rise * Math.sin(Math.PI * e);
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, z: Math.exp(lz) };
}

/** Whoever asked for less motion: the camera goes there at once, and nothing slides. */
export function lessMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Where a step leaves a flight: still on its way, landed, or ended before (its target gone, or the camera taken over). */
export type FlightStep = 'flying' | 'landed' | 'lost';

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
  constructor(private readonly from: CamAt, private readonly to: () => CamAt | null, first: CamAt, viewW: number, arc = true) {
    ({ rise: this.rise, seconds: this.seconds } = plan(from, first, viewW, arc));
  }
  /** One frame: moves the camera. */
  step(cam: CamAt, dt: number): FlightStep {
    if (this.left && (Math.abs(cam.x - this.left.x) > 1e-6 || Math.abs(cam.y - this.left.y) > 1e-6 || Math.abs(cam.z - this.left.z) > 1e-6)) return 'lost';
    const b = this.to();
    if (!b) return 'lost';
    this.u = Math.min(1, this.u + dt / this.seconds);
    const c = along(this.from, b, this.rise, this.u);
    cam.x = c.x; cam.y = c.y; cam.z = c.z;
    return this.u < 1 ? 'flying' : 'landed';
  }
  /** The camera as the frame left it, once the view held it to the floor: what the next step expects to find. */
  settled(cam: CamAt): void { this.left = { x: cam.x, y: cam.y, z: cam.z }; }
}
