import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import type { TicketDeliverable } from '@fleex/shared';
import { useUIStore } from '../../../stores/uiStore';
import { RevisionLine } from './RevisionLine';

afterEach(() => {
  cleanup();
  useUIStore.setState({ deliverableOverlay: null, deliverableOverlayCompare: null });
});

const d = { id: 'd1', ticketId: 't1', title: 'SPEC', version: 5 } as TicketDeliverable;

describe('RevisionLine', () => {
  it('reads "↳ v4 · name · by Author", the author in the accent colour for a person', () => {
    render(<RevisionLine revision={{ deliverableId: 'd1', version: 4, name: 'Colonnes de dates', authorName: 'NaS', authorKind: 'human' }} deliverables={[d]} />);
    expect(screen.getByRole('button').textContent).toBe('↳v4·Colonnes de dates·by NaS');
    expect(document.querySelector('[data-author-kind="human"]')!.className).toContain('--theme-accent');
  });

  it('tints an agent author purple and leaves out a missing name', () => {
    render(<RevisionLine revision={{ deliverableId: 'd1', version: 2, name: null, authorName: 'Factory → Spec', authorKind: 'agent' }} deliverables={[d]} />);
    expect(screen.getByRole('button').textContent).toBe('↳v2·by Factory → Spec');
    expect(document.querySelector('[data-author-kind="agent"]')!.className).toContain('--tint-purple-text');
  });

  it('opens the deliverable on its current version with the comparator on v(n-1) / vn (S9): one click shows what changed', async () => {
    render(<RevisionLine revision={{ deliverableId: 'd1', version: 4, name: null, authorName: 'NaS', authorKind: 'human' }} deliverables={[d]} />);
    await act(async () => fireEvent.click(screen.getByRole('button')));
    expect(useUIStore.getState().deliverableOverlay).toBe(d);
    expect(useUIStore.getState().deliverableOverlayCompare).toEqual([3, 4]);
  });
});
