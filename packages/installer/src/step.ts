import type { InstallContext } from './context.ts';
import type { Ui } from './ui/ui.ts';

export type StepResult = void;

/**
 * One screen group of the installer. Adding a step = writing a module that
 * implements this and listing it in `steps/index.ts`; the runner does the rest
 * (header, summary line, saved progress, Ctrl-C).
 */
export interface InstallerStep {
  id: string;
  /** Label in the steps header and in the `◇ Title · summary` line. */
  title: string;
  shouldRun(ctx: InstallContext): boolean;
  run(ctx: InstallContext, ui: Ui): Promise<StepResult>;
  /** Shown after `◇ Title ·` once done; an empty string prints nothing. */
  summary(ctx: InstallContext): string;
}

/** A step that cannot go on (a required tool refused, the database not created): exit 1 with this message. */
export class StepFailed extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'StepFailed';
  }
}
