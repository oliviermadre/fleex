/**
 * What reads GitHub for the GitHub Intakes (#864), and the machine in the layout. The adapter sends the token of `gh`
 * to GitHub only (an issue's files are followed through redirects to signed storage, which must never see it), never
 * copies more than it is allowed to, keeps drafts and pull requests out, and says what `gh` lacks in words the page can
 * show. The layout keeps a GitHub Intake to the shape the server works with.
 */
import { describe, it, expect } from 'vitest';
import { GitHubProjectAdapter, classify } from '../../src/infrastructure/adapters/github-project.adapter.js';
import { normaliseLayout } from '../../src/factory/engine.js';
import type { GithubIntakeSpec, MachineSpec } from '../../src/factory/types.js';

const exec = (answers: Record<string, unknown>[], seen: string[][] = []) => async (cmd: string, args: string[]) => {
  seen.push([cmd, ...args]);
  if (args[0] === 'auth' && args[1] === 'token') return { stdout: 'gho_secret\n', stderr: '' };
  return { stdout: JSON.stringify(answers.shift() ?? {}), stderr: '' };
};

describe('reading a Project', () => {
  it('keeps the issues only, not drafts, pull requests or archived items, page after page (S4, CA-21)', async () => {
    const item = (over: Record<string, unknown>) => ({ isArchived: false, fieldValues: { nodes: [{ __typename: 'ProjectV2ItemFieldSingleSelectValue', name: 'P2', field: { name: 'Priority', dataType: 'SINGLE_SELECT' } }] }, ...over });
    const issue = (n: number) => ({ __typename: 'Issue', number: n, title: `T${n}`, url: `u${n}`, state: 'OPEN', repository: { nameWithOwner: 'ODYS-TRAVEL/odys-saas' }, labels: { nodes: [{ name: 'bug' }] }, assignees: { nodes: [] }, milestone: null, issueType: { name: 'Bug' } });
    const seen: string[][] = [];
    const a = new GitHubProjectAdapter(exec([
      { data: { node: { items: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [item({ content: issue(1) }), item({ content: { __typename: 'DraftIssue' } }), item({ content: { __typename: 'PullRequest', number: 9 } })] } } } },
      { data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [item({ content: issue(2) }), item({ isArchived: true, content: issue(3) })] } } } },
    ], seen));
    const issues = await a.issues('P_1');
    expect(issues.map((i) => i.key)).toEqual(['ODYS-TRAVEL/odys-saas#1', 'ODYS-TRAVEL/odys-saas#2']);
    expect(issues[0]).toMatchObject({ labels: ['bug'], issueType: 'Bug', fields: [{ field: 'Priority', dataType: 'SINGLE_SELECT', value: 'P2' }] });
    expect(seen[1]).toContain('cursor=c1');
  });

  it('hands the filter to GitHub on every page, and none when there is none', async () => {
    const page = { data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } };
    const seen: string[][] = [];
    const a = new GitHubProjectAdapter(exec([page, page], seen));
    await a.issues('P_1', 'track:"Support / TMA" -priority:P4');
    await a.issues('P_1', '   ');
    expect(seen[0]).toContain('filter=track:"Support / TMA" -priority:P4');
    expect(seen[1]!.some((x) => x.startsWith('filter='))).toBe(false);
    /* `query=` is the GraphQL document for gh: the filter must never take that name */
    expect(seen[0]!.filter((x) => x.startsWith('query='))).toHaveLength(1);
  });

  it('reads every comment of an issue, beyond the first hundred (CA-27)', async () => {
    const page = (from: number, count: number, next: boolean) => ({ data: { repository: { issue: { body: 'b', author: null, comments: { pageInfo: { hasNextPage: next, endCursor: next ? 'n' : null }, nodes: Array.from({ length: count }, (_, i) => ({ author: { login: `u${from + i}` }, body: 'x', createdAt: '2026-11-28T10:00:00Z', isMinimized: false })) } } } } });
    const a = new GitHubProjectAdapter(exec([page(0, 100, true), page(100, 30, false)]));
    const t = await a.thread('ODYS-TRAVEL/odys-saas', 1);
    expect(t.comments).toHaveLength(130);
    expect(t.author).toBe('ghost');
  });

  it('says the Project cannot be read when GitHub has none for this account', async () => {
    const a = new GitHubProjectAdapter(exec([{ data: { organization: { login: 'ODYS-TRAVEL', projectV2: null } } }]));
    await expect(a.project({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 })).rejects.toMatchObject({ code: 'inaccessible' });
  });
});

describe('copying a file GitHub hosts (RG-7.4)', () => {
  it('sends the token to github.com, never to the storage it redirects to', async () => {
    const calls: { url: string; auth: string | undefined }[] = [];
    const fetchFn = (async (url: URL, init: RequestInit) => {
      calls.push({ url: String(url), auth: (init.headers as Record<string, string>)['Authorization'] });
      if (String(url).startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: 'https://github-production-user-asset-6210df.s3.amazonaws.com/x.png?X-Amz-Signature=s' } });
      return new Response(Buffer.from('png'), { status: 200, headers: { 'content-type': 'image/png' } });
    }) as unknown as typeof fetch;
    const a = new GitHubProjectAdapter(exec([]), fetchFn);
    const f = await a.download('https://github.com/user-attachments/assets/aaa', 1000);
    expect(f.mimeType).toBe('image/png');
    expect(calls).toEqual([
      { url: 'https://github.com/user-attachments/assets/aaa', auth: 'token gho_secret' },
      { url: 'https://github-production-user-asset-6210df.s3.amazonaws.com/x.png?X-Amz-Signature=s', auth: undefined },
    ]);
  });

  it('follows no redirect out of GitHub, and copies nothing over the limit (CA-30)', async () => {
    const away = (async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } })) as unknown as typeof fetch;
    await expect(new GitHubProjectAdapter(exec([]), away).download('https://github.com/user-attachments/assets/a', 10)).rejects.toThrow('not a GitHub file');
    const big = (async () => new Response(Buffer.alloc(20), { status: 200, headers: { 'content-length': '20' } })) as unknown as typeof fetch;
    await expect(new GitHubProjectAdapter(exec([]), big).download('https://github.com/user-attachments/assets/a', 10)).rejects.toThrow(/^over /);
  });
});

describe('what gh lacks, in words the page shows (RG-8)', () => {
  it('names the command to run for a missing scope, a missing login, a missing gh', () => {
    expect(classify(new Error("Your token has not been granted the required scopes to execute this query. The 'id' field requires one of the following scopes: ['read:project']"))).toMatchObject({ code: 'auth', extra: { command: 'gh auth refresh -s read:project' } });
    expect(classify(Object.assign(new Error('gh: To get started with GitHub CLI, please run:  gh auth login'), {}))).toMatchObject({ code: 'auth' });
    expect(classify(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }))).toMatchObject({ code: 'auth' });
    expect(classify(new Error('API rate limit exceeded for user'))).toMatchObject({ code: 'rate' });
    expect(classify(new Error("Could not resolve to a ProjectV2 with the number 99."))).toMatchObject({ code: 'inaccessible' });
  });
});

describe('the machine in the layout', () => {
  const place = (over: Partial<GithubIntakeSpec>, x = 0): MachineSpec => ({ id: `g${x}`, kind: 'github', x, y: 0, w: 1, h: 1, name: 'GitHub Intake', ...over } as MachineSpec);

  it('is a 3×3 dock with an interval it knows, a slug set once and unique (CA-34)', () => {
    const l = normaliseLayout({ w: 0, h: 0, machines: [
      place({ name: 'Support TMA', everySec: 42, filter: '  track:x  ', project: { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' } }, 0),
      place({ name: 'Support TMA', slug: 'support-tma' }, 10),
    ] });
    const [a, b] = l.machines as GithubIntakeSpec[];
    expect(a).toMatchObject({ w: 3, h: 3, everySec: 300, filter: 'track:x', slug: 'support-tma', project: { owner: 'ODYS-TRAVEL', number: 3 } });
    expect(b!.slug).toBe('support-tma-2');
    /* a rename keeps the slug the tickets were tagged with */
    const renamed = normaliseLayout({ w: 0, h: 0, machines: [{ ...a!, name: 'Support' }] }).machines[0] as GithubIntakeSpec;
    expect(renamed.slug).toBe('support-tma');
  });

  it('keeps no project of an unknown shape, and no view', () => {
    const m = normaliseLayout({ w: 0, h: 0, machines: [place({ project: { ownerType: 'org', owner: 'bad owner!', number: 3, title: 'x' }, view: 11 } as never)] }).machines[0] as GithubIntakeSpec & { view?: number };
    expect(m.project).toBeUndefined();
    expect(m.view).toBeUndefined();
  });
});
