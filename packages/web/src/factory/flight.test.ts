import { describe, expect, it } from 'vitest';
import { along, chase, easeInOut, Flight, plan } from './flight';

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
    expect(long.rise).toBeGreaterThan(0);
    expect(short.rise).toBe(0);
    /* at the top of the arc the view is wider than the way */
    expect(1000 / along(a, far, long.rise, 0.5).z).toBeGreaterThan(200);
    expect(long.seconds).toBeGreaterThan(short.seconds);
    expect(long.seconds).toBeLessThanOrEqual(1.8);
  });

  it('eases in and out', () => {
    expect(easeInOut(0)).toBe(0); expect(easeInOut(1)).toBe(1); expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
  });

  it('follows a target that moves, and lands where it is then', () => {
    const cam = { ...a }, target = { x: 10, y: 0, z: 40 };
    const f = new Flight({ ...a }, () => target, target, 1000);
    let going = true, frames = 0;
    while (going && frames++ < 1000) { target.x += 0.05; going = f.step(cam, 1 / 60); f.settled(cam); }
    expect(cam.x).toBeCloseTo(target.x); expect(cam.z).toBeCloseTo(40);
  });

  it('gives way when something else moves the camera', () => {
    const cam = { ...a }, f = new Flight({ ...a }, () => far, far, 1000);
    expect(f.step(cam, 1 / 60)).toBe(true); f.settled(cam);
    cam.x += 5;
    expect(f.step(cam, 1 / 60)).toBe(false);
  });

  it('stops when its target is gone', () => {
    const f = new Flight({ ...a }, () => null, far, 1000);
    expect(f.step({ ...a }, 1 / 60)).toBe(false);
  });

  it('catches up with a followed point, quickly but not at once', () => {
    const cam = { x: 0, y: 0 };
    chase(cam, { x: 10, y: -10 }, 1 / 60);
    expect(cam.x).toBeGreaterThan(0); expect(cam.x).toBeLessThan(10);
    for (let i = 0; i < 120; i++) chase(cam, { x: 10, y: -10 }, 1 / 60);
    expect(cam.x).toBeCloseTo(10, 3); expect(cam.y).toBeCloseTo(-10, 3);
  });
});
