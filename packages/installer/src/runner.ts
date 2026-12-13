/** Runs the registered steps in order and owns what happens around them. */
import type { InstallContext } from './context.ts';
import { StepFailed, type InstallerStep } from './step.ts';
import { CancelledError, type Ui } from './ui/ui.ts';
import { buildInterruptedMessage, stepsHeader } from './lib/messages.ts';
import { writeState } from './state.ts';

export const EXIT_INTERRUPTED = 130;

export interface RunOutcome {
  code: number;
}

export function printInterrupted(ui: Ui, completed: string[], current: string | null): void {
  ui.stopSpinner();
  ui.cancelled(buildInterruptedMessage({ completed, current }));
}

async function welcome(ui: Ui, titles: string[]): Promise<void> {
  ui.section('Welcome to fleex', [
    `This sets up fleex on your machine in ${titles.length} short steps.`,
    'Nothing is written until you confirm each step.',
    '',
    ...titles.map((t, i) => `${i + 1}. ${t}`),
  ]);
  await ui.select({ message: 'Ready?', options: [{ value: 'start', label: 'Start →' }] });
}

/**
 * Header, run, summary and saved progress for each step whose `shouldRun`
 * holds. Ctrl-C (a CancelledError from any prompt) prints what was saved and
 * ends with 130.
 */
export async function runSteps(steps: readonly InstallerStep[], ctx: InstallContext, ui: Ui): Promise<RunOutcome> {
  const active = steps.filter((s) => s.shouldRun(ctx));
  const titles = active.map((s) => s.title);
  const guided = ctx.interactive && ctx.mode === 'fresh';
  const completed: string[] = [];
  let current: string | null = null;

  const onSigint = (): void => {
    printInterrupted(ui, completed, current);
    process.exit(EXIT_INTERRUPTED);
  };
  process.on('SIGINT', onSigint);

  try {
    if (guided) {
      ui.intro('fleex installer');
      await welcome(ui, titles);
    } else if (!ctx.interactive && ctx.mode === 'fresh') {
      ui.line('No terminal detected, using defaults (no questions asked).');
    }

    for (const [i, step] of active.entries()) {
      current = step.title;
      if (guided) ui.header(stepsHeader(titles, i));
      await step.run(ctx, ui);
      const summary = step.summary(ctx);
      if (summary) ui.stepDone(step.title, summary);
      completed.push(step.title);
      if (ctx.mode === 'fresh') {
        ctx.state.answers = { ...ctx.answers };
        ctx.state.completedSteps = [...completed];
        saveProgress(ctx);
      }
    }
    return { code: 0 };
  } catch (error) {
    if (error instanceof CancelledError) {
      printInterrupted(ui, completed, current);
      return { code: EXIT_INTERRUPTED };
    }
    if (error instanceof StepFailed) {
      ui.stopSpinner();
      ui.line(error.message, 'error');
      if (error.detail) ui.line(error.detail);
      return { code: 1 };
    }
    throw error;
  } finally {
    process.off('SIGINT', onSigint);
  }
}

function saveProgress(ctx: InstallContext): void {
  // The Done step deletes the file; never resurrect it afterwards.
  if (ctx.results.installFinished) return;
  writeState(ctx.paths.stateFile, ctx.state);
}
