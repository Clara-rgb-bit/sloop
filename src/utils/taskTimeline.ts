import { formatRelativeTime } from '../services/github';
import { isRoleStateFresh } from '../services/workflowState';
import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubPullRequest,
} from '../types/github';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState, RoleTaskState } from '../types/workflow';

export type TaskTimelineStepId =
  | 'intake'
  | 'coding'
  | 'pr'
  | 'verify'
  | 'merge'
  | 'deploy';

export type TaskTimelineStepStatus =
  | 'completed'
  | 'current'
  | 'failed'
  | 'pending';

export interface TaskTimelineStep {
  id: TaskTimelineStepId;
  label: string;
  status: TaskTimelineStepStatus;
  /** Real relative timestamp or check duration when available; omitted if unavailable */
  meta?: string;
}

export interface TaskStageTimeline {
  steps: TaskTimelineStep[];
  completedCount: number;
  totalCount: number;
  elapsedSummary?: string;
}

export interface BuildTaskTimelineOptions {
  workflow?: ResolvedWorkflowState | null;
  githubPull?: GitHubPullRequest | null;
  latestCommit?: GitHubCommitSummary | null;
  githubSource?: GitHubDataSource;
  now?: number;
}

const STEP_DEFS: ReadonlyArray<{ id: TaskTimelineStepId; label: string }> = [
  { id: 'intake', label: '接单' },
  { id: 'coding', label: '研发' },
  { id: 'pr', label: 'PR' },
  { id: 'verify', label: '验证' },
  { id: 'merge', label: '合入' },
  { id: 'deploy', label: '上线' },
];

function formatRealRelativeTime(
  iso: string | null | undefined,
  now?: number,
): string | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const trimmed = iso.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return undefined;
  const label = formatRelativeTime(trimmed, now);
  return label === '未知时间' ? undefined : label;
}

function cleanTaskUpdatedAt(updatedAt: string | undefined): string | undefined {
  if (!updatedAt) return undefined;
  const trimmed = updatedAt.trim();
  if (!trimmed || trimmed === '未知时间') return undefined;
  return trimmed;
}

function findMatchedRole(
  task: KanbanTask,
  workflow?: ResolvedWorkflowState | null,
): RoleTaskState | undefined {
  const roles = workflow?.roles;
  if (!roles) return undefined;
  const prNumber = task.pipeline?.prNumber;
  return Object.values(roles).find((role) => {
    if (!isRoleStateFresh(role) || role.stage === 'idle') return false;
    if (typeof prNumber === 'number' && role.prNumber === prNumber) return true;
    if (role.taskId && role.taskId === task.id) return true;
    return false;
  });
}

function extractVerifyDuration(task: KanbanTask): string | undefined {
  const checks = task.pipeline?.checks;
  if (!checks || checks.length === 0) return undefined;
  const prioritized =
    checks.find((c) => c.status === 'failed' && c.duration?.trim()) ??
    checks.find((c) => c.status === 'running' && c.duration?.trim()) ??
    checks.find((c) => Boolean(c.duration?.trim()));
  const duration = prioritized?.duration?.trim();
  if (!duration || duration === '未知时间') return undefined;
  return duration;
}

/**
 * Derives a compact 6-step per-task lifecycle timeline
 * (`接单 → 研发 → PR → 验证 → 合入 → 上线`) strictly from real task,
 * pipeline, PR, and workflow telemetry without fabricating timestamps.
 */
export function buildTaskStageTimeline(
  task: KanbanTask,
  options: BuildTaskTimelineOptions = {},
): TaskStageTimeline {
  const { workflow, githubPull, latestCommit, githubSource, now } = options;
  const pipeline = task.pipeline;
  const checks = pipeline?.checks ?? [];
  const hasPr = Boolean(pipeline?.prNumber);
  const isMerged =
    pipeline?.prStatus === 'merged' || githubPull?.state === 'MERGED';
  const isClosedUnmerged =
    !isMerged &&
    (pipeline?.prStatus === 'closed' || githubPull?.state === 'CLOSED');
  const isCommitTask = task.id.startsWith('COMMIT-');
  const hasFailedCheck =
    checks.some((c) => c.status === 'failed') ||
    pipeline?.prStatus === 'changes_requested';
  const allChecksPassed =
    checks.length > 0 && checks.every((c) => c.status === 'passed');

  const isDeployed =
    (isMerged || isCommitTask) &&
    (workflow?.stage === 'deploy_release' ||
      workflow?.lifecyclePhase === 'release' ||
      Boolean(workflow?.recentCommit?.shortSha) ||
      Boolean(latestCommit?.shortSha) ||
      isCommitTask ||
      (githubSource !== 'live' && task.stage === 'done'));

  const statuses: Record<TaskTimelineStepId, TaskTimelineStepStatus> = {
    intake: 'pending',
    coding: 'pending',
    pr: 'pending',
    verify: 'pending',
    merge: 'pending',
    deploy: 'pending',
  };

  if (isMerged || isCommitTask) {
    statuses.intake = 'completed';
    statuses.coding = 'completed';
    statuses.pr = 'completed';
    statuses.verify = 'completed';
    statuses.merge = 'completed';
    statuses.deploy = isDeployed ? 'completed' : 'current';
  } else if (isClosedUnmerged) {
    statuses.intake = 'completed';
    statuses.coding = 'completed';
    statuses.pr = 'completed';
    statuses.verify = hasFailedCheck
      ? 'failed'
      : allChecksPassed
        ? 'completed'
        : 'pending';
    statuses.merge = 'failed';
    statuses.deploy = 'pending';
  } else if (task.stage === 'done' && !hasPr) {
    // Local drafts or non-PR tasks moved to done have no verified PR/merge/deploy pipeline
    statuses.intake = 'completed';
    statuses.coding = 'completed';
  } else if (
    task.stage === 'review_qa' ||
    (hasPr && pipeline?.prStatus !== 'draft')
  ) {
    statuses.intake = 'completed';
    statuses.coding = 'completed';
    statuses.pr = 'completed';
    if (hasFailedCheck) {
      statuses.verify = 'failed';
    } else if (allChecksPassed) {
      statuses.verify = 'completed';
      statuses.merge = 'current';
    } else {
      statuses.verify = 'current';
    }
  } else if (task.stage === 'coding') {
    statuses.intake = 'completed';
    if (hasPr) {
      statuses.coding = 'completed';
      statuses.pr = 'current';
    } else {
      statuses.coding = 'current';
    }
  } else if (task.stage === 'solutions') {
    statuses.intake = 'completed';
    statuses.coding = 'current';
  } else {
    // discovery or unknown
    statuses.intake = 'current';
  }

  const matchedRole = findMatchedRole(task, workflow);
  const roleTime = formatRealRelativeTime(matchedRole?.updatedAt, now);
  const taskUpdatedTime = cleanTaskUpdatedAt(task.updatedAt);
  const pullUpdatedTime = formatRealRelativeTime(githubPull?.updatedAt, now);
  const mergedTime = isMerged
    ? formatRealRelativeTime(githubPull?.mergedAt, now)
    : undefined;
  const allowGlobalDeployCommit = isMerged || isCommitTask;
  const deployCommitDate = allowGlobalDeployCommit
    ? (workflow?.recentCommit?.date ?? latestCommit?.date ?? null)
    : null;
  const deployTime =
    allowGlobalDeployCommit && statuses.deploy === 'completed'
      ? formatRealRelativeTime(deployCommitDate, now) ??
        (isCommitTask ? taskUpdatedTime : undefined)
      : undefined;
  const verifyMeta =
    statuses.verify !== 'pending' ? extractVerifyDuration(task) : undefined;

  const steps: TaskTimelineStep[] = STEP_DEFS.map((def) => {
    const status = statuses[def.id];
    let meta: string | undefined;

    if (def.id === 'verify' && verifyMeta) {
      meta = verifyMeta;
    } else if (def.id === 'merge' && status === 'completed' && mergedTime) {
      meta = mergedTime;
    } else if (def.id === 'deploy' && deployTime) {
      meta = deployTime;
    } else if (
      def.id === 'pr' &&
      (status === 'current' || status === 'completed') &&
      pipeline?.prNumber
    ) {
      meta = `#${pipeline.prNumber}`;
    } else if (status === 'current' || status === 'failed') {
      meta = roleTime ?? pullUpdatedTime ?? taskUpdatedTime;
    }

    return {
      id: def.id,
      label: def.label,
      status,
      ...(meta ? { meta } : {}),
    };
  });

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const latestRealTime =
    deployTime ?? mergedTime ?? roleTime ?? pullUpdatedTime ?? taskUpdatedTime;

  return {
    steps,
    completedCount,
    totalCount: steps.length,
    ...(latestRealTime ? { elapsedSummary: `更新于 ${latestRealTime}` } : {}),
  };
}
