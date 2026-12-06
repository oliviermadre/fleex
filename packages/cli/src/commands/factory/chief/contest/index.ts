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
    present(res, () => ok(`Contested.${res.case.payload['demoted'] ? ` The gate went down to ${(res.case.payload['demoted'] as { to: string }).to}.` : ''}`));
  },
};
export default def;
