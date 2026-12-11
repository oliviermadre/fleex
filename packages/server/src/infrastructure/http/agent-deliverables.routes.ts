import type { FastifyInstance } from 'fastify';
import type { DeliverableType, DeliverableStatus } from '@fleex/shared';
import { TicketNotFoundError, DeliverableNotFoundError, ForbiddenError } from '../../domain/errors.js';
import type { Container } from '../container.js';

export function agentDeliverablesRoutes(container: Container) {
  const emit = (...events: Parameters<typeof container.eventBus.emit>) => container.eventBus.emit(...events);

  return async function (app: FastifyInstance) {

    // List deliverables for a ticket
    app.get<{
      Params: { id: string };
      Querystring: { agent_name?: string; type?: string; status?: string };
    }>('/tickets/:id/deliverables', async (request) => {
      const ticket = await container.ticketStore.getTicketById(request.params.id);
      if (!ticket) throw new TicketNotFoundError(request.params.id);

      let deliverables = await container.deliverableStore.getByTicket(request.params.id);

      if (request.query.agent_name) {
        deliverables = deliverables.filter((d) => d.agentName === request.query.agent_name);
      }
      if (request.query.type) {
        deliverables = deliverables.filter((d) => d.type === request.query.type);
      }
      if (request.query.status) {
        deliverables = deliverables.filter((d) => d.status === request.query.status);
      }

      return deliverables.map((d) => d.toDTO());
    });

    // Get a single deliverable
    app.get<{
      Params: { id: string; delivId: string };
    }>('/tickets/:id/deliverables/:delivId', async (request) => {
      const deliverable = await container.deliverableStore.getById(request.params.delivId);
      if (!deliverable) throw new DeliverableNotFoundError(request.params.delivId);
      return deliverable.toDTO();
    });

    // Submit a deliverable
    app.post<{
      Params: { id: string };
      Body: { type: DeliverableType; title: string; content: string; status?: DeliverableStatus; mentionId?: string };
    }>('/tickets/:id/deliverables', async (request, reply) => {
      const ticket = await container.ticketStore.getTicketById(request.params.id);
      if (!ticket) throw new TicketNotFoundError(request.params.id);

      const agentName = request.agent?.name ?? 'unknown';
      const deliverable = await container.submitDeliverable.execute({
        ticketId: request.params.id,
        agentName,
        type: request.body.type,
        title: request.body.title,
        content: request.body.content,
        status: request.body.status,
        mentionId: request.body.mentionId,
      });

      emit({
        type: 'deliverable.created',
        deliverableId: deliverable.id,
        ticketId: request.params.id,
        agentName,
        status: deliverable.status,
        title: deliverable.title,
        occurredAt: new Date(),
      });

      return reply.code(201).send(deliverable.toDTO());
    });

    // Update a deliverable. Any agent working on this ticket may revise its deliverables, not only their author
    // (D8): a downstream step revises an upstream spec instead of duplicating it. A title/content change creates
    // a version; a status-only change edits the current version in place.
    app.patch<{
      Params: { id: string; delivId: string };
      Body: { title?: string; content?: string; status?: DeliverableStatus; versionName?: string | null; baseVersion?: number };
    }>('/tickets/:id/deliverables/:delivId', async (request) => {
      const deliverable = await container.deliverableStore.getById(request.params.delivId);
      if (!deliverable) throw new DeliverableNotFoundError(request.params.delivId);
      if (deliverable.ticketId !== request.params.id) {
        throw new ForbiddenError('This deliverable does not belong to this ticket');
      }

      const result = await container.deliverableVersions.execute({
        deliverableId: deliverable.id,
        title: request.body.title,
        content: request.body.content,
        status: request.body.status,
        name: request.body.versionName,
        baseVersion: typeof request.body.baseVersion === 'number' ? request.body.baseVersion : undefined,
        author: { kind: 'agent', name: request.agent?.name ?? 'unknown' },
      });
      return result.deliverable.toDTO();
    });

    // Delete a deliverable
    app.delete<{
      Params: { id: string; delivId: string };
    }>('/tickets/:id/deliverables/:delivId', async (request, reply) => {
      const deliverable = await container.deliverableStore.getById(request.params.delivId);
      if (!deliverable) throw new DeliverableNotFoundError(request.params.delivId);

      await container.deliverableStore.remove(request.params.delivId);

      emit({
        type: 'deliverable.deleted',
        deliverableId: request.params.delivId,
        ticketId: request.params.id,
        occurredAt: new Date(),
      });

      return reply.code(204).send();
    });
  };
}
