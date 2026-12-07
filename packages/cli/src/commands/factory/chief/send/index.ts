import type { CommandDef } from '../../../../core/types.ts';
import { ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { enc, fx } from '../../_shared.ts';
import { pickCase } from '../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'send',
  access: 'write',
  description: 'Send a chief\'s draft answer in your name — the station runs again on it, as after any answer of yours',
  setup(cmd) { cmd.argument('<case>', 'The case id (or its start), from `fleex factory chief cases --kind andon`'); cmd.option('--text <text>', 'Your own version instead of the draft'); },
  action: async (ref: string, opts: { text?: string }) => {
    const k = await pickCase(ref);
    const res = await apiPost<{ case: { status: string } }>(fx(`/chief/cases/${enc(k.id)}/send`), opts.text ? { text: opts.text } : {});
    present(res, () => ok(`Sent (${res.case.status}).`));
  },
};
export default def;
