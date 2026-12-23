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
  type RosterWorkflowOwner,
} from './loopRoster';

function resolveWorkflowOwnersFromRoster(
  loopIds: readonly string[],
): RosterWorkflowOwner[] {
  return loopIds
    .map((id) => ROSTER_OWNER_LOOKUP[id])
    .filter((owner): owner is RosterWorkflowOwner => Boolean(owner));
}

export type SharedWorkflowStageId =
  | 'intake_translate'
  | 'pm_analysis'
  | 'dev_dispatch'
  | 'pr_review'
  | 'qa_ci'
  | 'gate_audit'
  | 'deploy_release';

export type SharedPrePrStageId =
  | 'intake_translate'
  | 'pm_analysis'
  | 'dev_dispatch';

export type SharedLifecyclePhaseId =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export type SharedCiStatus = 'passing' | 'running' | 'failing' | 'idle';

export interface SharedWorkflowCommit {
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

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

export interface SharedStageMeta {
  label: string;
  defaultDepartment: string;
  lifecyclePhase: SharedLifecyclePhaseId;
}

export const SHARED_WORKFLOW_IDLE_SETTLE_MS = 15 * 60 * 1000;
export const SHARED_MAIN_RUN_RECENCY_MS = 72 * 60 * 60 * 1000;

export const SHARED_STAGE_METADATA: Record<SharedWorkflowStageId, SharedStageMeta> = {
  intake_translate: {
    label: '需求接单转译',
    defaultDepartment: '总控统筹中枢',
    lifecyclePhase: 'intake',
  },
  pm_analysis: {
    label: '产品经理需求拆解',
    defaultDepartment: '产品规划部',
    lifecyclePhase: 'intake',
  },
  dev_dispatch: {
    label: '研发派发与编码',
    defaultDepartment: '研发工程部',
    lifecyclePhase: 'dispatch',
  },
  pr_review: {
    label: 'PR 审查协作',
    defaultDepartment: '研发工程部 · 质量保障部',
    lifecyclePhase: 'working',
  },
  qa_ci: {
    label: 'QA 测试与 CI 验证',
    defaultDepartment: '质量保障部',
    lifecyclePhase: 'working',
  },
  gate_audit: {
    label: '专项门禁审计',
    defaultDepartment: '专项审计门禁组',
    lifecyclePhase: 'working',
  },
  deploy_release: {
    label: '部署上线交付',
    defaultDepartment: '运维发布部 · 总控统筹',
    lifecyclePhase: 'release',
  },
};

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
  return (
    run.status === 'in_progress' ||
    run.status === 'queued' ||
    run.conclusion === 'in_progress' ||
    run.conclusion === 'queued'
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
      (branchRun && isWorkflowRunActive(branchRun) ? branchRun : runningRun) ??
      null;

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
        },
      };
    }
  }

  return { kind: 'none' };
}
