import type { CommandDef } from '../../../../core/types.ts';
import { c, present } from '../../../../core/colors.ts';
import { apiGet } from '../../../../core/api.ts';
import { trunc } from '../../../../core/agentic.ts';
import { fx } from '../../_shared.ts';

interface Handover { since: string; on: boolean; out: { displayId: number | null; title: string; floor: string }[]; decided: { caseId: string; chief: string; kind: string; status: string; ticket: string; what: string; contestable: boolean }[]; prepared: number; waiting: { displayId: number | null; title: string; label: string; where: string; floor: string }[]; spend: { stationsUsd: number; chiefUsd: number }; proposal: { title: string; why: string; chief: string } | null }

const def: CommandDef = {
  workspaceAware: true,
  name: 'handover',
  access: 'read',
  description: 'The handover — what went out, what the chiefs decided for you (contestable), what waits for you, what it cost, one proposal',
  setup(cmd) { cmd.option('--hours <n>', 'How far back (12 by default)'); cmd.option('--since <iso>', 'Since this moment instead'); },
  action: async (opts: { hours?: string; since?: string }) => {
    const q = new URLSearchParams({ ...(opts.hours ? { hours: opts.hours } : {}), ...(opts.since ? { since: opts.since } : {}) });
    const h = await apiGet<Handover>(fx(`/chief/handover?${q}`));
    present(h, () => {
      const w = (s: string) => process.stdout.write(s + '\n');
      w(c.bold(`Since ${new Date(h.since).toLocaleString()}`) + (h.on ? '' : c.dim('  (chief mode off)')));
      w(`\n${c.bold('Out')} (${h.out.length})`); for (const o of h.out) w(`  #${o.displayId ?? '?'} ${trunc(o.title, 60)} ${c.dim(o.floor)}`);
      w(`\n${c.bold('Decided for you')} (${h.decided.length}) ${c.dim('— contest with `fleex factory chief contest <case>`')}`); for (const d of h.decided) w(`  ${d.caseId.slice(0, 8)} ${d.chief}: ${trunc(d.what.replace(/\s+/g, ' '), 70)} ${c.dim(d.ticket)}${d.status === 'contested' ? c.red(' contested') : ''}`);
      if (h.prepared) w(`  ${c.dim(`and ${h.prepared} prepared, waiting for you to send or decide`)}`);
      w(`\n${c.bold('Waiting for you')} (${h.waiting.length})`); for (const n of h.waiting) w(`  #${n.displayId ?? '?'} ${trunc(n.title, 50)} ${c.yellow(n.label)} ${c.dim(`${n.where} · ${n.floor}`)}`);
      w(`\n${c.bold('Spent')}  stations $${h.spend.stationsUsd.toFixed(2)} · chiefs $${h.spend.chiefUsd.toFixed(2)}`);
      if (h.proposal) w(`\n${c.bold('One proposal')}  ${h.proposal.chief}: ${h.proposal.title} — ${h.proposal.why}`);
    });
  },
};
export default def;
