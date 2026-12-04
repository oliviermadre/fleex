import type { CommandDef } from '../../../core/types.ts';
import { c, die, info, ok, present } from '../../../core/colors.ts';
import { apiPost } from '../../../core/api.ts';
import { renderTable, trunc } from '../../../core/agentic.ts';
import { fx, since } from '../_shared.ts';

interface RunMachine { floorId: string; floor: string; machineId: string; machineName: string; executor: string; runs: number; firstAt: string; lastAt: string }
interface Target { id: string; floorId: string; floor: string; name: string; kind: string; exec?: string }
export interface ReattachResult {
  moves: { from: RunMachine; to: Target; why: 'name' | 'map' | 'floor' }[];
  left: { from: RunMachine; reason: string; candidates: Target[] }[];
  applied: boolean; moved: number;
}

/** `--map <old>=<machine>`, as many times as needed: the machine an orphan's runs go to, both by id. */
export function parseMap(pairs: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of pairs) {
    const [from, to, ...rest] = p.split('=').map((x) => x.trim());
    if (!from || !to || rest.length) die(`--map takes <old machine id>=<machine id>, got "${p}"`);
    out[from!] = to!;
  }
  return out;
}

<<<<<<< HEAD
/* every run of the factory is read, then each move is written: minutes on a remote database, not the seconds of an ordinary call */
const REATTACH_TIMEOUT_MS = 5 * 60_000;

=======
>>>>>>> origin/main
const WHY = { name: 'same name', map: '--map', floor: 'changed floor' } as const;
const was = (m: RunMachine): string => `${trunc(m.machineName || `(${m.executor})`, 24)} ${c.dim(m.machineId.slice(0, 8))}`;

const def: CommandDef = {
  workspaceAware: true,
  name: 'reattach',
  access: 'write',
  description: 'Give the runs of machines that are gone (removed and built again, cut and pasted) to the machines that took their place — a dry run unless --apply',
  setup(cmd) {
    cmd.option('--apply', 'Write the moves; without it nothing changes and the plan alone is shown');
    cmd.option('--map <old=machine>', 'Send the runs of a machine that is gone (its id) to this machine (its id); repeatable', (v: string, all: string[]) => [...all, v], [] as string[]);
  },
  action: async (opts: { apply?: boolean; map: string[] }) => {
<<<<<<< HEAD
    const res = await apiPost<ReattachResult>(fx('/runs/reattach'), { apply: opts.apply === true, map: parseMap(opts.map) }, REATTACH_TIMEOUT_MS);
=======
    const res = await apiPost<ReattachResult>(fx('/runs/reattach'), { apply: opts.apply === true, map: parseMap(opts.map) });
>>>>>>> origin/main
    present(res, () => {
      if (!res.moves.length && !res.left.length) { info('Every run names a machine that stands on its floor: nothing to reattach.'); return; }
      if (res.moves.length) {
        renderTable(['RUNS', 'OF', 'WAS ON', 'LAST RUN', 'GO TO', 'ON', 'WHY'], res.moves.map((m) => [
          String(m.from.runs), was(m.from), trunc(m.from.floor, 16), `${since(m.from.lastAt)} ago`,
          `${trunc(m.to.name || m.to.kind, 24)} ${c.dim(m.to.id.slice(0, 8))}`, trunc(m.to.floor, 16), WHY[m.why],
        ]));
        const runs = res.moves.reduce((n, m) => n + m.from.runs, 0);
        if (res.applied) ok(`${res.moved} run${res.moved === 1 ? '' : 's'} reattached to ${res.moves.length} machine${res.moves.length === 1 ? '' : 's'}.`);
        else info(`${runs} run${runs === 1 ? '' : 's'} would be reattached. Nothing was written: run it again with --apply.`);
      }
      if (res.left.length) {
        process.stdout.write(`\n${c.yellow('Left alone')} (their machine is on no floor, and none takes its place for sure):\n`);
        for (const l of res.left) {
          process.stdout.write(`  ${String(l.from.runs).padStart(5)} runs  ${l.from.machineName || `(${l.from.executor})`}  ${c.dim(`${l.from.machineId} · was on ${l.from.floor} · last ${since(l.from.lastAt)} ago`)}\n         ${l.reason}\n`);
          for (const t of l.candidates) process.stdout.write(`         ${c.dim('--map')} ${l.from.machineId}=${t.id}  ${c.dim(`${t.name || t.kind} on ${t.floor}`)}\n`);
        }
      }
    });
  },
};

export default def;
