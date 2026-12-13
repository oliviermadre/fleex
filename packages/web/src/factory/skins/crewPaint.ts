/**
 * The people of the floor, in Fleex's skin (`people.ts` moves them): small people seen from three quarters, a big
 * head on short legs, from the front, from the back or from the side as they go. People walk the floor and decide at
 * the gates; robots work in the stations (`botPaint.ts`). Picked on the canvas "Fleex Factory — robots, équipe et
 * déco" (Équipe B).
 *
 * A walker's legs and arms follow their stride. The reviewer a gate calls wears a hard hat and a vest and carries a
 * clipboard: hurrying, a drop of sweat and lines behind; arrived, a foot tapping and a bubble of dots, until the
 * decision is made.
 */
import { mix } from '../floorLook';
import type { Person } from '../people';
import type { Palette } from './fleex';
import { bar, curve, disc, fade, lift, oval, put, rising, shut, slab, speech, sprite, trace, tubes, type Ctx } from './pen';
import { HAIR, pick, SHIRTS, SKIN } from './peoplePaint';

const INK = '#27272a', VEST = '#f97316', STRIPE = '#fef08a', HAT = '#fde047', HAT_BRIM = '#facc15', HAT_EDGE = '#a16207', BOARD = '#78350f', MUTE = '#a1a1aa';
const dark = (c: string, k: number) => mix(c, '#000000', k);

/** A person about the middle of their tile, at `t` seconds: facing where they go, walking with their stride. `neon`: drawn in tubes of light. */
export function crewPerson(ctx: Ctx, p: Person, pal: Palette, t: number, neon = false): void {
  /* legs and shoes that still read on a dark floor */
  const PANTS = pal.light || neon ? '#3f3f46' : '#7c7c87', SHOE = pal.light || neon ? INK : '#b4b4bd', EYE = neon ? '#eef0ff' : INK;
  const rev = p.role === 'reviewer', walk = p.stride > 0, hurry = rev && walk, wait = rev && !walk && !p.path.length;
  const view = (['side', 'front', 'side', 'back'] as const)[((p.dir % 4) + 4) % 4]!, flip = p.dir === 2;
  const skin = pick(SKIN, p.id), skinD = dark(skin, 0.4), hair = pick(HAIR, p.id * 3), hairD = dark(hair, 0.3), bun = !rev && ((p.id % 3) + 3) % 3 === 1;
  const shirt = rev ? VEST : pick(SHIRTS, p.shirt), shirtD = dark(shirt, 0.35), sleeve = rev ? '#fafafa' : shirt, sleeveD = dark(sleeve, 0.35);
  /* the stride: one leg then the other, the body up at each step */
  const s = walk ? Math.sin(p.stride * Math.PI) : 0, bob = walk ? -2 * (0.5 - 0.5 * Math.cos(p.stride * Math.PI * 2)) : -2 * lift(t, 1.6, p.id);
  const tapping = wait ? lift(t, 0.26) : 0, eyeY = wait ? 2 : 0, eye = shut(t, 3.6, p.id) ? 0.4 : 2.3;
  const arm = () => { slab(ctx, -3.6, 0, 7.2, 15, 3.6, sleeve, sleeveD, 1.2); disc(ctx, 0, 16, 3.7, skin, skinD, 1); };
  const hat = (side: boolean) => { trace(ctx, 'M-18.5,-26 A18.5,17.5 0 0 1 18.5,-26 Z', HAT, HAT_EDGE, 1.6); slab(ctx, -2.5, -43, 5, 15, 2.5, '#fef9c3'); slab(ctx, side ? -19 : -22, -28.5, side ? 46 : 44, 5.5, 2.7, HAT_BRIM, HAT_EDGE, 1.4); };

  const figure = () => {
    oval(ctx, 0, 31, 17, 5, pal.light ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.4)');
    if (view === 'side') {
      if (hurry) for (const [k, y] of [-12, 0, 12].entries()) fade(ctx, 0.3 + 0.7 * lift(t, 0.2, k * 1.1), () => bar(ctx, -34, y, -22, y, MUTE, 2.2));
      const leg = (side: number) => put(ctx, 0, 14, walk ? 26 * side * s : wait && side > 0 ? 8 * (tapping * 2 - 1) : 0, () => { slab(ctx, -4, 0, 8, 14, 3.5, side > 0 ? PANTS : dark(PANTS, 0.25)); slab(ctx, -4, 10.5, 11.5, 5.5, 2.7, SHOE); });
      leg(-1); leg(1);
      put(ctx, 0, bob, 0, () => {
        put(ctx, 0, -1, walk ? 26 * s : 0, arm);
        slab(ctx, -10, -6, 20, 25, 9, shirt, shirtD, 1.6);
        if (rev) {
          slab(ctx, -2.5, -5, 4.5, 23, 2, STRIPE);
          put(ctx, 15, 6, 14, () => { slab(ctx, -2.6, -10, 5.2, 19, 1.6, '#ffffff', BOARD, 1.5); slab(ctx, -3.6, -12, 7.2, 4, 1.2, BOARD); });
        }
        put(ctx, 0, -1, rev ? -48 : walk ? -26 * s : 0, arm);
        disc(ctx, 18.6, -19, 2.5, skin, skinD, 1);
        disc(ctx, 1, -22, 17, skin, skinD, 1.6);
        if (rev) put(ctx, 1, 0, 0, () => hat(true));
        else { trace(ctx, 'M12.2,-35.4 A17.5,17.5 0 0 0 -15.4,-16 Q-8,-19 -3,-27 Q6,-30 12.2,-35.4 Z', hair, hairD, 1); if (bun) disc(ctx, -13, -36, 6, hair, hairD, 1); }
        disc(ctx, -2, -19, 3, skin, skinD, 1);
        oval(ctx, 9.5, -19.5 + eyeY, 2.3, eye, EYE);
        disc(ctx, 11.5, -13, 2.6, 'rgba(248,113,113,0.35)');
        curve(ctx, 11.5, -11.5, 14, -9.9, 16, -11.5, dark(skin, 0.55), 1.4);
      });
      if (hurry) { const r = rising(t, 0.7); fade(ctx, r.a, () => oval(ctx, -12, -38 - 16 * r.u, 3, 4.2, '#7dd3fc', '#38bdf8', 1)); }
      return;
    }
    const back = view === 'back';
    for (const side of [-1, 1]) {
      const y = walk ? -4 * (0.5 + 0.5 * side * s) : side > 0 ? -2 * tapping : 0;
      slab(ctx, side * 5.5 - 4, 14 + y, 8, 13, 3.5, PANTS); slab(ctx, side * 5.5 - 5, 24.5 + y, 10, 6, 2.8, SHOE);
    }
    put(ctx, 0, bob, 0, () => {
      slab(ctx, -13, -6, 26, 25, 9, shirt, shirtD, 1.6);
      if (rev) { slab(ctx, -8.5, -5, 4, 23, 2, STRIPE); slab(ctx, 4.5, -5, 4, 23, 2, STRIPE); }
      else if (!back) slab(ctx, 3, 1, 6.5, 5.5, 1.5, mix(shirt, '#ffffff', 0.4));
      if (rev && !back) { slab(ctx, -8.5, 0, 17, 19, 2.5, '#ffffff', BOARD, 1.6); slab(ctx, -4, -2.5, 8, 4.5, 1.5, BOARD); for (const y of [6, 10, 14]) bar(ctx, -5, y, 5, y, MUTE, 1.4); }
      for (const side of [-1, 1]) put(ctx, side * 13.5, -1, rev && !back ? side * 30 : -side * 8 + (walk && !rev ? 10 * s : 0), arm);
      disc(ctx, -17, -20, 3.2, skin, skinD, 1); disc(ctx, 17, -20, 3.2, skin, skinD, 1);
      disc(ctx, 0, -22, 17, skin, skinD, 1.6);
      if (back) {
        trace(ctx, 'M-15.2,-13.3 A17.5,17.5 0 1 1 15.2,-13.3 Q0,-7 -15.2,-13.3 Z', hair, hairD, 1);
        if (bun) disc(ctx, 0, -41, 6, hair, hairD, 1);
        if (rev) hat(false);
        return;
      }
      if (rev) hat(false);
      else { trace(ctx, 'M-17.5,-21 A17.5,17.5 0 0 1 17.5,-21 C13,-27 7,-31 0,-29 C-7,-31 -13,-27 -17.5,-21 Z', hair, hairD, 1); if (bun) disc(ctx, 0, -41, 6, hair, hairD, 1); }
      oval(ctx, -6.5, -18.5 + eyeY, 2.3, eye, EYE); oval(ctx, 6.5, -18.5 + eyeY, 2.3, eye, EYE);
      disc(ctx, -10.5, -13.5, 2.8, 'rgba(248,113,113,0.35)'); disc(ctx, 10.5, -13.5, 2.8, 'rgba(248,113,113,0.35)');
      if (hurry) oval(ctx, 0, -11.5, 2.5, 2.2, dark(skin, 0.6)); else curve(ctx, -3.2, -12.5, 0, -9.9, 3.2, -12.5, dark(skin, 0.55), 1.4);
    });
    if (hurry) { const r = rising(t, 0.7); fade(ctx, r.a, () => oval(ctx, -22, -38 - 16 * r.u, 3, 4.2, '#7dd3fc', '#38bdf8', 1)); }
  };

  sprite(ctx, p.x + 0.5, p.y + 0.5, () => tubes(neon, () => {
    if (flip) put(ctx, 0, 0, 0, figure, -1, 1); else figure();
    if (wait) {
      /* what they wait for is said over their head: three dots, one after the other */
      speech(ctx, 26, -44, 20, -9, 9, 7, '#ffffff', '#52525b', 1.8);
      for (let i = 0; i < 3; i++) fade(ctx, 0.25 + 0.75 * lift(t, 0.6, -i * 1.05), () => disc(ctx, 18 + i * 8, -44, 2.4, neon ? '#eef0ff' : '#52525b'));
    }
  }));
}
