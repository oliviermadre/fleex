import type { CommandDef } from '../../../../core/types.ts';
import { die, ok, present } from '../../../../core/colors.ts';
import { apiGet, apiPost } from '../../../../core/api.ts';
import { fx } from '../../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'mode',
  access: 'write',
  description: 'Show or set the chief mode, factory-wide — on: the chiefs act where they cover; off: the floor behaves exactly as before chiefs',
  setup(cmd) { cmd.argument('[state]', 'on or off (none: show it)'); },
  action: async (state?: string) => {
    if (state && !['on', 'off'].includes(state)) die('The chief mode is `on` or `off`.');
    const res = state ? await apiPost<{ on: boolean }>(fx('/chief/mode'), { on: state === 'on' }) : { on: (await apiGet<{ on: boolean }>(fx('/chief'))).on };
    present(res, () => ok(res.on ? 'Chief mode ON: the chiefs act where they cover.' : 'Chief mode OFF: no chief does anything; the floor runs as before chiefs.'));
  },
};
export default def;
