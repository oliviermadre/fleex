import type { FastifyInstance } from 'fastify';
import type { DeliverableStatus } from '@fleex/shared';
import { isDeliverableStatus } from '@fleex/shared';
import type { Container } from '../container.js';
import type { VersionAuthor } from '../../application/use-cases/deliverable-versions.js';
import { resolveTodoActor } from './todo-actor.js';
import { DomainError } from '../../domain/errors.js';

type HeaderBag = Record<string, string | string[] | undefined>;

/**
 * Who writes a version on the web port (#992). `source: 'cli'` is the CLI: an agent driving it declares itself
 * with the `x-fleex-actor-*` headers and signs as an agent; the human's own CLI signs `cli` (or `--agent-name`).
 * Anything else is the operator in the browser, named as on their comments.
 */
export function resolveVersionAuthor(
  headers: HeaderBag,
  body: { source?: string; authorName?: string },
  human: string,
): VersionAuthor {
  const cliHeader = headers['x-fleex-source'] === 'cli' || headers['x-fleex-source'] === 'mcp';
  if (body.source === 'cli' || (body.source === undefined && cliHeader)) {
    const actor = resolveTodoActor(headers, human);
    if (actor.type === 'agent') return { kind: 'agent', name: actor.name };
    return { kind: 'cli', name: body.authorName?.trim() || 'cli' };
  }
  return { kind: 'human', name: human };
}

export function deliverableVersionsRoutes(container: Container) {
  const human = () => {
    const { humanDisplayName, humanMentionName } = container.config.get();
    return humanDisplayName || humanMentionName || 'user';
  };

  return async function (app: FastifyInstance) {
    app.get<{ Params: { id: string } }>('/api/deliverables/:id/versions', async (request) =>
      container.deliverableVersions.list(request.params.id));

    app.get<{ Params: { id: string; n: string } }>('/api/deliverables/:id/versions/:n', async (request, reply) => {
      const n = Number(request.params.n);
      if (!Number.isInteger(n) || n < 1) return reply.code(400).send({ error: 'INVALID_VERSION', message: 'Version must be a positive integer' });
      return container.deliverableVersions.get(request.params.id, n);
    });

    app.post<{
      Params: { id: string };
      Body: {
        content?: string;
        title?: string;
        status?: DeliverableStatus;
        name?: string | null;
        baseVersion?: number;
        restoredFrom?: number | null;
        source?: 'web' | 'cli';
        authorName?: string;
      };
    }>('/api/deliverables/:id/versions', async (request, reply) => {
      const body = request.body ?? {};
      if (body.status !== undefined && !isDeliverableStatus(body.status)) {
        return reply.code(400).send({ error: 'INVALID_STATUS', message: 'status must be draft or final' });
      }
      const result = await container.deliverableVersions.execute({
        deliverableId: request.params.id,
        title: body.title,
        content: body.content,
        status: body.status,
        name: body.name,
        baseVersion: typeof body.baseVersion === 'number' ? body.baseVersion : undefined,
        restoredFrom: typeof body.restoredFrom === 'number' ? body.restoredFrom : null,
        author: resolveVersionAuthor(request.headers, body, human()),
      });
      if (result.outcome === 'created') {
        return reply.code(201).send({ deliverable: result.deliverable.toDTO(), version: result.version });
      }
      return { unchanged: result.outcome === 'unchanged', deliverable: result.deliverable.toDTO() };
    });

    app.post<{
      Params: { id: string };
      Body: { baseVersion: number; title: string; content: string };
    }>('/api/deliverables/:id/version-name-suggestion', async (request, reply) => {
      const { baseVersion, title, content } = request.body ?? ({} as never);
      if (typeof baseVersion !== 'number' || typeof title !== 'string' || typeof content !== 'string') {
        return reply.code(400).send({ error: 'INVALID_BODY', message: 'baseVersion, title and content are required' });
      }
      const unavailable = () => reply.code(503).send({ error: 'SUGGESTION_UNAVAILABLE', message: 'Suggestion unavailable' });
      if (!(await container.isActionsAiAvailable())) return unavailable();
      try {
        const name = await container.suggestVersionName.execute({ deliverableId: request.params.id, baseVersion, title, content });
        return { name };
      } catch (err) {
        // A missing deliverable/version is the caller's error; anything else (SDK, timeout) is "no suggestion".
        if (err instanceof DomainError) throw err;
        container.logger.warn('Version name suggestion failed', { error: err instanceof Error ? err.message : String(err) });
        return unavailable();
      }
    });
  };
}
