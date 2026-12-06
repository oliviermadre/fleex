/**
 * A Jev station (see `docs/factory/jev-station.md`): it asks Jev closed questions about a ticket or an item, and its
 * own table turns the answers into a lane. Jev never names an arm: a lane is an outcome, as for a dispatch station.
 *
 * Three kinds of question. A choice: one option of a list, with a probability for each. A yes/no ("noul"): the
 * probability of yes. A score: a position along ordered levels, which may fall between two of them.
 *
 * Mirrors the server's `factory/jev.ts`, so the lanes, the gap and the routing are right before the floor is saved.
 *
 * Pure functions: the layout check normalises with them, the runner builds the request and reads the answer with
 * them, the page (which has its own copy of the routing) shows what they would do.
 */
import { QUESTION_OUTCOME } from './types';

export type JevQuestionType = 'choice' | 'noul' | 'score';
/** An option of a choice, or a level of a score. `desc` is what Jev reads; a level may name the lane it leaves by. */
export interface JevOption { name: string; desc: string; to?: string }
export interface JevQuestion {
  /** Its name in rules and in tags (`tri.kind`). */
  key: string;
  type: JevQuestionType;
  /** The question asked. */
  ins: string;
  /** Options (choice) or levels, lowest first (score). Empty for a yes/no. */
  opts: JevOption[];
  /** A yes/no: what counts as a yes, and as a no. Optional. */
  yes?: string; no?: string;
  /** A score whose levels have lanes: under this confidence the ticket leaves by the fallback. */
  minConfidence?: number;
}
export type JevField = 'answer' | 'prob' | 'confidence' | 'margin' | 'p' | 'score';
export type JevOp = 'is' | 'is_not' | 'lt' | 'lte' | 'gt' | 'gte';
/** One condition of a rule: `answer` is compared to names (`values`), the others to a number from 0 to 1 (`n`). */
export interface JevCond { q: string; field: JevField; op: JevOp; values?: string[]; n?: number }
export interface JevRule { when: JevCond[]; any?: boolean; to: string }
export interface JevSources {
  thread: { last: number; who: 'all' | 'human' | 'agent' };
  deliverables: { last: number; type: string; status: 'any' | 'draft' | 'final' };
}
export interface JevSpec {
  /** Unique on the floor, set once: the prefix of every tag the station writes. */
  slug: string;
  model: string;
  long?: boolean;
  state: { ticket: string; item: string };
  sources: JevSources;
  questions: JevQuestion[];
  rules: JevRule[];
  fallback: string;
  stamp: { answers: boolean; confidence: boolean; lane: boolean };
}

export type JevAnswer =
  | { type: 'choice'; answer: string; prob: number; confidence: number; margin: number; probs: Record<string, number> }
  | { type: 'noul'; p: number }
  /** `score` is brought to 0–1, `raw` is Jev's own (0 to the last level number), `level` the nearest level. */
  | { type: 'score'; score: number; raw: number; level: number; confidence: number; probs: number[] };
/** What a visit concluded, kept with its run. `rule` is the rule's index, -1 for the fallback, -2 for a score's level. */
export interface JevVerdict {
  model: string;
  answers: Record<string, JevAnswer>;
  lane: string; rule: number; by?: { q: string; level: string };
  /** Input tokens Jev counted, and whether the content had to be cut to fit. */
  tokens: number; cut: boolean;
}

export const DEFAULT_JEV_FALLBACK = 'unsure';
export const DEFAULT_MIN_CONFIDENCE = 0.3;
export const MAX_QUESTIONS = 12, MAX_CHOICE_OPTIONS = 255, MAX_LEVELS = 10, MAX_JEV_RULES = 24;
export const JEV_MODELS = ['jev-latest', 'jev-1.14.0', 'jev-1.13.0'] as const;
export const DEFAULT_TEMPLATES = {
  ticket: 'Ticket #{{ticket.number}} · {{ticket.title}}\nType: {{ticket.type}} · Tags: {{ticket.tags}}\n\n{{ticket.description}}',
  item: '{{item.source}} from {{item.author}} · {{item.title}}\nTo: {{item.to}} · Cc: {{item.cc}}\nAttachments: {{item.attachments}}\n\n{{item.conversation}}',
};
/** Characters of content a request may carry: about three a token, under the 32k (long: 262k) a question may read. */
export const stateLimit = (long: boolean | undefined): number => (long ? 250_000 : 28_000) * 3;

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** A name as tags and lanes are written: lower case, dashes, nothing else. */
export const jevName = (v: unknown, max = 40): string =>
  text(v, 200).toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '').slice(0, max);
const lane = (v: unknown): string => { const l = jevName(v); return l && l !== QUESTION_OUTCOME ? l : ''; };
const unit = (v: unknown, fallback: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback; };
const NUMERIC: Record<JevQuestionType, JevField[]> = { choice: ['prob', 'confidence', 'margin'], noul: ['p'], score: ['score', 'confidence'] };

function normaliseQuestion(raw: unknown, taken: Set<string>): JevQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<JevQuestion>, key = jevName(r.key, 30);
  const type: JevQuestionType = r.type === 'noul' || r.type === 'score' ? r.type : 'choice';
  if (!key || taken.has(key)) return null;
  taken.add(key);
  const names = new Set<string>(), opts: JevOption[] = [];
  for (const o of type === 'noul' ? [] : Array.isArray(r.opts) ? r.opts : []) {
    const name = jevName((o as JevOption | null)?.name);
    if (!name || names.has(name)) continue;
    names.add(name);
    const to = type === 'score' ? lane((o as JevOption).to) : '';
    opts.push({ name, desc: text((o as JevOption).desc, 600), ...(to ? { to } : {}) });
  }
  const yes = type === 'noul' ? text(r.yes, 400) : '', no = type === 'noul' ? text(r.no, 400) : '';
  return {
    key, type, ins: text(r.ins, 2000), opts: opts.slice(0, type === 'score' ? MAX_LEVELS : MAX_CHOICE_OPTIONS),
    ...(yes ? { yes } : {}), ...(no ? { no } : {}),
    ...(type === 'score' && opts.some((o) => o.to) ? { minConfidence: unit(r.minConfidence, DEFAULT_MIN_CONFIDENCE) } : {}),
  };
}

function normaliseCond(raw: unknown, questions: readonly JevQuestion[]): JevCond | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<JevCond>, q = questions.find((x) => x.key === r.q);
  if (!q) return null;
  if (q.type === 'choice' && r.field === 'answer') {
    const names = new Set(q.opts.map((o) => o.name)), values = [...new Set((Array.isArray(r.values) ? r.values : []).map((v) => jevName(v)).filter((v) => names.has(v)))];
    return values.length ? { q: q.key, field: 'answer', op: r.op === 'is_not' ? 'is_not' : 'is', values } : null;
  }
  if (!NUMERIC[q.type].includes(r.field as JevField)) return null;
  const op: JevOp = r.op === 'lt' || r.op === 'lte' || r.op === 'gt' ? r.op : 'gte';
  return { q: q.key, field: r.field as JevField, op, n: unit(r.n, 0.7) };
}

/** Keep of a Jev spec what can be asked and evaluated. `name` and `taken` give a slug to a station that has none yet. */
export function normaliseJev(raw: unknown, name = '', taken: ReadonlySet<string> = new Set()): JevSpec {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<JevSpec>;
  const keys = new Set<string>(), questions: JevQuestion[] = [];
  for (const q of Array.isArray(r.questions) ? r.questions : []) { const n = normaliseQuestion(q, keys); if (n) questions.push(n); }
  const rules: JevRule[] = [];
  for (const rule of Array.isArray(r.rules) ? r.rules : []) {
    const to = lane((rule as JevRule | null)?.to);
    if (!to) continue;
    const when = (Array.isArray((rule as JevRule).when) ? (rule as JevRule).when : []).map((c) => normaliseCond(c, questions)).filter((c): c is JevCond => c !== null);
    rules.push({ when, ...((rule as JevRule).any === true && when.length > 1 ? { any: true } : {}), to });
  }
  let slug = jevName(r.slug, 24);
  if (!slug) { const base = jevName(name, 20) || 'jev'; slug = base; for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`; }
  const src = (r.sources ?? {}) as Partial<JevSources>, th = src.thread, dl = src.deliverables;
  const count = (v: unknown, fallback: number): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(200, n) : fallback; };
  return {
    slug, model: text(r.model, 60) || 'jev-latest', ...(r.long === true ? { long: true } : {}),
    state: { ticket: typeof r.state?.ticket === 'string' && r.state.ticket.trim() ? r.state.ticket.slice(0, 20_000) : DEFAULT_TEMPLATES.ticket, item: typeof r.state?.item === 'string' && r.state.item.trim() ? r.state.item.slice(0, 20_000) : DEFAULT_TEMPLATES.item },
    sources: {
      thread: { last: count(th?.last, 5), who: th?.who === 'human' || th?.who === 'agent' ? th.who : 'all' },
      deliverables: { last: count(dl?.last, 1), type: text(dl?.type, 60), status: dl?.status === 'draft' || dl?.status === 'final' ? dl.status : 'any' },
    },
    questions: questions.slice(0, MAX_QUESTIONS), rules: rules.slice(0, MAX_JEV_RULES),
    fallback: lane(r.fallback) || DEFAULT_JEV_FALLBACK,
    stamp: { answers: r.stamp?.answers !== false, confidence: r.stamp?.confidence === true, lane: r.stamp?.lane === true },
  };
}

/** The score questions that route by themselves: at least one level names a lane. */
export const routingScores = (spec: JevSpec): JevQuestion[] => spec.questions.filter((q) => q.type === 'score' && q.opts.some((o) => o.to));

/** Its ways out: the lanes of its rules, then those of its score levels, then the fallback. */
export function jevOutcomes(spec: JevSpec): string[] {
  return [...new Set([...spec.rules.map((r) => r.to), ...routingScores(spec).flatMap((q) => q.opts.map((o) => o.to ?? '').filter(Boolean)), spec.fallback])];
}

/** What a Jev station lacks to ask anything, in a few words; null when it has it. */
export function jevGap(spec: JevSpec | undefined): string | null {
  if (!spec?.questions.length) return 'no question';
  const q = spec.questions.find((x) => !x.ins || (x.type !== 'noul' && x.opts.length < 2));
  if (q) return !q.ins ? `question "${q.key}" asks nothing` : `question "${q.key}" needs two ${q.type === 'score' ? 'levels' : 'options'}`;
  return spec.rules.length || routingScores(spec).length ? null : 'no rule';
}

/** Fill a template: `{{ticket.title}}` becomes the variable's value, an unknown variable nothing. */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z]+\.[a-z]+)\s*\}\}/gi, (_, k: string) => vars[k.toLowerCase()] ?? '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * What Jev reads. `thread` is the conversation, oldest first, each message a block: when the whole does not fit, the
 * oldest are left out first, then the text is cut. `cut` says that something was left out.
 */
export function buildState(template: string, vars: Record<string, string>, threadVar: string | null, thread: readonly string[], limit: number): { state: string; cut: boolean } {
  let kept = [...thread], cut = false;
  const render = () => renderTemplate(template, threadVar ? { ...vars, [threadVar]: kept.join('\n\n') } : vars);
  let state = render();
  while (state.length > limit && kept.length > 1) { kept = kept.slice(1); cut = true; state = render(); }
  if (state.length > limit) { state = state.slice(0, limit); cut = true; }
  return { state, cut };
}

/** The questions as the API takes them, by key. */
export function buildQuestions(spec: JevSpec): Record<string, { type: JevQuestionType; instructions: string; criteria?: unknown }> {
  const out: Record<string, { type: JevQuestionType; instructions: string; criteria?: unknown }> = {};
  for (const q of spec.questions) {
    if (q.type === 'choice') out[q.key] = { type: 'choice', instructions: q.ins, criteria: Object.fromEntries(q.opts.map((o) => [o.name, o.desc || null])) };
    else if (q.type === 'score') out[q.key] = { type: 'score', instructions: q.ins, criteria: q.opts.map((o) => o.desc || o.name) };
    else out[q.key] = { type: 'noul', instructions: q.ins, ...(q.yes && q.no ? { criteria: { true: q.yes, false: q.no } } : {}) };
  }
  return out;
}

const prob = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0; };
const round = (n: number): number => Math.round(n * 1000) / 1000;

/** Jev's answers as the station reads them. Throws when one is missing or is not what was asked: nothing is routed on a guess. */
export function readAnswers(spec: JevSpec, raw: unknown): Record<string, JevAnswer> {
  const answers = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>, out: Record<string, JevAnswer> = {};
  for (const q of spec.questions) {
    const a = answers[q.key];
    if (!a || a['type'] !== q.type) throw new Error(`Jev gave no ${q.type} answer to "${q.key}"`);
    if (q.type === 'noul') { out[q.key] = { type: 'noul', p: round(prob(a['noul'])) }; continue; }
    const p = (a['probabilities'] && typeof a['probabilities'] === 'object' ? a['probabilities'] : {}) as Record<string, unknown>;
    if (q.type === 'choice') {
      const answer = String(a['choice'] ?? '');
      if (!q.opts.some((o) => o.name === answer)) throw new Error(`Jev answered "${answer}" to "${q.key}", which is not one of its options`);
      const probs = Object.fromEntries(q.opts.map((o) => [o.name, round(prob(p[o.name]))]));
      const next = Math.max(0, ...q.opts.filter((o) => o.name !== answer).map((o) => probs[o.name] ?? 0));
      out[q.key] = { type: 'choice', answer, prob: probs[answer] ?? 0, confidence: round(prob(a['confidence'])), margin: round(Math.max(0, (probs[answer] ?? 0) - next)), probs };
    } else {
      const top = q.opts.length - 1, raw = Math.min(top, Math.max(0, Number(a['score']) || 0));
      out[q.key] = { type: 'score', raw: round(raw), score: round(top > 0 ? raw / top : 0), level: Math.round(raw), confidence: round(prob(a['confidence'])), probs: q.opts.map((_, i) => round(prob(p[String(i)]))) };
    }
  }
  return out;
}

/** Whether one condition holds on the answers. A question with no answer holds nothing. */
export function jevHolds(c: JevCond, answers: Record<string, JevAnswer>): boolean {
  const a = answers[c.q];
  if (!a) return false;
  if (c.field === 'answer') { const inn = a.type === 'choice' && (c.values ?? []).includes(a.answer); return c.op === 'is_not' ? a.type === 'choice' && !inn : inn; }
  const x = (a as unknown as Record<string, unknown>)[c.field], y = c.n ?? 0;
  if (typeof x !== 'number') return false;
  return c.op === 'lt' ? x < y : c.op === 'lte' ? x <= y : c.op === 'gt' ? x > y : x >= y;
}

/**
 * Where the answers send the ticket: the first rule that holds; else, for a score whose levels have lanes, the lane of
 * its nearest level (the fallback under its confidence floor); else the fallback.
 */
export function jevRoute(spec: JevSpec, answers: Record<string, JevAnswer>): { lane: string; rule: number; by?: { q: string; level: string } } {
  const i = spec.rules.findIndex((r) => !r.when.length || (r.any ? r.when.some((c) => jevHolds(c, answers)) : r.when.every((c) => jevHolds(c, answers))));
  if (i >= 0) return { lane: spec.rules[i]!.to, rule: i };
  for (const q of routingScores(spec)) {
    const a = answers[q.key];
    if (!a || a.type !== 'score') continue;
    if (a.confidence < (q.minConfidence ?? DEFAULT_MIN_CONFIDENCE)) return { lane: spec.fallback, rule: -1 };
    const level = q.opts[a.level];
    if (level?.to) return { lane: level.to, rule: -2, by: { q: q.key, level: level.name } };
  }
  return { lane: spec.fallback, rule: -1 };
}

const pct = (n: number): number => Math.round(n * 100);
/** The `key:value` tags a visit writes, each replacing what its key had. */
export function jevTags(spec: JevSpec, answers: Record<string, JevAnswer>, laneOut: string): string[] {
  const tags: string[] = [];
  for (const q of spec.questions) {
    const a = answers[q.key];
    if (!a) continue;
    if (spec.stamp.answers) tags.push(`${spec.slug}.${q.key}:${a.type === 'choice' ? a.answer : a.type === 'noul' ? pct(a.p) : pct(a.score)}`);
    if (spec.stamp.confidence && a.type !== 'noul') tags.push(`${spec.slug}.${q.key}-conf:${pct(a.confidence)}`);
  }
  if (spec.stamp.lane) tags.push(`${spec.slug}.lane:${laneOut}`);
  return tags;
}

const two = (n: number): string => n.toFixed(2);
const OP_WORD: Record<JevOp, string> = { is: 'is', is_not: 'is not', lt: '<', lte: '≤', gt: '>', gte: '≥' };
export const describeJevCond = (c: JevCond): string => (c.field === 'answer' ? `${c.q} ${OP_WORD[c.op]} ${(c.values ?? []).join(' or ')}` : `${c.q}.${c.field} ${OP_WORD[c.op]} ${two(c.n ?? 0)}`);
/** One answer in a few words: "kind = bug (0.84)", "ready = 0.88", "effort = medium (2.40 / 4, 0.61)". */
export function describeAnswer(q: JevQuestion, a: JevAnswer): string {
  if (a.type === 'choice') return `${q.key} = ${a.answer} (${two(a.prob)})`;
  if (a.type === 'noul') return `${q.key} = ${two(a.p)}`;
  return `${q.key} = ${q.opts[a.level]?.name ?? a.level} (${two(a.raw)} / ${q.opts.length - 1}, ${two(a.confidence)})`;
}
/** Why the ticket went where it went, in one line, for its thread. */
export function describeVerdict(spec: JevSpec, v: Pick<JevVerdict, 'answers' | 'rule' | 'by' | 'cut'>): string {
  const rule = spec.rules[v.rule];
  const why = v.rule === -2 && v.by ? `nearest level of ${v.by.q}: ${v.by.level}`
    : rule ? `rule ${v.rule + 1}${rule.when.length ? `: ${rule.when.map(describeJevCond).join(rule.any ? ' or ' : ', ')}` : ' (anything)'}`
    : 'no rule held: fallback';
  const said = spec.questions.map((q) => (v.answers[q.key] ? describeAnswer(q, v.answers[q.key]!) : '')).filter(Boolean).join(' · ');
  return `${why} · ${said}${v.cut ? ' · the content was cut to fit' : ''}`;
}

/** What a Jev station asks, in a few words: under its name on the floor. */
export const jevSummary = (spec: JevSpec | undefined): string => {
  const n = spec?.questions.length ?? 0;
  return n ? `${n} question${n > 1 ? 's' : ''}` : 'no question yet';
};

/** A station to start from: what kind of ticket it is, and whether it can be worked on as it is. */
export const JEV_STARTER: Partial<JevSpec> = {
  questions: [
    { key: 'kind', type: 'choice', ins: 'What kind of request is this?', opts: [
      { name: 'bug', desc: 'Something that worked, or should work, does not.' },
      { name: 'feature', desc: 'Something new is asked for.' },
      { name: 'question', desc: 'Someone asks how something works; nothing has to change.' },
    ] },
    { key: 'clear', type: 'noul', ins: 'Is the request clear enough to start work without asking anything?', opts: [] },
  ],
  rules: [
    { when: [{ q: 'clear', field: 'p', op: 'lt', n: 0.3 }], to: 'clarify' },
    { when: [{ q: 'kind', field: 'answer', op: 'is', values: ['bug'] }, { q: 'kind', field: 'confidence', op: 'gte', n: 0.3 }], to: 'bug' },
    { when: [{ q: 'kind', field: 'answer', op: 'is', values: ['feature'] }, { q: 'kind', field: 'confidence', op: 'gte', n: 0.3 }], to: 'feature' },
  ],
};

/**
 * Rules made from a question, appended to the table, for what no rule already covers: a choice gives one lane per
 * option ("kind is bug" → bug), only above `sure` confidence when given; a yes/no gives `<key>-yes` above 0.7 and
 * `<key>-no` under 0.3. A score's levels name their lanes themselves.
 */
export function rulesFrom(spec: JevSpec, key: string, sure?: number): JevRule[] {
  const q = spec.questions.find((x) => x.key === key);
  if (!q) return spec.rules;
  const has = (to: string) => spec.rules.some((r) => r.to === to);
  const made: JevRule[] = q.type === 'choice'
    ? q.opts.filter((o) => !spec.rules.some((r) => r.when.some((c) => c.q === key && c.field === 'answer' && c.op === 'is' && (c.values ?? []).includes(o.name))))
      .map((o) => ({ when: [{ q: key, field: 'answer' as const, op: 'is' as const, values: [o.name] }, ...(sure !== undefined ? [{ q: key, field: 'confidence' as const, op: 'gte' as const, n: sure }] : [])], to: o.name }))
    : q.type === 'noul'
      ? [{ when: [{ q: key, field: 'p' as const, op: 'gte' as const, n: 0.7 }], to: `${key}-yes` }, { when: [{ q: key, field: 'p' as const, op: 'lte' as const, n: 0.3 }], to: `${key}-no` }].filter((r) => !has(r.to))
      : [];
  return [...spec.rules, ...made].slice(0, MAX_JEV_RULES);
}
