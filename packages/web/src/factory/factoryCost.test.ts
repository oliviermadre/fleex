import { describe, expect, it } from 'vitest';
import { growth, withSpends, type FactoryCost, type Spend } from './factoryCost';

const cost: FactoryCost = { zone: 'Europe/Paris', now: '', dayStart: '', dayEnd: '', today: { usd: 1, previous: 2 }, week: { usd: 10, previous: 8 }, month: { usd: 40, previous: 0 } };
const spend = (costUsd: number): Spend => ({ at: '', machineId: 'm', floorId: 'f', costUsd });

describe('the factory\'s cost', () => {
  it('grows or shrinks against the stretch before, and says nothing when there was none', () => {
    expect(growth(cost.today)).toBe(-0.5);
    expect(growth(cost.week)).toBe(0.25);
    expect(growth(cost.month)).toBeNull();
  });

  it('adds each spend told live to today, the week and the month, and leaves what came before alone', () => {
    const next = withSpends(cost, [spend(0.42), spend(0.08), spend(0), spend(-1)]);
    expect(next.today).toEqual({ usd: 1.5, previous: 2 });
    expect(next.week).toEqual({ usd: 10.5, previous: 8 });
    expect(next.month).toEqual({ usd: 40.5, previous: 0 });
    expect(withSpends(cost, [])).toBe(cost);
  });
});
