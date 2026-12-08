import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryNeeds } from './FactoryNeeds';
import type { Need } from './needs';

const need = (id: string, floor?: Need['floor']): Need => ({
  ticket: { ticketId: id, info: { title: `Ticket ${id}` } } as Need['ticket'], kind: 'decision', where: 'Gate', waitMs: 60_000, floor,
} as Need);
const other = { id: 'up', name: 'Upstairs', color: '#888', n: 2 };

describe('Needs you', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('a click selects, a double-click flies there', () => {
    const pick = vi.fn(), focus = vi.fn();
    render(<FactoryNeeds needs={[need('a')]} selected={null} onPick={pick} onFocus={focus} />);
    const card = screen.getByText('Ticket a').closest('button')!;
    fireEvent.click(card, { detail: 1 });
    expect(pick).toHaveBeenCalledWith('a');
    fireEvent.click(card, { detail: 2 });
    fireEvent.doubleClick(card);
    expect(pick).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith('a');
  });

  it('a card of another floor goes there after a moment, unless the click was the first of a double-click', () => {
    const pick = vi.fn(), focus = vi.fn();
    render(<FactoryNeeds needs={[need('b', other)]} shownFloor="ground" selected={null} onPick={pick} onFocus={focus} />);
    const card = screen.getByText('Ticket b').closest('button')!;
    fireEvent.click(card, { detail: 1 });
    expect(pick).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(400); });
    expect(pick).toHaveBeenCalledWith('b');

    pick.mockClear();
    fireEvent.click(card, { detail: 1 });
    fireEvent.click(card, { detail: 2 });
    fireEvent.doubleClick(card);
    act(() => { vi.advanceTimersByTime(400); });
    expect(pick).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledWith('b');
  });

  it('stops above what stands at the foot of the floor, and scrolls', () => {
    render(<FactoryNeeds needs={[need('a')]} selected={null} onPick={vi.fn()} onFocus={vi.fn()} below={84} />);
    expect(screen.getByLabelText('Needs you').style.maxHeight).toBe('calc(100% - 104px)');
    const list = screen.getByTestId('needs-list');
    expect(list.className).toContain('overflow-y-auto');
    expect(list.className).toContain('max-h-[400px]');
    /* the cards keep their size: the list scrolls, it does not squeeze them */
    for (const card of list.querySelectorAll('button')) expect(card.className).toContain('flex-none');
  });
});
