/**
 * A GitHub Intake (#864), as the page reads it: what its dock says, how often it pulls, whether an import may go
 * ahead, what saving another project changes, and what a line of its log says.
 */
import { describe, it, expect } from 'vitest';
import { cut, DEFAULT_EVERY_SEC, everyOf, githubDock, importDecision, logText, matchText, projectChange, projectLabel, PULL_INTERVALS } from './githubIntake';
import { specFor } from './layoutOps';
import type { GithubIntakeView, GithubLogRow, GithubProject } from './types';

const saas: GithubProject = { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 3, title: 'SaaS' };
const booking: GithubProject = { ownerType: 'org', owner: 'ODYS-TRAVEL', number: 5, title: 'Booking' };
const NOW = Date.parse('2026-12-01T14:30:00Z');
const view = (over: Partial<GithubIntakeView> = {}): GithubIntakeView => ({
  started: true, lastPullAt: new Date(NOW - 2 * 60_000).toISOString(), lastPullOk: true, lastError: null, rateLimitedUntil: null,
  nextPullAt: null, pulling: false, created24h: 4, skipped24h: 1, import: null, ...over,
});

describe('the dock', () => {
  it('is not set up without a project, or before Save and start', () => {
    expect(githubDock({}, null, NOW)).toMatchObject({ unset: true, badges: ['Not set up'], line: 'Not pulled yet' });
    expect(githubDock({ project: saas }, view({ started: false, lastPullAt: null }), NOW).badges).toEqual(['Not set up']);
    /* a server that says nothing yet: a station with a project is not sent back to its setup */
    expect(githubDock({ project: saas }, null, NOW).unset).toBe(false);
  });

  it('says when it last pulled, and what keeps it from pulling', () => {
    expect(githubDock({ project: saas }, view(), NOW)).toMatchObject({ line: 'Last pull 2 min ago', badges: [], created: 4, skipped: 1 });
    expect(githubDock({ project: saas }, view({ pulling: true }), NOW).line).toBe('Pulling…');
    expect(githubDock({ project: saas, off: true }, view(), NOW).badges).toEqual(['Paused']);
    expect(githubDock({ project: saas }, view({ lastPullOk: false, lastError: 'timeout' }), NOW).badges).toEqual(['Pull failed']);
    /* limited says more than failed; once the time is past, it is not limited any more */
    expect(githubDock({ project: saas }, view({ lastPullOk: false, rateLimitedUntil: new Date(NOW + 60_000).toISOString() }), NOW).badges).toEqual(['Rate limited']);
    expect(githubDock({ project: saas }, view({ rateLimitedUntil: new Date(NOW - 60_000).toISOString() }), NOW).limited).toBe(false);
    expect(githubDock({ project: saas }, view({ import: { total: 124, done: 34, failed: 0, waiting: false } }), NOW)).toMatchObject({ badges: ['Importing'], importing: { done: 34, total: 124 } });
  });

  it('is placed as a 3 by 3 dock named GitHub Intake', () => {
    expect(specFor('github', 5, 5, 0)).toMatchObject({ kind: 'github', x: 4, y: 4, w: 3, h: 3, name: 'GitHub Intake' });
  });
});

describe('how often it pulls', () => {
  it('every 1, 5, 15, 30 or 60 minutes, 5 by default', () => {
    expect(PULL_INTERVALS.map((o) => o.sec)).toEqual([60, 300, 900, 1800, 3600]);
    expect(DEFAULT_EVERY_SEC).toBe(300);
    expect([undefined, 900, 42].map(everyOf)).toEqual([300, 900, 300]);
  });
});

describe('an import of what matches now', () => {
  const p = (withoutTicket: number, withTicket = 0) => ({ matching: withoutTicket + withTicket, withoutTicket, withTicket, confirmAt: 25, limit: 500 });
  it('has nothing to do at 0, goes ahead under 25, asks from 25 to 500, is refused above', () => {
    expect(importDecision(p(0, 7))).toEqual({ kind: 'none' });
    expect(importDecision(p(24))).toEqual({ kind: 'direct', n: 24 });
    expect(importDecision(p(25, 3))).toEqual({ kind: 'confirm', n: 25, withTicket: 3 });
    expect(importDecision(p(500))).toEqual({ kind: 'confirm', n: 500, withTicket: 0 });
    expect(importDecision(p(501))).toEqual({ kind: 'refused', n: 501 });
  });
});

describe('the filter', () => {
  it('says what it matches now, or that there is none', () => {
    expect(matchText('', 412)).toBe('No filter: all project issues (412 issues)');
    expect(matchText('label:bug', 37)).toBe('37 issues match the filter right now');
    expect(matchText('label:bug', 1)).toBe('1 issue matches the filter right now');
  });
  it('is cut round the part Fleex cannot apply', () => {
    expect(cut('label:bug updated:>@today-7d is:open', 10, 28)).toEqual(['label:bug ', 'updated:>@today-7d', ' is:open']);
  });
});

describe('another project', () => {
  it('says what is pulled now and after saving; the same project, or a first one, changes nothing to say', () => {
    expect(projectLabel(saas)).toBe('ODYS-TRAVEL / SaaS (#3)');
    expect(projectChange({ project: saas, filter: 'a' }, { project: booking, filter: 'b' })).toEqual({ now: { project: saas, filter: 'a' }, after: { project: booking, filter: 'b' } });
    expect(projectChange({ project: saas, filter: 'a' }, { project: { ...saas, owner: 'odys-travel' }, filter: 'b' })).toBeNull();
    expect(projectChange({}, { project: booking, filter: '' })).toBeNull();
  });
});

describe('a line of the log', () => {
  const row = (over: Partial<GithubLogRow>): GithubLogRow => ({ id: 'r', at: new Date(NOW).toISOString(), kind: 'created', text: null, ticketId: 't', ticketDisplayId: 872, issueKey: 'ODYS-TRAVEL/odys-saas#2187', issueTitle: 'Devis TTC', repeat: 1, ...over });
  it('says each kind with its label', () => {
    expect(logText(row({}))).toBe('Created #872 from ODYS-TRAVEL/odys-saas#2187 · Devis TTC');
    expect(logText(row({ kind: 'skipped', ticketDisplayId: 851 }))).toBe('Already on the floor: #851 · ODYS-TRAVEL/odys-saas#2187 · Devis TTC');
    expect(logText(row({ kind: 'files', text: 'screen-recording.mov (312 MB, over 100 MB)' }))).toBe('Created with 1 file not copied: #872 from ODYS-TRAVEL/odys-saas#2187 · screen-recording.mov (312 MB, over 100 MB)');
    expect(logText(row({ kind: 'files', text: 'a.mov (too big); b.zip (404)' }))).toMatch(/^Created with 2 files not copied:/);
    expect(logText(row({ kind: 'norepo' }))).toBe('Created without repository: #872 from ODYS-TRAVEL/odys-saas#2187 · Devis TTC');
    expect(logText(row({ kind: 'failed', ticketId: null, ticketDisplayId: null, text: 'board gone' }))).toBe('Couldn\'t create: ODYS-TRAVEL/odys-saas#2187 · Devis TTC · board gone');
    const bare = { ticketId: null, ticketDisplayId: null, issueKey: null, issueTitle: null };
    expect(logText(row({ ...bare, kind: 'empty', repeat: 3 }))).toBe('Pull · nothing new ×3');
    expect(logText(row({ ...bare, kind: 'empty' }))).toBe('Pull · nothing new');
    expect(logText(row({ ...bare, kind: 'error', text: 'api.github.com timeout' }))).toBe('Pull failed · api.github.com timeout');
    expect(logText(row({ ...bare, kind: 'import', text: 'Import started · 124 issues' }))).toBe('Import started · 124 issues');
    expect(logText(row({ ...bare, kind: 'filter', text: 'Filter changed · 58 issues match now, kept in GitHub' }))).toBe('Filter changed · 58 issues match now, kept in GitHub');
  });
});
