/**
 * The minimap's ping, as in a real-time strategy game: when a ticket of the floor shown starts to wait for a human,
 * rings pulse where it stands on the minimap, so the eye goes there by itself.
 *
 * Pure: no DOM, no canvas. Told each snapshot as it is received (`observe`), asked at each frame which pings run and
 * how their rings look (`active`). Its clock is the page's (`performance.now()`): a ping that ended while the tab was
 * hidden is not played again when it comes back.
 */
import { humanCall, type FactoryTicket } from './types';

/** How long a ping lasts: three rings in motion, or one ring that holds still for whoever asked for less motion. */
export const PING_MS = 2500, STILL_PING_MS = 1500;
/** The rings: one every 350 ms, each growing from 3 to 16 px as it fades over 1.8 s. Held still, one of 8 px. */
export const RING_COUNT = 3, RING_GAP_MS = 350, RING_MS = 1800, RING_FROM = 3, RING_TO = 16, STILL_RING = 8;

/** A ticket waits for a human: the minimap's "hot" ticket (a decision, a question, a failed run, lying on the floor). */
export function waiting(t: Pick<FactoryTicket, 'phase' | 'outcome'>): boolean {
  return humanCall(t as FactoryTicket) !== null || t.phase === 'loose';
}

export interface Ring { r: number; alpha: number }

/** The rings of a ping that started `elapsed` ms ago, in CSS px: none once it is over. */
export function rings(elapsed: number, still: boolean): Ring[] {
  const e = Math.max(0, elapsed);
  if (still) return e < STILL_PING_MS ? [{ r: STILL_RING, alpha: 1 }] : [];
  const out: Ring[] = [];
  for (let i = 0; i < RING_COUNT; i++) {
    const own = e - i * RING_GAP_MS;
    if (own < 0 || own >= RING_MS) continue;
    const p = own / RING_MS;
    out.push({ r: RING_FROM + (RING_TO - RING_FROM) * p, alpha: 1 - p });
  }
  return out;
}

export interface ActivePing { startedAt: number; /** 0 at its start, towards 1 at its end. */ progress: number; rings: Ring[] }

export class MinimapPings {
  private floorId: string | null = null;
  /** Who waited in the last snapshot of that floor; null: no snapshot yet, the next one is the reference. */
  private seen: Set<string> | null = null;
  /** Ticket → when its ping started, for the tickets still waiting since. */
  private started = new Map<string, number>();

  /** A snapshot of a floor, received at `now`. The first one of a floor pings nothing: what already waits is not news. */
  observe(floorId: string, tickets: readonly Pick<FactoryTicket, 'ticketId' | 'phase' | 'outcome'>[], now: number): void {
    const next = new Set<string>();
    for (const t of tickets) if (waiting(t)) next.add(t.ticketId);
    if (floorId !== this.floorId || !this.seen) {
      this.floorId = floorId; this.seen = next; this.started.clear();
      return;
    }
    /* out of the wait, or gone: its ping stops, and coming back will ping again */
    for (const id of this.started.keys()) if (!next.has(id)) this.started.delete(id);
    for (const id of next) if (!this.seen.has(id)) this.started.set(id, now);
    this.seen = next;
  }

  /** The snapshot is gone (read again from scratch): the next one is a reference again. */
  reset(): void {
    this.floorId = null; this.seen = null; this.started.clear();
  }

  /** The pings running at `now`, by ticket. */
  active(now: number, still: boolean): Map<string, ActivePing> {
    const out = new Map<string, ActivePing>(), span = still ? STILL_PING_MS : PING_MS;
    for (const [id, startedAt] of this.started) {
      const elapsed = Math.max(0, now - startedAt);
      if (elapsed >= span) continue;
      out.set(id, { startedAt, progress: elapsed / span, rings: rings(elapsed, still) });
    }
    return out;
  }

  /** At least one ping runs at `now`: the minimap is painted at every frame meanwhile. */
  busy(now: number, still: boolean): boolean {
    const span = still ? STILL_PING_MS : PING_MS;
    for (const startedAt of this.started.values()) if (now - startedAt < span) return true;
    return false;
  }
}
