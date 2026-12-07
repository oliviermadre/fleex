import type { CommandDef } from '../../../../core/types.ts';
import { c, ok, present } from '../../../../core/colors.ts';
import { apiGet, apiPost } from '../../../../core/api.ts';
import { enc, fx } from '../../_shared.ts';
import { pickCase, what, type ChiefCase } from '../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'proposals',
  access: 'write',
  description: 'What the chiefs propose (Kaizen, a rung up the ladder, a workbench) — list them, accept or dismiss one, or ask for a fresh look',
  setup(cmd) {
    cmd.argument('[action]', 'accept, dismiss or scan (none: list the open ones)');
    cmd.argument('[case]', 'The proposal\'s case id (or its start)');
  },
  action: async (action?: string, ref?: string) => {
    if (action === 'scan') { const r = await apiPost<{ proposals: ChiefCase[] }>(fx('/chief/kaizen'), {}); present(r, () => ok(`${r.proposals.length} new proposal(s).`)); return; }
    if (action === 'accept' || action === 'dismiss') {
      const k = await pickCase(ref ?? '');
      const r = await apiPost<{ case: ChiefCase }>(fx(`/chief/proposals/${enc(k.id)}/${action}`), {});
      present(r, () => ok(action === 'accept' ? `Accepted: ${what(r.case)}` : 'Dismissed.'));
      return;
    }
    const { cases } = await apiGet<{ cases: ChiefCase[] }>(fx('/chief/cases?kind=proposal'));
    const open = cases.filter((x) => x.status === 'open');
    present(open, () => { if (!open.length) process.stdout.write(`  ${c.dim('Nothing proposed.')}\n`); for (const x of open) process.stdout.write(`  ${x.id.slice(0, 8)} ${c.bold(x.chiefName)} ${what(x)}\n`); });
  },
};
export default def;
