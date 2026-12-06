import type { CommandDef } from '../../../../core/types.ts';
import { ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { enc, fetchTokens, fx, pickToken } from '../../_shared.ts';
import { pickChief } from '../_shared.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'convene',
  access: 'write',
  description: 'Convene a workbench on a ticket — each persona speaks in its thread in turn, then the chief writes the synthesis and splits the work',
  setup(cmd) { cmd.argument('<chief>', 'The chief, by name or id'); cmd.argument('<ticket>', 'Ticket number or id'); cmd.argument('<personas...>', 'The personas at the workbench'); },
  action: async (chiefRef: string, ref: string, personas: string[]) => {
    const chief = await pickChief(chiefRef), t = pickToken(await fetchTokens(), ref, 'ticket');
    const r = await apiPost<{ case: { status: string; payload: { created?: { displayId: number }[] } } }>(fx(`/chief/${enc(chief.id)}/convene`), { ticketId: t.id, personas });
    present(r, () => ok(r.case.status === 'thinking'
      ? `Workbench convened by ${chief.name}: ${personas.join(', ')} speak in turn in the thread of ${ref}, then the synthesis. Follow it with \`fleex factory chief cases --kind atelier\`.`
      : `Workbench ${r.case.status}${r.case.payload.created?.length ? `: split into ${r.case.payload.created.map((x) => `#${x.displayId}`).join(', ')}` : ''}.`));
  },
};
export default def;
