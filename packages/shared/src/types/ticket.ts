export type TicketStatus = 'backlog' | 'todo' | 'doing' | 'reviewing' | 'done' | 'cancelled';
export type TicketPriority = 'none' | 'low' | 'medium' | 'high' | 'urgent';
export type TicketType = 'build' | 'fix' | 'review' | 'ops' | 'lead' | 'think';
import type { TicketComplexity } from '../ticket-complexity.js';
export type { TicketComplexity } from '../ticket-complexity.js';

/**
 * Conversation-scoped execution mode. Persisted on the ticket and resolved at
 * the moment a mention is acknowledged/woken (NOT stamped per-message). Mirrors
 * the Claude Code mental model where the mode belongs to the conversation.
 */
export type ConversationMode = 'talk' | 'plan' | 'edit';

/** Default mode for a brand-new ticket: read-only, the safest starting point. */
export const DEFAULT_CONVERSATION_MODE: ConversationMode = 'plan';

/**
 * Reasoning-effort level, conversation-scoped override. The full Claude Agent
 * SDK ladder — but NOT every model accepts every level (`xhigh` only exists
 * from Opus 4.7 / Sonnet 5 on, `max` from the 4.6 generation on), and sending
 * an unsupported one is a 400. Never hand a raw level to the SDK: resolve it
 * against the model first with `resolveEffortLevel` (types/model.ts), which is
 * the single gate every execution path goes through.
 */
export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Ascending by depth/cost — the order doubles as the clamp ranking. */
export const EFFORT_LEVELS: readonly EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export function isConversationMode(v: unknown): v is ConversationMode {
  return v === 'talk' || v === 'plan' || v === 'edit';
}

export function isEffortLevel(v: unknown): v is EffortLevel {
  return typeof v === 'string' && (EFFORT_LEVELS as readonly string[]).includes(v);
}

/** Position in the ladder, or -1 for anything that isn't a level. */
export function effortRank(v: unknown): number {
  return isEffortLevel(v) ? EFFORT_LEVELS.indexOf(v) : -1;
}
export type TicketLinkType = 'github_issue' | 'github_pr' | 'worktree' | 'session' | 'repository' | 'slack_message';

export interface TicketLink {
  readonly id: string;
  readonly type: TicketLinkType;
  readonly ref: string;
  readonly label: string;
  readonly url: string | null;
  readonly createdAt: string;
  /**
   * Only meaningful for `type === 'repository'`. Remote branch on `origin`
   * (stored WITHOUT the `origin/` prefix, e.g. `feat/big-refacto`) that the
   * ticket's worktree branch is derived from. Absent ⇒ the repository's default
   * branch. Applied only at worktree creation; never rebases an existing one.
   */
  readonly baseBranch?: string;
  /**
   * Only meaningful for `type === 'repository'`. An existing `origin` branch
   * (stored WITHOUT the `origin/` prefix) to CHECK OUT as-is instead of minting a
   * ticket branch — "work directly on this branch", e.g. an imported PR's head.
   * Mutually exclusive with {@link baseBranch}: `checkoutRef` lands commits on the
   * branch itself, `baseBranch` branches a fresh ticket branch on top of it.
   */
  readonly checkoutRef?: string;
}

export interface GitHubIssueMetadata {
  readonly state: string;
  readonly author: string;
  readonly assignees: string[];
  readonly labels: string[];
  readonly milestone: string | null;
  readonly syncedAt: string;
}

/** An epic a ticket belongs to, as `GET /api/tickets` embeds it. */
export interface TicketEpicRef {
  readonly id: string;
  readonly name: string;
  readonly emoji: string;
  readonly color: string;
  readonly timeframe: string;
  readonly groupStatus: string;
}

export interface Ticket {
  readonly id: string;
  readonly boardId: string;
  readonly displayId: number;
  readonly title: string;
  readonly description: string;
  readonly status: TicketStatus;
  readonly priority: TicketPriority;
  /** Effort estimate on the closed Fibonacci scale. `null` = not estimated (≠ `'0'`). */
  readonly complexity: TicketComplexity | null;
  readonly type: TicketType | null;
  readonly position: number;
  readonly tags: string[];
  readonly links: TicketLink[];
  readonly blocked: boolean;
  readonly favorite: boolean;
  readonly dueDate: string | null;
  readonly assignee: string | null;
  readonly agentClaimedAt: string | null;
  readonly githubMetadata: GitHubIssueMetadata | null;
  readonly archivedAt: string | null;
  readonly firstDoingAt: string | null;
  readonly statusChangedAt: string;
  // ── Conversation-scoped execution config ──
  // Resolved when a mention is acknowledged/woken, never stamped per-message.
  /** Current mode of the conversation (talk/plan/edit). Defaults to 'plan'. */
  readonly conversationMode: ConversationMode;
  /** When set, overrides the mentioned agent's persona model for the next run. null = inherit persona. */
  readonly modelOverride: string | null;
  /** When set, overrides reasoning effort (if the resolved model supports it). null = model/persona default. */
  readonly effortOverride: EffortLevel | null;
  /** When true, request fast mode (if the resolved model supports it). */
  readonly fastMode: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  /**
   * The ticket's epics — embedded by the ticket list / detail endpoints only
   * (absent on a ticket pushed by an event or returned by a mutation).
   */
  readonly epics?: TicketEpicRef[];
}

/**
 * Partial update of a ticket's conversation-scoped execution config. Applied
 * via PATCH /api/tickets/:id/execution-config. Persisting it never creates a
 * comment; it only affects the NEXT mention that acknowledges/wakes.
 */
export interface UpdateTicketExecutionConfigRequest {
  readonly conversationMode?: ConversationMode;
  /** Pass null to clear the override (inherit persona model). */
  readonly modelOverride?: string | null;
  /** Pass null to clear the override. */
  readonly effortOverride?: EffortLevel | null;
  readonly fastMode?: boolean;
}

export interface Board {
  readonly id: string;
  readonly name: string;
  readonly emoji: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BoardWithCounts extends Board {
  readonly ticketCounts: Record<TicketStatus, number>;
}

export interface CreateTicketRequest {
  readonly boardId: string;
  readonly title: string;
  readonly description?: string;
  readonly status?: TicketStatus;
  readonly priority?: TicketPriority;
  readonly complexity?: TicketComplexity | null;
  readonly type?: TicketType | null;
  readonly tags?: string[];
  readonly links?: Omit<TicketLink, 'id' | 'createdAt'>[];
  readonly dueDate?: string | null;
}

export interface UpdateTicketRequest {
  readonly boardId?: string;
  readonly title?: string;
  readonly description?: string;
  readonly status?: TicketStatus;
  readonly priority?: TicketPriority;
  /** `null` clears the estimate. */
  readonly complexity?: TicketComplexity | null;
  readonly type?: TicketType | null;
  readonly position?: number;
  readonly tags?: string[];
  readonly blocked?: boolean;
  readonly favorite?: boolean;
  readonly dueDate?: string | null;
  readonly assignee?: string | null;
}

export interface CreateBoardRequest {
  readonly name: string;
  readonly emoji?: string;
}

export interface UpdateBoardRequest {
  readonly name?: string;
  readonly emoji?: string;
}

export interface TicketActivity {
  readonly id: string;
  readonly ticketId: string;
  readonly action: string;
  readonly changes: Record<string, { from: unknown; to: unknown }>;
  readonly actorType: 'user' | 'agent';
  readonly actorName: string | null;
  readonly source: 'web' | 'api';
  readonly createdAt: string;
}

export interface TicketActivitySummary {
  readonly ticketId: string;
  readonly displayId: number;
  readonly title: string;
  readonly status: TicketStatus;
  readonly boardId: string;
  readonly activityCount: number;
  readonly lastActivityAt: string; // ISO 8601
  readonly eventTypes: string[];   // e.g. ["comment.posted", "ticket.moved"]
}

export interface AgentToken {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly lastUsedAt: string | null;
  readonly createdAt: string;
}

export interface AgentTokenCreated extends AgentToken {
  readonly secret: string;
}

// ── Comments ──

export type CommentVisibility = 'public' | 'private';

/** A closed question an agent asks, answered with one of its options (one button each). */
export interface AgentQuestion {
  /** Short label shown above the question's buttons. */
  prompt: string;
  /** The answers offered, one button each. */
  options: string[];
}

export interface TicketComment {
  readonly id: string;
  readonly ticketId: string;
  readonly authorType: 'user' | 'agent';
  readonly authorName: string;
  readonly body: string;
  readonly visibility: CommentVisibility;
  readonly privateRecipients: string[];
  readonly mentions: string[];
  readonly parentId: string | null;
  /** Closed questions the agent declared with `waiting_for_info`; null/absent = free reply only. */
  readonly questions?: AgentQuestion[] | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ── Timeline annotations ──

/** Colour of an annotation card on the Timeline frieze. */
export type AnnotationTone = 'info' | 'highlight' | 'warning' | 'success';

export const ANNOTATION_TONES: readonly AnnotationTone[] = ['info', 'highlight', 'warning', 'success'];
export const ANNOTATION_TITLE_MAX = 80;
export const ANNOTATION_BODY_MAX = 4000;

export function isAnnotationTone(v: unknown): v is AnnotationTone {
  return typeof v === 'string' && (ANNOTATION_TONES as readonly string[]).includes(v);
}

/**
 * Default title of a comment pinned to the Timeline: its first meaningful
 * line, markdown stripped, cut to the title limit. Shared so the composer's
 * pre-fill and the server's default agree.
 */
export function annotationTitleFromComment(body: string): string {
  const line = body
    .split('\n')
    .map((l) => l.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>~]/g, '').trim())
    .find((l) => l.length > 0) ?? '';
  return line.length > ANNOTATION_TITLE_MAX ? `${line.slice(0, ANNOTATION_TITLE_MAX - 1)}…` : line;
}

/**
 * A highlighted piece of information pinned to an instant of the ticket's
 * Timeline — always readable on the frieze, unlike a comment. Either dropped
 * freely on the frieze or promoted from a comment (`sourceCommentId`).
 */
export interface TimelineAnnotation {
  readonly id: string;
  readonly ticketId: string;
  /** Instant on the frieze (ISO), between the ticket's creation and now. */
  readonly at: string;
  /** Short title, always shown. 1..80 chars. */
  readonly title: string;
  /** Optional markdown (text, links, `![](/api/files/:id)` images). ≤ 4000 chars. */
  readonly body: string;
  readonly tone: AnnotationTone;
  /** The comment it was promoted from; null once that comment is deleted. */
  readonly sourceCommentId: string | null;
  readonly authorType: 'user' | 'agent';
  readonly authorName: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ── Ticket todo list ──

/**
 * State of one item of a ticket's todo list. Not `todo`: that word is already
 * a ticket status. The UI says « À faire / Fait / Annulé »; the CLI accepts
 * `todo` as an alias of `open`.
 */
export type TodoItemState = 'open' | 'done' | 'cancelled';
export type TodoActorType = 'user' | 'agent';
/** Where a todo change came from. */
export type TodoSource = 'web' | 'cli' | 'mcp' | 'agent-api';
export type TodoEventAction = 'created' | 'edited' | 'state_changed' | 'moved' | 'deleted' | 'assigned';

/**
 * Who an item is for. `null` on the item = anyone. `{ type: 'user' }` = the
 * human; `{ type: 'agent', name: null }` = any agent; `{ type: 'agent', name:
 * 'builder' }` = that persona (its slug, lower-case).
 */
export interface TodoAssignee {
  readonly type: TodoActorType;
  readonly name: string | null;
}

/**
 * How a client names an assignee on a write: a keyword resolved by the server
 * against the acting caller — `me` (the caller itself), `user` (the human),
 * `agent` (any agent), `none` (anyone) or a persona slug — or the object form.
 */
export type TodoAssigneeInput = string | TodoAssignee | null;

/** Same assignee (null = anyone); persona slugs compare case-insensitively. */
export function sameTodoAssignee(a: TodoAssignee | null, b: TodoAssignee | null): boolean {
  if (a === null || b === null) return a === b;
  return a.type === b.type && (a.name ?? '').toLowerCase() === (b.name ?? '').toLowerCase();
}

export const TODO_ITEM_STATES: readonly TodoItemState[] = ['open', 'done', 'cancelled'];
export const TODO_SOURCES: readonly TodoSource[] = ['web', 'cli', 'mcp', 'agent-api'];
export const TODO_TEXT_MAX = 500;
export const TODO_NOTE_MAX = 4000;
export const TODO_REASON_MAX = 500;

export function isTodoItemState(v: unknown): v is TodoItemState {
  return typeof v === 'string' && (TODO_ITEM_STATES as readonly string[]).includes(v);
}

export function isTodoSource(v: unknown): v is TodoSource {
  return typeof v === 'string' && (TODO_SOURCES as readonly string[]).includes(v);
}

/**
 * An item's text: one line, trimmed, 1..TODO_TEXT_MAX chars. Returns the
 * cleaned text, or an error message the caller turns into its own error type.
 */
export function validateTodoText(raw: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = String(raw ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (text.length === 0) return { ok: false, error: 'Todo text is required' };
  if (text.length > TODO_TEXT_MAX) return { ok: false, error: `Todo text must be at most ${TODO_TEXT_MAX} characters` };
  return { ok: true, text };
}

/**
 * One item of a ticket's shared todo list. `ref` is a per-ticket number
 * (#1, #2…) that is never reused, even after a delete.
 */
export interface TicketTodoItem {
  readonly id: string;
  readonly ticketId: string;
  readonly ref: number;
  readonly text: string;
  readonly note: string | null;
  readonly state: TodoItemState;
  /** Manual order; lower first. */
  readonly position: number;
  readonly createdByType: TodoActorType;
  readonly createdByName: string;
  /** Last done / cancelled / reopen transition — with state 'done', the "done at". */
  readonly stateChangedAt: string | null;
  readonly stateChangedByType: TodoActorType | null;
  readonly stateChangedByName: string | null;
  /** Reason given on the last cancel, null otherwise. */
  readonly cancelReason: string | null;
  /** Who the item is for; null = anyone. */
  readonly assignee: TodoAssignee | null;
  /** Who set the current assignee (the creator, for the default one). */
  readonly assignedByType: TodoActorType | null;
  readonly assignedByName: string | null;
  /**
   * Set when an agent took over an item assigned to the human: the reason it
   * had to give. Cleared by any later reassignment.
   */
  readonly takeoverReason: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** One change of one todo item — the audit trail. */
export interface TicketTodoEvent {
  readonly id: string;
  readonly itemId: string;
  readonly ticketId: string;
  readonly itemRef: number;
  /** The item's text when the event happened. */
  readonly itemText: string;
  readonly action: TodoEventAction;
  /** `{ field: { from, to } }`; a cancel also carries `reason: { from: null, to }`. */
  readonly changes: Record<string, { from: unknown; to: unknown }>;
  readonly actorType: TodoActorType;
  readonly actorName: string;
  readonly source: TodoSource;
  readonly createdAt: string;
}

/**
 * What a todo write returns: the item, and the history rows it wrote. Empty
 * `history` means nothing changed (e.g. `done` on an item already done).
 */
export interface TodoWriteResult {
  readonly item: TicketTodoItem;
  readonly history: readonly TicketTodoEvent[];
}

// ── Mentions ──

export type MentionStatus = 'pending' | 'acknowledged' | 'resolved' | 'waiting_for_info' | 'failed';

export type MentionTargetType = 'agent' | 'human' | 'panel' | 'skill' | 'workflow';

export type MentionExecutionMode = 'talk' | 'plan' | 'edit';

export interface TicketMention {
  readonly id: string;
  readonly ticketId: string;
  readonly commentId: string;
  readonly targetAgent: string;
  readonly sourceAgent: string;
  readonly targetType: MentionTargetType;
  readonly executionMode: MentionExecutionMode;
  readonly status: MentionStatus;
  readonly resolvedAt: string | null;
  readonly resolvedCommentId: string | null;
  readonly resolvedDeliverableId: string | null;
  readonly createdAt: string;
}

/**
 * Payload broadcast on the `mention:execution_failed` WS message. Sent whenever
 * an agent execution crashes — either *before* the mention reaches `acknowledged`
 * (startup errors) or *during* the run after acknowledge (usage limit, not logged
 * in, max turns, subprocess crash…). In both cases the mention is transitioned to
 * `failed` and a companion `mention:updated` carries the new status; this payload
 * carries the `reason`/`message` the UI surfaces in the crash card + toast.
 */
export interface MentionExecutionFailedPayload {
  readonly mentionId: string;
  readonly ticketId: string;
  readonly targetAgent: string;
  readonly reason: string;
  readonly message: string;
}

// ── Deliverables ──

/**
 * Renderers available for deliverable content. Extensible: add a key here and
 * handle it in the web renderer switch (see FloatingDeliverablePanel).
 */
export const DELIVERABLE_RENDERERS = ['markdown', 'html'] as const;
export type DeliverableRenderer = typeof DELIVERABLE_RENDERERS[number];

/**
 * Badge colour for a deliverable type. Concrete CSS colour strings so they can
 * be applied as inline styles consistently across every surface (regardless of
 * Tailwind). `bg` is typically a translucent fill, `text` a solid foreground.
 */
export interface DeliverableTypeColor {
  bg: string;
  text: string;
}

/**
 * A configurable deliverable type. `id` is the stable value persisted on each
 * deliverable row; label/description/renderer drive presentation and behaviour.
 * Types are configurable per workspace — {@link DEFAULT_DELIVERABLE_TYPES} is
 * the preset used when a workspace has not customised them.
 */
export interface DeliverableTypeDef {
  /** Stable slug stored on deliverables (e.g. "spec", "visual-explainer"). */
  id: string;
  /** Human-friendly label shown in the UI. */
  label: string;
  /** Shown to the agent in the structured-output instructions to guide choice. */
  description: string;
  /** How the web renders this deliverable's content. */
  renderer: DeliverableRenderer;
  /**
   * Badge colour. When unset, the badge falls back to the theme accent colour
   * everywhere (no regression for legacy/uncoloured types).
   */
  color?: DeliverableTypeColor;
  /**
   * System-managed type (e.g. ticket-summary): not offered to agents, and
   * cannot be deleted or renamed through the backoffice.
   */
  system?: boolean;
}

/**
 * Predefined badge colour palette offered in the config UI. Each entry pairs a
 * translucent background with a solid text colour of the same hue, matching the
 * app's existing badge aesthetic.
 */
export const DELIVERABLE_COLOR_PRESETS: { key: string; label: string; bg: string; text: string }[] = [
  { key: 'gray', label: 'Gray', bg: 'rgba(107,114,128,0.14)', text: '#9ca3af' },
  { key: 'red', label: 'Red', bg: 'rgba(239,68,68,0.14)', text: '#f87171' },
  { key: 'rose', label: 'Rose', bg: 'rgba(244,63,94,0.14)', text: '#fb7185' },
  { key: 'orange', label: 'Orange', bg: 'rgba(249,115,22,0.14)', text: '#fb923c' },
  { key: 'amber', label: 'Amber', bg: 'rgba(245,158,11,0.14)', text: '#fbbf24' },
  { key: 'yellow', label: 'Yellow', bg: 'rgba(234,179,8,0.14)', text: '#facc15' },
  { key: 'lime', label: 'Lime', bg: 'rgba(132,204,22,0.14)', text: '#a3e635' },
  { key: 'green', label: 'Green', bg: 'rgba(34,197,94,0.14)', text: '#4ade80' },
  { key: 'emerald', label: 'Emerald', bg: 'rgba(16,185,129,0.14)', text: '#34d399' },
  { key: 'teal', label: 'Teal', bg: 'rgba(20,184,166,0.14)', text: '#2dd4bf' },
  { key: 'cyan', label: 'Cyan', bg: 'rgba(6,182,212,0.14)', text: '#22d3ee' },
  { key: 'blue', label: 'Blue', bg: 'rgba(59,130,246,0.14)', text: '#60a5fa' },
  { key: 'indigo', label: 'Indigo', bg: 'rgba(99,102,241,0.14)', text: '#818cf8' },
  { key: 'violet', label: 'Violet', bg: 'rgba(139,92,246,0.14)', text: '#a78bfa' },
  { key: 'purple', label: 'Purple', bg: 'rgba(168,85,247,0.14)', text: '#c084fc' },
  { key: 'pink', label: 'Pink', bg: 'rgba(236,72,153,0.14)', text: '#f472b6' },
];

/** Resolve a preset by hue key. */
function preset(key: string): DeliverableTypeColor {
  const p = DELIVERABLE_COLOR_PRESETS.find((c) => c.key === key)!;
  return { bg: p.bg, text: p.text };
}

/** The stable id of the auto-generated ticket-summary deliverable. */
export const TICKET_SUMMARY_TYPE = 'ticket-summary';

/**
 * The stable id of the auto-generated per-session summary produced when a manual
 * Claude *CLI* session ends inside a Fleex worktree. Captures the decisions and
 * arbitrations made during the session — knowledge that otherwise lives only in
 * the ephemeral transcript (SDK sessions already persist this via comments).
 */
export const CLI_SESSION_SUMMARY_TYPE = 'cli-session-summary';

/**
 * Default preset — mirrors the historically hardcoded behaviour. Used when a
 * workspace has not customised its deliverable types. `html` is kept for
 * backward compatibility with existing deliverables; new workspaces can add
 * named html-rendered types (e.g. visual-explainer, playground) instead.
 */
export const DEFAULT_DELIVERABLE_TYPES: DeliverableTypeDef[] = [
  { id: 'prd', label: 'PRD', description: 'Product Requirements Document', renderer: 'markdown', color: preset('indigo') },
  { id: 'spec', label: 'Spec', description: 'Technical specification or design document', renderer: 'markdown', color: preset('blue') },
  { id: 'plan', label: 'Plan', description: 'Implementation plan, roadmap, or action items', renderer: 'markdown', color: preset('orange') },
  { id: 'code', label: 'Code', description: 'Code snippet, patch, or implementation', renderer: 'markdown', color: preset('teal') },
  { id: 'report', label: 'Report', description: 'Analysis, audit, review, or research findings', renderer: 'markdown', color: preset('gray') },
  { id: 'url', label: 'URL', description: 'External link (content should be the URL)', renderer: 'markdown', color: preset('cyan') },
  { id: 'html', label: 'HTML', description: 'Self-contained HTML document (rendered as an iframe embed). The content must be a complete `<!DOCTYPE html>...` string.', renderer: 'html', color: preset('amber') },
  { id: TICKET_SUMMARY_TYPE, label: 'Ticket Summary', description: 'Auto-generated ticket summary (system use only)', renderer: 'markdown', color: preset('rose'), system: true },
  { id: CLI_SESSION_SUMMARY_TYPE, label: 'CLI Session Summary', description: 'Auto-generated summary of a manual Claude CLI session (system use only)', renderer: 'markdown', color: preset('teal'), system: true },
];

/**
 * Legacy default type ids. Kept for backward compatibility; new code should
 * read the workspace's configured types instead.
 */
export const DELIVERABLE_TYPES: string[] = DEFAULT_DELIVERABLE_TYPES.map((t) => t.id);

/** Deliverable type is a free-form string driven by per-workspace config. */
export type DeliverableType = string;

export const DELIVERABLE_STATUSES = ['draft', 'final'] as const;
export type DeliverableStatus = typeof DELIVERABLE_STATUSES[number];

/**
 * Legacy guard against the default preset. Prefer validating against the
 * workspace's configured types (see {@link normalizeDeliverableTypes}).
 */
export function isDeliverableType(t: unknown): t is DeliverableType {
  return typeof t === 'string' && DELIVERABLE_TYPES.includes(t);
}

export function isDeliverableStatus(s: unknown): s is DeliverableStatus {
  return typeof s === 'string' && (DELIVERABLE_STATUSES as readonly string[]).includes(s);
}

/**
 * Ensure a usable list of types: fall back to the default preset when none are
 * configured, and guarantee system types (e.g. ticket-summary) are always
 * present even if a customised config omitted them.
 */
export function normalizeDeliverableTypes(
  types: DeliverableTypeDef[] | undefined | null,
): DeliverableTypeDef[] {
  const base = types && types.length > 0
    ? types.map((t) => ({ ...t }))
    : DEFAULT_DELIVERABLE_TYPES.map((t) => ({ ...t }));
  for (const sys of DEFAULT_DELIVERABLE_TYPES.filter((t) => t.system)) {
    if (!base.some((t) => t.id === sys.id)) base.push({ ...sys });
  }
  return base;
}

/**
 * Resolve the renderer for a stored deliverable type, tolerating unknown
 * (e.g. legacy or removed) types by falling back to markdown.
 */
export function rendererForType(type: string, types: DeliverableTypeDef[]): DeliverableRenderer {
  return types.find((t) => t.id === type)?.renderer ?? 'markdown';
}

/** Resolve the display label for a stored type, falling back to the raw id. */
export function labelForType(type: string, types: DeliverableTypeDef[]): string {
  return types.find((t) => t.id === type)?.label ?? type;
}

/**
 * Resolve the configured badge colour for a stored type, or null when none is
 * set (callers then fall back to the theme accent — no regression).
 */
export function colorForType(type: string, types: DeliverableTypeDef[]): DeliverableTypeColor | null {
  return types.find((t) => t.id === type)?.color ?? null;
}

/** Validate a slug used as a deliverable type id. */
export function isValidDeliverableTypeId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,48}$/.test(id);
}

/**
 * Strip a single wrapping ```` ```html … ``` ```` (or bare ```` ``` … ``` ````) fence from
 * HTML content. No-op when the content isn't a whole-content fenced block. Used for
 * html-rendered deliverables, where the raw HTML is dropped into an iframe and an LLM may
 * have mistakenly wrapped it in a markdown code fence.
 */
export function stripHtmlCodeFence(content: string): string {
  const m = content.trim().match(/^```(?:html)?\s*\n?([\s\S]*?)\n?```$/i);
  return m ? m[1]!.trim() : content;
}

export interface TicketDeliverable {
  readonly id: string;
  /** Null when the deliverable was produced by a routine run rather than on a ticket. */
  readonly ticketId: string | null;
  /** Set instead of `ticketId` for routine runs — the run is the anchor. */
  readonly workflowRunId?: string | null;
  /**
   * The step run that produced this deliverable. Narrower than `workflowRunId`:
   * it is what lets the run graph render the artifact on the node that emitted
   * it instead of guessing by title. Null on rows written before the step
   * anchor existed, and on deliverables created outside a workflow.
   */
  readonly stepRunId?: string | null;
  readonly agentName: string;
  readonly type: DeliverableType;
  readonly title: string;
  readonly content: string;
  readonly version: number;
  readonly status: DeliverableStatus;
  readonly mentionId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Who wrote a deliverable version: the operator in the web UI, the CLI, or an agent. */
export type DeliverableVersionAuthorKind = 'human' | 'cli' | 'agent';

/** Max length of a version name (longer input is cut). */
export const DELIVERABLE_VERSION_NAME_MAX = 120;

/** Deliverable types regenerated by the system: never edited, never versioned. */
export const SYSTEM_DELIVERABLE_TYPES: readonly string[] = [TICKET_SUMMARY_TYPE, CLI_SESSION_SUMMARY_TYPE];

export function isSystemDeliverableType(type: string): boolean {
  return SYSTEM_DELIVERABLE_TYPES.includes(type);
}

/**
 * One frozen version of a deliverable, without its content. Every save that
 * changes the title or the content creates one; the deliverable itself always
 * shows the highest.
 */
export interface DeliverableVersionMeta {
  readonly version: number;
  readonly name: string | null;
  readonly title: string;
  readonly status: DeliverableStatus;
  readonly authorKind: DeliverableVersionAuthorKind;
  readonly authorName: string;
  /** Set when this version was created by restoring an older one. */
  readonly restoredFrom: number | null;
  readonly createdAt: string;
  readonly isCurrent: boolean;
}

export interface DeliverableVersion extends DeliverableVersionMeta {
  readonly content: string;
}

/** `GET /api/deliverables/:id/versions` */
export interface DeliverableVersionList {
  readonly current: number;
  /** Lowest version kept. > 1 when the history predates versioning. */
  readonly historyStartsAt: number;
  /** Newest first. */
  readonly versions: DeliverableVersionMeta[];
}

/**
 * Where a deliverable comes from: the ticket it was written on, or the routine
 * whose run produced it. Resolved server-side — the client holds one page and
 * cannot look the ticket up in a list it never loaded.
 */
export interface DeliverableOrigin {
  readonly kind: 'ticket' | 'routine';
  readonly id: string;
  readonly label: string;
  /** Set for routine origins — the run that emitted the deliverable. */
  readonly workflowRunId?: string | null;
}

/** A deliverable as listed in the Documents view, with its origin resolved. */
export interface DeliverableListItem extends TicketDeliverable {
  readonly origin: DeliverableOrigin | null;
}

/**
 * One page of the global deliverables list (Documents view). `total` is the
 * count matching the filters *in the database*, not the length of `items` —
 * the view shows the real total while loading 100 rows at a time.
 */
export interface DeliverablePage {
  readonly items: DeliverableListItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

/** One sidebar entry: a distinct value and how many rows carry it. */
export interface DeliverableFacet {
  readonly value: string;
  readonly count: number;
}

/**
 * Sidebar facets computed by the database over the whole table, so a type that
 * only appears in today's documents still shows up (and with its true count)
 * even though the list only holds the most recent page.
 */
export interface DeliverableFacets {
  readonly types: DeliverableFacet[];
  /** One entry per agentic emitter (`workflow:X`, `panel:Y`, a persona name). */
  readonly agentNames: DeliverableFacet[];
  readonly statuses: DeliverableFacet[];
  /** `ticket` | `routine` | `none` — what the document hangs off. */
  readonly originKinds: DeliverableFacet[];
  readonly total: number;
}

// ── Read Cursors ──

export interface TicketReadCursors {
  readonly ticketId: string;
  readonly commentLastSeenAt: string | null;
}

export interface TicketUnreadCounts {
  readonly ticketId: string;
  readonly totalComments: number;
  readonly totalDeliverables: number;
  readonly unreadComments: number;
  readonly unreadDeliverables: number;
}

// ── Agentic activity (Kanban card indicator, #381) ──

/**
 * Real-time agentic activity of a ticket, surfaced as a pill on the Kanban card.
 * Derived server-side from executions, mentions and workflow runs.
 *
 * - `running`: at least one `AgentExecution` or `WorkflowRun` is actively running.
 * - `waiting`: the ticket needs a human action — an agent set a mention to
 *   `waiting_for_info`, or a workflow run is `needs_review` / `blocked` (human gate).
 * - `idle`: no agentic activity in progress.
 *
 * Precedence when both apply: `waiting` wins (it is the actionable state).
 * Distinct from the manual `ticket.blocked` flag and from the audit-trail
 * `TicketActivity` entries above.
 */
export type AgentActivityState = 'running' | 'waiting' | 'idle';

export interface TicketAgentActivity {
  readonly ticketId: string;
  readonly activity: AgentActivityState;
  /** Optional human-readable detail for the card tooltip. */
  readonly detail?: string;
  /**
   * Timestamp of the last SDK activity on the ticket (cockpit "idle since",
   * #400). Absent/null when the ticket never had an SDK session.
   */
  readonly lastActivityAt?: string | null;
  /**
   * When the CURRENT state began (#400, pass 5 — "Running for 5m",
   * "Waiting for 2h", "idle for 3h"): running → earliest still-running start,
   * waiting → the moment the human gate opened, idle → last SDK activity.
   * Absent when unknown.
   */
  readonly since?: string | null;
  /**
   * Cumulative agentic cost of the ticket (#404): Σ `costUsd` over every
   * `AgentExecution` of the ticket (all origins sdk+cli, `null` counted as 0).
   * Always present; `0` when the ticket has no execution / no computed cost.
   * Drives the Kanban card's coloured cost badge.
   */
  readonly cumulativeCostUsd: number;
  /**
   * The SDK execution behind a `running` badge — the freshest still-running
   * `AgentExecution` of the ticket. Lets the badge open that execution's event
   * stream in one click. Absent when the ticket isn't running, or when it runs
   * only through a workflow (whose step executions aren't ticket-anchored).
   */
  readonly runningExecutionId?: string;
}

// ── Summaries ──

export interface TicketSummaryRef {
  readonly ticketId: string;
  readonly ticketTitle: string;
  readonly ticketStatus: TicketStatus;
  readonly content: string;
  readonly updatedAt: string;
}

// ── Context ──

export interface TicketContextEpic {
  readonly name: string;
  readonly emoji: string;
  readonly description: string;
  readonly timeframe: string;
  readonly groupStatus: string;
}

/**
 * A piece of retrieved memory beyond the ticket summaries: a comment thread from
 * another ticket, a routine's deliverable, a scratchpad. Carries the score that
 * selected it, so the execution's Context tab can show why it was injected.
 */
export interface MemorySnippetRef {
  readonly sourceKind: string;
  readonly sourceId: string;
  /** Breadcrumb, e.g. `Ticket #42: Fix login > Solution`. */
  readonly title: string;
  readonly content: string;
  readonly score: number;
  readonly ticketId?: string | null;
  readonly repo?: string | null;
  readonly updatedAt?: string | null;
}

export interface TicketContext {
  readonly ticket: Ticket;
  readonly comments: TicketComment[];
  readonly mentions: {
    readonly pending: TicketMention[];
    readonly all: TicketMention[];
  };
  readonly deliverables: TicketDeliverable[];
  /** Timeline annotations: what humans/agents flagged as worth remembering, and when. */
  readonly annotations?: TimelineAnnotation[];
  /** The ticket's shared todo list (not deleted), in display order. */
  readonly todos?: TicketTodoItem[];
  readonly activity: TicketActivity[];
  readonly relevantSummaries: TicketSummaryRef[];
  readonly epics: TicketContextEpic[];
  /**
   * Retrieved context beyond summaries. Always empty under the legacy engine,
   * which only ever ranked ticket summaries.
   */
  readonly memorySnippets?: MemorySnippetRef[];
  /** Which engine selected the retrieved context, recorded on the execution. */
  readonly memoryEngine?: 'legacy' | 'semantic';
  /**
   * What the semantic engine *would* have retrieved, computed but not injected.
   *
   * Populated only in shadow mode, while the legacy engine is the one feeding the
   * prompt. It exists so the two can be compared on the same run rather than on
   * two different ones — the only comparison that actually answers "would the beta
   * have done better here".
   */
  readonly shadowSnippets?: MemorySnippetRef[];
}

// ── WebSocket ──

export type TicketWsMessageType =
  | 'ticket:created'
  | 'ticket:updated'
  | 'ticket:deleted'
  | 'ticket:moved'
  | 'board:updated'
  | 'comment:created'
  | 'comment:updated'
  | 'comment:deleted'
  | 'mention:created'
  | 'mention:acknowledged'
  | 'mention:resolved'
  | 'mention:updated'
  | 'mention:waiting_for_info'
  | 'mention:deleted'
  | 'mention:execution_failed'
  | 'deliverable:created'
  | 'deliverable:updated'
  | 'deliverable:deleted'
  | 'annotation:created'
  | 'annotation:updated'
  | 'annotation:deleted'
  | 'todo:created'
  | 'todo:updated'
  | 'todo:deleted';

export interface TicketWsMessage {
  readonly type: TicketWsMessageType;
  readonly data: unknown;
}
