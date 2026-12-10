import { describe, it, expect, vi, beforeEach } from 'vitest';
import { floorThumb, forgetThumbs, paintThumb, THUMB_H, THUMB_W } from './floorThumb';
import { FleexSkin } from './skins/fleex';
import type { FactoryLayout } from './types';

/* the card of the rail asks for a floor's picture each time it opens: it is painted once, not at each hover (frame rate) */
beforeEach(forgetThumbs);
const layout = (): FactoryLayout => ({ w: 300, h: 150, machines: [] });

describe("a floor's picture, kept", () => {
  it('is painted once however often it is asked for, and again only when the layout, the skin or the theme changes', () => {
    const cv = {} as HTMLCanvasElement, paint = vi.fn(() => cv), L = layout();
    for (let i = 0; i < 10; i++) expect(floorThumb('f-4', L, 'fleex', 'dark', paint)).toBe(cv);
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint).toHaveBeenCalledWith(L, 'fleex', THUMB_W, THUMB_H);
    /* a machine moved: the store gives a new layout */
    const moved = layout();
    floorThumb('f-4', moved, 'fleex', 'dark', paint);
    floorThumb('f-4', moved, 'fleex', 'dark', paint);
    expect(paint).toHaveBeenCalledTimes(2);
    floorThumb('f-4', moved, 'neon', 'dark', paint);
    floorThumb('f-4', moved, 'neon', 'light', paint);
    expect(paint).toHaveBeenCalledTimes(4);
  });

  it('is kept floor by floor', () => {
    const paint = vi.fn(() => ({}) as HTMLCanvasElement), L = layout();
    floorThumb('f-1', L, 'fleex', 'dark', paint); floorThumb('f-4', L, 'fleex', 'dark', paint);
    floorThumb('f-1', L, 'fleex', 'dark', paint); floorThumb('f-4', L, 'fleex', 'dark', paint);
    expect(paint).toHaveBeenCalledTimes(2);
  });
});

describe("a floor's picture, painted", () => {
  it("is the skin's minimap of what is built, with no view's frame on it", () => {
    const calls: string[] = [];
    /* a 2D context that only writes down what is asked of it */
    const ctx = new Proxy({}, { get: (_, k) => (k === 'getTransform' ? () => ({}) : typeof k === 'string' && /^[a-z]+[A-Z]?/.test(k) ? (...a: unknown[]) => { calls.push(String(k)); return a; } : undefined), set: () => true });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const frame = vi.spyOn(FleexSkin.prototype as unknown as { viewFrame: () => void }, 'viewFrame');
    const cv = paintThumb({ w: 300, h: 150, machines: [{ id: 'st', kind: 'station', x: 4, y: 4, w: 2, h: 2, name: 'Build' } as never] }, 'fleex', THUMB_W, THUMB_H);
    expect(cv).not.toBeNull();
    expect(calls).toContain('fillRect');
    expect(frame).not.toHaveBeenCalled();
    getContext.mockRestore(); frame.mockRestore();
  });
});
