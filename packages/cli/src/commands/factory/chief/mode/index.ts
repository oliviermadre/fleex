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
    if (state) await apiPost(fx('/chief/mode'), { on: state === 'on' });
    const res = await apiGet<{ on: boolean; features: Record<string, boolean> }>(fx('/chief/features'));
    const on = Object.keys(res.features).filter((k) => res.features[k]);
    present(res, () => {
      ok(res.on ? 'Chief mode ON: the chiefs act where they cover, for the features on.' : 'Chief mode OFF: no chief does anything; the floor runs as before chiefs.');
      console.log(on.length ? `Features on: ${on.join(', ')}.` : 'No feature is on yet: `fleex factory chief features --on andon` (or `fleex factory chief features` to list them).');
    });
  },
};
export default def;
