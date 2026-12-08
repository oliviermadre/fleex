/**
 * The floor's machine table read as a damage meter: whoever weighs most on a figure comes first, and empty figures never
 * pass for small ones.
 */
import { describe, it, expect } from 'vitest';
import { barWidths, DEFAULT_MACHINE_SORT, nextSort, shareTitle, sortMachines, type MachineSort } from './machineSort';
import type { MachineStats } from './types';

const m = (name: string, over: Partial<MachineStats> = {}): MachineStats =>
  ({ machineId: name.toLowerCase(), name, executor: 'agent', onFloor: true, runs: 1, completed: 1, failed: 0, questions: 0, avgRunMs: 60_000, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 0, outcomes: {}, ...over });

/* The spec's reference floor: Dev, 7 days, six machines that ran. */
const floor = [
  m('Spec', { runs: 12, failed: 1, questions: 4, avgRunMs: 180_000, humanWaits: 3, humanMs: 7_200_000, costUsd: 10 }),
  m('Build', { runs: 20, failed: 5, avgRunMs: 480_000, costUsd: 10 }),
  m('Review', { runs: 8, questions: 2, avgRunMs: 120_000, humanWaits: 1, humanMs: 1_800_000, costUsd: 4 }),
  m('QA', { runs: 6, failed: 2, avgRunMs: null, costUsd: 1 }),
  m('alpha-lint', { runs: 3, costUsd: 0.3 }),
  m('Archive', { runs: 2, questions: 1, humanWaits: 1, humanMs: 600_000, onFloor: false, costUsd: 0 }),
];
const [spec, build, , , alphaLint, archive] = floor as [MachineStats, MachineStats, MachineStats, MachineStats, MachineStats, MachineStats];
const names = (s: MachineSort) => sortMachines(floor, s).map((r) => r.name);

describe('sortMachines', () => {
  it('keeps the table as it always was until someone picks a column: most expensive first, more runs first on a tie', () => {
    expect(DEFAULT_MACHINE_SORT).toEqual({ key: 'cost', dir: 'desc' });
    expect(names(DEFAULT_MACHINE_SORT)).toEqual(['Build', 'Spec', 'Review', 'QA', 'alpha-lint', 'Archive']);
  });

  it('flips the cost-then-runs order together, so the cheap and little-used come first ascending', () => {
    expect(names({ key: 'cost', dir: 'asc' })).toEqual(['Archive', 'alpha-lint', 'QA', 'Review', 'Spec', 'Build']);
  });

  it('settles ties by name A→Z, case aside, in both directions: flipping the order does not shuffle equals', () => {
    expect(names({ key: 'failed', dir: 'desc' })).toEqual(['Build', 'QA', 'Spec', 'alpha-lint', 'Archive', 'Review']);
    expect(names({ key: 'failed', dir: 'asc' })).toEqual(['alpha-lint', 'Archive', 'Review', 'Spec', 'QA', 'Build']);
    const twins = [m('beta', { failed: 1 }), m('Alpha', { failed: 1 })];
    expect(sortMachines(twins, { key: 'failed', dir: 'desc' }).map((r) => r.name)).toEqual(['Alpha', 'beta']);
    expect(sortMachines(twins, { key: 'failed', dir: 'asc' }).map((r) => r.name)).toEqual(['Alpha', 'beta']);
  });

  it('reads numbers in names as numbers: Agent 2 before Agent 10', () => {
    expect(sortMachines([m('Agent 10'), m('Agent 2')], { key: 'runs', dir: 'desc' }).map((r) => r.name)).toEqual(['Agent 2', 'Agent 10']);
  });

  it('puts a machine with no average run time last whichever the direction, not first as a zero would', () => {
    expect(names({ key: 'avgRun', dir: 'desc' })).toEqual(['Build', 'Spec', 'Review', 'alpha-lint', 'Archive', 'QA']);
    expect(names({ key: 'avgRun', dir: 'asc' })).toEqual(['alpha-lint', 'Archive', 'Review', 'Spec', 'Build', 'QA']);
    expect(sortMachines([m('Zero', { avgRunMs: 0 }), m('Some', { avgRunMs: 5 })], { key: 'avgRun', dir: 'asc' }).map((r) => r.name)).toEqual(['Some', 'Zero']);
  });

  it('puts machines that never waited for a human last, by name, whichever the direction', () => {
    expect(names({ key: 'humanWait', dir: 'desc' })).toEqual(['Spec', 'Review', 'Archive', 'alpha-lint', 'Build', 'QA']);
    expect(names({ key: 'humanWait', dir: 'asc' })).toEqual(['Archive', 'Review', 'Spec', 'alpha-lint', 'Build', 'QA']);
  });

  it('sorts runs and questions by their count', () => {
    expect(names({ key: 'runs', dir: 'desc' })).toEqual(['Build', 'Spec', 'Review', 'QA', 'alpha-lint', 'Archive']);
    expect(names({ key: 'questions', dir: 'desc' }).slice(0, 3)).toEqual(['Spec', 'Review', 'Archive']);
  });

  it('tells apart same-named machines of different floors (All floors) by their floor, for a stable order', () => {
    const rows = [m('Dev', { machineId: 'b', floor: 'Upstairs' }), m('Dev', { machineId: 'a', floor: 'Home' })];
    expect(sortMachines(rows, { key: 'runs', dir: 'desc' }).map((r) => r.floor)).toEqual(['Home', 'Upstairs']);
  });

  it('leaves the rows it was given as they were', () => {
    const before = floor.map((r) => r.name);
    sortMachines(floor, { key: 'failed', dir: 'asc' });
    expect(floor.map((r) => r.name)).toEqual(before);
  });
});

describe('nextSort', () => {
  it('starts another column largest first, flips the same one each click, never falls back to no sort', () => {
    const failed = nextSort(DEFAULT_MACHINE_SORT, 'failed');
    expect(failed).toEqual({ key: 'failed', dir: 'desc' });
    expect(nextSort(failed, 'failed')).toEqual({ key: 'failed', dir: 'asc' });
    expect(nextSort(nextSort(failed, 'failed'), 'failed')).toEqual({ key: 'failed', dir: 'desc' });
    expect(nextSort({ key: 'runs', dir: 'asc' }, 'cost')).toEqual({ key: 'cost', dir: 'desc' });
  });
});

describe('barWidths', () => {
  it('measures each row against the column leader, which fills the row', () => {
    expect(barWidths([m('A', { costUsd: 10 }), m('B', { costUsd: 5 }), m('C', { costUsd: 2.5 })], 'cost')).toEqual([100, 50, 25]);
  });

  it('draws nothing on a column of zeros or for an empty figure, never NaN', () => {
    expect(barWidths([m('A'), m('B')], 'failed')).toEqual([0, 0]);
    expect(barWidths([m('A', { avgRunMs: 100 }), m('B', { avgRunMs: null })], 'avgRun')).toEqual([100, 0]);
  });
});

describe('shareTitle', () => {
  it('gives the share of the column total on the columns that add up', () => {
    expect(shareTitle(build, floor, 'cost')).toBe('40% of the cost');                // 10 of 25.30
    expect(shareTitle(alphaLint, floor, 'cost')).toBe('1% of the cost');                 // 0.30 of 25.30
    expect(shareTitle(build, floor, 'failed')).toBe('63% of the failures');          // 5 of 8
    expect(shareTitle(spec, floor, 'humanWait')).toBe('75% of the human wait');             // 2h of 2h40m
    expect(shareTitle(spec, floor, 'questions')).toBe('57% of the questions');
    expect(shareTitle(build, floor, 'runs')).toBe('39% of the runs');
  });

  it('says <1% for a share too small to round, and nothing for a zero or an empty figure', () => {
    expect(shareTitle(m('Tiny', { costUsd: 0.3 }), [m('Tiny', { costUsd: 0.3 }), m('Big', { costUsd: 100 })], 'cost')).toBe('<1% of the cost');
    expect(shareTitle(archive, floor, 'cost')).toBeUndefined();
    expect(shareTitle(build, floor, 'humanWait')).toBeUndefined();
  });

  it('gives no share of an average: averages do not add up', () => {
    expect(shareTitle(build, floor, 'avgRun')).toBeUndefined();
  });
});
