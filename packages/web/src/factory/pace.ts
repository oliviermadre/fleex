import type { FactorySnapshot, FloorPace } from './types';

/**
 * The paces the engine moves tickets and arms by. They come from the server (`FloorPace` in the snapshot): the page only
 * carries a motion on between two snapshots by them, whatever draws the floor, so that no skin shows a ticket somewhere,
 * or an arm swinging for a time, the engine does not. This is the one place in the page that names a pace: a server older
 * than `pace` sent three of them on their own and kept the others to itself, at these values.
 */
export const LEGACY_PACE: Readonly<FloorPace> = Object.freeze({ beltSpeed: 1.2, fastBelt: 2, armSwing: 1.1, fastArm: 2, tollSwing: 0.6, stationRestMs: 1000, teleportRestMs: 800 });

const known = new WeakMap<object, FloorPace>();

/** The paces a snapshot was taken at: the same object for the same snapshot, so a frame that reads them twice sees no change. */
export function paceOf(s: Pick<FactorySnapshot, 'pace' | 'armSwing' | 'beltSpeed' | 'fastBelt'> | null | undefined): FloorPace {
  if (!s) return LEGACY_PACE;
  if (s.pace) return s.pace;
  const had = known.get(s); if (had) return had;
  const p: FloorPace = { ...LEGACY_PACE, ...(s.armSwing ? { armSwing: s.armSwing } : {}), ...(s.beltSpeed ? { beltSpeed: s.beltSpeed } : {}), ...(s.fastBelt ? { fastBelt: s.fastBelt } : {}) };
  known.set(s, p); return p;
}

/** Seconds an arm takes to swing one way, by the engine's paces: a fast arm swings `fastArm` times faster. */
export const armSwingOf = (pace: FloorPace, fast: boolean | undefined): number => pace.armSwing / (fast ? pace.fastArm : 1);
/** Seconds a toll's arm takes to swing one way. */
export const tollSwingOf = (pace: FloorPace): number => pace.armSwing * pace.tollSwing;
/** Tiles per second a belt carries a ticket. */
export const beltSpeedOf = (pace: FloorPace, fast: boolean | undefined): number => pace.beltSpeed * (fast ? pace.fastBelt : 1);
