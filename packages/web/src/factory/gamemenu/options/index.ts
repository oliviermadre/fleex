/**
 * The sections of Menu › Options, down its side, in this order. A section is a file of this folder: its groups, and
 * in each its settings (see `../types.ts`). To add one, write it and list it here.
 */
import type { OptionsSection } from '../types';
import { keyboard } from './keyboard';
import { video } from './video';

export const OPTIONS: readonly OptionsSection[] = [video, keyboard];
