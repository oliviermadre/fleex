/**
 * The padlock of a zone, stencilled in its top-right corner: shut and red, nothing leaves without you (`release:
 * manual`); open and green with two chevrons after it, what it holds leaves by itself (`auto`). In build mode a click
 * on it turns one into the other. A zone that lets out by lots (`batch`) has it shut and amber: it opens by itself,
 * for a lot at a time, and a click does nothing to it (its settings are in its console). Where it is drawn and where it answers the pointer are worked out here, once.
 */
import type { MachineSpec, ZoneSpec } from './types';
import type { Rect } from './machineArt';

/** The padlock is laid out on a grid of 40 to the tile. */
export const LOCK_K = 1 / 40;

const isZone = (m: MachineSpec): m is ZoneSpec => m.kind === 'zone';
const open = (m: ZoneSpec) => m.release === 'auto';

/** Where the padlock is drawn from: the top-left corner of its body, the shackle rising above it. */
export function lockAnchor(m: ZoneSpec): { x: number; y: number } {
  return { x: m.x + m.w - (open(m) ? 0.86 : 0.52), y: m.y + 0.2 };
}

/** What the padlock covers: its shackle, raised when it is open, its body, and its chevrons when it has them. */
export function lockBox(m: ZoneSpec): Rect {
  const a = lockAnchor(m), k = LOCK_K;
  return { x: a.x, y: a.y - 2.5 * k, w: (open(m) ? 24 : 11) * k, h: 16.5 * k };
}

/** The zone whose padlock is at a point of the floor, within `reach` tiles of it; the last laid among those that overlap. */
export function lockAt(machines: readonly MachineSpec[], px: number, py: number, reach: number): ZoneSpec | null {
  let hit: ZoneSpec | null = null;
  for (const m of machines) {
    if (!isZone(m) || m.release === 'batch') continue;
    const b = lockBox(m);
    if (px >= b.x - reach && px <= b.x + b.w + reach && py >= b.y - reach && py <= b.y + b.h + reach) hit = m;
  }
  return hit;
}

/** The release a click on the padlock gives. */
export const toggledRelease = (m: ZoneSpec): ZoneSpec['release'] => (open(m) ? 'manual' : 'auto');

/** What the pointer is told over the padlock: what a click will do. */
export const lockHint = (m: ZoneSpec): string => (open(m) ? 'Click: hold tickets here until you release them' : 'Click: let tickets out by themselves');
