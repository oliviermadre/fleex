import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { FactoryStationName } from './FactoryStationName';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import type { FactoryLayout, FactorySnapshot, MachineSpec, StationSpec } from './types';

const station = (id: string, name: string): StationSpec => ({ id, kind: 'station', x: 0, y: 0, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8 });
const layout: FactoryLayout = { w: 20, h: 10, machines: [station('a', 'TLDR'), station('b', 'TLDR'), station('c', 'Build')] };
const field = () => screen.getByLabelText('Name') as HTMLInputElement;
const type = (v: string) => { fireEvent.change(field(), { target: { value: v } }); fireEvent.blur(field()); };
let onPatch: ReturnType<typeof vi.fn<(patch: Partial<MachineSpec>) => void>>;

beforeEach(() => {
  onPatch = vi.fn();
  useFactoryStore.setState({ floors: [], floorStates: {}, layout, snapshot: { floor: { id: 'default', name: 'Delivery', layout }, tickets: [] } as unknown as FactorySnapshot, saved: async () => {} } as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('FactoryStationName', () => {
  it('says that a station shares its name, and saves the name that sets it apart', () => {
    render(<FactoryStationName m={layout.machines[0] as StationSpec} onPatch={onPatch} />);
    expect(screen.getByRole('alert').textContent).toMatch(/A station on this floor has the same name.*nothing else of it can be changed/);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    type('TLDR dev');
    expect(onPatch).toHaveBeenCalledWith({ name: 'TLDR dev' });
  });

  it('does not save a name another station has, and says why', () => {
    render(<FactoryStationName m={layout.machines[2] as StationSpec} onPatch={onPatch} />);
    expect(screen.queryByRole('alert')).toBeNull();
    type('tldr ');
    expect(onPatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Another station on this floor already has this name/);
    type('Build & test');
    expect(onPatch).toHaveBeenCalledWith({ name: 'Build & test' });
  });

  it('asks for a name with ✨ and applies the one that comes back', async () => {
    const suggest = vi.spyOn(factoryApi, 'suggestName').mockResolvedValue({ name: 'Compile' });
    render(<FactoryStationName m={layout.machines[2] as StationSpec} onPatch={onPatch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a name' }));
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith({ name: 'Compile' }));
    expect(suggest).toHaveBeenCalledWith('c');
    /* a refusal (no model, no answer) changes nothing: the call already said why */
    suggest.mockRejectedValue(new Error('no model'));
    onPatch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a name' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Suggest a name' }) as HTMLButtonElement).disabled).toBe(false));
    expect(onPatch).not.toHaveBeenCalled();
  });
});
