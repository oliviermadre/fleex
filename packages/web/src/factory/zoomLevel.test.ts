import { describe, expect, it } from 'vitest';
import { TILT_MAX } from './eye';
import { armHeight, CamHold, CLOSE_Z, fades, levelOf, MAP_Z, restHeight, tagShown, turns } from './zoomLevel';

describe('levelOf', () => {
  it('close when zoomed in', () => {
    expect(levelOf(80, false, 'working')).toBe('close');
  });
  it('working when zoomed out', () => {
    expect(levelOf(30, false, 'close')).toBe('working');
  });
  it('no flicker round the threshold', () => {
    expect(levelOf(CLOSE_Z * 0.97, false, 'close')).toBe('close');
    expect(levelOf(CLOSE_Z * 1.03, false, 'working')).toBe('working');
    expect(levelOf(CLOSE_Z * 0.94, false, 'close')).toBe('working');
    expect(levelOf(CLOSE_Z * 1.06, false, 'working')).toBe('close');
  });
  it('build mode is always close', () => {
    expect(levelOf(10, true, 'working')).toBe('close');
  });
});

describe('first frame and fade', () => {
  it('the first frame takes its level from the zoom alone', () => {
    expect(levelOf(30, false, null)).toBe('working');
    expect(levelOf(CLOSE_Z * 0.97, false, null)).toBe('working');
    expect(levelOf(80, false, null)).toBe('close');
  });
  it('fades only from a level that was shown', () => {
    expect(fades(null, 'working')).toBe(false);
    expect(fades('close', 'close')).toBe(false);
    expect(fades('close', 'working')).toBe(true);
  });
});

describe('heights at the working level', () => {
  it('a crate an arm takes or drops sits on the block, not at the close height', () => {
    expect(restHeight('working', 0.2, 0.5)).toBe(0.5);
    expect(restHeight('close', 0.2, 0.5)).toBe(0.2);
    expect(restHeight('working', 0.2, undefined)).toBe(0.2);
  });
  it('an arm is only as tall as its base: it does not catch clicks meant for what stands behind it', () => {
    expect(armHeight('working')).toBeLessThanOrEqual(0.35);
    expect(armHeight('close')).toBe(1.3);
  });
});

describe('the map level', () => {
  it('map when zoomed out past MAP_Z, working between, close above CLOSE_Z', () => {
    expect(levelOf(MAP_Z * 0.8, false, null)).toBe('map');
    expect(levelOf((MAP_Z + CLOSE_Z) / 2, false, null)).toBe('working');
  });
  it('no flicker round MAP_Z', () => {
    expect(levelOf(MAP_Z * 0.97, false, 'working')).toBe('working');
    expect(levelOf(MAP_Z * 1.03, false, 'map')).toBe('map');
    expect(levelOf(MAP_Z * 0.94, false, 'working')).toBe('map');
    expect(levelOf(MAP_Z * 1.06, false, 'map')).toBe('working');
  });
  it('a jump from close to far lands on map, and back on close', () => {
    expect(levelOf(MAP_Z * 0.5, false, 'close')).toBe('map');
    expect(levelOf(CLOSE_Z * 2, false, 'map')).toBe('close');
  });
  it('build mode is close even at map zoom', () => { expect(levelOf(MAP_Z * 0.5, true, 'map')).toBe('close'); });
  it('no turning at the map', () => { expect(turns('map')).toBe(false); expect(turns('working')).toBe(true); });
});

describe('CamHold', () => {
  it('straightens at the map and gives back yaw and tilt after', () => {
    const h = new CamHold(), cam = { yaw: 0.7, tilt: 0.6 };
    h.hold(cam, 'map'); expect(cam).toEqual({ yaw: 0, tilt: TILT_MAX });
    h.hold(cam, 'map'); expect(cam).toEqual({ yaw: 0, tilt: TILT_MAX });
    h.hold(cam, 'working'); expect(cam).toEqual({ yaw: 0.7, tilt: 0.6 });
  });
  it('a change made at the map does not stick, and is not what comes back', () => {
    const h = new CamHold(), cam = { yaw: 0.7, tilt: 0.6 };
    h.hold(cam, 'map'); cam.yaw = 1.2; h.hold(cam, 'map'); expect(cam.yaw).toBe(0);
    h.hold(cam, 'close'); expect(cam).toEqual({ yaw: 0.7, tilt: 0.6 });
  });
  it('leaves the camera alone away from the map', () => {
    const h = new CamHold(), cam = { yaw: 0.3, tilt: 0.8 };
    h.hold(cam, 'working'); h.hold(cam, 'close'); expect(cam).toEqual({ yaw: 0.3, tilt: 0.8 });
  });
});

describe("an arm's rule", () => {
  it('written when the arm is hovered or selected, at every level', () => {
    for (const l of ['close', 'working', 'map'] as const) expect(tagShown(l, true, false)).toBe(true);
  });
  it('at rest, written while the arm tags are on, never on the map', () => {
    expect(tagShown('working', false, true)).toBe(true);
    expect(tagShown('close', false, undefined)).toBe(true);
    expect(tagShown('working', false, false)).toBe(false);
    expect(tagShown('map', false, true)).toBe(false);
  });
});
