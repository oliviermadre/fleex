/**
 * Context panel — the ticket's meta, edited in place against the real ticket
 * mutation + link APIs. Board / Status / Type / Priority are four dropdowns;
 * favorite, blocked and due date are togglable; repos (repository links, each
 * with an editable base branch) and PRs (github_pr links) can be attached and
 * detached; assignee, tags and the other links (GitHub issue, Slack message…)
 * are edited here too; deliverables open the existing overlay. Reads the live Ticket from ticketStore so every edit round-trips.
 */
import { useEffect, useMemo, useState } from 'react';
import type { TicketLink } from '@fleex/shared';
import { isSlackImportTag } from '@fleex/shared';
import * as api from '../../../services/api';
import { useTicketStore } from '../../../stores/ticketStore';
import { useRepositoryStore } from '../../../stores/repositoryStore';
import { cn } from '../../../lib/cn';
import { tintClasses, tintText } from '../../../lib/tints';
import { PrBadge } from '../../ui/PrBadge';
import { RepoBaseBranchSelect, REPO_BUSY_LABEL, extractLinkError } from '../../tickets/RepoBaseBranchSelect';
import { Spinner, BusyLine } from '../../ui/Spinner';
import { DueDatePickerPopover } from '../../tickets/DueDatePickerPopover';
import { TypePickerPopover } from '../../tickets/TypePickerPopover';
import { PriorityPickerPopover } from '../../tickets/PriorityPickerPopover';
import { ComplexityPickerPopover } from '../../tickets/ComplexityPickerPopover';
import { complexityDescription } from '../../tickets/ComplexityBadge';
import { EpicPicker } from '../../tickets/EpicPicker';
import { MultiSelect } from '../../ui/MultiSelect';
import { repoOptions } from '../new/draftOptions';
import { topReposForBoard } from '../../../lib/repoStatus';
import { sortPrLinks } from '../../../lib/prRef';
import { TagInput } from '../../ui/TagInput';
import { AssigneeField } from '../../tickets/AssigneeField';
import { WorkBoardPicker } from './WorkBoardPicker';
import { WorkStatusPicker } from './WorkStatusPicker';
import type { WorkTask } from '../types';
import { FactoryContextGroup } from '../../../factory/FactoryContextGroup';
import { FactoryHandover } from '../../../factory/FactoryHandover';

/** Parse a github_pr link ref ("org/name#123") into its parts. */
function parsePrLink(link: TicketLink): { org: string; name: string; number: number } | null {
  const hash = link.ref.indexOf('#');
  if (hash < 0) return null;
  const repo = link.ref.slice(0, hash);
  const num = parseInt(link.ref.slice(hash + 1), 10);
  const slash = repo.indexOf('/');
  if (slash < 0 || Number.isNaN(num)) return null;
  return { org: repo.slice(0, slash), name: repo.slice(slash + 1), number: num };
}

/** Parse a pasted GitHub issue URL into an addLink payload. */
export function issueUrlToLink(url: string): { type: string; ref: string; label: string; url: string } | null {
  const m = url.trim().match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)\/?$/i);
  if (!m) return null;
  const [, org, name, num] = m;
  return { type: 'github_issue', ref: `${org}/${name}#${Number(num)}`, label: `#${Number(num)}`, url: url.trim() };
}

/** Links shown in LINKS: everything the REPOS / PULL REQUESTS sections don't own, minus
 *  `session` links (tmux plumbing for the timeline, meaningless to the user). */
const isOtherLink = (l: TicketLink) =>
  l.type !== 'worktree' && l.type !== 'repository' && l.type !== 'github_pr' && l.type !== 'session';

/** Parse a pasted GitHub PR URL into an addLink payload. */
function prUrlToLink(url: string): { type: string; ref: string; label: string; url: string } | null {
  const m = url.trim().match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i);
  if (!m) return null;
  const [, org, name, num] = m;
  return {
    type: 'github_pr',
    ref: `${org!.toLowerCase()}/${name!.toLowerCase()}#${num}`,
    label: `#${num}`,
    url: url.trim(),
  };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[10px] font-semibold tracking-[0.06em] text-[var(--theme-text-muted)]">{label}</span>
      {children}
    </div>
  );
}

function Section({ label, right, children }: { label: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="border-b border-[var(--theme-border-subtle)] px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10.5px] font-semibold tracking-[0.06em] text-[var(--theme-text-muted)]">{label}</span>
        {right}
      </div>
      {children}
    </div>
  );
}

/**
 * One attached repo: `⎇ org/name`, its base branch when it isn't the default,
 * an inline base-branch editor (the server's refusal reason — a worktree it
 * can't safely re-derive, or a branch origin lacks — is shown inline) and detach.
 */
function RepoRow({ ticketId, link }: { ticketId: string; link: TicketLink }) {
  const removeLink = useTicketStore((s) => s.removeLink);
  const patchLinkBaseBranch = useTicketStore((s) => s.patchLinkBaseBranch);
  const [editing, setEditing] = useState(false);
  // The base being switched to while the server re-derives the worktree ('' = default).
  const [savingTo, setSavingTo] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = savingTo !== null || removing;

  async function pick(value: string) {
    setError(null);
    setSavingTo(value);
    try {
      await patchLinkBaseBranch(ticketId, link.id, value || null);
      setEditing(false);
    } catch (e) {
      setError(extractLinkError(e));
    } finally {
      setSavingTo(null);
    }
  }

  async function remove() {
    setError(null);
    setRemoving(true);
    try {
      // Success unmounts the row; only a failure brings it back.
      await removeLink(ticketId, link.id);
    } catch (e) {
      setError(extractLinkError(e));
      setRemoving(false);
    }
  }

  return (
    <div className={cn('group', removing && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[11px] text-[var(--theme-text-secondary)]" title={link.ref}>
            ⎇ {link.ref}
          </div>
          {link.baseBranch && (
            <div
              className="truncate pl-3 font-mono text-[10.5px] text-[var(--theme-accent)]"
              title={`Base branch: ${link.baseBranch}`}
            >
              ↳ {link.baseBranch}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setEditing((v) => !v);
          }}
          disabled={busy}
          className={cn(
            'shrink-0 text-[11px] text-[var(--theme-text-faint)] group-hover:opacity-100 hover:text-[var(--theme-accent)] disabled:pointer-events-none disabled:opacity-40',
            editing ? 'opacity-100' : 'opacity-0',
          )}
          title="Change base branch"
        >
          ✎
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className={cn(
            'shrink-0 text-[var(--theme-text-faint)] group-hover:opacity-100 hover:text-[var(--theme-danger)] disabled:pointer-events-none',
            removing ? 'opacity-100' : 'opacity-0',
          )}
          title="Detach repo"
        >
          {removing ? <Spinner size={11} /> : '✕'}
        </button>
      </div>
      {editing && (
        <RepoBaseBranchSelect
          repoKey={link.ref}
          value={link.baseBranch ?? ''}
          disabled={busy}
          onChange={(v) => void pick(v)}
          className="mt-1 bg-[var(--theme-bg-surface)] text-[11px]"
        />
      )}
      {savingTo !== null && <BusyLine className="mt-1" label={REPO_BUSY_LABEL.switchBase(savingTo)} />}
      {removing && <BusyLine className="mt-1" label={REPO_BUSY_LABEL.remove} />}
      {error && <div className="mt-0.5 text-[10.5px] text-[var(--theme-danger)]">{error}</div>}
    </div>
  );
}

export function ContextPanel({ task, onDelete }: { task: WorkTask; onDelete: () => void }) {
  const ticket = useTicketStore((s) => s.tickets.find((t) => t.id === task.id) ?? null);
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const addLink = useTicketStore((s) => s.addLink);
  const removeLink = useTicketStore((s) => s.removeLink);
  const repositories = useRepositoryStore((s) => s.repositories);
  const reposLoaded = useRepositoryStore((s) => s.loaded);
  const tickets = useTicketStore((s) => s.tickets);
  const [prUrl, setPrUrl] = useState('');
  const [addingPr, setAddingPr] = useState(false);
  const [issueUrl, setIssueUrl] = useState('');
  const [addingIssue, setAddingIssue] = useState(false);
  const [syncingIssue, setSyncingIssue] = useState(false);
  const syncGithubIssue = useTicketStore((s) => s.syncGithubIssue);
  // Staged repo for "+ attach repo…": chosen but not linked yet, so a base
  // branch can be picked first.
  const [pendingRepos, setPendingRepos] = useState<string[]>([]);
  const [pendingBaseBranches, setPendingBaseBranches] = useState<Record<string, string>>({});
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  // Never carry a staged repo over to another task.
  useEffect(() => {
    setPendingRepos([]);
    setPendingBaseBranches({});
    setAttachError(null);
  }, [task.id]);

  const repoLinks = useMemo(() => (ticket?.links ?? []).filter((l) => l.type === 'repository'), [ticket]);
  const prLinks = useMemo(() => sortPrLinks((ticket?.links ?? []).filter((l) => l.type === 'github_pr')), [ticket]);
  const otherLinks = useMemo(() => (ticket?.links ?? []).filter(isOtherLink), [ticket]);

  // Each PR's own size, from GitHub. Never `task.pr`: that one carries the
  // worktree diff summed over every repo of the workspace, so showing it on a
  // row would repeat one ticket-wide total next to each PR.
  const prStatsByRef = useMemo(() => new Map(task.prs.map((p) => [p.ref, p])), [task.prs]);

  // The repos still attachable, ranked and grouped the way the new-task card
  // ranks them (the board's most used first) — with enough repos configured, a
  // flat alphabetical list is unusable.
  const repoChoices = useMemo(() => {
    const attached = new Set(repoLinks.map((l) => l.ref));
    const keys = repositories.map((r) => `${r.org}/${r.name}`).filter((key) => !attached.has(key));
    const ranked = ticket ? topReposForBoard(tickets, ticket.boardId, { exclude: [...attached], limit: Infinity }) : [];
    return repoOptions(keys, ranked);
  }, [repositories, repoLinks, tickets, ticket]);

  if (!ticket) {
    return <div className="p-3 text-[12px] text-[var(--theme-text-faint)]">Ticket not loaded.</div>;
  }

  /**
   * Attach every staged repo, one call each — the server derives a worktree per
   * link, so these are not cheap. A failure on one doesn't cancel the others;
   * the staged list keeps exactly those that failed, with the reason.
   */
  async function attachPending() {
    if (!ticket || pendingRepos.length === 0) return;
    setAttaching(true);
    setAttachError(null);
    const failed: string[] = [];
    const errors: string[] = [];
    for (const ref of pendingRepos) {
      const baseBranch = pendingBaseBranches[ref];
      try {
        await addLink(ticket.id, {
          type: 'repository',
          ref,
          label: ref,
          ...(baseBranch ? { baseBranch } : {}),
        });
      } catch (e) {
        failed.push(ref);
        errors.push(`${ref}: ${extractLinkError(e)}`);
      }
    }
    setPendingRepos(failed);
    setAttachError(errors.length > 0 ? errors.join(' · ') : null);
    setAttaching(false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {/* Experimental Factory: where the ticket is on the floor, set aside / put back. Nothing unless it is on it. */}
      <FactoryContextGroup ticketId={ticket.id} />
      {/* Board / Status / Type / Priority / Complexity — Kanban-style pickers, 2 per row */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-[var(--theme-border-subtle)] px-3 py-3">
        <Field label="Board">
          <WorkBoardPicker value={ticket.boardId} onChange={(boardId) => void updateTicket(ticket.id, { boardId })} />
        </Field>
        <Field label="Status">
          <WorkStatusPicker ticket={ticket} />
        </Field>
        <Field label="Type">
          <div className="flex min-h-[28px] items-center px-1 py-1">
            <TypePickerPopover ticket={ticket} display="icon-label" />
          </div>
        </Field>
        <Field label="Priority">
          <div className="flex min-h-[28px] items-center gap-1.5 px-1 py-1">
            <PriorityPickerPopover ticket={ticket} />
          </div>
        </Field>
        <Field label="Complexity">
          <div className="flex min-h-[28px] items-center gap-1.5 px-1 py-1">
            <ComplexityPickerPopover ticket={ticket} size="md" />
            <span className="text-xs text-[var(--theme-text-secondary)]">{complexityDescription(ticket.complexity ?? null)}</span>
          </div>
        </Field>
      </div>

      {/* Flags + due date */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--theme-border-subtle)] px-3 py-2">
        <button
          type="button"
          onClick={() => void updateTicket(ticket.id, { favorite: !ticket.favorite })}
          className={cn(
            'rounded-md px-2 py-1 text-[11px] transition-colors',
            ticket.favorite
              ? cn('bg-[var(--tint-yellow-bg)]', tintText('yellow'))
              : 'text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-hover)]',
          )}
        >
          {ticket.favorite ? '★' : '☆'} Favorite
        </button>
        <button
          type="button"
          onClick={() => void updateTicket(ticket.id, { blocked: !ticket.blocked })}
          className={cn(
            'rounded-md px-2 py-1 text-[11px] transition-colors',
            ticket.blocked
              ? cn('bg-[var(--tint-red-bg)]', tintText('red'))
              : 'text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-hover)]',
          )}
        >
          ⛌ Blocked
        </button>
        <DueDatePickerPopover ticket={ticket} />
      </div>

      {/* Epic (ticket-group membership, scoped to the ticket's board) */}
      <div className="border-b border-[var(--theme-border-subtle)] px-3 py-2.5">
        <EpicPicker ticketId={ticket.id} boardId={ticket.boardId} />
      </div>

      {/* Assignee */}
      <div className="border-b border-[var(--theme-border-subtle)] px-3 py-2.5">
        <AssigneeField assignee={ticket.assignee} onChange={(assignee) => void updateTicket(ticket.id, { assignee })} />
      </div>

      {/* Repos (repository links) */}
      <Section label="REPOS">
        {repoLinks.length === 0 && (
          <div className="mb-1 text-[11px] text-[var(--theme-text-faint)]">No repo attached — that's fine.</div>
        )}
        <div className="flex flex-col gap-1">
          {repoLinks.map((l) => (
            <RepoRow key={l.id} ticketId={ticket.id} link={l} />
          ))}
          {/* The repos being attached, until the server has created their worktrees */}
          {attaching && pendingRepos.filter((ref) => !repoLinks.some((l) => l.ref === ref)).map((ref) => (
            <div key={ref}>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--theme-text-secondary)]">
                <Spinner size={11} className="text-[var(--theme-accent)]" />
                <span className="truncate" title={ref}>{ref}</span>
              </div>
              <BusyLine className="mt-0.5 pl-[17px]" label={REPO_BUSY_LABEL.attach(pendingBaseBranches[ref] || undefined)} />
            </div>
          ))}
        </div>

        {/* The picker is always offered. Hiding it whenever the repository list
            came back empty took away the only way in — and that list is empty
            for the first seconds of every load, and for good if the call fails. */}
        <div className="mt-1.5">
          <MultiSelect
            label="Repos"
            allLabel="+ attach repo…"
            values={pendingRepos}
            options={repoChoices}
            onChange={(next) => {
              setAttachError(null);
              setPendingRepos(next);
              setPendingBaseBranches((prev) =>
                Object.fromEntries(Object.entries(prev).filter(([key]) => next.includes(key))),
              );
            }}
            searchPlaceholder="Filter repos…"
            className="w-full"
          />
          {repoChoices.length === 0 && (
            <div className="mt-1 text-[10.5px] text-[var(--theme-text-faint)]">
              {!reposLoaded
                ? 'Loading repositories…'
                : repositories.length === 0
                  ? 'No repository configured in this Fleex instance.'
                  : 'Every configured repo is already attached.'}
            </div>
          )}
        </div>

        {/* Base branch per staged repo — empty means the repo's default branch */}
        {pendingRepos.length > 0 && !attaching && (
          <div className="mt-1.5 flex flex-col gap-1 rounded-md border border-[var(--theme-border-input)] p-1.5">
            {pendingRepos.map((ref) => (
              <div key={ref} className="flex flex-col gap-1">
                <span className="truncate font-mono text-[11px] text-[var(--theme-text-secondary)]" title={ref}>
                  ⎇ {ref}
                </span>
                <RepoBaseBranchSelect
                  repoKey={ref}
                  value={pendingBaseBranches[ref] ?? ''}
                  disabled={attaching}
                  onChange={(v) => setPendingBaseBranches((prev) => ({ ...prev, [ref]: v }))}
                  className="bg-[var(--theme-bg-surface)] text-[11px]"
                />
              </div>
            ))}
            {attachError && <div className="text-[10.5px] text-[var(--theme-danger)]">{attachError}</div>}
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => void attachPending()}
                disabled={attaching}
                className="flex-1 rounded-md bg-[var(--theme-accent)] px-2 py-1 text-[11px] font-medium text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-40"
              >
                Attach
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingRepos([]);
                  setPendingBaseBranches({});
                  setAttachError(null);
                }}
                disabled={attaching}
                className="rounded-md px-2 py-1 text-[11px] text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-hover)] disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Section>

      {/* Pull requests (github_pr links) */}
      <Section label="PULL REQUESTS">
        <div className="flex flex-col gap-1.5">
          {prLinks.map((l) => {
            const parsed = parsePrLink(l);
            const stats = prStatsByRef.get(l.ref) ?? null;
            return (
              <div key={l.id} className="group flex items-center gap-2">
                {parsed ? (
                  <PrBadge
                    org={parsed.org}
                    name={parsed.name}
                    pr={{ number: parsed.number, state: 'open', title: l.label }}
                    href={l.url ?? undefined}
                  />
                ) : (
                  <span className="font-mono text-[11px]">{l.ref}</span>
                )}
                {stats && ((stats.additions ?? 0) > 0 || (stats.deletions ?? 0) > 0) && (
                  <span className="inline-flex gap-1 font-mono text-[10.5px]">
                    {(stats.additions ?? 0) > 0 && <span className={tintText('green')}>+{stats.additions}</span>}
                    {(stats.deletions ?? 0) > 0 && <span className={tintText('red')}>-{stats.deletions}</span>}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void removeLink(ticket.id, l.id)}
                  className="ml-auto shrink-0 text-[var(--theme-text-faint)] opacity-0 group-hover:opacity-100 hover:text-[var(--theme-danger)]"
                  title="Remove PR"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
        <form
          className="mt-1.5 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const payload = prUrlToLink(prUrl);
            if (!payload) return;
            setAddingPr(true);
            void addLink(ticket.id, payload).finally(() => {
              setAddingPr(false);
              setPrUrl('');
            });
          }}
        >
          <input
            value={prUrl}
            onChange={(e) => setPrUrl(e.target.value)}
            placeholder="Paste a GitHub PR URL…"
            className="min-w-0 flex-1 rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-2 py-1 text-[11px] text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-faint)] focus:border-[var(--theme-accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={addingPr || !prUrlToLink(prUrl)}
            className="rounded-md bg-[var(--theme-accent)] px-2 py-1 text-[11px] font-medium text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-40"
          >
            Add
          </button>
        </form>
      </Section>

      {/* Other links (GitHub issue, Slack message…) — added by pasting a GitHub issue URL */}
      <Section label="LINKS">
        <div className="flex flex-col gap-1">
          {otherLinks.map((l) => (
            <div key={l.id} className="group flex items-center gap-2 text-[11px]">
              <span className="shrink-0 rounded bg-[var(--theme-bg-overlay)] px-1 py-0.5 text-[9.5px] font-medium text-[var(--theme-text-muted)]">
                {l.type.replace('_', ' ')}
              </span>
              {l.url ? (
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 truncate text-[var(--theme-accent)] hover:underline"
                  title={l.url}
                >
                  {l.label}
                </a>
              ) : (
                <span className="min-w-0 flex-1 truncate text-[var(--theme-text-secondary)]">{l.label}</span>
              )}
              {l.type === 'github_issue' && (
                <button
                  type="button"
                  disabled={syncingIssue}
                  onClick={() => {
                    setSyncingIssue(true);
                    void syncGithubIssue(ticket.id).catch(() => {}).finally(() => setSyncingIssue(false));
                  }}
                  className="shrink-0 text-[var(--theme-text-faint)] hover:text-[var(--theme-text-secondary)] disabled:opacity-40"
                  title="Sync from GitHub"
                >
                  {syncingIssue ? <Spinner size={11} /> : '↻'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void removeLink(ticket.id, l.id)}
                className="shrink-0 text-[var(--theme-text-faint)] opacity-0 group-hover:opacity-100 hover:text-[var(--theme-danger)]"
                title="Remove link"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <form
          className="mt-1.5 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const payload = issueUrlToLink(issueUrl);
            if (!payload) return;
            setAddingIssue(true);
            void addLink(ticket.id, payload).finally(() => {
              setAddingIssue(false);
              setIssueUrl('');
            });
          }}
        >
          <input
            value={issueUrl}
            onChange={(e) => setIssueUrl(e.target.value)}
            placeholder="Paste a GitHub issue URL…"
            className="min-w-0 flex-1 rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-2 py-1 text-[11px] text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-faint)] focus:border-[var(--theme-accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={addingIssue || !issueUrlToLink(issueUrl)}
            className="rounded-md bg-[var(--theme-accent)] px-2 py-1 text-[11px] font-medium text-[var(--theme-accent-fg)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-40"
          >
            Add
          </button>
        </form>
      </Section>

      {/* Tags — the reserved Slack-import lifecycle tags stay hidden and are kept on edit */}
      <Section label="TAGS">
        <TagInput
          tags={ticket.tags.filter((t) => !isSlackImportTag(t))}
          onChange={(visible) =>
            void updateTicket(ticket.id, { tags: [...ticket.tags.filter(isSlackImportTag), ...visible] })
          }
          placeholder="Add a tag…"
          size="compact"
        />
      </Section>

      {/* Actions — pinned to the bottom */}
      <div className="mt-auto border-t border-[var(--theme-border)] px-3 py-3">
        <FactoryHandover ticketId={ticket.id} status={ticket.status} />
        <button
          type="button"
          onClick={onDelete}
          className={cn(
            'w-full rounded-md border border-[var(--theme-danger)]/30 px-3 py-1.5 text-xs text-[var(--theme-danger)] transition-colors',
            tintClasses('red').hoverBg,
          )}
        >
          Delete Ticket
        </button>
      </div>
    </div>
  );
}
