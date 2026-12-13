import { useDraft } from '../hooks/useDraft';

/**
 * The reason typed at a Factory gate, kept as a draft (localStorage) per ticket and gate: it survives closing the card,
 * leaving the ticket, and is the same in the floor's card and in the Work view. Clear it with the `key` read when the
 * decision was sent (`clearReason(key)`), and only once it went through: by then the ticket has left the gate.
 */
export function useGateReasonDraft(ticketId: string, machineId: string | null | undefined) {
  const key = `factory_gate_reason_${ticketId}_${machineId ?? 'floor'}`;
  const { draft, setDraft, clearDraft } = useDraft(key);
  return { reason: draft, setReason: setDraft, clearReason: clearDraft, key } as const;
}
