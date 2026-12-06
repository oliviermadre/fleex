import type { CommandDef } from '../../../../core/types.ts';
import { c, present } from '../../../../core/colors.ts';
import { apiGet } from '../../../../core/api.ts';
import { fx } from '../../_shared.ts';

interface View { on: boolean; floors: { floor: string; chiefs: { id: string; name: string; duty: string; covers: string[]; spentToday: number; budget: number | null; overBudget: boolean; gap: string | null; open: number; today: Record<string, number> }[] }[] }

const def: CommandDef = {
  workspaceAware: true,
  name: 'list',
  access: 'read',
  description: 'The chiefs of every floor — duty, what each covers, what it did and spent today',
  action: async () => {
    const v = await apiGet<View>(fx('/chief'));
    present(v, () => {
      process.stdout.write(`  Chief mode: ${v.on ? c.green('ON') : c.dim('OFF (the floor runs as before chiefs)')}\n`);
      for (const f of v.floors) for (const ch of f.chiefs) {
        const today = Object.entries(ch.today).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing yet';
        process.stdout.write(`  ${c.bold(ch.name.padEnd(14))} ${ch.duty.padEnd(8)} ${c.dim(f.floor)} · covers ${ch.covers.length} station(s) · $${ch.spentToday.toFixed(4)}${ch.budget ? `/${ch.budget}` : ''}${ch.overBudget ? c.red(' over budget') : ''}${ch.gap ? c.red(` · ${ch.gap}`) : ''}\n    ${c.dim(`today: ${today} · ${ch.id}`)}\n`);
      }
    });
  },
};
export default def;
