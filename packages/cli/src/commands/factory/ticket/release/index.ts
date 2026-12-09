import type { CommandDef } from '../../../../core/types.ts';
import { apiPost } from '../../../../core/api.ts';
import { actOn, enc, fx } from '../../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'release',
  access: 'write',
  description: 'Let a ticket (or an item) that waits in a zone leave it — the next arm that wants it takes it out, or only the arm --arm names',
  setup(cmd) {
    cmd.argument('<ticket>', 'Ticket number (42, #42) or id; or an item id');
    cmd.option('--arm <arm>', 'The arm that takes it out, whatever its conditions: its letter as the floor shows it (A, B…), its name, or its id');
  },
  action: async (ref: string, opts: { arm?: string } = {}) => {
    await actOn(ref, (t) => apiPost(fx(`/tickets/${enc(t.id)}/release`), opts.arm ? { arm: opts.arm } : {}), opts.arm ? `Released by arm ${opts.arm}` : 'Released');
  },
};

export default def;
