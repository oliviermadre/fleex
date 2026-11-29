import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { AgentEvent } from '@fleex/shared';
import { useAgentEventStore } from '../../stores/agentEventStore';
import { useStickToBottom } from '../../hooks/useStickToBottom';
import { ExecutionContextView } from './ExecutionContextView';
import { Spinner } from '../ui/Spinner';
import { cn } from '../../lib/cn';
import { useNow } from '../../lib/useNow';
import { tint, tintText, tintClasses } from '../../lib/tints';
import { JsonAwareText } from './JsonAwareText';
import { buildStreamModel, formatSpan, type HookRun, type StepItem, type StreamNode, type ToolCall } from './executionStreamModel';

const EMPTY_EVENTS: AgentEvent[] = [];

/**
 * A run with no `execution_end` is either live or was cut short (server
 * restart). The SDK heartbeats at least every 30s while a tool runs, so a log
 * silent for this long is treated as dead and its pending calls stop spinning.
 */
const LIVE_SILENCE_MS = 10 * 60 * 1000;

/** `createdAt` of the last event while the run has not ended; null once it has. */
const LiveContext = createContext<string | null>(null);

interface Props {
  executionId: string;
}

export function AgentEventStream({ executionId }: Props) {
  const events = useAgentEventStore((s) => s.eventsByExecution[executionId] ?? EMPTY_EVENTS);
  const loadEvents = useAgentEventStore((s) => s.loadEventsForExecution);
  const subscribeExecution = useAgentEventStore((s) => s.subscribeExecution);
  const unsubscribeExecution = useAgentEventStore((s) => s.unsubscribeExecution);
  const loadStatus = useAgentEventStore((s) => s.eventsLoadStatus[executionId]);
  const { containerRef, maybeStick } = useStickToBottom<HTMLDivElement>();
  const [tab, setTab] = useState<'stream' | 'context'>('stream');

  useEffect(() => {
    loadEvents(executionId);
    subscribeExecution(executionId);
    return () => {
      unsubscribeExecution(executionId);
    };
  }, [executionId, loadEvents, subscribeExecution, unsubscribeExecution]);

  // Follow new events only when the user is already at the bottom; if they
  // scrolled up to read a step, stay put (no re-scroll on each new line).
  useLayoutEffect(() => {
    maybeStick();
  }, [events.length, maybeStick]);

  const hasContext = events.some((e) => e.eventType === 'execution_context');
  const model = useMemo(() => buildStreamModel(events), [events]);

  return (
    <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {/* Only offer the tabs once there is a context to switch to, so runs that
          predate context capture keep their single-pane layout. */}
      {hasContext && (
        <div className="flex items-center gap-1 px-3 pt-2 flex-shrink-0 bg-[var(--theme-bg-primary)]">
          {([['stream', 'Stream'], ['context', 'Context']] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                'px-2.5 py-1 text-[11px] font-semibold rounded-t cursor-pointer border-none transition-colors',
                tab === key
                  ? 'bg-[var(--theme-bg-hover)] text-[var(--theme-text-primary)]'
                  : 'bg-transparent text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'context' && hasContext ? (
        <ExecutionContextView events={events} />
      ) : (
        <div
          ref={containerRef}
          className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 text-sm bg-[var(--theme-bg-primary)]"
        >
          {events.length === 0 ? (
            <div className="flex items-center justify-center h-full text-[var(--theme-text-faint)]">
              {loadStatus === 'loading' || !loadStatus
                ? 'Loading events...'
                : loadStatus === 'error'
                  ? 'Failed to load event history — execution may have run on another gateway'
                  : 'Event history unavailable — may have been pruned or executed on another gateway'}
            </div>
          ) : (
            <LiveContext.Provider value={model.ended ? null : model.lastEventAt}>
              <div className="space-y-3">
                {model.nodes.map((node) => (
                  <StreamNodeBlock key={node.key} node={node} />
                ))}
              </div>
            </LiveContext.Provider>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Building blocks ───

const CHIP = 'rounded-full bg-[var(--theme-bg-overlay)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--theme-text-secondary)] whitespace-nowrap';
const PRE = 'm-0 max-h-64 overflow-auto rounded bg-[var(--theme-bg-primary)] p-2 font-mono text-xs whitespace-pre-wrap break-words text-[var(--theme-text-secondary)]';

function Chevron({ open }: { open: boolean }) {
  return <span aria-hidden="true" className={cn('shrink-0 text-[9px] text-[var(--theme-text-faint)] transition-transform', open && 'rotate-90')}>▶</span>;
}

/** A one-line summary that unfolds its details on click. Details are only mounted while open. */
function Fold({
  summary,
  children,
  defaultOpen = false,
  className,
  summaryClassName,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  summaryClassName?: string;
}) {
  // null = untouched: follow `defaultOpen`, which can flip after mount (a result landing as an error).
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? defaultOpen;
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setToggled(!open)}
        className={cn('flex w-full min-w-0 items-center gap-2 border-none bg-transparent p-0 text-left text-inherit cursor-pointer', summaryClassName)}
      >
        <Chevron open={open} />
        {summary}
      </button>
      {open && children}
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-[10px] uppercase tracking-wider text-[var(--theme-text-faint)]">{children}</div>;
}

function summarizeToolInput(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case 'Bash':
      return (input.command as string) ?? '';
    case 'Read':
      return (input.file_path as string) ?? '';
    case 'Write':
      return (input.file_path as string) ?? '';
    case 'Edit':
      return (input.file_path as string) ?? '';
    case 'Grep':
      return `/${input.pattern as string ?? ''}/ ${input.path as string ?? ''}`;
    case 'Glob':
      return `${input.pattern as string ?? ''} ${input.path as string ?? ''}`.trim();
    case 'Task':
    case 'Agent': // the sub-agent tool, as newer SDK versions name it
      return (input.description as string) ?? (input.prompt as string)?.slice(0, 80) ?? '';
    case 'WebFetch':
      return (input.url as string) ?? '';
    case 'WebSearch':
      return (input.query as string) ?? '';
    default: {
      const keys = Object.keys(input);
      if (keys.length === 0) return '';
      const first = input[keys[0]!];
      return typeof first === 'string' ? first.slice(0, 100) : JSON.stringify(first).slice(0, 100);
    }
  }
}

const TOOL_COLORS: Record<string, string> = {
  Bash: cn(tintClasses('yellow').bg, tintText('yellow')),
  Read: cn(tintClasses('blue').bg, tintText('blue')),
  Write: cn(tintClasses('green').bg, tintText('green')),
  Edit: cn(tintClasses('green').bg, tintText('green')),
  Grep: cn(tintClasses('purple').bg, tintText('purple')),
  Glob: cn(tintClasses('purple').bg, tintText('purple')),
  Task: cn(tintClasses('orange').bg, tintText('orange')),
  Agent: cn(tintClasses('orange').bg, tintText('orange')),
  WebFetch: cn(tintClasses('teal').bg, tintText('teal')),
  WebSearch: cn(tintClasses('teal').bg, tintText('teal')),
};

function toolInputText(name: string, input: Record<string, unknown>): string {
  if (name === 'Bash' && typeof input.command === 'string') return input.command;
  return Object.entries(input)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join('\n');
}

/** Ticking elapsed time of a call still in flight. Renders nothing once the run ended or went silent. */
function Pending({ since }: { since: string }) {
  const lastEventAt = useContext(LiveContext);
  const now = useNow();
  if (!lastEventAt || now - Date.parse(lastEventAt) > LIVE_SILENCE_MS) return null;
  return (
    <span className="flex items-center gap-1" role="status">
      <Spinner size={10} />
      {formatSpan(Math.max(0, now - Date.parse(since)))}
    </span>
  );
}

function ToolCard({ call }: { call: ToolCall }) {
  const summary = summarizeToolInput(call.name, call.input);
  const colorClass = TOOL_COLORS[call.name] ?? cn(tintClasses('gray').bg, tintText('gray'));
  const { result } = call;
  const failed = result?.isError === true;
  const subCalls = call.children.filter((c) => c.kind === 'tool').length;
  const lines = result?.text ? result.text.split('\n').length : 0;
  const span = result ? formatSpan(Date.parse(result.at) - Date.parse(call.startedAt)) : null;
  const inputText = toolInputText(call.name, call.input);

  return (
    <Fold
      defaultOpen={failed}
      className={cn('rounded border bg-[var(--theme-bg-secondary)]', failed ? tintClasses('red').borderColor : 'border-[var(--theme-border)]')}
      summaryClassName="px-2 py-1"
      summary={
        <>
          <span className={cn('shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold', colorClass)}>{call.name}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--theme-text-secondary)]">{summary}</span>
          <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] text-[var(--theme-text-faint)]">
            {subCalls > 0 && <span>subagent · {subCalls} call{subCalls === 1 ? '' : 's'}</span>}
            {lines > 0 && <span>{lines} line{lines === 1 ? '' : 's'}</span>}
            {span && <span>{span}</span>}
            {result ? (
              <span className={failed ? tintText('red') : tintText('green')}>{failed ? '✗ error' : '✓'}</span>
            ) : (
              <Pending since={call.startedAt} />
            )}
          </span>
        </>
      }
    >
      <div className="space-y-2 border-t border-[var(--theme-border)] p-2">
        {inputText && (
          <div>
            <Label>Input</Label>
            <pre className={PRE}>{inputText}</pre>
          </div>
        )}
        {call.children.length > 0 && (
          <div>
            <Label>Subagent</Label>
            <div className={cn('ml-1 border-l-2 pl-2', tintClasses('orange').borderColor)}>
              <StepItems items={call.children} />
            </div>
          </div>
        )}
        {result?.text && (
          <div>
            <JsonAwareText
              text={result.text}
              label={<Label>Output</Label>}
              renderRaw={(text) => <pre className={cn(PRE, failed && tintText('red'))}>{text}</pre>}
            />
          </div>
        )}
      </div>
    </Fold>
  );
}

function ThinkingLine({ text, durationMs }: { text: string; durationMs?: number }) {
  const span = durationMs != null ? formatSpan(durationMs) : null;
  const title = <span>Thinking{span && ` · ${span}`}</span>;
  // Redacted thinking has a duration but no text: nothing to unfold.
  if (!text) return <div className={cn('text-xs', tintText('purple'))}>{title}</div>;
  return (
    <Fold className={cn('text-xs', tintText('purple'))} summary={title}>
      <div className={cn('mt-1 border-l-2 py-1 pl-2 whitespace-pre-wrap break-words text-[var(--theme-text-secondary)]', tintClasses('purple').borderColor)}>
        {text}
      </div>
    </Fold>
  );
}

function StepItems({ items }: { items: StepItem[] }) {
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => {
        switch (item.kind) {
          case 'thinking':
            return <ThinkingLine key={i} text={item.text} durationMs={item.durationMs} />;
          case 'text':
            return (
              <div key={i} className="text-[var(--theme-text-primary)] whitespace-pre-wrap break-words">
                {item.text}
              </div>
            );
          case 'tool':
            return <ToolCard key={item.call.id} call={item.call} />;
        }
      })}
    </div>
  );
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function StepBlock({ node }: { node: Extract<StreamNode, { kind: 'step' }> }) {
  const ms = Date.parse(node.endedAt) - Date.parse(node.startedAt);
  // "Step", not "Turn": one model response is not one SDK turn, whose official count stays in the footer.
  return (
    <div className="relative ml-1 border-l border-[var(--theme-border)] pl-3">
      <span aria-hidden="true" className="absolute -left-[4px] top-[5px] h-[7px] w-[7px] rounded-full bg-[var(--theme-border)]" />
      <div className="mb-1.5 flex items-center gap-2 text-[11px] text-[var(--theme-text-faint)]">
        <span className="font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">Step {node.n}</span>
        <span className="ml-auto whitespace-nowrap">
          {formatClock(node.startedAt)}
          {ms >= 1000 && ` · ${formatSpan(ms)}`}
        </span>
      </div>
      <StepItems items={node.items} />
    </div>
  );
}

function SessionBlock({ started, hooks }: { started: boolean; hooks: HookRun[] }) {
  const failed = hooks.filter((h) => h.failed).length;
  const parts = [
    started ? 'Session started' : null,
    hooks.length > 0
      ? failed > 0
        ? `${failed} of ${hooks.length} hook${hooks.length === 1 ? '' : 's'} failed`
        : `${hooks.length} hook${hooks.length === 1 ? '' : 's'} OK`
      : null,
  ].filter(Boolean);
  const title = <span className={cn(failed > 0 && tintText('red'))}>{parts.join(' · ')}</span>;
  if (hooks.length === 0) return <div className="text-xs text-[var(--theme-text-faint)]">{title}</div>;
  return (
    <Fold className="text-xs text-[var(--theme-text-faint)]" defaultOpen={failed > 0} summary={title}>
      <div className="mt-1 space-y-1 pl-4">
        {hooks.map((hook, i) => (
          <div key={i}>
            <span className={cn(hook.failed && tintText('red'))}>
              {hook.name}
              {hook.exitCode != null && ` — exit ${hook.exitCode}`}
            </span>
            {hook.failed && hook.output && <pre className={cn(PRE, 'mt-1')}>{hook.output}</pre>}
          </div>
        ))}
      </div>
    </Fold>
  );
}

function StreamNodeBlock({ node }: { node: StreamNode }) {
  switch (node.kind) {
    case 'session':
      return <SessionBlock started={node.started} hooks={node.hooks} />;
    case 'step':
      return <StepBlock node={node} />;
    case 'notice':
      return (
        <div className="flex items-center gap-2 text-[11px] text-[var(--theme-text-faint)]">
          <span className="h-px flex-1 bg-[var(--theme-border)]" />
          <span className="min-w-0 truncate">
            {node.label}
            {node.detail && ` · ${node.detail}`}
          </span>
          <span className="h-px flex-1 bg-[var(--theme-border)]" />
        </div>
      );
    case 'event':
      return <EventBlock event={node.event} />;
  }
}

// ─── Execution-level events ───

function EventBlock({ event }: { event: AgentEvent }) {
  const data = event.data as Record<string, unknown> | null;

  switch (event.eventType) {
    // Rendered by the Context tab, which is the whole point of the event; in the
    // turn-by-turn stream it would be a wall of prompt text before turn one.
    case 'execution_context':
      return null;
    case 'execution_start': {
      const personaName = data?.['personaName'] as string ?? 'Agent';
      const model = data?.['model'] as string ?? '';
      const execId = data?.['executionId'] as string ?? '';
      const effectiveMode = data?.['effectiveMode'] as string | undefined;
      const resumeSessionId = data?.['resumeSessionId'] as string | null;
      const sdkSessionId = data?.['sdkSessionId'] as string | null; // backfilled for old events
      const ctx = data?.['context'] as Record<string, unknown> | undefined;
      const label = data?.['label'] as string | undefined;
      const startMaxTurns = data?.['maxTurns'] as number | undefined;
      const startRunId = data?.['workflowRunId'] as string | null | undefined;
      const startStepRunId = data?.['stepRunId'] as string | null | undefined;
      const modeBadge = effectiveMode === 'talk' ? '🗣 talk' : effectiveMode === 'plan' ? '📋 plan' : effectiveMode === 'edit' ? '📝 edit' : null;
      // The ids are what the step's own CLI commands take, so a run can be
      // reproduced by hand from the log instead of dug out of the DB.
      const rows: [string, ReactNode, boolean][] = [
        ['execution', execId, true],
        ['run', startRunId, true],
        ['step run', startStepRunId, true],
        ['resume', resumeSessionId, true],
        ['session', !resumeSessionId ? sdkSessionId : null, true],
        // A routine-anchored run has no ticket; without this guard the header
        // read "ticket: undefined (undefined)".
        ['ticket', ctx && ctx['ticketTitle'] != null
          ? `${ctx['ticketTitle'] as string} (${ctx['ticketStatus'] as string}) · ${ctx['commentsCount'] as number} comments · ${ctx['deliverablesCount'] as number} deliverables`
          : null, false],
        ['context', ctx
          ? `${(ctx['systemPromptSections'] as string[])?.join(', ')} · system ${((ctx['systemPromptLength'] as number) / 1000).toFixed(1)}k chars · user ${((ctx['userPromptLength'] as number) / 1000).toFixed(1)}k chars`
          : null, false],
      ];
      return (
        <Fold
          className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-secondary)]"
          summaryClassName="flex-wrap px-2.5 py-2"
          summary={
            <>
              <span className="font-bold text-[var(--theme-accent)]">{personaName}</span>
              {model && <span className={CHIP}>{model}</span>}
              {modeBadge && <span className={CHIP}>{modeBadge}</span>}
              {label && <span className={CHIP}>{label}</span>}
              {startMaxTurns != null && (
                <span
                  className={cn(CHIP, 'ml-auto')}
                  title="A turn is one user↔assistant round-trip, not one tool call: a single turn can bundle several parallel tool calls."
                >
                  budget {startMaxTurns} turns
                </span>
              )}
            </>
          }
        >
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-2.5 pb-2 pl-7 text-xs text-[var(--theme-text-faint)]">
            {rows.map(([name, value, mono]) => value ? (
              <div key={name} className="contents">
                <span className="text-[var(--theme-text-secondary)]">{name}</span>
                <span className={cn('min-w-0 break-words', mono && 'font-mono')}>{value}</span>
              </div>
            ) : null)}
          </div>
        </Fold>
      );
    }
    case 'execution_end': {
      const status = data?.['status'] as string ?? 'unknown';
      const endMode = data?.['effectiveMode'] as string | undefined;
      const durationMs = data?.['durationMs'] as number | undefined;
      const costUsd = data?.['costUsd'] as number | undefined;
      const inputTokens = data?.['inputTokens'] as number | undefined;
      const outputTokens = data?.['outputTokens'] as number | undefined;
      const numTurns = data?.['numTurns'] as number | undefined;
      const endMaxTurns = data?.['maxTurns'] as number | undefined;
      const turnsExhausted = numTurns != null && endMaxTurns != null && numTurns >= endMaxTurns;
      const endModeBadge = endMode === 'talk' ? '🗣' : endMode === 'plan' ? '📋' : endMode === 'edit' ? '📝' : '';
      return (
        <div className="flex flex-wrap items-center gap-1.5 py-1">
          <span className={cn('mr-1 font-bold', status === 'completed' ? tintText('green') : tintText('red'))}>
            {status === 'completed' ? '✓ Execution completed' : '✗ Execution failed'}
          </span>
          {endModeBadge && <span className="text-xs text-[var(--theme-text-faint)]">{endModeBadge}</span>}
          {durationMs != null && <span className={CHIP}>{formatSpan(durationMs)}</span>}
          {numTurns != null && (
            <span
              className={cn(CHIP, turnsExhausted && tintText('yellow'))}
              title={
                'Conversation turns consumed vs the configured budget. A turn is one '
                + 'user↔assistant round-trip — a single turn can carry many parallel tool '
                + 'calls, so the number of tool actions above is usually much higher.'
              }
            >
              {numTurns} turn{numTurns === 1 ? '' : 's'}
              {endMaxTurns != null && ` / ${endMaxTurns}`}
            </span>
          )}
          {inputTokens != null && outputTokens != null && <span className={CHIP}>{inputTokens.toLocaleString()}→{outputTokens.toLocaleString()} tokens</span>}
          {costUsd != null && <span className={CHIP}>${costUsd.toFixed(4)}</span>}
        </div>
      );
    }
    case 'message_stop': {
      const result = data?.['result'] as string ?? '';
      if (!result) return null;
      return (
        <div className="py-2 px-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-secondary)] text-[var(--theme-text-primary)]">
          <JsonAwareText
            text={result}
            capHeight={false}
            label={<Label>Result</Label>}
            renderRaw={(text) => <div className="whitespace-pre-wrap break-words">{text}</div>}
          />
        </div>
      );
    }
    case 'error': {
      const error = data?.['error'] as string ?? 'Unknown error';
      // Errors can carry multi-line CLI stderr — render it preformatted,
      // monospace and scrollable so the real reason is readable, not clipped.
      return (
        <div className={cn('py-2 px-3 rounded border', tint('red'))}>
          <div className="font-semibold mb-1">Error</div>
          <pre className="text-xs font-mono whitespace-pre-wrap break-words max-h-64 overflow-auto m-0">{error}</pre>
        </div>
      );
    }
    case 'max_turns_reached': {
      const used = data?.['numTurns'] as number | undefined;
      const budget = data?.['maxTurns'] as number | undefined;
      return (
        <div className={cn('py-2 px-3 rounded border text-xs', tint('yellow'))}>
          <span className="font-semibold">⚠ Turn budget exhausted</span>
          {' — '}
          the agent was stopped after {used ?? budget ?? '?'} turn{used === 1 ? '' : 's'}
          {budget != null && ` (max ${budget})`}, so its answer may be incomplete.
          {' '}Raise “Max Agent Turns” in Settings › General to let it run longer.
        </div>
      );
    }
    case 'content_block_delta':
      // Only SDK message shapes the stream model does not know reach this point.
      return (
        <div className="font-mono text-xs text-[var(--theme-text-faint)] break-all whitespace-pre-wrap overflow-hidden">
          [{event.eventType}] {JSON.stringify(data).slice(0, 300)}
        </div>
      );
    default:
      return (
        <div className="font-mono text-xs text-[var(--theme-text-faint)]">
          [{event.eventType}]
        </div>
      );
  }
}
