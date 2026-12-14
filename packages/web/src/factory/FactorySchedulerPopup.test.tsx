/**
 * The console popup of a Scheduler: the station console's plate and tabs, for a dock that runs on a clock. What a
 * human must be able to tell and do from it: whether it runs, why it cannot, what a run cost, and that a refusal or a
 * pause is said in so many words.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FactoryMachinePopup } from './FactoryMachinePopup';
import { useFactoryStore } from './factoryStore';
import { factoryApi } from './factoryApi';
import { resetToasts, useToastStore } from '../stores/toastStore';
import type { FactoryView } from './renderer';
import type { ArmSpec, FactorySnapshot, MachineSpec, SchedulerRun, SchedulerSpec, SchedulerState } from './types';

vi.mock('../components/tickets/ExecutionModal', () => ({ FloatingExecutionPanel: ({ executionId, title }: { executionId: string; title: string }) => <section aria-label="live log" data-execution-id={executionId}>{title}</section> }));
vi.mock('../components/agents/ModelSelect', () => ({ ModelSelect: ({ value, ariaLabel }: { value: string; ariaLabel: string }) => <output aria-label={ariaLabel}>{value || 'own'}</output> }));
vi.mock('./factoryApi', () => ({
  factoryApi: {
    schedulerPreview: vi.fn(async () => ({ error: null, runs: ['2026-11-30T03:00:00.000Z', '2026-12-01T03:00:00.000Z', '2026-12-02T03:00:00.000Z'] })),
    schedulerHistory: vi.fn(async () => []), runScheduler: vi.fn(async () => ({})), resumeScheduler: vi.fn(async () => ({})),
  },
}));

const arm: ArmSpec = { id: 'a1', kind: 'arm', x: 4, y: 2, w: 1, h: 1, dir: 0, when: [] };
const blank: SchedulerSpec = { id: 'sc', kind: 'scheduler', x: 1, y: 1, w: 3, h: 3, name: 'Scheduler' };
const ready: SchedulerSpec = {
  ...blank, name: 'Fleex PM', slug: 'fleex-continuous-improvement', persona: 'product-manager', prompt: 'Find one improvement.',
  schedule: { mode: 'daily', time: '04:00' }, timezone: 'Europe/Paris', defaults: { boardId: 'b1' }, on: true,
};
const idle: SchedulerState = { nextRunAt: '2026-11-30T03:00:00.000Z', failures: 0, paused: null, gap: null, running: [], last: null, today: 2 } as SchedulerState;
const run = (over: Partial<SchedulerRun>): SchedulerRun => ({
  id: 'r1', machineId: 'sc', trigger: 'run_now', outcome: 'nothing', dueAt: null, startedAt: '2026-11-29T09:00:00.000Z', finishedAt: '2026-11-29T09:02:10.000Z',
  ticketId: null, reason: null, deliverableId: null, costUsd: null, ...over,
} as SchedulerRun);

function open(m: SchedulerSpec, state: SchedulerState, takers: ArmSpec[] = [arm]) {
  const layout = { version: 2, w: 40, h: 20, machines: [m as MachineSpec, arm] };
  const snapshot = { floor: { id: 'f', name: 'Floor', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3, halted: false } }, tickets: [], arms: [], runsLastHour: 0, running: 0, serverTime: '2026-11-29T10:00:00.000Z', schedulers: { sc: state } } as FactorySnapshot;
  useFactoryStore.setState({ enabled: true, snapshot, layout, stats: null, statsDays: 7, loadStats: vi.fn(async () => {}), refresh: vi.fn(async () => {}) });
  const on = { onClose: vi.fn(), onPatch: vi.fn(), onRemove: vi.fn(), onOpenTicket: vi.fn(), onOpenMachine: vi.fn() };
  const view = { use: () => {}, takersOf: () => takers, leadsTo: () => null, at: () => null } as unknown as FactoryView;
  render(<FactoryMachinePopup machineId="sc" view={view} {...on} />);
  return on;
}
/* the plate's status pill (the mocked ModelSelect is an <output>, a status too) */
const pill = () => screen.getAllByRole('status').find((e) => e.tagName === 'SPAN')?.textContent;
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${name}`) }));

beforeEach(() => { vi.clearAllMocks(); resetToasts(); });
afterEach(() => cleanup());

describe('the console of a Scheduler', () => {
  it('cannot be switched on or run before it is set up, and says which tab is missing something', () => {
    open(blank, { ...idle, nextRunAt: null, gap: 'no persona' });
    expect(pill()).toBe('Not set up');
    expect(screen.getByRole('switch', { name: 'Switched on' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Run now' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Setup!');     // opens where the first gap is
    expect(screen.getByRole('tab', { name: /^Ticket/ }).textContent).toContain('!');    // no board chosen
    expect(screen.getByRole('tabpanel').textContent).toContain('Choose the persona that runs.');
  });

  it('shows the next run and today\'s tickets on its plate, and switches off from there', () => {
    const on = open(ready, idle);
    expect(pill()).toBe('On');
    const plate = screen.getByRole('heading', { name: 'Fleex PM' }).closest('div')!.parentElement!;
    expect(plate.textContent).toContain('04:00next');
    expect(plate.textContent).toContain('2today');
    const sw = screen.getByRole('switch', { name: 'Switched on' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    expect(on.onPatch).toHaveBeenCalledWith('sc', { on: undefined });
  });

  it('says a refused Run now in the server\'s own words, as an alert', async () => {
    vi.mocked(factoryApi.runScheduler).mockRejectedValueOnce(new Error('Run now refused. Floor limit: 3 runs at once (0 from this Scheduler, 3 from other stations). Nothing was queued.'));
    open(ready, idle);
    fireEvent.click(screen.getByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Nothing was queued.'));
  });

  it('paused after 3 failures: Run now is off until Resume, which is offered', () => {
    open(ready, { ...idle, failures: 3, paused: { at: '2026-11-29T08:00:00.000Z', reason: 'repository unreadable' } } as SchedulerState);
    expect(pill()).toBe('Paused');
    expect(screen.getByRole('alert').textContent).toContain('Last reason: repository unreadable');
    expect(screen.getByRole('button', { name: 'Run now' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(factoryApi.resumeScheduler).toHaveBeenCalledWith('sc');
  });

  it('warns on the Ticket tab when no arm takes from the dock, and names the tags its tickets carry', () => {
    open(ready, idle, []);
    expect(screen.getByRole('tab', { name: /^Ticket/ }).textContent).toContain('!');
    tab('Ticket');
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('No arm takes from here');
    expect(panel.textContent).toContain('source:scheduler');
    expect(panel.textContent).toContain('scheduler:fleex-continuous-improvement');     // the slug, not the new name
    expect(panel.textContent).toContain('1 ticket per run');
  });

  it('lets the tags of a copied Scheduler be changed, so its tickets stop carrying the original\'s (the ticket\'s case, CA3)', () => {
    const on = open(ready, idle);
    tab('Ticket');
    const field = screen.getByRole('textbox', { name: 'Tags its tickets carry' });
    const chip = screen.getByText('scheduler:fleex-continuous-improvement');
    fireEvent.click(chip.querySelector('button')!);
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { tags: [] });
    fireEvent.change(field, { target: { value: 'scheduler:veille' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(on.onPatch).toHaveBeenLastCalledWith('sc', { tags: ['scheduler:fleex-continuous-improvement', 'scheduler:veille'] });
  });

  it('keeps source:scheduler out of reach, and refuses a source: tag with a reason (RG5, RG6, CA5, CA6)', () => {
    const on = open({ ...ready, tags: [] }, idle);
    tab('Ticket');
    const field = screen.getByRole('textbox', { name: 'Tags its tickets carry' });
    expect(screen.getByText('source:scheduler').querySelector('button')).toBeNull();
    fireEvent.keyDown(field, { key: 'Backspace' });
    fireEvent.change(field, { target: { value: 'source:manual' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(on.onPatch).not.toHaveBeenCalled();
    expect(JSON.stringify(useToastStore.getState().history)).toContain('Tags starting with \\"source:\\" are set by Fleex');
  });

  it('shows an emptied list as empty, not the default back (CA4), and Setup points to the Ticket tab (CA10)', () => {
    open({ ...ready, tags: [] }, idle);
    expect(screen.getByRole('tabpanel').textContent).toContain('The tags its tickets carry are set in the Ticket tab.');
    expect(screen.getByRole('tabpanel').textContent).not.toContain('It stays the same if you rename');
    tab('Ticket');
    expect(screen.getByRole('tabpanel').textContent).not.toContain('scheduler:fleex-continuous-improvement');
  });

  it('lists each run with what it cost (D10: no ceiling, so the cost must be seen), and unfolds its reason', async () => {
    vi.mocked(factoryApi.schedulerHistory).mockResolvedValueOnce([
      run({ id: 'r2', outcome: 'failed', reason: 'hit the time allowed (15 min)', costUsd: 1.1 }),
      run({ id: 'r1', outcome: 'skipped', trigger: 'scheduled', reason: 'floor limit', dueAt: '2026-11-29T03:00:00.000Z', finishedAt: null }),
    ]);
    open(ready, idle);
    tab('History');
    const failed = await screen.findByText('Run failed');
    const line = failed.closest('li')!;
    expect(line.textContent).toContain('$1.10');
    expect(line.textContent).toContain('Run now');
    fireEvent.click(failed);
    expect(line.textContent).toContain('hit the time allowed (15 min)');
    const skipped = screen.getByText('Skipped floor limit').closest('li')!;
    expect(skipped.textContent).toContain('Scheduled');
    expect(skipped.textContent).not.toContain('$');                                    // a skipped slot costs nothing
  });

  it('with no run yet, History puts Run now forward', async () => {
    open(ready, idle);
    tab('History');
    expect((await screen.findByText('No run yet')).closest('div')!.parentElement!.querySelector('button')!.textContent).toBe('Run now');
  });

  it('opens the live log of a run in flight, from the banner and from the runs listed; one not yet started says so', async () => {
    open(ready, { ...idle, running: [
      { runId: 'r1', trigger: 'run_now', startedAt: '2026-11-29T09:28:36.000Z', executionId: 'exec-1' },
      { runId: 'r2', trigger: 'run_now', startedAt: '2026-11-29T09:29:00.000Z', executionId: null },
    ] } as SchedulerState);
    fireEvent.click(screen.getByRole('button', { name: 'Open the latest log' }));
    expect(screen.getByLabelText('live log').getAttribute('data-execution-id')).toBe('exec-1');
    tab('Schedule');
    expect(screen.getByText('starting…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(screen.getByLabelText('live log').getAttribute('data-execution-id')).toBe('exec-1');
  });
});
