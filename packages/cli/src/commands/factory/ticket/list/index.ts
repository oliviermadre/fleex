import type { CommandDef } from '../../../../core/types.ts';
import { info, present } from '../../../../core/colors.ts';
import { renderTable } from '../../../../core/agentic.ts';
import { fetchTokens, floorFlag, floorOf, resolveMachine, spansFloors, tokenHeaders, tokenRows } from '../../_shared.ts';

interface ListOptions { machine?: string; needs?: boolean; items?: boolean; floor?: string }

const def: CommandDef = {
  workspaceAware: true,
  name: 'list',
  access: 'read',
  aliases: ['ls'],
  description: 'List the tickets on the floor (of every floor of the factory, or of one with --floor) — where each stands, for how long, what it waits for',
  setup(cmd) {
    cmd.option('--machine <machine>', 'Only what stands on this machine (name, id or id prefix)');
    cmd.option('--needs', 'Only those that wait for someone');
    cmd.option('--items', 'Also list the items (conversations from Slack, Gmail, GitHub), which travel with the tickets');
    floorFlag(cmd, 'Only what stands on this floor');
  },
  action: async (opts: ListOptions) => {
    const floorId = await floorOf(opts);
    const machineId = opts.machine !== undefined ? (await resolveMachine(opts.machine, undefined, floorId)).id : null;
    const tokens = (await fetchTokens(floorId)).filter((t) => (opts.items || t.kind === 'ticket') && (!machineId || t.machineId === machineId) && (!opts.needs || t.need));
    present(tokens, () => {
      if (tokens.length === 0) { info(opts.needs ? 'Nothing here waits for anyone.' : 'No ticket on the floor. `fleex factory ticket send <ticket>` hands one over.'); return; }
      const floors = spansFloors(tokens);
      renderTable(tokenHeaders(floors), tokenRows(tokens, floors));
      info(`${tokens.length} on the floor`);
    });
  },
};

export default def;
