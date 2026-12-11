import type { FastifyInstance } from 'fastify';
import { DomainError } from '../../domain/errors.js';

const CODE_TO_STATUS: Record<string, number> = {
  SESSION_NOT_FOUND: 404,
  SESSION_ALREADY_EXISTS: 409,
  SESSION_NAME_CONFLICT: 409,
  TMUX_NOT_AVAILABLE: 503,
  WORKTREE_ERROR: 400,
  REPOSITORY_NOT_FOUND: 404,
  BOARD_NOT_FOUND: 404,
  TICKET_NOT_FOUND: 404,
  API_TOKEN_INVALID: 401,
  LAST_BOARD: 422,
  COMMENT_NOT_FOUND: 404,
  ANNOTATION_NOT_FOUND: 404,
  INVALID_ANNOTATION: 400,
  COMMENT_ALREADY_ANNOTATED: 409,
  TODO_NOT_FOUND: 404,
  INVALID_TODO: 400,
  MENTION_NOT_FOUND: 404,
  DELIVERABLE_NOT_FOUND: 404,
  SYSTEM_DELIVERABLE: 422,
  CONTENT_EMPTY: 422,
  VERSION_NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  FORBIDDEN: 403,
  INVALID_DELIVERABLE_TYPE: 400,
  CONNECTOR_INVALID_TOKEN: 422,
  CONNECTOR_UPSTREAM_FAILED: 502,
  DELIVERABLE_TYPE_NOT_FOUND: 404,
  DELIVERABLE_TYPE_CONFLICT: 409,
  DELIVERABLE_TYPE_IN_USE: 409,
  RESERVED_SKILL_COMMAND_NAME: 400,
  CLAUDE_CODE_SKILL_NOT_FOUND: 404,
  CLAUDE_CODE_SKILL_NOT_ACTIVATABLE: 422,
  SYSTEM_PERSONA_PROTECTED: 409,
  SLACK_INVALID_URL: 422,
  SLACK_INTEGRATION_UNAVAILABLE: 422,
  SLACK_CONVERSATION_INACCESSIBLE: 422,
  SLACK_CONVERSATION_EMPTY: 422,
  // Generalised import errors (see ImportError). The first four are the caller's
  // to fix; an upstream failure is transient and deserves a 502.
  IMPORT_INVALID_INPUT: 422,
  IMPORT_SOURCE_UNAVAILABLE: 422,
  IMPORT_NOT_FOUND: 422,
  IMPORT_EMPTY: 422,
  IMPORT_UPSTREAM_FAILED: 502,
  SUBWORKFLOW_EXPANSION_FAILED: 422,
  WORKFLOW_REFUSED: 409,
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError) {
      const status = CODE_TO_STATUS[error.code] ?? 500;
      // An error may carry structured details for the caller (e.g. the current version on a conflict).
      const details = (error as { details?: unknown }).details;
      return reply.code(status).send({
        error: error.code,
        message: error.message,
        ...(details && typeof details === 'object' ? details : {}),
      });
    }

    const message = error instanceof Error ? error.message : 'Unknown error';
    return reply.code(500).send({
      error: 'INTERNAL_ERROR',
      message,
    });
  });
}
