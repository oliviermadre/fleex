/**
 * How much the 3D skin shows of the floor, from how close the camera is (`cam.z`, pixels per tile at the centre of the
 * view): close, today's detailed machines; working, plain volumes with standing signs, what one works at. Plain maths,
 * no three.js.
 */
export type Level = 'close' | 'working';

/** Pixels per tile at which the floor turns from close to working (a first guess, tuned with the user). */
export const CLOSE_Z = 44;
/** How far past the threshold the zoom must go to switch back: stopping near it does not make the floor flicker. */
const MARGIN = 0.05;

/**
 * The level a camera at zoom `z` shows, given the one shown before (null: nothing shown yet, the zoom alone decides).
 * Build mode is always close: building needs the detail.
 */
export function levelOf(z: number, edit: boolean, was: Level | null): Level {
  if (edit) return 'close';
  if (was == null) return z < CLOSE_Z ? 'working' : 'close';
  if (was === 'close') return z < CLOSE_Z * (1 - MARGIN) ? 'working' : 'close';
  return z > CLOSE_Z * (1 + MARGIN) ? 'close' : 'working';
}

/** Whether a change of level fades from the picture shown before: never from nothing (the first frame). */
export function fades(was: Level | null, next: Level): boolean { return was != null && was !== next; }

/**
 * How high a crate an arm takes or drops on a box stands: at the working level on the box's plain block (`top`, when
 * the box has one), at the close level where the detailed machine puts it (`close`).
 */
export function restHeight(level: Level, close: number, top: number | undefined): number {
  return level === 'working' && top != null ? top : close;
}
/** How tall an arm stands, for the pointer: at the working level only its base shows. */
export function armHeight(level: Level): number { return level === 'working' ? 0.3 : 1.3; }
