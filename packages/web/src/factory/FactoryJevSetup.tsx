import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { useConnectorStore } from '../stores/connectorStore';
import { SectionHead } from './FactoryConsolePopup';
import { Card, Columns, FieldLabel, Hint, SizeField } from './FactoryMachineConsole';
import { CommitInput } from './FactoryMachinePopup';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { FIcon } from './icons';
import {
  DEFAULT_JEV_FALLBACK, DEFAULT_MIN_CONFIDENCE, JEV_MODELS, MAX_JEV_RULES, MAX_LEVELS, MAX_QUESTIONS, jevGap, jevName, jevOutcomes, normaliseJev, rulesFrom,
  type JevCond, type JevField, type JevOp, type JevQuestion, type JevQuestionType, type JevRule, type JevSpec,
} from './jev';
import { machineColour } from './stationConsole';
import type { MachineSpec, StationSpec } from './types';

type Patch = (patch: Partial<MachineSpec>) => void;

const TYPE_LABEL: Record<JevQuestionType, string> = { choice: 'Choice', noul: 'Yes or no', score: 'Score' };
/** What a rule can read of each kind of answer, in the words of the form. */
const FIELDS: Record<JevQuestionType, { value: JevField; label: string }[]> = {
  choice: [{ value: 'answer', label: 'answer' }, { value: 'prob', label: "the answer's probability" }, { value: 'confidence', label: 'confidence' }, { value: 'margin', label: 'margin over the next' }],
  noul: [{ value: 'p', label: 'probability of yes' }],
  score: [{ value: 'score', label: 'score (0 to 1)' }, { value: 'confidence', label: 'confidence' }],
};
const NUMBER_OPS: { value: JevOp; label: string }[] = [{ value: 'gte', label: '≥' }, { value: 'gt', label: '>' }, { value: 'lte', label: '≤' }, { value: 'lt', label: '<' }];
const VARIABLES = {
  ticket: ['number', 'title', 'description', 'type', 'priority', 'complexity', 'status', 'tags', 'repos', 'thread', 'deliverables'],
  item: ['source', 'title', 'author', 'excerpt', 'to', 'cc', 'labels', 'tags', 'attachments', 'body', 'conversation'],
};

/** A text of several lines, saved when it is left. */
function CommitArea({ id, label, value, rows = 2, placeholder, onCommit }: { id: string; label: string; value: string; rows?: number; placeholder?: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-[var(--theme-text-secondary)]">{label}</label>
      <textarea id={id} value={draft} rows={rows} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) onCommit(draft); }}
        className="w-full resize-y rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-3 py-1.5 text-sm text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-faint)] focus:border-[var(--mc)] focus:outline-none" />
    </div>
  );
}

/** A number from 0 to 1, saved when it is left. */
function UnitInput({ id, label, value, onCommit }: { id: string; label: string; value: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <Input id={id} aria-label={label} type="number" min={0} max={1} step={0.05} value={draft} className="w-20" onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const n = Number(draft); if (Number.isFinite(n) && n !== value) onCommit(Math.min(1, Math.max(0, n))); else setDraft(String(value)); }} />
  );
}

function QuestionCard({ q, i, onEdit, onRemove }: { q: JevQuestion; i: number; onEdit: (next: JevQuestion) => void; onRemove: () => void }) {
  const score = q.type === 'score', word = score ? 'level' : 'option';
  const opt = (j: number, part: Partial<JevQuestion['opts'][number]>) => onEdit({ ...q, opts: q.opts.map((o, k) => (k === j ? { ...o, ...part } : o)) });
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--theme-border)] p-2.5">
      <div className="flex items-end gap-2">
        <div className="w-32 flex-none"><CommitInput id={`jq-${i}-key`} label="Name" value={q.key} onCommit={(v) => { const key = jevName(v, 30); if (key) onEdit({ ...q, key }); }} /></div>
        <div className="min-w-0 flex-1">
          <Select id={`jq-${i}-type`} label="Answer" value={q.type} options={(Object.keys(TYPE_LABEL) as JevQuestionType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
            onChange={(e) => { const type = e.target.value as JevQuestionType; onEdit({ key: q.key, ins: q.ins, type, opts: type === 'noul' ? [] : q.opts.map((o) => ({ name: o.name, desc: o.desc })) }); }} />
        </div>
        <Button size="sm" variant="ghost" aria-label={`Remove the question ${q.key}`} onClick={onRemove}><FIcon name="trash" size={13} /></Button>
      </div>
      <CommitArea id={`jq-${i}-ins`} label="Question" value={q.ins} placeholder="What Jev is asked, in one sentence" onCommit={(ins) => onEdit({ ...q, ins })} />
      {q.type === 'noul' ? (
        <div className="grid grid-cols-1 gap-2 @min-[700px]:grid-cols-2">
          <CommitInput id={`jq-${i}-yes`} label="What counts as a yes (optional)" value={q.yes ?? ''} onCommit={(yes) => onEdit({ ...q, yes })} />
          <CommitInput id={`jq-${i}-no`} label="What counts as a no (optional)" value={q.no ?? ''} onCommit={(no) => onEdit({ ...q, no })} />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <FieldLabel>{score ? 'Levels, lowest first' : 'Options'}</FieldLabel>
          {q.opts.map((o, j) => (
            <div key={j} className="flex items-start gap-1.5">
              <div className="w-28 flex-none"><CommitInput id={`jq-${i}-o${j}`} label="" placeholder="name" value={o.name} onCommit={(v) => { const name = jevName(v); if (name) opt(j, { name }); }} /></div>
              <div className="min-w-0 flex-1"><CommitInput id={`jq-${i}-d${j}`} label="" placeholder={`What this ${word} means: Jev reads this`} value={o.desc} onCommit={(desc) => opt(j, { desc })} /></div>
              {score && <div className="w-24 flex-none"><CommitInput id={`jq-${i}-l${j}`} label="" placeholder="lane" value={o.to ?? ''} onCommit={(v) => opt(j, { to: jevName(v) || undefined })} /></div>}
              <Button size="sm" variant="ghost" aria-label={`Remove the ${word} ${o.name}`} onClick={() => onEdit({ ...q, opts: q.opts.filter((_, k) => k !== j) })}>×</Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={score && q.opts.length >= MAX_LEVELS} onClick={() => onEdit({ ...q, opts: [...q.opts, { name: `${word}-${q.opts.length + 1}`, desc: '' }] })}>Add {score ? 'a level' : 'an option'}</Button>
            {score && q.opts.some((o) => o.to) && (
              <span className="flex items-center gap-1.5 text-xs text-[var(--theme-text-muted)]">Under a confidence of
                <UnitInput id={`jq-${i}-min`} label="Confidence under which a score leaves by the fallback" value={q.minConfidence ?? DEFAULT_MIN_CONFIDENCE} onCommit={(minConfidence) => onEdit({ ...q, minConfidence })} />the fallback lane
              </span>
            )}
          </div>
          {score && <Hint>Jev reads the explanations, in this order, not the names. A level with a lane sends there the tickets whose score is nearest to it, when no rule took them.</Hint>}
        </div>
      )}
    </div>
  );
}

function CondRow({ c, id, questions, onEdit, onRemove }: { c: JevCond; id: string; questions: JevQuestion[]; onEdit: (next: JevCond) => void; onRemove: () => void }) {
  const q = questions.find((x) => x.key === c.q) ?? questions[0]!;
  const first = (question: JevQuestion): JevCond => (question.type === 'choice'
    ? { q: question.key, field: 'answer', op: 'is', values: question.opts[0] ? [question.opts[0].name] : [] }
    : { q: question.key, field: FIELDS[question.type][0]!.value, op: 'gte', n: 0.7 });
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Select id={`${id}-q`} aria-label="Question" value={q.key} options={questions.map((x) => ({ value: x.key, label: x.key }))} onChange={(e) => onEdit(first(questions.find((x) => x.key === e.target.value)!))} />
      <Select id={`${id}-f`} aria-label="What is read" value={c.field} options={FIELDS[q.type]}
        onChange={(e) => { const field = e.target.value as JevField; onEdit(field === 'answer' ? first(q) : { q: q.key, field, op: c.field === 'answer' ? 'gte' : c.op, n: c.n ?? 0.7 }); }} />
      {c.field === 'answer' ? (
        <>
          <Select id={`${id}-o`} aria-label="Comparison" value={c.op} options={[{ value: 'is', label: 'is' }, { value: 'is_not', label: 'is not' }]} onChange={(e) => onEdit({ ...c, op: e.target.value as JevOp })} />
          <Select id={`${id}-v`} aria-label="Option" value={c.values?.[0] ?? ''} options={q.opts.map((o) => ({ value: o.name, label: o.name }))} onChange={(e) => onEdit({ ...c, values: [e.target.value] })} />
        </>
      ) : (
        <>
          <Select id={`${id}-o`} aria-label="Comparison" value={c.op} options={NUMBER_OPS} onChange={(e) => onEdit({ ...c, op: e.target.value as JevOp })} />
          <UnitInput id={`${id}-n`} label="Value, from 0 to 1" value={c.n ?? 0.7} onCommit={(n) => onEdit({ ...c, n })} />
        </>
      )}
      <Button size="sm" variant="ghost" aria-label="Remove this condition" onClick={onRemove}>×</Button>
    </div>
  );
}

/**
 * A Jev station: the questions Jev is asked, the table that turns its answers into a lane, what Jev reads, and the
 * station's own settings. Every change goes through `normaliseJev`, as the server's check will, so the lanes shown
 * are the doors the floor will have.
 */
export function SetupJev({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const spec = m.jev ?? normaliseJev({}, m.name ?? ''), gap = jevGap(m.jev);
  const status = useConnectorStore((s) => s.jev), loadJev = useConnectorStore((s) => s.loadJev);
  const [editing, setEditing] = useState<'ticket' | 'item' | null>(null);
  useEffect(() => { void loadJev(); }, [loadJev]);

  const save = (next: JevSpec) => { const jev = normaliseJev(next, m.name ?? ''); onPatch({ jev, outcomes: jevOutcomes(jev) } as Partial<StationSpec>); };
  const question = (i: number, next: JevQuestion) => {
    const was = spec.questions[i]!.key;
    /* a renamed question keeps its conditions */
    const rules = next.key === was ? spec.rules : spec.rules.map((r) => ({ ...r, when: r.when.map((c) => (c.q === was ? { ...c, q: next.key } : c)) }));
    save({ ...spec, questions: spec.questions.map((q, j) => (j === i ? next : q)), rules });
  };
  const addQuestion = () => {
    let n = spec.questions.length + 1;
    while (spec.questions.some((q) => q.key === `q${n}`)) n++;
    save({ ...spec, questions: [...spec.questions, { key: `q${n}`, type: 'choice', ins: '', opts: [{ name: 'option-1', desc: '' }, { name: 'option-2', desc: '' }] }] });
  };
  const rule = (i: number, part: Partial<JevRule>) => save({ ...spec, rules: spec.rules.map((r, j) => (j === i ? { ...r, ...part } : r)) });
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= spec.rules.length) return; const rules = [...spec.rules]; [rules[i], rules[j]] = [rules[j]!, rules[i]!]; save({ ...spec, rules }); };
  const firstCond = (): JevCond | null => {
    const q = spec.questions[0];
    if (!q) return null;
    return q.type === 'choice' ? (q.opts[0] ? { q: q.key, field: 'answer', op: 'is', values: [q.opts[0].name] } : null) : { q: q.key, field: FIELDS[q.type][0]!.value, op: 'gte', n: 0.7 };
  };
  const models = [...new Set([spec.model, ...JEV_MODELS, ...(status?.connected ? status.models : [])])];
  const stamp = (k: keyof JevSpec['stamp'], on: boolean) => save({ ...spec, stamp: { ...spec.stamp, [k]: on } });
  const source = <K extends keyof JevSpec['sources']>(k: K, part: Partial<JevSpec['sources'][K]>) => save({ ...spec, sources: { ...spec.sources, [k]: { ...spec.sources[k], ...part } } });

  return (
    <Columns wide="left">
      <div className="flex min-w-0 flex-col gap-3">
        <Card>
          <SectionHead icon="jev">Questions</SectionHead>
          <Hint>Closed questions only: one option of a list, a yes or no, or a place along ordered levels. Jev answers each with how sure it is; the rules below decide the lane.</Hint>
          {gap && <Hint tone="warning">Not set up ({gap}): this station holds what it takes.</Hint>}
          {spec.questions.map((q, i) => (
            <QuestionCard key={`${i}:${q.type}`} q={q} i={i} onEdit={(next) => question(i, next)}
              onRemove={() => save({ ...spec, questions: spec.questions.filter((_, j) => j !== i) })} />
          ))}
          <div><Button size="sm" disabled={spec.questions.length >= MAX_QUESTIONS} onClick={addQuestion}>Add a question</Button></div>
        </Card>
        <Card>
          <SectionHead icon="dispatch">Rules, in order</SectionHead>
          <Hint>The first rule that holds names the lane. Jev never names one: it answers, this table decides. Confidence says how much one answer stands out from the others, not how likely it is.</Hint>
          {spec.rules.map((r, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-[var(--theme-border)] p-2.5">
              <div className="flex items-end gap-2">
                <span className="fx-display pb-2 font-mono text-[11px] text-[var(--theme-text-muted)]">{i + 1}</span>
                <div className="min-w-0 flex-1"><CommitInput id={`jr-${i}-to`} label="Lane" value={r.to} onCommit={(v) => { const to = jevName(v); if (to) rule(i, { to }); }} /></div>
                {r.when.length > 1 && (
                  <Select id={`jr-${i}-any`} aria-label="How the conditions combine" value={r.any ? 'any' : 'all'} options={[{ value: 'all', label: 'when all hold' }, { value: 'any', label: 'when any holds' }]}
                    onChange={(e) => rule(i, { any: e.target.value === 'any' })} />
                )}
                <Button size="sm" variant="ghost" aria-label="Earlier" disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
                <Button size="sm" variant="ghost" aria-label="Later" disabled={i === spec.rules.length - 1} onClick={() => move(i, 1)}>↓</Button>
                <Button size="sm" variant="ghost" aria-label="Remove this rule" onClick={() => save({ ...spec, rules: spec.rules.filter((_, j) => j !== i) })}><FIcon name="trash" size={13} /></Button>
              </div>
              {r.when.length === 0 && <Hint>No condition: it takes anything that reaches it.</Hint>}
              {r.when.map((c, j) => (
                <CondRow key={j} id={`jr-${i}-c${j}`} c={c} questions={spec.questions} onEdit={(next) => rule(i, { when: r.when.map((x, k) => (k === j ? next : x)) })}
                  onRemove={() => rule(i, { when: r.when.filter((_, k) => k !== j) })} />
              ))}
              <div><Button size="sm" variant="secondary" disabled={!firstCond()} onClick={() => { const c = firstCond(); if (c) rule(i, { when: [...r.when, c] }); }}>Add a condition</Button></div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={spec.rules.length >= MAX_JEV_RULES} onClick={() => save({ ...spec, rules: [...spec.rules, { when: [], to: `lane-${spec.rules.length + 1}` }] })}>Add a rule</Button>
            {spec.questions.filter((q) => q.type !== 'score').map((q) => {
              const more = rulesFrom(spec, q.key).length - spec.rules.length;
              if (more <= 0) return null;
              return q.type === 'choice' ? [
                <Button key={`${q.key}-all`} size="sm" variant="secondary" title={`Adds "${q.key} is <option>" → <option> for each option no rule covers yet`}
                  onClick={() => save({ ...spec, rules: rulesFrom(spec, q.key) })}>One lane per option of {q.key}</Button>,
                <Button key={`${q.key}-sure`} size="sm" variant="secondary" title={`The same, when ${q.key}'s confidence is at least ${DEFAULT_MIN_CONFIDENCE}: the rest goes to ${spec.fallback}`}
                  onClick={() => save({ ...spec, rules: rulesFrom(spec, q.key, DEFAULT_MIN_CONFIDENCE) })}>…only when sure</Button>,
              ] : (
                <Button key={q.key} size="sm" variant="secondary" title={`${q.key}-yes when yes is at least 0.7 likely, ${q.key}-no when at most 0.3`}
                  onClick={() => save({ ...spec, rules: rulesFrom(spec, q.key) })}>Yes and no lanes for {q.key}</Button>
              );
            })}
          </div>
          {spec.rules.length === 0 && spec.questions.some((q) => q.type === 'choice') && <Hint>Often each option is its own lane: the buttons above write those rules, to change afterwards.</Hint>}
          <CommitInput id="jev-fallback" label="Lane when no rule holds" value={spec.fallback} onCommit={(v) => save({ ...spec, fallback: jevName(v) || DEFAULT_JEV_FALLBACK })} />
          <Hint>Lanes: {jevOutcomes(spec).join(' · ')}. Each leaves through the arm that takes its outcome (Routing). An answer Jev is not sure of is not a failure: the ticket leaves by this lane, for a human to look at.</Hint>
        </Card>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <Card>
          <SectionHead icon="jev">Station</SectionHead>
          <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
          <div className="flex flex-col gap-1">
            <FieldLabel>Tag prefix</FieldLabel>
            <span className="font-mono text-xs">{spec.slug}</span>
            <Hint>Set once: its tags read {spec.slug}.{spec.questions[0]?.key ?? 'question'}:answer, whatever the station is named later.</Hint>
          </div>
          <Select id="jev-model" label="Model" value={spec.model} options={models.map((v) => ({ value: v, label: v }))} onChange={(e) => save({ ...spec, model: e.target.value })} />
          <Hint>jev-latest follows new versions; a numbered one keeps thresholds tuned on it meaning the same.</Hint>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={spec.long === true} onChange={(e) => save({ ...spec, long: e.target.checked })} className="mt-0.5 accent-[var(--theme-accent)]" />
            <span>Long context: up to 262k tokens instead of 32k. Past the limit the oldest thread messages are left out first.</span>
          </label>
          <div className="flex flex-col gap-1">
            <FieldLabel>Written on the ticket, as tags</FieldLabel>
            {([['answers', `the answers (${spec.slug}.${spec.questions[0]?.key ?? 'question'}:…)`], ['confidence', 'their confidence, from 0 to 100'], ['lane', `the lane (${spec.slug}.lane:…)`]] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={spec.stamp[k]} onChange={(e) => stamp(k, e.target.checked)} className="accent-[var(--theme-accent)]" />{label}
              </label>
            ))}
          </div>
          {status && !status.connected && (
            <Hint tone="warning">No Jev key: this station holds its tickets until one is saved in <Link to="/settings/connectors" className="underline">Settings › Connectors</Link>.</Hint>
          )}
          <SizeField m={m} onPatch={onPatch} />
        </Card>
        <Card>
          <SectionHead icon="edit">What Jev reads</SectionHead>
          {(['ticket', 'item'] as const).map((k) => (
            <div key={k} className="flex flex-col gap-1">
              <FieldLabel>{k === 'ticket' ? 'Of a ticket' : 'Of an item'}</FieldLabel>
              <button type="button" onClick={() => setEditing(k)} title="Open the editor"
                className="max-h-[120px] overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-3 py-2 text-left font-mono text-xs leading-relaxed hover:border-[var(--mc)]">{spec.state[k]}</button>
              <Hint>Variables: {VARIABLES[k].map((v) => `{{${k}.${v}}}`).join(' ')}</Hint>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <CommitInput id="jev-thread-last" label="Thread: last messages" value={String(spec.sources.thread.last)} onCommit={(v) => source('thread', { last: Number(v) })} />
            <Select id="jev-thread-who" label="From" value={spec.sources.thread.who} options={[{ value: 'all', label: 'anyone' }, { value: 'human', label: 'humans' }, { value: 'agent', label: 'agents' }]}
              onChange={(e) => source('thread', { who: e.target.value as JevSpec['sources']['thread']['who'] })} />
            <CommitInput id="jev-deliv-last" label="Deliverables: last" value={String(spec.sources.deliverables.last)} onCommit={(v) => source('deliverables', { last: Number(v) })} />
            <Select id="jev-deliv-status" label="Status" value={spec.sources.deliverables.status} options={[{ value: 'any', label: 'any' }, { value: 'draft', label: 'draft' }, { value: 'final', label: 'final' }]}
              onChange={(e) => source('deliverables', { status: e.target.value as JevSpec['sources']['deliverables']['status'] })} />
          </div>
          <CommitInput id="jev-deliv-type" label="Deliverables of type (empty: any)" value={spec.sources.deliverables.type} onCommit={(v) => source('deliverables', { type: v })} />
          {editing && <FactoryPromptEditor title={`${m.name || 'Jev'} · what Jev reads of ${editing === 'ticket' ? 'a ticket' : 'an item'}`} value={spec.state[editing]}
            onSave={(v) => save({ ...spec, state: { ...spec.state, [editing]: v } })} onClose={() => setEditing(null)} colour={machineColour(m)} />}
        </Card>
      </div>
    </Columns>
  );
}
