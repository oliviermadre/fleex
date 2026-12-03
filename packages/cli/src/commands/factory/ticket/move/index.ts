import type { CommandDef } from '../../../../core/types.ts';
import { die } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { actOn, enc, floorFlag, floorOf, fx, resolveTarget } from '../../_shared.ts';

interface MoveOptions { to?: string; x?: string; y?: string; floor?: string }

const def: CommandDef = {
  workspaceAware: true,
  name: 'move',
  access: 'write',
  description: 'Put a ticket (or an item) of the floor on another machine, lay it on a tile, or send it to another floor (--floor: it lands in that floor\'s Inbound) — a run in progress keeps going but its result is ignored',
  setup(cmd) {
    cmd.argument('<ticket>', 'Ticket number (42, #42) or id; or an item id');
    cmd.option('--to <machine>', 'The machine to put it on (name, id or id prefix): a station, a zone, a belt, an exit…');
    cmd.option('--x <n>', 'Or the tile to lay it on (with --y)');
    cmd.option('--y <n>', 'Tile row, with --x');
    floorFlag(cmd, 'Send it to this floor: alone it lands in its Inbound; --to and --x/--y are then read on it');
  },
  action: async (ref: string, opts: MoveOptions) => {
    const floorId = await floorOf(opts);
    const target = await resolveTarget(opts, floorId);
    if (!target && !floorId) die('Say where: --to <machine>, --x and --y, or --floor <floor>. `fleex factory machine list` lists the machines.');
    await actOn(ref, async (t) => {
      // A machine of another floor, or a floor named: it changes floor first (it lands in Inbound there), then is put where asked.
      const there = floorId ?? (target && 'floorId' in target ? target.floorId : undefined);
      if (there && t.floorId && there !== t.floorId) await apiPost(fx(`/tickets/${enc(t.id)}/send`), { floorId: there });
      else if (!target) die(`It is already on this floor (${t.floor ?? there}).`);
      if (target) await apiPost(fx(`/tickets/${enc(t.id)}/move`), target);
    }, floorId && !target ? 'Sent to another floor' : 'Moved');
  },
};

export default def;
