import type { CommandDef } from '../../../../core/types.ts';
import { c, ok, present } from '../../../../core/colors.ts';
import { apiPost } from '../../../../core/api.ts';
import { enc, fx } from '../../_shared.ts';
import { pickChief } from '../_shared.ts';

interface Res { ticket: { id: string; displayId: number }; receipt: { where: { name: string } | null; ahead: { name: string }[]; etaMs: number | null; gatesAhead: { name: string; who: string; chief: string | null }[] } }

const def: CommandDef = {
  workspaceAware: true,
  name: 'deposit',
  access: 'write',
  description: 'Hand something to a chief — a ticket is born on its desk (or the Inbound), and you get its receipt',
  setup(cmd) {
    cmd.argument('<chief>', 'The chief, by name or id');
    cmd.argument('<title>', 'What it is');
    cmd.option('--description <text>', 'More about it');
    cmd.option('--board <id>', 'The board (the first one otherwise)');
    cmd.option('--type <type>'); cmd.option('--priority <priority>');
  },
  action: async (chiefRef: string, title: string, opts: { description?: string; board?: string; type?: string; priority?: string }) => {
    const chief = await pickChief(chiefRef);
    const r = await apiPost<Res>(fx(`/chief/${enc(chief.id)}/deposit`), { title, description: opts.description ?? '', ...(opts.board ? { boardId: opts.board } : {}), ...(opts.type ? { type: opts.type } : {}), ...(opts.priority ? { priority: opts.priority } : {}) });
    present(r, () => {
      ok(`#${r.ticket.displayId} taken by ${chief.name}.`);
      process.stdout.write(`  ${c.dim('lands on ')} ${r.receipt.where?.name ?? 'the floor'}\n  ${c.dim('way ahead')} ${r.receipt.ahead.map((s) => s.name).join(' → ') || '—'}\n  ${c.dim('expected ')} ${r.receipt.etaMs != null ? `${Math.round(r.receipt.etaMs / 60000)} min of station work` : 'no history yet'}\n`);
      for (const g of r.receipt.gatesAhead) process.stdout.write(`  ${c.dim('gate     ')} ${g.name}: ${g.who === 'chief' ? `${g.chief} decides` : g.who === 'rule' ? 'by rule' : 'you decide'}\n`);
    });
  },
};
export default def;
