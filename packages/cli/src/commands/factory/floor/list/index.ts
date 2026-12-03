import type { CommandDef } from '../../../../core/types.ts';
import { c, info, present } from '../../../../core/colors.ts';
import { renderTable, trunc } from '../../../../core/agentic.ts';
import { fetchFloors } from '../../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'list',
  access: 'read',
  aliases: ['ls'],
  description: 'List the floors of the factory from the ground up — number, name, colour, and what stands on each: machines, tickets, items, runs in flight, what waits for someone',
  action: async () => {
    const floors = await fetchFloors();
    present(floors, () => {
      renderTable(['#', 'NAME', 'ID', 'COLOUR', 'MACHINES', 'TICKETS', 'ITEMS', 'RUNNING', 'WAITING'], floors.map((f) => [
        String(f.position), `${trunc(f.name, 28)}${f.home ? c.dim(' (home)') : ''}`, f.id, f.color,
        String(f.machines), String(f.tickets), String(f.items), String(f.running), f.needs ? c.yellow(String(f.needs)) : '-',
      ]));
      info(`${floors.length} floor(s)${floors.length === 1 ? c.dim(' — `fleex factory floor create <name>` adds one on top') : ''}`);
    });
  },
};

export default def;
