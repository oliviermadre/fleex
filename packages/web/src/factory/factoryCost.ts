import { create } from 'zustand';
import { appWs } from '../services/websocket';
import { factoryApi } from './factoryApi';

/**
 * What the whole factory spends, every floor together and nothing run outside it, by the calendar days of this
 * browser: today since midnight, the week (the 6 whole days before and today), the month (29 and today). A figure only
 * grows through the day and steps down once, at midnight, when its oldest day leaves. Mirrors `FactoryCost` in the
 * server's `factory/cost.ts`.
 */
export interface CostWindow { usd: number; /** The same stretch one period earlier, up to this same hour. */ previous: number }
export interface FactoryCost { zone: string; now: string; dayStart: string; dayEnd: string; today: CostWindow; week: CostWindow; month: CostWindow }
/** A run that just ended having cost something, on any floor (`factory:cost` on the `factory` WS channel). */
export interface Spend { at: string; machineId: string; floorId: string; costUsd: number }
/** A spend shown rising over the counter, until its rise ends. */
export interface CostTick { key: number; usd: number }

/** How much a window grew over the stretch before it, as a share of it (0.2: a fifth more); null when there is nothing to compare to. */
export const growth = (w: CostWindow): number | null => (w.previous > 0 ? (w.usd - w.previous) / w.previous : null);

/** The totals with spends added to them: every window ends now, so each takes them all. */
export function withSpends(cost: FactoryCost, spends: Spend[]): FactoryCost {
  const add = spends.reduce((s, x) => s + (x.costUsd > 0 ? x.costUsd : 0), 0);
  if (!add) return cost;
  const plus = (w: CostWindow): CostWindow => ({ ...w, usd: Math.round((w.usd + add) * 10_000) / 10_000 });
  return { ...cost, today: plus(cost.today), week: plus(cost.week), month: plus(cost.month) };
}

const MAX_TICKS = 4;
let seq = 0;
interface CostState {
  cost: FactoryCost | null; ticks: CostTick[];
  load(): Promise<void>; add(spends: Spend[]): void; drop(key: number): void;
}
export const useFactoryCost = create<CostState>((set, get) => ({
  cost: null, ticks: [],
  load: async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try { set({ cost: await factoryApi.cost(zone) }); } catch { /* an older server, or a read that failed: the figure stays as it is */ }
  },
  add: (spends) => {
    const cost = get().cost, paid = spends.filter((x) => x.costUsd > 0);
    if (!paid.length) return;
    set({ ...(cost ? { cost: withSpends(cost, paid) } : {}), ticks: [...get().ticks, ...paid.map((x) => ({ key: ++seq, usd: x.costUsd }))].slice(-MAX_TICKS) });
  },
  drop: (key) => set({ ticks: get().ticks.filter((t) => t.key !== key) }),
}));

/** How often the totals are read again, whatever was told live: what was missed, and what was priced late. */
export const COST_RELOAD_MS = 5 * 60_000;

/**
 * Keep the cost up to date while something shows it: read now, then every few minutes, when the window comes back in
 * front, when the WS reconnects and just after midnight (the oldest day leaves); and add each spend the server tells.
 * The `factory` channel is subscribed by whoever watches the floor (`watchFactory`). Returns what stops it.
 */
export function watchCost(): () => void {
  const load = () => { if (typeof document === 'undefined' || !document.hidden) void useFactoryCost.getState().load(); };
  let midnight: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (midnight) clearTimeout(midnight);
    const end = useFactoryCost.getState().cost?.dayEnd;
    if (end) midnight = setTimeout(load, Math.max(1_000, Math.min(Date.parse(end) - Date.now() + 2_000, 2 ** 31 - 1)));
  };
  const unsub = useFactoryCost.subscribe((s, p) => { if (s.cost?.dayEnd !== p.cost?.dayEnd) arm(); });
  const every = setInterval(load, COST_RELOAD_MS);
  const offs = [
    appWs.onChannel('factory', (m) => { if (m.type === 'factory:cost' && Array.isArray(m.data)) useFactoryCost.getState().add(m.data as Spend[]); }),
    appWs.onOpen(load),
  ];
  window.addEventListener('focus', load);
  load();
  return () => {
    unsub(); clearInterval(every); if (midnight) clearTimeout(midnight);
    window.removeEventListener('focus', load);
    for (const off of offs) off();
  };
}
