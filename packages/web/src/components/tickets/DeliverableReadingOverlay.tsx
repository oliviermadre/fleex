import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { isSystemDeliverableType, stripHtmlCodeFence, type DeliverableVersion, type DeliverableVersionMeta, type TicketDeliverable, type TicketWsMessage } from '@fleex/shared';
import { cn } from '../../lib/cn';
import { toast } from '../../lib/toast';
import { useUIStore } from '../../stores/uiStore';
import { useDeliverableTypesStore } from '../../stores/deliverableTypesStore';
import * as api from '../../services/api';
import { appWs } from '../../services/websocket';
import { MarkdownRenderer } from '../scratchpad/MarkdownRenderer';
import { DeliverableTypeBadge } from '../ui/DeliverableTypeBadge';
import { ConfirmModal } from '../ui/ConfirmModal';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import { Tooltip } from '../ui/Tooltip';
import { maximizeLabel, maximizedStyle, onAButton, WindowButton } from '../ui/WindowButton';
import { DeliverableTypePicker } from './DeliverableTypePicker';
import { TicketPickerModal } from './TicketPickerModal';
import { DeliverableMeetingLinks } from './DeliverableMeetingLinks';
import { DeliverableEditor } from './versions/DeliverableEditor';
import { SaveVersionModal, type SaveChoice } from './versions/SaveVersionModal';
import { VersionConflictModal } from './versions/VersionConflictModal';
import { VersionComparator } from './versions/VersionComparator';
import { useDeliverableVersions } from './versions/useDeliverableVersions';
import { checkDraft, relativeTime, versionLabel, versionsDisabledReason, type VersionBase } from './versions/versionRules';

const noopToggle = () => {};

const BAR_BUTTON =
  'flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 text-[11px] font-medium text-[var(--theme-text-secondary)] transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-[var(--theme-text-primary)]';
const BAR_BUTTON_OFF = 'cursor-default opacity-40 hover:border-white/10 hover:bg-transparent hover:text-[var(--theme-text-secondary)]';

/** The draft being edited, and the version it started from. */
interface EditState {
  base: VersionBase;
  title: string;
  content: string;
}

/** What the save modal is about to save: a draft from the editor, or an older version being restored. */
interface SaveIntent {
  base: VersionBase;
  draft: { title: string; content: string };
  restoredFrom: number | null;
}

/** One save request, kept whole so that Retry and "Save on top" replay it unchanged. */
interface SaveRequest extends SaveIntent {
  deliverableId: string;
  baseVersion: number;
  choice: SaveChoice;
}

const baseOf = (d: TicketDeliverable): VersionBase => ({ version: d.version, title: d.title, content: d.content, status: d.status });

export function DeliverableReadingOverlay({ ticketId }: { ticketId?: string }) {
  const deliverable = useUIStore((s) => s.deliverableOverlay);
  const compareRequest = useUIStore((s) => s.deliverableOverlayCompare);
  const close = useUIStore((s) => s.closeDeliverableOverlay);
  const addFloatingDeliverable = useUIStore((s) => s.addFloatingDeliverable);
  const isHtml = useDeliverableTypesStore((s) => s.rendererFor)(deliverable?.type ?? '') === 'html';
  const [showCopyPicker, setShowCopyPicker] = useState(false);
  const [copied, setCopied] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const toggleMaximized = () => setMaximized((m) => !m);
  const resolvedTicketId = ticketId ?? deliverable?.ticketId ?? '';

  // ── #992: edit, save, compare ──
  const [edit, setEdit] = useState<EditState | null>(null);
  const [comparing, setComparing] = useState<readonly [number, number] | null>(null);
  const [saveIntent, setSaveIntent] = useState<SaveIntent | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<{ current: DeliverableVersionMeta; request: SaveRequest } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<'cancel' | 'close' | null>(null);
  const maximizedBeforeCompare = useRef(false);
  const versions = useDeliverableVersions(deliverable?.id, deliverable?.version);
  const list = versions.list;
  const currentMeta = list?.versions.find((v) => v.isCurrent) ?? list?.versions[0];
  const draftCheck = edit ? checkDraft(edit.base, edit.title, edit.content) : null;

  const leaveEdit = useCallback(
    (then: 'cancel' | 'close') => {
      if (draftCheck?.dirty) {
        setConfirmLeave(then);
        return;
      }
      setEdit(null);
      if (then === 'close') close();
    },
    [draftCheck?.dirty, close],
  );
  /** ✕ and a click outside: straight out, unless a draft would be lost. */
  const requestClose = useCallback(() => (edit ? leaveEdit('close') : close()), [edit, leaveEdit, close]);

  const backdropRef = useRef<HTMLDivElement>(null);
  const handleEsc = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // The overlay says it is on top (`data-overlay-top`), so that a dialog under it (the Factory's workbench) leaves
        // Escape to it; and it closes only when it is the last of those, not under a lightbox or the copy picker.
        const tops = document.querySelectorAll('[data-overlay-top]');
        if (tops.length && tops[tops.length - 1] !== backdropRef.current) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
        // In the editor, Escape is Cancel: back to reading (after a confirmation when there are changes).
        if (edit) leaveEdit('cancel');
        else close();
      }
    },
    [close, edit, leaveEdit],
  );

  // Maximized lasts while one deliverable is open: closing it, or opening another, starts centred again. So does
  // everything the overlay was doing with it.
  const deliverableId = deliverable?.id;
  useEffect(() => {
    setMaximized(false);
    setEdit(null);
    setComparing(null);
    setSaveIntent(null);
    setConflict(null);
    setConfirmLeave(null);
  }, [deliverableId]);

  const openComparator = useCallback((pair: readonly [number, number]) => {
    setMaximized((m) => {
      maximizedBeforeCompare.current = m;
      return true;
    });
    setComparing(pair);
  }, []);
  const closeComparator = () => {
    setComparing(null);
    setMaximized(maximizedBeforeCompare.current);
  };

  // A revision line of the timeline asks for the comparator on v(n-1) / vn (S9).
  useEffect(() => {
    if (compareRequest && deliverableId) openComparator(compareRequest);
  }, [compareRequest, deliverableId, openComparator]);

  // A version saved elsewhere (an agent, the CLI) shows up here — the editor keeps its own base, so saving the
  // draft then meets the conflict dialog instead of silently overwriting it.
  useEffect(() => {
    if (!deliverableId) return;
    return appWs.onChannel('tickets', (raw) => {
      const msg = raw as TicketWsMessage;
      if (msg.type !== 'deliverable:updated') return;
      const d = msg.data as TicketDeliverable;
      if (d?.id === deliverableId) useUIStore.getState().refreshDeliverableOverlay(d);
    });
  }, [deliverableId]);

  useEffect(() => {
    if (!deliverable) return;
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [deliverable, handleEsc]);

  /** Still showing this deliverable? A Retry from a toast may land after the overlay moved on. */
  const stillOn = (id: string) => useUIStore.getState().deliverableOverlay?.id === id;

  const runSave = async (req: SaveRequest): Promise<void> => {
    const target = req.baseVersion + 1;
    const mine = stillOn(req.deliverableId);
    if (mine) setSaving(true);
    let result: api.SaveDeliverableVersionResult;
    try {
      result = await api.saveDeliverableVersion(req.deliverableId, {
        title: req.draft.title,
        content: req.draft.content,
        status: req.choice.status,
        name: req.choice.name,
        baseVersion: req.baseVersion,
        restoredFrom: req.restoredFrom,
      });
    } catch (err) {
      // Network or 5xx: the modal goes, the draft stays in the editor, and Retry replays this very request.
      if (stillOn(req.deliverableId)) {
        setSaving(false);
        setSaveIntent(null);
        setConflict(null);
      }
      const why = err instanceof TypeError || !(err instanceof Error) ? 'Network error' : err.message.replace(/\.$/, '');
      toast.error(`Couldn't save v${target}`, {
        detail: `${why}. Your changes are still in the editor.`,
        action: { label: 'Retry', onClick: () => void runSave(req) },
      });
      return;
    }
    const here = stillOn(req.deliverableId);
    if (here) {
      setSaving(false);
      setSaveIntent(null);
    }
    switch (result.kind) {
      case 'created':
      case 'unchanged': {
        if (here) {
          setConflict(null);
          setEdit(null);
          // A restore saved from the comparator lands back on the document, at the size it had before.
          if (comparing) setMaximized(maximizedBeforeCompare.current);
          setComparing(null);
          useUIStore.getState().refreshDeliverableOverlay(result.deliverable);
        }
        if (result.kind === 'created') toast.success(`v${result.version.version} saved`);
        else toast.info(`No change: content is identical to v${result.deliverable.version}.`);
        return;
      }
      case 'conflict':
        if (here) setConflict({ current: result.current, request: req });
        return;
      case 'rejected':
        if (here) setConflict(null);
        toast.error(`Couldn't save v${target}`, { detail: result.message });
    }
  };

  const discardMyChanges = async () => {
    if (!deliverable || !conflict) return;
    const id = deliverable.id;
    const n = conflict.current.version;
    setConflict(null);
    setEdit(null);
    setComparing(null);
    try {
      const latest = await api.fetchDeliverable(id);
      if (stillOn(id)) useUIStore.getState().refreshDeliverableOverlay(latest);
    } catch {
      /* api.request already said so; the overlay stays on what it had */
    }
    toast.info(`Your changes were discarded. Showing v${n}.`);
  };

  if (!deliverable) return null;

  const isSystem = isSystemDeliverableType(deliverable.type);
  const versionsOff = list ? versionsDisabledReason(list) : 'Loading versions…';
  const editing = edit !== null;
  const inComparator = comparing !== null;

  const startEdit = () => {
    if (isSystem) return;
    setEdit({ base: baseOf(deliverable), title: deliverable.title, content: deliverable.content });
  };

  const openVersions = () => {
    if (versionsOff || !list) return;
    const current = list.current;
    const previous = list.versions.find((v) => v.version < current)?.version ?? current;
    openComparator([previous, current]);
  };

  const restore = (v: DeliverableVersion) =>
    setSaveIntent({ base: baseOf(deliverable), draft: { title: v.title, content: v.content }, restoredFrom: v.version });

  const handleDetach = () => {
    addFloatingDeliverable(deliverable);
    close();
  };

  const handleCopyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(deliverable.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('[Fleex] Copy to clipboard failed', err);
    }
  };

  const panelStyle = maximized ? maximizedStyle() : isHtml || editing || inComparator ? { height: '85vh' } : undefined;

  return createPortal(
    <div
      ref={backdropRef}
      data-overlay-top
      className="deliverable-overlay-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        className={cn('deliverable-overlay-panel', maximized && 'deliverable-overlay-panel--maximized')}
        data-placement={maximized ? 'maximized' : 'centered'}
        data-mode={editing ? 'edit' : inComparator ? 'compare' : 'read'}
        style={panelStyle}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Title bar */}
        <div
          data-deliverable-bar
          className="flex select-none items-center gap-3 border-b border-white/[0.06] px-5 py-3"
          style={{ background: 'var(--theme-bg-hover)', flexShrink: 0 }}
          onDoubleClick={(e) => {
            if (!onAButton(e) && !(e.target as HTMLElement).closest('input')) toggleMaximized();
          }}
        >
          <DeliverableTypePicker deliverable={deliverable} onChanged={(u) => useUIStore.getState().refreshDeliverableOverlay(u)}>
            <DeliverableTypeBadge type={deliverable.type} size="sm" />
          </DeliverableTypePicker>

          {edit ? (
            <>
              <input
                aria-label="Title"
                aria-invalid={!!draftCheck?.titleError}
                value={edit.title}
                onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                className={cn(
                  'min-w-0 flex-1 rounded-md border bg-[var(--theme-bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--theme-text-primary)] focus:outline-none',
                  draftCheck?.titleError ? 'border-[var(--theme-danger)]' : 'border-[var(--theme-border-input)] focus:border-[var(--theme-accent)]',
                )}
              />
              {draftCheck?.titleError && (
                <span role="alert" className="flex-shrink-0 text-[11px] text-[var(--theme-danger)]">{draftCheck.titleError}</span>
              )}
              <span className="flex-shrink-0 rounded-full bg-[var(--theme-accent-muted)] px-2 py-px text-[10px] font-medium text-[var(--theme-accent)]">
                Editing v{edit.base.version}
              </span>
              <Button variant="ghost" size="sm" onClick={() => leaveEdit('cancel')}>Cancel</Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!draftCheck?.canSave}
                onClick={() => setSaveIntent({ base: edit.base, draft: { title: edit.title.trim(), content: edit.content }, restoredFrom: null })}
              >
                Save
              </Button>
            </>
          ) : (
            <>
              <span className="truncate text-sm font-semibold text-[var(--theme-text-primary)]">
                {deliverable.title}
              </span>

              <span data-version-label className="flex-shrink-0 text-[10px] text-[var(--theme-text-faint)]">
                {versionLabel(deliverable.version, currentMeta?.version === deliverable.version ? currentMeta.name : null)}
              </span>
              {deliverable.status === 'draft' && (
                <span className="flex-shrink-0 rounded-full bg-[var(--theme-warning)]/15 px-1.5 py-px text-[10px] font-medium text-[var(--theme-warning)]">draft</span>
              )}

              <div className="flex-1" />

              {inComparator ? (
                <button type="button" onClick={closeComparator} className={BAR_BUTTON}>Back to document</button>
              ) : (
                <>
                  {isSystem ? (
                    <Tooltip label="Generated automatically — can't be edited">
                      <button type="button" aria-disabled="true" className={cn(BAR_BUTTON, BAR_BUTTON_OFF)}>Edit</button>
                    </Tooltip>
                  ) : (
                    <button type="button" onClick={startEdit} className={BAR_BUTTON}>Edit</button>
                  )}
                  {versionsOff ? (
                    <Tooltip label={versionsOff}>
                      <button type="button" aria-disabled="true" className={cn(BAR_BUTTON, BAR_BUTTON_OFF)}>
                        Versions{list ? ` (${list.versions.length})` : ''}
                      </button>
                    </Tooltip>
                  ) : (
                    <button type="button" onClick={openVersions} className={BAR_BUTTON}>Versions ({list!.versions.length})</button>
                  )}
                </>
              )}
              <span aria-hidden className="h-4 border-l border-white/[0.06]" />

              {/* Copy to clipboard button */}
              <button onClick={handleCopyToClipboard} className={BAR_BUTTON}>
                {copied ? (
                  <>
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    Copied!
                  </>
                ) : (
                  <>
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
                    </svg>
                    Copy to clipboard
                  </>
                )}
              </button>

              {/* Copy to button */}
              <button onClick={() => setShowCopyPicker(true)} className={BAR_BUTTON}>
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
                </svg>
                Copy to…
              </button>

              {/* Detach button */}
              <button onClick={handleDetach} className={BAR_BUTTON}>
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
                Detach
              </button>
            </>
          )}

          <WindowButton kind={maximized ? 'restore' : 'maximize'} label={maximizeLabel(maximized)} onClick={toggleMaximized} />

          <WindowButton kind="close" label="Close (Esc)" onClick={requestClose} />
        </div>

        {!editing && !inComparator && <DeliverableMeetingLinks deliverableId={deliverable.id} onNavigate={close} />}

        {/* Content */}
        {edit ? (
          <DeliverableEditor isHtml={isHtml} title={edit.title} value={edit.content} onChange={(content) => setEdit({ ...edit, content })} />
        ) : comparing ? (
          list ? (
            <VersionComparator
              key={`${comparing[0]}-${comparing[1]}`}
              list={list}
              isHtml={isHtml}
              initial={comparing}
              load={versions.load}
              get={versions.get}
              onRestore={restore}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center gap-1.5 text-[11px] text-[var(--theme-text-muted)]"><Spinner size={10} /> Loading versions…</div>
          )
        ) : isHtml ? (
          <iframe
            srcDoc={stripHtmlCodeFence(deliverable.content).replace(/<\\\/script\s*>/gi, '</script>')}
            className="flex-1"
            style={{
              width: '100%',
              border: 'none',
              borderRadius: 0,
              background: '#fff',
              minHeight: 0,
            }}
            title={deliverable.title}
          />
        ) : (
          <div className="deliverable-overlay-content flex-1 overflow-y-auto px-6 py-5">
            <MarkdownRenderer content={deliverable.content} onToggleCheckbox={noopToggle} />
          </div>
        )}

        {/* Footer */}
        <div data-deliverable-footer className="flex items-center gap-2 border-t border-white/[0.06] px-5 py-2 text-[10px] text-[var(--theme-text-faint)]" style={{ background: 'var(--theme-bg-hover)', flexShrink: 0 }}>
          <span className="text-[var(--theme-accent)]">{deliverable.agentName}</span>
          <span>&middot;</span>
          <span>created {relativeTime(deliverable.createdAt)}</span>
          {currentMeta && (
            <>
              <span>&middot;</span>
              <span>v{currentMeta.version} by {currentMeta.authorName} &middot; {relativeTime(currentMeta.createdAt)}</span>
            </>
          )}
          {list && list.historyStartsAt > 1 && (
            <>
              <span>&middot;</span>
              <span>earlier versions not kept</span>
            </>
          )}
          <div className="flex-1" />
          <span className="opacity-50">Press ESC to close</span>
        </div>
      </div>
      {showCopyPicker && deliverable && (
        <TicketPickerModal
          open={showCopyPicker}
          onClose={() => setShowCopyPicker(false)}
          deliverable={deliverable}
          sourceTicketId={resolvedTicketId}
        />
      )}
      {saveIntent && (
        <SaveVersionModal
          deliverableId={deliverable.id}
          base={saveIntent.base}
          draft={saveIntent.draft}
          restoredFrom={saveIntent.restoredFrom}
          saving={saving}
          onCancel={() => setSaveIntent(null)}
          onSave={(choice) =>
            void runSave({ ...saveIntent, deliverableId: deliverable.id, baseVersion: saveIntent.base.version, choice })
          }
        />
      )}
      {conflict && (
        <VersionConflictModal
          current={conflict.current}
          baseVersion={conflict.request.base.version}
          draft={conflict.request.draft}
          loadVersion={versions.load}
          saving={saving}
          onClose={() => setConflict(null)}
          onDiscard={() => void discardMyChanges()}
          onSaveOnTop={() => void runSave({ ...conflict.request, baseVersion: conflict.current.version })}
        />
      )}
      <ConfirmModal
        open={confirmLeave !== null}
        title="Discard your changes?"
        message={`Your edits to v${edit?.base.version ?? deliverable.version} are not saved and will be lost.`}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        danger
        zIndexClass="z-[70]"
        onCancel={() => setConfirmLeave(null)}
        onConfirm={() => {
          const then = confirmLeave;
          setConfirmLeave(null);
          setEdit(null);
          if (then === 'close') close();
        }}
      />
    </div>,
    document.body,
  );
}
