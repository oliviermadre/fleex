import { useNavigate } from 'react-router-dom';
import { useNavDestinations, type NavDestination } from '../../components/sidebar/navDestinations';
import { cn } from '../../lib/cn';
import type { ScreenProps } from './types';

/**
 * Menu › Go to: the Factory hides the app's navigation to take the whole window, and this is the way out of it. Every
 * place the navigation leads to, as large keys with their badges; the one that is lit is where one is.
 */
export function PlacesScreen({ close }: ScreenProps) {
  const navigate = useNavigate();
  const { main, meta } = useNavDestinations();
  const go = (d: NavDestination) => { close(); navigate(d.path); };
  const tiles = (list: NavDestination[]) => (
    <div className="grid grid-cols-4 gap-x-2.5 gap-y-3 pb-[3px]">
      {list.map((d) => (
        <button key={d.id} type="button" onClick={() => go(d)} aria-current={d.active ? 'page' : undefined}
          style={d.active ? ({ '--key-edge': 'color-mix(in srgb, var(--theme-accent) 60%, black)' } as React.CSSProperties) : undefined}
          className={cn('fx-key relative flex h-[84px] flex-col items-center justify-center gap-2 rounded-lg border text-[12px] font-semibold',
            d.active
              ? 'fx-lit border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_16%,var(--theme-bg-surface))] text-[var(--theme-text-primary)]'
              : 'border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]')}>
          <span className="[&>svg]:h-6 [&>svg]:w-6">{d.icon}</span>
          {d.label}
          {d.badge && (
            <span className="fx-led absolute right-1.5 top-1.5 min-w-[18px] rounded-full bg-[var(--theme-accent-active)] px-1 text-center font-mono text-[10px] font-bold leading-[18px] text-[var(--theme-accent-fg)]" style={{ '--led': 'var(--theme-accent)' } as React.CSSProperties}>{d.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
  return (
    <nav aria-label="Places of Fleex" className="flex flex-col gap-4">
      {tiles(main.flat())}
      {/* a line engraved in the plate: its dark stroke and the light it catches under it */}
      <div className="h-px bg-[color-mix(in_srgb,var(--theme-text-primary)_14%,transparent)] shadow-[0_1px_0_rgb(255_255_255/0.07)]" />
      {tiles(meta)}
    </nav>
  );
}
