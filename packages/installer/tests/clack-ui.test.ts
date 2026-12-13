/**
 * Ctrl-C while a spinner runs (e.g. "Looking at your GitHub activity…") must
 * end like Ctrl-C on any prompt (RG-INT, AC 23): the "Installation cancelled"
 * message and exit code 130. Clack's spinner reads Ctrl-C as a key and would
 * otherwise exit 0 with a generic "Canceled", bypassing the runner.
 */
import { stdin } from 'node:process';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { runSteps, EXIT_INTERRUPTED } from '../src/runner.ts';
import type { InstallerStep } from '../src/step.ts';
import { createClackUi } from '../src/ui/clack-ui.ts';
import { makeContext } from './helpers.ts';

class Exit extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit ${code}`);
  }
}

const pressCtrlC = (): void => {
  stdin.emit('keypress', '\x03', { name: 'c', ctrl: true, sequence: '\x03' });
};

function captureProcess(): { output: () => string } {
  let written = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    written += String(chunk);
    return true;
  });
  vi.spyOn(process, 'exit').mockImplementation((code?: number | string | null) => {
    throw new Exit(code === null || code === undefined ? undefined : Number(code));
  });
  return { output: () => written };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('clack UI spinner and Ctrl-C', () => {
  it('turns Ctrl-C during a spinner into the installer interrupt: message and exit 130', async () => {
    const io = captureProcess();
    const ui = createClackUi();
    let thrown: unknown;
    const loading: InstallerStep = {
      id: 'repositories',
      title: 'Repositories',
      shouldRun: () => true,
      async run(_ctx, stepUi) {
        stepUi.spinner('Looking at your GitHub activity from the last 6 months…');
        try {
          pressCtrlC();
        } catch (error) {
          thrown = error;
        }
      },
      summary: () => '',
    };
    const done: InstallerStep = { id: 'storage', title: 'Storage', shouldRun: () => true, run: async () => {}, summary: () => 'ok' };

    await runSteps([done, loading], makeContext({ interactive: false }), ui);

    expect(thrown).toBeInstanceOf(Exit);
    expect((thrown as Exit).code).toBe(EXIT_INTERRUPTED);
    expect(io.output()).toContain('Installation cancelled.');
    expect(io.output()).toContain('Nothing from Repositories on was written.');
    expect(io.output()).not.toContain('Canceled');
  });

  it('exits 130 on Ctrl-C during a spinner even when nothing handles SIGINT', () => {
    captureProcess();
    const ui = createClackUi();
    ui.spinner('Creating your database…');
    expect(pressCtrlC).toThrow(new Exit(130));
  });

  it('stops listening for Ctrl-C once the spinner is stopped', () => {
    captureProcess();
    const ui = createClackUi();
    const before = stdin.listenerCount('keypress');
    ui.spinner('Registering the default fleex marketplace…').stop('Default marketplace registered');
    expect(stdin.listenerCount('keypress')).toBe(before);
  });
});
