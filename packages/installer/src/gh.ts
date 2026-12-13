/**
 * GitHub, through the `gh` CLI the user already signed in with. `GhClient` is
 * the seam tests replace; `fetchSuggestionSources` holds the timeout rules.
 */
import type { System } from './system.ts';
import { sixMonthsBefore, type ContributionEntry, type OrgRepo } from './lib/suggestions.ts';

export interface GhClient {
  /** `gh auth status`: connected, and as whom when gh says so. */
  authStatus(): { ok: boolean; login?: string };
  /** Repos where the viewer opened PRs between `from` and `to` that are still open or merged, one entry per repo. */
  contributions(from: Date, to: Date, signal: AbortSignal): Promise<ContributionEntry[]>;
  /** The first page of repos the viewer can push to, most recently pushed first. */
  orgRepos(signal: AbortSignal): Promise<OrgRepo[]>;
  /** `gh auth login`, attached to the terminal. True when gh is connected afterwards. */
  login(): boolean;
}

/**
 * The viewer's pull requests, through search rather than `contributionsCollection`:
 * the latter hides every contribution to an org that enforces SSO behind
 * `restrictedContributionsCount`, which left work repos out of the list.
 */
const PR_SEARCH_QUERY = `query($q: String!, $endCursor: String) {
  search(query: $q, type: ISSUE, first: 100, after: $endCursor) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { state repository { nameWithOwner isArchived } } }
  }
}`;

/** One line per PR: `owner/repo<TAB>STATE<TAB>isArchived`. */
const PR_SEARCH_JQ = '.data.search.nodes[] | select(.repository) | "\\(.repository.nameWithOwner)\\t\\(.state)\\t\\(.repository.isArchived)"';

/**
 * Searches run in parallel over this many slices of the six months: one
 * search pages 100 PRs per second or so, and an active author opens hundreds.
 */
export const PR_SEARCH_WINDOWS = 6;

/** `[from, to]` cut into `n` contiguous `created:` ranges (search caps each query at 1000 results). */
export function prSearchQueries(from: Date, to: Date, n = PR_SEARCH_WINDOWS): string[] {
  const step = (to.getTime() - from.getTime()) / n;
  const iso = (t: number): string => new Date(Math.round(t)).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return Array.from({ length: n }, (_, i) => {
    const start = from.getTime() + step * i;
    // Search ranges are inclusive at both ends: stop one second short of the next slice.
    const end = i === n - 1 ? to.getTime() : from.getTime() + step * (i + 1) - 1000;
    return `is:pr author:@me created:${iso(start)}..${iso(end)}`;
  });
}

/**
 * Count open and merged PRs per repo; closed-unmerged PRs are abandoned work
 * and do not say the user works there.
 */
export function parsePullRequests(output: string): ContributionEntry[] {
  const byRepo = new Map<string, ContributionEntry>();
  for (const line of output.split('\n')) {
    const [name, state, archived] = line.split('\t');
    if (!name || (state !== 'OPEN' && state !== 'MERGED')) continue;
    const entry = byRepo.get(name);
    if (entry) entry.count += 1;
    else byRepo.set(name, { nameWithOwner: name, isArchived: archived === 'true', count: 1 });
  }
  return [...byRepo.values()];
}

const ORG_REPOS_PATH =
  'user/repos?sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member&per_page=100';

export function parseOrgRepos(json: unknown): OrgRepo[] {
  if (!Array.isArray(json)) throw new Error('Unexpected REST answer');
  return json
    .filter((r): r is { full_name: string; archived?: boolean; pushed_at?: string } => typeof r?.full_name === 'string')
    .map((r) => ({ fullName: r.full_name, archived: r.archived === true, pushedAt: r.pushed_at ?? '1970-01-01T00:00:00Z' }));
}

/** `gh auth status` prints "Logged in to github.com account <login>" (or "as <login>" on older gh). */
export function parseLogin(output: string): string | undefined {
  return /Logged in to \S+ (?:account|as) ([A-Za-z0-9-]+)/.exec(output)?.[1];
}

export function createGhClient(system: System): GhClient {
  return {
    authStatus() {
      const r = system.run('gh', ['auth', 'status']);
      const login = parseLogin(`${r.stdout}\n${r.stderr}`);
      return login ? { ok: r.code === 0, login } : { ok: r.code === 0 };
    },
    async contributions(from, to, signal) {
      const pages = await Promise.all(
        prSearchQueries(from, to).map(async (q) => {
          const r = await system.runAsync(
            'gh',
            ['api', 'graphql', '--paginate', '-f', `query=${PR_SEARCH_QUERY}`, '-f', `q=${q}`, '--jq', PR_SEARCH_JQ],
            { signal },
          );
          if (r.code !== 0) throw new Error(r.stderr || 'gh api graphql failed');
          return r.stdout;
        }),
      );
      return parsePullRequests(pages.join('\n'));
    },
    async orgRepos(signal) {
      const r = await system.runAsync('gh', ['api', ORG_REPOS_PATH], { signal });
      if (r.code !== 0) throw new Error(r.stderr || 'gh api user/repos failed');
      return parseOrgRepos(JSON.parse(r.stdout));
    },
    login() {
      const code = system.interactive('gh', ['auth', 'login']);
      return code === 0 && this.authStatus().ok;
    },
  };
}

export const GH_TIMEOUT_MS = 10_000;

export type SuggestionSources =
  | { ok: true; contributions: ContributionEntry[]; orgRepos: OrgRepo[] }
  | { ok: false; timedOut: boolean };

/**
 * Both sources in parallel under one 10 s budget. A source that fails counts
 * as empty; only when both fail is GitHub considered unreachable (S4).
 */
export async function fetchSuggestionSources(gh: GhClient, now: Date, timeoutMs = GH_TIMEOUT_MS): Promise<SuggestionSources> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('timeout');
    }, timeoutMs);
  });
  type Settled<T> = { ok: true; value: T } | { ok: false; timedOut: boolean };
  const settle = <T>(p: Promise<T>): Promise<Settled<T>> =>
    Promise.race([
      p.then(
        (value): Settled<T> => ({ ok: true, value }),
        (): Settled<T> => ({ ok: false, timedOut: controller.signal.aborted }),
      ),
      timeout.then((): Settled<T> => ({ ok: false, timedOut: true })),
    ]);
  try {
    const [contributions, orgRepos] = await Promise.all([
      settle(gh.contributions(sixMonthsBefore(now), now, controller.signal)),
      settle(gh.orgRepos(controller.signal)),
    ]);
    if (!contributions.ok && !orgRepos.ok) {
      return { ok: false, timedOut: contributions.timedOut || orgRepos.timedOut };
    }
    return {
      ok: true,
      contributions: contributions.ok ? contributions.value : [],
      orgRepos: orgRepos.ok ? orgRepos.value : [],
    };
  } finally {
    clearTimeout(timer);
  }
}
