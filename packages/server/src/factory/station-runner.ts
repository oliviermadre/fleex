import type { StepOutput, WorkflowStep } from '@fleex/shared';
import type { StepExecutor, StepExecutionInput } from '../application/services/step-executors/types.js';
import type { SubmitDeliverableUseCase } from '../application/use-cases/submit-deliverable.js';
import type { PostCommentUseCase } from '../application/use-cases/post-comment.js';
import type { AgentEventStorePort } from '../application/ports/agent-event-store.port.js';
import type { EventBus } from '../application/event-bus.js';
import type { LoggerPort } from '../application/ports/logger.port.js';
import type { DeliverableVersionsUseCase } from '../application/use-cases/deliverable-versions.js';
import { persistAgentDeliverable } from '../application/utils/persist-agent-deliverable.js';
import type { ConversationEntry, FactoryItemRow, FactoryRunRow, ItemBody, StationSpec } from './types.js';
import { itemBrief, itemHeading } from './item-brief.js';
import { applySplit, bornOfSplit, normaliseSplit, readPlan, splitInstructions, SPLIT_SCHEMA, type SplitOrigin, type SplitWrites } from './split.js';
import type { JevVerdict } from './jev.js';

const SILENT: LoggerPort = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

export interface StationRunResult {
  status: 'completed' | 'question' | 'failed';
  outcome: string;
  executionId: string | null;
  error: string | null;
  /** On an item: what the agent answered (it has no thread to post it in), and the deliverable it produced. */
  reply?: string | null;
  deliverableId?: string | null;
  /** A splitter's run that replaced the ticket: the tickets it created. The ticket it ran on is cancelled, and leaves the floor. */
  born?: string[];
  /** A Jev station: the `key:value` tags to set on the ticket or the item, and what Jev answered, kept with the run. */
  tags?: string[];
  verdict?: JevVerdict | null;
}
/** What an agent run with no ticket (a Scheduler's) gave back. */
export interface AgentRunResult {
  status: 'completed' | 'failed';
  /** The keys of its output schema, as the agent answered them. */
  fields: Record<string, unknown>;
  executionId: string | null; error: string | null; reply: string | null; deliverableId: string | null;
}
/** An item a station runs on, and what stations said about it before. */
export interface ItemRunTarget { item: FactoryItemRow; earlier: FactoryRunRow[]; /** The whole of its latest message, when one was kept. */ body?: ItemBody | null; /** Its whole conversation, when its source was asked again. */ conversation?: ConversationEntry[] }

export interface StationRunnerPort {
  /** On an item, `ticketId` is the item's id and `item` says what it is: the run has no ticket, the item is its brief. */
  run(station: StationSpec, ticketId: string, runId: string, targets: Record<string, string>, onExecutionStarted: (executionId: string) => void, item?: ItemRunTarget): Promise<StationRunResult>;
}

/**
 * Runs one station on one ticket by reusing the workflow step executors as they
 * are: the station is presented to them as a one-step workflow named "Factory",
 * so the agent gets the same prompt, tools, concurrency slot and cost tracking
 * as a workflow step. What the agent returns (comment, deliverable) is posted
 * on the ticket the way a workflow step does it.
 *
 * On an item there is no ticket: the run is one with a subject, as a routine's
 * is (`ticketId: null`), whose brief is the item in words (`itemBrief`). What
 * the agent wrote is returned as `reply` for the engine to keep with the visit,
 * and its deliverable is saved with no ticket.
 */
export class StationRunner implements StationRunnerPort {
  constructor(private readonly deps: {
    executors: Partial<Record<'agent' | 'skill' | 'panel', StepExecutor>>;
    /** Runs a script station: shell commands, no agent; on an item, in a folder of its own, the item in the environment. */
    script?: (station: StationSpec, ticketId: string, item?: FactoryItemRow) => Promise<StationRunResult>;
    /** What a splitter reads of its ticket, and what it writes to carry its agent's plan out (`split.ts`). Without it splitters cannot run. */
    split?: { origin(ticketId: string): Promise<SplitOrigin | null>; writes: SplitWrites };
    /** Runs a Jev station: one call to Jev, no agent. */
    jev?: (station: StationSpec, ticketId: string, item?: ItemRunTarget) => Promise<StationRunResult>;
    submitDeliverable: SubmitDeliverableUseCase;
    postComment: PostCommentUseCase;
    agentEventStore: AgentEventStorePort;
    eventBus: EventBus;
    /** An agent's `revises` output becomes a new version of that deliverable (#992). */
    deliverableVersions?: DeliverableVersionsUseCase | null;
    logger?: Pick<LoggerPort, 'info' | 'warn'>;
  }) {}

  async run(station: StationSpec, ticketId: string, runId: string, targets: Record<string, string>, onExecutionStarted: (executionId: string) => void, item?: ItemRunTarget): Promise<StationRunResult> {
    if (station.exec === 'script') {
      if (!this.deps.script) return { status: 'failed', outcome: '', executionId: null, error: 'Script stations cannot run here' };
      try { return await this.deps.script(station, ticketId, item?.item); }
      catch (err) { return { status: 'failed', outcome: '', executionId: null, error: err instanceof Error ? err.message : String(err) }; }
    }
    if (station.exec === 'jev') {
      if (!this.deps.jev) return { status: 'failed', outcome: '', executionId: null, error: 'Jev stations cannot run here' };
      try { return await this.deps.jev(station, ticketId, item); }
      catch (err) { return { status: 'failed', outcome: '', executionId: null, error: err instanceof Error ? err.message : String(err) }; }
    }
    if (station.exec === 'split') return this.runSplit(station, ticketId, runId, onExecutionStarted, !!item);
    const executor = this.deps.executors[station.exec as 'agent' | 'skill' | 'panel'];
    if (!executor) return { status: 'failed', outcome: '', executionId: null, error: `No executor for "${station.exec}"` };
    const name = station.name || 'Station';
    const outcomes = station.outcomes.length ? station.outcomes : ['ok'];
    const branching = outcomes.length > 1;
    const step: WorkflowStep = {
      id: station.id, name, executorType: station.exec as 'agent' | 'skill' | 'panel', executorRef: station.ref ?? '',
      mode: station.mode, prompt: station.prompt,
      outputSchema: branching
        ? { type: 'object', properties: { outcome: { type: 'string', enum: outcomes, description: `Which way the ${item ? 'item' : 'ticket'} leaves this station.` } }, required: ['outcome'] }
        : undefined,
      position: { x: 0, y: 0 },
    };
    const input: StepExecutionInput = {
      ticketId: item ? null : ticketId, routineId: null,
      subject: item ? { repos: [], brief: itemBrief(item.item, item.earlier, item.body ?? null, item.conversation ?? []), heading: itemHeading(item.item) } : null,
      workflowRunId: runId, stepRunId: runId, step,
      modelOverride: station.exec === 'agent' || station.exec === 'skill' ? station.model || null : null,
      workflowContext: {
        workflowName: 'Factory', stepName: name,
        outgoingEdges: branching
          ? outcomes.map((o) => ({ id: `${station.id}:${o}`, label: o, condition: { field: 'outcome', operator: 'eq' as const, value: o }, targetName: targets[o] ?? 'the next machine' }))
          : [],
        previousOutputs: {},
        /* the run id is the Factory's, no workflow run's: a long artifact goes to the ticket, an item has none */
        attachTo: item ? null : { ticketId, agentName: `Factory → ${name}` },
      },
      onExecutionStarted,
    };

    let executionId: string | null = null;
    try {
      const result = await executor.execute(input);
      executionId = result.executionId ?? null;
      const output = result.output;
      if (output.result === 'ko') return { status: 'failed', outcome: '', executionId, error: 'The agent returned no usable output' };
      const kept = item ? await this.keepForItem(name, output, executionId) : (await this.persistArtifacts(name, ticketId, output, executionId), {});
      if (output.result === 'needs_review') return { status: 'question', outcome: '', executionId, error: null, ...kept };
      const declared = typeof output.schemaFields['outcome'] === 'string' ? (output.schemaFields['outcome'] as string) : '';
      return { status: 'completed', outcome: outcomes.includes(declared) ? declared : outcomes[0]!, executionId, error: null, ...kept };
    } catch (err) {
      return { status: 'failed', outcome: '', executionId, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * A splitter's run (`split.ts`): its persona reads the ticket and answers with a plan, in plan mode (it writes
   * nothing); the plan is checked whole, then carried out here. A ticket born of a split goes straight through unless
   * the station says otherwise, so a splitter never feeds on what it made.
   */
  private async runSplit(station: StationSpec, ticketId: string, runId: string, onExecutionStarted: (executionId: string) => void, isItem: boolean): Promise<StationRunResult> {
    const done = (outcome: string, executionId: string | null = null, born?: string[]): StationRunResult => ({ status: 'completed', outcome, executionId, error: null, ...(born?.length ? { born } : {}) });
    const failed = (error: string, executionId: string | null = null): StationRunResult => ({ status: 'failed', outcome: '', executionId, error });
    /* an item is no ticket: there is nothing to make tickets of */
    if (isItem) return done('pass');
    const executor = this.deps.executors.agent, split = this.deps.split;
    if (!executor || !split) return failed('Splitters cannot run here');
    const settings = normaliseSplit(station.split), name = station.name || 'Splitter';
    let executionId: string | null = null;
    try {
      const origin = await split.origin(ticketId);
      if (!origin) return failed('Ticket not found, or archived');
      if (bornOfSplit(origin.tags) && !settings.resplit) return done('pass');
      const step: WorkflowStep = {
        id: station.id, name, executorType: 'agent', executorRef: station.ref ?? '', mode: 'plan',
        prompt: [station.prompt?.trim(), splitInstructions(settings, origin)].filter(Boolean).join('\n\n'),
        outputSchema: SPLIT_SCHEMA, position: { x: 0, y: 0 },
      };
      const result = await executor.execute({
        ticketId, routineId: null, subject: null, workflowRunId: runId, stepRunId: runId, step, modelOverride: station.model || null,
        workflowContext: { workflowName: 'Factory', stepName: name, outgoingEdges: [], previousOutputs: {}, attachTo: { ticketId, agentName: `Factory → ${name}` } },
        onExecutionStarted,
      });
      executionId = result.executionId ?? null;
      const output = result.output;
      if (output.result === 'ko') return failed('The agent returned no usable output', executionId);
      await this.persistArtifacts(name, ticketId, output, executionId);
      if (output.result === 'needs_review') return { status: 'question', outcome: '', executionId, error: null };
      const plan = readPlan(output.schemaFields, settings, origin);
      if (plan.kind === 'invalid') return failed(`The agent's plan could not be used: ${plan.reason}`, executionId);
      const res = await applySplit(split.writes, station, origin, plan);
      return done(res.outcome, executionId, res.born);
    } catch (err) {
      return failed(err instanceof Error ? err.message : String(err), executionId);
    }
  }

  /**
   * An agent run with no ticket and no item: a Scheduler's (`scheduler.ts`). The persona runs on `brief` with the
   * answer shaped by `outputSchema`; what it answered comes back as `fields` (the schema's own keys), its comment as
   * `reply`, its deliverable saved with no ticket.
   */
  async runAgent(run: { runId: string; name: string; persona: string; model: string | null; prompt: string; heading: string; brief: string; repos: string[]; boardId?: string; outputSchema: NonNullable<WorkflowStep['outputSchema']> },
    onExecutionStarted: (executionId: string) => void): Promise<AgentRunResult> {
    const executor = this.deps.executors.agent;
    if (!executor) return { status: 'failed', fields: {}, executionId: null, error: 'No agent executor', reply: null, deliverableId: null };
    const step: WorkflowStep = {
      id: run.runId, name: run.name, executorType: 'agent', executorRef: run.persona, mode: 'edit', prompt: run.prompt,
      outputSchema: run.outputSchema, position: { x: 0, y: 0 },
    };
    const input: StepExecutionInput = {
      ticketId: null, routineId: null,
      subject: { repos: run.repos, brief: run.brief, heading: run.heading, ...(run.boardId ? { boardId: run.boardId } : {}) },
      workflowRunId: run.runId, stepRunId: run.runId, step, modelOverride: run.model,
      workflowContext: { workflowName: 'Factory', stepName: run.name, outgoingEdges: [], previousOutputs: {}, attachTo: null },
      onExecutionStarted,
    };
    let executionId: string | null = null;
    try {
      const result = await executor.execute(input);
      executionId = result.executionId ?? null;
      const output = result.output;
      if (output.result === 'ko') return { status: 'failed', fields: {}, executionId, error: 'The agent returned no usable output', reply: null, deliverableId: null };
      const kept = await this.keepForItem(run.name, output, executionId);
      return { status: 'completed', fields: output.schemaFields, executionId, error: null, ...kept };
    } catch (err) {
      return { status: 'failed', fields: {}, executionId, error: err instanceof Error ? err.message : String(err), reply: null, deliverableId: null };
    }
  }

  /** On an item: the deliverable is saved with no ticket, and what the agent wrote is handed back to be kept with the visit. */
  private async keepForItem(stationName: string, output: StepOutput, executionId: string | null): Promise<{ reply: string | null; deliverableId: string | null }> {
    let deliverableId: string | null = null;
    if (output.deliverable) {
      const author = `Factory → ${stationName}`;
      const deliverable = await this.deps.submitDeliverable.execute({
        ticketId: null, agentName: author, type: output.deliverable.type, title: output.deliverable.title,
        content: output.deliverable.markdown, status: output.deliverable.status,
      });
      deliverableId = deliverable.id;
      this.deps.eventBus.emit({
        type: 'deliverable.created', deliverableId, ticketId: null, workflowRunId: null, stepRunId: null, agentName: author,
        status: (output.deliverable.status ?? 'final') as 'draft' | 'final', title: deliverable.title, occurredAt: new Date(),
      });
    }
    if (executionId && deliverableId) await this.deps.agentEventStore.setExecutionOutputs(executionId, { deliverableId });
    return { reply: output.comment?.trim() || null, deliverableId };
  }

  /** Mirrors `RunWorkflowStepUseCase.persistStepArtifacts`, minus the step-run anchor the Factory does not have. */
  private async persistArtifacts(stationName: string, ticketId: string, output: StepOutput, executionId: string | null): Promise<void> {
    const author = `Factory → ${stationName}`;
    const now = new Date();
    let deliverableId: string | undefined;
    let commentId: string | undefined;
    if (output.deliverable) {
      // A new deliverable, or — with `revises` — a new version of one of the ticket's (#992).
      const persisted = await persistAgentDeliverable(
        { submitDeliverable: this.deps.submitDeliverable, versions: this.deps.deliverableVersions ?? null, eventBus: this.deps.eventBus, logger: this.deps.logger ?? SILENT },
        { output: output.deliverable, ticketId, workflowRunId: null, stepRunId: null, agentName: author, executionId },
      );
      deliverableId = persisted.deliverableId;
    }
    if (output.comment && output.comment.trim().length > 0) {
      /* with the closed choices the agent declared: the floor's log offers them as answers */
      const { comment } = await this.deps.postComment.execute({ ticketId, authorType: 'agent', authorName: author, body: output.comment, questions: output.questions ?? null });
      commentId = comment.id;
      // No created mentions, as for a workflow step: the floor routes the ticket, a comment must not start agents.
      this.deps.eventBus.emit({ type: 'comment.posted', commentId: comment.id, ticketId, authorType: 'agent', authorName: author, createdMentions: [], occurredAt: now });
    }
    if (executionId && (commentId || deliverableId)) await this.deps.agentEventStore.setExecutionOutputs(executionId, { commentId, deliverableId });
  }
}
