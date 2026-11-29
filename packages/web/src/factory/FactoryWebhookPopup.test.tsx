/**
 * A webhook's popup (#843). Its owner gives another tool an address and a key, and learns from it why calls are
 * refused. What matters: the key is shown whole once and never again, nothing breaks a caller's address without
 * saying so first, a key cannot be made for a webhook with nowhere to write, and the log tells each refusal apart.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { FactoryMachinePopup } from './FactoryMachinePopup';
import { useFactoryStore } from './factoryStore';
import { useTicketStore } from '../stores/ticketStore';
import type { FactoryView } from './renderer';
import type { FactorySnapshot, MachineSpec, WebhookCalls, WebhookSpec } from './types';

const KEY = 'fx_wh_3f9a00112233445566778899aabbccdd';
const api = {
  webhookCalls: vi.fn(async (): Promise<WebhookCalls> => ({ calls: [], received24h: 0, refused24h: 0, key: null })),
  webhookKey: vi.fn(async () => ({ key: KEY, prefix: 'fx_wh_3f9a', createdAt: new Date().toISOString() })),
  revokeWebhookKey: vi.fn(async () => ({ revoked: true })),
};
vi.mock('./factoryApi', () => ({ factoryApi: { webhookCalls: () => api.webhookCalls(), webhookKey: () => api.webhookKey(), revokeWebhookKey: () => api.revokeWebhookKey() } }));

const hook = (over: Partial<WebhookSpec> = {}): WebhookSpec => ({ id: 'w1', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Projet A', identifier: 'ticket-projet-a', defaults: { boardId: 'b1', type: 'fix' }, ...over });
const other: MachineSpec = { id: 'w2', kind: 'webhook', x: 10, y: 0, w: 3, h: 3, name: 'Support', identifier: 'support-inbound' };

function seed(m: WebhookSpec, hasKey = false) {
  const layout = { version: 2, w: 30, h: 12, machines: [m, other] };
  const snapshot: FactorySnapshot = { floor: { id: 'f', name: 'Floor', layout, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets: [], arms: [], runsLastHour: 0, running: 0, serverTime: new Date().toISOString(), webhooks: { w1: { hasKey, received24h: 0, refused24h: 0 } } };
  const power = vi.fn(async () => {}), refresh = vi.fn(async () => {});
  useFactoryStore.setState({ enabled: true, snapshot, layout, power, refresh, saved: async () => {} } as never);
  useTicketStore.setState({ boards: [{ id: 'b1', name: 'Projet A' }, { id: 'b2', name: 'Ops' }] } as never);
  return { power };
}
const view = { use: () => {}, takersOf: () => [], leadsTo: () => null, at: () => null } as unknown as FactoryView;
const open = () => {
  const on = { onClose: vi.fn(), onPatch: vi.fn(), onRemove: vi.fn(), onOpenTicket: vi.fn(), onOpenMachine: vi.fn() };
  render(<FactoryMachinePopup machineId="w1" view={view} {...on} />);
  return on;
};

beforeEach(() => { vi.clearAllMocks(); api.webhookCalls.mockResolvedValue({ calls: [], received24h: 0, refused24h: 0, key: null }); Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } }); });
afterEach(() => cleanup());

describe('the key', () => {
  it('cannot be made for a webhook with no board: a call would have nowhere to write (T2)', async () => {
    seed(hook({ defaults: undefined }));
    open();
    expect(await screen.findByText('No key: every call is refused (401).')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Generate key' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Choose a board before generating a key/)).toBeTruthy();
  });

  it('is shown whole once, with a call that works as it is, then only its first characters', async () => {
    seed(hook());
    open();
    const button = await screen.findByRole('button', { name: 'Generate key' });
    /* from now on the server has the key: what the popup reads back is its first characters */
    api.webhookCalls.mockResolvedValue({ calls: [], received24h: 0, refused24h: 0, key: { prefix: 'fx_wh_3f9a', createdAt: new Date().toISOString(), lastUsedAt: null } });
    fireEvent.click(button);
    expect(await screen.findByText(KEY)).toBeTruthy();
    expect(screen.getByText(/You won't see this key again/)).toBeTruthy();
    expect(screen.getByLabelText('Example call with the key').textContent).toContain(`Authorization: Bearer ${KEY}`);
    fireEvent.click(screen.getByRole('button', { name: 'I have copied it' }));
    await waitFor(() => expect(screen.queryByText(KEY)).toBeNull());
    expect(await screen.findByText('fx_wh_3f9a…')).toBeTruthy();
  });

  it('is asked for only once the board just chosen is saved: the server refuses a key to a webhook it knows no board for', async () => {
    seed(hook());
    let done!: () => void;
    useFactoryStore.setState({ saved: () => new Promise<void>((r) => { done = r; }) } as never);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Generate key' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(api.webhookKey).not.toHaveBeenCalled();
    done();
    expect(await screen.findByText(KEY)).toBeTruthy();
  });

  it('asks before a regeneration cuts the callers off, and a cancel changes nothing', async () => {
    api.webhookCalls.mockResolvedValue({ calls: [], received24h: 0, refused24h: 0, key: { prefix: 'fx_wh_3f9a', createdAt: new Date().toISOString(), lastUsedAt: null } });
    seed(hook(), true);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate' }));
    expect(screen.getByText('The current key stops working now. Callers using it will get 401.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.webhookKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(screen.getByText('The webhook will refuse every call until a new key is generated.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Revoke' }).at(-1)!);
    await waitFor(() => expect(api.revokeWebhookKey).toHaveBeenCalledTimes(1));
  });

  it('takes the import banner away once one is made (P13)', async () => {
    seed(hook({ imported: { from: 'ticket-projet-a' }, identifier: 'ticket-projet-a-2' }));
    const on = open();
    expect(screen.getByText(/This floor was imported/).textContent).toContain('"ticket-projet-a" was already taken on this floor: the identifier became "ticket-projet-a-2".');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate key' }));
    await waitFor(() => expect(on.onPatch).toHaveBeenCalledWith('w1', { imported: undefined }));
  });
});

describe('the address', () => {
  it('is copied whole, and said to be local on localhost (D13)', async () => {
    seed(hook());
    open();
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0]!);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/hooks/factory/ticket-projet-a`);
    /* jsdom serves the page from localhost */
    expect(screen.getByText(/LOCAL · This URL is only reachable from this machine/)).toBeTruthy();
  });

  it('refuses an identifier another webhook has, and warns before one that breaks the old URL', () => {
    seed(hook());
    const on = open();
    const field = screen.getByLabelText('Identifier');
    fireEvent.change(field, { target: { value: 'support-inbound' } });
    expect(screen.getByText('Another webhook on this floor already uses this identifier.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save identifier' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'Projet A' } });
    expect(screen.getByText('Use letters, digits and dashes only (1 to 64).')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'projet-a-bugs' } });
    expect(screen.getByText(/The old URL will stop working \(404\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save identifier' }));
    expect(on.onPatch).toHaveBeenCalledWith('w1', { identifier: 'projet-a-bugs' });
  });

  it('follows the name until the webhook has a key, never after (P10)', async () => {
    seed(hook({ name: 'Webhook', identifier: 'webhook' }));
    let on = open();
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Projet B' } }); fireEvent.blur(name);
    expect(on.onPatch).toHaveBeenCalledWith('w1', { name: 'Projet B', identifier: 'projet-b' });
    cleanup();
    api.webhookCalls.mockResolvedValue({ calls: [], received24h: 0, refused24h: 0, key: { prefix: 'fx_wh_3f9a', createdAt: new Date().toISOString(), lastUsedAt: null } });
    seed(hook({ name: 'Webhook', identifier: 'webhook' }), true);
    on = open();
    await screen.findByText('fx_wh_3f9a…');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Projet B' } }); fireEvent.blur(screen.getByLabelText('Name'));
    expect(on.onPatch).toHaveBeenCalledWith('w1', { name: 'Projet B' });
  });
});

describe('the calls', () => {
  it('tell each refusal apart, group repeats, and open the ticket a call created', async () => {
    const at = new Date().toISOString();
    api.webhookCalls.mockResolvedValue({
      received24h: 2, refused24h: 3, key: { prefix: 'fx_wh_3f9a', createdAt: at, lastUsedAt: at },
      calls: [
        { id: 'c3', machineId: 'w1', at, status: 401, reason: 'invalid key', ticketId: null, ticketDisplayId: null, repeat: 2, minute: '' },
        { id: 'c2', machineId: 'w1', at, status: 200, reason: 'external_id sentry-4471', ticketId: 't1', ticketDisplayId: 851, repeat: 1, minute: '' },
        { id: 'c1', machineId: 'w1', at, status: 201, reason: 'Checkout 500 on /api/cart', ticketId: 't1', ticketDisplayId: 851, repeat: 1, minute: '' },
        { id: 'c0', machineId: 'w1', at, status: 422, reason: 'unknown type "bugg"', ticketId: null, ticketDisplayId: null, repeat: 1, minute: '' },
      ],
    });
    seed(hook(), true);
    const on = open();
    /* the dock's own words are on the plate, whatever the tab */
    fireEvent.click(screen.getByRole('tab', { name: /Calls/ }));
    const list = await screen.findByRole('list', { name: 'Last calls' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent?.replace(/^\d\d:\d\d/, ''))).toEqual([
      '401invalid key ×2', '200already created → #851 (external_id sentry-4471)', '201#851 Checkout 500 on /api/cart', '422unknown type "bugg"',
    ]);
    expect(screen.getByText('received').parentElement!.textContent).toBe('2received');
    expect(screen.getByText('refused').parentElement!.textContent).toBe('3refused');
    /* a refusal is flagged on the tab that explains it */
    expect(screen.getByLabelText('needs a look')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: '#851' })[0]!);
    expect(on.onOpenTicket).toHaveBeenCalledWith('t1');
  });

  it('recall the contract while there is none yet', async () => {
    seed(hook());
    open();
    fireEvent.click(screen.getByRole('tab', { name: /Calls/ }));
    expect(await screen.findByText('No call yet')).toBeTruthy();
    expect(screen.getByText('Send the example call from the tool, with the key in the header.')).toBeTruthy();
    expect(screen.getByLabelText('Example call').textContent).toContain('Bearer <your key>');
    expect(screen.getByText('Unknown fields are ignored. Body up to 64 KB, 60 calls a minute.')).toBeTruthy();
  });
});

describe('pause and delete', () => {
  it('pauses through the station switch, and says what a deletion breaks before it does', async () => {
    const { power } = seed(hook());
    const on = open();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(power).toHaveBeenCalledWith('w1', false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete machine…' }));
    expect(screen.getByText('Delete "Projet A"? Its URL and key stop working. Tickets already created stay where they are.')).toBeTruthy();
    expect(on.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(on.onRemove).toHaveBeenCalledWith('w1');
    cleanup();
    seed(hook({ off: true }));
    open();
    expect(screen.getByText('Paused. Calls get 503 and nothing is created. Resume to accept them again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
  });
});

describe('the plate', () => {
  it('says what the dock says on the floor: no key, paused, local', async () => {
    seed(hook({ off: true }));
    open();
    expect(screen.getAllByRole('status').map((e) => e.textContent)).toEqual(expect.arrayContaining(['No key', 'Paused', 'Local']));
    cleanup();
    api.webhookCalls.mockResolvedValue({ calls: [], received24h: 0, refused24h: 0, key: { prefix: 'fx_wh_3f9a', createdAt: new Date().toISOString(), lastUsedAt: null } });
    seed(hook(), true);
    open();
    await screen.findByText('fx_wh_3f9a…');
    const said = screen.getAllByRole('status').map((e) => e.textContent);
    expect(said).not.toContain('No key');
    expect(said).not.toContain('Paused');
  });
});
