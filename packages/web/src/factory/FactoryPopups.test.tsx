/**
 * What the Factory opens over its floor instead of a side panel: a machine's popup (settings, what it holds, what it
 * did) and the floor's own (figures, where tickets stand, safety limits).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { FactoryItemPopup } from './FactoryItemPopup';
import { FactoryMachinePopup, machineKind } from './FactoryMachinePopup';
import { FactoryFloorPopup } from './FactoryFloorPopup';
import { FactoryLimitsPopup } from './FactoryLimits';
import { grainFor, useFactoryStore } from './factoryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { hasPopup } from './types';
import { DEFAULT_MACHINE_SORT } from './machineSort';
import type { FactoryView } from './renderer';
import type { FactorySnapshot, FactoryStats, FactoryTicket, MachineSpec, MachineStats, TicketPhase } from './types';

vi.mock('../components/agents/ModelSelect', () => ({ ModelSelect: ({ value, ariaLabel }: { value: string; ariaLabel: string }) => <output aria-label={ariaLabel}>{value || 'own'}</output> }));
const mailStatus = vi.fn(async () => ({ provider: 'gogcli', installed: true, version: 'v0.47.1', connected: false, account: null, error: 'no token for gmail', setupUrl: 'https://gogcli.sh/quickstart.html' }));
const statsApi = vi.fn(async (..._a: unknown[]): Promise<FactoryStats | null> => null);
vi.mock('./factoryApi', () => ({ factoryApi: { stats: (...a: unknown[]) => statsApi(...a), mailStatus: (...a: unknown[]) => mailStatus(...(a as [])), machineRuns: vi.fn(async () => [{ id: 'r1', ticketId: 't1', machineId: 'dev', machineName: 'Dev', executor: 'agent', status: 'failed', outcome: null, executionId: null, error: 'boom', startedAt: '2026-11-15T09:00:00.000Z', finishedAt: '2026-11-15T09:05:00.000Z' }]) } }));

const dev: MachineSpec = { id: 'dev', kind: 'station', x: 1, y: 1, w: 5, h: 4, name: 'Dev', exec: 'agent', ref: 'builder', mode: 'edit', model: 'some-model', outcomes: ['done', 'blocked'], cap: 2 };
const gate: MachineSpec = { id: 'qa', kind: 'station', x: 8, y: 1, w: 5, h: 4, name: 'Check spec', exec: 'human_gate', outcomes: ['approve', 'reject'], cap: 8 };
const zone: MachineSpec = { id: 'parked', kind: 'zone', x: 1, y: 7, w: 2, h: 2, name: 'Parked', release: 'manual' };
const arm: MachineSpec = { id: 'a1', kind: 'arm', x: 6, y: 2, w: 1, h: 1, dir: 0, when: [] };
const belt: MachineSpec = { id: 'b', kind: 'belt', x: 7, y: 2, w: 1, h: 1, dir: 0 };
const machines = [dev, gate, zone, arm, belt];

const ticket = (id: string, machineId: string, phase: TicketPhase, over: Partial<FactoryTicket> = {}): FactoryTicket =>
  ({ ticketId: id, machineId, info: { id, displayId: 7, title: `Ticket ${id}`, type: 'build', priority: 'medium', status: 'doing', tags: [], boardId: 'b1', complexity: null, favorite: false, blocked: false }, x: 0, y: 0, phase, p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '2026-11-15T09:00:00.000Z', runId: null, note: '', handedAt: '', ...over });
const figures = (machineId: string, name: string, over: Partial<MachineStats> = {}): MachineStats =>
  ({ machineId, name, executor: 'agent', onFloor: true, runs: 14, completed: 11, failed: 2, questions: 1, avgRunMs: 600000, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 18.4, outcomes: { done: 11 }, ...over });
const stats: FactoryStats = { since: '', until: '', days: 7, machines: [figures('dev', 'Dev'), figures('old', 'Old reviewer', { onFloor: false, costUsd: 2 })], totals: { runs: 17, failed: 2, questions: 1, costUsd: 20.4, shipped: 9, avgLeadMs: 7200000, humanMs: 0 } };

function seed(tickets: FactoryTicket[], list: MachineSpec[] = machines) {
  const layout = { version: 2, w: 30, h: 12, machines: list };
  const snapshot: FactorySnapshot = { floor: { id: 'f', name: 'Floor', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets, arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-15T10:00:00.000Z' };
  const acts = { power: vi.fn(async () => {}), setAside: vi.fn(async () => {}), putBack: vi.fn(async () => {}), resolve: vi.fn(async () => {}), release: vi.fn(async () => {}), setSettings: vi.fn(async () => {}), loadStats: vi.fn(async () => {}) };
  useFactoryStore.setState({ enabled: true, snapshot, layout, stats, statsDays: 7, ...acts });
  return acts;
}
/** What the popup asks the floor's view: who takes from a machine, and what stands where. */
const view = { use: () => {}, takersOf: (m: MachineSpec) => (m.id === 'dev' ? [arm] : []), leadsTo: () => gate, at: () => belt } as unknown as FactoryView;
const open = (machineId: string) => {
  const on = { onClose: vi.fn(), onPatch: vi.fn(), onRemove: vi.fn(), onOpenTicket: vi.fn(), onOpenMachine: vi.fn() };
  render(<FactoryMachinePopup machineId={machineId} view={view} {...on} />);
  return on;
};

afterEach(() => { cleanup(); useFactoryStore.setState({ statsScope: null, statsSort: DEFAULT_MACHINE_SORT, floors: [], floorStates: {}, floorId: null } as never); });
beforeEach(() => { vi.clearAllMocks(); window.localStorage.clear(); });
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${name}`) }));

describe('which machines open in a popup', () => {
  it('everything that has something to set or to show, so not a belt nor a bridge', () => {
    expect(machines.filter(hasPopup).map((m) => m.id)).toEqual(['dev', 'qa', 'parked', 'a1']);
    expect([dev, gate, zone, arm].map(machineKind)).toEqual(['Agent station', 'Gate', 'Zone', 'Arm']);
  });
});

describe('<FactoryMachinePopup/>', () => {
  it('an arm can be named: the name is saved when the field is left', () => {
    seed([]);
    const on = open('a1');
    const name = screen.getByLabelText('Name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Splitter' } });
    fireEvent.blur(name);
    expect(on.onPatch).toHaveBeenCalledWith('a1', { name: 'Splitter' });
  });

  it('an exit says what it sets its tickets to, done unless set to cancel them, and the hint follows', () => {
    const out: MachineSpec = { id: 'out', kind: 'exit', x: 20, y: 1, w: 3, h: 3, name: 'Rejected' };
    seed([], [...machines, out]);
    let on = open('out');
    const pick = () => screen.getByLabelText('Sets tickets to') as HTMLSelectElement;
    expect(pick().value).toBe('done');                                   // an exit built before the option: done
    expect(screen.getByRole('region', { name: 'Machine' }).textContent).toContain('is set to done and handed back to plain Fleex.');
    fireEvent.change(pick(), { target: { value: 'cancelled' } });
    expect(on.onPatch).toHaveBeenCalledWith('out', { status: 'cancelled' });
    cleanup();
    seed([], [...machines, { ...out, status: 'cancelled' } as MachineSpec]);
    on = open('out');
    expect(pick().value).toBe('cancelled');
    expect(screen.getByRole('region', { name: 'Machine' }).textContent).toContain('is set to cancelled and handed back to plain Fleex. Items are archived either way.');
    fireEvent.change(pick(), { target: { value: 'done' } });
    expect(on.onPatch).toHaveBeenCalledWith('out', { status: 'done' });
  });

  it('shows a station in tabs: the tickets it holds with what each needs, its settings, and what it did', async () => {
    const acts = seed([ticket('t1', 'dev', 'running'), ticket('t2', 'dev', 'failed', { note: 'boom' })]);
    const on = open('dev');
    const popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Agent station');
    /* a failed run waits on you: the popup opens on what is inside, and says so */
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('Inside');
    expect(popup.textContent).toContain('1 needs you');
    expect(popup.textContent).toContain('2 tickets inside of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Set aside' }));
    expect(acts.setAside).toHaveBeenCalledWith('t1');
    fireEvent.click(screen.getByRole('button', { name: 'Run again' }));
    expect(acts.putBack).toHaveBeenCalledWith('t2');
    fireEvent.click(screen.getByText('Ticket t1'));
    expect(on.onOpenTicket).toHaveBeenCalledWith('t1');
    tab('Setup');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Dev');
    expect((screen.getByLabelText('Persona') as HTMLSelectElement).value).toBe('builder');
    expect(screen.getByLabelText('Model this station runs on').textContent).toBe('some-model');
    tab('Activity');
    expect(popup.textContent).toContain('What it did');
    expect(await screen.findByText('boom')).toBeTruthy();      // the latest runs, with why one failed
  });

  it('saves a setting when its field is left, or when another tab is opened, and stops or starts the station from its plate', () => {
    const acts = seed([]);
    const on = open('dev');
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Build' } });
    expect(on.onPatch).not.toHaveBeenCalled();
    fireEvent.blur(name);
    expect(on.onPatch).toHaveBeenCalledWith('dev', { name: 'Build' });
    fireEvent.click(screen.getByRole('radio', { name: /plan/ }));
    expect(on.onPatch).toHaveBeenLastCalledWith('dev', { mode: 'plan' });
    /* typed, not left: opening another tab keeps it */
    const again = screen.getByLabelText('Name');
    again.focus();
    fireEvent.change(again, { target: { value: 'Builder' } });
    tab('Inside');
    expect(on.onPatch).toHaveBeenLastCalledWith('dev', { name: 'Builder' });
    expect(screen.getByRole('region', { name: 'Machine' }).textContent).toContain('Running');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(acts.power).toHaveBeenCalledWith('dev', false);
    cleanup();
    const stopped = seed([], [{ ...dev, off: true } as MachineSpec, gate, zone, arm, belt]);
    open('dev');
    expect(screen.getByRole('region', { name: 'Machine' }).textContent).toContain('Stopped');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(stopped.power).toHaveBeenCalledWith('dev', true);
  });

  it('leads from a station to the arm that takes each outcome, and removes a machine', () => {
    seed([]);
    const on = open('dev');
    tab('Routing');
    fireEvent.click(screen.getAllByTitle('Open this arm')[0]!);
    expect(on.onOpenMachine).toHaveBeenCalledWith('a1');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(on.onRemove).toHaveBeenCalledWith('dev');
    expect(on.onClose).toHaveBeenCalled();
  });

  it('a gate has no switch and decides from its tickets; a zone releases; an arm has only its rules', () => {
    const acts = seed([ticket('t1', 'qa', 'review'), ticket('t2', 'parked', 'zone')]);
    open('qa');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();                                  // no lamp
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Inside1', 'Setup!', 'Activity']);
    fireEvent.click(screen.getByRole('button', { name: 'reject' }));
    expect(acts.resolve).toHaveBeenCalledWith('t1', 'reject');
    tab('Setup');
    expect(screen.queryByLabelText('Persona')).toBeNull();
    cleanup();
    open('parked');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Inside', 'Setup', 'Activity']);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Setup');        // nothing waits on you there
    tab('Inside');
    fireEvent.click(screen.getByRole('button', { name: 'Release' }));
    expect(acts.release).toHaveBeenCalledWith('t2');
    cleanup();
    open('a1');
    const popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).not.toContain('tickets inside');
    expect(popup.textContent).toContain('Takes a ticket from the tile behind it');
  });

  it('a zone can say its tickets wait for you', () => {
    seed([]);
    const on = open('parked');
    const box = screen.getByRole('checkbox', { name: /Its tickets wait for me/ });
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect(on.onPatch).toHaveBeenLastCalledWith('parked', { needsYou: true });
  });

  it('ticking Run an agent when tickets leave keeps the card open once the server answers with it half written', () => {
    seed([], [{ ...zone, release: 'auto' } as MachineSpec]);
    const onPatch = vi.fn((id: string, patch: Partial<MachineSpec>) => {
      /* the server keeps a half written agent: the layout comes back with it as it was sent */
      const layout = useFactoryStore.getState().layout!;
      const echoed = { ...patch, ...('onRelease' in patch && patch.onRelease ? { onRelease: { persona: '', prompt: '' } } : {}) };
      useFactoryStore.setState({ layout: { ...layout, machines: layout.machines.map((m) => (m.id === id ? { ...m, ...echoed } as MachineSpec : m)) } });
    });
    render(<FactoryMachinePopup machineId="parked" view={view} onClose={vi.fn()} onPatch={onPatch} onRemove={vi.fn()} onOpenTicket={vi.fn()} onOpenMachine={vi.fn()} />);
    expect(screen.queryByLabelText('Persona')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Run an agent when tickets leave/ }));
    expect(onPatch).toHaveBeenLastCalledWith('parked', { onRelease: { persona: '', prompt: '' } });
    expect((screen.getByRole('checkbox', { name: /Run an agent when tickets leave/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText('Persona')).toBeTruthy();
    expect(screen.getByText(/No persona chosen: nothing is let out by itself, and a release fails until it is set/)).toBeTruthy();
  });

  it('the agent card says one run per ticket, or per lot, in every mode', () => {
    for (const release of ['auto', 'manual', 'batch'] as const) {
      seed([], [{ ...zone, release, onRelease: { persona: '', prompt: '' }, ...(release === 'batch' ? { batch: { size: 5 } } : {}) } as MachineSpec]);
      open('parked');
      const box = screen.getByRole('checkbox', { name: /Run an agent when tickets leave/ });
      expect(box.closest('label')!.textContent).toMatch(release === 'batch' ? /one run per lot/i : /one run per ticket/i);
      expect(!!screen.queryByText('Opening hours')).toBe(release !== 'manual');
      expect(!!screen.queryByText('A lot forms')).toBe(release === 'batch');
      expect(screen.getByText(release === 'batch' ? /No persona chosen: no lot forms until it is set/ : release === 'manual' ? /No persona chosen: a release fails until it is set/ : /nothing is let out by itself, and a release fails/)).toBeTruthy();
      cleanup();
    }
  });

  it('a ticket whose run on its way out failed can be run again or let out', () => {
    seed([ticket('t3', 'parked', 'zone', { releaseRun: { status: 'failed', attempts: 3, error: 'persona not found' } }), ticket('t4', 'parked', 'zone', { releaseRun: { status: 'running', attempts: 1, error: null } })], [{ ...zone, release: 'auto', onRelease: { persona: 'p', prompt: 'x' } } as MachineSpec]);
    const releaseRun = vi.fn(async () => {});
    useFactoryStore.setState({ releaseRun });
    open('parked');
    tab('Inside');
    const list = screen.getByRole('list');
    expect(list.textContent).toContain('persona not found');
    expect(list.textContent).toMatch(/agent running/i);
    expect(screen.queryByRole('button', { name: 'Release' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Release all/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(releaseRun).toHaveBeenLastCalledWith('t3', 'retry');
    /* Let it out on both: the failed one, and the one whose agent runs (which is stopped) */
    const out = screen.getAllByRole('button', { name: 'Let it out' });
    expect(out).toHaveLength(2);
    fireEvent.click(out[0]!);
    expect(releaseRun).toHaveBeenLastCalledWith('t3', 'skip');
    fireEvent.click(out[1]!);
    expect(releaseRun).toHaveBeenLastCalledWith('t4', 'skip');
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
  });

  it('gives an arm a colour: its own unless one of the sixteen, or any colour of the wheel, is picked', () => {
    seed([]);
    const on = open('a1'), colours = screen.getByRole('radiogroup', { name: 'Arm colour' });
    expect(within(colours).getAllByRole('radio')).toHaveLength(18);          // automatic, the palette, and the wheel
    expect(within(colours).getByRole('radio', { name: /Automatic/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(colours).getByRole('radio', { name: 'Red' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('a1', { color: '#ef4444' });
    cleanup();
    /* one that has a colour says which, and goes back to its own */
    seed([], [dev, { ...arm, color: '#ef4444' } as MachineSpec]);
    const again = open('a1'), picked = screen.getByRole('radiogroup', { name: 'Arm colour' });
    expect(within(picked).getByRole('radio', { name: 'Red' }).getAttribute('aria-checked')).toBe('true');
    expect(within(picked).getByRole('radio', { name: /Automatic/ }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(within(picked).getByRole('radio', { name: /Automatic/ }));
    expect(again.onPatch).toHaveBeenLastCalledWith('a1', { color: undefined });
    cleanup();
    /* any colour from the wheel: saved when the wheel closes, and shown selected on its own swatch */
    seed([], [dev, { ...arm, color: '#123abc' } as MachineSpec]);
    const wheel = open('a1'), custom = screen.getByRole('radiogroup', { name: 'Arm colour' });
    expect(within(custom).getByRole('radio', { name: 'Any colour' }).getAttribute('aria-checked')).toBe('true');
    const input = custom.querySelector('input[type="color"]') as HTMLInputElement;
    fireEvent.input(input, { target: { value: '#ABCDEF' } });
    expect(wheel.onPatch).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '#ABCDEF' } });
    expect(wheel.onPatch).toHaveBeenLastCalledWith('a1', { color: '#abcdef' });
  });

  it('sets up an intake in two parts: what every intake has, then rules on its source\'s own fields only', () => {
    const slack: MachineSpec = { id: 'in', kind: 'intake', x: 20, y: 1, w: 3, h: 2, name: '', source: 'slack', quietSec: 120, rules: [{ field: 'channel', op: 'is', value: '#ops', keep: true }] };
    seed([], [dev, slack]);
    const onNewItem = vi.fn(), on = { onClose: vi.fn(), onPatch: vi.fn(), onRemove: vi.fn(), onOpenTicket: vi.fn(), onOpenMachine: vi.fn() };
    render(<FactoryMachinePopup machineId="in" view={view} {...on} onNewItem={onNewItem} />);
    const popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Every source');
    expect(popup.textContent).toContain('Slack only');
    /* no rule on who it is from or what it says: only on Slack's own fields */
    expect(screen.queryByLabelText('Way', { selector: '#f-common-0-way' })).toBeNull();
    expect((screen.getByLabelText('Way', { selector: '#f-own-0-way' }) as HTMLSelectElement).value).toBe('keep');
    expect([...(screen.getByLabelText('Field', { selector: '#f-own-0-field' }) as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Channel', 'Kind', 'From a bot']);
    fireEvent.change(screen.getByLabelText('Field', { selector: '#f-own-0-field' }), { target: { value: 'kind' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('in', { rules: [{ field: 'kind', op: 'is', value: 'dm', keep: true }], drop: undefined });
    /* a new rule on a text field starts empty, whatever field it is on */
    fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('in', { rules: [{ field: 'channel', op: 'is', value: '#ops', keep: true }, { field: 'channel', op: 'contains', value: '' }], drop: undefined });
    /* making an item by hand is a popup of its own */
    expect(screen.queryByLabelText('Title')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New item…' }));
    expect(onNewItem).toHaveBeenCalledWith('in');
  });

  it('sets up a Gmail intake: gogcli required, its search and interval instead of rules, its last pull, and the order its peers are served in', async () => {
    const urgent: MachineSpec = { id: 'urgent', kind: 'intake', x: 20, y: 1, w: 3, h: 2, name: 'Urgent', source: 'gmail', priority: 1, query: 'label:urgent' };
    const internal: MachineSpec = { id: 'internal', kind: 'intake', x: 20, y: 5, w: 3, h: 2, name: 'Internal', source: 'gmail', priority: 2, query: 'from:@acme.com', everySec: 900 };
    seed([], [dev, urgent, internal]);
    const setLayout = vi.fn(async () => {}), pullIntake = vi.fn(async () => ({ pulled: 3, new: 2, updated: 1, moved: 0, error: null }));
    const snap = useFactoryStore.getState().snapshot!;
    useFactoryStore.setState({ setLayout, pullIntake, snapshot: { ...snap, intakes: { internal: { dropped: 0, pulledAt: '2026-11-15T09:55:00.000Z', pullError: null } } } } as never);
    const on = open('internal'), popup = screen.getByRole('region', { name: 'Machine' });
    expect(await screen.findByTestId('mail-setup')).toBeTruthy();
    expect(popup.textContent).toContain('gogcli required');
    expect(popup.textContent).toContain('--services gmail --gmail-scope readonly');
    expect(popup.textContent).toContain('no token for gmail');
    /* no rules: the search is the filter */
    expect(screen.queryByRole('button', { name: 'Add a rule' })).toBeNull();
    expect((screen.getByLabelText('Gmail search') as HTMLInputElement).value).toBe('from:@acme.com');
    expect((screen.getByLabelText('Pulls every') as HTMLSelectElement).value).toBe('900');
    expect(popup.textContent).toContain('Last pull 5m ago');
    fireEvent.change(screen.getByLabelText('Pulls every'), { target: { value: '60' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('internal', { everySec: 60 });
    expect(popup.textContent).toContain('Served 2nd of 2 Gmail intakes');
    fireEvent.click(screen.getByRole('button', { name: 'Earlier' }));
    expect(setLayout).toHaveBeenCalledTimes(1);
    const saved = (setLayout.mock.calls[0] as unknown as [{ machines: MachineSpec[] }])[0].machines;
    expect(saved.filter((m) => m.kind === 'intake').map((m) => [m.id, (m as { priority?: number }).priority])).toEqual([['urgent', 2], ['internal', 1]]);
    fireEvent.click(screen.getByRole('button', { name: 'Pull now' }));
    expect(pullIntake).toHaveBeenCalledWith('internal');
  });

  it('an item opens in a popup: its source\'s fields read on the side and edited under Edit; its tags; the raw item in a popup of its own', () => {
    const slack: MachineSpec = { id: 'in', kind: 'intake', x: 20, y: 1, w: 3, h: 2, name: '', source: 'slack' };
    const item = ticket('i1', 'in', 'zone', { info: { id: 'i1', displayId: 0, title: 'Cart broken', type: 'src:slack', priority: 'none', status: 'todo', tags: ['team:shop', 'source:slack'], boardId: '', complexity: null, favorite: false },
      item: { source: 'slack', author: 'Ana', excerpt: 'It forgets its items', url: 'https://x.slack.com/a', messages: 2, lastActivityAt: '2026-11-15T09:00:00.000Z', fields: { channel: '#ops', kind: 'mention' } } });
    seed([item], [dev, slack]);
    const editItem = vi.fn(async () => {});
    useFactoryStore.setState({ editItem } as never);
    render(<FactoryItemPopup itemId="i1" onClose={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Item' });
    expect(popup.textContent).toContain('Slack item');
    expect(popup.textContent).toContain('Slack only');
    expect((screen.getByLabelText('Channel') as HTMLInputElement).value).toBe('#ops');
    expect(popup.textContent).toContain('team:shop');
    expect(popup.textContent).not.toContain('source:slack"');                // the source's own tag is not edited
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'dm' } });
    expect(editItem).toHaveBeenLastCalledWith('i1', { fields: { channel: '#ops', kind: 'dm' } });
    /* the raw item is never in the way: it opens in a popup of its own */
    expect(popup.textContent).not.toContain('"channel": "#ops"');
    fireEvent.click(screen.getByRole('button', { name: 'As the Factory holds it' }));
    expect(screen.getByRole('region', { name: 'Item as the Factory holds it' }).textContent).toContain('"excerpt": "It forgets its items"');
  });

  it('an item a gate waits on ends its thread with the gate\'s outcomes and a reason to send with them; one set aside, with Run again; nothing to decide, nothing', () => {
    const mail = (phase: TicketPhase) => ticket('i2', 'qa', phase, { info: { id: 'i2', displayId: 0, title: 'Re: bot blocking', type: 'src:gmail', priority: 'none', status: 'todo', tags: ['source:gmail'], boardId: '', complexity: null, favorite: false },
      item: { source: 'gmail', author: 'Fred', excerpt: 'Hi', url: null, messages: 1, lastActivityAt: '2026-11-15T09:00:00.000Z', fields: {} } });
    const acts = seed([mail('review')]);
    render(<FactoryItemPopup itemId="i2" onClose={vi.fn()} />);
    const decide = screen.getByRole('region', { name: 'Decide' });
    expect(decide.textContent).toContain('Check spec waits for your decision');
    /* a reason goes with the decision, as a ticket's does: the next station reads it */
    fireEvent.change(within(decide).getByRole('textbox'), { target: { value: 'Reformule plus court,\n**sans** le numéro' } });
    fireEvent.click(within(decide).getByRole('button', { name: 'reject' }));
    expect(acts.resolve).toHaveBeenCalledWith('i2', 'reject', 'Reformule plus court,\n**sans** le numéro');
    cleanup();
    const set = seed([mail('failed')]);
    render(<FactoryItemPopup itemId="i2" onClose={vi.fn()} />);
    fireEvent.click(within(screen.getByRole('region', { name: 'Decide' })).getByRole('button', { name: 'Run again' }));
    expect(set.putBack).toHaveBeenCalledWith('i2');
    cleanup();
    seed([mail('running')]);
    render(<FactoryItemPopup itemId="i2" onClose={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Decide' })).toBeNull();
  });

  it('sets up a teleporter: its name, which of the two it is, where a departure leads, its colour', () => {
    const go: MachineSpec = { id: 'go', kind: 'teleporter', x: 20, y: 1, w: 1, h: 1, name: 'goto bugfix', role: 'departure' };
    const land: MachineSpec = { id: 'land', kind: 'teleporter', x: 25, y: 1, w: 1, h: 1, name: 'entrypoint bugfix', role: 'arrival', color: '#f472b6' };
    seed([ticket('t1', 'land', 'port')], [dev, go, land]);
    const on = open('go'), popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Departure teleporter');
    expect(popup.textContent).toContain('No destination');                                  // it leads nowhere yet, and says so
    expect(screen.getByRole('radio', { name: 'Departure' }).getAttribute('aria-checked')).toBe('true');
    /* the arrivals of the floor are what it can lead to */
    const to = screen.getByLabelText('Destination') as HTMLSelectElement;
    expect([...to.options].map((o) => o.textContent)).toEqual(['choose an arrival', 'entrypoint bugfix']);
    fireEvent.change(to, { target: { value: 'land' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('go', { to: 'land' });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Teleporter colour' })).getByRole('radio', { name: 'Red' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('go', { color: '#ef4444' });
    fireEvent.click(screen.getByRole('radio', { name: 'Arrival' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('go', { role: 'arrival', to: undefined });  // an arrival leads nowhere
    cleanup();
    /* once it leads somewhere it says what waiting means, and opens its arrival */
    seed([ticket('t1', 'land', 'port'), ticket('t2', 'go', 'port')], [dev, { ...go, to: 'land' } as MachineSpec, land]);
    const led = open('go');
    expect(screen.getByRole('region', { name: 'Machine' }).textContent).toContain('entrypoint bugfix holds a ticket: this one keeps its own and waits');
    fireEvent.click(screen.getByRole('button', { name: 'Open entrypoint bugfix' }));
    expect(led.onOpenMachine).toHaveBeenCalledWith('land');
    cleanup();
    /* an arrival has no destination: it lists the departures that lead to it, and says what it holds */
    const there = open('land'), arrival = screen.getByRole('region', { name: 'Machine' });
    expect(arrival.textContent).toContain('Arrival teleporter');
    expect(screen.queryByLabelText('Destination')).toBeNull();
    expect(arrival.textContent).toContain('Holds #7 Ticket t1');
    fireEvent.click(screen.getByRole('button', { name: 'goto bugfix' }));
    expect(there.onOpenMachine).toHaveBeenCalledWith('go');
  });

  it('sets up a gantry: its steps, a toolbox to add one, saved once a step is complete', () => {
    const g: MachineSpec = { id: 'g', kind: 'belt', x: 20, y: 1, w: 1, h: 1, dir: 0, set: [{ field: 'priority', value: 'high' }] };
    seed([], [dev, g]);
    const on = open('g'), popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Set gantry');
    expect(within(screen.getByRole('radiogroup', { name: 'Priority to set' })).getByRole('radio', { checked: true }).textContent).toBe('high');
    expect(popup.textContent).toContain('priority → high');                             // the plate, as it reads on the floor
    /* a tag step has nothing to set at first: it is not saved until it has */
    fireEvent.click(screen.getByRole('button', { name: 'Add Tag' }));
    expect(on.onPatch).not.toHaveBeenCalled();
    const step = within(screen.getByRole('group', { name: 'Operation 2' }));
    fireEvent.click(step.getByRole('radio', { name: 'add 1 to key' }));
    const value = step.getByRole('textbox');
    fireEvent.change(value, { target: { value: 'passes' } }); fireEvent.blur(value);
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: [{ field: 'priority', value: 'high' }, { field: 'tag', op: 'inc', value: 'passes' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Move operation 2 earlier' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: [{ field: 'tag', op: 'inc', value: 'passes' }, { field: 'priority', value: 'high' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove operation 2' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: [{ field: 'tag', op: 'inc', value: 'passes' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the gantry' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: undefined });
  });

  it('links and unlinks a repository from a gantry, picked among those Fleex knows', () => {
    const g: MachineSpec = { id: 'g', kind: 'belt', x: 20, y: 1, w: 1, h: 1, dir: 0, set: [] };
    seed([], [dev, g]);
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, resolvedRepositories: ['acme/api', 'acme/front'] } }) as never);
    const on = open('g');
    fireEvent.click(screen.getByRole('button', { name: 'Add Repository' }));
    expect(on.onPatch).not.toHaveBeenCalled();                                            // no repository chosen yet
    const step = within(screen.getByRole('group', { name: 'Operation 1' }));
    fireEvent.change(step.getByLabelText('Repository'), { target: { value: 'acme/front' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: [{ field: 'repo', op: 'add', value: 'acme/front' }] });
    fireEvent.click(step.getByRole('radio', { name: 'unlink' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: [{ field: 'repo', op: 'remove', value: 'acme/front' }] });
  });

  it('sets up a toll in one popup: what it sets, what it rejects, and to which side', () => {
    const t: MachineSpec = { id: 'g', kind: 'belt', x: 20, y: 1, w: 1, h: 1, dir: 0, set: [{ field: 'tag', op: 'inc', value: 'passes' }], toll: { when: [{ field: 'tagkey', op: 'gt', values: ['passes', '3'] }], out: 1 } };
    seed([], [dev, t]);
    const on = open('g'), popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Toll');
    expect(popup.textContent).toContain('Then rejects the ticket when');
    expect((within(screen.getByRole('group', { name: 'Operation 1' })).getByRole('textbox') as HTMLInputElement).value).toBe('passes');
    /* the two sides across the belt, and nothing else */
    const out = screen.getByRole('radiogroup', { name: 'Rejects to' });
    expect(within(out).getAllByRole('radio').map((r) => r.textContent?.slice(1, 6))).toEqual(['north', 'south']);
    fireEvent.click(within(out).getByRole('radio', { name: /north/ }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { toll: { when: [{ field: 'tagkey', op: 'gt', values: ['passes', '3'] }], out: 3 } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove condition 1' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { toll: { when: [], out: 1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the toll' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('g', { set: undefined, toll: undefined });
  });

  it('sets up a script station: what runs on a ticket and on an item, lines that choose where they run, variables to click', () => {
    const sc: MachineSpec = { id: 'sc', kind: 'station', x: 20, y: 1, w: 5, h: 4, name: 'On arrival', exec: 'script', outcomes: ['ok', 'ko'], cap: 2, script: { lines: [], missing: 'ignore', onFail: 'all' } };
    seed([], [dev, sc]);
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, namedActions: [{ name: 'test' }, { name: 'lint' }], resolvedRepositories: ['acme/api', 'acme/front'] } }) as never);
    const on = open('sc'), popup = screen.getByRole('region', { name: 'Machine' });
    expect(popup.textContent).toContain('Script station');
    expect(screen.queryByLabelText('Persona')).toBeNull();                                  // it runs no agent
    /* nothing yet: on a ticket as on an item, it would leave by "ko" */
    const runs = screen.getByLabelText('What runs');
    expect(runs.textContent!.match(/Nothing: it leaves by "ko"/g)).toHaveLength(2);
    /* a new line runs in the workspace */
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    const where = screen.getByLabelText('Where it runs') as HTMLSelectElement;
    expect(where.value).toBe('workspace');
    expect([...where.options].map((o) => o.textContent)).toEqual(["Workspace: the ticket's, or the item's folder", 'Every repository of the ticket', 'acme/api only', 'acme/front only']);
    const command = within(screen.getByRole('group', { name: 'Line 1' })).getByRole('textbox');
    fireEvent.focus(command);
    fireEvent.change(command, { target: { value: 'gog gmail archive' } }); fireEvent.blur(command);
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { script: { lines: [{ target: 'workspace', kind: 'command', value: 'gog gmail archive' }], missing: 'ignore', onFail: 'all' }, outcomes: ['ok', 'ko'] });
    /* a variable, clicked, goes in quoted */
    fireEvent.click(screen.getByRole('button', { name: '$FLEEX_ITEM_KEY' }));
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { script: { lines: [{ target: 'workspace', kind: 'command', value: 'gog gmail archive "$FLEEX_ITEM_KEY"' }], missing: 'ignore', onFail: 'all' }, outcomes: ['ok', 'ko'] });
    expect(runs.textContent).toContain('in its folder: gog gmail archive "$FLEEX_ITEM_KEY"');
    /* moved to every repository: an item would run nothing, and the summary says why */
    fireEvent.change(screen.getByLabelText('Where it runs'), { target: { value: '*' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { script: { lines: [{ target: '*', kind: 'command', value: 'gog gmail archive "$FLEEX_ITEM_KEY"' }], missing: 'ignore', onFail: 'all' }, outcomes: ['ok', 'ko'] });
    expect(runs.textContent).toContain('a line for a repository does not run for it');
    /* folded away: a ticket's default action, and what to do when something goes wrong */
    const action = screen.getByLabelText('Default action, run in every repository with no line of its own') as HTMLSelectElement;
    expect([...action.options].map((o) => o.textContent)).toEqual(['none', 'test', 'lint']);
    fireEvent.change(screen.getByLabelText('A repository it has nothing to run for'), { target: { value: 'own' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { script: { lines: [], missing: 'own', onFail: 'all' }, outcomes: ['ok', 'ko', 'unconfigured'] });
  });

  it('gives a station or a dock an odd size, and says the size it was built with', () => {
    const old: MachineSpec = { ...dev, id: 'old', h: 4 } as MachineSpec;
    const desk: MachineSpec = { id: 'dk', kind: 'desk', x: 20, y: 10, w: 3, h: 2, name: 'Desk' } as MachineSpec;
    seed([], [old, desk]);
    const on = open('old');
    const size = screen.getByLabelText('Size') as HTMLSelectElement;
    expect([...size.options].map((o) => o.textContent)).toEqual(['5 × 5', '5 × 3', '7 × 5', '5 × 4 (as built)']);
    expect(size.value).toBe('5x4');
    fireEvent.change(size, { target: { value: '5x5' } });
    expect(on.onPatch).toHaveBeenLastCalledWith('old', { w: 5, h: 5 });
    cleanup();
    const onDesk = open('dk');
    expect([...(screen.getByLabelText('Size') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['3 × 3', '3 × 2 (as built)']);
    fireEvent.change(screen.getByLabelText('Size'), { target: { value: '3x3' } });
    expect(onDesk.onPatch).toHaveBeenLastCalledWith('dk', { w: 3, h: 3 });
  });

  it('closes when its machine is no longer on the floor', () => {
    seed([]);
    const on = open('gone');
    expect(on.onClose).toHaveBeenCalled();
  });
});

describe('<FactoryFloorPopup/>', () => {
  it('each machine of the table carries the icon of its kind: that of the machine on the floor, else of what it ran', async () => {
    seed([]);
    useFactoryStore.setState({ stats: { ...stats, machines: [figures('dev', 'Dev'), figures('qa', 'Check spec', { executor: 'human_gate' }), figures('old', 'Old splitter', { onFloor: false, executor: 'split' })] } });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    await within(popup).findByText(/Old splitter/);
    const icon = (name: string) => within(popup).getByText(new RegExp(`^${name}`)).closest('td')!.querySelector('[data-icon]')?.getAttribute('data-icon');
    expect([icon('Dev'), icon('Check spec'), icon('Old splitter')]).toEqual(['agent', 'gate', 'split']);
  });

  it('reads what the whole factory did when All floors is chosen, each machine saying its floor; only the floor shown leads to its machines', async () => {
    seed([]);
    const floor = (id: string, name: string, n: number) => ({ id, name, color: '#fff', position: n, home: n === 1, machines: 0, tickets: 0, items: 0, running: 0, needs: 0 });
    useFactoryStore.setState({ floorId: 'f', floors: [floor('f', 'Floor', 1), floor('f-up', 'Upstairs', 2)], statsScope: 'all' } as never);
    statsApi.mockResolvedValueOnce({ ...stats, machines: [{ ...figures('dev', 'Dev'), floorId: 'f', floor: 'Floor' }, { ...figures('far', 'Far agent'), floorId: 'f-up', floor: 'Upstairs' }] });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    expect(await within(popup).findByText('Far agent')).toBeTruthy();
    expect(statsApi).toHaveBeenCalledWith(7, 'all');
    expect(popup.textContent).toContain('What the factory did');
    expect(popup.textContent).toContain('Upstairs ·');
    expect(within(popup).getByRole('button', { name: 'Dev' })).toBeTruthy();
    expect(within(popup).queryByRole('button', { name: 'Far agent' })).toBeNull();
    expect(popup.textContent).toContain('Where tickets stand on this floor');
    /* back to the floor shown: the store's figures, nothing read */
    fireEvent.change(within(popup).getByLabelText('Floor'), { target: { value: 'f' } });
    expect(useFactoryStore.getState().statsScope).toBeNull();
    expect(popup.textContent).toContain('What the floor did');
    expect(within(popup).queryByText('Far agent')).toBeNull();
  });

  it('shows what the floor did machine by machine, where tickets stand, and saves the safety limits', () => {
    const acts = seed([ticket('t1', 'qa', 'review')]);
    const onGoTo = vi.fn(), onClose = vi.fn();
    render(<FactoryFloorPopup onClose={onClose} onGoTo={onGoTo} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    expect(popup.textContent).toContain('Shipped');
    const rows = within(popup).getAllByRole('row').map((r) => r.textContent);
    expect(rows[1]).toContain('Dev');
    expect(rows[2]).toContain('Old reviewer (removed)');
    fireEvent.click(within(popup).getByRole('button', { name: 'Dev' }));
    expect(onGoTo).toHaveBeenCalledWith('dev');
    expect(onClose).toHaveBeenCalled();
    expect(popup.textContent).toContain('Check spec');                              // a ticket stands there, waiting for a decision
    const perHour = screen.getByLabelText('Runs started per hour');
    fireEvent.change(perHour, { target: { value: '40' } });
    fireEvent.blur(perHour);
    expect(acts.setSettings).toHaveBeenCalledWith({ maxRunsPerHour: 40 });
  });

  it('says under each total how it moved since the period before, coloured by whether that is better; nothing on an older server', () => {
    seed([]);
    useFactoryStore.setState({ stats: { ...stats, totals: { ...stats.totals, shipped: 6, costUsd: 42.6, runs: 25, failed: 2, avgLeadMs: null, humanMs: 0 }, previous: { runs: 20, failed: 2, questions: 0, costUsd: 36.1, shipped: 4, avgLeadMs: 3_600_000, humanMs: 0 } } });
    const { unmount } = render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    const chip = (name: string) => within(popup).getByLabelText(name, { exact: false });
    expect(chip('Up 50% vs previous 7 days (4)').className).toContain('--theme-success');           // shipped more: better
    const cost = chip('Up 18% vs previous 7 days ($36.10)');
    expect(cost.className).toContain('--theme-danger');                                               // cost more: worse
    expect(cost.getAttribute('title')).toBe('Previous 7 days: $36.10');
    expect(chip('Up 25% vs previous 7 days (20)').className).toContain('--theme-text-muted');         // runs: neither
    expect(chip('No change vs previous 7 days (2)').textContent).toBe('=');                            // failed: as before
    expect(chip('Nothing to compare with vs previous 7 days (1h 00m)').textContent).toBe('–');         // nothing shipped... no lead time now
    expect(chip('Down 21% vs previous 7 days ($9.03)').className).toContain('--theme-success');       // $7.10 per ticket against $9.03
    unmount();
    useFactoryStore.setState({ stats });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    expect(within(screen.getByRole('region', { name: 'Factory floor' })).queryByLabelText('vs previous', { exact: false })).toBeNull();
  });

  it('reads the trends of the floor chosen, over its period', async () => {
    seed([]);
    const floor = (id: string, name: string, n: number) => ({ id, name, color: '#fff', position: n, home: n === 1, machines: 0, tickets: 0, items: 0, running: 0, needs: 0 });
    useFactoryStore.setState({ floorId: 'f', floors: [floor('f', 'Floor', 1), floor('f-up', 'Upstairs', 2)], statsScope: 'all', statsDays: 30 } as never);
    statsApi.mockResolvedValueOnce({ ...stats, days: 30, previous: { ...stats.totals, shipped: 5 } });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    expect((await within(popup).findByLabelText('Up 80% vs previous 30 days (5)')).getAttribute('title')).toBe('Previous 30 days: 5');
    expect(statsApi).toHaveBeenCalledWith(30, 'all');
  });

  it('reads the machine table as a damage meter: a click sorts by a figure, largest first, a second click flips it; each row has a bar against the leader', () => {
    seed([]);
    useFactoryStore.setState({ stats: { ...stats, machines: [
      figures('a', 'Pricey', { costUsd: 10, failed: 0, runs: 3 }), figures('b', 'Middle', { costUsd: 5, failed: 0, runs: 9 }), figures('c', 'Cheap', { costUsd: 2.5, failed: 0, runs: 1 }),
    ] } });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    const order = () => within(popup).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    const bars = () => within(popup).getAllByTestId('machine-bar').map((b) => (b as HTMLElement).style.width);
    /* the column's own button: the tiles above are buttons named alike since they pick the graph's figure */
    const head = (label: string) => within(within(popup).getByRole('table')).getByRole('button', { name: new RegExp(`^${label}`) }).closest('th')!;
    const sorted = () => within(popup).getAllByRole('columnheader').filter((th) => th.hasAttribute('aria-sort')).map((th) => [th.textContent, th.getAttribute('aria-sort')]);
    /* as it always was: the most expensive first */
    expect(order()).toEqual(['Pricey', 'Middle', 'Cheap']);
    expect(sorted()).toEqual([['Cost▼', 'descending']]);
    expect(bars()).toEqual(['100%', '50%', '25%']);
    expect(within(popup).getByText('$10.00').getAttribute('title')).toBe('57% of the cost');
    expect(within(popup).queryByRole('button', { name: 'Machine' })).toBeNull();                   // the name only settles ties
    /* each figure sorts, largest first, then flips; the share is only on the column sorted by */
    fireEvent.click(head('Runs').querySelector('button')!);
    expect(order()).toEqual(['Middle', 'Pricey', 'Cheap']);
    expect(sorted()).toEqual([['Runs▼', 'descending']]);
    expect(within(popup).getByText('$10.00').getAttribute('title')).toBeNull();
    fireEvent.click(head('Runs').querySelector('button')!);
    expect(order()).toEqual(['Cheap', 'Pricey', 'Middle']);
    expect(sorted()).toEqual([['Runs▲', 'ascending']]);
    for (const label of ['Failed', 'Questions', 'Avg run', 'Human wait', 'Cost']) {
      fireEvent.click(head(label).querySelector('button')!);
      expect(sorted()).toEqual([[`${label}▼`, 'descending']]);
    }
    /* nobody failed: no bar at all, and no share to give */
    fireEvent.click(head('Failed').querySelector('button')!);
    expect(bars()).toEqual(['0%', '0%', '0%']);
    expect(within(popup).getAllByRole('row')[1]!.querySelector('[title$="of the failures"]')).toBeNull();
    /* the choice outlives the popup, for the session */
    expect(useFactoryStore.getState().statsSort).toEqual({ key: 'failed', dir: 'desc' });
  });

  it('tints the bar as the figures sorted by: danger for failures, warning for questions, the accent otherwise', () => {
    seed([]);
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    const tint = () => (within(popup).getAllByTestId('machine-bar')[0] as HTMLElement).style.background;
    expect(tint()).toContain('--theme-accent');
    fireEvent.click(within(within(popup).getByRole('table')).getByRole('button', { name: /^Failed/ }));
    expect(tint()).toContain('--theme-danger');
    fireEvent.click(within(within(popup).getByRole('table')).getByRole('button', { name: /^Questions/ }));
    expect(tint()).toContain('--theme-warning');
  });

  it('queues one pip per ticket in each row, oldest first and coloured by what it does, folding past twelve into +N', () => {
    const at = (min: number) => new Date(Date.parse('2026-11-15T10:00:00.000Z') - min * 60_000).toISOString();
    seed([
      ticket('r', 'dev', 'running', { since: at(5) }), ticket('v', 'dev', 'review', { since: at(125), info: { ...ticket('v', 'dev', 'review').info!, displayId: 412, title: 'Retry on 502' } }), ticket('x', 'dev', 'failed', { since: at(30) }),
      ...Array.from({ length: 15 }, (_, i) => ticket(`w${String(i).padStart(2, '0')}`, 'qa', 'wait', { since: at(10) })),
    ]);
    const onGoTo = vi.fn(), onClose = vi.fn();
    render(<FactoryFloorPopup onClose={onClose} onGoTo={onGoTo} />);
    const row = (id: string) => document.querySelector(`[data-standing="${id}"]`)!;
    const pips = (id: string) => [...row(id).querySelectorAll('[data-pip]')].map((p) => p.getAttribute('data-pip'));
    expect(pips('dev')).toEqual(['warning', 'danger', 'accent']);                            // review 125m, failed 30m, running 5m
    expect(row('dev').querySelector('[data-pip="accent"]')!.className).toContain('motion-safe:animate-pulse');
    expect(row('dev').querySelector('[data-pip]')!.getAttribute('title')).toBe('#412 Retry on 502 · waiting for your decision · 2h 05m');
    expect(pips('qa')).toEqual([...Array(11).fill('muted'), 'more']);                       // 15 tickets: 11 pips and +4
    expect(row('qa').querySelector('[data-pip="more"]')!.textContent).toBe('+4');
    /* a waiting pip is hollow, a running one filled: told apart by shape where a theme draws both in near greens (Matrix) */
    const muted = row('qa').querySelector('[data-pip="muted"]')!.className, running = row('dev').querySelector('[data-pip="accent"]')!.className;
    expect(muted).toContain('border-[var(--theme-text-muted)]');
    expect(muted).not.toMatch(/\bbg-/);
    expect(running).toContain('bg-[var(--theme-accent)]');
    expect(row('qa').querySelector('[data-pip="more"]')!.getAttribute('title')).toBe('4 more tickets');
    expect(row('qa').querySelector('button, a')).toBeNull();                                 // nothing interactive nested in the row
    fireEvent.click(row('qa').querySelector('[data-pip]')!);                                  // a pip is the row: it leads to the machine
    expect(onGoTo).toHaveBeenCalledWith('qa');
    expect(onClose).toHaveBeenCalled();
  });

  it('shows exactly twelve pips without a +N', () => {
    seed(Array.from({ length: 12 }, (_, i) => ticket(`t${i}`, 'dev', 'wait')));
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    expect(document.querySelectorAll('[data-standing="dev"] [data-pip="muted"]')).toHaveLength(12);
    expect(document.querySelector('[data-pip="more"]')).toBeNull();
  });

  it('sizes each age gauge against the oldest row, coloured by its age', () => {
    const at = (min: number) => new Date(Date.parse('2026-11-15T10:00:00.000Z') - min * 60_000).toISOString();
    const z = (id: string): MachineSpec => ({ ...zone, id, name: id });
    seed([ticket('a', 'z1', 'zone', { since: at(48 * 60) }), ticket('b', 'z2', 'zone', { since: at(24 * 60) }), ticket('c', 'z3', 'zone', { since: at(30) }), ticket('d', 'z4', 'zone', { since: at(0) })], [z('z1'), z('z2'), z('z3'), z('z4')]);
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const gauge = (id: string) => document.querySelector<HTMLElement>(`[data-standing="${id}"] [data-gauge]`)!;
    expect(['z1', 'z2', 'z3', 'z4'].map((id) => [gauge(id).style.width, gauge(id).getAttribute('data-gauge')])).toEqual([['100%', 'danger'], ['50%', 'warning'], ['4%', 'muted'], ['4%', 'muted']]);
    expect(gauge('z1').className).toContain('motion-reduce:transition-none');
  });

  it('says how many rows are folded past eight and unfolds them on a click; a hidden older jam leaves no full gauge', () => {
    const at = (min: number) => new Date(Date.parse('2026-11-15T10:00:00.000Z') - min * 60_000).toISOString();
    const zones = Array.from({ length: 10 }, (_, i): MachineSpec => ({ ...zone, id: `z${i}`, name: `Zone ${i}` }));
    /* nine zones of forty tickets of 2h rank before the tenth, a single ticket of three days: the oldest jam is the one folded away */
    const tickets = zones.slice(0, 9).flatMap((m) => Array.from({ length: 40 }, (_, k) => ticket(`${m.id}-${k}`, m.id, 'zone', { since: at(120) })));
    tickets.push(ticket('old', 'z9', 'zone', { since: at(3 * 1440) }));
    seed(tickets, zones);
    const { unmount } = render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-standing]')];
    const widths = () => rows().map((r) => r.querySelector<HTMLElement>('[data-gauge]')!.style.width);
    expect(rows()).toHaveLength(8);
    expect(widths()).not.toContain('100%');
    const before = widths();
    fireEvent.click(screen.getByRole('button', { name: '+2 more' }));
    expect(rows()).toHaveLength(10);
    expect(rows()[9]!.getAttribute('data-standing')).toBe('z9');
    expect(widths()[9]).toBe('100%');
    expect(widths().slice(0, 8)).toEqual(before);
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
    unmount();
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);                          // not kept: opens folded again
    expect(screen.getByRole('button', { name: '+2 more' })).toBeTruthy();
  });

  it('shows no +N more with eight rows or fewer', () => {
    const zones = Array.from({ length: 8 }, (_, i): MachineSpec => ({ ...zone, id: `z${i}`, name: `Zone ${i}` }));
    seed(zones.map((m) => ticket(`t-${m.id}`, m.id, 'zone')), zones);
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    expect(document.querySelectorAll('[data-standing]')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  it('draws Shipped by default under the tiles; a tile chosen is what the graph draws, in its colour, for the session (CA9)', () => {
    seed([]);
    const series = [0, 1, 2].map((i) => ({ t: `2026-12-0${i + 1}T00:00:00.000Z`, shipped: i, runs: 2, failed: i === 2 ? 1 : 0, costUsd: 1, humanMs: 0, avgLeadMs: null }));
    useFactoryStore.setState({ stats: { ...stats, bucket: 'day', series }, statsMetric: 'shipped' } as never);
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    const tile = (label: string) => within(popup).getAllByRole('button', { pressed: undefined }).find((b) => b.getAttribute('aria-pressed') !== null && b.textContent?.startsWith(label))!;
    const pressed = () => within(popup).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
    const fill = () => (popup.querySelector('[data-bar="0"] rect') as SVGRectElement).style.fill;
    expect(tile('Shipped').getAttribute('aria-pressed')).toBe('true');
    expect(within(popup).getByRole('img', { name: /^Shipped per day, last 7 days/ })).toBeTruthy();
    expect(fill()).toBe('var(--theme-success)');
    const colours: [string, string][] = [['Lead time', 'accent'], ['Cost', 'accent'], ['Runs', 'accent'], ['Failed', 'danger'], ['Human wait', 'warning'], ['Shipped', 'success']];
    for (const [label, colour] of colours) {
      fireEvent.click(tile(label));
      expect(tile(label).getAttribute('aria-pressed')).toBe('true');
      expect(pressed()).toHaveLength(1);
      expect(within(popup).getByRole('img', { name: new RegExp(`^${label} per day`) })).toBeTruthy();
      expect(fill()).toBe(`var(--theme-${colour})`);
    }
    fireEvent.click(tile('Failed'));
    expect(useFactoryStore.getState().statsMetric).toBe('failed');
    /* the Day | Week choice is only over 30 and 90 days */
    expect(within(popup).queryByRole('group', { name: 'Graph by' })).toBeNull();
    useFactoryStore.setState({ statsMetric: 'shipped' } as never);
  });

  it('over 30 days, Day or Week is chosen for the session and asked of the server (CA10)', async () => {
    const acts = seed([]);
    const series = [{ t: '2026-11-09T00:00:00.000Z', shipped: 1, runs: 1, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null }];
    useFactoryStore.setState({ stats: { ...stats, days: 30, bucket: 'day', series }, statsDays: 30, statsGrain: null } as never);
    const { unmount } = render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const group = within(screen.getByRole('region', { name: 'Factory floor' })).getByRole('group', { name: 'Graph by' });
    expect(within(group).getByRole('button', { name: 'day' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'week' }));
    expect(useFactoryStore.getState().statsGrain).toBe('week');
    expect(acts.loadStats).toHaveBeenCalled();                                    // the floor shown is read again, cut by the week
    expect(within(group).getByRole('button', { name: 'week' }).getAttribute('aria-pressed')).toBe('true');
    expect(grainFor(30, 'week')).toBe('week');
    expect(grainFor(7, 'week')).toBeUndefined();                                  // 24 h and 7 days: the server's cut
    unmount();
    /* another scope is read here, and asks the cut chosen */
    const floor = (id: string, name: string, n: number) => ({ id, name, color: '#fff', position: n, home: n === 1, machines: 0, tickets: 0, items: 0, running: 0, needs: 0 });
    useFactoryStore.setState({ floorId: 'f', floors: [floor('f', 'Floor', 1), floor('f-up', 'Upstairs', 2)], statsScope: 'all' } as never);
    statsApi.mockResolvedValueOnce({ ...stats, days: 30, bucket: 'week', series });
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    expect(await screen.findByRole('img', { name: /per week/ })).toBeTruthy();
    expect(statsApi).toHaveBeenCalledWith(30, 'all', 'week');
    useFactoryStore.setState({ statsGrain: null, statsDays: 7 } as never);
  });

  it('draws no graph from an older server, which gives no series; the tiles still choose (CA15)', () => {
    seed([]);
    useFactoryStore.setState({ stats } as never);
    render(<FactoryFloorPopup onClose={vi.fn()} onGoTo={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Factory floor' });
    expect(within(popup).queryByTestId('production-graph')).toBeNull();
    expect(within(popup).queryByRole('group', { name: 'Graph by' })).toBeNull();
    expect(within(popup).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });

  it('the run limits have a popup of their own: both fields, and where the floor stands against each', () => {
    const acts = seed([]);
    render(<FactoryLimitsPopup onClose={vi.fn()} />);
    const popup = screen.getByRole('region', { name: 'Run limits' });
    expect(popup.textContent).toContain('0 of 20 started this hour');
    expect(popup.textContent).toContain('0 of 3 in flight');
    const atOnce = within(popup).getByLabelText('Runs in flight at once');
    fireEvent.change(atOnce, { target: { value: '5' } });
    fireEvent.blur(atOnce);
    expect(acts.setSettings).toHaveBeenCalledWith({ maxConcurrentRuns: 5 });
    const perHour = within(popup).getByLabelText('Runs started per hour');
    fireEvent.change(perHour, { target: { value: '60' } });
    fireEvent.blur(perHour);
    expect(acts.setSettings).toHaveBeenCalledWith({ maxRunsPerHour: 60 });
  });
});
