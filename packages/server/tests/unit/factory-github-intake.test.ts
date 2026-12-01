/**
 * The GitHub Intake (#864): issues of a GitHub Project that enter a filter become tickets on the Floor, once each.
 * What matters to the operator: nothing is poured onto the floor without them asking (New issues only, filter changes,
 * an import refused past 500); an issue is never imported twice, whoever imported it first; and nothing is lost when
 * GitHub fails, limits calls, or the station is paused.
 *
 * The service with GitHub, the stores and the ticket store in memory.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { GithubIntakeService, GithubIntakeError, linkedGithubIssues, type GithubTicketInput } from '../../src/factory/github-intake.js';
import { GithubError, type GithubProjectPort, type ProjectIssue } from '../../src/factory/github-project.port.js';
import type { GithubClaimRow, GithubLogRow, GithubStateRow, GithubStatRow, GithubStorePort } from '../../src/factory/github-store.port.js';
import type { GithubIntakeSpec } from '../../src/factory/types.js';

function memoryStore(): GithubStorePort & { log: GithubLogRow[]; claims: Map<string, GithubClaimRow> } {
  const states = new Map<string, GithubStateRow>(), log: GithubLogRow[] = [], stats = new Map<string, GithubStatRow>(), claims = new Map<string, GithubClaimRow>();
  return {
    log, claims,
    listGithubStates: async (floorId) => [...states.values()].filter((s) => s.floorId === floorId).map((s) => structuredClone(s)),
    saveGithubState: async (r) => { states.set(r.machineId, structuredClone(r)); },
    deleteGithubMachine: async (id) => { states.delete(id); },
    listGithubLog: async (id) => log.filter((r) => r.machineId === id).sort((a, b) => b.at.localeCompare(a.at)),
    saveGithubLog: async (r) => { const i = log.findIndex((x) => x.id === r.id); if (i >= 0) log[i] = r; else log.push(r); },
    deleteGithubLogBefore: async () => {},
    listGithubStats: async () => [...stats.values()],
    saveGithubStat: async (r) => { stats.set(`${r.machineId}|${r.hour}`, r); },
    getGithubClaim: async (k) => claims.get(k) ?? null,
    claimGithubIssue: async (k, m, at) => { if (claims.has(k)) return false; claims.set(k, { issueKey: k, machineId: m, ticketId: '', createdAt: at }); return true; },
    swapGithubClaim: async (k, from, to, at) => { const c = claims.get(k); if (!c || c.ticketId !== from) return false; claims.set(k, { ...c, ticketId: to, createdAt: at }); return true; },
    releaseGithubClaim: async (k) => { claims.delete(k); },
  };
}

const FIELDS = [{ name: 'Track', dataType: 'SINGLE_SELECT' }, { name: 'Priority', dataType: 'SINGLE_SELECT' }];
const TMA = 'track:"Support / TMA" -priority:P4';
function gh(number: number, priority = 'P2', repo = 'ODYS-TRAVEL/odys-saas'): ProjectIssue {
  return {
    key: `${repo}#${number}`, repository: repo, number, title: `Issue ${number}`, url: `https://github.com/${repo}/issues/${number}`, state: 'OPEN',
    labels: [], assignees: [], milestone: null, issueType: null,
    fields: [{ field: 'Track', dataType: 'SINGLE_SELECT', value: 'Support / TMA' }, { field: 'Priority', dataType: 'SINGLE_SELECT', value: priority }],
  };
}

let now: number;
let project: ProjectIssue[];
let failNext: Error | null;
let store: ReturnType<typeof memoryStore>;
let tickets: Map<string, { id: string; displayId: number; input: GithubTicketInput }>;
let linked: Map<string, { id: string; displayId: number }>;
let spec: GithubIntakeSpec;
let transfers: [string, string | undefined][];
let failCreate: Set<string>;
let service: GithubIntakeService;

const github = (): GithubProjectPort => ({
  project: async (ref) => { if (failNext) { const e = failNext; failNext = null; throw e; } return { ...ref, id: 'P_1', title: 'SaaS', fields: FIELDS }; },
  viewFilter: async () => TMA,
  issues: async () => structuredClone(project),
  thread: async () => ({ body: 'body', author: 'cs', comments: [] }),
  download: async () => ({ name: 'f', mimeType: 'image/png', bytes: Buffer.from('x') }),
  login: async () => 'oliviermadre',
});

function make(over: { github?: GithubProjectPort; store?: ReturnType<typeof memoryStore> } = {}): GithubIntakeService {
  let n = 900;
  return new GithubIntakeService({
    store: over.store ?? store, github: over.github ?? github(), floorId: () => 'default', intakes: () => [spec],
    linkedIssues: async () => {
      const m = new Map(linked);
      for (const t of tickets.values()) m.set(t.input.issue.key.toLowerCase(), { id: t.id, displayId: t.displayId });
      return m;
    },
    ticketNumber: async (id) => [...tickets.values()].find((t) => t.id === id)?.displayId ?? [...linked.values()].find((t) => t.id === id)?.displayId ?? null,
    knownRepos: () => ['ODYS-TRAVEL/odys-saas'],
    boardExists: async (id) => id === 'support',
    createTicket: async (input) => {
      if (failCreate.has(input.issue.key)) throw new Error('database down');
      const t = { id: `t${++n}`, displayId: n, input };
      tickets.set(t.id, t);
      return t;
    },
    transfer: async (ticketId, machineId) => { transfers.push([ticketId, machineId]); },
    saveFile: async () => ({ id: 'file1' }),
    logger: { warn: () => {} },
    now: () => now,
    sleep: async (ms) => { now += ms; },
  });
}

beforeEach(() => {
  now = Date.parse('2026-12-01T09:00:00Z');
  project = [gh(2187), gh(2160), gh(2203, 'P4')];
  failNext = null; failCreate = new Set();
  store = memoryStore(); tickets = new Map(); linked = new Map(); transfers = [];
  spec = { id: 'g1', kind: 'github', x: 0, y: 0, w: 3, h: 3, name: 'Support TMA', slug: 'support-tma', project: { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' }, filter: TMA, defaults: { boardId: 'support', priority: 'high' }, everySec: 300 };
  service = make();
});

const later = (min: number) => { now += min * 60_000; };
const created = () => [...tickets.values()].map((t) => t.input.issue.key);

describe('starting', () => {
  it('pulls nothing until it is started', async () => {
    await service.tick();
    expect(tickets.size).toBe(0);
    expect(service.view('g1').started).toBe(false);
    await expect(service.pullNow('g1')).rejects.toThrow(/not started/);
  });

  it('with New issues only, creates nothing, then a ticket for each issue that enters the filter (CA-08, CA-14)', async () => {
    await service.begin('g1', 'new');
    expect(tickets.size).toBe(0);
    project.push(gh(2300));
    project[2] = gh(2203, 'P2'); // P4 → P2: it enters the filter
    later(5); await service.tick();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2203', 'ODYS-TRAVEL/odys-saas#2300']);
    const t = [...tickets.values()][0]!.input;
    expect(t).toMatchObject({ boardId: 'support', priority: 'high', repo: 'ODYS-TRAVEL/odys-saas', actorName: 'GitHub Intake · Support TMA' });
    expect(t.tags).toEqual(expect.arrayContaining(['source:github', 'github:support-tma', 'priority:p2']));
    /* born on the dock */
    expect(transfers.every(([, m]) => m === 'g1')).toBe(true);
    expect(service.view('g1').created24h).toBe(2);
  });

  it('pulls at its interval only', async () => {
    await service.begin('g1', 'new');
    project.push(gh(2300));
    later(2); await service.tick();
    expect(tickets.size).toBe(0);
    later(3); await service.tick();
    expect(tickets.size).toBe(1);
  });
});

describe('never twice the same issue (RG-5)', () => {
  it('skips an issue linked to a ticket, whatever the case of its owner, and counts it once (CA-15, CA-16)', async () => {
    await service.begin('g1', 'new');
    linked.set('odys-travel/odys-saas#2400', { id: 'manual', displayId: 851 });
    project.push(gh(2400));
    for (let i = 0; i < 3; i++) { later(5); await service.tick(); }
    expect(tickets.size).toBe(0);
    expect(service.view('g1').skipped24h).toBe(1);
    const line = store.log.find((r) => r.kind === 'skipped')!;
    expect(line).toMatchObject({ ticketDisplayId: 851, issueKey: 'ODYS-TRAVEL/odys-saas#2400' });
  });

  it('creates one ticket when two intakes see the same issue at once (CA-17)', async () => {
    const other = make();
    const spec2 = { ...spec, id: 'g2', slug: 'other' };
    await service.begin('g1', 'new');
    (other as unknown as { deps: { intakes: () => GithubIntakeSpec[] } }).deps.intakes = () => [spec2];
    await other.begin('g2', 'new');
    project.push(gh(2500));
    later(5);
    await Promise.all([service.pullNow('g1'), other.pullNow('g2')]);
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2500']);
  });

  it('does not create again a ticket deleted while its issue stays in the filter; Import existing offers it (S5, CA-19)', async () => {
    await service.begin('g1', 'new');
    project.push(gh(2600));
    later(5); await service.tick();
    tickets.clear();
    later(5); await service.tick();
    expect(tickets.size).toBe(0);
    expect((await service.preview('g1')).withoutTicket).toBe(3);
  });

  it('imports again an issue that left the filter and came back without a ticket (T5, CA-20)', async () => {
    project = [gh(1)];
    await service.begin('g1', 'new');
    project = [];
    later(5); await service.tick();
    project = [gh(1)];
    later(5); await service.tick();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#1']);
  });
});

describe('nothing lost', () => {
  it('imports at Resume what entered the filter during a pause (T4, CA-18)', async () => {
    await service.begin('g1', 'new');
    spec.off = true;
    project.push(gh(2700));
    later(10); await service.tick();
    expect(tickets.size).toBe(0);
    delete spec.off;
    await service.tick();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2700']);
  });

  it('keeps known when a pull fails, says why, and imports what came meanwhile once GitHub answers (CA-22)', async () => {
    await service.begin('g1', 'new');
    project.push(gh(2800));
    failNext = new GithubError('other', 'GitHub did not answer within 30 s.');
    later(5); await service.tick();
    expect(service.view('g1')).toMatchObject({ lastPullOk: false, lastError: 'GitHub did not answer within 30 s.' });
    later(5); await service.tick();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2800']);
    expect(service.view('g1').lastError).toBeNull();
  });

  it('tries again at the next pull an issue whose ticket could not be created, without blocking the others', async () => {
    await service.begin('g1', 'new');
    project.push(gh(2900), gh(2901));
    failCreate.add('ODYS-TRAVEL/odys-saas#2900');
    later(5); await service.tick();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2901']);
    failCreate.clear();
    later(5); await service.tick();
    expect(created()).toContain('ODYS-TRAVEL/odys-saas#2900');
    expect(store.claims.get('odys-travel/odys-saas#2900')?.ticketId).toMatch(/^t/);
  });

  it('calls nothing before the time GitHub gives when it limits calls (CA-23)', async () => {
    await service.begin('g1', 'new');
    failNext = new GithubError('rate', 'GitHub is limiting calls from this account.', { resetAt: '2026-12-01T09:40:00Z' });
    later(5); await service.tick();
    expect(service.view('g1').rateLimitedUntil).toBe('2026-12-01T09:40:00Z');
    await expect(service.pullNow('g1')).rejects.toBeInstanceOf(GithubIntakeError);
    project.push(gh(3000));
    later(10); await service.tick();
    expect(tickets.size).toBe(0);
    later(30); await service.tick();
    expect(tickets.size).toBe(1);
  });

  it('fails a pull whose filter names a field the Project no longer has (RG-2)', async () => {
    await service.begin('g1', 'new');
    spec.filter = 'trak:x';
    later(5); await service.tick();
    expect(service.view('g1').lastError).toBe('The filter uses "trak", which this project no longer has.');
  });
});

describe('a changed filter (S3)', () => {
  it('imports nothing from the change itself, and says how many match now', async () => {
    await service.begin('g1', 'new');
    spec.filter = 'track:"Support / TMA"'; // P4 now included
    await service.tick();
    later(5); await service.tick();
    expect(tickets.size).toBe(0);
    expect(store.log.find((r) => r.kind === 'filter')?.text).toBe('Filter changed · 3 issues match now, kept in GitHub');
  });

  it('imports nothing either when Pull now comes before the clock saw the change (review #390)', async () => {
    await service.begin('g1', 'new');
    spec.filter = 'track:"Support / TMA"'; // #2203 (P4) enters the filter
    later(1);
    expect(await service.pullNow('g1')).toMatchObject({ created: 0 });
    later(5); await service.tick();
    expect(tickets.size).toBe(0);
    expect(store.log.filter((r) => r.kind === 'filter')).toHaveLength(1);
  });

  it('imports nothing from a changed Project at Pull now', async () => {
    await service.begin('g1', 'new');
    spec.project = { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 5, title: 'Booking' };
    project = [...project, gh(3001)];
    expect(await service.pullNow('g1')).toMatchObject({ created: 0 });
    expect(tickets.size).toBe(0);
    expect(store.log.find((r) => r.kind === 'filter')).toBeDefined();
  });
});

describe('the tickets an issue already has (RG-5)', () => {
  const ticket = (n: number, ref: string) => ({ toDTO: () => ({ id: `t${n}`, displayId: n, links: [{ type: 'github_issue', ref }] }) });

  it('reads every archived ticket, beyond a store that caps each response at 1000 rows', async () => {
    const archived = Array.from({ length: 2500 }, (_, i) => ticket(i + 1, `odys-travel/odys-saas#${i + 1}`));
    const cap = 1000;
    const m = await linkedGithubIssues({
      getAllTickets: async () => [ticket(9001, 'ODYS-TRAVEL/odys-saas#9001')],
      getArchivedTickets: async (_b, limit = 50, offset = 0) => archived.slice(offset, offset + Math.min(limit, cap)),
    });
    expect(m.get('odys-travel/odys-saas#2400')).toEqual({ id: 't2400', displayId: 2400 });
    expect(m.get('odys-travel/odys-saas#9001')).toEqual({ id: 't9001', displayId: 9001 });
    expect(m.size).toBe(2501);
  });
});

describe('Import existing (RG-4)', () => {
  const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

  it('creates a ticket for each matching issue without one, and the pulls after it create nothing more (CA-09)', async () => {
    linked.set('odys-travel/odys-saas#2160', { id: 'old', displayId: 851 });
    const p = await service.preview('g1');
    expect(p).toMatchObject({ matching: 2, withoutTicket: 1, withTicket: 1, confirmAt: 25, limit: 500 });
    await service.begin('g1', 'import');
    await settle();
    expect(created()).toEqual(['ODYS-TRAVEL/odys-saas#2187']);
    later(5); await service.tick();
    expect(tickets.size).toBe(1);
    expect(store.log.map((r) => r.text)).toContain('Import finished · 1 created');
  });

  it('refuses more than 500 issues at once, and creates nothing (CA-11)', async () => {
    project = Array.from({ length: 501 }, (_, i) => gh(i + 1));
    await expect(service.importExisting('g1')).rejects.toMatchObject({ status: 400, extra: { code: 'too_many', count: 501 } });
    expect(tickets.size).toBe(0);
  });

  it('stops: what was created stays, the rest is not pulled, and a new import offers it (S7, CA-12)', async () => {
    project = Array.from({ length: 60 }, (_, i) => gh(i + 1));
    const slow: GithubProjectPort = { ...github(), thread: async () => { await new Promise((r) => setImmediate(r)); return { body: '', author: 'x', comments: [] }; } };
    service = make({ github: slow });
    await service.importExisting('g1');
    while (tickets.size < 20) await new Promise((r) => setImmediate(r));
    await service.stopImport('g1');
    await settle();
    const made = tickets.size;
    expect(made).toBeGreaterThanOrEqual(20);
    expect(made).toBeLessThan(60);
    later(5); await service.tick();
    expect(tickets.size).toBe(made);
    expect((await service.preview('g1')).withoutTicket).toBe(60 - made);
    expect(store.log.some((r) => r.text?.startsWith('Import stopped'))).toBe(true);
  });

  it('suspends the pulls while it runs (CA-13)', async () => {
    project = Array.from({ length: 30 }, (_, i) => gh(i + 1));
    const slow: GithubProjectPort = { ...github(), thread: async () => { await new Promise((r) => setTimeout(r, 1)); return { body: '', author: 'x', comments: [] }; } };
    service = make({ github: slow });
    await service.importExisting('g1');
    expect(service.view('g1').import).toMatchObject({ total: 30 });
    await expect(service.pullNow('g1')).rejects.toThrow(/import is running/);
    await service.stopImport('g1');
    while (service.view('g1').import) await new Promise((r) => setTimeout(r, 1));
  });

  it('says at start that a server restart cut an import', async () => {
    await store.saveGithubState({ machineId: 'g1', floorId: 'default', known: [], configKey: '', startedAt: null, lastPullAt: null, lastPullOk: null, lastError: null, rateLimitedUntil: null, importTotal: 124, importDone: 34, importFailed: 0, updatedAt: '' });
    await make().load();
    expect(store.log.map((r) => r.text)).toContain('Import interrupted by a server restart · 34 / 124 created');
  });
});

describe('the ticket', () => {
  it('is created without a repository, and the log says so, when Fleex does not know it (T6, CA-31)', async () => {
    project = [gh(88, 'P2', 'ODYS-TRAVEL/odys-legacy')];
    await service.importExisting('g1');
    await new Promise((r) => setTimeout(r, 5));
    const t = [...tickets.values()][0]!.input;
    expect(t.repo).toBeNull();
    expect(t.tags).toContain('repo:odys-travel/odys-legacy');
    expect(store.log.some((r) => r.kind === 'norepo')).toBe(true);
  });

  it('is created when a file cannot be copied, and the log says which (D13, CA-30)', async () => {
    project = [gh(2191)];
    const big: GithubProjectPort = { ...github(), thread: async () => ({ body: '[video](https://github.com/user-attachments/assets/v)', author: 'x', comments: [] }), download: async () => { throw new Error('over 100 MB'); } };
    service = make({ github: big });
    await service.importExisting('g1');
    await new Promise((r) => setTimeout(r, 5));
    expect(tickets.size).toBe(1);
    expect([...tickets.values()][0]!.input.description).toContain('*(not copied: over 100 MB)*');
    expect(store.log.find((r) => r.kind === 'files')?.text).toBe('video (over 100 MB)');
  });
});

describe('prefill and check', () => {
  it('reads the view filter, or keeps the filter for a project link (CA-01, CA-02)', async () => {
    expect(await service.prefill('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11')).toMatchObject({ project: { owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' }, filter: TMA, from: 'view' });
    expect(await service.prefill('https://github.com/orgs/ODYS-TRAVEL/projects/3')).toMatchObject({ filter: null, from: 'project' });
    await expect(service.prefill('https://github.com/ODYS-TRAVEL/odys-saas/issues/1')).rejects.toMatchObject({ status: 400, extra: { code: 'not_project' } });
  });

  it('says when a view filter cannot be read (config-view-filter-unreadable)', async () => {
    service = make({ github: { ...github(), viewFilter: async () => null } });
    expect(await service.prefill('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11')).toMatchObject({ filter: null, filterUnreadable: true });
  });

  it('counts what a filter takes, and names the account when gh cannot read projects (CA-07)', async () => {
    expect(await service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, TMA)).toEqual({ ok: true, count: 2 });
    expect(await service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, '')).toEqual({ ok: true, count: 3 });
    failNext = new GithubError('auth', "gh can't read projects: the read:project scope is missing.", { command: 'gh auth refresh -s read:project' });
    await expect(service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, TMA)).rejects.toMatchObject({ code: 'auth', extra: { command: 'gh auth refresh -s read:project', login: 'oliviermadre' } });
  });

  it('asks GitHub to apply the filter, keeps judging what comes back, and reads the whole Project when GitHub refuses it', async () => {
    const asked: (string | undefined)[] = [];
    /* GitHub answers loosely: a P4 slips through, and `matches` still keeps it out */
    service = make({ github: { ...github(), issues: async (_id, q) => { asked.push(q); return structuredClone(project); } } });
    expect(await service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, TMA)).toEqual({ ok: true, count: 2 });
    expect(await service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, '  ')).toEqual({ ok: true, count: 3 });
    expect(asked).toEqual([TMA, undefined]);

    asked.length = 0;
    service = make({ github: { ...github(), issues: async (_id, q) => { asked.push(q); if (q) throw new GithubError('other', 'Invalid query'); return structuredClone(project); } } });
    expect(await service.check({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3 }, TMA)).toEqual({ ok: true, count: 2 });
    expect(asked).toEqual([TMA, undefined]);
  });
});
