import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ExitLog, FactoryStats } from './types';

let logFails = false;
const exitLog = vi.fn(async (_m: string | null, days: number): Promise<ExitLog> => {
  if (logFails) throw new Error('offline');
  return {
    machineId: null, days, since: '', exits: [], items: [],
    tickets: [1, 2, 3, 4].map((n) => ({ machineId: 'ex', ticketId: `t${n}`, displayId: n, title: `T${n}`, type: 'build', priority: 'low', boardId: 'b', status: 'done', archived: false, tags: [], handedAt: '2026-12-01T00:00:00Z', shippedAt: `2026-12-0${n}T10:00:00Z`, outcome: 'shipped' as const })),
  };
});
vi.mock('./factoryApi', () => ({
  setApiFloor: () => {}, FactoryApiError: class extends Error {},
  factoryApi: { stats: async (days: number) => ({ days, until: '2026-12-05T00:00:00Z', exits: { ex: 4 } }) as unknown as FactoryStats, exitLog: (m: string | null, d: number) => exitLog(m, d) },
}));

import { useFactoryStore } from './factoryStore';

beforeEach(() => { logFails = false; exitLog.mockClear(); useFactoryStore.setState({ stats: null, exitShelves: null, statsDays: 7, statsGrain: null }); });

describe('the exits\' shelves, read with the stats', () => {
  it('reads the log of the floor over the stats\' period and keeps all that left by each exit, the latest first, computed on receipt', async () => {
    await useFactoryStore.getState().loadStats();
    expect(exitLog).toHaveBeenCalledWith(null, 7);
    expect(useFactoryStore.getState().exitShelves!.ex!.map((e) => e.ref)).toEqual(['#4', '#3', '#2', '#1']);
  });

  it('follows the period: another one reads the log over it, and the old shelves go meanwhile (RG2)', async () => {
    await useFactoryStore.getState().loadStats();
    const loading = useFactoryStore.getState().loadStats(30);
    expect(useFactoryStore.getState().exitShelves).toBeNull();
    await loading;
    expect(exitLog).toHaveBeenLastCalledWith(null, 30);
  });

  it('keeps the shelves shown when a read of the log fails (RG7)', async () => {
    await useFactoryStore.getState().loadStats();
    const before = useFactoryStore.getState().exitShelves;
    logFails = true;
    await useFactoryStore.getState().loadStats();
    expect(useFactoryStore.getState().exitShelves).toBe(before);
  });
});
