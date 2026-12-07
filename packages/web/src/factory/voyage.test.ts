import { describe, expect, it, vi } from 'vitest';
import { Voyager, type VoyageHost } from './voyage';
import type { CamAt } from './flight';

const FLOORS = [1, 2, 3, 4].map((n) => ({ id: `f${n}`, n, name: `Floor ${n}`, color: '#888' }));

/** A host that writes down what the voyage asks of it, in order. */
function host(shown: string, opts: { land?: boolean } = {}) {
  const log: string[] = [];
  let floor = shown;
  const still = {} as HTMLCanvasElement;
  const h: VoyageHost & { log: string[] } = {
    log,
    camera: () => ({ flyTo: async (to: () => CamAt | null, o?: { arc?: boolean }) => { const at = to(); log.push(`fly ${at ? `${at.x},${at.y},${at.z}` : 'nowhere'}${o?.arc ? ' arc' : ''}`); return opts.land ?? true; } }),
    shownFloor: () => floor,
    floors: () => FLOORS,
    overview: () => ({ x: 0, y: 0, z: 5 }),
    showFloor: async (id) => { log.push(`show ${id}`); floor = id; return true; },
    still: () => still,
    ride: async (_a, _b, passed, dir) => { log.push(`ride ${dir === 1 ? 'up' : 'down'} past ${passed.map((p) => p.n).join(',') || 'none'}`); },
    wake: () => {},
    frame: async () => {},
  };
  return h;
}

describe('a voyage of the camera', () => {
  it('on the floor shown: one flight, with its arc', async () => {
    const h = host('f2'), onFloor = vi.fn();
    expect(await new Voyager(h).go({ at: () => ({ x: 3, y: 4, z: 56 }), onFloor })).toBe(true);
    expect(h.log).toEqual(['fly 3,4,56 arc']);
    expect(onFloor).toHaveBeenCalledOnce();
  });

  it('to a floor above: backs away, rides up past the floors between, comes down onto it', async () => {
    const h = host('f1'), seen: string[] = [];
    await new Voyager(h).go({ floorId: 'f4', at: () => ({ x: 7, y: 8, z: 56 }), onFloor: () => seen.push(h.shownFloor()!) });
    expect(h.log).toEqual(['fly 0,0,5', 'show f4', 'ride up past 2,3', 'fly 7,8,56']);
    expect(seen).toEqual(['f4']);
  });

  it('to a floor below: rides down, the floors passed from the top', async () => {
    const h = host('f4');
    await new Voyager(h).go({ floorId: 'f1', at: () => ({ x: 1, y: 1, z: 56 }) });
    expect(h.log).toContain('ride down past 3,2');
  });

  it('to the next floor: passes none', async () => {
    const h = host('f2');
    await new Voyager(h).go({ floorId: 'f3', at: () => ({ x: 1, y: 1, z: 56 }) });
    expect(h.log).toContain('ride up past none');
  });

  it('stops where it is when the camera was taken over on the way out', async () => {
    const h = host('f1', { land: false });
    expect(await new Voyager(h).go({ floorId: 'f3', at: () => ({ x: 1, y: 1, z: 56 }) })).toBe(false);
    expect(h.log).toEqual(['fly 0,0,5']);
  });

  it('gives way to a new voyage', async () => {
    const h = host('f1'), v = new Voyager(h);
    let release!: () => void;
    h.showFloor = (id) => new Promise((done) => { release = () => { h.log.push(`show ${id}`); done(true); }; });
    const first = v.go({ floorId: 'f3', at: () => ({ x: 1, y: 1, z: 56 }) });
    await Promise.resolve(); await Promise.resolve();
    const second = v.go({ at: () => ({ x: 2, y: 2, z: 56 }) });
    release();
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(h.log.filter((l) => l.startsWith('ride'))).toEqual([]);
  });

  it('waits for the place gone to to be known on the floor arrived at', async () => {
    const h = host('f1');
    let frames = 0;
    h.frame = async () => { frames++; };
    await new Voyager(h).go({ floorId: 'f2', at: () => (frames >= 3 ? { x: 1, y: 1, z: 56 } : null) });
    expect(frames).toBe(3);
    expect(h.log.at(-1)).toBe('fly 1,1,56');
  });
});
