/**
 * The reading overlay as an editor and a version comparator (#992 §5). The API is mocked; what is under test is
 * what the user sees and what the overlay sends.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';
import type { DeliverableVersion, DeliverableVersionList, DeliverableVersionMeta, TicketDeliverable } from '@fleex/shared';

vi.mock('../scratchpad/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="rendered">{content}</div>,
}));
vi.mock('../../services/api', async (orig) => ({
  ...(await orig<typeof import('../../services/api')>()),
  fetchDeliverableVersions: vi.fn(),
  fetchDeliverableVersion: vi.fn(),
  saveDeliverableVersion: vi.fn(),
  suggestDeliverableVersionName: vi.fn(() => new Promise(() => {})),
  fetchDeliverable: vi.fn(),
  fetchAgendaExternalLinks: vi.fn(() => new Promise(() => {})),
}));

import * as api from '../../services/api';
import { toast } from '../../lib/toast';
import { useUIStore } from '../../stores/uiStore';
import { DeliverableReadingOverlay } from './DeliverableReadingOverlay';

const V = (n: number) => `# Spec\nintro\nColonnes : ${n === 3 ? 'dates' : `dates v${n}`}\nfin`;

const deliverable = (extra: Partial<TicketDeliverable> = {}): TicketDeliverable => ({
  id: 'd1', ticketId: 't1', agentName: 'Factory → Cadrage', type: 'spec', title: 'Export CSV',
  content: V(3), version: 3, status: 'draft', mentionId: null,
  createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), updatedAt: new Date().toISOString(), ...extra,
});

const meta = (version: number, over: Partial<DeliverableVersionMeta> = {}): DeliverableVersionMeta => ({
  version, name: version === 3 ? 'Correction intro' : version === 2 ? 'Ajout des filtres' : null,
  title: 'Export CSV', status: 'draft', authorKind: version === 3 ? 'human' : 'agent',
  authorName: version === 3 ? 'NaS' : 'Factory → Spec', restoredFrom: null,
  createdAt: new Date(Date.now() - 18 * 3_600_000).toISOString(), isCurrent: version === 3, ...over,
});

const listOf = (versions: DeliverableVersionMeta[], historyStartsAt = 1): DeliverableVersionList => ({
  current: Math.max(...versions.map((v) => v.version)), historyStartsAt, versions,
});

const full = (n: number): DeliverableVersion => ({ ...meta(n), content: V(n) });

const open = async (d: TicketDeliverable = deliverable(), opts?: { compare?: readonly [number, number] }) => {
  await act(async () => useUIStore.getState().openDeliverableOverlay(d, opts));
};
const editor = () => document.querySelector<HTMLTextAreaElement>('[data-deliverable-editor] textarea')!;
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  useUIStore.setState({ deliverableOverlay: null, deliverableOverlayCompare: null });
  vi.mocked(api.fetchDeliverableVersions).mockResolvedValue(listOf([meta(3), meta(2), meta(1)]));
  vi.mocked(api.fetchDeliverableVersion).mockImplementation(async (_id, n) => full(n));
  vi.spyOn(toast, 'success');
  vi.spyOn(toast, 'error');
  vi.spyOn(toast, 'info');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('reading', () => {
  it('shows "v3 · name", Edit and Versions (3) before the copy buttons, and who wrote v3 in the footer (U1, U2, U13)', async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    await screen.findByText('v3 · Correction intro');
    expect(button('Versions (3)')).toBeTruthy();
    expect(button('Edit')).toBeTruthy();
    const footer = document.querySelector('[data-deliverable-footer]')!.textContent!;
    expect(footer).toContain('Factory → Cadrage');
    expect(footer).toContain('created 2d ago');
    expect(footer).toContain('v3 by NaS · 18h ago');
    expect(footer).not.toContain('earlier versions not kept');
  });

  it('greys Versions (1) with "No other version": there is nothing to compare', async () => {
    vi.mocked(api.fetchDeliverableVersions).mockResolvedValue(listOf([meta(1, { isCurrent: true, name: null })]));
    render(<DeliverableReadingOverlay />);
    await open(deliverable({ version: 1 }));
    const versions = await screen.findByRole('button', { name: 'Versions (1)' });
    expect(versions.getAttribute('aria-disabled')).toBe('true');
    fireEvent.mouseEnter(versions);
    expect(screen.getByRole('tooltip').textContent).toBe('No other version');
    fireEvent.click(versions);
    expect(document.querySelector('[data-version-comparator]')).toBeNull();
  });

  it('tells a migrated deliverable apart: its earlier versions were not kept, they did not not exist', async () => {
    vi.mocked(api.fetchDeliverableVersions).mockResolvedValue(listOf([meta(4, { isCurrent: true, name: null })], 4));
    render(<DeliverableReadingOverlay />);
    await open(deliverable({ version: 4 }));
    const versions = await screen.findByRole('button', { name: 'Versions (1)' });
    fireEvent.mouseEnter(versions);
    expect(screen.getByRole('tooltip').textContent).toBe('v4 is the oldest version kept. v1–v3 were not kept.');
    expect(document.querySelector('[data-deliverable-footer]')!.textContent).toContain('earlier versions not kept');
  });

  it('greys Edit on a system deliverable (RG-12): the next regeneration would overwrite any edit', async () => {
    render(<DeliverableReadingOverlay />);
    await open(deliverable({ type: 'ticket-summary' }));
    const edit = button('Edit');
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    fireEvent.mouseEnter(edit);
    expect(screen.getByRole('tooltip').textContent).toBe("Generated automatically — can't be edited");
    fireEvent.click(edit);
    expect(document.querySelector('[data-deliverable-editor]')).toBeNull();
  });
});

describe('editing', () => {
  it('turns the bar into an editor: title field, "Editing v3", Cancel / Save; the copy buttons go away', async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(button('Edit'));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Export CSV');
    expect(screen.getByText('Editing v3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Copy to clipboard/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Detach/ })).toBeNull();
    expect(editor().value).toBe(V(3));
  });

  it('enables Save only for a real change with a title (CA-12) — and flags the empty title', async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(button('Edit'));
    const save = button('Save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(editor(), { target: { value: V(3) + '\nmore' } });
    expect(save.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '' } });
    expect(save.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Title is required');
  });

  it('asks before throwing a draft away (U11): Keep editing keeps it, Discard on ✕ closes, and nothing was saved', async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(button('Edit'));
    fireEvent.change(editor(), { target: { value: 'changed' } });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText('Discard your changes?')).toBeTruthy();
    expect(screen.getByText('Your edits to v3 are not saved and will be lost.')).toBeTruthy();
    fireEvent.click(button('Keep editing'));
    expect(editor().value).toBe('changed');

    fireEvent.click(button(/^Close/));
    fireEvent.click(button('Discard'));
    expect(useUIStore.getState().deliverableOverlay).toBeNull();
    expect(api.saveDeliverableVersion).not.toHaveBeenCalled();
  });

  it('without changes, Escape just goes back to reading — no confirmation for nothing', async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(button('Edit'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Discard your changes?')).toBeNull();
    expect(document.querySelector('[data-deliverable-editor]')).toBeNull();
    expect(useUIStore.getState().deliverableOverlay).not.toBeNull();
  });
});

describe('saving', () => {
  const editAndOpenSave = async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(button('Edit'));
    fireEvent.change(editor(), { target: { value: V(4) } });
    fireEvent.click(button('Save'));
    expect(screen.getByText('Save new version')).toBeTruthy();
  };

  it('saves on top of the version opened, shows one "v4 saved" toast and comes back to reading on v4 (CA-16)', async () => {
    const saved = deliverable({ version: 4, content: V(4) });
    vi.mocked(api.saveDeliverableVersion).mockResolvedValue({ kind: 'created', deliverable: saved, version: meta(4, { isCurrent: true, name: 'Colonnes' }) });
    await editAndOpenSave();
    fireEvent.change(screen.getByLabelText('Version name'), { target: { value: 'Colonnes' } });
    vi.mocked(api.fetchDeliverableVersions).mockResolvedValue(listOf([meta(4, { isCurrent: true, name: 'Colonnes' }), meta(3, { isCurrent: false }), meta(2), meta(1)]));
    await act(async () => fireEvent.click(button('Save v4')));

    expect(api.saveDeliverableVersion).toHaveBeenCalledWith('d1', {
      title: 'Export CSV', content: V(4), status: 'draft', name: 'Colonnes', baseVersion: 3, restoredFrom: null,
    });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('v4 saved');
    expect(document.querySelector('[data-deliverable-editor]')).toBeNull();
    expect(screen.queryByText('Save new version')).toBeNull();
    await screen.findByRole('button', { name: 'Versions (4)' });
    expect(screen.getByText('v4 · Colonnes')).toBeTruthy();
  });

  it('on a network error keeps the draft in the editor and offers Retry, which replays the same request (CA-15)', async () => {
    vi.mocked(api.saveDeliverableVersion).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await editAndOpenSave();
    await act(async () => fireEvent.click(button('Save v4')));

    expect(toast.error).toHaveBeenCalledWith("Couldn't save v4", expect.objectContaining({
      detail: 'Network error. Your changes are still in the editor.',
      action: expect.objectContaining({ label: 'Retry' }),
    }));
    expect(screen.queryByText('Save new version')).toBeNull();
    expect(editor().value).toBe(V(4));

    vi.mocked(api.saveDeliverableVersion).mockResolvedValueOnce({ kind: 'created', deliverable: deliverable({ version: 4, content: V(4) }), version: meta(4, { isCurrent: true }) });
    const retry = vi.mocked(toast.error).mock.calls[0]![1]!.action!;
    await act(async () => retry.onClick());
    expect(vi.mocked(api.saveDeliverableVersion).mock.calls[1]).toEqual(vi.mocked(api.saveDeliverableVersion).mock.calls[0]);
    expect(toast.success).toHaveBeenCalledWith('v4 saved');
    expect(document.querySelector('[data-deliverable-editor]')).toBeNull();
  });

  it('on a conflict, "Save on top" re-sends the draft on the new current version, with the same name and status (RG-6)', async () => {
    const theirs = meta(4, { isCurrent: true, authorName: 'Factory → Cadrage', authorKind: 'agent', createdAt: new Date(Date.now() - 4 * 60_000).toISOString() });
    vi.mocked(api.saveDeliverableVersion)
      .mockResolvedValueOnce({ kind: 'conflict', current: theirs, currentVersion: 4 })
      .mockResolvedValueOnce({ kind: 'created', deliverable: deliverable({ version: 5 }), version: meta(5, { isCurrent: true }) });
    await editAndOpenSave();
    fireEvent.change(screen.getByLabelText('Version name'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByLabelText('Mark as final'));
    await act(async () => fireEvent.click(button('Save v4')));

    expect(screen.getByText('v4 was saved while you were editing')).toBeTruthy();
    expect(screen.getByText('Factory → Cadrage saved v4 4m ago. Your changes start from v3.')).toBeTruthy();

    fireEvent.click(button('Compare with v4'));
    await waitFor(() => expect(document.querySelector('[data-unified-diff]')).not.toBeNull());
    expect(button('Hide comparison')).toBeTruthy();

    await act(async () => fireEvent.click(button('Save on top (creates v5)')));
    expect(vi.mocked(api.saveDeliverableVersion).mock.calls[1]![1]).toEqual({
      title: 'Export CSV', content: V(4), status: 'final', name: 'Mine', baseVersion: 4, restoredFrom: null,
    });
    expect(toast.success).toHaveBeenCalledWith('v5 saved');
  });

  it('on a conflict, "Discard my changes" shows the latest version and says so', async () => {
    vi.mocked(api.saveDeliverableVersion).mockResolvedValueOnce({ kind: 'conflict', current: meta(4, { isCurrent: true }), currentVersion: 4 });
    vi.mocked(api.fetchDeliverable).mockResolvedValue(deliverable({ version: 4, content: 'theirs' }));
    await editAndOpenSave();
    await act(async () => fireEvent.click(button('Save v4')));
    await act(async () => fireEvent.click(button('Discard my changes')));

    expect(toast.info).toHaveBeenCalledWith('Your changes were discarded. Showing v4.');
    expect(document.querySelector('[data-deliverable-editor]')).toBeNull();
    expect(useUIStore.getState().deliverableOverlay!.version).toBe(4);
    expect(screen.getByTestId('rendered').textContent).toBe('theirs');
  });
});

describe('comparator', () => {
  const openComparator = async () => {
    render(<DeliverableReadingOverlay />);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Versions (3)' }));
    await waitFor(() => expect(document.querySelectorAll('[data-column] [data-testid="rendered"]').length).toBe(2));
  };
  const column = (side: 'left' | 'right') => document.querySelector<HTMLElement>(`[data-column="${side}"]`)!;
  const toSource = (side: 'left' | 'right') => fireEvent.click(column(side).querySelector('[aria-label="Source"]')!);
  const marked = (side: 'left' | 'right') => [...column(side).querySelectorAll('[data-marked]')].map((el) => el.getAttribute('data-line'));

  it('opens maximized on v2 / v3, both Rendered, with no Edit (U8, CA-17)', async () => {
    await openComparator();
    expect(document.querySelector('.deliverable-overlay-panel')!.getAttribute('data-placement')).toBe('maximized');
    expect(screen.getByLabelText('Left version').textContent).toContain('v2 · Ajout des filtres');
    expect(screen.getByLabelText('Right version').textContent).toContain('v3 · Correction intro');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    fireEvent.click(button('Back to document'));
    expect(document.querySelector('.deliverable-overlay-panel')!.getAttribute('data-placement')).toBe('centered');
  });

  it('tints changed lines only when both columns show Source (U14, D11): Rendered is never highlighted, and mixed views neither', async () => {
    await openComparator();
    toSource('right');
    expect(marked('left')).toEqual([]);
    expect(marked('right')).toEqual([]);

    toSource('left');
    expect(marked('left')).toEqual(['3']);
    expect(marked('right')).toEqual(['3']);
    expect(column('left').querySelector('[data-marked]')!.getAttribute('data-marked')).toBe('del');
    expect(column('right').querySelector('[data-marked]')!.getAttribute('data-marked')).toBe('add');
  });

  it('warns and highlights nothing when both sides show the same version', async () => {
    await openComparator();
    fireEvent.click(screen.getByLabelText('Left version'));
    fireEvent.click(document.querySelector('[role="option"][data-version="3"]')!);
    toSource('left');
    toSource('right');
    expect(screen.getByText('Same version on both sides. Pick another version on one side to see what changed.')).toBeTruthy();
    expect(marked('left')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });

  it('lists each version with its name or "unnamed", status, author kind and the current chip (U9)', async () => {
    await openComparator();
    fireEvent.click(screen.getByLabelText('Left version'));
    const rows = [...document.querySelectorAll('[role="option"]')];
    expect(rows.map((r) => r.getAttribute('data-version'))).toEqual(['3', '2', '1']);
    expect(rows[0]!.textContent).toContain('current');
    expect(rows[2]!.querySelector('.italic')!.textContent).toBe('unnamed');
    expect(rows.map((r) => r.querySelector('[data-author-kind]')!.getAttribute('data-author-kind'))).toEqual(['human', 'agent', 'agent']);
  });

  it('Restore opens the save modal on that version, named "Restored from v2" without asking Haiku, and sends restoredFrom (RG-9)', async () => {
    vi.mocked(api.saveDeliverableVersion).mockResolvedValue({ kind: 'created', deliverable: deliverable({ version: 4, content: V(2) }), version: meta(4, { isCurrent: true }) });
    await openComparator();
    const restore = button('Restore');
    fireEvent.mouseEnter(restore);
    expect(screen.getByRole('tooltip').textContent).toBe('Restoring v2 creates v4. Nothing is overwritten.');
    fireEvent.click(restore);

    expect((screen.getByLabelText('Version name') as HTMLInputElement).value).toBe('Restored from v2');
    expect(api.suggestDeliverableVersionName).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(button('Save v4')));
    expect(api.saveDeliverableVersion).toHaveBeenCalledWith('d1', expect.objectContaining({ content: V(2), baseVersion: 3, restoredFrom: 2, name: 'Restored from v2' }));
    expect(document.querySelector('[data-version-comparator]')).toBeNull();
  });

  it('fetches each version once per overlay lifetime: versions never change, so the cache never goes stale', async () => {
    await openComparator();
    fireEvent.click(button('Back to document'));
    fireEvent.click(button('Versions (3)'));
    await waitFor(() => expect(document.querySelectorAll('[data-column] [data-testid="rendered"]').length).toBe(2));
    expect(vi.mocked(api.fetchDeliverableVersion).mock.calls.map((c) => c[1]).sort()).toEqual([2, 3]);
  });

  it('a revision line of the timeline opens the comparator on the pair it names (S9)', async () => {
    render(<DeliverableReadingOverlay />);
    await open(deliverable(), { compare: [1, 2] });
    await waitFor(() => expect(screen.getByLabelText('Left version').textContent).toContain('v1'));
    expect(screen.getByLabelText('Right version').textContent).toContain('v2');
    expect(document.querySelector('.deliverable-overlay-panel')!.getAttribute('data-placement')).toBe('maximized');
  });
});
