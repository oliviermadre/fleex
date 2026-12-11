/**
 * Picks the version shown in one column of the comparator (#992 §5.4, U9). The button reads
 * `v2 · Correction intro · NaS · 10 Dec`; the list shows every kept version, newest first, with its status, who
 * wrote it and when — and, for a deliverable whose history predates versioning, a last line saying so.
 */
import type { DeliverableVersionAuthorKind, DeliverableVersionList, DeliverableVersionMeta } from '@fleex/shared';
import { usePopover, FloatingPortal } from '../../../hooks/usePopover';
import { cn } from '../../../lib/cn';
import { tint } from '../../../lib/tints';
import { shortDate } from './versionRules';

const AUTHOR_LABEL: Record<DeliverableVersionAuthorKind, string> = { human: 'Human', cli: 'CLI', agent: 'Agent' };

export function AuthorIcon({ kind, className }: { kind: DeliverableVersionAuthorKind; className?: string }) {
  return (
    <svg
      role="img"
      aria-label={AUTHOR_LABEL[kind]}
      data-author-kind={kind}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('h-3 w-3 flex-shrink-0', className)}
    >
      {kind === 'human' && (
        <>
          <circle cx="8" cy="5.5" r="2.5" />
          <path d="M3 14c.6-2.6 2.6-4 5-4s4.4 1.4 5 4" />
        </>
      )}
      {kind === 'cli' && (
        <>
          <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
          <path d="M4.5 6.5 6.5 8l-2 1.5M8.5 10h3" />
        </>
      )}
      {kind === 'agent' && (
        <>
          <rect x="3" y="5" width="10" height="8" rx="2" />
          <path d="M8 2.5V5M6 9h.01M10 9h.01" />
        </>
      )}
    </svg>
  );
}

export function StatusPill({ status }: { status: DeliverableVersionMeta['status'] }) {
  return (
    <span className={cn('rounded-full px-1.5 py-px text-[9px] font-medium', tint(status === 'final' ? 'green' : 'yellow'))}>{status}</span>
  );
}

/** `v2 · Correction intro · NaS · 10 Dec` */
export function pickerLabel(v: DeliverableVersionMeta): string {
  return [`v${v.version}`, v.name, v.authorName, shortDate(v.createdAt)].filter(Boolean).join(' · ');
}

interface Props {
  list: DeliverableVersionList;
  value: number;
  onChange: (version: number) => void;
  /** Which column, for the button's accessible name. */
  side: 'left' | 'right';
}

export function VersionPicker({ list, value, onChange, side }: Props) {
  const { open, setOpen, refs, floatingStyles, getReferenceProps, getFloatingProps } = usePopover({ role: 'listbox', maxHeight: 360 });
  const selected = list.versions.find((v) => v.version === value);

  return (
    <>
      <button
        ref={refs.setReference}
        {...getReferenceProps()}
        type="button"
        aria-label={`${side === 'left' ? 'Left' : 'Right'} version`}
        className="flex min-w-0 items-center gap-1.5 rounded-md border border-[var(--theme-border-input)] px-2 py-1 text-[11px] text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-hover)]"
      >
        <span className="truncate">{selected ? pickerLabel(selected) : `v${value}`}</span>
        <svg aria-hidden className="h-3 w-3 flex-shrink-0 text-[var(--theme-text-muted)]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            // On top while open: Escape closes this list, not the reading overlay under it.
            data-overlay-top
            className="z-[80] w-80 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] py-1 shadow-xl"
          >
            {list.versions.map((v) => (
              <button
                key={v.version}
                type="button"
                role="option"
                aria-selected={v.version === value}
                data-version={v.version}
                onClick={() => {
                  onChange(v.version);
                  setOpen(false);
                }}
                className={cn(
                  'flex w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-[var(--theme-bg-hover)]',
                  v.version === value && 'bg-[var(--theme-accent-muted)]',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--theme-text-primary)]">
                  <span className="font-semibold">v{v.version}</span>
                  {v.name ? <span className="truncate">{v.name}</span> : <span className="italic text-[var(--theme-text-muted)]">unnamed</span>}
                  <span className="flex-1" />
                  {v.isCurrent && (
                    <span className="rounded-full bg-[var(--theme-accent-muted)] px-1.5 py-px text-[9px] font-medium text-[var(--theme-accent)]">current</span>
                  )}
                </span>
                <span className="flex items-center gap-1.5 text-[10px] text-[var(--theme-text-faint)]">
                  <StatusPill status={v.status} />
                  <AuthorIcon kind={v.authorKind} />
                  <span className="truncate">{v.authorName}</span>
                  <span>·</span>
                  <span>{shortDate(v.createdAt)}</span>
                </span>
              </button>
            ))}
            {list.historyStartsAt > 1 && (
              <div className="px-3 py-1.5 text-[10px] italic text-[var(--theme-text-faint)]">earlier versions not kept</div>
            )}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
