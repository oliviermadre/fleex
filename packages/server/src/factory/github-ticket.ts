/**
 * What a GitHub Intake makes of an issue (RG-1, RG-6, RG-7): the Project a pasted URL names, the tags a ticket carries,
 * its description, and the files GitHub hosts that it cites. Pure: what reads GitHub and stores files is elsewhere.
 */
import { githubMetadataFooter } from '../application/services/import-sources/github-issue.adapter.js';
import type { GithubProjectRef } from './types.js';
import type { IssueThread, ProjectIssue } from './github-project.port.js';

// ---------- the URL pasted in the popup ----------

export type ParsedProjectUrl = GithubProjectRef & { view: number | null; filterQuery: string | null };

/**
 * A Project's URL, or one of its views' (RG-1): `https://github.com/orgs/<org>/projects/<n>[/views/<v>]`, or `users/`.
 * A trailing slash, a query string and a fragment are fine; `filterQuery` in the query string is what the page showed.
 * Null for anything else (an issue, a repository).
 */
export function parseProjectUrl(input: string): ParsedProjectUrl | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.hostname.toLowerCase() !== 'github.com') return null;
  const m = /^\/(orgs|users)\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/projects\/(\d+)(?:\/views\/(\d+))?\/?$/.exec(u.pathname);
  if (!m) return null;
  const filterQuery = u.searchParams.get('filterQuery');
  return {
    ownerType: m[1] === 'orgs' ? 'org' : 'user', owner: m[2]!, number: Number(m[3]),
    view: m[4] ? Number(m[4]) : null,
    filterQuery: filterQuery !== null ? filterQuery : null,
  };
}

// ---------- tags ----------

export const TAG_MAX = 64;
/** A name or a value as a tag writes it (S8): lower case, no accent, `[a-z0-9.-]`, single dashes. */
export function tagPart(v: string): string {
  return v.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[\s/\\_]+/g, '-').replace(/[^a-z0-9.-]/g, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
}
const tag = (key: string, value: string): string | null => {
  const k = tagPart(key), v = tagPart(value);
  return k && v ? `${k}:${v}`.slice(0, TAG_MAX) : null;
};

/** Fields that never make a tag: what is already said otherwise, or what says nothing to route on. */
const NO_TAG = new Set(['TITLE', 'REPOSITORY', 'LINKED_PULL_REQUESTS', 'REVIEWERS', 'PARENT_ISSUE', 'SUB_ISSUES_PROGRESS', 'LABELS', 'ASSIGNEES', 'MILESTONE', 'TRACKS', 'TRACKED_BY']);
/** Tags only Fleex sets: a field of that name does not make one (S10). */
const RESERVED = new Set(['source', 'github', 'repo']);

/** A field's value as its tag says it: an option or an iteration as named, a number plainly, a date as a day, a text as `yes`. */
function tagValue(dataType: string, value: string): string | null {
  if (!value.trim()) return null;
  if (dataType === 'TEXT') return 'yes';
  if (dataType === 'NUMBER') { const n = Number(value); return Number.isFinite(n) ? String(n) : value; }
  if (dataType === 'DATE') return value.slice(0, 10);
  return value;
}

/** The tags of a ticket made from an issue (RG-6), in a stable order and without repeats. */
export function issueTags(issue: ProjectIssue, slug: string): string[] {
  const out: string[] = ['source:github'];
  const add = (t: string | null) => { if (t && !out.includes(t)) out.push(t); };
  add(tag('github', slug) ?? 'github:github-intake');
  /* the repository keeps its slash */
  add(`repo:${issue.repository.toLowerCase()}`.slice(0, TAG_MAX));
  let typed = false;
  for (const f of issue.fields) {
    if (NO_TAG.has(f.dataType) || RESERVED.has(tagPart(f.field))) continue;
    const v = tagValue(f.dataType, f.value);
    if (v === null) continue;
    const t = tag(f.field, v);
    if (t && tagPart(f.field) === 'type') typed = true;
    add(t);
  }
  for (const l of issue.labels) add(tag('label', l));
  for (const a of issue.assignees) add(tag('assignee', a));
  if (issue.milestone) add(tag('milestone', issue.milestone));
  /* the issue's own type, unless the Project's Type field already said it (S9) */
  if (issue.issueType && !typed) add(tag('type', issue.issueType));
  return out;
}

// ---------- files GitHub hosts ----------

/** The files a GitHub Intake copies into Fleex (RG-7.4): GitHub's own attachments, nothing else. */
const FILE_URL = /https:\/\/(?:github\.com\/user-attachments\/(?:assets|files)\/[^\s)"'<>\]]+|github\.com\/[\w.-]+\/[\w.-]+\/assets\/[^\s)"'<>\]]+|(?:private-)?user-images\.githubusercontent\.com\/[^\s)"'<>\]]+)/g;

/** Every file URL a text cites, once each, in the order they come. */
export function fileUrls(text: string): string[] {
  return [...new Set(text.match(FILE_URL) ?? [])];
}

export type FileOutcome = { id: string; name: string; size: number } | { failed: string; name: string };

/**
 * A text with its file links rewritten (RG-7.4): a copied file's URL becomes `/api/files/<id>` (an image stays an
 * image); a file that was not copied keeps its URL, followed by why, after the link it sits in.
 */
export function rewriteFiles(text: string, outcomes: ReadonlyMap<string, FileOutcome>): string {
  const edits: { at: number; end: number; with: string }[] = [];
  for (const m of text.matchAll(FILE_URL)) {
    const url = m[0], at = m.index!, o = outcomes.get(url);
    if (!o) continue;
    if ('id' in o) { edits.push({ at, end: at + url.length, with: `/api/files/${o.id}` }); continue; }
    /* after the Markdown link or the HTML tag the URL sits in, so neither is broken */
    let after = at + url.length;
    if (text[after] === ')') after += 1;
    else if (text[after] === '"' || text[after] === "'") { const close = text.indexOf('>', after); after = close === -1 ? after + 1 : close + 1; }
    edits.push({ at: after, end: after, with: ` *(not copied: ${o.failed})*` });
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.with + out.slice(e.end);
  return out;
}

/** A file's name as a text cites it: the text of its Markdown link, else the end of its URL. */
export function fileName(text: string, url: string): string {
  const esc = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = new RegExp(`!?\\[([^\\]]{1,200})\\]\\(${esc}\\)`).exec(text)?.[1]?.trim();
  if (named && named.toLowerCase() !== 'image') return named;
  try { return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? 'file'); } catch { return 'file'; }
}

// ---------- the description ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** `28 Nov 2026, 10:12 UTC` */
export function utcDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
const size = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`);
const cell = (v: string): string => v.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

export interface DescriptionInput {
  issue: ProjectIssue;
  thread: IssueThread;
  importedAt: string;
  /** The repository is one Fleex knows: without it, a line says so first (T6). */
  repoKnown: boolean;
  /** What became of each file the body and the comments cite. */
  files: ReadonlyMap<string, FileOutcome>;
}

/** A ticket's description (RG-7): provenance, body, GitHub fields, GitHub Metadata, the thread, the files. */
export function issueDescription(d: DescriptionInput): string {
  const { issue, thread } = d, parts: string[] = [];
  let head = `*Imported from GitHub on ${utcDate(d.importedAt)}. Content written outside Fleex, by the issue's author and commenters.*`;
  if (!d.repoKnown) head += `\n\n**${issue.repository} isn't a repository in Fleex.** The ticket was created without a repository. Add the repository to Fleex, then attach it here so a station can work on it.`;
  parts.push(head);
  if (thread.body.trim()) parts.push(rewriteFiles(thread.body, d.files));
  const rows = issue.fields.filter((f) => f.value.trim() && f.dataType !== 'TITLE');
  if (rows.length) parts.push(`#### GitHub fields\n\n| Field | Value |\n| --- | --- |\n${rows.map((f) => `| ${cell(f.field)} | ${cell(f.value)} |`).join('\n')}`);
  parts.push(githubMetadataFooter(issue.repository, issue.number, {
    state: issue.state, author: thread.author, assignees: issue.assignees, labels: issue.labels, milestone: issue.milestone, url: issue.url,
  }).trim());
  const shown = thread.comments.filter((c) => !c.minimized), hidden = thread.comments.length - shown.length;
  if (shown.length || hidden) {
    const count = `${shown.length} comment${shown.length === 1 ? '' : 's'}${hidden ? `, ${hidden} hidden on GitHub not copied` : ''}`;
    parts.push(`#### GitHub thread (${count})\n\n${shown.map((c) => `**@${c.author}** · ${utcDate(c.createdAt)}\n\n${rewriteFiles(c.body, d.files)}`).join('\n\n---\n\n')}`.trimEnd());
  }
  if (d.files.size) {
    const lines = [...d.files].map(([url, o]) => ('id' in o ? `- [${o.name}](/api/files/${o.id}) · ${size(o.size)}` : `- [${o.name}](${url}) · not copied: ${o.failed}`));
    parts.push(`#### Files copied from GitHub\n\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

/** A title as a ticket takes it (T8): the issue's, cut at 200 characters. */
export const issueTitle = (title: string): string => (title.length > 200 ? `${title.slice(0, 199)}…` : title) || 'Untitled issue';
