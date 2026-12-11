/**
 * Someone saved a version while the user was editing (RG-6, U12). Nothing is lost: compare the draft with the new
 * current version, save the draft on top of it (a new version, same name and status), or drop the draft.
 */
import { useState } from 'react';
import type { DeliverableVersion, DeliverableVersionMeta } from '@fleex/shared';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { Spinner } from '../../ui/Spinner';
import { UnifiedDiff, type DiffSide } from '../../overlay-sync/UnifiedDiff';
import { relativeTime } from './versionRules';

interface Props {
  current: DeliverableVersionMeta;
  baseVersion: number;
  draft: DiffSide;
  loadVersion: (n: number) => Promise<DeliverableVersion>;
  saving: boolean;
  onSaveOnTop: () => void;
  onDiscard: () => void;
  onClose: () => void;
}

export function VersionConflictModal({ current, baseVersion, draft, loadVersion, saving, onSaveOnTop, onDiscard, onClose }: Props) {
  const [comparing, setComparing] = useState(false);
  const [theirs, setTheirs] = useState<DeliverableVersion | null>(null);
  const [loadError, setLoadError] = useState(false);
  const n = current.version;

  const toggleCompare = () => {
    const next = !comparing;
    setComparing(next);
    if (next && !theirs) {
      setLoadError(false);
      loadVersion(n).then(setTheirs, () => setLoadError(true));
    }
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" zIndexClass="z-[70]">
      <h2 className="text-sm font-semibold text-[var(--theme-text-primary)]">v{n} was saved while you were editing</h2>
      <p className="mt-1 text-xs text-[var(--theme-text-secondary)]">
        {current.authorName} saved v{n} {relativeTime(current.createdAt)}. Your changes start from v{baseVersion}.
      </p>

      {comparing && (
        <div className="mt-3">
          {theirs ? (
            <UnifiedDiff before={theirs} after={draft} className="max-h-[40vh]" />
          ) : loadError ? (
            <p className="text-[11px] text-[var(--theme-danger)]">Couldn't load v{n}.</p>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--theme-text-muted)]"><Spinner size={10} /> Loading v{n}…</div>
          )}
        </div>
      )}

      <div className="mt-5 flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={toggleCompare}>
          {comparing ? 'Hide comparison' : `Compare with v${n}`}
        </Button>
        <div className="flex-1" />
        <Button variant="danger" size="sm" disabled={saving} onClick={onDiscard}>Discard my changes</Button>
        <Button variant="primary" size="sm" disabled={saving} onClick={onSaveOnTop} className="gap-1.5">
          {saving && <Spinner size={11} />}
          Save on top (creates v{n + 1})
        </Button>
      </div>
    </Modal>
  );
}
