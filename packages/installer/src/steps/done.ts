/** Done: the closing screen of a fresh install (`done-fresh`, RG-DONE). */
import { styleText } from 'node:util';
import type { InstallerStep } from '../step.ts';
import { deleteState } from '../state.ts';
import { rcFileFor } from '../lib/paths.ts';
import { DEFAULT_BOARD, PERSONAS } from '../store.ts';

export const doneStep: InstallerStep = {
  id: 'done',
  title: 'Done',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    deleteState(ctx.paths.stateFile);
    ctx.results.installFinished = true;
    const rc = rcFileFor(ctx.shell);
    if (!ctx.interactive) {
      ui.line(`Done. Run: source ${rc} && fleex start`);
      return;
    }
    ui.success('fleex installed successfully!');
    ui.line(`${'Default personas'.padEnd(18)}${PERSONAS.map((p) => p.displayName).join(' · ')}`);
    ui.line(`${'Board'.padEnd(18)}${DEFAULT_BOARD.name}`);
    ui.line('');
    ui.line(styleText('bold', 'Next: reload your shell, then start fleex'));
    ui.line(`  ${styleText('cyan', `source ${rc}`)}`);
    ui.line(`  ${styleText('cyan', 'fleex start')}`);
    ui.outro('Happy shipping.');
  },
  summary: () => '',
};
