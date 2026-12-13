/**
 * The Repositories step, screen by screen (spec §3 and its recette table).
 * What matters: every path ends on a named choice, the pick is never lost
 * when going back, and GitHub trouble never blocks the install.
 */
import { describe, it, expect, vi } from 'vitest';
import { repositoriesStep, GH_TIMEOUT_NOTICE, FALLBACK_NOTICE, GH_ERROR_NOTICE } from '../src/steps/repositories.ts';
import { BACK } from '../src/ui/ui.ts';
import { ScriptedUi, makeContext, fakeGh, contrib, orgRepo, NOMINAL_CONTRIBUTIONS, CTRL_C, type Answer } from './helpers.ts';

async function run(gh: ReturnType<typeof fakeGh>, script: Answer[]) {
  const ctx = makeContext({ gh });
  const ui = new ScriptedUi(script);
  await repositoriesStep.run(ctx, ui);
  expect(ui.remaining).toBe(0);
  return { ctx, ui, written: ctx.store.repositories, summary: repositoriesStep.summary(ctx) };
}

const nominal = () => fakeGh({ contributions: NOMINAL_CONTRIBUTIONS, orgRepos: [orgRepo('lumen-travel/org-a', 1)] });
const menu = (ui: ScriptedUi) => ui.prompts.find((p) => p.message === 'What should fleex watch?')!;

describe('repos-suggested', () => {
  it('shows 10 suggestions plus fleex and "Add all 11" writes the 11 in list order', async () => {
    const { ui, written } = await run(nominal(), ['all', 'continue']);
    expect(ui.output).toContain('spinner: Looking at your GitHub activity from the last 6 months…');
    expect(ui.output).toContain('◇ Found 11 repos you might want fleex to watch');
    expect(menu(ui).options).toEqual(['Add all 11', 'Let me pick', 'Add none', 'Type repos myself']);
    expect(ui.output).toContain('◇ fleex will watch 11 repos');
    expect(written).toHaveLength(11);
    expect(written![0]).toBe('lumen-travel/repo-01');
    expect(written!.at(-1)).toBe('oliviermadre/fleex');
  });

  it('"Add none" really means none: fleex is not registered either', async () => {
    const { ui, written, summary } = await run(nominal(), ['none', 'continue']);
    expect(ui.output).toContain('◇ fleex will watch no repos yet');
    expect(written).toEqual([]);
    expect(summary).toBe('none');
  });

  it('shows the real count when there are fewer than ten suggestions', async () => {
    const gh = fakeGh({ contributions: [contrib('a/one', 3), contrib('a/two', 2), contrib('a/three', 1)] });
    const { ui } = await run(gh, ['all', 'continue']);
    expect(menu(ui).options![0]).toBe('Add all 4');
  });

  it('explains the fallback when the suggestions only come from the orgs', async () => {
    const gh = fakeGh({ orgRepos: [orgRepo('lumen-travel/a', 0), orgRepo('lumen-travel/b', 2)] });
    const { ui } = await run(gh, ['none', 'continue']);
    expect(ui.output).toContain(`warn: ${FALLBACK_NOTICE}`);
  });

  it('Esc does nothing on the list menu: it is not a way back', async () => {
    const { ui } = await run(nominal(), ['none', 'continue']);
    expect(menu(ui).back).toBe(false);
  });
});

describe('repos-pick', () => {
  it('writes the picked rows in list order', async () => {
    const { written, summary } = await run(nominal(), ['pick', '1-3,5', 'continue']);
    expect(written).toEqual(['lumen-travel/repo-01', 'lumen-travel/repo-02', 'lumen-travel/repo-03', 'lumen-travel/repo-05']);
    expect(summary).toBe('4 repos: repo-01, repo-02, repo-03, repo-05');
  });

  it('keeps the user in the field on a bad pick and accepts the corrected one', async () => {
    const { ui, written } = await run(nominal(), ['pick', '1-3,12', '5-3', '', '3-5', 'continue']);
    const field = ui.prompts.find((p) => p.message === 'Which ones? Type their numbers')!;
    expect(field.errors).toEqual([
      "12 isn't in the list (1–11)",
      '5-3 goes backwards. Did you mean 3-5?',
      'Pick at least one number, or press Esc and choose Add none',
    ]);
    expect(written).toHaveLength(3);
  });

  it('Esc in the field goes back to the menu with an empty field', async () => {
    const { ui } = await run(nominal(), ['pick', BACK, 'pick', '2', 'continue']);
    const fields = ui.prompts.filter((p) => p.message === 'Which ones? Type their numbers');
    expect(fields).toHaveLength(2);
    expect(fields[1]!.initialValue).toBeUndefined();
  });
});

describe('repos-recap', () => {
  it('"Change" goes back to the menu with the previous pick pre-filled (T7)', async () => {
    const { ui, written } = await run(nominal(), ['pick', '1-3,5', 'change', 'pick', '1-3,5', 'continue']);
    const fields = ui.prompts.filter((p) => p.message === 'Which ones? Type their numbers');
    expect(fields[1]!.initialValue).toBe('1-3,5');
    expect(ui.prompts.filter((p) => p.message === 'What should fleex watch?')[1]!.initialValue).toBe('pick');
    expect(written).toHaveLength(4);
  });

  it('Esc on the recap acts like Change', async () => {
    const { ui } = await run(nominal(), ['pick', '2', BACK, 'none', 'continue']);
    expect(ui.prompts.filter((p) => p.message === 'What should fleex watch?')).toHaveLength(2);
  });

  it('"Add a repo by hand" adds on top of the pick', async () => {
    const { written } = await run(nominal(), ['pick', '1-3,5', 'add', 'acme/tools', 'done', 'continue']);
    expect(written).toHaveLength(5);
    expect(written!.at(-1)).toBe('acme/tools');
  });

  it('keeps hand-typed repos through Change, even when the menu replaces the pick', async () => {
    const { written } = await run(nominal(), ['pick', '1-3,5', 'add', 'acme/tools', 'done', 'change', 'all', 'continue']);
    expect(written).toHaveLength(12);
  });
});

describe('repos-manual', () => {
  it('never ends on an empty Enter: each repo is followed by a named choice', async () => {
    const { ui, written } = await run(nominal(), ['manual', 'lumen-travel/booking-api', 'another', 'lumen-travel/*', 'done', 'continue']);
    expect(ui.prompts.filter((p) => p.message.startsWith('Added ')).map((p) => p.options)).toEqual([
      ['Add another', 'Done, continue →'],
      ['Add another', 'Done, continue →'],
    ]);
    expect(ui.output).toContain('◇ Repos added so far');
    expect(written).toEqual(['lumen-travel/booking-api', 'lumen-travel/*']);
  });

  it('refuses bad names, duplicates and an empty Enter without leaving the field', async () => {
    const { ui } = await run(nominal(), ['manual', 'a/b', 'another', '', 'lumen-travel', 'A/B', 'c/d', 'done', 'continue']);
    const second = ui.prompts.filter((p) => p.message === 'Repository to watch')[1]!;
    expect(second.errors).toEqual([
      'Type a repo name first. Nothing to add? Press Esc to skip',
      "“lumen-travel” isn't a repo name. Use org/repo, like lumen-travel/web-front",
      'A/B is already in your list',
    ]);
  });

  it('refuses by hand a repo already picked from the list', async () => {
    const { ui } = await run(nominal(), ['pick', '1', 'add', 'Lumen-Travel/Repo-01', BACK, 'continue']);
    expect(ui.prompts.find((p) => p.message === 'Repository to watch')!.errors).toEqual(['Lumen-Travel/Repo-01 is already in your list']);
  });

  it('Esc in the field goes to the recap with what was added so far', async () => {
    const { written } = await run(nominal(), ['manual', 'a/b', 'another', BACK, 'continue']);
    expect(written).toEqual(['a/b']);
  });

  it('Esc on "What next?" goes back to the field', async () => {
    const { ui } = await run(nominal(), ['manual', 'a/b', BACK, 'c/d', 'done', 'continue']);
    expect(ui.prompts.filter((p) => p.message === 'Repository to watch')).toHaveLength(2);
  });
});

describe('GitHub not available', () => {
  it('offers to connect gh, then suggests once connected (T6)', async () => {
    const gh = fakeGh({ authed: [false, true], loginSucceeds: true, contributions: NOMINAL_CONTRIBUTIONS });
    const { ui, written } = await run(gh, ['connect', 'all', 'continue']);
    const prompt = ui.prompts[0]!;
    expect(prompt.message).toBe("GitHub CLI isn't connected, so I can't suggest repos.");
    expect(prompt.options).toEqual(['Connect now (gh auth login)', 'Type repos myself', 'Skip']);
    expect(gh.calls).toContain('login');
    expect(written).toHaveLength(11);
  });

  it('falls back to typing when the login fails, and never offers it twice (D8)', async () => {
    const gh = fakeGh({ authed: false, loginSucceeds: false });
    const { ui, written } = await run(gh, ['connect', 'a/b', 'done', 'change', 'c/d', 'done', 'continue']);
    expect(ui.prompts.filter((p) => p.message.startsWith("GitHub CLI isn't connected"))).toHaveLength(1);
    expect(gh.calls.filter((c) => c === 'login')).toHaveLength(1);
    expect(written).toEqual(['a/b', 'c/d']);
  });

  it('"Skip" writes no repo', async () => {
    const { written } = await run(fakeGh({ authed: false }), ['skip', 'continue']);
    expect(written).toEqual([]);
  });

  it('goes straight to typing after 10 s without an answer, without retrying (D9)', async () => {
    vi.useFakeTimers();
    try {
      const gh = fakeGh({ contributions: 'hang', orgRepos: 'hang' });
      const ctx = makeContext({ gh });
      const ui = new ScriptedUi(['a/b', 'done', 'continue']);
      const done = repositoriesStep.run(ctx, ui);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(ui.prompts).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(ui.output).toContain(`warn: ${GH_TIMEOUT_NOTICE}`);
      expect(GH_TIMEOUT_NOTICE).toBe("Couldn't reach GitHub (no answer after 10 s). You can type your repos instead.");
      expect(gh.calls.filter((c) => c === 'contributions')).toHaveLength(1);
      expect(ctx.store.repositories).toEqual(['a/b']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes to typing with a notice when both GitHub calls fail', async () => {
    const gh = fakeGh({ contributions: new Error('rate limit'), orgRepos: new Error('network') });
    const { ui, written } = await run(gh, ['a/b', 'done', 'continue']);
    expect(ui.output).toContain(`warn: ${GH_ERROR_NOTICE}`);
    expect(gh.calls.filter((c) => c === 'contributions')).toHaveLength(1);
    expect(written).toEqual(['a/b']);
  });

  it('still suggests from the orgs when only the contributions call fails (S4)', async () => {
    const gh = fakeGh({ contributions: new Error('rate limit'), orgRepos: [1, 2, 3, 4, 5].map((d) => orgRepo(`lumen-travel/r${d}`, d)) });
    const { ui } = await run(gh, ['all', 'continue']);
    expect(ui.output).toContain(`warn: ${FALLBACK_NOTICE}`);
    expect(menu(ui).options![0]).toBe('Add all 6');
  });

  it('says so kindly when there is nothing to suggest, and offers no fleex row (S6)', async () => {
    const { ui, written } = await run(fakeGh(), ['skip', 'continue']);
    expect(ui.prompts[0]!.message).toBe("I couldn't find any repo to suggest. That's fine for a new account.");
    expect(ui.prompts[0]!.options).toEqual(['Type repos myself', 'Skip for now']);
    expect(written).toEqual([]);
  });

  it('"Change" without a list to go back to opens the manual field', async () => {
    const { ui } = await run(fakeGh(), ['skip', 'change', BACK, 'continue']);
    expect(ui.prompts.map((p) => p.message)).toContain('Repository to watch');
  });
});

describe('writes', () => {
  it('writes nothing before Continue: Ctrl-C on the menu leaves app_config alone', async () => {
    const ctx = makeContext({ gh: nominal() });
    await expect(repositoriesStep.run(ctx, new ScriptedUi([CTRL_C]))).rejects.toThrow('Installation cancelled');
    expect(ctx.store.writes).toEqual([]);
  });

  it('without a terminal, registers fleex alone and never asks GitHub (D10)', async () => {
    const gh = nominal();
    const ctx = makeContext({ gh, interactive: false });
    await repositoriesStep.run(ctx, new ScriptedUi([]));
    expect(ctx.store.repositories).toEqual(['oliviermadre/fleex']);
    expect(gh.calls).toEqual([]);
    expect(repositoriesStep.summary(ctx)).toBe('oliviermadre/fleex (default; suggestions need a terminal)');
  });
});
