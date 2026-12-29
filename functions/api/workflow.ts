import {
  deriveCoreWorkflowFromGitHub,
  isTrustedWorkflowRun,
  normalizeQueuedTasks,
  normalizeWorkflowRunConclusion,
  normalizeWorkflowRunStatus,
  type SharedPullRequestInput,
  type SharedWorkflowRunInput,
} from '../../shared/workflowEngine';
import { API_SECURITY_HEADERS } from './_middleware';
import {
  PARTIAL_CACHE_CONTROL,
  getSharedGitHubSnapshot,
  resetGitHubSnapshotCachesForTests,
} from './_githubSnapshot';
import {
  GITHUB_API_BASE,
  MAX_TASK_LENGTH,
  WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  WORKFLOW_SIGNAL_LABEL,
  WORKFLOW_SIGNAL_TITLE_PREFIX,
  type CloudflareCacheStorage,
  type EdgeGatewayTelemetry,
  type EdgeQueuedTaskItem,
  type EdgeRoleTaskState,
  type EdgeWorkflowCommit,
  type EdgeWorkflowHandoffEvent,
  type EdgeWorkflowStageId,
  type EdgeWorkflowStatePayload,
  type ParsedWorkflowSignal,
  type PrePrWorkflowStageId,
  type RawGitHubCommit,
  type RawGitHubIssue,
  type RawGitHubIssueComment,
  type RawGitHubPull,
  type RawGitHubRun,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from './_workflow/types';
import {
  DEFAULT_EDGE_WORKFLOW_STATE,
  MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS,
  ROLE_DISPLAY_NAMES,
  STAGE_METADATA,
  applyGitHubRoleFallback,
  applyHandoffTransition,
  buildRoleTaskState,
  mergeGatewayTelemetry,
  normalizeAndSynthesizeGatewayTelemetry,
  pruneStaleGatewayTelemetry,
  resolveOwners,
} from './_workflow/roles';
import {
  buildPreservedSignalLabels,
  buildSignalIssueBody,
  extractSignalFromMarkdown,
  hasSignalLabel,
  hasSignalTitlePrefix,
  hasValidTrustedSignalComment,
  isSignalFresh,
  isTrustedPullRequest,
  isTrustedSignalAuthor,
  resolveSignalFromIssueAndComments,
  sanitizeShortText,
  selectPrioritizedSignalIssue,
  validateWritePayload,
} from './_workflow/signalParser';

export type {
  WorkflowEnv,
  WorkflowPagesContext,
  EdgeWorkflowStageId,
  PrePrWorkflowStageId,
  WorkflowSignalWriteStageId,
  EdgeLifecyclePhase,
  EdgeCiStatus,
  EdgeWorkflowOwner,
  EdgeWorkflowCommit,
  EdgeWorkflowSignalMeta,
  EdgeCanonicalRoleId,
  EdgeRoleTaskStage,
  EdgeRoleTaskState,
  EdgeWorkflowHandoffEvent,
  EdgeGatewayCheckStatus,
  EdgeGatewayWcag,
  EdgeGatewaySecurity,
  EdgeGatewayLoopStatus,
  EdgeGatewayTelemetry,
  EdgeQueuedTaskPriority,
  EdgeQueuedTaskItem,
  EdgeWorkflowStatePayload,
  ParsedWorkflowSignal,
} from './_workflow/types';

export {
  GITHUB_REPO,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_SIGNAL_LABEL,
  WORKFLOW_SIGNAL_TITLE_PREFIX,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
} from './_workflow/types';

export {
  DEFAULT_EDGE_WORKFLOW_STATE,
  normalizeRoleId,
  normalizeRoleTaskStage,
  getDefaultRoleStageProgress,
  normalizeRoleProgress,
  getRoleStageLabel,
  applyHandoffTransition,
  applyGitHubRoleFallback,
  mergeGatewayTelemetry,
  normalizeAndSynthesizeGatewayTelemetry,
} from './_workflow/roles';

export {
  sanitizeShortText,
  sanitizeGitHubHandle,
  normalizeSignalTtlMinutes,
  extractSignalFromMarkdown,
  isTrustedPullRequest,
  isTrustedWorkflowRun,
  isTrustedSignalAuthor,
} from './_workflow/signalParser';

const USER_AGENT =
  'sloop-workflow-edge/1.0 (+https://github.com/Clara-rgb-bit/sloop)';
const LIVE_CACHE_CONTROL =
  'public, max-age=20, s-maxage=45, stale-while-revalidate=60';
const FALLBACK_CACHE_CONTROL = 'public, max-age=15, s-maxage=30';
const WORKFLOW_COMMENTS_PER_PAGE = 100;
const MAX_COMMENT_PAGES_TO_SCAN = 1;
const MAX_UPSTREAM_ETAG_ENTRIES = 64;

interface CommentFetchBudget {
  remainingCommentPages: number;
}

interface InternalWorkflowOutcome {
  status: number;
  bodyText: string;
  cacheControl: string;
  etag: string;
}

interface UpstreamEtagEntry {
  etag: string;
  data: unknown;
}

let workflowWriteGeneration = 0;
const upstreamEtagCache = new Map<string, UpstreamEtagEntry>();

function invalidateUpstreamEtagCache(
  options: { includeClosedIssues?: boolean } = {},
): void {
  const { includeClosedIssues = false } = options;
  if (includeClosedIssues) {
    upstreamEtagCache.clear();
    return;
  }
  for (const key of upstreamEtagCache.keys()) {
    const separatorIndex = key.indexOf('|');
    const url = separatorIndex >= 0 ? key.slice(separatorIndex + 1) : key;
    if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
      continue;
    }
    upstreamEtagCache.delete(key);
  }
}

export function resetWorkflowEdgeCachesForTests(): void {
  workflowWriteGeneration = 0;
  upstreamEtagCache.clear();
  resetGitHubSnapshotCachesForTests();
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
  if (upstreamEtagCache.has(key)) {
    upstreamEtagCache.delete(key);
  }
  upstreamEtagCache.set(key, { etag, data });
  while (upstreamEtagCache.size > MAX_UPSTREAM_ETAG_ENTRIES) {
    const oldestKey = upstreamEtagCache.keys().next().value;
    if (oldestKey === undefined) break;
    upstreamEtagCache.delete(oldestKey);
  }
}

function computeDeterministicEtag(bodyText: string): string {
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
  return `"wf-${hex1}${hex2}-${bodyText.length}"`;
}

function stripWeakPrefix(etag: string): string {
  const trimmed = etag.trim();
  return trimmed.startsWith('W/') || trimmed.startsWith('w/')
    ? trimmed.slice(2).trim()
    : trimmed;
}

function matchesIfNoneMatch(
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

function buildNotModifiedResponse(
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

function buildWorkflowResponseFromOutcome(
  outcome: InternalWorkflowOutcome,
  ifNoneMatch: string | null,
): Response {
  if (matchesIfNoneMatch(ifNoneMatch, outcome.etag)) {
    return buildNotModifiedResponse(outcome.etag, outcome.cacheControl);
  }
  return new Response(outcome.bodyText, {
    status: outcome.status,
    headers: {
      ...API_SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': outcome.cacheControl,
      ETag: outcome.etag,
    },
  });
}

function getDefaultEdgeCache(): Cache | null {
  const cacheStorage = (globalThis as { caches?: CloudflareCacheStorage })
    .caches;
  return cacheStorage?.default ?? null;
}

function buildCanonicalCacheKey(requestUrl: string): Request {
  const url = new URL(requestUrl);
  url.pathname = '/api/workflow';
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
  const trimmed = token?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

function createAbortSignal(timeoutMs = 8000): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
}

async function fetchJsonSafe<T>(
  url: string,
  headers: Record<string, string>,
): Promise<T | null> {
  try {
    const etagKey = getUpstreamEtagKey(url, headers);
    const cached = upstreamEtagCache.get(etagKey);
    const requestHeaders = cached
      ? { ...headers, 'If-None-Match': cached.etag }
      : headers;
    const signal = createAbortSignal(8000);
    const res = await fetch(
      url,
      signal ? { headers: requestHeaders, signal } : { headers: requestHeaders },
    );
    if (res.status === 304 && cached) {
      return cached.data as T;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    const responseEtag = res.headers?.get('etag')?.trim();
    if (responseEtag) {
      setUpstreamEtagEntry(etagKey, responseEtag, data);
    }
    return data;
  } catch {
    return null;
  }
}

async function fetchTrustedSignalComments(
  issue: RawGitHubIssue,
  headers: Record<string, string>,
  budget?: CommentFetchBudget,
): Promise<RawGitHubIssueComment[] | null> {
  if (typeof issue.number !== 'number') {
    return null;
  }
  const commentCount =
    typeof issue.comments === 'number' ? issue.comments : 0;
  if (commentCount <= 0) {
    return null;
  }
  if (budget && budget.remainingCommentPages <= 0) {
    return null;
  }

  const lastPage = Math.max(
    1,
    Math.ceil(commentCount / WORKFLOW_COMMENTS_PER_PAGE),
  );
  const minPage = Math.max(1, lastPage - MAX_COMMENT_PAGES_TO_SCAN + 1);
  const buildCommentsUrl = (page: number): string =>
    `${GITHUB_API_BASE}/issues/${issue.number}/comments?per_page=${WORKFLOW_COMMENTS_PER_PAGE}&page=${page}`;

  if (budget) {
    budget.remainingCommentPages -= 1;
  }
  const lastPageComments = await fetchJsonSafe<RawGitHubIssueComment[]>(
    buildCommentsUrl(lastPage),
    headers,
  );
  if (!Array.isArray(lastPageComments)) {
    return null;
  }

  let comments: RawGitHubIssueComment[] | null =
    lastPageComments.length > 0 ? lastPageComments : null;
  if (hasValidTrustedSignalComment(lastPageComments) || lastPage <= minPage) {
    return comments;
  }

  const remainingPages: number[] = [];
  for (let page = lastPage - 1; page >= minPage; page -= 1) {
    if (budget && budget.remainingCommentPages <= 0) {
      break;
    }
    if (budget) {
      budget.remainingCommentPages -= 1;
    }
    remainingPages.push(page);
  }
  if (remainingPages.length === 0) {
    return comments;
  }

  const fetchedPages = await Promise.all(
    remainingPages.map((page) =>
      fetchJsonSafe<RawGitHubIssueComment[]>(buildCommentsUrl(page), headers),
    ),
  );

  for (const pageComments of fetchedPages) {
    if (!Array.isArray(pageComments)) {
      break;
    }
    if (comments === null && pageComments.length > 0) {
      comments = pageComments;
    }
    if (hasValidTrustedSignalComment(pageComments)) {
      return pageComments;
    }
  }

  return comments;
}

async function fetchLatestPrePrSignalRaw(
  headers: Record<string, string>,
  budget?: CommentFetchBudget,
): Promise<{
  issue: RawGitHubIssue;
  comments: RawGitHubIssueComment[] | null;
} | null> {
  const [labeledIssues, fallbackIssues] = await Promise.all([
    fetchJsonSafe<RawGitHubIssue[]>(WORKFLOW_GITHUB_SIGNAL_ISSUES_URL, headers),
    fetchJsonSafe<RawGitHubIssue[]>(
      WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
      headers,
    ),
  ]);

  const matchedIssue =
    selectPrioritizedSignalIssue(labeledIssues) ??
    selectPrioritizedSignalIssue(fallbackIssues);

  if (!matchedIssue || typeof matchedIssue.number !== 'number') {
    return null;
  }

  const comments = await fetchTrustedSignalComments(matchedIssue, headers, budget);
  return { issue: matchedIssue, comments };
}

const MAX_CLOSED_GATEWAY_ISSUES_TO_SCAN = 10;

function hasCompleteGatewayTelemetry(
  gateway: EdgeGatewayTelemetry | null | undefined,
): boolean {
  return Boolean(gateway?.wcag && gateway?.security);
}

function hasFullGatewayMetrics(
  gateway: EdgeGatewayTelemetry | null | undefined,
): boolean {
  return Boolean(
    gateway?.wcag &&
      gateway?.security &&
      typeof gateway.wcag.complianceRate === 'number' &&
      typeof gateway.security.blockingAlerts === 'number' &&
      gateway.loops?.perf,
  );
}

function collectGatewayWarnings(
  gateway: EdgeGatewayTelemetry | undefined,
): string[] {
  if (!gateway) return [];
  const warnings: string[] = [];
  if (gateway.wcag && typeof gateway.wcag.complianceRate !== 'number') {
    warnings.push(
      'gateway.wcag.complianceRate omitted; preserving prior rate or falling back to status label.',
    );
  }
  if (gateway.security && typeof gateway.security.blockingAlerts !== 'number') {
    warnings.push(
      'gateway.security.blockingAlerts omitted; preserving prior count or falling back to status label.',
    );
  }
  if (!gateway.loops?.perf) {
    warnings.push(
      'gateway.loops.perf omitted; performance loop pill will preserve prior telemetry or stay 待同步.',
    );
  }
  return warnings;
}

function resolveEffectiveGateway(
  liveGateway: EdgeGatewayTelemetry | null | undefined,
  fallbackGateway: EdgeGatewayTelemetry | null | undefined,
  effectiveIso: string,
  nowMs: number = Date.now(),
): EdgeGatewayTelemetry | null {
  const freshFallback = pruneStaleGatewayTelemetry(
    fallbackGateway,
    nowMs,
    MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS,
  );
  if (liveGateway && freshFallback) {
    return mergeGatewayTelemetry(
      freshFallback,
      liveGateway,
      liveGateway.updatedAt ?? effectiveIso,
      { maxAgeMs: MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS, nowMs },
    );
  }
  return liveGateway ?? freshFallback ?? null;
}

interface ClosedSignalFallbackResult {
  gateway: EdgeGatewayTelemetry | null;
  queuedTasks: EdgeQueuedTaskItem[] | null;
}

async function fetchLatestClosedSignalFallback(
  headers: Record<string, string>,
  nowMs: number = Date.now(),
  budget?: CommentFetchBudget,
  options: {
    isGatewayComplete?: (gateway: EdgeGatewayTelemetry | null | undefined) => boolean;
    includeQueuedTasks?: boolean;
    hasActiveOpenPull?: boolean;
    prefetchedClosedIssues?: RawGitHubIssue[] | null;
    commentsCache?: Map<number, RawGitHubIssueComment[] | null>;
  } = {},
): Promise<ClosedSignalFallbackResult> {
  const {
    isGatewayComplete = hasFullGatewayMetrics,
    includeQueuedTasks = false,
    hasActiveOpenPull = false,
    prefetchedClosedIssues,
    commentsCache,
  } = options;
  const closedIssues =
    prefetchedClosedIssues !== undefined
      ? prefetchedClosedIssues
      : await fetchJsonSafe<RawGitHubIssue[]>(
          WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
          headers,
        );
  if (!Array.isArray(closedIssues) || closedIssues.length === 0) {
    return { gateway: null, queuedTasks: null };
  }

  let scanned = 0;
  let accumulatedGateway: EdgeGatewayTelemetry | null = null;
  let recoveredQueuedTasks: EdgeQueuedTaskItem[] | null = null;
  for (const issue of closedIssues) {
    if (scanned >= MAX_CLOSED_GATEWAY_ISSUES_TO_SCAN) {
      break;
    }
    if (
      typeof issue.number !== 'number' ||
      issue.state !== 'closed' ||
      issue.pull_request !== undefined ||
      !isTrustedSignalAuthor(issue)
    ) {
      continue;
    }
    scanned += 1;

    // Read canonical signal from the closed issue body first before spending comment budget
    let parsed = resolveSignalFromIssueAndComments(issue, null, nowMs, {
      hasActiveOpenPull,
    });
    if (!parsed?.gateway && !(includeQueuedTasks && parsed?.queuedTasks?.length)) {
      const comments =
        commentsCache && commentsCache.has(issue.number)
          ? commentsCache.get(issue.number) ?? null
          : await fetchTrustedSignalComments(issue, headers, budget);
      if (commentsCache && !commentsCache.has(issue.number)) {
        commentsCache.set(issue.number, comments);
      }
      if (comments) {
        parsed = resolveSignalFromIssueAndComments(issue, comments, nowMs, {
          hasActiveOpenPull,
        });
      }
    }

    if (
      includeQueuedTasks &&
      recoveredQueuedTasks === null &&
      parsed?.queuedTasks &&
      parsed.queuedTasks.length > 0
    ) {
      recoveredQueuedTasks = parsed.queuedTasks;
    }

    if (parsed?.gateway) {
      const freshGateway = pruneStaleGatewayTelemetry(
        parsed.gateway,
        nowMs,
        MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS,
      );
      if (freshGateway) {
        accumulatedGateway = accumulatedGateway
          ? mergeGatewayTelemetry(
              freshGateway,
              accumulatedGateway,
              accumulatedGateway.updatedAt,
              { maxAgeMs: MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS, nowMs },
            )
          : freshGateway;
      }
    }

    const gatewayDone = isGatewayComplete(accumulatedGateway);
    const queueDone = !includeQueuedTasks || recoveredQueuedTasks !== null;
    if (gatewayDone && queueDone) {
      return { gateway: accumulatedGateway, queuedTasks: recoveredQueuedTasks };
    }
  }

  return { gateway: accumulatedGateway, queuedTasks: recoveredQueuedTasks };
}

async function fetchLatestClosedGatewayFallback(
  headers: Record<string, string>,
  nowMs: number = Date.now(),
  budget?: CommentFetchBudget,
  isComplete: (gateway: EdgeGatewayTelemetry | null | undefined) => boolean = hasCompleteGatewayTelemetry,
  prefetchedClosedIssues?: RawGitHubIssue[] | null,
): Promise<EdgeGatewayTelemetry | null> {
  const result = await fetchLatestClosedSignalFallback(headers, nowMs, budget, {
    isGatewayComplete: isComplete,
    includeQueuedTasks: false,
    prefetchedClosedIssues,
  });
  return result.gateway;
}

function buildPrePrSignalPayload(
  signal: ParsedWorkflowSignal & { stage: PrePrWorkflowStageId },
  recentCommit: EdgeWorkflowCommit | null,
  syncedAtIso: string,
  roles?: Record<string, EdgeRoleTaskState>,
  fallbackGateway: EdgeGatewayTelemetry | null = null,
  fallbackQueuedTasks: EdgeQueuedTaskItem[] | null = null,
  nowMs: number = Date.now(),
): EdgeWorkflowStatePayload {
  const meta = STAGE_METADATA[signal.stage];
  const rolesByStage: Record<PrePrWorkflowStageId, string[]> = {
    intake_translate: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    pm_analysis: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
    dev_dispatch: ['bJ12_be9kYk', 'KLtMgzvhtP8', 'nOMWV1Hacco'],
  };
  const activeRoles = rolesByStage[signal.stage];
  const requirementTitle =
    signal.task || signal.summary || signal.issueTitle || meta.label;
  const activeTaskSummary =
    signal.summary || signal.task || signal.issueTitle || meta.label;
  const requesterSegment = signal.requestedBy ? `（@${signal.requestedBy}）` : '';

  const broadcastByStage: Record<PrePrWorkflowStageId, string> = {
    intake_translate: `Clara 已接单转译${requesterSegment} · ${activeTaskSummary}`,
    pm_analysis: `产品经理正在拆解需求${requesterSegment} · ${activeTaskSummary}`,
    dev_dispatch: `研发主管正在派发与协同开发${requesterSegment} · ${activeTaskSummary}`,
  };

  const effectiveGateway = resolveEffectiveGateway(
    signal.gateway,
    fallbackGateway,
    signal.updatedAt,
    nowMs,
  );

  const canonicalRequirementId =
    signal.taskId || `ISSUE #${signal.issueNumber}`;

  return {
    requirementId: canonicalRequirementId,
    requirementTitle,
    stage: signal.stage,
    lifecyclePhase: meta.lifecyclePhase,
    stageLabel: meta.label,
    activeDepartment: meta.defaultDepartment,
    activeRoles,
    activeOwners: resolveOwners(activeRoles),
    activeTaskSummary,
    broadcast: broadcastByStage[signal.stage],
    updatedAt: signal.updatedAt,
    lastSyncedAt: syncedAtIso,
    prNumber: null,
    runId: null,
    ciStatus: 'idle',
    source: 'live_github',
    recentCommit,
    signalMeta: {
      issueNumber: signal.issueNumber,
      task: signal.task,
      summary: signal.summary,
      requestedBy: signal.requestedBy,
      ttlMinutes: signal.ttlMinutes,
      expiresAt: signal.expiresAt,
    },
    ...(roles && Object.keys(roles).length > 0 ? { roles } : {}),
    ...(signal.lastHandoff ? { lastHandoff: signal.lastHandoff } : {}),
    ...(effectiveGateway ? { gateway: effectiveGateway } : {}),
    queuedTasks: signal.queuedTasks ?? fallbackQueuedTasks ?? [],
  };
}

function parseLatestCommit(rawCommits: RawGitHubCommit[] | null): EdgeWorkflowCommit | null {
  if (!Array.isArray(rawCommits) || rawCommits.length === 0) return null;
  const first = rawCommits[0];
  if (typeof first?.sha !== 'string' || !first.sha.trim()) return null;
  const fullMessage =
    typeof first.commit?.message === 'string' ? first.commit.message : '';
  const subject = fullMessage.split('\n')[0]?.trim() || 'chore: update workspace';
  const author =
    (typeof first.author?.login === 'string' && first.author.login.trim()) ||
    (typeof first.commit?.author?.name === 'string' &&
      first.commit.author.name.trim()) ||
    'contributor';
  const date =
    typeof first.commit?.author?.date === 'string'
      ? first.commit.author.date
      : new Date().toISOString();

  return {
    shortSha: first.sha.slice(0, 7),
    message: subject,
    author,
    date,
  };
}

function attachExtendedTelemetry(
  payload: EdgeWorkflowStatePayload,
  roles: Record<string, EdgeRoleTaskState>,
  prePrSignal: ParsedWorkflowSignal | null,
  fallbackGateway: EdgeGatewayTelemetry | null = null,
  fallbackQueuedTasks: EdgeQueuedTaskItem[] | null = null,
  nowMs: number = Date.now(),
): EdgeWorkflowStatePayload {
  const effectiveGateway = resolveEffectiveGateway(
    prePrSignal?.gateway,
    fallbackGateway,
    prePrSignal?.updatedAt ?? payload.updatedAt,
    nowMs,
  );
  return {
    ...payload,
    ...(Object.keys(roles).length > 0 ? { roles } : {}),
    ...(prePrSignal?.lastHandoff ? { lastHandoff: prePrSignal.lastHandoff } : {}),
    ...(effectiveGateway ? { gateway: effectiveGateway } : {}),
    queuedTasks: prePrSignal?.queuedTasks ?? fallbackQueuedTasks ?? [],
  };
}

function normalizePullsForEngine(
  pulls: RawGitHubPull[],
  fallbackIso: string,
): SharedPullRequestInput[] {
  const normalized: SharedPullRequestInput[] = [];
  for (const pr of pulls) {
    if (typeof pr.number !== 'number' || typeof pr.title !== 'string') {
      continue;
    }
    const mergedAt = typeof pr.merged_at === 'string' ? pr.merged_at : null;
    const state: SharedPullRequestInput['state'] = mergedAt
      ? 'MERGED'
      : pr.state === 'open'
        ? 'OPEN'
        : 'CLOSED';
    normalized.push({
      number: pr.number,
      title: sanitizeShortText(pr.title, MAX_TASK_LENGTH) ?? `PR #${pr.number}`,
      state,
      isDraft: Boolean(pr.draft),
      branch: typeof pr.head?.ref === 'string' ? pr.head.ref : '',
      updatedAt: typeof pr.updated_at === 'string' ? pr.updated_at : fallbackIso,
      mergedAt,
    });
  }
  return normalized;
}

function normalizeRunsForEngine(
  runs: RawGitHubRun[],
  fallbackIso: string,
): SharedWorkflowRunInput[] {
  const normalized: SharedWorkflowRunInput[] = [];
  for (const run of runs) {
    if (typeof run.id !== 'number') continue;
    const status = normalizeWorkflowRunStatus(run.status);
    const conclusion = normalizeWorkflowRunConclusion(run.status, run.conclusion);
    normalized.push({
      id: run.id,
      name: typeof run.name === 'string' ? run.name : 'CI',
      status,
      conclusion,
      branch: typeof run.head_branch === 'string' ? run.head_branch : '',
      updatedAt: typeof run.updated_at === 'string' ? run.updated_at : fallbackIso,
    });
  }
  return normalized;
}

function deriveEdgeWorkflowFromGitHub(
  pulls: RawGitHubPull[],
  runs: RawGitHubRun[],
  recentCommit: EdgeWorkflowCommit | null,
  syncedAtIso: string,
  prePrSignal: ParsedWorkflowSignal | null = null,
  nowMs: number = Date.now(),
  fallbackGateway: EdgeGatewayTelemetry | null = null,
  fallbackQueuedTasks: EdgeQueuedTaskItem[] | null = null,
): EdgeWorkflowStatePayload | null {
  const trustedPulls = pulls.filter(isTrustedPullRequest);
  const trustedRuns = runs.filter((run) =>
    isTrustedWorkflowRun(run, trustedPulls),
  );
  const freshPrePrSignal = isSignalFresh(prePrSignal, nowMs) ? prePrSignal : null;
  const coreResult = deriveCoreWorkflowFromGitHub({
    pulls: normalizePullsForEngine(trustedPulls, syncedAtIso),
    runs: normalizeRunsForEngine(trustedRuns, syncedAtIso),
    recentCommit,
    syncedAtIso,
    nowMs,
    prePrSignal: freshPrePrSignal
      ? {
          stage: freshPrePrSignal.stage,
          updatedAt: freshPrePrSignal.updatedAt,
          updatedAtMs: freshPrePrSignal.updatedAtMs,
          isFresh: true,
        }
      : null,
  });

  const skipMergedPrFallback =
    (coreResult.kind === 'use_pre_pr_signal' || coreResult.kind === 'none') &&
    Boolean(freshPrePrSignal);
  const resolvedRoles = applyGitHubRoleFallback(
    prePrSignal?.roles,
    trustedPulls,
    trustedRuns,
    nowMs,
    syncedAtIso,
    { skipMergedPrFallback },
  );

  if (coreResult.kind === 'use_pre_pr_signal' && freshPrePrSignal) {
    return buildPrePrSignalPayload(
      freshPrePrSignal,
      recentCommit,
      syncedAtIso,
      resolvedRoles,
      fallbackGateway,
      fallbackQueuedTasks,
      nowMs,
    );
  }

  if (coreResult.kind === 'derived') {
    return attachExtendedTelemetry(
      coreResult.payload,
      resolvedRoles,
      prePrSignal,
      fallbackGateway,
      fallbackQueuedTasks,
      nowMs,
    );
  }

  if (freshPrePrSignal) {
    return buildPrePrSignalPayload(
      freshPrePrSignal,
      recentCommit,
      syncedAtIso,
      resolvedRoles,
      fallbackGateway,
      fallbackQueuedTasks,
      nowMs,
    );
  }

  if (
    Object.keys(resolvedRoles).length > 0 ||
    prePrSignal?.gateway ||
    prePrSignal?.lastHandoff ||
    (prePrSignal?.queuedTasks && prePrSignal.queuedTasks.length > 0) ||
    (fallbackQueuedTasks && fallbackQueuedTasks.length > 0) ||
    fallbackGateway
  ) {
    const activeRoleStates = Object.values(resolvedRoles).filter(
      (r) => r.stage !== 'idle',
    );
    const activeLoopIds = activeRoleStates
      .map((r) => r.loopId)
      .filter((id): id is string => Boolean(id));
    const leadRole = activeRoleStates[0];
    return attachExtendedTelemetry(
      {
        requirementId: leadRole?.taskId ?? (prePrSignal ? `ISSUE #${prePrSignal.issueNumber}` : DEFAULT_EDGE_WORKFLOW_STATE.requirementId),
        requirementTitle:
          leadRole?.taskTitle ??
          prePrSignal?.task ??
          prePrSignal?.issueTitle ??
          DEFAULT_EDGE_WORKFLOW_STATE.requirementTitle,
        stage: leadRole?.stage === 'review' ? 'pr_review' : leadRole?.stage === 'ci' ? 'qa_ci' : 'dev_dispatch',
        lifecyclePhase: activeRoleStates.length > 0 ? 'working' : 'idle',
        stageLabel: leadRole?.stageLabel ?? STAGE_METADATA.dev_dispatch.label,
        activeDepartment: activeRoleStates.length > 0 ? '多角色协同执行中' : '全员茶歇待机',
        activeRoles: activeLoopIds.length > 0 ? activeLoopIds : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles,
        activeOwners: resolveOwners(activeLoopIds.length > 0 ? activeLoopIds : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles),
        activeTaskSummary: leadRole?.statusText ?? '实时角色与门禁状态已同步',
        broadcast: leadRole
          ? `${ROLE_DISPLAY_NAMES[leadRole.roleId]} · ${leadRole.statusText}（${leadRole.progress}%）`
          : 'Clara 已同步最新门禁与团队状态',
        updatedAt: prePrSignal?.updatedAt ?? fallbackGateway?.updatedAt ?? syncedAtIso,
        lastSyncedAt: syncedAtIso,
        prNumber: leadRole?.prNumber ?? null,
        runId: null,
        ciStatus: 'idle',
        source: 'live_github',
        recentCommit,
      },
      resolvedRoles,
      prePrSignal,
      fallbackGateway,
      fallbackQueuedTasks,
      nowMs,
    );
  }

  return null;
}

function enrichFallbackSnapshot(
  raw: Record<string, unknown>,
  source: 'edge_asset' | 'default_fallback',
  syncedAtIso: string,
): EdgeWorkflowStatePayload {
  const candidateStage = raw.stage;
  const stage: EdgeWorkflowStageId =
    typeof candidateStage === 'string' &&
    Object.hasOwn(STAGE_METADATA, candidateStage)
      ? (candidateStage as EdgeWorkflowStageId)
      : DEFAULT_EDGE_WORKFLOW_STATE.stage;
  const meta = STAGE_METADATA[stage];
  const activeRoles = Array.isArray(raw.activeRoles)
    ? raw.activeRoles.filter((item): item is string => typeof item === 'string')
    : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles;
  const requirementId =
    typeof raw.requirementId === 'string' && raw.requirementId.trim()
      ? raw.requirementId.trim()
      : DEFAULT_EDGE_WORKFLOW_STATE.requirementId;
  const requirementTitle =
    typeof raw.requirementTitle === 'string' && raw.requirementTitle.trim()
      ? raw.requirementTitle.trim()
      : DEFAULT_EDGE_WORKFLOW_STATE.requirementTitle;
  const prNumber = typeof raw.prNumber === 'number' ? raw.prNumber : null;

  return {
    requirementId,
    requirementTitle,
    stage,
    lifecyclePhase: meta.lifecyclePhase,
    stageLabel: meta.label,
    activeDepartment:
      typeof raw.activeDepartment === 'string' && raw.activeDepartment.trim()
        ? raw.activeDepartment.trim()
        : meta.defaultDepartment,
    activeRoles,
    activeOwners: resolveOwners(activeRoles),
    activeTaskSummary:
      typeof raw.activeTaskSummary === 'string' && raw.activeTaskSummary.trim()
        ? raw.activeTaskSummary.trim()
        : prNumber
          ? `PR #${prNumber} · ${requirementTitle}`
          : `${requirementId} · ${requirementTitle}`,
    broadcast:
      typeof raw.broadcast === 'string' && raw.broadcast.trim()
        ? raw.broadcast.trim()
        : DEFAULT_EDGE_WORKFLOW_STATE.broadcast,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim()
        : DEFAULT_EDGE_WORKFLOW_STATE.updatedAt,
    lastSyncedAt: syncedAtIso,
    prNumber,
    runId: typeof raw.runId === 'number' ? raw.runId : null,
    ciStatus:
      raw.ciStatus === 'passing' ||
      raw.ciStatus === 'running' ||
      raw.ciStatus === 'failing' ||
      raw.ciStatus === 'idle'
        ? raw.ciStatus
        : 'passing',
    source,
    recentCommit: null,
    queuedTasks: normalizeQueuedTasks(raw.queuedTasks ?? raw.scheduledQueue),
  };
}

async function computeWorkflowGetOutcome(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<InternalWorkflowOutcome> {
  const nowMs = Date.now();
  const syncedAtIso = new Date(nowMs).toISOString();
  const headers = buildGitHubHeaders(context.env?.GITHUB_TOKEN);

  const commentBudget: CommentFetchBudget = {
    remainingCommentPages: 1,
  };

  // Wave 1: launch shared GitHub snapshot, open signal query, and conditional closed-issues prefetch concurrently
  const snapshotPromise = getSharedGitHubSnapshot(context, {
    parsePayloadOnCacheHit: true,
  });
  const openSignalPromise = fetchLatestPrePrSignalRaw(headers, commentBudget);
  const closedIssuesPromise = fetchJsonSafe<RawGitHubIssue[]>(
    WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
    headers,
  ).catch(() => null);

  // Decouple closed-signal fallback comment fetches from snapshot completion so Wave 2 starts immediately
  const closedCommentsCache = new Map<number, RawGitHubIssueComment[] | null>();
  const signalPipelinePromise = Promise.all([
    openSignalPromise,
    closedIssuesPromise,
  ]).then(async ([openSignalRaw, prefetchedClosedIssues]) => {
    const previewSignal = openSignalRaw
      ? resolveSignalFromIssueAndComments(
          openSignalRaw.issue,
          openSignalRaw.comments,
          nowMs,
          { hasActiveOpenPull: false },
        )
      : null;

    const openIssueBodySignal = openSignalRaw
      ? extractSignalFromMarkdown(openSignalRaw.issue.body)
      : null;
    const openIssueExplicitlyClearedQueue = Boolean(
      previewSignal?.queuedTasksExplicitlyCleared ||
        (Array.isArray(openIssueBodySignal?.queuedTasks) &&
          openIssueBodySignal.queuedTasks.length === 0),
    );

    const needsClosedSignalFallback = !hasFullGatewayMetrics(
      previewSignal?.gateway,
    );
    const closedFallback = needsClosedSignalFallback
      ? await fetchLatestClosedSignalFallback(headers, nowMs, commentBudget, {
          isGatewayComplete: hasFullGatewayMetrics,
          includeQueuedTasks:
            !previewSignal?.queuedTasks?.length &&
            !openIssueExplicitlyClearedQueue,
          hasActiveOpenPull: false,
          prefetchedClosedIssues,
          commentsCache: closedCommentsCache,
        })
      : { gateway: null, queuedTasks: null };

    return {
      openSignalRaw,
      prefetchedClosedIssues,
      previewSignal,
      openIssueExplicitlyClearedQueue,
      needsClosedSignalFallback,
      closedFallback,
    };
  });

  const [snapshotResult, signalPipeline] = await Promise.all([
    snapshotPromise,
    signalPipelinePromise,
  ]);

  if (
    !snapshotResult.fromCache &&
    snapshotResult.response.body &&
    !snapshotResult.response.bodyUsed
  ) {
    void snapshotResult.response.body.cancel().catch(() => {
      // Ignore stream cancellation errors on unread snapshot responses
    });
  }

  const snapshotPayload = snapshotResult.ok ? snapshotResult.payload : null;
  const failedEndpoints = new Set(
    Array.isArray(snapshotPayload?.failedEndpoints)
      ? snapshotPayload.failedEndpoints
      : [],
  );

  const rawPulls =
    snapshotPayload && !failedEndpoints.has('pulls')
      ? (snapshotPayload.pulls as RawGitHubPull[])
      : null;
  const rawActions =
    snapshotPayload && !failedEndpoints.has('actions')
      ? (snapshotPayload.actions as { workflow_runs?: RawGitHubRun[] })
      : null;
  const rawCommits =
    snapshotPayload && !failedEndpoints.has('commits')
      ? (snapshotPayload.commits as RawGitHubCommit[])
      : null;

  const hasActiveOpenPull =
    Array.isArray(rawPulls) &&
    rawPulls.some(
      (pr) =>
        isTrustedPullRequest(pr) &&
        pr.state === 'open' &&
        !pr.merged_at,
    );

  // Re-evaluate pull-request-dependent queue TTL rules once snapshot pulls resolve (pure in-memory, 0 extra requests)
  const prePrSignal = hasActiveOpenPull
    ? signalPipeline.openSignalRaw
      ? resolveSignalFromIssueAndComments(
          signalPipeline.openSignalRaw.issue,
          signalPipeline.openSignalRaw.comments,
          nowMs,
          { hasActiveOpenPull: true },
        )
      : null
    : signalPipeline.previewSignal;

  const fallbackGateway = signalPipeline.closedFallback.gateway;
  let fallbackQueuedTasks = signalPipeline.closedFallback.queuedTasks;
  if (
    hasActiveOpenPull &&
    signalPipeline.needsClosedSignalFallback &&
    !prePrSignal?.queuedTasks?.length &&
    !signalPipeline.openIssueExplicitlyClearedQueue &&
    Array.isArray(signalPipeline.prefetchedClosedIssues)
  ) {
    const zeroBudget: CommentFetchBudget = { remainingCommentPages: 0 };
    const reevaluated = await fetchLatestClosedSignalFallback(
      headers,
      nowMs,
      zeroBudget,
      {
        isGatewayComplete: hasFullGatewayMetrics,
        includeQueuedTasks: true,
        hasActiveOpenPull: true,
        prefetchedClosedIssues: signalPipeline.prefetchedClosedIssues,
        commentsCache: closedCommentsCache,
      },
    );
    fallbackQueuedTasks = reevaluated.queuedTasks;
  }

  const recentCommit = parseLatestCommit(rawCommits);
  const isDegradedSnapshot =
    !snapshotPayload ||
    Boolean(snapshotPayload.partial) ||
    failedEndpoints.size > 0;

  if (
    Array.isArray(rawPulls) ||
    Array.isArray(rawActions?.workflow_runs) ||
    prePrSignal !== null
  ) {
    const livePayload = deriveEdgeWorkflowFromGitHub(
      Array.isArray(rawPulls) ? rawPulls : [],
      Array.isArray(rawActions?.workflow_runs) ? rawActions.workflow_runs : [],
      recentCommit,
      syncedAtIso,
      prePrSignal,
      nowMs,
      fallbackGateway,
      fallbackQueuedTasks,
    );
    if (livePayload) {
      const bodyText = JSON.stringify(livePayload);
      return {
        status: 200,
        bodyText,
        cacheControl: isDegradedSnapshot
          ? PARTIAL_CACHE_CONTROL
          : LIVE_CACHE_CONTROL,
        etag: computeDeterministicEtag(
          JSON.stringify({ ...livePayload, lastSyncedAt: '' }),
        ),
      };
    }
  }

  if (context.env?.ASSETS) {
    try {
      const assetUrl = new URL('/workflow-state.json', context.request.url);
      const assetResponse = await context.env.ASSETS.fetch(assetUrl.toString());
      if (assetResponse.ok) {
        const assetJson = (await assetResponse.json()) as Record<string, unknown>;
        const enriched = enrichFallbackSnapshot(
          assetJson,
          'edge_asset',
          syncedAtIso,
        );
        const bodyText = JSON.stringify(enriched);
        return {
          status: 200,
          bodyText,
          cacheControl: FALLBACK_CACHE_CONTROL,
          etag: computeDeterministicEtag(
            JSON.stringify({ ...enriched, lastSyncedAt: '' }),
          ),
        };
      }
    } catch {
      // Fall through to default edge workflow state
    }
  }

  const fallbackPayload: EdgeWorkflowStatePayload = {
    ...DEFAULT_EDGE_WORKFLOW_STATE,
    lastSyncedAt: syncedAtIso,
    recentCommit,
  };
  const bodyText = JSON.stringify(fallbackPayload);
  return {
    status: 200,
    bodyText,
    cacheControl: FALLBACK_CACHE_CONTROL,
    etag: computeDeterministicEtag(
      JSON.stringify({ ...fallbackPayload, lastSyncedAt: '' }),
    ),
  };
}

export async function onRequestGet(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const cache = getDefaultEdgeCache();
  const cacheKey = buildCanonicalCacheKey(context.request.url);
  const ifNoneMatch = context.request.headers.get('If-None-Match');

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const cachedEtag = cached.headers.get('ETag');
        if (cachedEtag && matchesIfNoneMatch(ifNoneMatch, cachedEtag)) {
          return buildNotModifiedResponse(
            cachedEtag,
            cached.headers.get('Cache-Control') ?? LIVE_CACHE_CONTROL,
          );
        }
        return cached;
      }
    } catch {
      // Ignore edge cache lookup errors
    }
  }

  const startGeneration = workflowWriteGeneration;
  const outcome = await computeWorkflowGetOutcome(context);
  const fullResponse = buildWorkflowResponseFromOutcome(outcome, null);

  if (cache && workflowWriteGeneration === startGeneration) {
    try {
      context.waitUntil(
        Promise.resolve(cache.put(cacheKey, fullResponse.clone())).catch(() => {
          // Ignore background edge cache storage errors
        }),
      );
    } catch {
      // Ignore edge cache storage errors
    }
  }

  if (matchesIfNoneMatch(ifNoneMatch, outcome.etag)) {
    return buildNotModifiedResponse(outcome.etag, outcome.cacheControl);
  }
  return fullResponse;
}

function noStoreJson(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

type StrictFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 502 | 503; message: string };

async function fetchJsonStrict<T>(
  url: string,
  headers: Record<string, string>,
): Promise<StrictFetchResult<T>> {
  try {
    const signal = createAbortSignal(8000);
    const res = await fetch(url, signal ? { headers, signal } : { headers });
    if (!res.ok) {
      const status: 502 | 503 =
        res.status === 429 || res.status === 503 ? 503 : 502;
      return {
        ok: false,
        status,
        message: `GitHub API returned HTTP ${res.status} while querying workflow-signal issues.`,
      };
    }
    try {
      const data = (await res.json()) as T;
      return { ok: true, data };
    } catch {
      return {
        ok: false,
        status: 502,
        message: 'Failed to parse GitHub API JSON response for workflow-signal issues.',
      };
    }
  } catch {
    return {
      ok: false,
      status: 502,
      message: 'Network error querying workflow-signal GitHub issues.',
    };
  }
}

type SignalIssueLookupResult =
  | { ok: true; issues: RawGitHubIssue[] }
  | { ok: false; status: 502 | 503; message: string };

function collectTrustedSignalIssues(
  issues: RawGitHubIssue[],
  requireTitlePrefix: boolean,
): RawGitHubIssue[] {
  const matched: RawGitHubIssue[] = [];
  const seen = new Set<number>();
  for (const issue of issues) {
    if (
      typeof issue.number !== 'number' ||
      seen.has(issue.number) ||
      issue.state !== 'open' ||
      issue.pull_request !== undefined ||
      !isTrustedSignalAuthor(issue)
    ) {
      continue;
    }
    const matches = requireTitlePrefix
      ? hasSignalLabel(issue) || hasSignalTitlePrefix(issue)
      : hasSignalLabel(issue);
    if (matches) {
      seen.add(issue.number);
      matched.push(issue);
    }
  }
  return matched;
}

async function findOpenSignalIssues(
  headers: Record<string, string>,
): Promise<SignalIssueLookupResult> {
  const [labeledRes, fallbackRes] = await Promise.all([
    fetchJsonStrict<RawGitHubIssue[]>(
      WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
      headers,
    ),
    fetchJsonStrict<RawGitHubIssue[]>(
      WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
      headers,
    ),
  ]);

  if (!labeledRes.ok) {
    return labeledRes;
  }
  if (!Array.isArray(labeledRes.data)) {
    return {
      ok: false,
      status: 502,
      message: 'Unexpected non-array response querying workflow-signal issues.',
    };
  }

  const labeledMatches = collectTrustedSignalIssues(labeledRes.data, true);
  if (labeledMatches.length > 0) {
    if (fallbackRes.ok && Array.isArray(fallbackRes.data)) {
      const seen = new Set<number>(
        labeledMatches
          .map((issue) => issue.number)
          .filter((num): num is number => typeof num === 'number'),
      );
      const fallbackMatches = collectTrustedSignalIssues(
        fallbackRes.data,
        true,
      ).filter(
        (issue) => typeof issue.number === 'number' && !seen.has(issue.number),
      );
      return { ok: true, issues: [...labeledMatches, ...fallbackMatches] };
    }
    return { ok: true, issues: labeledMatches };
  }

  if (labeledRes.data.length === 0) {
    if (!fallbackRes.ok) {
      return fallbackRes;
    }
    if (!Array.isArray(fallbackRes.data)) {
      return {
        ok: false,
        status: 502,
        message: 'Unexpected non-array response querying fallback open issues.',
      };
    }
    const fallbackMatches = collectTrustedSignalIssues(fallbackRes.data, true);
    return { ok: true, issues: fallbackMatches };
  }

  if (fallbackRes.ok && Array.isArray(fallbackRes.data)) {
    const fallbackMatches = collectTrustedSignalIssues(fallbackRes.data, true);
    return { ok: true, issues: fallbackMatches };
  }

  return { ok: true, issues: [] };
}

export async function onRequestPost(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const secret = context.env?.WORKFLOW_SIGNAL_SECRET?.trim();
  const githubToken = context.env?.GITHUB_TOKEN?.trim();

  if (!secret || !githubToken) {
    return noStoreJson(
      {
        error: 'service_unavailable',
        message:
          'Workflow signal write endpoint is not configured (WORKFLOW_SIGNAL_SECRET and GITHUB_TOKEN are required).',
      },
      503,
    );
  }

  const bearer = extractBearerToken(
    context.request.headers.get('Authorization'),
  );
  if (!bearer || !timingSafeEqualString(bearer, secret)) {
    return noStoreJson(
      {
        error: 'unauthorized',
        message: 'Missing or invalid Bearer token.',
      },
      401,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await context.request.json();
  } catch {
    return noStoreJson(
      {
        error: 'invalid_json',
        message: 'Request body must be valid JSON.',
      },
      400,
    );
  }

  const validation = validateWritePayload(rawBody);
  if (!validation.ok) {
    return noStoreJson(
      {
        error: 'invalid_payload',
        message: validation.error,
      },
      400,
    );
  }

  const payload = validation.value;
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const ghHeaders = {
    ...buildGitHubHeaders(githubToken),
    'Content-Type': 'application/json',
  };

  const isPureIdleClose =
    payload.stage === 'idle' &&
    !payload.roles &&
    !payload.handoff &&
    !payload.gateway &&
    payload.queuedTasks === undefined;
  const shouldPrefetchClosedGateway =
    !isPureIdleClose && !hasFullGatewayMetrics(payload.gateway);

  const closedGatewayPrefetchPromise: Promise<EdgeGatewayTelemetry | null> =
    shouldPrefetchClosedGateway
      ? fetchLatestClosedGatewayFallback(
          ghHeaders,
          nowMs,
          { remainingCommentPages: 1 },
          hasFullGatewayMetrics,
        ).catch(() => null)
      : Promise.resolve(null);

  let closedGatewayPrefetchHandled = !shouldPrefetchClosedGateway;
  const settleClosedGatewayPrefetch = (): void => {
    if (closedGatewayPrefetchHandled) return;
    closedGatewayPrefetchHandled = true;
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(closedGatewayPrefetchPromise);
    } else {
      void closedGatewayPrefetchPromise;
    }
  };

  try {
  const lookupResult = await findOpenSignalIssues(ghHeaders);
  if (!lookupResult.ok) {
    settleClosedGatewayPrefetch();
    return noStoreJson(
      {
        error:
          lookupResult.status === 503
            ? 'service_unavailable'
            : 'upstream_error',
        message: lookupResult.message,
      },
      lookupResult.status,
    );
  }
  const openSignalIssues = lookupResult.issues;
  const existingIssue = selectPrioritizedSignalIssue(openSignalIssues);

  const cache = getDefaultEdgeCache();
  const cacheKey = buildCanonicalCacheKey(context.request.url);
  const invalidateCache = async (
    options: { includeClosedIssues?: boolean } = {},
  ): Promise<void> => {
    workflowWriteGeneration += 1;
    invalidateUpstreamEtagCache(options);
    if (!cache || typeof cache.delete !== 'function') return;
    try {
      const deletePromise = Promise.resolve(cache.delete(cacheKey)).catch(() => {
        // Ignore cache invalidation errors so successful GitHub writes still return 200/201
      });
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(deletePromise);
      }
      await deletePromise;
    } catch {
      // Ignore cache invalidation errors so successful GitHub writes still return 200/201
    }
  };

  const lockSignalIssueBestEffort = async (
    issueNumber: number,
  ): Promise<void> => {
    try {
      const lockSignal = createAbortSignal(4000);
      await fetch(`${GITHUB_API_BASE}/issues/${issueNumber}/lock`, {
        method: 'PUT',
        headers: ghHeaders,
        body: JSON.stringify({ lock_reason: 'off-topic' }),
        ...(lockSignal ? { signal: lockSignal } : {}),
      });
    } catch {
      // Best-effort lock; never fail a successful workflow signal write
    }
  };

  const closeDuplicateIssueBestEffort = async (
    dup: RawGitHubIssue & { number: number },
  ): Promise<void> => {
    try {
      const dupSignal = createAbortSignal(4000);
      await fetch(`${GITHUB_API_BASE}/issues/${dup.number}`, {
        method: 'PATCH',
        headers: ghHeaders,
        body: JSON.stringify({
          state: 'closed',
          labels: buildPreservedSignalLabels(dup),
        }),
        ...(dupSignal ? { signal: dupSignal } : {}),
      });
    } catch {
      // Best-effort duplicate cleanup
    }
  };

  const runBestEffortPostWriteCleanup = async (
    tasks: Array<() => Promise<unknown>>,
  ): Promise<void> => {
    if (tasks.length === 0) return;
    const cleanupPromise = Promise.allSettled(
      tasks.map((task) => {
        try {
          return Promise.resolve(task());
        } catch (err) {
          return Promise.reject(err);
        }
      }),
    ).then(() => undefined);
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(cleanupPromise);
    } else {
      await cleanupPromise;
    }
  };

  if (isPureIdleClose) {
    const issuesToClose = openSignalIssues.filter(
      (issue): issue is RawGitHubIssue & { number: number } =>
        typeof issue.number === 'number',
    );
    if (issuesToClose.length === 0) {
      await invalidateCache({ includeClosedIssues: false });
      return noStoreJson(
        {
          ok: true,
          action: 'noop',
          stage: 'idle',
          issueNumber: null,
          closedIssueNumbers: [],
        },
        200,
      );
    }

    try {
      const closeResults = await Promise.all(
        issuesToClose.map(async (issue) => {
          let parsedIssue = resolveSignalFromIssueAndComments(
            issue,
            null,
            nowMs,
          );
          if (!parsedIssue?.gateway) {
            const issueComments = await fetchTrustedSignalComments(
              issue,
              ghHeaders,
            );
            if (issueComments) {
              parsedIssue =
                resolveSignalFromIssueAndComments(issue, issueComments, nowMs) ??
                parsedIssue;
            }
          }
          const preservedGateway = parsedIssue?.gateway ?? undefined;

          const signal = createAbortSignal(8000);
          const patchRes = await fetch(
            `${GITHUB_API_BASE}/issues/${issue.number}`,
            {
              method: 'PATCH',
              headers: ghHeaders,
              body: JSON.stringify({
                state: 'closed',
                labels: buildPreservedSignalLabels(issue),
                body: buildSignalIssueBody({
                  stage: 'idle',
                  updatedAt: nowIso,
                  ...(preservedGateway ? { gateway: preservedGateway } : {}),
                }),
              }),
              ...(signal ? { signal } : {}),
            },
          );
          return {
            issueNumber: issue.number,
            ok: patchRes.ok,
          };
        }),
      );
      const failedClose = closeResults.find((res) => !res.ok);
      if (failedClose) {
        return noStoreJson(
          {
            error: 'upstream_error',
            message: `Failed to close workflow-signal GitHub issue #${failedClose.issueNumber}.`,
          },
          502,
        );
      }
      const closedIssueNumbers = closeResults.map((res) => res.issueNumber);
      await invalidateCache({ includeClosedIssues: true });
      return noStoreJson(
        {
          ok: true,
          action: 'closed',
          stage: 'idle',
          issueNumber: closedIssueNumbers[0] ?? null,
          closedIssueNumbers,
        },
        200,
      );
    } catch {
      return noStoreJson(
        {
          error: 'upstream_error',
          message: 'Network error closing workflow-signal GitHub issue.',
        },
        502,
      );
    }
  }

  const existingComments = existingIssue
    ? await fetchTrustedSignalComments(existingIssue, ghHeaders)
    : null;
  const existingParsed = existingIssue
    ? resolveSignalFromIssueAndComments(existingIssue, existingComments, nowMs)
    : null;

  let mergedRoles: Record<string, EdgeRoleTaskState> = {
    ...(existingParsed?.roles ?? {}),
  };

  if (payload.roles) {
    for (const roleInput of Object.values(payload.roles)) {
      mergedRoles[roleInput.roleId] = buildRoleTaskState(
        roleInput,
        nowIso,
        nowMs,
        payload.ttlMinutes,
      );
    }
  }

  let handoffEvent: EdgeWorkflowHandoffEvent | undefined;
  if (payload.handoff) {
    const transitioned = applyHandoffTransition(
      mergedRoles,
      payload.handoff,
      nowIso,
      payload.handoff.ttlMinutes ?? payload.ttlMinutes,
    );
    mergedRoles = transitioned.roles;
    handoffEvent = transitioned.handoffEvent;
  }

  const provisionalGateway = payload.gateway
    ? mergeGatewayTelemetry(existingParsed?.gateway ?? null, payload.gateway, nowIso)
    : (existingParsed?.gateway ?? null);
  let persistedClosedGateway: EdgeGatewayTelemetry | null = null;
  if (!hasFullGatewayMetrics(provisionalGateway)) {
    closedGatewayPrefetchHandled = true;
    persistedClosedGateway = await closedGatewayPrefetchPromise;
  } else {
    settleClosedGatewayPrefetch();
  }
  const baseGateway =
    existingParsed?.gateway && persistedClosedGateway
      ? mergeGatewayTelemetry(
          persistedClosedGateway,
          existingParsed.gateway,
          existingParsed.gateway.updatedAt ?? nowIso,
        )
      : (existingParsed?.gateway ?? persistedClosedGateway ?? null);
  const rawMergedGateway = payload.gateway
    ? mergeGatewayTelemetry(baseGateway, payload.gateway, nowIso)
    : (baseGateway ?? undefined);
  const mergedGateway = rawMergedGateway
    ? normalizeAndSynthesizeGatewayTelemetry(rawMergedGateway, nowIso)
    : undefined;
  const warnings = collectGatewayWarnings(payload.gateway);

  const effectiveStage =
    payload.stage === 'idle'
      ? undefined
      : (payload.stage ?? existingParsed?.stage);

  const effectiveQueuedTasks =
    payload.queuedTasks !== undefined
      ? payload.queuedTasks
      : existingParsed?.queuedTasks;

  const signalRecord: Record<string, unknown> = {
    ...(effectiveStage ? { stage: effectiveStage } : {}),
    ...(payload.summary
      ? { summary: payload.summary }
      : existingParsed?.summary
        ? { summary: existingParsed.summary }
        : {}),
    ...(payload.taskId
      ? { taskId: payload.taskId }
      : existingParsed?.taskId
        ? { taskId: existingParsed.taskId }
        : {}),
    ...(payload.task
      ? { task: payload.task }
      : existingParsed?.task
        ? { task: existingParsed.task }
        : {}),
    ...(payload.requestedBy
      ? { requestedBy: payload.requestedBy }
      : existingParsed?.requestedBy
        ? { requestedBy: existingParsed.requestedBy }
        : {}),
    updatedAt: nowIso,
    ttlMinutes: payload.ttlMinutes,
    ...(Object.keys(mergedRoles).length > 0 ? { roles: mergedRoles } : {}),
    ...(handoffEvent ? { handoff: handoffEvent } : {}),
    ...(mergedGateway ? { gateway: mergedGateway } : {}),
    ...(Array.isArray(effectiveQueuedTasks)
      ? { queuedTasks: effectiveQueuedTasks }
      : {}),
  };
  const fallbackTitleSegment = effectiveStage
    ? STAGE_METADATA[effectiveStage].label
    : handoffEvent
      ? `${ROLE_DISPLAY_NAMES[handoffEvent.from]} → ${ROLE_DISPLAY_NAMES[handoffEvent.to]}`
      : mergedGateway
        ? 'Gateway Telemetry Sync'
        : effectiveQueuedTasks && effectiveQueuedTasks.length > 0
          ? 'Clara Scheduled Queue Sync'
          : 'Role Task Sync';
  const issueTitle = `${WORKFLOW_SIGNAL_TITLE_PREFIX} ${payload.task || payload.summary || fallbackTitleSegment}`;
  const issueBody = buildSignalIssueBody(signalRecord);

  try {
    const signal = createAbortSignal(8000);
    if (existingIssue && typeof existingIssue.number === 'number') {
      const patchRes = await fetch(
        `${GITHUB_API_BASE}/issues/${existingIssue.number}`,
        {
          method: 'PATCH',
          headers: ghHeaders,
          body: JSON.stringify({
            title: issueTitle,
            body: issueBody,
            state: 'open',
            labels: buildPreservedSignalLabels(existingIssue),
          }),
          ...(signal ? { signal } : {}),
        },
      );
      if (!patchRes.ok) {
        return noStoreJson(
          {
            error: 'upstream_error',
            message: 'Failed to update workflow-signal GitHub issue.',
          },
          502,
        );
      }
      const duplicateIssues = openSignalIssues.filter(
        (issue): issue is RawGitHubIssue & { number: number } =>
          typeof issue.number === 'number' &&
          issue.number !== existingIssue.number,
      );
      const cleanupTasks: Array<() => Promise<unknown>> = [];
      if (existingIssue.locked !== true) {
        const issueNumber = existingIssue.number;
        cleanupTasks.push(() => lockSignalIssueBestEffort(issueNumber));
      }
      for (const dup of duplicateIssues) {
        cleanupTasks.push(() => closeDuplicateIssueBestEffort(dup));
      }
      await invalidateCache({
        includeClosedIssues: duplicateIssues.length > 0,
      });
      await runBestEffortPostWriteCleanup(cleanupTasks);
      return noStoreJson(
        {
          ok: true,
          action: 'updated',
          issueNumber: existingIssue.number,
          signal: signalRecord,
          ...(warnings.length > 0 ? { warnings } : {}),
        },
        200,
      );
    }

    const createRes = await fetch(`${GITHUB_API_BASE}/issues`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels: [WORKFLOW_SIGNAL_LABEL],
      }),
      ...(signal ? { signal } : {}),
    });
    if (!createRes.ok) {
      return noStoreJson(
        {
          error: 'upstream_error',
          message: 'Failed to create workflow-signal GitHub issue.',
        },
        502,
      );
    }
    const created = (await createRes.json()) as RawGitHubIssue;
    const createdNumber =
      typeof created.number === 'number' ? created.number : null;
    await invalidateCache({ includeClosedIssues: false });
    if (createdNumber !== null) {
      await runBestEffortPostWriteCleanup([
        () => lockSignalIssueBestEffort(createdNumber),
      ]);
    }
    return noStoreJson(
      {
        ok: true,
        action: 'created',
        issueNumber: createdNumber,
        signal: signalRecord,
        ...(warnings.length > 0 ? { warnings } : {}),
      },
      201,
    );
  } catch {
    return noStoreJson(
      {
        error: 'upstream_error',
        message: 'Network error upserting workflow-signal GitHub issue.',
      },
      502,
    );
  }
  } finally {
    settleClosedGatewayPrefetch();
  }
}
