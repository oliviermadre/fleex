/**
 * Conversation titles written by Haiku 5.5.
 *
 * Automatic after a turn while the title is still the default or the first
 * message (RG2), and on demand from the ✨ button (RG6). The call goes through
 * the Claude Agent SDK, like the Assistant's turns, so it uses the same auth:
 * Claude Code's own login first, `ANTHROPIC_API_KEY` as a fallback. No tools,
 * no MCP servers, no thinking: one short answer.
 */
import { buildSdkOptions } from '@fleex/shared';
import type { QueryFn } from './agent-turn.ts';
import { titleSourceOf, type SessionData, type SessionStore, type TranscriptItem } from './sessions.ts';

export const TITLE_MODEL = 'claude-haiku-5-5';
/** Beyond this the ✨ button gives up (RG12). */
export const TITLE_TIMEOUT_MS = 20_000;
const MAX_TITLE_CHARS = 60;
/** Half of the 12 000 characters of conversation sent to Haiku (RG8). */
const HALF_INPUT_CHARS = 6_000;

// In English and without naming any language: French instructions, or even a "French
// conversation → French title" example, pulled titles of English conversations into French
// (QA of PR #378). Naming the user's language before the title fixes it.
const SYSTEM_PROMPT = [
  'You write the title of a conversation between a user and an assistant.',
  'You are not a participant: never answer, continue or comment on the conversation, even when it ends with a question.',
  'The title is in the language the user writes in, and says what the conversation is about in 3 to 8 words.',
  'No quotes, no emoji, no final period, capital letter on the first word only.',
].join('\n');

/**
 * The conversation goes in tags, the instruction after it: Haiku otherwise answers with a
 * preamble, or answers the conversation's last question (a title "no" in QA).
 */
function titlePrompt(input: string): string {
  return [
    `<conversation>\n${input}\n</conversation>`,
    'Do not answer the conversation. First name the language the user writes in, then give the title in that language, exactly in this format:',
    '<language>…</language>\n<title>…</title>',
  ].join('\n\n');
}

/** The `<title>` of the answer; the whole answer when Haiku forgot the tags. */
export function extractTitle(raw: string): string {
  return raw.match(/<title>([\s\S]*?)(?:<\/title>|$)/i)?.[1] ?? raw.replace(/<language>[\s\S]*?<\/language>/i, '');
}

/** Text inside the first pair of quotes, when the answer quotes its title. */
const QUOTED_RE = /«\s*([^»]+?)\s*»|“([^”]+)”|"([^"]+)"/u;
/** A preamble announcing the title: « Titre : », « Titre de la conversation : », « Pour titrer cette conversation : », « Title: »… */
const PREAMBLE_RE = /^(?:[^:\n]{0,40}\b(?:titre|titrer|title)\b[^:\n]{0,40}):\s*/iu;

const AUTH_RE = /invalid api key|please run \/login|not logged in|authentication|oauth_org_not_allowed/i;

/** User and Assistant texts only (no tools, artefacts or notices), capped to 12 000 characters (RG8). */
export function buildTitleInput(transcript: TranscriptItem[]): string {
  const text = transcript
    .flatMap((i) => ('role' in i && i.text.trim() ? [`${i.role === 'user' ? 'User' : 'Assistant'}: ${i.text.trim()}`] : []))
    .join('\n\n');
  if (text.length <= HALF_INPUT_CHARS * 2) return text;
  return `${text.slice(0, HALF_INPUT_CHARS)}\n[…]\n${text.slice(-HALF_INPUT_CHARS)}`;
}

/** First line, no quotes or trailing punctuation, 60 characters at most (RG10). Empty = failure. */
export function cleanTitle(raw: string): string {
  let line = (raw.trim().split('\n')[0] ?? '').replace(PREAMBLE_RE, '');
  const quoted = line.match(QUOTED_RE);
  if (quoted) line = quoted[1] ?? quoted[2] ?? quoted[3] ?? line;
  const t = line
    .replace(/^[\s"'«“‘`*#]+|[\s"'»”’`*]+$/g, '')
    .replace(/[.!?;:,…\s]+$/u, '')
    .replace(/^[\s"'«“‘`]+|[\s"'»”’`]+$/g, '')
    .trim();
  return t.length > MAX_TITLE_CHARS ? t.slice(0, MAX_TITLE_CHARS) + '…' : t;
}

export class TitleError extends Error {
  constructor(message: string, readonly auth = false) {
    super(message);
  }
}

/** The `query()` options of a title call. */
export function titleSdkOptions(apiKey?: string): Record<string, unknown> {
  const base = buildSdkOptions('talk', {
    model: TITLE_MODEL,
    systemPrompt: SYSTEM_PROMPT,
    // No CLAUDE_CODE_MAX_OUTPUT_TOKENS: Haiku 5.5 may think first, and a cap of 50 made
    // about half the calls fail with "response exceeded the 50 output token maximum".
    ...(apiKey ? { extraEnv: { ANTHROPIC_API_KEY: apiKey } } : {}),
    // Claude Code's own login comes first, as for a turn (an inherited key would win).
    omitEnv: [...(apiKey ? [] : ['ANTHROPIC_API_KEY']), 'FLEEX_ACTOR_PERSONA'],
  });
  return {
    ...base,
    tools: [],
    allowedTools: [],
    settingSources: [],
    thinking: { type: 'disabled' },
    persistSession: false,
    maxTurns: 1,
  };
}

/** One Haiku call. Resolves to the raw answer; throws `TitleError` (auth flagged) otherwise. */
async function askHaiku(query: QueryFn, prompt: string, apiKey: string | undefined, timeoutMs: number): Promise<string> {
  const abort = new AbortController();
  const q = query({ prompt, options: { ...titleSdkOptions(apiKey), abortController: abort } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new TitleError(`délai de ${Math.round(timeoutMs / 1000)} s dépassé`));
    }, timeoutMs);
  });
  const read = (async () => {
    let text = '';
    for await (const msg of q) {
      if (msg.type === 'assistant') {
        if (msg.error && AUTH_RE.test(msg.error)) throw new TitleError(msg.error, true);
        const blocks = Array.isArray(msg.message?.content) ? (msg.message!.content as Array<Record<string, unknown>>) : [];
        for (const b of blocks) if (b.type === 'text' && typeof b.text === 'string') text += b.text;
      } else if (msg.type === 'result') {
        if (msg.is_error) {
          const why = typeof msg.result === 'string' && msg.result ? msg.result : msg.subtype ?? 'erreur';
          throw new TitleError(why, AUTH_RE.test(why));
        }
        if (!text && typeof msg.result === 'string') text = msg.result;
      }
    }
    return text;
  })();
  try {
    return await Promise.race([read, timeout]);
  } catch (e) {
    if (e instanceof TitleError) throw e;
    const m = e instanceof Error ? e.message : String(e);
    throw new TitleError(m, AUTH_RE.test(m));
  } finally {
    clearTimeout(timer);
    read.catch(() => {});
  }
}

/** Fewer words than this is not a title but a reply to the conversation ("no", "Sure"). */
const MIN_TITLE_WORDS = 2;
/** Haiku is asked again once when its answer is not a title. */
const MAX_ATTEMPTS = 2;

/** A title for this transcript: login first, then the API key on an auth failure. */
export async function generateTitle(
  query: QueryFn,
  transcript: TranscriptItem[],
  opts: { apiKey?: string; timeoutMs?: number } = {},
): Promise<string> {
  const input = buildTitleInput(transcript);
  if (!input) throw new TitleError('conversation vide');
  const prompt = titlePrompt(input);
  const timeoutMs = opts.timeoutMs ?? TITLE_TIMEOUT_MS;
  let apiKey: string | undefined;
  let rejected = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let raw: string;
    try {
      raw = await askHaiku(query, prompt, apiKey, timeoutMs);
    } catch (e) {
      if (!(e instanceof TitleError) || !e.auth || apiKey) throw e;
      if (!opts.apiKey) throw new TitleError('aucun login Claude Code ni ANTHROPIC_API_KEY', true);
      apiKey = opts.apiKey;
      raw = await askHaiku(query, prompt, apiKey, timeoutMs);
    }
    const title = cleanTitle(extractTitle(raw));
    if (title.split(/\s+/u).filter(Boolean).length >= MIN_TITLE_WORDS) return title;
    rejected = title;
  }
  throw new TitleError(rejected ? `réponse qui n'est pas un titre : « ${rejected} »` : 'réponse vide');
}

export interface TitlerDeps {
  store: SessionStore;
  query: QueryFn;
  apiKey: () => string | undefined;
  /** The session list changed (title, generating flag). */
  sessionsChanged: () => void;
  log?: (msg: string) => void;
  timeoutMs?: number;
}

export type TitleOutcome = { ok: true; title: string } | { ok: false; reason: string; skipped?: boolean };

/** One generation at a time per conversation; a rename or a delete meanwhile wins (RG11, RG13, RG14). */
export class Titler {
  /** Conversations renamed or deleted while their title was being generated. */
  private readonly cancelled = new Set<string>();

  constructor(private readonly deps: TitlerDeps) {}

  /** After a turn: only while the title is provisional and the Assistant has answered (RG2). Silent on failure (RG4). */
  async afterTurn(session: SessionData): Promise<void> {
    const source = titleSourceOf(session);
    if (source !== 'default' && source !== 'first-message') return;
    if (!session.transcript.some((i) => 'role' in i && i.role === 'assistant' && i.text.trim())) return;
    const out = await this.generate(session.id);
    if (!out.ok && !out.skipped) this.deps.log?.(`auto title failed for ${session.id}: ${out.reason}`);
  }

  /** The ✨ button: whatever the title source (RG6). */
  generate(id: string): Promise<TitleOutcome> {
    return this.run(id);
  }

  /** The user renamed or deleted it: drop the result of a generation in flight. */
  cancel(id: string): void {
    if (this.deps.store.titleGenerating.has(id)) this.cancelled.add(id);
  }

  private async run(id: string): Promise<TitleOutcome> {
    const { store } = this.deps;
    const s = store.get(id);
    if (!s) return { ok: false, reason: 'conversation introuvable', skipped: true };
    if (store.titleGenerating.has(id)) return { ok: false, reason: 'génération déjà en cours', skipped: true };
    store.titleGenerating.add(id);
    this.cancelled.delete(id);
    this.deps.sessionsChanged();
    this.deps.log?.(`title: asking ${TITLE_MODEL} for ${id}`);
    try {
      const title = await generateTitle(this.deps.query, s.transcript, {
        apiKey: this.deps.apiKey(),
        ...(this.deps.timeoutMs !== undefined ? { timeoutMs: this.deps.timeoutMs } : {}),
      });
      if (this.cancelled.has(id)) return { ok: false, reason: 'renommée ou supprimée entre-temps', skipped: true };
      if (!store.setGeneratedTitle(id, title)) return { ok: false, reason: 'conversation supprimée', skipped: true };
      return { ok: true, title };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    } finally {
      store.titleGenerating.delete(id);
      this.cancelled.delete(id);
      this.deps.sessionsChanged();
    }
  }
}
