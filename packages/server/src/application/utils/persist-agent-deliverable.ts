import type { DeliverableStatus, DeliverableType } from '@fleex/shared';
import type { SubmitDeliverableUseCase } from '../use-cases/submit-deliverable.js';
import type { DeliverableVersionsUseCase } from '../use-cases/deliverable-versions.js';
import type { EventBus } from '../event-bus.js';
import type { LoggerPort } from '../ports/logger.port.js';

/** The `deliverable` of an agent's structured output. */
export interface AgentDeliverableOutput {
  title: string;
  markdown: string;
  type: DeliverableType;
  status?: DeliverableStatus;
  revises?: string | null;
  versionName?: string | null;
}

export interface PersistAgentDeliverableDeps {
  submitDeliverable: SubmitDeliverableUseCase;
  /** Null when versioning is not wired (tests): every output then creates a deliverable, as before #992. */
  versions: DeliverableVersionsUseCase | null;
  eventBus: Pick<EventBus, 'emit'> | null;
  logger: Pick<LoggerPort, 'info' | 'warn'>;
}

export interface PersistAgentDeliverableInput {
  output: AgentDeliverableOutput;
  ticketId: string | null;
  workflowRunId?: string | null;
  stepRunId?: string | null;
  agentName: string;
  mentionId?: string | null;
  /** For the run log lines. */
  executionId?: string | null;
}

export interface PersistedAgentDeliverable {
  deliverableId: string;
  title: string;
  /** 'revised': a new version of an existing deliverable; 'unchanged': `revises` pointed at identical content. */
  outcome: 'created' | 'revised' | 'unchanged';
}

/**
 * Persist the deliverable an agent ended its run with (#992). With a valid `revises`, it is a new version of that
 * deliverable — the ticket keeps one card per document, and no `deliverable.created` wakes anybody. An invalid
 * `revises` never fails the run nor overwrites anything elsewhere: the output becomes a new deliverable, and the
 * run log says why (S7).
 */
export async function persistAgentDeliverable(
  deps: PersistAgentDeliverableDeps,
  input: PersistAgentDeliverableInput,
): Promise<PersistedAgentDeliverable> {
  const { output } = input;
  const log = { executionId: input.executionId ?? null, agentName: input.agentName, ticketId: input.ticketId };

  if (output.revises && deps.versions) {
    const target = await deps.versions.checkRevisionTarget(output.revises, {
      ticketId: input.ticketId,
      workflowRunId: input.workflowRunId,
    });
    if (target.ok) {
      if (output.type && output.type !== target.deliverable.type) {
        // RG-11: a version never changes the type of the document.
        deps.logger.warn(`revises ${output.revises}: type "${output.type}" ignored, the deliverable stays "${target.deliverable.type}"`, log);
      }
      const result = await deps.versions.execute({
        deliverableId: target.deliverable.id,
        title: output.title,
        content: output.markdown,
        status: output.status,
        name: output.versionName ?? null,
        author: { kind: 'agent', name: input.agentName },
      });
      if (result.outcome === 'unchanged') deps.logger.info(`revises ${output.revises}: no change`, log);
      return {
        deliverableId: result.deliverable.id,
        title: result.deliverable.title,
        outcome: result.outcome === 'unchanged' ? 'unchanged' : 'revised',
      };
    }
    deps.logger.warn(`revises ${output.revises} ignored: ${target.reason}. Created a new deliverable instead.`, log);
  }

  const deliverable = await deps.submitDeliverable.execute({
    ticketId: input.ticketId,
    workflowRunId: input.workflowRunId ?? null,
    stepRunId: input.stepRunId ?? null,
    agentName: input.agentName,
    type: output.type,
    title: output.title,
    content: output.markdown,
    status: output.status,
    mentionId: input.mentionId ?? null,
  });
  deps.eventBus?.emit({
    type: 'deliverable.created',
    deliverableId: deliverable.id,
    ticketId: input.ticketId,
    ...(input.workflowRunId !== undefined ? { workflowRunId: input.workflowRunId } : {}),
    ...(input.stepRunId !== undefined ? { stepRunId: input.stepRunId } : {}),
    agentName: input.agentName,
    status: output.status ?? deliverable.status,
    title: deliverable.title,
    occurredAt: new Date(),
  });
  return { deliverableId: deliverable.id, title: deliverable.title, outcome: 'created' };
}
