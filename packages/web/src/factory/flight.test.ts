import { describe, expect, it } from 'vitest';
import { along, easeInOut, Flight, plan } from './flight';

describe('a flight of the camera', () => {
  const a = { x: 0, y: 0, z: 20 }, far = { x: 200, y: 0, z: 56 }, near = { x: 2, y: 0, z: 56 };

  it('starts where the camera is and lands exactly on the place', () => {
    const { rise } = plan(a, far, 1000);
    const start = along(a, far, rise, 0);
    expect(start.x).toBeCloseTo(0); expect(start.z).toBeCloseTo(20);
    const end = along(a, far, rise, 1);
    expect(end.x).toBeCloseTo(200); expect(end.y).toBeCloseTo(0); expect(end.z).toBeCloseTo(56);
  });

  it('rises over a long way, so both ends show at its top, and not over a short one', () => {
    const long = plan(a, far, 1000), short = plan(a, near, 1000);
    expect(long.rise).toBeGreaterThan(short.rise);
    /* at the top of the arc the view is wider than the way */
    expect(1000 / along(a, far, long.rise, 0.5).z).toBeGreaterThan(200);
    expect(long.seconds).toBeGreaterThan(short.seconds);
    expect(long.seconds).toBeLessThanOrEqual(1.8);
  });

  it('with an arc, always backs away from where it is first, even to end closer', () => {
    const { rise } = plan(a, near, 1000);
    expect(along(a, near, rise, 0.05).z).toBeLessThan(a.z);
    /* without one, the zoom goes straight from one end's to the other's */
    const straight = plan(a, near, 1000, false);
    expect(straight.rise).toBe(0);
    expect(along(a, near, 0, 0.05).z).toBeGreaterThan(a.z);
  });

  it('eases in and out', () => {
    expect(easeInOut(0)).toBe(0); expect(easeInOut(1)).toBe(1); expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
  });

  it('follows a target that moves, and lands where it is then', () => {
    const cam = { ...a }, target = { x: 10, y: 0, z: 40 };
    const f = new Flight({ ...a }, () => target, target, 1000);
    let going = true, frames = 0;
    while (going && frames++ < 1000) { target.x += 0.05; going = f.step(cam, 1 / 60) === 'flying'; f.settled(cam); }
    expect(cam.x).toBeCloseTo(target.x); expect(cam.z).toBeCloseTo(40);
  });

  it('gives way when something else moves the camera', () => {
    const cam = { ...a }, f = new Flight({ ...a }, () => far, far, 1000);
    expect(f.step(cam, 1 / 60)).toBe('flying'); f.settled(cam);
    cam.x += 5;
    expect(f.step(cam, 1 / 60)).toBe('lost');
  });

  it('stops when its target is gone', () => {
    const f = new Flight({ ...a }, () => null, far, 1000);
    expect(f.step({ ...a }, 1 / 60)).toBe('lost');
  });

});
