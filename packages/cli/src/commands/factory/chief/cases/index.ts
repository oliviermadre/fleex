import type { CommandDef } from '../../../../core/types.ts';
import { c, present } from '../../../../core/colors.ts';
import { apiGet } from '../../../../core/api.ts';
import { trunc } from '../../../../core/agentic.ts';
import { fx, onFloor } from '../../_shared.ts';
import { what, type ChiefCase } from '../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'cases',
  access: 'read',
  description: 'The chiefs\' registry — every answer, draft, pass, gate decision, workbench, proposal and deposit, the latest first',
  setup(cmd) {
    cmd.option('--kind <kind>', 'andon, gate, atelier, proposal or deposit');
    cmd.option('--floor <id>', 'Only this floor');
    cmd.option('--limit <n>', 'How many (200 by default)');
  },
  action: async (opts: { kind?: string; floor?: string; limit?: string }) => {
    const q = new URLSearchParams({ ...(opts.kind ? { kind: opts.kind } : {}), limit: opts.limit ?? '200' });
    const { cases } = await apiGet<{ cases: ChiefCase[] }>(fx(onFloor(`/chief/cases?${q}`, opts.floor)));
    present(cases, () => {
      if (!cases.length) process.stdout.write(`  ${c.dim('No case yet.')}\n`);
      for (const x of cases) process.stdout.write(`  ${x.id.slice(0, 8)} ${x.kind.padEnd(8)} ${x.status.padEnd(10)} ${c.bold(x.chiefName.padEnd(10))} ${trunc(what(x).replace(/\s+/g, ' '), 70)} ${c.dim(x.costUsd ? `$${x.costUsd.toFixed(4)}` : '')}\n`);
    });
  },
};
export default def;
