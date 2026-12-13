/**
 * What a step may ask of the screen. Steps never touch clack directly: the
 * terminal implementation lives in `clack-ui.ts`, the CI one in `plain-ui.ts`,
 * and tests drive steps with a scripted fake.
 */
import type { StepStatus } from '../lib/messages.ts';

/** Returned by a prompt when the user pressed Esc on a screen that allows going back. */
export const BACK: unique symbol = Symbol('back');
export type Back = typeof BACK;

/** Thrown by a prompt when the user pressed Ctrl-C: the install stops. */
export class CancelledError extends Error {
  constructor() {
    super('Installation cancelled');
    this.name = 'CancelledError';
  }
}

export interface SelectOption<T> {
  value: T;
  label: string;
  hint?: string;
}

export interface SelectOpts<T> {
  message: string;
  options: SelectOption<T>[];
  initialValue?: T;
  /** Esc returns BACK. Without it, Esc does nothing. */
  back?: boolean;
}

export interface TextOpts {
  message: string;
  /** A dim line under the message, e.g. an example of the expected syntax. */
  help?: string;
  placeholder?: string;
  initialValue?: string;
  /** An error message, or undefined when the input is fine. Enter is refused while it fails. */
  validate?: (value: string) => string | undefined;
  /** A live line under the input, recomputed on every key. */
  preview?: (value: string) => { tone: 'ok' | 'warn'; text: string } | undefined;
  back?: boolean;
}

export type Tone = 'ok' | 'warn' | 'error' | 'info' | 'dim';

export interface Spinner {
  stop(message: string, tone?: Tone): void;
}

export interface Ui {
  /** Opening frame of the app (`┌ fleex installer`). */
  intro(title: string): void;
  /** Where the run stands, before each step. */
  header(steps: Array<{ title: string; status: StepStatus }>): void;
  /** A finished block: `◇  title` then its lines. */
  section(title: string, lines?: string[]): void;
  /** One line inside the frame, with an optional status mark. */
  line(text: string, tone?: Tone): void;
  /** `◇  Title · summary` once a step is done (`[fleex] Title: summary` without a terminal). */
  stepDone(title: string, summary: string): void;
  /** The closing line (`└ …`). */
  outro(text: string): void;
  /** A highlighted success line (`◆ …`). */
  success(text: string): void;
  /** `■ …`: the Ctrl-C banner. */
  cancelled(message: { title: string; detail: string; next: string; command: string }): void;
  select<T>(opts: SelectOpts<T>): Promise<T | Back>;
  text(opts: TextOpts): Promise<string | Back>;
  confirm(opts: { message: string; initialValue: boolean }): Promise<boolean>;
  spinner(message: string): Spinner;
  /** Stop any running spinner, e.g. before printing the Ctrl-C message. */
  stopSpinner(): void;
}
