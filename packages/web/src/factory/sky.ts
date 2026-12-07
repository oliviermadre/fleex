/**
 * The hour the 3D floor is lit at, and whether its lights are on: the browser's own hour unless one is chosen, kept
 * from one visit to the next like the toggles (`viewToggles.ts`). A matter of taste, not of the floor: no engine time
 * and no pace depend on it. The 3D skin reads it at each frame; the camera bar of the page sets it.
 */
import { useSyncExternalStore } from 'react';

export interface Sky {
  /** The hour chosen (0 to 24), or null to follow the browser's clock. */
  hour: number | null;
  /** The lights of the hall: on, the floor reads at night as well as by day. */
  lights: boolean;
}
export const DEFAULT_SKY: Sky = { hour: null, lights: true };

/** The hours one can stop at, from the camera bar. */
export const HOURS: readonly { hour: number; label: string }[] = [
  { hour: 7.2, label: 'Morning' },
  { hour: 13, label: 'Noon' },
  { hour: 19.3, label: 'Evening' },
  { hour: 23, label: 'Night' },
];

const KEY = 'fleex.factory.sky';
function load(): Sky {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<Sky> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SKY };
    const hour = typeof raw.hour === 'number' && raw.hour >= 0 && raw.hour < 24 ? raw.hour : null;
    return { hour, lights: typeof raw.lights === 'boolean' ? raw.lights : DEFAULT_SKY.lights };
  } catch { return { ...DEFAULT_SKY }; }
}

let state: Sky | null = null;
const subs = new Set<() => void>();
export function getSky(): Sky { return (state ??= load()); }
export function setSky(p: Partial<Sky>): void {
  state = { ...getSky(), ...p };
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* nothing is kept: the choice lasts the visit */ }
  for (const f of subs) f();
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useSky = (): Sky => useSyncExternalStore(subscribe, getSky);

/** The hour the floor is lit at now: the one chosen, else the browser's. */
export function hourOf(s: Sky, now = new Date()): number { return s.hour ?? now.getHours() + now.getMinutes() / 60; }
