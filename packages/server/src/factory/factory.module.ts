import type { TicketStatus } from '@fleex/shared';
import type { ConfigPort } from '../application/ports/config.port.js';
import { isFactoryEnabled } from '../application/ports/config.port.js';
import type { TicketStorePort } from '../application/ports/ticket-store.port.js';
import type { SkillStorePort } from '../application/ports/skill-store.port.js';
import type { PersonaStorePort } from '../application/ports/persona-store.port.js';
import type { AgentEventStorePort } from '../application/ports/agent-event-store.port.js';
import type { ExecuteAgentUseCase } from '../application/use-cases/execute-agent.js';
import type { RunPanelUseCase } from '../application/use-cases/run-panel.js';
import type { ApplyTicketMutationUseCase } from '../application/use-cases/apply-ticket-mutation.js';
import type { TicketPriority, TicketType } from '@fleex/shared';
import { WebhookService } from './webhooks.js';
import type { WebhookStorePort } from './webhook-store.port.js';
import { GithubIntakeService, linkedGithubIssues } from './github-intake.js';
import type { GithubStorePort } from './github-store.port.js';
import type { DownloadedFile, GithubProjectPort } from './github-project.port.js';
import type { SubmitDeliverableUseCase } from '../application/use-cases/submit-deliverable.js';
import type { PostCommentUseCase } from '../application/use-cases/post-comment.js';
import type { CreateTicketUseCase } from '../application/use-cases/create-ticket.js';
import { SchedulerService } from './scheduler.js';
import type { SchedulerStorePort } from './factory-store.port.js';
import type { EventBus } from '../application/event-bus.js';
import type { TicketGroupStorePort } from '../application/ports/ticket-group-store.port.js';
import { TicketGroupEntity } from '../domain/entities/ticket-group.entity.js';
import type { SplitWrites } from './split.js';
import { lotBrief, LOT_SCHEMA, type LotMember } from './lots.js';
import type { LotStorePort } from './factory-store.port.js';
import { AgentStepExecutor } from '../application/services/step-executors/agent-step-executor.js';
import { SkillStepExecutor } from '../application/services/step-executors/skill-step-executor.js';
import { PanelStepExecutor } from '../application/services/step-executors/panel-step-executor.js';
import type { FactoryStorePort } from './factory-store.port.js';
import { FactoryEngine, FactoryError, type FactoryPeers, type FactorySnapshot, type OtherFloors } from './engine.js';
import { needs } from './operate.js';
import { FactoryFeed, type FactoryPatch } from './factory-feed.js';
import { StationRunner } from './station-runner.js';
import { IntakePuller } from './intake-puller.js';
import type { MailSourcePort } from './mail-source.port.js';
import { runScript, normaliseScript, type ScriptContext, type Shell } from './script-runner.js';
import { runJev, type JevVisit } from './jev-runner.js';
import type { JevPort } from './jev.port.js';
import type { JevSources } from './jev.js';
import type { ItemRunTarget } from './station-runner.js';
import type { CommentStorePort } from '../application/ports/comment-store.port.js';
import type { DeliverableStorePort } from '../application/ports/deliverable-store.port.js';
import { buildTicketWorkspaceId } from '@fleex/shared';
import { basename } from 'node:path';
import { computeStats, type ExecutionCost, type FactoryStats } from './stats.js';
import { planRunRepair, type RepairMachine, type RunRepairPlan } from './run-repair.js';
import { DEFAULT_FLOOR_ID, FLOOR_COLORS, type ExitLog, type FactoryFloorInfo, type FactoryFloorRow, type FactoryFloorSummary, type FactoryItemRow, type FactorySettings, type FactoryTicketInfo, type StationSpec, type ChiefFeatures } from './types.js';
import { randomUUID } from 'node:crypto';
import type { PrRead } from './engine.js';
import type { PrCiDetail, PrCiSummary } from '@fleex/shared';
import { parsePRRef, type ParsedPRRef } from '../domain/services/pr-ref.js';
import { itemEnv } from './item-env.js';
import type { StationRunResult } from './station-runner.js';
import type { CommentPostedEvent } from '../domain/events.js';
import { ChiefService, type ChiefFloor, type TrialScore } from './chief.js';
import type { ChiefStorePort } from './factory-store.port.js';

/** What a person launches by hand from a ticket's thread. A workflow is not one: a ticket on the floor cannot run any. */
const LAUNCHES = ['agent', 'skill', 'panel'];

const DAY_MS = 86_400_000;
/* a minute: the page asks every minute, and the stats span days */
const STATS_TTL_MS = 60_000;
/* a floor that could not be loaded is tried again after this, not at every tick */
const INIT_RETRY_MS = 30_000;
/* what GitHub said of a pull request is kept this long: the PR chips ask for the same ones */
const PR_CACHE_MS = 15_000;
/* merge states asked at once: one request each */
const PR_DETAIL_CONCURRENCY = 4;
/* what changes a ticket as the floor sees it: its type, priority, status, tags, flags, or its removal */
const TICKET_EVENTS = ['ticket.updated', 'ticket.moved', 'ticket.blocked', 'ticket.unblocked', 'ticket.favorited', 'ticket.unfavorited', 'ticket.deleted'] as const;

export interface FactoryModuleDeps {
  /** Null on a storage driver the Factory does not support: the module is then absent. */
  store: FactoryStorePort | null;
  config: ConfigPort;
  ticketStore: TicketStorePort;
  skillStore: SkillStorePort;
  personaStore: PersonaStorePort;
  agentEventStore: AgentEventStorePort;
  executeAgent: ExecuteAgentUseCase;
  runPanel: RunPanelUseCase;
  applyTicketMutation: ApplyTicketMutationUseCase;
  submitDeliverable: SubmitDeliverableUseCase;
  postComment: PostCommentUseCase;
  eventBus: EventBus;
  /** What a Jev station, and a chief, read of a ticket beyond its fields: its thread and its deliverables. Without them those variables are empty, and a chief reads the ticket alone. */
  commentStore?: CommentStorePort;
  deliverableStore?: DeliverableStorePort;
  /** What asks Jev, and where its key is (Settings › Connectors). Without it Jev stations cannot run. */
  jev?: { port: JevPort; key(): Promise<string | null>; ready(): boolean };
  /** What a script station needs of the machine: a shell, and where a ticket's workspace and worktrees are. Without it script stations cannot run. */
  /** What a Set gantry's repository lines do: link one (with its worktree) or unlink one (and remove its worktree). Without it they write nothing. */
  repos?: { link(ticketId: string, ref: string): Promise<unknown>; unlink(ticketId: string, ref: string): Promise<unknown> };
  host?: { shell: Shell; exists(path: string): Promise<boolean>; workspacePath(workspaceId: string): string; workspaceRepoPath(workspaceId: string, repoName: string): string };
  logger: { warn(msg: string, meta?: Record<string, unknown>): void; info(msg: string, meta?: Record<string, unknown>): void };
  /** What reads pull requests on GitHub, as the PR chip does: the conditions of arms and tolls on them. Without it they never hold. */
  github?: { fetchPRCiSummaries(prs: ParsedPRRef[]): Promise<Map<string, PrCiSummary>>; fetchPRCiDetail(pr: ParsedPRRef): Promise<PrCiDetail | null> };
  /** Make sure a repository (`org/name`) can be read, cloning it if it never was; throws when it cannot. A Scheduler's run fails on it instead of running without its repository. */
  readRepository?(ref: string): Promise<void>;
  /** What creates the ticket a Scheduler's agent proposes. Without it (or without `schedulerStore`), Schedulers run nothing. */
  createTicket?: CreateTicketUseCase;
  /** Where Schedulers keep their state and history; the factory store when it implements it. */
  schedulerStore?: SchedulerStorePort | null;
  /** What reads the mailbox for the Gmail intakes (gogcli today). Without it they say they cannot be pulled. */
  mail?: MailSourcePort | null;
  /** What the webhooks keep outside the layout. Without it (or without `createTicket`), the floor has no working webhook. */
  webhookStore?: WebhookStorePort | null;
  /** What the GitHub Intakes keep outside the layout, and what reads GitHub for them. Without either, they pull nothing. */
  githubStore?: GithubStorePort | null;
  githubProjects?: GithubProjectPort | null;
  /** Where a GitHub Intake stores the files an issue cites (`/api/files/<id>`). */
  saveFile?(file: DownloadedFile): Promise<{ id: string }>;
  /** Where epics are kept: a splitter makes one of the tickets it creates. Without it (or without `createTicket`) splitters cannot run. */
  ticketGroupStore?: TicketGroupStorePort | null;
  /** Tells the pages watching tickets what was made outside a route (an epic, its members); set once the sockets are up. */
  broadcast?: (type: string, data: unknown) => void;
}

const day = (d: Date): string => d.toISOString().slice(0, 16).replace('T', ' ');
/** A ticket's comments as a Jev station reads them: those of the authors asked for, the latest ones, oldest first, a block each. */
export function pickThread(comments: { who: 'user' | 'agent'; name: string; at: Date; text: string }[], src: JevSources['thread']): string[] {
  const kept = comments.filter((c) => src.who === 'all' || (src.who === 'human') === (c.who === 'user')).sort((a, b) => a.at.getTime() - b.at.getTime());
  return (src.last > 0 ? kept.slice(-src.last) : []).map((c) => `${c.name} (${day(c.at)}):\n${c.text.trim()}`);
}
/** A ticket's deliverables as a Jev station reads them: of the type and status asked for, the latest ones. */
export function pickDeliverables(all: { type: string; title: string; content: string; status: string; at: number }[], src: JevSources['deliverables']): string {
  const kept = all.filter((d) => (!src.type || d.type === src.type) && (src.status === 'any' || d.status === src.status)).sort((a, b) => a.at - b.at);
  return (src.last > 0 ? kept.slice(-src.last) : []).map((d) => `${d.type} · ${d.title} (${d.status})\n${d.content.trim()}`).join('\n\n');
}
/** An item as a Jev station reads it: what its source said of it, its latest message, and its conversation as the thread. */
export function itemVisit(target: ItemRunTarget): JevVisit {
  const { item } = target, f = item.fields, list = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '');
  return {
    kind: 'item',
    vars: {
      'item.source': item.source, 'item.title': item.title, 'item.author': item.author, 'item.excerpt': item.excerpt, 'item.tags': item.tags.join(', '),
      'item.to': list(f['to']), 'item.cc': list(f['cc']), 'item.labels': list(f['labels']), 'item.attachments': f['attachment'] === true ? 'yes' : 'none',
      'item.body': target.body?.text ?? item.excerpt,
    },
    thread: (target.conversation ?? []).map((m) => `${m.from} (${m.at.slice(0, 16).replace('T', ' ')}):\n${m.text.trim()}`),
  };
}

/** Where a floor stands in its factory: which one it is, and what it asks of the whole. */
interface FloorSeat {
  floorId: string;
  /** What it is created with when it does not exist yet. */
  fresh?: { name: string; settings?: Partial<FactorySettings> };
  peers: FactoryPeers;
  enabled(): boolean;
  /** The whole factory loaded: what a webhook waits for before it answers. */
  ready(): Promise<void>;
  /** Runs changed floor: what each floor counted of them is counted again, on the floor they left as on this one. */
  historyMoved(): void;
  /** A gate was decided on this floor: what the chiefs learn from. */
  gateResolved?(e: { floorId: string; ticketId: string; machineId: string; outcome: string; reason: string; by: string | null }): void;
}

/** How many floors a factory may have: a rail, a stack and a list of them stay readable. */
export const MAX_FLOORS = 24;

/**
 * One floor of the factory, running: its engine, and what serves it (the live feed, the pulls of its intakes, its
 * Schedulers, its webhooks, its GitHub Intakes). A floor knows nothing of the others but what `FloorSeat` gives it.
 */
export class FactoryFloor {
  readonly engine: FactoryEngine;
  readonly store: FactoryStorePort;
  private initPromise: Promise<void> | null = null;
  loaded = false;
  private readonly feed = new FactoryFeed();
  readonly puller: IntakePuller;
  /** The Schedulers' clock and runs; null when this server cannot create their tickets. */
  readonly scheduler: SchedulerService | null;
  private readonly schedulerStore: SchedulerStorePort | null;
  readonly mail: MailSourcePort | null;
  /** The webhooks' keys, log and counters, and the calls to `/hooks/factory/…`; null where the store keeps none. */
  readonly webhooks: WebhookService | null;
  /** The GitHub Intakes' pulls, state and log; null where the store keeps none or GitHub cannot be read. */
  readonly githubIntakes: GithubIntakeService | null;

  /**
   * A script station on a ticket: where the ticket's workspace and worktrees are, what each of its repositories
   * defines as named actions, and the commands run through the host's shell. A repository the ticket is linked to
   * whose worktree is not on disk is told as such: the station says so and counts it as a failure.
   */
  private async runScript(station: StationSpec, ticketId: string, item?: FactoryItemRow): Promise<StationRunResult> {
    const host = this.deps.host;
    if (!host) return { status: 'failed', outcome: '', executionId: null, error: 'Script stations cannot run here' };
    if (item) return this.runScriptOnItem(station, item, host);
    const entity = await this.deps.ticketStore.getTicketById(ticketId);
    if (!entity) return { status: 'failed', outcome: '', executionId: null, error: 'The ticket is gone' };
    const t = entity.toDTO(), links = t.links ?? [], workspaceId = buildTicketWorkspaceId(t.title, t.id), workspace = host.workspacePath(workspaceId);
    const made = links.filter((l) => l.type === 'worktree' && l.ref);
    const worktrees: ScriptContext['worktrees'] = [];
    for (const l of links) {
      if (l.type !== 'repository' || !l.ref?.includes('/')) continue;
      const name = l.ref.split('/')[1] ?? '', path = made.find((w) => basename(w.ref) === name)?.ref ?? host.workspaceRepoPath(workspaceId, name);
      worktrees.push({ repo: l.ref, path: (await host.exists(path).catch(() => false)) ? path : null });
    }
    const spec = normaliseScript(station.script), repoConfigs = this.deps.config.get().repoConfigs ?? {};
    /* the workspace exists as soon as something runs in it: a ticket no agent has worked on yet may not have one */
    if (spec.lines.some((l) => l.target === 'workspace')) await host.shell(`mkdir -p '${workspace.replace(/'/g, `'\\''`)}'`, { cwd: '/', timeoutMs: 10_000 }).catch(() => undefined);
    return runScript(spec, {
      workspace, worktrees, actions: (repo) => repoConfigs[repo]?.actions ?? {},
      env: { FLEEX_TICKET_ID: t.id, FLEEX_TICKET_NUMBER: String(t.displayId), FLEEX_TICKET_TITLE: t.title, FLEEX_WORKSPACE: workspace, FLEEX_STATION: station.name || 'Script' },
    }, host.shell);
  }
  /**
   * A script station on an item: no repository, no worktree; its lines for the workspace run in a folder of the item's
   * own, with the item in the environment (`itemEnv`: FLEEX_ITEM_KEY is its key in its source, a Gmail thread id). A
   * line for a repository has nothing to run for and is treated as the station says. What the commands printed is the
   * station's answer on the item.
   */
  private async runScriptOnItem(station: StationSpec, item: FactoryItemRow, host: NonNullable<FactoryModuleDeps['host']>): Promise<StationRunResult> {
    const workspace = host.workspacePath(`factory-item-${item.id}`), spec = normaliseScript(station.script);
    if (spec.lines.some((l) => l.target === 'workspace')) await host.shell(`mkdir -p '${workspace.replace(/'/g, `'\\''`)}'`, { cwd: '/', timeoutMs: 10_000 }).catch(() => undefined);
    return runScript(spec, {
      workspace, worktrees: [], actions: () => ({}),
      env: { ...itemEnv(item), FLEEX_WORKSPACE: workspace, FLEEX_STATION: station.name || 'Script' },
    }, host.shell);
  }
  /**
   * A Jev station on a ticket or an item: what the templates' variables hold, then one call to Jev (`runJev`). On a
   * ticket, what it concluded is written as a line in the thread; on an item it is the visit's reply.
   */
  private async runJev(station: StationSpec, ticketId: string, target?: ItemRunTarget): Promise<StationRunResult> {
    const jev = this.deps.jev, name = station.name || 'Jev';
    if (!jev) return { status: 'failed', outcome: '', executionId: null, error: 'Jev stations cannot run here' };
    const key = await jev.key();
    if (target) return runJev(name, station.jev, itemVisit(target), { port: jev.port, key });
    const entity = await this.deps.ticketStore.getTicketById(ticketId);
    if (!entity) return { status: 'failed', outcome: '', executionId: null, error: 'The ticket is gone' };
    const t = entity.toDTO(), src = station.jev?.sources;
    const [comments, deliverables] = await Promise.all([
      src && src.thread.last > 0 && this.deps.commentStore ? this.deps.commentStore.getByTicket(ticketId).catch(() => []) : [],
      src && src.deliverables.last > 0 && this.deps.deliverableStore ? this.deps.deliverableStore.getByTicket(ticketId).catch(() => []) : [],
    ]);
    const visit: JevVisit = {
      kind: 'ticket',
      vars: {
        'ticket.number': String(t.displayId), 'ticket.title': t.title, 'ticket.description': t.description ?? '', 'ticket.type': t.type ?? 'none',
        'ticket.priority': t.priority ?? '', 'ticket.complexity': t.complexity ?? '', 'ticket.status': t.status, 'ticket.tags': (t.tags ?? []).join(', '),
        'ticket.repos': (t.links ?? []).filter((l) => l.type === 'repository').map((l) => l.ref).join(', '),
        'ticket.deliverables': src ? pickDeliverables(deliverables.map((d) => ({ type: String(d.type), title: d.title, content: d.content, status: String(d.status), at: d.updatedAt.getTime() })), src.deliverables) : '',
      },
      thread: src ? pickThread(comments.map((c) => ({ who: c.authorType, name: c.authorName, at: c.createdAt, text: c.body })), src.thread) : [],
    };
    const res = await runJev(name, station.jev, visit, { port: jev.port, key });
    if (res.status === 'completed' && res.reply) {
      const authorName = `Factory → ${name}`;
      await this.deps.postComment.execute({ ticketId, authorType: 'agent', authorName, body: res.reply })
        /* no created mentions: the floor routes the ticket, a comment must not start agents */
        .then(({ comment }) => this.deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: 'agent', authorName, createdMentions: [], occurredAt: new Date() }))
        .catch((err) => this.deps.logger.warn('Factory: could not write a Jev verdict in the thread', { ticketId, error: String(err) }));
    }
    return res;
  }
  private statsCache = new Map<number, { at: number; value: Promise<FactoryStats> }>();

  /** What runs the floor's agents: its stations', and the chiefs'. */
  readonly runner: StationRunner;

  constructor(private readonly deps: FactoryModuleDeps & { store: FactoryStorePort }, private readonly seat: FloorSeat) {
    const runner = new StationRunner({
      executors: {
        agent: new AgentStepExecutor(deps.executeAgent, deps.config),
        skill: new SkillStepExecutor(deps.executeAgent, deps.skillStore, deps.personaStore, deps.config),
        panel: new PanelStepExecutor(deps.runPanel, deps.config),
      },
      script: (station, ticketId, item) => this.runScript(station, ticketId, item),
      jev: (station, ticketId, item) => this.runJev(station, ticketId, item),
      ...(deps.createTicket && deps.ticketGroupStore ? { split: {
        origin: async (ticketId) => {
          const t = (await deps.ticketStore.getTicketById(ticketId))?.toDTO();
          if (!t || t.archivedAt) return null;
          return { id: t.id, displayId: t.displayId, boardId: t.boardId, title: t.title, description: t.description ?? '', type: t.type ?? '', priority: t.priority ?? '', tags: t.tags ?? [],
            repos: (t.links ?? []).filter((l) => l.type === 'repository').map((l) => l.ref) };
        },
        writes: this.splitWrites(deps.createTicket, deps.ticketGroupStore),
      } } : {}),
      submitDeliverable: deps.submitDeliverable, postComment: deps.postComment, agentEventStore: deps.agentEventStore, eventBus: deps.eventBus,
    });
    this.runner = runner;
    this.store = deps.store;
    this.engine = new FactoryEngine({
      store: deps.store, runner, logger: deps.logger,
      floorId: seat.floorId, ...(seat.fresh ? { fresh: seat.fresh } : {}), factory: seat.peers,
      loadTicket: async (ticketId): Promise<FactoryTicketInfo | null> => {
        const entity = await deps.ticketStore.getTicketById(ticketId);
        if (!entity) return null;
        const t = entity.toDTO();
        if (t.archivedAt) return null;
        return { id: t.id, displayId: t.displayId, title: t.title, type: t.type ?? '', priority: t.priority ?? '', status: t.status, tags: t.tags ?? [], boardId: t.boardId, complexity: t.complexity ?? null, favorite: t.favorite === true, blocked: t.blocked === true,
          repos: (t.links ?? []).filter((l) => l.type === 'repository').map((l) => l.ref),
          links: {
            prs: [...new Set((t.links ?? []).filter((l) => l.type === 'github_pr' && l.ref).map((l) => l.ref.toLowerCase()))],
            issues: (t.links ?? []).filter((l) => l.type === 'github_issue').length,
            slack: (t.links ?? []).filter((l) => l.type === 'slack_message').length,
          } };
      },
      setStatus: async (ticketId: string, status: TicketStatus) => {
        await deps.applyTicketMutation.execute({ ticketId, move: { status }, actor: { actorType: 'agent', actorName: 'Factory' } });
      },
      /* by the ordinary path, as any automation would: a status is a move, the rest are fields */
      applyChange: async (ticketId, change) => {
        /* repositories first, each with its worktree, as when they are linked from the page */
        if (change.repos && deps.repos) {
          for (const ref of change.repos.add) await deps.repos.link(ticketId, ref);
          for (const ref of change.repos.remove) await deps.repos.unlink(ticketId, ref);
        }
        if (!change.status && !Object.keys(change.fields).length) return;
        await deps.applyTicketMutation.execute({
          ticketId, ...(change.status ? { move: { status: change.status } } : {}),
          ...(Object.keys(change.fields).length ? { fields: change.fields as NonNullable<Parameters<typeof deps.applyTicketMutation.execute>[0]['fields']> } : {}),
          actor: { actorType: 'agent', actorName: 'Factory' },
        });
      },
      cancelExecution: (executionId) => deps.executeAgent.cancelExecution(executionId),
      ...(deps.github ? { readPrs: (refs: string[], detail: string[]) => this.readPrs(refs, detail) } : {}),
      ...(deps.jev ? { jevReady: () => deps.jev!.ready() } : {}),
      /* a mail is asked again for its whole thread: what a station is told, and what an older item is filled from */
      readItem: async (item) => {
        if (item.source !== 'gmail' || !deps.mail) return null;
        const messages = await deps.mail.thread(item.sourceKey), last = messages[messages.length - 1];
        if (!last) return null;
        return { body: { text: last.body, html: last.html }, conversation: messages.map((m) => ({ from: m.from, at: m.at, text: m.body })) };
      },
      /* in the human's name, as a comment of theirs would be; it starts no agent (no mention is created from it). A chief's is signed with its name. */
      recordDecision: async (ticketId, gate, outcome, reason, by) => {
        const { humanDisplayName, humanMentionName } = deps.config.get();
        const authorType = by ? 'agent' as const : 'user' as const;
        const authorName = by ? `Chief → ${by}` : humanDisplayName || humanMentionName || 'user';
        const body = `**${gate}: ${outcome}**${by ? ` · decided by ${by} for you (contest it from the floor if it is wrong)` : ''}${reason ? `\n\n${reason.replace(/@(?=[\w-]+:?)/g, '@\u200b')}` : ''}`;
        const { comment } = await deps.postComment.execute({ ticketId, authorType, authorName, body, visibility: 'public' });
        deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType, authorName, createdMentions: [], occurredAt: new Date() });
      },
      gateResolved: (e) => seat.gateResolved?.(e),
      /* machines came with their history: the stats are counted again, and a webhook's key is read where it now is */
      adopted: () => {
        seat.historyMoved();
        void this.webhooks?.reload().catch((err) => deps.logger.warn('Factory: could not read the webhook keys again', { error: String(err) }));
      },
      webhookState: (machineId) => this.webhooks?.state(machineId) ?? { hasKey: false, received24h: 0, refused24h: 0 },
      githubView: (machineId) => this.githubIntakes?.view(machineId) ?? { started: false, lastPullAt: null, lastPullOk: null, lastError: null, rateLimitedUntil: null, nextPullAt: null, pulling: false, created24h: 0, skipped24h: 0, import: null },
      ...(isLotStore(deps.store) ? { lots: deps.store } : {}),
      /*
       * a zone's action on a lot: the tickets are read here, by their ids, and written in the brief. The agent is never
       * asked to find them: what it works on is what the engine froze. Its answer goes to each of them, then they leave.
       */
      runLot: async (zone, lot, ticketIds, started) => {
        const run = zone.batch?.run, name = zone.name || 'Zone', author = `Factory → ${name}`;
        if (!run) return { status: 'failed' as const, executionId: null, error: 'The zone has no action', reply: null };
        const members: (LotMember & { id: string; boardId: string })[] = [];
        for (const id of ticketIds) {
          const t = (await deps.ticketStore.getTicketById(id))?.toDTO();
          if (!t || t.archivedAt) continue;
          members.push({ id: t.id, boardId: t.boardId, displayId: t.displayId, title: t.title, description: t.description ?? '', type: t.type ?? '', priority: t.priority ?? '', status: t.status, tags: t.tags ?? [],
            repos: (t.links ?? []).filter((l) => l.type === 'repository').map((l) => l.ref) });
        }
        if (!members.length) return { status: 'completed' as const, executionId: null, error: null, reply: null };
        const res = await runner.runAgent({
          runId: `${lot.id}:${lot.attempts}`, name, persona: run.persona, model: run.model || null, prompt: run.prompt,
          heading: `${name}: lot of ${members.length} ticket${members.length > 1 ? 's' : ''}`,
          brief: lotBrief(zone, lot, members, zone.batch?.timezone || 'UTC'),
          repos: [...new Set(members.flatMap((m) => m.repos))], boardId: members[0]!.boardId, outputSchema: LOT_SCHEMA,
        }, started);
        if (res.status !== 'completed') return { status: 'failed' as const, executionId: res.executionId, error: res.error ?? 'The run failed', reply: null };
        if (res.reply) {
          const list = members.map((m) => `#${m.displayId}`).join(', ');
          for (const m of members) {
            const body = `**${name}: lot of ${members.length} ticket${members.length > 1 ? 's' : ''}** (${list})\n\n${res.reply}`;
            try {
              const { comment } = await deps.postComment.execute({ ticketId: m.id, authorType: 'agent', authorName: author, body });
              /* no created mentions: the floor routes the tickets, a comment must not start agents */
              deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId: m.id, authorType: 'agent', authorName: author, createdMentions: [], occurredAt: new Date() });
            } catch (err) { deps.logger.warn('Factory: could not write a lot\'s answer on a ticket', { ticketId: m.id, error: String(err) }); }
          }
        }
        return { status: 'completed' as const, executionId: res.executionId, error: null, reply: res.reply };
      },
      recordDispatch: async (ticketId, station, lane, why) => {
        const authorName = `Factory → ${station}`;
        const body = `**${station} → ${lane}**${why ? ` · ${why}` : ''}`;
        const { comment } = await deps.postComment.execute({ ticketId, authorType: 'agent', authorName, body });
        /* no created mentions: the floor routes the ticket, a comment must not start agents */
        deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: 'agent', authorName, createdMentions: [], occurredAt: new Date() });
      },
    });
    this.mail = deps.mail ?? null;
    const createTicket = deps.createTicket;
    this.webhooks = deps.webhookStore && createTicket ? new WebhookService({
      store: deps.webhookStore, logger: deps.logger,
      enabled: () => this.enabled(), loaded: () => this.loaded, ready: () => seat.ready(),
      floor: () => { const f = this.engine.snapshot().floor; return { id: f.id, layout: f.layout }; },
      boardExists: async (boardId) => !!(await deps.ticketStore.getBoardById(boardId)),
      ticketNumber: async (ticketId) => (await deps.ticketStore.getTicketById(ticketId))?.toDTO().displayId ?? null,
      /* no one is its author: its creation is told as the webhook's (T1) */
      createTicket: async (input) => {
        const t = await createTicket.execute({
          boardId: input.boardId, title: input.title, description: input.description, status: 'backlog',
          type: (input.type as TicketType | undefined) ?? null, priority: (input.priority as TicketPriority | undefined) ?? 'none', tags: input.tags,
          actor: { actorType: 'agent', actorName: input.actorName, source: 'api' },
        });
        const dto = t.toDTO();
        return { id: dto.id, displayId: dto.displayId };
      },
      transfer: (ticketId, machineId) => this.engine.transfer(ticketId, machineId ? { machineId } : {}),
    }) : null;
    this.githubIntakes = deps.githubStore && deps.githubProjects && createTicket && deps.saveFile ? new GithubIntakeService({
      store: deps.githubStore, github: deps.githubProjects, logger: deps.logger, saveFile: deps.saveFile,
      floorId: () => this.engine.floorId(),
      intakes: () => this.engine.githubIntakes(),
      /* every ticket, archived ones included and paged (RG-5, D5) */
      linkedIssues: () => linkedGithubIssues(deps.ticketStore),
      ticketNumber: async (ticketId) => (await deps.ticketStore.getTicketById(ticketId))?.toDTO().displayId ?? null,
      knownRepos: () => (Array.isArray(deps.config.get().resolvedRepositories) ? deps.config.get().resolvedRepositories as string[] : []),
      boardExists: async (boardId) => !!(await deps.ticketStore.getBoardById(boardId)),
      /* in backlog, as a webhook's or an imported issue's; its issue linked, its repository attached when Fleex knows it */
      createTicket: async (input) => {
        const t = await createTicket.execute({
          boardId: input.boardId, title: input.title, description: input.description, status: 'backlog',
          type: (input.type as TicketType | undefined) ?? null, priority: (input.priority as TicketPriority | undefined) ?? 'none', tags: input.tags,
          links: [
            { type: 'github_issue' as const, ref: input.issue.key, label: `#${input.issue.number}`, url: input.issue.url },
            ...(input.repo ? [{ type: 'repository' as const, ref: input.repo, label: input.repo, url: null }] : []),
          ],
          actor: { actorType: 'agent', actorName: input.actorName, source: 'api' },
        });
        const dto = t.toDTO();
        return { id: dto.id, displayId: dto.displayId };
      },
      transfer: (ticketId, machineId) => this.engine.transfer(ticketId, machineId ? { machineId } : {}),
    }) : null;
    this.puller = new IntakePuller({ engine: this.engine, mail: this.mail, logger: deps.logger });
    const schedulerStore = deps.schedulerStore ?? (isSchedulerStore(deps.store) ? deps.store : null);
    this.schedulerStore = schedulerStore;
    this.scheduler = schedulerStore && createTicket ? new SchedulerService({
      engine: this.engine, store: schedulerStore, logger: deps.logger,
      executionCosts: async (ids) => {
        const out = new Map<string, number | null>();
        if (!deps.agentEventStore.getExecutionsByIds) return out;
        for (const e of await deps.agentEventStore.getExecutionsByIds(ids)) out.set(e.id, e.costUsd ?? null);
        return out;
      },
      floorId: () => this.engine.floorId(),
      runAgent: (run, started) => runner.runAgent(run, started),
      ...(deps.readRepository ? { readRepository: deps.readRepository } : {}),
      cancelExecution: (executionId) => deps.executeAgent.cancelExecution(executionId),
      /* on its board, in the status a ticket born at a desk has; the repositories linked, as a desk's form links them */
      createTicket: async (t) => {
        const ticket = await createTicket.execute({
          boardId: t.boardId, title: t.title, description: t.description, status: 'doing',
          ...(t.type ? { type: t.type as never } : {}), ...(t.priority ? { priority: t.priority as never } : {}),
          tags: t.tags, links: t.repos.map((ref) => ({ type: 'repository' as const, ref, label: ref, url: null })),
          actor: { actorType: 'agent', actorName: t.author },
        });
        const dto = ticket.toDTO();
        return { id: dto.id, displayId: dto.displayId };
      },
      /* no created mentions: the floor routes the ticket, a comment must not start agents */
      writeOrigin: async (ticketId, author, body) => {
        const { comment } = await deps.postComment.execute({ ticketId, authorType: 'agent', authorName: author, body });
        deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: 'agent', authorName: author, createdMentions: [], occurredAt: new Date() });
      },
    }) : null;
    if (this.scheduler) { const s = this.scheduler; this.engine.schedulerViews = () => s.views() as unknown as Record<string, unknown>; }
  }

  /**
   * What a splitter writes, each by the path plain Fleex takes for it: a ticket as a Scheduler creates one (in `todo`:
   * the floor's zones give it its status), an epic and its members as the epic routes do, a comment that starts no
   * agent, a cancellation as any automation's move.
   */
  private splitWrites(createTicket: CreateTicketUseCase, groups: TicketGroupStorePort): SplitWrites {
    const deps = this.deps, tell = (type: string, data: unknown) => { try { deps.broadcast?.(type, data); } catch { /* a page not told reads it at its next load */ } };
    return {
      ticketsTagged: async (boardId, tag) => (await deps.ticketStore.getTicketsByBoard(boardId)).map((t) => t.toDTO())
        .filter((t) => !t.archivedAt && (t.tags ?? []).includes(tag)).map((t) => ({ id: t.id, displayId: t.displayId })),
      createEpic: async (input) => {
        const group = TicketGroupEntity.create({ id: randomUUID(), boardIds: [input.boardId], name: input.name, description: input.description, ...(input.emoji ? { emoji: input.emoji } : {}) });
        await groups.saveTicketGroup(group);
        deps.eventBus.emit({ type: 'ticketGroup.created', groupId: group.id, boardId: input.boardId, occurredAt: new Date() });
        tell('ticketGroup:created', group.toDTO());
        return { id: group.id, name: input.name };
      },
      removeEpic: async (id) => {
        await groups.removeMembershipsByGroup(id).catch(() => undefined);
        await groups.removeTicketGroup(id);
        deps.eventBus.emit({ type: 'ticketGroup.deleted', groupId: id, occurredAt: new Date() });
        tell('ticketGroup:deleted', { id });
      },
      createTicket: async (t) => {
        const ticket = await createTicket.execute({
          boardId: t.boardId, title: t.title, description: t.description, status: 'todo',
          ...(t.type ? { type: t.type as never } : {}), ...(t.priority ? { priority: t.priority as never } : {}),
          tags: t.tags, links: t.repos.map((ref) => ({ type: 'repository' as const, ref, label: ref, url: null })),
          actor: { actorType: 'agent', actorName: t.author },
        });
        const dto = ticket.toDTO();
        return { id: dto.id, displayId: dto.displayId };
      },
      removeTicket: async (id) => {
        await groups.removeMembershipsByTicket(id).catch(() => undefined);
        await deps.ticketStore.removeTicket(id);
        deps.eventBus.emit({ type: 'ticket.deleted', ticketId: id, occurredAt: new Date() });
      },
      addToEpic: async (ticketId, epicId) => {
        await groups.addMembership(ticketId, epicId);
        deps.eventBus.emit({ type: 'ticketGroup.memberAdded', groupId: epicId, ticketId, occurredAt: new Date() });
        tell('ticketGroup:memberAdded', { groupId: epicId, ticketId });
      },
      /* no created mentions: the floor routes the tickets, a comment must not start agents */
      comment: async (ticketId, author, body) => {
        const { comment } = await deps.postComment.execute({ ticketId, authorType: 'agent', authorName: author, body });
        deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: 'agent', authorName: author, createdMentions: [], occurredAt: new Date() });
      },
      cancel: async (ticketId) => {
        await deps.applyTicketMutation.execute({ ticketId, move: { status: 'cancelled' }, actor: { actorType: 'agent', actorName: 'Factory' } });
      },
    };
  }

  private enabled(): boolean { return this.seat.enabled(); }
  get id(): string { return this.seat.floorId; }

  /** Load the floor and what serves it. Once: a load that failed is tried again by whoever asks next. */
  init(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.engine.init().then(() => this.scheduler?.init()).then(() => this.webhooks?.load()).then(() => this.githubIntakes?.load()).then(() => { this.loaded = true; }, (err) => { this.initPromise = null; throw err; });
    return this.initPromise;
  }

  private readonly prCache = new Map<string, { read: PrRead; at: number; detail: boolean }>();
  /**
   * Pull requests as the arms and tolls see them: state and CI for all in one request, the merge state one request
   * each for those in `detail`. What GitHub said is kept 15 seconds. Throws when GitHub answered for none of them.
   */
  private async readPrs(refs: string[], detail: string[]): Promise<Map<string, PrRead>> {
    const github = this.deps.github!, now = Date.now(), out = new Map<string, PrRead>(), wantDetail = new Set(detail);
    const fresh = (ref: string) => { const c = this.prCache.get(ref); return c && now - c.at < PR_CACHE_MS && (c.detail || !wantDetail.has(ref)) ? c : null; };
    const parsed = new Map<string, ParsedPRRef>();
    for (const ref of refs) { const c = fresh(ref); if (c) out.set(ref, c.read); else { const p = parsePRRef(ref); if (p) parsed.set(ref, p); } }
    const summaries = [...parsed].filter(([ref]) => !wantDetail.has(ref)), details = [...parsed].filter(([ref]) => wantDetail.has(ref));
    if (summaries.length) {
      const got = await github.fetchPRCiSummaries(summaries.map(([, p]) => p));
      for (const [ref] of summaries) {
        const s = got.get(ref); if (!s) continue;
        const read: PrRead = { state: s.state, isDraft: s.isDraft, ciStatus: s.ciStatus };
        out.set(ref, read); this.prCache.set(ref, { read, at: now, detail: false });
      }
    }
    let failure: unknown = null;
    for (let i = 0; i < details.length; i += PR_DETAIL_CONCURRENCY) {
      await Promise.all(details.slice(i, i + PR_DETAIL_CONCURRENCY).map(async ([ref, p]) => {
        try {
          const d = await github.fetchPRCiDetail(p); if (!d) return;
          const read: PrRead = { state: d.state, isDraft: d.isDraft, ciStatus: d.ciStatus, mergeable: d.mergeable, mergeStateStatus: d.mergeStateStatus };
          out.set(ref, read); this.prCache.set(ref, { read, at: now, detail: true });
        } catch (err) { failure = err; }
      }));
    }
    /* nothing came back for anything asked: GitHub cannot be reached (the summaries swallow their errors) */
    if (parsed.size && ![...parsed.keys()].some((ref) => out.has(ref))) throw failure instanceof Error ? failure : new Error('GitHub did not answer');
    for (const [ref, c] of this.prCache) if (now - c.at > PR_CACHE_MS * 4) this.prCache.delete(ref);
    return out;
  }

  /** The floor as the routes give it: a snapshot, and the last live patch it already holds (see `FactoryFeed`). */
  state(): FactorySnapshot & { epoch: string; seq: number } {
    return { ...this.engine.snapshot(), epoch: this.feed.epoch, seq: this.feed.seq };
  }

  /** What changed on the floor since the last patch, for the pages watching it live; null when off, not loaded or unchanged. */
  patch(): FactoryPatch | null {
    return this.enabled() && this.loaded ? this.feed.diff(this.engine.snapshot()) : null;
  }

  /**
   * What the floor did over the last `days` days, machine by machine. Read-only,
   * and kept for a few seconds: pricing the runs reads the executions of every
   * ticket that ran in the period.
   */
  stats(days: number): Promise<FactoryStats> {
    const span = Math.max(1, Math.min(90, Math.floor(days) || 7));
    const hit = this.statsCache.get(span);
    if (hit && Date.now() - hit.at < STATS_TTL_MS) return hit.value;
    const value = this.computeStats(span).catch((err) => { this.statsCache.delete(span); throw err; });
    this.statsCache.set(span, { at: Date.now(), value });
    return value;
  }

  /** What was counted is counted again at the next ask: runs changed machine or floor. */
  forgetStats(): void { this.statsCache.clear(); }

  private async computeStats(days: number): Promise<FactoryStats> {
    const now = Date.now(), since = new Date(now - days * DAY_MS).toISOString(), until = new Date(now).toISOString();
    const floor = this.engine.snapshot().floor;
    /* a station's visits to items count as its runs; they have no ticket, so what they cost is read by execution */
    const [ticketRuns, itemRuns, exitItems] = await Promise.all([this.store.listRunsSince(floor.id, since), this.store.listItemRunsSince(floor.id, since), this.store.listExitItems(floor.id, null, since)]);
    const runs = [...ticketRuns, ...itemRuns];
    const ticketIds = [...new Set(ticketRuns.filter((r) => r.executionId || r.executor === 'panel').map((r) => r.ticketId))];
    const executions: ExecutionCost[] = [];
    for (let i = 0; i < ticketIds.length; i += 8) {
      const batch = await Promise.all(ticketIds.slice(i, i + 8).map((id) => this.deps.agentEventStore.getExecutionsByTicket(id).catch(() => [])));
      for (const list of batch) for (const e of list) executions.push({ id: e.id, ticketId: e.ticketId, startedAt: e.startedAt, costUsd: e.costUsd ?? null });
    }
    /* a Scheduler's runs have no ticket either: priced by execution, as items are */
    const schedulerRuns = this.schedulerStore ? await this.schedulerStore.listSchedulerRunsSince(floor.id, since) : [];
    const byId = [...new Set([...itemRuns, ...schedulerRuns].map((r) => r.executionId).filter((id): id is string => !!id))];
    if (byId.length && this.deps.agentEventStore.getExecutionsByIds) {
      for (const e of await this.deps.agentEventStore.getExecutionsByIds(byId).catch(() => [])) executions.push({ id: e.id, ticketId: e.ticketId, startedAt: e.startedAt, costUsd: e.costUsd ?? null });
    }
    return computeStats({ runs, executions, layout: floor.layout, since, until, days, exitItems, schedulerRuns });
  }


  /**
   * What left by one exit (by every exit of the floor, with null) over the last `days` days: its shipments (the `exit`
   * runs), each with the ticket as it is now (a ticket deleted since keeps its number only), and the items archived
   * there. Each exit that appears is named: as it is on the floor, or as its runs remember it once removed.
   */
  async exitLog(machineId: string | null, days: number): Promise<ExitLog> {
    const span = Math.max(1, Math.min(90, Math.floor(days) || 7)), since = new Date(Date.now() - span * DAY_MS).toISOString();
    const floor = this.engine.snapshot().floor, floorId = floor.id;
    const all = machineId ? await this.store.listRecentRuns(floorId, 2000, machineId) : await this.store.listRunsSince(floorId, since);
    const runs = all.filter((r) => r.executor === 'exit' && r.finishedAt && r.finishedAt >= since);
    const tickets: ExitLog['tickets'] = [];
    for (let i = 0; i < runs.length; i += 8) {
      const batch = await Promise.all(runs.slice(i, i + 8).map(async (r) => {
        const t = (await this.deps.ticketStore.getTicketById(r.ticketId).catch(() => null))?.toDTO() ?? null;
        return {
          machineId: r.machineId, ticketId: r.ticketId, displayId: t?.displayId ?? null, title: t?.title ?? 'A ticket deleted since', type: t?.type ?? '', priority: t?.priority ?? '', boardId: t?.boardId ?? null,
          status: t?.status ?? null, archived: !!t?.archivedAt, tags: t?.tags ?? [], handedAt: r.startedAt, shippedAt: r.finishedAt!,
          outcome: r.outcome === 'cancelled' ? 'cancelled' as const : 'shipped' as const,
        };
      }));
      tickets.push(...batch);
    }
    tickets.sort((a, b) => b.shippedAt.localeCompare(a.shippedAt));
    const items = (await this.store.listExitItems(floorId, machineId, since)).map((i) => ({
      machineId: i.machineId!, itemId: i.id, source: i.source, title: i.title, author: i.author, url: i.url, tags: i.tags, handedAt: i.createdAt, shippedAt: i.archivedAt!,
    }));
    /* every exit on the floor, then those only the runs remember */
    const exits = new Map<string, ExitLog['exits'][number]>();
    for (const m of floor.layout.machines) if (m.kind === 'exit' && (!machineId || m.id === machineId)) exits.set(m.id, { machineId: m.id, name: m.name || 'Exit', onFloor: true });
    for (const r of runs) if (!exits.has(r.machineId)) exits.set(r.machineId, { machineId: r.machineId, name: r.machineName || 'Exit', onFloor: false });
    for (const i of items) if (!exits.has(i.machineId)) exits.set(i.machineId, { machineId: i.machineId, name: 'Exit', onFloor: false });
    return { machineId, days: span, since, exits: [...exits.values()], tickets, items };
  }

  /** A batch zone's lots, the latest first: what it let out, and when. */
  async lotHistory(machineId: string, limit = 20): Promise<unknown[]> {
    return isLotStore(this.store) ? this.store.listLots(machineId, Math.max(1, Math.min(100, Math.floor(limit) || 20))) : [];
  }

  /** Start what serves the floor; the engine's own clock is started by the factory (the home floor's is what loads it). */
  startServices(): void {
    this.puller.start(() => this.enabled() && this.loaded);
    this.scheduler?.start(() => this.enabled() && this.loaded);
    this.githubIntakes?.start(() => this.enabled() && this.loaded);
  }

  stop(): Promise<void> { this.puller.stop(); this.scheduler?.stop(); this.githubIntakes?.stop(); return this.engine.stop(); }
}

/** A row of `factory_floors` that is a floor of the factory: not what was kept of an older layout, not a removed floor. */
const isFloorRow = (r: FactoryFloorRow): boolean => !r.id.includes('@v') && !r.settings?.archivedAt;

/**
 * The experimental Factory, as one object the rest of the server can hold or
 * not. Everything about it lives in `src/factory` and in the `factory_*` tables;
 * with the flag off it reads nothing, writes nothing and starts nothing.
 *
 * A factory is one floor or several. The home floor (`default`) always exists and is what an address that names no
 * floor means; the others are created, renamed, reordered and removed from the page. Each runs on its own
 * (`FactoryFloor`); what they share is here: the limits and the emergency stop, the tickets that travel between them,
 * and the rule that an id names one machine in the whole factory.
 */
export class FactoryModule {
  readonly store: FactoryStorePort;
  /** The sockets are up: what the floors make outside a route (an epic) is told to the pages watching tickets. */
  setTicketBroadcast(fn: (type: string, data: unknown) => void): void { this.deps.broadcast = fn; }
  private readonly floors = new Map<string, FactoryFloor>();
  private readonly home: FactoryFloor;
  private initPromise: Promise<void> | null = null;
  private loaded = false;
  private retryAt = 0;
  private started = false;
  private interruptedRuns: Promise<ReadonlySet<string>> | null = null;
  private readonly peers: FactoryPeers;
  /** The chiefs (`chief.ts`); null where the store keeps no case. */
  readonly chief: ChiefService | null;
  private trials = new Map<string, TrialScore>();

  constructor(private readonly deps: FactoryModuleDeps & { store: FactoryStorePort }) {
    this.store = deps.store;
    this.peers = {
      engine: (floorId) => { const f = this.floors.get(floorId); return f?.loaded ? f.engine : null; },
      holder: (ticketId) => this.holderOf(ticketId)?.engine ?? null,
      itemHolder: (source, key) => { for (const f of this.floors.values()) if (f.loaded && f.engine.holdsItem(source, key)) return f.engine; return null; },
      others: (floorId) => this.othersOf(floorId),
      running: () => { let n = 0; for (const f of this.floors.values()) n += f.engine.ownRunning(); return n; },
      runsLastHour: () => { let n = 0; for (const f of this.floors.values()) n += f.engine.ownRunsLastHour(); return n; },
      interrupted: (nowIso) => (this.interruptedRuns ??= this.store.interruptRunningRuns(nowIso).then((rows) => new Set(rows.map((r) => r.id)))),
    };
    this.chief = isChiefStore(deps.store) ? this.makeChief(deps.store) : null;
    this.home = this.open(DEFAULT_FLOOR_ID);
    this.listen();
  }

  /** A floor as the chiefs see it. */
  chiefFloor(f: FactoryFloor): ChiefFloor {
    return {
      id: f.id, name: f.engine.identity().name, engine: f.engine, stats: (d) => f.stats(d),
      runsByTicket: (id) => this.store.listRunsByTicket(id), recentRuns: (machineId, limit) => this.store.listRecentRuns(f.id, limit, machineId),
    };
  }

  private makeChief(store: ChiefStorePort): ChiefService {
    const deps = this.deps;
    const post = async (ticketId: string, author: { type: 'agent' | 'user'; name: string }, body: string) => {
      const { comment } = await deps.postComment.execute({ ticketId, authorType: author.type, authorName: author.name, body, visibility: 'public' });
      /* no created mentions: a chief's comment starts no agent; the human's (a draft sent) counts as their answer */
      deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: author.type, authorName: author.name, createdMentions: [], occurredAt: new Date() });
    };
    return new ChiefService({
      store, logger: deps.logger, post,
      floors: () => this.ordered().map((f) => this.chiefFloor(f)),
      ready: () => this.enabled() && this.loaded,
      runAgent: (run, started) => this.home.runner.runAgent(run, started),
      executionCost: async (id) => {
        if (!deps.agentEventStore.getExecutionsByIds) return null;
        const [e] = await deps.agentEventStore.getExecutionsByIds([id]);
        return e?.costUsd ?? null;
      },
      readTicket: async (ticketId) => {
        const entity = await deps.ticketStore.getTicketById(ticketId);
        if (!entity) return null;
        const t = entity.toDTO();
        const comments = deps.commentStore ? (await deps.commentStore.getByTicket(ticketId).catch(() => []))
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((c) => ({ authorType: c.authorType, author: c.authorName, body: c.body, at: c.createdAt.toISOString() })) : [];
        const deliverables = deps.deliverableStore ? (await deps.deliverableStore.getByTicket(ticketId).catch(() => [])).map((d) => { const x = d.toDTO(); return { type: x.type, title: x.title, content: x.content ?? '', at: String(x.updatedAt ?? x.createdAt ?? '') }; }) : [];
        return { id: t.id, displayId: t.displayId, title: t.title, description: t.description ?? '', boardId: t.boardId, type: t.type ?? '', priority: t.priority ?? '', comments, deliverables };
      },
      humanName: () => { const c = deps.config.get(); return c.humanDisplayName || c.humanMentionName || 'user'; },
      createTicket: async (input) => {
        if (!deps.createTicket) throw new FactoryError('This server cannot create tickets for the chiefs');
        const t = await deps.createTicket.execute({
          boardId: input.boardId, title: input.title, description: input.description, status: 'todo',
          ...(input.type ? { type: input.type as TicketType } : {}), ...(input.priority ? { priority: input.priority as TicketPriority } : {}),
          tags: input.tags, actor: { actorType: 'agent', actorName: input.author },
        });
        const dto = t.toDTO();
        return { id: dto.id, displayId: dto.displayId };
      },
      defaultBoard: async () => (await deps.ticketStore.getAllBoards())[0]?.id ?? null,
      personaExists: async (name) => !!(await deps.personaStore.getByName(name)),
    });
  }

  /** The chief mode is the factory's: set on one floor, it is every floor's. Off, the floor behaves as before chiefs. */
  async setChief(on: boolean): Promise<void> {
    for (const f of this.ordered()) await f.engine.setSettings({ chief: on });
    this.deps.logger.info(on ? 'Factory: chief mode on' : 'Factory: chief mode off');
  }
  /** The chiefs' features are the factory's too: set on every floor at once. */
  async setChiefFeatures(features: ChiefFeatures): Promise<void> {
    for (const f of this.ordered()) await f.engine.setSettings({ chiefFeatures: features });
    this.deps.logger.info(`Factory: chief features ${Object.keys(features).join(', ') || 'none'}`);
  }

  /** A ticket's number and title, for the lists that name it. */
  async ticketInfo(ticketId: string): Promise<{ displayId: number; title: string } | null> {
    const t = (await this.deps.ticketStore.getTicketById(ticketId).catch(() => null))?.toDTO();
    return t ? { displayId: t.displayId, title: t.title } : null;
  }

  /** What a ticket's executions cost so far. */
  async ticketCost(ticketId: string): Promise<number> {
    const list = await this.deps.agentEventStore.getExecutionsByTicket(ticketId).catch(() => []);
    return list.reduce((s, e) => s + (e.costUsd ?? 0), 0);
  }

  private open(floorId: string, fresh?: FloorSeat['fresh']): FactoryFloor {
    const floor = new FactoryFloor(this.deps, {
      floorId, ...(fresh ? { fresh } : {}), peers: this.peers, enabled: () => this.enabled(), ready: () => this.ensureReady(), historyMoved: () => { for (const f of this.floors.values()) f.forgetStats(); },
      gateResolved: (e) => { void this.chief?.gateResolved(e).catch((err) => this.deps.logger.warn('Chief: could not learn from a gate', { error: String(err) })); },
    });
    this.floors.set(floorId, floor);
    if (this.chief) { const chief = this.chief; floor.engine.chiefView = () => chief.view(this.chiefFloor(floor), Object.fromEntries([...this.trials].filter(([id]) => floor.engine.machineSpec(id)))); }
    return floor;
  }

  enabled(): boolean { return isFactoryEnabled(this.deps.config.get()); }

  /* what an address that names no floor means: the home floor's, as when the factory had one floor */
  get engine(): FactoryEngine { return this.home.engine; }
  get puller(): IntakePuller { return this.home.puller; }
  get scheduler(): SchedulerService | null { return this.home.scheduler; }
  get mail(): MailSourcePort | null { return this.home.mail; }
  get webhooks(): WebhookService | null { return this.home.webhooks; }
  get githubIntakes(): GithubIntakeService | null { return this.home.githubIntakes; }
  state(): FactorySnapshot & { epoch: string; seq: number } { return this.home.state(); }
  stats(days: number): Promise<FactoryStats> { return this.home.stats(days); }
  exitLog(machineId: string | null, days: number): Promise<ExitLog> { return this.home.exitLog(machineId, days); }

  // ---------- which floor ----------

  /** A floor by its id; the home floor when none is named. Throws on an id that names no floor. */
  floor(id?: string | null): FactoryFloor {
    if (!id) return this.home;
    const f = this.floors.get(id);
    if (!f || !f.loaded) throw new FactoryError(`No floor "${id}" in this factory`);
    return f;
  }
  hasFloor(id: string): boolean { return this.floors.get(id)?.loaded === true; }
  /** The floor that holds this ticket or item now, or null. */
  holderOf(ticketId: string): FactoryFloor | null {
    for (const f of this.floors.values()) if (f.loaded && f.engine.isManaged(ticketId)) return f;
    return null;
  }
  /** The floor this machine stands on, or null. */
  floorOfMachine(machineId: string): FactoryFloor | null {
    for (const f of this.floors.values()) if (f.loaded && f.engine.layout().machines.some((m) => m.id === machineId)) return f;
    return null;
  }
  /** The floor of an item: where it stands, or where it was archived when that floor still exists. */
  async floorOfItem(itemId: string): Promise<FactoryFloor | null> {
    const live = this.holderOf(itemId);
    if (live) return live;
    const stored = await this.store.getItem(itemId).catch(() => null);
    const f = stored ? this.floors.get(stored.floorId) : undefined;
    return f?.loaded ? f : null;
  }
  /** The floor whose webhook answers at this identifier, or null: an identifier is one address for the whole factory. */
  floorOfWebhook(identifier: string): FactoryFloor | null {
    for (const f of this.ordered()) if (f.engine.layout().machines.some((m) => m.kind === 'webhook' && m.identifier === identifier)) return f;
    return null;
  }

  private othersOf(floorId: string): OtherFloors {
    const machineIds = new Set<string>(), webhooks = new Set<string>(), arrivals = new Map<string, Set<string>>();
    for (const f of this.floors.values()) {
      if (f.id === floorId || !f.loaded) continue;
      const here = new Set<string>();
      for (const m of f.engine.layout().machines) {
        machineIds.add(m.id);
        if (m.kind === 'webhook' && m.identifier) webhooks.add(m.identifier);
        if (m.kind === 'teleporter' && m.role === 'arrival') here.add(m.id);
      }
      arrivals.set(f.id, here);
    }
    return { machineIds, webhooks, arrivals };
  }

  // ---------- the floors ----------

  /** The floors, from the ground up. */
  private ordered(): FactoryFloor[] {
    const pos = (f: FactoryFloor) => f.engine.identity().settings.position ?? (f === this.home ? 1 : Infinity);
    return [...this.floors.values()].filter((f) => f.loaded).sort((a, b) => pos(a) - pos(b) || (a === this.home ? -1 : b === this.home ? 1 : a.id.localeCompare(b.id)));
  }
  private infoOf(f: FactoryFloor, index: number): FactoryFloorInfo {
    const { id, name, settings } = f.engine.identity();
    return { id, name, color: settings.color ?? FLOOR_COLORS[0]!, position: index + 1, home: f === this.home };
  }
  /** Every floor, from the ground up, with what stands on each in a few numbers. */
  listFloors(): FactoryFloorSummary[] {
    return this.ordered().map((f, i) => {
      const snap = f.engine.snapshot();
      let items = 0, running = 0;
      for (const t of snap.tickets) { if (t.item) items++; if (t.phase === 'running') running++; }
      return { ...this.infoOf(f, i), machines: snap.floor.layout.machines.length, tickets: snap.tickets.length - items, items, running, needs: needs(snap).length };
    });
  }
  /** Every floor as the page draws it: its snapshot, and where its live feed stands. */
  states(): (FactorySnapshot & { epoch: string; seq: number })[] { return this.ordered().map((f) => f.state()); }

  /** Give every floor its place from the ground up, in this order, and save those whose place changed. */
  private async renumber(order: FactoryFloor[]): Promise<void> {
    for (const [i, f] of order.entries()) if (f.engine.identity().settings.position !== i + 1) await f.engine.setIdentity({ position: i + 1 });
  }

  /** A new floor, on top of the others: empty but for its Inbound, under the factory's limits (and its emergency stop). */
  async createFloor(input: { name?: unknown; color?: unknown } = {}): Promise<FactoryFloorInfo> {
    const floors = this.ordered();
    if (floors.length >= MAX_FLOORS) throw new FactoryError(`A factory has ${MAX_FLOORS} floors at most`);
    const name = (typeof input.name === 'string' ? input.name.trim().slice(0, 40) : '') || `Floor ${floors.length + 1}`;
    if (input.color != null && (typeof input.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.color))) throw new FactoryError('A floor colour is written #rrggbb');
    const used = new Set(floors.map((f, i) => this.infoOf(f, i).color));
    const color = typeof input.color === 'string' ? input.color.toLowerCase() : FLOOR_COLORS.find((c) => !used.has(c)) ?? FLOOR_COLORS[floors.length % FLOOR_COLORS.length]!;
    const { maxRunsPerHour, maxConcurrentRuns, halted, chief, chiefFeatures } = this.home.engine.identity().settings;
    await this.renumber(floors);
    const floor = this.open(`f-${randomUUID().slice(0, 8)}`, { name, settings: { maxRunsPerHour, maxConcurrentRuns, ...(halted ? { halted } : {}), ...(chief ? { chief } : {}), ...(chiefFeatures ? { chiefFeatures } : {}), color, position: floors.length + 1 } });
    try { await floor.init(); } catch (err) { this.floors.delete(floor.id); throw err; }
    if (this.started) this.run(floor);
    return this.infoOf(floor, floors.length);
  }

  /** Rename a floor, repaint it, or move it among the others (`position` from the ground up, 1 first). */
  async updateFloor(id: string, patch: { name?: unknown; color?: unknown; position?: unknown }): Promise<FactoryFloorInfo> {
    const floor = this.floor(id);
    await floor.engine.setIdentity({
      ...(patch.name !== undefined ? { name: String(patch.name) } : {}),
      ...(patch.color !== undefined ? { color: patch.color === null ? null : String(patch.color) } : {}),
    });
    if (patch.position !== undefined) {
      const to = Math.floor(Number(patch.position));
      if (!Number.isFinite(to)) throw new FactoryError('A floor position is a number, 1 for the ground floor');
      const order = this.ordered().filter((f) => f !== floor);
      order.splice(Math.max(0, Math.min(order.length, to - 1)), 0, floor);
      await this.renumber(order);
    }
    const order = this.ordered();
    return this.infoOf(floor, order.indexOf(floor));
  }

  /**
   * Remove a floor. What stood on it goes to the home floor's Inbound; its layout and its runs are kept (the row is
   * marked, not deleted); what leads to it from the other floors leads nowhere from now on. Refused for the home
   * floor, and while a run is in flight there.
   */
  async removeFloor(id: string): Promise<{ removed: string; moved: number }> {
    const floor = this.floor(id);
    if (floor === this.home) throw new FactoryError('The home floor cannot be removed: it is where tickets come back to');
    const moved = await floor.engine.moveAllTo(this.home.engine);
    await floor.stop();
    await floor.engine.setIdentity({ archivedAt: new Date().toISOString() });
    this.floors.delete(id);
    /* the departures that led there: checked again against the floors that remain */
    for (const f of this.ordered()) {
      const layout = f.engine.layout();
      if (layout.machines.some((m) => m.kind === 'teleporter' && m.toFloor === id)) await f.engine.setLayout(layout);
    }
    await this.renumber(this.ordered());
    return { removed: id, moved };
  }

  /** The limits are the factory's: set on one floor, they are every floor's. The saved selections are the floor's own. */
  async setSettings(floorId: string | null | undefined, patch: Partial<FactorySettings>): Promise<void> {
    const target = this.floor(floorId), { maxRunsPerHour, maxConcurrentRuns, groups } = patch ?? {};
    for (const f of this.ordered()) {
      await f.engine.setSettings({ ...(maxRunsPerHour != null ? { maxRunsPerHour } : {}), ...(maxConcurrentRuns != null ? { maxConcurrentRuns } : {}), ...(f === target && groups !== undefined ? { groups } : {}) });
    }
  }
  /** The emergency stop is the factory's: every floor stops, and every floor starts again. */
  async setHalted(on: boolean): Promise<void> { for (const f of this.ordered()) await f.engine.setHalted(on); }

  /** Send a ticket or an item to another floor's Inbound, by hand. */
  async sendToFloor(ticketId: string, floorId: string): Promise<void> {
    const from = this.holderOf(ticketId);
    if (!from) throw new FactoryError('This ticket is not on the factory floor');
    await from.engine.sendTo(ticketId, this.floor(floorId).engine);
  }

  // ---------- runs that lost their machine ----------

  /**
   * Give the runs of machines that are gone to the machines that took their place (`run-repair.ts`), and tell on its
   * floor what is still told on the floor a machine left. Nothing is written unless `apply` is set: the plan alone is
   * what a dry run shows. `map` names, by id, the machine an orphan's runs go to when its name does not say it.
   */
  async reattachRuns(input: { apply?: boolean; map?: Record<string, string> } = {}): Promise<RunRepairPlan & { applied: boolean; moved: number }> {
    const floors = this.ordered(), names = new Map(floors.map((f) => [f.id, f.engine.identity().name]));
    const machines: RepairMachine[] = floors.flatMap((f) => f.engine.layout().machines
      .filter((m) => m.kind === 'station' || m.kind === 'exit' || m.kind === 'scheduler')
      .map((m) => ({ id: m.id, floorId: f.id, floor: names.get(f.id)!, name: m.name ?? '', kind: m.kind, ...(m.kind === 'station' ? { exec: m.exec } : {}) })));
    const plan = planRunRepair(await this.store.listRunMachines(), machines, names, input.map ?? {});
    let moved = 0;
    if (input.apply) {
      /* several at once: each move is a few writes, and a factory rebuilt floor by floor has dozens of them */
      for (let i = 0; i < plan.moves.length; i += 8) {
        const done = await Promise.all(plan.moves.slice(i, i + 8).map((m) => (m.why === 'floor' ? this.store.rehomeMachines(m.to.floorId, [m.to.id]) : this.store.moveMachineRuns(m.from.machineId, m.to.id, m.to.floorId))));
        for (const n of done) moved += n;
      }
      for (const f of this.floors.values()) f.forgetStats();
    }
    return { ...plan, applied: !!input.apply, moved };
  }

  // ---------- what the rest of Fleex tells the factory ----------

  /**
   * What a person writes in a ticket's thread reaches the floor: launching an agent, a skill or a panel sets the ticket
   * aside; a plain reply to a station's question gives the ticket back to that station.
   */
  private listen(): void {
    this.deps.eventBus.on('comment.posted', async (e) => {
      const event = e as CommentPostedEvent;
      if (event.authorType !== 'user' || !this.managedTicketIds()?.has(event.ticketId)) return;
      const engine = this.holderOf(event.ticketId)?.engine ?? this.home.engine;
      if (event.createdMentions.some((m) => LAUNCHES.includes(m.targetType))) await engine.launchedByHand(event.ticketId);
      else await engine.answered(event.ticketId);
      /* what a chief drafted or passed on this ticket is settled by what the human wrote */
      if (this.chief && this.deps.commentStore) {
        const comment = await this.deps.commentStore.getById(event.commentId).catch(() => null);
        if (comment) await this.chief.humanWrote(event.ticketId, comment.body).catch((err) => this.deps.logger.warn('Chief: could not settle a draft', { error: String(err) }));
      }
    });
    for (const type of TICKET_EVENTS) {
      this.deps.eventBus.on(type, async (e) => {
        const ticketId = (e as { ticketId?: string }).ticketId;
        if (ticketId && this.managedTicketIds()?.has(ticketId)) await (this.holderOf(ticketId)?.engine ?? this.home.engine).ticketChanged(ticketId);
      });
    }
  }

  /** A skill or a panel was launched on a ticket without a comment (its own button): same as launching it from the thread. */
  async launchedByHand(ticketId: string): Promise<void> {
    if (!this.managedTicketIds()?.has(ticketId)) return;
    await (this.holderOf(ticketId)?.engine ?? this.home.engine).launchedByHand(ticketId).catch((err) => this.deps.logger.warn('Factory: could not set a ticket aside', { ticketId, error: String(err) }));
  }

  /** Why a workflow cannot start on this ticket, or null when it can: a ticket on the floor is already being routed. */
  refusesWorkflow(ticketId: string): string | null {
    return this.managedTicketIds()?.has(ticketId) ? 'This ticket is on the factory floor, where the machines decide what runs on it. Give it back from the floor to run a workflow on it.' : null;
  }

  /**
   * Loads the factory on first use, so a workspace that never enables it never queries its tables: the home floor
   * first (created when it never was), then the other floors the store knows.
   */
  ensureReady(): Promise<void> {
    if (!this.initPromise) this.initPromise = this.load().then(() => { this.loaded = true; }, (err) => { this.initPromise = null; throw err; });
    return this.initPromise;
  }
  private async load(): Promise<void> {
    await this.home.init();
    for (const row of await this.store.listFloors()) {
      if (!isFloorRow(row) || row.id === DEFAULT_FLOOR_ID) continue;
      const floor = this.floors.get(row.id) ?? this.open(row.id);
      try { await floor.init(); } catch (err) { this.floors.delete(row.id); throw err; }
      if (this.started) this.run(floor);
    }
  }

  /** What changed on each floor since its last patch, for the pages watching live; empty when off, not loaded or unchanged. */
  patches(): FactoryPatch[] {
    if (!this.enabled() || !this.loaded) return [];
    const out: FactoryPatch[] = [];
    for (const f of this.floors.values()) { const p = f.patch(); if (p) out.push(p); }
    return out;
  }
  /** The home floor's patch alone: what a caller that knows one floor asks for. */
  patch(): FactoryPatch | null { return this.enabled() && this.loaded ? this.home.patch() : null; }

  /** Tickets the rest of Fleex should leave alone, or null when the Factory is off or not loaded yet. */
  managedTicketIds(): Set<string> | null {
    if (!this.enabled() || !this.initPromise) return null;
    const out = new Set<string>();
    for (const f of this.floors.values()) for (const id of f.engine.managedIds()) out.add(id);
    return out;
  }

  private run(floor: FactoryFloor): void {
    if (floor !== this.home) floor.engine.start(() => this.enabled() && this.loaded);
    floor.startServices();
  }

  start(): void {
    this.started = true;
    this.home.engine.start(() => {
      if (!this.enabled()) return false;
      if (!this.initPromise && Date.now() >= this.retryAt) {
        void this.ensureReady().catch((err) => { this.retryAt = Date.now() + INIT_RETRY_MS; this.deps.logger.warn('Factory: could not load the floor', { error: String(err) }); });
      }
      return true;
    });
    for (const f of this.floors.values()) this.run(f);
    if (this.chief) {
      this.chief.start();
      /* the variants on trial, scored now and then for the page (the snapshot is synchronous) */
      this.trialTimer = setInterval(() => { void this.scoreTrials().catch(() => undefined); }, 15_000);
    }
  }
  private trialTimer: ReturnType<typeof setInterval> | null = null;
  async scoreTrials(): Promise<void> {
    if (!this.chief || !this.enabled() || !this.loaded) return;
    const next = new Map<string, TrialScore>();
    for (const f of this.ordered()) for (const m of f.engine.layout().machines) {
      if (m.kind !== 'station' || !m.variant) continue;
      const score = await this.chief.trialScore(this.chiefFloor(f), m);
      if (score) next.set(m.id, score);
    }
    this.trials = next;
  }

  async stop(): Promise<void> { this.started = false; this.chief?.stop(); if (this.trialTimer) clearInterval(this.trialTimer); await Promise.all([...this.floors.values()].map((f) => f.stop())); }
}

function isChiefStore(store: unknown): store is ChiefStorePort {
  return !!store && typeof (store as ChiefStorePort).listChiefCases === 'function';
}

function isLotStore(store: unknown): store is LotStorePort {
  return !!store && typeof (store as LotStorePort).listOpenLots === 'function';
}

function isSchedulerStore(store: unknown): store is SchedulerStorePort {
  return !!store && typeof (store as SchedulerStorePort).claimSchedulerSlot === 'function';
}

export function createFactoryModule(deps: FactoryModuleDeps): FactoryModule | null {
  return deps.store ? new FactoryModule({ ...deps, store: deps.store }) : null;
}
