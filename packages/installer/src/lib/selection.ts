/**
 * What fleex will watch: the suggestions picked by number plus the repos typed
 * by hand (RG-SEL), and the validation of a typed repo (RG-MAN).
 */
import type { Suggestion } from './suggestions.ts';

export interface Selection {
  /** 1-based row numbers of the suggestion list. */
  picked: number[];
  /** Repos typed by hand, in the order they were added. */
  manual: string[];
}

/** Picked rows in list order, then manual repos; no duplicate (case-insensitive). */
export function selectedRepos(suggestions: readonly Suggestion[], selection: Selection): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (repo: string): void => {
    const k = repo.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(repo);
  };
  for (const n of [...selection.picked].sort((a, b) => a - b)) {
    const s = suggestions[n - 1];
    if (s) add(s.name);
  }
  for (const repo of selection.manual) add(repo);
  return out;
}

export type RepoInputResult = { ok: true; repo: string } | { ok: false; error: string };

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/([A-Za-z0-9_.-]+|\*)$/;

/** Validate a repo typed by hand against the repos already selected. */
export function validateRepoInput(raw: string, current: readonly string[]): RepoInputResult {
  const repo = raw.trim();
  if (repo === '') return { ok: false, error: 'Type a repo name first. Nothing to add? Press Esc to skip' };
  if (!REPO_PATTERN.test(repo)) {
    return { ok: false, error: `“${repo}” isn't a repo name. Use org/repo, like lumen-travel/web-front` };
  }
  if (current.some((r) => r.toLowerCase() === repo.toLowerCase())) {
    return { ok: false, error: `${repo} is already in your list` };
  }
  return { ok: true, repo };
}
