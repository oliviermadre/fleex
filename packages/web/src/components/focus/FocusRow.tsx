import { forwardRef } from 'react';
import type { Board, FocusItem, Ticket } from '@fleex/shared';
import { cn } from '../../lib/cn';
import { tint, tintClasses } from '../../lib/tints';
import { FocusFavoriteStar, FocusStatusBadge, FocusTicketLead } from './FocusTicketLead';
import { SmartSessionButton } from '../dashboard/SmartSessionButton';
import { findSessionsForTicketId } from '../dashboard/dashboard-helpers';
import { useSessionStore } from '../../stores/sessionStore';
import { useCommentDraft } from '../../hooks/useCommentDraft';
import { executeSkill } from '../../services/api';
import { FloatingPortal, usePopover } from '../../hooks/usePopover';
import { SNOOZE_CHOICES } from './FocusDetailModal';
import { ChevronDownIcon, KindIcon, SnoozeIcon } from './FocusIcons';
import { KIND_META, STALE_MS, focusSummary, formatWait, waitedMs, type FocusAction } from './focusModel';

/**
 * Grid shared by every row: kind · status · ticket · actions · session · snooze · wait
 * (status in its own column so the titles line up; the buttons sit together,
 * the wait closes the row).
 */
export const FOCUS_ROW_GRID =
  'grid-cols-[96px_80px_minmax(0,1fr)_108px_112px_76px] xl:grid-cols-[96px_80px_minmax(0,1fr)_auto_108px_112px_76px]';

interface Props {
  item: FocusItem;
  ticket: Ticket;
  board: Board | undefined;
  actions: FocusAction[];
  now: number;
  selected: boolean;
  onOpen: () => void;
  onAction: (action: FocusAction) => void;
  onAnswer: (text: string) => void;
  onOpenLogs: (executionId: string) => void;
  onSnooze: (until: number) => void;
}

/**
 * One item of the Focus list — everything needed to act without opening the
 * ticket: the kind, one line of context, the direct CTAs (or a reply field),
 * how long it has waited, and the SmartSessionButton for anything else.
 * A click anywhere else opens the detail popup.
 */
export const FocusRow = forwardRef<HTMLDivElement, Props>(function FocusRow(
  { item, ticket, board, actions, now, selected, onOpen, onAction, onAnswer, onOpenLogs, onSnooze },
  ref,
) {
  const meta = KIND_META[item.kind];
  const hue = tintClasses(meta.hue);
  const wait = waitedMs(item, now);
  const stale = wait !== null && wait > STALE_MS;
  const sessionGroups = useSessionStore((s) => s.sessionGroups);
  const sessions = findSessionsForTicketId(ticket.id, sessionGroups);
  // The ticket's comment draft, as in the detail popup (#1006): what is typed survives leaving the row.
  const { draft: answer, setDraft: setAnswer, clearDraft } = useCommentDraft(ticket.id);
  // A CLI session's question is answered in its terminal, not with a comment.
  const reply = item.kind === 'question' && item.question?.source !== 'session';
  // Declared choices are answered in the detail, where each question gets its options.
  const choiceCount = reply ? item.question?.questions?.length ?? 0 : 0;

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const send = () => {
    const text = answer.trim();
    if (!text) return;
    onAnswer(text);
    clearDraft();
  };

  const who =
    item.kind === 'question' ? item.question?.askedBy
      : item.kind === 'gate' ? item.gate?.stepName
        : null;

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={-1}
      data-focus-key={item.key}
      aria-label={`${meta.label} · #${ticket.displayId} ${ticket.title}`}
      onClick={onOpen}
      className={cn(
        'group relative grid cursor-pointer items-center gap-x-3.5 gap-y-2 overflow-hidden rounded-lg border bg-[var(--theme-bg-surface)] py-2.5 pl-4 pr-3 transition-colors',
        FOCUS_ROW_GRID,
        selected
          ? 'border-[var(--theme-accent)] ring-1 ring-[var(--theme-accent)]'
          : 'border-[var(--theme-border)] hover:border-[var(--theme-border-input)]',
      )}
    >
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px]', hue.solid)} />

      <span className={cn('col-start-1 row-start-1 inline-flex h-[22px] items-center gap-1.5 justify-self-start rounded-full px-2 text-[11px] font-semibold', tint(meta.hue))}>
        <KindIcon kind={item.kind} />
        {meta.label}
      </span>

      <FocusStatusBadge ticket={ticket} className="col-start-2 row-start-1" />

      <div className="col-start-3 row-start-1 grid min-w-0 gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <FocusTicketLead ticket={ticket} />
          <span className="whitespace-nowrap font-mono text-[11.5px] text-[var(--theme-text-muted)]">#{ticket.displayId}</span>
          <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--theme-text-primary)]">{ticket.title}</span>
          <FocusFavoriteStar ticket={ticket} />
          {board && (
            <span className="shrink-0 rounded bg-[var(--theme-bg-overlay)] px-1.5 py-px text-[10.5px] text-[var(--theme-text-muted)]">
              {board.emoji} {board.name}
            </span>
          )}
        </div>
        <div className="truncate text-[12.5px] text-[var(--theme-text-secondary)]">
          {who && <span className={cn('mr-1.5', tintClasses('purple').text)}>{item.kind === 'question' ? `@${who}` : who}</span>}
          <span className={item.kind === 'error' ? tintClasses('red').text : undefined}>{focusSummary(item)}</span>
        </div>
      </div>

      {/* Direct actions — second line below xl. */}
      <div
        className="col-[3/-1] row-start-2 flex flex-wrap items-center gap-1.5 xl:col-[4/5] xl:row-start-1 xl:flex-nowrap xl:justify-end"
        onClick={stop}
      >
        {choiceCount > 0 ? (
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md bg-[var(--theme-accent)] px-2.5 text-xs font-semibold text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)]"
          >
            {choiceCount > 1 ? `Répondre aux ${choiceCount} questions` : 'Répondre à la question'}
            <span aria-hidden>→</span>
          </button>
        ) : reply ? (
          <div className="flex w-full items-center gap-1 xl:w-[300px]">
            <input
              value={answer}
              data-focus-reply
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={`Répondre${item.question?.askedBy ? ` à @${item.question.askedBy}` : ''}…`}
              aria-label="Réponse"
              className="h-7 min-w-0 flex-1 rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-2 text-xs text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-faint)] focus:border-[var(--theme-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={send}
              disabled={!answer.trim()}
              title="Envoyer (⏎)"
              className="h-7 rounded-md bg-[var(--theme-accent)] px-2.5 text-xs font-semibold text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-40"
            >
              ↵
            </button>
          </div>
        ) : (
          <>
            {actions.slice(0, 2).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onAction(a)}
                title={a.hint ? `${a.label} ${a.hint}` : a.label}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium',
                  a.primary
                    ? 'bg-[var(--theme-accent)] font-semibold text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)]'
                    : 'border border-[var(--theme-border-input)] text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-overlay)]',
                )}
              >
                {a.label}
              </button>
            ))}
            {actions.length > 2 && (
              <button
                type="button"
                onClick={onOpen}
                title="Autres choix"
                className="h-7 rounded-md border border-[var(--theme-border-input)] px-2 text-xs text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-overlay)]"
              >
                +{actions.length - 2}
              </button>
            )}
            {item.kind === 'error' && item.error?.executionId && (
              <button
                type="button"
                onClick={() => onOpenLogs(item.error!.executionId!)}
                className="h-7 rounded-md border border-[var(--theme-border-input)] px-2.5 text-xs text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-overlay)]"
              >
                Logs
              </button>
            )}
          </>
        )}
      </div>

      <div
        className={cn(
          'col-start-6 row-start-1 text-right font-mono xl:col-start-7 text-[11.5px] tabular-nums whitespace-nowrap',
          stale ? tintClasses('orange').text : 'text-[var(--theme-text-muted)]',
        )}
        title={item.since ? `En attente depuis le ${new Date(item.since).toLocaleString()}` : undefined}
      >
        {formatWait(wait)}
        {stale && <span className="block font-sans text-[10px] text-[var(--theme-text-faint)]">&gt; 4 h</span>}
      </div>

      <div className="col-start-4 row-start-1 flex justify-end xl:col-start-5" onClick={stop} data-focus-ssb>
        <SmartSessionButton
          sessions={sessions}
          ticketId={ticket.id}
          onExecuteSkill={(skillId) => executeSkill(skillId, ticket.id)}
        />
      </div>

      <div className="col-start-5 row-start-1 flex justify-end xl:col-start-6" onClick={stop}>
        <SnoozeMenu onSnooze={onSnooze} />
      </div>
    </div>
  );
});

/** "Plus tard ▾": the snooze choices, in a portal so the row's overflow never clips them. */
function SnoozeMenu({ onSnooze }: { onSnooze: (until: number) => void }) {
  const { open, setOpen, refs, floatingStyles, getReferenceProps, getFloatingProps } = usePopover({ placement: 'bottom-end' });
  return (
    <>
      <button
        ref={refs.setReference}
        type="button"
        {...getReferenceProps()}
        className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--theme-border-input)] px-2.5 text-xs text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-overlay)]"
      >
        <SnoozeIcon />
        Plus tard
        <ChevronDownIcon />
      </button>
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            className="z-[9999] grid min-w-[190px] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] p-1 shadow-xl"
          >
            {SNOOZE_CHOICES.map((c) => (
              <button
                key={c.label}
                type="button"
                role="menuitem"
                onClick={() => { setOpen(false); onSnooze(c.until()); }}
                className="rounded px-2 py-1.5 text-left text-xs text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-hover)]"
              >
                {c.label}
              </button>
            ))}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
