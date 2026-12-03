import type { CommandDef } from '../../../core/types.ts';
import { c, info, present } from '../../../core/colors.ts';
import { apiGet } from '../../../core/api.ts';
import { renderTable, trunc } from '../../../core/agentic.ts';
import { ago, floorFlag, fx, onFloor, parseInteger, perFloor } from '../_shared.ts';

interface MachineStats {
  machineId: string; name: string; executor: string; onFloor: boolean; runs: number; completed: number; failed: number; questions: number;
  avgRunMs: number | null; avgHumanMs: number | null; humanWaits: number; humanMs: number; costUsd: number; outcomes: Record<string, number>;
}
interface Stats {
  since: string; until: string; days: number; machines: MachineStats[];
  totals: { runs: number; failed: number; questions: number; costUsd: number; shipped: number; avgLeadMs: number | null; humanMs: number };
  exits: Record<string, number>;
}

const dur = (ms: number | null): string => (ms == null ? '-' : ago(ms));

/** The stats of several floors as one: each machine says its floor, the totals are added up (the lead time, over what shipped). */
export function mergeStats(parts: readonly { floor: { name: string } | null; value: Stats }[]): Stats {
  if (parts.length === 1) return parts[0]!.value;
  const all = parts.map((p) => p.value), sum = (pick: (s: Stats) => number) => all.reduce((n, s) => n + pick(s), 0);
  const shipped = sum((s) => s.totals.shipped), led = all.filter((s) => s.totals.avgLeadMs != null);
  const ledShipped = led.reduce((n, s) => n + s.totals.shipped, 0);
  const exits: Record<string, number> = {};
  for (const s of all) for (const [k, n] of Object.entries(s.exits)) exits[k] = (exits[k] ?? 0) + n;
  return {
    ...all[0]!,
    machines: parts.flatMap((p) => p.value.machines.map((m) => (p.floor ? { ...m, name: `${p.floor.name} › ${m.name}` } : m))),
    totals: {
      runs: sum((s) => s.totals.runs), failed: sum((s) => s.totals.failed), questions: sum((s) => s.totals.questions), costUsd: sum((s) => s.totals.costUsd),
      shipped, humanMs: sum((s) => s.totals.humanMs),
      avgLeadMs: ledShipped ? Math.round(led.reduce((n, s) => n + s.totals.avgLeadMs! * s.totals.shipped, 0) / ledShipped) : null,
    },
    exits,
  };
}

const def: CommandDef = {
  workspaceAware: true,
  name: 'stats',
  access: 'read',
  description: 'What the factory did over the last days (every floor, or one with --floor), machine by machine — runs, failures, questions, run time, time waiting for a human, cost',
  setup(cmd) {
    cmd.option('--days <n>', 'How many days back (1 to 90, default 7)');
    floorFlag(cmd, 'Only this floor');
  },
  action: async (opts: { days?: string; floor?: string }) => {
    const days = opts.days !== undefined ? parseInteger(opts.days, '--days') : 7;
    const s = mergeStats(await perFloor(opts, (floorId) => apiGet<Stats>(fx(onFloor(`/stats?days=${days}`, floorId)))));
    present(s, () => {
      const t = s.totals;
      process.stdout.write(`${c.bold(`Last ${s.days} day(s)`)}  ${t.runs} run(s), ${t.failed} failed, ${t.questions} question(s) · ${t.shipped} shipped`
        + `${t.avgLeadMs != null ? ` (lead time ${ago(t.avgLeadMs)})` : ''} · $${t.costUsd.toFixed(2)} · ${ago(t.humanMs)} waiting for a human\n`);
      const rows = s.machines.filter((m) => m.executor !== 'exit');
      if (rows.length === 0) { info('No station ran in that period.'); return; }
      renderTable(['MACHINE', 'RUNS', 'FAILED', 'ASKED', 'AVG RUN', 'HUMAN WAIT', 'COST', 'OUTCOMES'], rows.map((m) => [
        `${trunc(m.name, 34)}${m.onFloor ? '' : c.dim(' (removed)')}`, String(m.runs), m.failed ? c.red(String(m.failed)) : '0', String(m.questions),
        dur(m.avgRunMs), m.humanWaits ? `${dur(m.avgHumanMs)} ×${m.humanWaits}` : '-', `$${m.costUsd.toFixed(2)}`,
        Object.entries(m.outcomes).map(([o, n]) => `${o} ${n}`).join(', ') || '-',
      ]));
    });
  },
};

export default def;
