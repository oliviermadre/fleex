import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act, renderHook } from '@testing-library/react';
import type { BoardWithCounts, Ticket } from '@fleex/shared';
import { FactoryDeskForm, deskDraft, deskLocks, useDeskDraft } from './FactoryDeskForm';
import { MobileFactoryNewTicket } from './mobile/MobileFactoryPlus';
import { useTicketStore } from '../stores/ticketStore';
import { useWorkStore } from '../stores/workStore';
import { useFactoryStore } from './factoryStore';
import type { DeskSpec } from './types';

vi.mock('../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/api')>()),
  fetchTicketGroups: vi.fn(async () => []),
  fetchImportBrowseInbox: vi.fn(async () => ({ issues: [], reviewRequests: [] })),
}));
const entry = () => screen.getByPlaceholderText('Paste a link, or name the task…');
/* plain text and Enter names the task and moves to the composer, as in the Work view */
const name = (title: string) => { fireEvent.change(entry(), { target: { value: title } }); fireEvent.keyDown(entry(), { key: 'Enter' }); };

const board = (id: string, name: string) => ({ id, name, emoji: '📋', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }) as unknown as BoardWithCounts;
const desk: DeskSpec = { id: 'd1', kind: 'desk', x: 0, y: 0, w: 3, h: 2, name: 'Bug desk', defaults: { boardId: 'b2', type: 'fix', priority: 'high' } };
const createTicket = vi.fn(async (req: { title: string }) => ({ id: 't-new', displayId: 42, title: req.title }) as unknown as Ticket);
const transfer = vi.fn(async () => {});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useTicketStore.setState({ boards: [board('b1', 'Alpha'), board('b2', 'Beta')], tickets: [], createTicket } as never);
  useWorkStore.getState().updateDraft({ title: 'Half written in the Work view', stage: 'compose', boardId: 'b1' });
  useFactoryStore.setState({ transfer, layout: null, snapshot: null } as never);
});
afterEach(cleanup);

describe('deskDraft', () => {
  it('starts on the first screen of the flow with what the desk gives, and leaves out what is not one of Fleex\'s', () => {
    expect(deskDraft(desk, ['b1', 'b2'])).toMatchObject({ stage: 'entry', title: '', boardId: 'b2', type: 'fix', priority: 'high' });
    /* a board that is gone, a type or a priority that is not one */
    expect(deskDraft({ ...desk, defaults: { boardId: 'gone', type: 'nope', priority: 'huge' } }, ['b1'])).toMatchObject({ boardId: null, type: 'build', priority: 'none' });
    expect(deskDraft(null, ['b1'])).toMatchObject({ stage: 'entry', boardId: null, type: 'build' });
  });
});

describe('FactoryDeskForm', () => {
  it('creates the ticket with the desk\'s defaults, hands it over at the desk, and leaves the Work view\'s draft alone', async () => {
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={desk} onClose={onClose} onOpenTicket={vi.fn()} />);
    expect(screen.getByText(/born at Bug desk/)).toBeTruthy();
    name('The cart forgets its items');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTicket).toHaveBeenCalledWith(expect.objectContaining({ boardId: 'b2', title: 'The cart forgets its items', type: 'fix', priority: 'high' }));
    expect(transfer).toHaveBeenCalledWith('t-new', { machineId: 'd1' });
    /* nothing of the Work view moved: its draft is as it was, and it did not switch to the new ticket */
    expect(useWorkStore.getState().draft.title).toBe('Half written in the Work view');
    expect(useWorkStore.getState().selectedTicketId).not.toBe('t-new');
  });

  it('with no desk on the floor, the ticket lands in Inbound; Cancel closes without creating anything', async () => {
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    expect(screen.getByText(/lands in Inbound/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(createTicket).not.toHaveBeenCalled();
    cleanup();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('Anything');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(transfer).toHaveBeenCalledWith('t-new', {}));
  });

  it('offers what the Work view offers: a link is recognised, and the sources can be browsed, on the desk\'s own draft', () => {
    render(<FactoryDeskForm desk={desk} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    fireEvent.change(entry(), { target: { value: 'https://github.com/acme/web/issues/12' } });
    expect(screen.getByText(/use as plain text/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Browse a source' })).toBeTruthy();
    expect(useWorkStore.getState().draft.title).toBe('Half written in the Work view');
  });
});

/* the floor of the spec's recette: a desk that imposes nothing, one that imposes a type and a priority, one that imposes a board, one whose board is gone */
const standard: DeskSpec = { id: 'ds', kind: 'desk', x: 0, y: 0, w: 3, h: 2, name: 'Desk Standard' };
const bug: DeskSpec = { id: 'db', kind: 'desk', x: 4, y: 0, w: 3, h: 2, name: 'Bug desk', defaults: { type: 'fix', priority: 'high' } };
const beta: DeskSpec = { id: 'dbeta', kind: 'desk', x: 8, y: 0, w: 3, h: 2, name: 'Beta desk', defaults: { boardId: 'b2', type: 'build' } };
const ghost: DeskSpec = { id: 'dg', kind: 'desk', x: 12, y: 0, w: 3, h: 2, name: 'Ghost desk', defaults: { boardId: 'gone' } };
const scheduler = { id: 'sc', kind: 'scheduler', x: 0, y: 4, w: 3, h: 3, name: 'Scheduler' };
const floor = (...machines: unknown[]) => useFactoryStore.setState({ layout: { machines } } as never);
const pick = (name: string) => { fireEvent.click(screen.getByRole('button', { name: /^Desk: / })); fireEvent.click(screen.getByRole('menuitem', { name })); };

describe('deskLocks', () => {
  it('imposes only what the desk sets and is one of Fleex\'s: a board that is gone imposes nothing', () => {
    expect(deskLocks(bug, ['b1', 'b2'])).toEqual({ type: 'fix', priority: 'high' });
    expect(deskLocks(ghost, ['b1', 'b2'])).toEqual({});
    expect(deskLocks(standard, ['b1'])).toEqual({});
    expect(deskLocks(null, ['b1'])).toEqual({});
  });
});

describe('FactoryDeskForm — choosing the desk', () => {
  it('lists the desks of the floor only, and the ticket is born at the desk chosen at Start, with what it imposes', async () => {
    floor(standard, scheduler, bug);
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={standard} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('test desk');
    expect(screen.getByText('DESK')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Desk: Desk Standard' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Desk Standard', 'Bug desk']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bug desk' }));
    /* type and priority are the desk's, locked; the board is left to the form */
    expect(screen.getByLabelText('Type set by the desk').textContent).toContain('Fix');
    expect(screen.getByLabelText('Priority set by the desk').textContent).toContain('High');
    expect(screen.queryByTitle('Click to change type')).toBeNull();
    expect(screen.getByTitle('Click to change board')).toBeTruthy();
    expect(screen.getByText(/born at Bug desk/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createTicket).toHaveBeenCalledWith(expect.objectContaining({ type: 'fix', priority: 'high' }));
    expect(transfer).toHaveBeenCalledWith('t-new', { machineId: 'db' });
  });

  it('leaving a desk for one that imposes nothing keeps the values, editable again', () => {
    floor(bug, standard);
    render(<FactoryDeskForm desk={bug} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    pick('Desk Standard');
    expect(screen.queryByLabelText(/set by the desk/)).toBeNull();
    expect(screen.getByTitle('Click to change type').textContent).toBe('Fix');
    expect(screen.getByTitle(/^Priority: High/)).toBeTruthy();
  });

  it('a desk that imposes a board locks it; one whose board is gone does not', () => {
    floor(standard, beta, ghost);
    render(<FactoryDeskForm desk={beta} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    expect(screen.getByLabelText('Board set by the desk').textContent).toContain('Beta');
    expect(screen.getByLabelText('Type set by the desk').textContent).toContain('Build');
    expect(screen.getByTitle(/^Priority: /)).toBeTruthy();
    pick('Ghost desk');
    expect(screen.queryByLabelText('Board set by the desk')).toBeNull();
    /* not locked, and the board stays the one it was */
    expect(screen.getByTitle('Click to change board').textContent).toContain('Beta');
  });

  it('with one desk, the desk is a label without a menu, and its locks still hold', () => {
    floor(bug, scheduler);
    render(<FactoryDeskForm desk={bug} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    expect(screen.getByText('DESK')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Desk: / })).toBeNull();
    expect(screen.getByText('Bug desk')).toBeTruthy();
    expect(screen.getByLabelText('Type set by the desk')).toBeTruthy();
  });

  it('with no desk on the floor, there is no DESK cell and nothing is locked', () => {
    floor(scheduler);
    render(<FactoryDeskForm desk={null} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    expect(screen.queryByText('DESK')).toBeNull();
    expect(screen.queryByLabelText(/set by the desk/)).toBeNull();
    expect(screen.getByText(/lands in Inbound/)).toBeTruthy();
  });

  it('starting over keeps the desk chosen and what it imposes', () => {
    floor(standard, bug);
    render(<FactoryDeskForm desk={standard} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    pick('Bug desk');
    fireEvent.click(screen.getByRole('button', { name: '← Start over' }));
    name('y');
    expect(screen.getByRole('button', { name: 'Desk: Bug desk' })).toBeTruthy();
    expect(screen.getByLabelText('Type set by the desk').textContent).toContain('Fix');
  });

  it('when the chosen desk leaves the floor, it asks for another: Start waits and nothing is locked', () => {
    floor(standard, bug);
    render(<FactoryDeskForm desk={bug} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    act(() => floor(standard));
    expect(screen.getByRole('button', { name: 'Desk: Choose a desk' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText(/set by the desk/)).toBeNull();
    pick('Desk Standard');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('useDeskDraft', () => {
  it('a desk that brings another board empties the epics, and keeps the repos', () => {
    floor(standard, beta);
    const { result } = renderHook(() => useDeskDraft(standard, vi.fn(), true));
    act(() => result.current.draftState.update({ boardId: 'b1', epicIds: ['e1'], repoKeys: ['acme/web'] }));
    act(() => result.current.draftState.desk!.select('dbeta'));
    expect(result.current.draftState.draft).toMatchObject({ boardId: 'b2', type: 'build', epicIds: [], repoKeys: ['acme/web'] });
  });

  it('a desk on the same board keeps the epics', () => {
    floor(standard, beta);
    const { result } = renderHook(() => useDeskDraft(standard, vi.fn(), true));
    act(() => result.current.draftState.update({ boardId: 'b2', epicIds: ['e1'] }));
    act(() => result.current.draftState.desk!.select('dbeta'));
    expect(result.current.draftState.draft.epicIds).toEqual(['e1']);
  });
});

describe('MobileFactoryNewTicket', () => {
  it('shows the desk chosen in the + sheet, read only, and locks what it imposes', () => {
    floor(standard, bug);
    render(<MobileFactoryNewTicket desk={bug} onClose={vi.fn()} />);
    name('x');
    expect(screen.getByText('DESK')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Desk: / })).toBeNull();
    expect(screen.getByLabelText('Type set by the desk').textContent).toContain('Fix');
    expect(screen.getByLabelText('Priority set by the desk').textContent).toContain('High');
  });
});
