/**
 * An item reads as a ticket does: what brought it in first (the mail), then what each station said, dated, with what
 * it delivered under it; what is known of it on the side. Its card, at the first click, opens on the mail.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react';
import { FactoryItemPopup } from './FactoryItemPopup';
import { FactoryItemPeek } from './FactoryItemPeek';
import { useFactoryStore } from './factoryStore';
import { fullDate } from './format';
import type { FactoryRun, FactorySnapshot, FactoryTicket, MachineSpec } from './types';

const itemRuns = vi.fn(async (): Promise<FactoryRun[]> => []);
const itemBody = vi.fn(async () => ({ text: 'Hello Olivier,\nla facture', html: null, kept: true }));
vi.mock('./factoryApi', () => ({ factoryApi: { itemRuns: () => itemRuns(), itemBody: () => itemBody() } }));
const openOverlay = vi.fn();
vi.mock('../stores/uiStore', () => ({ useUIStore: (pick: (s: unknown) => unknown) => pick({ openDeliverableOverlay: openOverlay }) }));
vi.mock('../services/api', async (orig) => ({ ...(await orig<typeof import('../services/api')>()), fetchModels: vi.fn(async () => ({ models: [], fallback: true })), fetchDeliverable: vi.fn(async (id: string) => ({ id, title: `Report ${id}`, type: 'report' })) }));

const action: MachineSpec = { id: 'act', kind: 'station', x: 1, y: 1, w: 5, h: 4, name: 'Action', exec: 'human_gate', outcomes: ['creer', 'non'], cap: 8 };
const MAIL_AT = '2026-12-03T14:36:00.000Z';
const mail = (fields: Record<string, string | string[] | boolean>, over: Partial<FactoryTicket> = {}): FactoryTicket => ({
  ticketId: 'i1', machineId: 'act', x: 0, y: 0, phase: 'review', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '2026-12-07T08:00:00.000Z', runId: null, note: '', handedAt: '',
  info: { id: 'i1', displayId: 0, title: 'Facture Tech.Rocks', type: 'src:gmail', priority: 'none', status: 'todo', tags: ['tri.voie:a-lire', 'source:gmail'], boardId: '', complexity: null, favorite: false },
  item: { source: 'gmail', author: 'Alexandra <alexandra@tech.rocks>', excerpt: 'Hello Olivier', url: 'https://mail.google.com/x', messages: 1, lastActivityAt: MAIL_AT, fields },
  ...over,
} as FactoryTicket);
const run = (id: string, machineName: string, startedAt: string, over: Partial<FactoryRun> = {}): FactoryRun =>
  ({ id, ticketId: 'i1', machineId: id, machineName, executor: 'agent', status: 'completed', outcome: 'ok', executionId: null, error: null, startedAt, finishedAt: startedAt, reply: `${machineName} said`, ...over });

function seed(t: FactoryTicket) {
  const layout = { version: 2, w: 30, h: 12, machines: [action] };
  const snapshot: FactorySnapshot = { floor: { id: 'f', name: 'Floor', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets: [t], arms: [], runsLastHour: 0, running: 0, serverTime: '2026-12-07T10:00:00.000Z' };
  const acts = { editItem: vi.fn(async () => {}), resolve: vi.fn(async () => true), archiveItem: vi.fn(async () => {}) };
  useFactoryStore.setState({ enabled: true, snapshot, layout, ...acts } as never);
  return acts;
}

afterEach(() => { cleanup(); });
beforeEach(() => { vi.clearAllMocks(); });

describe('an item, opened', () => {
  it('starts its thread with the mail: subject, from, to, cc, date, then its text', async () => {
    seed(mail({ to: 'Olivier <olivier@x.com>', cc: 'Compta <compta@x.com>', labels: ['INBOX'] }));
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    const thread = screen.getByRole('feed', { name: 'Thread' });
    const first = thread.firstElementChild as HTMLElement;
    expect(first.getAttribute('aria-label')).toBe('The mail');                          // nothing above what brought it in
    expect(first.textContent).toContain('Facture Tech.Rocks');
    expect(first.textContent).toContain('FromAlexandra <alexandra@tech.rocks>');
    expect(first.textContent).toContain('ToOlivier <olivier@x.com>');
    expect(first.textContent).toContain('CcCompta <compta@x.com>');
    expect(first.textContent).toContain(`Date${fullDate(MAIL_AT)}`);
    expect(await within(first).findByLabelText('Its text')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Delivered' })).toBeNull();             // no band above the thread any more
  });

  it('leaves out a line that has no value: no Cc on a mail sent to one person, no To nor Cc off Gmail', () => {
    seed(mail({ to: 'Olivier <olivier@x.com>' }));
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    expect(screen.getByRole('article', { name: 'The mail' }).textContent).not.toContain('Cc');
    cleanup();
    const t = mail({ channel: '#ops' });
    seed({ ...t, item: { ...t.item!, source: 'slack' } });
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    const head = screen.getByRole('article', { name: 'The message' }).textContent!;
    expect(head).not.toMatch(/\bTo\b|\bCc\b/);
    expect(screen.getByRole('complementary', { name: 'About the item' }).textContent).toContain('Date');
  });

  it('lists what each station said under the mail, the oldest first, dated, each deliverable under the visit that made it', async () => {
    itemRuns.mockResolvedValue([
      run('r3', 'Tri', '2026-12-03T15:10:00.000Z'),
      run('r1', 'Gmail Dispatch', '2026-12-03T14:40:00.000Z', { deliverableId: 'd1' }),
      run('r2', 'Gmail Action Kind', '2026-12-03T14:50:00.000Z'),
    ]);
    seed(mail({}));
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    await screen.findByRole('article', { name: 'Tri said' });
    const thread = screen.getByRole('feed', { name: 'Thread' });
    const said = within(thread).getAllByRole('article').map((a) => a.getAttribute('aria-label'));
    expect(said).toEqual(['The mail', 'Gmail Dispatch said', 'Gmail Action Kind said', 'Tri said']);
    /* each visit dated, its full date on hover */
    const when = within(screen.getByRole('article', { name: 'Tri said' })).getByText((_, el) => el?.tagName === 'TIME');
    expect(when.getAttribute('title')).toBe(fullDate('2026-12-03T15:10:00.000Z'));
    /* the report right under the station that wrote it, and it opens */
    const card = await within(thread).findByRole('group', { name: 'Delivered: Report d1' });
    expect(card.parentElement!.firstElementChild!.getAttribute('aria-label')).toBe('Gmail Dispatch said');
    fireEvent.click(within(card).getByRole('button', { name: 'Open' }));
    expect(openOverlay).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }));
  });

  it('says so when no station has worked on it yet', () => {
    seed(mail({}));
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    expect(screen.getByRole('feed', { name: 'Thread' }).textContent).toContain('No station has worked on it yet.');
  });

  it('points to the source for a thread of several messages, since only the latest is kept', () => {
    const t = mail({});
    seed({ ...t, item: { ...t.item!, messages: 3 } });
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    expect(screen.getByRole('article', { name: 'The mail' }).textContent).toContain('Latest of 3 messages');
    expect(screen.getByRole('link', { name: 'Open in Gmail for the whole thread' }).getAttribute('href')).toBe('https://mail.google.com/x');
  });

  it('keeps on the side: where it stands, the mail date in full, its tags, its labels; what can be edited folded under Edit', () => {
    const acts = seed(mail({ to: 'Olivier', labels: ['UNREAD', 'INBOX'], attachment: false }));
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    const side = screen.getByRole('complementary', { name: 'About the item' });
    expect(side.textContent).toContain('StatusAction · waiting for your decision, for 2h 00m');
    expect(side.textContent).toContain(`Mail date${fullDate(MAIL_AT)} (3d 19h ago)`);
    expect(side.textContent).toContain('LabelsUNREAD, INBOX');
    expect(side.textContent).toContain('tri.voie:a-lire');
    expect(side.textContent).not.toContain('source:gmail×');                            // the source's own tag is not edited
    const fold = side.querySelector('details')!;
    expect(fold.open).toBe(false);
    /* a title emptied is ignored, a new one is kept */
    const title = within(fold).getByLabelText('Title');
    fireEvent.change(title, { target: { value: '  ' } }); fireEvent.blur(title);
    expect(acts.editItem).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: 'Facture' } }); fireEvent.blur(title);
    expect(acts.editItem).toHaveBeenCalledWith('i1', { title: 'Facture' });
  });
});

describe('an item at the first click', () => {
  it('opens on the mail: source, from and when on top, to and cc, but not its labels nor its attachment', () => {
    seed(mail({ to: 'Olivier', cc: 'Compta', labels: ['INBOX'], attachment: true }));
    render(<FactoryItemPeek itemId="i1" onOpen={vi.fn()} onClose={vi.fn()} />);
    const card = screen.getByRole('dialog', { name: 'Item from Gmail' });
    const when = card.querySelector('time')!;
    expect(when.getAttribute('title')).toBe(fullDate(MAIL_AT));
    expect(when.parentElement!.textContent).toBe(`Gmail · Alexandra <alexandra@tech.rocks> · ${when.textContent}`);
    /* a long « Name <email> » is what gets cut, never the date (QA: « … · toda… ») */
    expect(when.parentElement!.querySelector('.truncate')!.contains(when)).toBe(false);
    expect(when.className).toContain('shrink-0');
    expect(card.textContent).toContain('Action · 1 message');                            // where it stands, under the head
    expect(card.textContent).toContain('To Olivier');
    expect(card.textContent).toContain('Cc Compta');
    expect(card.textContent).not.toContain('Labels');
    expect(card.textContent).not.toContain('Has an attachment');
    /* a gate's outcomes are still there */
    expect(within(card).getByRole('button', { name: 'creer' })).toBeTruthy();
  });

  it('cuts each answer to four lines and dates it: the whole of it is in the popup', async () => {
    itemRuns.mockResolvedValue([run('r1', 'Tri', '2026-12-03T15:10:00.000Z', { reply: Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n\n') })]);
    seed(mail({}));
    render(<FactoryItemPeek itemId="i1" onOpen={vi.fn()} onClose={vi.fn()} />);
    const said = await screen.findByRole('article', { name: 'Tri said' });
    await waitFor(() => expect(said.querySelector('.line-clamp-4')).not.toBeNull());
    expect(said.querySelector('time')!.getAttribute('title')).toBe(fullDate('2026-12-03T15:10:00.000Z'));
  });
});

describe('an item at the first click, what it delivered', () => {
  it('shows each deliverable as a card in its thread, under the visit that made it, and no button for the latest', async () => {
    itemRuns.mockResolvedValue([
      run('r1', 'Rédaction', '2026-12-03T14:40:00.000Z'),
      run('r2', 'Brouillon', '2026-12-03T14:50:00.000Z', { deliverableId: 'd1' }),
      run('r3', 'Envoi', '2026-12-03T15:10:00.000Z', { status: 'running', reply: null, outcome: '' }),
    ]);
    seed(mail({}));
    render(<FactoryItemPeek itemId="i1" onOpen={vi.fn()} onClose={vi.fn()} />);
    const card = await screen.findByRole('group', { name: 'Delivered: Report d1' });
    expect(card.parentElement!.firstElementChild!.getAttribute('aria-label')).toBe('Brouillon said');
    expect(screen.queryByRole('button', { name: /Open delivered/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Open' }));
    expect(openOverlay).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }));
  });
});

describe('an item at the first click, its corner', () => {
  it('opens the item and its source from icons in its corner, not from buttons at its foot', () => {
    seed(mail({}));
    const open = vi.fn(), win = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<FactoryItemPeek itemId="i1" onOpen={open} onClose={vi.fn()} />);
    const corner = screen.getByRole('group', { name: 'Open' });
    fireEvent.click(within(corner).getByRole('button', { name: 'Open the item' }));
    expect(open).toHaveBeenCalled();
    fireEvent.click(within(corner).getByRole('button', { name: 'Open in Gmail' }));
    expect(win).toHaveBeenCalledWith('https://mail.google.com/x', '_blank', 'noopener');
    expect(screen.getAllByRole('button', { name: /^Open/ })).toHaveLength(2);
    /* archived from the console, not from here */
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    win.mockRestore();
  });
});

describe('an item on another floor than the one shown', () => {
  /* the floor shown holds nothing; the item waits at a gate of another floor, as Needs you selects it */
  function seedAway(t: FactoryTicket) {
    const acts = seed(t), shown = useFactoryStore.getState().snapshot!;
    const here: FactorySnapshot = { ...shown, floor: { ...shown.floor, id: 'here', layout: { ...shown.floor.layout, machines: [] } }, tickets: [] };
    useFactoryStore.setState({ snapshot: here, layout: here.floor.layout, floorStates: { f: shown, here } } as never);
    return acts;
  }

  it('offers the decisions of the gate it waits at, in its peek and in its popup, and sends the one picked', () => {
    const acts = seedAway(mail({}));
    render(<FactoryItemPeek itemId="i1" onOpen={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'creer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'non' })).toBeTruthy();
    cleanup();
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'non' }));
    expect(acts.resolve).toHaveBeenCalledWith('i1', 'non', '');
  });
});
