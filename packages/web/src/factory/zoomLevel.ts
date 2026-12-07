/**
 * How much the 3D skin shows of the floor, from how close the camera is (`cam.z`, pixels per tile at the centre of the
 * view): close, today's detailed machines; working, plain volumes with standing signs, what one works at; map, the
 * floor seen straight down with names and ticket pins of a fixed size. Plain maths, no three.js.
 */
import { TILT_MAX } from './eye';

export type Level = 'close' | 'working' | 'map';

/** Pixels per tile at which the floor turns from close to working (a first guess, tuned with the user). */
export const CLOSE_Z = 44;
/** Pixels per tile under which the floor turns from working to map (a first guess, tuned with the user). */
export const MAP_Z = 22;
/** How far past the threshold the zoom must go to switch back: stopping near it does not make the floor flicker. */
const MARGIN = 0.05;

/**
 * The level a camera at zoom `z` shows, given the one shown before (null: nothing shown yet, the zoom alone decides).
 * Build mode is always close: building needs the detail.
 */
export function levelOf(z: number, edit: boolean, was: Level | null): Level {
  if (edit) return 'close';
  /* the threshold is pushed away from the level shown, so the zoom must go past it by the margin to leave it */
  const lo = MAP_Z * (was === 'map' ? 1 + MARGIN : was == null ? 1 : 1 - MARGIN);
  const hi = CLOSE_Z * (was === 'close' ? 1 - MARGIN : was == null ? 1 : 1 + MARGIN);
  if (z < lo) return 'map';
  return (was == null ? z >= hi : z > hi) ? 'close' : 'working';
}

/** Whether the camera may turn round the floor or tilt at that level: the map is seen straight down, north up. */
export function turns(level: Level): boolean { return level !== 'map'; }

/**
 * The camera at the map: straight down and north up while there, and on the way out, the turn and the height it had
 * before (what was changed at the map does not stick).
 */
export class CamHold {
  private saved: { yaw: number; tilt: number } | null = null;
  hold(cam: { yaw: number; tilt: number }, level: Level): void {
    if (level === 'map') { this.saved ??= { yaw: cam.yaw, tilt: cam.tilt }; cam.yaw = 0; cam.tilt = TILT_MAX; return; }
    if (this.saved) { cam.yaw = this.saved.yaw; cam.tilt = this.saved.tilt; this.saved = null; }
  }
}

/** Whether a change of level fades from the picture shown before: never from nothing (the first frame). */
export function fades(was: Level | null, next: Level): boolean { return was != null && was !== next; }

/**
 * How high a crate an arm takes or drops on a box stands: at the working level on the box's plain block (`top`, when
 * the box has one), at the close level where the detailed machine puts it (`close`).
 */
export function restHeight(level: Level, close: number, top: number | undefined): number {
  return level !== 'close' && top != null ? top : close;
}
/** How tall an arm stands, for the pointer: at the working level only its base shows. */
export function armHeight(level: Level): number { return level !== 'close' ? 0.3 : 1.3; }

/**
 * Whether an arm's rule (what it takes) is written on the floor: always for the arm the pointer is on or that is
 * selected; at rest while the arm tags are on (the view's toggle, on unless turned off), but never on the map, where
 * the arm's colour says it sorts.
 */
export function tagShown(level: Level, asked: boolean, toggle: boolean | undefined): boolean {
  return asked || (level !== 'map' && toggle !== false);
}
