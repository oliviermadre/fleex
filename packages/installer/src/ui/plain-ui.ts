/**
 * Without a terminal (CI, a pipe with no /dev/tty): no prompt, no animation,
 * one `[fleex]` line per thing worth knowing. Steps check `ctx.interactive`
 * before asking anything; a prompt reaching this UI is a bug.
 */
import type { Ui } from './ui.ts';

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;

export function createPlainUi(print: (line: string) => void = (l) => process.stdout.write(l + '\n')): Ui {
  // CI logs get plain text, whatever colors a step put in its lines.
  const write = (line: string): void => print(line.replace(ANSI, ''));
  const log = (text: string): void => write(`[fleex] ${text}`);
  const noPrompt = (): never => {
    throw new Error('The installer tried to ask a question without a terminal');
  };
  return {
    intro() {},
    header() {},
    section(title, lines = []) {
      log(title);
      for (const l of lines) if (l.trim()) write(`  ${l}`);
    },
    line(text) {
      log(text);
    },
    stepDone(title, summary) {
      log(`${title}: ${summary}`);
    },
    outro(text) {
      log(text);
    },
    success(text) {
      log(text);
    },
    cancelled(m) {
      log(`${m.title} ${m.detail}`);
    },
    select: noPrompt,
    text: noPrompt,
    confirm: noPrompt,
    spinner() {
      return { stop() {} };
    },
    stopSpinner() {},
  };
}
