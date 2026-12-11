import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

vi.mock('../../../services/api', async (orig) => ({
  ...(await orig<typeof import('../../../services/api')>()),
  suggestDeliverableVersionName: vi.fn(),
}));

import * as api from '../../../services/api';
import { SaveVersionModal } from './SaveVersionModal';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const base = { version: 3, title: 'Spec', content: 'a\nColonnes : dates\nc', status: 'draft' as const };
const draft = { title: 'Spec', content: 'a\nColonnes : date d’arrivée\nc' };
const nameField = () => screen.getByLabelText('Version name') as HTMLInputElement;

let pending: ReturnType<typeof deferred<string>>[];
beforeEach(() => {
  pending = [];
  vi.mocked(api.suggestDeliverableVersionName).mockImplementation(() => {
    const d = deferred<string>();
    pending.push(d);
    return d.promise;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderModal = (over: Partial<Parameters<typeof SaveVersionModal>[0]> = {}) => {
  const onSave = vi.fn();
  render(
    <SaveVersionModal deliverableId="d1" base={base} draft={draft} restoredFrom={null} saving={false} onCancel={() => {}} onSave={onSave} {...over} />,
  );
  return { onSave };
};

describe('SaveVersionModal', () => {
  it('shows what will be saved and lets Save run before Haiku answers (D5, CA-13): a slow suggestion must never hold the user', () => {
    const { onSave } = renderModal();
    expect(screen.getByText('Save new version')).toBeTruthy();
    expect(screen.getByText('A new version (v4) will be saved. v3 stays in the history.')).toBeTruthy();
    expect(screen.getByText('Changes from v3')).toBeTruthy();
    expect(nameField().placeholder).toBe('Suggesting a name…');
    expect(api.suggestDeliverableVersionName).toHaveBeenCalledWith('d1', { baseVersion: 3, title: 'Spec', content: draft.content }, expect.anything());

    fireEvent.click(screen.getByRole('button', { name: 'Save v4' }));
    expect(onSave).toHaveBeenCalledWith({ name: null, status: 'draft' });
  });

  it('fills the field with the suggestion when the user typed nothing', async () => {
    renderModal();
    await act(async () => pending[0]!.resolve('Colonnes de dates'));
    expect(nameField().value).toBe('Colonnes de dates');
    expect(screen.getByText('Suggested by Haiku. Edit it, or leave it empty.')).toBeTruthy();
  });

  it('never overwrites a name typed while the suggestion was loading (RG-10) — the user’s words win over the model’s', async () => {
    renderModal();
    fireEvent.change(nameField(), { target: { value: 'Mon nom' } });
    await act(async () => pending[0]!.resolve('Colonnes de dates'));
    expect(nameField().value).toBe('Mon nom');
  });

  it('↻ replaces even a typed name (T3): asking again is an explicit request for the model’s name', async () => {
    renderModal();
    await act(async () => pending[0]!.reject(new Error('503')));
    fireEvent.change(nameField(), { target: { value: 'Mon nom' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest another name' }));
    await act(async () => pending[1]!.resolve('Autre nom'));
    expect(nameField().value).toBe('Autre nom');
  });

  it('ignores an answer that lands after Save was clicked: the version is already named (or not) as the user saved it', async () => {
    const { onSave } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Save v4' }));
    await act(async () => pending[0]!.resolve('Late name'));
    expect(nameField().value).toBe('');
    expect(onSave).toHaveBeenCalledWith({ name: null, status: 'draft' });
  });

  it('says the suggestion is unavailable and keeps ↻, so saving without a name stays a normal path (CA-14)', async () => {
    const { onSave } = renderModal();
    await act(async () => pending[0]!.reject(new Error('503')));
    expect(screen.getByText('Suggestion unavailable. You can save without a name.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Suggest another name' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save v4' }));
    expect(onSave).toHaveBeenCalledWith({ name: null, status: 'draft' });
  });

  it('pre-checks Mark as final from the base status and sends what the box says (D3 revised)', () => {
    const { onSave } = renderModal({ base: { ...base, status: 'final' } });
    const box = screen.getByLabelText('Mark as final') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText('v3 is final. Uncheck to save this version as a draft.')).toBeTruthy();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save v4' }));
    expect(onSave).toHaveBeenCalledWith({ name: null, status: 'draft' });
  });

  it('a restore comes named "Restored from vK" and does not ask Haiku (RG-9)', () => {
    const { onSave } = renderModal({ restoredFrom: 2 });
    expect(api.suggestDeliverableVersionName).not.toHaveBeenCalled();
    expect(nameField().value).toBe('Restored from v2');
    fireEvent.click(screen.getByRole('button', { name: 'Save v4' }));
    expect(onSave).toHaveBeenCalledWith({ name: 'Restored from v2', status: 'draft' });
  });

  it('cannot be clicked twice while the save is in flight', () => {
    const { onSave } = renderModal({ saving: true });
    const save = screen.getByRole('button', { name: /Save v4/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
  });
});
