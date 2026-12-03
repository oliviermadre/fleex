import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { PALETTE } from './types';

const HEX = /^#[0-9a-f]{6}$/i;
const ring = (on: boolean) => (on ? 'border-[var(--theme-text-primary)]' : 'border-transparent');
const RAINBOW = 'conic-gradient(#ef4444, #facc15, #22c55e, #22d3ee, #60a5fa, #c084fc, #f472b6, #ef4444)';

/**
 * The one colour picker of the factory: the sixteen of `PALETTE`, then a last swatch that opens the full colour
 * wheel. A colour from the wheel stays on that swatch, selected, for as long as it is the one in use. With `auto`, an
 * "Automatic" choice comes first and picks nothing (`undefined`).
 */
export function FactoryColourPicker({ label, value, onChange, auto, title = 'Colour' }: {
  label: string;
  value: string | undefined;
  onChange: (color: string | undefined) => void;
  auto?: { own: string; title: string };
  title?: string;
}) {
  const current = value?.toLowerCase();
  const known = !!current && PALETTE.some((c) => c.hex === current);
  const custom = !!current && !known && HEX.test(current);
  /* the wheel moves the swatch as you drag, and saves once, when it is closed */
  const [preview, setPreview] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onChange);
  commit.current = onChange;
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const done = () => { setPreview(null); if (HEX.test(el.value)) commit.current(el.value.toLowerCase()); };
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  const shown = preview ?? (custom ? current : null);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-[var(--theme-text-secondary)]">{title}</span>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
        {auto && (
          <button type="button" role="radio" aria-checked={!current} title={auto.title} onClick={() => onChange(undefined)}
            className={cn('flex h-6 items-center gap-1.5 rounded-full border-2 bg-[var(--theme-bg-overlay)] px-2 text-[11px] text-[var(--theme-text-secondary)]', ring(!current))}>
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: auto.own }} />
            Automatic
          </button>
        )}
        {PALETTE.map((c) => (
          <button key={c.hex} type="button" role="radio" aria-checked={current === c.hex} aria-label={c.name} title={c.name} onClick={() => onChange(c.hex)}
            className={cn('h-6 w-6 rounded-full border-2', ring(current === c.hex))} style={{ background: c.hex }} />
        ))}
        <label role="radio" aria-checked={custom} aria-label="Any colour" title={custom ? `Custom ${current}` : 'Any colour…'}
          className={cn('relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border-2 focus-within:outline focus-within:outline-2 focus-within:outline-[var(--theme-accent)]', ring(custom))}
          style={{ background: shown ?? RAINBOW }}>
          <input ref={input} type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            value={shown ?? (current && HEX.test(current) ? current : '#60a5fa')} onChange={(e) => setPreview(e.target.value.toLowerCase())} />
        </label>
      </div>
    </div>
  );
}
