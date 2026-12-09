import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { FactoryFloorRail } from './FactoryFloorRail';
import type { FloorView } from './floors';

afterEach(cleanup);
/* what the rail asks of a browser and jsdom does not have; without a PointerEvent, fireEvent drops the button and where the pointer is */
beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

const floor = (n: number, name: string, over: Partial<FloorView> = {}): FloorView => ({
  id: n === 1 ? 'default' : `f-${n}`, name, color: ['#60a5fa', '#f59e0b', '#34d399', '#f472b6'][n - 1]!, position: n, home: n === 1,
  machines: 3, tickets: 0, items: 0, running: 0, needs: 0, n, shown: false, bad: false, state: null, ...over,
} as FloorView);
/* from the ground up: Product (shown), Dev (two need you, a run failed), QA (its one ticket needs you), Release (four tickets and an item) */
const floors = [floor(1, 'Product', { shown: true, tickets: 5 }), floor(2, 'Dev', { needs: 2, bad: true, tickets: 14 }), floor(3, 'QA', { needs: 1, tickets: 1 }), floor(4, 'Release', { tickets: 4, items: 1 })];
const mount = (lit: string | null = null, pile: FloorView[] = floors) => {
  const on = { onGo: vi.fn(), onEdit: vi.fn(), onMove: vi.fn(), onStack: vi.fn(), onNew: vi.fn() };
  render(<FactoryFloorRail floors={pile} lit={lit} {...on} />);
  /* the rows as a browser lays them out: 22 high, 25 apart, the top floor first */
  const rows = screen.getAllByRole('radio');
  rows.forEach((el, i) => { el.getBoundingClientRect = () => ({ top: i * 25, bottom: i * 25 + 22, height: 22, left: 0, right: 126, width: 126, x: 0, y: i * 25, toJSON: () => ({}) }); });
  return { ...on, rows };
};
const drag = (el: HTMLElement, from: number, to: number) => {
  fireEvent.pointerDown(el, { button: 0, clientY: from });
  fireEvent.pointerMove(el, { clientY: (from + to) / 2 });
  fireEvent.pointerMove(el, { clientY: to });
};

describe('the rail of the floors, beside the minimap', () => {
  it('lists them from the top floor down, each with its number, its name and what is on it', () => {
    const { rows } = mount();
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Floor 4, Release', 'Floor 3, QA', 'Floor 2, Dev', 'Floor 1, Product']);
    expect(rows.map((r) => r.textContent)).toEqual(['4Release5', '3QA1', '2Dev2/14', '1Product5']);
    expect(rows.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'true']);
  });

  it('counts what the floor carries, and what needs someone out of it in a badge (alone when it is all of it), red where a run failed', () => {
    const { rows } = mount();
    expect(within(rows[2]!).getByLabelText('2 need you, of 14 on it').className).toContain('--theme-danger');
    expect(within(rows[1]!).getByLabelText('1 need you').className).toContain('--theme-warning');
    expect(within(rows[0]!).getByLabelText('5 on it')).toBeTruthy();
  });

  it('goes to a floor on a click, opens its settings on a double-click, and does nothing on the one shown', () => {
    const { rows, onGo, onEdit } = mount();
    fireEvent.click(rows[1]!); fireEvent.click(rows[3]!);
    expect(onGo.mock.calls).toEqual([['f-3']]);
    fireEvent.doubleClick(rows[3]!);
    expect(onEdit).toHaveBeenCalledWith('default');
  });

  it('points out the floor a ticket selected elsewhere is on, which way it is, and flies to the ticket when it is clicked', () => {
    const go = vi.fn(), onGo = vi.fn();
    render(<FactoryFloorRail floors={floors} away={{ floorId: 'f-3', ticket: '#123', onGo: go }} onGo={onGo} onEdit={vi.fn()} onMove={vi.fn()} onStack={vi.fn()} onNew={vi.fn()} />);
    const qa = screen.getByRole('radio', { name: 'Floor 3, QA, selected #123 is here' });
    expect(qa.className).toContain('border-dashed');
    expect(qa.getAttribute('data-away')).toBe('↑');                           // QA is above Product, the floor shown
    expect(qa.textContent).toContain('↑');
    fireEvent.click(qa);
    expect(go).toHaveBeenCalledOnce();
    expect(onGo).not.toHaveBeenCalled();                                     // the voyage goes there, not a plain change of floor
    /* the other floors are as they were */
    const dev = screen.getByRole('radio', { name: 'Floor 2, Dev' });
    expect(dev.className).not.toContain('border-dashed');
    fireEvent.click(dev);
    expect(onGo).toHaveBeenCalledWith('f-2');
  });

  it('says ↓ for a ticket selected on a floor under the one shown', () => {
    const pile = [floor(1, 'Product'), floor(2, 'Dev', { shown: true })];
    render(<FactoryFloorRail floors={pile} away={{ floorId: 'default', ticket: '#7', onGo: vi.fn() }} onGo={vi.fn()} onEdit={vi.fn()} onMove={vi.fn()} onStack={vi.fn()} onNew={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Floor 1, Product, selected #7 is here' }).getAttribute('data-away')).toBe('↓');
  });

  it('points out the floor a teleporter leads to', () => {
    const { rows } = mount('f-3');
    expect(rows[1]!.className).toContain('border-dashed');
    expect(rows[0]!.className).not.toContain('border-dashed');
  });

  it('moves a floor dragged down the pile, and its click then goes nowhere', () => {
    const { rows, onMove, onGo } = mount();
    /* Release (the top floor) dropped under Dev: it becomes floor 2 */
    drag(rows[0]!, 10, 70);
    fireEvent.pointerUp(rows[0]!, { clientY: 70 });
    fireEvent.click(rows[0]!);
    expect(onMove.mock.calls).toEqual([['f-4', 2]]);
    expect(onGo).not.toHaveBeenCalled();
  });

  it('moves the ground floor to the top', () => {
    const { rows, onMove } = mount();
    drag(rows[3]!, 85, 2);
    fireEvent.pointerUp(rows[3]!, { clientY: 2 });
    expect(onMove.mock.calls).toEqual([['default', 4]]);
  });

  it('moves nothing for a floor dropped where it was, for a press that hardly moved, or once Escape put it back', () => {
    const { rows, onMove, onGo } = mount();
    /* QA dropped just under itself */
    drag(rows[1]!, 30, 48);
    fireEvent.pointerUp(rows[1]!, { clientY: 48 });
    /* a press that moved three pixels is a click */
    fireEvent.pointerDown(rows[0]!, { button: 0, clientY: 10 }); fireEvent.pointerMove(rows[0]!, { clientY: 13 }); fireEvent.pointerUp(rows[0]!, { clientY: 13 });
    fireEvent.click(rows[0]!);
    expect(onGo.mock.calls).toEqual([['f-4']]);
    /* Escape while a floor is in hand */
    drag(rows[0]!, 10, 90);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(rows[0]!, { clientY: 90 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('shows nothing of a production light on floors where nothing runs: the row reads as it did before', () => {
    const { rows } = mount();
    expect(rows.map((r) => r.getAttribute('data-running'))).toEqual([null, null, null, null]);
    expect(screen.queryAllByLabelText(/running$/)).toEqual([]);
  });

  it('lights a floor where runs are going, shown or not, and says how many before its count or badge', () => {
    /* Dev (not shown, never loaded: what runs comes from the server's summary) has one run going, Product (shown) two */
    const pile = [floor(1, 'Product', { shown: true, tickets: 5, running: 2 }), floor(2, 'Dev', { needs: 2, bad: true, tickets: 14, running: 1 }), floors[2]!, floors[3]!];
    const { rows } = mount(null, pile);
    expect(rows.map((r) => r.getAttribute('data-running'))).toEqual([null, null, '1', '2']);
    expect(within(rows[3]!).getByLabelText('2 running').textContent).toBe('▸2');
    /* the run count comes before the badge, which keeps its red */
    expect(rows[2]!.textContent).toBe('2Dev▸12/14');
    const pill = within(rows[2]!).getByLabelText('1 running'), badge = within(rows[2]!).getByLabelText('2 need you, of 14 on it');
    expect(pill.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(badge.className).toContain('--theme-danger');
  });

  it('still goes, opens and moves a floor that is producing', () => {
    const pile = [floors[0]!, floors[1]!, floor(3, 'QA', { needs: 1, tickets: 1, running: 1 }), floors[3]!];
    const { rows, onGo, onEdit, onMove } = mount(null, pile);
    fireEvent.click(rows[1]!); fireEvent.doubleClick(rows[1]!);
    expect([onGo.mock.calls, onEdit.mock.calls]).toEqual([[['f-3']], [['f-3']]]);
    /* QA dropped under the ground floor */
    drag(rows[1]!, 30, 95);
    fireEvent.pointerUp(rows[1]!, { clientY: 95 });
    expect(onMove.mock.calls).toEqual([['f-3', 1]]);
  });

  it('has a new floor and every floor at once under the pile', () => {
    const { onNew, onStack } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'New floor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Every floor at once' }));
    expect([onNew.mock.calls.length, onStack.mock.calls.length]).toEqual([1, 1]);
  });
});
