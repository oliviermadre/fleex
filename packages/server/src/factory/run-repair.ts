/**
 * Runs whose machine is on no floor any more, and where they belong.
 *
 * A run names its machine by id. A station that was removed and built again (cut and pasted before a cut kept ids, or
 * redone by hand) has a new id: its earlier runs name a machine that no longer exists, and the floor shows the station
 * as if it had never run. This reads every machine the runs remember, finds for each orphan the machine that took its
 * place, and says what would move. Pure: the same rows and floors always give the same plan.
 *
 * A machine takes an orphan's place when it is the only one of that name and of that kind in the factory, and never
 * ran while the orphan still did (two machines running at the same time are two machines). Anything else is left
 * alone and said, with the machines it could be: `map` then names the one, by id.
 */
import type { RunMachineRow } from './types.js';

/** A machine standing on a floor now. */
export interface RepairMachine { id: string; floorId: string; floor: string; name: string; kind: string; exec?: string }

export interface RunRepairMove {
  from: RunMachineRow & { floor: string };
  to: RepairMachine;
  /** `name`: found by its name; `map`: named by whoever asked; `floor`: the same machine, its runs still told on the floor it left. */
  why: 'name' | 'map' | 'floor';
}
export interface RunRepairLeft { from: RunMachineRow & { floor: string }; reason: string; candidates: RepairMachine[] }
export interface RunRepairPlan { moves: RunRepairMove[]; left: RunRepairLeft[] }

const norm = (s: string): string => s.trim().toLowerCase();
const kindOf = (executor: string): string => (executor === 'exit' ? 'exit' : executor === 'scheduler' ? 'scheduler' : 'station');

export function planRunRepair(rows: RunMachineRow[], machines: RepairMachine[], floors: ReadonlyMap<string, string>, map: Readonly<Record<string, string>> = {}): RunRepairPlan {
  const byId = new Map(machines.map((m) => [m.id, m]));
  /* when each machine on a floor first ran, under its own id */
  const firstRun = new Map<string, string>();
  for (const r of rows) if (byId.has(r.machineId)) { const at = firstRun.get(r.machineId); if (!at || r.firstAt < at) firstRun.set(r.machineId, r.firstAt); }

  const plan: RunRepairPlan = { moves: [], left: [] };
  for (const r of [...rows].sort((a, b) => b.lastAt.localeCompare(a.lastAt))) {
    const from = { ...r, floor: floors.get(r.floorId) ?? r.floorId };
    const same = byId.get(r.machineId);
    if (same) { if (same.floorId !== r.floorId) plan.moves.push({ from, to: same, why: 'floor' }); continue; }

    const named = map[r.machineId];
    if (named !== undefined) {
      const to = byId.get(named);
      if (to) plan.moves.push({ from, to, why: 'map' });
      else plan.left.push({ from, reason: `no machine ${named} on any floor`, candidates: [] });
      continue;
    }
    const kind = kindOf(r.executor), name = norm(r.machineName);
    if (!name) { plan.left.push({ from, reason: kind === 'scheduler' ? "a Scheduler's runs do not keep its name" : 'its runs carry no name', candidates: machines.filter((m) => m.kind === kind && kind === 'scheduler') }); continue; }
    let found = machines.filter((m) => m.kind === kind && norm(m.name) === name);
    if (found.length > 1) { const exact = found.filter((m) => m.exec === r.executor); if (exact.length === 1) found = exact; }
    if (!found.length) { plan.left.push({ from, reason: 'no machine of this name on any floor', candidates: [] }); continue; }
    if (found.length > 1) { plan.left.push({ from, reason: `${found.length} machines of this name`, candidates: found }); continue; }
    const to = found[0]!, began = firstRun.get(to.id);
    if (began && began < r.lastAt) { plan.left.push({ from, reason: 'the machine of this name already ran while this one still did', candidates: found }); continue; }
    plan.moves.push({ from, to, why: 'name' });
  }
  return plan;
}
