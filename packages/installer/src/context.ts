/** Everything a step reads or writes, built once in `main.ts`. */
import type { GhClient } from './gh.ts';
import type { System } from './system.ts';
import type { Store } from './store.ts';
import type { StateFile, InstallAnswers } from './state.ts';

export type InstallMode = 'fresh' | 'update';

export interface Paths {
  home: string;
  fleexHome: string;
  repoDir: string;
  binDir: string;
  dbFile: string;
  workspacesFile: string;
  marketplacesFile: string;
  stateFile: string;
  legacyEnvFile: string;
}

export interface InstallContext {
  mode: InstallMode;
  interactive: boolean;
  paths: Paths;
  /** The user's shell (path), detected by install.sh. Default shell in app_config. */
  shell: string;
  /** The rc file install.sh put ~/.fleex/bin in, to reload; null when the PATH already has it. */
  rcFile: string | null;
  answers: InstallAnswers;
  state: StateFile;
  system: System;
  gh: GhClient;
  store: Store;
  now: () => Date;
  /** What earlier steps found or did, for later summaries. */
  results: {
    tools: string[];
    repositories: string[] | null;
    marketplaceRegistered: boolean;
    /** Set by the Done step once install-state.json is deleted. */
    installFinished: boolean;
  };
}

export const MARKETPLACE_URL = 'git@github.com:oliviermadre/fleex-marketplace.git';
export const MARKETPLACE_NAME = 'default';
