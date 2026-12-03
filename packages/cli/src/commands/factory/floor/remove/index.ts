import readline from 'node:readline/promises';
import type { CommandDef } from '../../../../core/types.ts';
import { c, info, ok, present } from '../../../../core/colors.ts';
import { apiCall } from '../../../../core/api.ts';
import { enc, fx, resolveFloor } from '../../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'remove',
  access: 'destructive',
  aliases: ['rm'],
  description: 'Remove a floor and its machines (prompts unless -f is given) — its tickets and items go to the home floor\'s Inbound; refused for the home floor and while a run is in flight on it',
  setup(cmd) {
    cmd.argument('<floor>', 'The floor: its number from the ground, its name, its id or the start of it');
    cmd.option('-f, --force', 'Skip confirmation');
  },
  action: async (ref: string, opts: { force?: boolean }) => {
    const floor = await resolveFloor(ref);
    const on = floor.tickets + floor.items;
    if (!opts.force) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const ans = await rl.question(`${c.yellow('[fleex]')} Remove the floor "${floor.name}" (${floor.machines} machine(s)${on ? `, ${on} on it: they go to the home floor's Inbound` : ''})? [y/N] `);
      rl.close();
      if (!/^[yY]/.test(ans.trim())) { info('Cancelled.'); return; }
    }
    const { moved } = await apiCall<{ removed: string; moved: number }>('DELETE', fx(`/floors/${enc(floor.id)}`));
    present({ ok: true, removed: floor.id, name: floor.name, movedToHome: moved }, () =>
      ok(`Removed the floor "${floor.name}"${moved ? ` — ${moved} ticket(s) or item(s) moved to the home floor's Inbound` : ''}`));
  },
};

export default def;
