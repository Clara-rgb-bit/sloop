/**
 * Pure, runtime-agnostic workflow state derivation engine shared between
 * Cloudflare Pages Functions (`functions/api/workflow.ts`) and the Vite React
 * frontend (`src/services/workflowState.ts`).
 *
 * IMPORTANT: Uses only standard ES2022 APIs (zero DOM, React, or Worker globals)
 * so both `tsconfig.app.json` and `tsconfig.functions.json` compile cleanly.
 */
import {
  ROSTER_OWNER_LOOKUP,
  isForbiddenPrototypeKey,
  normalizeCanonicalRoleId,
  type RosterWorkflowOwner,
} from './loopRoster';
import {
  STAGE_METADATA,
  type PrePrWorkflowStageId,
  type QueuedTaskItem,
  type QueuedTaskPriority,
  type WorkflowCiStatus,
  type WorkflowCommitSummary,
  type WorkflowLifecyclePhase,
  type WorkflowStageId,
  type WorkflowStageMetadata,
} from './workflowContracts';

export { isForbiddenPrototypeKey };

export const MAX_QUEUED_TASKS = 12;
export const MAX_QUEUED_TASK_TITLE_LENGTH = 120;
export const MAX_QUEUED_TASK_ID_LENGTH = 48;
export const MAX_QUEUED_TASK_ROLE_LENGTH = 32;
export const MAX_QUEUED_TASK_STATUS_LENGTH = 24;

const VALID_QUEUED_TASK_PRIORITIES: ReadonlySet<string> = new Set<QueuedTaskPriority>([
  'P0',
  'P1',
  'P2',
  'P3',
]);

const CANONICAL_QUEUED_TASK_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'scheduled',
  'blocked',
  'next',
]);

export function sanitizeQueuedTaskText(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  let stripped = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      stripped += ' ';
    } else if (code !== 0x3c && code !== 0x3e && code !== 0x60) {
      stripped += value[i];
    }
  }
  const withoutSensitive = stripped
    .replace(/https?:\/\/(?:www\.)?github\.com\/\S+/gi, ' ')
    .replace(/\b(?:www\.)?github\.com\/\S+/gi, ' ')
    .replace(/\bClara-rgb-bit\/sloop\b/gi, ' ')
    .replace(/\b(?:tasks|intakes)\/[a-zA-Z0-9._:/-]+/gi, ' ')
    .replace(/\([\s·\-:：,，;；]*\)/g, ' ')
    .replace(/（[\s·\-:：,，;；]*）/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·\-:：,，;；]+|[\s·\-:：,，;；]+$/g, '')
    .trim();

  if (!withoutSensitive) return undefined;
  return withoutSensitive.length > maxLength
    ? `${withoutSensitive.slice(0, maxLength - 1).trimEnd()}…`
    : withoutSensitive;
}

export function normalizeQueuedTaskPriority(value: unknown): QueuedTaskPriority {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (VALID_QUEUED_TASK_PRIORITIES.has(upper)) {
      return upper as QueuedTaskPriority;
    }
  }
  return 'P2';
}

export function normalizeQueuedTaskRole(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const canonical = normalizeCanonicalRoleId(trimmed);
  if (canonical) {
    return canonical;
  }
  const cleaned = sanitizeQueuedTaskText(
    trimmed.replace(/保安/g, '前台'),
    MAX_QUEUED_TASK_ROLE_LENGTH,
  );
  if (!cleaned || isForbiddenPrototypeKey(cleaned)) return undefined;
  return cleaned;
}

export function normalizeQueuedTaskStatus(value: unknown): string {
  const cleaned = sanitizeQueuedTaskText(value, MAX_QUEUED_TASK_STATUS_LENGTH);
  if (!cleaned) return 'queued';
  const lower = cleaned.toLowerCase();
  if (CANONICAL_QUEUED_TASK_STATUSES.has(lower)) {
    return lower;
  }
  return cleaned;
}

export function normalizeQueuedTasks(raw: unknown): QueuedTaskItem[] {
  if (!Array.isArray(raw)) return [];
  const items: QueuedTaskItem[] = [];
  for (const entry of raw) {
    if (items.length >= MAX_QUEUED_TASKS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const rawTitle = Object.hasOwn(obj, 'title') ? obj.title : undefined;
    const title = sanitizeQueuedTaskText(rawTitle, MAX_QUEUED_TASK_TITLE_LENGTH);
    if (!title) continue;

    const rawId = Object.hasOwn(obj, 'id') ? obj.id : undefined;
    const id = sanitizeQueuedTaskText(rawId, MAX_QUEUED_TASK_ID_LENGTH);

    const rawRole = Object.hasOwn(obj, 'role')
      ? obj.role
      : Object.hasOwn(obj, 'owner')
        ? obj.owner
        : undefined;
    const role = normalizeQueuedTaskRole(rawRole);

    const rawPriority = Object.hasOwn(obj, 'priority') ? obj.priority : undefined;
    const priority = normalizeQueuedTaskPriority(rawPriority);

    const rawStatus = Object.hasOwn(obj, 'status') ? obj.status : undefined;
    const status = normalizeQueuedTaskStatus(rawStatus);

    items.push({
      ...(id ? { id } : {}),
      title,
      ...(role ? { role } : {}),
      priority,
      status,
    });
  }
  return items;
}

export const TRUSTED_GITHUB_REPO = 'Clara-rgb-bit/sloop';
const TRUSTED_REPO_FULL_NAME_LOWER = TRUSTED_GITHUB_REPO.toLowerCase();

export const SHARED_TRUSTED_AUTHOR_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);

export const SHARED_TRUSTED_AUTHOR_LOGINS: ReadonlySet<string> = new Set([
  TRUSTED_GITHUB_REPO.split('/')[0].toLowerCase(),
]);

export interface TrustCheckAuthorLike {
  user?: { login?: unknown } | null;
  author_association?: unknown;
}

export interface TrustCheckPullLike extends TrustCheckAuthorLike {
  head?: {
    ref?: unknown;
    sha?: unknown;
    repo?: { full_name?: unknown } | null;
  } | null;
}

export interface TrustCheckWorkflowRunLike {
  head_branch?: unknown;
  head_sha?: unknown;
  head_repository?: { full_name?: unknown } | null;
  event?: unknown;
  actor?: { login?: unknown } | null;
}

export function isTrustedGitHubAuthor(
  item: TrustCheckAuthorLike | null | undefined,
): boolean {
  if (!item) return false;
  if (typeof item.author_association === 'string') {
    const association = item.author_association.trim().toUpperCase();
    if (SHARED_TRUSTED_AUTHOR_ASSOCIATIONS.has(association)) {
      return true;
    }
  }
  if (typeof item.user?.login === 'string') {
    const login = item.user.login.trim().toLowerCase();
    if (SHARED_TRUSTED_AUTHOR_LOGINS.has(login)) {
      return true;
    }
  }
  return false;
}

export function isTrustedPullRequest(
  pr: TrustCheckPullLike | null | undefined,
): boolean {
  if (!pr) return false;
  if (typeof pr.head?.repo?.full_name === 'string') {
    if (
      pr.head.repo.full_name.trim().toLowerCase() ===
      TRUSTED_REPO_FULL_NAME_LOWER
    ) {
      return true;
    }
  }
  return isTrustedGitHubAuthor(pr);
}

export function isTrustedWorkflowRun(
  run: TrustCheckWorkflowRunLike | null | undefined,
  trustedPulls?: readonly TrustCheckPullLike[],
): boolean {
  if (!run) return false;

  const headRepoFullName =
    typeof run.head_repository?.full_name === 'string'
      ? run.head_repository.full_name.trim().toLowerCase()
      : '';
  const event =
    typeof run.event === 'string' ? run.event.trim().toLowerCase() : '';
  const isPullRequestEvent =
    event === 'pull_request' || event === 'pull_request_target';

  if (headRepoFullName) {
    if (headRepoFullName === TRUSTED_REPO_FULL_NAME_LOWER) {
      return true;
    }
    // Untrusted fork head_repository: reject fork pull_request runs;
    // only allow if explicitly matched to a trusted PR (e.g. maintainer fork PR)
    if (!isPullRequestEvent && Array.isArray(trustedPulls) && trustedPulls.length > 0) {
      const runBranch =
        typeof run.head_branch === 'string' ? run.head_branch.trim() : '';
      const runSha =
        typeof run.head_sha === 'string' ? run.head_sha.trim() : '';
      return trustedPulls.some((pr) => {
        if (!isTrustedPullRequest(pr)) return false;
        const prSha = typeof pr.head?.sha === 'string' ? pr.head.sha.trim() : '';
        if (runSha && prSha && runSha === prSha) return true;
        const prBranch =
          typeof pr.head?.ref === 'string' ? pr.head.ref.trim() : '';
        const prRepo =
          typeof pr.head?.repo?.full_name === 'string'
            ? pr.head.repo.full_name.trim().toLowerCase()
            : '';
        return Boolean(runBranch && prBranch && runBranch === prBranch && prRepo === headRepoFullName);
      });
    }
    return false;
  }

  if (isPullRequestEvent) {
    if (isTrustedGitHubAuthor({ user: run.actor ?? undefined })) {
      return true;
    }
    if (Array.isArray(trustedPulls) && trustedPulls.length > 0) {
      const runBranch =
        typeof run.head_branch === 'string' ? run.head_branch.trim() : '';
      if (runBranch) {
        return trustedPulls.some(
          (pr) =>
            isTrustedPullRequest(pr) &&
            typeof pr.head?.ref === 'string' &&
            pr.head.ref.trim() === runBranch,
        );
      }
    }
    return false;
  }

  return true;
}

export type SharedNormalizedRunConclusion =
  | 'success'
  | 'failure'
  | 'cancelled'
  | 'skipped'
  | 'in_progress'
  | 'queued'
  | 'neutral';

export function normalizeWorkflowRunStatus(status: unknown): string {
  if (typeof status !== 'string') return '';
  const normalized = status.trim().toLowerCase();
  if (normalized === 'waiting' || normalized === 'pending') {
    return 'queued';
  }
  return normalized;
}

export function normalizeWorkflowRunConclusion(
  status: unknown,
  conclusion: unknown,
): SharedNormalizedRunConclusion {
  const normalizedStatus = normalizeWorkflowRunStatus(status);
  if (normalizedStatus === 'in_progress') return 'in_progress';
  if (normalizedStatus === 'queued') return 'queued';

  const normalizedConclusion =
    typeof conclusion === 'string' ? conclusion.trim().toLowerCase() : '';
  switch (normalizedConclusion) {
    case 'success':
      return 'success';
    case 'failure':
    case 'timed_out':
    case 'action_required':
      return 'failure';
    case 'cancelled':
      return 'cancelled';
    case 'skipped':
      return 'skipped';
    case 'in_progress':
      return 'in_progress';
    case 'queued':
    case 'waiting':
    case 'pending':
      return 'queued';
    default:
      return 'neutral';
  }
}

function resolveWorkflowOwnersFromRoster(
  loopIds: readonly string[],
): RosterWorkflowOwner[] {
  const owners: RosterWorkflowOwner[] = [];
  for (const id of loopIds) {
    if (Object.hasOwn(ROSTER_OWNER_LOOKUP, id)) {
      owners.push(ROSTER_OWNER_LOOKUP[id]);
    }
  }
  return owners;
}

export type SharedWorkflowStageId = WorkflowStageId;

export type SharedPrePrStageId = PrePrWorkflowStageId;

export type SharedLifecyclePhaseId = WorkflowLifecyclePhase;

export type SharedCiStatus = WorkflowCiStatus;

export type SharedWorkflowCommit = WorkflowCommitSummary;

export interface SharedPullRequestInput {
  number: number;
  title: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft: boolean;
  branch: string;
  updatedAt: string;
  mergedAt?: string | null;
}

export interface SharedWorkflowRunInput {
  id: number;
  name: string;
  status: string;
  conclusion: string;
  branch: string;
  updatedAt: string;
}

export interface SharedPrePrSignalInput {
  stage: SharedPrePrStageId;
  updatedAt: string;
  updatedAtMs: number;
  isFresh: boolean;
}

export type SharedStageMeta = WorkflowStageMetadata;

export const SHARED_WORKFLOW_IDLE_SETTLE_MS = 15 * 60 * 1000;
export const SHARED_MAIN_RUN_RECENCY_MS = 72 * 60 * 60 * 1000;

export const SHARED_STAGE_METADATA: Record<SharedWorkflowStageId, SharedStageMeta> =
  STAGE_METADATA;

export interface DerivedCoreWorkflowPayload {
  requirementId: string;
  requirementTitle: string;
  stage: SharedWorkflowStageId;
  lifecyclePhase: SharedLifecyclePhaseId;
  stageLabel: string;
  activeDepartment: string;
  activeRoles: string[];
  activeOwners: RosterWorkflowOwner[];
  activeTaskSummary: string;
  broadcast: string;
  updatedAt: string;
  lastSyncedAt: string;
  prNumber: number | null;
  runId: number | null;
  ciStatus: SharedCiStatus;
  source: 'live_github';
  recentCommit: SharedWorkflowCommit | null;
  queuedTasks: QueuedTaskItem[];
}

export type CoreWorkflowDerivationResult =
  | { kind: 'derived'; payload: DerivedCoreWorkflowPayload }
  | { kind: 'use_pre_pr_signal' }
  | { kind: 'none' };

export function isDeployWorkflowName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('cloudflare pages') ||
    (lower.includes('deploy') && lower.includes('pages')) ||
    lower.includes('auto merge')
  );
}

const NON_MEANINGFUL_RUN_CONCLUSIONS = new Set([
  'skipped',
  'cancelled',
  'neutral',
]);

export function isWorkflowRunActive(
  run: Pick<SharedWorkflowRunInput, 'status' | 'conclusion'>,
): boolean {
  const normalizedStatus = normalizeWorkflowRunStatus(run.status);
  const normalizedConclusion =
    typeof run.conclusion === 'string'
      ? run.conclusion.trim().toLowerCase()
      : '';
  return (
    normalizedStatus === 'in_progress' ||
    normalizedStatus === 'queued' ||
    normalizedConclusion === 'in_progress' ||
    normalizedConclusion === 'queued' ||
    normalizedConclusion === 'waiting' ||
    normalizedConclusion === 'pending'
  );
}

export function isMeaningfulMainRun(
  run: Pick<SharedWorkflowRunInput, 'status' | 'conclusion'>,
): boolean {
  if (isWorkflowRunActive(run)) {
    return true;
  }
  const normalizedConclusion = run.conclusion.trim().toLowerCase();
  return !NON_MEANINGFUL_RUN_CONCLUSIONS.has(normalizedConclusion);
}

function isRecentTimestamp(iso: string, maxAgeMs: number, nowMs: number): boolean {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return nowMs - ts <= maxAgeMs;
}

export interface DeriveCoreWorkflowInput {
  pulls: SharedPullRequestInput[];
  runs: SharedWorkflowRunInput[];
  recentCommit: SharedWorkflowCommit | null;
  syncedAtIso: string;
  nowMs?: number;
  prePrSignal?: SharedPrePrSignalInput | null;
}

/**
 * Derives the canonical live workflow state from GitHub PRs, Actions runs,
 * latest commit, and an optional fresh pre-PR signal.
 */
export function deriveCoreWorkflowFromGitHub({
  pulls,
  runs,
  recentCommit,
  syncedAtIso,
  nowMs = Date.now(),
  prePrSignal = null,
}: DeriveCoreWorkflowInput): CoreWorkflowDerivationResult {
  const openPull = pulls.find((pr) => pr.state === 'OPEN');
  const runningRun = runs.find((run) => isWorkflowRunActive(run));

  if (openPull) {
    const updatedAt = openPull.updatedAt || syncedAtIso;
    const branchRun = runs.find((run) =>
      openPull.branch ? run.branch === openPull.branch : true,
    );
    const activeCiRun =
      runs.find(
        (run) =>
          isWorkflowRunActive(run) &&
          (openPull.branch ? run.branch === openPull.branch : true),
      ) ?? null;

    if (openPull.isDraft && !activeCiRun) {
      const roles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      return {
        kind: 'derived',
        payload: {
          requirementId: `PR #${openPull.number}`,
          requirementTitle: openPull.title,
          stage: 'dev_dispatch',
          lifecyclePhase: 'dispatch',
          stageLabel: SHARED_STAGE_METADATA.dev_dispatch.label,
          activeDepartment: '研发工程部',
          activeRoles: roles,
          activeOwners: resolveWorkflowOwnersFromRoster(roles),
          activeTaskSummary: `Draft PR #${openPull.number} · ${openPull.title}`,
          broadcast: `Clara 已同步 Draft PR #${openPull.number}（${openPull.title}）· 研发主管正在派发与协同编码`,
          updatedAt,
          lastSyncedAt: syncedAtIso,
          prNumber: openPull.number,
          runId: branchRun?.id ?? null,
          ciStatus: 'idle',
          source: 'live_github',
          recentCommit,
          queuedTasks: [],
        },
      };
    }

    if (activeCiRun) {
      const runName = activeCiRun.name || 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return {
        kind: 'derived',
        payload: {
          requirementId: `PR #${openPull.number}`,
          requirementTitle: openPull.title,
          stage: 'qa_ci',
          lifecyclePhase: 'working',
          stageLabel: SHARED_STAGE_METADATA.qa_ci.label,
          activeDepartment: '质量保障部',
          activeRoles: roles,
          activeOwners: resolveWorkflowOwnersFromRoster(roles),
          activeTaskSummary: `PR #${openPull.number} · ${runName} 运行中`,
          broadcast: `Clara 已同步实时 CI (${runName}) 运行中 · 测试主管与测试工程师正在验证 PR #${openPull.number}`,
          updatedAt: activeCiRun.updatedAt || updatedAt,
          lastSyncedAt: syncedAtIso,
          prNumber: openPull.number,
          runId: activeCiRun.id,
          ciStatus: 'running',
          source: 'live_github',
          recentCommit,
          queuedTasks: [],
        },
      };
    }

    if (branchRun && branchRun.conclusion === 'failure') {
      const runName = branchRun.name || 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return {
        kind: 'derived',
        payload: {
          requirementId: `PR #${openPull.number}`,
          requirementTitle: openPull.title,
          stage: 'qa_ci',
          lifecyclePhase: 'working',
          stageLabel: SHARED_STAGE_METADATA.qa_ci.label,
          activeDepartment: '质量保障部 · 研发工程部',
          activeRoles: roles,
          activeOwners: resolveWorkflowOwnersFromRoster(roles),
          activeTaskSummary: `PR #${openPull.number} · ${runName} 待修复`,
          broadcast: `Clara 捕获到 PR #${openPull.number} 的 ${runName} 告警 · 测试主管与研发主管正在联调排查`,
          updatedAt: branchRun.updatedAt || updatedAt,
          lastSyncedAt: syncedAtIso,
          prNumber: openPull.number,
          runId: branchRun.id,
          ciStatus: 'failing',
          source: 'live_github',
          recentCommit,
          queuedTasks: [],
        },
      };
    }

    const roles = ['bJ12_be9kYk', 'KLtMgzvhtP8'];
    return {
      kind: 'derived',
      payload: {
        requirementId: `PR #${openPull.number}`,
        requirementTitle: openPull.title,
        stage: 'pr_review',
        lifecyclePhase: 'working',
        stageLabel: SHARED_STAGE_METADATA.pr_review.label,
        activeDepartment: '研发工程部 · 质量保障部',
        activeRoles: roles,
        activeOwners: resolveWorkflowOwnersFromRoster(roles),
        activeTaskSummary: `PR #${openPull.number} · ${openPull.title}`,
        broadcast: `Clara 已同步 PR #${openPull.number}（${openPull.title}）· 研发主管正移交测试主管进行代码审查`,
        updatedAt,
        lastSyncedAt: syncedAtIso,
        prNumber: openPull.number,
        runId: branchRun?.id ?? null,
        ciStatus: branchRun?.conclusion === 'success' ? 'passing' : 'idle',
        source: 'live_github',
        recentCommit,
        queuedTasks: [],
      },
    };
  }

  // Any in-progress/queued CI run on a non-main branch takes precedence over pre-PR signals
  if (runningRun && runningRun.branch !== 'main') {
    const runName = runningRun.name || 'CI';
    const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
    return {
      kind: 'derived',
      payload: {
        requirementId: `RUN #${runningRun.id}`,
        requirementTitle: runName,
        stage: 'qa_ci',
        lifecyclePhase: 'working',
        stageLabel: SHARED_STAGE_METADATA.qa_ci.label,
        activeDepartment: '质量保障部',
        activeRoles: roles,
        activeOwners: resolveWorkflowOwnersFromRoster(roles),
        activeTaskSummary: `RUN #${runningRun.id} · ${runName} 运行中`,
        broadcast: `Clara 已同步实时 CI (${runName}) 运行中 · 测试主管与测试工程师正在验证流水线`,
        updatedAt: runningRun.updatedAt || syncedAtIso,
        lastSyncedAt: syncedAtIso,
        prNumber: null,
        runId: runningRun.id,
        ciStatus: 'running',
        source: 'live_github',
        recentCommit,
        queuedTasks: [],
      },
    };
  }

  const latestMainRun = runs.find(
    (run) => run.branch === 'main' && isMeaningfulMainRun(run),
  );
  const latestMergedPr = pulls.find((pr) => pr.state === 'MERGED');
  const latestMergedAtIso = latestMergedPr?.mergedAt ?? latestMergedPr?.updatedAt;
  const latestMergedAtMs = latestMergedAtIso
    ? Date.parse(latestMergedAtIso)
    : Number.NaN;

  if (latestMainRun) {
    const runName = latestMainRun.name || 'CI';
    const updatedAt = latestMainRun.updatedAt || syncedAtIso;
    const isRunning = isWorkflowRunActive(latestMainRun);
    const isSuccess = latestMainRun.conclusion === 'success';

    if (
      isRunning ||
      (isSuccess &&
        (isDeployWorkflowName(runName) ||
          isRecentTimestamp(updatedAt, SHARED_MAIN_RUN_RECENCY_MS, nowMs)))
    ) {
      const settledIntoIdle =
        !isRunning &&
        !isRecentTimestamp(updatedAt, SHARED_WORKFLOW_IDLE_SETTLE_MS, nowMs);

      if (
        !isRunning &&
        prePrSignal?.isFresh &&
        (settledIntoIdle ||
          Number.isNaN(latestMergedAtMs) ||
          (!Number.isNaN(prePrSignal.updatedAtMs) &&
            prePrSignal.updatedAtMs > latestMergedAtMs))
      ) {
        return { kind: 'use_pre_pr_signal' };
      }

      const roles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      const prNum = latestMergedPr?.number ?? null;
      return {
        kind: 'derived',
        payload: {
          requirementId: prNum ? `PR #${prNum}` : `RUN #${latestMainRun.id}`,
          requirementTitle: latestMergedPr?.title ?? runName,
          stage: 'deploy_release',
          lifecyclePhase: settledIntoIdle ? 'idle' : 'release',
          stageLabel: SHARED_STAGE_METADATA.deploy_release.label,
          activeDepartment: settledIntoIdle
            ? '全员茶歇待机'
            : '运维发布部 · 总控统筹',
          activeRoles: roles,
          activeOwners: resolveWorkflowOwnersFromRoster(roles),
          activeTaskSummary: isRunning
            ? `${runName} 部署执行中`
            : recentCommit
              ? `${recentCommit.shortSha} · ${recentCommit.message}`
              : `${runName} 已绿灯上线`,
          broadcast: isRunning
            ? `Clara 已同步部署流水线 · 研发主管与运维工程师正在执行 ${runName}`
            : `Clara 核验 ${runName} 绿灯上线，全员收尾并逐步切入茶歇社交待机`,
          updatedAt,
          lastSyncedAt: syncedAtIso,
          prNumber: prNum,
          runId: latestMainRun.id,
          ciStatus: isRunning ? 'running' : 'passing',
          source: 'live_github',
          recentCommit,
          queuedTasks: [],
        },
      };
    }
  }

  return { kind: 'none' };
}
