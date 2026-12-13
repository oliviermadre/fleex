/** Marketplace: register the default marketplace; a failure never stops the install. */
import fs from 'node:fs';
import path from 'node:path';
import { MARKETPLACE_NAME, MARKETPLACE_URL } from '../context.ts';
import type { InstallerStep } from '../step.ts';
import { appendLog } from './storage.ts';

export const MARKETPLACE_ADD_COMMAND = `fleex marketplace add ${MARKETPLACE_URL} --name ${MARKETPLACE_NAME}`;

/** Already in ~/.fleex/marketplaces.json (e.g. a re-run after Ctrl-C)? */
export function marketplaceRegistered(file: string): boolean {
  try {
    return fs.readFileSync(file, 'utf8').includes(`"${MARKETPLACE_NAME}"`);
  } catch {
    return false;
  }
}

export const marketplaceStep: InstallerStep = {
  id: 'marketplace',
  title: 'Marketplace',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    if (marketplaceRegistered(ctx.paths.marketplacesFile)) {
      ctx.results.marketplaceRegistered = true;
      return;
    }
    const spinner = ui.spinner('Registering the default fleex marketplace…');
    const r = ctx.system.run(path.join(ctx.paths.binDir, 'fleex'), ['marketplace', 'add', MARKETPLACE_URL, '--name', MARKETPLACE_NAME]);
    appendLog(ctx, 'marketplace add', r.stdout + r.stderr);
    ctx.results.marketplaceRegistered = r.code === 0;
    if (ctx.results.marketplaceRegistered) {
      spinner.stop('Default marketplace registered');
    } else {
      spinner.stop("Couldn't register the default marketplace", 'warn');
      ui.line(`Add it once your shell is reloaded: ${MARKETPLACE_ADD_COMMAND}`, 'warn');
    }
  },
  summary: (ctx) =>
    ctx.results.marketplaceRegistered
      ? ctx.interactive
        ? `${MARKETPLACE_NAME} registered · import with fleex import --marketplace ${MARKETPLACE_NAME}`
        : `${MARKETPLACE_NAME} registered`
      : 'not registered yet (command above)',
};
