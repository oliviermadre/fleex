/**
 * The DESK cell of the composer, in the Factory only: the desk the ticket is born at. A menu when there is a choice,
 * a plain label when there is not (one desk, or the phone that chose it before). The desks of other floors are listed
 * under their floor's name. When the chosen desk is gone, it asks for another one. `DeskLocked` is how a field the desk imposes reads: its value, a lock, no menu.
 */
import { Fragment, type ReactNode } from 'react';
import { usePopover, FloatingPortal } from '../../../hooks/usePopover';
import { cn } from '../../../lib/cn';
import { Tooltip } from '../../ui/Tooltip';
import type { NewTaskDesk } from './newTaskDraft';

export function DraftDeskPicker({ desk }: { desk: NewTaskDesk }) {
  const { open, setOpen, refs, floatingStyles, getReferenceProps, getFloatingProps } = usePopover();
  const current = desk.options.find((o) => o.id === desk.selectedId);
  const label = current ? (current.label ?? current.name) : 'Choose a desk';
  const menu = !current || (desk.pickable && desk.options.length > 1);

  if (!menu) return <span className="block px-1 py-0.5 text-[12px] font-medium text-[var(--theme-text-primary)]">{label}</span>;

  return (
    <>
      <button
        ref={refs.setReference}
        {...getReferenceProps()}
        type="button"
        aria-label={`Desk: ${label}`}
        title="Click to change desk"
        className={cn(
          'cursor-pointer rounded-md px-1 py-0.5 text-[12px] font-medium transition-colors hover:bg-[var(--theme-bg-hover)]',
          current ? 'text-[var(--theme-text-primary)]' : 'border border-[var(--theme-accent)] text-[var(--theme-text-muted)]',
        )}
      >
        {label}
      </button>

      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            role="menu"
            aria-label="Desks"
            className="z-50 max-h-72 min-w-[160px] overflow-y-auto rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] py-1 shadow-xl"
          >
            {desk.options.map((o, i) => (
              <Fragment key={o.id}>
                {o.group && o.group !== desk.options[i - 1]?.group && (
                  <div role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-faint)]">{o.group}</div>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={cn(
                    'flex w-full px-3 py-1.5 text-left text-[12px] text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-hover)]',
                    o.id === desk.selectedId ? 'bg-[var(--theme-bg-hover)]' : '',
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    desk.select(o.id);
                    setOpen(false);
                  }}
                >
                  {o.name}
                </button>
              </Fragment>
            ))}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}

/** A field the desk imposes: read only, with a lock that says so. */
export function DeskLocked({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Tooltip label="Set by the desk">
      <span aria-label={`${name} set by the desk`} className="flex items-center gap-1 px-1 py-0.5 text-[12px]">
        {children}
        <LockIcon />
      </span>
    </Tooltip>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--theme-text-faint)]">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
