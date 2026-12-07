import { describe, expect, it } from 'vitest';
import type { BoxView } from './scene';
import { signOf } from './signs';
import { EXEC } from './skins/three/words';

const V = (v: unknown) => v as BoxView;

describe('signOf', () => {
  it("station: its name, its kind's colour", () => {
    expect(signOf(V({ kind: 'station', m: { id: 's', kind: 'station', exec: 'agent', name: 'Build', x: 0, y: 0, w: 4, h: 3 } }))).toEqual({ kind: 'agent', text: 'Build', color: EXEC.agent, count: null });
    expect(signOf(V({ kind: 'station', m: { id: 's', kind: 'station', exec: 'agent', x: 0, y: 0, w: 4, h: 3 } }))!.text).toBe('AGENT');
  });
  it('zone: name and how many tickets it holds', () => {
    expect(signOf(V({ kind: 'zone', stock: 3, m: { id: 'z', kind: 'zone', name: 'Todo', x: 0, y: 0, w: 3, h: 2 } }))).toMatchObject({ kind: 'zone', text: 'Todo', count: 3 });
  });
  it('departure: where it leads; arrival: its name', () => {
    const port = (dep: boolean) => V({ kind: 'port', dep, name: 'Departure', line: '→ Doing Manual', color: '#22c3b0', m: { id: 't', kind: 'teleporter', x: 0, y: 0, w: 1, h: 1 } });
    expect(signOf(port(true))!.text).toBe('→ Doing Manual');
    expect(signOf(port(false))!.text).toBe('Departure');
  });
  it('exit: its name, green', () => {
    expect(signOf(V({ kind: 'exit', m: { id: 'e', kind: 'exit', name: 'Shipped', x: 0, y: 0, w: 2, h: 2 } }))).toMatchObject({ kind: 'exit', text: 'Shipped', color: '#2fbf65' });
  });
  it('label: no sign', () => {
    expect(signOf(V({ kind: 'label', m: { id: 'l', kind: 'label', text: 'X', x: 0, y: 0, w: 1, h: 1 } }))).toBeNull();
  });
});
