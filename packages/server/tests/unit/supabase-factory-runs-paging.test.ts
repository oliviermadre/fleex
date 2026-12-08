/**
 * The stats read twice the period (to compare with the period before), so a floor's runs read since a date easily pass
 * PostgREST's silent 1000-row cap. Read oldest first, a cut read would lose the latest runs: those of the current period.
 */
import { describe, it, expect } from 'vitest';
import { SupabaseFactoryStore } from '../../src/factory/supabase-factory-store.js';
import type { SupabaseConnection } from '../../src/infrastructure/adapters/supabase/connection.js';

const CAP = 1000;
const row = (i: number) => ({ id: `r${String(i).padStart(5, '0')}`, ticket_id: 't', item_id: undefined, floor_id: 'f', machine_id: 'm', machine_name: 'M', executor: 'agent', status: 'completed', outcome: 'ok', execution_id: null, error: null, started_at: new Date(1_700_000_000_000 + i * 1000).toISOString(), finished_at: null });

function store(rows: ReturnType<typeof row>[]) {
  const client = {
    from: () => {
      let from = 0, to = Infinity;
      const b = {
        select: () => b, eq: () => b, or: () => b, order: () => b,
        range: (f: number, t: number) => { from = f; to = t; return b; },
        then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data: rows.slice(from, Math.min(to + 1, from + CAP)), error: null }),
      };
      return b;
    },
  };
  return new SupabaseFactoryStore({ client } as unknown as SupabaseConnection);
}

describe('SupabaseFactoryStore: runs since a date', () => {
  const rows = Array.from({ length: 2500 }, (_, i) => row(i));
  it('reads every ticket run, past the 1000-row cap, the latest included', async () => {
    const runs = await store(rows).listRunsSince('f', '2020-01-01T00:00:00.000Z');
    expect(runs).toHaveLength(2500);
    expect(runs.at(-1)!.id).toBe('r02499');
  });
  it('reads every item run the same way', async () => {
    expect(await store(rows).listItemRunsSince('f', '2020-01-01T00:00:00.000Z')).toHaveLength(2500);
  });
  it('stops at 10 000, as SQLite does', async () => {
    expect(await store(Array.from({ length: 10_500 }, (_, i) => row(i))).listRunsSince('f', '2020-01-01T00:00:00.000Z')).toHaveLength(10_000);
  });
});
