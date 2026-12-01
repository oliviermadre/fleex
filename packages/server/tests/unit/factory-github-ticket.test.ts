/**
 * What a GitHub Intake makes of an issue (#864): the filter it applies, the tags a ticket carries (the arms route on
 * them, so they must be the same for the same issue, readable, and never carry a URL), the description (the stations
 * that qualify a bug read it instead of GitHub), and the Project a pasted URL names.
 */
import { describe, it, expect } from 'vitest';
import { matches, parseFilter, type ProjectField } from '../../src/factory/github-filter.js';
import { fileUrls, issueDescription, issueTags, parseProjectUrl, rewriteFiles, tagPart, type FileOutcome } from '../../src/factory/github-ticket.js';
import { subject } from '../../src/factory/github-intake.js';
import type { ProjectIssue } from '../../src/factory/github-project.port.js';

const FIELDS: ProjectField[] = [
  { name: 'Title', dataType: 'TITLE' }, { name: 'Status', dataType: 'SINGLE_SELECT' }, { name: 'Track', dataType: 'SINGLE_SELECT' },
  { name: 'Priority', dataType: 'SINGLE_SELECT' }, { name: 'Type', dataType: 'SINGLE_SELECT' }, { name: 'Origin', dataType: 'SINGLE_SELECT' },
  { name: 'Intercom', dataType: 'TEXT' }, { name: 'Slack', dataType: 'TEXT' }, { name: 'Support', dataType: 'TEXT' },
  { name: 'Sprint', dataType: 'ITERATION' }, { name: 'Estimate', dataType: 'NUMBER' }, { name: 'Due', dataType: 'DATE' },
  { name: 'Labels', dataType: 'LABELS' }, { name: 'Assignees', dataType: 'ASSIGNEES' }, { name: 'Linked pull requests', dataType: 'LINKED_PULL_REQUESTS' },
];

function issue(over: Partial<ProjectIssue> = {}): ProjectIssue {
  return {
    key: 'ODYS-TRAVEL/odys-saas#2187', repository: 'ODYS-TRAVEL/odys-saas', number: 2187, title: 'Devis bloqué', url: 'https://github.com/ODYS-TRAVEL/odys-saas/issues/2187',
    state: 'OPEN', labels: ['bug', 'devis'], assignees: ['mlefevre'], milestone: null, issueType: null,
    fields: [
      { field: 'Status', dataType: 'SINGLE_SELECT', value: 'Todo' },
      { field: 'Track', dataType: 'SINGLE_SELECT', value: 'Support / TMA' },
      { field: 'Priority', dataType: 'SINGLE_SELECT', value: 'P2' },
      { field: 'Type', dataType: 'SINGLE_SELECT', value: 'Bug' },
      { field: 'Origin', dataType: 'SINGLE_SELECT', value: 'Client' },
      { field: 'Intercom', dataType: 'TEXT', value: 'https://app.intercom.com/a/1 https://app.intercom.com/a/2' },
      { field: 'Slack', dataType: 'TEXT', value: 'https://odys.slack.com/archives/C1/p1' },
      { field: 'Support', dataType: 'TEXT', value: 'Ticket 4411' },
    ],
    ...over,
  };
}

describe('the filter (RG-2)', () => {
  const tma = 'track:"Support / TMA" -priority:P4 -label:Evolution';

  it('applies the Support / TMA view filter: the track, not P4, not labelled Evolution', () => {
    const p = parseFilter(tma, FIELDS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(matches(subject(issue()), p.terms, FIELDS)).toBe(true);
    expect(matches(subject(issue({ fields: [{ field: 'Track', dataType: 'SINGLE_SELECT', value: 'Support / TMA' }, { field: 'Priority', dataType: 'SINGLE_SELECT', value: 'P4' }] })), p.terms, FIELDS)).toBe(false);
    expect(matches(subject(issue({ labels: ['evolution'] })), p.terms, FIELDS)).toBe(false);
    expect(matches(subject(issue({ fields: [{ field: 'Track', dataType: 'SINGLE_SELECT', value: 'Evolution' }] })), p.terms, FIELDS)).toBe(false);
  });

  it('reads several values as any of them, is:open / is:closed, no: and has:', () => {
    const p = parseFilter('priority:P1,P2 is:open has:intercom no:sprint', FIELDS);
    if (!p.ok) throw new Error(p.message);
    expect(matches(subject(issue()), p.terms, FIELDS)).toBe(true);
    expect(matches(subject(issue({ state: 'CLOSED' })), p.terms, FIELDS)).toBe(false);
    expect(matches(subject(issue({ fields: [{ field: 'Priority', dataType: 'SINGLE_SELECT', value: 'P3' }] })), p.terms, FIELDS)).toBe(false);
  });

  it('takes every issue with an empty filter (D12)', () => {
    const p = parseFilter('', FIELDS);
    expect(p).toEqual({ ok: true, terms: [] });
  });

  it('refuses what it cannot apply, pointing at exactly that part (CA-04)', () => {
    const f = 'track:"Support / TMA" updated:>@today-7d';
    const p = parseFilter(f, FIELDS);
    expect(p.ok).toBe(false);
    if (p.ok) return;
    expect(f.slice(p.start, p.end)).toBe('updated:>@today-7d');
    expect(p.message).toContain("Fleex can't apply updated:>@today-7d");
    expect(parseFilter('bug', FIELDS).ok).toBe(false);
    expect(parseFilter('estimate:>3', FIELDS).ok).toBe(false);
    expect(parseFilter('linked-pull-requests:1', FIELDS).ok).toBe(false);
  });

  it('names a field the Project does not have', () => {
    const p = parseFilter('trak:x', FIELDS);
    expect(p.ok === false && p.message).toBe('No field "trak" in this project.');
  });
});

describe('tags (RG-6)', () => {
  it('carries every field of the issue as key:value, a tag per label and assignee, and no URL (CA-25)', () => {
    const tags = issueTags(issue(), 'support-tma');
    expect(tags).toEqual(['source:github', 'github:support-tma', 'repo:odys-travel/odys-saas', 'status:todo', 'track:support-tma', 'priority:p2', 'type:bug', 'origin:client',
      'intercom:yes', 'slack:yes', 'support:yes', 'label:bug', 'label:devis', 'assignee:mlefevre']);
    expect(tags.some((t) => t.includes('http'))).toBe(false);
  });

  it('normalises: no accents, dashes for spaces and slashes, 64 characters at most (S8)', () => {
    expect(tagPart('  Évolution / Devis_urgent ')).toBe('evolution-devis-urgent');
    expect(issueTags(issue({ fields: [], labels: ['x'.repeat(100)] }), 's').find((t) => t.startsWith('label:'))!.length).toBe(64);
  });

  it("takes the issue's own type only when the Project's Type field says nothing (S9)", () => {
    expect(issueTags(issue({ issueType: 'Feature' }), 's').filter((t) => t.startsWith('type:'))).toEqual(['type:bug']);
    expect(issueTags(issue({ issueType: 'Feature', fields: [] }), 's').filter((t) => t.startsWith('type:'))).toEqual(['type:feature']);
  });

  it('never lets a field overwrite the tags Fleex routes on (S10), and tags numbers, dates, iterations and milestones', () => {
    const tags = issueTags(issue({
      milestone: 'TMA Décembre',
      fields: [
        { field: 'Source', dataType: 'SINGLE_SELECT', value: 'Mail' }, { field: 'Repo', dataType: 'TEXT', value: 'x' },
        { field: 'Estimate', dataType: 'NUMBER', value: '5.0' }, { field: 'Due', dataType: 'DATE', value: '2026-12-04T00:00:00Z' }, { field: 'Sprint', dataType: 'ITERATION', value: '2026-S48' },
      ],
    }), 's');
    expect(tags.filter((t) => t.startsWith('source:'))).toEqual(['source:github']);
    expect(tags.filter((t) => t.startsWith('repo:'))).toEqual(['repo:odys-travel/odys-saas']);
    expect(tags).toEqual(expect.arrayContaining(['estimate:5', 'due:2026-12-04', 'sprint:2026-s48', 'milestone:tma-decembre']));
  });
});

describe('the description (RG-7)', () => {
  const thread = {
    body: 'Le devis ne part pas.\n\n![capture](https://github.com/user-attachments/assets/aaa)\n\nVoir https://www.notion.so/page',
    author: 'cs-odys',
    comments: [
      { author: 'mlefevre', createdAt: '2026-11-28T10:12:00Z', body: 'Logs : [app.log](https://github.com/user-attachments/files/1/app.log)', minimized: false },
      { author: 'spammer', createdAt: '2026-11-28T11:00:00Z', body: 'buy now', minimized: true },
      { author: 'github-actions', createdAt: '2026-11-28T12:00:00Z', body: 'Triage bot: needs repro', minimized: false },
    ],
  };
  const files = new Map<string, FileOutcome>([
    ['https://github.com/user-attachments/assets/aaa', { id: 'f1', name: 'capture', size: 2048 }],
    ['https://github.com/user-attachments/files/1/app.log', { failed: 'over 100 MB', name: 'app.log' }],
  ]);
  const text = issueDescription({ issue: issue(), thread, importedAt: '2026-12-01T09:00:00Z', repoKnown: true, files });

  it('says where it comes from, then body, fields, metadata, thread, files, in that order (CA-26)', () => {
    const at = (s: string) => text.indexOf(s);
    expect(at('*Imported from GitHub on 1 Dec 2026, 09:00 UTC.')).toBe(0);
    expect(at('Le devis ne part pas.')).toBeGreaterThan(0);
    expect(at('#### GitHub fields')).toBeGreaterThan(at('Le devis ne part pas.'));
    expect(at('#### GitHub Metadata')).toBeGreaterThan(at('#### GitHub fields'));
    expect(at('#### GitHub thread')).toBeGreaterThan(at('#### GitHub Metadata'));
    expect(at('#### Files copied from GitHub')).toBeGreaterThan(at('#### GitHub thread'));
  });

  it('keeps long text values whole in the fields, and the bots in the thread, but not what GitHub hid (S12)', () => {
    expect(text).toContain('| Intercom | https://app.intercom.com/a/1 https://app.intercom.com/a/2 |');
    expect(text).toContain('#### GitHub thread (2 comments, 1 hidden on GitHub not copied)');
    expect(text).toContain('**@mlefevre** · 28 Nov 2026, 10:12 UTC');
    expect(text).toContain('Triage bot: needs repro');
    expect(text).not.toContain('buy now');
  });

  it('points a copied file at its copy, keeps a failed one with why, and leaves other links alone (CA-28 to CA-30)', () => {
    expect(text).toContain('![capture](/api/files/f1)');
    expect(text).toContain('[app.log](https://github.com/user-attachments/files/1/app.log) *(not copied: over 100 MB)*');
    expect(text).toContain('https://www.notion.so/page');
    expect(text).toContain('- [capture](/api/files/f1) · 2 KB');
  });

  it('says first when the repository is not one Fleex knows (T6)', () => {
    const t = issueDescription({ issue: issue(), thread: { ...thread, comments: [] }, importedAt: '2026-12-01T09:00:00Z', repoKnown: false, files: new Map() });
    expect(t).toContain("**ODYS-TRAVEL/odys-saas isn't a repository in Fleex.**");
    expect(t).not.toContain('#### GitHub thread');
  });

  it('only copies what GitHub hosts', () => {
    expect(fileUrls('a https://github.com/user-attachments/assets/x b https://private-user-images.githubusercontent.com/1/2.png?jwt=t c https://raw.githubusercontent.com/o/r/main/x https://loom.com/x'))
      .toEqual(['https://github.com/user-attachments/assets/x', 'https://private-user-images.githubusercontent.com/1/2.png?jwt=t']);
    expect(rewriteFiles('<img src="https://github.com/user-attachments/assets/x" width="10"> ok', new Map([['https://github.com/user-attachments/assets/x', { failed: '404', name: 'x' }]])))
      .toBe('<img src="https://github.com/user-attachments/assets/x" width="10"> *(not copied: 404)* ok');
  });
});

describe('a pasted URL (RG-1)', () => {
  it('reads a view, a project, a user project, and the filter the page showed (CA-01 to CA-03)', () => {
    expect(parseProjectUrl('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11')).toEqual({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, view: 11, filterQuery: null });
    expect(parseProjectUrl('https://github.com/orgs/ODYS-TRAVEL/projects/3/')).toEqual({ ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, view: null, filterQuery: null });
    expect(parseProjectUrl('https://github.com/users/olivier/projects/1?pane=info#x')?.ownerType).toBe('user');
    expect(parseProjectUrl('https://github.com/orgs/ODYS-TRAVEL/projects/3/views/11?filterQuery=priority%3AP1')?.filterQuery).toBe('priority:P1');
  });

  it('refuses an issue, a repository, another host', () => {
    expect(parseProjectUrl('https://github.com/ODYS-TRAVEL/odys-saas/issues/1')).toBeNull();
    expect(parseProjectUrl('https://github.com/ODYS-TRAVEL/odys-saas')).toBeNull();
    expect(parseProjectUrl('https://gitlab.com/orgs/x/projects/1')).toBeNull();
    expect(parseProjectUrl('not a url')).toBeNull();
  });
});
