import { SOURCE_COLORS } from './items';
import type { GithubIntakeSpec, GithubIntakeView, GithubLogRow, GithubProject } from './types';

/**
 * A GitHub Intake, as the page needs it (#864): how often it pulls, what its dock says of itself, what a line of its
 * log says, whether an import may go ahead, and what saving a new project changes. Pure: the popup and the floor
 * both read it.
 */

/** Its colour on the floor: GitHub's, monochrome (the GitHub intake's own). */
export const GITHUB_COLOR = SOURCE_COLORS.github;

/** How often it pulls: the choices of "Pulls every", and the one a new station gets. */
export const PULL_INTERVALS: readonly { sec: number; label: string }[] = [
  { sec: 60, label: '1 min' }, { sec: 300, label: '5 min' }, { sec: 900, label: '15 min' }, { sec: 1800, label: '30 min' }, { sec: 3600, label: '1 h' },
];
export const DEFAULT_EVERY_SEC = 300;
/** A stored interval, or the default when it is none of the choices. */
export const everyOf = (sec: number | undefined): number => (PULL_INTERVALS.some((o) => o.sec === sec) ? sec! : DEFAULT_EVERY_SEC);

/** `ODYS-TRAVEL / SaaS (#3)` */
export const projectLabel = (p: GithubProject): string => `${p.owner} / ${p.title} (#${p.number})`;
export const sameProject = (a: GithubProject | undefined, b: GithubProject | undefined): boolean =>
  (!a && !b) || (!!a && !!b && a.ownerType === b.ownerType && a.owner.toLowerCase() === b.owner.toLowerCase() && a.number === b.number);

/** `just now`, `4 min ago`, `2 h ago`, `3 d ago`. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86_400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86_400)} d ago`;
}
/** `14:26` */
export const clock = (iso: string): string => { const d = new Date(iso), p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}`; };

export type GithubBadge = 'Not set up' | 'Paused' | 'Pull failed' | 'Rate limited' | 'Importing';
/** What the dock says of itself, on the floor and on its console's plate. */
export interface GithubDockState {
  /** No project, or never started: nothing is pulled. */
  unset: boolean;
  paused: boolean;
  failed: boolean;
  limited: boolean;
  pulling: boolean;
  importing: { done: number; total: number } | null;
  badges: GithubBadge[];
  /** `Pulling…`, `Last pull 2 min ago`, `Not pulled yet`. */
  line: string;
  created: number;
  skipped: number;
}
export function githubDock(m: Pick<GithubIntakeSpec, 'project' | 'off'>, v: GithubIntakeView | null | undefined, now = Date.now()): GithubDockState {
  /* before the server says (an older one), a station with a project is not called unset: the badge would send someone to set it up again */
  const unset = !m.project || (!!v && !v.started);
  const paused = !unset && m.off === true;
  const limited = !!v?.rateLimitedUntil && Date.parse(v.rateLimitedUntil) > now;
  const failed = !unset && !limited && v?.lastPullOk === false;
  const importing = v?.import ? { done: v.import.done, total: v.import.total } : null;
  const pulling = !!v?.pulling;
  const badges: GithubBadge[] = [];
  if (unset) badges.push('Not set up');
  if (paused) badges.push('Paused');
  if (failed) badges.push('Pull failed');
  if (limited) badges.push('Rate limited');
  if (importing) badges.push('Importing');
  const line = pulling ? 'Pulling…' : v?.lastPullAt ? `Last pull ${ago(v.lastPullAt, now)}` : 'Not pulled yet';
  return { unset, paused, failed, limited, pulling, importing, badges, line, created: v?.created24h ?? 0, skipped: v?.skipped24h ?? 0 };
}

/** What an import of what matches now does, from the server's preview: nothing to import, go, ask first, or refuse. */
export type ImportDecision =
  | { kind: 'none' }
  | { kind: 'direct'; n: number }
  | { kind: 'confirm'; n: number; withTicket: number }
  | { kind: 'refused'; n: number };
export function importDecision(p: { withoutTicket: number; withTicket: number; confirmAt?: number; limit?: number }): ImportDecision {
  const n = p.withoutTicket, confirmAt = p.confirmAt ?? 25, limit = p.limit ?? 500;
  if (n <= 0) return { kind: 'none' };
  if (n > limit) return { kind: 'refused', n };
  if (n >= confirmAt) return { kind: 'confirm', n, withTicket: p.withTicket };
  return { kind: 'direct', n };
}

/** `1 240` */
export const count = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

/** The line under the filter: what it matches now, or that there is none. */
export const matchText = (filter: string, n: number): string =>
  filter.trim() ? `${plural(n, 'issue')} match${n === 1 ? 'es' : ''} the filter right now` : `No filter: all project issues (${plural(n, 'issue')})`;

/** A filter cut round the part the server cannot apply (`[start, end)`), to highlight it. */
export function cut(filter: string, start: number, end: number): [string, string, string] {
  const a = Math.max(0, Math.min(filter.length, start)), b = Math.max(a, Math.min(filter.length, end));
  return [filter.slice(0, a), filter.slice(a, b), filter.slice(b)];
}

/** What saving changes when the project is another one: what is pulled now, and after. Null when it stays the same. */
export interface ProjectChange { now: { project: GithubProject; filter: string }; after: { project: GithubProject; filter: string } }
export function projectChange(saved: { project?: GithubProject; filter?: string }, draft: { project?: GithubProject; filter?: string }): ProjectChange | null {
  if (!saved.project || !draft.project || sameProject(saved.project, draft.project)) return null;
  return { now: { project: saved.project, filter: saved.filter ?? '' }, after: { project: draft.project, filter: draft.filter ?? '' } };
}

/** One line of the log, in parts: its tone and mark, its label, the ticket it opens, the issue, and what follows. */
export interface LogLine {
  tone: 'ok' | 'muted' | 'warn' | 'danger';
  mark: '+' | '=' | '·' | '!';
  label: string;
  /** `#872`, a link to the ticket when there is one. */
  ref: string | null;
  /** How the issue follows the ticket: `from`, or a dot. */
  join: 'from' | '·' | null;
  issue: string | null;
  detail: string | null;
}
export function logLine(r: GithubLogRow): LogLine {
  const ref = r.ticketDisplayId != null ? `#${r.ticketDisplayId}` : null, issue = r.issueKey;
  const line = (tone: LogLine['tone'], mark: LogLine['mark'], label: string, join: LogLine['join'], detail: string | null): LogLine =>
    ({ tone, mark, label, ref, join: issue ? join : null, issue, detail: detail || null });
  switch (r.kind) {
    case 'created': return line('ok', '+', 'Created', 'from', r.issueTitle);
    case 'skipped': return line('muted', '=', 'Already on the floor:', '·', r.issueTitle);
    case 'files': { const n = filesIn(r.text); return line('warn', '+', `Created with ${n} file${n === 1 ? '' : 's'} not copied:`, 'from', r.text); }
    case 'norepo': return line('warn', '+', 'Created without repository:', 'from', r.issueTitle);
    case 'failed': return { ...line('danger', '!', 'Couldn\'t create:', null, [r.issueTitle, r.text].filter(Boolean).join(' · ')), ref: null };
    case 'empty': return { tone: 'muted', mark: '·', label: `Pull · nothing new${r.repeat > 1 ? ` ×${r.repeat}` : ''}`, ref: null, join: null, issue: null, detail: null };
    case 'error': return { tone: 'danger', mark: '!', label: `Pull failed · ${r.text ?? ''}`.trim().replace(/ ·$/, ''), ref: null, join: null, issue: null, detail: null };
    case 'import': return { tone: 'muted', mark: '·', label: r.text ?? 'Import', ref: null, join: null, issue: null, detail: null };
    case 'filter': return { tone: 'muted', mark: '·', label: r.text ?? 'Filter changed', ref: null, join: null, issue: null, detail: null };
  }
}
/** The files a `files` line names: its text lists them separated by `; ` (assumed; one at least). */
const filesIn = (text: string | null): number => Math.max(1, (text ?? '').split(/;\s+/).filter((s) => s.trim()).length);
/** The whole line as read. */
export function logText(r: GithubLogRow): string {
  const l = logLine(r);
  return [l.label, l.ref, l.issue && (l.join === 'from' && l.ref ? `from ${l.issue}` : l.ref ? `· ${l.issue}` : l.issue), l.detail && `· ${l.detail}`].filter(Boolean).join(' ');
}
