/**
 * What the Factory's menu holds. To add to it, write the thing and list it here; to reorder it, reorder here.
 *
 *   MAIN_MENU   (here) the first level, top to bottom. "Return to the floor" is the menu's own, always last.
 *   OPTIONS     (`options/index.ts`) the sections of Options, down its side.
 *
 * A section's groups and settings are its own file's (`options/`); a setting is a few lines there (see `types.ts`).
 */
import { OptionsScreen } from './OptionsScreen';
import { PlacesScreen } from './PlacesScreen';
import type { MenuEntry } from './types';

export const MAIN_MENU: readonly MenuEntry[] = [
  { id: 'options', label: 'Options', hint: 'Video, keyboard', icon: 'gauge', hotkey: 'o', Screen: OptionsScreen, width: 'max-w-3xl' },
  { id: 'places', label: 'Go to', hint: 'The other places of Fleex', icon: 'map', hotkey: 'g', Screen: PlacesScreen, width: 'max-w-xl' },
];
