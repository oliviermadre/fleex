/**
 * A repository on a ticket and its worktree: what linking and unlinking one does beyond the link itself. Shared by
 * the ticket routes (a repository linked from the page, the CLI or the MCP) and the Factory's Set gantry (a line of
 * the floor that links its app's repositories), so the two can never drift apart.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TicketLink } from '@fleex/shared';
import type { TicketEntity } from '../domain/entities/ticket.entity.js';
import { TicketActivityEntity } from '../domain/entities/ticket-activity.entity.js';
import { buildTicketBranchName, buildTicketWorkspaceId, resolveWorktreeTarget } from '../domain/services/branch-utils.js';
import type { Container } from './container.js';

export type RepoLinkDeps = Pick<Container, 'ticketStore' | 'resolver' | 'git' | 'createWorktree' | 'repositoryCache' | 'githubGraphql' | 'eventBus' | 'logger'>;

/**
 * Derive the worktree of a repository just linked: the ticket's workspace is created if it is not there yet, and the
 * worktree in it, its link added to the ticket (the caller saves it). A failure is logged, never thrown: the link
 * stands, and the next agent run derives what is missing.
 */
export async function ensureRepoWorktree(c: RepoLinkDeps, ticket: TicketEntity, ref: string): Promise<void> {
  // When adding a repository link, create worktree if ticket already has a workspace
  if (ref.includes('/')) {
    const slashIdx = ref.indexOf('/');
    const org = ref.substring(0, slashIdx);
    const name = ref.substring(slashIdx + 1);
    const workspaceId = buildTicketWorkspaceId(ticket.title, ticket.id);
    const workspaceRoot = c.resolver.workspacePath(workspaceId);
    const manifestPath = join(workspaceRoot, '.fleex.json');

    // Create the workspace rather than wait for one. This used to run only
    // when the manifest already existed, so attaching a repo to a ticket
    // that had none stored the link and derived nothing — silently, with
    // no log line. It then depended on whether something else (a reconcile,
    // a session) happened to write the manifest first, which is what made
    // a repo go missing on one ticket and not the next.
    try {
      mkdirSync(workspaceRoot, { recursive: true });
      if (!existsSync(manifestPath)) {
        writeFileSync(manifestPath, JSON.stringify({ ticketId: ticket.id }, null, 2));
      }
    } catch (err) {
      c.logger.warn('Failed to create workspace for added repo', {
        ticketId: ticket.id, repo: ref, error: err instanceof Error ? err.message : String(err),
      });
    }

    if (existsSync(manifestPath)) {
      const wtPath = c.resolver.workspaceRepoPath(workspaceId, name);
      if (!existsSync(wtPath)) {
        // Decide the worktree target via the shared precedence
        // (checkoutRef > baseBranch > PR head > default). The PR's head
        // branch is fetched only when it would actually be used — a PR link
        // with no explicit checkoutRef/baseBranch (legacy dashboard import).
        const ticketBranch = buildTicketBranchName(ticket.title, ticket.id);
        const repoLink = ticket.links.find((l) => l.type === 'repository' && l.ref === `${org}/${name}`);
        const prLink = ticket.links.find(
          (l) => l.type === 'github_pr' && l.ref.toLowerCase().startsWith(`${org}/${name}#`.toLowerCase()),
        );
        let prHeadRefName: string | undefined;
        if (prLink && !repoLink?.checkoutRef && !repoLink?.baseBranch) {
          const prNumber = parseInt(prLink.ref.split('#')[1] ?? '', 10) || undefined;
          if (prNumber) {
            // Try cache first, then fetch. Use the mixed-state `pulls-all:`
            // cache (open+merged+closed) since a linked PR may already be
            // merged/closed — the dashboard's `pulls:` cache is open-only.
            const cached = c.repositoryCache.get<import('@fleex/shared').PullRequest[]>(`pulls-all:${org}/${name}`);
            const pr = cached?.data?.find((p) => p.number === prNumber);
            if (pr) {
              prHeadRefName = pr.headRefName;
            } else {
              try {
                const result = await c.githubGraphql.fetchRepoBatch([{ org, name }]);
                const repoData = result.get(`${org}/${name}`);
                const fetchedPR = repoData?.pulls?.find((p: { number: number; headRefName: string }) => p.number === prNumber);
                if (fetchedPR) prHeadRefName = fetchedPR.headRefName;
              } catch { /* ignore — fall through to ticket branch */ }
            }
          }
        }

        const target = resolveWorktreeTarget(ticket.links, org, name, ticketBranch, prHeadRefName);

        try {
          await c.createWorktree.execute(org, name, wtPath, {
            branch: target.branch,
            createNewBranch: target.createNewBranch,
            ...(target.baseBranch ? { baseBranch: target.baseBranch } : {}),
            ...(target.prNumber ? { prNumber: target.prNumber } : {}),
          });
          ticket.addLink('worktree', wtPath, target.branch, null, randomUUID());
          c.logger.info('Worktree created for added repo', { ticketId: ticket.id, repo: ref, branch: target.branch, wtPath });
        } catch (err) {
          c.logger.warn('Failed to create worktree for added repo', {
            ticketId: ticket.id, repo: ref, error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }
}

/** Remove the worktree of a repository being unlinked, and its worktree link (the caller removes the link and saves). */
export async function removeRepoWorktree(c: RepoLinkDeps, ticket: TicketEntity, link: TicketLink | undefined): Promise<void> {
  // When removing a repository link, clean up the worktree from the workspace
  if (link?.type === 'repository') {
    const workspaceId = buildTicketWorkspaceId(ticket.title, ticket.id);
    const workspaceBase = c.resolver.workspacePath(workspaceId);
    try {
      const slashIdx = link.ref.indexOf('/');
      if (slashIdx > 0) {
        const org = link.ref.substring(0, slashIdx);
        const name = link.ref.substring(slashIdx + 1);
        const wtPath = c.resolver.workspaceRepoPath(workspaceId, name);
        if (existsSync(wtPath)) {
          const barePath = c.resolver.barePath(org, name);
          // Resolve the branch before removal so the audit event is informative.
          let branch: string | undefined;
          try {
            const worktrees = await c.git.listWorktrees(barePath);
            branch = worktrees.find((wt) => wt.path === wtPath)?.branch;
          } catch {
            // Best-effort — don't block deletion on a failed branch lookup.
          }
          await c.git.removeWorktree(barePath, wtPath);
          c.logger.info('Worktree removed from workspace on repo unlink', { wtPath, ticketId: ticket.id });
          c.eventBus.emit({
            type: 'worktree.deleted',
            repoPath: barePath,
            worktreePath: wtPath,
            ...(branch ? { branch } : {}),
            occurredAt: new Date(),
          });
        }
        // Also remove any worktree link that pointed to this repo's workspace path
        const wtLink = ticket.links.find((l) => l.type === 'worktree' && (l.ref === wtPath || l.ref.startsWith(`${org}/${name}:`)));
        if (wtLink) ticket.removeLink(wtLink.id);
      }
      // Clean up empty workspace folder
      if (existsSync(workspaceBase)) {
        const entries = readdirSync(workspaceBase).filter((e) => e !== '.DS_Store');
        if (entries.length === 0) {
          rmSync(workspaceBase, { recursive: true, force: true });
        }
      }
    } catch (err) {
      c.logger.warn('Failed to clean up workspace worktree on repo unlink', {
        ticketId: ticket.id, ref: link.ref, error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

/** Link a repository to a ticket, with its worktree. False when it was linked already (nothing is written then). */
export async function linkRepository(c: RepoLinkDeps, ticketId: string, ref: string): Promise<boolean> {
  const ticket = await c.ticketStore.getTicketById(ticketId);
  if (!ticket) return false;
  if (ticket.findLink('repository', ref)) return false;
  const link = ticket.addLink('repository', ref, ref, null, randomUUID());
  await ensureRepoWorktree(c, ticket, ref);
  await c.ticketStore.saveTicket(ticket);
  await c.ticketStore.saveActivity(TicketActivityEntity.create({ id: randomUUID(), ticketId: ticket.id, action: 'linked', changes: { link: { from: null, to: link } }, source: 'api' }));
  c.eventBus.emit({ type: 'ticket.linkAdded', ticketId: ticket.id, linkType: link.type, ref: link.ref, label: link.label, occurredAt: new Date() });
  return true;
}

/** Unlink a repository from a ticket, and remove its worktree. False when it was not linked. */
export async function unlinkRepository(c: RepoLinkDeps, ticketId: string, ref: string): Promise<boolean> {
  const ticket = await c.ticketStore.getTicketById(ticketId);
  const link = ticket?.findLink('repository', ref);
  if (!ticket || !link) return false;
  await removeRepoWorktree(c, ticket, link);
  if (!ticket.removeLink(link.id)) return false;
  await c.ticketStore.saveTicket(ticket);
  await c.ticketStore.saveActivity(TicketActivityEntity.create({ id: randomUUID(), ticketId: ticket.id, action: 'unlinked', changes: { link: { from: link, to: null } }, source: 'api' }));
  c.eventBus.emit({ type: 'ticket.linkRemoved', ticketId: ticket.id, linkType: link.type, ref: link.ref, label: link.label, occurredAt: new Date() });
  return true;
}
