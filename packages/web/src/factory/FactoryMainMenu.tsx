import { useCallback, useEffect, useState } from 'react';
import { Modal } from '../components/ui/Modal';
import { cn } from '../lib/cn';
import { FIcon } from './icons';
import { MAIN_MENU } from './gamemenu/registry';
import { isScreen, type MenuEntry } from './gamemenu/types';

/**
 * The Factory's menu, as a strategy game's. Opened by the Menu button of the strip over the command card, or by
 * Escape when nothing on the floor takes it. Its first level is a short list (`MAIN_MENU` in `gamemenu/registry.ts`:
 * the options, the way out to the other places of Fleex) over "Return to the floor"; an entry opens its own screen
 * in the same plate, and Escape goes back one level, then to the floor.
 *
 * What the menu holds is listed in the registry: nothing here knows an entry, a section or a setting by name.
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
const KBD = 'fx-key fx-key-sm rounded border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] px-1.5 py-px font-mono text-[10px] font-bold uppercase text-[var(--theme-text-secondary)]';
const ROW = 'fx-key flex w-full items-center gap-3 rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] px-3.5 py-3 text-left text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]';

/** One line of the first level: its icon, its name, what is found there, the letter that opens it. */
function Row({ icon, label, hint, hotkey, onClick, chevron }: { icon: string; label: string; hint?: string; hotkey?: string; onClick: () => void; chevron?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={ROW}>
      <FIcon name={icon} size={22} className="flex-none" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-semibold text-[var(--theme-text-primary)]">{label}</span>
        {hint && <span className="truncate text-[11px] text-[var(--theme-text-muted)]">{hint}</span>}
      </span>
      {hotkey && <kbd className={KBD}>{hotkey}</kbd>}
      {chevron && <span aria-hidden="true" className="text-base font-bold opacity-60">›</span>}
    </button>
  );
}

export function FactoryMainMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  /* the entry whose screen is shown; null at the first level */
  const [at, setAt] = useState<string | null>(null);
  /* opened again, the menu starts at its first level */
  useEffect(() => { if (!open) setAt(null); }, [open]);
  const entry = MAIN_MENU.find((e) => e.id === at && isScreen(e));
  const screen = entry && isScreen(entry) ? entry : null;

  const pick = useCallback((e: MenuEntry) => {
    if (isScreen(e)) { setAt(e.id); return; }
    e.run();
    if (!e.stay) onClose();
  }, [onClose]);
  /* Escape, or a click beside the plate: back one level, then back to the floor */
  const back = useCallback(() => { if (at) setAt(null); else onClose(); }, [at, onClose]);

  /* at the first level, an entry's letter opens it */
  useEffect(() => {
    if (!open || at) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
      const hit = MAIN_MENU.find((m) => m.hotkey === e.key.toLowerCase());
      if (hit) { e.preventDefault(); e.stopPropagation(); pick(hit); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, at, pick]);

  return (
    <Modal open={open} onClose={back} variant="glass" maxWidth={screen ? screen.width ?? 'max-w-xl' : 'max-w-xs'} className="mx-3" backdropStyle={FROSTED}>
      <div className="flex flex-col gap-4 text-[var(--theme-text-primary)]">
        <header className="flex items-center gap-2">
          {screen && (
            <button type="button" onClick={() => setAt(null)} aria-label="Back to the menu" className={cn(KBD, 'px-2 py-0.5 text-[11px] normal-case')}>‹ Menu</button>
          )}
          <h2 className="font-mono text-[13px] font-bold uppercase tracking-[0.2em]">{screen ? screen.label : 'Menu'}</h2>
          <span className="ml-auto flex items-center gap-1.5 font-mono text-[11px] text-[var(--theme-text-muted)]"><kbd className={KBD}>Esc</kbd>{screen ? 'back' : null}</span>
        </header>
        {screen ? <screen.Screen close={onClose} /> : (
          <nav aria-label="Menu" className="flex flex-col gap-2.5 pb-[3px]">
            {MAIN_MENU.map((e) => <Row key={e.id} icon={e.icon} label={e.label} hint={e.hint} hotkey={e.hotkey} chevron={isScreen(e)} onClick={() => pick(e)} />)}
            {/* a line engraved in the plate, then the way back, apart as in a game's menu */}
            <div className="my-1.5 h-px bg-[color-mix(in_srgb,var(--theme-text-primary)_14%,transparent)] shadow-[0_1px_0_rgb(255_255_255/0.07)]" />
            <Row icon="back" label="Return to the floor" hotkey="Esc" onClick={onClose} />
          </nav>
        )}
      </div>
    </Modal>
  );
}
