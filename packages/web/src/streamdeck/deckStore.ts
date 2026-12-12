import { create } from 'zustand';
import type { DeckLayer } from './bridge';

interface DeckState {
  /** What the page on screen puts on the deck (the Factory's command card); null when it has nothing of its own. */
  layer: DeckLayer | null;
  setLayer: (layer: DeckLayer | null) => void;
}

/** Written by the page that owns the deck while it is shown, read by `StreamDeckKeys`. Never written without a deck. */
export const useDeckStore = create<DeckState>((set) => ({
  layer: null,
  setLayer: (layer) => set({ layer }),
}));
