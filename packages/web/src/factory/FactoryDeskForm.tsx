import { useCallback, useMemo, useState } from 'react';
import { TICKET_PRIORITIES, TICKET_TYPES, type Ticket, type TicketPriority, type TicketType } from '@fleex/shared';
import { NewTask } from '../components/work/new/NewTask';
import { NewTaskDraftProvider, type NewTaskDesk, type NewTaskDraftState } from '../components/work/new/newTaskDraft';
import { EMPTY_DRAFT } from '../components/work/new/draftMigration';
import type { WorkDraft } from '../stores/workStore';
import { useTicketStore } from '../stores/ticketStore';
import { toast } from '../lib/toast';
import { FactoryPopup } from './FactoryPopup';
import { useFactoryStore } from './factoryStore';
import type { DeskSpec } from './types';

const TYPES: readonly string[] = TICKET_TYPES, PRIORITIES: readonly string[] = TICKET_PRIORITIES;

/**
 * What a desk imposes on the creation form: its board, type and priority, those that are one of Fleex's. A board that
 * is gone, a type or a priority that is not one imposes nothing: the field stays the form's own, editable.
 */
export function deskLocks(desk: DeskSpec | null, boardIds: readonly string[]): NewTaskDesk['locked'] {
  const d = desk?.defaults ?? {};
  return {
    ...(d.boardId && boardIds.includes(d.boardId) ? { boardId: d.boardId } : {}),
    ...(d.type && TYPES.includes(d.type) ? { type: d.type as TicketType } : {}),
    ...(d.priority && PRIORITIES.includes(d.priority) ? { priority: d.priority as TicketPriority } : {}),
  };
}

/** The draft a desk starts from: the first screen of the flow (a title, a link, or a source), with what the desk imposes. */
export function deskDraft(desk: DeskSpec | null, boardIds: readonly string[]): WorkDraft {
  return { ...EMPTY_DRAFT, stage: 'entry', boardId: null, ...deskLocks(desk, boardIds) };
}

/**
 * The draft of a ticket born on the floor, and the desk it is born at. The desk is the one the form opened on, and can
 * be changed in the composer (`pickable`): the desks are read live from the floor, so one that leaves it while the form
 * is open is no longer chosen, and Start waits for another. Choosing a desk writes what it imposes into the draft (a
 * new board empties the epics); what it leaves to the form keeps its value. With no desk on the floor, there is no
 * choice and the ticket lands in Inbound.
 */
export function useDeskDraft(initial: DeskSpec | null, onClose: () => void, pickable: boolean) {
  const boards = useTicketStore((s) => s.boards);
  const boardIds = useMemo(() => boards.map((b) => b.id), [boards]);
  const machines = useFactoryStore((s) => (s.layout ?? s.snapshot?.floor.layout)?.machines);
  /* the floor not loaded yet: the desk the form opened on is the only one known */
  const desks = useMemo(() => (machines ? machines.filter((m): m is DeskSpec => m.kind === 'desk') : initial ? [initial] : []), [machines, initial]);
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? null);
  const [draft, setDraft] = useState<WorkDraft>(() => deskDraft(initial, boardIds));
  const selected = desks.find((d) => d.id === selectedId) ?? null;

  const select = (id: string) => {
    const next = desks.find((d) => d.id === id);
    if (!next) return;
    setSelectedId(id);
    const locks = deskLocks(next, boardIds);
    setDraft((d) => {
      const board = d.boardId && boardIds.includes(d.boardId) ? d.boardId : (boardIds[0] ?? null);
      return { ...d, ...locks, ...(locks.boardId && locks.boardId !== board ? { epicIds: [] } : {}) };
    });
  };

  const desk: NewTaskDesk | undefined = desks.length === 0 ? undefined : {
    options: desks.map((d) => ({ id: d.id, name: d.name || 'Desk' })),
    selectedId: selected?.id ?? null,
    pickable,
    select,
    locked: deskLocks(selected, boardIds),
  };
  const draftState: NewTaskDraftState = {
    draft,
    update: (patch) => setDraft((d) => ({ ...d, ...patch })),
    /* starting over keeps the desk chosen, and what it imposes */
    reset: () => setDraft(deskDraft(selected, boardIds)),
    cancel: onClose,
    desk,
  };
  const where = selected ? selected.name || 'Desk' : desk ? null : 'Inbound';
  const heading = selected ? `born at ${where}` : desk ? 'choose a desk' : 'lands in Inbound';

  const created = useCallback(async (ticket: Ticket) => {
    await useFactoryStore.getState().transfer(ticket.id, selected ? { machineId: selected.id } : {});
    toast.success(`#${ticket.displayId} ${ticket.title}`, { detail: selected ? `Born at ${where}` : 'Landed in Inbound: no desk on the floor' });
    onClose();
  }, [selected, where, onClose]);

  return { draftState, heading, label: `New ticket ${selected ? `at ${where}` : desk ? '(choose a desk)' : 'at Inbound'}`, created };
}

/**
 * The new-task flow of the Work view, over the floor, as it is (`NewTask`, with a draft of its own): a title, a link
 * that is recognised and imported, or a source to browse (GitHub issues and pull requests, Slack), then the composer.
 * The ticket it creates is born at the desk chosen in the composer (the one it was opened on, unless another is chosen):
 * it is handed over to the Factory right there, and an arm takes it out. What that desk imposes is locked in the form. With no desk on the floor it is handed over without a target, so it lands in Inbound. An import that
 * already has a ticket opens that ticket (`onOpenTicket`) instead of creating a second one.
 */
export function FactoryDeskForm({ desk, onClose, onOpenTicket }: { desk: DeskSpec | null; onClose: () => void; onOpenTicket: (ticketId: string) => void }) {
  const { draftState, heading, label, created } = useDeskDraft(desk, onClose, true);

  return (
    <FactoryPopup label={label} onClose={onClose} size="fit" maxWidth="max-w-3xl"
      bar={<span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--theme-text-primary)]">New ticket <span className="font-normal text-[var(--theme-text-muted)]">· {heading}</span></span>}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <NewTaskDraftProvider value={draftState}>
          <NewTask onCreated={created} onOpenTicket={(id) => { onClose(); onOpenTicket(id); }} />
        </NewTaskDraftProvider>
      </div>
    </FactoryPopup>
  );
}
