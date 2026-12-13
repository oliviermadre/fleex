/**
 * Repositories: suggest what to watch from the user's GitHub activity instead
 * of asking for names from memory. Every screen names its ways out; none ends
 * on "press Enter on an empty field".
 */
import { styleText } from 'node:util';
import type { InstallContext } from '../context.ts';
import type { InstallerStep } from '../step.ts';
import { BACK, type Ui } from '../ui/ui.ts';
import { fetchSuggestionSources, GH_TIMEOUT_MS } from '../gh.ts';
import { compressSelection, parsePick } from '../lib/pick.ts';
import { selectedRepos, validateRepoInput, type Selection } from '../lib/selection.ts';
import {
  FLEEX_REPO,
  SOURCE_TAG,
  formatActivityHint,
  pluralRepos,
  rankSuggestions,
  shortName,
  type Suggestion,
} from '../lib/suggestions.ts';

export const LOADING_MESSAGE = 'Looking at your GitHub activity from the last 6 months…';
export const FALLBACK_NOTICE = 'No recent contributions found — here are active repos you have access to';
export const GH_TIMEOUT_NOTICE = `Couldn't reach GitHub (no answer after ${GH_TIMEOUT_MS / 1000} s). You can type your repos instead.`;
export const GH_ERROR_NOTICE = "Couldn't reach GitHub. You can type your repos instead.";
const LATER = 'add repos later with fleex repo register';

const TAG_COLOR = { contributed: 'green', org: 'cyan', fleex: 'magenta' } as const;

/** `  1 lumen-travel/booking-api        you contributed · 42 contributions` */
export function formatSuggestionRows(suggestions: readonly Suggestion[], now: Date): string[] {
  const width = String(suggestions.length).length;
  return suggestions.map((s, i) => {
    const num = String(i + 1).padStart(width, ' ');
    const tag = styleText(TAG_COLOR[s.source], SOURCE_TAG[s.source]);
    return `${num} ${s.name.padEnd(32)} ${tag} ${styleText('dim', `· ${formatActivityHint(s, now)}`)}`;
  });
}

type Screen =
  | { name: 'load' }
  | { name: 'unauthenticated' }
  | { name: 'list' }
  | { name: 'pick' }
  | { name: 'manual'; notice?: string }
  | { name: 'next'; added: string }
  | { name: 'empty' }
  | { name: 'recap' };

/** The interactive flow (states `repos-*`); returns the repos to write. */
export async function chooseRepositories(ctx: InstallContext, ui: Ui): Promise<string[]> {
  let suggestions: Suggestion[] = [];
  let fallback = false;
  let sawList = false;
  let loginOffered = false;
  let pickPrefill: string | undefined;
  const selection: Selection = { picked: [], manual: [] };
  const current = (): string[] => selectedRepos(suggestions, selection);
  let screen: Screen = { name: 'load' };

  for (;;) {
    switch (screen.name) {
      case 'load': {
        if (!ctx.gh.authStatus().ok) {
          screen = loginOffered ? { name: 'manual' } : { name: 'unauthenticated' };
          break;
        }
        const spinner = ui.spinner(LOADING_MESSAGE);
        const now = ctx.now();
        const sources = await fetchSuggestionSources(ctx.gh, now);
        if (!sources.ok) {
          ui.stopSpinner();
          screen = { name: 'manual', notice: sources.timedOut ? GH_TIMEOUT_NOTICE : GH_ERROR_NOTICE };
          break;
        }
        suggestions = rankSuggestions({ ...sources, now });
        fallback = !suggestions.some((s) => s.source === 'contributed');
        spinner.stop('Looked at your GitHub activity');
        screen = suggestions.length === 0 ? { name: 'empty' } : { name: 'list' };
        break;
      }

      case 'unauthenticated': {
        const choice = await ui.select({
          message: "GitHub CLI isn't connected, so I can't suggest repos.",
          options: [
            ...(loginOffered ? [] : [{ value: 'connect' as const, label: 'Connect now (gh auth login)', hint: 'opens your browser, about 30 s' }]),
            { value: 'manual' as const, label: 'Type repos myself' },
            { value: 'skip' as const, label: 'Skip', hint: LATER },
          ],
        });
        if (choice === 'connect') {
          loginOffered = true;
          screen = ctx.gh.login() ? { name: 'load' } : { name: 'manual' };
        } else if (choice === 'manual') screen = { name: 'manual' };
        else if (choice === 'skip') {
          selection.picked = [];
          screen = { name: 'recap' };
        }
        break;
      }

      case 'list': {
        sawList = true;
        const n = suggestions.length;
        if (fallback) ui.line(FALLBACK_NOTICE, 'warn');
        ui.section(`Found ${pluralRepos(n)} you might want fleex to watch`, formatSuggestionRows(suggestions, ctx.now()));
        const choice = await ui.select({
          message: 'What should fleex watch?',
          initialValue: pickPrefill ? 'pick' : 'all',
          options: [
            { value: 'all' as const, label: `Add all ${n}` },
            { value: 'pick' as const, label: 'Let me pick', hint: 'choose by number, e.g. 1,3 or 1-3,5' },
            { value: 'none' as const, label: 'Add none', hint: 'you can add repos later' },
            { value: 'manual' as const, label: 'Type repos myself' },
          ],
        });
        if (choice === 'all') {
          selection.picked = suggestions.map((_, i) => i + 1);
          screen = { name: 'recap' };
        } else if (choice === 'pick') screen = { name: 'pick' };
        else if (choice === 'none') {
          selection.picked = [];
          screen = { name: 'recap' };
        } else if (choice === 'manual') {
          selection.picked = [];
          screen = { name: 'manual' };
        }
        break;
      }

      case 'pick': {
        const n = suggestions.length;
        const answer = await ui.text({
          message: 'Which ones? Type their numbers',
          help: 'e.g. 1,3  ·  1-3  ·  1-3,5',
          placeholder: '1-3,5',
          ...(pickPrefill ? { initialValue: pickPrefill } : {}),
          back: true,
          validate: (v) => {
            const r = parsePick(v, n);
            return r.ok ? undefined : r.error;
          },
          preview: (v) => {
            if (v.trim() === '') return undefined;
            const r = parsePick(v, n);
            if (!r.ok) return { tone: 'warn', text: r.error };
            const names = r.nums.map((k) => shortName(suggestions[k - 1]!.name));
            return { tone: 'ok', text: `${r.nums.length} selected: ${names.join(', ')}` };
          },
        });
        if (answer === BACK) {
          pickPrefill = undefined;
          screen = { name: 'list' };
          break;
        }
        const r = parsePick(answer, n);
        if (r.ok) {
          selection.picked = r.nums;
          pickPrefill = compressSelection(r.nums);
          screen = { name: 'recap' };
        }
        break;
      }

      case 'manual': {
        if (screen.notice) ui.line(screen.notice, 'warn');
        const repos = current();
        if (repos.length > 0) ui.section('Repos added so far', repos.map((r) => `${styleText('green', '✓')} ${r}`));
        const answer = await ui.text({
          message: 'Repository to watch',
          help: 'org/repo, or org/* to watch every repo of an org',
          placeholder: 'e.g. lumen-travel/web-front',
          back: true,
          validate: (v) => {
            const r = validateRepoInput(v, current());
            return r.ok ? undefined : r.error;
          },
        });
        if (answer === BACK) {
          screen = { name: 'recap' };
          break;
        }
        const r = validateRepoInput(answer, current());
        if (r.ok) {
          selection.manual.push(r.repo);
          screen = { name: 'next', added: r.repo };
        }
        break;
      }

      case 'next': {
        const choice: 'another' | 'done' | typeof BACK = await ui.select({
          message: `Added ${screen.added}. What next?`,
          back: true,
          options: [
            { value: 'another' as const, label: 'Add another' },
            { value: 'done' as const, label: 'Done, continue →' },
          ],
        });
        screen = choice === 'done' ? { name: 'recap' } : { name: 'manual' };
        break;
      }

      case 'empty': {
        const choice = await ui.select({
          message: "I couldn't find any repo to suggest. That's fine for a new account.",
          options: [
            { value: 'manual' as const, label: 'Type repos myself' },
            { value: 'skip' as const, label: 'Skip for now', hint: 'add them later with fleex repo register' },
          ],
        });
        screen = choice === 'manual' ? { name: 'manual' } : { name: 'recap' };
        break;
      }

      case 'recap': {
        const repos = current();
        if (repos.length === 0) ui.section('fleex will watch no repos yet', [styleText('dim', 'none — add later with fleex repo register')]);
        else ui.section(`fleex will watch ${pluralRepos(repos.length)}`, repos.map((r) => `• ${r}`));
        const choice = await ui.select({
          message: 'All good?',
          back: true,
          options: [
            { value: 'continue' as const, label: 'Continue' },
            { value: 'add' as const, label: 'Add a repo by hand' },
            { value: 'change' as const, label: 'Change', hint: 'keeps your current pick' },
          ],
        });
        if (choice === 'continue') return repos;
        if (choice === 'add') screen = { name: 'manual' };
        else {
          // Change (or Esc): back to the list with the pick pre-filled (T7).
          pickPrefill = selection.picked.length > 0 ? compressSelection(selection.picked) : undefined;
          screen = sawList ? { name: 'list' } : { name: 'manual' };
        }
        break;
      }
    }
  }
}

export const repositoriesStep: InstallerStep = {
  id: 'repositories',
  title: 'Repositories',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    // Without a terminal nobody can validate a suggestion: keep today's default (D10).
    const repos = ctx.interactive ? await chooseRepositories(ctx, ui) : [FLEEX_REPO];
    ctx.store.writeRepositories(ctx.answers.sqlitePath, repos);
    ctx.results.repositories = repos;
  },
  summary(ctx) {
    const repos = ctx.results.repositories ?? [];
    if (!ctx.interactive) return `${FLEEX_REPO} (default; suggestions need a terminal)`;
    if (repos.length === 0) return 'none';
    return `${pluralRepos(repos.length)}: ${repos.map(shortName).join(', ')}`;
  },
};
