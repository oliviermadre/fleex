/**
 * `fleex deliverable edit` (#992): every refusal must leave the deliverable
 * untouched — no POST, so no version — and a replacement must never land in a
 * place the caller did not point at.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

vi.mock('../../src/core/api.ts', () => ({
  apiBase: () => 'http://localhost:1234',
  apiGet: vi.fn(),
  apiCall: vi.fn(),
  apiRequest: vi.fn(),
  apiPatch: vi.fn(),
}));

vi.mock('../../src/commands/ticket/_shared.ts', () => ({ resolveTicketId: async () => 'ticket-uuid' }));

import { apiGet, apiPatch, apiRequest } from '../../src/core/api.ts';
import { setJsonMode } from '../../src/core/colors.ts';
import editDef from '../../src/commands/deliverable/edit/index.ts';
import ticketUpdateDef from '../../src/commands/ticket/deliverable/update/index.ts';
import { replaceExact } from '../../src/commands/deliverable/_versions.ts';
import { versionsTable } from '../../src/commands/deliverable/versions/index.ts';

const ID = '7f3c2a91-0000-4000-8000-000000000001';
const get = vi.mocked(apiGet);
const request = vi.mocked(apiRequest);

const deliverable = (over: Record<string, unknown> = {}) => ({
  id: ID, title: 'Spec', type: 'spec', status: 'draft', version: 3, agentName: 'Factory',
  content: 'one réservation, two réservation, three réservation.', ticketId: 't1', createdAt: '', updatedAt: '', ...over,
});
const meta = (over: Record<string, unknown> = {}) => ({
  version: 4, name: null, title: 'Spec', status: 'draft', authorKind: 'cli', authorName: 'cli', restoredFrom: null,
  createdAt: '2026-12-11T10:00:00.000Z', isCurrent: true, ...over,
});

/** Run the command, capturing stdout, stderr and the exit code (null when it returned normally). */
async function run(opts: Record<string, unknown>) {
  const out: string[] = [];
  const errs: string[] = [];
  const o = vi.spyOn(process.stdout, 'write').mockImplementation(((s: unknown) => { out.push(String(s)); return true; }) as never);
  const e = vi.spyOn(process.stderr, 'write').mockImplementation(((s: unknown) => { errs.push(String(s)); return true; }) as never);
  let code: number | null = null;
  const exit = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { code = c ?? 0; throw new Error('exit'); }) as never);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (editDef.action as any)(ID, opts);
  } catch (err) {
    if ((err as Error).message !== 'exit') throw err;
  } finally {
    o.mockRestore(); e.mockRestore(); exit.mockRestore();
  }
  // eslint-disable-next-line no-control-regex
  const strip = (s: string) => s.replace(/\x1B\[[0-9;]*m/g, '');
  return { stdout: strip(out.join('')), stderr: strip(errs.join('')), code };
}

const posts = () => request.mock.calls.filter(([method]) => method === 'POST');

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue(deliverable() as never);
});
afterEach(() => setJsonMode(false));

describe('replaceExact', () => {
  it('is exact and case-sensitive', () => {
    expect(replaceExact('Hello hello', 'hello', 'bye', false)).toEqual({ kind: 'ok', content: 'Hello bye', count: 1 });
    expect(replaceExact('Hello', 'HELLO', 'x', false)).toEqual({ kind: 'not-found' });
  });
  it('refuses several matches unless all, and allows an empty replacement', () => {
    expect(replaceExact('a-a', 'a', 'b', false)).toEqual({ kind: 'ambiguous', count: 2 });
    expect(replaceExact('a-a', 'a', '', true)).toEqual({ kind: 'ok', content: '-', count: 2 });
  });
});

describe('fleex deliverable edit --replace', () => {
  it('text not found: exit 1, and nothing is written', async () => {
    const r = await run({ replace: 'introuvable', with: 'x' });
    expect(r.stderr).toContain('✗ Text not found in v3. No version created.');
    expect(r.code).toBe(1);
    expect(posts()).toHaveLength(0);
  });

  it('several occurrences without --all: exit 1 and nothing written — never replaces the first one silently', async () => {
    const r = await run({ replace: 'réservation', with: 'booking' });
    expect(r.stderr).toContain('✗ 3 occurrences in v3 — make the text more specific or add --all. No version created.');
    expect(r.code).toBe(1);
    expect(posts()).toHaveLength(0);
  });

  it('--all replaces every occurrence, pinned to the version it read', async () => {
    request.mockResolvedValue({ status: 201, ok: true, body: { deliverable: deliverable({ version: 4 }), version: meta() } });
    const r = await run({ replace: 'réservation', with: 'booking', all: true });
    expect(r.code).toBeNull();
    expect(r.stdout).toContain('✓ Deliverable 7f3c2a91 → v4');
    const [, url, body] = posts()[0]!;
    expect(url).toBe(`http://localhost:1234/api/deliverables/${ID}/versions`);
    expect(body).toMatchObject({ content: 'one booking, two booking, three booking.', baseVersion: 3, source: 'cli' });
  });

  it('a save between the read and the write becomes "changed while editing", not an overwrite', async () => {
    request.mockResolvedValue({ status: 409, ok: false, body: { error: 'VERSION_CONFLICT', currentVersion: 5, current: meta({ version: 5 }) } });
    const r = await run({ replace: 'one', with: 'un' });
    expect(r.stderr).toContain('Deliverable changed while editing (now v5). Re-run the command.');
    expect(r.code).toBe(1);
  });

  it('--with "" deletes the text', async () => {
    request.mockResolvedValue({ status: 201, ok: true, body: { deliverable: deliverable({ version: 4 }), version: meta() } });
    await run({ replace: 'one ', with: '' });
    expect(posts()[0]![2]).toMatchObject({ content: 'réservation, two réservation, three réservation.' });
  });
});

describe('fleex deliverable edit --file', () => {
  const file = () => {
    const p = path.join(mkdtempSync(path.join(tmpdir(), 'fleex-edit-')), 'spec.md');
    writeFileSync(p, '# New spec\n');
    return p;
  };

  it('sends the file content, --name as `name`, and no baseVersion unless asked (RG-6)', async () => {
    request.mockResolvedValue({ status: 201, ok: true, body: { deliverable: deliverable({ version: 4 }), version: meta({ name: 'Toto' }) } });
    const r = await run({ file: file(), name: 'Toto', agentName: 'Factory → Cadrage' });
    expect(r.stdout).toContain('✓ Deliverable 7f3c2a91 → v4 « Toto »');
    const body = posts()[0]![2] as Record<string, unknown>;
    expect(body).toMatchObject({ content: '# New spec\n', name: 'Toto', source: 'cli', authorName: 'Factory → Cadrage' });
    expect(body).not.toHaveProperty('baseVersion');
    expect(body).not.toHaveProperty('versionName');
  });

  it('identical content: "No change", exit 0', async () => {
    request.mockResolvedValue({ status: 200, ok: true, body: { unchanged: true, deliverable: deliverable() } });
    const r = await run({ file: file() });
    expect(r.stdout).toContain('No change: content is identical to v3. No version created.');
    expect(r.code).toBeNull();
  });

  it('--base-version behind the current one: names who saved, exit 1', async () => {
    request.mockResolvedValue({
      status: 409, ok: false,
      body: { error: 'VERSION_CONFLICT', currentVersion: 4, current: meta({ authorName: 'Factory → Cadrage' }) },
    });
    const r = await run({ file: file(), baseVersion: '3' });
    expect(posts()[0]![2]).toMatchObject({ baseVersion: 3 });
    expect(r.stderr).toContain('✗ --base-version 3 but current is v4 (saved by Factory → Cadrage). No version created.');
    expect(r.code).toBe(1);
  });

  it('system deliverable: refused, exit 1', async () => {
    request.mockResolvedValue({ status: 422, ok: false, body: { error: 'SYSTEM_DELIVERABLE' } });
    const r = await run({ file: file() });
    expect(r.stderr).toContain("✗ System deliverables can't be edited.");
    expect(r.code).toBe(1);
  });

  it('--json: the success is one JSON line carrying the version', async () => {
    setJsonMode(true);
    request.mockResolvedValue({ status: 201, ok: true, body: { deliverable: deliverable({ version: 4 }), version: meta() } });
    const r = await run({ file: file() });
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, version: { version: 4 } });
  });
});

describe('fleex deliverable edit — option rules', () => {
  it('needs --file, --replace/--with or --title, and nothing is sent otherwise', async () => {
    const r = await run({});
    expect(r.stderr).toContain('Pass --file, --replace/--with or --title.');
    expect(r.code).toBe(1);
    expect(request).not.toHaveBeenCalled();
  });

  it('--file and --replace are exclusive; --replace needs --with', async () => {
    expect((await run({ file: 'x', replace: 'a', with: 'b' })).code).toBe(1);
    expect((await run({ replace: 'a' })).code).toBe(1);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('versionsTable', () => {
  it('marks the current version and says when the history starts late', () => {
    const lines = versionsTable({
      current: 4, historyStartsAt: 3,
      versions: [meta({ name: 'Toto' }), meta({ version: 3, isCurrent: false, authorName: 'Factory' })],
    } as never);
    expect(lines[1]).toMatch(/^\*v4\s+Toto\s+draft\s+cli\s+2026-12-11 10:00$/);
    expect(lines[2]).toMatch(/^ v3\s+—/);
    expect(lines.at(-1)).toContain('(earlier versions not kept)');
  });
});

describe('fleex ticket deliverable update --name', () => {
  it('sends the version name as `name` and keeps the success message form', async () => {
    vi.mocked(apiPatch).mockResolvedValue({ ...deliverable({ version: 4 }) } as never);
    const out: string[] = [];
    const o = vi.spyOn(process.stdout, 'write').mockImplementation(((s: unknown) => { out.push(String(s)); return true; }) as never);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (ticketUpdateDef.action as any)('42', ID, { content: 'new', name: 'Toto' });
    } finally { o.mockRestore(); }
    expect(vi.mocked(apiPatch).mock.calls[0]![1]).toEqual({ content: 'new', name: 'Toto' });
    expect(out.join('')).toContain(`Deliverable updated: ${ID} (v4, draft)`);
  });
});
