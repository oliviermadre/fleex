import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { Spinner } from '../components/ui/Spinner';
import { useTicketStore } from '../stores/ticketStore';
import { toast } from '../lib/toast';
import { cn } from '../lib/cn';
import { armCaption } from './armRules';
import { factoryApi, FactoryApiError, type GithubCheck, type GithubPreview } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { CloseButton, ConsoleTabs, EmptyState, FactoryConsolePopup, legible, Plate, SectionHead, Skeleton, type TabSpec } from './FactoryConsolePopup';
import { FIcon } from './icons';
import type { FactoryView } from './renderer';
import type { ArmSpec, DeskDefaults, GithubIntakeSpec, GithubLogRow, GithubProject, MachineSpec } from './types';
import type { TabId } from './stationConsole';
import { callTime } from './FactoryWebhookPopup';
import {
  clock, count, cut, everyOf, GITHUB_COLOR, githubDock, importDecision, logLine, matchText, plural, projectChange, projectLabel, PULL_INTERVALS, sameProject, type ImportDecision,
} from './githubIntake';

const TAB_IDS: TabId[] = ['setup', 'activity'];
const CHECK_DELAY_MS = 600;

const Hint = ({ children, tone, id }: { children: ReactNode; tone?: 'warning' | 'danger'; id?: string }) => (
  <p id={id} className={cn('text-xs', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{children}</p>
);
const FieldLabel = ({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) => <label htmlFor={htmlFor} className="fx-display text-xs font-medium text-[var(--theme-text-secondary)]">{children}</label>;
const Card = ({ children, label }: { children: ReactNode; label?: string }) => (
  <section aria-label={label} className="flex min-w-0 flex-col gap-3 fx-card rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-base)]/40 p-3.5">{children}</section>
);
const Columns = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 items-start gap-3 @min-[700px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">{children}</div>;
const Pill = ({ tone, title, children }: { tone: string; title: string; children: ReactNode }) => (
  <span role="status" title={title} className="fx-display inline-flex flex-none items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider"
    style={{ color: legible(tone), borderColor: `color-mix(in srgb, ${tone} 45%, transparent)` } as CSSProperties}>{children}</span>
);
type Tone = 'warn' | 'danger' | 'info' | 'ok';
const TONE: Record<Tone, string> = { warn: 'var(--theme-warning)', danger: 'var(--theme-danger)', info: 'var(--theme-accent)', ok: 'var(--theme-success)' };
const Banner = ({ tone, title, children, label }: { tone: Tone; title?: ReactNode; children?: ReactNode; label?: string }) => (
  <div role={tone === 'danger' ? 'alert' : 'status'} aria-label={label} className="flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-xs text-[var(--theme-text-primary)]"
    style={{ borderColor: TONE[tone], background: `color-mix(in srgb, ${TONE[tone]} 10%, transparent)` }}>
    {title && <b className="font-semibold">{title}</b>}
    {children}
  </div>
);
const BADGE_TONE: Record<string, string> = { 'Not set up': 'var(--theme-text-muted)', Paused: 'var(--theme-warning)', 'Pull failed': 'var(--theme-danger)', 'Rate limited': 'var(--theme-warning)', Importing: 'var(--theme-accent)' };
const BADGE_TITLE: Record<string, string> = {
  'Not set up': 'No project, or not started: nothing is pulled.', Paused: 'Nothing is pulled at the interval. Pull now and Import existing still work.',
  'Pull failed': 'The last pull failed: the next one tries again.', 'Rate limited': 'GitHub limits calls from this account for now.', Importing: 'An import of the issues that match is in progress.',
};

async function copy(text: string, done: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error('Could not copy: select the text and copy it by hand'); }
}

/** What GitHub refused, as the popup tells it: an auth problem says what to run, a project it can't read says so. */
type Refusal = { kind: 'auth'; message: string; command: string | null; login: string | null } | { kind: 'inaccessible' | 'not_project' | 'other'; message: string; login: string | null };
function refusalOf(e: unknown): Refusal {
  if (e instanceof FactoryApiError) {
    const s = (k: string) => (typeof e.body[k] === 'string' ? (e.body[k] as string) : null), login = s('login');
    if (e.code === 'auth') return { kind: 'auth', message: e.message, command: s('command'), login };
    if (e.code === 'inaccessible' || e.code === 'not_project') return { kind: e.code, message: e.message, login };
    return { kind: 'other', message: e.message, login };
  }
  return { kind: 'other', message: e instanceof Error ? e.message : 'GitHub could not be asked.', login: null };
}

interface Draft { project?: GithubProject; filter: string; defaults: DeskDefaults; everySec: number }
const draftOf = (m: GithubIntakeSpec): Draft => ({ project: m.project, filter: m.filter ?? '', defaults: m.defaults ?? {}, everySec: everyOf(m.everySec) });
const sameDraft = (a: Draft, b: Draft): boolean =>
  sameProject(a.project, b.project) && a.project?.title === b.project?.title && a.filter === b.filter && a.everySec === b.everySec
  && (a.defaults.boardId ?? '') === (b.defaults.boardId ?? '') && (a.defaults.type ?? '') === (b.defaults.type ?? '') && (a.defaults.priority ?? '') === (b.defaults.priority ?? '');
function clean(d: DeskDefaults): DeskDefaults | undefined {
  const out = Object.fromEntries(Object.entries(d).filter(([, v]) => !!v));
  return Object.keys(out).length ? out : undefined;
}

/** Where the popup is: the form, the start choice of a first save, or an import that asks first or is refused. */
type Step = { kind: 'form' } | { kind: 'start'; preview: GithubPreview } | { kind: 'confirm'; n: number; withTicket: number; from: 'start' | 'existing'; preview?: GithubPreview } | { kind: 'refused'; n: number; from: 'start' | 'existing'; preview?: GithubPreview };

/**
 * A GitHub Intake, opened from the floor (#864): the console of a station whose tickets come from a GitHub Project.
 * Its plate (name, what the dock says, created and already on floor over 24 h, pause), then Setup (the project and its
 * filter, what a ticket starts with, how often it pulls, the arms) and Pulls (the log of 7 days). A pasted URL only
 * prefills the project and the filter; it is never kept.
 */
export function FactoryGithubIntakePopup({ m, initialTab, view, onClose, onPatch, onRemove, onOpenTicket, onOpenMachine }: {
  m: GithubIntakeSpec; initialTab?: string | null; view: FactoryView; onClose: () => void; onPatch: (patch: Partial<MachineSpec>) => void; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const state = useFactoryStore((s) => s.snapshot?.githubIntakes?.[m.id]), power = useFactoryStore((s) => s.power);
  const boards = useTicketStore((s) => s.boards);
  const [tab, setTab] = useState<TabId>(initialTab === 'activity' ? 'activity' : 'setup');
  const [deleting, setDeleting] = useState(false);
  const saved = draftOf(m), savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<Draft>(saved);
  /* what the server or another page saved comes in, unless something is being edited here */
  const dirtyRef = useRef(false);
  useEffect(() => { if (!dirtyRef.current) setDraft(JSON.parse(savedKey) as Draft); }, [savedKey]);
  const dirty = !sameDraft(draft, saved);
  dirtyRef.current = dirty;

  const [urlOpen, setUrlOpen] = useState(!m.project), [url, setUrl] = useState(''), [prefilling, setPrefilling] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null), [unreadable, setUnreadable] = useState(false);
  const [check, setCheck] = useState<GithubCheck | null>(null), [checking, setChecking] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'form' }), [mode, setMode] = useState<'new' | 'import'>('new');
  const [busy, setBusy] = useState(false), [pulled, setPulled] = useState<{ at: string; created: number } | null>(null);
  const [log, setLog] = useState<GithubLogRow[] | null>(null);
  const filterRef = useRef<HTMLTextAreaElement>(null);

  const dock = githubDock(m, state), started = !!state?.started, takers = view.takersOf(m) as ArmSpec[];
  const change = projectChange(saved, draft);
  const boardName = boards.find((b) => b.id === draft.defaults.boardId)?.name ?? 'the board chosen';

  /* ---- prefill from a URL: the project, and the filter when it is a view ---- */
  const lastUrl = useRef('');
  const prefill = async (value: string) => {
    const u = value.trim();
    if (!u) return;
    lastUrl.current = u; setPrefilling(true); setRefusal(null);
    try {
      const r = await factoryApi.githubPrefill(u);
      setDraft((d) => ({ ...d, project: r.project, filter: r.from === 'view' && r.filter !== null ? r.filter : d.filter }));
      setUnreadable(r.from === 'view' && r.filterUnreadable);
      setUrl(''); setUrlOpen(false);
    } catch (e) { setRefusal(refusalOf(e)); } finally { setPrefilling(false); }
  };
  const retry = () => { if (urlOpen && lastUrl.current) void prefill(lastUrl.current); else setCheckTick((n) => n + 1); };

  /* ---- what the filter matches now, 600 ms after the last keystroke ---- */
  const [checkTick, setCheckTick] = useState(0);
  const project = draft.project, filter = draft.filter;
  useEffect(() => {
    if (!project) { setCheck(null); return; }
    let live = true;
    setChecking(true);
    const t = window.setTimeout(() => {
      factoryApi.githubCheck(project, filter).then((r) => { if (live) { setCheck(r); setRefusal((x) => (x && !urlOpen ? null : x)); } }, (e) => { if (live) { setCheck(null); setRefusal(refusalOf(e)); } })
        .finally(() => { if (live) setChecking(false); });
    }, CHECK_DELAY_MS);
    return () => { live = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.ownerType, project?.owner, project?.number, filter, checkTick]);
  const unsupported = check && !check.ok ? check : null;

  /* ---- the log ---- */
  const reload = useCallback(() => { factoryApi.githubPulls(m.id).then((r) => setLog([...r.log].sort((a, b) => b.at.localeCompare(a.at))), () => undefined); }, [m.id]);
  useEffect(() => { if (tab === 'activity') reload(); }, [tab, reload, state?.lastPullAt, state?.created24h, state?.skipped24h, state?.import?.done, state?.import === null]);

  /* ---- save, start, import ---- */
  const canSave = !!draft.project && !!draft.defaults.boardId && !unsupported && !prefilling && step.kind === 'form';
  const patchOf = (d: Draft): Partial<GithubIntakeSpec> => ({ project: d.project, filter: d.filter, defaults: clean(d.defaults), everySec: d.everySec });
  const save = async () => {
    if (!canSave) return;
    onPatch(patchOf(draft) as Partial<MachineSpec>);
    setUnreadable(false);
    if (started) return;
    /* a first save: where to start, once the server has the project and the filter */
    setBusy(true);
    try {
      await useFactoryStore.getState().saved();
      const preview = await factoryApi.githubPreview(m.id);
      setMode('new'); setStep({ kind: 'start', preview });
    } catch { /* the API call raised a toast */ } finally { setBusy(false); }
  };
  const cancel = () => { setDraft(saved); setUnreadable(false); setRefusal(null); setUrl(''); setUrlOpen(!saved.project); };

  const startNow = async (how: 'new' | 'import') => {
    setBusy(true);
    try {
      await useFactoryStore.getState().saved();
      await factoryApi.githubStart(m.id, how);
      setStep({ kind: 'form' });
      void useFactoryStore.getState().refresh();
    } catch { /* toast already */ } finally { setBusy(false); }
  };
  const importNow = async () => {
    setBusy(true);
    try { await factoryApi.githubImport(m.id); setStep({ kind: 'form' }); void useFactoryStore.getState().refresh(); } catch { /* toast already */ } finally { setBusy(false); }
  };
  const go = (d: ImportDecision, from: 'start' | 'existing', preview?: GithubPreview) => {
    if (d.kind === 'none') { toast.info('Nothing to import: every issue that matches already has a ticket.'); return; }
    if (d.kind === 'confirm') { setStep({ kind: 'confirm', n: d.n, withTicket: d.withTicket, from, preview }); return; }
    if (d.kind === 'refused') { setStep({ kind: 'refused', n: d.n, from, preview }); return; }
    void (from === 'start' ? startNow('import') : importNow());
  };
  const startChosen = () => {
    if (step.kind !== 'start') return;
    if (mode === 'new') { void startNow('new'); return; }
    go(importDecision(step.preview), 'start', step.preview);
  };
  const importExisting = async () => {
    setBusy(true);
    try { const p = await factoryApi.githubPreview(m.id); go(importDecision(p), 'existing'); } catch { /* toast already */ } finally { setBusy(false); }
  };
  const back = () => { if ((step.kind === 'confirm' || step.kind === 'refused') && step.from === 'start' && step.preview) setStep({ kind: 'start', preview: step.preview }); else setStep({ kind: 'form' }); };
  const editFilter = () => { setStep({ kind: 'form' }); setTab('setup'); window.setTimeout(() => filterRef.current?.focus()); };
  const stopImport = async () => { setBusy(true); try { await factoryApi.githubStopImport(m.id); void useFactoryStore.getState().refresh(); } catch { /* toast */ } finally { setBusy(false); } };
  const pullNow = async () => {
    setBusy(true);
    try {
      const r = await factoryApi.githubPull(m.id);
      if (r.error) toast.error(`Pull failed · ${r.error}`);
      else setPulled({ at: new Date().toISOString(), created: r.created });
      void useFactoryStore.getState().refresh();
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const pullBlocked = !started || dock.pulling || !!dock.importing || dock.limited || busy;

  const changeTab = useCallback((t: TabId) => setTab(t), []);
  const onKey = useCallback((e: KeyboardEvent) => { const t = TAB_IDS[Number(e.key) - 1]; if (t) { e.preventDefault(); changeTab(t); } }, [changeTab]);
  const tabs: TabSpec[] = [{ id: 'setup', label: 'Setup', icon: 'build' }, { id: 'activity', label: 'Pulls', icon: 'gauge', badge: dock.failed ? '!' : undefined }];
  const idBase = `fx-${m.id}`;

  const plate = (
    <Plate icon="github" name={m.name || 'GitHub Intake'}
      kind={<span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 truncate">GitHub Intake{m.slug && <span className="font-mono"> · {m.slug}</span>}</span>
        {dock.badges.map((b) => <Pill key={b} tone={BADGE_TONE[b]!} title={BADGE_TITLE[b]!}>{b === 'Importing' && dock.importing ? `Importing ${dock.importing.done}/${dock.importing.total}` : b}</Pill>)}
        {change && <Pill tone="var(--theme-warning)" title="The project and the filter change once saved.">Unsaved changes</Pill>}
        {dock.pulling && <span className="inline-flex items-center gap-1"><Spinner size={11} />Pulling…</span>}
      </span>}
      counters={started ? [
        { value: dock.created, label: 'created', title: 'Tickets created over 24 h' },
        { value: dock.skipped, label: 'already on floor', title: 'Issues skipped over 24 h: they already had a ticket' },
      ] : undefined}
      actions={<>
        <Button size="sm" variant={m.off ? 'primary' : 'secondary'} disabled={!started} onClick={() => void power(m.id, !!m.off)} title={m.off ? 'Pull at the interval again' : 'Stop pulling at the interval until resumed'}>
          <FIcon name={m.off ? 'play' : 'stop'} size={13} />{m.off ? 'Resume' : 'Pause'}
        </Button>
        <Button size="sm" variant="ghost" aria-label="Delete machine…" onClick={() => setDeleting(true)} title="Remove this machine from the floor">
          <FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span>
        </Button>
        <CloseButton onClose={onClose} />
      </>} />
  );

  /* ---- Setup ---- */
  const source = (
    <Card label="Where it pulls from">
      <SectionHead icon="github">Where it pulls from</SectionHead>
      <Hint>A GitHub Project and a filter. Every issue of the project that starts matching the filter becomes a ticket here, and an arm takes it out.</Hint>
      <NameField m={m} onPatch={onPatch} />
      {urlOpen ? (
        <div className="flex flex-col gap-1">
          <Input id={`${idBase}-url`} label="Project or view URL" value={url} placeholder="Paste a project or view URL" autoComplete="off" disabled={prefilling}
            aria-invalid={!!refusal && refusal.kind !== 'auth'} className={refusal && refusal.kind !== 'auth' ? 'border-[var(--theme-danger)]' : undefined}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setUrl(t); void prefill(t); } }}
            onBlur={() => { if (url.trim() && url.trim() !== lastUrl.current) void prefill(url); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void prefill(url); }} />
          <Hint>https://github.com/orgs/ODYS-TRAVEL/projects/3 or …/projects/3/views/11. Fleex fills the project, and the filter when it's a view. The link isn't kept.</Hint>
          {prefilling && <span className="inline-flex items-center gap-1.5 text-xs text-[var(--theme-text-muted)]"><Spinner size={11} />Reading the link…</span>}
          {draft.project && <div><Button size="sm" variant="ghost" onClick={() => { setUrlOpen(false); setUrl(''); setRefusal(null); }}>Cancel</Button></div>}
        </div>
      ) : null}
      {!draft.project ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-xs"><dt className="text-[var(--theme-text-muted)]">Project</dt><dd className="text-[var(--theme-text-muted)]">None yet</dd></dl>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <FieldLabel>Project</FieldLabel>
            <div className={cn('flex min-w-0 flex-wrap items-center gap-2 rounded-md border px-2 py-1.5', change ? 'border-[var(--theme-warning)]' : 'border-[var(--theme-border)]')}>
              <FIcon name="github" size={15} />
              <b className="min-w-0 truncate font-mono text-xs text-[var(--theme-text-primary)]" aria-label="Project">{projectLabel(draft.project)}</b>
              {!urlOpen && <button type="button" className="ml-auto text-xs text-[var(--theme-accent)] underline underline-offset-2" onClick={() => { setUrlOpen(true); setUrl(''); setRefusal(null); }}>Prefill from a URL</button>}
            </div>
          </div>
          <FilterField value={draft.filter} onChange={(filter) => setDraft((d) => ({ ...d, filter }))} inputRef={filterRef} check={check} checking={checking} id={`${idBase}-filter`} />
        </>
      )}
    </Card>
  );

  const editRow = (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="primary" disabled={!canSave || busy} onClick={() => void save()}>Save</Button>
      {dirty && !!m.project && <Button size="sm" onClick={cancel}>Cancel</Button>}
      {!draft.defaults.boardId && <Hint>Choose a board to save.</Hint>}
    </div>
  );
  const runRow = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1 text-xs text-[var(--theme-text-muted)]">{dock.pulling && <Spinner size={11} />}{dock.line}</span>
      <Button size="sm" disabled={pullBlocked} onClick={() => void pullNow()}>{dock.pulling ? 'Pulling…' : 'Pull now'}</Button>
      <Button size="sm" disabled={!started || !!dock.importing || busy} onClick={() => void importExisting()}>Import existing…</Button>
    </div>
  );
  const tickets = (
    <Card label="Tickets start with">
      <SectionHead icon="newticket">Tickets start with</SectionHead>
      <Hint>Board, type and priority for every ticket. GitHub's priority goes into a tag (priority:p2), not into the Fleex priority.</Hint>
      <Select id={`${idBase}-board`} label="Board" value={draft.defaults.boardId ?? ''} onChange={(e) => setDraft((d) => ({ ...d, defaults: { ...d.defaults, boardId: e.target.value } }))}
        options={[{ value: '', label: 'choose a board' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} />
      <div className="grid grid-cols-2 gap-2">
        <Select id={`${idBase}-type`} label="Type" value={draft.defaults.type ?? ''} onChange={(e) => setDraft((d) => ({ ...d, defaults: { ...d.defaults, type: e.target.value } }))}
          options={[{ value: '', label: 'none' }, ...TICKET_TYPES.map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] ?? t }))]} />
        <Select id={`${idBase}-priority`} label="Priority" value={draft.defaults.priority ?? ''} onChange={(e) => setDraft((d) => ({ ...d, defaults: { ...d.defaults, priority: e.target.value } }))}
          options={[{ value: '', label: 'none' }, ...TICKET_PRIORITIES.filter((p) => p !== 'none').map((p) => ({ value: p, label: p }))]} />
      </div>
      <Select id={`${idBase}-every`} label="Pulls every" value={String(draft.everySec)} onChange={(e) => setDraft((d) => ({ ...d, everySec: Number(e.target.value) }))}
        options={PULL_INTERVALS.map((o) => ({ value: String(o.sec), label: o.label }))} />
      {dirty || !started ? editRow : runRow}
    </Card>
  );
  const arms = (
    <Card label="Arms leaving this dock">
      <SectionHead icon="arm">Arms leaving this dock</SectionHead>
      {takers.length === 0 ? <Hint tone="danger">No arm takes from here: tickets pile up on the dock.</Hint> : (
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
  );

  const now = Date.now();
  const banners = (
    <>
      {!m.project && !draft.project && !refusal && (
        <Banner tone="info" title="This dock doesn't pull anything yet.">Give it a GitHub Project and a filter. Every issue of the project that matches the filter becomes a ticket on this dock.</Banner>
      )}
      {refusal?.kind === 'auth' && (
        <Banner tone="danger" title="Fleex can't read GitHub Projects on this machine." label="GitHub access">
          <span>{refusal.login ? <>The gh command is logged in as {refusal.login} but can't read GitHub Projects. </> : <>The gh command is missing, not logged in, or lacks the read:project scope. </>}Run this in a terminal, then retry:</span>
          {refusal.command && (
            <div className="flex items-center gap-2">
              <code aria-label="Command to run" className="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] px-2 py-1 font-mono text-[11px]">{refusal.command}</code>
              <Button size="sm" onClick={() => void copy(refusal.command!, 'Command copied')}><FIcon name="copy" size={13} />Copy</Button>
            </div>
          )}
          <div><Button size="sm" onClick={retry}>Retry</Button></div>
        </Banner>
      )}
      {refusal && refusal.kind !== 'auth' && (
        <Banner tone="danger" title={refusal.kind === 'not_project' ? 'This isn\'t a GitHub Project link.' : refusal.kind === 'inaccessible' ? 'This project can\'t be read.' : 'GitHub could not be asked.'}>
          {refusal.message && <span>{refusal.message}</span>}
        </Banner>
      )}
      {unreadable && (
        <Banner tone="warn" title="Project filled. Fleex couldn't read the filter from this link.">GitHub didn't return the filter of this view. Open it in GitHub, copy the text of its filter bar and paste it below.</Banner>
      )}
      {change && (
        <Banner tone="warn" title="Not saved. The project and the filter will change." label="Unsaved changes">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
            <dt className="text-[var(--theme-text-muted)]">Now:</dt>
            <dd className="min-w-0 break-words"><s>{projectLabel(change.now.project)}</s>{change.now.filter && <> · <s className="font-mono">{change.now.filter}</s></>}</dd>
            <dt className="text-[var(--theme-text-muted)]">After saving:</dt>
            <dd className="min-w-0 break-words"><b>{projectLabel(change.after.project)}</b>{change.after.filter && <> · <span className="font-mono">{change.after.filter}</span></>}</dd>
          </dl>
          <span>Issues already turned into tickets stay where they are. From the next pull, only issues of the new project are pulled.</span>
        </Banner>
      )}
      {state?.import && (
        <Banner tone="info" title={`${count(state.import.done)} / ${count(state.import.total)} tickets created`} label="Import">
          <div className="h-2 overflow-hidden rounded bg-[var(--theme-bg-base)]" role="progressbar" aria-valuemin={0} aria-valuemax={state.import.total} aria-valuenow={state.import.done}>
            <i className="block h-full bg-[var(--theme-accent)] transition-[width]" style={{ width: `${state.import.total ? Math.round((state.import.done / state.import.total) * 100) : 0}%` }} />
          </div>
          <span>
            Importing the issues that match. New issues are pulled once the import ends.
            {state.import.failed > 0 && <> {plural(state.import.failed, 'issue')} couldn't be created.</>}
            {state.import.waiting && <> Waiting for GitHub to accept calls again.</>}
          </span>
          <div><Button size="sm" disabled={busy} onClick={() => void stopImport()}>Stop import</Button></div>
        </Banner>
      )}
      {m.off && started && <Banner tone="warn">Paused. Nothing is pulled at the interval. Pull now and Import existing still work.</Banner>}
      {dock.limited && state?.rateLimitedUntil && (
        <Banner tone="warn" title="GitHub is limiting calls from this account.">
          Next pull at {clock(state.rateLimitedUntil)} (in {Math.max(1, Math.ceil((Date.parse(state.rateLimitedUntil) - now) / 60_000))} min).
        </Banner>
      )}
      {dock.failed && state && (
        <Banner tone="danger" title={state.lastPullAt ? `The last pull failed at ${clock(state.lastPullAt)}.` : 'The last pull failed.'}>
          {state.lastError && <span>{state.lastError}</span>}
          <span>{state.nextPullAt ? `Fleex tries again at the next interval (${clock(state.nextPullAt)}). ` : ''}Nothing is lost: issues that started matching meanwhile will be pulled then.</span>
        </Banner>
      )}
      {pulled && !dock.failed && (
        <Banner tone="ok">{pulled.created ? `Pulled at ${clock(pulled.at)} · ${plural(pulled.created, 'ticket')} created.` : `Pulled at ${clock(pulled.at)} · no new issue matches the filter.`}</Banner>
      )}
    </>
  );

  const startChoice = step.kind === 'start' && (() => {
    const n = step.preview.withoutTicket, none = n <= 0;
    return (
      <Card label="Where do you start?">
        <SectionHead icon="play">Where do you start?</SectionHead>
        <Hint>{plural(step.preview.matching, 'issue')} match{step.preview.matching === 1 ? 'es' : ''} the filter right now.</Hint>
        <div role="radiogroup" aria-label="Where do you start?" className="flex flex-col gap-2">
          <Choice checked={mode === 'new'} onPick={() => setMode('new')} title="New issues only" tag="Recommended"
            sub={`The ${count(step.preview.matching)} issues that match now stay in GitHub. Every issue that starts matching the filter from now on becomes a ticket.`} />
          <Choice checked={mode === 'import'} disabled={none} onPick={() => setMode('import')} title={none ? 'Nothing to import' : `Import the ${count(n)} issues that match now`}
            sub={none ? 'Every issue that matches already has a ticket.' : `${plural(n, 'ticket')} ${n === 1 ? 'is' : 'are'} created on board ${boardName}, with their comments and attachments, then new ones as they come.`} />
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={startChosen}>Save and start</Button>
          <Button size="sm" onClick={() => setStep({ kind: 'form' })}>Cancel</Button>
        </div>
      </Card>
    );
  })();

  return (
    <FactoryConsolePopup label="Machine" colour={GITHUB_COLOR} plate={plate} onClose={onClose} onKey={onKey} size="large" maxWidth="max-w-[1080px]"
      tabs={<ConsoleTabs tabs={tabs} active={tab} onChange={changeTab} idBase={idBase} />}>
      <div id={`${idBase}-panel`} role="tabpanel" aria-labelledby={`${idBase}-tab-${tab}`} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden p-4">
        {tab === 'setup' && (
          <>
            {step.kind === 'confirm' && (
              <Banner tone="warn" title={`Create ${count(step.n)} tickets on board ${boardName}?`} label="Confirm the import">
                <span>{plural(step.n, 'issue')} match the filter and have no ticket yet.{step.withTicket > 0 && ` ${plural(step.withTicket, 'other')} already ${step.withTicket === 1 ? 'has' : 'have'} one and ${step.withTicket === 1 ? 'is' : 'are'} skipped.`} Comments and files hosted on GitHub are copied too. You can stop at any time.</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void (step.from === 'start' ? startNow('import') : importNow())}>Create {count(step.n)} tickets</Button>
                  <Button size="sm" onClick={back}>Cancel</Button>
                </div>
              </Banner>
            )}
            {step.kind === 'refused' && (
              <Banner tone="danger" title={`${count(step.n)} issues match: too many to import at once.`} label="Import refused">
                <span>Import existing takes 500 issues at most. Narrow the filter (for example add is:open or a track), then try again. New issues are still pulled as they come.</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" onClick={editFilter}>Edit the filter</Button>
                  <Button size="sm" onClick={back}>Cancel</Button>
                </div>
              </Banner>
            )}
            {banners}
            {startChoice ? <Columns>{startChoice}{tickets}</Columns> : <Columns>{source}<div className="flex min-w-0 flex-col gap-3">{tickets}{arms}</div></Columns>}
          </>
        )}
        {tab === 'activity' && (
          <Card label="Last pulls">
            <SectionHead icon="gauge">Last pulls</SectionHead>
            <Hint>The last 7 days. A line per ticket created or issue skipped.</Hint>
            {log && log.length > 0 ? (
              <ul className="flex flex-col" aria-label="Last pulls">{log.map((r) => <PullLine key={r.id} r={r} onOpenTicket={onOpenTicket} />)}</ul>
            ) : !log ? <Skeleton className="h-24" /> : (
              <EmptyState icon="github" title="No pull yet" sub={started ? 'The first pull comes at the interval, or with Pull now.' : 'Set the project up and start the station: its pulls show here.'} />
            )}
          </Card>
        )}
      </div>
      <ConfirmModal open={deleting} title="Delete machine" danger confirmLabel="Delete"
        message={`Delete "${m.name || 'GitHub Intake'}"? Nothing is pulled any more. Tickets already created stay where they are.`}
        onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); onRemove(); onClose(); }} />
    </FactoryConsolePopup>
  );
}

function Choice({ checked, disabled, onPick, title, tag, sub }: { checked: boolean; disabled?: boolean; onPick: () => void; title: string; tag?: string; sub: string }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5', checked ? 'border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_10%,transparent)]' : 'border-[var(--theme-border)]', disabled && 'cursor-not-allowed opacity-50')}>
      <input type="radio" name="start" className="mt-0.5" checked={checked} disabled={disabled} onChange={onPick} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-sm font-semibold text-[var(--theme-text-primary)]">{title}{tag && <span className="ml-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{tag}</span>}</b>
        <small className="text-xs text-[var(--theme-text-muted)]">{sub}</small>
      </span>
    </label>
  );
}

/** The filter, as typed; under it, what it matches now, or the part Fleex can't apply, highlighted. */
function FilterField({ value, onChange, inputRef, check, checking, id }: {
  value: string; onChange: (v: string) => void; inputRef: React.RefObject<HTMLTextAreaElement | null>; check: GithubCheck | null; checking: boolean; id: string;
}) {
  const bad = check && !check.ok ? check : null;
  const [a, part, b] = bad ? cut(value, bad.start, bad.end) : ['', '', ''];
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel htmlFor={id}>Filter</FieldLabel>
      {bad && part && (
        <div aria-hidden className="break-words rounded-md border border-[var(--theme-danger)] bg-[var(--theme-bg-base)] px-2 py-1 font-mono text-xs text-[var(--theme-text-primary)]">
          {a}<mark data-testid="filter-unsupported" className="border-b-2 border-[var(--theme-danger)] bg-[color-mix(in_srgb,var(--theme-danger)_18%,transparent)] px-px text-[var(--theme-danger)]">{part}</mark>{b}
        </div>
      )}
      <textarea ref={inputRef} id={id} value={value} rows={2} spellCheck={false} placeholder={'track:"Support / TMA" -priority:P4'} aria-invalid={!!bad}
        onChange={(e) => onChange(e.target.value)}
        className={cn('w-full resize-y rounded-md border bg-[var(--theme-bg-base)] px-2.5 py-1.5 font-mono text-xs text-[var(--theme-text-primary)] focus:border-[var(--theme-accent)] focus:outline-none', bad ? 'border-[var(--theme-danger)]' : 'border-[var(--theme-border-input)]')} />
      {bad ? (
        <Hint tone="danger">{bad.message || `Fleex can't apply ${bad.part}.`} Remove the highlighted part to save.</Hint>
      ) : check?.ok ? (
        <Hint>{checking ? <span className="inline-flex items-center gap-1"><Spinner size={10} />{matchText(value, check.count)}</span> : matchText(value, check.count)}</Hint>
      ) : checking ? <span className="inline-flex items-center gap-1 text-xs text-[var(--theme-text-muted)]"><Spinner size={10} />Counting the issues that match…</span> : null}
      <Hint>Same syntax as the filter bar of a GitHub Project. Fleex applies it at every pull.</Hint>
    </div>
  );
}

const LINE_TONE = { ok: 'text-[var(--theme-success)]', muted: 'text-[var(--theme-text-muted)]', warn: 'text-[var(--theme-warning)]', danger: 'text-[var(--theme-danger)]' } as const;
function PullLine({ r, onOpenTicket }: { r: GithubLogRow; onOpenTicket: (ticketId: string) => void }) {
  const l = logLine(r);
  return (
    <li className="grid grid-cols-[44px_16px_minmax(0,1fr)] items-baseline gap-2 border-b border-[var(--theme-border)] py-1.5 text-xs last:border-b-0">
      <span className="font-mono text-[11px] text-[var(--theme-text-muted)]">{callTime(r.at)}</span>
      <span className={cn('text-center font-bold', LINE_TONE[l.tone])} aria-hidden>{l.mark}</span>
      <span className="min-w-0 break-words text-[var(--theme-text-primary)]">
        {l.label}
        {l.ref && <> {r.ticketId ? <button type="button" className="text-[var(--theme-accent)] underline underline-offset-2" onClick={() => onOpenTicket(r.ticketId!)}>{l.ref}</button> : l.ref}</>}
        {l.issue && <> {l.join === 'from' && l.ref ? 'from ' : l.ref ? '· ' : ''}<span className="font-mono">{l.issue}</span></>}
        {l.detail && <> · {l.detail}</>}
      </span>
    </li>
  );
}

function NameField({ m, onPatch }: { m: GithubIntakeSpec; onPatch: (patch: Partial<MachineSpec>) => void }) {
  const [draft, setDraft] = useState(m.name ?? '');
  useEffect(() => setDraft(m.name ?? ''), [m.name]);
  const commit = () => { const name = draft.trim().slice(0, 40); if (name !== (m.name ?? '')) onPatch({ name } as Partial<MachineSpec>); };
  return <Input id={`fx-${m.id}-name`} label="Name" value={draft} placeholder="GitHub Intake" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
