import { TICKET_PRIORITIES, TICKET_TYPES } from '@fleex/shared';
import type { MachineSpec, WebhookSpec } from './types';

/**
 * A webhook machine, as the page needs it: its address, whether that address can be reached from elsewhere, and its
 * identifier (the end of the address), which the server checks the same way (`isWebhookIdentifier` in `engine.ts`).
 */

/** The webhook's colour on the floor: a hook, in violet. */
export const WEBHOOK_COLOR = '#a78bfa';

export const isIdentifier = (v: string): boolean => v.length >= 1 && v.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);

/** A name as an identifier: lower case, accents dropped, anything else a dash. */
export function slugify(name: string): string {
  const s = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56).replace(/-+$/, '');
  return s || 'webhook';
}

/** `base`, or `base-2`, `base-3`… the first that is not taken. */
export function freeIdentifier(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The identifiers of the webhooks of a floor, but one. */
export const identifiersOf = (machines: readonly MachineSpec[], but?: string): Set<string> =>
  new Set(machines.filter((m): m is WebhookSpec => m.kind === 'webhook' && m.id !== but).map((m) => m.identifier));

/** Where the page is served from: the server's own address, since the API is called on it. */
export const pageOrigin = (): string => (typeof window === 'undefined' ? 'http://localhost' : window.location.origin);

export const webhookUrl = (identifier: string, origin = pageOrigin()): string => `${origin}/hooks/factory/${identifier}`;

/** An address only this machine can reach (the loop-back): a tool elsewhere cannot call it. A private IP is not one (P14). */
export function isLocalOrigin(origin = pageOrigin()): boolean {
  let host: string;
  try { host = new URL(origin).hostname.replace(/^\[|\]$/g, ''); } catch { return false; }
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0';
}

/** A call that works as it is, to copy: with the key when it was just made, `<your key>` otherwise. */
export function curlExample(url: string, key = '<your key>'): string {
  return [
    `curl -X POST '${url}' \\`,
    `  -H 'Authorization: Bearer ${key}' \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -d '{"title":"Checkout 500 on /api/cart","type":"fix","external_id":"sentry-4471"}'`,
  ].join('\n');
}

/** The contract of the body, as the popup recalls it (§3.1). */
export const PAYLOAD_FIELDS: readonly [string, string][] = [
  ['title', 'text, required, 200 characters at most'],
  ['description', 'text (markdown)'],
  ['type', TICKET_TYPES.join(' | ')],
  ['priority', TICKET_PRIORITIES.join(' | ')],
  ['tags', 'list of text, 20 at most'],
  ['external_id', 'text: a second call with the same one creates nothing'],
  ['url', 'an http(s) link, added to the description'],
];

/** One line of the log, in words: `#851 Payment page blank`, `already created → #851 (…)`, `invalid key ×3`. */
export function callText(c: { status: number; reason: string | null; ticketDisplayId: number | null; repeat: number }): string {
  const times = c.repeat > 1 ? ` ×${c.repeat}` : '';
  if (c.status === 201) return c.reason === 'created, sent to Inbound' ? `#${c.ticketDisplayId} created, sent to Inbound` : `#${c.ticketDisplayId} ${c.reason ?? ''}`.trim();
  if (c.status === 200) return `already created → #${c.ticketDisplayId} (${c.reason ?? ''})`;
  return `${c.reason ?? 'refused'}${times}`;
}
