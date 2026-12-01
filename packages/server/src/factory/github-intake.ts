/**
 * The GitHub Intakes of the floor (#864): a dock that reads the issues of a GitHub Project satisfying its filter and
 * creates a ticket for each one that entered the filter since its last pull and has none yet. The ticket is born on
 * the dock and released at once, as at a webhook.
 *
 * - A pull compares what matches now (`M`) to what matched at the last successful pull (`known`): only the difference
 *   is imported (RG-3, D4). An issue that already has a ticket anywhere (any origin, archived or not) is skipped (RG-5).
 * - Until it is started (Save and start), a station pulls nothing; "New issues only" takes `known := M` and creates
 *   nothing, "Import existing" creates a ticket for every issue of `M` without one, by batches (RG-4).
 * - Changing the Project or the filter takes `known` again, importing nothing (S3).
 * - Its state, log and counters are kept apart from the layout (`GithubStorePort`).
 */
import { randomUUID } from 'node:crypto';
import { matches, parseFilter, type ProjectField } from './github-filter.js';
import { GithubError, type DownloadedFile, type GithubProjectPort, type ProjectInfo, type ProjectIssue } from './github-project.port.js';
import type { GithubLogKind, GithubLogRow, GithubStateRow, GithubStorePort } from './github-store.port.js';
import { fileName, fileUrls, issueDescription, issueTags, issueTitle, parseProjectUrl, type FileOutcome } from './github-ticket.js';
import type { GithubIntakeSpec, GithubIntakeView, GithubProjectRef } from './types.js';

export const CONFIRM_AT = 25, IMPORT_LIMIT = 500, BATCH = 20;
export const MAX_FILE_BYTES = 100 * 1024 * 1024, MAX_FILES = 50;
const SCAN_MS = 15_000;
const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS, LOG_DAYS = 7;
/** How long GitHub is left alone when it limits calls without saying until when. */
const RATE_WAIT_MS = 15 * 60_000;
/** A claim still empty after this long was left by a creation that died: it is taken over. */
const CLAIM_STALE_MS = 10 * 60_000;

type LinkedTicket = { toDTO(): { id: string; displayId: number; links?: readonly { type: string; ref: string | null }[] | null } };
/** Archived tickets are read by pages of this size, until one comes back empty. */
export const ARCHIVED_PAGE = 1000;

/**
 * Every issue a ticket already has (RG-5), by its key lowercased (S6): active tickets and archived ones, as a closed
 * or archived ticket still has its issue (D5). Archived tickets are paged until a page comes back empty, never read in
 * one call: Supabase (PostgREST) caps a response at `max-rows` without saying so, and an issue linked by hand would
 * then get a second ticket.
 */
export async function linkedGithubIssues(tickets: {
  getAllTickets(): Promise<readonly LinkedTicket[]>;
  getArchivedTickets(boardId?: string, limit?: number, offset?: number): Promise<readonly LinkedTicket[]>;
}): Promise<Map<string, { id: string; displayId: number }>> {
  const out = new Map<string, { id: string; displayId: number }>();
  const add = (list: readonly LinkedTicket[]) => {
    for (const e of list) { const t = e.toDTO(); for (const l of t.links ?? []) if (l.type === 'github_issue' && l.ref) out.set(l.ref.toLowerCase(), { id: t.id, displayId: t.displayId }); }
  };
  add(await tickets.getAllTickets());
  for (let offset = 0; ;) {
    const page = await tickets.getArchivedTickets(undefined, ARCHIVED_PAGE, offset);
    if (!page.length) break;
    add(page);
    offset += page.length;
  }
  return out;
}

const hourOf = (ms: number) => new Date(ms).toISOString().slice(0, 13);
/** What `known` was read for: the Project and the filter, as saved. */
export const configKey = (s: GithubIntakeSpec): string => (s.project ? `${s.project.ownerType}:${s.project.owner.toLowerCase()}/${s.project.number}|${s.filter ?? ''}` : '');

/** A refused action (start, import, pull now): its HTTP status, why, and what the page needs to say it. */
export class GithubIntakeError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export interface GithubTicketInput {
  boardId: string; title: string; description: string; type?: string; priority?: string; tags: string[];
  issue: { key: string; number: number; url: string };
  /** The repository to attach, when Fleex knows it (T6). */
  repo: string | null;
  actorName: string;
}

export interface GithubIntakeDeps {
  store: GithubStorePort;
  github: GithubProjectPort;
  floorId(): string;
  /** The GitHub Intakes of the floor, as the layout has them; empty until the floor is loaded. */
  intakes(): GithubIntakeSpec[];
  /** Every ticket linked to a GitHub issue, archived or not, by its `owner/name#n` in lower case (RG-5, S6). */
  linkedIssues(): Promise<Map<string, { id: string; displayId: number }>>;
  /** A ticket's number; null once it is deleted. */
  ticketNumber(ticketId: string): Promise<number | null>;
  /** The repositories Fleex knows (`org/name`). */
  knownRepos(): string[];
  boardExists(boardId: string): Promise<boolean>;
  createTicket(input: GithubTicketInput): Promise<{ id: string; displayId: number }>;
  /** Hand the ticket over on the dock; without a machine, to Inbound. */
  transfer(ticketId: string, machineId?: string): Promise<void>;
  saveFile(file: DownloadedFile): Promise<{ id: string }>;
  logger: { warn(msg: string, meta?: Record<string, unknown>): void };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

type Outcome = 'created' | 'skipped' | 'failed' | 'busy';
interface ImportRun { total: number; done: number; failed: number; created: number; stop: boolean; waiting: boolean }

export class GithubIntakeService {
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private states = new Map<string, GithubStateRow>();
  private stats = new Map<string, Map<string, { created: number; skipped: number }>>();
  private readonly busy = new Set<string>();
  private readonly imports = new Map<string, ImportRun>();
  private loading: Promise<void> | null = null;
  private lastSweep = 0;

  constructor(private readonly deps: GithubIntakeDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Read the states and the counters of the last 24 hours. An import cut by a stop of the server is said so (RG-4). */
  load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const [states, stats] = await Promise.all([this.deps.store.listGithubStates(this.deps.floorId()), this.deps.store.listGithubStats(hourOf(this.now() - DAY_MS))]);
        this.states = new Map(states.map((s) => [s.machineId, s]));
        for (const s of stats) { if (!this.stats.has(s.machineId)) this.stats.set(s.machineId, new Map()); this.stats.get(s.machineId)!.set(s.hour, { created: s.created, skipped: s.skipped }); }
        for (const s of states) if (s.importTotal !== null) {
          await this.log(s.machineId, 'import', `Import interrupted by a server restart · ${s.importDone} / ${s.importTotal} created`);
          await this.save({ ...s, importTotal: null, importDone: 0, importFailed: 0 });
        }
      })().catch((e) => { this.loading = null; throw e; });
    }
    return this.loading;
  }

  start(active: () => boolean): void {
    if (this.timer) return;
    this.timer = setInterval(() => { if (active()) void this.tick().catch((e) => this.deps.logger.warn('Factory: GitHub Intakes tick failed', { error: String(e) })); }, SCAN_MS);
    this.timer.unref?.();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; for (const r of this.imports.values()) r.stop = true; }

  // ---------- what the page is told ----------

  view(machineId: string): GithubIntakeView {
    const s = this.states.get(machineId), spec = this.spec(machineId), imp = this.imports.get(machineId);
    const since = hourOf(this.now() - DAY_MS + HOUR_MS);
    let created = 0, skipped = 0;
    for (const [hour, c] of this.stats.get(machineId) ?? []) if (hour >= since) { created += c.created; skipped += c.skipped; }
    const started = !!s?.startedAt;
    const limited = s?.rateLimitedUntil && Date.parse(s.rateLimitedUntil) > this.now() ? s.rateLimitedUntil : null;
    return {
      started, lastPullAt: s?.lastPullAt ?? null, lastPullOk: s?.lastPullOk ?? null, lastError: s?.lastError ?? null,
      rateLimitedUntil: limited,
      nextPullAt: started && spec && !spec.off && !imp ? (limited ?? new Date((s?.lastPullAt ? Date.parse(s.lastPullAt) : this.now()) + (spec.everySec ?? 300) * 1000).toISOString()) : null,
      pulling: this.busy.has(machineId) && !imp,
      created24h: created, skipped24h: skipped,
      import: imp ? { total: imp.total, done: imp.done, failed: imp.failed, waiting: imp.waiting } : null,
    };
  }

  async pulls(machineId: string): Promise<{ log: Omit<GithubLogRow, 'machineId'>[]; view: GithubIntakeView }> {
    await this.load();
    const rows = await this.deps.store.listGithubLog(machineId, new Date(this.now() - LOG_DAYS * DAY_MS).toISOString());
    return { log: rows.map(({ machineId: _m, ...r }) => r), view: this.view(machineId) };
  }

  // ---------- the popup: prefill and check ----------

  /** A pasted Project or view URL (RG-1): the Project, and the view's filter when it is one. Nothing is saved. */
  async prefill(url: string): Promise<{ project: GithubProjectRef & { title: string }; filter: string | null; from: 'view' | 'project'; filterUnreadable: boolean }> {
    const parsed = parseProjectUrl(url);
    if (!parsed) throw new GithubIntakeError(400, "This isn't a GitHub Project link.", { code: 'not_project' });
    const ref: GithubProjectRef = { ownerType: parsed.ownerType, owner: parsed.owner, number: parsed.number };
    const info = await this.project(ref);
    const project = { ...ref, owner: info.owner, title: info.title };
    if (parsed.view === null) return { project, filter: null, from: 'project', filterUnreadable: false };
    /* what the page showed wins over what the view saved (S1) */
    if (parsed.filterQuery !== null) return { project, filter: parsed.filterQuery, from: 'view', filterUnreadable: false };
    const filter = await this.deps.github.viewFilter(ref, parsed.view).catch(() => null);
    return filter === null ? { project, filter: null, from: 'view', filterUnreadable: true } : { project, filter, from: 'view', filterUnreadable: false };
  }

  /** How many issues a filter takes now, or the part Fleex cannot apply (RG-2). */
  async check(ref: GithubProjectRef, filter: string): Promise<{ ok: true; count: number } | { ok: false; message: string; part: string; start: number; end: number }> {
    const info = await this.project(ref);
    const parsed = parseFilter(filter ?? '', info.fields);
    if (!parsed.ok) return parsed;
    const issues = await this.issues(info.id, filter);
    return { ok: true, count: issues.filter((i) => matches(subject(i), parsed.terms, info.fields)).length };
  }

  // ---------- start, import, pull now ----------

  /** What "Where do you start?" and "Import existing…" show: how many issues match, and how many have no ticket. */
  async preview(machineId: string): Promise<{ matching: number; withoutTicket: number; withTicket: number; confirmAt: number; limit: number }> {
    const spec = this.ready(machineId);
    const m = await this.matching(spec), linked = await this.deps.linkedIssues();
    const without = m.filter((i) => !linked.has(i.key.toLowerCase())).length;
    return { matching: m.length, withoutTicket: without, withTicket: m.length - without, confirmAt: CONFIRM_AT, limit: IMPORT_LIMIT };
  }

  /** Save and start (P1-8): "New issues only" takes what matches now as known and creates nothing; "Import" imports it. */
  async begin(machineId: string, mode: 'new' | 'import'): Promise<{ started: true; import?: { total: number } }> {
    const spec = this.ready(machineId);
    if (mode === 'import') return { started: true, import: await this.importExisting(machineId) };
    await this.load();
    const m = await this.matching(spec), now = new Date(this.now()).toISOString();
    await this.save({ ...this.state(machineId), known: m.map((i) => i.key.toLowerCase()), configKey: configKey(spec), startedAt: this.state(machineId).startedAt ?? now, lastPullAt: now, lastPullOk: true, lastError: null });
    return { started: true };
  }

  /** Import existing (RG-4): a ticket for every matching issue without one, by batches of 20, in the background. */
  async importExisting(machineId: string): Promise<{ total: number }> {
    const spec = this.ready(machineId);
    await this.load();
    if (this.imports.has(machineId)) throw new GithubIntakeError(409, 'An import is already running.');
    this.limited(machineId);
    const m = await this.matching(spec), linked = await this.deps.linkedIssues();
    const todo = m.filter((i) => !linked.has(i.key.toLowerCase())).sort(byNumber);
    if (todo.length > IMPORT_LIMIT) throw new GithubIntakeError(400, `${todo.length} issues match: too many to import at once. Narrow the filter.`, { code: 'too_many', count: todo.length });
    const now = new Date(this.now()).toISOString(), before = this.state(machineId);
    /* what is not created by the end of the import is not imported by a pull either: Import existing takes it again (S7) */
    await this.save({ ...before, known: m.map((i) => i.key.toLowerCase()), configKey: configKey(spec), startedAt: before.startedAt ?? now, importTotal: todo.length, importDone: 0, importFailed: 0 });
    if (!todo.length) { await this.save({ ...this.state(machineId), importTotal: null }); return { total: 0 }; }
    const run: ImportRun = { total: todo.length, done: 0, failed: 0, created: 0, stop: false, waiting: false };
    this.imports.set(machineId, run);
    await this.log(machineId, 'import', `Import started · ${todo.length} issue${todo.length === 1 ? '' : 's'}`);
    void this.runImport(machineId, todo, run).catch((e) => this.deps.logger.warn('Factory: a GitHub import failed', { machineId, error: String(e) }));
    return { total: todo.length };
  }

  async stopImport(machineId: string): Promise<{ stopped: boolean }> {
    const run = this.imports.get(machineId);
    if (run) run.stop = true;
    return { stopped: !!run };
  }

  /** Pull now (also what the interval does). */
  async pullNow(machineId: string): Promise<{ created: number; skipped: number; failed: number; error: string | null }> {
    const spec = this.ready(machineId);
    await this.load();
    if (!this.state(machineId).startedAt) throw new GithubIntakeError(409, 'This station is not started: save it and choose where it starts.');
    if (this.imports.has(machineId)) throw new GithubIntakeError(409, 'An import is running: pulls wait for it.');
    this.limited(machineId);
    return this.pull(spec);
  }

  // ---------- the clock ----------

  /** Every 15 s: forget removed stations, take known again for a changed filter, pull what is due. */
  async tick(): Promise<void> {
    await this.load();
    const specs = this.deps.intakes(), ids = new Set(specs.map((s) => s.id));
    for (const id of [...this.states.keys()]) if (!ids.has(id) && !this.busy.has(id) && !this.imports.has(id)) {
      this.states.delete(id); this.stats.delete(id);
      await this.deps.store.deleteGithubMachine(id).catch((e) => this.deps.logger.warn('Factory: could not forget a removed GitHub Intake', { machineId: id, error: String(e) }));
    }
    if (this.now() - this.lastSweep > HOUR_MS) { this.lastSweep = this.now(); await this.deps.store.deleteGithubLogBefore(new Date(this.now() - LOG_DAYS * DAY_MS).toISOString()).catch(() => undefined); }
    for (const spec of specs) {
      const s = this.states.get(spec.id);
      if (!s?.startedAt || !spec.project || this.busy.has(spec.id) || this.imports.has(spec.id)) continue;
      if (s.rateLimitedUntil && Date.parse(s.rateLimitedUntil) > this.now()) continue;
      if (s.configKey !== configKey(spec)) { await this.rebase(spec); continue; }
      if (spec.off) continue;
      if (s.lastPullAt && this.now() - Date.parse(s.lastPullAt) < (spec.everySec ?? 300) * 1000) continue;
      await this.pull(spec);
    }
  }

  // ---------- inside ----------

  private spec(machineId: string): GithubIntakeSpec | null { return this.deps.intakes().find((m) => m.id === machineId) ?? null; }
  /** The station, with what it needs to read GitHub and create tickets; refused otherwise. */
  private ready(machineId: string): GithubIntakeSpec {
    const spec = this.spec(machineId);
    if (!spec) throw new GithubIntakeError(404, 'No GitHub Intake with this id on the floor');
    if (!spec.project) throw new GithubIntakeError(400, 'Choose a project first: paste its URL.');
    if (!spec.defaults?.boardId) throw new GithubIntakeError(400, 'Choose a board first.');
    return spec;
  }
  private limited(machineId: string): void {
    const until = this.states.get(machineId)?.rateLimitedUntil;
    if (until && Date.parse(until) > this.now()) throw new GithubIntakeError(409, `GitHub is limiting calls from this account. Next pull at ${until}.`, { code: 'rate', resetAt: until });
  }
  private state(machineId: string): GithubStateRow {
    return this.states.get(machineId) ?? {
      machineId, floorId: this.deps.floorId(), known: [], configKey: '', startedAt: null, lastPullAt: null, lastPullOk: null, lastError: null,
      rateLimitedUntil: null, importTotal: null, importDone: 0, importFailed: 0, updatedAt: new Date(this.now()).toISOString(),
    };
  }
  private async save(row: GithubStateRow): Promise<void> {
    const next = { ...row, updatedAt: new Date(this.now()).toISOString() };
    this.states.set(row.machineId, next);
    await this.deps.store.saveGithubState(next);
  }

  /** A call to GitHub, its failures told as the page says them (auth, inaccessible, rate) with the account when known. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) {
      if (e instanceof GithubError && (e.code === 'auth' || e.code === 'inaccessible') && !e.extra.login) {
        const login = await this.deps.github.login().catch(() => null);
        if (login) throw new GithubError(e.code, e.code === 'inaccessible' ? `${e.message} (read as ${login})` : e.message, { ...e.extra, login });
      }
      throw e;
    }
  }
  private project(ref: GithubProjectRef): Promise<ProjectInfo> { return this.call(() => this.deps.github.project(ref)); }

  /**
   * The issues a filter may take: GitHub applies it first (a Project of a thousand items is ten slow pages read whole,
   * against one when filtered), then `matches` stays the judge. Should GitHub refuse the filter, the whole Project is read.
   */
  private async issues(projectId: string, filter: string | null | undefined): Promise<ProjectIssue[]> {
    const query = filter?.trim();
    if (query) {
      try { return await this.call(() => this.deps.github.issues(projectId, query)); } catch (e) {
        if (!(e instanceof GithubError) || e.code !== 'other') throw e;
      }
    }
    return this.call(() => this.deps.github.issues(projectId));
  }

  /** `M`: the issues of the Project that satisfy the filter now. A filter that no longer reads fails (RG-2). */
  private async matching(spec: GithubIntakeSpec): Promise<ProjectIssue[]> {
    const info = await this.project(spec.project!);
    const parsed = parseFilter(spec.filter ?? '', info.fields);
    if (!parsed.ok) {
      const field = /^No field "(.+)"/.exec(parsed.message)?.[1];
      throw new GithubError('other', field ? `The filter uses "${field}", which this project no longer has.` : parsed.message);
    }
    const issues = await this.issues(info.id, spec.filter);
    return issues.filter((i) => matches(subject(i), parsed.terms, info.fields));
  }

  /** The Project or the filter changed: what matches now is taken as known, and stays in GitHub (S3). */
  private async rebase(spec: GithubIntakeSpec): Promise<void> {
    this.busy.add(spec.id);
    try {
      const m = await this.matching(spec);
      await this.save({ ...this.state(spec.id), known: m.map((i) => i.key.toLowerCase()), configKey: configKey(spec), lastError: null, lastPullOk: true, lastPullAt: new Date(this.now()).toISOString() });
      await this.log(spec.id, 'filter', `Filter changed · ${m.length} issue${m.length === 1 ? '' : 's'} match now, kept in GitHub`);
    } catch (e) { await this.failed(spec.id, e); } finally { this.busy.delete(spec.id); }
  }

  /** A pull (RG-3): what entered the filter since the last one becomes a ticket, unless it has one. */
  private async pull(spec: GithubIntakeSpec): Promise<{ created: number; skipped: number; failed: number; error: string | null }> {
    const out = { created: 0, skipped: 0, failed: 0, error: null as string | null };
    if (this.busy.has(spec.id)) return out;
    /* the Project or the filter changed since known was taken (Pull now before the clock saw it): rebase, import nothing (S3) */
    if (this.state(spec.id).configKey !== configKey(spec)) { await this.rebase(spec); return out; }
    this.busy.add(spec.id);
    const before = this.state(spec.id), known = new Set(before.known), done = new Set<string>();
    try {
      if (!(await this.deps.boardExists(spec.defaults?.boardId ?? ''))) throw new GithubError('other', "This station's board no longer exists: choose another one.");
      const m = await this.matching(spec);
      const candidates = m.filter((i) => !known.has(i.key.toLowerCase())).sort(byNumber);
      const linked = candidates.length ? await this.deps.linkedIssues() : new Map();
      const left = new Set<string>();
      for (const issue of candidates) {
        const r = await this.createOne(spec, issue, linked);
        if (r === 'failed' || r === 'busy') { left.add(issue.key.toLowerCase()); if (r === 'failed') out.failed++; continue; }
        done.add(issue.key.toLowerCase());
        if (r === 'created') out.created++; else out.skipped++;
      }
      /* what failed is tried again at the next pull: it stays out of known (RG-3, 4) */
      await this.save({ ...this.state(spec.id), known: m.map((i) => i.key.toLowerCase()).filter((k) => !left.has(k)), configKey: configKey(spec), lastPullAt: new Date(this.now()).toISOString(), lastPullOk: true, lastError: null, rateLimitedUntil: null });
      if (!out.created && !out.skipped && !out.failed) await this.log(spec.id, 'empty', null);
    } catch (e) {
      out.error = e instanceof Error ? e.message : String(e);
      /* what was done before GitHub stopped answering is not done twice */
      if (done.size) this.states.set(spec.id, { ...this.state(spec.id), known: [...new Set([...known, ...done])] });
      await this.failed(spec.id, e);
    } finally { this.busy.delete(spec.id); }
    return out;
  }

  /** A pull that failed: why, on the dock; known is kept; a rate limit waits until GitHub says (RG-8). */
  private async failed(machineId: string, e: unknown): Promise<void> {
    const now = this.now(), s = this.state(machineId);
    if (e instanceof GithubError && e.code === 'rate') {
      const until = e.extra.resetAt && Date.parse(e.extra.resetAt) > now ? e.extra.resetAt : new Date(now + RATE_WAIT_MS).toISOString();
      await this.save({ ...s, rateLimitedUntil: until, lastPullAt: new Date(now).toISOString() });
      await this.log(machineId, 'error', 'GitHub is limiting calls from this account');
      return;
    }
    const reason = describe(e);
    this.deps.logger.warn('Factory: a GitHub Intake could not be pulled', { machineId, error: reason });
    await this.save({ ...s, lastPullAt: new Date(now).toISOString(), lastPullOk: false, lastError: reason });
    await this.log(machineId, 'error', reason);
  }

  private async runImport(machineId: string, todo: ProjectIssue[], run: ImportRun): Promise<void> {
    let stopped = false;
    try {
      const linked = await this.deps.linkedIssues();
      for (let i = 0; i < todo.length; i += BATCH) {
        if (run.stop) { stopped = true; break; }
        const spec = this.spec(machineId);
        if (!spec) { stopped = true; break; }
        for (const issue of todo.slice(i, i + BATCH)) {
          for (;;) {
            try {
              const r = await this.createOne(spec, issue, linked);
              if (r === 'failed' || r === 'busy') run.failed++; else { run.done++; if (r === 'created') run.created++; }
              break;
            } catch (e) {
              if (!(e instanceof GithubError && e.code === 'rate')) throw e;
              /* GitHub limits calls: the import waits, then goes on by itself (RG-8) */
              await this.failed(machineId, e);
              run.waiting = true;
              await this.sleep(Math.max(1000, Date.parse(this.state(machineId).rateLimitedUntil ?? '') - this.now()));
              run.waiting = false;
              if (run.stop) break;
            }
          }
          if (run.stop) break;
        }
        await this.save({ ...this.state(machineId), importDone: run.done, importFailed: run.failed });
      }
      if (run.stop) stopped = true;
    } finally {
      this.imports.delete(machineId);
      const spec = this.spec(machineId);
      let known = this.state(machineId).known;
      /* what matches by the end is known, so that the next pull does not take again what the import just did */
      if (!stopped && spec) known = (await this.matching(spec).catch(() => null))?.map((i) => i.key.toLowerCase()) ?? known;
      await this.save({ ...this.state(machineId), known, importTotal: null, importDone: 0, importFailed: 0, lastPullAt: new Date(this.now()).toISOString() });
      await this.log(machineId, 'import', stopped
        ? `Import stopped · ${run.created} / ${run.total} created`
        : `Import finished · ${run.created} created${run.failed ? `, ${run.failed} failed` : ''}`);
    }
  }

  /**
   * One issue: skipped when a ticket already has it (RG-5), else claimed (one creation per issue, whichever intake or
   * server sees it first), then created with its thread and its files. Throws only when GitHub limits calls.
   */
  private async createOne(spec: GithubIntakeSpec, issue: ProjectIssue, linked: Map<string, { id: string; displayId: number }>): Promise<Outcome> {
    const key = issue.key.toLowerCase(), at = new Date(this.now()).toISOString();
    const has = linked.get(key);
    if (has) { await this.skipped(spec.id, issue, has); return 'skipped'; }
    if (!(await this.deps.store.claimGithubIssue(key, spec.id, at))) {
      const claim = await this.deps.store.getGithubClaim(key);
      if (claim && claim.ticketId) {
        const n = await this.deps.ticketNumber(claim.ticketId);
        if (n !== null) { await this.skipped(spec.id, issue, { id: claim.ticketId, displayId: n }); linked.set(key, { id: claim.ticketId, displayId: n }); return 'skipped'; }
        /* its ticket was deleted: the issue is free again (D5) */
        if (!(await this.deps.store.swapGithubClaim(key, claim.ticketId, '', at))) return 'busy';
      } else if (claim) {
        /* another creation is in progress; one that died long ago is taken over */
        if (this.now() - Date.parse(claim.createdAt) < CLAIM_STALE_MS || !(await this.deps.store.swapGithubClaim(key, '', '', at))) return 'busy';
      } else if (!(await this.deps.store.claimGithubIssue(key, spec.id, at))) return 'busy';
    }
    let ticket: { id: string; displayId: number };
    let files: Map<string, FileOutcome>, repoKnown: boolean;
    try {
      const thread = await this.call(() => this.deps.github.thread(issue.repository, issue.number));
      files = await this.copyFiles([thread.body, ...thread.comments.filter((c) => !c.minimized).map((c) => c.body)]);
      repoKnown = this.deps.knownRepos().some((r) => r.toLowerCase() === issue.repository.toLowerCase());
      ticket = await this.deps.createTicket({
        boardId: spec.defaults!.boardId!, title: issueTitle(issue.title),
        description: issueDescription({ issue, thread, importedAt: at, repoKnown, files }),
        ...(spec.defaults?.type ? { type: spec.defaults.type } : {}), ...(spec.defaults?.priority ? { priority: spec.defaults.priority } : {}),
        tags: issueTags(issue, spec.slug ?? 'github-intake'),
        issue: { key: issue.key, number: issue.number, url: issue.url }, repo: repoKnown ? issue.repository : null,
        actorName: `GitHub Intake · ${spec.name || 'GitHub Intake'}`,
      });
    } catch (e) {
      await this.deps.store.releaseGithubClaim(key).catch(() => undefined);
      if (e instanceof GithubError && e.code === 'rate') throw e;
      this.deps.logger.warn('Factory: a GitHub Intake could not create a ticket', { machineId: spec.id, issue: issue.key, error: String(e) });
      await this.log(spec.id, 'failed', describe(e), { issue });
      return 'failed';
    }
    await this.deps.store.swapGithubClaim(key, '', ticket.id, at)
      .catch((e) => this.deps.logger.warn('Factory: a GitHub Intake could not remember the ticket of an issue', { issue: issue.key, error: String(e) }));
    linked.set(key, ticket);
    try { await this.deps.transfer(ticket.id, spec.id); } catch {
      await this.deps.transfer(ticket.id).catch((e) => this.deps.logger.warn('Factory: a GitHub Intake ticket could not be handed over', { ticketId: ticket.id, error: String(e) }));
    }
    const notCopied = [...files.values()].filter((o): o is { failed: string; name: string } => 'failed' in o);
    if (notCopied.length) await this.log(spec.id, 'files', notCopied.map((o) => `${o.name} (${o.failed})`).join('; '), { issue, ticket });
    if (!repoKnown) await this.log(spec.id, 'norepo', null, { issue, ticket });
    if (!notCopied.length && repoKnown) await this.log(spec.id, 'created', null, { issue, ticket });
    await this.count(spec.id, 'created');
    return 'created';
  }

  private async skipped(machineId: string, issue: ProjectIssue, ticket: { id: string; displayId: number }): Promise<void> {
    await this.log(machineId, 'skipped', null, { issue, ticket });
    await this.count(machineId, 'skipped');
  }

  /** The files GitHub hosts that the texts cite (RG-7.4): copied into Fleex, 50 at most, 100 MB each. */
  private async copyFiles(texts: string[]): Promise<Map<string, FileOutcome>> {
    const all = texts.join('\n'), out = new Map<string, FileOutcome>();
    for (const [i, url] of fileUrls(all).entries()) {
      const name = fileName(all, url);
      if (i >= MAX_FILES) { out.set(url, { failed: `more than ${MAX_FILES} files`, name }); continue; }
      try {
        const f = await this.deps.github.download(url, MAX_FILE_BYTES);
        const { id } = await this.deps.saveFile({ ...f, name: f.name || name });
        out.set(url, { id, name: f.name || name, size: f.bytes.length });
      } catch (e) {
        if (e instanceof GithubError && e.code === 'rate') throw e;
        out.set(url, { failed: describe(e), name });
      }
    }
    return out;
  }

  private async count(machineId: string, what: 'created' | 'skipped'): Promise<void> {
    const hour = hourOf(this.now()), byHour = this.stats.get(machineId) ?? new Map<string, { created: number; skipped: number }>();
    const c = byHour.get(hour) ?? { created: 0, skipped: 0 };
    c[what]++; byHour.set(hour, c); this.stats.set(machineId, byHour);
    for (const h of byHour.keys()) if (h < hourOf(this.now() - DAY_MS)) byHour.delete(h);
    await this.deps.store.saveGithubStat({ machineId, hour, created: c.created, skipped: c.skipped }).catch((e) => this.deps.logger.warn('Factory: could not count a GitHub Intake ticket', { machineId, error: String(e) }));
  }

  private latest = new Map<string, GithubLogRow>();
  /** A line in the log; pulls with nothing new in a row, or the same failure again, are one line (RG-9). */
  private async log(machineId: string, kind: GithubLogKind, text: string | null, about: { issue?: ProjectIssue; ticket?: { id: string; displayId: number } } = {}): Promise<void> {
    const at = new Date(this.now()).toISOString(), last = this.latest.get(machineId);
    let row: GithubLogRow;
    if (last && (kind === 'empty' || kind === 'error') && last.kind === kind && last.text === text) row = { ...last, at, repeat: last.repeat + 1 };
    else row = { id: randomUUID(), machineId, at, kind, text, ticketId: about.ticket?.id ?? null, ticketDisplayId: about.ticket?.displayId ?? null, issueKey: about.issue?.key ?? null, issueTitle: about.issue?.title ?? null, repeat: 1 };
    this.latest.set(machineId, row);
    await this.deps.store.saveGithubLog(row).catch((e) => this.deps.logger.warn('Factory: could not log a GitHub Intake line', { machineId, error: String(e) }));
  }
}

const byNumber = (a: ProjectIssue, b: ProjectIssue): number => a.number - b.number || a.key.localeCompare(b.key);

/** An issue as the filter reads it. */
export function subject(i: ProjectIssue): Parameters<typeof matches>[0] {
  return {
    state: i.state, labels: i.labels, assignees: i.assignees, milestone: i.milestone, repository: i.repository, issueType: i.issueType,
    fields: Object.fromEntries(i.fields.map((f) => [f.field, f.value])),
  };
}

/** Why something failed, in a few words, with what to run when it is the authentication. */
function describe(e: unknown): string {
  if (e instanceof GithubError && e.extra.command) return `${e.message} Run: ${e.extra.command}`;
  return (e instanceof Error ? e.message : String(e)).slice(0, 300);
}

export type { ProjectField };
