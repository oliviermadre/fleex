import { Tooltip } from '../components/ui/Tooltip';
import { cn } from '../lib/cn';
import { floorLine, type FloorView } from './floors';
import { FIcon } from './icons';

/** The edge of the rail and of its floors: the same line as the minimap's screen, so the two read as one instrument. */
const RAIL_EDGE = 'color-mix(in srgb, var(--theme-text-primary) 22%, var(--theme-border-input))';

/**
 * The floors of the factory, piled beside the minimap: the top floor at the top, the ground floor at the bottom, the
 * one shown lit in its colour. Each says how many of its tickets wait for someone, so what waits elsewhere is seen
 * without going there. A click goes to a floor, a double-click opens its settings; the button over
 * the pile opens every floor at once, the one under it adds a floor. Shown only for a factory that has several
 * floors: with one, there is nothing to tell apart.
 */
export function FactoryFloorRail({ floors, lit, onGo, onEdit, onStack, onNew }: {
  floors: readonly FloorView[];
  /** A floor to point out: the one the teleporter selected leads to. */
  lit?: string | null;
  onGo: (id: string) => void; onEdit: (id: string) => void; onStack: () => void; onNew: () => void;
}) {
  const tool = 'grid h-[20px] w-full flex-none place-items-center rounded border bg-[var(--theme-bg-surface)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]';
  return (
    <div className="flex h-full w-[38px] flex-none flex-col gap-1" aria-label="Floors">
      <Tooltip placement="right" label="Every floor at once (O)">
        <button type="button" aria-label="Every floor at once" onClick={onStack} className={tool} style={{ borderColor: RAIL_EDGE }}><FIcon name="stack" size={14} /></button>
      </Tooltip>
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-[3px] overflow-y-auto [scrollbar-width:none]" role="radiogroup" aria-label="Floor shown">
        {[...floors].reverse().map((f) => (
          <Tooltip key={f.id} placement="right" label={`${f.n} · ${f.name} — ${floorLine(f)}${f.shown ? ' (shown)' : ''}; double-click for its settings`}>
            <button type="button" role="radio" aria-checked={f.shown} aria-label={`Floor ${f.n}, ${f.name}`} onClick={() => { if (!f.shown) onGo(f.id); }} onDoubleClick={() => onEdit(f.id)}
              className={cn('relative flex h-[22px] min-h-[16px] w-full flex-shrink items-center justify-center rounded border font-mono text-[11px] font-bold tabular-nums',
                f.shown ? 'text-[var(--theme-text-primary)]' : 'bg-[var(--theme-bg-surface)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}
              style={{ borderColor: f.shown || lit === f.id ? f.color : RAIL_EDGE, background: f.shown ? `color-mix(in srgb, ${f.color} 26%, var(--theme-bg-base))` : undefined, boxShadow: lit === f.id && !f.shown ? `0 0 0 1px ${f.color}` : undefined }}>
              <span aria-hidden className="absolute inset-y-[3px] left-[3px] w-[3px] rounded-full" style={{ background: f.color }} />
              {f.n}
              {f.needs > 0 && <span className="absolute -right-px -top-px h-[7px] w-[7px] rounded-full border border-[var(--theme-bg-base)] bg-[var(--theme-warning)]" aria-label={`${f.needs} need you`} />}
            </button>
          </Tooltip>
        ))}
      </div>
      <Tooltip placement="right" label="New floor, on top of the others">
        <button type="button" aria-label="New floor" onClick={onNew} className={tool} style={{ borderColor: RAIL_EDGE }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
        </button>
      </Tooltip>
    </div>
  );
}
