/**
 * One switch per feature of the chiefs: what the page shows of a feature follows its switch, and the chief panel lists
 * the switches. A server from before the switches says nothing of them, and every feature then counts as on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { FactoryChiefPanel, ReceiptCard, StationChiefCard, useChiefPanel } from './FactoryChiefBits';
import { useFactoryStore } from './factoryStore';
import { factoryApi } from './factoryApi';
import type { ChiefFeature, ChiefView, FactorySnapshot, StationSpec } from './types';

vi.mock('./factoryApi', async (original) => {
  const real = await original<typeof import('./factoryApi')>();
  return { factoryApi: { ...real.factoryApi, chiefFeatures: vi.fn(async () => ({ on: true, features: {} })), receipt: vi.fn(async () => null), chiefCases: vi.fn(async () => ({ cases: [] })) } };
});

const agent: StationSpec = { id: 'dev', kind: 'station', x: 1, y: 1, w: 3, h: 3, name: 'Dev', exec: 'agent', ref: 'builder', outcomes: ['done'], cap: 2 };
const gate: StationSpec = { id: 'qa', kind: 'station', x: 8, y: 1, w: 3, h: 3, name: 'Check', exec: 'human_gate', outcomes: ['approve', 'reject'], cap: 8 };

function chief(on: boolean, features?: Partial<Record<ChiefFeature, boolean>>): void {
  const all = { andon: false, gates: false, receipt: false, atelier: false, who: false, handover: false, kaizen: false, multi: false, ...features };
  const view: ChiefView = { on, ...(features ? { features: all } : {}), deciders: {}, chiefs: [], drafts: {}, shadows: {}, thinking: {}, trials: {}, proposals: [] };
  useFactoryStore.setState({ snapshot: { chief: view, seq: 1 } as unknown as FactorySnapshot, refresh: async () => {} } as never);
}

beforeEach(() => { useChiefPanel.setState({ tab: null }); });
afterEach(() => cleanup());

describe('the chiefs, one feature at a time', () => {
  it('a station shows no chief card while its features are off; Andon alone shows the cord, not the ladder', () => {
    chief(true, {});
    const { container, rerender } = render(<StationChiefCard m={agent} onPatch={() => {}} />);
    expect(container.textContent).toBe('');
    chief(true, { andon: true });
    rerender(<StationChiefCard m={agent} onPatch={() => {}} />);
    expect(screen.getByText("Its agents' questions go to")).toBeTruthy();
    rerender(<StationChiefCard m={gate} onPatch={() => {}} />);
    expect(container.textContent).toBe('');
  });
  it('the receipt shows only with its feature on, and never with the chief mode off', () => {
    chief(true, { andon: true });
    const { container, rerender } = render(<ReceiptCard ticketId="t1" />);
    expect(container.textContent).toBe('');
    chief(false, { receipt: true });
    rerender(<ReceiptCard ticketId="t1" />);
    expect(container.textContent).toBe('');
    chief(true, { receipt: true });
    rerender(<ReceiptCard ticketId="t1" />);
    expect(screen.getByText('Receipt')).toBeTruthy();
  });
  it('a server that says nothing of the switches: every feature counts as on', () => {
    chief(true);
    render(<ReceiptCard ticketId="t1" />);
    expect(screen.getByText('Receipt')).toBeTruthy();
  });
  it('the panel opens on the switches, hides the tabs of features off, and switches one on', async () => {
    chief(true, {});
    useChiefPanel.getState().open();
    render(<FactoryChiefPanel onOpenTicket={() => {}} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Features', 'Register']);
    const andon = screen.getByRole('switch', { name: "Answer the agents' questions" });
    expect(andon.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(andon);
    await waitFor(() => expect(factoryApi.chiefFeatures).toHaveBeenCalledWith(['andon'], []));
  });
});
