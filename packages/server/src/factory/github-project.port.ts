import type { GithubProjectRef } from './types.js';
import type { ProjectField } from './github-filter.js';

/** A value of a Project field on an item, as GitHub gives it (the field's own data type says how to read it). */
export interface ProjectFieldValue { field: string; dataType: string; value: string }

/** An item of a Project that is an issue (drafts and pull requests are left out by the reader). */
export interface ProjectIssue {
  /** `Owner/Name#N`, with `Owner/Name` as GitHub writes it (`nameWithOwner`). */
  key: string;
  repository: string; number: number; title: string; url: string;
  state: 'OPEN' | 'CLOSED';
  labels: string[]; assignees: string[]; milestone: string | null; issueType: string | null;
  fields: ProjectFieldValue[];
}

export interface ProjectInfo extends GithubProjectRef { id: string; title: string; fields: ProjectField[] }

export interface IssueComment { author: string; createdAt: string; body: string; minimized: boolean }
/** What an issue says beyond the Project's item: its body, its author, all its comments. */
export interface IssueThread { body: string; author: string; comments: IssueComment[] }

/** A file GitHub hosts, read with the token of `gh` (never sent to another host). */
export interface DownloadedFile { name: string; mimeType: string; bytes: Buffer }

/**
 * Why GitHub could not be asked: `auth` (gh missing, not logged in, a scope missing: `command` says what to run),
 * `inaccessible` (the Project is not there for this account), `rate` (GitHub limits calls until `resetAt`), or
 * anything else.
 */
export class GithubError extends Error {
  constructor(readonly code: 'auth' | 'inaccessible' | 'rate' | 'other', message: string, readonly extra: { command?: string; login?: string; resetAt?: string } = {}) { super(message); }
}

/** What the GitHub Intakes ask GitHub, through the `gh` of this machine (D10). */
export interface GithubProjectPort {
  project(ref: GithubProjectRef): Promise<ProjectInfo>;
  /** The filter saved on a view of the Project; null when GitHub does not tell it. */
  viewFilter(ref: GithubProjectRef, view: number): Promise<string | null>;
  /**
   * Every issue of the Project that is not archived, with its fields, page by page. A `query` (the filter of a view) is
   * applied by GitHub first, so only what may match travels: a narrowing, never the last word.
   */
  issues(projectId: string, query?: string): Promise<ProjectIssue[]>;
  thread(repository: string, number: number): Promise<IssueThread>;
  /** A file hosted by GitHub; throws with the reason in a few words (`over 100 MB`, `404`…). */
  download(url: string, maxBytes: number): Promise<DownloadedFile>;
  /** The account `gh` is logged in as, when it can be told. */
  login(): Promise<string | null>;
}
