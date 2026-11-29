import type { AgentEvent } from '@fleex/shared';

/**
 * Turns the flat list of agent events into what the Execution Log shows:
 * numbered steps, one card per tool call (call and result merged), sub-agent
 * calls nested under their Task, and SDK bookkeeping dropped.
 *
 * Everything is derived from data every stored log already has (`createdAt`,
 * `message.id`, `tool_use_id`, `parent_tool_use_id`), so a run from history
 * renders exactly like a live one.
 */

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  startedAt: string;
  /** Absent while the tool runs, or when the log holds no result for the call. */
  result?: { text: string; isError: boolean; at: string };
  /** What a sub-agent did on behalf of this call (`parent_tool_use_id`). */
  children: StepItem[];
}

export type StepItem =
  | { kind: 'thinking'; text: string; durationMs?: number }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall };

export interface HookRun {
  name: string;
  failed: boolean;
  exitCode?: number;
  output: string;
}

export type StreamNode =
  | { kind: 'session'; key: string; started: boolean; hooks: HookRun[] }
  | { kind: 'step'; key: string; n: number; startedAt: string; endedAt: string; items: StepItem[] }
  | { kind: 'notice'; key: string; label: string; detail?: string }
  /** Anything that is not part of the model's conversation: rendered as before. */
  | { kind: 'event'; key: string; event: AgentEvent };

export interface StreamModel {
  nodes: StreamNode[];
  /** True once `execution_end` is in the log. */
  ended: boolean;
  lastEventAt: string | null;
}

/** SDK bookkeeping with nothing to read in it. `hook_started` is covered by its `hook_response`. */
const HIDDEN_SYSTEM = new Set([
  'thinking_tokens',
  'init',
  'commands_changed',
  'session_metadata',
  'task_progress',
  'hook_started',
]);

const NOTICE_LABELS: Record<string, string> = {
  compact_boundary: 'Context compacted',
  api_retry: 'API retry',
  permission_denied: 'Permission denied',
};

type Block = {
  type?: string;
  id?: string;
  thinking?: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};

export function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c: { text?: string }) => c?.text ?? '').join('\n');
  return content == null ? '' : JSON.stringify(content);
}

function noticeDetail(subtype: string, data: Record<string, unknown>): string | undefined {
  if (subtype === 'api_retry' && data['attempt'] != null) {
    return `${data['attempt']}${data['max_retries'] != null ? `/${data['max_retries']}` : ''}`;
  }
  if (subtype === 'permission_denied') return data['tool_name'] as string | undefined;
  for (const k of ['description', 'status', 'kind', 'url']) {
    if (typeof data[k] === 'string' && data[k]) return data[k] as string;
  }
  return undefined;
}

export function buildStreamModel(events: AgentEvent[]): StreamModel {
  const nodes: StreamNode[] = [];
  const calls = new Map<string, ToolCall>();
  /** Step each top-level call belongs to, so a late result still extends its step. */
  const stepOfCall = new Map<string, Extract<StreamNode, { kind: 'step' }>>();
  let step: Extract<StreamNode, { kind: 'step' }> | null = null;
  let stepMessageId: string | undefined;
  let stepCount = 0;
  let ended = false;

  const session = (key: string) => {
    const last = nodes[nodes.length - 1];
    if (last?.kind === 'session') return last;
    const node: StreamNode = { kind: 'session', key, started: false, hooks: [] };
    nodes.push(node);
    return node;
  };

  events.forEach((event, i) => {
    const key = event.id ?? String(i);
    const data = (event.data ?? null) as Record<string, unknown> | null;

    if (event.eventType === 'execution_end') ended = true;
    if (event.eventType === 'turn_start') {
      session(key).started = true;
      return;
    }
    if (event.eventType !== 'content_block_delta' || !data) {
      nodes.push({ kind: 'event', key, event });
      return;
    }

    const type = data['type'] as string | undefined;
    if (type === 'rate_limit_event' || type === 'tool_progress') return;

    if (type === 'system') {
      const subtype = (data['subtype'] as string | undefined) ?? '';
      if (HIDDEN_SYSTEM.has(subtype)) return;
      if (subtype === 'hook_response') {
        const exitCode = data['exit_code'] as number | undefined;
        const outcome = data['outcome'] as string | undefined;
        session(key).hooks.push({
          name: (data['hook_name'] as string | undefined) ?? 'hook',
          failed: (exitCode != null && exitCode !== 0) || (outcome != null && outcome !== 'success'),
          exitCode,
          output: ((data['stderr'] as string) || (data['output'] as string) || (data['stdout'] as string) || ''),
        });
        return;
      }
      nodes.push({ kind: 'notice', key, label: NOTICE_LABELS[subtype] ?? subtype, detail: noticeDetail(subtype, data) });
      return;
    }

    if (type !== 'assistant' && type !== 'user') {
      nodes.push({ kind: 'event', key, event });
      return;
    }

    const message = data['message'] as { id?: string; content?: Block[] } | undefined;
    const content = Array.isArray(message?.content) ? message.content : [];
    const parent = calls.get((data['parent_tool_use_id'] as string | null) ?? '');

    if (type === 'user') {
      for (const block of content) {
        if (block?.type !== 'tool_result') continue;
        const call = calls.get(block.tool_use_id ?? '');
        if (!call) continue;
        call.result = { text: toolResultText(block.content), isError: block.is_error === true, at: event.createdAt };
        const owner = stepOfCall.get(call.id);
        if (owner && event.createdAt > owner.endedAt) owner.endedAt = event.createdAt;
      }
      return;
    }

    const items: StepItem[] = [];
    const newCalls: ToolCall[] = [];
    for (const block of content) {
      if (block?.type === 'thinking') {
        const durationMs = data['thinking_duration_ms'] as number | undefined;
        // Redacted thinking comes with an empty text: keep it only if it has a duration to show.
        if (block.thinking || durationMs != null) items.push({ kind: 'thinking', text: block.thinking ?? '', durationMs });
      } else if (block?.type === 'text' && block.text) {
        items.push({ kind: 'text', text: block.text });
      } else if (block?.type === 'tool_use' && block.name) {
        const call: ToolCall = {
          id: block.id ?? `${key}:${items.length}`,
          name: block.name,
          input: block.input ?? {},
          startedAt: event.createdAt,
          children: [],
        };
        calls.set(call.id, call);
        newCalls.push(call);
        items.push({ kind: 'tool', call });
      }
    }
    if (items.length === 0) return;

    if (parent) {
      parent.children.push(...items);
      return;
    }
    // One step per model response: the SDK emits a response as several events sharing `message.id`.
    if (!step || !message?.id || message.id !== stepMessageId) {
      step = { kind: 'step', key, n: ++stepCount, startedAt: event.createdAt, endedAt: event.createdAt, items: [] };
      stepMessageId = message?.id;
      nodes.push(step);
    }
    step.items.push(...items);
    if (event.createdAt > step.endedAt) step.endedAt = event.createdAt;
    for (const call of newCalls) stepOfCall.set(call.id, step);
  });

  return { nodes, ended, lastEventAt: events.length ? events[events.length - 1]!.createdAt : null };
}

/** "0.2s", "38s", "1m 12s". Null for an unreadable or negative span. */
export function formatSpan(ms: number): string | null {
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}
