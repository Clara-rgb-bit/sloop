import {
  isTrustedPullRequest,
  isTrustedWorkflowRun,
} from '../../shared/workflowEngine';
import { API_SECURITY_HEADERS } from './_middleware';

export interface SnapshotEnv {
  GITHUB_TOKEN?: string;
}

export interface SnapshotPagesContext<TEnv = SnapshotEnv> {
  request: Request;
  env: TEnv;
  waitUntil(promise: Promise<unknown>): void;
}

interface CloudflareCacheStorage {
  default?: Cache;
}

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&per_page=100`;
export const GITHUB_ACTIONS_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=1`;

const USER_AGENT =
  'sloop-cloudflare-pages-proxy/1.0 (+https://github.com/Clara-rgb-bit/sloop)';
export const FULL_CACHE_CONTROL =
  'public, max-age=60, s-maxage=120, stale-while-revalidate=120';
export const PARTIAL_CACHE_CONTROL = 'public, max-age=15, s-maxage=30';
const UPSTREAM_TIMEOUT_MS = 8000;

export interface SharedGitHubSnapshotPayload {
  repo: Record<string, unknown>;
  pulls: Array<Record<string, unknown>>;
  actions: { workflow_runs: Array<Record<string, unknown>> };
  commits: Array<Record<string, unknown>>;
  fetchedAt: number;
  authenticated: boolean;
  partial: boolean;
  failedEndpoints?: string[];
}

interface InternalSnapshotOutcome {
  ok: boolean;
  status: number;
  bodyText: string;
  cacheControl: string;
  payload: SharedGitHubSnapshotPayload | null;
}

export interface SharedGitHubSnapshotResult {
  ok: boolean;
  status: number;
  response: Response;
  payload: SharedGitHubSnapshotPayload | null;
  fromCache: boolean;
}

interface UpstreamFetchOutcome<T> {
  ok: boolean;
  status: number;
  data?: T;
  rateLimited?: boolean;
}

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
  ) {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

async function fetchGitHubResource<T>(
  url: string,
  headers: Record<string, string>,
): Promise<UpstreamFetchOutcome<T>> {
  try {
    const signal = createTimeoutSignal(UPSTREAM_TIMEOUT_MS);
    const response = await fetch(url, signal ? { headers, signal } : { headers });
    if (response.status === 429) {
      return {
        ok: false,
        status: response.status,
        rateLimited: true,
      };
    }
    if (response.status === 403) {
      const remaining = response.headers.get('x-ratelimit-remaining');
      const retryAfter = response.headers.get('retry-after');
      let isRateLimited =
        remaining === '0' || Boolean(retryAfter && retryAfter.trim());
      if (!isRateLimited && remaining === null && retryAfter === null) {
        try {
          const text = await response.text();
          isRateLimited = /rate\s*limit/i.test(text);
        } catch {
          isRateLimited = false;
        }
      }
      return {
        ok: false,
        status: response.status,
        rateLimited: isRateLimited,
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
      };
    }
    const data = (await response.json()) as T;
    return {
      ok: true,
      status: response.status,
      data,
    };
  } catch {
    return {
      ok: false,
      status: 502,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function trimRepoPayload(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  return {
    full_name: raw.full_name,
    default_branch: raw.default_branch,
    stargazers_count: raw.stargazers_count,
    open_issues_count: raw.open_issues_count,
    pushed_at: raw.pushed_at,
    html_url: raw.html_url,
  };
}

function trimPullPayload(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const rawHead = isRecord(raw.head) ? raw.head : undefined;
  const rawHeadRepo =
    rawHead && isRecord(rawHead.repo) ? rawHead.repo : undefined;
  const head = rawHead
    ? {
        ref: rawHead.ref,
        ...(typeof rawHead.sha === 'string' ? { sha: rawHead.sha } : {}),
        ...(rawHeadRepo ? { repo: { full_name: rawHeadRepo.full_name } } : {}),
      }
    : undefined;
  const user = isRecord(raw.user) ? { login: raw.user.login } : undefined;
  return {
    number: raw.number,
    title: raw.title,
    state: raw.state,
    merged_at: raw.merged_at,
    draft: raw.draft,
    html_url: raw.html_url,
    updated_at: raw.updated_at,
    ...(typeof raw.author_association === 'string'
      ? { author_association: raw.author_association }
      : {}),
    ...(head ? { head } : {}),
    ...(user ? { user } : {}),
  };
}

function trimWorkflowRunPayload(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const rawHeadRepo = isRecord(raw.head_repository)
    ? raw.head_repository
    : undefined;
  const rawActor = isRecord(raw.actor) ? raw.actor : undefined;
  return {
    id: raw.id,
    name: raw.name,
    status: raw.status,
    conclusion: raw.conclusion,
    head_branch: raw.head_branch,
    ...(typeof raw.head_sha === 'string' ? { head_sha: raw.head_sha } : {}),
    ...(rawHeadRepo && typeof rawHeadRepo.full_name === 'string'
      ? { head_repository: { full_name: rawHeadRepo.full_name } }
      : {}),
    ...(typeof raw.event === 'string' ? { event: raw.event } : {}),
    ...(rawActor && typeof rawActor.login === 'string'
      ? { actor: { login: rawActor.login } }
      : {}),
    updated_at: raw.updated_at,
    html_url: raw.html_url,
  };
}

function trimCommitPayload(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  const rawCommit = isRecord(raw.commit) ? raw.commit : undefined;
  const rawCommitAuthor =
    rawCommit && isRecord(rawCommit.author) ? rawCommit.author : undefined;
  const rawAuthor = isRecord(raw.author) ? raw.author : undefined;

  return {
    sha: raw.sha,
    html_url: raw.html_url,
    ...(rawCommit
      ? {
          commit: {
            message: rawCommit.message,
            ...(rawCommitAuthor
              ? {
                  author: {
                    name: rawCommitAuthor.name,
                    date: rawCommitAuthor.date,
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(rawAuthor ? { author: { login: rawAuthor.login } } : {}),
  };
}

function getDefaultEdgeCache(): Cache | null {
  const cacheStorage = (globalThis as { caches?: CloudflareCacheStorage })
    .caches;
  return cacheStorage?.default ?? null;
}

export function buildGitHubSnapshotCacheKey(requestUrl: string): Request {
  const url = new URL(requestUrl);
  url.pathname = '/api/github';
  url.search = '';
  url.hash = '';
  return new Request(url.toString(), { method: 'GET' });
}

function buildGitHubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const trimmedToken = token?.trim();
  if (trimmedToken) {
    headers.Authorization = `Bearer ${trimmedToken}`;
  }
  return headers;
}

function buildResponseFromOutcome(outcome: InternalSnapshotOutcome): Response {
  if (!outcome.ok) {
    return new Response(outcome.bodyText, {
      status: outcome.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': outcome.cacheControl,
      },
    });
  }
  return new Response(outcome.bodyText, {
    status: 200,
    headers: {
      ...API_SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': outcome.cacheControl,
    },
  });
}

async function fetchSnapshotFromUpstream(
  token?: string,
): Promise<InternalSnapshotOutcome> {
  const headers = buildGitHubHeaders(token);

  const [pullsOutcome, actionsOutcome, repoOutcome, commitsOutcome] =
    await Promise.all([
      fetchGitHubResource<unknown[]>(GITHUB_PULLS_URL, headers),
      fetchGitHubResource<{ workflow_runs?: unknown[] }>(
        GITHUB_ACTIONS_RUNS_URL,
        headers,
      ),
      fetchGitHubResource<Record<string, unknown>>(GITHUB_API_BASE, headers),
      fetchGitHubResource<unknown[]>(GITHUB_COMMITS_URL, headers),
    ]);

  const outcomes = [
    { key: 'pulls', outcome: pullsOutcome },
    { key: 'actions', outcome: actionsOutcome },
    { key: 'repo', outcome: repoOutcome },
    { key: 'commits', outcome: commitsOutcome },
  ];

  const succeededCount = outcomes.filter((item) => item.outcome.ok).length;

  if (succeededCount === 0) {
    const anyRateLimited = outcomes.some((item) => item.outcome.rateLimited);
    const status = anyRateLimited ? 429 : 502;
    const errorCode = anyRateLimited ? 'rate_limited' : 'upstream_error';
    const message = anyRateLimited
      ? 'GitHub API rate limit exceeded on edge proxy.'
      : 'Unable to fetch repository data from GitHub API.';

    return {
      ok: false,
      status,
      bodyText: JSON.stringify({
        error: errorCode,
        status,
        message,
        repo: GITHUB_REPO,
      }),
      cacheControl: 'no-store',
      payload: null,
    };
  }

  const failedEndpoints = outcomes
    .filter((item) => !item.outcome.ok)
    .map((item) => item.key);
  const partial = failedEndpoints.length > 0;

  const trimmedRepo =
    repoOutcome.ok && repoOutcome.data ? trimRepoPayload(repoOutcome.data) : {};
  const trimmedPulls =
    pullsOutcome.ok && Array.isArray(pullsOutcome.data)
      ? pullsOutcome.data
          .map(trimPullPayload)
          .filter(
            (item): item is Record<string, unknown> =>
              item !== null && isTrustedPullRequest(item),
          )
      : [];
  const trimmedWorkflowRuns =
    actionsOutcome.ok &&
    actionsOutcome.data &&
    Array.isArray(actionsOutcome.data.workflow_runs)
      ? actionsOutcome.data.workflow_runs
          .map(trimWorkflowRunPayload)
          .filter(
            (item): item is Record<string, unknown> =>
              item !== null && isTrustedWorkflowRun(item, trimmedPulls),
          )
      : [];
  const trimmedCommits =
    commitsOutcome.ok && Array.isArray(commitsOutcome.data)
      ? commitsOutcome.data
          .slice(0, 1)
          .map(trimCommitPayload)
          .filter((item): item is Record<string, unknown> => item !== null)
      : [];

  const payload: SharedGitHubSnapshotPayload = {
    repo: trimmedRepo,
    pulls: trimmedPulls,
    actions: { workflow_runs: trimmedWorkflowRuns },
    commits: trimmedCommits,
    fetchedAt: Date.now(),
    authenticated: Boolean(token),
    partial,
    ...(partial ? { failedEndpoints } : {}),
  };

  return {
    ok: true,
    status: 200,
    bodyText: JSON.stringify(payload),
    cacheControl: partial ? PARTIAL_CACHE_CONTROL : FULL_CACHE_CONTROL,
    payload,
  };
}

/**
 * Fetches or reuses the canonical trimmed GitHub repository snapshot (`pulls`, `actions/runs`,
 * `repo`, `commits?per_page=1`) across `/api/github` and `/api/workflow`.
 *
 * - Checks `caches.default` under the canonical `/api/github` cache key first.
 * - Coalesces concurrent cold-miss fetches within the same edge isolate via `inFlightSnapshots`.
 * - Stores successful responses in `caches.default` via `context.waitUntil`.
 */
export async function getSharedGitHubSnapshot(
  context: SnapshotPagesContext<SnapshotEnv>,
  options: { parsePayloadOnCacheHit?: boolean } = {},
): Promise<SharedGitHubSnapshotResult> {
  const cache = getDefaultEdgeCache();
  const cacheKey = buildGitHubSnapshotCacheKey(context.request.url);

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        let payload: SharedGitHubSnapshotPayload | null = null;
        if (options.parsePayloadOnCacheHit) {
          try {
            payload = (await cached
              .clone()
              .json()) as SharedGitHubSnapshotPayload;
          } catch {
            payload = null;
          }
        }
        return {
          ok: cached.ok,
          status: cached.status,
          response: cached,
          payload,
          fromCache: true,
        };
      }
    } catch {
      // Ignore edge cache lookup errors and proceed to origin fetch
    }
  }

  const token = context.env?.GITHUB_TOKEN?.trim();
  const outcome = await fetchSnapshotFromUpstream(token);
  const response = buildResponseFromOutcome(outcome);

  if (outcome.ok && cache) {
    try {
      context.waitUntil(
        Promise.resolve(cache.put(cacheKey, response.clone())).catch(() => {
          // Ignore background edge cache storage errors
        }),
      );
    } catch {
      // Ignore edge cache storage errors
    }
  }

  return {
    ok: outcome.ok,
    status: outcome.status,
    response,
    payload: outcome.payload,
    fromCache: false,
  };
}
