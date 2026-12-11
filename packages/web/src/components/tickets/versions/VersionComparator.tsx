/**
 * Two versions side by side (#992 §5.4, U8). Each column picks its version and shows it Rendered (default) or as
 * Source with numbered lines. Only when both columns are Source and show different versions are the changed lines
 * tinted: removed on the left, added on the right, always from the left column to the right one (U14). Rendered
 * is never highlighted (D11). A column that does not show the current version offers Restore (RG-9).
 */
import { useEffect, useMemo, useState } from 'react';
import { stripHtmlCodeFence, type DeliverableVersion, type DeliverableVersionList } from '@fleex/shared';
import { MarkdownRenderer } from '../../scratchpad/MarkdownRenderer';
import { Tooltip } from '../../ui/Tooltip';
import { Spinner } from '../../ui/Spinner';
import { computeLineDiff } from '../../overlay-sync/lineDiff';
import { cn } from '../../../lib/cn';
import { tint, tintClasses } from '../../../lib/tints';
import { VersionPicker } from './VersionPicker';
import { highlightedLines } from './versionRules';

export type ColumnView = 'rendered' | 'source';

const noopToggle = () => {};
const RED = tintClasses('red');
const GREEN = tintClasses('green');

function ViewToggle({ view, onChange }: { view: ColumnView; onChange: (v: ColumnView) => void }) {
  const items: { v: ColumnView; label: string; icon: React.ReactNode }[] = [
    {
      v: 'rendered',
      label: 'Rendered',
      icon: <><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" /><circle cx="8" cy="8" r="2" /></>,
    },
    { v: 'source', label: 'Source', icon: <path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4" /> },
  ];
  return (
    <div role="group" aria-label="View" className="flex items-center gap-0.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] p-0.5">
      {items.map(({ v, label, icon }) => (
        <button
          key={v}
          type="button"
          aria-label={label}
          aria-pressed={view === v}
          title={label}
          onClick={() => onChange(v)}
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded transition-colors',
            view === v ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-fg)]' : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]',
          )}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">{icon}</svg>
        </button>
      ))}
    </div>
  );
}

/** Source with a numbered gutter; `marked` lines get the whole row tinted. */
export function SourceView({ content, marked, tone }: { content: string; marked?: Set<number>; tone: 'del' | 'add' }) {
  const lines = content.split('\n');
  const t = tone === 'del' ? RED : GREEN;
  return (
    <div data-source-view className="font-mono text-[11px] leading-[1.6]">
      {lines.map((line, i) => {
        const on = marked?.has(i) ?? false;
        return (
          <div key={i} data-line={i + 1} data-marked={on ? tone : undefined} className={cn('flex', on && cn(t.bg, t.text))}>
            <span aria-hidden className="w-10 flex-shrink-0 select-none border-r border-[var(--theme-border)] pr-2 text-right text-[var(--theme-text-faint)]">
              {i + 1}
            </span>
            <span className={cn('min-w-0 flex-1 whitespace-pre-wrap break-words pl-2', !on && 'text-[var(--theme-text-secondary)]')}>{line || ' '}</span>
          </div>
        );
      })}
    </div>
  );
}

interface Props {
  list: DeliverableVersionList;
  isHtml: boolean;
  /** [left, right] when the comparator opens. */
  initial: readonly [number, number];
  load: (n: number) => Promise<DeliverableVersion>;
  get: (n: number) => DeliverableVersion | undefined;
  onRestore: (version: DeliverableVersion) => void;
}

export function VersionComparator({ list, isHtml, initial, load, get, onRestore }: Props) {
  const [versions, setVersions] = useState<[number, number]>([initial[0], initial[1]]);
  const [views, setViews] = useState<[ColumnView, ColumnView]>(['rendered', 'rendered']);
  const [failed, setFailed] = useState<Set<number>>(new Set());
  const [left, right] = versions;

  useEffect(() => {
    for (const n of new Set([left, right])) {
      load(n).catch(() => setFailed((f) => new Set(f).add(n)));
    }
  }, [left, right, load]);

  const leftDoc = get(left);
  const rightDoc = get(right);
  const same = left === right;
  const diffOn = !same && views[0] === 'source' && views[1] === 'source' && !!leftDoc && !!rightDoc;
  const marks = useMemo(
    () => (diffOn ? highlightedLines(computeLineDiff(leftDoc!.content, rightDoc!.content)) : null),
    [diffOn, leftDoc, rightDoc],
  );
  const current = list.current;
  const currentDoc = get(current);

  const column = (side: 0 | 1) => {
    const n = versions[side];
    const doc = side === 0 ? leftDoc : rightDoc;
    const view = views[side];
    // RG-9: nothing to restore from the current version, nor from one identical to it.
    const identicalToCurrent = !!doc && !!currentDoc && doc.title === currentDoc.title && doc.content === currentDoc.content;
    const canRestore = n !== current && !identicalToCurrent && !!doc;
    return (
      <div data-column={side === 0 ? 'left' : 'right'} className={cn('flex min-h-0 min-w-0 flex-col', side === 1 && 'border-l border-[var(--theme-border)]')}>
        <div className="flex items-center gap-2 border-b border-[var(--theme-border)] px-3 py-2">
          <VersionPicker
            list={list}
            value={n}
            side={side === 0 ? 'left' : 'right'}
            onChange={(v) => setVersions((cur) => (side === 0 ? [v, cur[1]] : [cur[0], v]))}
          />
          <div className="flex-1" />
          <ViewToggle view={view} onChange={(v) => setViews((cur) => (side === 0 ? [v, cur[1]] : [cur[0], v]))} />
          {canRestore && (
            <Tooltip label={`Restoring v${n} creates v${current + 1}. Nothing is overwritten.`}>
              <button
                type="button"
                onClick={() => onRestore(doc)}
                className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] font-medium text-[var(--theme-text-secondary)] transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-[var(--theme-text-primary)]"
              >
                Restore
              </button>
            </Tooltip>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {!doc ? (
            failed.has(n) ? (
              <p className="p-4 text-[11px] text-[var(--theme-danger)]">Couldn't load v{n}.</p>
            ) : (
              <div className="flex items-center gap-1.5 p-4 text-[11px] text-[var(--theme-text-muted)]"><Spinner size={10} /> Loading v{n}…</div>
            )
          ) : view === 'source' ? (
            <div className="py-2">
              <SourceView content={doc.content} marked={marks ? (side === 0 ? marks.left : marks.right) : undefined} tone={side === 0 ? 'del' : 'add'} />
            </div>
          ) : isHtml ? (
            <iframe
              srcDoc={stripHtmlCodeFence(doc.content).replace(/<\\\/script\s*>/gi, '</script>')}
              title={`v${n}`}
              className="h-full w-full"
              style={{ border: 'none', background: '#fff', minHeight: 0 }}
            />
          ) : (
            <div className="deliverable-overlay-content px-6 py-5">
              <MarkdownRenderer content={doc.content} onToggleCheckbox={noopToggle} />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div data-version-comparator className="flex min-h-0 flex-1 flex-col">
      {same && (
        <div className={cn('mx-3 mt-2 rounded-md px-3 py-1.5 text-[11px]', tint('yellow'))}>
          Same version on both sides. Pick another version on one side to see what changed.
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-2">
        {column(0)}
        {column(1)}
      </div>
    </div>
  );
}
