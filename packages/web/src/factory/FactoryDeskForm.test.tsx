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
const transfer = vi.fn(async (_id: string, _target: object, _floor?: string | null) => true);
const loadFloors = vi.fn(async () => {});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useTicketStore.setState({ boards: [board('b1', 'Alpha'), board('b2', 'Beta')], tickets: [], createTicket } as never);
  useWorkStore.getState().updateDraft({ title: 'Half written in the Work view', stage: 'compose', boardId: 'b1' });
  useFactoryStore.setState({ transfer, loadFloors, layout: null, snapshot: null, floorId: 'fhere', floors: [], floorStates: {} } as never);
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
    expect(transfer).toHaveBeenCalledWith('t-new', { machineId: 'd1' }, 'fhere');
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
    expect(transfer).toHaveBeenCalledWith('t-new', { machineId: 'db' }, 'fhere');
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

/*
 * A ticket born on another floor's desk (the user adjusts things on Delivery, and notes a feature for the home floor's
 * intake). The floors of the spec's recette: Accueil (home, position 0, desk Intake), Product (position 1, Feat then
 * Bugs), Delivery (position 2, no desk). The floor shown is the one `floor()` lays out, `fhere`.
 */
describe('FactoryDeskForm — desks of every floor', () => {
  const intake: DeskSpec = { id: 'dint', kind: 'desk', x: 0, y: 0, w: 3, h: 2, name: 'Intake', defaults: { boardId: 'b2', type: 'fix', priority: 'high' } };
  const feat: DeskSpec = { id: 'dfeat', kind: 'desk', x: 0, y: 0, w: 3, h: 2, name: 'Feat' };
  const bugs: DeskSpec = { id: 'dbugs', kind: 'desk', x: 4, y: 0, w: 3, h: 2, name: 'Bugs' };
  const hotfix: DeskSpec = { id: 'dhot', kind: 'desk', x: 0, y: 0, w: 3, h: 2, name: 'Hotfix' };
  const webhook = { id: 'wh', kind: 'webhook', x: 8, y: 0, w: 2, h: 2, name: 'Hook' };
  const info = (id: string, name: string, position: number) => ({ id, name, color: '', position, home: position === 0, machines: 0, tickets: 0, items: 0, running: 0, needs: 0 });
  const state = (id: string, name: string, ...machines: unknown[]) => ({ floor: { id, name, layout: { machines }, settings: {} }, tickets: [], arms: [] });
  /* the floor shown is `fhere`, named and placed as given; the other floors as last read */
  const factory = (here: { name: string; position: number; machines: unknown[] }, ...others: { id: string; name: string; position: number; machines: unknown[] }[]) => useFactoryStore.setState({
    floorId: 'fhere',
    layout: { machines: here.machines },
    floors: [info('fhere', here.name, here.position), ...others.map((o) => info(o.id, o.name, o.position))],
    floorStates: Object.fromEntries(others.map((o) => [o.id, state(o.id, o.name, ...o.machines)])),
  } as never);
  const accueil = { id: 'facc', name: 'Accueil', position: 0, machines: [intake, webhook] };
  const product = { id: 'fprod', name: 'Product', position: 1, machines: [feat, bugs] };
  const menu = () => { fireEvent.click(screen.getByRole('button', { name: /^Desk: / })); return screen.getByRole('menu'); };
  const start = () => fireEvent.click(screen.getByRole('button', { name: 'Start' }));

  it('from a floor without a desk: Inbound is the default and first choice, the other floors\' desks follow under their floor (CA1, CA2)', () => {
    factory({ name: 'Delivery', position: 2, machines: [] }, product, accueil);
    render(<FactoryDeskForm desk={null} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    expect(screen.getByText(/lands in Inbound/)).toBeTruthy();
    name('Ajouter export CSV');
    expect(screen.getByText('DESK')).toBeTruthy();
    /* the floors ordered from the ground up, whatever order they were read in; the webhook is not a desk */
    expect(menu().textContent).toBe('InboundAccueilIntakeProductFeatBugs');
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Inbound', 'Intake', 'Feat', 'Bugs']);
    expect(loadFloors).toHaveBeenCalled();
  });

  it('a desk of another floor reads with its floor, locks what it imposes, and the ticket is handed over on that floor (CA6, CA7, CA8)', async () => {
    factory({ name: 'Delivery', position: 2, machines: [] }, accueil, product);
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('Ajouter export CSV');
    pick('Intake');
    expect(screen.getByRole('button', { name: 'Desk: Intake · Accueil' })).toBeTruthy();
    expect(screen.getByText(/born at Intake · Accueil/)).toBeTruthy();
    expect(screen.getByLabelText('Board set by the desk').textContent).toContain('Beta');
    expect(screen.getByLabelText('Type set by the desk').textContent).toContain('Fix');
    expect(screen.getByLabelText('Priority set by the desk').textContent).toContain('High');
    start();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    /* the floor named is the desk's: the page names the floor it shows on every call, and the desk is not on it */
    expect(transfer).toHaveBeenCalledWith('t-new', { machineId: 'dint' }, 'facc');
    expect(transfer).toHaveBeenCalledTimes(1);
    /* the page stays on the floor it shows */
    expect(useFactoryStore.getState().floorId).toBe('fhere');
  });

  it('back to Inbound: nothing is locked, the values stay, and the ticket lands in the Inbound of the floor shown (CA7, CA9)', async () => {
    factory({ name: 'Delivery', position: 2, machines: [] }, accueil);
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('x');
    pick('Intake');
    pick('Inbound');
    expect(screen.queryByLabelText(/set by the desk/)).toBeNull();
    expect(screen.getByTitle('Click to change type').textContent).toBe('Fix');
    expect(screen.getByText(/lands in Inbound/)).toBeTruthy();
    start();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(transfer).toHaveBeenCalledWith('t-new', {});
  });

  it('from a floor with desks: its desk is the default, no Inbound, its desks first then the others\' (CA3, CA4)', () => {
    factory({ name: 'Product', position: 1, machines: [feat] }, { id: 'fdel', name: 'Delivery', position: 2, machines: [hotfix] }, accueil);
    render(<FactoryDeskForm desk={feat} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    expect(screen.getByRole('button', { name: 'Desk: Feat' })).toBeTruthy();
    expect(menu().textContent).toBe('ProductFeatAccueilIntakeDeliveryHotfix');
  });

  it('only the floor shown has desks: a plain list, no floor heading (CA5)', () => {
    factory({ name: 'Product', position: 1, machines: [feat, bugs] }, { id: 'fdel', name: 'Delivery', position: 2, machines: [] });
    render(<FactoryDeskForm desk={feat} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    expect(menu().textContent).toBe('FeatBugs');
  });

  it('a desk of another floor that is gone asks for another: Start waits (CA11)', () => {
    factory({ name: 'Delivery', position: 2, machines: [] }, accueil, product);
    render(<FactoryDeskForm desk={null} onClose={vi.fn()} onOpenTicket={vi.fn()} />);
    name('x');
    pick('Intake');
    act(() => factory({ name: 'Delivery', position: 2, machines: [] }, { ...accueil, machines: [] }, product));
    expect(screen.getByRole('button', { name: 'Desk: Choose a desk' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
    pick('Feat');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('the desk refuses the ticket: it lands in the Inbound of the floor shown, with a warning, not nowhere (CA12)', async () => {
    factory({ name: 'Delivery', position: 2, machines: [] }, accueil);
    transfer.mockImplementationOnce(async () => false);
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('x');
    pick('Intake');
    start();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(transfer.mock.calls).toEqual([['t-new', { machineId: 'dint' }, 'facc'], ['t-new', {}]]);
  });

  it('no desk on any floor: no DESK cell, the ticket lands in Inbound (CA14)', async () => {
    factory({ name: 'Delivery', position: 2, machines: [scheduler] }, { ...accueil, machines: [webhook] });
    const onClose = vi.fn();
    render(<FactoryDeskForm desk={null} onClose={onClose} onOpenTicket={vi.fn()} />);
    name('x');
    expect(screen.queryByText('DESK')).toBeNull();
    start();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(transfer).toHaveBeenCalledWith('t-new', {});
  });

  it('the phone keeps to the floor shown: the desk chosen in the + sheet, no other floor (CA13)', () => {
    factory({ name: 'Product', position: 1, machines: [feat] }, accueil);
    const { result } = renderHook(() => useDeskDraft(feat, vi.fn(), false));
    expect(result.current.draftState.desk!.options.map((o) => o.name)).toEqual(['Feat']);
    expect(loadFloors).not.toHaveBeenCalled();
  });
});
