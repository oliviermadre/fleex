import { useNavigate } from 'react-router-dom';
import { Modal } from '../components/ui/Modal';
import { useNavDestinations, type NavDestination } from '../components/sidebar/navDestinations';
import { cn } from '../lib/cn';

/**
 * The Factory's main menu, as a strategy game's: the Factory hides the app's navigation to take the whole window, and
 * this is the way out of it. Every place the navigation leads to, as large tiles with their badges; a click goes there.
 * Opened by the Menu button of the strip over the command card, or by Escape when nothing on the floor takes it.
 */
export function FactoryMainMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { main, meta } = useNavDestinations();
  const go = (d: NavDestination) => { onClose(); navigate(d.path); };
  const tiles = (list: NavDestination[]) => (
    <div className="grid grid-cols-4 gap-2">
      {list.map((d) => (
        <button key={d.id} type="button" onClick={() => go(d)} aria-current={d.active ? 'page' : undefined}
          className={cn('relative flex h-[84px] flex-col items-center justify-center gap-2 rounded-md border text-[12px] font-semibold transition-colors',
            d.active
              ? 'border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_12%,var(--theme-bg-surface))] text-[var(--theme-text-primary)]'
              : 'border-[var(--theme-border)] bg-[var(--theme-bg-base)] text-[var(--theme-text-secondary)] hover:border-[var(--theme-border-input)] hover:bg-[var(--theme-bg-hover)] hover:text-[var(--theme-text-primary)]')}>
          <span className="[&>svg]:h-6 [&>svg]:w-6">{d.icon}</span>
          {d.label}
          {d.badge && (
            <span className="absolute right-1.5 top-1.5 min-w-[18px] rounded-full bg-[var(--theme-accent-active)] px-1 text-center font-mono text-[10px] font-bold leading-[18px] text-[var(--theme-accent-fg)]">{d.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
  return (
    <Modal open={open} onClose={onClose} variant="glass" maxWidth="max-w-xl" className="mx-3">
      <nav aria-label="Main menu" className="flex flex-col gap-4 text-[var(--theme-text-primary)]">
        <header className="flex items-baseline justify-between">
          <h2 className="font-mono text-[13px] font-bold uppercase tracking-[0.2em]">Main menu</h2>
          <span className="font-mono text-[11px] text-[var(--theme-text-muted)]"><kbd>Esc</kbd> back to the floor</span>
        </header>
        {tiles(main.flat())}
        <div className="border-t border-[var(--theme-border-subtle)]" />
        {tiles(meta)}
      </nav>
    </Modal>
  );
}
