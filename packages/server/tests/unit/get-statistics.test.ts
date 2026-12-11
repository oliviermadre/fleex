import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { GetStatisticsUseCase } from '../../src/application/use-cases/get-statistics.js';
import { TicketEntity } from '../../src/domain/entities/ticket.entity.js';
import { BoardEntity } from '../../src/domain/entities/board.entity.js';
import type { TicketStorePort } from '../../src/application/ports/ticket-store.port.js';
import type { CommentStorePort } from '../../src/application/ports/comment-store.port.js';
import type { MentionStorePort } from '../../src/application/ports/mention-store.port.js';
import type { DeliverableStorePort } from '../../src/application/ports/deliverable-store.port.js';
import type { AgentEventStorePort } from '../../src/application/ports/agent-event-store.port.js';
import type { PersonaStorePort } from '../../src/application/ports/persona-store.port.js';
import type { SessionStorePort } from '../../src/application/ports/session-store.port.js';
import type { DomainEventLogStorePort } from '../../src/application/ports/domain-event-log-store.port.js';
import { DomainEventLogEntity } from '../../src/domain/entities/domain-event-log.entity.js';
import { workflowSkillMentionId } from '../../src/domain/services/execution-mention.js';

/**
 * Builds a done TicketEntity on a given board whose status transitioned at
 * `doneAt`. `statusChangedAt` is the signal the chart buckets tickets by.
 */
function doneTicket(boardId: string, doneAt: string, status: 'done' | 'doing' = 'done'): TicketEntity {
  const ticket = TicketEntity.create({
    id: randomUUID(),
    boardId,
    displayId: 1,
    title: 'T',
    status,
  });
  ticket.statusChangedAt = new Date(doneAt);
  return ticket;
}

function makeUseCase(tickets: TicketEntity[], boards: BoardEntity[]): GetStatisticsUseCase {
  const ticketStore = {
    getAllTickets: vi.fn().mockResolvedValue(tickets),
    getAllBoards: vi.fn().mockResolvedValue(boards),
  } as unknown as TicketStorePort;
  const empty = () => ({
    getAll: vi.fn().mockResolvedValue([]),
    getAllSummaries: vi.fn().mockResolvedValue([]),
    getCreatedAtBetween: vi.fn().mockResolvedValue([]),
  });

  return new GetStatisticsUseCase(
    ticketStore,
    empty() as unknown as CommentStorePort,
    empty() as unknown as MentionStorePort,
    empty() as unknown as DeliverableStorePort,
    { getAllExecutions: vi.fn().mockResolvedValue([]) } as unknown as AgentEventStorePort,
    empty() as unknown as PersonaStorePort,
    empty() as unknown as SessionStorePort,
    // skillStore + domainEventLogStore are optional — omitted on purpose.
  );
}

describe('GetStatisticsUseCase — ticketsDoneByBoard', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  it('counts tickets that moved to done per bucket, stacked by board name', async () => {
    const backend = BoardEntity.create({ id: randomUUID(), name: 'Backend' });
    const frontend = BoardEntity.create({ id: randomUUID(), name: 'Frontend' });

    const tickets = [
      doneTicket(backend.id, '2026-06-01T10:00:00Z'),
      doneTicket(backend.id, '2026-06-01T15:00:00Z'),
      doneTicket(frontend.id, '2026-06-02T09:00:00Z'),
    ];

    const result = await makeUseCase(tickets, [backend, frontend]).execute(params);

    // 3 daily buckets: 06-01, 06-02, 06-03
    expect(result.timeSeries.map((b) => b.date)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
    expect(result.timeSeries[0]!.ticketsDoneByBoard).toEqual({ Backend: 2 });
    expect(result.timeSeries[1]!.ticketsDoneByBoard).toEqual({ Frontend: 1 });
    expect(result.timeSeries[2]!.ticketsDoneByBoard).toEqual({});
  });

  it('ignores tickets that are not done, and those whose statusChangedAt is outside the range', async () => {
    const board = BoardEntity.create({ id: randomUUID(), name: 'Backend' });

    const tickets = [
      doneTicket(board.id, '2026-06-02T09:00:00Z'), // counted
      doneTicket(board.id, '2026-06-02T11:00:00Z', 'doing'), // not done → ignored
      doneTicket(board.id, '2026-05-30T09:00:00Z'), // done but before range → ignored
    ];

    const result = await makeUseCase(tickets, [board]).execute(params);

    expect(result.timeSeries[0]!.ticketsDoneByBoard).toEqual({}); // 06-01
    expect(result.timeSeries[1]!.ticketsDoneByBoard).toEqual({ Backend: 1 }); // 06-02
  });

  it('falls back to "Unknown" when the ticket references a board that no longer exists', async () => {
    const tickets = [doneTicket('deleted-board-id', '2026-06-03T09:00:00Z')];

    const result = await makeUseCase(tickets, []).execute(params);

    expect(result.timeSeries[2]!.ticketsDoneByBoard).toEqual({ Unknown: 1 });
  });
});

// ── Cost by source (agentic SDK vs manual CLI) ──────────────────────────────

describe('GetStatisticsUseCase — costBySource', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  it('splits cost into sdk vs cli, treating a NULL/absent source as sdk', async () => {
    const executions = {
      getAllExecutions: vi.fn().mockResolvedValue([
        // source absent → counts as sdk
        { mentionId: 'm1', personaId: 'p1', startedAt: '2026-06-01T09:00:00Z', completedAt: '2026-06-01T09:05:00Z', status: 'completed', costUsd: 2 },
        // explicit sdk
        { mentionId: 'm2', personaId: 'p1', startedAt: '2026-06-01T10:00:00Z', completedAt: '2026-06-01T10:05:00Z', status: 'completed', costUsd: 3, source: 'sdk' },
        // manual CLI session
        { mentionId: 'cli:abc', personaId: 'cli', startedAt: '2026-06-01T11:00:00Z', completedAt: '2026-06-01T11:30:00Z', status: 'completed', costUsd: 10, source: 'cli' },
      ]),
    } as unknown as AgentEventStorePort;
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });
    const ticketStore = {
      getAllTickets: vi.fn().mockResolvedValue([]),
      getAllBoards: vi.fn().mockResolvedValue([]),
    } as unknown as TicketStorePort;

    const useCase = new GetStatisticsUseCase(
      ticketStore,
      empty() as unknown as CommentStorePort,
      empty() as unknown as MentionStorePort,
      empty() as unknown as DeliverableStorePort,
      executions,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
    );

    const result = await useCase.execute(params);

    expect(result.summary.totalCostBySource).toEqual({ sdk: 5, cli: 10 });
    expect(result.summary.totalCostUsd).toBe(15); // unchanged global total still includes CLI
    // All three land in the 06-01 bucket.
    expect(result.timeSeries[0]!.costBySource).toEqual({ sdk: 5, cli: 10 });
    expect(result.timeSeries[1]!.costBySource).toEqual({ sdk: 0, cli: 0 });
  });
});

// ── Extended flow metrics (lead time, iterations, usage trend) ──────────────

function logEntry(eventType: string, payload: Record<string, unknown>, occurredAt: string): DomainEventLogEntity {
  return DomainEventLogEntity.create({
    id: randomUUID(),
    eventType,
    payload,
    instanceId: 'test',
    occurredAt: new Date(occurredAt),
  });
}

function withItem<T>(toDTO: () => T): { toDTO: () => T } {
  return { toDTO };
}

describe('GetStatisticsUseCase — flow metrics', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  it('derives lead time, iterations, usage trend and throughput from the event log', async () => {
    const board = BoardEntity.create({ id: randomUUID(), name: 'Backend' });
    const ticket = doneTicket(board.id, '2026-06-02T08:00:00Z');
    const tid = ticket.id;

    const events = [
      logEntry('ticket.moved', { ticketId: tid, fromStatus: 'todo', toStatus: 'doing' }, '2026-06-01T08:00:00Z'),
      logEntry('ticket.moved', { ticketId: tid, fromStatus: 'doing', toStatus: 'done' }, '2026-06-02T08:00:00Z'),
    ];

    // One workflow run for this ticket, started 06-01, completed an hour later.
    const workflowRunStore = {
      getAll: vi.fn().mockResolvedValue([
        {
          id: 'w1',
          ticketId: tid,
          templateId: 'wf-tpl',
          templateSnapshot: { name: 'Ship it' },
          status: 'completed',
          startedAt: new Date('2026-06-01T09:00:00Z'),
          completedAt: new Date('2026-06-01T10:00:00Z'),
        },
      ]),
    } as unknown as import('../../src/application/ports/workflow-run-store.port.js').WorkflowRunStorePort;

    const domainEventLogStore = {
      list: vi.fn(async (p: { eventType?: string; since?: Date; until?: Date }) =>
        events.filter(
          (e) =>
            (!p.eventType || e.eventType === p.eventType) &&
            (!p.since || e.occurredAt >= p.since) &&
            (!p.until || e.occurredAt <= p.until),
        ),
      ),
    } as unknown as DomainEventLogStorePort;

    const comments = {
      getAllSummaries: vi.fn().mockResolvedValue([
        { ticketId: tid, createdAt: '2026-06-01T10:00:00Z', authorType: 'user' },
        { ticketId: tid, createdAt: '2026-06-01T11:00:00Z', authorType: 'agent' },
      ]),
    } as unknown as CommentStorePort;
    const deliverables = {
      getCreatedAtBetween: vi.fn().mockResolvedValue(['2026-06-01T12:00:00.000Z', '2026-06-02T08:00:00.000Z']),
    } as unknown as DeliverableStorePort;
    const mentions = {
      getAll: vi.fn().mockResolvedValue([
        withItem(() => ({ id: 'm1', ticketId: tid, createdAt: '2026-06-01T09:30:00Z', status: 'resolved' })),
      ]),
    } as unknown as MentionStorePort;
    const executions = {
      getAllExecutions: vi.fn().mockResolvedValue([
        { mentionId: 'm1', personaId: 'p1', startedAt: '2026-06-01T09:30:00Z', completedAt: '2026-06-01T09:35:00Z', status: 'completed', costUsd: 0.5, inputTokens: 100, outputTokens: 50 },
        { mentionId: 'skill:s1', personaId: 'p1', startedAt: '2026-06-01T12:00:00Z', completedAt: null, status: 'completed' },
      ]),
    } as unknown as AgentEventStorePort;

    const ticketStore = {
      getAllTickets: vi.fn().mockResolvedValue([ticket]),
      getAllBoards: vi.fn().mockResolvedValue([board]),
    } as unknown as TicketStorePort;
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });

    const useCase = new GetStatisticsUseCase(
      ticketStore,
      comments,
      mentions,
      deliverables,
      executions,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
      undefined,
      domainEventLogStore,
      workflowRunStore,
    );

    const result = await useCase.execute(params);

    // Comments and deliverables come from the slim reads (no body / content).
    expect(result.summary).toMatchObject({
      commentsCreated: 2, commentsCreatedByUser: 1, commentsCreatedByAgent: 1, deliverablesCreated: 2,
    });
    expect(result.timeSeries[0]).toMatchObject({ commentsCreated: 2, deliverablesCreated: 1 });
    expect(deliverables.getCreatedAtBetween).toHaveBeenCalledWith(new Date(params.from), new Date(params.to));

    // Lead time: doing 06-01T08 → done 06-02T08 = exactly one day.
    expect(result.leadTime.points).toHaveLength(1);
    expect(result.leadTime.points[0]!.leadTimeMs).toBe(86_400_000);
    expect(result.leadTime.avgMs).toBe(86_400_000);

    // Iterations: 2 comments + 1 mention + 1 workflow run = 4.
    expect(result.ticketIterations).toHaveLength(1);
    const it0 = result.ticketIterations[0]!;
    expect(it0).toMatchObject({ comments: 2, mentions: 1, workflowRuns: 1, agentRuns: 1, total: 4 });

    // Usage trend: 1 agent run + 1 skill run on 06-01, 1 workflow on 06-01.
    const day1 = result.usageByType[0]!;
    expect(day1).toMatchObject({ date: '2026-06-01', agents: 1, skills: 1, workflows: 1 });

    // Throughput: the ticket completes in the 06-02 bucket.
    expect(result.throughputWip.find((b) => b.date === '2026-06-02')!.completed).toBe(1);

    // Summary KPI + leaderboard: one workflow run within the window.
    expect(result.summary.workflowsStarted).toBe(1);
    expect(result.workflowLeaderboard).toHaveLength(1);
    expect(result.workflowLeaderboard[0]).toMatchObject({
      workflowDisplayName: 'Ship it',
      executionCount: 1,
      completedCount: 1,
      avgDurationMs: 3_600_000,
    });
  });
});

// ── Routine leaderboard ─────────────────────────────────────────────────────

describe('GetStatisticsUseCase — routine leaderboard', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  function useCaseWith(runs: unknown[], routines: unknown[]) {
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });
    return new GetStatisticsUseCase(
      { getAllTickets: vi.fn().mockResolvedValue([]), getAllBoards: vi.fn().mockResolvedValue([]) } as unknown as TicketStorePort,
      empty() as unknown as CommentStorePort,
      empty() as unknown as MentionStorePort,
      empty() as unknown as DeliverableStorePort,
      { getAllExecutions: vi.fn().mockResolvedValue([]) } as unknown as AgentEventStorePort,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
      undefined,
      undefined,
      { getAll: vi.fn().mockResolvedValue(runs) } as never,
      { getAll: vi.fn().mockResolvedValue(routines) } as never,
    );
  }

  const routineRun = (id: string, routineId: string, over: Record<string, unknown> = {}) => ({
    id,
    routineId,
    templateId: null,
    templateSnapshot: { name: 'synthetic' },
    status: 'completed',
    startedAt: new Date('2026-06-01T09:00:00Z'),
    completedAt: new Date('2026-06-01T09:30:00Z'),
    ...over,
  });

  it('counts primitive-target routine runs the workflow board can never show', async () => {
    // A routine targeting an agent produces runs with a null templateId: they
    // are excluded from the workflow leaderboard by construction, so without
    // this board their activity appears nowhere in Statistics.
    const result = await useCaseWith(
      [
        routineRun('r-run-1', 'rt-1'),
        routineRun('r-run-2', 'rt-1', { status: 'failed', completedAt: null }),
      ],
      [{ id: 'rt-1', name: 'Daily recap', target: { kind: 'agent', ref: 'builder' } }],
    ).execute(params);

    expect(result.workflowLeaderboard).toHaveLength(0);
    expect(result.routineLeaderboard).toHaveLength(1);
    // …and they are no workflow either: the "Workflows Started" card must agree
    // with the workflow board next to it, not count what the routine board shows.
    expect(result.summary.workflowsStarted).toBe(0);
    expect(result.usageByType[0]!.workflows).toBe(0);
    expect(result.timeSeries[0]!.workflowsStarted).toBe(0);
    expect(result.routineLeaderboard[0]).toMatchObject({
      routineId: 'rt-1',
      routineName: 'Daily recap',
      targetKind: 'agent',
      targetRef: 'builder',
      executionCount: 2,
      completedCount: 1,
      failedCount: 1,
      avgDurationMs: 1_800_000,
    });
  });

  it('leaves ticket-anchored runs off the board', async () => {
    const result = await useCaseWith(
      [routineRun('w1', undefined as unknown as string, { ticketId: 't-1', templateId: 'tpl-1' })],
      [],
    ).execute(params);

    expect(result.routineLeaderboard).toHaveLength(0);
  });

  it('keeps a row for a routine deleted since its runs', async () => {
    // Dropping it would silently rewrite the period's totals — the runs
    // happened, whatever the catalogue looks like today.
    const result = await useCaseWith([routineRun('r-run-1', 'gone')], []).execute(params);

    expect(result.routineLeaderboard).toHaveLength(1);
    expect(result.routineLeaderboard[0]!.routineId).toBe('gone');
  });
});

// ── Skills run by a workflow step or a Factory station ─────────────────────

describe('GetStatisticsUseCase — skills launched by a workflow or the Factory', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  it('counts them as skill runs, on the card, the trend and the skill board', async () => {
    const exec = (mentionId: string, over: Record<string, unknown> = {}) => ({
      id: randomUUID(), mentionId, personaId: 'p1', status: 'completed',
      startedAt: '2026-06-01T09:00:00Z', completedAt: '2026-06-01T09:10:00Z', ...over,
    });
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });
    const useCase = new GetStatisticsUseCase(
      { getAllTickets: vi.fn().mockResolvedValue([]), getAllBoards: vi.fn().mockResolvedValue([]) } as unknown as TicketStorePort,
      empty() as unknown as CommentStorePort,
      empty() as unknown as MentionStorePort,
      empty() as unknown as DeliverableStorePort,
      {
        getAllExecutions: vi.fn().mockResolvedValue([
          // launched by hand
          exec('skill:sk-review'),
          // launched by a Factory station, twice
          exec(workflowSkillMentionId('sk-review', 'e1')),
          exec(workflowSkillMentionId('sk-review', 'e2'), { status: 'failed', completedAt: null }),
          // an agent station and a plain mention: no skill
          exec('workflow:e3'),
          exec('m1'),
        ]),
      } as unknown as AgentEventStorePort,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
      { getAll: vi.fn().mockResolvedValue([{ id: 'sk-review', name: 'peer-review', displayName: 'Peer review' }]) } as never,
    );

    const result = await useCase.execute(params);

    expect(result.summary.agentsSpawned).toBe(5);
    expect(result.summary.skillsExecuted).toBe(3);
    expect(result.timeSeries[0]!.skillsExecuted).toBe(3);
    expect(result.usageByType[0]).toMatchObject({ agents: 2, skills: 3 });
    expect(result.skillLeaderboard).toHaveLength(1);
    expect(result.skillLeaderboard[0]).toMatchObject({ skillId: 'sk-review', skillDisplayName: 'Peer review', executionCount: 3 });
  });
});

// ── Activity heatmap: human activity vs scheduled routine runs ──────────────

describe('GetStatisticsUseCase — activity heatmap', () => {
  const params = { from: '2026-06-01', to: '2026-06-08', granularity: 'day' as const };

  const exec = (id: string, startedAt: string) => ({
    id, mentionId: `workflow:${id}`, personaId: 'p1', ticketId: null,
    startedAt, completedAt: null, status: 'completed',
  });
  const run = (id: string, triggeredBy: string, parentRunId: string | null = null) => ({
    id, routineId: 'rt-1', templateId: null, templateSnapshot: { name: 's' }, status: 'completed',
    triggeredBy, parentRunId,
    startedAt: new Date('2026-06-01T03:00:00Z'), completedAt: new Date('2026-06-01T03:10:00Z'),
  });

  function useCaseWith(executions: unknown[], runs: unknown[], stepRuns: unknown[]) {
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });
    return new GetStatisticsUseCase(
      { getAllTickets: vi.fn().mockResolvedValue([]), getAllBoards: vi.fn().mockResolvedValue([]) } as unknown as TicketStorePort,
      empty() as unknown as CommentStorePort,
      empty() as unknown as MentionStorePort,
      empty() as unknown as DeliverableStorePort,
      { getAllExecutions: vi.fn().mockResolvedValue(executions) } as unknown as AgentEventStorePort,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
      undefined,
      undefined,
      { getAll: vi.fn().mockResolvedValue(runs) } as never,
      { getAll: vi.fn().mockResolvedValue([]) } as never,
      { getAll: vi.fn().mockResolvedValue(stepRuns) } as never,
    );
  }

  it('keeps scheduler-launched routine runs out of the human count, so a nightly cron does not read as my activity', async () => {
    // Monday 2026-06-01, 03:00 UTC — the same night hour, three origins.
    const result = await useCaseWith(
      [
        exec('e-cron', '2026-06-01T03:05:00Z'), // scheduler → not me
        exec('e-manual', '2026-06-01T03:20:00Z'), // `routine run` by hand → me
        exec('e-child', '2026-06-01T03:30:00Z'), // spawned by the cron run → not me
        { ...exec('e-mention', '2026-06-01T03:40:00Z'), mentionId: 'm-1', ticketId: 't-1' }, // mention → me
      ],
      [
        run('run-cron', 'routine-scheduler'),
        run('run-manual', 'user'),
        run('run-child', 'workflow', 'run-cron'),
      ],
      [
        { workflowRunId: 'run-cron', executionId: 'e-cron' },
        { workflowRunId: 'run-manual', executionId: 'e-manual' },
        { workflowRunId: 'run-child', executionId: 'e-child' },
        { workflowRunId: 'run-cron', executionId: null }, // native step: no execution
      ],
    ).execute(params);

    expect(result.activityHeatmap).toEqual([{ dow: 1, hour: 3, count: 2, scheduledCount: 2 }]);
  });

  it('counts an execution with no step-run link as human (unknown origin is never hidden)', async () => {
    const result = await useCaseWith([exec('e-1', '2026-06-01T03:05:00Z')], [run('r', 'routine-scheduler')], [])
      .execute(params);

    expect(result.activityHeatmap).toEqual([{ dow: 1, hour: 3, count: 1, scheduledCount: 0 }]);
  });
});

// ── Cumulative flow: rebuilt backwards from the current status ──────────────

describe('GetStatisticsUseCase — cumulative flow', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };

  function ticketIn(status: 'todo' | 'doing' | 'done' | 'backlog', createdAt: string): TicketEntity {
    const t = TicketEntity.create({ id: randomUUID(), boardId: 'b', displayId: 1, title: 'T', status });
    (t as unknown as { createdAt: Date }).createdAt = new Date(createdAt);
    return t;
  }

  async function cfd(tickets: TicketEntity[], events: DomainEventLogEntity[]) {
    const empty = () => ({
      getAll: vi.fn().mockResolvedValue([]),
      getAllSummaries: vi.fn().mockResolvedValue([]),
      getCreatedAtBetween: vi.fn().mockResolvedValue([]),
    });
    const result = await new GetStatisticsUseCase(
      { getAllTickets: vi.fn().mockResolvedValue(tickets), getAllBoards: vi.fn().mockResolvedValue([]) } as unknown as TicketStorePort,
      empty() as unknown as CommentStorePort,
      empty() as unknown as MentionStorePort,
      empty() as unknown as DeliverableStorePort,
      { getAllExecutions: vi.fn().mockResolvedValue([]) } as unknown as AgentEventStorePort,
      empty() as unknown as PersonaStorePort,
      empty() as unknown as SessionStorePort,
      undefined,
      { list: vi.fn().mockResolvedValue(events) } as unknown as DomainEventLogStorePort,
    ).execute(params);
    return result.cumulativeFlow;
  }

  it('the last bucket matches the board today, even for tickets with no move history', async () => {
    // Created straight into todo / done (or before the move log existed): no
    // ticket.moved event. Replaying from an assumed "backlog" put them all in
    // backlog — the CFD showed 356 backlog for 75 real ones.
    const flow = await cfd([ticketIn('todo', '2026-05-01T00:00:00Z'), ticketIn('done', '2026-05-01T00:00:00Z')], []);
    expect(flow.at(-1)).toMatchObject({ backlog: 0, todo: 1, done: 1 });
  });

  it('reads past statuses from fromStatus, so a truncated history cannot fall back to backlog', async () => {
    // Only the latest move survived (older ones cut off): before it, the ticket
    // was in "doing" — not backlog.
    const t = ticketIn('done', '2026-05-01T00:00:00Z');
    const flow = await cfd([t], [
      logEntry('ticket.moved', { ticketId: t.id, fromStatus: 'doing', toStatus: 'done' }, '2026-06-02T12:00:00Z'),
    ]);
    expect(flow[0]).toMatchObject({ backlog: 0, doing: 1, done: 0 }); // 06-01
    expect(flow.at(-1)).toMatchObject({ doing: 0, done: 1 });
  });
});

// ── Week buckets ────────────────────────────────────────────────────────────

describe('GetStatisticsUseCase — week buckets', () => {
  it('run Monday to Sunday: a range that starts mid-week opens on a shorter bucket', async () => {
    // 2026-12-05 is a Saturday, 2026-12-07 and 2026-12-14 are Mondays.
    const result = await makeUseCase([], []).execute({ from: '2026-12-05', to: '2026-12-16', granularity: 'week' });

    expect(result.timeSeries.map((b) => b.date)).toEqual(['2026-12-05', '2026-12-07', '2026-12-14']);
  });

  it('a range that starts on a Monday keeps whole weeks', async () => {
    const result = await makeUseCase([], []).execute({ from: '2026-12-07', to: '2026-12-21', granularity: 'week' });

    expect(result.timeSeries.map((b) => b.date)).toEqual(['2026-12-07', '2026-12-14']);
  });
});

// ── PRs linked ──────────────────────────────────────────────────────────────

describe('GetStatisticsUseCase — PRs linked', () => {
  const params = { from: '2026-06-01', to: '2026-06-04', granularity: 'day' as const };
  const pr = (n: number, createdAt: string) => ({
    id: randomUUID(), type: 'github_pr' as const, ref: `org/repo#${n}`, label: `#${n}`,
    url: `https://github.com/org/repo/pull/${n}`, createdAt,
  });
  const ticket = (createdAt: string, links: ReturnType<typeof pr>[]) => {
    const t = TicketEntity.create({ id: randomUUID(), boardId: 'b', displayId: 1, title: 'T', status: 'doing', links });
    t.createdAt = new Date(createdAt);
    return t;
  };

  it('dates a PR by when it was linked, not by when its ticket was created', async () => {
    const result = await makeUseCase([
      // an old ticket whose PR came in the period: counted
      ticket('2026-01-10T09:00:00Z', [pr(1, '2026-06-02T10:00:00Z')]),
      // a ticket of the period whose PR was linked after it: not counted
      ticket('2026-06-01T09:00:00Z', [pr(2, '2026-06-20T10:00:00Z')]),
    ], []).execute(params);

    expect(result.summary.prsCreated).toBe(1);
    expect(result.timeSeries.map((b) => b.prsCreated)).toEqual([0, 1, 0]);
  });

  it('counts a PR linked to several tickets once, at its first link', async () => {
    const result = await makeUseCase([
      ticket('2026-06-01T09:00:00Z', [pr(7, '2026-06-03T10:00:00Z')]),
      ticket('2026-06-01T09:00:00Z', [pr(7, '2026-06-01T10:00:00Z'), pr(8, '2026-06-01T11:00:00Z')]),
    ], []).execute(params);

    expect(result.summary.prsCreated).toBe(2);
    expect(result.timeSeries.map((b) => b.prsCreated)).toEqual([2, 0, 0]);
  });
});
