/**
 * Which repos the installer suggests (RG-SUG) and how each row is labelled
 * (RG-HINT). Pure: the GitHub calls live in `gh.ts`.
 */

export const FLEEX_REPO = 'oliviermadre/fleex';
export const MAX_SUGGESTIONS = 10;

/** One repo seen in one contribution category (commits, PRs, reviews, issues). */
export interface ContributionEntry {
  nameWithOwner: string;
  isArchived: boolean;
  count: number;
}

/** One repo from `gh api user/repos`. */
export interface OrgRepo {
  fullName: string;
  archived: boolean;
  pushedAt: string;
}

export type Suggestion =
  | { name: string; source: 'contributed'; contributions: number }
  | { name: string; source: 'org'; pushedAt: string }
  | { name: string; source: 'fleex' };

const key = (name: string): string => name.toLowerCase();
const isFleex = (name: string): boolean => key(name) === FLEEX_REPO;

/** Same day, six months earlier, in UTC; clamped to the month's last day (31 Aug → 28/29 Feb). */
export function sixMonthsBefore(now: Date): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() - 6;
  const target = new Date(Date.UTC(y, m, 1, now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return target;
}

/**
 * Contributions first (most active first), then active org repos (most recent
 * push first), at most ten; `oliviermadre/fleex` always last, on top of the ten.
 */
export function rankSuggestions(input: {
  contributions: readonly ContributionEntry[];
  orgRepos: readonly OrgRepo[];
  now: Date;
}): Suggestion[] {
  const totals = new Map<string, { name: string; total: number }>();
  for (const entry of input.contributions) {
    if (entry.isArchived || isFleex(entry.nameWithOwner)) continue;
    const k = key(entry.nameWithOwner);
    const current = totals.get(k);
    if (current) current.total += entry.count;
    else totals.set(k, { name: entry.nameWithOwner, total: entry.count });
  }
  const contributed: Suggestion[] = [...totals.values()]
    .sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((r) => ({ name: r.name, source: 'contributed', contributions: r.total }));

  const since = sixMonthsBefore(input.now).getTime();
  const seen = new Set(totals.keys());
  const org: Suggestion[] = input.orgRepos
    .filter((r) => !r.archived && !isFleex(r.fullName) && Date.parse(r.pushedAt) >= since)
    .filter((r) => {
      const k = key(r.fullName);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt))
    .map((r) => ({ name: r.fullName, source: 'org', pushedAt: r.pushedAt }));

  const list = [...contributed, ...org].slice(0, MAX_SUGGESTIONS);
  if (list.length > 0) list.push({ name: FLEEX_REPO, source: 'fleex' });
  return list;
}

const DAY_MS = 86_400_000;

/** The activity text printed next to a suggestion. */
export function formatActivityHint(s: Suggestion, now: Date): string {
  if (s.source === 'fleex') return 'to contribute';
  if (s.source === 'contributed') {
    return s.contributions === 1 ? '1 contribution' : `${s.contributions} contributions`;
  }
  const d = Math.max(0, Math.floor((now.getTime() - Date.parse(s.pushedAt)) / DAY_MS));
  if (d === 0) return 'pushed today';
  if (d === 1) return 'pushed yesterday';
  if (d < 7) return `pushed ${d} days ago`;
  if (d < 14) return 'pushed 1 week ago';
  if (d < 30) return `pushed ${Math.floor(d / 7)} weeks ago`;
  if (d < 60) return 'pushed 1 month ago';
  return `pushed ${Math.floor(d / 30)} months ago`;
}

export const SOURCE_TAG: Record<Suggestion['source'], string> = {
  contributed: 'you contributed',
  org: 'active in your orgs',
  fleex: 'fleex itself',
};

/** `lumen-travel/booking-api` → `booking-api`. */
export const shortName = (repo: string): string => repo.slice(repo.indexOf('/') + 1);

/** `1 repo`, `4 repos`. */
export const pluralRepos = (n: number): string => (n === 1 ? '1 repo' : `${n} repos`);
