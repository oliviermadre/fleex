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

/** The level a camera at zoom `z` shows, given the one shown before. Build mode is always close: building needs the detail. */
export function levelOf(z: number, edit: boolean, was: Level): Level {
  if (edit) return 'close';
  if (was === 'close') return z < CLOSE_Z * (1 - MARGIN) ? 'working' : 'close';
  return z > CLOSE_Z * (1 + MARGIN) ? 'close' : 'working';
}
