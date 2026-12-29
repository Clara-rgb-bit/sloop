import type { CiFailureSummary } from '../../shared/ciFailureSummary';

export type { CiFailureSummary };

export type GitHubPRState = 'OPEN' | 'MERGED' | 'CLOSED';

export type GitHubPRCiStatus = 'passed' | 'running' | 'failed' | 'unknown';

export interface GitHubPullRequest {
  number: number;
  title: string;
  state: GitHubPRState;
  isDraft: boolean;
  branch: string;
  headSha?: string;
  author: string;
  updatedAt: string;
  mergedAt?: string | null;
  url: string;
  ciStatus?: GitHubPRCiStatus;
  failureSummary?: CiFailureSummary | null;
}

export type GitHubRunConclusion =
  | 'success'
  | 'failure'
  | 'cancelled'
  | 'skipped'
  | 'in_progress'
  | 'queued'
  | 'neutral';

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: GitHubRunConclusion;
  branch: string;
  headSha?: string;
  updatedAt: string;
  url: string;
  failureSummary?: CiFailureSummary | null;
}

export interface GitHubCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface GitHubRepoInfo {
  fullName: string;
  defaultBranch: string;
  stargazersCount: number;
  openIssuesCount: number;
  pushedAt: string;
  htmlUrl: string;
}

export interface GitHubLiveSnapshot {
  repo: GitHubRepoInfo;
  latestCommit: GitHubCommitSummary | null;
  pulls: GitHubPullRequest[];
  workflowRuns: GitHubWorkflowRun[];
  fetchedAt: number;
}

export type GitHubDataSource = 'live' | 'demo';

export type GitHubFallbackReason =
  | 'rate_limited'
  | 'http_error'
  | 'network_error'
  | null;

export interface GitHubFetchResult {
  source: GitHubDataSource;
  data: GitHubLiveSnapshot;
  fromCache: boolean;
  reason: GitHubFallbackReason;
  errorMessage?: string;
}
