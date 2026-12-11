import { useNavigate } from 'react-router-dom';
import { Modal } from '../components/ui/Modal';
import { useNavDestinations, type NavDestination } from '../components/sidebar/navDestinations';
import { cn } from '../lib/cn';

/**
 * The Factory's main menu, as a strategy game's: the Factory hides the app's navigation to take the whole window, and
 * this is the way out of it. Every place the navigation leads to, as large tiles with their badges; a click goes there.
 * Opened by the Menu button of the strip over the command card, or by Escape when nothing on the floor takes it.
 */
/*
 * The floor behind frosted glass: the menu leaves the floor, so nothing of it needs reading meanwhile. The blur is
 * worked out again at each frame the floor paints (see `variant` in Modal); the menu stays open a few seconds, not the
 * time one works in a ticket, so it is paid here and nowhere else.
 */
const FROSTED: React.CSSProperties = {
  background: 'color-mix(in srgb, var(--theme-bg-base) 62%, transparent)',
  backdropFilter: 'blur(18px) saturate(1.15)', WebkitBackdropFilter: 'blur(18px) saturate(1.15)',
};

export function FactoryMainMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { main, meta } = useNavDestinations();
  const go = (d: NavDestination) => { onClose(); navigate(d.path); };
  const tiles = (list: NavDestination[]) => (
    <div className="grid grid-cols-4 gap-x-2.5 gap-y-3 pb-[3px]">
      {list.map((d) => (
        <button key={d.id} type="button" onClick={() => go(d)} aria-current={d.active ? 'page' : undefined}
          /* a key of the console, as the command card's are: the place one is at is the key that is lit */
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
    <Modal open={open} onClose={onClose} variant="glass" maxWidth="max-w-xl" className="mx-3" backdropStyle={FROSTED}>
      <nav aria-label="Main menu" className="flex flex-col gap-4 text-[var(--theme-text-primary)]">
        <header className="flex items-center justify-between">
          <h2 className="font-mono text-[13px] font-bold uppercase tracking-[0.2em]">Main menu</h2>
          <span className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--theme-text-muted)]"><kbd className="fx-key fx-key-sm rounded border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] px-1.5 py-px text-[10px] font-bold text-[var(--theme-text-secondary)]">Esc</kbd> back to the floor</span>
        </header>
        {tiles(main.flat())}
        {/* a line engraved in the plate: its dark stroke and the light it catches under it */}
        <div className="h-px bg-[color-mix(in_srgb,var(--theme-text-primary)_14%,transparent)] shadow-[0_1px_0_rgb(255_255_255/0.07)]" />
        {tiles(meta)}
      </nav>
    </Modal>
  );
}
