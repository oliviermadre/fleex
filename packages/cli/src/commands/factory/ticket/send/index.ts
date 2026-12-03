import type { CommandDef } from '../../../../core/types.ts';
import { ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { resolveTicketId } from '../../../ticket/_shared.ts';
import { enc, fetchToken, floorFlag, floorOf, fx, onFloor, printToken, refOf, resolveTarget } from '../../_shared.ts';

interface SendOptions { to?: string; x?: string; y?: string; board?: string; floor?: string }

const def: CommandDef = {
  workspaceAware: true,
  name: 'send',
  access: 'write',
  aliases: ['transfer'],
  description: 'Hand a ticket over to the Factory — it lands in the Inbound zone (the home floor\'s, or that of --floor), or on the machine or tile you name; from then on the floor routes it',
  setup(cmd) {
    cmd.argument('<ticket>', 'Ticket number (42, #42) or UUID — any ticket of Fleex that is not on the floor yet');
    cmd.option('--to <machine>', 'Put it on this machine (name, id or id prefix) instead of Inbound');
    cmd.option('--x <n>', 'Or lay it on the floor at this tile (with --y)');
    cmd.option('--y <n>', 'Tile row, with --x');
    floorFlag(cmd, 'Hand it over onto this floor instead of the home floor; --to and --x/--y are then read on it');
    cmd.option('--board <board>', 'Disambiguate the ticket number by board (name, UUID, or 8-char id prefix)');
  },
  action: async (ref: string, opts: SendOptions) => {
    const ticketId = await resolveTicketId(ref, opts.board);
    const floorId = await floorOf(opts);
    const target = await resolveTarget(opts, floorId);
    // A machine says its floor by itself; a tile or Inbound is of the floor named, the home floor when none is.
    await apiPost(fx(onFloor(`/tickets/${enc(ticketId)}/transfer`, floorId ?? (target && 'floorId' in target ? target.floorId : undefined))), target ?? {});
    const after = await fetchToken(ticketId);
    present(after, () => { ok(`Handed over to the Factory: ${refOf(after)}`); printToken(after); });
  },
};

export default def;
