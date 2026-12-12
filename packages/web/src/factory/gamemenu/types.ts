/**
 * The Factory's menu, as a strategy game's: a short list of entries at its first level, each a screen of its own
 * (the options, the places of Fleex) or something done at once. And the options: sections down the side, each a
 * few groups of settings.
 *
 * Everything shown is data, listed in `registry.ts`: an entry, a section or a setting is added, taken away or moved
 * there, and nothing that draws the menu changes for it. A setting brings its own value and its own way to change
 * it (`use`, a hook): the menu knows no setting by name.
 */
import type { ComponentType } from 'react';

/** What a screen of the menu is given. */
export interface ScreenProps {
  /** Leave the menu altogether: back to the floor. */
  close(): void;
}

interface EntryBase {
  id: string;
  label: string;
  /** One line under the label: what is found there. */
  hint?: string;
  /** Icon of the Factory's set (`icons.tsx`). */
  icon: string;
  /** A letter of the keyboard that opens it from the first level (as typed: `o`, `g`). */
  hotkey?: string;
}
/** An entry of the first level that opens a screen. */
export interface ScreenEntry extends EntryBase {
  Screen: ComponentType<ScreenProps>;
  /** How wide its screen stands (a Tailwind max-width). */
  width?: string;
}
/** An entry of the first level that does something at once; the menu closes after unless it says `stay`. */
export interface ActionEntry extends EntryBase {
  run(): void;
  stay?: boolean;
}
export type MenuEntry = ScreenEntry | ActionEntry;
export const isScreen = (e: MenuEntry): e is ScreenEntry => 'Screen' in e;

/** One of a few values, shown side by side with the one in use lit. */
export interface ChoiceSetting {
  kind: 'choice';
  id: string;
  label: string;
  /** Its value now, what it can be, and how to change it. A hook: called by the row that shows the setting. */
  use(): ChoiceState;
}
export interface ChoiceState {
  value: string;
  options: readonly { value: string; label: string }[];
  set(value: string): void;
  /** Said under the setting: what the value in use means, or why it cannot be changed. */
  note?: string;
  /** Shown but not to be changed here (`note` says why). */
  disabled?: boolean;
}
/** A setting that draws itself whole (a picker with previews, say). */
export interface CustomSetting {
  kind: 'custom';
  id: string;
  /** Named over what it draws; none when it names itself. */
  label?: string;
  Render: ComponentType;
}
export type Setting = ChoiceSetting | CustomSetting;

export interface OptionsGroup { id: string; title: string; settings: readonly Setting[] }
/** A section of the options: one line of the side list, and what it shows when chosen. */
export interface OptionsSection {
  id: string;
  label: string;
  icon: string;
  groups: readonly OptionsGroup[];
}
