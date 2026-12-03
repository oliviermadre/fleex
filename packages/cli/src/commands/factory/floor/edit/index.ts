import type { CommandDef } from '../../../../core/types.ts';
import { die, ok, present } from '../../../../core/colors.ts';
import { apiPatch } from '../../../../core/api.ts';
import { enc, fx, parseInteger, resolveFloor, type FactoryFloor } from '../../_shared.ts';

interface EditOptions { name?: string; color?: string; position?: string; up?: boolean; down?: boolean }

const def: CommandDef = {
  workspaceAware: true,
  name: 'edit',
  access: 'write',
  description: 'Rename a floor, repaint it, or move it among the others — its machines and its tickets stay on it',
  setup(cmd) {
    cmd.argument('<floor>', 'The floor: its number from the ground, its name, its id or the start of it');
    cmd.option('--name <text>', 'Its new name (40 characters at most)');
    cmd.option('--color <#rrggbb>', 'Its new colour');
    cmd.option('--position <n>', 'Where it goes among the floors: 1 is the ground floor');
    cmd.option('--up', 'One floor higher');
    cmd.option('--down', 'One floor lower');
  },
  action: async (ref: string, opts: EditOptions) => {
    if ([opts.position !== undefined, !!opts.up, !!opts.down].filter(Boolean).length > 1) die('Give one of --position, --up and --down.');
    const floor = await resolveFloor(ref);
    const position = opts.position !== undefined ? parseInteger(opts.position, '--position') : opts.up ? floor.position + 1 : opts.down ? floor.position - 1 : undefined;
    const patch = { ...(opts.name !== undefined ? { name: opts.name } : {}), ...(opts.color !== undefined ? { color: opts.color } : {}), ...(position !== undefined ? { position } : {}) };
    if (Object.keys(patch).length === 0) die('Nothing to change: give --name, --color, --position, --up or --down.');
    const { floor: after, floors } = await apiPatch<{ floor: FactoryFloor; floors: FactoryFloor[] }>(fx(`/floors/${enc(floor.id)}`), patch);
    present(after, () => ok(`Floor ${after.position} of ${floors.length}: "${after.name}" (${after.id}, ${after.color})`));
  },
};

export default def;
