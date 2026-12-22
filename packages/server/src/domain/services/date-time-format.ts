/**
 * `Intl.DateTimeFormat`, built once per locale and options, then reused.
 *
 * A formatter holds about 30 KB of native memory the garbage collector does not see, and Bun 1.3 never gives all of
 * it back (two blocks lost per formatter built). Built on every read, as the Factory's page did several times a
 * second, they fill the machine's memory over a few days. So: no `new Intl.DateTimeFormat` elsewhere in the server.
 */
const MAX = 256;
const cache = new Map<string, Intl.DateTimeFormat>();

/** The shared formatter for these options. Throws a RangeError on an unknown time zone, as the constructor does. */
export function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    /* time zones can come from a request: the oldest goes, so the cache cannot grow for ever */
    if (cache.size >= MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, f);
  }
  return f;
}
