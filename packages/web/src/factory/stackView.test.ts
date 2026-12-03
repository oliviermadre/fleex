import { describe, expect, it } from 'vitest';
import { clampSpread, mosaicGeom, paintOrder, pileGeom, plateAt, plateOf, project, unproject, type Box } from './stackView';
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
