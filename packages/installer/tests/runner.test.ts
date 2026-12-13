/**
 * The runner: steps are pluggable (AC 25), Ctrl-C says what was saved and
 * exits 130 (RG-INT), progress survives an interruption, and a run without a
 * terminal asks nothing (AC 21).
 */
import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { runSteps, EXIT_INTERRUPTED } from '../src/runner.ts';
import { STEPS } from '../src/steps/index.ts';
import { StepFailed, type InstallerStep } from '../src/step.ts';
import { readState } from '../src/state.ts';
import { createPlainUi } from '../src/ui/plain-ui.ts';
import { ScriptedUi, makeContext, fakeGh, fakeSystem, CTRL_C, NOMINAL_CONTRIBUTIONS } from './helpers.ts';

const step = (title: string, run: InstallerStep['run'] = async () => {}): InstallerStep => ({
  id: title.toLowerCase(),
  title,
  shouldRun: () => true,
  run,
  summary: () => `${title} ok`,
});

describe('runSteps', () => {
  it('shows and runs a newly registered step without touching the others (AC 25)', async () => {
    const ran: string[] = [];
    const steps = [step('Alpha', async () => void ran.push('Alpha')), step('Beta', async () => void ran.push('Beta'))];
    const ui = new ScriptedUi(['start']);
    const { code } = await runSteps(steps, makeContext(), ui);
    expect(code).toBe(0);
    expect(ran).toEqual(['Alpha', 'Beta']);
    expect(ui.output).toContain('◇ Welcome to fleex');
    expect(ui.output).toContain('│ This sets up fleex on your machine in 2 short steps.');
    expect(ui.output).toContain('header: current:Alpha todo:Beta');
    expect(ui.output).toContain('header: done:Alpha current:Beta');
    expect(ui.output).toContain('◇ Beta · Beta ok');
  });

  it('lists the six steps of a fresh install, in order', async () => {
    const ctx = makeContext();
    expect(STEPS.filter((s) => s.shouldRun(ctx)).map((s) => s.title)).toEqual([
      'Prerequisites',
      'You',
      'Storage',
      'Repositories',
      'Marketplace',
      'Done',
    ]);
  });

  it('skips steps whose shouldRun is false', async () => {
    const skipped = { ...step('Never'), shouldRun: () => false };
    const ui = new ScriptedUi(['start']);
    await runSteps([step('Alpha'), skipped], makeContext(), ui);
    expect(ui.output.join('\n')).not.toContain('Never');
  });

  it('on Ctrl-C, says which steps were saved and exits 130', async () => {
    const ui = new ScriptedUi(['start', CTRL_C]);
    const ask = step('Repositories', async (_ctx, u) => void (await u.select({ message: 'What should fleex watch?', options: [{ value: 'x', label: 'x' }] })));
    const { code } = await runSteps([step('Prerequisites'), step('You'), step('Storage'), ask, step('Done')], makeContext(), ui);
    expect(code).toBe(EXIT_INTERRUPTED);
    expect(ui.output).toContain('■ Installation cancelled.');
    expect(ui.output).toContain('Saved: Prerequisites, You, Storage. Nothing from Repositories on was written.');
  });

  it('saves the answers and finished steps after each step, so a re-run is pre-filled', async () => {
    const ctx = makeContext();
    const ui = new ScriptedUi(['start', CTRL_C]);
    const rename = step('You', async (c) => void (c.answers.displayName = 'Camille D.'));
    const ask = step('Storage', async (_c, u) => void (await u.confirm({ message: 'x', initialValue: true })));
    await runSteps([rename, ask], ctx, ui);
    const saved = readState(ctx.paths.stateFile);
    expect(saved.completedSteps).toEqual(['You']);
    expect(saved.answers.displayName).toBe('Camille D.');
    expect((fs.statSync(ctx.paths.stateFile).mode & 0o777).toString(8)).toBe('600');
  });

  it('stops with exit 1 and the step message when a step cannot go on', async () => {
    const ui = new ScriptedUi(['start']);
    const failing = step('Prerequisites', async () => {
      throw new StepFailed('tmux is required. Install it with: brew install tmux');
    });
    const { code } = await runSteps([failing, step('You')], makeContext(), ui);
    expect(code).toBe(1);
    expect(ui.output).toContain('error: tmux is required. Install it with: brew install tmux');
  });
});

describe('a full run without a terminal (non-interactive)', () => {
  it('asks nothing, registers fleex alone and prints one [fleex] line per step', async () => {
    const gh = fakeGh({ contributions: NOMINAL_CONTRIBUTIONS });
    const ctx = makeContext({
      interactive: false,
      gh,
      system: fakeSystem({
        run: (cmd, args) => ({ code: 0, stdout: cmd === 'gh' && args[0] === '--version' ? 'gh version 2.63.0 (2024)' : '', stderr: '' }),
        has: (tool) => tool !== 'python3',
      }),
    });
    fs.writeFileSync(ctx.paths.stateFile, '{"status":"in-progress","answers":{}}');
    const lines: string[] = [];
    const { code } = await runSteps(STEPS, ctx, createPlainUi((l) => lines.push(l)));
    expect(code).toBe(0);
    expect(lines).toEqual([
      '[fleex] No terminal detected, using defaults (no questions asked).',
      '[fleex] claude is installed but not signed in. Run: claude auth login',
      '[fleex] Prerequisites: tmux, claude, gh found',
      '[fleex] You: Camille Durand (@camille)',
      `[fleex] Storage: SQLite at ${ctx.answers.sqlitePath}`,
      '[fleex] Repositories: oliviermadre/fleex (default; suggestions need a terminal)',
      '[fleex] Marketplace: default registered',
      '[fleex] Done. Run: source ~/.zshrc && fleex start',
    ]);
    expect(ctx.store.repositories).toEqual(['oliviermadre/fleex']);
    expect(gh.calls).toEqual([]);
    expect(fs.existsSync(ctx.paths.stateFile)).toBe(false);
  });
});
