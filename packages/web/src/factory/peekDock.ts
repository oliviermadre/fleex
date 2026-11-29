import type { CSSProperties } from 'react';
import { HUD } from './hudShape';

/** How tall the strip of floor controls (Stop hold · U hide) stands: its padding, a chip, its top border. */
export const STRIP_H = 39;

/**
 * Where the card about the selected ticket or item stands: fixed on the right of the floor, never following what it
 * is about, so one can read and type in it while the ticket moves. Its left edge is on the line between the avatar and
 * the command card (`HUD.right` from the right of the floor), 12 px short of the right edge; it runs from under the
 * counters down to 8 px over the strip of floor controls, wherever that strip sits (on the command card, or alone at
 * the foot of the floor once the console is put away). When the floor is too low for the card's fixed parts (header,
 * reply area, the body's minimum), the card scrolls as a whole rather than spilling over the strip and the console.
 */
export function peekDock(hudHidden: boolean): CSSProperties {
  const right = 12, strip = (hudHidden ? 0 : HUD.step) + STRIP_H;
  return { top: 44, right, bottom: strip + 8, width: `min(${HUD.right - right}px, calc(100% - 16px))`, overflowY: 'auto' };
}
