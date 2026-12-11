import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * - `loading`: a suggestion is on its way ("Suggesting a name…").
 * - `suggested`: the field holds Haiku's name.
 * - `failed`: none came (503, timeout, network): the field is left as it was.
 * - `idle`: nothing asked, or the answer was dropped because the user typed meanwhile.
 */
export type SuggestionState = 'idle' | 'loading' | 'suggested' | 'failed';

/** The server gives up after 10 s (S8); a little more here so its 503 normally arrives first. */
export const SUGGESTION_TIMEOUT_MS = 12_000;

interface Options {
  /** Fetch a name. Rejects when there is none. */
  request: (signal: AbortSignal) => Promise<string>;
  /** Ask as soon as the hook mounts — the save modal opening (U6). Off for a restore, which comes named. */
  auto: boolean;
  initialName?: string;
}

/**
 * The Version name field of the save modal (RG-10). Never blocks anything: the answer fills the field only when
 * the field still holds what it held when the question was asked, so a name typed during the loading is never
 * overwritten — while ↻ (`regenerate`) does replace a name typed before it was pressed. An answer that arrives
 * after `stop()` (the user saved) or after unmount is ignored.
 */
export function useNameSuggestion({ request, auto, initialName = '' }: Options) {
  const [name, setNameState] = useState(initialName);
  const [state, setState] = useState<SuggestionState>(auto ? 'loading' : 'idle');
  const nameRef = useRef(initialName);
  const seq = useRef(0);
  const requestRef = useRef(request);
  requestRef.current = request;

  const setName = useCallback((value: string) => {
    nameRef.current = value;
    setNameState(value);
  }, []);

  const regenerate = useCallback(() => {
    const mine = ++seq.current;
    const askedWith = nameRef.current;
    setState('loading');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SUGGESTION_TIMEOUT_MS);
    requestRef.current(ctrl.signal).then(
      (suggestion) => {
        if (seq.current !== mine) return;
        if (nameRef.current === askedWith) {
          setName(suggestion);
          setState('suggested');
        } else {
          setState('idle');
        }
      },
      () => {
        if (seq.current === mine) setState('failed');
      },
    ).finally(() => clearTimeout(timer));
  }, [setName]);

  /** Drop any answer still on its way (the version is being saved). */
  const stop = useCallback(() => {
    seq.current++;
    setState((s) => (s === 'loading' ? 'idle' : s));
  }, []);

  useEffect(() => {
    if (auto) regenerate();
    return () => {
      seq.current++;
    };
    // Once, when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { name, setName, state, regenerate, stop };
}
