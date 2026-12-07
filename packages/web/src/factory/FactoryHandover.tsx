import { useEffect, useMemo, useState } from 'react';
import { Button, buttonClasses } from '../components/ui/Button';
import { FloatingPortal, usePopover } from '../hooks/usePopover';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { FIcon } from './icons';
import { defaultTarget, handoverTargets, hasChoice, type HandoverFloor, type HandoverTarget } from './handoverTargets';
import { useFloors } from './useFloors';

/**
 * Send a ticket Fleex drives to the Factory: to the Inbound of the floor shown (`null`, what the main button does), or
 * to the place chosen, on any floor: its Inbound, or a desk, where it is born and released at once.
 */
export async function sendTicket(ticketId: string, to: HandoverTarget | null): Promise<void> {
  const store = useFactoryStore.getState();
  if (!to) await store.transfer(ticketId, {});
  else await store.transfer(ticketId, to.deskId ? { machineId: to.deskId } : {}, to.floorId);
  await store.loadManaged();
}

/** The places a ticket can be sent to, read from the floors the page knows (read again when asked for). */
export function useHandoverTargets(): HandoverFloor[] {
  const { floors } = useFloors(), shownId = useFactoryStore((s) => s.floorId);
  return useMemo(() => handoverTargets(floors, shownId), [floors, shownId]);
}

/**
 * Who drives a ticket, changed from the ticket itself: at the foot of its context, above "Delete Ticket". A ticket
 * plain Fleex drives is sent to the Factory, where it lands in the Inbound zone and waits; a ticket the Factory
 * drives is taken back, and is an ordinary ticket again, in the status it has. Renders nothing while the Factory
 * is off. The chevron beside Send to Factory sends it elsewhere: another floor's Inbound, or a desk.
 */
export function FactoryHandover({ ticketId, status }: { ticketId: string; status?: string }) {
  const enabled = useFactoryStore((s) => s.enabled), managed = useFactoryStore((s) => s.managed.has(ticketId));
  const loadManaged = useFactoryStore((s) => s.loadManaged);
  const running = useFactoryStore((s) => s.snapshot?.tickets.find((t) => t.ticketId === ticketId)?.phase === 'running');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (enabled) { void loadManaged(); void useFactoryStore.getState().loadFloors(); } }, [enabled, ticketId, loadManaged]);
  const targets = useHandoverTargets(), main = defaultTarget(targets), several = targets.length > 1;
  if (!enabled) return null;
  const closed = status === 'done' || status === 'cancelled';
  const run = (fn: () => Promise<void>) => { setBusy(true); void fn().catch(() => { /* the store already raised a toast */ }).finally(() => setBusy(false)); };
  const store = useFactoryStore.getState();
  return (
    <div className="mb-2" role="group" aria-label="Who drives this ticket">
      {managed ? (
        <>
          <Button size="sm" className="w-full" disabled={busy} onClick={() => run(() => store.giveBack(ticketId))}>Take back from Factory</Button>
          <p className="mt-1 text-[11px] text-[var(--theme-text-faint)]">
            {running ? 'It leaves the floor at once. The run in progress is left to finish, and its result is ignored.' : 'It leaves the floor and is an ordinary ticket again, in the status it has.'}
          </p>
        </>
      ) : (
        <>
          <div className="flex w-full">
            <Button size="sm" className={cn('min-w-0 flex-1', hasChoice(targets) && 'rounded-r-none')} disabled={busy || closed} onClick={() => run(() => sendTicket(ticketId, null))}>Send to Factory</Button>
            {hasChoice(targets) && <SendElsewhere targets={targets} disabled={busy || closed} onPick={(t) => run(() => sendTicket(ticketId, t))} />}
          </div>
          <p className="mt-1 text-[11px] text-[var(--theme-text-faint)]">
            {closed ? 'A ticket that is done or cancelled has nothing left to go through.' : `It lands in the Inbound zone${several && main ? ` of ${main.floor}` : ' of the floor'} and waits there. From then on its status and what runs on it are driven from the floor.`}
          </p>
        </>
      )}
    </div>
  );
}

/** A floor as the rail shows it: its colour, its number from the ground, its name; "this floor" for the one the page shows. */
export function FloorHead({ f, big = false }: { f: HandoverFloor; big?: boolean }) {
  return (
    <div className={cn('flex items-center gap-1.5 font-semibold text-[var(--theme-text-primary)]', big ? 'px-3 py-2 text-[13px]' : 'px-2 py-1 text-[11.5px]')}
      style={{ background: `color-mix(in srgb, ${f.color} 20%, var(--theme-bg-surface))` }}>
      <span aria-hidden className={cn('flex-none rounded-[3px]', big ? 'h-3 w-3' : 'h-2.5 w-2.5')} style={{ background: f.color }} />
      <span aria-hidden className="flex-none font-mono text-[10px] font-normal tabular-nums text-[var(--theme-text-muted)]">{f.n}</span>
      <span className="min-w-0 flex-1 truncate">{f.floor}</span>
      {f.shown && <span className="flex-none text-[10px] font-normal text-[var(--theme-text-muted)]">this floor</span>}
    </div>
  );
}

/** The chevron of Send to Factory: the places it can go, a block a floor in its colour, its Inbound then its desks. */
function SendElsewhere({ targets, disabled, onPick }: { targets: HandoverFloor[]; disabled: boolean; onPick: (t: HandoverTarget) => void }) {
  const { open, setOpen, refs, floatingStyles, getReferenceProps, getFloatingProps } = usePopover({ placement: 'bottom-end', maxHeight: 420 });
  return (
    <>
      <button type="button" ref={refs.setReference} {...getReferenceProps()} className={buttonClasses('secondary', 'sm', 'rounded-l-none border-l-0 px-1.5')} disabled={disabled} aria-label="Send to Factory: choose where" title="Send it elsewhere: another floor's Inbound, or a desk">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 6l4 4 4-4" /></svg>
      </button>
      {open && (
        <FloatingPortal>
          <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} className="z-50 flex w-[260px] flex-col gap-1.5 overflow-y-auto rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] p-1.5 shadow-xl">
            <div className="px-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">Send to</div>
            {targets.map((f) => (
              <div key={f.floorId} role="group" aria-label={f.floor} className="flex-none overflow-hidden rounded-md border-l-[3px] border-[var(--theme-border)] bg-[var(--theme-bg-base)]" style={{ borderLeftColor: f.color }}>
                <FloorHead f={f} />
                {f.targets.map((t) => (
                  <button key={t.key} type="button" role="menuitem" aria-label={t.label} onClick={() => { setOpen(false); onPick(t); }}
                    title={t.deskId ? 'Born at this desk and released at once: the first arm that wants it takes it out. It keeps its board, type and priority' : `It lands in the Inbound zone of ${f.floor} and waits there`}
                    className="flex w-full items-center gap-2 py-1.5 pl-3 pr-2 text-left text-xs text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-overlay)] hover:text-[var(--theme-text-primary)]">
                    <FIcon name={t.deskId ? 'desk' : 'inbound'} size={13} className="flex-none text-[var(--theme-text-muted)]" />
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    {t.isDefault && <span className="flex-none rounded-full border border-[var(--theme-border-input)] px-1.5 text-[9.5px] text-[var(--theme-text-muted)]">default</span>}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
