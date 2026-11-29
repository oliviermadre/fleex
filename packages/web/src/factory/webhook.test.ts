/**
 * A webhook's address is its identifier: a copy, a paste or an import must never give two webhooks the same one, and
 * an imported webhook never comes with a key (D12). And the popup says when the address cannot be reached from
 * elsewhere, without crying wolf on a company network (P14).
 */
import { describe, it, expect } from 'vitest';
import { callText, freeIdentifier, isIdentifier, isLocalOrigin, slugify } from './webhook';
import { pasteAt, specFor } from './layoutOps';
import { exportFloor, readFloor } from './floorFile';
import type { FactoryLayout, MachineSpec, WebhookSpec } from './types';

const hook: WebhookSpec = { id: 'w1', kind: 'webhook', x: 0, y: 0, w: 3, h: 3, name: 'Projet A', identifier: 'ticket-projet-a', defaults: { boardId: 'b1' } };
const layout: FactoryLayout = { version: 2, w: 3, h: 3, machines: [hook] };
const known = { personas: [], skills: [], panels: [], models: null, boards: [{ id: 'b9', name: 'Projet A' }] };

describe('identifiers', () => {
  it('are slugs, from a name, the first free one', () => {
    expect(slugify('Ticket Projet À !')).toBe('ticket-projet-a');
    expect(slugify('***')).toBe('webhook');
    expect(freeIdentifier('a', new Set(['a', 'a-2']))).toBe('a-3');
    expect(['a', 'a-b', 'a--b', '-a', 'A', 'x'.repeat(65)].map(isIdentifier)).toEqual([true, true, false, false, false, false]);
  });

  it('are made unique by a paste', () => {
    const out = pasteAt(layout, { w: 3, h: 3, machines: [hook] }, 10, 0)!;
    expect(out.layout.machines.map((m) => (m as WebhookSpec).identifier)).toEqual(['ticket-projet-a', 'ticket-projet-a-2']);
    /* a plain paste says nothing of an import */
    expect((out.layout.machines[1] as WebhookSpec).imported).toBeUndefined();
  });

  it('a placed webhook is a dock with no identifier yet: the server gives it its name\'s', () => {
    expect(specFor('webhook', 5, 5, 0)).toMatchObject({ kind: 'webhook', w: 3, h: 3, name: 'Webhook', identifier: '' });
  });
});

describe('a floor file', () => {
  it('carries the identifier and the board by name, never a key; read back, the webhook says it was imported and which identifier it lost', () => {
    const file = exportFloor(layout, [{ id: 'b1', name: 'Projet A' }], null);
    expect(file.boards).toEqual({ b1: 'Projet A' });
    expect(JSON.stringify(file)).not.toMatch(/fx_wh_|key/i);
    const read = readFloor(JSON.stringify(file), 2, known);
    if (!read.ok) throw new Error(read.error);
    const m = read.machines[0] as WebhookSpec;
    expect(m).toMatchObject({ kind: 'webhook', identifier: 'ticket-projet-a', defaults: { boardId: 'b9' }, imported: {} });
    const placed = pasteAt(layout, { w: 3, h: 3, machines: read.machines as MachineSpec[] }, 10, 0)!;
    expect(placed.layout.machines[1]).toMatchObject({ identifier: 'ticket-projet-a-2', imported: { from: 'ticket-projet-a' } });
  });
});

describe('isLocalOrigin', () => {
  it('is the loop-back only', () => {
    expect(['http://localhost:4400', 'http://127.0.0.1:3000', 'http://[::1]:3000', 'http://0.0.0.0:3000'].map((o) => isLocalOrigin(o))).toEqual([true, true, true, true]);
    expect(['http://192.168.1.20:4400', 'http://10.0.0.2', 'https://fleex.acme-tools.io'].map((o) => isLocalOrigin(o))).toEqual([false, false, false]);
  });
});

describe('callText', () => {
  it('says each line as the log shows it', () => {
    expect(callText({ status: 201, reason: 'created, sent to Inbound', ticketDisplayId: 852, repeat: 1 })).toBe('#852 created, sent to Inbound');
    expect(callText({ status: 429, reason: 'rate limited', ticketDisplayId: null, repeat: 5 })).toBe('rate limited ×5');
    expect(callText({ status: 503, reason: 'paused', ticketDisplayId: null, repeat: 1 })).toBe('paused');
  });
});
