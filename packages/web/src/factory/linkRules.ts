/**
 * The conditions of arms and tolls on the links of a ticket (#842): its repositories, its pull requests as GitHub
 * reads them, its GitHub issues and its Slack messages. The engine decides (`conditions.ts` on the server, which this
 * mirrors); the page uses this to name them, to warn about ticks that cannot hold together, and to explain in a
 * ticket's popup why it went where it went.
 */
import type { ArmCondition, ArmField, FactoryTicketInfo, PrSnapshot } from './types';

export type Verdict = 'yes' | 'no' | 'unknown';
export const LINK_FIELDS: readonly ArmField[] = ['repo', 'pr', 'prcount', 'issue', 'slack'];
export const isLinkField = (f: ArmField): boolean => LINK_FIELDS.includes(f);
export const ANY_REPO = '*';
export const MERGE_UNKNOWN_MAX_MS = 120_000;

export type PrToken = 'open' | 'draft' | 'ready' | 'merged' | 'closed' | 'ci_passing' | 'ci_failing' | 'ci_running' | 'ci_none' | 'merge_clean' | 'merge_conflicting' | 'merge_behind' | 'merge_blocked';
/** The ticks of a pull request condition, in three rows: what each says in the editor (chip), and on the floor (pill). */
export const PR_GROUPS: { label: string; tokens: { value: PrToken; chip: string; pill: string }[] }[] = [
  { label: 'State', tokens: [
    { value: 'open', chip: 'open', pill: 'open' }, { value: 'draft', chip: 'draft', pill: 'draft' }, { value: 'ready', chip: 'ready for review', pill: 'ready' },
    { value: 'merged', chip: 'merged', pill: 'merged' }, { value: 'closed', chip: 'closed', pill: 'closed' },
  ] },
  { label: 'CI', tokens: [
    { value: 'ci_passing', chip: 'passing', pill: 'CI ✓' }, { value: 'ci_failing', chip: 'failing', pill: 'CI ✗' }, { value: 'ci_running', chip: 'running', pill: 'CI …' }, { value: 'ci_none', chip: 'no CI', pill: 'no CI' },
  ] },
  { label: 'Merge', tokens: [
    { value: 'merge_clean', chip: 'clean', pill: 'clean' }, { value: 'merge_conflicting', chip: 'conflicting', pill: 'conflict' }, { value: 'merge_behind', chip: 'behind base', pill: 'behind' }, { value: 'merge_blocked', chip: 'blocked', pill: 'blocked' },
  ] },
];
const TOKEN = new Map(PR_GROUPS.flatMap((g) => g.tokens.map((t) => [t.value as string, t])));
const chip = (v: string) => TOKEN.get(v)?.chip ?? v;
const pill = (v: string) => TOKEN.get(v)?.pill ?? v;

/** Pairs of ticks no pull request can have together: such a condition never holds (it is saved anyway). */
const EXCLUSIVE: string[][] = [
  ['open', 'merged', 'closed'], ['draft', 'ready'], ['draft', 'merged', 'closed'], ['ready', 'merged', 'closed'],
  ['ci_passing', 'ci_failing', 'ci_running', 'ci_none'], ['merge_clean', 'merge_conflicting', 'merge_behind', 'merge_blocked'],
  ['merged', 'ci_running'],
  ...['merge_clean', 'merge_conflicting', 'merge_behind', 'merge_blocked'].flatMap((m) => [['merged', m], ['closed', m]]),
];
/** The first two ticks of a condition that cannot hold together, or null. */
export function contradiction(values: readonly string[]): [string, string] | null {
  for (const set of EXCLUSIVE) { const on = set.filter((v) => values.includes(v)); if (on.length >= 2) return [chip(on[0]!), chip(on[1]!)]; }
  return null;
}

const shortRepo = (r: string) => (r === ANY_REPO ? 'any repo' : r.split('/').pop() ?? r);
const QUANT = { some: 'at least one PR', every: 'every PR', no: 'no PR' } as Record<string, string>;

/** A link condition in a sentence, for the editor's summary and the ticket's popup: "at least one PR open with CI failing". */
export function linkSentence(c: ArmCondition): string {
  const [a = '', b = ''] = c.values;
  switch (c.field) {
    case 'issue': return `GitHub issue ${c.op === 'is_not' ? 'is not linked' : 'is linked'}`;
    case 'slack': return `Slack message ${c.op === 'is_not' ? 'is not linked' : 'is linked'}`;
    case 'prcount': return `number of PRs ${c.op === 'between' ? `is between ${a} and ${b}` : c.op === 'gte' ? `is at least ${a}` : c.op === 'lte' ? `is at most ${a}` : `is ${a}`}`;
    case 'repo': {
      if (c.op.startsWith('count_')) return `number of repos ${c.op === 'count_gte' ? 'is at least' : c.op === 'count_lte' ? 'is at most' : 'is'} ${a}`;
      const names = c.values.map(shortRepo);
      const joined = c.op === 'any_of' ? names.join(' or ') : c.op === 'none_of' ? names.join(', nor ') : names.join(' and ');
      return `repository ${c.op === 'all_of' ? 'has all of' : c.op === 'exactly' ? 'has exactly' : c.op === 'none_of' ? 'has none of' : 'has any of'} ${joined}`;
    }
    case 'pr': return prSummary(c);
    default: return '';
  }
}
/** What a pull request condition asks, in plain words. */
export function prSummary(c: ArmCondition): string {
  const q = QUANT[c.op] ?? c.op;
  if (!c.values.length) return c.op === 'no' ? 'no PR linked' : `${q}, whatever its state`;
  const state = c.values.filter((v) => !v.startsWith('ci_') && !v.startsWith('merge_')).map(chip);
  const ci = c.values.filter((v) => v.startsWith('ci_')).map((v) => (v === 'ci_none' ? 'no CI' : `CI ${chip(v)}`));
  const merge = c.values.filter((v) => v.startsWith('merge_')).map((v) => (v === 'merge_behind' ? 'behind its base' : chip(v)));
  const rest = [...ci, ...merge];
  return `${q}${state.length ? ` ${state.join(' and ')}` : ''}${rest.length ? ` with ${rest.join(' and ')}` : ''}`;
}
/** The few characters a link condition writes on the arm's pill: `PR open · CI ✗`, `all PR merged`, `1–3 PR`. */
export function linkShort(c: ArmCondition): string {
  const [a = '', b = ''] = c.values;
  switch (c.field) {
    case 'issue': return c.op === 'is_not' ? 'no issue' : 'issue';
    case 'slack': return c.op === 'is_not' ? 'no slack' : 'slack';
    case 'prcount': return c.op === 'between' ? `${Math.min(+a, +b)}–${Math.max(+a, +b)} PR` : c.op === 'gte' ? `≥ ${a} PR` : c.op === 'lte' ? `≤ ${a} PR` : `${a} PR`;
    case 'repo': {
      if (c.op === 'count_is') return `repos = ${a}`;
      if (c.op === 'count_gte') return `repos ≥ ${a}`;
      if (c.op === 'count_lte') return `repos ≤ ${a}`;
      if (c.op === 'none_of' && c.values.includes(ANY_REPO)) return 'no repo';
      const names = c.values.map(shortRepo);
      return c.op === 'exactly' ? `repos = ${names.join('+')}` : c.op === 'all_of' ? `repos ${names.join('+')}` : c.op === 'none_of' ? `no repo ${names.join('|')}` : `repo ${names.join('|')}`;
    }
    case 'pr': {
      const ticks = c.values.map(pill).join(' · ');
      if (c.op === 'no') return ticks ? `no PR ${ticks}` : 'no PR';
      if (c.op === 'every') return `all PR${ticks ? ` ${ticks}` : ''}`;
      return `PR${ticks ? ` ${ticks}` : ''}`;
    }
    default: return '';
  }
}

// ---------- evaluation (mirrors the server's conditions.ts) ----------

function holdsRepo(c: ArmCondition, mine: string[]): boolean {
  const n = Number(c.values[0]);
  if (c.op === 'count_is') return mine.length === n;
  if (c.op === 'count_gte') return mine.length >= n;
  if (c.op === 'count_lte') return mine.length <= n;
  const any = c.values.includes(ANY_REPO), refs = c.values.filter((v) => v !== ANY_REPO).map((v) => v.toLowerCase());
  switch (c.op) {
    case 'any_of': return (any && mine.length > 0) || mine.some((r) => refs.includes(r));
    case 'all_of': return (!any || mine.length > 0) && refs.every((r) => mine.includes(r));
    case 'exactly': { const set = new Set(mine); return set.size === new Set(refs).size && refs.every((r) => set.has(r)); }
    case 'none_of': return any ? mine.length === 0 : !mine.some((r) => refs.includes(r));
    default: return false;
  }
}
function tokenHolds(t: string, pr: PrSnapshot): boolean | null {
  const open = pr.state === 'OPEN';
  switch (t) {
    case 'open': return open;
    case 'draft': return open && pr.isDraft;
    case 'ready': return open && !pr.isDraft;
    case 'merged': return pr.state === 'MERGED';
    case 'closed': return pr.state === 'CLOSED';
    case 'ci_passing': return pr.ciStatus === 'passed';
    case 'ci_failing': return pr.ciStatus === 'failed';
    case 'ci_running': return pr.ciStatus === 'running';
    case 'ci_none': return pr.ciStatus === 'none';
  }
  if (!open) return false;
  const m = pr.mergeable, s = pr.mergeStateStatus;
  if (m === undefined || s === undefined || m === 'UNKNOWN' || s === 'UNKNOWN') return t === 'merge_conflicting' && (m === 'CONFLICTING' || s === 'DIRTY') ? true : null;
  switch (t) {
    case 'merge_clean': return m === 'MERGEABLE' && ['CLEAN', 'HAS_HOOKS', 'UNSTABLE', 'DRAFT'].includes(s);
    case 'merge_conflicting': return m === 'CONFLICTING' || s === 'DIRTY';
    case 'merge_behind': return s === 'BEHIND';
    case 'merge_blocked': return s === 'BLOCKED';
    default: return false;
  }
}
export const mergeTimedOut = (pr: PrSnapshot, now: number): boolean => !!pr.unknownSince && now - Date.parse(pr.unknownSince) > MERGE_UNKNOWN_MAX_MS;
function prMatches(tokens: readonly string[], pr: PrSnapshot, now: number): Verdict | 'error' {
  let unknown = false;
  for (const t of tokens) { const v = tokenHolds(t, pr); if (v === false) return 'no'; if (v === null) unknown = true; }
  if (!unknown) return 'yes';
  return mergeTimedOut(pr, now) ? 'error' : 'unknown';
}
const countHolds = (c: ArmCondition, n: number): boolean => {
  const a = Number(c.values[0]), b = Number(c.values[1]);
  return c.op === 'is' ? n === a : c.op === 'gte' ? n >= a : c.op === 'lte' ? n <= a : c.op === 'between' ? n >= Math.min(a, b) && n <= Math.max(a, b) : false;
};

/** Whether a link condition holds: yes, no, or not known yet (GitHub has not answered, or computes a merge state). */
export function evaluateLink(c: ArmCondition, info: FactoryTicketInfo | null, now = Date.now()): Verdict {
  if (c.field === 'repo') return holdsRepo(c, (info?.repos ?? []).map((r) => r.toLowerCase())) ? 'yes' : 'no';
  if (c.field === 'issue') return ((info?.links?.issues ?? 0) > 0) !== (c.op === 'is_not') ? 'yes' : 'no';
  if (c.field === 'slack') return ((info?.links?.slack ?? 0) > 0) !== (c.op === 'is_not') ? 'yes' : 'no';
  const refs = info?.links?.prs ?? [];
  if (!refs.length) return c.field === 'prcount' ? (countHolds(c, 0) ? 'yes' : 'no') : c.op === 'no' ? 'yes' : 'no';
  const gh = info?.github;
  if (!gh || gh.status === 'pending') return 'unknown';
  if (gh.status === 'error') return 'no';
  if (c.field === 'prcount') return countHolds(c, gh.prs.filter((p) => p.state === 'OPEN').length) ? 'yes' : 'no';
  const v = gh.prs.map((p) => prMatches(c.values, p, now));
  if (c.op === 'some') return v.includes('yes') ? 'yes' : v.includes('error') ? 'no' : v.includes('unknown') ? 'unknown' : 'no';
  if (c.op === 'every') return !gh.prs.length || v.includes('no') || v.includes('error') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes';
  return v.includes('yes') || v.includes('error') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes';
}

/** Why a link condition holds or not on a ticket, in a few words, for its popup. */
export function linkReason(c: ArmCondition, info: FactoryTicketInfo | null, now = Date.now()): string {
  const v = evaluateLink(c, info, now), gh = info?.github, refs = info?.links?.prs ?? [];
  if (c.field !== 'pr' && c.field !== 'prcount') return v === 'yes' ? 'holds' : 'does not hold';
  if (!refs.length) return c.field === 'pr' && c.op !== 'no' ? 'the ticket has no PR' : v === 'yes' ? 'holds' : 'does not hold';
  if (v === 'unknown') return 'not known yet: waiting for GitHub';
  if (gh?.status === 'error') return 'GitHub unavailable: does not hold';
  if (c.field === 'prcount') return v === 'yes' ? 'holds' : 'does not hold';
  const hit = gh?.prs.find((p) => prMatches(c.values, p, now) === 'yes');
  if (c.op === 'some') return hit ? `holds on #${hit.number}` : 'no PR matches';
  if (c.op === 'every') return v === 'yes' ? 'every PR matches' : 'not every PR matches';
  return hit ? `#${hit.number} matches` : 'no PR matches';
}
