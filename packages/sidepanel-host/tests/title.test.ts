import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QueryFn, QueryHandle, SdkMessage } from '../src/agent-turn.ts';
import { SessionStore, DEFAULT_TITLE, type SessionData } from '../src/sessions.ts';
import { buildTitleInput, cleanTitle, extractTitle, generateTitle, titleSdkOptions, Titler, TITLE_MODEL } from '../src/title.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleex-title-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

type Reply = SdkMessage[] | (() => Promise<SdkMessage[]>);

/** A `query` answering each call with the next scripted reply; records the calls. */
function haiku(...replies: Reply[]) {
  const calls: Array<{ prompt: string; options: Record<string, unknown> }> = [];
  const query: QueryFn = ({ prompt, options }) => {
    calls.push({ prompt, options });
    const reply = replies[calls.length - 1] ?? [];
    async function* gen(): AsyncGenerator<SdkMessage> {
      const msgs = typeof reply === 'function' ? await reply() : reply;
      for (const m of msgs) yield m;
    }
    const handle = gen() as unknown as QueryHandle;
    handle.interrupt = async () => {};
    return handle;
  };
  return { query, calls };
}

const answer = (text: string): SdkMessage[] => [
  { type: 'assistant', message: { content: [{ type: 'text', text }] } },
  { type: 'result', subtype: 'success', result: text },
];
const authFail: SdkMessage[] = [{ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }];

function answered(store: SessionStore, user = 'sur cette DB regarde les status', reply = 'Voici les statuts.'): SessionData {
  const s = store.create();
  store.maybeTitleFrom(s.id, user);
  s.transcript.push({ role: 'user', text: user }, { role: 'assistant', text: reply });
  return s;
}

describe('cleanTitle (RG10)', () => {
  it('keeps the first line, drops quotes and the final point', () => {
    expect(cleanTitle('"Statuts des commandes."\nAutre ligne')).toBe('Statuts des commandes');
    expect(cleanTitle('« Livraisons fleex » !')).toBe('Livraisons fleex');
  });
  it('drops the preamble Haiku sometimes puts before the title (answers seen in QA)', () => {
    expect(cleanTitle('Titre : Livraisons Fleex depuis le 14 octobre')).toBe('Livraisons Fleex depuis le 14 octobre');
    expect(cleanTitle('Titre de la conversation : « Livraisons Fleex depuis le 14 octobre »')).toBe('Livraisons Fleex depuis le 14 octobre');
    expect(cleanTitle('Pour titrer cette conversation : « Livraisons fleex depuis le 14 octobre »')).toBe('Livraisons fleex depuis le 14 octobre');
    expect(cleanTitle('Title: Open tickets on the QA board')).toBe('Open tickets on the QA board');
  });
  it('keeps a title whose colon is part of the subject', () => {
    expect(cleanTitle('Fleex : timeline compacte')).toBe('Fleex : timeline compacte');
    expect(cleanTitle('Titres de conversation : bouton ✨')).toBe('Titres de conversation : bouton ✨');
  });
  it('cuts at 60 characters and reports an empty answer as empty', () => {
    expect(cleanTitle('a'.repeat(80))).toBe('a'.repeat(60) + '…');
    expect(cleanTitle('  ""  ')).toBe('');
  });
});

describe('extractTitle', () => {
  it('keeps the <title> and drops the <language>', () => {
    expect(extractTitle('<language>French</language>\n<title>Livraisons fleex</title>')).toBe('Livraisons fleex');
    expect(extractTitle('<language>English</language>\n<title>Open tickets')).toBe('Open tickets');
    expect(extractTitle('<language>English</language> Open tickets').trim()).toBe('Open tickets');
    expect(extractTitle('Livraisons fleex')).toBe('Livraisons fleex');
  });
});

describe('buildTitleInput (RG8)', () => {
  it('sends only user and assistant texts — a tool output could leak secrets and drown the subject', () => {
    const input = buildTitleInput([
      { role: 'user', text: 'liste mes tickets' },
      { tool: { name: 'Bash', status: 'ok', text: 'SECRET_TOOL_OUTPUT' } },
      { notice: 'continued' },
      { role: 'assistant', text: 'Voici' },
    ]);
    expect(input).toContain('liste mes tickets');
    expect(input).toContain('Voici');
    expect(input).not.toContain('SECRET_TOOL_OUTPUT');
  });
  it('keeps the first and last 6 000 characters of a long conversation', () => {
    const input = buildTitleInput([
      { role: 'user', text: 'DEBUT' + 'x'.repeat(20_000) },
      { role: 'assistant', text: 'y'.repeat(20_000) + 'FIN' },
    ]);
    expect(input.length).toBeLessThanOrEqual(12_000 + 5);
    expect(input).toContain('DEBUT');
    expect(input).toContain('FIN');
    expect(input).toContain('[…]');
  });
});

describe('generateTitle', () => {
  it('asks Haiku 5.5 with no tools, no MCP and Claude Code login first', async () => {
    const h = haiku(answer('Statuts des commandes'));
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'inherited';
    try {
      expect(await generateTitle(h.query, [{ role: 'user', text: 'q' }], { apiKey: 'k' })).toBe('Statuts des commandes');
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
    const opts = h.calls[0]!.options;
    expect(opts.model).toBe(TITLE_MODEL);
    expect(opts.tools).toEqual([]);
    expect(opts.settingSources).toEqual([]);
    // An inherited key would win over the login: it is only passed on the fallback.
    expect((opts.env as Record<string, string>).ANTHROPIC_API_KEY).toBeUndefined();
    // A 50-token cap made Haiku 5.5 fail whenever it thought before answering (QA of PR #378).
    expect((opts.env as Record<string, string>).CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBeUndefined();
    expect(h.calls[0]!.prompt).toMatch(/<conversation>[\s\S]*q[\s\S]*<\/conversation>/);
  });

  it('falls back to the API key when Claude Code has no login', async () => {
    const h = haiku(authFail, answer('Statuts des commandes'));
    expect(await generateTitle(h.query, [{ role: 'user', text: 'q' }], { apiKey: 'sk-x' })).toBe('Statuts des commandes');
    expect((h.calls[1]!.options.env as Record<string, string>).ANTHROPIC_API_KEY).toBe('sk-x');
  });

  it('fails with a reason when there is neither login nor key (CA10)', async () => {
    const h = haiku(authFail);
    await expect(generateTitle(h.query, [{ role: 'user', text: 'q' }])).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });

  it('gives up after the timeout', async () => {
    const h = haiku(() => new Promise(() => {}));
    await expect(generateTitle(h.query, [{ role: 'user', text: 'q' }], { timeoutMs: 20 })).rejects.toThrow(/délai/);
  });

  it('treats an empty answer as a failure', async () => {
    const h = haiku(answer('  '));
    await expect(generateTitle(h.query, [{ role: 'user', text: 'q' }])).rejects.toThrow(/vide/);
  });

  // QA of PR #378: an English conversation ending with "Should I start the stack?" got the title "no".
  const endsWithQuestion = [
    { role: 'user' as const, text: 'list my open tickets on the QA board' },
    { role: 'assistant' as const, text: "The stack isn't running. Should I start the stack and retry the listing?" },
  ];

  it('asks again when Haiku answers the conversation instead of titling it', async () => {
    const h = haiku(answer('no'), answer('QA board open tickets'));
    expect(await generateTitle(h.query, endsWithQuestion)).toBe('QA board open tickets');
    expect(h.calls).toHaveLength(2);
  });

  it('never saves a one-word reply as a title: it is a failure, so the auto title retries next turn', async () => {
    const h = haiku(answer('no'), answer('Yes.'));
    await expect(generateTitle(h.query, endsWithQuestion)).rejects.toThrow(/pas un titre.*Yes/);
    expect(h.calls).toHaveLength(2);
  });

  it('has Haiku name the user\'s language before the title, with no language named in the instructions (an English chat got a French title)', async () => {
    const h = haiku(answer('<language>English</language>\n<title>QA board open tickets</title>'));
    expect(await generateTitle(h.query, endsWithQuestion)).toBe('QA board open tickets');
    const { prompt, options } = h.calls[0]!;
    expect(prompt).toMatch(/Do not answer the conversation/);
    expect(prompt).toMatch(/<language>…<\/language>\n<title>…<\/title>/);
    expect(prompt).not.toMatch(/Utilisateur/);
    // Even an example such as "French conversation → French title" biased English chats to French.
    expect(`${prompt}\n${String(options.systemPrompt)}`.replace(/User: list my open tickets[\s\S]*?<\/conversation>/, '')).not.toMatch(/french|français/i);
  });

  it('options disable tools, MCP and thinking', () => {
    expect(titleSdkOptions().thinking).toEqual({ type: 'disabled' });
  });
});

describe('Titler', () => {
  function setup(...replies: Reply[]) {
    const store = new SessionStore(dir);
    const h = haiku(...replies);
    let changes = 0;
    const logs: string[] = [];
    const titler = new Titler({ store, query: h.query, apiKey: () => undefined, sessionsChanged: () => changes++, log: (m) => logs.push(m) });
    return { store, h, titler, logs, changes: () => changes };
  }

  it('titles a new conversation after its first answer, then never again (CA1, CA2)', async () => {
    const { store, h, titler } = setup(answer('Statuts des commandes'));
    const s = answered(store);
    expect(store.get(s.id)!.titleSource).toBe('first-message');
    await titler.afterTurn(s);
    expect(store.get(s.id)!.title).toBe('Statuts des commandes');
    expect(store.list()[0]!.titleSource).toBe('auto');
    await titler.afterTurn(s);
    expect(h.calls).toHaveLength(1);
    // Persisted, so a restart does not re-title it.
    expect(new SessionStore(dir).get(s.id)!.titleSource).toBe('auto');
  });

  it('does not call Haiku before the Assistant has said anything', async () => {
    const { store, h, titler } = setup(answer('x'));
    const s = store.create();
    s.transcript.push({ role: 'user', text: 'hello' });
    await titler.afterTurn(s);
    expect(h.calls).toHaveLength(0);
  });

  it('keeps the provisional title on a silent failure and retries next turn (CA3)', async () => {
    const { store, h, titler, logs } = setup(authFail, answer('Second essai'));
    const s = answered(store);
    await titler.afterTurn(s);
    expect(store.get(s.id)!.title).toBe('sur cette DB regarde les status');
    expect(logs.some((l) => l.includes('auto title failed'))).toBe(true);
    await titler.afterTurn(s);
    expect(h.calls).toHaveLength(2);
    expect(store.get(s.id)!.title).toBe('Second essai');
  });

  it('never auto-titles a renamed conversation (RG5)', async () => {
    const { store, h, titler } = setup(answer('x'));
    const s = answered(store);
    store.rename(s.id, 'Mon sujet');
    await titler.afterTurn(s);
    expect(h.calls).toHaveLength(0);
    expect(store.get(s.id)!.title).toBe('Mon sujet');
  });

  it('leaves titles of conversations from before titleSource alone (CA12), but ✨ works on them', async () => {
    const { store, h, titler } = setup(answer('Tracking Amplitude du CLI'));
    const s = answered(store);
    delete s.titleSource;
    s.title = 'tracking amplitude commande cli';
    await titler.afterTurn(s);
    expect(h.calls).toHaveLength(0);
    expect(await titler.generate(s.id)).toEqual({ ok: true, title: 'Tracking Amplitude du CLI' });
  });

  it('✨ replaces a manual title (CA5)', async () => {
    const { store, titler } = setup(answer('Titre généré'));
    const s = answered(store);
    store.rename(s.id, 'Test manuel');
    expect(await titler.generate(s.id)).toEqual({ ok: true, title: 'Titre généré' });
    expect(store.get(s.id)!.titleSource).toBe('auto');
  });

  it('runs one generation at a time and flags it in the list (CA9)', async () => {
    let release!: () => void;
    const { store, h, titler } = setup(() => new Promise((r) => (release = () => r(answer('Titre unique')))));
    const s = answered(store);
    const first = titler.generate(s.id);
    expect(store.list()[0]!.titleGenerating).toBe(true);
    expect(await titler.generate(s.id)).toMatchObject({ ok: false, skipped: true });
    release();
    await first;
    expect(h.calls).toHaveLength(1);
    expect(store.list()[0]!.titleGenerating).toBe(false);
  });

  it('a rename during the generation wins (CA4)', async () => {
    let release!: () => void;
    const { store, titler } = setup(() => new Promise((r) => (release = () => r(answer('Titre de Haiku')))));
    const s = answered(store);
    const pending = titler.afterTurn(s);
    titler.cancel(s.id);
    store.rename(s.id, 'Mon sujet');
    release();
    await pending;
    expect(store.get(s.id)!.title).toBe('Mon sujet');
    expect(store.get(s.id)!.titleSource).toBe('manual');
  });

  it('a delete during the generation does not recreate the session file (CA11)', async () => {
    let release!: () => void;
    const { store, titler } = setup(() => new Promise((r) => (release = () => r(answer('Titre de Haiku')))));
    const s = answered(store);
    const pending = titler.generate(s.id);
    titler.cancel(s.id);
    store.delete(s.id);
    release();
    expect(await pending).toMatchObject({ ok: false, skipped: true });
    expect(fs.existsSync(path.join(dir, `${s.id}.json`))).toBe(false);
  });

  it('reports a ✨ failure with its reason (CA10)', async () => {
    const { store, titler } = setup(authFail);
    const s = answered(store);
    const out = await titler.generate(s.id);
    expect(out.ok).toBe(false);
    expect(store.get(s.id)!.title).not.toBe(DEFAULT_TITLE);
  });
});
