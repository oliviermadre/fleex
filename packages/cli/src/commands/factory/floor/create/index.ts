import type { CommandDef } from '../../../../core/types.ts';
import { ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { fx, type FactoryFloor } from '../../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'create',
  access: 'write',
  aliases: ['add', 'new'],
  description: 'Add a floor on top of the others — empty but for its Inbound zone; its machines are built with `machine add --floor`',
  setup(cmd) {
    cmd.argument('[name]', 'Its name (40 characters at most); "Floor <n>" when omitted');
    cmd.option('--color <#rrggbb>', 'Its colour; the next one not taken when omitted');
  },
  action: async (name: string | undefined, opts: { color?: string }) => {
    const { floor } = await apiPost<{ floor: FactoryFloor }>(fx('/floors'), { ...(name !== undefined ? { name } : {}), ...(opts.color !== undefined ? { color: opts.color } : {}) });
    present(floor, () => ok(`Added floor ${floor.position}: "${floor.name}" (${floor.id}, ${floor.color})`));
  },
};

export default def;
