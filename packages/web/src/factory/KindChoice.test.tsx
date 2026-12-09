import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { FactoryTicketsModal } from './FactoryTicketsModal';
import { showsKind } from './KindChoice';
import { useFactoryStore } from './factoryStore';
import type { FactoryTicket } from './types';

const t = (id: string, title: string, item = false): FactoryTicket => ({
  ticketId: id, machineId: null, x: 0, y: 0, phase: 'loose', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '2026-11-15T09:00:00.000Z', runId: null, note: '', handedAt: '',
  info: { id, displayId: item ? 0 : 7, title, type: item ? 'src:gmail' : 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b1', complexity: null, favorite: false, blocked: false },
  ...(item ? { item: { source: 'gmail', author: 'Ana', excerpt: '', url: null, messages: 1, lastActivityAt: '2026-11-15T09:00:00.000Z', fields: {} } } : {}),
} as FactoryTicket);

beforeEach(() => { try { localStorage.clear(); } catch { /* none */ } });
afterEach(() => { cleanup(); useFactoryStore.setState({ floors: [], floorStates: {}, floorId: null } as never); });

describe('tickets, items or both', () => {
  it('lets a line through as asked', () => {
    expect([showsKind('tickets', false), showsKind('tickets', true), showsKind('items', true), showsKind('items', false), showsKind('both', true)]).toEqual([true, false, true, false, true]);
  });

  it('the ticket list (Tab) opens on the tickets, switches to the items or both, and keeps the choice', () => {
    useFactoryStore.setState({ snapshot: { tickets: [t('a', 'Fix the cart'), t('i', 'Re: invoice', true)], serverTime: '2026-11-15T10:00:00.000Z' }, layout: { version: 2, w: 0, h: 0, machines: [] } } as never);
    const props = { onGoTo: vi.fn(), onDetail: vi.fn(), onClose: vi.fn() };
    render(<FactoryTicketsModal {...props} />);
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.queryByText('Re: invoice')).toBeNull();
    expect(screen.getByRole('radio', { name: /Tickets/ }).textContent).toContain('1');
    fireEvent.click(screen.getByRole('radio', { name: /Items/ }));
    expect(screen.queryByText('Fix the cart')).toBeNull();
    expect(screen.getByText('Re: invoice')).toBeTruthy();
    cleanup();
    render(<FactoryTicketsModal {...props} />);
    expect(screen.getByRole('radio', { name: /Items/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /Both/ }));
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.getByText('Re: invoice')).toBeTruthy();
  });
});

describe('the ticket list (Tab) and the floors', () => {
  const floor = (id: string, name: string, n: number) => ({ id, name, color: '#fff', position: n, home: n === 1, machines: 0, tickets: 0, items: 0, running: 0, needs: 0 });
  const snap = (id: string, name: string, tickets: FactoryTicket[]) => ({ floor: { id, name, color: '#fff', position: 1, home: false, layout: { version: 2, w: 0, h: 0, machines: [] } }, tickets, serverTime: '2026-11-15T10:00:00.000Z' });
  const props = () => ({ onGoTo: vi.fn(), onDetail: vi.fn(), onClose: vi.fn() });

  it('opens on the floor shown, reads another floor or all of them, and opens on the floor shown again', () => {
    useFactoryStore.setState({
      floorId: 'f', floors: [floor('f', 'Ground', 1), floor('up', 'Upstairs', 2)],
      snapshot: snap('f', 'Ground', [t('a', 'Fix the cart')]), layout: { version: 2, w: 0, h: 0, machines: [] },
      floorStates: { up: snap('up', 'Upstairs', [t('b', 'Ship the menu')]) },
    } as never);
    render(<FactoryTicketsModal {...props()} />);
    const pick = () => screen.getByRole('combobox', { name: 'Floor' }) as HTMLSelectElement;
    expect(pick().value).toBe('f');
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.queryByText('Ship the menu')).toBeNull();
    fireEvent.change(pick(), { target: { value: 'up' } });
    expect(screen.getByText('Tickets on Upstairs')).toBeTruthy();
    expect(screen.queryByText('Fix the cart')).toBeNull();
    expect(screen.getByText('Ship the menu')).toBeTruthy();
    fireEvent.change(pick(), { target: { value: 'all' } });
    expect(screen.getByText('Tickets in the factory')).toBeTruthy();
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.getByText('Ship the menu')).toBeTruthy();
    expect(screen.getByRole('table').textContent).toContain('Upstairs');
    cleanup();
    render(<FactoryTicketsModal {...props()} />);
    expect(pick().value).toBe('f');
    expect(screen.queryByText('Ship the menu')).toBeNull();
  });

  it('has no floor to choose in a factory of one floor', () => {
    useFactoryStore.setState({ floorId: 'f', floors: [floor('f', 'Ground', 1)], snapshot: snap('f', 'Ground', [t('a', 'Fix the cart')]), layout: { version: 2, w: 0, h: 0, machines: [] }, floorStates: {} } as never);
    render(<FactoryTicketsModal {...props()} />);
    expect(screen.queryByRole('combobox', { name: 'Floor' })).toBeNull();
    expect(screen.getByText('Fix the cart')).toBeTruthy();
  });
});

describe('the ticket list (Tab) filters', () => {
  it('filters the list alone, for as long as it is open', () => {
    useFactoryStore.setState({ snapshot: { tickets: [t('a', 'Fix the cart'), t('b', 'Ship the menu')], serverTime: '2026-11-15T10:00:00.000Z' }, layout: { version: 2, w: 0, h: 0, machines: [] } } as never);
    const props = { onGoTo: vi.fn(), onDetail: vi.fn(), onClose: vi.fn() };
    const find = () => document.getElementById('factory-tickets-find') as HTMLInputElement;
    render(<FactoryTicketsModal {...props} />);
    fireEvent.change(find(), { target: { value: 'cart' } });
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.queryByText('Ship the menu')).toBeNull();
    expect(screen.queryByText(/faded/)).toBeNull();
    cleanup();
    render(<FactoryTicketsModal {...props} />);
    expect(find().value).toBe('');
    expect(screen.getByText('Fix the cart')).toBeTruthy();
    expect(screen.getByText('Ship the menu')).toBeTruthy();
  });
});
