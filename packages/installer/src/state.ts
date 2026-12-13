/**
 * `~/.fleex/install-state.json` (RG-INT): written by install.sh right after the
 * clone, updated after each confirmed step, deleted when the install is done.
 * Its presence makes the next run a fresh install with the answers pre-filled.
 */
import fs from 'node:fs';

export interface InstallAnswers {
  displayName: string;
  mentionName: string;
  basePath: string;
  sqlitePath: string;
}

export interface StateFile {
  status: 'in-progress';
  answers: Partial<InstallAnswers>;
  completedSteps: string[];
}

export function readState(file: string): StateFile {
  const empty: StateFile = { status: 'in-progress', answers: {}, completedSteps: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<StateFile>;
    return {
      status: 'in-progress',
      answers: raw.answers && typeof raw.answers === 'object' ? raw.answers : {},
      completedSteps: Array.isArray(raw.completedSteps) ? raw.completedSteps : [],
    };
  } catch {
    return empty;
  }
}

export function writeState(file: string, state: StateFile): void {
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* best effort */
  }
}

export function deleteState(file: string): void {
  fs.rmSync(file, { force: true });
}
