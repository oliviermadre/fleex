import { cn } from '../../lib/cn';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  /** Options that carry a `group` are shown under it (an optgroup), in the order the groups first appear. */
  options: { value: string; label: string; group?: string }[];
}

type Opt = SelectProps['options'][number];
function grouped(options: Opt[]): (Opt | { group: string; items: Opt[] })[] {
  const out: (Opt | { group: string; items: Opt[] })[] = [], at = new Map<string, Opt[]>();
  for (const o of options) {
    if (!o.group) { out.push(o); continue; }
    const items = at.get(o.group);
    if (items) items.push(o); else { const list = [o]; at.set(o.group, list); out.push({ group: o.group, items: list }); }
  }
  return out;
}

export function Select({ label, options, className, id, ...props }: SelectProps) {
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-[var(--theme-text-secondary)]">
          {label}
        </label>
      )}
      <select
        id={id}
        className={cn(
          'rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-3 py-1.5 text-sm text-[var(--theme-text-primary)]',
          'focus:border-[var(--theme-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--theme-accent)]',
          'appearance-none',
          className
        )}
        {...props}
      >
        {grouped(options).map((opt) => ('items' in opt ? (
          <optgroup key={`g:${opt.group}`} label={opt.group}>
            {opt.items.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </optgroup>
        ) : (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        )))}
      </select>
    </div>
  );
}
