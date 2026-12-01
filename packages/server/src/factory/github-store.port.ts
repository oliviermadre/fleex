/**
 * Where a GitHub Intake stands, apart from the layout. `known` is what matched its Project and filter at its last
 * successful pull (`Owner/Name#N`): the next pull imports what is not in it. `configKey` is the Project and filter that
 * `known` was read for: once they change, `known` is read again before anything is imported (S3).
 */
export interface GithubStateRow {
  machineId: string; floorId: string;
  known: string[]; configKey: string;
  startedAt: string | null;
  lastPullAt: string | null; lastPullOk: boolean | null; lastError: string | null;
  rateLimitedUntil: string | null;
  /** An import in progress (`importTotal` set): a server that stops meanwhile finds it at start and says so. */
  importTotal: number | null; importDone: number; importFailed: number;
  updatedAt: string;
}
export type GithubLogKind = 'created' | 'skipped' | 'files' | 'norepo' | 'empty' | 'failed' | 'error' | 'import' | 'filter';
/** One line of a GitHub Intake's log (RG-9). `repeat` counts the pulls a "nothing new" line stands for. */
export interface GithubLogRow {
  id: string; machineId: string; at: string; kind: GithubLogKind; text: string | null;
  ticketId: string | null; ticketDisplayId: number | null; issueKey: string | null; issueTitle: string | null; repeat: number;
}
/** What a GitHub Intake created and found already on the floor in one hour (`YYYY-MM-DDTHH`, UTC). */
export interface GithubStatRow { machineId: string; hour: string; created: number; skipped: number }
/** The ticket a GitHub Intake created for an issue; an empty `ticketId` is a creation in progress. */
export interface GithubClaimRow { issueKey: string; machineId: string; ticketId: string; createdAt: string }

/** What the GitHub Intakes keep outside the layout (`054_factory_github_intakes`). */
export interface GithubStorePort {
  listGithubStates(floorId: string): Promise<GithubStateRow[]>;
  saveGithubState(row: GithubStateRow): Promise<void>;
  /** A machine removed from the floor: its state and its log go. */
  deleteGithubMachine(machineId: string): Promise<void>;

  listGithubLog(machineId: string, sinceIso: string): Promise<GithubLogRow[]>;
  saveGithubLog(row: GithubLogRow): Promise<void>;
  deleteGithubLogBefore(beforeIso: string): Promise<void>;

  listGithubStats(sinceHour: string): Promise<GithubStatRow[]>;
  /** Writes an hour's counters as they are now (not an increment). */
  saveGithubStat(row: GithubStatRow): Promise<void>;

  getGithubClaim(issueKey: string): Promise<GithubClaimRow | null>;
  /** Reserve an issue before creating its ticket: false when it is already claimed (the unique key decides). */
  claimGithubIssue(issueKey: string, machineId: string, atIso: string): Promise<boolean>;
  /** Point a claim at another ticket only if it still points at `from`: false when another one got there first. */
  swapGithubClaim(issueKey: string, from: string, to: string, atIso: string): Promise<boolean>;
  releaseGithubClaim(issueKey: string): Promise<void>;
}
