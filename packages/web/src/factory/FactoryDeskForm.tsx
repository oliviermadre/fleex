import { useCallback, useEffect, useMemo, useState } from 'react';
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

/** The Inbound option of the DESK cell: offered when the floor shown has no desk (a desk id is never empty). */
export const INBOUND = '';

/** A desk the ticket can be born at, the floor it stands on, and whether that is the floor shown (its name is then not repeated). */
export interface DeskChoice { desk: DeskSpec; floorId: string | null; floorName: string; here: boolean }

const desksOf = (machines: readonly { kind: string }[] | undefined) => (machines ?? []).filter((m): m is DeskSpec => (m as DeskSpec).kind === 'desk');

/**
 * Every desk a ticket can be born at: the floor shown's first (read live from it), then the other floors' as last read,
 * from the ground up, each in its layout's order. Webhooks are not desks. A floor without a desk lists nothing.
 */
export function useFloorDesks(initial: DeskSpec | null, allFloors: boolean): { here: DeskChoice[]; elsewhere: DeskChoice[] } {
  const machines = useFactoryStore((s) => (s.layout ?? s.snapshot?.floor.layout)?.machines);
  const shownId = useFactoryStore((s) => s.floorId ?? s.snapshot?.floor.id ?? null);
  const shownName = useFactoryStore((s) => s.snapshot?.floor.name);
  const floors = useFactoryStore((s) => s.floors);
  const floorStates = useFactoryStore((s) => s.floorStates);
  return useMemo(() => {
    /* the floor not loaded yet: the desk the form opened on is the only one known */
    const own = machines ? desksOf(machines) : initial ? [initial] : [];
    const nameOf = (id: string | null, fallback?: string) => floors.find((f) => f.id === id)?.name || fallback || 'Floor';
    const here = own.map((desk) => ({ desk, floorId: shownId, floorName: nameOf(shownId, shownName), here: true }));
    if (!allFloors) return { here, elsewhere: [] };
    const position = (id: string) => floors.find((f) => f.id === id)?.position ?? Number.MAX_SAFE_INTEGER;
    const elsewhere = Object.values(floorStates)
      .filter((st) => st.floor.id !== shownId)
      .sort((a, b) => position(a.floor.id) - position(b.floor.id))
      .flatMap((st) => desksOf(st.floor.layout?.machines).map((desk) => ({ desk, floorId: st.floor.id, floorName: nameOf(st.floor.id, st.floor.name), here: false })));
    return { here, elsewhere };
  }, [machines, initial, allFloors, shownId, shownName, floors, floorStates]);
}

/** How a chosen desk reads: its name, and its floor's when it is not on the floor shown. */
const deskLabel = (c: DeskChoice) => `${c.desk.name || 'Desk'}${c.here ? '' : ` · ${c.floorName}`}`;

/**
 * The draft of a ticket born on the floor, and the desk it is born at. The desk is the one the form opened on, and can
 * be changed in the composer (`pickable`), among the desks of every floor: they are read live, so one that is gone
 * while the form is open is no longer chosen, and Start waits for another. When the floor shown has no desk, Inbound is
 * offered first, and chosen until another is. Choosing a desk writes what it imposes into the draft (a new board
 * empties the epics); what it leaves to the form keeps its value. With no desk on any floor, there is no choice and the
 * ticket lands in Inbound. The phone (`pickable` false) chose its desk in the + sheet, among the floor shown's only.
 */
export function useDeskDraft(initial: DeskSpec | null, onClose: () => void, pickable: boolean) {
  const boards = useTicketStore((s) => s.boards);
  const boardIds = useMemo(() => boards.map((b) => b.id), [boards]);
  const { here, elsewhere } = useFloorDesks(initial, pickable);
  const choices = useMemo(() => [...here, ...elsewhere], [here, elsewhere]);
  /* Inbound is a choice only when the floor shown has no desk and there is one elsewhere */
  const inboundOffered = here.length === 0 && elsewhere.length > 0;
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? (pickable ? INBOUND : null));
  const [draft, setDraft] = useState<WorkDraft>(() => deskDraft(initial, boardIds));
  const selected = choices.find((c) => c.desk.id === selectedId) ?? null;
  const inbound = selectedId === INBOUND && inboundOffered;

  /* the other floors' desks as they are now: the store reads them again, not more often than every few seconds */
  useEffect(() => { if (pickable) void useFactoryStore.getState().loadFloors(); }, [pickable]);

  const select = (id: string) => {
    if (id === INBOUND && inboundOffered) { setSelectedId(INBOUND); return; }
    const next = choices.find((c) => c.desk.id === id);
    if (!next) return;
    setSelectedId(id);
    const locks = deskLocks(next.desk, boardIds);
    setDraft((d) => {
      const board = d.boardId && boardIds.includes(d.boardId) ? d.boardId : (boardIds[0] ?? null);
      return { ...d, ...locks, ...(locks.boardId && locks.boardId !== board ? { epicIds: [] } : {}) };
    });
  };

  const grouped = elsewhere.length > 0;
  const desk: NewTaskDesk | undefined = choices.length === 0 ? undefined : {
    options: [
      ...(inboundOffered ? [{ id: INBOUND, name: 'Inbound' }] : []),
      ...choices.map((c) => ({
        id: c.desk.id,
        name: c.desk.name || 'Desk',
        ...(c.here ? {} : { label: deskLabel(c) }),
        ...(grouped ? { group: c.floorName } : {}),
      })),
    ],
    selectedId: selected?.desk.id ?? (inbound ? INBOUND : null),
    pickable,
    select,
    locked: deskLocks(selected?.desk ?? null, boardIds),
  };
  const draftState: NewTaskDraftState = {
    draft,
    update: (patch) => setDraft((d) => ({ ...d, ...patch })),
    /* starting over keeps the desk chosen, and what it imposes */
    reset: () => setDraft(deskDraft(selected?.desk ?? null, boardIds)),
    cancel: onClose,
    desk,
  };
  const where = selected ? deskLabel(selected) : desk && !inbound ? null : 'Inbound';
  const heading = selected ? `born at ${where}` : desk && !inbound ? 'choose a desk' : 'lands in Inbound';

  const created = useCallback(async (ticket: Ticket) => {
    const factory = useFactoryStore.getState();
    const title = `#${ticket.displayId} ${ticket.title}`;
    if (!selected) {
      await factory.transfer(ticket.id, {});
      toast.success(title, { detail: desk ? 'Landed in Inbound' : 'Landed in Inbound: no desk on the floor' });
    } else if (await factory.transfer(ticket.id, { machineId: selected.desk.id }, selected.floorId)) {
      toast.success(title, { detail: `Born at ${where}` });
    } else {
      /* the desk refused it, or is gone: the ticket exists, so it lands in the Inbound of the floor shown, not nowhere */
      await factory.transfer(ticket.id, {});
      toast.warning(title, { detail: 'Desk unavailable: landed in Inbound' });
    }
    onClose();
  }, [selected, where, desk, onClose]);

  return { draftState, heading, label: `New ticket ${selected ? `at ${where}` : desk && !inbound ? '(choose a desk)' : 'at Inbound'}`, created };
}

/**
 * The new-task flow of the Work view, over the floor, as it is (`NewTask`, with a draft of its own): a title, a link
 * that is recognised and imported, or a source to browse (GitHub issues and pull requests, Slack), then the composer.
 * The ticket it creates is born at the desk chosen in the composer (the one it was opened on, unless another is chosen):
 * it is handed over to the Factory right there, on that desk's floor, and an arm takes it out; the page stays on the
 * floor shown. What that desk imposes is locked in the form. Inbound chosen (the floor shown has no desk), or no desk on
 * any floor, it is handed over without a target, so it lands in Inbound. An import that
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
