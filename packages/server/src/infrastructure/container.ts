import { createFactoryModule } from '../factory/factory.module.js';
import { linkRepository, unlinkRepository, type RepoLinkDeps } from './ticket-repo-links.js';
import { GogMailSource } from './google/gog-mail.source.js';
import { FileMetadataEntity } from '../domain/entities/file-metadata.entity.js';
import { GitHubProjectAdapter } from './adapters/github-project.adapter.js';
import { hostname } from 'node:os';
import { existsSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { SessionNamingService } from '../domain/services/session-naming.js';
import { SessionGroupingService } from '../domain/services/session-grouping.js';
import { RepositoryCache } from '../domain/services/repository-cache.js';
import { RepositoryRefreshScheduler } from '../domain/services/repository-refresh-scheduler.js';
import { RoutineSchedulerService } from '../domain/services/routine-scheduler.js';
import { resolveSchedulerRole } from '../domain/services/scheduler-role.js';
import { RepositoryResolver } from '../domain/services/repository-resolver.js';
import { GithubDiscovery } from '../domain/services/github-discovery.js';
import { RepoPathResolver } from '../domain/services/repo-path-resolver.js';
import { BareCloneManager } from '../application/services/bare-clone-manager.js';
import { SdkConcurrencyLimiter, DEFAULT_AGENT_MAX_CONCURRENCY } from '../application/services/sdk-concurrency-limiter.js';
import { OverlayManager } from '../application/services/overlay-manager.js';
import { EventBus } from '../application/event-bus.js';
import { DomainEventListener } from '../application/domain-event-listener.js';
import { RemoteDomainEventListener } from '../application/remote-domain-event-listener.js';
import { HubClient } from './hub/hub-client.js';
import { HubEventPublisher } from './hub/hub-event-publisher.adapter.js';
import { NullHubEventPublisher } from './hub/null-hub-event-publisher.js';
import type { HubEventPublisherPort } from '../application/ports/hub-event-publisher.port.js';
import { CreateSessionUseCase } from '../application/use-cases/create-session.js';
import { ListSessionsUseCase } from '../application/use-cases/list-sessions.js';
import { KillSessionUseCase } from '../application/use-cases/kill-session.js';
import { GetSessionGroupsUseCase } from '../application/use-cases/get-session-groups.js';
import { DiscoverExistingSessionsUseCase } from '../application/use-cases/discover-existing-sessions.js';
import { ListRepositoriesUseCase } from '../application/use-cases/list-repositories.js';
import { ListWorktreesUseCase } from '../application/use-cases/list-worktrees.js';
import { WorktreeCleanupUseCase } from '../application/use-cases/worktree-cleanup.js';
import { ExecWorkspaceActivityProbe } from './adapters/workspace-activity-probe.adapter.js';
import { CreateWorktreeUseCase } from '../application/use-cases/create-worktree.js';
import { RebaseTicketWorktreeUseCase } from '../application/use-cases/rebase-ticket-worktree.js';
import { ReconcileWorktreeUseCase } from '../application/use-cases/reconcile-worktree.js';
import { EnrichClaudeActivityUseCase } from '../application/use-cases/enrich-claude-activity.js';
import { GetClaudeUsageUseCase } from '../application/use-cases/get-claude-usage.js';
import { ProcessHookEventUseCase } from '../application/use-cases/process-hook-event.js';
import { IngestCliSessionUseCase } from '../application/use-cases/ingest-cli-session.js';
import { RememberCliSessionUseCase } from '../application/use-cases/remember-cli-session.js';
import type { PgUserStore } from './adapters/pg-user-store.adapter.js';
import type { SessionManager } from './auth/session-manager.js';
import type { SupabaseUserStore } from './adapters/supabase/supabase-user-store.adapter.js';
import type { SupabaseSessionManager } from './adapters/supabase/supabase-session-manager.adapter.js';
import { CreateSessionFromTicketUseCase } from '../application/use-cases/create-session-from-ticket.js';
import { DetectMergeUseCase } from '../application/use-cases/detect-merge.js';
import { RenameSessionUseCase } from '../application/use-cases/rename-session.js';
import { ImportSlackMessageUseCase } from '../application/use-cases/import-slack-message.js';
import { BackfillPRTicketUseCase } from '../application/use-cases/backfill-pr-ticket.js';
import { ImportFromSourceUseCase } from '../application/use-cases/import-from-source.js';
import { GetImportBrowseUseCase } from '../application/use-cases/get-import-browse.js';
import { ImportSourceRegistry } from '../application/services/import-sources/registry.js';
import { GitHubIssueImportAdapter } from '../application/services/import-sources/github-issue.adapter.js';
import { GitHubPrImportAdapter } from '../application/services/import-sources/github-pr.adapter.js';
import { SlackMessageImportAdapter } from '../application/services/import-sources/slack-message.adapter.js';
import { PostCommentUseCase } from '../application/use-cases/post-comment.js';
import { TimelineAnnotationsUseCase } from '../application/use-cases/timeline-annotations.js';
import { TicketTodosUseCase } from '../application/use-cases/ticket-todos.js';
import { ResolveMentionUseCase } from '../application/use-cases/resolve-mention.js';
import { SubmitDeliverableUseCase } from '../application/use-cases/submit-deliverable.js';
import { ManageDeliverableTypesUseCase } from '../application/use-cases/manage-deliverable-types.js';
import { GetTicketContextUseCase } from '../application/use-cases/get-ticket-context.js';
import { CreatePersonaUseCase } from '../application/use-cases/create-persona.js';
import { UpdatePersonaUseCase } from '../application/use-cases/update-persona.js';
import { ClaudeCodeSkillsUseCase } from '../application/use-cases/claude-code-skills.js';
import { ClaudeCodeSkillScanner } from '../application/services/claude-code-skill-scanner.js';
import { DeletePersonaUseCase } from '../application/use-cases/delete-persona.js';
import { CreateSkillUseCase } from '../application/use-cases/create-skill.js';
import { UpdateSkillUseCase } from '../application/use-cases/update-skill.js';
import { DeleteSkillUseCase } from '../application/use-cases/delete-skill.js';
import { ExecuteAgentUseCase } from '../application/use-cases/execute-agent.js';
import { WakeWaitingAgentsUseCase } from '../application/use-cases/wake-waiting-agents.js';
import { AutoReviewWorkflowUseCase } from '../application/use-cases/auto-review-workflow.js';
import { CreatePanelUseCase } from '../application/use-cases/create-panel.js';
import { UpdatePanelUseCase } from '../application/use-cases/update-panel.js';
import { DeletePanelUseCase } from '../application/use-cases/delete-panel.js';
import { RunPanelUseCase } from '../application/use-cases/run-panel.js';
import { GenerateTicketSummaryUseCase } from '../application/use-cases/generate-ticket-summary.js';
import { GenerateCliSessionSummaryUseCase } from '../application/use-cases/generate-cli-session-summary.js';
import { AgentStepExecutor } from '../application/services/step-executors/agent-step-executor.js';
import { SkillStepExecutor } from '../application/services/step-executors/skill-step-executor.js';
import { PanelStepExecutor } from '../application/services/step-executors/panel-step-executor.js';
import { HumanGateStepExecutor } from '../application/services/step-executors/human-gate-step-executor.js';
import { NativeStepExecutor } from '../application/services/step-executors/native-step-executor.js';
import { RouteStepExecutor } from '../application/services/step-executors/route-step-executor.js';
import { WorkflowStepExecutor } from '../application/services/step-executors/workflow-step-executor.js';
import { NativeOperationRegistry } from '../application/services/native-operations/registry.js';
import { ApplyNativeActionsUseCase } from '../application/use-cases/apply-native-actions.js';
import type { TriggerWorkflowRunPort } from '../application/services/native-operations/types.js';
import { WorkflowTemplateNotFoundError } from '../domain/errors.js';
import { ApplyTicketMutationUseCase } from '../application/use-cases/apply-ticket-mutation.js';
import { CreateTicketUseCase } from '../application/use-cases/create-ticket.js';
import { WorkflowOrchestrator } from '../application/services/workflow-orchestrator.js';
import { RunWorkflowStepUseCase } from '../application/use-cases/run-workflow-step.js';
import { CreateWorkflowRunUseCase } from '../application/use-cases/create-workflow-run.js';
import { CreateRoutineUseCase } from '../application/use-cases/create-routine.js';
import { UpdateRoutineUseCase, DeleteRoutineUseCase } from '../application/use-cases/update-routine.js';
import { RunRoutineUseCase } from '../application/use-cases/run-routine.js';
import { ResolveHumanGateUseCase } from '../application/use-cases/resolve-human-gate.js';
import { ResolveAmbiguousRouteUseCase } from '../application/use-cases/resolve-ambiguous-route.js';
import { RetryStepUseCase } from '../application/use-cases/retry-step.js';
import { CancelWorkflowRunUseCase } from '../application/use-cases/cancel-workflow-run.js';
import { RecoverOrphanedWorkflowStepsUseCase } from '../application/use-cases/recover-orphaned-workflow-steps.js';
import { GetRelevantSummariesUseCase } from '../application/use-cases/get-relevant-summaries.js';
import { RetrieveContextUseCase } from '../application/use-cases/retrieve-context.js';
import { MemoryKernel } from '../application/memory/memory-kernel.js';
import { MemoryEventListener } from '../application/memory/memory-event-listener.js';
import { MemorySweeper } from '../application/memory/memory-sweeper.js';
import { MemoryConsolidator } from '../application/memory/memory-consolidator.js';
import { buildEmbeddingProvider } from './adapters/embeddings/build-embedding-provider.js';
import { BackfillMemoryUseCase } from '../application/use-cases/backfill-memory.js';
import { AskMemoryUseCase } from '../application/use-cases/ask-memory.js';
import { MemorySynthesiser } from '../application/memory/memory-synthesiser.js';
import { CoachPersonaUseCase } from '../application/use-cases/coach-persona.js';
import { SynthesiseMemoryUseCase } from '../application/use-cases/synthesise-memory.js';
import { CurateMemoryUseCase } from '../application/use-cases/curate-memory.js';
import { RememberConversationUseCase } from '../application/use-cases/remember-conversation.js';
import { DistilExecutionTraceUseCase } from '../application/use-cases/distil-execution-trace.js';
import { BenchMemoryUseCase } from '../application/use-cases/bench-memory.js';
import { TransformersEmbeddingAdapter } from './adapters/embeddings/transformers-embedding.adapter.js';
import { TmuxCliAdapter } from './adapters/tmux-cli.adapter.js';
import { GitCliAdapter } from './adapters/git-cli.adapter.js';
import { GitHubGraphQLAdapter } from './adapters/github-graphql.adapter.js';
import { ClaudeSlackImportAdapter } from './adapters/claude-slack-import.adapter.js';
import { ClaudeSlackThreadSynthesizer } from './adapters/claude-slack-thread-synthesizer.js';
import { FileSlackConnectionStore } from './adapters/file-slack-connection.store.js';
import { SlackImportRouter } from './adapters/slack-import-router.js';
import { SlackWebApiClient } from './adapters/slack-web-api.client.js';
import { ManageSlackConnectorUseCase } from '../application/use-cases/manage-slack-connector.js';
import { ManageJevConnectorUseCase } from '../application/use-cases/manage-jev-connector.js';
import { FileJevConnectionStore } from './adapters/file-jev-connection.store.js';
import { TypeSafeApiClient } from './adapters/typesafe-api.client.js';
import { PinoLoggerAdapter } from './adapters/pino-logger.adapter.js';
import { ClaudeStateAdapter } from './adapters/claude-state.adapter.js';
import { ApiClaudeUsageAdapter } from './adapters/api-claude-usage.adapter.js';
import { DomainEventLogEntity } from '../domain/entities/domain-event-log.entity.js';
import { resolveStorageDriver, createStores } from './adapters/storage-factory.js';
import { CachedSessionStore } from './adapters/cached-session-store.js';
import { CachedTicketStore } from './adapters/cached-ticket-store.js';
import { CachedPersonaStore } from './adapters/cached-persona-store.js';
import { CachedAgentEventStore } from './adapters/cached-agent-event-store.js';
import { isRemoteCacheSync, type RemoteCacheSync } from '../application/ports/remote-cache-sync.port.js';
import { remoteExec, remoteShellExec, RemoteHostFs } from './host/remote.js';
import { RemotePtyAdapter } from './host/remote-pty.adapter.js';
import { PinnedStatusService } from '../domain/services/pinned-status.service.js';
import { ActionRunService } from '../domain/services/action-run.service.js';
import { WorktreeActionsService, migrateLegacySetupHooks } from '../application/services/worktree-actions.service.js';
import { BinaryDiagnosisService, BINARY_DIAGNOSIS_TIMEOUT_MS } from '../domain/services/binary-diagnosis.service.js';
import { TmuxTerminalRunner } from './adapters/tmux-terminal-runner.js';
import { remoteStreamShellExec, gatewayStreamsExec, StreamExecUnavailableError } from './host/stream-exec.js';
import type { ActionRun, ActionRunCapabilities } from '@fleex/shared';
import { parseRepoRef } from '@fleex/shared';
import { SuggestActionUseCase } from '../application/use-cases/suggest-action.js';
import { DeliverableVersionsUseCase } from '../application/use-cases/deliverable-versions.js';
import { SuggestVersionNameUseCase } from '../application/use-cases/suggest-version-name.js';
import { ClaudeJsonModel, ShellBinaryLookup, createAiAvailability } from './adapters/actions-ai.adapters.js';
import { IconifyClient } from './adapters/iconify.client.js';

const DEFAULT_GATEWAY_URL = 'http://localhost:3001';

export async function createContainer() {
  const logger = new PinoLoggerAdapter();

  const gatewayUrl = process.env['HOST_GATEWAY_URL'] || DEFAULT_GATEWAY_URL;
  const hostHomedir = process.env['HOST_HOMEDIR'] || homedir();

  // Gateway — always remote
  const execFn = remoteExec(gatewayUrl);
  const shellExecFn = remoteShellExec(gatewayUrl);
  const hostFs = new RemoteHostFs(gatewayUrl);
  const ptyAdapter = new RemotePtyAdapter(gatewayUrl, logger);

  logger.info('Gateway configured', { gatewayUrl });

  // Storage driver selection via FLEEX_STORAGE_DRIVER env var
  // Config is now created by the storage factory alongside all other stores.
  const driver = resolveStorageDriver();
  logger.info('Storage driver selected', { driver });

  const {
    configStore: config,
    sessionStore,
    ticketStore,
    agentTokenStore,
    commentStore,
    annotationStore,
    factoryStore,
    todoStore,
    mentionStore,
    deliverableStore,
    deliverableVersionStore,
    personaStore,
    agentEventStore,
    domainEventLogStore,
    skillStore,
    claudeCodeSkillStore,
    panelStore,
    kvStore,
    fileStore,
    fileMetaStore,
    ticketGroupStore,
    workflowTemplateStore,
    workflowRunStore,
    stepRunStore,
    routineStore,
    memoryStore,
  } = await createStores(driver, { execFn, hostFs, homedir: hostHomedir, logger });

  // Wrap stores with write-through in-memory cache (zero DB queries on 1s tick).
  // Shadow the original variables so all downstream code uses cached versions.
  const sessionStore_ = new CachedSessionStore(sessionStore);
  await sessionStore_.warmUp();
  const ticketStore_ = new CachedTicketStore(ticketStore);
  await ticketStore_.warmUp();
  const personaStore_ = new CachedPersonaStore(personaStore);
  await personaStore_.warmUp();
  const agentEventStore_ = new CachedAgentEventStore(agentEventStore);
  await agentEventStore_.warmUp();

  // Caches that can re-sync themselves from shared storage when a sibling
  // instance's write arrives over the hub. Any cache implementing
  // RemoteCacheSync is picked up automatically — see onRemoteEvent below.
  const remoteCaches: RemoteCacheSync[] = [sessionStore_, ticketStore_, personaStore_, agentEventStore_].filter(
    isRemoteCacheSync,
  );

  const tmux = new TmuxCliAdapter(execFn, logger);
  const git = new GitCliAdapter(execFn, logger);

  // Auth stores (database-backed features)
  let userStore: PgUserStore | SupabaseUserStore | null = null;
  let sessionManager: SessionManager | SupabaseSessionManager | null = null;

  if (driver === 'supabase') {
    const supabaseUrl = process.env['FLEEX_SUPABASE_URL'];
    const supabaseKey = process.env['FLEEX_SUPABASE_KEY'];
    if (supabaseUrl && supabaseKey) {
      const { SupabaseConnection } = await import('./adapters/supabase/connection.js');
      const { SupabaseUserStore: SbUser } = await import('./adapters/supabase/supabase-user-store.adapter.js');
      const { SupabaseSessionManager: SbSess } = await import('./adapters/supabase/supabase-session-manager.adapter.js');

      const supabaseDbUrl = process.env['FLEEX_SUPABASE_DB_URL'];
      const conn = new SupabaseConnection(supabaseUrl, supabaseKey, supabaseDbUrl, logger);
      await conn.init();

      userStore = new SbUser(conn);
      sessionManager = new SbSess(conn);
      logger.info('Supabase auth stores initialized');
    }
  } else if (driver === 'pgsql') {
    const databaseUrl = process.env['DATABASE_URL'] || process.env['FLEEX_PGSQL_URL'];
    if (databaseUrl) {
      const { createDbPool } = await import('./database/db.js');
      const { PgUserStore: PgUser } = await import('./adapters/pg-user-store.adapter.js');
      const { SessionManager: SessMgr } = await import('./auth/session-manager.js');

      const db = await createDbPool(logger);
      userStore = new PgUser(db, logger);
      sessionManager = new SessMgr(db);
      logger.info('PostgreSQL auth stores initialized');
    }
  }

  const namingService = new SessionNamingService();
  // groupingService created below after resolver is initialized
  const claudeState = new ClaudeStateAdapter(shellExecFn, hostFs, hostHomedir, logger);

  const enrichClaudeActivity = new EnrichClaudeActivityUseCase(claudeState, logger);

  // Claude usage
  const claudeUsageAdapter = new ApiClaudeUsageAdapter(execFn, hostFs, hostHomedir, logger);
  const getClaudeUsage = new GetClaudeUsageUseCase(claudeUsageAdapter, logger);

  // Repository dashboard services
  const repositoryCache = new RepositoryCache();
  const githubGraphql = new GitHubGraphQLAdapter(execFn, logger);
  // Import-source adapters for GitHub (the Slack one needs the slow SDK adapter
  // built later; the registry is assembled once all three exist).
  const githubIssueImportAdapter = new GitHubIssueImportAdapter(githubGraphql, logger);
  const githubPrImportAdapter = new GitHubPrImportAdapter(githubGraphql, logger);
  const repositoryRefreshScheduler = new RepositoryRefreshScheduler(githubGraphql, repositoryCache, logger);
  const repositoryResolver = new RepositoryResolver(execFn, logger);
  const githubDiscovery = new GithubDiscovery(execFn, logger);

  // Bare clone infrastructure
  const resolver = new RepoPathResolver(config.get().basePath);
  const groupingService = new SessionGroupingService(resolver, ticketStore_);
  const overlayManager = new OverlayManager(hostFs, resolver, execFn, config, logger, git);
  const bareCloneManager = new BareCloneManager(git, hostFs, resolver, execFn, logger, overlayManager);

  const createSession = new CreateSessionUseCase(tmux, sessionStore_, namingService, git, config, logger);
  const renameSession = new RenameSessionUseCase(tmux, sessionStore_, namingService, logger);
  const createWorktreeUC = new CreateWorktreeUseCase(git, logger, bareCloneManager, overlayManager, resolver);
  const rebaseTicketWorktree = new RebaseTicketWorktreeUseCase(git, createWorktreeUC, agentEventStore_, sessionStore_, logger);
  const detectMerge = new DetectMergeUseCase(ticketStore_, logger, (prs) => githubGraphql.fetchPRStates(prs));
  const createSessionFromTicket = new CreateSessionFromTicketUseCase(
    ticketStore_, createSession, createWorktreeUC, git, config, logger, resolver,
  );
  const backfillPRTicket = new BackfillPRTicketUseCase(ticketStore_, logger, githubPrImportAdapter);

  // Agent collaboration use cases
  const postComment = new PostCommentUseCase(commentStore, mentionStore, ticketStore_, logger);
  const resolveMention = new ResolveMentionUseCase(mentionStore, ticketStore_, logger);
  const submitDeliverable = new SubmitDeliverableUseCase(deliverableStore, ticketStore_, config, logger, deliverableVersionStore);
  const getRelevantSummaries = new GetRelevantSummariesUseCase(deliverableStore, ticketStore_);
  // The embedding provider is constructed unconditionally but loads its model
  // lazily, so an instance that never opts into the semantic engine pays nothing.
  // Which encoder, and where it runs, are both settings. The provider is built
  // eagerly but loads nothing until asked, so an instance on the default engine
  // pays for neither.
  const embeddingProvider = memoryStore ? buildEmbeddingProvider(config, logger) : undefined;
  const retrieveContext = new RetrieveContextUseCase(
    config, getRelevantSummaries, ticketStore_, logger, memoryStore ?? undefined, embeddingProvider,
  );
  const getTicketContext = new GetTicketContextUseCase(
    ticketStore_, commentStore, mentionStore, deliverableStore, getRelevantSummaries, ticketGroupStore, retrieveContext, annotationStore, todoStore,
  );
  // Let a width-declaring store (Supabase's `vector(N)` column, its index and its
  // search function) match the configured encoder. Idempotent, and the only thing
  // that can repair a project whose pgvector extension was enabled — or whose
  // encoder was changed — after the migrations had already recorded themselves.
  if (memoryStore?.prepare && embeddingProvider) {
    await memoryStore.prepare(embeddingProvider.dimensions).catch((error: unknown) => {
      logger.warn('Memory store could not be prepared for the configured encoder', {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  const memoryKernel = memoryStore && embeddingProvider
    ? new MemoryKernel(memoryStore, embeddingProvider, logger)
    : null;
  const backfillMemory = memoryKernel
    ? new BackfillMemoryUseCase(
        memoryKernel, ticketStore_, commentStore, deliverableStore, personaStore_, skillStore, logger,
        ticketGroupStore, kvStore,
      )
    : null;

  // Agent personas use cases
  const createPersona = new CreatePersonaUseCase(personaStore_, logger);
  const updatePersona = new UpdatePersonaUseCase(personaStore_, logger);
  const deletePersona = new DeletePersonaUseCase(personaStore_, logger, claudeCodeSkillStore);

  // Skill CRUD use cases
  const createSkill = new CreateSkillUseCase(skillStore, personaStore_, logger);
  const updateSkill = new UpdateSkillUseCase(skillStore, personaStore_, logger);
  const deleteSkill = new DeleteSkillUseCase(skillStore, logger);

  // Panel CRUD use cases
  const createPanel = new CreatePanelUseCase(panelStore, personaStore_, logger);
  const updatePanel = new UpdatePanelUseCase(panelStore, personaStore_, logger);
  const deletePanel = new DeletePanelUseCase(panelStore, logger);
  // The ONE global limit on concurrent Claude Agent SDK executions, shared by
  // every source (mentions, skills, panels, workflow steps, summaries).
  const sdkLimiter = new SdkConcurrencyLimiter(() => config.get().agentMaxConcurrency ?? DEFAULT_AGENT_MAX_CONCURRENCY);

  // Depends on the SDK limiter, so it is built here rather than beside the rest
  // of the memory wiring above.
  const askMemory = memoryStore ? new AskMemoryUseCase(retrieveContext, sdkLimiter, logger) : null;

  // Everything that reads the index and writes prose shares one synthesiser, so
  // they all get the same guarantees: no tools, no agentic turns, one slot.
  const memorySynthesiser = new MemorySynthesiser(sdkLimiter, logger);
  const coachPersona = memoryStore
    ? new CoachPersonaUseCase(personaStore_, retrieveContext, memorySynthesiser, logger)
    : null;
  const benchMemory = new BenchMemoryUseCase(logger, memoryStore ?? undefined, embeddingProvider);
  const synthesiseMemory = memoryStore
    ? new SynthesiseMemoryUseCase(retrieveContext, memorySynthesiser, logger, submitDeliverable)
    : null;

  const runPanel = new RunPanelUseCase(panelStore, personaStore_, mentionStore, ticketStore_, postComment, submitDeliverable, getTicketContext, createWorktreeUC, agentEventStore_, config, logger, sdkLimiter);

  const autoReviewWorkflow = new AutoReviewWorkflowUseCase(mentionStore, ticketStore_, config, logger);
  const executeAgent = new ExecuteAgentUseCase(personaStore_, mentionStore, postComment, resolveMention, submitDeliverable, getTicketContext, agentEventStore_, ticketStore_, createWorktreeUC, config, logger, autoReviewWorkflow, sdkLimiter, skillStore);

  const generateTicketSummary = new GenerateTicketSummaryUseCase(ticketStore_, commentStore, deliverableStore, git, config, logger, resolver, sdkLimiter);

  // Slack message import. With a token saved in Settings → Connectors, Fleex reads
  // the Slack API itself and only asks Claude for the summary; without one it
  // falls back to Claude's native Slack integration via the Agent SDK. The router
  // sits behind SlackImportPort, so every surface gets the fast path.
  const slackConnectionStore = new FileSlackConnectionStore(hostFs, execFn, hostHomedir, logger);
  const slackWebApi = new SlackWebApiClient();
  const manageSlackConnector = new ManageSlackConnectorUseCase(slackConnectionStore, slackWebApi, logger);
  // The Jev key (TypeSafe API) of the Factory's Jev stations: kept beside the Slack connection, read once at boot so
  // a station knows at once whether it can ask.
  const jevConnectionStore = new FileJevConnectionStore(hostFs, execFn, hostHomedir, logger);
  const typeSafeApi = new TypeSafeApiClient();
  const manageJevConnector = new ManageJevConnectorUseCase(jevConnectionStore, typeSafeApi, logger);
  void jevConnectionStore.get();
  const slackImportAdapter = new SlackImportRouter(
    slackConnectionStore,
    slackWebApi,
    new ClaudeSlackThreadSynthesizer(sdkLimiter, logger),
    new ClaudeSlackImportAdapter(sdkLimiter, logger),
    logger,
  );
  const importSlackMessage = new ImportSlackMessageUseCase(ticketStore_, slackImportAdapter, logger);

  // Import-source registry: one adapter per source, keyed by source id. Powers
  // the preview/import routes and the legacy import aliases.
  const slackMessageImportAdapter = new SlackMessageImportAdapter(slackImportAdapter, logger);
  const importSourceRegistry = new ImportSourceRegistry([
    githubIssueImportAdapter,
    githubPrImportAdapter,
    slackMessageImportAdapter,
  ]);
  const importFromSource = new ImportFromSourceUseCase(importSourceRegistry, ticketStore_, logger);
  const getImportBrowse = new GetImportBrowseUseCase({
    graphql: githubGraphql,
    cache: repositoryCache,
    execFn,
    ticketStore: ticketStore_,
    getRepos: () => {
      const resolved = config.get().resolvedRepositories;
      if (!Array.isArray(resolved)) return [];
      return resolved
        .filter((entry): entry is string => typeof entry === 'string' && entry.includes('/'))
        .map((entry) => {
          const [org, name] = entry.split('/');
          return { org: org!, name: name! };
        });
    },
    logger,
  });

  const wakeWaitingAgents = new WakeWaitingAgentsUseCase(mentionStore, executeAgent, logger);

  // Domain event bus
  // Two buses to support multi-instance fan-out without duplicating side-effects:
  //   - eventBus: events emitted by THIS server's use-cases. Carries side-effects
  //     (auto-trigger, auto-review, etc.) AND broadcasts to local WS clients AND
  //     publishes to the hub.
  //   - remoteEventBus: events received FROM the hub (other servers). Carries
  //     broadcasts only — never side-effects, never re-audited, never re-published.
  const eventBus = new EventBus();
  // The single write path of a deliverable's content (#992).
  const deliverableVersions = new DeliverableVersionsUseCase(
    deliverableStore, deliverableVersionStore, ticketStore_, config, logger, eventBus,
  );
  executeAgent.setDeliverableVersions(deliverableVersions);
  const timelineAnnotations = new TimelineAnnotationsUseCase(annotationStore, ticketStore_, commentStore, (e) => eventBus.emit(e));
  const ticketTodos = new TicketTodosUseCase(
    todoStore,
    ticketStore_,
    (e) => eventBus.emit(e),
    () => {
      const { humanDisplayName, humanMentionName } = config.get();
      return humanDisplayName || humanMentionName || 'user';
    },
    async (slug) => (await personaStore_.getAll()).some((p) => p.name.toLowerCase() === slug),
  );
  const remoteEventBus = new EventBus();

  // Human-readable identity of this process, shared by the audit trail and the
  // routine claims. Distinct from `serverId` below on purpose: `serverId` must
  // be unique per process for the hub's own-event filter, whereas this one is
  // meant to be recognisable ("mbp-olivier:3001") in a row a human reads.
  const instanceId = process.env['FLEEX_INSTANCE_ID'] ?? `${hostname()}:${process.env['PORT'] ?? '3000'}`;

  // Whether this instance is allowed to fire scheduled routines at all — see
  // scheduler-role.ts. Resolved here so the HTTP layer can explain the answer
  // rather than leaving a disarmed instance looking broken.
  const schedulerRole = resolveSchedulerRole({
    env: process.env,
    repoDir: process.env['FLEEX_REPO_DIR'] ?? process.cwd(),
    homedir: homedir(),
    dirExists: (p) => existsSync(p),
    realPath: (p) => {
      try {
        return realpathSync.native(p);
      } catch {
        return p;
      }
    },
  });

  // Routine scheduler. Constructed here (it needs the bus) but its stores and
  // launch use case are setter-injected further down, once the workflow engine
  // they depend on exists.
  const routineScheduler = new RoutineSchedulerService(eventBus, logger, instanceId);
  routineScheduler.registerBusHandlers(eventBus);

  // Per-workspace deliverable-type backoffice (CRUD + usage + reassignment).
  const manageDeliverableTypes = new ManageDeliverableTypesUseCase(config, deliverableStore, logger, eventBus);

  // Ticket mutation use-cases — the single write path shared by the HTTP routes
  // and the native workflow steps, so the two can never drift apart.
  const createTicket = new CreateTicketUseCase(ticketStore_, eventBus);
  const applyTicketMutation = new ApplyTicketMutationUseCase(ticketStore_, eventBus);

  const repoLinks: RepoLinkDeps = { ticketStore: ticketStore_, resolver, git, createWorktree: createWorktreeUC, repositoryCache, githubGraphql, eventBus, logger };
  // Experimental Factory (src/factory), behind `factoryEnabled`. Null where the storage driver has no factory tables.
  const factory = createFactoryModule({
    store: factoryStore, config, ticketStore: ticketStore_, skillStore, personaStore: personaStore_, agentEventStore: agentEventStore_,
    executeAgent, runPanel, applyTicketMutation, submitDeliverable, deliverableVersions, postComment, eventBus, logger, createTicket, ticketGroupStore,
    commentStore, deliverableStore,
    jev: { port: typeSafeApi, key: async () => (await jevConnectionStore.get())?.key ?? null, ready: () => jevConnectionStore.peek() !== null },
    /* a Scheduler's repositories: cloned as a run's workspace clones them, but a failure is told instead of skipped */
    readRepository: async (ref) => {
      const repo = parseRepoRef(ref);
      if (!repo) throw new Error('not an org/name reference');
      await bareCloneManager.ensureBareClone(repo.org, repo.name, `git@github.com:${repo.org}/${repo.name}.git`);
    },
    /* the webhooks: their keys, log and counters beside the floor's tables, and a ticket created as the HTTP route creates one */
    webhookStore: factoryStore,
    /* the GitHub Intakes: their state beside the floor's tables, GitHub read through gh, the files of an issue kept as uploads are */
    githubStore: factoryStore,
    githubProjects: new GitHubProjectAdapter(execFn),
    saveFile: async (file) => {
      const id = randomUUID();
      await fileStore.save(id, file.bytes, file.mimeType);
      await fileMetaStore.save(FileMetadataEntity.create({ id, originalName: file.name || 'file', mimeType: file.mimeType, sizeBytes: file.bytes.length }));
      return { id };
    },
    /* the Gmail intakes read the mailbox through gogcli, as the agenda reads the calendar */
    mail: new GogMailSource({ logger }),
    /* the conditions of arms and tolls on pull requests read them as the PR chip does */
    github: githubGraphql,
    /* a Set gantry's repository lines: linked as from the page, with the worktree */
    repos: {
      link: (ticketId, ref) => linkRepository(repoLinks, ticketId, ref),
      unlink: (ticketId, ref) => unlinkRepository(repoLinks, ticketId, ref),
    },
    /* script stations: the host's shell, and where a ticket's workspace and worktrees are */
    host: {
      shell: (command, options) => shellExecFn(command, { cwd: options.cwd, timeout: options.timeoutMs }),
      exists: (path) => hostFs.exists(path),
      workspacePath: (id) => resolver.workspacePath(id),
      workspaceRepoPath: (id, name) => resolver.workspaceRepoPath(id, name),
    },
  });
  // A run launched by hand on a ticket of the floor (@mention, skill, panel, workflow) is activity the floor shows.
  if (factory) agentEventStore_.addExecutionLifecycleListener((e) => factory.executionChanged(e));

  // Unique per-process server identifier — used to filter our own events on the hub fan-out.
  const serverId = process.env['FLEEX_INSTANCE_ID'] ?? randomUUID();

  // Claude Code skills (SKILL.md on this machine) mirrored as Fleex skills.
  // Scoped to this machine: servers on one host share skills, not the port.
  const claudeCodeHostId = process.env['FLEEX_INSTANCE_ID'] ?? hostname();
  const listRepositories = new ListRepositoriesUseCase(git, config, logger, hostFs, resolver);
  const claudeCodeSkillScanner = new ClaudeCodeSkillScanner(
    hostFs, execFn, hostHomedir, () => listRepositories.execute(), logger,
  );
  const claudeCodeSkills = new ClaudeCodeSkillsUseCase(
    claudeCodeSkillStore, claudeCodeSkillScanner, skillStore, personaStore_, ticketStore_, claudeCodeHostId, logger,
  );

  executeAgent.claudeCodeSkills = claudeCodeSkills;

  const domainEventListener = new DomainEventListener({
    eventBus,
    personaStore: personaStore_,
    skillStore,
    claudeCodeSkills,
    ticketStore: ticketStore_,
    mentionStore,
    commentStore,
    deliverableStore,
    autoReviewWorkflow,
    executeAgent,
    wakeWaitingAgents,
    runPanel,
    generateTicketSummary,
    logger,
  });
  domainEventListener.register();

  // Keeps the retrieval index current. A sibling of the listener above, on the
  // same local bus: ingestion is a side-effect, so hub-relayed events must not
  // reach it or every instance would re-embed every other instance's writes. It
  // checks the engine setting per event, so an instance on the default engine
  // queues nothing.
  const memoryEventListener = memoryKernel
    ? new MemoryEventListener({
        bus: eventBus,
        kernel: memoryKernel,
        config,
        ticketStore: ticketStore_,
        commentStore,
        deliverableStore,
        personaStore: personaStore_,
        skillStore,
        ticketGroupStore,
        kvStore,
        mentionStore,
        logger,
      })
    : null;
  memoryEventListener?.register();

  // Comes back for the rows ingestion had to store without a vector — the model
  // is fetched once, and everything written while that is in flight would
  // otherwise stay in the table and out of every query. Started in main.ts.
  const memorySweeper = memoryKernel ? new MemorySweeper(memoryKernel, config, logger) : null;

  // Learns, once a night, from the times a human corrected an agent unprompted —
  // the exchanges `mention.woken_up` never sees. Started in main.ts; armed only
  // where routines are, so a QA worktree does not consolidate with unmerged code.
  const memoryConsolidator = memoryKernel
    ? new MemoryConsolidator({
        config,
        kernel: memoryKernel,
        mentionStore,
        commentStore,
        ticketStore: ticketStore_,
        kvStore: kvStore ?? null,
        synthesiser: memorySynthesiser,
        logger,
        schedulerArmed: schedulerRole.armed,
      })
    : null;

  const curateMemory = new CurateMemoryUseCase(
    agentEventStore_, retrieveContext, logger, memoryKernel ?? undefined,
  );
  const rememberConversation = new RememberConversationUseCase(
    retrieveContext, memorySynthesiser, logger, memoryKernel ?? undefined,
  );
  const distilExecutionTrace = new DistilExecutionTraceUseCase(
    ticketStore_, retrieveContext, memorySynthesiser, git, logger, memoryKernel ?? undefined,
  );
  // Fire-and-forget, so a trace that cannot be distilled never affects the run.
  executeAgent.onExecutionTrace = (trace) => {
    distilExecutionTrace.execute(trace).catch((error: unknown) => {
      logger.warn('Execution trace distillation failed', {
        executionId: trace.executionId,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  };

  // Remote listener — only broadcasts UI updates from events received via the hub.
  // It SHARES the BroadcastRegistrar instance with the local listener so that
  // setTicketBroadcast / setPersonaBroadcast / setSkillBroadcast (called by WS
  // plugins on `domainEventListener`) also affect remote events.
  const remoteDomainEventListener = new RemoteDomainEventListener(
    remoteEventBus,
    domainEventListener.getBroadcastRegistrar(),
  );
  remoteDomainEventListener.register();

  // Hub wiring — active only when FLEEX_EVENT_HUB_URL is set. Works with any
  // storage driver (cloud mode with Supabase/PgSQL, but also local dev with
  // SQLite when two instances share ~/.fleex/fleex.db via main + worktree).
  let hubClient: HubClient | null = null;
  let hubPublisher: HubEventPublisherPort = new NullHubEventPublisher();
  const hubUrl = process.env['FLEEX_EVENT_HUB_URL'];
  if (hubUrl) {
    hubClient = new HubClient({
      url: hubUrl,
      token: process.env['FLEEX_EVENT_HUB_TOKEN'],
      serverId,
      logger,
      onRemoteEvent: async (e) => {
        // Re-sync write-through caches from shared storage BEFORE dispatching,
        // so downstream listeners (UI broadcasts) read the sibling's write
        // rather than our stale cache. Failures must not block the broadcast.
        for (const cache of remoteCaches) {
          try {
            await cache.applyRemoteEvent(e);
          } catch (err) {
            logger.warn('Remote cache sync failed', {
              eventType: e.type,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        remoteEventBus.emit(e);
      },
    });
    hubClient.start();
    hubPublisher = new HubEventPublisher(hubClient);
    logger.info('Event hub configured', { url: hubUrl, serverId });
  } else {
    logger.info('Event hub disabled (FLEEX_EVENT_HUB_URL not set) — running single-instance');
  }

  // Publish every locally-emitted event to the hub (no-op if hub disabled).
  // The publisher itself filters HUB_SHARED_EXCLUDED — session/worktree events
  // reference process-local resources (PTYs, host paths) and have no meaning
  // on other instances.
  eventBus.on('*', (event) => hubPublisher.publish(event));

  // Persist all domain events to the audit trail (originator only — remoteEventBus
  // is NOT audited so each event keeps a single audit row across the cluster).
  // Events listed here are intentionally excluded — they are high-frequency,
  // ephemeral signals (driven by Claude Code hooks) whose source of truth is
  // already the corresponding entity row. Persisting them would also create
  // duplicates per running instance when storage is shared (Supabase/pgsql).
  const AUDIT_EXCLUDED_EVENTS = new Set<string>([
    'session.hookStatusChanged',
  ]);
  eventBus.on('*', (event) => {
    if (AUDIT_EXCLUDED_EVENTS.has(event.type)) return;
    const entry = DomainEventLogEntity.create({
      id: randomUUID(),
      eventType: event.type,
      payload: { ...event } as Record<string, unknown>,
      instanceId,
      occurredAt: event.occurredAt,
    });
    return domainEventLogStore.save(entry);
  });

  // Wire eventBus + config (avoids circular constructor dep)
  createWorktreeUC.eventBus = eventBus;
  executeAgent.eventBus = eventBus;
  // Re-drain the per-(agent,ticket) queue when a thread frees its lane via an
  // external resolve/delete (e.g. manual UI resolve of a waiting_for_info mention).
  executeAgent.subscribeToBus(eventBus);
  executeAgent.fileMetaStore = fileMetaStore;
  executeAgent.fileStore = fileStore;
  executeAgent.bareCloneManager = bareCloneManager;
  executeAgent.resolver = resolver;
  runPanel.eventBus = eventBus;
  runPanel.fileMetaStore = fileMetaStore;
  runPanel.fileStore = fileStore;
  runPanel.bareCloneManager = bareCloneManager;
  runPanel.resolver = resolver;
  // Makes each panel-spawned SDK session (members + orchestrator) abortable via
  // the Terminate endpoint, just like persona/skill/workflow executions.
  runPanel.executionRegistry = executeAgent;
  generateTicketSummary.eventBus = eventBus;
  autoReviewWorkflow.eventBus = eventBus;
  // Slack import synthesizes in the background and patches the ticket via ticket.updated.
  importSlackMessage.eventBus = eventBus;

  // ── Phase B: Workflow orchestration ──────────────────────────────────────
  // Stores are non-null for sqlite and supabase adapters, null for json/pgsql.
  let createWorkflowRun: CreateWorkflowRunUseCase | null = null;
  let resolveHumanGate: ResolveHumanGateUseCase | null = null;
  let resolveAmbiguousRoute: ResolveAmbiguousRouteUseCase | null = null;
  let retryStep: RetryStepUseCase | null = null;
  let cancelWorkflowRun: CancelWorkflowRunUseCase | null = null;
  let workflowOrchestrator: WorkflowOrchestrator | null = null;
  // Routines ride on the same stores as workflows: no routine without a
  // workflow engine to run it.
  let createRoutine: CreateRoutineUseCase | null = null;
  let updateRoutine: UpdateRoutineUseCase | null = null;
  let deleteRoutine: DeleteRoutineUseCase | null = null;
  let runRoutine: RunRoutineUseCase | null = null;

  if (workflowTemplateStore && workflowRunStore && stepRunStore) {
    // Step executors
    const agentStepExecutor = new AgentStepExecutor(executeAgent, config);
    const skillStepExecutor = new SkillStepExecutor(executeAgent, skillStore, personaStore_, config);
    const panelStepExecutor = new PanelStepExecutor(runPanel, config);
    const humanGateStepExecutor = new HumanGateStepExecutor(postComment, eventBus);
    // `workflow.trigger` needs CreateWorkflowRun, which needs the orchestrator,
    // which needs this very executor. The holder is filled in once both ends
    // exist (a few lines below); calling it before then is impossible — the
    // effect only runs inside a step of a run that CreateWorkflowRun started.
    const workflowTrigger: { run: TriggerWorkflowRunPort | null } = { run: null };
    const nativeStepExecutor = new NativeStepExecutor(new ApplyNativeActionsUseCase({
      ticketStore: ticketStore_,
      registry: new NativeOperationRegistry(),
      createTicket,
      applyTicketMutation,
      postComment,
      eventBus,
      triggerWorkflowRun: (p) => {
        if (!workflowTrigger.run) throw new Error('workflow.trigger: engine not wired yet');
        return workflowTrigger.run(p);
      },
    }));

    // RunWorkflowStep — orchestrator dep resolved below (circular dep pattern)
    const runWorkflowStep = new RunWorkflowStepUseCase({
      runStore: workflowRunStore,
      stepRunStore,
      orchestrator: null as never, // wired below after WorkflowOrchestrator is created
      eventBus,
      executors: {
        agent: agentStepExecutor,
        skill: skillStepExecutor,
        panel: panelStepExecutor,
        human_gate: humanGateStepExecutor,
        native: nativeStepExecutor,
        route: new RouteStepExecutor(),
        workflow: new WorkflowStepExecutor(stepRunStore),
      },
      submitDeliverable,
      deliverableVersions,
      postComment,
      agentEventStore: agentEventStore_,
      logger,
    });

    workflowOrchestrator = new WorkflowOrchestrator(runWorkflowStep, logger);

    // Resolve circular dep: runWorkflowStep.deps.orchestrator = workflowOrchestrator
    (runWorkflowStep as unknown as { deps: { orchestrator: WorkflowOrchestrator } }).deps.orchestrator = workflowOrchestrator;

    createWorkflowRun = new CreateWorkflowRunUseCase(workflowTemplateStore, workflowRunStore, workflowOrchestrator, eventBus, postComment, (ticketId) => factory?.refusesWorkflow(ticketId) ?? null);

    // Close the lazy loop opened above. Slug → template resolution lives here
    // rather than in the operation so the operation stays a pure planner.
    const templateStore = workflowTemplateStore;
    const createRun = createWorkflowRun;
    workflowTrigger.run = async ({ templateSlug, ticketId, triggeredBy, parentRunId }) => {
      const template = await templateStore.getBySlug(templateSlug);
      if (!template) throw new WorkflowTemplateNotFoundError(templateSlug);
      const run = await createRun.execute({
        ticketId, templateId: template.id, triggeredBy, triggeredFrom: 'workflow', parentRunId,
      });
      return { id: run.id };
    };
    resolveHumanGate = new ResolveHumanGateUseCase(workflowRunStore, stepRunStore, workflowOrchestrator, eventBus, postComment, logger);
    resolveAmbiguousRoute = new ResolveAmbiguousRouteUseCase(workflowRunStore, stepRunStore, workflowOrchestrator, eventBus, postComment, logger);
    retryStep = new RetryStepUseCase(workflowRunStore, stepRunStore, workflowOrchestrator, executeAgent);
    cancelWorkflowRun = new CancelWorkflowRunUseCase(workflowRunStore, stepRunStore, executeAgent, eventBus);

    if (routineStore) {
      const targetStores = { templateStore: workflowTemplateStore, personaStore: personaStore_, skillStore, panelStore };
      createRoutine = new CreateRoutineUseCase(routineStore, targetStores, logger);
      updateRoutine = new UpdateRoutineUseCase(routineStore, targetStores);
      deleteRoutine = new DeleteRoutineUseCase(routineStore);
      runRoutine = new RunRoutineUseCase(routineStore, createWorkflowRun, eventBus);
      routineScheduler.setDeps({ routineStore, runStore: workflowRunStore, runRoutine });
    }

    logger.info('Workflow orchestration wired', { driver });
  } else {
    logger.info('Workflow orchestration not available for this storage driver', { driver });
  }

  // Wire workflow deps into the domain event listener (initialized after Phase B)
  domainEventListener.setWorkflowDeps({ workflowTemplateStore, createWorkflowRun });

  // Startup recovery: mark orphaned executions, reset mentions, reload session history
  await executeAgent.init();

  // Startup recovery (workflows): mark step_runs that were running when the
  // server died as failed, and fail their parent runs, so the UI shows them
  // with a retry affordance instead of forever spinning on a dead process.
  if (workflowRunStore && stepRunStore) {
    const recoverOrphans = new RecoverOrphanedWorkflowStepsUseCase(workflowRunStore, stepRunStore, eventBus, logger);
    await recoverOrphans.execute();
  }

  const reconcileWorktree = new ReconcileWorktreeUseCase(createWorktreeUC, resolver, hostFs, bareCloneManager, git, logger, ticketStore_);

  const discoverSessions = new DiscoverExistingSessionsUseCase(tmux, sessionStore_, namingService, logger, git, resolver, ticketStore_);
  const getSessionGroups = new GetSessionGroupsUseCase(sessionStore_, tmux, groupingService, logger, enrichClaudeActivity, discoverSessions, ticketStore_, personaStore_, agentEventStore_, reconcileWorktree, hostFs, config, namingService);

  // Claude Code hook event processor (POST /api/hook). On SessionEnd it also
  // ingests finished manual CLI sessions (source='cli') for cost tracking, then
  // persists their decision trail as a `cli-session-summary` deliverable.
  const ingestCliSession = new IngestCliSessionUseCase(ticketStore_, agentEventStore_, logger);
  // Terminal sessions with no ticket to attach to: the cost hook discards them, so
  // this is the only thing that keeps what they discovered.
  const rememberCliSession = new RememberCliSessionUseCase(
    retrieveContext, memorySynthesiser, execFn, logger, memoryKernel ?? undefined,
  );
  const generateCliSessionSummary = new GenerateCliSessionSummaryUseCase(deliverableStore, logger, sdkLimiter);
  generateCliSessionSummary.eventBus = eventBus;
  const processHookEvent = new ProcessHookEventUseCase(
    sessionStore_, eventBus, logger, ingestCliSession, generateCliSessionSummary, rememberCliSession,
  );

  // Pinned actions: status probes + async runs. Both broadcast on the
  // `pinned-status` WS channel, wired by the unified WS plugin once it starts.
  let pinnedStatusBroadcast: (type: string, data: unknown) => void = () => {};
  const runShell = (command: string, options: { cwd: string; timeoutMs: number }) =>
    shellExecFn(command, { cwd: options.cwd, timeout: options.timeoutMs });
  const pinnedStatus = new PinnedStatusService({
    exec: runShell,
    cwd: hostHomedir,
    broadcast: (type, data) => pinnedStatusBroadcast(type, data),
    logger,
  });
  pinnedStatus.configure(config.get().pinnedIcons);
  // Terminal-mode actions run in their own tmux sessions; background ones stream
  // through the gateway (falling back to buffered exec on a gateway not restarted).
  const actionTerminals = new TmuxTerminalRunner(execFn, hostFs, '/tmp', logger, { instanceTag: process.env['PORT'] ?? '3000' });
  const streamShell = remoteStreamShellExec(gatewayUrl);
  // Bound below, once the worktree actions (which need the runs) exist.
  let onWorktreeRunFinished: (run: ActionRun) => void = () => {};
  const actionRuns = new ActionRunService({
    exec: runShell,
    streamExec: async (command, options) => {
      try {
        return await streamShell(command, options);
      } catch (err) {
        if (err instanceof StreamExecUnavailableError) return null;
        throw err;
      }
    },
    terminal: actionTerminals,
    defaultCwd: hostHomedir,
    broadcast: (type, data) => pinnedStatusBroadcast(type, data),
    // A finished run on an icon with a probe re-checks it at once, so the dot
    // reflects what the click just did instead of waiting a full interval.
    onFinished: (run) => {
      if (run.sourceKind === 'pinned') pinnedStatus.refresh(run.sourceId);
      if (run.sourceKind === 'worktree') onWorktreeRunFinished(run);
    },
  });

  // Worktree buttons: per-worktree commands and dev-server state (same runs and terminals).
  const legacySetup = migrateLegacySetupHooks(config.get());
  if (legacySetup) {
    await config.update(legacySetup);
    logger.info('Migrated post-checkout hooks to worktree Setup hooks');
  }
  const ticketNumberOf = async (ticketId: string): Promise<number | undefined> => (await ticketStore_.getTicketById(ticketId))?.displayId;
  overlayManager.ticketNumber = ticketNumberOf;
  const worktreeActions = new WorktreeActionsService({
    hostFs,
    getRepoInfo: (path) => git.getInfo(path),
    discoverWorktrees: (root) => overlayManager.discoverWorktrees(root),
    config,
    resolver,
    actionRuns,
    terminals: actionTerminals,
    shell: (command, options) => shellExecFn(command, { cwd: options.cwd, timeout: options.timeoutMs }),
    broadcast: (type, data) => pinnedStatusBroadcast(type, data),
    logger,
    overlay: overlayManager,
    ticketNumber: ticketNumberOf,
  });
  onWorktreeRunFinished = (run) => worktreeActions.onRunFinished(run);
  // Setup progress at worktree creation, its reserved ports, and Teardown before every removal.
  overlayManager.onSetupState = (snapshot) => worktreeActions.recordSetup(snapshot);
  overlayManager.extraHookEnv = (path) => worktreeActions.reservedEnv(path);
  git.beforeRemoveWorktree = (path) => worktreeActions.teardown(path);
  let capabilitiesCache: { at: number; value: ActionRunCapabilities } | null = null;
  const actionRunCapabilities = async (): Promise<ActionRunCapabilities> => {
    if (capabilitiesCache && Date.now() - capabilitiesCache.at < 60_000) return capabilitiesCache.value;
    const [liveOutput, terminal] = await Promise.all([gatewayStreamsExec(gatewayUrl), tmux.isAvailable()]);
    capabilitiesCache = { at: Date.now(), value: { liveOutput, terminal } };
    return capabilitiesCache.value;
  };
  const setPinnedStatusBroadcast = (fn: (type: string, data: unknown) => void) => {
    pinnedStatusBroadcast = fn;
  };

  const binaryDiagnosis = new BinaryDiagnosisService((command) =>
    shellExecFn(command, { cwd: hostHomedir, timeout: BINARY_DIAGNOSIS_TIMEOUT_MS }),
  );

  // Settings › Actions AI assistants (Haiku via the SDK, Iconify for icons).
  const iconSearch = new IconifyClient();
  const suggestAction = new SuggestActionUseCase(
    new ClaudeJsonModel(sdkLimiter),
    new ShellBinaryLookup(binaryDiagnosis),
    iconSearch,
    logger,
  );
  const suggestVersionName = new SuggestVersionNameUseCase(deliverableVersions, new ClaudeJsonModel(sdkLimiter));
  const isActionsAiAvailable = createAiAvailability(() => claudeUsageAdapter.hasCredentials());

  return {
    deliverableVersions,
    deliverableVersionStore,
    suggestVersionName,
    logger,
    gatewayUrl,
    pinnedStatus,
    actionRuns,
    actionTerminals,
    worktreeActions,
    actionRunCapabilities,
    binaryDiagnosis,
    setPinnedStatusBroadcast,
    suggestAction,
    iconSearch,
    isActionsAiAvailable,
    execFn,
    shellExecFn,
    hostFs,
    hostHomedir,
    config,
    tmux,
    pty: ptyAdapter,
    git,
    userStore,
    sessionManager,
    sessionStore: sessionStore_,
    repositoryCache,
    githubGraphql,
    repositoryResolver,
    githubDiscovery,
    repositoryRefreshScheduler,
    routineScheduler,
    schedulerRole,
    instanceId,
    resolver,
    bareCloneManager,
    overlayManager,
    createSession,
    renameSession,
    listSessions: new ListSessionsUseCase(sessionStore_, tmux, logger),
    killSession: new KillSessionUseCase(tmux, sessionStore_, logger),
    getSessionGroups,
    discoverSessions,
    processHookEvent,
    listRepositories,
    listWorktrees: new ListWorktreesUseCase(git, logger, resolver, bareCloneManager),
    worktreeCleanup: new WorktreeCleanupUseCase({
      basePath: config.get().basePath,
      git,
      hostFs,
      execFn,
      resolver,
      ticketStore: ticketStore_,
      fetchBare: (org, name) => bareCloneManager.fetch(org, name),
      fetchPRStates: (prs) => githubGraphql.fetchPRStates(prs),
      probe: new ExecWorkspaceActivityProbe(execFn),
      emit: (e) => eventBus.emit(e),
      logger,
    }),
    createWorktree: createWorktreeUC,
    rebaseTicketWorktree,
    getClaudeUsage,
    agentTokenStore,
    ticketStore: ticketStore_,
    detectMerge,
    createSessionFromTicket,
    importSlackMessage,
    backfillPRTicket,
    importFromSource,
    getImportBrowse,
    manageSlackConnector,
    manageJevConnector,
    commentStore,
    annotationStore,
    timelineAnnotations,
    todoStore,
    ticketTodos,
    mentionStore,
    deliverableStore,
    postComment,
    resolveMention,
    submitDeliverable,
    manageDeliverableTypes,
    createTicket,
    applyTicketMutation,
    factory,
    getTicketContext,
    personaStore: personaStore_,
    createPersona,
    updatePersona,
    deletePersona,
    skillStore,
    claudeCodeSkills,
    createSkill,
    updateSkill,
    deleteSkill,
    executeAgent,
    wakeWaitingAgents,
    generateTicketSummary,
    getRelevantSummaries,
    retrieveContext,
    memoryStore,
    embeddingProvider,
    memoryKernel,
    backfillMemory,
    askMemory,
    memoryEventListener,
    memorySweeper,
    memoryConsolidator,
    rememberCliSession,
    coachPersona,
    synthesiseMemory,
    curateMemory,
    rememberConversation,
    distilExecutionTrace,
    benchMemory,
    autoReviewWorkflow,
    panelStore,
    createPanel,
    updatePanel,
    deletePanel,
    runPanel,
    agentEventStore: agentEventStore_,
    domainEventLogStore,
    kvStore,
    fileStore,
    fileMetaStore,
    ticketGroupStore,
    workflowTemplateStore,
    workflowRunStore,
    stepRunStore,
    routineStore,
    createRoutine,
    updateRoutine,
    deleteRoutine,
    runRoutine,
    workflowOrchestrator,
    createWorkflowRun,
    resolveHumanGate,
    resolveAmbiguousRoute,
    retryStep,
    cancelWorkflowRun,
    eventBus,
    remoteEventBus,
    domainEventListener,
    remoteDomainEventListener,
    hubClient,
    serverId,
    ticketBroadcast: ((_type: string, _data: unknown) => {}) as (type: string, data: unknown) => void,
    agentBroadcast: ((_type: string, _data: unknown) => {}) as (type: string, data: unknown) => void,
    personaBroadcast: ((_type: string, _data: unknown) => {}) as (type: string, data: unknown) => void,
    skillBroadcast: ((_type: string, _data: unknown) => {}) as (type: string, data: unknown) => void,
    agentEventBroadcast: ((_msg: unknown) => {}) as (msg: unknown) => void,
    jsonlFileWatcher: undefined,
  };
}

export type Container = Awaited<ReturnType<typeof createContainer>>;
