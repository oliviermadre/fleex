import { describe, expect, it } from 'vitest';
import type { BoxView } from './scene';
import { contrast, contrastWithWhite, logoInk, logoOf, signBg, signOf } from './signs';
import { LOGOS } from './logos';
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

describe('signBg', () => {
  const all = [...Object.values(EXEC), '#2fbf65', '#f5a524', '#4f9cf5', '#9aa3ad', '#22d3ee', '#67e8f9', '#ffffff'];
  it('white text on every sign reads at 4.5:1 at least', () => {
    for (const c of all) expect(contrastWithWhite(signBg(c)), c).toBeGreaterThanOrEqual(4.5);
  });
  it('a colour dark enough already is kept', () => {
    expect(signBg('#1e3a8a')).toBe('#1e3a8a');
  });
  it('a light colour keeps its hue: yellow turns ochre, not grey', () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(signBg(EXEC.human_gate!).slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b!);
    expect(g).toBeGreaterThan(b!);
  });
});

describe('logoOf', () => {
  const st = (exec: string) => V({ kind: 'station', m: { id: 's', kind: 'station', exec, x: 0, y: 0, w: 4, h: 3 } });
  it('every kind of station has its logo, and every logo is drawn', () => {
    for (const exec of Object.keys(EXEC)) { const l = logoOf(st(exec)); expect(l, exec).not.toBeNull(); expect(LOGOS[l!], exec).toBeDefined(); }
  });
  it('a gate is a stamp, a set-status a tag, an exit a check or a bin', () => {
    expect(logoOf(st('human_gate'))).toBe('stamp');
    expect(logoOf(st('native'))).toBe('tag');
    expect(logoOf(V({ kind: 'status', m: { id: 's', kind: 'station', exec: 'native', x: 0, y: 0, w: 2, h: 2 } }))).toBe('tag');
    expect(logoOf(V({ kind: 'exit', m: { id: 'e', kind: 'exit', x: 0, y: 0, w: 2, h: 2 } }))).toBe('check');
    expect(logoOf(V({ kind: 'exit', m: { id: 'e', kind: 'exit', status: 'cancelled', x: 0, y: 0, w: 2, h: 2 } }))).toBe('bin');
  });
  it('docks and teleporters have theirs; a zone has none', () => {
    for (const k of ['desk', 'intake', 'webhook', 'scheduler', 'github']) { const l = logoOf(V({ kind: 'dock', m: { id: 'd', kind: k, source: 'gmail', x: 0, y: 0, w: 2, h: 2 } })); expect(LOGOS[l!], k).toBeDefined(); }
    expect(logoOf(V({ kind: 'port', dep: true, line: 'x', name: 'x', color: '#22c3b0', m: { id: 'p', kind: 'teleporter', x: 0, y: 0, w: 1, h: 1 } }))).toBe('port');
    expect(logoOf(V({ kind: 'zone', stock: 0, m: { id: 'z', kind: 'zone', x: 0, y: 0, w: 3, h: 2 } }))).toBeNull();
  });
});

describe('logoInk', () => {
  it('white on a block dark enough, a dark shade of it on a light one: the logo always stands out (3:1)', () => {
    expect(logoInk('#9b7bf7')).toBe('#ffffff');
    expect(logoInk('#f5c330')).not.toBe('#ffffff');
    for (const c of [...Object.values(EXEC), '#2fbf65', '#9aa3ad', '#22d3ee', '#ffffff', '#f5e6a8']) expect(contrast(logoInk(c), c), c).toBeGreaterThanOrEqual(3);
  });
});
