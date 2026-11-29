import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { tintText } from '../../lib/tints';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Levels unfolded on first render: the top-level fields and their direct children. */
const OPEN_DEPTH = 2;

/**
 * The parsed value when `text` is a JSON object or array, otherwise undefined.
 * Bare scalars ("42", "true") stay plain text: a tree would add nothing.
 * Never throws: anything unparsable falls back to the raw text.
 */
export function parseJsonContainer(text: string): Json[] | { [key: string]: Json } | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
  try {
    const value = JSON.parse(trimmed) as Json;
    return value !== null && typeof value === 'object' ? value : undefined;
  } catch {
    return undefined;
  }
}

function Scalar({ value }: { value: Json }) {
  if (value === null) return <span className={tintText('gray')}>null</span>;
  if (typeof value === 'string') {
    // Real line breaks instead of "\n": a markdown field stays readable.
    return <span className={cn('whitespace-pre-wrap break-words', tintText('green'))}>"{value}"</span>;
  }
  if (typeof value === 'number') return <span className={tintText('orange')}>{value}</span>;
  return <span className={tintText('purple')}>{String(value)}</span>;
}

function Node({ name, value, depth, last }: { name?: string; value: Json; depth: number; last: boolean }) {
  const [open, setOpen] = useState(depth < OPEN_DEPTH);
  const comma = last ? '' : ',';
  const key = name != null && <span className={tintText('blue')}>"{name}"</span>;

  if (value === null || typeof value !== 'object') {
    return (
      <div className="pl-4">
        {key}
        {key && ': '}
        <Scalar value={value} />
        {comma}
      </div>
    );
  }

  const isArray = Array.isArray(value);
  const entries: [string | undefined, Json][] = isArray
    ? value.map((v) => [undefined, v])
    : Object.entries(value);
  const [openBrace, closeBrace] = isArray ? ['[', ']'] : ['{', '}'];
  const count = `${entries.length} ${isArray ? 'item' : 'key'}${entries.length === 1 ? '' : 's'}`;

  if (entries.length === 0) {
    return (
      <div className="pl-4">
        {key}
        {key && ': '}
        {openBrace}
        {closeBrace}
        {comma}
      </div>
    );
  }

  return (
    <div className="pl-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-4 inline-flex items-baseline gap-1 border-none bg-transparent p-0 text-left font-mono text-inherit cursor-pointer"
      >
        <span aria-hidden="true" className={cn('inline-block w-3 text-[9px] text-[var(--theme-text-faint)] transition-transform', open && 'rotate-90')}>▶</span>
        <span>
          {key}
          {key && ': '}
          {openBrace}
          {!open && (
            <>
              <span className="text-[var(--theme-text-faint)]"> … {count} </span>
              {closeBrace}
              {comma}
            </>
          )}
        </span>
      </button>
      {open && (
        <>
          {entries.map(([childName, child], i) => (
            <Node key={childName ?? i} name={childName} value={child} depth={depth + 1} last={i === entries.length - 1} />
          ))}
          <div>
            {closeBrace}
            {comma}
          </div>
        </>
      )}
    </div>
  );
}

const TREE = 'm-0 overflow-auto rounded bg-[var(--theme-bg-primary)] p-2 font-mono text-xs text-[var(--theme-text-secondary)]';

/**
 * Text that may be JSON (tool results, the agent's final result). A JSON
 * object or array gets a highlighted, foldable tree with a JSON / Raw switch;
 * anything else is handed to `renderRaw` untouched.
 */
export function JsonAwareText({
  text,
  label,
  renderRaw,
  capHeight = true,
}: {
  text: string;
  label?: ReactNode;
  renderRaw: (text: string) => ReactNode;
  /** Scroll past 16rem, like the other outputs. Off for the final result, which is shown whole. */
  capHeight?: boolean;
}) {
  const parsed = useMemo(() => parseJsonContainer(text), [text]);
  const [view, setView] = useState<'json' | 'raw'>('json');

  if (parsed === undefined) {
    return (
      <>
        {label}
        {renderRaw(text)}
      </>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{label}</div>
        <div role="group" aria-label="Result view" className="mb-1 flex shrink-0 overflow-hidden rounded border border-[var(--theme-border)] text-[10px]">
          {(['json', 'raw'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                'border-none px-1.5 py-0.5 font-semibold uppercase tracking-wider cursor-pointer',
                view === v
                  ? 'bg-[var(--theme-bg-hover)] text-[var(--theme-text-primary)]'
                  : 'bg-transparent text-[var(--theme-text-faint)] hover:text-[var(--theme-text-primary)]',
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      {view === 'raw' ? (
        renderRaw(text)
      ) : (
        <div className={cn(TREE, capHeight && 'max-h-64')}>
          <div className="-ml-4">
            <Node value={parsed} depth={0} last />
          </div>
        </div>
      )}
    </>
  );
}
