/**
 * The terminal UI, on @clack/core prompts with clack's look (`┌ │ ◆ ◇ └`).
 *
 * Select and text are drawn here rather than with @clack/prompts so that the
 * field can show a live preview under the input and the footer can say what
 * Esc does. Clack treats Esc and Ctrl-C alike (both cancel); the installer
 * does not (S10): Ctrl-C always cancels the install, Esc only goes back, and
 * only on screens that ask for it. A keypress listener records which key
 * caused the cancel.
 */
import { stdin } from 'node:process';
import readline from 'node:readline';
import { styleText } from 'node:util';
import { SelectPrompt, TextPrompt, ConfirmPrompt, isCancel, settings } from '@clack/core';
import {
  intro as clackIntro,
  spinner as clackSpinner,
  S_BAR,
  S_BAR_END,
  S_RADIO_ACTIVE,
  S_RADIO_INACTIVE,
  S_STEP_ACTIVE,
  S_STEP_CANCEL,
  S_STEP_ERROR,
  S_STEP_SUBMIT,
  symbol,
} from '@clack/prompts';
import { BACK, CancelledError, type Back, type SelectOpts, type Spinner, type TextOpts, type Tone, type Ui } from './ui.ts';
import type { StepStatus } from '../lib/messages.ts';

/** Exit code of a process ended by Ctrl-C (128 + SIGINT). */
const EXIT_SIGINT = 130;

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string): string => styleText(style, text);
const out = (text: string): void => {
  process.stdout.write(text + '\n');
};

const TONE_MARK: Record<Tone, string> = {
  ok: paint('green', '✓'),
  warn: paint('yellow', '▲'),
  error: paint('red', '✗'),
  info: paint('cyan', '●'),
  dim: paint('dim', '○'),
};

// Esc must never cancel by default: it is re-enabled per prompt when the
// screen offers "back".
settings.aliases.delete('escape');

/**
 * Run one prompt, turning clack's cancel into BACK (Esc, when allowed) or a
 * CancelledError (Ctrl-C).
 */
/** The key that ended the current prompt, read by the renders to draw Esc as "back", not as a cancel. */
let last: 'escape' | 'ctrl-c' | null = null;
const wentBack = (): boolean => last === 'escape';
const backLine = (message: string): string =>
  `${paint('gray', S_BAR)}\n${paint('gray', S_STEP_SUBMIT)}  ${paint('dim', message)}\n${paint('gray', S_BAR)}  ${paint('dim', '← back')}`;

async function guarded<T>(back: boolean, run: () => Promise<T | symbol | undefined>): Promise<T | Back> {
  last = null;
  const onKey = (_s: string | undefined, key: { name?: string; ctrl?: boolean } | undefined): void => {
    if (key?.name === 'escape') last = 'escape';
    else if (key?.ctrl && key.name === 'c') last = 'ctrl-c';
    else last = null;
  };
  readline.emitKeypressEvents(stdin);
  stdin.prependListener('keypress', onKey);
  if (back) settings.aliases.set('escape', 'cancel');
  try {
    const result = await run();
    if (isCancel(result)) {
      if (back && last === 'escape') return BACK;
      throw new CancelledError();
    }
    return result as T;
  } finally {
    stdin.off('keypress', onKey);
    settings.aliases.delete('escape');
  }
}

function footer(parts: string[]): string {
  return `${paint('cyan', S_BAR_END)}  ${paint('dim', parts.join(' · '))}`;
}

function titleLine(state: string, message: string): string {
  return `${paint('gray', S_BAR)}\n${symbol(state as 'active')}  ${message}`;
}

export function createClackUi(): Ui {
  let activeSpinner: { spinner: ReturnType<typeof clackSpinner>; detach: () => void } | null = null;

  const clearSpinner = (): void => {
    if (!activeSpinner) return;
    const { spinner, detach } = activeSpinner;
    activeSpinner = null;
    detach();
    spinner.clear();
  };

  /**
   * Ctrl-C typed while a spinner runs: hand it to the SIGINT handler the
   * runner installed (it prints what was saved and exits 130), as if the
   * terminal had sent the signal. Without a handler, exit 130 directly.
   */
  const interruptFromSpinner = (): void => {
    clearSpinner();
    if (!process.emit('SIGINT', 'SIGINT')) process.exit(EXIT_SIGINT);
  };

  return {
    intro(title) {
      clackIntro(paint(['bgCyan', 'black'], ` ${title} `));
    },

    header(steps) {
      const mark: Record<StepStatus, (t: string) => string> = {
        done: (t) => paint('green', `✓ ${t}`),
        current: (t) => paint(['cyan', 'bold'], `● ${t}`),
        todo: (t) => paint('dim', `○ ${t}`),
      };
      out(paint('gray', S_BAR));
      out(`${paint('gray', S_BAR)}  ${steps.map((s) => mark[s.status](s.title)).join(paint('dim', '  ›  '))}`);
    },

    section(title, lines = []) {
      out(paint('gray', S_BAR));
      out(`${paint('green', S_STEP_SUBMIT)}  ${title}`);
      for (const l of lines) out(`${paint('gray', S_BAR)}  ${l}`);
    },

    line(text, tone) {
      out(`${paint('gray', S_BAR)}  ${tone ? `${TONE_MARK[tone]} ` : ''}${tone === 'warn' ? paint('yellow', text) : text}`);
    },

    stepDone(title, summary) {
      out(paint('gray', S_BAR));
      out(`${paint('green', S_STEP_SUBMIT)}  ${paint('bold', title)} ${paint('dim', '·')} ${summary}`);
    },

    success(text) {
      out(paint('gray', S_BAR));
      out(`${paint('green', S_STEP_ACTIVE)}  ${paint(['green', 'bold'], text)}`);
    },

    outro(text) {
      out(paint('gray', S_BAR));
      out(`${paint('gray', S_BAR_END)}  ${text}\n`);
    },

    cancelled(m) {
      out(paint('gray', S_BAR));
      out(`${paint('red', S_STEP_CANCEL)}  ${paint('red', m.title)}`);
      out(`${paint('gray', S_BAR)}  ${m.detail}`);
      out(`${paint('gray', S_BAR_END)}  ${m.next}`);
      out(`\n  ${paint('bold', m.command)}\n`);
    },

    select<T>(opts: SelectOpts<T>) {
      const back = opts.back === true;
      const help = back ? ['↑/↓ move', 'Enter confirm', 'Esc back'] : ['↑/↓ move', 'Enter confirm'];
      return guarded<T>(back, () =>
        new SelectPrompt<{ value: T; label: string; hint?: string }>({
          options: opts.options,
          ...(opts.initialValue !== undefined ? { initialValue: opts.initialValue } : {}),
          render() {
            const head = titleLine(this.state, opts.message);
            const current = this.options[this.cursor];
            if (this.state === 'submit') return `${head}\n${paint('gray', S_BAR)}  ${paint('dim', current?.label ?? '')}`;
            if (this.state === 'cancel') {
              if (wentBack()) return backLine(opts.message);
              return `${head}\n${paint('gray', S_BAR)}  ${paint(['strikethrough', 'dim'], current?.label ?? '')}`;
            }
            const rows = this.options.map((o, i) =>
              i === this.cursor
                ? `${paint('green', S_RADIO_ACTIVE)} ${o.label}${o.hint ? ` ${paint('dim', `(${o.hint})`)}` : ''}`
                : `${paint('dim', S_RADIO_INACTIVE)} ${paint('dim', o.label)}`,
            );
            return `${head}\n${rows.map((r) => `${paint('cyan', S_BAR)}  ${r}`).join('\n')}\n${footer(help)}\n`;
          },
        }).prompt(),
      );
    },

    text(opts: TextOpts) {
      const back = opts.back === true;
      const help = back ? ['Enter to confirm', 'Esc to go back'] : ['Enter to confirm'];
      return guarded<string>(back, () =>
        new TextPrompt({
          ...(opts.initialValue !== undefined ? { initialValue: opts.initialValue } : {}),
          validate: (v) => opts.validate?.(v ?? ''),
          render() {
            const state = this.state;
            const bar = state === 'error' ? paint('yellow', S_BAR) : paint('cyan', S_BAR);
            const head = state === 'error'
              ? `${paint('gray', S_BAR)}\n${paint('yellow', S_STEP_ERROR)}  ${opts.message}`
              : titleLine(state, opts.message);
            if (state === 'submit') return `${head}\n${paint('gray', S_BAR)}  ${paint('dim', this.value ?? '')}`;
            if (state === 'cancel') {
              if (wentBack()) return backLine(opts.message);
              return `${head}\n${paint('gray', S_BAR)}  ${paint(['strikethrough', 'dim'], this.userInput)}`;
            }
            const placeholder = opts.placeholder
              ? paint('inverse', opts.placeholder[0] ?? '') + paint('dim', opts.placeholder.slice(1))
              : paint(['inverse', 'hidden'], '_');
            const input = this.userInput ? this.userInputWithCursor : placeholder;
            const lines = [head];
            if (opts.help) lines.push(`${bar}  ${paint('dim', opts.help)}`);
            lines.push(`${bar}  ${paint('cyan', '›')} ${input}`);
            const preview = state === 'error' ? { tone: 'warn' as const, text: this.error } : opts.preview?.(this.userInput);
            if (preview && preview.text) {
              lines.push(
                `${bar}  ${preview.tone === 'ok' ? paint('green', '✓') : paint('yellow', '▲')}  ${preview.tone === 'ok' ? preview.text : paint('yellow', preview.text)}`,
              );
            }
            lines.push(`${state === 'error' ? paint('yellow', S_BAR_END) : paint('cyan', S_BAR_END)}  ${paint('dim', help.join(' · '))}`);
            return lines.join('\n') + '\n';
          },
        }).prompt(),
      );
    },

    async confirm(opts) {
      const result = await guarded<boolean>(false, () =>
        new ConfirmPrompt({
          active: 'Yes',
          inactive: 'No',
          initialValue: opts.initialValue,
          render() {
            const head = titleLine(this.state, opts.message);
            if (this.state === 'submit' || this.state === 'cancel') {
              return `${head}\n${paint('gray', S_BAR)}  ${paint('dim', this.value ? 'Yes' : 'No')}`;
            }
            const yes = this.value ? `${paint('green', S_RADIO_ACTIVE)} Yes` : `${paint('dim', S_RADIO_INACTIVE)} ${paint('dim', 'Yes')}`;
            const no = !this.value ? `${paint('green', S_RADIO_ACTIVE)} No` : `${paint('dim', S_RADIO_INACTIVE)} ${paint('dim', 'No')}`;
            return `${head}\n${paint('cyan', S_BAR)}  ${yes} ${paint('dim', '/')} ${no}\n${footer(['←/→ or y/n', 'Enter confirm'])}\n`;
          },
        }).prompt(),
      );
      return result === true;
    },

    spinner(message): Spinner {
      const s = clackSpinner();
      s.start(message);
      // While the spinner runs, clack's block() puts stdin in raw mode: Ctrl-C
      // reaches us as a key, not as SIGINT, and block() would answer it with
      // process.exit(0) and a generic "Canceled". Catch the key first and
      // take the installer's own interrupt path instead (message, exit 130).
      const onKey = (_s: string | undefined, key: { name?: string; ctrl?: boolean } | undefined): void => {
        if (key?.ctrl && key.name === 'c') interruptFromSpinner();
      };
      readline.emitKeypressEvents(stdin);
      stdin.prependListener('keypress', onKey);
      activeSpinner = { spinner: s, detach: () => stdin.off('keypress', onKey) };
      const mine = activeSpinner;
      return {
        stop(done, tone) {
          if (activeSpinner !== mine) return;
          activeSpinner = null;
          mine.detach();
          if (tone === 'warn' || tone === 'error') s.error(done);
          else s.stop(done);
        },
      };
    },

    stopSpinner() {
      clearSpinner();
    },
  };
}

