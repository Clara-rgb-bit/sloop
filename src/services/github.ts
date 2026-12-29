import {
  isValidCiFailureSummary,
  normalizeCiFailureSummary,
} from '../../shared/ciFailureSummary';
import {
  isTrustedPullRequest,
  isTrustedWorkflowRun,
  normalizeWorkflowRunConclusion,
} from '../../shared/workflowEngine';
import type {
  GitHubCommitSummary,
  GitHubFallbackReason,
  GitHubFetchResult,
  GitHubLiveSnapshot,
  GitHubPRCiStatus,
  GitHubPRState,
  GitHubPullRequest,
  GitHubRepoInfo,
  GitHubRunConclusion,
  GitHubWorkflowRun,
} from '../types/github';
import { isSafeHttpUrl } from '../utils/storage';

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
export const GITHUB_PROXY_URL = '/api/github';
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&per_page=10`;
export const GITHUB_ACTIONS_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=1`;

export const GITHUB_CACHE_KEY = 'sloop_github_live_cache_v1';
export const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export const DEMO_GITHUB_SNAPSHOT: GitHubLiveSnapshot = {
  repo: {
    fullName: GITHUB_REPO,
    defaultBranch: 'main',
    stargazersCount: 12,
    openIssuesCount: 2,
    pushedAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    htmlUrl: `https://github.com/${GITHUB_REPO}`,
  },
  latestCommit: {
    sha: '7a9e4c1b8f2d6e5a3c0b9d8e7f6a5b4c3d2e1f0a',
    shortSha: '7a9e4c1',
    message: 'feat(ui): polish AI Office workspace & WCAG AA checks',
    author: 'Clara-rgb-bit',
    date: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    url: `https://github.com/${GITHUB_REPO}/commits/main`,
  },
  pulls: [
    {
      number: 1284,
      title: 'perf(engine): replace legacyQueue with priority SchedulerPool',
      state: 'OPEN',
      isDraft: false,
      branch: 'stitch/async-scheduler-pool-408',
      author: 'ai-office',
      updatedAt: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
      url: `https://github.com/${GITHUB_REPO}/pull/1284`,
    },
    {
      number: 1286,
      title: 'test(ui): verify virtual office, role filters & PR merge',
      state: 'OPEN',
      isDraft: false,
      branch: 'stitch/vitest-office-suite-409',
      author: 'ai-office',
      updatedAt: new Date(Date.now() - 14 * 60 * 1000).toISOString(),
      url: `https://github.com/${GITHUB_REPO}/pull/1286`,
    },
    {
      number: 1280,
      title: 'fix(security): upgrade storage key to v3 and enforce role ID guard',
      state: 'MERGED',
      isDraft: false,
      branch: 'stitch/security-storage-v3-guard-414',
      author: 'ai-office',
      updatedAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
      url: `https://github.com/${GITHUB_REPO}/pull/1280`,
    },
  ],
  workflowRuns: [
    {
      id: 9001,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      branch: 'main',
      updatedAt: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
      url: `https://github.com/${GITHUB_REPO}/actions`,
    },
    {
      id: 9002,
      name: 'Auto Merge',
      status: 'completed',
      conclusion: 'success',
      branch: 'main',
      updatedAt: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
      url: `https://github.com/${GITHUB_REPO}/actions`,
    },
  ],
  fetchedAt: Date.now(),
};

interface CachedGitHubEntry {
  snapshot: GitHubLiveSnapshot;
  expiresAt: number;
}

let memoryCache: CachedGitHubEntry | null = null;

const VALID_PR_STATES = new Set<string>(['OPEN', 'MERGED', 'CLOSED']);
const VALID_PR_CI_STATUSES = new Set<string>(['passed', 'running', 'failed', 'unknown']);
const VALID_RUN_CONCLUSIONS = new Set<string>([
  'success',
  'failure',
  'cancelled',
  'skipped',
  'in_progress',
  'queued',
  'neutral',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isValidRepoInfo(value: unknown): value is GitHubRepoInfo {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.fullName === 'string' &&
    typeof value.defaultBranch === 'string' &&
    typeof value.stargazersCount === 'number' &&
    Number.isFinite(value.stargazersCount) &&
    typeof value.openIssuesCount === 'number' &&
    Number.isFinite(value.openIssuesCount) &&
    typeof value.pushedAt === 'string' &&
    typeof value.htmlUrl === 'string'
  );
}

function isValidCommitSummary(value: unknown): value is GitHubCommitSummary {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.sha === 'string' &&
    typeof value.shortSha === 'string' &&
    typeof value.message === 'string' &&
    typeof value.author === 'string' &&
    typeof value.date === 'string' &&
    typeof value.url === 'string'
  );
}

function isValidPullRequest(value: unknown): value is GitHubPullRequest {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.number === 'number' &&
    Number.isFinite(value.number) &&
    typeof value.title === 'string' &&
    typeof value.state === 'string' &&
    VALID_PR_STATES.has(value.state) &&
    typeof value.isDraft === 'boolean' &&
    typeof value.branch === 'string' &&
    (value.headSha === undefined || typeof value.headSha === 'string') &&
    typeof value.author === 'string' &&
    typeof value.updatedAt === 'string' &&
    (value.mergedAt === undefined ||
      value.mergedAt === null ||
      typeof value.mergedAt === 'string') &&
    typeof value.url === 'string' &&
    (value.ciStatus === undefined ||
      (typeof value.ciStatus === 'string' &&
        VALID_PR_CI_STATUSES.has(value.ciStatus))) &&
    (value.failureSummary === undefined ||
      value.failureSummary === null ||
      isValidCiFailureSummary(value.failureSummary))
  );
}

function isValidWorkflowRun(value: unknown): value is GitHubWorkflowRun {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.id === 'number' &&
    Number.isFinite(value.id) &&
    typeof value.name === 'string' &&
    typeof value.status === 'string' &&
    typeof value.conclusion === 'string' &&
    VALID_RUN_CONCLUSIONS.has(value.conclusion) &&
    typeof value.branch === 'string' &&
    typeof value.updatedAt === 'string' &&
    typeof value.url === 'string' &&
    (value.failureSummary === undefined ||
      value.failureSummary === null ||
      isValidCiFailureSummary(value.failureSummary))
  );
}

export function isValidSnapshot(
  candidate: unknown,
): candidate is GitHubLiveSnapshot {
  if (!isPlainObject(candidate)) return false;
  if (!isValidRepoInfo(candidate.repo)) return false;
  if (
    candidate.latestCommit !== null &&
    candidate.latestCommit !== undefined &&
    !isValidCommitSummary(candidate.latestCommit)
  ) {
    return false;
  }
  if (
    !Array.isArray(candidate.pulls) ||
    !candidate.pulls.every(isValidPullRequest)
  ) {
    return false;
  }
  if (
    !Array.isArray(candidate.workflowRuns) ||
    !candidate.workflowRuns.every(isValidWorkflowRun)
  ) {
    return false;
  }
  return (
    typeof candidate.fetchedAt === 'number' &&
    Number.isFinite(candidate.fetchedAt)
  );
}

export function readGitHubCache(now = Date.now()): GitHubLiveSnapshot | null {
  if (memoryCache && memoryCache.expiresAt > now) {
    return memoryCache.snapshot;
  }
  memoryCache = null;

  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(GITHUB_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      !isPlainObject(parsed) ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt) ||
      !isValidSnapshot(parsed.snapshot)
    ) {
      window.localStorage.removeItem(GITHUB_CACHE_KEY);
      console.warn(
        `[github] Evicted malformed ${GITHUB_CACHE_KEY} cache entry.`,
      );
      return null;
    }
    if (parsed.expiresAt > now) {
      memoryCache = {
        snapshot: parsed.snapshot,
        expiresAt: parsed.expiresAt,
      };
      return parsed.snapshot;
    }
    window.localStorage.removeItem(GITHUB_CACHE_KEY);
  } catch {
    try {
      window.localStorage.removeItem(GITHUB_CACHE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    console.warn(
      `[github] Evicted unreadable ${GITHUB_CACHE_KEY} cache entry.`,
    );
  }
  return null;
}

export function writeGitHubCache(
  snapshot: GitHubLiveSnapshot,
  ttlMs = GITHUB_CACHE_TTL_MS,
  now = Date.now(),
): void {
  const entry: CachedGitHubEntry = {
    snapshot,
    expiresAt: now + ttlMs,
  };
  memoryCache = entry;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GITHUB_CACHE_KEY, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota/private mode errors
  }
}

export function clearGitHubCache(): void {
  memoryCache = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(GITHUB_CACHE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface RawGitHubPull {
  number?: unknown;
  title?: unknown;
  state?: unknown;
  merged_at?: unknown;
  draft?: unknown;
  html_url?: unknown;
  updated_at?: unknown;
  head?: {
    ref?: unknown;
    sha?: unknown;
    repo?: { full_name?: unknown } | null;
  };
  user?: { login?: unknown };
  author_association?: unknown;
  ci_status?: unknown;
  failure_summary?: unknown;
}

interface RawGitHubWorkflowRun {
  id?: unknown;
  name?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_branch?: unknown;
  head_sha?: unknown;
  head_repository?: { full_name?: unknown } | null;
  event?: unknown;
  actor?: { login?: unknown } | null;
  updated_at?: unknown;
  html_url?: unknown;
  failure_summary?: unknown;
}

interface RawGitHubRepo {
  full_name?: unknown;
  default_branch?: unknown;
  stargazers_count?: unknown;
  open_issues_count?: unknown;
  pushed_at?: unknown;
  html_url?: unknown;
}

interface RawGitHubCommit {
  sha?: unknown;
  html_url?: unknown;
  commit?: {
    message?: unknown;
    author?: {
      name?: unknown;
      date?: unknown;
    };
  };
  author?: {
    login?: unknown;
  };
}

function safeUrl(candidate: unknown, fallback: string): string {
  return typeof candidate === 'string' && isSafeHttpUrl(candidate)
    ? candidate
    : fallback;
}

function normalizePullRequest(raw: RawGitHubPull): GitHubPullRequest | null {
  if (typeof raw.number !== 'number' || typeof raw.title !== 'string') {
    return null;
  }

  let state: GitHubPRState = 'OPEN';
  if (raw.merged_at) {
    state = 'MERGED';
  } else if (raw.state === 'closed') {
    state = 'CLOSED';
  }

  const headSha =
    typeof raw.head?.sha === 'string' && raw.head.sha.trim()
      ? raw.head.sha.trim()
      : undefined;
  const ciStatus =
    typeof raw.ci_status === 'string' && VALID_PR_CI_STATUSES.has(raw.ci_status)
      ? (raw.ci_status as GitHubPRCiStatus)
      : undefined;
  const failureSummary =
    raw.failure_summary === null
      ? null
      : normalizeCiFailureSummary(raw.failure_summary);

  return {
    number: raw.number,
    title: raw.title,
    state,
    isDraft: Boolean(raw.draft),
    branch:
      typeof raw.head?.ref === 'string' && raw.head.ref.trim()
        ? raw.head.ref
        : 'main',
    ...(headSha ? { headSha } : {}),
    author:
      typeof raw.user?.login === 'string' && raw.user.login.trim()
        ? raw.user.login
        : 'contributor',
    updatedAt:
      typeof raw.updated_at === 'string'
        ? raw.updated_at
        : new Date().toISOString(),
    mergedAt: typeof raw.merged_at === 'string' ? raw.merged_at : null,
    url: safeUrl(
      raw.html_url,
      `https://github.com/${GITHUB_REPO}/pull/${raw.number}`,
    ),
    ...(ciStatus ? { ciStatus } : {}),
    ...(failureSummary !== null
      ? { failureSummary }
      : raw.failure_summary === null
        ? { failureSummary: null }
        : {}),
  };
}

function normalizeConclusion(
  status: string,
  conclusion: unknown,
): GitHubRunConclusion {
  return normalizeWorkflowRunConclusion(status, conclusion);
}

function normalizeWorkflowRun(
  raw: RawGitHubWorkflowRun,
): GitHubWorkflowRun | null {
  if (typeof raw.id !== 'number' || typeof raw.name !== 'string') {
    return null;
  }
  const status = typeof raw.status === 'string' ? raw.status : 'completed';
  const failureSummary =
    raw.failure_summary === null
      ? null
      : normalizeCiFailureSummary(raw.failure_summary);
  return {
    id: raw.id,
    name: raw.name,
    status,
    conclusion: normalizeConclusion(status, raw.conclusion),
    branch:
      typeof raw.head_branch === 'string' && raw.head_branch.trim()
        ? raw.head_branch
        : 'main',
    ...(typeof raw.head_sha === 'string' && raw.head_sha.trim()
      ? { headSha: raw.head_sha.trim() }
      : {}),
    updatedAt:
      typeof raw.updated_at === 'string'
        ? raw.updated_at
        : new Date().toISOString(),
    url: safeUrl(raw.html_url, `https://github.com/${GITHUB_REPO}/actions`),
    ...(failureSummary !== null
      ? { failureSummary }
      : raw.failure_summary === null
        ? { failureSummary: null }
        : {}),
  };
}

function normalizeRepoInfo(raw: RawGitHubRepo): GitHubRepoInfo {
  return {
    fullName:
      typeof raw.full_name === 'string' ? raw.full_name : GITHUB_REPO,
    defaultBranch:
      typeof raw.default_branch === 'string' ? raw.default_branch : 'main',
    stargazersCount:
      typeof raw.stargazers_count === 'number' ? raw.stargazers_count : 0,
    openIssuesCount:
      typeof raw.open_issues_count === 'number' ? raw.open_issues_count : 0,
    pushedAt:
      typeof raw.pushed_at === 'string'
        ? raw.pushed_at
        : new Date().toISOString(),
    htmlUrl: safeUrl(raw.html_url, `https://github.com/${GITHUB_REPO}`),
  };
}

function normalizeCommit(raw: RawGitHubCommit): GitHubCommitSummary | null {
  if (typeof raw.sha !== 'string' || !raw.sha.trim()) return null;
  const fullMessage =
    typeof raw.commit?.message === 'string' ? raw.commit.message : '';
  const firstLine = fullMessage.split('\n')[0]?.trim() || 'Update repository';
  const author =
    (typeof raw.author?.login === 'string' && raw.author.login) ||
    (typeof raw.commit?.author?.name === 'string' && raw.commit.author.name) ||
    'contributor';

  return {
    sha: raw.sha,
    shortSha: raw.sha.slice(0, 7),
    message: firstLine,
    author,
    date:
      typeof raw.commit?.author?.date === 'string'
        ? raw.commit.author.date
        : new Date().toISOString(),
    url: safeUrl(
      raw.html_url,
      `https://github.com/${GITHUB_REPO}/commit/${raw.sha}`,
    ),
  };
}

class GitHubApiError extends Error {
  readonly reason: Exclude<GitHubFallbackReason, null>;

  constructor(reason: Exclude<GitHubFallbackReason, null>, message: string) {
    super(message);
    this.name = 'GitHubApiError';
    this.reason = reason;
  }
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    signal,
  });

  if (response.status === 403 || response.status === 429) {
    throw new GitHubApiError(
      'rate_limited',
      `GitHub API 触发限流 (HTTP ${response.status})`,
    );
  }

  if (!response.ok) {
    throw new GitHubApiError(
      'http_error',
      `GitHub API 返回异常状态 (HTTP ${response.status})`,
    );
  }

  return (await response.json()) as T;
}

export interface FetchGitHubOptions {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

interface RawGitHubProxyPayload {
  repo?: RawGitHubRepo;
  pulls?: RawGitHubPull[];
  actions?: { workflow_runs?: RawGitHubWorkflowRun[] };
  commits?: RawGitHubCommit[];
  fetchedAt?: unknown;
  partial?: unknown;
}

type EdgeProxyFetchResult =
  | { kind: 'ok'; snapshot: GitHubLiveSnapshot; partial: boolean }
  | {
      kind: 'error';
      reason: Exclude<GitHubFallbackReason, null>;
      message: string;
    }
  | { kind: 'fallback' };

const LOCAL_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
]);

export function shouldUseGitHubProxy(hostname?: string): boolean {
  const resolvedHost =
    hostname ??
    (typeof globalThis.location?.hostname === 'string'
      ? globalThis.location.hostname
      : typeof window !== 'undefined'
        ? window.location?.hostname
        : '');

  const normalized = resolvedHost.trim().toLowerCase();
  if (!normalized) return false;
  if (LOCAL_HOSTNAMES.has(normalized)) {
    return false;
  }
  return true;
}

function buildLiveSnapshotFromRaw(params: {
  pullsRaw: RawGitHubPull[] | undefined;
  actionsRaw: { workflow_runs?: RawGitHubWorkflowRun[] } | undefined;
  repoRaw: RawGitHubRepo | undefined;
  commitsRaw: RawGitHubCommit[] | undefined;
  fetchedAt?: number;
}): GitHubLiveSnapshot {
  const { pullsRaw, actionsRaw, repoRaw, commitsRaw, fetchedAt } = params;

  const trustedPullsRaw = Array.isArray(pullsRaw)
    ? pullsRaw.filter((pr) => isTrustedPullRequest(pr))
    : [];

  const pulls = trustedPullsRaw
    .map(normalizePullRequest)
    .filter((item): item is GitHubPullRequest => item !== null);

  const workflowRuns = Array.isArray(actionsRaw?.workflow_runs)
    ? actionsRaw.workflow_runs
        .filter((run) => isTrustedWorkflowRun(run, trustedPullsRaw))
        .map(normalizeWorkflowRun)
        .filter((item): item is GitHubWorkflowRun => item !== null)
    : [];

  const repo = normalizeRepoInfo(repoRaw ?? {});
  const latestCommit =
    Array.isArray(commitsRaw) && commitsRaw.length > 0
      ? normalizeCommit(commitsRaw[0])
      : null;

  return {
    repo,
    latestCommit,
    pulls,
    workflowRuns,
    fetchedAt: typeof fetchedAt === 'number' ? fetchedAt : Date.now(),
  };
}

function isValidProxyPayload(
  candidate: unknown,
): candidate is RawGitHubProxyPayload {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  return (
    Boolean(obj.repo && typeof obj.repo === 'object' && !Array.isArray(obj.repo)) &&
    Array.isArray(obj.pulls)
  );
}

async function fetchSnapshotFromEdgeProxy(
  signal?: AbortSignal,
): Promise<EdgeProxyFetchResult> {
  try {
    const response = await fetch(GITHUB_PROXY_URL, {
      headers: {
        Accept: 'application/json',
      },
      signal,
    });

    if (response.status === 429) {
      return {
        kind: 'error',
        reason: 'rate_limited',
        message: 'GitHub 边缘代理触发限流 (HTTP 429)',
      };
    }

    if (response.status >= 500) {
      return {
        kind: 'error',
        reason: 'http_error',
        message: `GitHub 边缘代理暂不可用 (HTTP ${response.status})`,
      };
    }

    if (!response.ok) {
      return { kind: 'fallback' };
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return { kind: 'fallback' };
    }

    const payload: unknown = await response.json();
    if (!isValidProxyPayload(payload)) {
      return { kind: 'fallback' };
    }

    const snapshot = buildLiveSnapshotFromRaw({
      pullsRaw: payload.pulls,
      actionsRaw: payload.actions,
      repoRaw: payload.repo,
      commitsRaw: payload.commits,
      fetchedAt:
        typeof payload.fetchedAt === 'number' ? payload.fetchedAt : Date.now(),
    });
    return {
      kind: 'ok',
      snapshot,
      partial: payload.partial === true,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return { kind: 'fallback' };
  }
}

export async function fetchGitHubLiveSnapshot(
  options: FetchGitHubOptions = {},
): Promise<GitHubFetchResult> {
  const { forceRefresh = false, signal } = options;

  if (!forceRefresh) {
    const cached = readGitHubCache();
    if (cached) {
      return {
        source: 'live',
        data: cached,
        fromCache: true,
        reason: null,
      };
    }
  }

  if (shouldUseGitHubProxy()) {
    const proxyResult = await fetchSnapshotFromEdgeProxy(signal);
    if (proxyResult.kind === 'ok') {
      if (!proxyResult.partial) {
        writeGitHubCache(proxyResult.snapshot);
      }
      return {
        source: 'live',
        data: proxyResult.snapshot,
        fromCache: false,
        reason: null,
      };
    }
    if (proxyResult.kind === 'error') {
      return {
        source: 'demo',
        data: DEMO_GITHUB_SNAPSHOT,
        fromCache: false,
        reason: proxyResult.reason,
        errorMessage: proxyResult.message,
      };
    }
  }

  try {
    const [pullsRaw, actionsRaw, repoRaw, commitsRaw] = await Promise.all([
      fetchJson<RawGitHubPull[]>(GITHUB_PULLS_URL, signal),
      fetchJson<{ workflow_runs?: RawGitHubWorkflowRun[] }>(
        GITHUB_ACTIONS_RUNS_URL,
        signal,
      ),
      fetchJson<RawGitHubRepo>(GITHUB_API_BASE, signal),
      fetchJson<RawGitHubCommit[]>(GITHUB_COMMITS_URL, signal),
    ]);

    const snapshot = buildLiveSnapshotFromRaw({
      pullsRaw,
      actionsRaw,
      repoRaw,
      commitsRaw,
    });

    writeGitHubCache(snapshot);

    return {
      source: 'live',
      data: snapshot,
      fromCache: false,
      reason: null,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }

    if (error instanceof GitHubApiError) {
      return {
        source: 'demo',
        data: DEMO_GITHUB_SNAPSHOT,
        fromCache: false,
        reason: error.reason,
        errorMessage: error.message,
      };
    }

    return {
      source: 'demo',
      data: DEMO_GITHUB_SNAPSHOT,
      fromCache: false,
      reason: 'network_error',
      errorMessage:
        error instanceof Error ? error.message : '网络异常，无法连接 GitHub API',
    };
  }
}

export function selectFeaturedWorkflowRuns(
  runs: GitHubWorkflowRun[],
): GitHubWorkflowRun[] {
  const seen = new Set<string>();
  const preferredOrder = ['CI', 'Auto Merge'];
  const picked: GitHubWorkflowRun[] = [];

  for (const preferredName of preferredOrder) {
    const match = runs.find(
      (run) => run.name.toLowerCase() === preferredName.toLowerCase(),
    );
    if (match) {
      seen.add(match.name.toLowerCase());
      picked.push(match);
    }
  }

  for (const run of runs) {
    if (picked.length >= 3) break;
    const key = run.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      picked.push(run);
    }
  }

  return picked;
}

export function formatRelativeTime(isoDate: string, now = Date.now()): string {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) return '未知时间';

  const diffSeconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSeconds < 60) return '刚刚';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} 天前`;

  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths} 个月前`;
}
