import type { CommandDef } from '../../../../core/types.ts';
import { c, present } from '../../../../core/colors.ts';
import { apiGet } from '../../../../core/api.ts';
import { enc, fx } from '../../_shared.ts';
import { resolveTicketId } from '../../../ticket/_shared.ts';

interface Receipt { info: { displayId: number; title: string } | null; where: { name: string; phase: string } | null; done: { name: string; status: string; outcome: string | null; ms: number | null }[]; ahead: { name: string; avgMs: number | null; who: string | null; chief: string | null; exec: string | null }[]; etaMs: number | null; costUsd: number; chiefUsd?: number; byChief?: { chief: string; what: string; status: string }[]; chief: string | null }
const min = (ms: number | null) => (ms == null ? '—' : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`);

const def: CommandDef = {
  workspaceAware: true,
  name: 'receipt',
  access: 'read',
  description: 'A ticket\'s receipt — what was done to it, where it stands, the way ahead with the time each step takes, who decides at each gate, what it cost',
  setup(cmd) { cmd.argument('<ticket>', 'Ticket number (42, #42) or id'); },
  action: async (ref: string) => {
    /* any ticket: one on the floor, or one that already went out (its receipt says what was done to it) */
    const id = await resolveTicketId(ref);
    const r = await apiGet<Receipt>(fx(`/tickets/${enc(id)}/receipt`));
    present(r, () => {
      process.stdout.write(`  ${c.bold(`#${r.info?.displayId ?? '?'} ${r.info?.title ?? ''}`)}  ${c.dim(`$${r.costUsd.toFixed(4)} so far${r.chiefUsd ? ` (chiefs $${r.chiefUsd.toFixed(4)})` : ''}${r.chief ? ` · chief: ${r.chief}` : ''}`)}\n`);
      for (const d of r.done) process.stdout.write(`  ${c.green('✓')} ${d.name.padEnd(20)} ${d.status}${d.outcome ? ` → ${d.outcome}` : ''} ${c.dim(min(d.ms))}\n`);
      for (const d of r.byChief ?? []) process.stdout.write(`  ${c.cyan('◆')} ${`${d.chief}: ${d.what}`.padEnd(20)} ${d.status}\n`);
      if (r.where) process.stdout.write(`  ${c.yellow('●')} ${r.where.name.padEnd(20)} ${r.where.phase}\n`);
      else process.stdout.write(`  ${c.dim('●')} ${'off the floor'.padEnd(20)} ${c.dim('out, or never handed over')}\n`);
      for (const a of r.ahead) process.stdout.write(`  ${c.dim('○')} ${a.name.padEnd(20)} ${c.dim(min(a.avgMs))}${a.exec === 'human_gate' ? ` · ${a.who === 'chief' ? `${a.chief} decides` : a.who === 'rule' ? 'by rule' : 'you decide'}` : ''}\n`);
      process.stdout.write(`  ${c.dim('expected')} ${min(r.etaMs)}\n`);
    });
  },
};
export default def;
