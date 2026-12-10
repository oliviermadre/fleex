import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { FactoryFloorRail, PEEK_MS } from './FactoryFloorRail';
import type { FloorView } from './floors';
import type { FactorySnapshot, FactoryTicket } from './types';

/* the card a row of the rail opens when the pointer rests on it: what the floor is, told without going there */
beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
  /* no 2D canvas in jsdom: the picture is left blank (floorThumb.test.ts paints it) */
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const NOW = '2026-12-10T10:00:00.000Z';
const ticket = (id: string, over: Partial<FactoryTicket> = {}): FactoryTicket => ({ ticketId: id, machineId: 'st', info: { id, displayId: Number(id.slice(1)), title: `Ticket ${id}` } as FactoryTicket['info'], x: 0, y: 0, phase: 'belt', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '2026-12-10T09:00:00.000Z', runId: null, note: '', handedAt: '', ...over });
const snap = (id: string, tickets: FactoryTicket[], maxConcurrentRuns = 3): FactorySnapshot => ({
  floor: { id, name: id, layout: { w: 300, h: 150, machines: [{ id: 'st', kind: 'station', x: 0, y: 0, w: 2, h: 2, name: 'Build' } as never] }, settings: { maxRunsPerHour: 20, maxConcurrentRuns } },
  tickets, arms: [], runsLastHour: 0, running: 0, serverTime: NOW, epoch: 'e', seq: 1,
});
const floor = (n: number, name: string, over: Partial<FloorView> = {}): FloorView => ({
  id: `f-${n}`, name, color: ['#60a5fa', '#f59e0b', '#34d399', '#f472b6'][n - 1]!, position: n, home: n === 1,
  machines: 1, tickets: 0, items: 0, running: 0, needs: 0, n, shown: false, bad: false, state: null, ...over,
} as FloorView);

/* Delivery: three tickets, one running, one waiting for a decision, at most three runs at once: its badge reads 1/3 */
const delivery = floor(4, 'Delivery', { tickets: 3, running: 1, needs: 1, state: snap('f-4', [ticket('t1', { phase: 'running' }), ticket('t2', { phase: 'review' }), ticket('t3')]) });
/* L'Atelier, shown: five waiting, the longest a failed run */
const waits = ['t11', 't12', 't13', 't14', 't15'].map((id, i) => ticket(id, { phase: i === 0 ? 'failed' : 'question', since: `2026-12-10T0${5 + i}:00:00.000Z` }));
const atelier = floor(1, "L'Atelier", { shown: true, tickets: 5, needs: 5, bad: true, state: snap('f-1', waits, 4) });
const empty = floor(2, 'Empty', { state: snap('f-2', [], 2) });
/* never read: only the server's counts */
const unread = floor(3, 'Unread', { tickets: 2, needs: 1 });
const pile = [atelier, empty, unread, delivery];

const mount = (floors: FloorView[] = pile) => {
  const on = { onGo: vi.fn(), onEdit: vi.fn(), onMove: vi.fn(), onStack: vi.fn(), onNew: vi.fn() };
  const view = render(<FactoryFloorRail floors={floors} {...on} />);
  const row = (name: string) => screen.getByRole('radio', { name: new RegExp(name) });
  return { ...on, view, row };
};
const rest = (el: HTMLElement, ms = PEEK_MS) => { fireEvent.pointerEnter(el); act(() => { vi.advanceTimersByTime(ms); }); };
const card = () => screen.queryByRole('tooltip');

describe('the card of a floor, beside its row of the rail', () => {
  it('opens once the pointer has rested a quarter of a second on the row, not before', () => {
    const { row } = mount();
    rest(row('Delivery'), 150);
    expect(card()).toBeNull();
    fireEvent.pointerLeave(row('Delivery'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(card()).toBeNull();
    rest(row('Delivery'));
    expect(card()).not.toBeNull();
  });

  it('tells the badge 1/3 in words: three tickets, one run of three at most, one of three waiting for you', () => {
    const { row } = mount();
    rest(row('Delivery'));
    const text = card()!.textContent!;
    expect(text).toContain('4 · Delivery');
    expect(text).toContain('3 tickets on this floor');
    expect(text).toContain('1 run in progress, 3 at most at once');
    expect(text).toContain('1 of 3 waits for you');
    expect(screen.getByText(/waits for you/).className).toContain('--theme-warning');
    /* how to use the row, which its tooltip said before */
    expect(text).toContain('Click: open · Double-click: settings · Drag: move');
    expect(screen.getByTestId('floor-thumb')).toBeTruthy();
  });

  it('lists the two longest waits, as the Needs you list starts, and how many more; red where a run failed', () => {
    const { row } = mount();
    rest(row("L'Atelier"));
    const needs = screen.getByTestId('floor-needs').textContent!;
    expect(needs).toContain('#11 Ticket t11· run failed');
    expect(needs).toContain('#12 Ticket t12· question');
    expect(needs).not.toContain('t13');
    expect(needs).toContain('+3 more');
    expect(needs.indexOf('t11')).toBeLessThan(needs.indexOf('t12'));
    const line = screen.getByText(/wait for you/);
    expect(line.textContent).toBe('5 of 5 wait for you · a run failed');
    expect(line.className).toContain('--theme-danger');
    expect(card()!.textContent).toContain('4 at most at once');
  });

  it('says nothing waits on a floor where nothing does, with no Needs you list', () => {
    const { row } = mount();
    rest(row('Empty'));
    expect(card()!.textContent).toContain('0 tickets on this floor');
    expect(card()!.textContent).toContain('0 runs in progress, 2 at most at once');
    expect(card()!.textContent).toContain('Nothing waits for you');
    expect(screen.queryByTestId('floor-needs')).toBeNull();
  });

  it('of a floor never read, tells what the server counted and reads nothing for the rest', () => {
    const { row } = mount();
    rest(row('Unread'));
    const text = card()!.textContent!;
    expect(text).toContain('Not opened yet');
    expect(text).toContain('0 runs in progress');
    expect(text).not.toContain('at most');
    expect(text).toContain('Open the floor to see them');
    expect(screen.queryByTestId('floor-thumb')).toBeNull();
  });

  it('goes the moment the pointer leaves the row, and the next row\'s opens at once', () => {
    const { row } = mount();
    rest(row('Delivery'));
    fireEvent.pointerLeave(row('Delivery'));
    expect(card()).toBeNull();
    fireEvent.pointerEnter(row('Unread'));
    expect(card()!.textContent).toContain('3 · Unread');
  });

  it('goes on a press, and the click still opens the floor once', () => {
    const { row, onGo } = mount();
    rest(row('Delivery'));
    fireEvent.pointerDown(row('Delivery'), { button: 0, clientY: 2 });
    expect(card()).toBeNull();
    fireEvent.pointerUp(row('Delivery'), { clientY: 2 });
    fireEvent.click(row('Delivery'));
    expect(onGo.mock.calls).toEqual([['f-4']]);
  });

  it('goes when a floor is taken to be moved, and does not come back while it is held', () => {
    const { row } = mount();
    const el = row("L'Atelier");
    el.getBoundingClientRect = () => ({ top: 75, bottom: 97, height: 22, left: 0, right: 126, width: 126, x: 0, y: 75, toJSON: () => ({}) });
    rest(el);
    fireEvent.pointerDown(el, { button: 0, clientY: 80 });
    fireEvent.pointerMove(el, { clientY: 60 });
    rest(row('Delivery'), 1000);
    expect(card()).toBeNull();
  });

  it('opens from the keyboard too, described by the row, and Escape closes it', () => {
    const { row } = mount();
    act(() => { row('Delivery').focus(); vi.advanceTimersByTime(PEEK_MS); });
    expect(row('Delivery').getAttribute('aria-describedby')).toBe(card()!.id);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(row('Delivery').getAttribute('aria-describedby')).toBeNull();
  });

  it('follows the floor while it is open: a run that starts there is counted, the card stays', () => {
    const { row, view } = mount();
    rest(row('Delivery'));
    const on = { onGo: vi.fn(), onEdit: vi.fn(), onMove: vi.fn(), onStack: vi.fn(), onNew: vi.fn() };
    view.rerender(<FactoryFloorRail floors={[atelier, empty, unread, { ...delivery, running: 2 }]} {...on} />);
    expect(card()!.textContent).toContain('2 runs in progress, 3 at most at once');
  });
});
