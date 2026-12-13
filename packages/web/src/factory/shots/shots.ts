/**
 * Paints the made-up floor of `fixture.ts` in a few situations (dark and light themes, build mode, a lens, from far,
 * stopped), the same frames each time, and hands back each picture as a PNG data URL. Run by
 * `packages/web/scripts/factory-shots/run.mjs`, which saves them and compares two runs pixel by pixel: a change to
 * the renderer that should show nothing is checked that way.
 */
import { applyTheme, BUILT_IN_THEMES } from '../../lib/themes';
import { FactoryView, type ViewState } from '../renderer';
import { FleexSkin } from '../skins/fleex';
import { Fleex3DSkin } from '../skins/fleex3d';
import { NeonSkin, type NeonOptions } from '../skins/neon';
import type { Skin } from '../skins/skin';
import { DECOR, PEOPLE } from '../skins';
import type { Sky } from '../sky';
import { floorState, later, lens, sizesState, zonesState, ZONES_NOW } from './fixture';

/** The 3D skin, lit at a fixed hour (the page's own follows the computer's clock), its lot round the hall when `lot`. */
const s3 = (sky: Sky = { hour: 13, lights: true }, lot = false) => (): Fleex3DSkin => { const k = new Fleex3DSkin(); k.sky = sky; if (lot) k.setDecor(DECOR); return k; };

const W = 1400, H = 900, FRAMES = 48, DT = 1 / 60;

/** `then`: what changes after the first frames, drawn for `after` more frames (what is seen moving between two snapshots). */
interface Shot { name: string; theme: string; cam: { x: number; y: number; z: number; yaw?: number; tilt?: number }; st: Partial<ViewState>; then?: Partial<ViewState>; after?: number; skin?: () => Skin }

const base = (): ViewState => floorState();
/** A floor of a factory with several (L'Atelier blue, Delivery green), in a light and a dark theme, at each of the three zooms. */
function tiles(): Shot[] {
  const floors = [['atelier', '#60a5fa'], ['delivery', '#34d399']] as const, themes = [['light', 'light'], ['dark', 'verdant']] as const;
  const levels = [['close', { x: 18, y: 9, z: 72 }], ['working', { x: 13, y: 10, z: 38 }], ['map', { x: 13, y: 10, z: 18 }]] as const;
  return floors.flatMap(([floor, floorColor]) => themes.flatMap(([look, theme]) => levels.map(([level, cam]) => ({ name: `tiles-${floor}-${look}-${level}`, theme, cam, st: { floorColor } }))));
}
/** A skin with the decor and its people, its clock stopped at ten past ten: a check picture must not change with the time. */
const decorated = <T extends FleexSkin>(skin: T): T => { skin.setDecor(DECOR).setPeople(PEOPLE).wallClock = () => new Date(2026, 0, 1, 10, 10); return skin; };

const SHOTS: Shot[] = [
  { name: 'floor-dark', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: {} },
  { name: 'floor-light', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: {} },
  { name: 'close-dark', theme: 'verdant', cam: { x: 12.5, y: 3, z: 72 }, st: { hoverLamp: 'st_agent', selMachine: 'g1' } },
  { name: 'close-light', theme: 'light', cam: { x: 18, y: 9, z: 72 }, st: { selMachine: 'st_script' } },
  {
    name: 'build', theme: 'verdant', cam: { x: 13, y: 10, z: 38 },
    st: {
      edit: true, selMachine: 'a4', selMany: [], selTicket: null, hoverMachine: 'b9', marquee: { x0: 18.2, y0: 14.5, x1: 25.6, y1: 18.4 },
      ghost: { cells: [{ x: 12, y: 16, w: 1, h: 1, dir: 0, arm: true }, { x: 13, y: 17, w: 5, h: 4 }], ok: true, text: 'Place a station' },
    },
  },
  { name: 'build-many', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: { edit: true, selMany: ['b1', 'b2', 'g1'], selTicket: null, grid: true, ghost: { cells: [{ x: 22, y: 16, w: 2, h: 1 }], ok: false, erase: true } } },
  { name: 'lens', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: { lens } },
  { name: 'far', theme: 'verdant', cam: { x: 13, y: 10, z: 9 }, st: { allNames: true, armTags: false, numbers: true } },
  { name: 'moving', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: { hoverMachine: null }, then: { tickets: later }, after: 14 },
  { name: 'moving-light', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: { hoverMachine: null }, then: { tickets: later }, after: 30 },
  { name: 'neon-dark', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: {}, skin: () => new NeonSkin() },
  { name: 'neon-light', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: { edit: true, selMachine: 'a4' }, skin: () => new NeonSkin() },
  { name: 'decor-fleex-light', theme: 'light', cam: { x: 13, y: 6, z: 24 }, st: { selTicket: null }, skin: () => decorated(new FleexSkin()) },
  { name: 'decor-fleex-close-light', theme: 'light', cam: { x: 15, y: 0.5, z: 64 }, st: { selTicket: null }, skin: () => decorated(new FleexSkin()) },
  { name: 'decor-fleex-close-dark', theme: 'verdant', cam: { x: 15, y: 0.5, z: 64 }, st: { selTicket: null }, skin: () => decorated(new FleexSkin()) },
  { name: 'decor-neon-close-dark', theme: 'verdant', cam: { x: 15, y: 0.5, z: 64 }, st: { selTicket: null }, skin: () => decorated(new NeonSkin()) },
  { name: 'decor-neon-dark', theme: 'verdant', cam: { x: 13, y: 6, z: 24 }, st: { selTicket: null }, skin: () => decorated(new NeonSkin()) },
  /* the 3D skin: the same floor, standing (new pictures: those above stay comparable with what main painted) */
  { name: '3d-dark', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: {}, skin: s3({ hour: 23, lights: true }) },
  { name: '3d-light', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: {}, skin: s3() },
  { name: '3d-close-dark', theme: 'verdant', cam: { x: 12.5, y: 3, z: 72 }, st: { hoverLamp: 'st_agent', selMachine: 'g1' }, skin: s3({ hour: 23, lights: true }) },
  { name: '3d-close-light', theme: 'light', cam: { x: 18, y: 9, z: 72 }, st: { selMachine: 'st_script' }, skin: s3() },
  {
    name: '3d-build', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, skin: s3(),
    st: {
      edit: true, selMachine: 'a4', selMany: [], selTicket: null, hoverMachine: 'b9', marquee: { x0: 18.2, y0: 14.5, x1: 25.6, y1: 18.4 },
      ghost: { cells: [{ x: 12, y: 16, w: 1, h: 1, dir: 0, arm: true }, { x: 13, y: 17, w: 5, h: 4 }], ok: true, text: 'Place a station' },
    },
  },
  { name: '3d-far', theme: 'verdant', cam: { x: 13, y: 10, z: 9 }, st: { allNames: true, armTags: false, numbers: true }, skin: s3() },
  { name: '3d-moving', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: { hoverMachine: null }, then: { tickets: later }, after: 14, skin: s3() },
  { name: '3d-turned', theme: 'light', cam: { x: 14, y: 9, z: 44, yaw: 0.7, tilt: 0.72 }, st: { selMachine: 'st_agent' }, skin: s3() },
  { name: '3d-work', theme: 'light', cam: { x: 13, y: 10, z: 28 }, st: {}, skin: s3() },
  { name: '3d-map', theme: 'light', cam: { x: 13, y: 10, z: 18 }, st: {}, skin: s3() },
  { name: '3d-work-edit', theme: 'light', cam: { x: 13, y: 10, z: 28 }, st: { edit: true }, skin: s3() },
  { name: '3d-low-dark', theme: 'verdant', cam: { x: 12, y: 7, z: 60, yaw: -0.5, tilt: 0.5 }, st: {}, skin: s3({ hour: 23, lights: true }) },
  { name: '3d-lot-noon', theme: 'light', cam: { x: 13, y: 12, z: 16 }, st: {}, skin: s3({ hour: 13, lights: true }, true) },
  { name: '3d-lot-morning', theme: 'light', cam: { x: 13, y: 10, z: 26, yaw: 0.5, tilt: 0.75 }, st: {}, skin: s3({ hour: 7.2, lights: true }, true) },
  { name: '3d-lot-night', theme: 'light', cam: { x: 13, y: 12, z: 16 }, st: {}, skin: s3({ hour: 23, lights: true }, true) },
  { name: '3d-lot-night-off', theme: 'light', cam: { x: 13, y: 12, z: 16 }, st: {}, skin: s3({ hour: 23, lights: false }, true) },
  { name: '3d-lot-close', theme: 'light', cam: { x: 16, y: 8, z: 60 }, st: {}, skin: s3({ hour: 19.3, lights: true }, true) },
  { name: '3d-tower', theme: 'light', cam: { x: 13, y: 12, z: 11 }, st: { storey: { at: 6, w: 44, d: 30 } }, skin: s3({ hour: 15, lights: true }, true) },
  { name: '3d-tower-turned', theme: 'light', cam: { x: 13, y: 12, z: 10, yaw: 0.6, tilt: 0.6 }, st: { storey: { at: 6, w: 44, d: 30 } }, skin: s3({ hour: 9, lights: true }, true) },
  { name: '3d-tower-night', theme: 'light', cam: { x: 13, y: 12, z: 11, yaw: -0.4, tilt: 0.65 }, st: { storey: { at: 3, w: 30, d: 24 } }, skin: s3({ hour: 22, lights: true }, true) },
  { name: '3d-gantry', theme: 'light', cam: { x: 7.5, y: 1.8, z: 190, yaw: 0.5, tilt: 0.75 }, st: {}, skin: s3() },
  { name: '3d-toll', theme: 'light', cam: { x: 17.6, y: 5.6, z: 170, yaw: -0.5, tilt: 0.75 }, st: {}, skin: s3() },
  { name: '3d-close-top', theme: 'light', cam: { x: 16, y: 6, z: 90, tilt: 1.45 }, st: { allNames: true }, skin: s3() },
  { name: '3d-lens', theme: 'verdant', cam: { x: 13, y: 10, z: 38 }, st: { lens }, skin: s3() },
  { name: '3d-drag', theme: 'light', cam: { x: 13, y: 10, z: 38 }, skin: s3(),
    st: { halted: true, selTickets: new Set(['t28', 't29']), pickTickets: new Set(['t0']), drag: { ticketId: 't1', x: 12.4, y: 5.6, ok: true, text: 'Drop on Build' } } },
  {
    name: 'halted-drag', theme: 'verdant', cam: { x: 13, y: 10, z: 38 },
    st: { halted: true, selTickets: new Set(['t28', 't29']), pickTickets: new Set(['t0']), drag: { ticketId: 't1', x: 12.4, y: 5.6, ok: true, text: 'Drop on Build' } },
  },  /* the ground tinted with its floor's colour and cut into slabs (new pictures: those above stay comparable with main) */
  ...tiles(),
];

/** The skins side by side on the two kinds of theme, for a mock-up: each skin and theme, the same floor. */
const SKINS: { name: string; skin: () => Skin }[] = [
  { name: 'fleex', skin: () => new FleexSkin() },
  ...(['soft', 'strong'] as const).flatMap((glow) => (['accent', 'cyan'] as const).map((chevrons) => ({ name: `neon-${glow}-${chevrons}`, skin: () => new NeonSkin({ glow, chevrons } satisfies NeonOptions) }))),
];
const looks = (): Shot[] => SKINS.flatMap(({ name, skin }) => ['verdant', 'light'].map((theme) => ({ name: `${name}-${theme}`, theme, cam: { x: 13, y: 9.6, z: 44 }, st: {}, skin })));

/** Zones and their rules (the canvas "La zone, repensée" and "Piste A, par taille"), at 40 px a tile as the canvas, and from further. */
const zoneShots = (): Shot[] => (['verdant', 'light'] as const).flatMap((theme) => {
  const look = theme === 'light' ? 'light' : 'dark';
  return [
    { name: `zones-${look}`, theme, cam: { x: 14.5, y: 5.5, z: 40 }, st: zonesState() },
    { name: `zones-far-${look}`, theme, cam: { x: 14.5, y: 5.5, z: 24 }, st: zonesState() },
    /* the page's own zoom: the zones' words left out, what still reads kept */
    { name: `zones-default-${look}`, theme, cam: { x: 14.5, y: 5.5, z: 18 }, st: zonesState() },
    { name: `zone-sizes-${look}`, theme, cam: { x: 13.5, y: 7.5, z: 40 }, st: sizesState() },
  ];
});

async function shoot(which: 'checks' | 'looks' | 'zones' | '3d' | `3d:${string}` = 'checks', type = 'image/png'): Promise<Record<string, string>> {
  await document.fonts.ready;
  const out: Record<string, string> = {};
  const only = which.startsWith('3d') ? `3d-${which.slice(3)}` : null;
  /* zones say what their clock says: painted at one moment */
  const realNow = Date.now;
  if (which === 'zones') Date.now = () => ZONES_NOW;
  try {
    for (const s of which === 'looks' ? looks() : which === 'zones' ? zoneShots() : only ? SHOTS.filter((x) => x.name.startsWith(only)) : SHOTS) {
      const theme = BUILT_IN_THEMES.find((t) => t.id === s.theme);
      if (!theme) throw new Error(`no theme ${s.theme}`);
      applyTheme(theme);
      const cv = document.createElement('canvas');
      cv.style.width = `${W}px`; cv.style.height = `${H}px`; cv.style.display = 'block';
      document.body.replaceChildren(cv);
      /* a fresh view each time: it keeps where tickets were drawn and the theme it read */
      const painter = s.skin?.(), v = new FactoryView(cv, painter), st = { ...base(), ...s.st };
      /* a skin that loads what it paints with (the 3D one) is shot once it has */
      await painter?.ready;
      v.resize(); v.cam = { ...v.cam, ...s.cam };
      for (let i = 0; i < FRAMES; i++) v.draw(st, DT);
      if (s.then) { const next = { ...st, ...s.then }; for (let i = 0; i < (s.after ?? 10); i++) v.draw(next, DT); }
      out[s.name] = cv.toDataURL(type, 0.86);
    }
  } finally { Date.now = realNow; }
  return out;
}

declare global { interface Window { shoot: typeof shoot; shotsReady: boolean } }
window.shoot = shoot;
window.shotsReady = true;
