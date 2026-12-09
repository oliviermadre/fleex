/**
 * A floor's picture, for the card a row of the rail opens (`FactoryFloorPeek`): its minimap, as the skin in use paints
 * it, of what is built only (no ticket, no view's frame). Painted once and kept: the card asks for it again each time it
 * opens, and gets the same canvas until the floor's layout, the skin or the theme changes. Nothing here runs at the
 * floor's frames, nothing reads the network.
 */
import { around, type ViewState } from './renderer';
import { skinInfo, type SkinId } from './skins';
import type { FleexSkin } from './skins/fleex';
import type { SceneLookup, Surface } from './skins/skin';
import type { FactoryLayout, MachineSpec } from './types';

/** The picture's size, in CSS pixels. */
export const THUMB_W = 216, THUMB_H = 96;

/** Paints a layout on a canvas of that size; the default one is the skin's minimap. Given to `floorThumb` by a test. */
export type ThumbPaint = (layout: FactoryLayout, skin: SkinId, w: number, h: number) => HTMLCanvasElement | null;

interface Kept { layout: FactoryLayout; skin: SkinId; theme: string; cv: HTMLCanvasElement | null }
const kept = new Map<string, Kept>();
/* one painter per skin, made the first time it is needed: a skin keeps what it reads of the theme for a moment */
const painters = new Map<SkinId, FleexSkin>();

/**
 * The picture of a floor, painted the first time it is asked for and kept: asked again with the same layout (the same
 * object: the store gives a new one when it changes), skin and theme, it is the same canvas, not painted anew.
 */
export function floorThumb(floorId: string, layout: FactoryLayout, skin: SkinId, theme: string, paint: ThumbPaint = paintThumb): HTMLCanvasElement | null {
  const k = kept.get(floorId);
  if (k && k.layout === layout && k.skin === skin && k.theme === theme) return k.cv;
  const cv = paint(layout, skin, THUMB_W, THUMB_H);
  kept.set(floorId, { layout, skin, theme, cv });
  return cv;
}
/** Forget every picture kept (tests). */
export function forgetThumbs(): void { kept.clear(); }

/** The skin's minimap of a layout, framed on what is built, on a canvas of its own. Null where there is no 2D canvas (jsdom). */
export const paintThumb: ThumbPaint = (layout, skin, w, h) => {
  const cv = document.createElement('canvas'), d = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(w * d); cv.height = Math.round(h * d);
  const c = cv.getContext('2d');
  if (!c) return null;
  let painter = painters.get(skin);
  if (!painter) { painter = skinInfo(skin).make(); painters.set(skin, painter); }
  /* framed as the console's minimap frames the floor shown: what is built and its margin, centred */
  const B = around(layout, 0, 0), room = 4, s = Math.min((w - room * 2) / B.w, (h - room * 2) / B.h), ox = (w - B.w * s) / 2 - B.x * s, oy = (h - B.h * s) / 2 - B.y * s;
  const byId = new Map(layout.machines.map((m) => [m.id, m])), machine = (id: string | null): MachineSpec | null => (id ? byId.get(id) ?? null : null);
  const scene: SceneLookup = { shown: new Map(), machine };
  /* the minimap reads of its surface only the view's frame, left out here */
  const on: Surface = { ctx: c, cv, dpr: d, w, h, cam: { x: 0, y: 0, z: 1 }, toWorld: (x, y) => ({ x, y }), floorOf: () => B, machine };
  const st = { layout, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null } satisfies ViewState;
  painter.minimap(c, { w, h, dpr: d, s, ox, oy, floor: B, view: false }, st, scene, on);
  return cv;
};
