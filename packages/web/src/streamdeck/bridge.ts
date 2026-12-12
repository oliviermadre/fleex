/**
 * The Stream Deck, as the page sees it: the desktop shell exposes `window.fleexStreamDeck` when it was started with
 * `--with-stream-deck` (packages/desktop/src/preload.js), and only then. Without it nothing of this folder runs: no
 * key is drawn, no store is written.
 *
 * The page owns what the fifteen keys show and what a press does; the shell and the plugin only carry both ways.
 */
import type { ReactNode } from 'react';
import type { Tone } from '../factory/menu';

export interface StreamDeckBridge {
  /** What the fifteen keys show, each a PNG data URL (null: the plugin's key at rest); null puts every key to rest. */
  publish(state: { keys: (string | null)[] } | null): void;
  /** A key was pressed on the deck: its slot, 0 to 14, row after row. Returns the way to stop listening. */
  onPress(cb: (slot: number) => void): () => void;
  /** The bridge has just come up: what the keys show is wanted again. */
  onReady(cb: () => void): () => void;
  /** Whether the Fleex window is the one in front (it has the focus), now. */
  isFront(): Promise<boolean>;
  /** The Fleex window came to the front, or another application or window took its place. */
  onFront(cb: (front: boolean) => void): () => void;
  /** Bring the Fleex window to the front. */
  focusWindow(): void;
}

declare global {
  interface Window {
    fleexStreamDeck?: StreamDeckBridge;
  }
}

/** The bridge, when the shell was started with one. */
export const streamDeck = (): StreamDeckBridge | null => (typeof window !== 'undefined' && window.fleexStreamDeck) || null;

/** One key of the deck: what the command card's tile shows, made for a screen of 72 points with no pointer over it. */
export interface DeckKey {
  /** Stable for what the key does. */
  id: string;
  /** One or two short words. */
  label: string;
  /** Drawn with the current colour, in a square (an `<svg>` of any size). */
  icon: ReactNode;
  /** Names the icon when it is always drawn the same: its markup is then made once. */
  iconKey?: string;
  tone?: Tone;
  /** Lit: the tool in hand, the place one is at. */
  active?: boolean;
  disabled?: boolean;
  /** Opens other keys rather than doing something at once. */
  more?: boolean;
  /** A count that calls for attention, in the corner. */
  badge?: string;
}

/** What the deck shows at one time, and what its keys do: the Factory's command card, or the keys that lead back to it. */
export interface DeckLayer {
  /** By slot, row after row; null for a key with nothing on it. */
  keys: (DeckKey | null)[];
  press(slot: number): void;
}
