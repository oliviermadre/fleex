import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryCostCounter } from './FactoryCostCounter';
import { useFactoryCost, type FactoryCost } from './factoryCost';
import { factoryApi } from './factoryApi';

const cost: FactoryCost = { zone: 'UTC', now: '2026-12-12T14:00:00Z', dayStart: '2026-12-12T00:00:00Z', dayEnd: '2026-12-13T00:00:00Z', today: { usd: 3, previous: 4 }, week: { usd: 57.41, previous: 40 }, month: { usd: 210, previous: 0 } };

describe('<FactoryCostCounter/>', () => {
  beforeEach(() => { vi.spyOn(factoryApi, 'cost').mockResolvedValue(cost); useFactoryCost.setState({ cost: null, ticks: [] }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('shows nothing until the cost is read, then the week, asked for by the browser\'s time zone', async () => {
    const { container } = render(<FactoryCostCounter />);
    expect(container.querySelector('[data-factory-cost]')).toBeNull();
    const figure = await screen.findByLabelText('The factory spent $57.41 over 7 days, $3.00 today');
    expect(figure.textContent).toContain('7d');
    expect(factoryApi.cost).toHaveBeenCalledWith(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it('adds a run that just ended to the figure and lets what it cost fall under it', async () => {
    render(<FactoryCostCounter />);
    await screen.findByLabelText(/over 7 days/);
    act(() => useFactoryCost.getState().add([{ at: '', machineId: 'm', floorId: 'f', costUsd: 0.42 }]));
    expect(screen.getByLabelText('The factory spent $57.83 over 7 days, $3.42 today')).toBeTruthy();
    expect([...document.querySelectorAll('[data-cost-tick]')].map((n) => n.textContent)).toEqual(['+$0.42']);
  });
});
