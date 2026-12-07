import { describe, expect, it } from 'vitest';
import { configPlates, placeLabels, type PlateBox } from './configPlates';
import { EXEC } from './skins/three/words';
import type { ArmView, BeltView, BoxView, Scene } from './scene';

const S = (o: { boxes?: unknown[]; belts?: unknown[]; arms?: unknown[] }): Pick<Scene, 'boxes' | 'belts' | 'arms'> =>
  ({ boxes: (o.boxes ?? []) as BoxView[], belts: (o.belts ?? []) as BeltView[], arms: (o.arms ?? []) as ArmView[] });
const texts = (p: { lines: { text: string }[] }) => p.lines.map((l) => l.text);
const belt = (gantry: unknown, toll: unknown = null) => ({ m: { id: 'b1', kind: 'belt', x: 4, y: 2, w: 1, h: 1, dir: 0 }, gantry, toll });

describe('configPlates', () => {
  it('station: kind word, name, model', () => {
    const [p] = configPlates(S({ boxes: [{ kind: 'station', m: { id: 's', kind: 'station', exec: 'agent', name: 'Build', x: 0, y: 0, w: 4, h: 3 }, model: 'claude-sonnet-4-5' }] }));
    expect(p!.lines).toEqual([{ text: 'AGENT · Build' }, { text: 'claude-sonnet-4-5', mono: true }]);
    expect(p!.color).toBe(EXEC.agent);
    expect([p!.x, p!.y]).toEqual([2, 1.5]);
  });
  it('status station: the status it sets', () => {
    const [p] = configPlates(S({ boxes: [{ kind: 'status', m: { id: 's', kind: 'station', exec: 'native', sets: 'done', x: 0, y: 0, w: 2, h: 2 } }] }));
    expect(texts(p!)[0]).toBe('SET DONE');
  });
  it('zone: name, release and limit', () => {
    const z = (limit?: number) => ({ kind: 'zone', m: { id: 'z', kind: 'zone', name: 'Inbound', release: 'manual', limit, x: 0, y: 0, w: 3, h: 2 } });
    expect(texts(configPlates(S({ boxes: [z(5)] }))[0]!)).toEqual(['Inbound', 'manual · limit 5']);
    expect(texts(configPlates(S({ boxes: [z()] }))[0]!)).toEqual(['Inbound', 'manual']);
  });
  it('desk / intake: kind or source, name', () => {
    const [p] = configPlates(S({ boxes: [{ kind: 'dock', m: { id: 'i', kind: 'intake', source: 'gmail', name: 'Inbox', x: 0, y: 0, w: 3, h: 2 } }] }));
    expect(texts(p!)).toEqual(['GMAIL · Inbox']);
    const [d] = configPlates(S({ boxes: [{ kind: 'dock', m: { id: 'd', kind: 'desk', name: 'Desk', x: 0, y: 0, w: 3, h: 2 } }] }));
    expect(texts(d!)).toEqual(['DESK · Desk']);
  });
  it('gantry: what it sets', () => {
    const ps = configPlates(S({ belts: [belt({ lines: ['status → reviewing'], set: 1 })] }));
    expect(ps).toHaveLength(1);
    expect(ps[0]!.lines).toEqual([{ text: 'status → reviewing', mono: true }]);
    expect([ps[0]!.x, ps[0]!.y]).toEqual([4.5, 2.5]);
  });
  it('toll: its rules, red to reject, green to pass', () => {
    const [p] = configPlates(S({ belts: [belt({ lines: ['status → reviewing', 'reject: fix'], set: 1 }, { ex: 0, ey: 0, hx: 0, hy: 0, carried: null })] }));
    expect(p!.lines).toEqual([{ text: 'status → reviewing', mono: true }, { text: 'reject: fix', mono: true, color: '#ef4444' }]);
    const [q] = configPlates(S({ belts: [belt({ lines: ['✓ type is fix'], set: 0, pass: true }, { ex: 0, ey: 0, hx: 0, hy: 0, carried: null })] }));
    expect(q!.lines[0]!.color).toBe('#2fbf65');
  });
  it('toll without rules keeps the scene wording', () => {
    const [p] = configPlates(S({ belts: [belt({ lines: ['rejects nothing yet'], set: 0 }, { ex: 0, ey: 0, hx: 0, hy: 0, carried: null })] }));
    expect(texts(p!)).toEqual(['rejects nothing yet']);
  });
  it('arm: its rule at its base; none without a rule', () => {
    const arm = (tag: string | null) => ({ m: { id: 'a', kind: 'arm' }, bx: 7, by: 3, tag });
    const [p] = configPlates(S({ arms: [arm('type is fix')] }));
    expect(p!.lines).toEqual([{ text: 'type is fix', mono: true }]);
    expect([p!.x, p!.y, p!.m]).toEqual([7, 3, null]);
    expect(configPlates(S({ arms: [arm(null)] }))).toEqual([]);
  });
  it('plain belt, label, area: no plate', () => {
    expect(configPlates(S({ belts: [belt(null)], boxes: [{ kind: 'label', m: { id: 'l', kind: 'label', text: 'X', x: 0, y: 0, w: 1, h: 1 } }] }))).toEqual([]);
  });
  it('three lines at most, the third ending with …', () => {
    const [p] = configPlates(S({ belts: [belt({ lines: ['r1', 'r2', 'r3', 'r4', 'r5'], set: 0 }, { ex: 0, ey: 0, hx: 0, hy: 0, carried: null })] }));
    expect(texts(p!)).toEqual(['r1', 'r2', 'r3 …']);
  });
  it('teleporter: name and where it leads', () => {
    const [p] = configPlates(S({ boxes: [{ kind: 'port', m: { id: 't', kind: 'teleporter', role: 'departure', x: 0, y: 0, w: 1, h: 1 }, name: 'To Delivery', line: '→ Delivery · Arrival', color: '#22c3b0' }] }));
    expect(texts(p!)).toEqual(['To Delivery', '→ Delivery · Arrival']);
    expect(p!.color).toBe('#22c3b0');
  });
  it('exit: its name', () => {
    const [p] = configPlates(S({ boxes: [{ kind: 'exit', m: { id: 'e', kind: 'exit', name: 'Shipped', x: 0, y: 0, w: 2, h: 2 } }] }));
    expect(texts(p!)).toEqual(['Shipped']);
  });
});

describe('short labels', () => {
  const short = (S0: Parameters<typeof configPlates>[0]) => configPlates(S0).map((p) => p.short.text);
  it('a station: its name; without one, its kind', () => {
    expect(short(S({ boxes: [{ kind: 'station', m: { id: 's', kind: 'station', exec: 'agent', name: 'Build', x: 0, y: 0, w: 4, h: 3 }, model: 'm' }] }))).toEqual(['Build']);
    expect(short(S({ boxes: [{ kind: 'station', m: { id: 's', kind: 'station', exec: 'agent', x: 0, y: 0, w: 4, h: 3 }, model: null }] }))).toEqual(['AGENT']);
  });
  it('a departure: where it leads; an arrival: its name', () => {
    const port = (dep: boolean) => ({ kind: 'port', dep, m: { id: 't', kind: 'teleporter', x: 0, y: 0, w: 1, h: 1 }, name: 'Departure', line: '→ Doing Manual', color: '#22c3b0' });
    expect(short(S({ boxes: [port(true)] }))).toEqual(['→ Doing Manual']);
    expect(short(S({ boxes: [port(false)] }))).toEqual(['Departure']);
  });
  it('a toll: its first line, and how many more', () => {
    const [p] = configPlates(S({ belts: [belt({ lines: ['reject: fix', 'reject: bug', 'reject: ops'], set: 0 }, { ex: 0, ey: 0, hx: 0, hy: 0, carried: null })] }));
    expect(p!.short).toEqual({ text: 'reject: fix · 2 more', mono: true, color: '#ef4444' });
  });
  it('an arm: its rule; a zone: its name', () => {
    expect(short(S({ arms: [{ m: { id: 'a', kind: 'arm' }, bx: 0, by: 0, tag: 'else' }] }))).toEqual(['else']);
    expect(short(S({ boxes: [{ kind: 'zone', m: { id: 'z', kind: 'zone', name: 'Todo', release: 'manual', x: 0, y: 0, w: 3, h: 2 } }] }))).toEqual(['Todo']);
  });
});

describe('placeLabels', () => {
  it('apart: every one is a label', () => {
    expect(placeLabels([{ x: 0, y: 0, w: 50, h: 20 }, { x: 100, y: 0, w: 50, h: 20 }])).toEqual([true, true]);
  });
  it('overlapping: the first (the nearest) keeps its label, the other is a dot; nothing moves', () => {
    expect(placeLabels([{ x: 0, y: 100, w: 100, h: 20 }, { x: 10, y: 105, w: 100, h: 20 }, { x: 300, y: 100, w: 10, h: 10 }])).toEqual([true, false, true]);
  });
  it('a dot does not push out a later label', () => {
    expect(placeLabels([{ x: 0, y: 0, w: 100, h: 20 }, { x: 90, y: 0, w: 100, h: 20 }, { x: 180, y: 0, w: 100, h: 20 }])).toEqual([true, false, true]);
  });
});
