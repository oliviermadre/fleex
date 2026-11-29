import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AgentEvent } from '@fleex/shared';
import { AgentEventStream } from './AgentEventStream';
import { useAgentEventStore } from '../../stores/agentEventStore';

let seq = 0;
function ev(eventType: string, data: unknown, createdAt = '2026-11-29T17:00:00.000Z'): AgentEvent {
  seq += 1;
  return { id: `e${seq}`, executionId: 'x1', eventType, data, sequence: seq, createdAt } as AgentEvent;
}
const sdk = (data: Record<string, unknown>, createdAt?: string) => ev('content_block_delta', data, createdAt);
const call = (id: string, name: string, input: Record<string, unknown>, createdAt?: string) =>
  sdk({ type: 'assistant', message: { id: `m-${id}`, content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: null }, createdAt);
const result = (id: string, content: string, isError: boolean, createdAt?: string) =>
  sdk({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, parent_tool_use_id: null }, createdAt);

function show(events: AgentEvent[]) {
  useAgentEventStore.setState({
    eventsByExecution: { x1: events },
    eventsLoadStatus: { x1: 'loaded' },
    loadEventsForExecution: vi.fn(async () => {}),
    subscribeExecution: vi.fn(),
    unsubscribeExecution: vi.fn(),
  });
  return render(<AgentEventStream executionId="x1" />);
}

afterEach(cleanup);

describe('AgentEventStream', () => {
  it('shows one card per command, with its result folded until asked for', () => {
    show([
      sdk({ type: 'system', subtype: 'thinking_tokens' }),
      call('t1', 'Bash', { command: 'ls -la' }, '2026-11-29T17:00:00.000Z'),
      result('t1', 'a.txt\nb.txt', false, '2026-11-29T17:00:38.000Z'),
      ev('execution_end', { status: 'completed' }),
    ]);

    expect(screen.queryByText(/thinking_tokens/)).toBeNull();
    expect(screen.getByText('Step 1')).toBeTruthy();
    const card = screen.getByRole('button', { name: /Bash/ });
    expect(card.textContent).toContain('ls -la');
    expect(card.textContent).toContain('2 lines');
    expect(card.textContent).toContain('38s');
    expect(card.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/a\.txt/)).toBeNull();

    fireEvent.click(card);
    expect(screen.getByText(/a\.txt/)).toBeTruthy();
  });

  it('opens a failed command by itself: the error is what the reader came for', () => {
    show([call('t1', 'Bash', { command: 'bun test' }), result('t1', 'FAIL pairs a result', true), ev('execution_end', { status: 'failed' })]);

    expect(screen.getByRole('button', { name: /Bash/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('FAIL pairs a result')).toBeTruthy();
  });

  it('spins on a pending command only while the run is alive', () => {
    const now = new Date().toISOString();
    const live = show([call('t1', 'Bash', { command: 'sleep 60' }, now)]);
    expect(screen.getByRole('status')).toBeTruthy();
    live.unmount();

    // Same call in a run cut short long ago (no execution_end, no result): no eternal spinner.
    show([call('t1', 'Bash', { command: 'sleep 60' }, '2026-01-01T00:00:00.000Z')]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  describe('JSON results', () => {
    const structured = JSON.stringify({
      deliverable: { title: 'Execution log', status: 'final', meta: { pr: 382 } },
      comment: 'line one\nline two',
      questions: null,
    });

    it('turns a JSON final result into a foldable tree, not one unreadable line', () => {
      show([ev('message_stop', { result: structured })]);

      // Pretty-printed: each key is its own node, string newlines are real ones.
      expect(screen.getByText('"deliverable"')).toBeTruthy();
      expect(screen.getByText('"Execution log"')).toBeTruthy();
      expect(screen.getByText(/line one/).textContent).toBe('"line one\nline two"');
      // Deeper levels start folded so a big payload stays scannable…
      expect(screen.queryByText('"pr"')).toBeNull();
      // …and unfold on demand.
      fireEvent.click(screen.getByRole('button', { name: /"meta"/ }));
      expect(screen.getByText('"pr"')).toBeTruthy();
      // Folding a node hides its children.
      fireEvent.click(screen.getByRole('button', { name: /"deliverable"/ }));
      expect(screen.queryByText('"Execution log"')).toBeNull();
    });

    it('can switch back to the raw text exactly as the agent returned it', () => {
      show([ev('message_stop', { result: structured })]);

      fireEvent.click(screen.getByRole('button', { name: 'raw' }));
      expect(screen.getByText(structured)).toBeTruthy();
      expect(screen.queryByText('"deliverable"')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'json' }));
      expect(screen.getByText('"deliverable"')).toBeTruthy();
    });

    it('shows an unparsable result as plain text instead of crashing', () => {
      show([ev('message_stop', { result: '{"deliverable": broken' })]);

      expect(screen.getByText('{"deliverable": broken')).toBeTruthy();
      expect(screen.queryByRole('group', { name: 'Result view' })).toBeNull();
    });

    it('keeps a bare scalar as text: a tree of one value adds nothing', () => {
      show([ev('message_stop', { result: '42' })]);

      expect(screen.getByText('42')).toBeTruthy();
      expect(screen.queryByRole('group', { name: 'Result view' })).toBeNull();
    });

    it('applies the same tree to a command output that is JSON', () => {
      show([call('t1', 'Bash', { command: 'gh pr view --json state' }), result('t1', '{"state":"MERGED"}', false), ev('execution_end', { status: 'completed' })]);

      fireEvent.click(screen.getByRole('button', { name: /Bash/ }));
      expect(screen.getByText('"state"')).toBeTruthy();
      expect(screen.getByText('"MERGED"')).toBeTruthy();
    });
  });
});
