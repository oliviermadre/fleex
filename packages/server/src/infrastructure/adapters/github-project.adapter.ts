import type { ExecFn } from '../host/types.js';
import type { GithubProjectRef } from '../../factory/types.js';
import {
  GithubError, type DownloadedFile, type GithubProjectPort, type IssueComment, type IssueThread, type ProjectFieldValue, type ProjectInfo, type ProjectIssue,
} from '../../factory/github-project.port.js';

/**
 * What the Factory's GitHub Intakes ask GitHub (Projects v2), through the `gh` of this machine: no token is stored
 * (D10). `gh` needs `read:project` (and `repo` for private issues and their files).
 */

const SCOPE_COMMAND = 'gh auth refresh -s read:project';
const TIMEOUT_MS = 30_000;
const FILE_TIMEOUT_MS = 60_000;
/** Hosts the token of `gh` may be sent to; a file is followed through redirects to these and to GitHub's storage only. */
const TOKEN_HOSTS = new Set(['github.com', 'api.github.com']);
const FILE_HOSTS = /^(github\.com|[a-z0-9-]+\.githubusercontent\.com|github-production-user-asset-[a-z0-9]+\.s3\.amazonaws\.com|objects\.githubusercontent\.com)$/;

const OWNER = (t: GithubProjectRef['ownerType']) => (t === 'org' ? 'organization' : 'user');
const FIELD_VALUES = `fieldValues(first: 50) { nodes { __typename
  ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name dataType } } }
  ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2FieldCommon { name dataType } } }
  ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name dataType } } }
  ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name dataType } } }
  ... on ProjectV2ItemFieldIterationValue { title field { ... on ProjectV2FieldCommon { name dataType } } }
} }`;

interface FieldValueNode { __typename: string; name?: string; text?: string; number?: number; date?: string; title?: string; field?: { name?: string; dataType?: string } }
interface ItemNode {
  isArchived: boolean;
  content: null | {
    __typename: string; number?: number; title?: string; url?: string; state?: string;
    repository?: { nameWithOwner: string };
    labels?: { nodes: { name: string }[] }; assignees?: { nodes: { login: string }[] };
    milestone?: { title: string } | null; issueType?: { name: string } | null;
  };
  fieldValues: { nodes: FieldValueNode[] };
}

export class GitHubProjectAdapter implements GithubProjectPort {
  private token: { value: string; at: number } | null = null;

  constructor(private readonly execFn: ExecFn, private readonly fetchFn: typeof fetch = fetch) {}

  /** One GraphQL call through `gh`, its failures told as a `GithubError`. */
  private async graphql<T>(query: string, vars: Record<string, string | number | null>): Promise<T> {
    const args = ['api', 'graphql', '-f', `query=${query}`];
    for (const [k, v] of Object.entries(vars)) if (v !== null) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`);
    let stdout: string;
    try { ({ stdout } = await this.execFn('gh', args, { timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 })); } catch (e) { throw classify(e); }
    const parsed = JSON.parse(stdout) as { data?: T; errors?: { type?: string; message: string }[] };
    if (parsed.errors?.length) throw classify(new Error(parsed.errors.map((x) => `${x.type ?? ''} ${x.message}`).join('; ')));
    return parsed.data as T;
  }

  async project(ref: GithubProjectRef): Promise<ProjectInfo> {
    const owner = OWNER(ref.ownerType);
    const data = await this.graphql<Record<string, { login: string; projectV2: { id: string; title: string; fields: { nodes: { name?: string; dataType?: string }[] } } | null } | null>>(
      `query($owner: String!, $number: Int!) { ${owner}(login: $owner) { login projectV2(number: $number) { id title fields(first: 100) { nodes { ... on ProjectV2FieldCommon { name dataType } } } } } }`,
      { owner: ref.owner, number: ref.number },
    );
    const o = data?.[owner], p = o?.projectV2;
    if (!p) throw new GithubError('inaccessible', `This project can't be read: ${ref.owner} / project #${ref.number}.`);
    return {
      ...ref, owner: o!.login, id: p.id, title: p.title,
      fields: p.fields.nodes.filter((f) => f.name && f.dataType).map((f) => ({ name: f.name!, dataType: f.dataType! })),
    };
  }

  async viewFilter(ref: GithubProjectRef, view: number): Promise<string | null> {
    const owner = OWNER(ref.ownerType);
    const data = await this.graphql<Record<string, { projectV2: { view: { filter: string | null } | null } | null } | null>>(
      `query($owner: String!, $number: Int!, $view: Int!) { ${owner}(login: $owner) { projectV2(number: $number) { view(number: $view) { filter } } } }`,
      { owner: ref.owner, number: ref.number, view },
    );
    const v = data?.[owner]?.projectV2?.view;
    return v ? (v.filter ?? '') : null;
  }

  async issues(projectId: string, query?: string): Promise<ProjectIssue[]> {
    const q = query?.trim() || null;
    const out: ProjectIssue[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 200; page++) {
      const data: { node: { items: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ItemNode[] } } | null } = await this.graphql(
        `query($id: ID!, $cursor: String, $filter: String) { node(id: $id) { ... on ProjectV2 { items(first: 100, after: $cursor, query: $filter) { pageInfo { hasNextPage endCursor } nodes {
          isArchived
          content { __typename ... on Issue { number title url state repository { nameWithOwner } labels(first: 50) { nodes { name } } assignees(first: 20) { nodes { login } } milestone { title } issueType { name } } }
          ${FIELD_VALUES}
        } } } } }`,
        { id: projectId, cursor, filter: q },
      );
      const items = data.node?.items;
      if (!items) throw new GithubError('inaccessible', "This project can't be read.");
      for (const n of items.nodes) {
        const c = n.content;
        /* drafts, pull requests and archived items are not issues to import (S4) */
        if (n.isArchived || !c || c.__typename !== 'Issue' || !c.repository || !c.number) continue;
        out.push({
          key: `${c.repository.nameWithOwner}#${c.number}`, repository: c.repository.nameWithOwner, number: c.number, title: c.title ?? '', url: c.url ?? '',
          state: c.state === 'CLOSED' ? 'CLOSED' : 'OPEN',
          labels: c.labels?.nodes.map((l) => l.name) ?? [], assignees: c.assignees?.nodes.map((a) => a.login) ?? [],
          milestone: c.milestone?.title ?? null, issueType: c.issueType?.name ?? null,
          fields: n.fieldValues.nodes.map(fieldValue).filter((f): f is ProjectFieldValue => !!f),
        });
      }
      if (!items.pageInfo.hasNextPage) break;
      cursor = items.pageInfo.endCursor;
    }
    return out;
  }

  async thread(repository: string, number: number): Promise<IssueThread> {
    const [owner, name] = repository.split('/');
    const comments: IssueComment[] = [];
    let body = '', author = 'ghost', cursor: string | null = null;
    for (let page = 0; page < 100; page++) {
      const data: { repository: { issue: { body: string; author: { login: string } | null; comments: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { author: { login: string } | null; body: string; createdAt: string; isMinimized: boolean }[] } } | null } | null } = await this.graphql(
        `query($owner: String!, $name: String!, $number: Int!, $cursor: String) { repository(owner: $owner, name: $name) { issue(number: $number) {
          body author { login }
          comments(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { author { login } body createdAt isMinimized } }
        } } }`,
        { owner: owner!, name: name!, number, cursor },
      );
      const issue = data.repository?.issue;
      if (!issue) throw new Error(`Could not read issue ${repository}#${number}`);
      body = issue.body ?? ''; author = issue.author?.login ?? 'ghost';
      /* a deleted account is GitHub's ghost */
      for (const c of issue.comments.nodes) comments.push({ author: c.author?.login ?? 'ghost', body: c.body ?? '', createdAt: c.createdAt, minimized: c.isMinimized === true });
      if (!issue.comments.pageInfo.hasNextPage) break;
      cursor = issue.comments.pageInfo.endCursor;
    }
    return { body, author, comments };
  }

  async download(url: string, maxBytes: number): Promise<DownloadedFile> {
    let current = new URL(url);
    for (let hop = 0; hop < 6; hop++) {
      if (current.protocol !== 'https:' || !FILE_HOSTS.test(current.hostname)) throw new Error('not a GitHub file');
      /* the token goes to GitHub only, never to the storage a redirect signs */
      const headers: Record<string, string> = TOKEN_HOSTS.has(current.hostname) ? { Authorization: `token ${await this.ghToken()}` } : {};
      let res: Response;
      try { res = await this.fetchFn(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(FILE_TIMEOUT_MS) }); } catch (e) {
        throw new Error((e as Error)?.name === 'TimeoutError' ? 'timed out after 60 s' : 'network error');
      }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { current = new URL(res.headers.get('location')!, current); continue; }
      if (!res.ok) throw new Error(String(res.status));
      const declared = Number(res.headers.get('content-length') ?? 0);
      if (declared > maxBytes) throw new Error(`over ${Math.round(maxBytes / 1024 / 1024)} MB`);
      const bytes = await readCapped(res, maxBytes);
      if (!bytes) throw new Error(`over ${Math.round(maxBytes / 1024 / 1024)} MB`);
      const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '')?.[1];
      return { name: name ? decodeURIComponent(name) : '', mimeType: (res.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]!.trim(), bytes };
    }
    throw new Error('too many redirects');
  }

  async login(): Promise<string | null> {
    try {
      const { stdout, stderr } = await this.execFn('gh', ['auth', 'status'], { timeout: 10_000 });
      return /account\s+(\S+)/.exec(`${stdout}\n${stderr}`)?.[1] ?? /Logged in to \S+ as (\S+)/.exec(`${stdout}\n${stderr}`)?.[1] ?? null;
    } catch { return null; }
  }

  private async ghToken(): Promise<string> {
    if (this.token && Date.now() - this.token.at < 5 * 60_000) return this.token.value;
    try {
      const { stdout } = await this.execFn('gh', ['auth', 'token'], { timeout: 5_000 });
      this.token = { value: stdout.trim(), at: Date.now() };
      return this.token.value;
    } catch (e) { throw classify(e); }
  }
}

function fieldValue(n: FieldValueNode): ProjectFieldValue | null {
  const field = n.field?.name, dataType = n.field?.dataType;
  if (!field || !dataType) return null;
  const value = n.name ?? n.text ?? (n.number !== undefined && n.number !== null ? String(n.number) : undefined) ?? n.date ?? n.title;
  return value === undefined || value === null ? null : { field, dataType, value: String(value) };
}

/** A body read up to `max` bytes; null beyond. */
async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => undefined); return null; }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** What `gh` said, as the page tells it (RG-8). */
export function classify(e: unknown): GithubError {
  if (e instanceof GithubError) return e;
  const err = e as { message?: string; stderr?: string; code?: string };
  const text = `${err?.message ?? ''}\n${err?.stderr ?? ''}`;
  if (err?.code === 'ENOENT' || /command not found|not recognized|ENOENT/i.test(text)) return new GithubError('auth', 'gh is not installed on this machine.', { command: 'brew install gh && gh auth login' });
  if (/not logged in|gh auth login|authentication required|HTTP 401|Bad credentials/i.test(text)) return new GithubError('auth', 'gh is not logged in.', { command: 'gh auth login -s read:project' });
  if (/INSUFFICIENT_SCOPES|read:project|required scopes/i.test(text)) return new GithubError('auth', "gh can't read projects: the read:project scope is missing.", { command: SCOPE_COMMAND });
  if (/rate limit|RATE_LIMITED|secondary rate|abuse detection/i.test(text)) {
    const reset = /reset(?:s)? at ([0-9T:.\-Z]+)/i.exec(text)?.[1];
    return new GithubError('rate', 'GitHub is limiting calls from this account.', reset ? { resetAt: reset } : {});
  }
  if (/Could not resolve to a (ProjectV2|Organization|User)|NOT_FOUND/i.test(text)) return new GithubError('inaccessible', "This project can't be read.");
  if (/Could not resolve to a Repository/i.test(text)) return new GithubError('other', "A repository of this project can't be read: if it is private, run gh auth refresh -s read:project,repo", { command: 'gh auth refresh -s read:project,repo' });
  if (/timed? ?out|ETIMEDOUT|killed/i.test(text)) return new GithubError('other', 'GitHub did not answer within 30 s.');
  return new GithubError('other', (err?.message ?? String(e)).split('\n')[0]!.slice(0, 300));
}
