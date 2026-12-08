import type { MachineStats } from './types';

/** The figures the floor's machine table sorts by. */
export type MachineSortKey = 'runs' | 'failed' | 'questions' | 'avgRun' | 'humanWait' | 'cost';
export type SortDir = 'desc' | 'asc';
export interface MachineSort { key: MachineSortKey; dir: SortDir }

/** What the table shows until someone picks a column: the most expensive first. */
export const DEFAULT_MACHINE_SORT: MachineSort = { key: 'cost', dir: 'desc' };

/**
 * A machine's figure in a column, or null where the table writes `–`: no average run time, or no human wait. Those
 * have no place in a ranking, so they go last whichever the direction.
 */
export function sortValue(m: MachineStats, key: MachineSortKey): number | null {
  switch (key) {
    case 'runs': return m.runs;
    case 'failed': return m.failed;
    case 'questions': return m.questions;
    case 'avgRun': return m.avgRunMs ? m.avgRunMs : null;
    case 'humanWait': return m.humanWaits ? m.humanMs : null;
    case 'cost': return m.costUsd;
  }
}

const byName = (a: MachineStats, b: MachineStats): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
  || (a.floor ?? '').localeCompare(b.floor ?? '', undefined, { sensitivity: 'base', numeric: true })
  || a.machineId.localeCompare(b.machineId);

/**
 * The machines in the order of a column. Empty figures last; on a tie, cost falls back on runs (in the same direction),
 * then any tie on the name A→Z whichever the direction, so flipping the order does not shuffle equals. A new array.
 */
export function sortMachines(rows: readonly MachineStats[], { key, dir }: MachineSort): MachineStats[] {
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, key), vb = sortValue(b, key);
    if (va === null || vb === null) return va === vb ? byName(a, b) : va === null ? 1 : -1;
    return sign * (va - vb) || (key === 'cost' ? sign * (a.runs - b.runs) : 0) || byName(a, b);
  });
}

/** Next sort on a click: another column starts with the largest first, the same column flips. */
export const nextSort = (current: MachineSort, key: MachineSortKey): MachineSort =>
  current.key === key ? { key, dir: current.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' };

/** Each row's bar, in % of the row: its figure against the column's largest. 0 for an empty figure, or a column of zeros. */
export function barWidths(rows: readonly MachineStats[], key: MachineSortKey): number[] {
  const values = rows.map((m) => sortValue(m, key) ?? 0), max = Math.max(0, ...values);
  return values.map((v) => (max > 0 ? (v / max) * 100 : 0));
}

/** What a share is "of", for the columns that add up. Average run time does not: no share. */
const SHARE_OF: Partial<Record<MachineSortKey, string>> = { runs: 'runs', failed: 'failures', questions: 'questions', humanWait: 'human wait', cost: 'cost' };

/** The tooltip on a row's sorted figure: its share of the column's total (`38% of the cost`); undefined when there is none. */
export function shareTitle(m: MachineStats, rows: readonly MachineStats[], key: MachineSortKey): string | undefined {
  const of = SHARE_OF[key], v = sortValue(m, key);
  if (!of || !v) return undefined;
  const total = rows.reduce((n, r) => n + (sortValue(r, key) ?? 0), 0);
  if (total <= 0) return undefined;
  const p = Math.round((v / total) * 100);
  return `${p === 0 ? '<1' : p}% of the ${of}`;
}
