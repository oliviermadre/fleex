import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { TagInput } from '../components/ui/TagInput';
import { useFactoryStore } from './factoryStore';
import { FactoryPopup } from './FactoryPopup';
import { TicketToken } from './FactoryTicketMeta';
import { CommitInput, machineKind, PHASE } from './FactoryMachinePopup';
import { ItemVisits, useItemDeliverables, useItemVisits, useOpenDeliverable } from './ItemVisits';
import { ItemContent } from './FactoryItemContent';
import { ItemActions, useItemActions } from './ItemActions';
import { SOURCE_LABEL } from './items';
import { SOURCE_FIELDS, type SourceField } from './itemSources';
import { fullDate, since, span } from './format';
import { toast } from '../lib/toast';
import type { ItemFields } from './types';

const Head = ({ children }: { children: React.ReactNode }) => <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">{children}</div>;
const Read = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-0.5"><span className="text-xs font-medium text-[var(--theme-text-secondary)]">{label}</span><span className="break-words text-sm text-[var(--theme-text-primary)]">{children}</span></div>
);
/** A line of the mail's head: nothing when it has no value. */
const MailLine = ({ label, value }: { label: string; value: React.ReactNode }) => (value ? <div className="flex min-w-0 gap-2 text-xs"><span className="w-10 flex-none text-[var(--theme-text-muted)]">{label}</span><span className="min-w-0 break-words text-[var(--theme-text-primary)]">{value}</span></div> : null);
const text = (v: ItemFields[string] | undefined) => (Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v ?? '');

/** One of a source's fields, as an input that suits its kind: a text, a list (comma separated), a choice, yes or no. */
export function FieldInput({ f, value, onChange, id }: { f: SourceField; value: ItemFields[string] | undefined; onChange: (v: ItemFields[string] | undefined) => void; id: string }) {
  if (f.kind === 'bool') return (
    <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-xs text-[var(--theme-text-primary)]">
      <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--theme-accent)]" />{f.label}
    </label>
  );
  if (f.kind === 'choice') return <Select id={id} label={f.label} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)} options={[{ value: '', label: 'none' }, ...f.choices!.map((c) => ({ value: c, label: c }))]} />;
  const text = Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : '';
  return <CommitInput id={id} label={f.label} value={text} placeholder={f.hint} onCommit={(v) => onChange(f.kind === 'list' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v.trim() || undefined)} />;
}

/**
 * An item, opened (Enter, a double-click, Open), laid out as a ticket is: its thread in the middle, what is known of it
 * on the side.
 *
 * - The thread starts with what brought the item in: the mail (or the message) with who it is from, to, cc, when, and
 *   its content in two tabs for a mail (its text, its HTML as sent: `ItemContent`). Then what each station it went
 *   through said, the oldest first and dated, each deliverable a card under the visit that produced it.
 * - The thread ends with what can be decided on it from where it stands (`ItemActions`), as its peek has it.
 * - The side: where it stands, its date, its messages, its source, its tags (which arms read, as a ticket's), its
 *   deliverables, its source's own fields; what can be edited (title, from, link, source fields) folded under Edit;
 *   the item as the Factory holds it, raw, as JSON, in a popup of its own.
 */
export function FactoryItemPopup({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const store = useFactoryStore();
  const t = store.snapshot?.tickets.find((x) => x.ticketId === itemId) ?? null;
  const machine = t?.machineId ? store.layout?.machines.find((m) => m.id === t.machineId) ?? null : null;
  const runs = useItemVisits(itemId), delivered = useItemDeliverables(runs), openDeliverable = useOpenDeliverable();
  const [rawOpen, setRawOpen] = useState(false);
  const decide = useItemActions(itemId);
  if (!t?.item || !t.info) return null;
  const item = t.item, info = t.info, source = SOURCE_LABEL[item.source], own = SOURCE_FIELDS[item.source], fields = item.fields ?? {};
  const now = store.snapshot?.serverTime ?? new Date().toISOString();
  const tags = info.tags.filter((x) => !x.startsWith('source:'));
  const where = machine ? machine.name || machineKind(machine) : null;
  const mail = item.source === 'gmail';
  const edit = (patch: Parameters<typeof store.editItem>[1]) => void store.editItem(itemId, patch);
  const setField = (k: string, v: ItemFields[string] | undefined) => { const next = { ...fields }; if (v === undefined || (Array.isArray(v) && !v.length)) delete next[k]; else next[k] = v; edit({ fields: next }); };
  const raw: Record<string, unknown> = { id: item ? itemId : '', source: item.source, title: info.title, author: item.author, url: item.url, tags, messages: item.messages, lastActivityAt: item.lastActivityAt, excerpt: item.excerpt, fields, where, phase: t.phase };
  const json = JSON.stringify(raw, null, 2);
  const shown = own.filter((f) => text(fields[f.key]) !== '' && !(mail && (f.key === 'to' || f.key === 'cc')));

  const bar = (
    <>
      <TicketToken info={info} size={22} />
      <span className="min-w-0 flex-1 truncate text-sm"><b className="text-[var(--theme-text-primary)]">{info.title}</b><span className="ml-2 text-xs text-[var(--theme-text-muted)]">{source} item</span></span>
      {item.url && <Button size="sm" variant="secondary" onClick={() => window.open(item.url!, '_blank', 'noopener')}>Open in {source}</Button>}
      <Button size="sm" variant="ghost" onClick={() => { void store.archiveItem(itemId); onClose(); }} title="Junk, or done with: it leaves the floor. A new entry from its source brings it back">Archive</Button>
    </>
  );
  return (
    <FactoryPopup label="Item" onClose={onClose} bar={bar} size="large" maxWidth="max-w-5xl">
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--theme-border)] overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:divide-x lg:divide-y-0 lg:overflow-hidden">
        <div className="flex min-w-0 flex-col gap-3 p-4 lg:overflow-y-auto" role="feed" aria-label="Thread">
          {/* what brought it in, always first */}
          <article aria-label={mail ? 'The mail' : 'The message'} className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--theme-border)] p-3">
            <h2 className="break-words text-base font-semibold text-[var(--theme-text-primary)]">{info.title}</h2>
            <div className="flex flex-col gap-0.5">
              <MailLine label="From" value={item.author} />
              {mail && <MailLine label="To" value={text(fields.to)} />}
              {mail && <MailLine label="Cc" value={text(fields.cc)} />}
              <MailLine label="Date" value={<time dateTime={item.lastActivityAt}>{fullDate(item.lastActivityAt)}</time>} />
            </div>
            {item.messages > 1 && (
              <p className="text-[11px] text-[var(--theme-text-muted)]">
                Latest of {item.messages} messages{item.url && <> · <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[var(--theme-accent)] hover:underline">Open in {source} for the whole thread</a></>}
              </p>
            )}
            <ItemContent itemId={itemId} excerpt={item.excerpt} version={item.lastActivityAt} onEdit={(excerpt) => edit({ excerpt })} />
          </article>
          <ItemVisits runs={runs} links={false} delivered={delivered} empty="No station has worked on it yet." />
          {t.note && <p className="text-[11px] text-[var(--theme-warning)]">{t.note}</p>}
          {/* what is decided on it, at the end of the thread, as the answer to its last step */}
          {decide.any && (
            <section aria-label="Decide" className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--theme-accent)] p-3">
              <span className="text-xs text-[var(--theme-text-secondary)]">
                {decide.gate ? <><b className="text-[var(--theme-text-primary)]">{where}</b> waits for your decision</>
                  : decide.aside ? <><b className="text-[var(--theme-text-primary)]">{where}</b> set it aside</>
                  : <>It waits here while the conversation moves</>}
              </span>
              <div className="flex flex-wrap items-center gap-1.5"><ItemActions itemId={itemId} /></div>
            </section>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-3 p-4 lg:overflow-y-auto" aria-label="About the item">
          <Read label="Status">{where ?? 'On the floor'} · {t.phase === 'zone' && t.released ? 'released, waiting for an arm' : PHASE[t.phase]}{t.since && <span className="text-[var(--theme-text-muted)]">, for {span(since(t.since, now))}</span>}</Read>
          <Read label={mail ? 'Mail date' : 'Date'}>{fullDate(item.lastActivityAt)} <span className="text-[var(--theme-text-muted)]">({span(since(item.lastActivityAt, now))} ago)</span></Read>
          <div className="grid grid-cols-2 gap-2">
            <Read label="Messages">{item.messages}</Read>
            <Read label="Source">{source}</Read>
          </div>
          <TagInput label="Tags" tags={tags} onChange={(next) => edit({ tags: next })} placeholder="a tag, or key:value" helperText={`Arms read them, as a ticket's; source:${item.source} is always there.`} />
          {delivered.length > 0 && (
            <div className="flex flex-col gap-1">
              <Head>Delivered · {delivered.length}</Head>
              {delivered.map((d) => (
                <button key={d.run.id} type="button" onClick={() => openDeliverable(d)} title={`By ${d.run.machineName}`}
                  className="truncate text-left text-xs text-[var(--theme-accent)] hover:underline">{d.deliverable?.title ?? 'A deliverable'}</button>
              ))}
            </div>
          )}
          {shown.map((f) => <Read key={f.key} label={f.label}>{text(fields[f.key])}</Read>)}

          <details className="group rounded-md border border-[var(--theme-border)]">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold text-[var(--theme-text-secondary)]">Edit</summary>
            <div className="flex flex-col gap-2 border-t border-[var(--theme-border)] p-3">
              <CommitInput id="i-title" label="Title" value={info.title} onCommit={(v) => { if (v.trim()) edit({ title: v }); }} />
              <CommitInput id="i-author" label="From" value={item.author} onCommit={(v) => edit({ author: v })} />
              <CommitInput id="i-url" label="Link" value={item.url ?? ''} placeholder="https://…" onCommit={(v) => edit({ url: v.trim() || null })} />
              {own.length > 0 && <Head>{source} only</Head>}
              {own.map((f) => <FieldInput key={f.key} id={`i-f-${f.key}`} f={f} value={fields[f.key]} onChange={(v) => setField(f.key, v)} />)}
            </div>
          </details>
          <Button size="sm" variant="secondary" className="self-start" onClick={() => setRawOpen(true)} title="The item, raw, as JSON, in a popup of its own">As the Factory holds it</Button>
        </aside>
      </div>
      {rawOpen && (
        <FactoryPopup label="Item as the Factory holds it" onClose={() => setRawOpen(false)} size="full" maxWidth="max-w-4xl"
          bar={<span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--theme-text-primary)]">{info.title} <span className="font-normal text-[var(--theme-text-muted)]">· as the Factory holds it</span></span>}>
          <pre className="m-4 min-h-0 flex-1 overflow-auto rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-3 font-mono text-[12px] leading-[18px] text-[var(--theme-text-primary)]">{json}</pre>
        </FactoryPopup>
      )}
    </FactoryPopup>
  );
}

/**
 * Make an item by hand at an intake, as its source's connector would send it: what every item has, and its source's
 * own fields. It goes through the intakes of its source as any item does: their rules may drop it.
 */
export function FactoryNewItem({ intakeId, onClose }: { intakeId: string; onClose: () => void }) {
  const store = useFactoryStore();
  const m = store.layout?.machines.find((x) => x.id === intakeId);
  const [draft, setDraft] = useState<{ title: string; author: string; excerpt: string; url: string; tags: string[]; fields: ItemFields }>({ title: '', author: '', excerpt: '', url: '', tags: [], fields: {} });
  const [busy, setBusy] = useState(false);
  if (!m || m.kind !== 'intake') return null;
  const source = SOURCE_LABEL[m.source], own = SOURCE_FIELDS[m.source];
  const setField = (k: string, v: ItemFields[string] | undefined) => setDraft((d) => { const fields = { ...d.fields }; if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete fields[k]; else fields[k] = v; return { ...d, fields }; });
  const make = async () => {
    setBusy(true);
    const status = await store.ingest({ source: m.source, key: `manual-${Date.now().toString(36)}`, title: draft.title, author: draft.author, excerpt: draft.excerpt, url: draft.url.trim() || null, tags: draft.tags, fields: draft.fields });
    setBusy(false);
    if (!status) return;                                  // refused: the API helper said why
    if (status === 'dropped') toast.info(`Dropped: no ${source} intake lets it in`); else toast.success('Item made: it waits in its intake until it has been quiet long enough');
    onClose();
  };
  return (
    <FactoryPopup label="New item" onClose={onClose} size="fit" maxWidth="max-w-2xl"
      bar={<span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--theme-text-primary)]">New item <span className="font-normal text-[var(--theme-text-muted)]">· {source}, as its connector would send it</span></span>}>
      <div className="flex flex-col gap-3 overflow-y-auto p-4">
        <Head>Every item</Head>
        <div className="grid grid-cols-2 gap-2">
          <Input id="n-title" label="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Can you look at the cart?" />
          <Input id="n-author" label="From" value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })} placeholder="Ana" />
        </div>
        <Input id="n-url" label="Link" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://…" />
        <Input id="n-text" label="Text" value={draft.excerpt} onChange={(e) => setDraft({ ...draft, excerpt: e.target.value })} placeholder="The first lines of it" />
        <TagInput label="Tags" tags={draft.tags} onChange={(tags) => setDraft({ ...draft, tags })} placeholder="a tag, or key:value" />
        {own.length > 0 && (
          <>
            <Head>{source} only</Head>
            <div className="grid grid-cols-2 gap-2">
              {own.map((f) => f.kind === 'text' || f.kind === 'list'
                ? <Input key={f.key} id={`n-f-${f.key}`} label={f.label} placeholder={f.hint} value={Array.isArray(draft.fields[f.key]) ? (draft.fields[f.key] as string[]).join(', ') : (draft.fields[f.key] as string | undefined) ?? ''}
                    onChange={(e) => setField(f.key, f.kind === 'list' ? e.target.value.split(',').map((x) => x.trim()).filter(Boolean) : e.target.value)} />
                : <FieldInput key={f.key} id={`n-f-${f.key}`} f={f} value={draft.fields[f.key]} onChange={(v) => setField(f.key, v === false ? undefined : v)} />)}
            </div>
          </>
        )}
        <div className="flex justify-end gap-2 border-t border-[var(--theme-border)] pt-3">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" disabled={!draft.title.trim() || busy} onClick={() => void make()}>Make the item</Button>
        </div>
      </div>
    </FactoryPopup>
  );
}
