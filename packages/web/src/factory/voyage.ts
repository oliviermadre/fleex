/**
 * The camera taken to something anywhere in the factory, in three moves: it backs away from where it is, rides to
 * the floor the thing is on (as many floors as it takes, up or down: `elevator.ts`), and comes down onto it. On the
 * floor shown already, the first and last moves are one flight (`flight.ts`). What it goes to is said by a place on
 * a floor, asked again at each frame (a ticket moves), so anything can be gone to: a ticket, a machine, a selection.
 *
 * No React here, and no store: the page lends what a voyage needs (`VoyageHost`). One voyage at a time: a new one,
 * or anything that moves the camera meanwhile, ends the one under way.
 */
import { lessMotion, type CamAt } from './flight';
import type { Passed } from './elevator';

/** The camera as a voyage steers it: the view's own (`FactoryView`). */
export interface VoyageCamera {
  flyTo(to: () => CamAt | null, opts?: { arc?: boolean }): Promise<boolean>;
}

/** A floor as a voyage counts it: from the ground up. */
export interface VoyageFloor extends Passed { id: string }

export interface VoyageHost {
  camera(): VoyageCamera | null;
  /** The floor shown (null in a factory of one floor), and every floor from the ground up. */
  shownFloor(): string | null;
  floors(): readonly VoyageFloor[];
  /** Where the camera stands back to see the floor shown whole. */
  overview(): CamAt | null;
  /** Show that floor, its camera standing back over it and drawn once: false when it could not be shown. */
  showFloor(id: string): Promise<boolean>;
  /** A still of the floor as it is drawn now. */
  still(): HTMLCanvasElement | null;
  /** The ride from one still to the other past the floors between, up (1) or down (-1). */
  ride(from: HTMLCanvasElement, to: HTMLCanvasElement, passed: readonly Passed[], dir: 1 | -1): Promise<void>;
  /** The floor is to be drawn now and at its full rate: the camera is about to move. */
  wake(): void;
  /** The next frame (a ticket's place is known once it has been drawn). */
  frame(): Promise<void>;
}

/** Where to go: the floor (null: the one shown), and the place on it, asked once that floor is shown. */
export interface Destination {
  floorId?: string | null;
  at: () => CamAt | null;
  /** Called once on the floor of the destination, before the camera comes down: what is gone to can be selected then. */
  onFloor?: () => void;
}

/** Frames waited for the place gone to to be known, on a floor just shown. */
const PLACE_FRAMES = 30;

export class Voyager {
  private trip = 0;
  /** On its way from one floor to another: the floor shown is about to change (the arrows at the edge wait for it). */
  between = false;
  constructor(private readonly host: VoyageHost) {}

  /** Go there. Says whether the camera got there (false: ended by another voyage or by a hand on the camera). */
  async go(dest: Destination): Promise<boolean> {
    const trip = ++this.trip, h = this.host, alive = () => trip === this.trip;
    this.between = false;
    const cam = h.camera();
    if (!cam) return false;
    const here = h.shownFloor(), there = dest.floorId ?? here;
    if (!there || there === here) {
      dest.onFloor?.();
      h.wake();
      return cam.flyTo(dest.at, { arc: true });
    }
    const floors = h.floors(), from = floors.findIndex((f) => f.id === here), to = floors.findIndex((f) => f.id === there);
    if (to < 0) return false;
    this.between = true;
    try { return await this.across(dest, there, from, to, floors, alive); } finally { if (alive()) this.between = false; }
  }

  /** The part of a voyage that goes from one floor to another. */
  private async across(dest: Destination, there: string, from: number, to: number, floors: readonly VoyageFloor[], alive: () => boolean): Promise<boolean> {
    const h = this.host, cam = h.camera();
    if (!cam) return false;
    /* back away from where it is, to see the floor whole */
    const over = h.overview();
    if (over) { h.wake(); if (!(await cam.flyTo(() => over, { arc: false })) || !alive()) return false; }
    const before = h.still();
    if (!(await h.showFloor(there)) || !alive()) return false;
    /* the ride, past every floor between */
    const after = h.still();
    if (before && after && from >= 0 && !lessMotion()) {
      const dir: 1 | -1 = to > from ? 1 : -1;
      const passed = dir === 1 ? floors.slice(from + 1, to) : floors.slice(to + 1, from).reverse();
      await h.ride(before, after, passed, dir);
      if (!alive()) return false;
    }
    /* on the floor gone to: what follows is a flight over it like any other */
    this.between = false;
    dest.onFloor?.();
    /* down onto it, once its place is known */
    for (let i = 0; i < PLACE_FRAMES && !dest.at(); i++) { await h.frame(); if (!alive()) return false; }
    const back = h.camera();
    if (!back) return false;
    h.wake();
    return back.flyTo(dest.at, { arc: false });
  }
}
