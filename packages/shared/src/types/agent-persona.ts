import type { DeliverableType, DeliverableStatus, AgentQuestion } from './ticket.js';

export type ExecutionMode = 'claude_code' | 'message';

export interface AgentPersona {
  readonly id: string;
  readonly name: string;
  readonly displayName: string;
  readonly model: string;
  readonly executionMode: ExecutionMode;
  readonly soulMd: string;
  readonly identityMd: string;
  readonly memoryMd: string;
  readonly humanMentionName: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateAgentPersonaRequest {
  readonly name: string;
  readonly displayName: string;
  readonly model?: string;
  readonly executionMode?: ExecutionMode;
  readonly soulMd?: string;
  readonly identityMd?: string;
  readonly memoryMd?: string;
  readonly humanMentionName?: string | null;
}

export interface UpdateAgentPersonaRequest {
  readonly name?: string;
  readonly displayName?: string;
  readonly model?: string;
  readonly executionMode?: ExecutionMode;
  readonly soulMd?: string;
  readonly identityMd?: string;
  readonly memoryMd?: string;
  readonly humanMentionName?: string | null;
}

export interface AgentStructuredOutput {
  deliverable: {
    title: string;
    markdown: string;
    type: DeliverableType;
    status: DeliverableStatus;
    /** Id of an existing deliverable of the ticket this output is a new version of (#992). */
    revises?: string | null;
    /** What changed, in a few words — the name of that new version. */
    versionName?: string | null;
  } | null;
  comment: string | null;
  mentionStatus?: 'resolved' | 'waiting_for_info';
  questions?: AgentQuestion[] | null;
}

export type AgentExecutionStatus = 'no_work' | 'started' | 'already_running';

export interface AgentExecutionResult {
  readonly status: AgentExecutionStatus;
  readonly mentionIds: string[];
  readonly errors?: string[];
}

export type PersonaWsMessageType =
  | 'persona:created'
  | 'persona:updated'
  | 'persona:deleted'
  | 'persona:execution_started'
  | 'persona:execution_completed'
  | 'persona:execution_failed';

export interface PersonaWsMessage {
  readonly type: PersonaWsMessageType;
  readonly data: unknown;
}
