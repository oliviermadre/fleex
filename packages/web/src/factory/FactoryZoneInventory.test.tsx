import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createRef } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useFactoryStore } from './factoryStore';
import { useUnreadStore } from '../stores/unreadStore';
import { FactoryTicketTip, type TicketTipHandle } from './FactoryTicketTip';
import { FactoryZoneInventory, INVENTORY_DELAY_MS, INVENTORY_GRACE_MS, inventoryOf, ZoneInventoryCard, type ZoneInventoryHandle } from './FactoryZoneInventory';
import type { FactoryTicket } from './types';

const H = 3600_000;
const NOW = '2026-12-02T09:30:00.000Z';
/** A ticket in a zone, arrived `hoursAgo` before NOW. */
function ticket(n: number, hoursAgo: number, over: Partial<FactoryTicket> = {}, title = `Ticket number ${n}`): FactoryTicket {
  return {
    ticketId: `t${n}`, machineId: 'z1', x: 0, y: 0, phase: 'zone', p: 0, fx: 0, fy: 0, outcome: '', released: false, runId: null, note: '',
    since: new Date(Date.parse(NOW) - hoursAgo * H).toISOString(), handedAt: NOW,
    info: { id: `t${n}`, displayId: n, title, type: 'feature', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: false },
    ...over,
  };
}
const rows = () => screen.getAllByRole('button');
const card = (tickets: FactoryTicket[], onPick = vi.fn(), onMore = vi.fn()) =>
  render(<ZoneInventoryCard name="WAITING DND" tickets={inventoryOf(tickets, 'z1')} now={NOW} onPick={onPick} onMore={onMore} />);

/** Messages and deliverables counts already known for these tickets: the card asks the server for none. */
const counts = (c: Record<string, [comments: number, deliverables: number]>) => useUnreadStore.setState({
  unreadByTicket: Object.fromEntries(Object.entries(c).map(([id, [m, d]]) => [id, { ticketId: id, totalComments: m, totalDeliverables: d, unreadComments: 0, unreadDeliverables: 0 }])),
});

afterEach(() => { cleanup(); useUnreadStore.setState({ unreadByTicket: {} }); });

describe('the inventory of a zone, as a list', () => {
  it('shows nothing for an empty zone: no card to open', () => {
    const { container } = card([]);
    expect(container.firstChild).toBeNull();
  });

  it('lists 3 tickets, the one waiting longest first, with number, title and age; past 24 h the age is red', () => {
    /* arrived at 08:00, 09:00 and 10:00 the day before NOW (09:30): given out of order on purpose */
    card([ticket(3, 23.5), ticket(1, 25.5), ticket(2, 24.5)]);
    expect(screen.getByText('WAITING DND · 3')).toBeTruthy();
    const r = rows();
    expect(r).toHaveLength(3);
    expect(r.map((b) => within(b).getByText(/^#\d+$/).textContent)).toEqual(['#1', '#2', '#3']);
    expect(within(r[0]!).getByText('Ticket number 1')).toBeTruthy();
    const ages = r.map((b) => b.querySelector('[data-age]')!);
    expect(ages.map((a) => a.textContent)).toEqual(['1d 1h', '1d 0h', '23h 30m']);
    /* the warning tells who waits more than a day, and only them */
    expect(ages.map((a) => a.className.includes('--theme-danger'))).toEqual([true, true, false]);
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it('caps 25 tickets at the 10 oldest, then says how many more', () => {
    card(Array.from({ length: 25 }, (_, i) => ticket(i + 1, 100 - i)));
    const r = rows();
    expect(r).toHaveLength(11);
    expect(r.slice(0, 10).map((b) => within(b).getByText(/^#\d+$/).textContent)).toEqual(Array.from({ length: 10 }, (_, i) => `#${i + 1}`));
    expect(r[10]!.textContent).toBe('+15 more');
    /* the header counts them all, not only those shown */
    expect(screen.getByText('WAITING DND · 25')).toBeTruthy();
  });

  it('shows exactly 10 tickets whole, with no “+N” row', () => {
    card(Array.from({ length: 10 }, (_, i) => ticket(i + 1, 10 - i)));
    expect(rows()).toHaveLength(10);
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it('keeps a long title on one line (ellipsis) and shows an item by its source', () => {
    const long = 'x'.repeat(120);
    card([ticket(1, 2, {}, long), ticket(2, 1, { info: { ...ticket(2, 1).info!, type: 'src:github', title: 'An issue' } })]);
    expect(screen.getByText(long).className).toContain('truncate');
    expect(within(rows()[1]!).getByText('GitHub')).toBeTruthy();
  });

  it('shows the marks a ticket carries after its title, and none on a plain ticket, so a row says what it is at a glance', () => {
    const full = ticket(1, 2, { info: { ...ticket(1, 2).info!, priority: 'high', complexity: '3', favorite: true, blocked: true, dueDate: '2026-12-01T00:00:00.000Z' } });
    const plain = ticket(2, 1, { info: { ...ticket(2, 1).info!, priority: 'none' } });
    counts({ t1: [4, 2], t2: [0, 0] });
    card([full, plain]);
    const [a, b] = rows();
    const marks = (row: HTMLElement) => [...row.querySelectorAll('[data-mark]')].map((m) => m.getAttribute('data-mark'));
    expect(marks(a!)).toEqual(['priority', 'complexity', 'favorite', 'blocked', 'due', 'messages', 'deliverables']);
    expect(a!.querySelector('[data-mark="messages"]')!.textContent).toBe('4');
    expect(a!.querySelector('[data-mark="deliverables"]')!.textContent).toBe('2');
    /* a ticket with nothing to say keeps its row short: the title gets the room */
    expect(marks(b!)).toEqual([]);
    /* the title gives way to the marks, never the other way round */
    expect(within(a!).getByText('Ticket number 1').className).toContain('truncate');
  });

  it('selects the ticket of the row clicked, and opens the zone from “+N more”', () => {
    const onPick = vi.fn(), onMore = vi.fn();
    card(Array.from({ length: 12 }, (_, i) => ticket(i + 1, 20 - i)), onPick, onMore);
    fireEvent.click(rows()[1]!);
    expect(onPick).toHaveBeenCalledWith('t2');
    fireEvent.click(screen.getByText('+2 more'));
    expect(onMore).toHaveBeenCalledOnce();
  });
});

describe('the inventory, when the pointer rests on a zone', () => {
  const rect = () => ({ x: 100, y: 100, width: 80, height: 40 });
  const seed = (tickets: FactoryTicket[]) => useFactoryStore.setState({
    snapshot: { tickets, serverTime: NOW } as never,
    layout: { version: 2, w: 0, h: 0, machines: [{ id: 'z1', kind: 'zone', x: 0, y: 0, w: 4, h: 2, name: 'WAITING DND', release: 'manual' }, { id: 'z2', kind: 'zone', x: 6, y: 0, w: 4, h: 2, name: 'OTHER', release: 'manual' }] } as never,
  });
  const mount = (onPick = vi.fn(), onMore = vi.fn()) => {
    const ref = createRef<ZoneInventoryHandle>();
    render(<FactoryZoneInventory ref={ref} onPick={onPick} onMore={onMore} />);
    return ref;
  };
  const card = () => screen.queryByRole('dialog');
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  beforeEach(() => { vi.useFakeTimers(); counts({ t1: [0, 0], t2: [0, 0], t3: [0, 0] }); seed([ticket(1, 3), ticket(2, 2), ticket(3, 1, { machineId: 'z2' })]); });
  afterEach(() => { vi.useRealTimers(); useFactoryStore.setState({ snapshot: null, layout: null } as never); });

  it('opens after 300 ms on the zone, not before; crossing it quicker opens nothing', () => {
    const ref = mount();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS - 100);
    expect(card()).toBeNull();
    wait(100);
    expect(within(card()!).getByText('WAITING DND · 2')).toBeTruthy();

    act(() => ref.current!.close());
    act(() => ref.current!.hover('z1', rect));
    wait(200);
    act(() => ref.current!.hover(null, null));
    wait(1000);
    expect(card()).toBeNull();
  });

  it('opens nothing on an empty zone, and closes when its last ticket leaves', () => {
    const ref = mount();
    seed([]);
    act(() => ref.current!.hover('z1', rect));
    wait(1000);
    expect(card()).toBeNull();

    seed([ticket(1, 1)]);
    act(() => ref.current!.hover(null, null));
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    expect(card()).toBeTruthy();
    act(() => seed([]));
    expect(card()).toBeNull();
  });

  it('stays open while the pointer goes from the zone onto the card, and goes 150 ms after it left both', () => {
    const ref = mount();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    act(() => ref.current!.hover(null, null));
    fireEvent.pointerEnter(card()!);
    wait(1000);
    expect(card()).toBeTruthy();
    fireEvent.pointerLeave(card()!);
    wait(INVENTORY_GRACE_MS - 10);
    expect(card()).toBeTruthy();
    wait(10);
    expect(card()).toBeNull();
  });

  it('follows the zone as its tickets change, without closing', () => {
    const ref = mount();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    act(() => seed([ticket(1, 3), ticket(2, 2), ticket(4, 0.5)]));
    expect(within(card()!).getByText('WAITING DND · 3')).toBeTruthy();
    expect(within(card()!).getAllByRole('button').at(-1)!.textContent).toContain('#4');
  });

  it('closes on going straight to another zone, whose own card shows 300 ms later', () => {
    const ref = mount();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    act(() => ref.current!.hover('z2', rect));
    expect(card()).toBeNull();
    wait(INVENTORY_DELAY_MS);
    expect(within(card()!).getByText('OTHER · 1')).toBeTruthy();
  });

  it('lies in the floor under the tooltip of a ticket: hovering a token of the zone, its tooltip shows over the card', () => {
    const tip = createRef<TicketTipHandle>(), ref = createRef<ZoneInventoryHandle>();
    const { container } = render(<div><FactoryTicketTip ref={tip} /><FactoryZoneInventory ref={ref} onPick={vi.fn()} onMore={vi.fn()} /></div>);
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    act(() => tip.current!.show('t1', 120, 120));
    const tipEl = screen.getByRole('tooltip'), cardEl = card()!;
    /* both in the same box (no portal for the card), so their z-index alone says which one is on top */
    expect(cardEl.parentElement).toBe(container.firstChild);
    expect(tipEl.parentElement).toBe(container.firstChild);
    const z = (el: HTMLElement) => Number(/(?:^|\s)z-\[?(\d+)\]?(?:\s|$)/.exec(el.className)?.[1]);
    expect(z(tipEl)).toBeGreaterThan(z(cardEl));
    /* the console's overlays on the floor (saved groups, Filters tab, strip) are z-10 and come later in the page: at the
       same z-index they would cover the card, so the card must sit strictly above them */
    expect(z(cardEl)).toBeGreaterThan(10);
  });

  it('a row clicked selects its ticket and closes the card', () => {
    const onPick = vi.fn();
    const ref = mount(onPick);
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    fireEvent.click(within(card()!).getAllByRole('button')[1]!);
    expect(onPick).toHaveBeenCalledWith('t2');
    expect(card()).toBeNull();
  });

  it('leaves Escape to the floor: the key alone does not close it, the floor\'s escape() does and says it took the key', () => {
    /* were the card to close itself on Escape, the floor would see a key nothing took and open its main menu */
    const ref = mount();
    expect(ref.current!.escape()).toBe(false);
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeTruthy();
    let took = false;
    act(() => { took = ref.current!.escape(); });
    expect(took).toBe(true);
    expect(card()).toBeNull();
    expect(ref.current!.escape()).toBe(false);
  });

  it('closes at once when told to (a press, the view moving, build mode), and needs a new rest to come back', () => {
    const ref = mount();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    act(() => ref.current!.close());
    expect(card()).toBeNull();
    wait(1000);
    expect(card()).toBeNull();
    act(() => ref.current!.hover('z1', rect));
    wait(INVENTORY_DELAY_MS);
    expect(card()).toBeTruthy();
  });
});
