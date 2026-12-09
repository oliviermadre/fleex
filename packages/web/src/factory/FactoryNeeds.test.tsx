import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FactoryNeeds } from './FactoryNeeds';
import type { Need } from './needs';

const need = (id: string, floor?: Need['floor']): Need => ({
  ticket: { ticketId: id, info: { title: `Ticket ${id}` } } as Need['ticket'], kind: 'decision', where: 'Gate', waitMs: 60_000, floor,
} as Need);
const other = { id: 'up', name: 'Upstairs', color: '#888', n: 2 };
const ticket = (id: string, displayId: number, extra: Partial<Need['ticket']> = {}): Need => ({
  ticket: { ticketId: id, info: { id, displayId, title: `Ticket ${id}`, type: 'feature' }, ...extra } as Need['ticket'], kind: 'question', where: 'Review', waitMs: 2 * 60_000,
} as Need);
/** The buttons of the list, in their order; as many as the test expects (`n`). */
const chips = (n: number) => {
  const all = [...screen.getByTestId('needs-list').querySelectorAll('button')];
  expect(all).toHaveLength(n);
  return all;
};
const mail = (id: string): Need => ticket(id, 77, { info: { id, displayId: 77, title: `Mail ${id}`, type: 'src:gmail' } as never, item: { source: 'gmail' } as never });

describe('Needs you', () => {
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

  it('a card of another floor is selected as one of this floor, at once, and flies there on a double-click', () => {
    const pick = vi.fn(), focus = vi.fn();
    render(<FactoryNeeds needs={[need('b', other)]} shownFloor="ground" selected={null} onPick={pick} onFocus={focus} />);
    const card = screen.getByText('Ticket b').closest('button')!;
    fireEvent.click(card, { detail: 1 });
    expect(pick).toHaveBeenCalledWith('b');
    fireEvent.click(card, { detail: 2 });
    fireEvent.doubleClick(card);
    expect(pick).toHaveBeenCalledTimes(1);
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

  describe('put down to chips', () => {
    it('keeps the cards by default, with a button beside the title that puts them down', () => {
      const flip = vi.fn();
      render(<FactoryNeeds needs={[ticket('a', 951)]} selected={null} onPick={vi.fn()} onFocus={vi.fn()} onToggleMinimized={flip} />);
      /* nobody sees a change until they ask for one: the full card, its title, the N hint */
      expect(screen.getByText('Ticket a')).toBeTruthy();
      expect(screen.getByText(/Needs you ·/)).toBeTruthy();
      const button = screen.getByRole('button', { name: 'Minimise Needs you' });
      expect(button.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(button);
      expect(flip).toHaveBeenCalledTimes(1);
    });

    it('a ticket keeps its token and its number, an item and a station not set up their token alone', () => {
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[ticket('a', 951), mail('m'), ticket('x', 0, { info: null })]}
        unset={[{ id: 's', name: 'Generic Agent', gap: 'no persona' }]} selected={null} onPick={vi.fn()} onFocus={vi.fn()} />);
      const all = chips(4);
      expect(all.map((c) => c.textContent)).toEqual(['#951', '', '', '!']);
      /* nothing else of the card: no title, no place, no wait */
      expect(screen.queryByText('Ticket a')).toBeNull();
      expect(screen.queryByText(/question/)).toBeNull();
      expect(all[3]!.className).toContain('border-dashed');
      /* all the same width, one column */
      for (const c of all) expect(c.className).toContain('w-[72px]');
    });

    it('the title keeps its button and its count alone, and the button says it expands', () => {
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[ticket('a', 1), ticket('b', 2)]} unset={[{ id: 's', name: 'S', gap: 'no persona' }]}
        selected={null} onPick={vi.fn()} onFocus={vi.fn()} />);
      const heading = screen.getByRole('heading');
      expect(heading.textContent).toBe('3');
      expect(screen.getByRole('button', { name: 'Expand Needs you' }).getAttribute('aria-expanded')).toBe('false');
      expect(screen.getByLabelText('Needs you')).toBeTruthy();
    });

    it('a chip is picked as its card is: a click selects, a double-click flies there, a station not set up is opened', () => {
      const pick = vi.fn(), focus = vi.fn(), machine = vi.fn();
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[ticket('b', 5, { info: { id: 'b', displayId: 5, title: 'Ticket b', type: 'bug' } as never })]}
        unset={[{ id: 's', name: 'S', gap: 'no persona' }]} selected={null} onPick={pick} onFocus={focus} onPickMachine={machine} />);
      const [chip, station] = chips(2) as [HTMLButtonElement, HTMLButtonElement];
      fireEvent.click(chip, { detail: 1 });
      fireEvent.click(chip, { detail: 2 });
      fireEvent.doubleClick(chip);
      expect(pick).toHaveBeenCalledTimes(1);
      expect(pick).toHaveBeenCalledWith('b');
      expect(focus).toHaveBeenCalledWith('b');
      fireEvent.click(station);
      expect(machine).toHaveBeenCalledWith('s');
    });

    it('the selected chip carries the border of a selected card', () => {
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[ticket('a', 1), ticket('b', 2)]} unset={[{ id: 's', name: 'S', gap: 'g' }]} selected="b" onPick={vi.fn()} onFocus={vi.fn()} />);
      const [a, b] = chips(3) as [HTMLButtonElement, HTMLButtonElement];
      expect(b.className).toContain('border-[var(--theme-text-primary)]');
      expect(a.className).not.toContain('border-[var(--theme-text-primary)]');
    });

    it('says on hover what the chip no longer shows', () => {
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[{ ...ticket('a', 951), floor: other }, mail('m')]} unset={[{ id: 's', name: 'Generic Agent', gap: 'no persona' }]}
        selected={null} onPick={vi.fn()} onFocus={vi.fn()} />);
      const [t, m, s] = chips(3) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
      expect(t.title).toBe('#951 · Ticket a — Review · question · 2m · floor 2 Upstairs');
      expect(t.getAttribute('aria-label')).toBe(t.title);
      /* an item is no ticket: its title, no number */
      expect(m.title).toBe('Mail m — Review · question · 2m');
      expect(s.title).toBe('Generic Agent — not set up · no persona');
    });

    it('fades in after a switch only, and not at all for whoever asked for less motion', () => {
      const props = { needs: [ticket('a', 1)], selected: null, onPick: vi.fn(), onFocus: vi.fn() };
      const { rerender } = render(<FactoryNeeds {...props} onToggleMinimized={vi.fn()} />);
      /* shown as it was: as it always was */
      expect(screen.getByTestId('needs-list').className).not.toContain('animate-');
      fireEvent.click(screen.getByRole('button', { name: 'Minimise Needs you' }));
      rerender(<FactoryNeeds {...props} minimized onToggleMinimized={vi.fn()} />);
      const list = screen.getByTestId('needs-list').className;
      expect(list).toContain('animate-[factory-needs-in_150ms_ease-out]');
      expect(list).toContain('motion-reduce:animate-none');
    });

    it('keeps its height rules: never under the console, scrolling past 400px', () => {
      render(<FactoryNeeds minimized onToggleMinimized={vi.fn()} needs={[ticket('a', 1)]} selected={null} onPick={vi.fn()} onFocus={vi.fn()} below={84} />);
      expect(screen.getByLabelText('Needs you').style.maxHeight).toBe('calc(100% - 104px)');
      const list = screen.getByTestId('needs-list');
      expect(list.className).toContain('overflow-y-auto');
      expect(list.className).toContain('max-h-[400px]');
    });
  });
});
