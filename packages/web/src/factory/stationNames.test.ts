import { describe, it, expect } from 'vitest';
import { holderOf, refusal, sharedNames, type NamedFloor } from './stationNames';
import type { MachineSpec } from './types';

const station = (id: string, name: string): MachineSpec => ({ id, kind: 'station', x: 0, y: 0, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8 } as MachineSpec);
const zone = (id: string, name: string): MachineSpec => ({ id, kind: 'zone', x: 0, y: 0, w: 2, h: 2, name, release: 'manual' } as MachineSpec);
const floors: NamedFloor[] = [
  { id: 'default', name: 'Accueil', machines: [station('a', 'Dispatch'), station('b', 'TLDR'), station('c', 'tldr '), zone('z', 'Dispatch'), station('u', '')] },
  { id: 'up', name: 'Support', machines: [station('d', 'Dispatch'), station('e', 'Fix'), station('v', '')] },
];

describe('station names', () => {
  it('finds the stations that share a name, on a floor or across floors; zones and unnamed stations share nothing', () => {
    const shared = sharedNames(floors);
    expect([...shared.keys()].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(shared.get('a')).toEqual([{ id: 'd', floorId: 'up', floor: 'Support' }]);
    expect(shared.get('b')).toEqual([{ id: 'c', floorId: 'default', floor: 'Accueil' }]);
  });

  it('says who has a name', () => {
    expect(holderOf(' fix', 'a', floors)).toMatchObject({ id: 'e' });
    expect(holderOf('Fix', 'e', floors)).toBeNull();
    expect(holderOf('', 'a', floors)).toBeNull();
  });

  it('holds back a change to a station that shares its name, and a rename to a name taken; lets the rest through', () => {
    const a = floors[0]!.machines[0]!, e = floors[1]!.machines[1]!;
    expect(refusal(a, { ref: 'other' } as Partial<MachineSpec>, floors, 'default')).toMatch(/station on Support.*name of its own/);
    expect(refusal(floors[0]!.machines[1]!, { ref: 'x' } as Partial<MachineSpec>, floors, 'default')).toMatch(/on this floor/);
    expect(refusal(a, { x: 3, w: 7 }, floors, 'default')).toBeNull();
    expect(refusal(a, { name: 'Dispatch support' }, floors, 'default')).toBeNull();
    expect(refusal(a, { name: 'FIX' }, floors, 'default')).toMatch(/on Support is already named "FIX"/);
    expect(refusal(e, { ref: 'other' } as Partial<MachineSpec>, floors, 'up')).toBeNull();
    expect(refusal(e, { name: 'tldr' }, floors, 'up')).toMatch(/on Accueil/);
    expect(refusal(floors[0]!.machines[3]!, { name: 'Dispatch' }, floors, 'default')).toBeNull();
  });
});
