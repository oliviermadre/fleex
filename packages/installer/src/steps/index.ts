/**
 * The installer, in order. A new step is a module implementing InstallerStep
 * plus one line here: the runner shows it in the header and runs it when its
 * `shouldRun` holds.
 */
import type { InstallerStep } from '../step.ts';
import { prerequisitesStep } from './prerequisites.ts';
import { youStep } from './you.ts';
import { storageStep } from './storage.ts';
import { repositoriesStep } from './repositories.ts';
import { marketplaceStep } from './marketplace.ts';
import { doneStep } from './done.ts';
import { updateStep } from './update.ts';

export const STEPS: readonly InstallerStep[] = [
  prerequisitesStep,
  youStep,
  storageStep,
  repositoriesStep,
  marketplaceStep,
  doneStep,
  updateStep,
];
