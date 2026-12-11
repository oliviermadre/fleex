/**
 * "Save new version" (#992 §5.3): what changed since the base version, an optional name (suggested by Haiku as
 * the modal opens, never blocking Save), and "Mark as final". The request itself is the overlay's: it owns what
 * follows a save (toast, conflict, Retry), so the same code handles a Retry from the toast after this modal closed.
 */
import { useState } from 'react';
import { DELIVERABLE_VERSION_NAME_MAX, type DeliverableStatus } from '@fleex/shared';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { Spinner } from '../../ui/Spinner';
import { UnifiedDiff, unifiedDiffStats, type DiffSide } from '../../overlay-sync/UnifiedDiff';
import { tintText } from '../../../lib/tints';
import { cn } from '../../../lib/cn';
import * as api from '../../../services/api';
import { markAsFinalHelp, type VersionBase } from './versionRules';
import { useNameSuggestion, type SuggestionState } from './useNameSuggestion';

export interface SaveChoice {
  name: string | null;
  status: DeliverableStatus;
}

interface Props {
  deliverableId: string;
  base: VersionBase;
  draft: DiffSide;
  /** Restoring vK: the name comes as "Restored from vK" and Haiku is not asked (RG-9). */
  restoredFrom: number | null;
  saving: boolean;
  onCancel: () => void;
  onSave: (choice: SaveChoice) => void;
}

const HELP: Record<SuggestionState, string | null> = {
  idle: null,
  loading: null,
  suggested: 'Suggested by Haiku. Edit it, or leave it empty.',
  failed: 'Suggestion unavailable. You can save without a name.',
};

export function DiffStatsLabel({ before, after }: { before: DiffSide; after: DiffSide }) {
  const { added, removed } = unifiedDiffStats(before, after);
  return (
    <span className="font-mono text-[11px]">
      <span className={tintText('green')}>+{added}</span> <span className={tintText('red')}>−{removed}</span>
    </span>
  );
}

export function SaveVersionModal({ deliverableId, base, draft, restoredFrom, saving, onCancel, onSave }: Props) {
  const next = base.version + 1;
  const suggestion = useNameSuggestion({
    auto: restoredFrom === null,
    initialName: restoredFrom !== null ? `Restored from v${restoredFrom}` : '',
    request: (signal) =>
      api.suggestDeliverableVersionName(deliverableId, { baseVersion: base.version, title: draft.title, content: draft.content }, signal),
  });
  const [final, setFinal] = useState(base.status === 'final');
  const help = HELP[suggestion.state];

  const save = () => {
    if (saving) return;
    suggestion.stop();
    const name = suggestion.name.trim();
    onSave({ name: name || null, status: final ? 'final' : 'draft' });
  };

  return (
    <Modal open onClose={onCancel} maxWidth="max-w-2xl" zIndexClass="z-[70]">
      <h2 className="text-sm font-semibold text-[var(--theme-text-primary)]">Save new version</h2>
      <p className="mt-1 text-xs text-[var(--theme-text-secondary)]">
        A new version (v{next}) will be saved. v{base.version} stays in the history.
      </p>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-[var(--theme-text-secondary)]">
          Changes from v{base.version}
          <DiffStatsLabel before={base} after={draft} />
        </div>
        <UnifiedDiff before={base} after={draft} className="max-h-[40vh]" />
      </div>

      <div className="mt-4 flex flex-col gap-1">
        <label htmlFor="version-name" className="text-xs font-medium text-[var(--theme-text-secondary)]">Version name</label>
        <div className="relative">
          <input
            id="version-name"
            value={suggestion.name}
            maxLength={DELIVERABLE_VERSION_NAME_MAX}
            placeholder={suggestion.state === 'loading' ? 'Suggesting a name…' : 'Optional'}
            onChange={(e) => suggestion.setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
            }}
            className={cn(
              'w-full rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] py-1.5 pl-3 pr-8 text-sm text-[var(--theme-text-primary)]',
              'placeholder:text-[var(--theme-text-muted)] focus:border-[var(--theme-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--theme-accent)]',
            )}
          />
          <span className="absolute inset-y-0 right-1 flex items-center">
            {suggestion.state === 'loading' ? (
              <span role="status" aria-label="Suggesting a name" className="px-1.5 text-[var(--theme-text-muted)]"><Spinner size={12} /></span>
            ) : (
              <button
                type="button"
                aria-label="Suggest another name"
                title="Suggest another name"
                onClick={suggestion.regenerate}
                className="rounded px-1.5 py-0.5 text-sm text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-hover)] hover:text-[var(--theme-text-primary)]"
              >
                ↻
              </button>
            )}
          </span>
        </div>
        {help && <p className="text-[11px] text-[var(--theme-text-muted)]">{help}</p>}
      </div>

      <label className="mt-4 flex items-center gap-2 text-xs text-[var(--theme-text-primary)]">
        <input type="checkbox" checked={final} onChange={(e) => setFinal(e.target.checked)} style={{ accentColor: 'var(--theme-accent)' }} />
        Mark as final
      </label>
      <p className="ml-6 mt-0.5 text-[11px] text-[var(--theme-text-muted)]">{markAsFinalHelp(base.version, base.status)}</p>

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>Cancel</Button>
        <Button variant="primary" size="sm" disabled={saving} onClick={save} className="gap-1.5">
          {saving && <Spinner size={11} />}
          Save v{next}
        </Button>
      </div>
    </Modal>
  );
}
