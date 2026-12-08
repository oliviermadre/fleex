import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { TicketPriority, TicketType } from '@fleex/shared';
import { useWorkStore, type WorkDraft } from '../../../stores/workStore';

/**
 * The desk a ticket created from the Factory is born at, as the composer shows it. Only the Factory's forms give one:
 * the Work view has no desk, so its composer has no DESK cell and nothing locked.
 */
export interface NewTaskDesk {
  /**
   * What the ticket can be born at, in order: Inbound first when the floor shown has no desk, then its desks, then the
   * other floors' (in the layout's order within a floor). `group`: the floor an option is listed under, given only when
   * desks of other floors are listed. `label`: how the cell reads once it is chosen, when not its `name` (`Desk · Floor`).
   */
  options: { id: string; name: string; label?: string; group?: string }[];
  /** The chosen desk; null when it left the floor while the form was open (Start waits for another one). */
  selectedId: string | null;
  /** Whether another desk can be chosen in the composer (the phone chooses it before, in the + sheet). */
  pickable: boolean;
  select: (id: string) => void;
  /** What the chosen desk imposes: shown with a lock, and created as is. */
  locked: { boardId?: string; type?: TicketType; priority?: TicketPriority };
}

/**
 * The draft the new-task screens work on, and where Cancel goes. In the Work view it is the Work store's own draft,
 * and Cancel goes back to the task. Mounted elsewhere (the Factory's desks), the flow is wrapped in
 * `NewTaskDraftProvider` with a draft of its own, so the Work view's draft is left alone.
 */
export interface NewTaskDraftState {
  draft: WorkDraft;
  update: (patch: Partial<WorkDraft>) => void;
  reset: (boardId?: string | null) => void;
  cancel: () => void;
  /** The desk the ticket is born at (Factory only). */
  desk?: NewTaskDesk;
}

const Ctx = createContext<NewTaskDraftState | null>(null);

export function NewTaskDraftProvider({ value, children }: { value: NewTaskDraftState; children: ReactNode }) {
  return createElement(Ctx.Provider, { value }, children);
}

export function useNewTaskDraft(): NewTaskDraftState {
  const own = useContext(Ctx);
  const draft = useWorkStore((s) => s.draft);
  const update = useWorkStore((s) => s.updateDraft);
  const reset = useWorkStore((s) => s.resetDraft);
  const setView = useWorkStore((s) => s.setView);
  return own ?? { draft, update, reset, cancel: () => setView('task') };
}
