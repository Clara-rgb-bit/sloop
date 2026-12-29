import {
  MAX_CI_FAILURE_NAME_LENGTH,
  MAX_CI_FAILURE_SUMMARY_LENGTH,
  sanitizeCiFailureText,
  type CiFailureSummary,
} from '../../shared/ciFailureSummary';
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
export const GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&sort=updated&direction=desc&per_page=20`;
export const GITHUB_ACTIONS_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=1`;
export const MAX_SNAPSHOT_PULLS = 15;
export const MAX_FAILURE_ENRICHMENT_REQUESTS = 4;
export const MAX_FAILED_RUNS_TO_ENRICH = 2;

const USER_AGENT =
  'sloop-cloudflare-pages-proxy/1.0 (+https://github.com/Clara-rgb-bit/sloop)';
export const FULL_CACHE_CONTROL =
  'public, max-age=60, s-maxage=120, stale-while-revalidate=120';
export const PARTIAL_CACHE_CONTROL = 'public, max-age=15, s-maxage=30';
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_SNAPSHOT_UPSTREAM_ETAG_ENTRIES = 32;

interface SnapshotUpstreamEtagEntry {
  etag: string;
  data: unknown;
}

const snapshotUpstreamEtagCache = new Map<string, SnapshotUpstreamEtagEntry>();

export function resetGitHubSnapshotCachesForTests(): void {
  snapshotUpstreamEtagCache.clear();
}

function getUpstreamEtagKey(
  url: string,
  headers: Record<string, string>,
): string {
  const authScope = headers.Authorization ? 'auth' : 'anon';
  return `${authScope}|${url}`;
}

function setUpstreamEtagEntry(
  key: string,
  etag: string,
  data: unknown,
): void {
  if (snapshotUpstreamEtagCache.has(key)) {
    snapshotUpstreamEtagCache.delete(key);
  }
  snapshotUpstreamEtagCache.set(key, { etag, data });
  while (snapshotUpstreamEtagCache.size > MAX_SNAPSHOT_UPSTREAM_ETAG_ENTRIES) {
    const oldestKey = snapshotUpstreamEtagCache.keys().next().value;
    if (oldestKey === undefined) break;
    snapshotUpstreamEtagCache.delete(oldestKey);
  }
}

function computeDeterministicSnapshotEtag(bodyText: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bodyText.length; i += 1) {
    const ch = bodyText.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `"gh-${hex1}${hex2}-${bodyText.length}"`;
}

function stripWeakPrefix(etag: string): string {
  const trimmed = etag.trim();
  return trimmed.startsWith('W/') || trimmed.startsWith('w/')
    ? trimmed.slice(2).trim()
    : trimmed;
}

export function matchesSnapshotIfNoneMatch(
  ifNoneMatchHeader: string | null,
  etag: string | null,
): boolean {
  if (!ifNoneMatchHeader || !etag) return false;
  const trimmedHeader = ifNoneMatchHeader.trim();
  if (!trimmedHeader) return false;
  if (trimmedHeader === '*') return true;
  const target = stripWeakPrefix(etag);
  return trimmedHeader
    .split(',')
    .some((candidate) => stripWeakPrefix(candidate) === target);
}

export function buildSnapshotNotModifiedResponse(
  etag: string,
  cacheControl: string,
): Response {
  return new Response(null, {
    status: 304,
    headers: {
      ...API_SECURITY_HEADERS,
      ETag: etag,
      'Cache-Control': cacheControl,
    },
  });
}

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
  etag: string | null;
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
    const etagKey = getUpstreamEtagKey(url, headers);
    const cached = snapshotUpstreamEtagCache.get(etagKey);
    const requestHeaders = cached
      ? { ...headers, 'If-None-Match': cached.etag }
      : headers;
    const signal = createTimeoutSignal(UPSTREAM_TIMEOUT_MS);
    const response = await fetch(
      url,
      signal ? { headers: requestHeaders, signal } : { headers: requestHeaders },
    );
    if (response.status === 304 && cached) {
      const responseEtag = response.headers?.get('etag')?.trim();
      if (responseEtag && responseEtag !== cached.etag) {
        setUpstreamEtagEntry(etagKey, responseEtag, cached.data);
      }
      return {
        ok: true,
        status: 304,
        data: cached.data as T,
      };
    }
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
    const responseEtag = response.headers?.get('etag')?.trim();
    if (responseEtag) {
      setUpstreamEtagEntry(etagKey, responseEtag, data);
    }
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

function isFailedOrTimedOutConclusion(conclusion: unknown): boolean {
  if (typeof conclusion !== 'string') return false;
  const normalized = conclusion.trim().toLowerCase();
  return normalized === 'failure' || normalized === 'timed_out';
}

function extractCheckRunOutputSummary(output: unknown): string {
  if (!isRecord(output)) return '';
  const title = sanitizeCiFailureText(
    output.title,
    MAX_CI_FAILURE_NAME_LENGTH,
    1,
  );
  const summary = sanitizeCiFailureText(
    output.summary,
    MAX_CI_FAILURE_SUMMARY_LENGTH,
    2,
  );
  const text = summary
    ? ''
    : sanitizeCiFailureText(output.text, MAX_CI_FAILURE_SUMMARY_LENGTH, 2);
  const body = summary || text;

  if (title && body) {
    if (body.toLowerCase().startsWith(title.toLowerCase())) {
      return body;
    }
    return sanitizeCiFailureText(
      `${title}\n${body}`,
      MAX_CI_FAILURE_SUMMARY_LENGTH,
      2,
    );
  }
  return body || title;
}

function extractAnnotationSummary(annotations: unknown): string {
  if (!Array.isArray(annotations) || annotations.length === 0) return '';
  const records = annotations.filter(isRecord);
  const preferred =
    records.find(
      (item) =>
        typeof item.annotation_level === 'string' &&
        item.annotation_level.trim().toLowerCase() === 'failure',
    ) ?? records[0];
  if (!preferred) return '';

  const message = sanitizeCiFailureText(
    preferred.message,
    MAX_CI_FAILURE_SUMMARY_LENGTH,
    2,
  );
  const title = sanitizeCiFailureText(
    preferred.title,
    MAX_CI_FAILURE_NAME_LENGTH,
    1,
  );
  const baseText = message || title;
  if (!baseText) return '';

  const rawPath =
    typeof preferred.path === 'string' ? preferred.path.trim() : '';
  const safePath = rawPath
    ? sanitizeCiFailureText(rawPath, 64, 1)
    : '';
  const startLine =
    typeof preferred.start_line === 'number' &&
    Number.isFinite(preferred.start_line) &&
    preferred.start_line > 0
      ? preferred.start_line
      : null;

  if (
    safePath &&
    safePath !== '.github' &&
    !baseText.toLowerCase().includes(safePath.toLowerCase())
  ) {
    const location = startLine ? `${safePath}:${startLine}` : safePath;
    return sanitizeCiFailureText(
      `${location} · ${baseText}`,
      MAX_CI_FAILURE_SUMMARY_LENGTH,
      2,
    );
  }
  return baseText;
}

interface ExtractedFailedJobInfo {
  jobId?: number;
  jobName?: string;
  stepName?: string;
  conclusion: 'failure' | 'timed_out';
}

function extractFailedJobInfo(jobsData: unknown): ExtractedFailedJobInfo | null {
  if (!isRecord(jobsData) || !Array.isArray(jobsData.jobs)) return null;
  const failedJob = jobsData.jobs
    .filter(isRecord)
    .find((job) => isFailedOrTimedOutConclusion(job.conclusion));
  if (!failedJob) return null;

  const jobConclusion =
    typeof failedJob.conclusion === 'string' &&
    failedJob.conclusion.trim().toLowerCase() === 'timed_out'
      ? 'timed_out'
      : 'failure';
  const jobId =
    typeof failedJob.id === 'number' && Number.isFinite(failedJob.id)
      ? failedJob.id
      : undefined;
  const jobName =
    sanitizeCiFailureText(failedJob.name, MAX_CI_FAILURE_NAME_LENGTH, 1) ||
    undefined;

  let stepName: string | undefined;
  if (Array.isArray(failedJob.steps)) {
    const failedStep = failedJob.steps
      .filter(isRecord)
      .find((step) => isFailedOrTimedOutConclusion(step.conclusion));
    if (failedStep) {
      stepName =
        sanitizeCiFailureText(
          failedStep.name,
          MAX_CI_FAILURE_NAME_LENGTH,
          1,
        ) || undefined;
    }
  }

  return {
    ...(jobId !== undefined ? { jobId } : {}),
    ...(jobName ? { jobName } : {}),
    ...(stepName ? { stepName } : {}),
    conclusion: jobConclusion,
  };
}

async function enrichFailedWorkflowRuns(
  workflowRuns: Array<Record<string, unknown>>,
  headers: Record<string, string>,
  priorityPulls: Array<Record<string, unknown>> = [],
): Promise<void> {
  const failedRuns = workflowRuns.filter((run) =>
    isFailedOrTimedOutConclusion(run.conclusion),
  );
  if (failedRuns.length === 0) return;

  if (priorityPulls.length > 0 && failedRuns.length > MAX_FAILED_RUNS_TO_ENRICH) {
    const priorityShas = new Set<string>();
    const priorityBranches = new Set<string>();
    for (const pull of priorityPulls.slice(0, 5)) {
      const head = isRecord(pull.head) ? pull.head : undefined;
      if (typeof head?.sha === 'string' && head.sha.trim()) {
        priorityShas.add(head.sha.trim());
      }
      if (typeof head?.ref === 'string' && head.ref.trim()) {
        priorityBranches.add(head.ref.trim());
      }
    }
    failedRuns.sort((a, b) => {
      const aMatch =
        (typeof a.head_sha === 'string' && priorityShas.has(a.head_sha.trim())) ||
        (typeof a.head_branch === 'string' &&
          priorityBranches.has(a.head_branch.trim()));
      const bMatch =
        (typeof b.head_sha === 'string' && priorityShas.has(b.head_sha.trim())) ||
        (typeof b.head_branch === 'string' &&
          priorityBranches.has(b.head_branch.trim()));
      return Number(bMatch) - Number(aMatch);
    });
  }

  let remainingBudget = MAX_FAILURE_ENRICHMENT_REQUESTS;
  const tryConsumeBudget = (): boolean => {
    if (remainingBudget <= 0) return false;
    remainingBudget -= 1;
    return true;
  };

  const checkRunsPromiseBySha = new Map<
    string,
    Promise<Array<Record<string, unknown>> | null>
  >();
  const annotationSummaryPromiseByCheckId = new Map<number, Promise<string>>();

  const getCheckRunsForSha = (
    headSha: string,
  ): Promise<Array<Record<string, unknown>> | null> => {
    const existing = checkRunsPromiseBySha.get(headSha);
    if (existing) return existing;
    if (!tryConsumeBudget()) return Promise.resolve(null);
    const checkRunsUrl = `${GITHUB_API_BASE}/commits/${encodeURIComponent(headSha)}/check-runs?per_page=20`;
    const promise = fetchGitHubResource<{ check_runs?: unknown[] }>(
      checkRunsUrl,
      headers,
    ).then((outcome) =>
      outcome.ok && Array.isArray(outcome.data?.check_runs)
        ? outcome.data.check_runs.filter(isRecord)
        : null,
    );
    checkRunsPromiseBySha.set(headSha, promise);
    return promise;
  };

  const getAnnotationSummaryForCheckId = (checkId: number): Promise<string> => {
    const existing = annotationSummaryPromiseByCheckId.get(checkId);
    if (existing) return existing;
    if (!tryConsumeBudget()) return Promise.resolve('');
    const annotationsUrl = `${GITHUB_API_BASE}/check-runs/${checkId}/annotations?per_page=5`;
    const promise = fetchGitHubResource<unknown[]>(
      annotationsUrl,
      headers,
    ).then((annOutcome) =>
      annOutcome.ok ? extractAnnotationSummary(annOutcome.data) : '',
    );
    annotationSummaryPromiseByCheckId.set(checkId, promise);
    return promise;
  };

  for (let i = MAX_FAILED_RUNS_TO_ENRICH; i < failedRuns.length; i += 1) {
    failedRuns[i].failure_summary = null;
  }

  const enrichSingleRun = async (run: Record<string, unknown>): Promise<void> => {
    let extracted: CiFailureSummary | null = null;
    let fallbackCheckName: string | undefined;
    const attemptedAnnotationCheckIds = new Set<number>();

    const headSha =
      typeof run.head_sha === 'string' ? run.head_sha.trim() : '';

    if (headSha) {
      const checkRuns = await getCheckRunsForSha(headSha);

      const failedCheck = checkRuns?.find((check) =>
        isFailedOrTimedOutConclusion(check.conclusion),
      );
      if (failedCheck) {
        const checkName =
          sanitizeCiFailureText(
            failedCheck.name,
            MAX_CI_FAILURE_NAME_LENGTH,
            1,
          ) || undefined;
        fallbackCheckName = checkName;

        const inlineSummary = extractCheckRunOutputSummary(failedCheck.output);
        if (inlineSummary) {
          extracted = {
            ...(checkName ? { checkName } : {}),
            summary: inlineSummary,
            source: 'check_output',
          };
        } else if (
          typeof failedCheck.id === 'number' &&
          Number.isFinite(failedCheck.id) &&
          !attemptedAnnotationCheckIds.has(failedCheck.id)
        ) {
          attemptedAnnotationCheckIds.add(failedCheck.id);
          const annSummary = await getAnnotationSummaryForCheckId(failedCheck.id);
          if (annSummary) {
            extracted = {
              ...(checkName ? { checkName } : {}),
              summary: annSummary,
              source: 'annotation',
            };
          }
        }
      }
    }

    if (
      !extracted &&
      typeof run.id === 'number' &&
      Number.isFinite(run.id) &&
      tryConsumeBudget()
    ) {
      const jobsUrl = `${GITHUB_API_BASE}/actions/runs/${run.id}/jobs?per_page=20`;
      const jobsOutcome = await fetchGitHubResource<{ jobs?: unknown[] }>(
        jobsUrl,
        headers,
      );
      const jobInfo = jobsOutcome.ok
        ? extractFailedJobInfo(jobsOutcome.data)
        : null;

      if (jobInfo) {
        let annSummary = '';
        if (
          jobInfo.jobId !== undefined &&
          !attemptedAnnotationCheckIds.has(jobInfo.jobId)
        ) {
          attemptedAnnotationCheckIds.add(jobInfo.jobId);
          annSummary = await getAnnotationSummaryForCheckId(jobInfo.jobId);
        }

        const resolvedCheckName = jobInfo.jobName || fallbackCheckName;
        const summary =
          annSummary ||
          (jobInfo.stepName
            ? `步骤「${jobInfo.stepName}」执行${jobInfo.conclusion === 'timed_out' ? '超时' : '失败'}`
            : `任务执行${jobInfo.conclusion === 'timed_out' ? '超时' : '失败'}`);

        extracted = {
          ...(resolvedCheckName ? { checkName: resolvedCheckName } : {}),
          ...(jobInfo.stepName ? { stepName: jobInfo.stepName } : {}),
          summary,
          source: annSummary ? 'annotation' : 'workflow_job',
        };
      }
    }

    run.failure_summary = extracted;
  };

  await Promise.all(
    failedRuns.slice(0, MAX_FAILED_RUNS_TO_ENRICH).map((run) => enrichSingleRun(run)),
  );
}

function attachRecentPullCiMetadata(
  pulls: Array<Record<string, unknown>>,
  workflowRuns: Array<Record<string, unknown>>,
): void {
  for (const pull of pulls.slice(0, 5)) {
    const head = isRecord(pull.head) ? pull.head : undefined;
    const headSha = typeof head?.sha === 'string' ? head.sha.trim() : '';
    const headRef = typeof head?.ref === 'string' ? head.ref.trim() : '';

    let matchedRuns = headSha
      ? workflowRuns.filter(
          (run) =>
            typeof run.head_sha === 'string' && run.head_sha.trim() === headSha,
        )
      : [];
    if (matchedRuns.length === 0 && headRef) {
      matchedRuns = workflowRuns.filter(
        (run) =>
          typeof run.head_branch === 'string' &&
          run.head_branch.trim() === headRef,
      );
    }

    const isClosedUnmerged =
      !pull.merged_at &&
      typeof pull.state === 'string' &&
      pull.state.trim().toLowerCase() === 'closed';

    if (matchedRuns.length === 0) {
      pull.ci_status = pull.merged_at
        ? 'passed'
        : isClosedUnmerged
          ? 'unknown'
          : 'running';
      continue;
    }

    const failedRun = matchedRuns.find((run) =>
      isFailedOrTimedOutConclusion(run.conclusion),
    );
    if (failedRun) {
      pull.ci_status = 'failed';
      if (failedRun.failure_summary !== undefined) {
        pull.failure_summary = failedRun.failure_summary;
      }
      continue;
    }

    const activeRun = matchedRuns.find((run) => {
      const status =
        typeof run.status === 'string' ? run.status.trim().toLowerCase() : '';
      return status === 'in_progress' || status === 'queued' || status === 'pending';
    });
    if (activeRun) {
      pull.ci_status = 'running';
      continue;
    }

    const passedRun = matchedRuns.find(
      (run) =>
        typeof run.conclusion === 'string' &&
        run.conclusion.trim().toLowerCase() === 'success',
    );
    pull.ci_status =
      passedRun || pull.merged_at
        ? 'passed'
        : isClosedUnmerged
          ? 'unknown'
          : 'running';
  }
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
      ...(outcome.etag ? { ETag: outcome.etag } : {}),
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
      etag: null,
      payload: null,
    };
  }

  const failedEndpoints = outcomes
    .filter((item) => !item.outcome.ok)
    .map((item) => item.key);
  const partial = failedEndpoints.length > 0;

  const trimmedRepo =
    repoOutcome.ok && repoOutcome.data ? trimRepoPayload(repoOutcome.data) : {};
  const trustedPulls =
    pullsOutcome.ok && Array.isArray(pullsOutcome.data)
      ? pullsOutcome.data
          .map(trimPullPayload)
          .filter(
            (item): item is Record<string, unknown> =>
              item !== null && isTrustedPullRequest(item),
          )
      : [];
  const trimmedPulls = trustedPulls.slice(0, MAX_SNAPSHOT_PULLS);
  const trimmedWorkflowRuns =
    actionsOutcome.ok &&
    actionsOutcome.data &&
    Array.isArray(actionsOutcome.data.workflow_runs)
      ? actionsOutcome.data.workflow_runs
          .map(trimWorkflowRunPayload)
          .filter(
            (item): item is Record<string, unknown> =>
              item !== null && isTrustedWorkflowRun(item, trustedPulls),
          )
      : [];

  if (trimmedWorkflowRuns.length > 0) {
    await enrichFailedWorkflowRuns(trimmedWorkflowRuns, headers, trimmedPulls);
  }
  if (trimmedPulls.length > 0) {
    attachRecentPullCiMetadata(trimmedPulls, trimmedWorkflowRuns);
  }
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
    etag: computeDeterministicSnapshotEtag(
      JSON.stringify({ ...payload, fetchedAt: 0 }),
    ),
    payload,
  };
}

/**
 * Fetches or reuses the canonical trimmed GitHub repository snapshot (`pulls`, `actions/runs`,
 * `repo`, `commits?per_page=1`) across `/api/github` and `/api/workflow`.
 *
 * - Checks `caches.default` under the canonical `/api/github` cache key first.
 * - Revalidates upstream GitHub endpoints with isolate-safe `If-None-Match` / `ETag` conditional caching (plain parsed JSON payloads only, no cross-request Promises or Responses).
 * - Populates `caches.default` before returning on a cold miss (while registering the write with `context.waitUntil`) so an immediately following `/api/workflow` hits the warm edge cache.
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
          if (cached.body && !cached.bodyUsed) {
            void cached.body.cancel().catch(() => {
              // Ignore stream cancel errors on cached responses
            });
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
      const putPromise = Promise.resolve(
        cache.put(cacheKey, response.clone()),
      ).catch(() => {
        // Ignore background edge cache storage errors
      });
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(putPromise);
      }
      await putPromise;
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
