/**
 * You (RG-YOU): the same four answers as the former wizard, pre-filled, shown
 * at once and kept with one key. Editing opens one field at a time.
 */
import { styleText } from 'node:util';
import type { InstallerStep } from '../step.ts';
import { BACK } from '../ui/ui.ts';
import type { InstallAnswers } from '../state.ts';
import { expandHome, normalizeMention, tildify } from '../lib/paths.ts';

interface Field {
  key: keyof InstallAnswers;
  label: string;
  hint?: string;
  question: string;
  empty: string;
  normalize(raw: string, home: string): string;
}

export const FIELDS: Field[] = [
  {
    key: 'displayName',
    label: 'Display name',
    question: 'How should I call you?',
    empty: 'Type a name, e.g. Camille',
    normalize: (raw) => raw.trim(),
  },
  {
    key: 'mentionName',
    label: 'Mention name',
    hint: 'how agents tag you in tickets',
    question: 'How should agents mention you?',
    empty: 'Type a mention name, e.g. camille',
    normalize: (raw) => normalizeMention(raw),
  },
  {
    key: 'basePath',
    label: 'Base path',
    hint: 'where workspaces are created',
    question: 'Where should repositories and worktrees be stored?',
    empty: 'Type a folder, e.g. ~/projects',
    normalize: (raw, home) => expandHome(raw.trim(), home),
  },
  {
    key: 'sqlitePath',
    label: 'SQLite path',
    hint: 'one file per workspace',
    question: 'Where should the SQLite database file be stored?',
    empty: 'Type a file path, e.g. ~/.fleex/fleex.db',
    normalize: (raw, home) => expandHome(raw.trim(), home),
  },
];

function recapLines(answers: InstallAnswers, home: string): string[] {
  return FIELDS.map((f) => {
    const raw = answers[f.key];
    const value = f.key === 'mentionName' ? `@${raw}` : f.key === 'displayName' ? raw : tildify(raw, home);
    return `${f.label.padEnd(14)} ${styleText('bold', value)}${f.hint ? styleText('dim', `  ${f.hint}`) : ''}`;
  });
}

export const youStep: InstallerStep = {
  id: 'you',
  title: 'You',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    if (!ctx.interactive) return;
    const home = ctx.paths.home;
    for (;;) {
      ui.section('About you', recapLines(ctx.answers, home));
      const choice = await ui.select({
        message: 'Pre-filled from your system. Keep these?',
        options: [
          { value: 'keep' as const, label: 'Keep and continue' },
          { value: 'edit' as const, label: 'Edit a field', hint: 'one question per screen' },
        ],
      });
      if (choice === 'keep') return;
      const key = await ui.select({
        message: 'Which one?',
        options: FIELDS.map((f) => ({ value: f.key, label: f.label })),
      });
      if (key === BACK) continue;
      const field = FIELDS.find((f) => f.key === key)!;
      const answer = await ui.text({
        message: field.question,
        initialValue: field.key === 'displayName' || field.key === 'mentionName' ? ctx.answers[field.key] : tildify(ctx.answers[field.key], home),
        validate: (v) => (field.normalize(v, home) === '' ? field.empty : undefined),
      });
      if (answer !== BACK) ctx.answers[field.key] = field.normalize(answer, home);
    }
  },
  summary: (ctx) => `${ctx.answers.displayName} (@${ctx.answers.mentionName})`,
};
