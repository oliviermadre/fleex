/**
 * GitHub, through the `gh` CLI the user already signed in with. `GhClient` is
 * the seam tests replace; `fetchSuggestionSources` holds the timeout rules.
 */
import type { System } from './system.ts';
import { sixMonthsBefore, type ContributionEntry, type OrgRepo } from './lib/suggestions.ts';

export interface GhClient {
  /** `gh auth status`: connected, and as whom when gh says so. */
  authStatus(): { ok: boolean; login?: string };
  /** Repos the viewer contributed to between `from` and `to` (one entry per repo and category). */
  contributions(from: Date, to: Date, signal: AbortSignal): Promise<ContributionEntry[]>;
  /** The first page of repos the viewer can push to, most recently pushed first. */
  orgRepos(signal: AbortSignal): Promise<OrgRepo[]>;
  /** `gh auth login`, attached to the terminal. True when gh is connected afterwards. */
  login(): boolean;
}

const CATEGORIES = [
  'commitContributionsByRepository',
  'pullRequestContributionsByRepository',
  'pullRequestReviewContributionsByRepository',
  'issueContributionsByRepository',
] as const;

const CONTRIBUTIONS_QUERY = `query($from: DateTime!, $to: DateTime!) {
  viewer {
    login
    contributionsCollection(from: $from, to: $to) {
${CATEGORIES.map(
  (c) => `      ${c}(maxRepositories: 100) { repository { nameWithOwner isArchived } contributions { totalCount } }`,
).join('\n')}
    }
  }
}`;

const ORG_REPOS_PATH =
  'user/repos?sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member&per_page=100';

type RepoContribution = { repository?: { nameWithOwner?: string; isArchived?: boolean }; contributions?: { totalCount?: number } };

/** Flatten the GraphQL answer into one entry per repo and category. */
export function parseContributions(json: unknown): ContributionEntry[] {
  const collection = (json as { data?: { viewer?: { contributionsCollection?: Record<string, RepoContribution[]> } } })
    ?.data?.viewer?.contributionsCollection;
  if (!collection) throw new Error('Unexpected GraphQL answer');
  const out: ContributionEntry[] = [];
  for (const category of CATEGORIES) {
    for (const item of collection[category] ?? []) {
      const name = item.repository?.nameWithOwner;
      if (!name) continue;
      out.push({ nameWithOwner: name, isArchived: item.repository?.isArchived === true, count: item.contributions?.totalCount ?? 0 });
    }
  }
  return out;
}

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
      const r = await system.runAsync(
        'gh',
        ['api', 'graphql', '-f', `query=${CONTRIBUTIONS_QUERY}`, '-f', `from=${from.toISOString()}`, '-f', `to=${to.toISOString()}`],
        { signal },
      );
      if (r.code !== 0) throw new Error(r.stderr || 'gh api graphql failed');
      return parseContributions(JSON.parse(r.stdout));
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
