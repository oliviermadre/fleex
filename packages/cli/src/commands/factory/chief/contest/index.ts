import type { CommandDef } from '../../../../core/types.ts';
import { ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { enc, fx } from '../../_shared.ts';
import { pickCase } from '../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'contest',
  access: 'write',
  description: 'Contest what a chief did — an answer: the ticket is set aside for you; a gate decision: the gate goes down a rung and the ticket back to it',
  setup(cmd) { cmd.argument('<case>', 'The case id (or its start)'); cmd.option('--reason <text>', 'Why: kept in the registry, written in the thread'); },
  action: async (ref: string, opts: { reason?: string }) => {
    const k = await pickCase(ref);
    const res = await apiPost<{ case: { status: string; payload: Record<string, unknown> } }>(fx(`/chief/cases/${enc(k.id)}/contest`), { reason: opts.reason ?? '' });
    const p = res.case.payload;
    present(res, () => ok(`Contested.${p['demoted'] ? ` The gate went down to ${(p['demoted'] as { to: string }).to}.` : ''}${p['returned'] === true ? (p['demoted'] ? ' The ticket is back at the gate for you to decide.' : ' The ticket is back at the station that asked, set aside for you.') : p['returned'] === false ? ` The ticket could not be brought back${p['returnError'] ? `: ${String(p['returnError'])}` : ''}.` : ''}`));
  },
};
export default def;
