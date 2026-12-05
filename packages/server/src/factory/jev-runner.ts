/**
 * One visit to a Jev station: build what Jev reads, ask, read the answers, route. What reaches the ticket (tags, a
 * line in its thread) is handed back for the engine and the module to write; nothing here writes anything.
 */
import type { StationRunResult } from './station-runner.js';
import { JevApiError, type JevPort } from './jev.port.js';
import { buildQuestions, buildState, describeVerdict, jevGap, jevRoute, jevTags, readAnswers, stateLimit, type JevSpec, type JevVerdict } from './jev.js';

export const NO_JEV_KEY = 'No Jev key: add it in Settings › Connectors';
/** A rate limit is waited out: so many times, and no longer than this in all. Past it the run fails. */
export const MAX_RETRIES = 5, MAX_WAIT_MS = 120_000, DEFAULT_WAIT_MS = 2_000;

export interface JevVisit {
  kind: 'ticket' | 'item';
  /** The template's variables, by name (`ticket.title`), but for the conversation. */
  vars: Record<string, string>;
  /** The conversation, oldest first, one block a message: what is left out first when the content does not fit. */
  thread: string[];
}
export interface JevRunDeps {
  port: JevPort;
  key: string | null;
  sleep?: (ms: number) => Promise<void>;
}

const failed = (error: string): StationRunResult => ({ status: 'failed', outcome: '', executionId: null, error });

export async function runJev(name: string, spec: JevSpec | undefined, visit: JevVisit, deps: JevRunDeps): Promise<StationRunResult> {
  const gap = jevGap(spec);
  if (!spec || gap) return failed(`${name} is not set up (${gap ?? 'no question'})`);
  if (!deps.key) return failed(NO_JEV_KEY);
  const threadVar = visit.kind === 'ticket' ? 'ticket.thread' : 'item.conversation';
  const { state, cut } = buildState(spec.state[visit.kind], visit.vars, threadVar, visit.thread, stateLimit(spec.long));
  if (!state) return failed(`${name} has nothing to show Jev: its template is empty for this ${visit.kind}`);
  const request = { model: spec.model, state, questions: buildQuestions(spec) };
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await deps.port.decide(deps.key, request, { long: spec.long === true });
      const answers = readAnswers(spec, res.answers), route = jevRoute(spec, answers);
      const verdict: JevVerdict = { model: res.model, answers, lane: route.lane, rule: route.rule, ...(route.by ? { by: route.by } : {}), tokens: res.inputTokens, cut };
      return { status: 'completed', outcome: route.lane, executionId: null, error: null, reply: `**${name} → ${route.lane}** · ${describeVerdict(spec, verdict)}`, tags: jevTags(spec, answers, route.lane), verdict };
    } catch (err) {
      const wait = err instanceof JevApiError && err.status === 429 ? Math.max(500, err.retryAfterMs ?? DEFAULT_WAIT_MS * (attempt + 1)) : null;
      if (wait === null || attempt >= MAX_RETRIES || waited + wait > MAX_WAIT_MS) return failed(err instanceof Error ? err.message : String(err));
      waited += wait;
      await sleep(wait);
    }
  }
}
