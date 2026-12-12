import { API_URL } from '../lib/constants';
import { toast } from '../lib/toast';
import type { ItemSource } from './items';
import type { ItemFields } from './types';
import type { FactoryCost } from './factoryCost';
import type { GithubIntakeView, GithubLogRow, GithubProject, SchedulerRun, SchedulerSchedule, WebhookCalls } from './types';
import type { ArchivedItem, ExitLog, FactoryFloorInfo, FactoryFloorSummary, FactoryLayout, FactoryRun, FactorySettings, FactorySnapshot, FactoryStats, StatsBucket, Target, ZoneRun } from './types';

/** What the server answered when it refused: its message, and what else it said (`code`, `command`, `login`…). */
export class FactoryApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown>) { super(message); this.name = 'FactoryApiError'; }
  get code(): string | undefined { return typeof this.body['code'] === 'string' ? this.body['code'] : undefined; }
}

/**
 * The floor every call is about: the one the page shows. Null means the home floor (what the server takes an address
 * that names no floor for). A call about a ticket, an item or a machine of another floor still reaches it: the server
 * goes by what the call acts on first.
 */
let floor: string | null = null;
export const setApiFloor = (id: string | null): void => { floor = id; };
export const apiFloor = (): string | null => floor;
const onFloor = (path: string, id: string | null = floor): string => (id && !/[?&]floor=/.test(path) && !path.startsWith('/floors') && !path.startsWith('/status') && !path.startsWith('/managed') ? `${path}${path.includes('?') ? '&' : '?'}floor=${encodeURIComponent(id)}` : path);

/** A list or figures read over a floor other than the one shown, or over the whole factory (`all`); null: the floor shown. */
const scoped = (scope: string | null | undefined): string => (scope ? `&floor=${encodeURIComponent(scope)}` : '');

async function call<T>(path: string, init?: RequestInit, quiet = false): Promise<T> {
  const res = await fetch(`${API_URL}/factory${onFloor(path)}`, { ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  if (!res.ok) {
    let message = res.statusText, body: Record<string, unknown> = {};
    try { body = ((await res.json()) as Record<string, unknown>) ?? {}; if (typeof body['message'] === 'string') message = body['message']; } catch { /* not JSON */ }
    if (!quiet) toast.error(message);
    throw new FactoryApiError(message, res.status, body);
  }
  return res.json() as Promise<T>;
}
export interface MailStatus { provider: string | null; installed: boolean; version: string | null; connected: boolean; account: string | null; error: string | null; setupUrl: string | null }
export interface PullResult { pulled: number; new: number; updated: number; moved: number; error: string | null }
export interface GithubPrefill { project: GithubProject; filter: string | null; from: 'view' | 'project'; filterUnreadable: boolean }
export type GithubCheck = { ok: true; count: number } | { ok: false; message: string; part: string; start: number; end: number };
export interface GithubPreview { matching: number; withoutTicket: number; withTicket: number; confirmAt: number; limit: number }
const post = <T,>(path: string, body?: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export const factoryApi = {
  status: () => call<{ supported: boolean; enabled: boolean }>('/status', undefined, true),
  /** Every floor from the ground up, and each one as the page draws it. */
  floors: () => call<{ floors: FactoryFloorSummary[]; states: FactorySnapshot[] }>('/floors/state', undefined, true),
  createFloor: (input: { name?: string; color?: string }) => post<{ floor: FactoryFloorInfo; floors: FactoryFloorSummary[] }>('/floors', input),
  updateFloor: (id: string, patch: { name?: string; color?: string | null; position?: number }) => call<{ floor: FactoryFloorInfo; floors: FactoryFloorSummary[] }>(`/floors/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  removeFloor: (id: string) => call<{ removed: string; moved: number; floors: FactoryFloorSummary[] }>(`/floors/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Send a ticket or an item to another floor's Inbound, by hand. */
  sendToFloor: (ticketId: string, floorId: string) => post<FactorySnapshot>(`/tickets/${encodeURIComponent(ticketId)}/send`, { floorId }),
  state: () => call<FactorySnapshot>('/state', undefined, true),
  managed: () => call<{ ticketIds: string[] }>('/managed', undefined, true),
  ackNotice: () => post<FactorySnapshot>('/notice/ack'),
  setLayout: (layout: FactoryLayout) => call<FactorySnapshot>('/layout', { method: 'PUT', body: JSON.stringify({ layout }) }),
  setSettings: (settings: Partial<FactorySettings>) => call<FactorySnapshot>('/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  /** Hand a ticket over: to the floor shown, or to `floor` (its Inbound, or the machine `target` names there). */
  transfer: (ticketId: string, target: Target, floor?: string | null) => post<FactorySnapshot>(`/tickets/${ticketId}/transfer${floor ? `?floor=${encodeURIComponent(floor)}` : ''}`, target),
  move: (ticketId: string, target: Target) => post<FactorySnapshot>(`/tickets/${ticketId}/move`, target),
  /** With `arm` (an arm's id): only that arm takes it out, whatever its conditions. */
  release: (ticketId: string, arm?: string) => post<FactorySnapshot>(`/tickets/${ticketId}/release`, arm ? { arm } : {}),
  /** A batch zone's lot: form one now of what waits, run again the action of one that failed, let one out as it is. */
  lot: (machineId: string, what: 'form' | 'retry' | 'release') => post<FactorySnapshot>(`/zones/${encodeURIComponent(machineId)}/lot/${what}`),
  /** The run of one ticket a zone let out, failed: run it again, or let the ticket out without it. */
  releaseRun: (ticketId: string, what: 'retry' | 'skip') => post<FactorySnapshot>(`/tickets/${encodeURIComponent(ticketId)}/release-run/${what}`),
  resolve: (ticketId: string, outcome: string, reason = '') => post<FactorySnapshot>(`/tickets/${ticketId}/resolve`, { outcome, reason }),
  /** Take a ticket off its station's hands (a run in progress is stopped). */
  setAside: (ticketId: string) => post<FactorySnapshot>(`/tickets/${ticketId}/aside`),
  /** Put back a ticket that was set aside: with an outcome it leaves the station by that arm, without one the station runs again. */
  putBack: (ticketId: string, outcome?: string) => post<FactorySnapshot>(`/tickets/${ticketId}/put-back`, outcome ? { how: 'as', outcome } : { how: 'again' }),
  halt: (on: boolean) => post<FactorySnapshot>('/halt', { on }),
  power: (machineId: string, on: boolean) => post<FactorySnapshot>(`/machines/${machineId}/power`, { on }),
  retry: (ticketId: string) => post<FactorySnapshot>(`/tickets/${ticketId}/retry`),
  refreshTicket: (ticketId: string) => post<FactorySnapshot>(`/tickets/${ticketId}/refresh`),
  giveBack: (ticketId: string) => call<FactorySnapshot>(`/tickets/${ticketId}`, { method: 'DELETE' }),
  runs: (ticketId: string) => call<FactoryRun[]>(`/tickets/${ticketId}/runs`, undefined, true),
  machineRuns: (machineId: string, limit = 60) => call<FactoryRun[]>(`/runs?machineId=${encodeURIComponent(machineId)}&limit=${limit}`, undefined, true),
  /** A zone's runs, the latest first: its lots and the tickets it let out one by one with its agent. */
  zoneRuns: (machineId: string, limit = 30) => call<{ lots: ZoneRun[] }>(`/zones/${encodeURIComponent(machineId)}/lots?runs=all&limit=${limit}`, undefined, true).then((r) => r.lots),
  /** A conversation moved in a source (made by hand until the sources are connected): a new item, or an update. */
  ingest: (item: { source: ItemSource; key: string; title: string; author?: string; excerpt?: string; url?: string | null; tags?: string[]; fields?: ItemFields }) =>
    post<{ itemId: string | null; status: 'new' | 'updated' | 'back' | 'dropped' | 'moved' | 'seen'; snapshot: FactorySnapshot }>('/items', item),
  /** Whether the mailbox the Gmail intakes read can be read: gogcli installed, Gmail authorized. */
  mailStatus: (refresh = false) => call<MailStatus>(`/mail/status${refresh ? '?refresh=1' : ''}`, undefined, true),
  /** Pull a Gmail intake now: how many messages it saw, and what became of them. */
  /** A new key for a webhook, told whole this once; the old one stops working at once. */
  webhookKey: (machineId: string) => post<{ key: string; prefix: string; createdAt: string }>(`/webhooks/${encodeURIComponent(machineId)}/key`),
  revokeWebhookKey: (machineId: string) => call<{ revoked: true }>(`/webhooks/${encodeURIComponent(machineId)}/key`, { method: 'DELETE' }),
  webhookCalls: (machineId: string) => call<WebhookCalls>(`/webhooks/${encodeURIComponent(machineId)}/calls`, undefined, true),
  /** GitHub Intake: what a pasted project or view URL names (never kept), how many issues a filter matches now. */
  githubPrefill: (url: string) => call<GithubPrefill>('/github/prefill', { method: 'POST', body: JSON.stringify({ url }) }, true),
  githubCheck: (project: Omit<GithubProject, 'title'>, filter: string) =>
    call<GithubCheck>('/github/check', { method: 'POST', body: JSON.stringify({ project: { ownerType: project.ownerType, owner: project.owner, number: project.number }, filter }) }, true),
  githubPulls: (machineId: string) => call<{ log: GithubLogRow[]; view: GithubIntakeView }>(`/github/${encodeURIComponent(machineId)}/pulls`, undefined, true),
  githubPull: (machineId: string) => post<{ created: number; skipped: number; failed: number; error: string | null }>(`/github/${encodeURIComponent(machineId)}/pull`),
  githubPreview: (machineId: string) => post<GithubPreview>(`/github/${encodeURIComponent(machineId)}/preview`),
  githubStart: (machineId: string, mode: 'new' | 'import') => post<{ started: true; import?: { total: number } }>(`/github/${encodeURIComponent(machineId)}/start`, { mode }),
  githubImport: (machineId: string) => post<{ import: { total: number } }>(`/github/${encodeURIComponent(machineId)}/import`),
  githubStopImport: (machineId: string) => call<{ stopped: true }>(`/github/${encodeURIComponent(machineId)}/import`, { method: 'DELETE' }),
  pullIntake: (machineId: string) => post<PullResult & { snapshot: FactorySnapshot }>(`/intakes/${machineId}/pull`),
  /** The whole of an item's latest message: its text, and its HTML part for a mail. */
  itemBody: (itemId: string) => call<{ text: string; html: string | null; kept: boolean }>(`/items/${itemId}/body`, undefined, true),
  /** What stations did with an item and what they answered, oldest first. */
  itemRuns: (itemId: string) => call<FactoryRun[]>(`/items/${itemId}/runs`, undefined, true),
  /** Change what the Factory keeps of an item: title, author, link, text, tags, its source's fields. */
  editItem: (itemId: string, patch: { title?: string; author?: string; url?: string | null; excerpt?: string; tags?: string[]; fields?: ItemFields }) =>
    call<FactorySnapshot>(`/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  /** The items archived over the last `days` days, the latest first. */
  archivedItems: (days: number, scope?: string | null) => call<{ days: number; since: string; items: ArchivedItem[] }>(`/items/archived?days=${days}${scoped(scope)}`, undefined, true),
  /** An item, on the floor or archived. */
  item: (itemId: string) => call<unknown>(`/items/${itemId}`, undefined, true),
  /** Bring an archived item back to the intake it came in by. */
  bringBack: (itemId: string) => post<FactorySnapshot>(`/items/${itemId}/bring-back`),
  /** Archive an item: junk, or done with. A new message in its conversation brings it back. */
  archiveItem: (itemId: string) => post<FactorySnapshot>(`/items/${itemId}/archive`),
  /** What left by an exit (by every exit of the floor, with null) over the last `days` days. */
  exitLog: (machineId: string | null, days: number, scope?: string | null) => call<ExitLog>(`/exits/${machineId ? `${encodeURIComponent(machineId)}/` : ''}log?days=${days}${machineId ? '' : scoped(scope)}`, undefined, true),
  /** A Scheduler: Run now (refused with the reason, nothing queued), Resume after its automatic pause, its history, the next runs of a schedule. */
  runScheduler: (machineId: string) => call<{ run: SchedulerRun; snapshot: FactorySnapshot }>(`/schedulers/${encodeURIComponent(machineId)}/run`, { method: 'POST', body: '{}' }, true),
  resumeScheduler: (machineId: string) => post<FactorySnapshot>(`/schedulers/${encodeURIComponent(machineId)}/resume`),
  schedulerHistory: (machineId: string, limit = 50, before?: string) => call<SchedulerRun[]>(`/schedulers/${encodeURIComponent(machineId)}/history?limit=${limit}${before ? `&before=${encodeURIComponent(before)}` : ''}`, undefined, true),
  schedulerPreview: (schedule: SchedulerSchedule | undefined, timezone: string | undefined) => call<{ error: string | null; runs: string[] }>('/schedulers/preview', { method: 'POST', body: JSON.stringify({ schedule, timezone }) }, true),
  /** What the whole factory spent today, over the week and the month, by the days of that time zone. */
  cost: (zone: string) => call<FactoryCost>(`/cost?tz=${encodeURIComponent(zone)}`, undefined, true),
  stats: (days: number, scope?: string | null, bucket?: StatsBucket) => call<FactoryStats>(`/stats?days=${days}${scoped(scope)}${bucket ? `&bucket=${bucket}` : ''}`, undefined, true),
};
