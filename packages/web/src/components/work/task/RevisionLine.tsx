/**
 * A new version of a deliverable in the conversation stream (#992 §5.5, U15): a compact
 * `↳ v4 · Colonnes de dates · by NaS` line, never another deliverable card. The author is purple for an agent and
 * in the accent colour for a person. Clicking opens the deliverable on its current version with the comparator
 * already on v(n-1) / vn (S9).
 */
import type { TicketDeliverable } from '@fleex/shared';
import { useUIStore } from '../../../stores/uiStore';
import { tintText } from '../../../lib/tints';
import { cn } from '../../../lib/cn';
import * as api from '../../../services/api';
import type { Revision } from '../selectors';

export function RevisionLine({ revision: r, deliverables }: { revision: Revision; deliverables: readonly TicketDeliverable[] }) {
  const open = async () => {
    const known = deliverables.find((d) => d.id === r.deliverableId);
    let d: TicketDeliverable;
    try {
      d = known ?? (await api.fetchDeliverable(r.deliverableId));
    } catch {
      return; // the api already said why
    }
    const left = Math.max(1, r.version - 1);
    useUIStore.getState().openDeliverableOverlay(d, { compare: [left, r.version] });
  };

  return (
    <button
      type="button"
      data-revision={r.version}
      onClick={() => void open()}
      title="Compare with the previous version"
      className="-mt-2 flex w-full items-center gap-1.5 pl-3 text-left text-[11px] text-[var(--theme-text-faint)] hover:text-[var(--theme-text-secondary)]"
    >
      <span aria-hidden>↳</span>
      <span className="font-medium">v{r.version}</span>
      {r.name && (
        <>
          <span>·</span>
          <span className="truncate text-[var(--theme-text-secondary)]">{r.name}</span>
        </>
      )}
      <span>·</span>
      <span className="flex-shrink-0">
        by <span data-author-kind={r.authorKind} className={cn(r.authorKind === 'agent' ? tintText('purple') : 'text-[var(--theme-accent)]')}>{r.authorName}</span>
      </span>
    </button>
  );
}
