/**
 * What a skin is: paint only, on a floor that does not change from one skin to another.
 *
 * The scene (`../scene.ts`) says what is shown and where; a skin paints it. Tile size, the geometry of parts, what
 * answers a click and the words of plates are not a skin's: it is given them. The colours that carry a meaning (a
 * ticket's type, a station's kind, the lights of a lamp) it may soften or brighten, never replace.
 *
 * A skin paints in three moments: what lies under everything (`ground`), the pieces of the scene, each on a layer and
 * at a depth that the view orders (`pieces`, see `order`), and what lies over everything (`top`: readings, the
 * selection, what is being placed, then the words).
 */
import type { FactoryLayout, FactoryTicket, MachineSpec } from '../types';
import type { Scene } from '../scene';
import type { ViewState } from '../renderer';
import type { Level } from '../zoomLevel';

/** What a skin paints on: the view's canvas and where it looks from. Read only. */
export interface Surface {
  readonly ctx: CanvasRenderingContext2D;
  readonly cv: HTMLCanvasElement;
  /** Device pixels per CSS pixel. */
  readonly dpr: number;
  /** The view's size, in CSS pixels. */
  readonly w: number;
  readonly h: number;
  /** Where the view looks from (in tiles) and how close (pixels per tile). */
  readonly cam: { readonly x: number; readonly y: number; readonly z: number; /** Seen through a camera (`Skin.eye`): its turn and its height, as an angle (`../eye.ts`). */ readonly yaw?: number; readonly tilt?: number };
  /** Seen through a camera: how much of the floor shows (`../zoomLevel.ts`), as the view decided it; none, the skin decides. */
  readonly level?: Level | null;
  toWorld(sx: number, sy: number): { x: number; y: number };
  floorOf(layout: FactoryLayout): { x: number; y: number; w: number; h: number };
  machine(id: string | null): MachineSpec | null;
}

/** How the minimap frames the floor: its size in CSS pixels, its scale and its origin, and the floor's rectangle. */
export interface MiniFrame {
  w: number; h: number; dpr: number; s: number; ox: number; oy: number; floor: { x: number; y: number; w: number; h: number };
  /** False for a floor's picture with no view on it (the rail's card, `../floorThumb.ts`): the view's frame is left out. */
  view?: boolean;
}

/**
 * The layers of a picture, painted in this order. Seen from three quarters, a single sort by depth is not enough:
 * what is on the floor is under everything, what is overhead (an arm's boom, a gantry's bar) over everything that
 * stands. A flat skin may put everything on one layer.
 */
export const LAYERS = ['floor', 'standing', 'overhead'] as const;
export type Layer = (typeof LAYERS)[number];

/** One thing to paint: its layer, its depth on that layer (higher is nearer, painted later), and how to paint it. */
export interface Piece {
  layer: Layer;
  depth: number;
  draw: () => void;
  /**
   * What carries it. A carried thing has no depth of its own: it is painted just after its carrier, whatever its
   * own layer and depth (a ticket on a belt, in a station). Several carried by one thing keep the order they came in.
   */
  on?: Piece;
  /**
   * It runs with the belts' clock (`Scene.turn`): chevrons. When the rest of the picture is kept from one frame to the
   * next (`Skin.layered`), these are the pieces painted again at every frame, with whatever is ordered among them.
   */
  turns?: boolean;
  /**
   * Where it paints what moves by itself (a pulse, an arc that turns), at most, in tiles, at the time it is asked.
   * A view that keeps its picture then paints, of a frame, only there and along the belts; a piece that moves by
   * itself and does not say has the whole frame painted.
   */
  box?: () => { x: number; y: number; w: number; h: number };
}

/**
 * The order pieces are painted in: by layer, then by depth, then in the order they came in; each carried piece just
 * after its carrier (after what that one carries in turn). A piece whose carrier is not among them stands on its own.
 */
/**
 * Paint the pieces in their order. A piece that fails is left out, and the canvas is put back as it was before it
 * (where it draws, its opacity, its dashes): the rest of the floor is painted all the same. Before this, one piece that
 * threw (a person of the decor, say) took every piece after it with it, the arms among them. What failed is told once
 * per message (`report`), for it to be found.
 */
export function paintPieces(pieces: readonly Piece[], ctx: Pick<CanvasRenderingContext2D, 'getTransform' | 'setTransform' | 'setLineDash'> & { globalAlpha: number; globalCompositeOperation: GlobalCompositeOperation; lineCap: CanvasLineCap; lineJoin: CanvasLineJoin; shadowBlur: number }, report: (err: unknown, p: Piece) => void, ordered = false, each?: (i: number) => void): void {
  const at = ctx.getTransform(), list = ordered ? pieces : order(pieces);
  /* `ordered`: they come in their order already (a part of a picture kept in layers); `each`: told after each piece, by its place */
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    try { p.draw(); } catch (err) {
      ctx.setTransform(at); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.setLineDash([]); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.shadowBlur = 0;
      report(err, p);
    }
    each?.(i);
  }
}

export function order(pieces: readonly Piece[]): Piece[] {
  const all = new Set(pieces), riders = new Map<Piece, Piece[]>(), free: Piece[] = [];
  for (const p of pieces) {
    if (p.on && all.has(p.on) && p.on !== p) { const r = riders.get(p.on); if (r) r.push(p); else riders.set(p.on, [p]); }
    else free.push(p);
  }
  const rank = (p: Piece) => LAYERS.indexOf(p.layer);
  free.sort((a, b) => rank(a) - rank(b) || a.depth - b.depth);
  const out: Piece[] = [], seen = new Set<Piece>();
  const put = (p: Piece) => { if (seen.has(p)) return; seen.add(p); out.push(p); for (const r of riders.get(p) ?? []) put(r); };
  for (const p of free) put(p);
  /* a ring of carriers carrying one another has no first piece: painted at the end rather than lost */
  for (const p of pieces) put(p);
  return out;
}

/** What the scene keeps that the minimap reads: where tickets are drawn, and the machines by id. */
export interface SceneLookup { readonly shown: ReadonlyMap<string, { x: number; y: number }>; machine(id: string | null): MachineSpec | null }

/**
 * A skin that shows the floor through a camera, in perspective (`../eye.ts`): the view then answers the pointer as that
 * camera sees, and asks the skin how high what it shows stands.
 */
export interface SkinEye {
  /** How high a machine stands, in tiles: the box from its tiles up that the pointer finds it in. */
  heightOf(m: MachineSpec): number;
  /**
   * Where a ticket is shown (on what carries it) and how high (its top): none, where the scene draws it, on the floor.
   * `box`, when it is drawn as a solid: half its footprint and its height, the box the pointer finds it in.
   */
  seat?(ticketId: string): { x: number; y: number; h: number; box?: { r: number; d: number } } | null;
  /** Where the light of a station that runs something is, its switch. */
  lampAt?(m: MachineSpec): { x: number; y: number; h: number } | null;
  /** How high an arm holds what it carries. */
  cupHeight?(a: { m: MachineSpec; bx: number; by: number; hx: number; hy: number }): number;
  /** At the map: the ticket pin under that pixel of the view, as last painted (its tickets, and its key). */
  pinAt?(sx: number, sy: number): { ids: string[]; key: string; /** Spread round its box (`../mapPins.ts`). */ fanned?: boolean } | null;
}

export interface Skin {
  readonly id: string;
  /** It shows the floor through a camera (`SkinEye`), once it can: none, it is flat. */
  readonly eye?: SkinEye | null;
  /**
   * Settled once what it needs to paint as it means to is loaded (three.js, for the 3D skin): a picture painted once
   * and kept, as the picker's, waits for it. None: it paints as it is from the first frame.
   */
  readonly ready?: Promise<void>;
  /** The zooms the view may rest on, in pixels per tile; it glides between them. None: the zoom is free. */
  readonly steps?: readonly number[];
  /**
   * How high a machine is painted, in tiles, for a skin seen from three quarters: its top is that much higher than its
   * tiles, its front face fills the gap. What is under the pointer is then what is seen there. None: flat.
   */
  liftOf?(m: MachineSpec, st: ViewState): number;
  /**
   * Something it painted in the last frame moves by itself with the floor's clock, belts aside (they follow
   * `Scene.turn`): a pulse, a blink, a worker, someone walking. The floor is then drawn often enough for it
   * (`frameRate.ts`); a skin that does not say is taken to hold nothing of the kind. The view puts it down between two
   * pieces to learn which of them moves (`FactoryView.live`).
   */
  animated?: boolean;
  /**
   * A machine's nameplate was still opening at the last frame (`nameplate.ts`): the next frame is painted anew, not
   * laid from a picture kept, for the plate to widen at every frame.
   */
  unfolding?: boolean;
  /**
   * The picture may be kept in layers (`FactoryView`): while nothing on the floor moves, what is under the chevrons,
   * what is over them and the words are each painted once on a canvas of their own, and a frame is those three laid
   * over one another with the chevrons, painted anew, in between. A skin that can says so, and gives `top` in its
   * three moments (`readings`, `light`, `words`) and a way to be turned to another canvas (`aim`).
   */
  readonly layered?: boolean;
  /** Paint on this surface from now on, in the floor's units, belts at the scene's time. The same view: another canvas at most. */
  aim?(on: Surface, S: Scene): void;
  /** The first moment of `top`: readings, the selection, what is being placed. */
  readings?(S: Scene, st: ViewState): void;
  /** The second: what the picture becomes once all is painted (a glow), on the surface aimed at. */
  light?(): void;
  /**
   * What `light` adds to a picture, alone, when it is light and nothing else: a canvas to lay over that picture,
   * stretched to its size, in light (`lighter`) at `alpha`. The view then asks for it when it paints its layers and
   * lays it at every frame, instead of having the skin work it out at each (`light`). Null: no light, or not of that
   * kind.
   */
  bloomOf?(picture: HTMLCanvasElement): { cv: HTMLCanvasElement; alpha: number } | null;
  /** A frame of a picture kept in layers: nothing is listed anew; what moves by itself is moved on to the scene's time. */
  tick?(S: Scene): void;
  /** Drop the words asked for and not yet written. */
  forget?(): void;
  /** The third: the words asked for since the last time, then the names (none without a scene). */
  words?(S: Scene | null, st: ViewState | null): void;
  /** What lies under everything: the floor, its light, what stands casts on it. Leaves the canvas in the floor's units. */
  ground(on: Surface, S: Scene, st: ViewState): void;
  /** The pieces of the scene. */
  pieces(S: Scene, st: ViewState, out: Piece[]): void;
  /** What lies over everything: readings, the selection, what is being placed, then the words. */
  top(S: Scene, st: ViewState): void;
  /** The minimap, framed as the view says. */
  minimap(c: CanvasRenderingContext2D, frame: MiniFrame, st: ViewState, scene: SceneLookup, on: Surface): void;
}

export type { FactoryTicket };
