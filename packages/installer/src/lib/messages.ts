/** Texts built from the install's progress: the steps header and the Ctrl-C message. */

export const INSTALL_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/oliviermadre/fleex/main/install.sh | bash';

export type StepStatus = 'done' | 'current' | 'todo';

/** Every step of the run, with where it stands relative to `currentIndex`. */
export function stepsHeader(titles: readonly string[], currentIndex: number): Array<{ title: string; status: StepStatus }> {
  return titles.map((title, i) => ({
    title,
    status: i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo',
  }));
}

/** The lines shown after Ctrl-C (RG-INT). */
export function buildInterruptedMessage(input: {
  completed: readonly string[];
  current: string | null;
}): { title: string; detail: string; next: string; command: string } {
  let detail: string;
  if (input.completed.length === 0) detail = 'Nothing was written.';
  else if (input.current) {
    detail = `Saved: ${input.completed.join(', ')}. Nothing from ${input.current} on was written.`;
  } else detail = `Saved: ${input.completed.join(', ')}.`;
  return {
    title: 'Installation cancelled.',
    detail,
    next: 'Run the same command again to start over — your answers will be pre-filled.',
    command: INSTALL_COMMAND,
  };
}
