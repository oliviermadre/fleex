import type {
  Session,
  SessionGroup,
  CreateSessionRequest,
  Repository,
  Worktree,
  PullRequest,
  GitHubIssue,
  GitHubIssueDetail,
  DiffStats,
  RepositorySummary,
  RepositoryDashboardData,
  RepoDiscovery,
  RepositoryStats,
  ClaudeConfigTreeEntry,
  ClaudeUsage,
  AgentExecution,
  AgentEvent,
  DomainEventLog,
  StatisticsResponse,
  DashboardData,
  TicketGroup,
  CreateTicketGroupRequest,
  UpdateTicketGroupRequest,
  Ticket,
  TicketRelationship,
  WorkflowTemplate,
  WorkflowDocument,
  Violation,
  WorkflowRun,
  StepRun,
  ModelsResponse,
  OverlaySyncScanRequest,
  OverlaySyncScanResponse,
  OverlaySyncPreviewRequest,
  OverlaySyncPreviewResponse,
  OverlaySyncApplyItem,
  OverlaySyncApplyRequest,
  OverlaySyncApplyResponse,
  OverlaySyncRemoveRequest,
  OverlaySyncRemoveResponse,
  Routine,
  CreateRoutineInput,
  UpdateRoutineInput,
  RoutineTrigger,
  TicketDeliverable,
  MemoryAskStage,
  MemoryAskEvent,
  WorktreeDiff,
  WorktreeTree,
  WorktreeFile,
} from '@fleex/shared';
import { API_URL } from '../lib/constants';
import { toast } from '../lib/toast';

function extractErrorMessage(body: string, statusText: string): string {
  try {
    const json = JSON.parse(body);
    if (typeof json.message === 'string') return json.message;
    if (typeof json.error === 'string') return json.error;
  } catch {
    // not JSON
  }
  return body || statusText;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: options?.body ? { 'Content-Type': 'application/json', ...options?.headers } : options?.headers,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const message = extractErrorMessage(body, res.statusText);
    toast.error(message);
    throw new Error(`API error ${res.status}: ${body || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/**
 * Data for the "or browse" pickers. Like the preview, these do NOT raise a toast:
 * the inbox is prefetched when New Task opens, and a toast for a list nobody asked
 * for yet would be noise — the picker shows the failure itself, with a retry.
 */
async function browseRequest<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { signal });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(body, res.statusText));
  }
  return res.json() as Promise<T>;
}

export function fetchImportBrowseInbox(signal?: AbortSignal): Promise<import('@fleex/shared').ImportBrowseInbox> {
  return browseRequest('/import/browse', signal);
}

export function fetchImportBrowseRepo(
  org: string,
  name: string,
  signal?: AbortSignal,
): Promise<import('@fleex/shared').ImportBrowseRepo> {
  return browseRequest(`/import/browse/${encodeURIComponent(org)}/${encodeURIComponent(name)}`, signal);
}

/**
 * Settings → Connectors. Like the browse calls these do not toast: the form shows
 * Slack's refusal right under the field it concerns. The token only ever travels
 * IN — no response carries it back.
 */
async function connectorRequest<T>(method: 'GET' | 'PUT' | 'DELETE', body?: unknown, connector: 'slack' | 'jev' = 'slack'): Promise<T> {
  const res = await fetch(`${API_URL}/connectors/${connector}`, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(text, res.statusText));
  }
  return res.json() as Promise<T>;
}

export const fetchSlackConnector = () => connectorRequest<import('@fleex/shared').SlackConnectorStatus>('GET');
export const connectSlackConnector = (token: string) =>
  connectorRequest<import('@fleex/shared').SlackConnectorStatus>('PUT', { token });
export const disconnectSlackConnector = () => connectorRequest<import('@fleex/shared').SlackConnectorStatus>('DELETE');
export const fetchJevConnector = () => connectorRequest<import('@fleex/shared').JevConnectorStatus>('GET', undefined, 'jev');
export const connectJevConnector = (key: string) => connectorRequest<import('@fleex/shared').JevConnectorStatus>('PUT', { key }, 'jev');
export const disconnectJevConnector = () => connectorRequest<import('@fleex/shared').JevConnectorStatus>('DELETE', undefined, 'jev');

/**
 * A failed import preview. Unlike a generic API error it does NOT raise a toast —
 * the resolving screen shows the message itself — and carries the source error
 * code so the UI can distinguish e.g. "not found" from "integration unavailable".
 */
export class PreviewImportError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = 'PreviewImportError';
  }
}

/**
 * Resolve a pasted source into a draft preview WITHOUT creating a ticket. Errors
 * are thrown as {@link PreviewImportError} (no toast); an aborted request throws
 * the fetch `AbortError`, which the caller treats as a cancel, not a failure.
 */
export async function previewImport(
  input: string,
  signal?: AbortSignal,
): Promise<import('@fleex/shared').ImportPreview> {
  const res = await fetch(`${API_URL}/tickets/import/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input }),
    signal,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let message = res.statusText;
    let code = 'IMPORT_UPSTREAM_FAILED';
    try {
      const json = JSON.parse(body);
      if (typeof json.message === 'string') message = json.message;
      if (typeof json.error === 'string') code = json.error;
    } catch {
      /* not JSON */
    }
    throw new PreviewImportError(message, code, res.status);
  }
  return res.json() as Promise<import('@fleex/shared').ImportPreview>;
}

export async function fetchModels(): Promise<ModelsResponse> {
  return request<ModelsResponse>('/models');
}

export async function fetchSessions(): Promise<Session[]> {
  return request<Session[]>('/sessions');
}

export async function createSession(req: CreateSessionRequest): Promise<Session> {
  return request<Session>('/sessions', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function renameSession(id: string, displayName: string): Promise<Session> {
  return request<Session>(`/sessions/${encodeURIComponent(id)}/rename`, {
    method: 'PATCH',
    body: JSON.stringify({ displayName }),
  });
}

export async function killSession(id: string): Promise<void> {
  await request<void>(`/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchSessionGroups(): Promise<SessionGroup[]> {
  return request<SessionGroup[]>('/sessions/groups');
}

export async function fetchRepositories(): Promise<Repository[]> {
  return request<Repository[]>('/repositories');
}

export async function fetchBranches(org: string, name: string): Promise<string[]> {
  return request<string[]>(`/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/branches`);
}

export async function fetchWorktrees(org: string, name: string): Promise<Worktree[]> {
  return request<Worktree[]>(`/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/worktrees`);
}

/**
 * No toast: only background callers use this (the 2-min poll of every repo, the
 * timeline prefetch), and they keep the last known PRs on failure. A toast here
 * repeats at every tick for as long as GitHub / `gh` is broken.
 */
export async function fetchPullRequests(org: string, name: string, force = false): Promise<PullRequest[]> {
  const qs = force ? '?force=true' : '';
  return browseRequest<PullRequest[]>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/pulls${qs}`
  );
}

export async function fetchIssues(org: string, name: string): Promise<GitHubIssue[]> {
  return request<GitHubIssue[]>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/issues`
  );
}

export async function fetchDiffStats(
  org: string,
  name: string,
  branches: string[]
): Promise<Record<string, DiffStats>> {
  const query = branches.map(encodeURIComponent).join(',');
  return request<Record<string, DiffStats>>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/diff-stats?branches=${query}`
  );
}

export async function fetchDefaultBranch(
  org: string,
  name: string
): Promise<{ defaultBranch: string; currentBranch: string; isOnDefault: boolean }> {
  return request<{ defaultBranch: string; currentBranch: string; isOnDefault: boolean }>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/default-branch`
  );
}

/**
 * Ticket-scoped working-branch diff vs base (Work view Diff panel). `ticketId`
 * resolves to the ticket's worktree server-side; a ticket with no worktree
 * returns an empty diff (`base`/`head` = '').
 */
export async function fetchWorktreeDiff(ticketId: string): Promise<WorktreeDiff> {
  return request<WorktreeDiff>(`/worktrees/${encodeURIComponent(ticketId)}/diff`);
}

/** Ticket-scoped file tree (per repo) with changed markers (Work view Code panel). */
export async function fetchWorktreeTree(ticketId: string): Promise<WorktreeTree> {
  return request<WorktreeTree>(`/worktrees/${encodeURIComponent(ticketId)}/tree`);
}

/** A single file's contents from a ticket's worktree (Code editor). */
export async function fetchWorktreeFile(ticketId: string, repo: string, path: string): Promise<WorktreeFile> {
  const qs = `repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}`;
  return request<WorktreeFile>(`/worktrees/${encodeURIComponent(ticketId)}/file?${qs}`);
}

/** A file's base (merge-base) contents, for the Code editor's side-by-side diff. */
export async function fetchWorktreeFileBase(ticketId: string, repo: string, path: string): Promise<{ content: string }> {
  const qs = `repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}`;
  return request<{ content: string }>(`/worktrees/${encodeURIComponent(ticketId)}/file/base?${qs}`);
}

/** Save a file in place in a ticket's worktree (Code editor). */
export async function saveWorktreeFile(ticketId: string, repo: string, path: string, content: string): Promise<void> {
  await request<void>(`/worktrees/${encodeURIComponent(ticketId)}/file`, {
    method: 'PUT',
    body: JSON.stringify({ repo, path, content }),
  });
}

/** Create an empty file (or directory) in a ticket's worktree (Code editor). */
export async function createWorktreeFile(
  ticketId: string,
  repo: string,
  path: string,
  type: 'file' | 'directory' = 'file',
): Promise<void> {
  await request<{ ok: boolean }>(`/worktrees/${encodeURIComponent(ticketId)}/file/create`, {
    method: 'POST',
    body: JSON.stringify({ repo, path, type }),
  });
}

/** Delete a file or directory in a ticket's worktree (Code editor). */
export async function deleteWorktreeFile(ticketId: string, repo: string, path: string): Promise<void> {
  await request<void>(`/worktrees/${encodeURIComponent(ticketId)}/file`, {
    method: 'DELETE',
    body: JSON.stringify({ repo, path }),
  });
}

export type CheckCwdResult =
  | { exists: true }
  | { exists: false; remote: string; targetPath: string };

export async function checkRepoCwd(org: string, name: string): Promise<CheckCwdResult> {
  return request<CheckCwdResult>(
    `/repositories/check-cwd?org=${encodeURIComponent(org)}&name=${encodeURIComponent(name)}`
  );
}

export async function cloneRepo(org: string, name: string): Promise<{ success: boolean }> {
  return request<{ success: boolean }>('/repositories/clone', {
    method: 'POST',
    body: JSON.stringify({ org, name }),
  });
}

export async function fetchConfig(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>('/config');
}

/** Returns the config as persisted by the server, with repository patterns already resolved. */
export async function updateConfig(config: Record<string, unknown>): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>('/config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

// Repository Dashboard API

export async function fetchRepositorySummaries(): Promise<RepositorySummary[]> {
  return request<RepositorySummary[]>('/repositories/summaries');
}

export async function fetchRepositoryDashboard(
  org: string,
  name: string,
): Promise<RepositoryDashboardData> {
  return request<RepositoryDashboardData>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/dashboard`,
  );
}

export async function fetchMergedPulls(org: string, name: string): Promise<PullRequest[]> {
  return request<PullRequest[]>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/merged-pulls`,
  );
}

export async function deleteWorktree(org: string, name: string, wtPath: string): Promise<void> {
  await request<void>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/worktrees`,
    { method: 'DELETE', body: JSON.stringify({ path: wtPath }) },
  );
}

export async function fetchIssueDetail(
  org: string,
  name: string,
  issueNumber: number,
): Promise<GitHubIssueDetail> {
  return request<GitHubIssueDetail>(
    `/repositories/${encodeURIComponent(org)}/${encodeURIComponent(name)}/issues/${issueNumber}`,
  );
}

export async function requestRepositoryRefresh(
  scope: 'all' | 'repo',
  org?: string,
  name?: string,
): Promise<void> {
  await request<void>('/repositories/refresh', {
    method: 'POST',
    body: JSON.stringify({ scope, org, name }),
  });
}

export async function fetchGitHubUser(): Promise<{ login: string }> {
  return request<{ login: string }>('/github/user');
}

export async function fetchGithubDiscovery(): Promise<RepoDiscovery> {
  return request('/github/discovery');
}

export async function verifyGithubRepo(repo: string): Promise<{ exists: boolean; nameWithOwner?: string }> {
  return request(`/github/verify-repo?repo=${encodeURIComponent(repo)}`);
}

export async function fetchRepositoryStats(org: string, name: string, days = 30): Promise<RepositoryStats> {
  return request(`/repositories/${org}/${name}/stats?days=${days}`);
}

// Claude Config API

export async function fetchClaudeConfigTree(): Promise<ClaudeConfigTreeEntry[]> {
  return request<ClaudeConfigTreeEntry[]>('/claude-config/tree');
}

export async function fetchClaudeConfigFile(path: string): Promise<{ content: string }> {
  return request<{ content: string }>(`/claude-config/file?path=${encodeURIComponent(path)}`);
}

export async function saveClaudeConfigFile(path: string, content: string): Promise<void> {
  await request<{ ok: boolean }>('/claude-config/file', {
    method: 'PUT',
    body: JSON.stringify({ path, content }),
  });
}

export async function createClaudeConfigEntry(path: string, type: 'file' | 'directory'): Promise<void> {
  await request<{ ok: boolean }>('/claude-config/create', {
    method: 'POST',
    body: JSON.stringify({ path, type }),
  });
}

export async function deleteClaudeConfigEntry(path: string): Promise<void> {
  await request<{ ok: boolean }>('/claude-config/file', {
    method: 'DELETE',
    body: JSON.stringify({ path }),
  });
}

// Scratchpad API

export async function fetchScratchpad(): Promise<{ content: string }> {
  return request<{ content: string }>('/scratchpad');
}

export async function saveScratchpad(content: string): Promise<void> {
  await request<{ ok: boolean }>('/scratchpad', {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
}

export async function fetchRepoScratchpad(org: string, name: string): Promise<{ content: string }> {
  return request<{ content: string }>(
    `/scratchpads/${encodeURIComponent(org)}/${encodeURIComponent(name)}`,
  );
}

export async function saveRepoScratchpad(org: string, name: string, content: string): Promise<void> {
  await request<{ ok: boolean }>(
    `/scratchpads/${encodeURIComponent(org)}/${encodeURIComponent(name)}`,
    { method: 'PUT', body: JSON.stringify({ content }) },
  );
}

// ── Saved views ──

/** A saved view as the server stores it (filters / display are the screen's own shape). */
export interface SavedViewPayload<F = unknown, D = unknown> {
  id: string;
  name: string;
  emoji: string | null;
  filters: F;
  display: D;
  createdAt: string;
  updatedAt: string;
}

/** A saved-views call that failed; `status` 501 = views unavailable on this storage. */
export class SavedViewsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * Saved-views calls raise no toast of their own: a 501 is a normal state (the
 * picker disables itself) and a failed save is reported by the caller, with
 * what was kept.
 */
async function savedViewsRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new SavedViewsError(extractErrorMessage(body, res.statusText), res.status);
  }
  return res.json() as Promise<T>;
}

export async function fetchSavedViews(scope: string): Promise<SavedViewPayload[]> {
  const { views } = await savedViewsRequest<{ views: SavedViewPayload[] }>(`/saved-views/${encodeURIComponent(scope)}`);
  return views;
}

export async function saveSavedViews(scope: string, views: SavedViewPayload[]): Promise<SavedViewPayload[]> {
  const res = await savedViewsRequest<{ views: SavedViewPayload[] }>(`/saved-views/${encodeURIComponent(scope)}`, {
    method: 'PUT',
    body: JSON.stringify({ views }),
  });
  return res.views;
}

export async function fetchScratchpadList(
  repos?: string[],
): Promise<{ items: { key: string; label: string; lineCount: number }[] }> {
  const qs = repos && repos.length > 0 ? `?repos=${encodeURIComponent(repos.join(','))}` : '';
  return request<{ items: { key: string; label: string; lineCount: number }[] }>(
    `/scratchpads${qs}`,
  );
}

// ── Tickets & Boards API ──

export async function fetchBoards(): Promise<import('@fleex/shared').BoardWithCounts[]> {
  return request<import('@fleex/shared').BoardWithCounts[]>('/boards');
}

export async function createBoard(req: import('@fleex/shared').CreateBoardRequest): Promise<import('@fleex/shared').Board> {
  return request<import('@fleex/shared').Board>('/boards', { method: 'POST', body: JSON.stringify(req) });
}

export async function updateBoard(id: string, req: import('@fleex/shared').UpdateBoardRequest): Promise<import('@fleex/shared').Board> {
  return request<import('@fleex/shared').Board>(`/boards/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(req) });
}

export async function deleteBoard(id: string): Promise<void> {
  await request<void>(`/boards/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchTickets(boardId?: string): Promise<import('@fleex/shared').Ticket[]> {
  const qs = boardId ? `?boardId=${encodeURIComponent(boardId)}` : '';
  return request<import('@fleex/shared').Ticket[]>(`/tickets${qs}`);
}

export async function fetchTicket(id: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}`);
}

export async function createTicket(req: import('@fleex/shared').CreateTicketRequest): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>('/tickets', { method: 'POST', body: JSON.stringify(req) });
}

export async function updateTicket(id: string, req: import('@fleex/shared').UpdateTicketRequest): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(req) });
}

export async function updateTicketSilent(id: string, req: import('@fleex/shared').UpdateTicketRequest): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}?silent=true`, { method: 'PATCH', body: JSON.stringify(req) });
}

/**
 * Update the conversation-scoped execution config (mode/model/effort/fast).
 * Persists immediately and broadcasts ticket:updated; sends no comment.
 */
export async function updateTicketExecutionConfig(
  id: string,
  req: import('@fleex/shared').UpdateTicketExecutionConfigRequest,
): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(
    `/tickets/${encodeURIComponent(id)}/execution-config`,
    { method: 'PATCH', body: JSON.stringify(req) },
  );
}

export async function deleteTicket(id: string): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function archiveTicket(id: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export async function unarchiveTicket(id: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}/unarchive`, { method: 'POST' });
}

export async function fetchArchivedTickets(boardId?: string, limit = 50, offset = 0): Promise<{ tickets: import('@fleex/shared').Ticket[]; total: number }> {
  const params = new URLSearchParams();
  if (boardId) params.set('boardId', boardId);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  return request<{ tickets: import('@fleex/shared').Ticket[]; total: number }>(`/tickets/archived?${params}`);
}

export async function moveTicket(id: string, status: import('@fleex/shared').TicketStatus, position?: number): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}/move`, {
    method: 'POST', body: JSON.stringify({ status, position }),
  });
}

export async function reorderTickets(updates: { id: string; status: import('@fleex/shared').TicketStatus; position: number }[]): Promise<void> {
  await request<{ ok: boolean }>('/tickets/reorder', { method: 'POST', body: JSON.stringify({ updates }) });
}

export async function addTicketLink(id: string, link: { type: string; ref: string; label: string; url?: string; baseBranch?: string; checkoutRef?: string }): Promise<import('@fleex/shared').TicketLink> {
  return request<import('@fleex/shared').TicketLink>(`/tickets/${encodeURIComponent(id)}/links`, {
    method: 'POST', body: JSON.stringify(link),
  });
}

/**
 * Set (or clear, with `null`) the base branch of a repository link. The server
 * validates the branch against origin and returns the full updated ticket DTO.
 */
export async function patchTicketLink(id: string, linkId: string, baseBranch: string | null): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(id)}/links/${encodeURIComponent(linkId)}`, {
    method: 'PATCH', body: JSON.stringify({ baseBranch }),
  });
}

export async function removeTicketLink(id: string, linkId: string): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(id)}/links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
}

/** Newest first. `limit` (server-clamped to 1..1000) defaults to the server's 50. */
export async function fetchTicketActivity(id: string, opts?: { limit?: number }): Promise<import('@fleex/shared').TicketActivity[]> {
  const qs = opts?.limit ? `?limit=${opts.limit}` : '';
  return request<import('@fleex/shared').TicketActivity[]>(`/tickets/${encodeURIComponent(id)}/activity${qs}`);
}

export async function openSessionFromTicket(id: string): Promise<{ sessionId: string }> {
  return request<{ sessionId: string }>(`/tickets/${encodeURIComponent(id)}/open-session`, { method: 'POST' });
}

export async function importGitHubIssue(org: string, name: string, issueNumber: number, boardId: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>('/tickets/import-github-issue', {
    method: 'POST', body: JSON.stringify({ org, name, number: issueNumber, boardId }),
  });
}

export async function importSlackMessage(url: string, boardId: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>('/tickets/import-slack-message', {
    method: 'POST', body: JSON.stringify({ url, boardId }),
  });
}

export async function retrySlackImport(ticketId: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(ticketId)}/retry-slack-import`, {
    method: 'POST',
  });
}

export async function importGitHubPR(
  org: string, name: string, prNumber: number, prTitle: string, headRefName: string, boardId: string,
): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>('/tickets/import-github-pr', {
    method: 'POST', body: JSON.stringify({ org, name, prNumber, prTitle, headRefName, boardId }),
  });
}

export async function syncGithubIssue(ticketId: string): Promise<import('@fleex/shared').Ticket> {
  return request<import('@fleex/shared').Ticket>(`/tickets/${encodeURIComponent(ticketId)}/sync-github`, {
    method: 'POST',
  });
}

/**
 * PR chip CI calls. Like the browse calls these never toast: the chip polls in
 * the background and shows its own `CI ?` state, and the merge dialog shows
 * gh's refusal inline.
 */
async function quietRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(body, res.statusText));
  }
  return res.json() as Promise<T>;
}

/** CI status + counts for many PRs, keyed by lowercase "org/name#123"; PRs GitHub didn't answer are absent. */
export function fetchPRCiSummaries(refs: string[]): Promise<Record<string, import('@fleex/shared').PrCiSummary>> {
  return quietRequest('/pr-ci', { method: 'POST', body: JSON.stringify({ refs }) });
}

/** One PR's checks, mergeability and allowed merge methods. */
export function fetchPRCiDetail(ref: string): Promise<import('@fleex/shared').PrCiDetail> {
  return quietRequest(`/pr-ci/detail?ref=${encodeURIComponent(ref)}`);
}

/** Merge through `gh pr merge`; rejects with gh's message when GitHub refuses. */
export function mergePR(req: import('@fleex/shared').MergePrRequest): Promise<{ ok: true }> {
  return quietRequest('/prs/merge', { method: 'POST', body: JSON.stringify(req) });
}

/** A pull request's live details, as returned by `fetchBulkPRDetails` (state is GitHub's OPEN / MERGED / CLOSED). */
export interface PullRequestDetails {
  state: string;
  isDraft: boolean;
  title: string;
  additions: number;
  deletions: number;
  url: string;
}

/** Details for many PRs at once, keyed by their "org/name#123" ref; PRs GitHub didn't answer are absent. */
export async function fetchBulkPRDetails(refs: string[]): Promise<Record<string, PullRequestDetails>> {
  if (refs.length === 0) return {};
  return request<Record<string, PullRequestDetails>>('/pr-details', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refs }),
  });
}

// ── Ticket Mentions API ──

export async function fetchTicketMentions(ticketId: string): Promise<import('@fleex/shared').TicketMention[]> {
  return request<import('@fleex/shared').TicketMention[]>(`/tickets/${encodeURIComponent(ticketId)}/mentions`);
}

export async function updateMentionStatus(mentionId: string, status: import('@fleex/shared').MentionStatus): Promise<import('@fleex/shared').TicketMention> {
  return request<import('@fleex/shared').TicketMention>(`/mentions/${encodeURIComponent(mentionId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function deleteMention(mentionId: string): Promise<void> {
  return request<void>(`/mentions/${encodeURIComponent(mentionId)}`, { method: 'DELETE' });
}

export async function deleteMentionFromComment(mentionId: string): Promise<void> {
  return request<void>(`/mentions/${encodeURIComponent(mentionId)}/from-comment`, { method: 'DELETE' });
}

// ── Ticket Deliverables API ──

export async function fetchTicketDeliverables(ticketId: string): Promise<import('@fleex/shared').TicketDeliverable[]> {
  return request<import('@fleex/shared').TicketDeliverable[]>(`/tickets/${encodeURIComponent(ticketId)}/deliverables`);
}

/** A deliverable with no ticket behind it, written by the user (Docs, Agenda). */
export async function createStandaloneDeliverable(
  payload: { title: string; type: string; content: string; status?: 'draft' | 'final' },
): Promise<import('@fleex/shared').TicketDeliverable> {
  return request<import('@fleex/shared').TicketDeliverable>('/deliverables', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createDeliverable(
  ticketId: string,
  payload: { title: string; type: string; content: string; status?: 'draft' | 'final'; agentName?: string },
): Promise<import('@fleex/shared').TicketDeliverable> {
  return request<import('@fleex/shared').TicketDeliverable>(`/tickets/${encodeURIComponent(ticketId)}/deliverables`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteDeliverable(ticketId: string, deliverableId: string): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(ticketId)}/deliverables/${encodeURIComponent(deliverableId)}`, { method: 'DELETE' });
}

// ── Deliverable Types (per-workspace config / backoffice) ──

export interface DeliverableTypesView {
  types: import('@fleex/shared').DeliverableTypeDef[];
  usage: Record<string, number>;
}

/**
 * One document by id.
 *
 * For surfaces that hold a reference rather than a list — a memory source, say,
 * where the document may have been produced outside any ticket and so has no
 * ticket to open instead.
 */
export async function fetchDeliverable(id: string): Promise<TicketDeliverable> {
  return request<TicketDeliverable>(`/deliverables/${encodeURIComponent(id)}`);
}

export async function fetchDeliverableTypes(): Promise<DeliverableTypesView> {
  return request<DeliverableTypesView>('/deliverable-types');
}

export async function createDeliverableType(
  input: { id: string; label: string; description?: string; renderer: import('@fleex/shared').DeliverableRenderer; color?: import('@fleex/shared').DeliverableTypeColor | null },
): Promise<DeliverableTypesView> {
  return request<DeliverableTypesView>('/deliverable-types', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateDeliverableType(
  id: string,
  patch: { label?: string; description?: string; renderer?: import('@fleex/shared').DeliverableRenderer; color?: import('@fleex/shared').DeliverableTypeColor | null },
): Promise<DeliverableTypesView> {
  return request<DeliverableTypesView>(`/deliverable-types/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function renameDeliverableType(id: string, newId: string): Promise<DeliverableTypesView & { migrated: number }> {
  return request<DeliverableTypesView & { migrated: number }>(`/deliverable-types/${encodeURIComponent(id)}/rename`, {
    method: 'POST',
    body: JSON.stringify({ newId }),
  });
}

export async function deleteDeliverableType(id: string): Promise<DeliverableTypesView> {
  return request<DeliverableTypesView>(`/deliverable-types/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function reassignDeliverableType(from: string, to: string): Promise<{ migrated: number }> {
  return request<{ migrated: number }>('/deliverable-types/reassign', { method: 'POST', body: JSON.stringify({ from, to }) });
}

export async function changeDeliverableType(deliverableId: string, type: string): Promise<import('@fleex/shared').TicketDeliverable> {
  return request<import('@fleex/shared').TicketDeliverable>(`/deliverables/${encodeURIComponent(deliverableId)}/type`, {
    method: 'PATCH',
    body: JSON.stringify({ type }),
  });
}

// ── Deliverable versions (#992) ──
// These do NOT toast on their own: the reading overlay says what failed where it matters (a save toast with Retry,
// a conflict dialog), and a version list that failed to load just leaves the Versions button without a count.

export async function fetchDeliverableVersions(id: string): Promise<import('@fleex/shared').DeliverableVersionList> {
  return browseRequest(`/deliverables/${encodeURIComponent(id)}/versions`);
}

export async function fetchDeliverableVersion(id: string, version: number): Promise<import('@fleex/shared').DeliverableVersion> {
  return browseRequest(`/deliverables/${encodeURIComponent(id)}/versions/${version}`);
}

export interface SaveDeliverableVersionInput {
  title: string;
  content: string;
  status: 'draft' | 'final';
  name: string | null;
  baseVersion: number;
  restoredFrom?: number | null;
}

/**
 * What a save came back with. A network failure or a 5xx is thrown instead (the caller offers Retry); every
 * answer the server gave on purpose is one of these.
 */
export type SaveDeliverableVersionResult =
  | { kind: 'created'; deliverable: TicketDeliverable; version: import('@fleex/shared').DeliverableVersionMeta }
  | { kind: 'unchanged'; deliverable: TicketDeliverable }
  | { kind: 'conflict'; current: import('@fleex/shared').DeliverableVersionMeta; currentVersion: number }
  | { kind: 'rejected'; status: number; error: string; message: string };

export async function saveDeliverableVersion(id: string, input: SaveDeliverableVersionInput): Promise<SaveDeliverableVersionResult> {
  const res = await fetch(`${API_URL}/deliverables/${encodeURIComponent(id)}/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, source: 'web' }),
  });
  const text = await res.text().catch(() => '');
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // not JSON
  }
  if (res.status === 201) {
    return { kind: 'created', deliverable: body.deliverable as TicketDeliverable, version: body.version as import('@fleex/shared').DeliverableVersionMeta };
  }
  if (res.ok) return { kind: 'unchanged', deliverable: body.deliverable as TicketDeliverable };
  if (res.status === 409 && body.error === 'VERSION_CONFLICT') {
    return {
      kind: 'conflict',
      current: body.current as import('@fleex/shared').DeliverableVersionMeta,
      currentVersion: Number(body.currentVersion),
    };
  }
  if (res.status >= 500) throw new Error(extractErrorMessage(text, res.statusText) || `Server error (${res.status})`);
  return {
    kind: 'rejected',
    status: res.status,
    error: typeof body.error === 'string' ? body.error : 'ERROR',
    message: extractErrorMessage(text, res.statusText),
  };
}

/** A name for the version about to be saved (Haiku). Rejects when the server has none to give (503). */
export async function suggestDeliverableVersionName(
  id: string,
  input: { baseVersion: number; title: string; content: string },
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(`${API_URL}/deliverables/${encodeURIComponent(id)}/version-name-suggestion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw new Error(`Suggestion unavailable (${res.status})`);
  const body = (await res.json()) as { name?: unknown };
  if (typeof body.name !== 'string' || !body.name.trim()) throw new Error('Suggestion unavailable');
  return body.name;
}

// ── Ticket Comments API ──

export async function fetchTicketComments(ticketId: string): Promise<import('@fleex/shared').TicketComment[]> {
  return request<import('@fleex/shared').TicketComment[]>(`/tickets/${encodeURIComponent(ticketId)}/comments`);
}

export type MentionConflictAction = 'answer' | 'new_subject' | 'supersede' | 'queue';
export interface MentionConflictResolution {
  agent: string;
  action: MentionConflictAction;
}

export async function postTicketComment(
  ticketId: string,
  body: string,
  executionMode?: import('@fleex/shared').MentionExecutionMode,
  mentionConflicts?: MentionConflictResolution[],
): Promise<import('@fleex/shared').TicketComment> {
  return request<import('@fleex/shared').TicketComment>(`/tickets/${encodeURIComponent(ticketId)}/comments`, {
    method: 'POST', body: JSON.stringify({ body, executionMode, mentionConflicts }),
  });
}

export async function updateMentionExecutionMode(mentionId: string, executionMode: import('@fleex/shared').MentionExecutionMode): Promise<import('@fleex/shared').TicketMention> {
  return request<import('@fleex/shared').TicketMention>(`/mentions/${encodeURIComponent(mentionId)}/execution-mode`, {
    method: 'PATCH', body: JSON.stringify({ executionMode }),
  });
}

export async function deleteTicketComment(ticketId: string, commentId: string): Promise<void> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Failed to delete comment: ${res.statusText}`);
}

// ── Timeline annotations API ──

type AnnotationInput = { at?: string; title?: string; body?: string; tone?: import('@fleex/shared').AnnotationTone };

export async function fetchTicketAnnotations(ticketId: string): Promise<import('@fleex/shared').TimelineAnnotation[]> {
  return request<import('@fleex/shared').TimelineAnnotation[]>(`/tickets/${encodeURIComponent(ticketId)}/annotations`);
}

export async function createTicketAnnotation(ticketId: string, input: AnnotationInput): Promise<import('@fleex/shared').TimelineAnnotation> {
  return request<import('@fleex/shared').TimelineAnnotation>(`/tickets/${encodeURIComponent(ticketId)}/annotations`, {
    method: 'POST', body: JSON.stringify(input),
  });
}

/** Pin a comment to the Timeline (409 when it already is). */
export async function annotateComment(ticketId: string, commentId: string, input: AnnotationInput): Promise<import('@fleex/shared').TimelineAnnotation> {
  return request<import('@fleex/shared').TimelineAnnotation>(
    `/tickets/${encodeURIComponent(ticketId)}/comments/${encodeURIComponent(commentId)}/annotate`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export async function updateTicketAnnotation(ticketId: string, annotationId: string, patch: AnnotationInput): Promise<import('@fleex/shared').TimelineAnnotation> {
  return request<import('@fleex/shared').TimelineAnnotation>(
    `/tickets/${encodeURIComponent(ticketId)}/annotations/${encodeURIComponent(annotationId)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
}

export async function deleteTicketAnnotation(ticketId: string, annotationId: string): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(ticketId)}/annotations/${encodeURIComponent(annotationId)}`, { method: 'DELETE' });
}

// ── Ticket todo list API ──

export type TodoPatch = {
  text?: string;
  note?: string | null;
  state?: import('@fleex/shared').TodoItemState;
  reason?: string | null;
  /** Move right after this item (ref or id); null = first. */
  after?: string | number | null;
  /** `me` | `user` | `agent` | `none` | a persona slug, or the object form. */
  assignee?: import('@fleex/shared').TodoAssigneeInput;
  /** `false` restores a deleted item (Undo of a delete). */
  deleted?: false;
};

const todosPath = (ticketId: string, itemId?: string) =>
  `/tickets/${encodeURIComponent(ticketId)}/todos${itemId ? `/${encodeURIComponent(itemId)}` : ''}`;

export async function fetchTicketTodos(ticketId: string): Promise<import('@fleex/shared').TicketTodoItem[]> {
  return request<import('@fleex/shared').TicketTodoItem[]>(todosPath(ticketId));
}

export async function createTicketTodo(
  ticketId: string,
  input: { text: string; note?: string | null; after?: string | number | null; assignee?: import('@fleex/shared').TodoAssigneeInput },
): Promise<import('@fleex/shared').TodoWriteResult> {
  return request<import('@fleex/shared').TodoWriteResult>(todosPath(ticketId), { method: 'POST', body: JSON.stringify(input) });
}

export async function updateTicketTodo(ticketId: string, itemId: string, patch: TodoPatch): Promise<import('@fleex/shared').TodoWriteResult> {
  return request<import('@fleex/shared').TodoWriteResult>(todosPath(ticketId, itemId), { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function deleteTicketTodo(ticketId: string, itemId: string): Promise<import('@fleex/shared').TodoWriteResult> {
  return request<import('@fleex/shared').TodoWriteResult>(todosPath(ticketId, itemId), { method: 'DELETE' });
}

/** Newest first: the whole list, or one item (deleted ones included). */
export async function fetchTicketTodoEvents(ticketId: string, itemId?: string): Promise<import('@fleex/shared').TicketTodoEvent[]> {
  const q = itemId ? `?itemId=${encodeURIComponent(itemId)}` : '';
  return request<import('@fleex/shared').TicketTodoEvent[]>(`${todosPath(ticketId)}/events${q}`);
}

// ── Read Cursors API ──

export async function fetchReadCursors(ticketId: string): Promise<import('@fleex/shared').TicketReadCursors> {
  return request<import('@fleex/shared').TicketReadCursors>(`/tickets/${encodeURIComponent(ticketId)}/read-cursors`);
}

export async function updateReadCursors(ticketId: string, cursors: { commentLastSeenAt?: string }): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(ticketId)}/read-cursors`, {
    method: 'PATCH', body: JSON.stringify(cursors),
  });
}

export async function fetchSeenDeliverables(ticketId: string): Promise<string[]> {
  return request<string[]>(`/tickets/${encodeURIComponent(ticketId)}/seen-deliverables`);
}

export async function toggleDeliverableSeen(ticketId: string, deliverableId: string, seen: boolean): Promise<void> {
  await request<void>(`/tickets/${encodeURIComponent(ticketId)}/seen-deliverables`, {
    method: 'PATCH', body: JSON.stringify({ deliverableId, seen }),
  });
}

// These two send the FULL ticket list (cockpit/kanban/dashboard track every
// ticket, deliberately). In the query string that overflowed Node's
// maxHeaderSize at ~425 tickets → 431 before any handler ran (#509). POST puts
// the IDs in the body, so there is no ceiling. Unconditional on purpose: a
// size-based GET/POST branch would be a rarely-taken, untested path.

export async function fetchUnreadCounts(ticketIds?: string[]): Promise<import('@fleex/shared').TicketUnreadCounts[]> {
  return request<import('@fleex/shared').TicketUnreadCounts[]>('/tickets/unread-counts', {
    method: 'POST',
    body: JSON.stringify({ ticketIds: ticketIds ?? [] }),
  });
}

export async function fetchTicketAgentActivity(ticketIds: string[]): Promise<import('@fleex/shared').TicketAgentActivity[]> {
  if (!ticketIds.length) return [];
  return request<import('@fleex/shared').TicketAgentActivity[]>('/tickets/agent-activity', {
    method: 'POST',
    body: JSON.stringify({ ticketIds }),
  });
}

// ── Focus (human-attention queue) ──

export async function fetchFocus(): Promise<import('@fleex/shared').FocusResponse> {
  return request<import('@fleex/shared').FocusResponse>('/focus');
}

// ── Agent Tokens API ──

export async function fetchAgentTokens(): Promise<import('@fleex/shared').AgentToken[]> {
  return request<import('@fleex/shared').AgentToken[]>('/agent-tokens');
}

export async function createAgentToken(name: string): Promise<import('@fleex/shared').AgentTokenCreated> {
  return request<import('@fleex/shared').AgentTokenCreated>('/agent-tokens', { method: 'POST', body: JSON.stringify({ name }) });
}

export async function deleteAgentToken(id: string): Promise<void> {
  await request<void>(`/agent-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ── Agent Personas API ──

export async function fetchPersonas(): Promise<import('@fleex/shared').AgentPersona[]> {
  return request<import('@fleex/shared').AgentPersona[]>('/personas');
}

export async function fetchPersona(id: string): Promise<import('@fleex/shared').AgentPersona> {
  return request<import('@fleex/shared').AgentPersona>(`/personas/${encodeURIComponent(id)}`);
}

export async function createPersona(req: import('@fleex/shared').CreateAgentPersonaRequest): Promise<import('@fleex/shared').AgentPersona> {
  return request<import('@fleex/shared').AgentPersona>('/personas', { method: 'POST', body: JSON.stringify(req) });
}

export async function updatePersona(id: string, req: import('@fleex/shared').UpdateAgentPersonaRequest): Promise<import('@fleex/shared').AgentPersona> {
  return request<import('@fleex/shared').AgentPersona>(`/personas/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(req) });
}

export async function deletePersona(id: string): Promise<void> {
  await request<void>(`/personas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function executeAgent(id: string): Promise<import('@fleex/shared').AgentExecutionResult> {
  return request<import('@fleex/shared').AgentExecutionResult>(`/personas/${encodeURIComponent(id)}/execute`, { method: 'POST' });
}

export async function runMention(mentionId: string): Promise<import('@fleex/shared').AgentExecutionResult> {
  return request<import('@fleex/shared').AgentExecutionResult>(`/mentions/${encodeURIComponent(mentionId)}/run`, { method: 'POST' });
}

export async function fetchAgentStatus(id: string): Promise<{ running: boolean; pendingMentionCount: number; activeMentionIds: string[] }> {
  return request<{ running: boolean; pendingMentionCount: number; activeMentionIds: string[] }>(`/personas/${encodeURIComponent(id)}/status`);
}

export async function fetchAllPersonaStatuses(): Promise<Record<string, { running: boolean; pendingMentionCount: number; activeMentionIds: string[] }>> {
  return request<Record<string, { running: boolean; pendingMentionCount: number; activeMentionIds: string[] }>>('/personas/statuses');
}

// ── Skills API ──

export async function fetchSkills(): Promise<import('@fleex/shared').Skill[]> {
  return request<import('@fleex/shared').Skill[]>('/skills');
}

export async function fetchEnabledSkills(): Promise<import('@fleex/shared').Skill[]> {
  return request<import('@fleex/shared').Skill[]>('/skills/enabled');
}

export async function fetchSkill(id: string): Promise<import('@fleex/shared').Skill> {
  return request<import('@fleex/shared').Skill>(`/skills/${encodeURIComponent(id)}`);
}

export async function createSkill(req: import('@fleex/shared').CreateSkillRequest): Promise<import('@fleex/shared').Skill> {
  return request<import('@fleex/shared').Skill>('/skills', { method: 'POST', body: JSON.stringify(req) });
}

export async function updateSkill(id: string, req: import('@fleex/shared').UpdateSkillRequest): Promise<import('@fleex/shared').Skill> {
  return request<import('@fleex/shared').Skill>(`/skills/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(req) });
}

export async function deleteSkill(id: string): Promise<void> {
  await request<void>(`/skills/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function executeSkill(id: string, ticketId: string): Promise<{ status: string; skillId: string; ticketId: string }> {
  return request<{ status: string; skillId: string; ticketId: string }>(`/skills/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    body: JSON.stringify({ ticketId }),
  });
}

// ── Claude Code skills API (SKILL.md mirrored from this server's machine) ──

/** Runnable Claude Code skills of this host, in the native skill shape. */
export async function fetchRunnableClaudeCodeSkills(): Promise<import('@fleex/shared').Skill[]> {
  const all = await request<import('@fleex/shared').Skill[]>('/skills?include=claude_code');
  return all.filter((s) => s.source === 'claude_code');
}

export interface ClaudeCodeSkillAdminList {
  hostId: string;
  systemPersonaId: string | null;
  skills: import('@fleex/shared').ClaudeCodeSkill[];
}

export async function fetchClaudeCodeSkills(): Promise<ClaudeCodeSkillAdminList> {
  return request<ClaudeCodeSkillAdminList>('/claude-code-skills');
}

export async function scanClaudeCodeSkills(): Promise<import('@fleex/shared').ClaudeCodeSkillScanReport> {
  return request<import('@fleex/shared').ClaudeCodeSkillScanReport>('/claude-code-skills/scan', { method: 'POST', body: '{}' });
}

export async function updateClaudeCodeSkill(
  id: string,
  req: import('@fleex/shared').UpdateClaudeCodeSkillRequest,
): Promise<import('@fleex/shared').ClaudeCodeSkill> {
  return request<import('@fleex/shared').ClaudeCodeSkill>(`/claude-code-skills/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(req),
  });
}

export async function bulkSetClaudeCodeSkillsEnabled(ids: string[], enabled: boolean): Promise<{ updated: number }> {
  return request<{ updated: number }>('/claude-code-skills/bulk', { method: 'POST', body: JSON.stringify({ ids, enabled }) });
}

export async function fetchClaudeCodeSkillContent(id: string): Promise<{ content: string }> {
  return request<{ content: string }>(`/claude-code-skills/${encodeURIComponent(id)}/content`);
}

// ── Panels API ──

export async function fetchPanels(): Promise<import('@fleex/shared').Panel[]> {
  return request<import('@fleex/shared').Panel[]>('/panels');
}

export async function fetchPanel(id: string): Promise<import('@fleex/shared').Panel> {
  return request<import('@fleex/shared').Panel>(`/panels/${encodeURIComponent(id)}`);
}

export async function createPanel(req: import('@fleex/shared').CreatePanelRequest): Promise<import('@fleex/shared').Panel> {
  return request<import('@fleex/shared').Panel>('/panels', { method: 'POST', body: JSON.stringify(req) });
}

export async function updatePanel(id: string, req: import('@fleex/shared').UpdatePanelRequest): Promise<import('@fleex/shared').Panel> {
  return request<import('@fleex/shared').Panel>(`/panels/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(req) });
}

export async function deletePanel(id: string): Promise<void> {
  await request<void>(`/panels/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function executePanel(id: string, ticketId: string, topic?: string): Promise<{ status: string; panelId: string; ticketId: string }> {
  return request<{ status: string; panelId: string; ticketId: string }>(`/panels/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    body: JSON.stringify({ ticketId, topic }),
  });
}

// Claude Usage API

export async function fetchClaudeUsage(force = false): Promise<ClaudeUsage | null> {
  try {
    const qs = force ? '?force=true' : '';
    return await request<ClaudeUsage>(`/claude-usage${qs}`);
  } catch {
    return null;
  }
}

// ── Agent Events & Executions ──

export async function fetchExecutionsForPersona(personaId: string, limit = 50): Promise<AgentExecution[]> {
  return request<AgentExecution[]>(`/personas/${personaId}/executions?limit=${limit}`);
}

export async function fetchExecutionsForTicket(ticketId: string): Promise<AgentExecution[]> {
  return request<AgentExecution[]>(`/tickets/${ticketId}/executions`);
}

export async function fetchEventsForExecution(executionId: string): Promise<AgentEvent[]> {
  return request<AgentEvent[]>(`/executions/${executionId}/events`);
}

export async function cancelExecution(executionId: string): Promise<{ cancelled: boolean }> {
  return request<{ cancelled: boolean }>(`/executions/${executionId}/cancel`, { method: 'POST' });
}

export async function fetchAllExecutions(params?: {
  status?: string;
  type?: string;
  scope?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<import('@fleex/shared').ExecutionLogResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.type) qs.set('type', params.type);
  if (params?.scope) qs.set('scope', params.scope);
  if (params?.q) qs.set('q', params.q);
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.offset) qs.set('offset', String(params.offset));
  const query = qs.toString();
  return request<import('@fleex/shared').ExecutionLogResponse>(`/executions${query ? `?${query}` : ''}`);
}

// ── Domain Event Log (Audit Trail) ──

export async function fetchEvents(params: {
  limit?: number;
  before?: string;
  eventType?: string;
  instanceId?: string;
  since?: string;
} = {}): Promise<DomainEventLog[]> {
  const qs = new URLSearchParams();
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.before) qs.set('before', params.before);
  if (params.eventType) qs.set('eventType', params.eventType);
  if (params.instanceId) qs.set('instanceId', params.instanceId);
  if (params.since) qs.set('since', params.since);
  const query = qs.toString();
  return request<DomainEventLog[]>(`/events${query ? `?${query}` : ''}`);
}

export async function fetchEventStats(): Promise<{ totalEvents: number }> {
  return request<{ totalEvents: number }>('/events/stats');
}

// ── Statistics ──

// ── Dashboard ──

export async function fetchDashboard(): Promise<DashboardData> {
  return request<DashboardData>('/dashboard');
}

export async function fetchStatistics(params: {
  from?: string;
  to?: string;
  granularity?: 'day' | 'week' | 'month';
  tzOffsetMinutes?: number;
} = {}): Promise<StatisticsResponse> {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.granularity) qs.set('granularity', params.granularity);
  if (params.tzOffsetMinutes != null) qs.set('tz', String(params.tzOffsetMinutes));
  const query = qs.toString();
  return request<StatisticsResponse>(`/statistics${query ? `?${query}` : ''}`);
}

// ── File uploads ──

export interface UploadedFile {
  id: string;
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export async function uploadFile(file: File): Promise<UploadedFile> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`${API_URL}/files`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const message = extractErrorMessage(body, res.statusText);
    throw new Error(message);
  }

  return res.json() as Promise<UploadedFile>;
}

// ── Ticket Groups (Epics) ──

export async function fetchTicketGroups(boardId?: string): Promise<TicketGroup[]> {
  const q = boardId ? `?boardId=${encodeURIComponent(boardId)}` : '';
  return request<TicketGroup[]>(`/epics${q}`);
}

export async function fetchTicketGroup(id: string): Promise<TicketGroup> {
  return request<TicketGroup>(`/epics/${encodeURIComponent(id)}`);
}

export async function createTicketGroup(req: CreateTicketGroupRequest): Promise<TicketGroup> {
  return request<TicketGroup>('/epics', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function updateTicketGroup(id: string, req: UpdateTicketGroupRequest): Promise<TicketGroup> {
  return request<TicketGroup>(`/epics/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(req),
  });
}

export async function deleteTicketGroup(id: string): Promise<void> {
  return request<void>(`/epics/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function archiveTicketGroup(id: string): Promise<TicketGroup> {
  return request<TicketGroup>(`/epics/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export async function unarchiveTicketGroup(id: string): Promise<TicketGroup> {
  return request<TicketGroup>(`/epics/${encodeURIComponent(id)}/unarchive`, { method: 'POST' });
}

export async function fetchTicketGroupTickets(groupId: string): Promise<Ticket[]> {
  return request<Ticket[]>(`/epics/${encodeURIComponent(groupId)}/tickets`);
}

export async function addTicketToGroup(groupId: string, ticketId: string): Promise<void> {
  await request(`/epics/${encodeURIComponent(groupId)}/tickets/${encodeURIComponent(ticketId)}`, { method: 'POST' });
}

export async function removeTicketFromGroup(groupId: string, ticketId: string): Promise<void> {
  await request(`/epics/${encodeURIComponent(groupId)}/tickets/${encodeURIComponent(ticketId)}`, { method: 'DELETE' });
}

export async function addBoardToTicketGroup(groupId: string, boardId: string): Promise<void> {
  await request(`/epics/${encodeURIComponent(groupId)}/boards/${encodeURIComponent(boardId)}`, { method: 'POST' });
}

export async function removeBoardFromTicketGroup(groupId: string, boardId: string): Promise<void> {
  await request(`/epics/${encodeURIComponent(groupId)}/boards/${encodeURIComponent(boardId)}`, { method: 'DELETE' });
}

export async function fetchTicketGroups4Ticket(ticketId: string): Promise<TicketGroup[]> {
  return request<TicketGroup[]>(`/tickets/${encodeURIComponent(ticketId)}/epics`);
}

// ── Ticket Relationships ──

export async function fetchTicketChildren(ticketId: string): Promise<Ticket[]> {
  return request<Ticket[]>(`/tickets/${encodeURIComponent(ticketId)}/children`);
}

export async function fetchTicketParents(ticketId: string): Promise<Ticket[]> {
  return request<Ticket[]>(`/tickets/${encodeURIComponent(ticketId)}/parents`);
}

export async function addTicketChild(parentId: string, childId: string): Promise<void> {
  await request(`/tickets/${encodeURIComponent(parentId)}/children/${encodeURIComponent(childId)}`, { method: 'POST' });
}

export async function removeTicketChild(parentId: string, childId: string): Promise<void> {
  await request(`/tickets/${encodeURIComponent(parentId)}/children/${encodeURIComponent(childId)}`, { method: 'DELETE' });
}

// ── Workflow Templates ──

export async function fetchWorkflowTemplates(): Promise<WorkflowTemplate[]> {
  return request<WorkflowTemplate[]>('/workflows/templates');
}

export async function createWorkflowTemplate(
  input: Omit<WorkflowTemplate, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<WorkflowTemplate> {
  return request<WorkflowTemplate>('/workflows/templates', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateWorkflowTemplate(
  id: string,
  input: Omit<WorkflowTemplate, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<WorkflowTemplate> {
  return request<WorkflowTemplate>(`/workflows/templates/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/**
 * `force` disables a template other workflows include as a sub-workflow (the
 * server answers 409 TEMPLATE_IN_USE otherwise). Only pass it once the user has
 * seen which workflows will stop launching.
 */
export async function deleteWorkflowTemplate(id: string, opts: { force?: boolean } = {}): Promise<void> {
  const query = opts.force ? '?force=true' : '';
  return request<void>(`/workflows/templates/${encodeURIComponent(id)}${query}`, { method: 'DELETE' });
}

/**
 * Check a workflow document against this workspace without saving it
 * (`apply?dryRun=1`, profile `apply`: unknown agents, skills, panels and
 * sub-workflows included). A 422 is an answer, not a failure: its violations
 * are returned. No toast — the import modal shows the result inline.
 */
export async function applyWorkflowDryRun(doc: WorkflowDocument): Promise<{ errors: Violation[]; warnings: Violation[] }> {
  const res = await fetch(`${API_URL}/workflows/templates/apply?dryRun=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(doc),
  });
  if (res.status !== 200 && res.status !== 422) {
    throw new Error(`API error ${res.status}: ${res.statusText}`);
  }
  const body = (await res.json()) as { errors?: Violation[]; warnings?: Violation[] };
  return { errors: body.errors ?? [], warnings: body.warnings ?? [] };
}

// ── Workflow Runs ──

export async function fetchWorkflowRuns(ticketId: string): Promise<WorkflowRun[]> {
  return request<WorkflowRun[]>(`/workflows/runs?ticketId=${encodeURIComponent(ticketId)}`);
}

export async function fetchWorkflowRunDetail(runId: string): Promise<{ run: WorkflowRun; stepRuns: StepRun[] }> {
  return request<{ run: WorkflowRun; stepRuns: StepRun[] }>(`/workflows/runs/${encodeURIComponent(runId)}`);
}

export async function startWorkflowRun(body: {
  ticketId: string;
  templateId: string;
  triggeredFrom?: string;
}): Promise<WorkflowRun> {
  return request<WorkflowRun>('/workflows/runs', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function cancelWorkflowRun(runId: string): Promise<void> {
  await request<void>(`/workflows/runs/${encodeURIComponent(runId)}`, { method: 'DELETE' });
}

export async function resolveWorkflowGate(
  runId: string,
  stepRunId: string,
  body: { outcome: string; notes?: string },
): Promise<void> {
  await request<void>(
    `/workflows/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepRunId)}/resolve`,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export async function resolveWorkflowRoute(
  runId: string,
  stepRunId: string,
  body: { edgeId: string; notes?: string },
): Promise<void> {
  await request<void>(
    `/workflows/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepRunId)}/route`,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export async function retryWorkflowStep(
  runId: string,
  stepRunId: string,
  /**
   * Answer to the question the step asked before pausing. Recorded server-side
   * on the paused attempt so the retried step actually reads it — on a routine
   * run there is no ticket comment to carry it.
   */
  humanResponse?: string,
): Promise<void> {
  await request<void>(
    `/workflows/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepRunId)}/retry`,
    { method: 'POST', body: JSON.stringify(humanResponse ? { humanResponse } : {}) },
  );
}

// ── Overlay sync ────────────────────────────────────────────────────────────

export async function overlaySyncScan(
  rootPath: string,
): Promise<OverlaySyncScanResponse> {
  return request<OverlaySyncScanResponse>('/overlay-sync/scan', {
    method: 'POST',
    body: JSON.stringify({ rootPath } satisfies OverlaySyncScanRequest),
  });
}

export async function overlaySyncPreview(
  req: OverlaySyncPreviewRequest,
): Promise<OverlaySyncPreviewResponse> {
  return request<OverlaySyncPreviewResponse>('/overlay-sync/preview', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export async function overlaySyncApply(
  items: OverlaySyncApplyItem[],
): Promise<OverlaySyncApplyResponse> {
  return request<OverlaySyncApplyResponse>('/overlay-sync/apply', {
    method: 'POST',
    body: JSON.stringify({ items } satisfies OverlaySyncApplyRequest),
  });
}

export async function overlaySyncRemove(
  req: OverlaySyncRemoveRequest,
): Promise<OverlaySyncRemoveResponse> {
  return request<OverlaySyncRemoveResponse>('/overlay-sync/remove', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

// ── Routines ──────────────────────────────────────────────────────────────
// A routine's run history ships its step runs and deliverables inline: the
// detail screen mounts the existing WorkflowRunView per run, and a routine run
// has no ticket to fetch deliverables from.

export interface RoutineRunDetail {
  run: WorkflowRun;
  stepRuns: StepRun[];
  deliverables: TicketDeliverable[];
}

/**
 * List item = the routine plus its active run's status, so the list and the nav
 * badge can show "waiting for you" without a second round-trip per routine.
 */
export interface RoutineListItem extends Routine {
  activeRunId: string | null;
  activeRunStatus: string | null;
  awaitingAttention: boolean;
}

export async function fetchRoutines(): Promise<RoutineListItem[]> {
  return request<RoutineListItem[]>('/routines');
}

export async function fetchRoutine(idOrSlug: string): Promise<Routine> {
  return request<Routine>(`/routines/${encodeURIComponent(idOrSlug)}`);
}

export async function createRoutine(input: CreateRoutineInput): Promise<Routine> {
  return request<Routine>('/routines', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateRoutine(id: string, changes: UpdateRoutineInput): Promise<Routine> {
  return request<Routine>(`/routines/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify(changes),
  });
}

export async function deleteRoutine(id: string): Promise<void> {
  await request<void>(`/routines/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function launchRoutine(id: string): Promise<WorkflowRun> {
  return request<WorkflowRun>(`/routines/${encodeURIComponent(id)}/run`, { method: 'POST' });
}

export async function fetchRoutineRuns(id: string): Promise<RoutineRunDetail[]> {
  return request<RoutineRunDetail[]>(`/routines/${encodeURIComponent(id)}/runs`);
}

/**
 * "When would this actually fire?" for the trigger editor.
 *
 * Computed server-side on purpose: the scheduler's own cron/timezone code
 * answers, so the preview can never drift from what will really happen — which
 * a second, client-side cron implementation eventually would.
 */
export async function previewRoutineTrigger(trigger: RoutineTrigger, count = 5): Promise<string[]> {
  const res = await request<{ nextRuns: string[] }>('/routines/trigger-preview', {
    method: 'POST', body: JSON.stringify({ trigger, count }),
  });
  return res.nextRuns;
}

// ── Memory kernel ──

export interface MemoryStatus {
  engine: 'legacy' | 'semantic';
  /** False when this storage driver has no memory index implementation. */
  available: boolean;
  reason?: string;
  provider: {
    id: string;
    dimensions: number;
    /** Model loaded and usable now. */
    ready: boolean;
    /** Optional embedding package present. False means an install is needed. */
    installed: boolean;
    packageName: string;
    /** Where the arithmetic runs. */
    runtime: 'transformers' | 'ollama';
    /** Configured catalogue model id. */
    model: string;
  } | null;
  index: {
    totalChunks: number;
    pendingEmbeddings: number;
    /** Vectors from a superseded encoder, waiting for the sweep to redo them. */
    staleModelChunks: number;
    chunksByKind: Record<string, number>;
    embeddingModels: string[];
    lastIndexedAt: string | null;
  } | null;
  /** Configured injection budget, or null for the engine default. */
  injectionCharBudget: number | null;
  /** True while a backfill is walking the corpus. */
  reindexing: boolean;
}

/** One retrieved excerpt, as /api/memory/search returns it. */
export interface MemorySnippetResult {
  sourceKind: string;
  sourceId: string;
  title: string;
  content: string;
  score: number;
  ticketId?: string | null;
  repo?: string | null;
  updatedAt?: string | null;
}

export async function fetchMemorySearch(query: string, limit = 10): Promise<MemorySnippetResult[]> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  const res = await request<{ query: string; results: MemorySnippetResult[] }>(`/memory/search?${params.toString()}`);
  return res.results;
}

/** How well retrieval finds things on this corpus. */
export interface MemoryBenchResult {
  model: string;
  dimensions: number;
  report: { cases: number; recallAtK: number; k: number; mrr: number; misses: Array<{ query: string }> };
  meanQueryMs: number;
  indexedChunks: number;
  reason?: 'unavailable' | 'empty_index' | 'no_cases';
}

export async function benchMemory(cases?: number): Promise<MemoryBenchResult> {
  const params = cases ? `?cases=${cases}` : '';
  return request<MemoryBenchResult>(`/memory/bench${params}`);
}

/** A cited answer drawn from the index. */
export interface MemoryAnswer {
  answer: string | null;
  sources: MemorySnippetResult[];
  reason?: 'no_results' | 'synthesis_failed' | 'unavailable';
}

/**
 * How long to wait for a cited answer.
 *
 * Answering means one embedding, one search and one model call, which measures
 * around fifteen seconds warm. Cold — with the encoder still loading — it is far
 * longer, and with no ceiling at all the browser eventually gave up on its own
 * and reported a bare network failure for what was really a slow success. Three
 * minutes is well past the worst observed, and the abort is reported as what it
 * is.
 */
const ASK_TIMEOUT_MS = 180_000;

function askTimeoutError(): Error {
  return new Error(
    `Answering took longer than ${ASK_TIMEOUT_MS / 1000}s. The encoder may still be loading — try again in a moment.`,
  );
}

export async function askMemory(question: string, limit?: number): Promise<MemoryAnswer> {
  try {
    return await request<MemoryAnswer>('/memory/ask', {
      method: 'POST',
      body: JSON.stringify(limit ? { question, limit } : { question }),
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw askTimeoutError();
    throw error;
  }
}

/**
 * Ask, reporting each stage as the server reaches it.
 *
 * Answering is several seconds of real work and the panel used to show one frozen
 * line for all of it. The stream carries one JSON object per stage, then the
 * result — so `onStage` fires as the work happens and the return value is still
 * just the answer.
 *
 * Falls back to nothing clever if the stream breaks mid-way: an incomplete answer
 * is not an answer, so a truncated stream is an error like any other.
 */
export async function askMemoryStream(
  question: string,
  onStage: (stage: MemoryAskStage) => void,
  onDelta?: (text: string) => void,
  limit?: number,
): Promise<MemoryAnswer> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/memory/ask/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(limit ? { question, limit } : { question }),
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw askTimeoutError();
    throw error;
  }

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(body, res.statusText));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer: MemoryAnswer | null = null;

  const handle = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const payload = JSON.parse(trimmed) as MemoryAskEvent | MemoryAnswer | { error: string };
    // The status line was sent before the work began, so a failure arrives here
    // rather than as an HTTP code.
    if ('error' in payload) throw new Error(payload.error);
    if ('stage' in payload) onStage(payload);
    else if ('delta' in payload) onDelta?.(payload.delta);
    else answer = payload;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // A chunk boundary can land mid-line; the tail waits for the next read.
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) handle(line);
  }
  handle(buffer);

  if (!answer) throw new Error('The answer stream ended before an answer arrived.');
  return answer;
}

/** An existing ticket that looks like the one being typed. */
export interface SimilarTicketCandidate {
  ticketId: string;
  title: string;
  score: number;
  excerpt: string;
}

export async function fetchSimilarTickets(title: string, limit = 3): Promise<SimilarTicketCandidate[]> {
  const params = new URLSearchParams({ title, limit: String(limit) });
  const res = await request<{ candidates: SimilarTicketCandidate[] }>(`/memory/similar-tickets?${params.toString()}`);
  return res.candidates;
}

/** A drafted amendment to an agent's memory, awaiting review. */
export interface PersonaCoachProposal {
  personaId: string;
  personaName: string;
  currentMemoryMd: string;
  proposedMemoryMd: string | null;
  evidence: MemorySnippetResult[];
  reason?: string;
}

export async function fetchPersonaCoachProposal(personaId: string): Promise<PersonaCoachProposal> {
  return request<PersonaCoachProposal>(`/memory/personas/${encodeURIComponent(personaId)}/coach`);
}

export async function applyPersonaCoachProposal(personaId: string, memoryMd: string): Promise<void> {
  await request<{ ok: boolean }>(`/memory/personas/${encodeURIComponent(personaId)}/coach/apply`, {
    method: 'POST', body: JSON.stringify({ memoryMd }),
  });
}

/** A compiled reference document about a subject. */
export interface SynthesisResult {
  subject: string;
  document: string | null;
  sources: MemorySnippetResult[];
  deliverableId?: string;
  reason?: string;
}

export async function synthesiseMemory(
  subject: string,
  opts: { limit?: number; repo?: string | null; saveToTicketId?: string | null } = {},
): Promise<SynthesisResult> {
  return request<SynthesisResult>('/memory/synthesise', {
    method: 'POST',
    body: JSON.stringify({ subject, ...opts }),
  });
}

export async function curateMemory(input: {
  executionId: string;
  title?: string;
  content?: string;
  comment?: string | null;
  ticketId?: string | null;
  repo?: string | null;
}): Promise<{ ok: boolean; noteId?: string; reason?: string }> {
  return request<{ ok: boolean; noteId?: string; reason?: string }>('/memory/curate', {
    method: 'POST', body: JSON.stringify(input),
  });
}

/** Drop a kept note again. A wrong note outranks ordinary output, so it has to be undoable. */
export async function forgetCuratedMemory(noteId: string): Promise<void> {
  await request<{ ok: boolean }>(`/memory/curated/${encodeURIComponent(noteId)}`, {
    method: 'DELETE',
  });
}

/** Work repeated on a cadence regular enough that a routine could fire on it. */
export interface AutomationCandidate {
  key: string;
  kind: 'skill' | 'agent';
  /** Persona or skill id — the grouping handle, not a routine target. */
  targetId: string;
  /** What a routine takes as its target: a persona name, or a skill command name. */
  target: string;
  /** Display name, for the row a human reads. */
  label: string;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  meanGapHours: number;
  suggestedCron?: string;
  rationale: string;
  totalCostUsd: number;
}

export async function fetchAutomationCandidates(): Promise<AutomationCandidate[]> {
  const res = await request<{ candidates: AutomationCandidate[] }>('/routines/suggestions');
  return res.candidates;
}

/** Notes linking to a target, and notes semantically close to one. */
export interface NoteLinks {
  backlinks: Array<{ key: string; label: string }>;
  related: Array<{ key: string; label: string; score: number }>;
}

export async function fetchNoteLinks(key: string, target?: string): Promise<NoteLinks> {
  const params = new URLSearchParams({ key });
  if (target) params.set('target', target);
  return request<NoteLinks>(`/scratchpads/links?${params.toString()}`);
}

export async function fetchMemoryStatus(): Promise<MemoryStatus> {
  return request<MemoryStatus>('/memory/status');
}

/**
 * Kick off a full reindex. Returns as soon as the walk has started — it outlives
 * any request timeout, so progress is read from `fetchMemoryStatus` instead.
 */
export async function reindexMemory(): Promise<void> {
  await request<{ started: boolean }>('/memory/reindex', { method: 'POST' });
}

// ─── Pinned / workspace actions: status probes, runs, AI assistants ─────────

export function fetchPinnedStatuses(): Promise<import('@fleex/shared').StatusSnapshot[]> {
  return request('/pinned-status');
}

export function refreshPinnedStatus(iconId?: string): Promise<{ ok: true }> {
  return request(iconId ? `/pinned-status/${encodeURIComponent(iconId)}/refresh` : '/pinned-status/refresh', { method: 'POST' });
}

export function testPinnedProbe(command: string, timeoutSec?: number): Promise<import('@fleex/shared').ProbeTestResult> {
  return request('/pinned-status/test', { method: 'POST', body: JSON.stringify({ command, timeoutSec }) });
}

/**
 * Start a run. A 409 is not an error to toast: it means this action is already
 * running, and the answer names that run so the caller can follow it (a
 * terminal run brings its panel to the front).
 */
export async function startActionRun(
  body: import('@fleex/shared').ActionRunRequest,
): Promise<{ runId: string; alreadyRunning: boolean; run?: import('@fleex/shared').ActionRun }> {
  const res = await fetch(`${API_URL}/action-runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 409) {
    const { runId } = (await res.json()) as { runId: string };
    return { runId, alreadyRunning: true };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const message = extractErrorMessage(text, res.statusText);
    toast.error(message);
    throw new Error(message);
  }
  const { runId, run } = (await res.json()) as { runId: string; run?: import('@fleex/shared').ActionRun };
  return { runId, alreadyRunning: false, ...(run ? { run } : {}) };
}

/**
 * A free interactive zsh for the Terminals panel (no action, no ticket). The
 * server composes the command; 501 when its terminal runner is unavailable.
 * Errors are toasted with the server's message.
 */
export async function startScratchShell(cwd?: string): Promise<{ runId: string; run: import('@fleex/shared').ActionRun }> {
  const res = await fetch(`${API_URL}/terminals/shell`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cwd ? { cwd } : {}),
  });
  if (!res.ok) {
    const message = extractErrorMessage(await res.text().catch(() => ''), res.statusText);
    toast.error(message);
    throw new Error(message);
  }
  return (await res.json()) as { runId: string; run: import('@fleex/shared').ActionRun };
}

/**
 * Stop a run in flight. False when the server no longer knows it (404: already
 * finished) — not worth a toast, the `finished` message is on its way.
 */
export async function cancelActionRun(runId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/action-runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
    if (res.ok) return true;
    if (res.status !== 404) {
      const message = extractErrorMessage(await res.text().catch(() => ''), res.statusText);
      toast.error(message);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * A finished terminal run keeps its pane readable until the panel tab closes:
 * tell the server it can drop it. Best-effort and silent (404: not a terminal run).
 */
export async function closeActionTerminal(runId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/action-runs/${encodeURIComponent(runId)}/terminal/close`, { method: 'POST' });
    return res.ok;
  } catch {
    return false;
  }
}

/** What the running gateway supports. A server without the endpoint supports neither. Silent. */
export async function fetchActionRunCapabilities(): Promise<import('@fleex/shared').ActionRunCapabilities> {
  try {
    const res = await fetch(`${API_URL}/action-runs/capabilities`);
    if (!res.ok) return { liveOutput: false, terminal: false };
    const body = (await res.json()) as Partial<import('@fleex/shared').ActionRunCapabilities>;
    return { liveOutput: !!body.liveOutput, terminal: !!body.terminal };
  } catch {
    return { liveOutput: false, terminal: false };
  }
}

/**
 * The workspace folder is created lazily (on session/agent start), so it may
 * not exist yet for tickets that never ran one (e.g. lead/meeting). Best-effort,
 * silent: true only when the folder is there to run in.
 */
export async function ensureTicketWorkspace(ticketId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/tickets/${ticketId}/ensure-workspace`, { method: 'POST' });
    return res.ok;
  } catch {
    return false;
  }
}

export function fetchActionRuns(sourceId?: string): Promise<import('@fleex/shared').ActionRun[]> {
  return request(sourceId ? `/action-runs?sourceId=${encodeURIComponent(sourceId)}` : '/action-runs');
}

/** AI calls do not toast: the suggestion card shows the failure in place. */
async function aiRequest<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(text, res.statusText));
  }
  return res.json() as Promise<T>;
}

export async function fetchActionsAiStatus(): Promise<{ available: boolean }> {
  try {
    const res = await fetch(`${API_URL}/actions-ai/status`);
    return res.ok ? ((await res.json()) as { available: boolean }) : { available: false };
  } catch {
    return { available: false };
  }
}

export function suggestActionCommand(
  body: import('@fleex/shared').ActionsAiCommandRequest,
): Promise<import('@fleex/shared').ActionsAiCommandSuggestion> {
  return aiRequest('/actions-ai/command', body);
}

export function suggestActionIcons(
  body: import('@fleex/shared').ActionsAiIconsRequest,
): Promise<import('@fleex/shared').ActionsAiIconsResponse> {
  return aiRequest('/actions-ai/icons', body);
}

/** No model: keywords guessed from label and command, answered in well under a second. */
export function quickActionIcons(
  body: import('@fleex/shared').ActionsAiIconsRequest,
): Promise<import('@fleex/shared').ActionsAiIconsResponse> {
  return aiRequest('/actions-ai/icons/quick', body);
}

/** NDJSON stream: `onStage` per step, resolves with the draft. */
export async function draftActionWithAi(
  body: import('@fleex/shared').ActionsAiDraftRequest,
  onStage: (stage: import('@fleex/shared').ActionsAiDraftStage) => void,
): Promise<import('@fleex/shared').ActionsAiDraftResult> {
  const res = await fetch(`${API_URL}/actions-ai/draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(extractErrorMessage(text, res.statusText));
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: import('@fleex/shared').ActionsAiDraftResult | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    const payload = JSON.parse(line) as import('@fleex/shared').ActionsAiDraftEvent;
    if ('error' in payload) throw new Error(payload.error);
    if ('stage' in payload) onStage(payload.stage);
    else result = payload;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) handle(line);
  }
  handle(buffer);
  if (!result) throw new Error('The draft stream ended before a draft arrived.');
  return result;
}

/** Iconify search without the model — the picker's Library tab. */
export async function searchIconLibrary(q: string): Promise<import('@fleex/shared').ActionsAiIconsResponse> {
  const res = await fetch(`${API_URL}/actions-ai/icons/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(extractErrorMessage(await res.text().catch(() => ''), res.statusText));
  return res.json() as Promise<import('@fleex/shared').ActionsAiIconsResponse>;
}

/** Run a pasted / dropped SVG through the server allow-list before storing it. */
export function sanitizeIconSvg(svg: string): Promise<{ svg: string }> {
  return aiRequest('/actions-ai/icons/sanitize', { svg });
}

/** What a background action vs your terminal sees for a program (alias of .zshrc?). Null on failure, no toast. */
export async function diagnoseBinary(binary: string): Promise<import('@fleex/shared').BinaryDiagnosis | null> {
  try {
    const res = await fetch(`${API_URL}/action-runs/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ binary }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// ─── Worktree actions (WORKTREES group of the Work top bar) ─────────────────

/** Silent (no toast): fetched in the background for every ticket the top bar shows. */
export function fetchWorktreeActions(path: string): Promise<import('@fleex/shared').WorktreeActionsListResponse> {
  return browseRequest(`/worktree-actions?path=${encodeURIComponent(path)}`);
}

/**
 * Run a worktree verb or command. "Already running" is a 200 with
 * `alreadyRunning` (the answer names the run); a refusal ("no start command",
 * "server stopped") is a 4xx with `error`, toasted like any error.
 */
export async function runWorktreeAction(
  body: import('@fleex/shared').WorktreeRunRequest,
): Promise<import('@fleex/shared').WorktreeRunResponse> {
  const res = await fetch(`${API_URL}/worktree-actions/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  let json: (import('@fleex/shared').WorktreeRunResponse & { error?: string }) | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch { /* not JSON */ }
  if (res.ok && json) return json;
  const message = json?.error ?? extractErrorMessage(text, res.statusText);
  toast.error(message);
  throw new Error(message);
}

export function setWorktreeItemPinned(path: string, id: string, pinned: boolean): Promise<import('@fleex/shared').WorktreeActionsView> {
  return request(`/worktree-actions/${pinned ? 'pin' : 'unpin'}`, { method: 'POST', body: JSON.stringify({ path, id }) });
}

export function fetchWorktreeSettings(repo: string, path: string | null): Promise<import('@fleex/shared').WorktreeSettingsResponse> {
  return request(`/worktree-actions/settings?repo=${encodeURIComponent(repo)}${path ? `&path=${encodeURIComponent(path)}` : ''}`);
}

/** Write one config key in one layer (`value` undefined removes it). */
export function setWorktreeConfigKey(
  repo: string,
  path: string | null,
  layer: 'personal' | 'shared',
  key: string,
  value: unknown,
): Promise<import('@fleex/shared').WorktreeSettingsResponse> {
  return request('/worktree-actions/config', { method: 'POST', body: JSON.stringify({ repo, path, layer, key, value: value ?? null }) });
}

export function shareWorktreeKeys(path: string, keys: string[]): Promise<{ moved: string[]; file: string; settings: import('@fleex/shared').WorktreeSettingsResponse }> {
  return request('/worktree-actions/share', { method: 'POST', body: JSON.stringify({ path, keys }) });
}

export function unshareWorktreeKeys(path: string, keys: string[], removeFromFile: boolean): Promise<{ moved: string[]; settings: import('@fleex/shared').WorktreeSettingsResponse }> {
  return request('/worktree-actions/unshare', { method: 'POST', body: JSON.stringify({ path, keys, removeFromFile }) });
}

export function runWorktreeHook(
  path: string,
  hook: import('@fleex/shared').WorktreeHook,
  command?: string,
): Promise<import('@fleex/shared').WorktreeRunResponse & { setup?: import('@fleex/shared').WorktreeSetupSnapshot }> {
  return request('/worktree-actions/hooks/run', { method: 'POST', body: JSON.stringify({ path, hook, ...(command !== undefined ? { command } : {}) }) });
}

export function openWorktreeHooksDir(repo: string): Promise<{ dir: string }> {
  return request('/worktree-actions/hooks/open', { method: 'POST', body: JSON.stringify({ repo }) });
}


// ── Agenda ──

export function fetchAgenda(from: Date, to: Date, calendars: string[] = []): Promise<import('@fleex/shared').AgendaResponse> {
  const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  if (calendars.length) q.set('calendars', calendars.join(','));
  return request(`/agenda?${q}`);
}

/** Null when the storage has no KV store (501): prefs then live in memory only. */
export async function fetchAgendaPrefs(): Promise<import('@fleex/shared').AgendaPrefs | null> {
  const res = await fetch(`${API_URL}/agenda/prefs`);
  if (res.status === 501) return null;
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** No automatic toast: the store words the failure itself and keeps the user's choice. */
export async function saveAgendaPrefs(prefs: import('@fleex/shared').AgendaPrefs): Promise<void> {
  const res = await fetch(`${API_URL}/agenda/prefs`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prefs),
  });
  if (!res.ok && res.status !== 501) throw new Error(`API error ${res.status}`);
}

/**
 * The deliverables a routine / workflow run produced. No toast, and [] on a
 * 404 (older server without the endpoint, or a purged run): the popover then
 * simply shows no deliverable section.
 */
export async function fetchAgendaRunDeliverables(runId: string): Promise<import('@fleex/shared').TicketDeliverable[]> {
  const res = await fetch(`${API_URL}/agenda/runs/${encodeURIComponent(runId)}/deliverables`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`API error ${res.status}`);
  const body = (await res.json()) as { deliverables?: import('@fleex/shared').TicketDeliverable[] };
  return body.deliverables ?? [];
}

/**
 * The agenda card's ticket reads. No toast: the card shows its own error line,
 * and a ticket deleted since the agenda loaded must not raise a global toast.
 */
export function fetchAgendaTicket(id: string): Promise<import('@fleex/shared').Ticket> {
  return browseRequest(`/tickets/${encodeURIComponent(id)}`);
}

export function fetchAgendaTicketDeliverables(ticketId: string): Promise<import('@fleex/shared').TicketDeliverable[]> {
  return browseRequest(`/tickets/${encodeURIComponent(ticketId)}/deliverables`);
}

// ── Agenda: free events (E1) ──

type CalendarEvent = import('@fleex/shared').CalendarEvent;
type CalendarEventInput = import('@fleex/shared').CalendarEventInput;

export function createCalendarEvent(input: CalendarEventInput): Promise<CalendarEvent> {
  return request('/calendar-events', { method: 'POST', body: JSON.stringify(input) });
}

export function updateCalendarEvent(id: string, patch: Partial<CalendarEventInput>): Promise<CalendarEvent> {
  return request(`/calendar-events/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  await request<void>(`/calendar-events/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ── Agenda: Google Calendar (E3) and meeting ↔ deliverable links ──

/** The gogcli setup the agenda reads Google through; `refresh` skips the server's cached answer. */
export function fetchAgendaGoogleStatus(refresh = false): Promise<import('@fleex/shared').AgendaGoogleStatus> {
  return request(`/agenda/google/status${refresh ? '?refresh=1' : ''}`);
}

/**
 * No toast: the deliverable overlay reads this on every open, and a storage
 * without the links table (501) or an older server must stay silent.
 */
export async function fetchAgendaExternalLinks(filter: { deliverableId?: string; eventKey?: string } = {}): Promise<import('@fleex/shared').AgendaExternalLink[]> {
  const q = new URLSearchParams();
  if (filter.deliverableId) q.set('deliverableId', filter.deliverableId);
  if (filter.eventKey) q.set('eventKey', filter.eventKey);
  const { links } = await browseRequest<{ links: import('@fleex/shared').AgendaExternalLink[] }>(`/agenda/external-links?${q}`);
  return links ?? [];
}

export function createAgendaExternalLink(input: { eventKey: string; deliverableId: string; eventTitle: string; eventStart: string }): Promise<import('@fleex/shared').AgendaExternalLink> {
  return request('/agenda/external-links', { method: 'POST', body: JSON.stringify({ ...input, source: 'manual' }) });
}

/** My answer to a Google invitation (written through gogcli on the server). */
export async function respondToAgendaMeeting(input: { calendarId: string; eventId: string; status: 'accepted' | 'tentative' | 'declined' }): Promise<void> {
  await request<unknown>('/agenda/google/respond', { method: 'POST', body: JSON.stringify(input) });
}

export async function deleteAgendaExternalLink(id: string): Promise<void> {
  await request<void>(`/agenda/external-links/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
