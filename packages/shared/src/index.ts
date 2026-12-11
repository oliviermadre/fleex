export type {
  SessionType,
  SessionStatus,
  SessionId,
  TerminalDimensions,
  Session,
  CreateSessionRequest,
  RenameSessionRequest,
  SessionGroup,
  AgentWorktreeInfo,
  WorktreeSessionGroup,
  WorktreeDiffStats,
} from './types/session.js';

export { slugify } from './slugify.js';
export {
  expandCalendarEvent, calendarEventItemId, calendarEventLinkKey, CALENDAR_EVENT_LINK_PREFIX, EVENT_OCCURRENCE_CAP,
} from './agenda-events.js';
export type { EventOccurrence } from './agenda-events.js';
export {
  normalizeTitle, titlesMatch, findByTitle, matchesAgendaQuery, matchesAgendaFilters, matchesAttendee, matchAttendee, substringDistance, attendeeTolerance,
  isLinkableAgendaItem, agendaItemLinkKey, encodeAgendaItemRef, decodeAgendaItemRef, isAgendaItemType, AGENDA_REF_PREFIX,
} from './agenda-query.js';
export type { AgendaFilters } from './agenda-query.js';

export {
  TICKET_COMPLEXITIES,
  TICKET_COMPLEXITY_INPUT_HINT,
  isTicketComplexity,
  normalizeTicketComplexity,
  complexityLabel,
  complexityValue,
  parseTicketComplexityInput,
  sumComplexity,
  formatComplexitySum,
  complexityProgress,
} from './ticket-complexity.js';
export type { ComplexitySum } from './ticket-complexity.js';

export { buildTicketWorkspaceId } from './utils/workspace.js';
export { htmlToText, looksLikeHtml } from './utils/html-text.js';
export {
  computeLineDiff,
  unifiedLines,
  diffStats,
  formatUnifiedDiff,
  type DiffRow,
  type DiffRowType,
  type UnifiedLine,
} from './utils/line-diff.js';

export {
  sanitizeForStorage,
  sanitizeForStorageDeep,
  hasUnstorableChars,
} from './utils/storage-safe-text.js';

export {
  SLACK_MESSAGE_URL_RE,
  parseSlackMessageUrl,
  isSlackMessageUrl,
  SLACK_IMPORT_PENDING_TAG,
  SLACK_IMPORT_FAILED_TAG,
  SLACK_IMPORT_TAGS,
  isSlackImportTag,
} from './slack.js';
export type { ParsedSlackMessageUrl } from './slack.js';

export type {
  ImportSourceId,
  SourceMatch,
  ImportSourceDescriptor,
  GitHubImportSourceDescriptor,
} from './sources/index.js';
export {
  GITHUB_NAME_RE,
  githubIssueSource,
  githubPrSource,
  slackMessageSource,
  IMPORT_SOURCES,
  detectSource,
  getSource,
} from './sources/index.js';

export type {
  ImportRepoInfo,
  ResolvedImport,
  ImportExistingTicket,
  ImportPreview,
  ImportPreviewRequest,
  ImportRequest,
  BrowseLinkedTicket,
  BrowseIssue,
  BrowsePullRequest,
  ImportBrowseInbox,
  ImportBrowseRepo,
  SlackConnectorStatus,
  JevConnectorStatus,
} from './types/import.js';

export type { ClaudeActivityStatus } from './types/claude-activity.js';

export type { ModelFamily, ModelOption, ModelsResponse, ModelCapabilities } from './types/model.js';
export { FALLBACK_MODELS, inferModelCapabilities, resolveEffortLevel } from './types/model.js';

export type {
  HookEventType,
  NotificationKind,
  SessionHookStatus,
  WaitingReason,
  HookEventPayload,
  HookStatusUpdate,
} from './types/hook-events.js';
export { mapHookEventToStatus } from './types/hook-events.js';

export type { ClaudeUsageMetric, ClaudeUsage } from './types/claude-usage.js';

export type {
  Repository,
  Worktree,
  GitRemoteInfo,
  CreateWorktreeRequest,
  HookResult,
  CreateWorktreeResponse,
  PullRequest,
  DiffStats,
  GitHubLabel,
  GitHubIssue,
  GitHubIssueDetail,
  DiscoveredRepo,
  RepoDiscoveryOwner,
  RepoDiscovery,
  RepoDailyCost,
  RepositoryStats,
} from './types/repository.js';

export type {
  DiffLineKind,
  DiffLine,
  DiffHunk,
  DiffFile,
  RepoDiff,
  WorktreeDiff,
  FileTreeKind,
  FileTreeNode,
  RepoTree,
  WorktreeTree,
  WorktreeFile,
} from './types/worktree-diff.js';

export type {
  PrCiBucket,
  PrCiStatus,
  PrMergeMethod,
  PrCiSummary,
  PrCheck,
  PrMergeable,
  PrMergeStateStatus,
  PrCiDetail,
  MergePrRequest,
} from './types/pr-ci.js';
export { PR_MERGE_METHODS } from './types/pr-ci.js';

export type {
  RepositorySummary,
  RepositoryDashboardData,
  WorktreeTicketRef,
  RefreshInterval,
  RepositoryWsMessage,
  RepositoryWsMessageType,
} from './types/repository-dashboard.js';

export type {
  PtyHandle,
  TerminalConfig,
  TerminalTheme,
} from './types/terminal.js';

export type { ClaudeConfigTreeEntry } from './types/claude-config.js';

export type {
  OverlayFileStatus,
  OverlaySyncFileNode,
  OverlaySyncDirNode,
  OverlaySyncNode,
  OverlayContentEntry,
  OverlaySyncRepoTarget,
  OverlaySyncRepoScan,
  OverlaySyncScanRequest,
  OverlaySyncScanResponse,
  OverlaySyncFilePreview,
  OverlaySyncPreviewRequest,
  OverlaySyncPreviewResponse,
  OverlaySyncApplyItem,
  OverlaySyncApplyRequest,
  OverlaySyncCopiedEntry,
  OverlaySyncFailedEntry,
  OverlaySyncApplyResponse,
  OverlaySyncRemoveRequest,
  OverlaySyncRemoveResponse,
} from './types/overlay-sync.js';

export type {
  TicketGroupTimeframe,
  TicketGroupStatus,
  TicketGroup,
  TicketGroupMembership,
  TicketRelationship,
  CreateTicketGroupRequest,
  UpdateTicketGroupRequest,
  TicketGroupWsMessageType,
  TicketGroupWsMessage,
} from './types/ticket-group.js';

export type {
  TicketStatus,
  TicketPriority,
  TicketComplexity,
  TicketType,
  ConversationMode,
  EffortLevel,
  TicketLinkType,
  TicketLink,
  GitHubIssueMetadata,
  Ticket,
  TicketEpicRef,
  Board,
  BoardWithCounts,
  CreateTicketRequest,
  UpdateTicketRequest,
  UpdateTicketExecutionConfigRequest,
  CreateBoardRequest,
  UpdateBoardRequest,
  TicketActivity,
  TicketActivitySummary,
  AgentToken,
  AgentTokenCreated,
  CommentVisibility,
  TicketComment,
  AgentQuestion,
  AnnotationTone,
  TimelineAnnotation,
  TodoItemState,
  TodoActorType,
  TodoSource,
  TodoEventAction,
  TodoAssignee,
  TodoAssigneeInput,
  TicketTodoItem,
  TicketTodoEvent,
  TodoWriteResult,
  MentionStatus,
  MentionTargetType,
  MentionExecutionMode,
  TicketMention,
  MentionExecutionFailedPayload,
  TicketDeliverable,
  DeliverableVersionAuthorKind,
  DeliverableVersionMeta,
  DeliverableVersion,
  DeliverableVersionList,
  DeliverableOrigin,
  DeliverableListItem,
  DeliverablePage,
  DeliverableFacet,
  DeliverableFacets,
  DeliverableType,
  DeliverableTypeDef,
  DeliverableTypeColor,
  DeliverableRenderer,
  DeliverableStatus,
  TicketSummaryRef,
  TicketContext,
  TicketContextEpic,
  MemorySnippetRef,
  TicketReadCursors,
  TicketUnreadCounts,
  AgentActivityState,
  TicketAgentActivity,
  TicketWsMessageType,
  TicketWsMessage,
} from './types/ticket.js';

export {
  DELIVERABLE_TYPES,
  DELIVERABLE_RENDERERS,
  DELIVERABLE_COLOR_PRESETS,
  DEFAULT_DELIVERABLE_TYPES,
  TICKET_SUMMARY_TYPE,
  CLI_SESSION_SUMMARY_TYPE,
  DELIVERABLE_STATUSES,
  DEFAULT_CONVERSATION_MODE,
  EFFORT_LEVELS,
  isConversationMode,
  isEffortLevel,
  effortRank,
  isDeliverableType,
  isDeliverableStatus,
  normalizeDeliverableTypes,
  rendererForType,
  labelForType,
  colorForType,
  isValidDeliverableTypeId,
  stripHtmlCodeFence,
  DELIVERABLE_VERSION_NAME_MAX,
  SYSTEM_DELIVERABLE_TYPES,
  isSystemDeliverableType,
  ANNOTATION_TONES,
  ANNOTATION_TITLE_MAX,
  ANNOTATION_BODY_MAX,
  isAnnotationTone,
  annotationTitleFromComment,
  TODO_ITEM_STATES,
  TODO_SOURCES,
  TODO_TEXT_MAX,
  TODO_NOTE_MAX,
  TODO_REASON_MAX,
  isTodoItemState,
  isTodoSource,
  validateTodoText,
  sameTodoAssignee,
} from './types/ticket.js';

export type {
  ExecutionMode,
  AgentPersona,
  AgentStructuredOutput,
  CreateAgentPersonaRequest,
  UpdateAgentPersonaRequest,
  AgentExecutionStatus,
  AgentExecutionResult,
  PersonaWsMessageType,
  PersonaWsMessage,
} from './types/agent-persona.js';

export type {
  Skill,
  CreateSkillRequest,
  UpdateSkillRequest,
  SkillWsMessageType,
  SkillWsMessage,
  SkillSource,
  ClaudeCodeSkillOrigin,
  ClaudeCodeSkillStatus,
  ClaudeCodeSkill,
  ClaudeCodeSkillScanReport,
  UpdateClaudeCodeSkillRequest,
} from './types/skill.js';

export type {
  PanelMemberModelConfig,
  PanelMember,
  Panel,
  CreatePanelRequest,
  UpdatePanelRequest,
  PanelWsMessageType,
  PanelWsMessage,
} from './types/panel.js';

export type {
  AgentExecution,
  AgentEventType,
  AgentEvent,
  AgentEventWsMessageType,
  AgentEventWsMessage,
  ExecutionLogEntry,
  ExecutionLogResponse,
  ExecutionScope,
  PanelMemberSummary,
  WorkflowStepSummary,
  ExecutionKind,
  ExecutionStartContext,
  ExecutionStartData,
  ContextInjectionKind,
  ContextInjectionItem,
  ExecutionContextData,
} from './types/agent-event.js';

export { computeInitials } from './types/agent-event.js';

export type { DomainEventLog } from './types/domain-event-log.js';

export type { NoteRef } from './note-refs.js';
export {
  GLOBAL_NOTE_KEY,
  NOTE_REF_VALUE,
  parseNoteRefs,
  normaliseNoteKey,
  collectNoteRefs,
  referencesNote,
} from './note-refs.js';

export type {
  HubHelloMessage,
  HubEventMessage,
  HubPingMessage,
  HubPongMessage,
  HubMessage,
} from './types/event-hub.js';
export { HUB_SHARED_EXCLUDED } from './types/event-hub.js';

export type { FileMetadata } from './types/file.js';

export type {
  DashboardPullRequest,
  DashboardWorktree,
  DashboardGitHubIssue,
  DashboardData,
} from './types/dashboard.js';

export type {
  StatisticsTimeBucket,
  AgentLeaderboardEntry,
  SkillLeaderboardEntry,
  PanelLeaderboardEntry,
  WorkflowLeaderboardEntry,
  RoutineLeaderboardEntry,
  StatisticsSummary,
  StatisticsResponse,
  UsageByTypeBucket,
  ActivityHeatmapCell,
  TicketIterations,
  LeadTimePoint,
  LeadTimeStats,
  CumulativeFlowBucket,
  CycleTimeStatus,
  ThroughputWipBucket,
} from './types/statistics.js';

export {
  ClientMessageType,
  ServerMessageType,
} from './types/websocket.js';

export type {
  DashboardMessage,
  SessionsUpdatedMessage,
  SessionCreatedMessage,
  SessionRemovedMessage,
} from './types/websocket.js';

export type {
  WorkflowExecutorType,
  EdgeOperator,
  JsonSchemaProperty,
  JsonSchema,
  WorkflowStep,
  NativeAction,
  WorkflowEdgeCondition,
  EdgeConditionClause,
  WorkflowEdgeConditionGroup,
  WorkflowEdge,
  WorkflowTemplate,
  WorkflowRunStatus,
  WorkflowTemplateSnapshot,
  WorkflowRun,
  StepRunStatus,
  StepRunResult,
  StepOutput,
  StepRun,
  CreateWorkflowRunInput,
  ResolveHumanGateInput,
  ResolveAmbiguousRouteInput,
  SubworkflowInfo,
} from './types/workflow.js';

export type {
  RunSubject,
  RoutineTargetKind,
  RoutineTarget,
  RoutineTriggerKind,
  RoutineTrigger,
  RoutineOverlapPolicy,
  Routine,
  CreateRoutineInput,
  UpdateRoutineInput,
} from './types/routine.js';
export {
  ROUTINE_TARGET_KINDS,
  normalizeRoutineTarget,
  emptyRunSubject,
  normalizeRunSubject,
  parseRepoRef,
} from './types/routine.js';

export type {
  NativeParamType,
  NativeOperationParam,
  NativeOperationDescriptor,
} from './native-operations/descriptors.js';
export {
  NATIVE_OPERATIONS,
  NATIVE_OPERATION_IDS,
  NATIVE_OP_CREATE_TICKET,
  NATIVE_OP_TRIGGER_WORKFLOW,
  NATIVE_FOR_EACH_MAX_ITEMS,
  NATIVE_STEP_KIND_TICKET_ACTIONS,
  getNativeOperation,
} from './native-operations/descriptors.js';

export {
  EDGE_OPERATORS,
  UNARY_OPERATORS,
  LIST_OPERATORS,
  TEXT_OPERATORS,
  MAX_REGEX_LENGTH,
  isUnaryOperator,
  isListOperator,
  operatorLabel,
  operatorsForType,
  normalizeEdgeCondition,
  evaluateConditionGroup,
  evaluateClause,
  compileRegex,
  getByPath,
  formatEdgeCondition,
  formatClause,
  describeEdge,
} from './workflow/edge-conditions.js';
export { computeAncestors, computeDominators } from './workflow/graph.js';
export type { EdgeValidationResult, EdgeFieldSuggestion } from './workflow/edge-validation.js';
export { validateEdgeConditions, edgeConditionSuggestions } from './workflow/edge-validation.js';
export type { SubworkflowSource, SubworkflowResolver, ExpandOptions, SubworkflowExpansionCode } from './workflow/subworkflows.js';
export {
  SUBWORKFLOW_ID_SEPARATOR, SUBWORKFLOW_NAME_SEPARATOR,
  MAX_SUBWORKFLOW_DEPTH, MAX_EXPANDED_STEPS, MAX_STEP_VISITS_PER_RUN,
  SubworkflowExpansionError, expandSubworkflows, validateSubworkflows, subworkflowOutputSchema,
  includedWorkflowSlugs, hasSubworkflows, isInsideSubworkflow,
} from './workflow/subworkflows.js';

export type {
  ParsedReference, ReferenceKind, TicketReferenceField, CreatedReferenceField,
} from './native-operations/references.js';
export {
  REFERENCE_PATTERN,
  TICKET_REFERENCE_FIELDS,
  CREATED_REFERENCE_FIELDS,
  ReferenceSyntaxError,
  parseReferencePath,
  findReferences,
  asFullValueReference,
  containsReference,
} from './native-operations/references.js';

export type { NativeValidationResult, ReferenceSuggestion } from './native-operations/validate.js';
export {
  validateNativeSteps,
  validateResolvedParams,
  nativeReferenceSuggestions,
  allowsEmbeddedReference,
} from './native-operations/validate.js';

export type {
  PrimitiveKind,
  PrimitiveRef,
  MarketplacePersona,
  MarketplaceSkill,
  MarketplacePanelMember,
  MarketplacePanel,
  MarketplaceWorkflow,
  MarketplacePrimitiveContent,
  MarketplacePrimitiveEntry,
  MarketplaceManifest,
} from './types/marketplace.js';
export { MARKETPLACE_SCHEMA_VERSION } from './types/marketplace.js';

export type { WsChannel, ExecutionState } from './constants.js';

export {
  FLEEX_PREFIX,
  FLEEX_SHELL_PREFIX,
  FLEEX_CLAUDE_PREFIX,
  FLEEX_SIDEBAR_PREFIX,
  isSidebarSession,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  WS_PATH,
  WS_TERMINAL_PATH,
  WS_DASHBOARD_PATH,
  API_BASE,
  DASHBOARD_BROADCAST_INTERVAL_MS,
  RESIZE_DEBOUNCE_MS,
  STALE_TERMINAL_EVICTION_MS,
  WS_RECONNECT_INITIAL_MS,
  WS_RECONNECT_MAX_MS,
  WS_RECONNECT_MAX_ATTEMPTS,
  WS_PING_INTERVAL_MS,
  WS_STALENESS_CHECK_INTERVAL_MS,
  WS_STALENESS_TIMEOUT_MS,
  SESSION_HASH_LENGTH,
  DEFAULT_CLAUDE_DISPLAY_NAME,
  DEFAULT_SHELL_DISPLAY_NAME,
  FLEEX_DIR,
  SESSIONS_FILE,
  CONFIG_FILE,
  WS_REPOSITORY_PATH,
  REPO_REFRESH_INTERVALS,
  REPO_REFRESH_LABELS,
  DEFAULT_REPO_REFRESH_INTERVAL,
  CLAUDE_USAGE_CACHE_TTL_MS,
  WS_TICKET_PATH,
  WS_AGENT_PATH,
  TICKET_STATUSES,
  TICKET_STATUS,
  TICKET_STATUS_LABELS,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_RANK,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_TYPE_EMOJIS,
  WS_PERSONA_PATH,
  WS_AGENT_EVENTS_PATH,
  WS_SKILL_PATH,
  CONFIRM_KILL_TIMEOUT_MS,
  KILL_GRACE_MS,
  ADD_GRACE_MS,
  EXECUTION_LOG_REFRESH_MS,
  TOOLTIP_HIDE_DELAY_MS,
  EXECUTION_STATES,
  USAGE_WARN_THRESHOLD_PCT,
  USAGE_DANGER_THRESHOLD_PCT,
  DEFAULT_AGENT_MAX_TURNS,
  AGENT_MAX_TURNS_MIN,
  AGENT_MAX_TURNS_MAX,
  DEFAULT_AGENT_EXECUTION_TIMEOUT_MINUTES,
  AGENT_EXECUTION_TIMEOUT_MIN_MINUTES,
  AGENT_EXECUTION_TIMEOUT_MAX_MINUTES,
  MS_IN_MINUTE,
  MINUTES_IN_HOUR,
  HOURS_IN_DAY,
  FACTORY_PUSH_INTERVAL_MS,
} from './constants.js';

export type { EmbeddingModelSpec } from './types/embedding-model.js';
export type { MemoryAskStage, MemoryAskDelta, MemoryAskEvent } from './types/memory-ask.js';
export { MEMORY_ASK_STAGES } from './types/memory-ask.js';
export {
  EMBEDDING_MODELS,
  DEFAULT_EMBEDDING_MODEL,
  resolveEmbeddingModel,
} from './types/embedding-model.js';

export type {
  FocusItemKind,
  FocusGateOption,
  FocusPipelineStep,
  FocusWorkflowRef,
  FocusGate,
  FocusQuestion,
  FocusError,
  FocusIdle,
  FocusItem,
  FocusRunning,
  FocusResponse,
} from './types/focus.js';
export { FOCUS_KIND_ORDER } from './types/focus.js';

export type {
  ActionStatus,
  ActionKind,
  ActionIconType,
  ActionIconColors,
  StatusProbe,
  ConditionalAction,
  ClickChoice,
  PinnedIcon,
  WorkspaceAction,
  StatusSnapshot,
  ProbeParseSource,
  ProbeTestResult,
  ActionSourceKind,
  ActionRunRequest,
  ActionRun,
  ActionRunMode,
  ActionRunOutputChunk,
  ActionRunCapabilities,
  PinnedStatusWsMessage,
  ActionsAiCommandKind,
  ActionScope,
  CommandRisk,
  ActionsAiCommandRequest,
  BinaryCheck,
  ActionsAiCommandSuggestion,
  IconSource,
  IconSuggestion,
  ActionsAiIconsRequest,
  ActionsAiIconsResponse,
  ActionsAiDraftRequest,
  ActionsAiDraftStage,
  ActionsAiDraft,
  ActionsAiDraftResult,
  ActionsAiDraftEvent,
} from './types/pinned-actions.js';
export {
  ACTION_STATUSES,
  PROBE_INTERVALS_SEC,
  PROBE_DEFAULT_INTERVAL_SEC,
  PROBE_MIN_INTERVAL_SEC,
  PROBE_DEFAULT_TIMEOUT_SEC,
  PROBE_MAX_TIMEOUT_SEC,
  ACTION_DEFAULT_TIMEOUT_SEC,
  ACTION_MAX_TIMEOUT_SEC,
  resolveClickAction,
  clickChoiceFor,
  legacyClickByStatus,
  inMenuFor,
  CLICK_MAIN,
  CLICK_MENU,
  runSlotKey,
  isSlotOf,
} from './types/pinned-actions.js';
export type {
  WorktreeServerState,
  WorktreeItemSource,
  WorktreeDiscoverySource,
  WorktreeConfigLayer,
  WorktreeRunMode,
  WorktreeVerb,
  WorktreeActionDef,
  WorktreeClickChoice,
  WorktreeServerConfig,
  WorktreeConfig,
  WorktreeActionItem,
  WorktreeServerSnapshot,
  WorktreeActionsView,
  WorktreeActionsListResponse,
  WorktreeRunRequest,
  WorktreeRunResponse,
  WorktreeActionsWsMessage,
  WorktreeSetupSnapshot,
  WorktreeHook,
  WorktreeSettingsResponse,
  WorktreeEndpoint,
  WorktreeServerMode,
} from './types/worktree-actions.js';
export type { WorktreeConfigKey } from './types/worktree-config-keys.js';
export { getConfigKey, setConfigKey, listConfigKeys, keyScope, isWorktreeConfigKey } from './types/worktree-config-keys.js';
export {
  WORKTREE_SERVER_STATES,
  WORKTREE_DISCOVERY_SOURCES,
  WORKTREE_VERBS,
  DEFAULT_WORKTREE_CLICK,
  WORKTREE_START_SLOT,
  WORKTREE_LOGS_SLOT,
  WORKTREE_STOP_SLOT,
  worktreeClickByState,
  isWorktreeVerb,
  worktreeItemOffered,
  worktreeSourceId,
  parseProbeEndpoints,
  endpointEnv,
} from './types/worktree-actions.js';
export type { RunHint, RunHintCode, RunHintSuggestion, DiagnosableRun, BinaryDiagnosis, BinaryKind } from './run-diagnosis.js';
export { diagnoseRun, extractBinaries, BINARY_NAME, aliasUsesTty, scriptFromAlias } from './run-diagnosis.js';
export type {
  WorktreeCleanupStatus,
  WorktreeCleanupReason,
  WorktreeCleanupUnknownReason,
  WorktreeCleanupBranchAction,
  WorktreeCleanupPrState,
  WorktreeCleanupCriteria,
  WorktreeCleanupWorktree,
  WorktreeCleanupOrphanLink,
  WorktreeCleanupTicket,
  WorktreeCleanupEmptyWorkspace,
  WorktreeCleanupUnknownDir,
  WorktreeCleanupSkippedTicket,
  WorktreeCleanupTotals,
  WorktreeCleanupReport,
  WorktreeCleanupRequest,
} from './types/worktree-cleanup.js';
export {
  WORKTREE_CLEANUP_SCHEMA_VERSION,
  WORKTREE_CLEANUP_STATUSES,
  WORKTREE_CLEANUP_REASONS,
  DEFAULT_CLEANUP_OLDER_THAN,
  parseCleanupOlderThan,
  parseCleanupStatuses,
} from './types/worktree-cleanup.js';

// ── Workflow document: invariant registry, shape, layout, diff, documentation ──
export type {
  DocumentStep,
  WorkflowDocument,
  ValidationProfile,
  InvariantSeverity,
  CapabilityRef,
  WorkflowCapabilities,
  ValidationEnv,
  Violation,
  WorkflowValidationResult,
} from './workflow/apply/types.js';
export {
  WORKFLOW_DOCUMENT_SCHEMA,
  EXECUTOR_TYPES,
  STEP_MODES,
  checkDocumentShape,
} from './workflow/apply/schema.js';
export type { SchemaNode, ShapeIssue } from './workflow/apply/schema.js';
export {
  INVARIANTS,
  EXAMPLE_CAPABILITIES,
  EXAMPLE_WORKFLOW_SLUGS,
  resolveExampleWorkflow,
  EXECUTOR_REF_EXPECTATIONS,
  validateWorkflow,
  runInvariantExample,
} from './workflow/apply/invariants.js';
export type { WorkflowInvariant, InvariantExample } from './workflow/apply/invariants.js';
export { EXAMPLE_REFS, minimalExample, richExample } from './workflow/apply/examples.js';
export type { ExampleRefs } from './workflow/apply/examples.js';
export { layoutSteps } from './workflow/apply/layout.js';
export { diffTemplates, isEmptyDiff } from './workflow/apply/diff.js';
export type { DiffEntry, TemplateDiff, DiffableTemplate } from './workflow/apply/diff.js';
export { buildApplyDocumentation, renderApplyDocumentationMarkdown } from './workflow/apply/documentation.js';
export type { ApplyDocumentation, DocumentationInput } from './workflow/apply/documentation.js';

export type {
  AgendaItemType,
  AgendaShape,
  AgendaTicketRef,
  AgendaRoutineRef,
  AgendaWaitSegment,
  AgendaItem,
  AgendaResponse,
  AgendaView,
  AgendaPrefs,
  CalendarEvent,
  CalendarEventInput,
  CalendarEventRecurrence,
  AgendaExternalLink,
  AgendaGoogleCalendar,
  AgendaGoogleStatus,
  AgendaAttendee,
  AgendaRsvp,
} from './types/agenda.js';
export { AGENDA_ITEM_TYPES, AGENDA_RSVPS, DEFAULT_AGENDA_PREFS, GOGCLI_SETUP_URL, GOGCLI_INSTALL_COMMAND } from './types/agenda.js';

// Claude Agent SDK options shared by persona runs (server) and the Assistant (companion)
export {
  buildSdkOptions,
  agentActorEnv,
  effectiveMaxTurns,
  resolveMaxTurns,
  NO_BACKGROUND_TASKS_ENV,
} from './agent-sdk-options.js';
export type { SdkOptionsContext } from './agent-sdk-options.js';
