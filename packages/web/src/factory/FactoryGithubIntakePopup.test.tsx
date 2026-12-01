/**
 * A GitHub Intake's popup (#864). Its owner pastes a link, checks what the filter takes, and starts the station
 * without flooding a board. What matters: a pasted link only prefills (and is never kept), a filter Fleex cannot
 * apply blocks the save, the first save asks where to start with the import thresholds, and the log says each line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { FactoryMachinePopup } from './FactoryMachinePopup';
import { FactoryApiError, type GithubCheck, type GithubPreview, type GithubPrefill } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { useTicketStore } from '../stores/ticketStore';
import type { FactoryView } from './renderer';
import type { FactorySnapshot, GithubIntakeSpec, GithubIntakeView, GithubLogRow, GithubProject } from './types';

const saas: GithubProject = { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' };
const booking: GithubProject = { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 5, title: 'Booking' };
const VIEW_FILTER = 'track:"Support / TMA" -priority:P4';

const api = {
  githubPrefill: vi.fn(async (_url: string): Promise<GithubPrefill> => ({ project: saas, filter: VIEW_FILTER, from: 'view', filterUnreadable: false })),
  githubCheck: vi.fn(async (_p: unknown, _f: string): Promise<GithubCheck> => ({ ok: true, count: 37 })),
  githubPreview: vi.fn(async (_id: string): Promise<GithubPreview> => ({ matching: 40, withoutTicket: 37, withTicket: 3, confirmAt: 25, limit: 500 })),
  githubStart: vi.fn(async (_id: string, _mode: 'new' | 'import') => ({ started: true as const })),
  githubImport: vi.fn(async (_id: string) => ({ import: { total: 1 } })),
  githubStopImport: vi.fn(async (_id: string) => ({ stopped: true as const })),
  githubPull: vi.fn(async (_id: string) => ({ created: 0, skipped: 0, failed: 0, error: null })),
  githubPulls: vi.fn(async (_id: string): Promise<{ log: GithubLogRow[]; view: GithubIntakeView }> => ({ log: [], view: started })),
};
vi.mock('./factoryApi', async (orig) => ({
  ...(await orig<typeof import('./factoryApi')>()),
  factoryApi: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (api as unknown as Record<string, (...x: unknown[]) => unknown>)[k]!(...a) }),
}));

const started: GithubIntakeView = { started: true, lastPullAt: new Date().toISOString(), lastPullOk: true, lastError: null, rateLimitedUntil: null, nextPullAt: null, pulling: false, created24h: 4, skipped24h: 1, import: null };
const fresh: GithubIntakeView = { ...started, started: false, lastPullAt: null, created24h: 0, skipped24h: 0 };
const station = (over: Partial<GithubIntakeSpec> = {}): GithubIntakeSpec => ({ id: 'g1', kind: 'github', x: 0, y: 0, w: 3, h: 3, name: 'Support / TMA', ...over });

function seed(m: GithubIntakeSpec, v: GithubIntakeView | undefined) {
  const layout = { version: 2, w: 30, h: 12, machines: [m] };
  const snapshot: FactorySnapshot = { floor: { id: 'f', name: 'Floor', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets: [], arms: [], runsLastHour: 0, running: 0, serverTime: new Date().toISOString(), githubIntakes: v ? { g1: v } : {} };
  const power = vi.fn(async () => {}), refresh = vi.fn(async () => {});
  useFactoryStore.setState({ enabled: true, snapshot, layout, power, refresh, saved: async () => {} } as never);
  useTicketStore.setState({ boards: [{ id: 'b1', name: 'Projet A' }, { id: 'b2', name: 'Ops' }] } as never);
  return { power };
}
const view = { use: () => {}, takersOf: () => [], leadsTo: () => null, at: () => null } as unknown as FactoryView;
const open = () => {
  const on = { onClose: vi.fn(), onPatch: vi.fn(), onRemove: vi.fn(), onOpenTicket: vi.fn(), onOpenMachine: vi.fn() };
  render(<FactoryMachinePopup machineId="g1" view={view} {...on} />);
  return on;
};
const paste = (text: string) => fireEvent.paste(screen.getByLabelText('Project or view URL'), { clipboardData: { getData: () => text } });
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

beforeEach(() => { vi.clearAllMocks(); Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } }); });
afterEach(() => cleanup());

describe('a pasted link', () => {
  it('of a view fills the project and the filter, then the URL field goes; it is never kept', async () => {
    seed(station(), fresh);
    const on = open();
    expect(screen.getByText('This dock doesn\'t pull anything yet.')).toBeTruthy();
    expect(screen.getAllByRole('status').map((e) => e.textContent)).toContain('Not set up');
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11');
    expect(await screen.findByLabelText('Project')).toBeTruthy();
    expect(api.githubPrefill).toHaveBeenCalledWith('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11');
    expect(screen.getByLabelText('Project').textContent).toBe('ODYS-TRAVEL / SaaS (#3)');
    expect(screen.queryByLabelText('Project or view URL')).toBeNull();
    expect((screen.getByLabelText('Filter') as HTMLTextAreaElement).value).toBe(VIEW_FILTER);
    expect(await screen.findByText('37 issues match the filter right now', undefined, { timeout: 2000 })).toBeTruthy();
    expect(api.githubCheck).toHaveBeenCalledWith(saas, VIEW_FILTER);
    /* "Prefill from a URL" opens it again, empty, with a Cancel */
    fireEvent.click(screen.getByRole('button', { name: 'Prefill from a URL' }));
    expect((screen.getByLabelText('Project or view URL') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Project or view URL')).toBeNull();
    /* nothing is saved until Save: and then without the link */
    expect(on.onPatch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Board'), { target: { value: 'b1' } });
    fireEvent.click(saveButton());
    expect(on.onPatch).toHaveBeenCalledWith('g1', { project: saas, filter: VIEW_FILTER, defaults: { boardId: 'b1' }, everySec: 300 });
    expect(JSON.stringify(on.onPatch.mock.calls)).not.toContain('views/11');
  });

  it('of a project leaves the filter as it is: no filter takes every issue', async () => {
    api.githubPrefill.mockResolvedValueOnce({ project: saas, filter: null, from: 'project', filterUnreadable: false });
    api.githubCheck.mockResolvedValue({ ok: true, count: 412 });
    seed(station(), fresh);
    open();
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/3');
    await screen.findByLabelText('Project');
    expect((screen.getByLabelText('Filter') as HTMLTextAreaElement).value).toBe('');
    expect(await screen.findByText('No filter: all project issues (412 issues)', undefined, { timeout: 2000 })).toBeTruthy();
    api.githubCheck.mockResolvedValue({ ok: true, count: 37 });
  });

  it('of a view whose filter GitHub does not give asks for it by hand', async () => {
    api.githubPrefill.mockResolvedValueOnce({ project: saas, filter: null, from: 'view', filterUnreadable: true });
    seed(station(), fresh);
    open();
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11');
    expect(await screen.findByText('Project filled. Fleex couldn\'t read the filter from this link.')).toBeTruthy();
  });

  it('without access says what to run, and Retry asks again', async () => {
    api.githubPrefill.mockRejectedValueOnce(new FactoryApiError('No access', 401, { code: 'auth', command: 'gh auth refresh -s read:project', login: 'oliviermadre' }));
    seed(station(), fresh);
    open();
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/3');
    expect(await screen.findByText('Fleex can\'t read GitHub Projects on this machine.')).toBeTruthy();
    expect(screen.getByLabelText('Command to run').textContent).toBe('gh auth refresh -s read:project');
    expect(screen.getByText(/logged in as oliviermadre/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.githubPrefill).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText('Project')).toBeTruthy();
  });

  it('of a project this account cannot see says so', async () => {
    api.githubPrefill.mockRejectedValueOnce(new FactoryApiError('The GitHub account on this machine (oliviermadre) doesn\'t see project 3 of ODYS-TRAVEL.', 404, { code: 'inaccessible', login: 'oliviermadre' }));
    seed(station(), fresh);
    open();
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/3');
    expect(await screen.findByText('This project can\'t be read.')).toBeTruthy();
    expect(screen.getByText(/doesn't see project 3 of ODYS-TRAVEL/)).toBeTruthy();
  });

  it('of another project, on a station that has one, says what changes; Cancel puts it back', async () => {
    api.githubPrefill.mockResolvedValueOnce({ project: booking, filter: 'label:bug', from: 'view', filterUnreadable: false });
    seed(station({ project: saas, filter: VIEW_FILTER, defaults: { boardId: 'b1' } }), started);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Prefill from a URL' }));
    paste('https://github.com/orgs/ODYS-TRAVEL/projects/5/views/2');
    const banner = await screen.findByRole('status', { name: 'Unsaved changes' });
    expect(within(banner).getByText('Not saved. The project and the filter will change.')).toBeTruthy();
    expect(banner.textContent).toContain('Now:ODYS-TRAVEL / SaaS (#3) · track:"Support / TMA" -priority:P4');
    expect(banner.textContent).toContain('After saving:ODYS-TRAVEL / Booking (#5) · label:bug');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('status', { name: 'Unsaved changes' })).toBeNull();
    expect(screen.getByLabelText('Project').textContent).toBe('ODYS-TRAVEL / SaaS (#3)');
    expect((screen.getByLabelText('Filter') as HTMLTextAreaElement).value).toBe(VIEW_FILTER);
  });
});

describe('a filter Fleex cannot apply', () => {
  it('is highlighted, said, and blocks the save', async () => {
    const bad = `${VIEW_FILTER} updated:>@today-7d`, start = VIEW_FILTER.length + 1;
    api.githubCheck.mockImplementation(async (_p, f) => (f.includes('updated:')
      ? { ok: false, message: 'Fleex can\'t apply updated:>@today-7d.', part: 'updated:>@today-7d', start, end: start + 18 }
      : { ok: true, count: 37 }));
    seed(station({ project: saas, filter: bad, defaults: { boardId: 'b1' } }), fresh);
    open();
    expect((await screen.findByTestId('filter-unsupported', undefined, { timeout: 2000 })).textContent).toBe('updated:>@today-7d');
    expect(screen.getByText(/Remove the highlighted part to save/)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: VIEW_FILTER } });
    await waitFor(() => expect(saveButton().disabled).toBe(false), { timeout: 2000 });
    api.githubCheck.mockImplementation(async () => ({ ok: true, count: 37 }));
  });
});

describe('the first save', () => {
  const firstSave = async (preview: Partial<GithubPreview>) => {
    api.githubPreview.mockResolvedValueOnce({ matching: 40, withoutTicket: 37, withTicket: 3, confirmAt: 25, limit: 500, ...preview });
    seed(station({ project: saas, filter: VIEW_FILTER, defaults: { boardId: 'b1' } }), fresh);
    const on = open();
    fireEvent.click(saveButton());
    expect(await screen.findByRole('radiogroup', { name: 'Where do you start?' })).toBeTruthy();
    return on;
  };

  it('asks where to start: new issues only, recommended, starts with no ticket', async () => {
    const on = await firstSave({});
    expect(on.onPatch).toHaveBeenCalled();
    expect(screen.getByText('New issues only')).toBeTruthy();
    expect(screen.getByText('Recommended')).toBeTruthy();
    expect(screen.getByText('Import the 37 issues that match now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save and start' }));
    await waitFor(() => expect(api.githubStart).toHaveBeenCalledWith('g1', 'new'));
  });

  it('imports at once under 25', async () => {
    await firstSave({ matching: 10, withoutTicket: 10, withTicket: 0 });
    fireEvent.click(screen.getByLabelText(/Import the 10 issues that match now/));
    fireEvent.click(screen.getByRole('button', { name: 'Save and start' }));
    await waitFor(() => expect(api.githubStart).toHaveBeenCalledWith('g1', 'import'));
  });

  it('asks first from 25, with the board and what is skipped', async () => {
    await firstSave({ matching: 127, withoutTicket: 124, withTicket: 3 });
    fireEvent.click(screen.getByLabelText(/Import the 124 issues that match now/));
    fireEvent.click(screen.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText('Create 124 tickets on board Projet A?')).toBeTruthy();
    expect(screen.getByText(/3 others already have one and are skipped/)).toBeTruthy();
    expect(api.githubStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Create 124 tickets' }));
    await waitFor(() => expect(api.githubStart).toHaveBeenCalledWith('g1', 'import'));
  });

  it('refuses above 500 and sends back to the filter', async () => {
    await firstSave({ matching: 1240, withoutTicket: 1240, withTicket: 0 });
    fireEvent.click(screen.getByLabelText(/Import the 1 240 issues that match now/));
    fireEvent.click(screen.getByRole('button', { name: 'Save and start' }));
    expect(await screen.findByText('1 240 issues match: too many to import at once.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit the filter' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Filter')));
    expect(api.githubStart).not.toHaveBeenCalled();
  });

  it('has nothing to import when every issue has a ticket', async () => {
    await firstSave({ matching: 3, withoutTicket: 0, withTicket: 3 });
    expect((screen.getByLabelText(/Nothing to import/) as HTMLInputElement).disabled).toBe(true);
  });
});

describe('a station at work', () => {
  it('pulls now, imports existing, pauses through the station switch', async () => {
    const { power } = seed(station({ project: saas, filter: VIEW_FILTER, defaults: { boardId: 'b1' } }), started);
    open();
    expect(screen.getByText('created').parentElement!.textContent).toBe('4created');
    expect(screen.getByText('already on floor').parentElement!.textContent).toBe('1already on floor');
    fireEvent.click(screen.getByRole('button', { name: 'Pull now' }));
    await waitFor(() => expect(api.githubPull).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText(/no new issue matches the filter/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(power).toHaveBeenCalledWith('g1', false);
  });

  it('cannot pull while rate limited or importing, and shows the import\'s progress with a stop', async () => {
    seed(station({ project: saas, defaults: { boardId: 'b1' } }), { ...started, rateLimitedUntil: new Date(Date.now() + 18 * 60_000).toISOString(), import: { total: 124, done: 34, failed: 0, waiting: false } });
    open();
    expect(screen.getByText('GitHub is limiting calls from this account.')).toBeTruthy();
    expect(screen.getByText('34 / 124 tickets created')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Pull now' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Stop import' }));
    await waitFor(() => expect(api.githubStopImport).toHaveBeenCalledWith('g1'));
  });
});

describe('the pulls', () => {
  it('say each line with its label, newest first, and open the ticket a line names', async () => {
    const t = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const base = { ticketId: null, ticketDisplayId: null, issueKey: null, issueTitle: null, text: null, repeat: 1 };
    api.githubPulls.mockResolvedValueOnce({ view: started, log: [
      { ...base, id: 'a', at: t(30), kind: 'empty', repeat: 2 },
      { ...base, id: 'b', at: t(5), kind: 'created', ticketId: 't872', ticketDisplayId: 872, issueKey: 'ODYS-TRAVEL/odys-saas#2187', issueTitle: 'Devis TTC' },
      { ...base, id: 'c', at: t(5), kind: 'skipped', ticketId: 't851', ticketDisplayId: 851, issueKey: 'ODYS-TRAVEL/odys-saas#2160', issueTitle: 'Doublon' },
      { ...base, id: 'd', at: t(60), kind: 'error', text: 'api.github.com timeout' },
    ] });
    seed(station({ project: saas, defaults: { boardId: 'b1' } }), started);
    const on = open();
    fireEvent.click(screen.getByRole('tab', { name: /Pulls/ }));
    expect(screen.getByText('The last 7 days. A line per ticket created or issue skipped.')).toBeTruthy();
    const list = await screen.findByRole('list', { name: 'Last pulls' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent?.replace(/^\d\d:\d\d/, ''))).toEqual([
      '+Created #872 from ODYS-TRAVEL/odys-saas#2187 · Devis TTC',
      '=Already on the floor: #851 · ODYS-TRAVEL/odys-saas#2160 · Doublon',
      '·Pull · nothing new ×2',
      '!Pull failed · api.github.com timeout',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '#851' }));
    expect(on.onOpenTicket).toHaveBeenCalledWith('t851');
  });
});
