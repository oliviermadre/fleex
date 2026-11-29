import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@fleex/shared';
import { buildStreamModel, formatSpan, type StreamNode } from './executionStreamModel';

let seq = 0;
const at = (s: number) => new Date(Date.UTC(2026, 10, 29, 17, 0, s)).toISOString();
function ev(eventType: string, data: unknown, s = 0): AgentEvent {
  seq += 1;
  return { id: `e${seq}`, executionId: 'x', eventType, data, sequence: seq, createdAt: at(s) } as AgentEvent;
}
const sdk = (data: Record<string, unknown>, s = 0) => ev('content_block_delta', data, s);
const assistant = (msgId: string, content: unknown[], s = 0, extra: Record<string, unknown> = {}) =>
  sdk({ type: 'assistant', message: { id: msgId, content }, parent_tool_use_id: null, ...extra }, s);
const result = (toolUseId: string, content: unknown, s = 0, extra: Record<string, unknown> = {}, isError = false) =>
  sdk({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: toolUseId, content, is_error: isError }] }, parent_tool_use_id: null, ...extra }, s);
const use = (id: string, name: string, input: Record<string, unknown> = {}) => ({ type: 'tool_use', id, name, input });

const steps = (nodes: StreamNode[]) => nodes.filter((n): n is Extract<StreamNode, { kind: 'step' }> => n.kind === 'step');
const tools = (node: Extract<StreamNode, { kind: 'step' }>) =>
  node.items.flatMap((i) => (i.kind === 'tool' ? [i.call] : []));

describe('buildStreamModel', () => {
  it('drops SDK bookkeeping so the log is not a wall of thinking_tokens', () => {
    const { nodes } = buildStreamModel([
      sdk({ type: 'system', subtype: 'init' }),
      sdk({ type: 'system', subtype: 'commands_changed' }),
      sdk({ type: 'system', subtype: 'thinking_tokens' }),
      sdk({ type: 'system', subtype: 'session_metadata' }),
      sdk({ type: 'system', subtype: 'task_progress' }),
      sdk({ type: 'rate_limit_event' }),
      sdk({ type: 'tool_progress', tool_name: 'Bash', elapsed_time_seconds: 30 }),
    ]);
    expect(nodes).toEqual([]);
  });

  it('merges a tool result into its call, even when parallel results come back out of order', () => {
    const { nodes } = buildStreamModel([
      assistant('m1', [use('t1', 'Grep', { pattern: 'a' })], 0),
      assistant('m1', [use('t2', 'Read', { file_path: '/f' })], 1),
      result('t2', 'file body', 2),
      result('t1', [{ type: 'text', text: 'hit 1' }, { type: 'text', text: 'hit 2' }], 5),
    ]);
    const [step] = steps(nodes);
    const [grep, read] = tools(step!);
    expect(grep).toMatchObject({ name: 'Grep', startedAt: at(0), result: { text: 'hit 1\nhit 2', isError: false, at: at(5) } });
    expect(read).toMatchObject({ name: 'Read', result: { text: 'file body', at: at(2) } });
  });

  it('flags a failed tool call so the card can open itself', () => {
    const { nodes } = buildStreamModel([
      assistant('m1', [use('t1', 'Bash', { command: 'false' })]),
      result('t1', 'exit 1', 3, {}, true),
    ]);
    expect(tools(steps(nodes)[0]!)[0]!.result).toMatchObject({ isError: true, text: 'exit 1' });
  });

  it('keeps a call with no result in the log, without inventing a result', () => {
    const { nodes } = buildStreamModel([assistant('m1', [use('t1', 'Bash', { command: 'sleep 9' })])]);
    const [call] = tools(steps(nodes)[0]!);
    expect(call!.result).toBeUndefined();
  });

  it('numbers one step per model response (message.id), spanning its first event to its last result', () => {
    const { nodes } = buildStreamModel([
      assistant('m1', [{ type: 'text', text: 'Looking.' }], 0),
      assistant('m1', [use('t1', 'Bash', { command: 'ls' })], 1),
      result('t1', 'ok', 7),
      assistant('m2', [{ type: 'text', text: 'Done.' }], 9),
    ]);
    const s = steps(nodes);
    expect(s.map((x) => x.n)).toEqual([1, 2]);
    expect(s[0]).toMatchObject({ startedAt: at(0), endedAt: at(7) });
    expect(s[0]!.items.map((i) => i.kind)).toEqual(['text', 'tool']);
    expect(s[1]).toMatchObject({ startedAt: at(9), endedAt: at(9) });
  });

  it('nests what a sub-agent did under its Task call instead of the main timeline', () => {
    const sub = { parent_tool_use_id: 'task1' };
    const { nodes } = buildStreamModel([
      assistant('m1', [use('task1', 'Task', { description: 'Find renderers' })], 0),
      assistant('s1', [use('g1', 'Grep', { pattern: 'x' })], 1, sub),
      result('g1', 'a.tsx:1', 2, sub),
      result('task1', 'Only one renderer.', 9),
    ]);
    const s = steps(nodes);
    expect(s).toHaveLength(1);
    const [task] = tools(s[0]!);
    expect(task!.result!.text).toBe('Only one renderer.');
    expect(task!.children).toHaveLength(1);
    expect(task!.children[0]).toMatchObject({ kind: 'tool', call: { name: 'Grep', result: { text: 'a.tsx:1' } } });
  });

  it('shows a thinking duration only when the log carries one', () => {
    const { nodes } = buildStreamModel([
      assistant('m1', [{ type: 'thinking', thinking: 'hmm' }], 0),
      assistant('m2', [{ type: 'thinking', thinking: '' }], 1, { thinking_duration_ms: 802 }),
      assistant('m3', [{ type: 'thinking', thinking: '' }], 2),
    ]);
    const s = steps(nodes);
    expect(s).toHaveLength(2); // redacted thinking with no duration says nothing: no step for it
    expect(s[0]!.items[0]).toEqual({ kind: 'thinking', text: 'hmm', durationMs: undefined });
    expect(s[1]!.items[0]).toEqual({ kind: 'thinking', text: '', durationMs: 802 });
  });

  it('folds session start and its hooks into one node, and marks a failing hook', () => {
    const { nodes } = buildStreamModel([
      sdk({ type: 'system', subtype: 'hook_started', hook_name: 'SessionStart:startup' }),
      sdk({ type: 'system', subtype: 'hook_response', hook_name: 'SessionStart:startup', exit_code: 0, outcome: 'success', output: 'ctx' }),
      sdk({ type: 'system', subtype: 'hook_response', hook_name: 'SessionStart:lint', exit_code: 2, outcome: 'error', stderr: 'boom', output: 'x' }),
      ev('turn_start', {}),
    ]);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({
      kind: 'session',
      started: true,
      hooks: [
        { name: 'SessionStart:startup', failed: false },
        { name: 'SessionStart:lint', failed: true, exitCode: 2, output: 'boom' },
      ],
    });
  });

  it('keeps the system events worth reading as one-line notices', () => {
    const { nodes } = buildStreamModel([
      sdk({ type: 'system', subtype: 'compact_boundary' }),
      sdk({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10 }),
      sdk({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash' }),
      sdk({ type: 'system', subtype: 'vcs_state_changed', kind: 'rebase' }),
    ]);
    expect(nodes.map((n) => (n.kind === 'notice' ? [n.label, n.detail] : null))).toEqual([
      ['Context compacted', undefined],
      ['API retry', '1/10'],
      ['Permission denied', 'Bash'],
      ['vcs_state_changed', 'rebase'],
    ]);
  });

  it('passes execution-level events through and reports whether the run ended', () => {
    const start = ev('execution_start', { personaName: 'Builder' });
    const running = buildStreamModel([start, assistant('m1', [{ type: 'text', text: 'hi' }], 4)]);
    expect(running.ended).toBe(false);
    expect(running.lastEventAt).toBe(at(4));
    expect(running.nodes[0]).toMatchObject({ kind: 'event', event: start });
    expect(buildStreamModel([start, ev('execution_end', { status: 'completed' })]).ended).toBe(true);
  });
});

describe('formatSpan', () => {
  it('keeps sub-10s precision, then rounds', () => {
    expect(formatSpan(200)).toBe('0.2s');
    expect(formatSpan(38_000)).toBe('38s');
    expect(formatSpan(72_000)).toBe('1m 12s');
    expect(formatSpan(-5)).toBeNull();
  });
});
