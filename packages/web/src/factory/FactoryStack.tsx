import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { cn } from '../lib/cn';
import { floorLine, type FloorView } from './floors';
import { KBD } from './FactoryPopup';
import { clampSpread, linkAt, mosaicGeom, paintStack, pileGeom, plateAt, plateOf, project, SPREAD_MAX, SPREAD_MIN, SPREAD_STEP, stackLinks, type StackFloor, type StackGeom, type StackInk } from './stackView';
import { portName } from './teleport';
import type { FactoryLayout } from './types';

export type StackMode = 'pile' | 'mosaic';
const KEY = 'fleex.factory.stack';
/** How the stack was last left: its mode and how far apart its plates were. Kept in the browser, like the toggles. */
export function loadStack(): { mode: StackMode; spread: number } {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { mode?: unknown; spread?: unknown }; return { mode: v.mode === 'mosaic' ? 'mosaic' : 'pile', spread: clampSpread(typeof v.spread === 'number' ? v.spread : 1) }; }
  catch { return { mode: 'pile', spread: 1 }; }
}
const saveStack = (v: { mode: StackMode; spread: number }): void => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

const css = (el: Element, name: string, or: string): string => getComputedStyle(el).getPropertyValue(name).trim() || or;
const inkOf = (el: Element): StackInk => ({
  base: css(el, '--theme-bg-base', '#0f0f11'), surface: css(el, '--theme-bg-surface', '#18181b'), edge: css(el, '--theme-border-input', '#4a4a53'),
  text: css(el, '--theme-text-primary', '#fafafa'), muted: css(el, '--theme-text-muted', '#8b8b96'), warn: css(el, '--theme-warning', '#f59e0b'),
  ok: css(el, '--theme-success', '#22c55e'), accent: css(el, '--theme-accent', '#60a5fa'),
});
/** The room the names take beside a pile, and the bar over the stack, in pixels. */
const NAMES_W = 210, BAR_H = 52;

/**
 * Every floor of the factory at once, over the floor shown (`O`, the Floor menu, the button over the rail). Two
 * modes, with a switch: Pile, the floors piled and seen from three quarters, where the spacing can be tightened (the
 * floor pointed at then comes to the front) or widened; and Mosaic, the floors side by side, flat. Each plate shows
 * what is built on its floor, its tickets, and those that wait for someone. A click goes to a floor; the arrows walk
 * them, Enter goes, Escape leaves.
 *
 * A teleporter that leads to another floor is a curve between the two plates, with arrowheads that say which way it
 * goes. Pointed at, it stands out and its two ends are named where they are: the departure and the arrival.
 */
export function FactoryStack({ floors, layout, onGo, onEdit, onClose }: {
  floors: readonly FloorView[];
  /** The layout of the floor shown as the page holds it: ahead of the server while it is edited. */
  layout: FactoryLayout | null;
  onGo: (id: string) => void; onEdit: (id: string) => void; onClose: () => void;
}) {
  const [opt, setOpt] = useState(loadStack);
  const set = (next: Partial<{ mode: StackMode; spread: number }>) => setOpt((o) => { const v = { ...o, ...next }; saveStack(v); return v; });
  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /* a pile reads from the top floor down, a mosaic from the ground floor on */
  const shownIn = useMemo(() => (opt.mode === 'pile' ? [...floors].reverse() : [...floors]), [floors, opt.mode]);
  const [hot, setHot] = useState<number | null>(null);
  /* the link between two floors the pointer is on: it comes before the plate under it */
  const [hotLink, setHotLink] = useState<number | null>(null);
  const hotId = hot != null ? shownIn[hot]?.id ?? null : null;
  const stack = useMemo<StackFloor[]>(() => shownIn.map((f) => ({ id: f.id, color: f.color, shown: f.shown, machines: (f.shown && layout ? layout : f.state?.floor.layout)?.machines ?? [], tickets: f.state?.tickets ?? [] })), [shownIn, layout]);
  const boxes = useMemo(() => stack.map((f) => plateOf(f.machines)), [stack]);
  const geom = useMemo<StackGeom | null>(() => {
    if (!size.w || !size.h || !boxes.length) return null;
    return opt.mode === 'pile'
      ? pileGeom(boxes, { x: NAMES_W, y: BAR_H + 16, w: Math.max(80, size.w - NAMES_W - 40), h: Math.max(80, size.h - BAR_H - 40) }, opt.spread)
      : mosaicGeom(boxes, { x: 16, y: BAR_H + 4, w: Math.max(80, size.w - 32), h: Math.max(80, size.h - BAR_H - 16) });
  }, [boxes, size, opt.mode, opt.spread]);

  const links = useMemo(() => (geom ? stackLinks(geom, stack) : []), [geom, stack]);
  const link = hotLink != null ? links[hotLink] ?? null : null;

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  useEffect(() => {
    const cv = canvas.current, c = cv?.getContext('2d');
    if (!cv || !c || !geom) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(size.w * d) || cv.height !== Math.round(size.h * d)) { cv.width = Math.round(size.w * d); cv.height = Math.round(size.h * d); }
    const ink = inkOf(cv);
    const paint = (t: number | null) => { c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, size.w, size.h); paintStack(c, geom, stack, boxes, ink, hot, links, hotLink, t); };
    /* the tickets pulse, so they are found at a glance: at 30 frames a second while there are some, still for one who asks for less motion */
    const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || !stack.some((f) => f.tickets.length)) { paint(null); return; }
    let raf = 0, last = -Infinity;
    const tick = (now: number) => { if (now - last >= 1000 / 30 - 2) { last = now; paint(now); } raf = requestAnimationFrame(tick); };
    tick(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [geom, stack, boxes, hot, size, links, hotLink]);

  /* the keys of the stack, before the floor's own: it is over the floor */
  const live = useRef({ hot, shownIn, opt }); live.current = { hot, shownIn, opt };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[data-overlay-top]')) return;
      const { hot: h, shownIn: list, opt: o } = live.current, at = h ?? list.findIndex((f) => f.shown);
      const step = (by: number) => setHot(Math.max(0, Math.min(list.length - 1, at + by)));
      /* in a pile the arrows go up and down the floors; in a mosaic they follow the reading order */
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') step(-1);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') step(1);
      else if (e.key === 'Enter') { const f = list[at]; if (f) onGo(f.id); }
      else if (e.key === 'Escape' || e.code === 'KeyO') onClose();
      else if (e.key === 'Tab') set({ mode: o.mode === 'pile' ? 'mosaic' : 'pile' });
      else if (e.key === '+' || e.key === '=') set({ spread: clampSpread(o.spread + SPREAD_STEP) });
      else if (e.key === '-') set({ spread: clampSpread(o.spread - SPREAD_STEP) });
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onGo, onClose]);

  const local = (e: React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const under = (e: React.MouseEvent): number | null => { const p = local(e); return geom ? plateAt(geom, boxes, p.x, p.y, hot) : null; };
  /* the names: beside each plate of a pile, pushed down so none covers another; over each plate of a mosaic */
  const names = useMemo(() => {
    if (!geom) return [];
    let last = -Infinity;
    return shownIn.map((f, i) => {
      const b = boxes[i]!;
      if (opt.mode === 'mosaic') { const p = project(geom, i, b.x0, b.y0); return { f, i, left: p.x, top: p.y - 36, pile: false }; }
      const p = project(geom, i, b.x0, (b.y0 + b.y1) / 2), top = Math.max(p.y, last + 34); last = top;
      return { f, i, left: Math.max(8, Math.min(p.x - 14, NAMES_W + 60)), top, pile: true };
    });
  }, [geom, shownIn, boxes, opt.mode]);
  const tight = opt.spread < 0.95, wide = opt.spread > 1.05;
  const seg = (on: boolean) => cn('px-2.5 py-1 text-xs font-medium', on ? 'bg-[var(--theme-text-primary)] text-[var(--theme-bg-base)]' : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]');
  return (
    <div ref={wrap} className="absolute inset-0 z-[30] overflow-hidden bg-[color-mix(in_srgb,var(--theme-bg-base)_96%,transparent)]" role="dialog" aria-label="Every floor of the factory">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full cursor-pointer"
        onPointerMove={(e) => {
          const p = local(e), l = linkAt(links, p.x, p.y), i = l != null ? null : under(e);
          if (l !== hotLink) setHotLink(l);
          if (i !== hot) setHot(i);
        }}
        onPointerLeave={() => { setHot(null); setHotLink(null); }}
        onClick={(e) => { const i = under(e); if (i != null) onGo(shownIn[i]!.id); }} />
      <div className="absolute inset-x-0 top-0 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--theme-border)] bg-[var(--theme-bg-surface)] px-3 py-2">
        <b className="text-sm font-semibold text-[var(--theme-text-primary)]">Floors</b>
        <span className="flex overflow-hidden rounded-md border border-[var(--theme-border-input)]" role="radiogroup" aria-label="How the floors are laid out">
          <button type="button" role="radio" aria-checked={opt.mode === 'pile'} title="The floors piled, seen from three quarters" onClick={() => set({ mode: 'pile' })} className={seg(opt.mode === 'pile')}>Pile</button>
          <button type="button" role="radio" aria-checked={opt.mode === 'mosaic'} title="The floors side by side, flat" onClick={() => set({ mode: 'mosaic' })} className={cn(seg(opt.mode === 'mosaic'), 'border-l border-[var(--theme-border-input)]')}>Mosaic</button>
        </span>
        {opt.mode === 'pile' && (
          <span className="flex items-center gap-1.5 text-xs text-[var(--theme-text-secondary)]" role="group" aria-label="Spacing">
            Spacing
            <Button size="sm" aria-label="Tighter" title="Bring the floors closer (-)" disabled={opt.spread <= SPREAD_MIN} onClick={() => set({ spread: clampSpread(opt.spread - SPREAD_STEP) })}>−</Button>
            <input type="range" aria-label="Spacing between the floors" className="w-24 accent-[var(--theme-text-primary)]" min={SPREAD_MIN} max={SPREAD_MAX} step={SPREAD_STEP} value={opt.spread} onChange={(e) => set({ spread: clampSpread(Number(e.target.value)) })} />
            <Button size="sm" aria-label="Wider" title="Move the floors apart (+)" disabled={opt.spread >= SPREAD_MAX} onClick={() => set({ spread: clampSpread(opt.spread + SPREAD_STEP) })}>+</Button>
            <Button size="sm" variant="ghost" title="Just enough for no floor to cover another" disabled={opt.spread === 1} onClick={() => set({ spread: 1 })}>Auto</Button>
            <span className="text-[11px] text-[var(--theme-text-muted)]">{tight ? 'tight: floors overlap, point at one to bring it forward' : wide ? 'wide' : 'auto: no floor covers another'}</span>
          </span>
        )}
        <span className="ml-auto flex items-center gap-2 text-[11px] text-[var(--theme-text-muted)]">
          click a floor to go there · <kbd className={KBD}>↑</kbd> <kbd className={KBD}>↓</kbd> <kbd className={KBD}>Enter</kbd> · <kbd className={KBD}>Tab</kbd> {opt.mode === 'pile' ? 'Mosaic' : 'Pile'}
          <Button size="sm" variant="ghost" onClick={onClose}>Close <kbd className={KBD}>Esc</kbd></Button>
        </span>
      </div>
      {names.map(({ f, i, left, top, pile }) => (
        <button key={f.id} type="button" onClick={() => onGo(f.id)} onDoubleClick={() => onEdit(f.id)} onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot(null)}
          title={`Go to ${f.name}; double-click for its settings`}
          className={cn('absolute flex max-w-[200px] items-center gap-2 rounded-md px-1.5 py-0.5 text-left', pile && '-translate-x-full -translate-y-1/2', (link ? i !== link.from && i !== link.to : hotId && hotId !== f.id) && 'opacity-50')}
          style={{ left, top }}>
          <span className="grid h-5 min-w-5 flex-none place-items-center rounded-full px-1 font-mono text-[10.5px] font-bold text-[var(--theme-bg-base)]" style={{ background: f.color }}>{f.n}</span>
          <span className="flex min-w-0 flex-col">
            <b className={cn('truncate text-[12.5px] font-semibold', f.shown || hotId === f.id ? 'text-[var(--theme-text-primary)]' : 'text-[var(--theme-text-secondary)]')}>{f.name}{f.shown && <span className="ml-1.5 font-mono text-[9px] font-medium uppercase tracking-wider text-[var(--theme-text-muted)]">here</span>}</b>
            <span className={cn('truncate font-mono text-[10px]', f.needs ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{floorLine(f)}</span>
          </span>
        </button>
      ))}
      {/* the link pointed at: its two ends named where they are, the departure on its left and the arrival on its right */}
      {link && ([['Departure', link.dep, link.a, link.from, true], ['Arrival', link.arr, link.b, link.to, false]] as const).map(([role, port, at, i, left]) => {
        const f = shownIn[i];
        return (
          <span key={role} role="status" className={cn('pointer-events-none absolute z-[1] flex max-w-[240px] -translate-y-1/2 flex-col rounded-md border bg-[var(--theme-bg-overlay)] px-2 py-1 shadow-lg', left && '-translate-x-full')}
            style={{ left: left ? Math.max(120, at.x - 12) : Math.min(size.w - 120, at.x + 12), top: at.y, borderColor: link.color }}>
            <b className="truncate text-[12px] font-semibold leading-tight text-[var(--theme-text-primary)]">{portName(port)}</b>
            <span className="truncate font-mono text-[9.5px] leading-tight text-[var(--theme-text-muted)]">{role}{f ? <> · <span style={{ color: f.color }}>{f.n} {f.name}</span></> : null}</span>
          </span>
        );
      })}
    </div>
  );
}
