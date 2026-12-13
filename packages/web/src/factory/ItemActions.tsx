import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Composer } from '../components/work/task/Composer';
import { useFactoryStore } from './factoryStore';
import { ticketAnywhere } from './floors';
import { useGateReasonDraft } from './useGateReasonDraft';
import { SET_ASIDE } from './types';

/**
 * What can be decided on an item from where it stands, the same in its peek and in its popup: a gate's outcomes when a
 * station waits for your decision; Run again, or send it on as one of its outcomes, when a station set it aside; Release
 * when it waits in an intake. Nothing when there is nothing to decide.
 */
export function useItemActions(itemId: string) {
  const store = useFactoryStore();
  /* on the floor shown, or on another one (selected from Needs you): the station is that floor's */
  const { ticket: t = null, machine = null } = itemWhere(store, itemId) ?? {};
  const station = machine?.kind === 'station' ? machine : null;
  const aside = !!station && !!t && SET_ASIDE.includes(t.phase), gate = !!station && t?.phase === 'review';
  const release = !!t && t.phase === 'zone' && !t.released;
  return { t, station, aside, gate, release, any: gate || aside || release };
}

/** Where an item stands, on any floor: its ticket, and the machine it is in, among that floor's. */
export function itemWhere(store: Pick<ReturnType<typeof useFactoryStore.getState>, 'snapshot' | 'floorStates' | 'layout'>, itemId: string) {
  const found = ticketAnywhere(store.snapshot, store.floorStates ?? {}, itemId);
  if (!found) return null;
  const machines = found.here ? store.layout?.machines : found.state.floor.layout.machines;
  return { ticket: found.ticket, machine: found.ticket.machineId ? machines?.find((m) => m.id === found.ticket.machineId) ?? null : null };
}

/* the reason is never sent on its own: only a gate's outcome sends it, with the decision */
const noop = () => {};

/**
 * A gate's decision carries an optional reason, as a ticket's does: markdown, several lines, a pasted screenshot or a
 * file (uploaded, linked in the text). It goes in the item's thread as the gate's reply, and the next station that runs
 * on the item reads it in its brief ("What stations said about it before").
 */
export function ItemActions({ itemId }: { itemId: string }) {
  const store = useFactoryStore();
  const { t, station, aside, gate, release } = useItemActions(itemId);
  /* a draft per item and gate (#1006): emptied once a decision went through, kept when it failed */
  const { reason, setReason, clearReason, key: reasonKey } = useGateReasonDraft(itemId, t?.machineId);
  const [busy, setBusy] = useState(false);
  const decide = (o: string) => { const k = reasonKey; setBusy(true); void store.resolve(itemId, o, reason).then((ok) => { if (ok) clearReason(k); }).finally(() => setBusy(false)); };
  return (
    <>
      {gate && (
        <div className="min-w-0 basis-full">
          <Composer bare ticketId={itemId} value={reason} onChange={setReason} onSend={noop} submitOn="none" showExecBar={false} showSend={false} disabled={busy}
            placeholder="Reason (optional), kept in the thread and read by the next station: markdown, paste a screenshot or attach a file" />
        </div>
      )}
      {gate && station!.outcomes.map((o, i) => <Button key={o} size="sm" variant={i ? 'secondary' : 'primary'} disabled={busy} onClick={() => decide(o)}>{o}</Button>)}
      {aside && <Button size="sm" variant="primary" onClick={() => void store.putBack(itemId)} title="The station runs on it again, told what it said before">Run again</Button>}
      {aside && station!.outcomes.map((o) => <Button key={o} size="sm" onClick={() => void store.putBack(itemId, o)} title={`Send it on as "${o}"`}>{o}</Button>)}
      {release && <Button size="sm" onClick={() => void store.release(itemId)} title="Let an arm take it out now, without waiting for the conversation to be quiet">Release</Button>}
    </>
  );
}
