import { randomUUID } from 'node:crypto';
import { StepRunEntity } from '../../domain/entities/step-run.entity.js';
import { EdgeEvaluator } from '../services/edge-evaluator.js';
import { pauseForRouting } from '../services/ambiguous-routing.js';
import { buildRunHistory } from '../utils/run-history.js';
import { postWorkflowComment } from '../services/workflow-comment.js';
import { WorkflowRunNotFoundError, ExecutionCancelledError } from '../../domain/errors.js';
import type { WorkflowRunStorePort } from '../ports/workflow-run-store.port.js';
import type { StepRunStorePort } from '../ports/step-run-store.port.js';
import type { OrchestratorPort } from '../ports/orchestrator.port.js';
import type { StepExecutor, StepExecutionInput } from '../services/step-executors/types.js';
import type { EventBus } from '../event-bus.js';
import type { DeliverableVersionsUseCase } from './deliverable-versions.js';
import { persistAgentDeliverable } from '../utils/persist-agent-deliverable.js';
import type { SubmitDeliverableUseCase } from './submit-deliverable.js';
import type { PostCommentUseCase } from './post-comment.js';
import type { AgentEventStorePort } from '../ports/agent-event-store.port.js';
import type { LoggerPort } from '../ports/logger.port.js';
import type { WorkflowRunEntity } from '../../domain/entities/workflow-run.entity.js';
import type { WorkflowExecutorType, StepOutput, WorkflowStep } from '@fleex/shared';
import { MAX_STEP_VISITS_PER_RUN } from '@fleex/shared';

/** Marks the parked step_run the loop guard leaves behind (see `parkForLoop`). */
export const LOOP_GUARD_FIELD = 'loopGuard';

const SILENT: LoggerPort = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

export interface RunWorkflowStepDeps {
  runStore: WorkflowRunStorePort;
  stepRunStore: StepRunStorePort;
  orchestrator: OrchestratorPort;
  eventBus: EventBus;
  executors: Record<WorkflowExecutorType, StepExecutor>;
  submitDeliverable: SubmitDeliverableUseCase;
  /** An agent's `revises` output becomes a new version of that deliverable (#992). Optional for tests. */
  deliverableVersions?: DeliverableVersionsUseCase | null;
  postComment: PostCommentUseCase;
  /**
   * Links the step's execution to the artifacts it produced (comment/deliverable).
   * The step's `execute-agent` run completes before the orchestrator persists the
   * artifacts, so we stamp the refs here rather than at completion time.
   */
  agentEventStore: AgentEventStorePort;
  /** Optional: only used to report best-effort side effects (e.g. a comment that failed to post). */
  logger?: LoggerPort;
}

export class RunWorkflowStepUseCase {
  constructor(private readonly deps: RunWorkflowStepDeps) {}

  async execute(params: { workflowRunId: string; stepId: string }): Promise<void> {
    const run = await this.deps.runStore.getById(params.workflowRunId);
    if (!run) throw new WorkflowRunNotFoundError(params.workflowRunId);

    const step = run.findStep(params.stepId);
    if (!step) throw new Error(`step "${params.stepId}" not found in run snapshot`);

    // 1. Compute attempt number
    const latest = await this.deps.stepRunStore.getLatestForStep(run.id, step.id);
    const attempt = (latest?.attempt ?? 0) + 1;

    // 2. Create the step_run entity (in-memory, no IO yet)
    const stepRun = StepRunEntity.create({ id: randomUUID(), workflowRunId: run.id, stepId: step.id, attempt });

    try {
      // 2b. Persist + emit step_started inside try so DB failures route to run.fail()
      stepRun.start();
      await this.deps.stepRunStore.save(stepRun);
      this.deps.eventBus.emit({
        type: 'workflow.step_started', workflowRunId: run.id, stepRunId: stepRun.id, stepId: step.id,
        ticketId: run.ticketId, routineId: run.routineId, occurredAt: new Date(),
      });

      // 3. Build workflow context (previousOutputs from prior step_runs)
      // Filter excludes ALL attempts of the current step (not just this attempt) so retries
      // don't surface stale output of previous completed attempts of the same stepId.
      const allStepRuns = await this.deps.stepRunStore.getByWorkflowRun(run.id);
      const previousOutputs: Record<string, Record<string, unknown>> = {};
      for (const sr of allStepRuns) {
        if (sr.stepId === step.id) continue;
        if (sr.status === 'completed' && sr.output) {
          previousOutputs[sr.stepId] = (sr.output.schemaFields as Record<string, unknown>) ?? {};
        }
      }

      // The prompt-facing counterpart of `previousOutputs`. It keeps the earlier
      // attempts of THIS step (that is where a human's answer to a
      // `waiting_for_info` question is recorded) and carries comments,
      // deliverables and gate decisions — none of which cross a step boundary
      // otherwise. A ticket run recovers them from the ticket timeline; a
      // routine run has no timeline, so this is its only memory.
      const stepNames = Object.fromEntries(
        run.templateSnapshot.steps.map((s: WorkflowStep) => [s.id, s.name]),
      );
      const runHistory = buildRunHistory({
        stepNames,
        stepRuns: allStepRuns.map((sr) => ({
          stepId: sr.stepId, attempt: sr.attempt, status: sr.status,
          output: sr.output, createdAt: sr.createdAt,
        })),
        currentStepId: step.id,
        currentAttempt: attempt,
      });

      const outgoingEdges = run.outgoingEdges(step.id).map((e) => {
        const target = run.findStep(e.target);
        return {
          id: e.id, label: e.label, condition: e.condition, conditionGroup: e.conditionGroup,
          targetName: target?.name ?? e.target,
        };
      });

      const input: StepExecutionInput = {
        ticketId: run.ticketId, routineId: run.routineId, subject: run.subjectSnapshot,
        workflowRunId: run.id, stepRunId: stepRun.id, step,
        workflowContext: {
          workflowName: run.templateSnapshot.name, stepName: step.name,
          outgoingEdges, previousOutputs, runHistory,
          stepNames,
          predecessorStepIds: run.templateSnapshot.edges
            .filter((e) => e.target === step.id)
            .map((e) => e.source),
        },
        // Persist the live executionId the moment the agent starts, so the run /
        // step can be cancelled while still in flight (Terminate, cancel run,
        // force restart) instead of only after it completes.
        onExecutionStarted: async (executionId) => {
          stepRun.executionId = executionId;
          await this.deps.stepRunStore.save(stepRun);
        },
      };

      // 4. Dispatch to executor
      const executor = this.deps.executors[step.executorType];
      if (!executor) throw new Error(`No executor registered for type "${step.executorType}"`);
      const result = await executor.execute(input);
      const executionId = result.executionId;

      // 5. Handle result
      if (result.output.result === 'needs_review') {
        // Assigned before persisting artifacts: if a store rejects the content,
        // `fail()` merges the error into a real output instead of replacing it
        // with `{ error }`, so the agent's work stays readable in the run graph
        // rather than being lost on every attempt.
        stepRun.output = result.output;
        await this.persistStepArtifacts(run, step, stepRun.id, result.output, executionId);
        stepRun.markNeedsReview({ output: result.output, executionId });
        run.block();
        await this.deps.stepRunStore.save(stepRun);
        await this.deps.runStore.save(run);
        this.deps.eventBus.emit({
          type: 'workflow.needs_review', workflowRunId: run.id, stepRunId: stepRun.id, stepId: step.id,
          ticketId: run.ticketId, routineId: run.routineId, occurredAt: new Date(),
        });
        return;
      }

      // 6. Resolve edges
      const edges = run.outgoingEdges(step.id);
      const resolution = EdgeEvaluator.resolve({ current: result.output, steps: previousOutputs }, edges);

      // Artifacts are persisted before any branching: whatever the routing turns
      // out to be, the step *did* produce that deliverable/comment and the human
      // arbitrating an ambiguity needs to read it.
      // The output is stamped first, for the same reason as above: a rejected
      // artifact must not cost us the agent's work.
      stepRun.output = result.output;
      await this.persistStepArtifacts(run, step, stepRun.id, result.output, executionId);

      // 6b. Several edges matched — the engine can't arbitrate a config problem.
      // Park the run and let a human pick, instead of silently taking the oldest.
      if (resolution.kind === 'ambiguous') {
        await pauseForRouting(this.deps, {
          run, step, stepRun, output: result.output, candidates: resolution.edges, executionId,
        });
        return;
      }

      const nextEdge = resolution.kind === 'single' ? resolution.edge : null;
      stepRun.complete({ output: result.output, nextEdgeId: nextEdge?.id ?? null, executionId });
      await this.deps.stepRunStore.save(stepRun);
      this.deps.eventBus.emit({
        type: 'workflow.step_completed', workflowRunId: run.id, stepRunId: stepRun.id, stepId: step.id,
        ticketId: run.ticketId, routineId: run.routineId, nextEdgeId: nextEdge?.id ?? null, occurredAt: new Date(),
      });

      // 7. Advance or complete
      if (nextEdge) {
        if (await this.visitLimitReached(run.id, nextEdge.target)) {
          await this.parkForLoop(run, nextEdge.target);
          return;
        }
        run.advanceTo(nextEdge.target);
        await this.deps.runStore.save(run);
        this.deps.orchestrator.runStep(run.id, nextEdge.target);
      } else {
        run.complete();
        await this.deps.runStore.save(run);
        this.deps.eventBus.emit({
          type: 'workflow.run_completed', workflowRunId: run.id, ticketId: run.ticketId,
          routineId: run.routineId, occurredAt: new Date(),
        });
      }
    } catch (err) {
      // An explicit user interruption (Terminate / cancel run / force restart)
      // is not a failure: the execution was already marked `interrupted` and the
      // run/step were (or will be) marked `cancelled` by the cancelling
      // use-case. Don't fail the run or emit `workflow.run_failed`, and don't
      // advance the edge — just make sure the step_run isn't left `running`.
      if (err instanceof ExecutionCancelledError) {
        if (stepRun.status === 'running') {
          stepRun.cancel();
          await this.deps.stepRunStore.save(stepRun);
        }
        // Park the run: a terminated step must surface as "needs you" (awaiting a
        // manual Restart) rather than a phantom "running" that never advances.
        // This branch is shared by three flows — bare step terminate, whole-run
        // cancel, and force-restart — and `cancelExecution` only *signals* the
        // abort, so this catch runs asynchronously, after the other two have
        // already moved the run. Re-read the authoritative state and only park a
        // run that is still `running` on THIS step with no newer attempt:
        //  - whole-run cancel already set it `cancelled` (terminal) → skip;
        //  - force-restart re-dispatched a fresh attempt of this step and set the
        //    run back to `running` itself → a newer attempt exists → skip.
        const fresh = await this.deps.runStore.getById(run.id);
        if (fresh && fresh.status === 'running' && fresh.currentStepId === step.id) {
          const stepRuns = await this.deps.stepRunStore.getByWorkflowRun(run.id);
          const restarted = stepRuns.some((sr) => sr.stepId === step.id && sr.attempt > stepRun.attempt);
          if (!restarted) {
            fresh.block(); // → needs_review: still active, but "waiting on a human" so it leaves the RUNNING bucket
            await this.deps.runStore.save(fresh);
          }
        }
        // Emit a workflow event so the Workflow view + queue refresh live. Without
        // this, a Terminate on a step leaves the UI showing "running" until a
        // manual page refresh (the DB is `cancelled`, but nothing was pushed).
        this.deps.eventBus.emit({
          type: 'workflow.step_cancelled', workflowRunId: run.id, stepRunId: stepRun.id, stepId: step.id,
          ticketId: run.ticketId, routineId: run.routineId, occurredAt: new Date(),
        });
        return;
      }
      stepRun.fail({ message: err instanceof Error ? err.message : String(err) });
      run.fail();
      await this.deps.stepRunStore.save(stepRun);
      await this.deps.runStore.save(run);
      this.deps.eventBus.emit({
        type: 'workflow.run_failed', workflowRunId: run.id, stepRunId: stepRun.id, stepId: step.id,
        ticketId: run.ticketId, routineId: run.routineId,
        error: err instanceof Error ? err.message : String(err), occurredAt: new Date(),
      });
    }
  }

  /**
   * G6 — the runtime loop guard. An edge back to an earlier step (`QA ko →
   * Build`) is a legitimate loop, but one that never converges burns tokens
   * forever, and sub-workflows make each lap more expensive.
   *
   * A visit is a *completed* attempt: a step that asked a question and was
   * retried three times before finishing was entered once. Counting restarts
   * after the latest park *anywhere in the run*: every step of the loop has
   * been visited as often as the one that tripped the guard, so a per-step
   * reset would park again one hop later. A human who chose to let it continue
   * gets a fresh allowance for the whole loop. Only edge traversals go through
   * here — a human retry, gate or route decision is never refused.
   */
  private async visitLimitReached(workflowRunId: string, stepId: string): Promise<boolean> {
    const runs = await this.deps.stepRunStore.getByWorkflowRun(workflowRunId);
    const lastPark = Math.max(0, ...runs
      .filter((sr) => sr.output?.schemaFields?.[LOOP_GUARD_FIELD] === true)
      .map((sr) => sr.createdAt.getTime()));
    const visits = runs.filter((sr) => sr.stepId === stepId && sr.status === 'completed'
      && sr.createdAt.getTime() >= lastPark).length;
    return visits >= MAX_STEP_VISITS_PER_RUN;
  }

  /**
   * Parks the run on `stepId` instead of entering it again: a `needs_review`
   * step_run that never executed (no agent, no tokens) carries the explanation,
   * and the existing Restart action on it is how a human lets the run go on.
   */
  private async parkForLoop(run: WorkflowRunEntity, stepId: string): Promise<void> {
    const step = run.findStep(stepId);
    const name = step?.name ?? stepId;
    const message = `⛔ Loop detected: step **${name}** was reached ${MAX_STEP_VISITS_PER_RUN} times in this run. `
      + 'Restart it to allow another round.';
    const latest = await this.deps.stepRunStore.getLatestForStep(run.id, stepId);
    const parked = StepRunEntity.create({
      id: randomUUID(), workflowRunId: run.id, stepId, attempt: (latest?.attempt ?? 0) + 1,
    });
    const output: StepOutput = { comment: message, schemaFields: { [LOOP_GUARD_FIELD]: true }, result: 'needs_review' };
    parked.markNeedsReview({ output });
    await this.deps.stepRunStore.save(parked);
    run.advanceTo(stepId);
    run.block();
    await this.deps.runStore.save(run);
    try {
      await postWorkflowComment(this.deps.postComment, this.deps.eventBus, {
        ticketId: run.ticketId,
        authorName: `workflow:${run.templateSnapshot.name}`,
        body: message,
      });
    } catch (err) {
      this.deps.logger?.warn('Loop guard comment failed', {
        workflowRunId: run.id, error: err instanceof Error ? err.message : String(err),
      });
    }
    this.deps.eventBus.emit({
      type: 'workflow.needs_review', workflowRunId: run.id, stepRunId: parked.id, stepId,
      ticketId: run.ticketId, routineId: run.routineId, occurredAt: new Date(),
    });
  }

  /**
   * Persist the agent-emitted `deliverable` and `comment` from a step output as
   * first-class ticket artifacts (ticket_deliverable / ticket_comment), so they
   * appear in the ticket's Deliverables and Comments tabs as soon as the step
   * emits them — including in the `needs_review` branch (the draft is visible
   * before the human responds). No dedup on retry: a new attempt = new
   * artifacts; that's the audit trail.
   */
  private async persistStepArtifacts(
    run: WorkflowRunEntity,
    step: WorkflowStep,
    stepRunId: string,
    output: StepOutput,
    executionId: string | undefined,
  ): Promise<void> {
    const author = `workflow:${run.templateSnapshot.name} → ${step.name}`;
    const now = new Date();
    let deliverableId: string | undefined;
    let commentId: string | undefined;
    if (output.deliverable) {
      // A new deliverable — or, with `revises`, a new version of one of the ticket's (#992). The helper emits
      // deliverable.created for a new one so the BroadcastRegistrar pushes it to the UI in real time.
      const persisted = await persistAgentDeliverable(
        {
          submitDeliverable: this.deps.submitDeliverable,
          versions: this.deps.deliverableVersions ?? null,
          eventBus: this.deps.eventBus,
          logger: this.deps.logger ?? SILENT,
        },
        {
          output: output.deliverable,
          ticketId: run.ticketId,
          // Routine runs have no ticket: the deliverable hangs off the run, which the routine detail screen reads
          // back. The step run is always set, so the run graph places the artifact on the node that produced it.
          workflowRunId: run.ticketId ? null : run.id,
          stepRunId,
          agentName: author,
          executionId: executionId ?? null,
        },
      );
      deliverableId = persisted.deliverableId;
    }
    // A step comment is a ticket-timeline artifact. A routine run has no
    // timeline — its step_runs ARE its timeline (cf. the Routines PRD, which
    // deliberately introduces no run-comments table), so the comment stays in
    // the step output and is rendered from there.
    if (run.ticketId && output.comment && output.comment.trim().length > 0) {
      const ticketId = run.ticketId;
      const { comment } = await this.deps.postComment.execute({
        ticketId,
        authorType: 'agent',
        authorName: author,
        body: output.comment,
      });
      commentId = comment.id;
      // Emit comment.posted for the real-time UI broadcast. createdMentions is left
      // empty on purpose: workflows orchestrate via edges, not mentions, so we don't
      // want a step comment to auto-trigger agents or the auto-review workflow.
      this.deps.eventBus.emit({
        type: 'comment.posted',
        commentId: comment.id,
        ticketId,
        authorType: 'agent',
        authorName: author,
        createdMentions: [],
        occurredAt: now,
      });
    }

    // Link the execution to the artifacts it produced, so the Comments tab can
    // derive a deliverable chip (and the Human Gate deliverable) from an explicit
    // FK instead of pattern-matching on `agentName`. Deterministic executors
    // (e.g. human_gate) have no execution to stamp.
    if (executionId && (commentId || deliverableId)) {
      await this.deps.agentEventStore.setExecutionOutputs(executionId, { commentId, deliverableId });
    }
  }
}
