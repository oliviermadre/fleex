/**
 * The Jev station: its spec as it is kept, what Jev is asked and how its answers are read, the routing, the tags, one
 * visit against a fake API (rate limits included), the HTTP client and the connector that holds the key.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  buildQuestions, buildState, describeVerdict, jevGap, jevOutcomes, jevRoute, jevTags, normaliseJev, readAnswers, renderTemplate,
  type JevAnswer, type JevSpec,
} from '../../src/factory/jev.js';
import { MAX_RETRIES, NO_JEV_KEY, runJev, type JevVisit } from '../../src/factory/jev-runner.js';
import { JevApiError, type JevPort, type JevResponse } from '../../src/factory/jev.port.js';
import { retryAfterMs, TypeSafeApiClient } from '../../src/infrastructure/adapters/typesafe-api.client.js';
import { ManageJevConnectorUseCase } from '../../src/application/use-cases/manage-jev-connector.js';
import type { JevConnection } from '../../src/application/ports/jev-connection.port.js';
import { itemVisit, pickDeliverables, pickThread } from '../../src/factory/factory.module.js';
import type { FactoryItemRow } from '../../src/factory/types.js';

const TRI = {
  slug: 'tri',
  questions: [
    { key: 'kind', type: 'choice', ins: 'What kind of work is this?', opts: [{ name: 'bug', desc: 'Something is broken.' }, { name: 'feature', desc: 'A new behaviour.' }, { name: 'chore', desc: '' }] },
    { key: 'ready', type: 'noul', ins: 'Can it be built as it is?', yes: 'A spec is attached', no: 'It is one line' },
  ],
  rules: [
    { when: [{ q: 'kind', field: 'prob', op: 'lt', n: 0.55 }], to: 'unsure' },
    { when: [{ q: 'kind', field: 'answer', op: 'is', values: ['bug'] }], to: 'fix' },
    { when: [{ q: 'kind', field: 'answer', op: 'is', values: ['feature'] }, { q: 'ready', field: 'p', op: 'gte', n: 0.8 }], to: 'build' },
    { when: [{ q: 'kind', field: 'answer', op: 'is', values: ['feature'] }], to: 'spec' },
  ],
  stamp: { answers: true, confidence: true, lane: true },
};
const EFFORT = {
  questions: [{ key: 'effort', type: 'score', ins: 'How much work?', opts: [
    { name: 'no-build', desc: 'No code change.', to: 'no-change' }, { name: 'simple', desc: 'A small change.', to: 'small' },
    { name: 'medium', desc: 'Several changes.', to: 'medium' }, { name: 'complex', desc: 'Many edge cases.', to: 'complex' }, { name: 'impossible', desc: 'Breaks too much.', to: 'impossible' },
  ] }],
};
const tri = (): JevSpec => normaliseJev(TRI), effort = (): JevSpec => normaliseJev(EFFORT, 'Effort');
const choice = (answer: string, probs: Record<string, number>, confidence: number) => ({ type: 'choice', choice: answer, confidence, probabilities: probs });
const TRI_ANSWERS = { kind: choice('feature', { bug: 0.1, feature: 0.8, chore: 0.1 }, 0.7), ready: { type: 'noul', noul: 0.9 } };

describe('a Jev spec', () => {
  it('keeps what can be asked: names as tags are written, known types, conditions on its own questions', () => {
    const spec = normaliseJev({
      questions: [
        { key: 'Kind Of Work', type: 'choice', ins: ' x ', opts: [{ name: 'Bug!', desc: 'd' }, { name: 'bug', desc: 'twice' }, { name: '', desc: 'none' }, { name: 'feature', desc: '', to: 'ignored' }] },
        { key: 'kind-of-work', type: 'noul', ins: 'same key' },
        { key: 'ready', type: 'noul', ins: 'r', opts: [{ name: 'a', desc: '' }], yes: 'y' },
        null,
      ],
      rules: [
        { when: [{ q: 'kind-of-work', field: 'answer', op: 'is', values: ['bug', 'nope'] }, { q: 'gone', field: 'p', op: 'gte', n: 0.5 }, { q: 'ready', field: 'confidence', op: 'gte', n: 0.5 }], any: true, to: 'Fix It' },
        { when: [{ q: 'ready', field: 'p', op: 'weird', n: 7 }], to: 'go' },
        { when: [], to: '' }, { when: [], to: 'question' },
      ],
      fallback: 'question', model: '  ', stamp: {},
    }, 'Tri des tickets');
    expect(spec.slug).toBe('tri-des-tickets');
    expect(spec.questions.map((q) => q.key)).toEqual(['kind-of-work', 'ready']);
    expect(spec.questions[0]!.opts).toEqual([{ name: 'bug', desc: 'd' }, { name: 'feature', desc: '' }]);   // a level's lane is a score's
    expect(spec.questions[1]).toEqual({ key: 'ready', type: 'noul', ins: 'r', opts: [], yes: 'y' });
    expect(spec.rules).toEqual([
      { when: [{ q: 'kind-of-work', field: 'answer', op: 'is', values: ['bug'] }], to: 'fix-it' },         // one condition left: nothing to be "any" of
      { when: [{ q: 'ready', field: 'p', op: 'gte', n: 1 }], to: 'go' },
    ]);
    expect(spec.fallback).toBe('unsure');
    expect(spec.model).toBe('jev-latest');
    expect(spec.stamp).toEqual({ answers: true, confidence: false, lane: false });
  });

  it('gives a station with no slug one that no other has, and keeps the one it has', () => {
    expect(normaliseJev({}, 'Tri', new Set(['tri', 'tri-2'])).slug).toBe('tri-3');
    expect(normaliseJev({ slug: 'tri' }, 'Renamed', new Set(['tri'])).slug).toBe('tri');
    expect(normaliseJev({}, '').slug).toBe('jev');
  });

  it('takes its ways out from its rules, its score levels, then its fallback', () => {
    expect(jevOutcomes(tri())).toEqual(['unsure', 'fix', 'build', 'spec']);
    expect(jevOutcomes(effort())).toEqual(['no-change', 'small', 'medium', 'complex', 'impossible', 'unsure']);
  });

  it('says what it lacks to ask anything', () => {
    expect(jevGap(undefined)).toBe('no question');
    expect(jevGap(normaliseJev({ questions: [{ key: 'k', type: 'choice', ins: 'q', opts: [{ name: 'a', desc: '' }] }] }))).toBe('question "k" needs two options');
    expect(jevGap(normaliseJev({ questions: [{ key: 'k', type: 'noul', ins: '' }] }))).toBe('question "k" asks nothing');
    expect(jevGap(normaliseJev({ questions: [{ key: 'k', type: 'noul', ins: 'q' }] }))).toBe('no rule');
    expect(jevGap(tri())).toBeNull();
    expect(jevGap(effort())).toBeNull();                 // a score whose levels have lanes needs no rule
  });
});

describe('what Jev is asked', () => {
  it('fills a template, an unknown variable with nothing', () => {
    expect(renderTemplate('#{{ticket.number}} · {{ ticket.title }}\n\n\n\n{{ticket.nope}}{{item.title}}', { 'ticket.number': '4', 'ticket.title': 'T' })).toBe('#4 · T');
  });

  it('leaves the oldest messages out first when the content does not fit, then cuts', () => {
    const thread = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
    expect(buildState('T\n{{ticket.thread}}', {}, 'ticket.thread', thread, 1000)).toEqual({ state: `T\n${thread.join('\n\n')}`, cut: false });
    const some = buildState('T\n{{ticket.thread}}', {}, 'ticket.thread', thread, 90);
    expect(some).toEqual({ state: `T\n${thread.slice(1).join('\n\n')}`, cut: true });
    const hard = buildState('T\n{{ticket.thread}}', {}, 'ticket.thread', thread, 20);
    expect(hard.state).toHaveLength(20); expect(hard.cut).toBe(true);
  });

  it('writes each question as the API takes it', () => {
    expect(buildQuestions(tri())).toEqual({
      kind: { type: 'choice', instructions: 'What kind of work is this?', criteria: { bug: 'Something is broken.', feature: 'A new behaviour.', chore: null } },
      ready: { type: 'noul', instructions: 'Can it be built as it is?', criteria: { true: 'A spec is attached', false: 'It is one line' } },
    });
    /* a score: the explanations only, in order; Jev reads neither the names nor the lanes */
    expect(buildQuestions(effort())['effort']).toEqual({ type: 'score', instructions: 'How much work?', criteria: ['No code change.', 'A small change.', 'Several changes.', 'Many edge cases.', 'Breaks too much.'] });
  });
});

describe('what Jev answers', () => {
  it('reads a choice, a yes/no and a score', () => {
    expect(readAnswers(tri(), TRI_ANSWERS)).toEqual({
      kind: { type: 'choice', answer: 'feature', prob: 0.8, confidence: 0.7, margin: 0.7, probs: { bug: 0.1, feature: 0.8, chore: 0.1 } },
      ready: { type: 'noul', p: 0.9 },
    });
    const a = readAnswers(effort(), { effort: { type: 'score', score: 2.4, confidence: 0.61, probabilities: { 2: 0.6, 3: 0.4 } } })['effort'];
    expect(a).toEqual({ type: 'score', raw: 2.4, score: 0.6, level: 2, confidence: 0.61, probs: [0, 0, 0.6, 0.4, 0] });
  });

  it('refuses an answer that is missing, of another type, or outside the options', () => {
    expect(() => readAnswers(tri(), { kind: TRI_ANSWERS.kind })).toThrow('no noul answer to "ready"');
    expect(() => readAnswers(tri(), { ...TRI_ANSWERS, kind: { type: 'noul', noul: 1 } })).toThrow('no choice answer to "kind"');
    expect(() => readAnswers(tri(), { ...TRI_ANSWERS, kind: choice('epic', {}, 1) })).toThrow('not one of its options');
  });
});

describe('the routing', () => {
  const answers = (kind: string, prob: number, ready: number): Record<string, JevAnswer> =>
    ({ kind: { type: 'choice', answer: kind, prob, confidence: prob, margin: prob, probs: {} }, ready: { type: 'noul', p: ready } });
  it('takes the first rule that holds, else the fallback', () => {
    expect(jevRoute(tri(), answers('bug', 0.9, 0))).toEqual({ lane: 'fix', rule: 1 });
    expect(jevRoute(tri(), answers('feature', 0.9, 0.9))).toEqual({ lane: 'build', rule: 2 });
    expect(jevRoute(tri(), answers('feature', 0.9, 0.2))).toEqual({ lane: 'spec', rule: 3 });
    expect(jevRoute(tri(), answers('bug', 0.5, 1))).toEqual({ lane: 'unsure', rule: 0 });
    expect(jevRoute(tri(), answers('chore', 0.9, 1))).toEqual({ lane: 'unsure', rule: -1 });
  });

  it('holds a rule on any of its conditions when it says so', () => {
    const spec = normaliseJev({ ...TRI, rules: [{ when: [{ q: 'kind', field: 'answer', op: 'is', values: ['bug'] }, { q: 'ready', field: 'p', op: 'lt', n: 0.3 }], any: true, to: 'look' }] });
    expect(jevRoute(spec, answers('feature', 0.9, 0.1)).lane).toBe('look');
    expect(jevRoute(spec, answers('feature', 0.9, 0.9)).lane).toBe('unsure');
  });

  it('sends a score to the lane of its nearest level, and to the fallback under its confidence floor', () => {
    const at = (raw: number, confidence: number): Record<string, JevAnswer> => ({ effort: { type: 'score', raw, score: raw / 4, level: Math.round(raw), confidence, probs: [] } });
    expect(jevRoute(effort(), at(0.8, 0.7))).toEqual({ lane: 'small', rule: -2, by: { q: 'effort', level: 'simple' } });
    expect(jevRoute(effort(), at(3.4, 0.4)).lane).toBe('complex');
    expect(jevRoute(effort(), at(2, 0.1))).toEqual({ lane: 'unsure', rule: -1 });           // half "no build", half "impossible" reads as 2 too
  });

  it('writes its answers, their confidence and the lane as tags under its slug', () => {
    const read = readAnswers(tri(), TRI_ANSWERS);
    expect(jevTags(tri(), read, 'build')).toEqual(['tri.kind:feature', 'tri.kind-conf:70', 'tri.ready:90', 'tri.lane:build']);
    expect(jevTags(normaliseJev({ ...TRI, stamp: { answers: false } }), read, 'build')).toEqual([]);
  });

  it('says why in one line', () => {
    const read = readAnswers(tri(), TRI_ANSWERS);
    expect(describeVerdict(tri(), { answers: read, rule: 2, cut: false })).toBe('rule 3: kind is feature, ready.p ≥ 0.80 · kind = feature (0.80) · ready = 0.90');
    expect(describeVerdict(tri(), { answers: read, rule: -1, cut: true })).toContain('no rule held: fallback');
  });
});

describe('one visit', () => {
  const visit: JevVisit = { kind: 'ticket', vars: { 'ticket.number': '418', 'ticket.title': 'A station that asks Jev', 'ticket.type': 'none', 'ticket.tags': '', 'ticket.description': 'Spec attached.' }, thread: [] };
  const answering = (answers: unknown): JevPort & { asked: unknown[] } => {
    const asked: unknown[] = [];
    return { asked, decide: async (_k, req, opt) => { asked.push([req, opt]); return { model: 'jev-1.14.0', answers, inputTokens: 341 } as JevResponse; }, models: async () => [] };
  };

  it('asks once, routes, and hands back the lane, the tags, the line and the verdict', async () => {
    const port = answering(TRI_ANSWERS);
    const res = await runJev('Tri', tri(), visit, { port, key: 'k' });
    expect(res).toMatchObject({ status: 'completed', outcome: 'build', error: null, tags: ['tri.kind:feature', 'tri.kind-conf:70', 'tri.ready:90', 'tri.lane:build'] });
    expect(res.reply).toBe('**Tri → build** · rule 3: kind is feature, ready.p ≥ 0.80 · kind = feature (0.80) · ready = 0.90');
    expect(res.verdict).toMatchObject({ model: 'jev-1.14.0', lane: 'build', rule: 2, tokens: 341, cut: false });
    const [req, opt] = port.asked[0] as [{ model: string; state: string }, { long: boolean }];
    expect(req.model).toBe('jev-latest');
    expect(req.state).toBe('Ticket #418 · A station that asks Jev\nType: none · Tags:\n\nSpec attached.');
    expect(opt).toEqual({ long: false });
  });

  it('fails without a key, without a question, and on an answer it cannot read: nothing is routed on a guess', async () => {
    expect(await runJev('Tri', tri(), visit, { port: answering(TRI_ANSWERS), key: null })).toMatchObject({ status: 'failed', error: NO_JEV_KEY });
    expect((await runJev('Tri', normaliseJev({}), visit, { port: answering({}), key: 'k' })).error).toBe('Tri is not set up (no question)');
    expect((await runJev('Tri', tri(), visit, { port: answering({ kind: TRI_ANSWERS.kind }), key: 'k' })).error).toContain('no noul answer');
  });

  it('waits a rate limit out for as long as it is told, then gives up', async () => {
    let calls = 0; const slept: number[] = [];
    const flaky: JevPort = { models: async () => [], decide: async () => { if (++calls < 3) throw new JevApiError('Jev is rate limited', 429, 1500); return { model: 'jev-1.14.0', answers: TRI_ANSWERS, inputTokens: 1 }; } };
    const res = await runJev('Tri', tri(), visit, { port: flaky, key: 'k', sleep: async (ms) => { slept.push(ms); } });
    expect(res.status).toBe('completed'); expect(slept).toEqual([1500, 1500]);

    calls = 0;
    const down: JevPort = { models: async () => [], decide: async () => { calls++; throw new JevApiError('Jev is rate limited', 429, null); } };
    const gave = await runJev('Tri', tri(), visit, { port: down, key: 'k', sleep: async () => {} });
    expect(gave).toMatchObject({ status: 'failed', error: 'Jev is rate limited' }); expect(calls).toBe(MAX_RETRIES + 1);

    calls = 0;
    const broken: JevPort = { models: async () => [], decide: async () => { calls++; throw new JevApiError('Jev answered 500', 500); } };
    expect((await runJev('Tri', tri(), visit, { port: broken, key: 'k', sleep: async () => {} })).status).toBe('failed');
    expect(calls).toBe(1);                              // any other error is not tried again
  });
});

describe('what a ticket and an item give Jev to read', () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 15, h));
  it('keeps the latest comments of the authors asked for, oldest first', () => {
    const comments = [{ who: 'agent' as const, name: 'Ada', at: at(9), text: 'done' }, { who: 'user' as const, name: 'nas', at: at(8), text: 'first' }, { who: 'user' as const, name: 'nas', at: at(10), text: ' last ' }];
    expect(pickThread(comments, { last: 2, who: 'all' })).toEqual(['Ada (2026-11-15 09:00):\ndone', 'nas (2026-11-15 10:00):\nlast']);
    expect(pickThread(comments, { last: 5, who: 'human' })).toHaveLength(2);
    expect(pickThread(comments, { last: 0, who: 'all' })).toEqual([]);
  });

  it('keeps the latest deliverables of the type and status asked for', () => {
    const all = [{ type: 'report', title: 'R1', content: 'one', status: 'final', at: 1 }, { type: 'report', title: 'R2', content: 'two', status: 'draft', at: 2 }, { type: 'spec', title: 'S', content: 's', status: 'final', at: 3 }];
    expect(pickDeliverables(all, { last: 1, type: 'report', status: 'final' })).toBe('report · R1 (final)\none');
    expect(pickDeliverables(all, { last: 5, type: '', status: 'any' }).split('\n\n')).toHaveLength(3);
  });

  it('reads an item from what its source said of it, its conversation as the thread', () => {
    const item = { source: 'gmail', title: 'Invoice', author: 'ann@x.io', excerpt: 'Hi', tags: ['vip'], fields: { to: 'me@x.io', cc: 'you@x.io', labels: ['inbox'], attachment: true } } as unknown as FactoryItemRow;
    const v = itemVisit({ item, earlier: [], body: { text: 'Hi, the invoice.', html: null }, conversation: [{ from: 'ann@x.io', at: '2026-11-15T09:00:00.000Z', text: 'Hi' }] });
    expect(v.vars).toMatchObject({ 'item.to': 'me@x.io', 'item.cc': 'you@x.io', 'item.labels': 'inbox', 'item.attachments': 'yes', 'item.body': 'Hi, the invoice.', 'item.tags': 'vip' });
    expect(v.thread).toEqual(['ann@x.io (2026-11-15 09:00):\nHi']);
  });
});

describe('the TypeSafe client', () => {
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
  it('posts the request with the key as a bearer, and the long-context header only when asked', async () => {
    const fetchFn = vi.fn(async () => json({ model: 'jev-1.14.0', answers: { a: { type: 'noul', noul: 1 } }, usage: { input_tokens: 12 } }));
    const client = new TypeSafeApiClient(fetchFn as unknown as typeof fetch);
    const req = { model: 'jev-latest', state: 's', questions: {} };
    expect(await client.decide('KEY', req)).toEqual({ model: 'jev-1.14.0', answers: { a: { type: 'noul', noul: 1 } }, inputTokens: 12 });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe('https://api.typesafe.ai/v1/systemone'); expect(init.headers['Authorization']).toBe('Bearer KEY');
    expect(init.headers['TypeSafe-Danger-Zone-Long-Context']).toBeUndefined(); expect(JSON.parse(init.body as string)).toEqual(req);
    await client.decide('KEY', req, { long: true });
    expect((fetchFn.mock.calls[1] as unknown as [string, { headers: Record<string, string> }])[1].headers['TypeSafe-Danger-Zone-Long-Context']).toBe('true');
  });

  it('tells a refusal by its status, with what a rate limit said to wait, and never the key', async () => {
    const client = new TypeSafeApiClient((async () => json({ error: 'slow down' }, 429, { 'retry-after': '3' })) as unknown as typeof fetch);
    const err = await client.decide('SECRET-KEY', { model: 'm', state: 's', questions: {} }).catch((e) => e as JevApiError);
    expect(err).toBeInstanceOf(JevApiError); expect(err.status).toBe(429); expect(err.retryAfterMs).toBe(3000); expect(err.message).not.toContain('SECRET-KEY');
    const down = new TypeSafeApiClient((async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch);
    expect((await down.models('k').catch((e) => e as JevApiError)).status).toBe(0);
    expect(retryAfterMs('Sun, 15 Nov 2026 10:00:05 GMT', Date.parse('2026-11-15T10:00:00Z'))).toBe(5000);
    expect(retryAfterMs(null)).toBeNull();
  });

  it('lists the models a key may ask', async () => {
    const client = new TypeSafeApiClient((async () => json({ models: [{ name: 'jev-latest' }, { name: 'jev-preview' }, {}] })) as unknown as typeof fetch);
    expect(await client.models('k')).toEqual(['jev-latest', 'jev-preview']);
  });
});

describe('ManageJevConnectorUseCase', () => {
  function setup(models: () => Promise<string[]> = async () => ['jev-latest']) {
    let saved: JevConnection | null = null;
    const store = { get: vi.fn(async () => saved), save: vi.fn(async (c: JevConnection) => { saved = c; }), clear: vi.fn(async () => { saved = null; }) };
    const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
    return { useCase: new ManageJevConnectorUseCase(store, { models: vi.fn(models) }, logger), store, logger };
  }

  it('checks the key by listing the models, saves it, and never returns it', async () => {
    const { useCase, store } = setup();
    const status = await useCase.connect('  tsk-1234567890abcd  ');
    expect(store.save).toHaveBeenCalledWith(expect.objectContaining({ key: 'tsk-1234567890abcd', models: ['jev-latest'] }));
    expect(status).toMatchObject({ connected: true, keyHint: '…abcd', models: ['jev-latest'] });
    expect(JSON.stringify(status)).not.toContain('tsk-1234567890abcd');
    expect(await useCase.status()).toMatchObject({ connected: true });
    expect(await useCase.disconnect()).toEqual({ connected: false });
  });

  it('refuses a key Jev refuses, and saves nothing when Jev cannot be reached', async () => {
    const refused = setup(async () => { throw new JevApiError('Jev refused the key', 401); });
    await expect(refused.useCase.connect('tsk-1234567890abcd')).rejects.toMatchObject({ code: 'CONNECTOR_INVALID_TOKEN' });
    const away = setup(async () => { throw new JevApiError('Jev could not be reached', 0); });
    await expect(away.useCase.connect('tsk-1234567890abcd')).rejects.toMatchObject({ code: 'CONNECTOR_UPSTREAM_FAILED' });
    await expect(away.useCase.connect('short')).rejects.toMatchObject({ code: 'CONNECTOR_INVALID_TOKEN' });
    expect(refused.store.save).not.toHaveBeenCalled(); expect(away.store.save).not.toHaveBeenCalled();
  });
});
