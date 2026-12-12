import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { useTicketStore } from '../stores/ticketStore';
import { toast } from '../lib/toast';
import { cn } from '../lib/cn';
import { armCaption } from './armRules';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { CloseButton, ConsoleTabs, EmptyState, FactoryConsolePopup, legible, Plate, SectionHead, Skeleton, type TabSpec } from './FactoryConsolePopup';
import { FIcon } from './icons';
import type { FactoryView } from './renderer';
import type { ArmSpec, MachineSpec, WebhookCall, WebhookCalls, WebhookSpec } from './types';
import type { TabId } from './stationConsole';
import { callText, curlExample, freeIdentifier, identifiersOf, isIdentifier, isLocalOrigin, PAYLOAD_FIELDS, slugify, WEBHOOK_COLOR, webhookUrl } from './webhook';

const TAB_IDS: TabId[] = ['setup', 'activity'];
const Hint = ({ children, tone }: { children: ReactNode; tone?: 'warning' | 'danger' }) => (
  <p className={cn('text-xs', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{children}</p>
);
const FieldLabel = ({ children }: { children: ReactNode }) => <span className="fx-display text-xs font-medium text-[var(--theme-text-secondary)]">{children}</span>;
/** A panel of the console, as a station's: a frame that groups what goes together. */
const Card = ({ children }: { children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-3 fx-card rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-base)]/40 p-3.5">{children}</div>
);
const Columns = ({ children, wide }: { children: ReactNode; wide?: 'left' }) => (
  <div className={cn('grid grid-cols-1 items-start gap-3', wide === 'left' ? '@min-[700px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : '@min-[700px]:grid-cols-2')}>{children}</div>
);
/** What the dock says of itself on the floor (NO KEY, PAUSED, LOCAL), beside the kind on the plate. */
const Pill = ({ tone, title, children }: { tone: string; title: string; children: ReactNode }) => (
  <span role="status" title={title} className="fx-display inline-flex flex-none items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider"
    style={{ color: legible(tone), borderColor: `color-mix(in srgb, ${tone} 45%, transparent)` } as CSSProperties}>{children}</span>
);
const Banner = ({ tone, children }: { tone: 'warn' | 'info'; children: ReactNode }) => (
  <div role="status" className={cn('rounded-lg border px-3 py-2 text-xs', tone === 'warn' ? 'border-[var(--theme-warning)] text-[var(--theme-warning)]' : 'border-[var(--theme-border)] text-[var(--theme-text-secondary)]')}>{children}</div>
);
const Code = ({ children, label }: { children: string; label: string }) => (
  <pre aria-label={label} className="overflow-x-auto whitespace-pre rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-2 font-mono text-[11px] text-[var(--theme-text-primary)]">{children}</pre>
);

async function copy(text: string, done: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error('Could not copy: select the text and copy it by hand'); }
}

/** When a line of the log happened: the time today, `yday` yesterday, the day before that. */
export function callTime(iso: string, now = new Date()): string {
  const d = new Date(iso), day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`, pad = (n: number) => String(n).padStart(2, '0');
  if (day(d) === day(now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  return day(d) === day(y) ? 'yday' : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
const ago = (iso: string | null, now = Date.now()): string => {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86_400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86_400)} d ago`;
};

/**
 * A webhook, opened from the floor: the console of a station, for a machine another tool feeds. Its plate (name,
 * identifier, what the dock says of itself, received and refused over 24 h, pause), then two tabs: Setup (where it
 * listens, its key, what a ticket starts with, the arms it leaves through) and Calls (the log, and what to send).
 * The key is shown whole once, in this popup's state only: closing it, or "I have copied it", leaves its first characters.
 */
export function FactoryWebhookPopup({ m, initialTab, view, onClose, onPatch, onRemove, onOpenTicket, onOpenMachine }: {
  m: WebhookSpec; initialTab?: string | null; view: FactoryView; onClose: () => void; onPatch: (patch: Partial<MachineSpec>) => void; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const state = useFactoryStore((s) => s.snapshot?.webhooks?.[m.id]), power = useFactoryStore((s) => s.power);
  const boards = useTicketStore((s) => s.boards);
  const [log, setLog] = useState<WebhookCalls | null>(null), [revealed, setRevealed] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'regenerate' | 'revoke' | null>(null), [deleting, setDeleting] = useState(false), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TabId>(initialTab === 'activity' ? 'activity' : 'setup');
  const takers = view.takersOf(m) as ArmSpec[], url = webhookUrl(m.identifier), local = isLocalOrigin(), d = m.defaults ?? {};
  const hasKey = log ? !!log.key : !!state?.hasKey;

  const reload = useCallback(() => { factoryApi.webhookCalls(m.id).then(setLog, () => undefined); }, [m.id]);
  /* read again whenever the floor says something changed: a call came, a key was made */
  useEffect(() => { reload(); }, [reload, state?.received24h, state?.refused24h, state?.hasKey]);

  const generate = async () => {
    setBusy(true); setConfirm(null);
    try {
      /* the board may have been chosen a moment ago: the server refuses a key until it has it */
      await useFactoryStore.getState().saved();
      const r = await factoryApi.webhookKey(m.id);
      setRevealed(r.key);
      /* the import banner said to make one: it is made */
      if (m.imported) onPatch({ imported: undefined } as Partial<MachineSpec>);
      reload(); void useFactoryStore.getState().refresh();
    } catch { /* the API call raised a toast */ } finally { setBusy(false); }
  };
  const revoke = async () => {
    setBusy(true); setConfirm(null);
    try { await factoryApi.revokeWebhookKey(m.id); setRevealed(null); reload(); void useFactoryStore.getState().refresh(); } catch { /* toast already */ } finally { setBusy(false); }
  };

  const received = log?.received24h ?? state?.received24h ?? 0, refused = log?.refused24h ?? state?.refused24h ?? 0;
  const change = useCallback((t: TabId) => {
    /* what is being typed is saved first, as when the field is left */
    const el = document.activeElement as HTMLElement | null;
    if (el && el.closest('.fx-console') && el.tagName === 'INPUT') el.blur();
    setTab(t);
  }, []);
  const onKey = useCallback((e: KeyboardEvent) => { const t = TAB_IDS[Number(e.key) - 1]; if (t) { e.preventDefault(); change(t); } }, [change]);
  const tabs: TabSpec[] = [{ id: 'setup', label: 'Setup', icon: 'build' }, { id: 'activity', label: 'Calls', icon: 'gauge', badge: refused > 0 ? '!' : undefined }];
  const idBase = `fx-${m.id}`;

  const plate = (
    <Plate icon="webhook" name={m.name || 'Webhook'}
      kind={<span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 truncate">Webhook<span className="font-mono"> · {m.identifier}</span></span>
        {!hasKey && <Pill tone="var(--theme-danger)" title="No key: every call is refused (401).">No key</Pill>}
        {m.off && <Pill tone="var(--theme-warning)" title="Calls get 503 and nothing is created.">Paused</Pill>}
        {local && <Pill tone="var(--theme-warning)" title="Its address is only reachable from this machine.">Local</Pill>}
      </span>}
      counters={[
        { value: received, label: 'received', title: 'Calls that created a ticket, or found the one they had created, over 24 h' },
        { value: <span style={refused > 0 ? { color: legible('var(--theme-warning)') } : undefined}>{refused}</span>, label: 'refused', title: 'Calls refused over 24 h' },
      ]}
      actions={<>
        <Button size="sm" variant={m.off ? 'primary' : 'secondary'} onClick={() => void power(m.id, !!m.off)} title={m.off ? 'Accept calls again' : 'Refuse every call with 503 until resumed'}>
          <FIcon name={m.off ? 'play' : 'stop'} size={13} />{m.off ? 'Resume' : 'Pause'}
        </Button>
        <Button size="sm" variant="ghost" aria-label="Delete machine…" onClick={() => setDeleting(true)} title="Remove this machine from the floor">
          <FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span>
        </Button>
        <CloseButton onClose={onClose} />
      </>} />
  );

  return (
    <FactoryConsolePopup label="Machine" colour={WEBHOOK_COLOR} plate={plate} onClose={onClose} onKey={onKey} size="large" maxWidth="max-w-[1080px]"
      tabs={<ConsoleTabs tabs={tabs} active={tab} onChange={change} idBase={idBase} />}>
      <div id={`${idBase}-panel`} role="tabpanel" aria-labelledby={`${idBase}-tab-${tab}`} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden p-4">
        {tab === 'setup' && (
          <>
            {m.off && <Banner tone="warn">Paused. Calls get 503 and nothing is created. Resume to accept them again.</Banner>}
            {local && <Banner tone="warn">LOCAL · This URL is only reachable from this machine (localhost). A tool elsewhere can't call it: Fleex has to be exposed by its hosting first.</Banner>}
            {m.imported && (
              <Banner tone="info">
                This floor was imported. Keys never travel with a floor: generate one and give it to the caller.
                {m.imported.from && <> "{m.imported.from}" was already taken on this floor: the identifier became "{m.identifier}".</>}
              </Banner>
            )}
            <Columns>
              <Card>
                <SectionHead icon="webhook">Where it listens</SectionHead>
                <Hint>Where tickets come in from another tool. Each call to the address below, with the key, creates a ticket here, and an arm takes it out.</Hint>
                <NameField m={m} hasKey={hasKey} onPatch={onPatch} />
                <IdentifierField m={m} onPatch={onPatch} />
                <div className="flex flex-col gap-1">
                  <FieldLabel>Address</FieldLabel>
                  <div className="flex items-center gap-2 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] py-1 pl-2 pr-1">
                    <span className="fx-display flex-none rounded bg-[color-mix(in_srgb,var(--mc)_22%,transparent)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--theme-text-primary)]">POST</span>
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--theme-text-primary)]" title={url}>{url}</code>
                    <Button size="sm" onClick={() => void copy(url, 'Address copied')}><FIcon name="copy" size={13} />Copy</Button>
                  </div>
                </div>
              </Card>

              <div className="flex min-w-0 flex-col gap-3">
                <Card>
                  <SectionHead icon="key">Key</SectionHead>
                  {revealed ? (
                    <div className="flex flex-col gap-2" aria-label="New key">
                      <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 break-all rounded-md border border-[var(--mc)] bg-[var(--theme-bg-base)] px-2 py-1 font-mono text-xs text-[var(--theme-text-primary)]">{revealed}</code>
                        <Button size="sm" variant="primary" onClick={() => void copy(revealed, 'Key copied')}><FIcon name="copy" size={13} />Copy</Button>
                      </div>
                      <Hint tone="warning">You won't see this key again. Copy it now and give it to the tool that calls.</Hint>
                      <FieldLabel>Example call</FieldLabel>
                      <Code label="Example call with the key">{curlExample(url, revealed)}</Code>
                      <div><Button size="sm" onClick={() => setRevealed(null)}>I have copied it</Button></div>
                    </div>
                  ) : log?.key ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-2">
                        <code className="flex-1 font-mono text-sm text-[var(--theme-text-primary)]">{log.key.prefix}…</code>
                        <Button size="sm" disabled={busy} onClick={() => setConfirm('regenerate')}>Regenerate</Button>
                        <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirm('revoke')}>Revoke</Button>
                      </div>
                      <Hint>Created {ago(log.key.createdAt)} · last used {ago(log.key.lastUsedAt)}</Hint>
                      {confirm && (
                        <div role="alert" className="flex flex-col gap-2 rounded-lg border border-[var(--theme-warning)] p-2.5">
                          <p className="text-xs text-[var(--theme-text-primary)]">{confirm === 'regenerate' ? 'The current key stops working now. Callers using it will get 401.' : 'The webhook will refuse every call until a new key is generated.'}</p>
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => setConfirm(null)}>Cancel</Button>
                            {confirm === 'regenerate'
                              ? <Button size="sm" variant="primary" onClick={() => void generate()}>Regenerate</Button>
                              : <Button size="sm" variant="danger" onClick={() => void revoke()}>Revoke</Button>}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <Hint tone="danger">No key: every call is refused (401).</Hint>
                      <div><Button size="sm" variant="primary" disabled={busy || !d.boardId} onClick={() => void generate()}>Generate key</Button></div>
                      {!d.boardId && <Hint>Choose a board before generating a key: a call has nowhere to write without one.</Hint>}
                    </div>
                  )}
                </Card>

                <Card>
                  <SectionHead icon="newticket">Tickets start with</SectionHead>
                  <Select id="f-hook-board" label="Board" value={d.boardId ?? ''} onChange={(e) => onPatch({ defaults: clean({ ...d, boardId: e.target.value }) } as Partial<MachineSpec>)}
                    options={[{ value: '', label: 'choose a board' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} />
                  <div className="grid grid-cols-2 gap-2">
                    <Select id="f-hook-type" label="Type" value={d.type ?? ''} onChange={(e) => onPatch({ defaults: clean({ ...d, type: e.target.value }) } as Partial<MachineSpec>)}
                      options={[{ value: '', label: 'none' }, ...TICKET_TYPES.map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] ?? t }))]} />
                    <Select id="f-hook-priority" label="Priority" value={d.priority ?? ''} onChange={(e) => onPatch({ defaults: clean({ ...d, priority: e.target.value }) } as Partial<MachineSpec>)}
                      options={[{ value: '', label: 'none' }, ...TICKET_PRIORITIES.filter((p) => p !== 'none').map((p) => ({ value: p, label: p }))]} />
                  </div>
                  <Hint>The caller can set type and priority with a valid value. The board is always this one.</Hint>
                </Card>

                <Card>
                  <SectionHead icon="arm">Leaves through {takers.length} arm{takers.length === 1 ? '' : 's'}</SectionHead>
                  {takers.length === 0 && <Hint tone="danger">No arm takes from here: tickets pile up on the dock. Put an arm against one of its sides.</Hint>}
                  {takers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {takers.map((a) => (
                        <button key={a.id} type="button" title="Open this arm" onClick={() => onOpenMachine(a.id)}
                          className="flex items-center gap-1 rounded-full border border-[var(--theme-border)] px-2 py-0.5 text-xs text-[var(--theme-text-secondary)] hover:border-[var(--mc)] hover:text-[var(--theme-text-primary)]">
                          <FIcon name="arm" size={12} />arm · {armCaption(a, takers) || 'anything'}
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </Columns>
          </>
        )}

        {tab === 'activity' && (
          <Columns wide="left">
            <Card>
              <SectionHead icon="gauge">Last calls</SectionHead>
              {log && log.calls.length > 0 ? (
                <>
                  <ul className="flex flex-col gap-0.5" aria-label="Last calls">
                    {log.calls.map((c) => <CallLine key={c.id} c={c} onOpenTicket={onOpenTicket} />)}
                  </ul>
                  <Hint>The last 50 calls of the past 7 days. Bodies are not kept.</Hint>
                </>
              ) : !log ? <Skeleton className="h-24" /> : (
                <EmptyState icon="webhook" title="No call yet" sub="Send the example call from the tool, with the key in the header." />
              )}
            </Card>
            <Card>
              <SectionHead icon="script">What to send</SectionHead>
              <FieldLabel>Example call</FieldLabel>
              <Code label="Example call">{curlExample(url)}</Code>
              <FieldLabel>Payload</FieldLabel>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
                {PAYLOAD_FIELDS.map(([k, v]) => <div key={k} className="contents"><dt className="font-mono text-[var(--theme-text-primary)]">{k}</dt><dd className="text-[var(--theme-text-secondary)]">{v}</dd></div>)}
              </dl>
              <Hint>Unknown fields are ignored. Body up to 64 KB, 60 calls a minute.</Hint>
            </Card>
          </Columns>
        )}
      </div>
      <ConfirmModal open={deleting} title="Delete machine" danger confirmLabel="Delete"
        message={`Delete "${m.name || 'Webhook'}"? Its URL and key stop working. Tickets already created stay where they are.`}
        onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); onRemove(); onClose(); }} />
    </FactoryConsolePopup>
  );
}

/** Defaults without the empty ones; none at all is no defaults. */
function clean(d: Record<string, string | undefined>): WebhookSpec['defaults'] {
  const out = Object.fromEntries(Object.entries(d).filter(([, v]) => !!v));
  return Object.keys(out).length ? out : undefined;
}

function CallLine({ c, onOpenTicket }: { c: WebhookCall; onOpenTicket: (ticketId: string) => void }) {
  const ok = c.status === 201, dup = c.status === 200, text = callText(c);
  const tone = ok ? 'text-[var(--theme-success)]' : dup ? 'text-[var(--theme-accent)]' : 'text-[var(--theme-danger)]';
  const ref = c.ticketDisplayId != null ? `#${c.ticketDisplayId}` : null, at = ref ? text.indexOf(ref) : -1;
  return (
    <li className="grid grid-cols-[44px_32px_minmax(0,1fr)] items-baseline gap-2 font-mono text-[11px]">
      <span className="text-[var(--theme-text-muted)]">{callTime(c.at)}</span>
      <span className={tone}>{c.status}</span>
      <span className={cn('truncate', tone)} title={text}>
        {ref && c.ticketId && at >= 0
          ? <>{text.slice(0, at)}<button type="button" className="underline" onClick={() => onOpenTicket(c.ticketId!)}>{ref}</button>{text.slice(at + ref.length)}</>
          : text}
      </span>
    </li>
  );
}

/**
 * The name. Before the webhook has a key, its identifier follows its name when it still is the one the name gave:
 * renaming "Webhook" to "Projet B" proposes `projet-b`. Once it has a key, a caller uses its address: renaming never
 * changes it (P10).
 */
function NameField({ m, hasKey, onPatch }: { m: WebhookSpec; hasKey: boolean; onPatch: (patch: Partial<MachineSpec>) => void }) {
  const layout = useFactoryStore((s) => s.layout);
  const [draft, setDraft] = useState(m.name ?? '');
  useEffect(() => setDraft(m.name ?? ''), [m.name]);
  const commit = () => {
    const name = draft.trim().slice(0, 40);
    if (name === (m.name ?? '')) return;
    const others = identifiersOf(layout?.machines ?? [], m.id), proposed = freeIdentifier(slugify(m.name || 'webhook'), others);
    onPatch({ name, ...(!hasKey && m.identifier === proposed ? { identifier: freeIdentifier(slugify(name || 'webhook'), others) } : {}) } as Partial<MachineSpec>);
  };
  return <Input id="f-name" label="Name" value={draft} placeholder="Webhook" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** The identifier: checked as it is typed, and saved only once what changing it breaks has been said. */
export function IdentifierField({ m, onPatch }: { m: WebhookSpec; onPatch: (patch: Partial<MachineSpec>) => void }) {
  const layout = useFactoryStore((s) => s.layout);
  const [draft, setDraft] = useState(m.identifier);
  useEffect(() => setDraft(m.identifier), [m.identifier]);
  const taken = identifiersOf(layout?.machines ?? [], m.id).has(draft), changed = draft !== m.identifier;
  const error = !isIdentifier(draft) ? 'Use letters, digits and dashes only (1 to 64).' : taken ? 'Another webhook on this floor already uses this identifier.' : null;
  return (
    <div className="flex flex-col gap-1.5">
      <Input id="f-identifier" label="Identifier" value={draft} onChange={(e) => setDraft(e.target.value.trim())} aria-invalid={!!error}
        className={error ? 'border-[var(--theme-danger)]' : undefined}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(m.identifier); } }} />
      {error ? <p className="text-xs text-[var(--theme-danger)]">{error}</p> : <Hint>Part of the address. Letters, digits and dashes, unique on this floor.</Hint>}
      {changed && !error && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-[var(--theme-warning)] p-2.5">
          <p className="text-xs text-[var(--theme-text-primary)]">The old URL will stop working (404). Callers using it must be given the new one.</p>
          <div className="flex gap-2"><Button size="sm" variant="primary" onClick={() => onPatch({ identifier: draft } as Partial<MachineSpec>)}>Save identifier</Button><Button size="sm" onClick={() => setDraft(m.identifier)}>Cancel</Button></div>
        </div>
      )}
      {changed && error && <div><Button size="sm" variant="primary" disabled>Save identifier</Button></div>}
    </div>
  );
}
