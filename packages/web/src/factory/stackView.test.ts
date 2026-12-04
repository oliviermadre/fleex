import { describe, expect, it } from 'vitest';
import { clampSpread, linkAt, linkHeading, linkPoint, mosaicGeom, paintOrder, pileGeom, plateAt, plateOf, project, stackLinks, ticketPulse, unproject, paintStack, PULSE_PERIOD_MS, type Box, type StackFloor, type StackInk } from './stackView';
import type { FactoryTicket } from './types';
import type { MachineSpec } from './types';

const belt = (id: string, x: number, y: number): MachineSpec => ({ id, kind: 'belt', x, y, w: 1, h: 1, dir: 0 });
const room = { x: 200, y: 60, w: 900, h: 600 };
/* three floors of different sizes: a large one, a small one, a wide one */
const boxes: Box[] = [{ x0: 0, y0: 0, x1: 80, y1: 40 }, { x0: 10, y0: 5, x1: 40, y1: 20 }, { x0: -20, y0: 0, x1: 100, y1: 30 }];
const corners = (g: ReturnType<typeof pileGeom>, i: number, b: Box) => [project(g, i, b.x0, b.y0), project(g, i, b.x1, b.y0), project(g, i, b.x1, b.y1), project(g, i, b.x0, b.y1)];

describe('the plate of a floor', () => {
  it('is what is built with a little room round it, and never smaller than a plate that can be seen', () => {
    expect(plateOf([belt('a', 0, 0), belt('b', 59, 29)])).toEqual({ x0: -3, y0: -3, x1: 63, y1: 33 });
    const lone = plateOf([belt('a', 10, 10)]);
    expect([lone.x1 - lone.x0, lone.y1 - lone.y0]).toEqual([28, 14]);
    expect((lone.x0 + lone.x1) / 2).toBe(10.5);
    const empty = plateOf([]);
    expect([empty.x1 - empty.x0, empty.y1 - empty.y0]).toEqual([28, 14]);
  });
});

describe('the pile', () => {
  it('fits the room it is given, whatever the sizes of the floors', () => {
    for (const spread of [0.4, 1, 2]) {
      const g = pileGeom(boxes, room, spread);
      for (let i = 0; i < boxes.length; i++) for (const p of corners(g, i, boxes[i]!)) {
        expect(p.x).toBeGreaterThanOrEqual(room.x - 0.01); expect(p.x).toBeLessThanOrEqual(room.x + room.w + 0.01);
        expect(p.y).toBeGreaterThanOrEqual(room.y - 0.01); expect(p.y).toBeLessThanOrEqual(room.y + room.h + 0.01);
      }
    }
  });

  it('threads the plates on one axis: their middles are one under the other, wherever each floor was built', () => {
    /* the same three floors, the second built far to the right and the third far to the left of the first */
    const apart: Box[] = [boxes[0]!, { x0: 310, y0: 105, x1: 340, y1: 120 }, { x0: -520, y0: -200, x1: -400, y1: -170 }];
    for (const set of [boxes, apart]) {
      const g = pileGeom(set, room, 1), mids = set.map((b, i) => project(g, i, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
      for (const m of mids) expect(m.x).toBeCloseTo(mids[0]!.x, 6);
      expect(mids[0]!.x).toBeCloseTo(room.x + room.w / 2, 6);
      expect(mids[0]!.y).toBeLessThan(mids[1]!.y); expect(mids[1]!.y).toBeLessThan(mids[2]!.y);
    }
    /* and where the floors stand changes nothing to the picture: only their sizes do */
    const a = pileGeom(boxes, room, 1), b = pileGeom(apart, room, 1);
    expect(b.plates.map((p) => [p.ox, p.oy, p.s])).toEqual(a.plates.map((p) => [p.ox, p.oy, p.s]));
  });

  it('at its automatic spacing no plate covers another: each starts under where the one above ends', () => {
    const g = pileGeom(boxes, room, 1);
    for (let i = 0; i + 1 < boxes.length; i++) {
      const foot = project(g, i, 0, boxes[i]!.y1).y, top = project(g, i + 1, 0, boxes[i + 1]!.y0).y;
      expect(top).toBeGreaterThan(foot);
    }
  });

  it('tightened, plates overlap; widened, there is more air between them', () => {
    const gap = (spread: number) => { const g = pileGeom(boxes, room, spread); return (project(g, 1, 0, boxes[1]!.y0).y - project(g, 0, 0, boxes[0]!.y1).y) / g.plates[0]!.s; };
    expect(gap(0.4)).toBeLessThan(0);
    expect(gap(2)).toBeGreaterThan(gap(1));
    expect([clampSpread(0), clampSpread(9), clampSpread(1.2000001)]).toEqual([0.4, 2, 1.2]);
  });

  it('a point of a plate is found again from where it is drawn', () => {
    const g = pileGeom(boxes, room, 1), p = project(g, 2, 33, 12), w = unproject(g, 2, p.x, p.y);
    expect([Math.round(w.x * 1000) / 1000, Math.round(w.y * 1000) / 1000]).toEqual([33, 12]);
  });

  it('the plate under the pointer is the one painted last there: the one pointed at comes to the front', () => {
    expect(paintOrder(3, null)).toEqual([2, 1, 0]);
    expect(paintOrder(3, 2)).toEqual([1, 0, 2]);
    const g = pileGeom(boxes, room, 0.4);
    /* a point of the first plate that the third also covers, tightened as they are */
    const p = project(g, 0, 40, 38), on2 = unproject(g, 2, p.x, p.y);
    expect(on2.x >= boxes[2]!.x0 && on2.x <= boxes[2]!.x1 && on2.y >= boxes[2]!.y0 && on2.y <= boxes[2]!.y1).toBe(true);
    expect(plateAt(g, boxes, p.x, p.y, null)).toBe(0);
    expect(plateAt(g, boxes, p.x, p.y, 2)).toBe(2);
    expect(plateAt(g, boxes, room.x - 50, room.y - 50, null)).toBeNull();
  });
});

describe('the teleporters that lead from a floor to another', () => {
  const port = (id: string, role: 'departure' | 'arrival', x: number, y: number, over: Partial<MachineSpec> = {}): MachineSpec => ({ id, kind: 'teleporter', x, y, w: 1, h: 1, name: id, role, ...over } as MachineSpec);
  /* top floor: a departure to the ground floor's arrival, and one that stays on its floor; middle floor: one to a floor that is not there */
  const floors: StackFloor[] = [
    { id: 'top', color: '#f00', shown: false, tickets: [], machines: [port('out', 'departure', 10, 5, { to: 'in', toFloor: 'ground', color: '#f472b6' }), port('near-in', 'arrival', 30, 5), port('near', 'departure', 20, 5, { to: 'near-in' })] },
    { id: 'mid', color: '#0f0', shown: false, tickets: [], machines: [port('lost', 'departure', 10, 5, { to: 'gone', toFloor: 'nowhere' }), belt('b', 40, 12)] },
    { id: 'ground', color: '#00f', shown: true, tickets: [], machines: [port('in', 'arrival', 50, 20), belt('c', 0, 0)] },
  ];
  const plates = floors.map((f) => plateOf(f.machines));

  it('is one link per departure whose arrival stands on another floor of the stack, from the one to the other', () => {
    const g = pileGeom(plates, room, 1), links = stackLinks(g, floors);
    expect(links.map((l) => [l.dep.id, l.arr.id, l.from, l.to, l.color])).toEqual([['out', 'in', 0, 2, '#f472b6']]);
    const l = links[0]!;
    expect(l.a).toEqual(project(g, 0, 10.5, 5.5)); expect(l.b).toEqual(project(g, 2, 50.5, 20.5));
    expect(linkPoint(l, 0)).toEqual(l.a);
    expect(linkPoint(l, 1).x).toBeCloseTo(l.b.x, 6); expect(linkPoint(l, 1).y).toBeCloseTo(l.b.y, 6);
  });

  it('in a pile it leaves and lands upright, heading from the departure to the arrival all the way', () => {
    const l = stackLinks(pileGeom(plates, room, 1), floors)[0]!;
    /* the arrival is under the departure: the curve goes down at both ends, and never back up */
    expect([l.c1.x, l.c2.x]).toEqual([l.a.x, l.b.x]);
    for (const t of [0, 1]) expect(Math.sin(linkHeading(l, t))).toBeGreaterThan(0.9);
    expect(Math.sin(linkHeading(l, 0.5))).toBeGreaterThan(0);
    for (let k = 1; k <= 10; k++) expect(linkPoint(l, k / 10).y).toBeGreaterThan(linkPoint(l, (k - 1) / 10).y);
  });

  it('in a mosaic, between two plates side by side, it leaves and lands level', () => {
    const l = stackLinks(mosaicGeom(plates, { x: 0, y: 0, w: 1500, h: 200 }), floors)[0]!;
    expect([l.c1.y, l.c2.y]).toEqual([l.a.y, l.b.y]);
    expect(Math.cos(linkHeading(l, 1))).toBeGreaterThan(0.9);
  });

  it('is found under the pointer along its whole curve, and nowhere else', () => {
    const links = stackLinks(pileGeom(plates, room, 1), floors), l = links[0]!;
    for (const t of [0.1, 0.37, 0.5, 0.9]) { const p = linkPoint(l, t); expect(linkAt(links, p.x + 3, p.y)).toBe(0); }
    const mid = linkPoint(l, 0.5);
    expect(linkAt(links, mid.x + 40, mid.y)).toBeNull();
    expect(linkAt([], mid.x, mid.y)).toBeNull();
  });
});

describe('the mosaic', () => {
  it('lays the floors side by side at one scale, none over another, all in the room', () => {
    const g = mosaicGeom(boxes, room);
    expect(new Set(g.plates.map((p) => p.s)).size).toBe(1);
    expect(g.plates.every((p) => p.k === 0 && p.v === 1)).toBe(true);
    /* in a room wide enough for one row: each plate in the middle of its third, all on one line, wherever its floor was built */
    const wide = { x: 0, y: 0, w: 1500, h: 200 }, row = mosaicGeom(boxes, wide), mids = boxes.map((b, i) => project(row, i, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
    mids.forEach((m, i) => { expect(m.x).toBeCloseTo(250 + i * 500, 6); expect(m.y).toBeCloseTo(mids[0]!.y, 6); });
    const rects = boxes.map((b, i) => { const a = project(g, i, b.x0, b.y0), c = project(g, i, b.x1, b.y1); return { x0: a.x, y0: a.y, x1: c.x, y1: c.y }; });
    for (const r of rects) { expect(r.x0).toBeGreaterThanOrEqual(room.x); expect(r.x1).toBeLessThanOrEqual(room.x + room.w); expect(r.y0).toBeGreaterThanOrEqual(room.y); expect(r.y1).toBeLessThanOrEqual(room.y + room.h); }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!, b = rects[j]!;
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
    }
    expect(plateAt(g, boxes, (rects[1]!.x0 + rects[1]!.x1) / 2, (rects[1]!.y0 + rects[1]!.y1) / 2, null)).toBe(1);
  });
});

/* #912: on the stack, a ticket was a still dot of 1.8 px, lost on a light machine. It pulses now, so it is found at a glance. */
describe('the tickets on the stack', () => {
  const ink: StackInk = { base: '#000', surface: '#111', edge: '#222', text: '#fff', muted: '#888', warn: '#f90', ok: '#0f0', accent: '#00f' };
  const ticket = (phase: FactoryTicket['phase']): FactoryTicket => ({ ticketId: 't', machineId: null, info: null, x: 2, y: 2, phase, p: 0, fx: 2, fy: 2, outcome: '', released: false, since: '', runId: null, note: '', handedAt: '' });
  const floor = (tickets: FactoryTicket[]): StackFloor => ({ id: 'f', color: '#f00', shown: true, machines: [belt('a', 0, 0)], tickets });
  /* the circles drawn, with the alpha each was filled with: the plates are quads, only tickets and links are arcs */
  const arcs = (floors: StackFloor[], t?: number | null) => {
    const out: { r: number; a: number; fill: string }[] = [];
    let alpha = 1, fill = '', r = 0;
    const c = new Proxy({}, {
      get: (_, k) => k === 'globalAlpha' ? alpha : k === 'fillStyle' ? fill : k === 'arc' ? (_x: number, _y: number, rad: number) => { r = rad; } : k === 'fill' ? () => { if (r) out.push({ r, a: alpha, fill }); r = 0; } : () => {},
      set: (_, k, v) => { if (k === 'globalAlpha') alpha = v; else if (k === 'fillStyle') fill = v; return true; },
    }) as CanvasRenderingContext2D;
    const bs = floors.map((f) => plateOf(f.machines));
    paintStack(c, pileGeom(bs, room, 1), floors, bs, ink, null, [], null, t);
    return out;
  };

  it('pulse in a loop that never stops: a halo that grows and fades, then starts again', () => {
    const at = (ms: number) => ticketPulse(ms)!;
    expect(at(0).grow).toBeLessThan(at(PULSE_PERIOD_MS / 2).grow);
    expect(at(0).alpha).toBeGreaterThan(at(PULSE_PERIOD_MS / 2).alpha);
    expect(at(PULSE_PERIOD_MS * 7 + 100)).toEqual(at(100));
    for (let ms = 0; ms < PULSE_PERIOD_MS; ms += 50) { const p = at(ms); expect(p.grow).toBeGreaterThanOrEqual(0); expect(p.alpha).toBeGreaterThanOrEqual(0); expect(p.alpha).toBeLessThanOrEqual(1); }
  });

  it('draw a halo round each dot that is not the same from one moment to the next, and keep the dot as it was', () => {
    const now = arcs([floor([ticket('running')])], 0), later = arcs([floor([ticket('running')])], 600);
    expect(now.map((a) => a.r)).toContain(1.8);
    expect(later.map((a) => a.r)).toContain(1.8);
    const halo = (l: typeof now) => l.find((a) => a.r > 1.8)!;
    expect(halo(now)).toBeDefined(); expect(halo(later)).toBeDefined();
    expect(halo(later).r).not.toBe(halo(now).r);
  });

  it('keep the warning colour and a larger dot for one that waits for someone', () => {
    const drawn = arcs([floor([ticket('review')])], 0);
    expect(drawn.every((a) => a.fill === ink.warn)).toBe(true);
    expect(drawn.map((a) => a.r)).toContain(3);
  });

  it('do not move for one who asks for less motion, but still stand out more than a bare dot', () => {
    const a = arcs([floor([ticket('running')])], null), b = arcs([floor([ticket('running')])], null);
    expect(a).toEqual(b);
    expect(a.some((x) => x.r > 1.8 && x.a > 0)).toBe(true);
  });
});
