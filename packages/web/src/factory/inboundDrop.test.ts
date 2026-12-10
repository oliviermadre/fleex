import { describe, expect, it } from 'vitest';
import { DROP_MS, FALL_MS, dropPose, inboundDrops } from './inboundDrop';

describe('inboundDrops', () => {
  it('lands nothing the first time the Inbound is seen', () => {
    expect(inboundDrops(undefined, ['a', 'b'], 1000).drops.size).toBe(0);
  });

  it('lands a ticket it did not hold at the last frame, and keeps it landing until the landing is over', () => {
    const m1 = inboundDrops(undefined, ['a'], 0);
    const m2 = inboundDrops(m1, ['a', 'b'], 100);
    expect([...m2.drops]).toEqual([['b', 100]]);
    expect(inboundDrops(m2, ['a', 'b'], 100 + DROP_MS - 1).drops.get('b')).toBe(100);
    expect(inboundDrops(m2, ['a', 'b'], 100 + DROP_MS).drops.size).toBe(0);
  });

  it('forgets a landing whose ticket has left', () => {
    const m2 = inboundDrops(inboundDrops(undefined, [], 0), ['b'], 10);
    expect(inboundDrops(m2, [], 20).drops.size).toBe(0);
  });
});

describe('dropPose', () => {
  const from = { x: 5, y: -1 }, land = { x: 5, y: 2 }, to = { x: 7, y: 4 };
  it('starts above the zone with its canopy open, is on the crate when it touches down, and ends at its place', () => {
    expect(dropPose(0, from, land, to, 0.2)).toMatchObject({ x: 5, y: -1, canopy: 1 });
    const down = dropPose(FALL_MS, from, land, to, 0.2)!;
    expect(down.x).toBeCloseTo(5); expect(down.y).toBeCloseTo(2);
    const end = dropPose(DROP_MS - 1, from, land, to, 0.2)!;
    expect(end.x).toBeCloseTo(7, 2); expect(end.y).toBeCloseTo(4, 2); expect(end.canopy).toBe(0);
  });

  it('is over after the landing', () => {
    expect(dropPose(DROP_MS, from, land, to, 0.2)).toBeNull();
  });
});
