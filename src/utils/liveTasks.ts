import { formatRelativeTime } from '../services/github';
import type {
  GitHubCommitSummary,
  GitHubLiveSnapshot,
  GitHubPullRequest,
  GitHubRunConclusion,
  GitHubWorkflowRun,
} from '../types/github';
import type {
  Altitude,
  CICheckItem,
  CICheckStatus,
  KanbanStage,
  KanbanTask,
  Priority,
} from '../types/stitch';
import type {
  ResolvedWorkflowState,
  WorkflowStageId,
} from '../types/workflow';
import { VALID_LOOP_IDS } from '../data/seedData';
import { getStageProgress } from './metrics';

export interface DeriveLiveTasksInput {
  githubSnapshot: GitHubLiveSnapshot;
  workflow?: ResolvedWorkflowState | null;
}

function mapWorkflowStageToKanbanStage(stage: WorkflowStageId): KanbanStage {
  switch (stage) {
    case 'intake_translate':
      return 'discovery';
    case 'pm_analysis':
      return 'solutions';
    case 'dev_dispatch':
      return 'coding';
    case 'pr_review':
    case 'qa_ci':
    case 'gate_audit':
      return 'review_qa';
    case 'deploy_release':
      return 'done';
  }
}

export function inferLoopIdFromText(text: string): string {
  const normalized = text.toLowerCase();
  if (
    /\b(a11y|wcag|aria|accessibility)\b|无障碍|对比度|键盘/.test(normalized)
  ) {
    return 'Up1trh_F8Hw';
  }
  if (
    /\b(perf|performance|lcp|inp|bundle|optimize|latency|cache)\b|性能|体积|延迟/.test(
      normalized,
    )
  ) {
    return '6q03Q_Kh-H4';
  }
  if (
    /\b(sec|security|csp|xss|csrf|cve|auth|token|harden|sanitize)\b|安全|漏洞|白名单/.test(
      normalized,
    )
  ) {
    return 'Z5RnqIOqgY4';
  }
  if (
    /\b(test|tests|vitest|qa|spec|e2e|coverage)\b|测试|回归|验收/.test(
      normalized,
    )
  ) {
    return 'KLtMgzvhtP8';
  }
  if (
    /\b(plan|prd|roadmap|ux|design|docs|readme)\b|需求|规划|原型|产品/.test(
      normalized,
    )
  ) {
    return 'yEfP99g5IZw';
  }
  if (
    /\b(clara|workflow|orchestrat|sync|signal)\b|统筹|工作流|同步/.test(
      normalized,
    )
  ) {
    return 'nOMWV1Hacco';
  }
  return 'bJ12_be9kYk';
}

function inferPriorityFromText(text: string): Priority {
  const normalized = text.toLowerCase();
  if (/\b(hotfix|critical|p0|security|cve|fix|bug)\b|修复|阻断|安全/.test(normalized)) {
    return 'P0';
  }
  if (/\b(feat|perf|a11y|refactor|ci)\b|接入|优化|实现/.test(normalized)) {
    return 'P1';
  }
  return 'P2';
}

function inferAltitudeFromText(text: string): Altitude {
  const normalized = text.toLowerCase();
  if (/\b(arch|refactor|feat|workflow|orchestrat)\b|架构|全流程|编排/.test(normalized)) {
    return 'HIGH';
  }
  if (/\b(test|chore|docs|ci|style)\b|测试|文档|配置/.test(normalized)) {
    return 'LOW';
  }
  return 'MEDIUM';
}

function mapRunConclusionToCheckStatus(
  conclusion: GitHubRunConclusion,
): CICheckStatus {
  switch (conclusion) {
    case 'success':
      return 'passed';
    case 'failure':
      return 'failed';
    case 'in_progress':
      return 'running';
    default:
      return 'pending';
  }
}

function buildChecksForPull(
  pr: GitHubPullRequest,
  workflowRuns: GitHubWorkflowRun[],
): CICheckItem[] {
  const branchRuns = workflowRuns.filter((run) => run.branch === pr.branch);
  const relevantRuns =
    branchRuns.length > 0 ? branchRuns.slice(0, 4) : workflowRuns.slice(0, 2);

  if (relevantRuns.length > 0) {
    const seen = new Set<string>();
    const items: CICheckItem[] = [];
    for (const run of relevantRuns) {
      const key = run.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        name: run.name,
        status: mapRunConclusionToCheckStatus(run.conclusion),
        duration: formatRelativeTime(run.updatedAt),
      });
    }
    if (items.length > 0) return items;
  }

  return [
    {
      name: 'GitHub Actions',
      status: pr.state === 'MERGED' ? 'passed' : pr.isDraft ? 'pending' : 'running',
      duration: formatRelativeTime(pr.updatedAt),
    },
  ];
}

function mapPullRequestToTask(
  pr: GitHubPullRequest,
  workflowRuns: GitHubWorkflowRun[],
): KanbanTask {
  const combinedText = `${pr.title} ${pr.branch}`;
  const stage: KanbanStage =
    pr.state === 'MERGED' || pr.state === 'CLOSED'
      ? 'done'
      : pr.isDraft
        ? 'coding'
        : 'review_qa';

  const checks = buildChecksForPull(pr, workflowRuns);
  const prStatus =
    pr.state === 'MERGED'
      ? 'merged'
      : pr.isDraft
        ? 'draft'
        : checks.some((c) => c.status === 'failed')
          ? 'changes_requested'
          : 'open';

  const codingStatus =
    pr.state === 'MERGED' || pr.state === 'CLOSED'
      ? 'completed'
      : pr.isDraft
        ? 'running'
        : checks.some((c) => c.status === 'failed')
          ? 'failed'
          : 'completed';

  return {
    id: `PR-${pr.number}`,
    title: pr.title,
    description: `来自 GitHub 实时 Pull Request #${pr.number}（作者 @${pr.author}，分支 ${pr.branch}，当前状态 ${pr.state}）。`,
    stage,
    priority: inferPriorityFromText(combinedText),
    altitude: inferAltitudeFromText(combinedText),
    loopId: inferLoopIdFromText(combinedText),
    insightSummary: `GitHub 实时 PR #${pr.number} · 分支 ${pr.branch} · 由 @${pr.author} 维护。`,
    solutionProposal:
      pr.state === 'MERGED'
        ? `PR #${pr.number} 已合入主分支，相关变更已纳入当前交付闭环。`
        : `PR #${pr.number} 正在 ${pr.isDraft ? '草稿开发' : '代码审查与 CI 验证'} 阶段。`,
    progress: getStageProgress(stage),
    updatedAt: formatRelativeTime(pr.updatedAt),
    pipeline: {
      codingTaskId: `GH-PR-${pr.number}`,
      codingStatus,
      branch: pr.branch,
      prNumber: pr.number,
      prTitle: pr.title,
      prUrl: pr.url,
      prStatus,
      checks,
    },
  };
}

function mapWorkflowSignalToTask(
  workflow: ResolvedWorkflowState,
): KanbanTask | null {
  if (workflow.source !== 'live_github' || workflow.prNumber !== null) {
    return null;
  }
  const primaryRole =
    workflow.activeRoles.find((id) => VALID_LOOP_IDS.has(id)) ?? 'nOMWV1Hacco';
  const stage = mapWorkflowStageToKanbanStage(workflow.stage);

  return {
    id: workflow.requirementId,
    title: workflow.requirementTitle,
    description: workflow.broadcast,
    stage,
    priority: 'P0',
    altitude: 'HIGH',
    loopId: primaryRole,
    insightSummary:
      workflow.signalMeta?.summary ??
      workflow.activeTaskSummary ??
      `${workflow.requirementId} · ${workflow.requirementTitle}`,
    solutionProposal: workflow.signalMeta?.requestedBy
      ? `由 @${workflow.signalMeta.requestedBy} 发起，当前负责部门：${workflow.activeDepartment}。`
      : `当前负责部门：${workflow.activeDepartment}。`,
    progress: getStageProgress(stage),
    updatedAt: formatRelativeTime(workflow.updatedAt),
  };
}

function mapWorkflowRunToTask(run: GitHubWorkflowRun): KanbanTask {
  const isDone = run.conclusion === 'success' || run.conclusion === 'skipped';
  const stage: KanbanStage = isDone ? 'done' : 'review_qa';
  const checkStatus = mapRunConclusionToCheckStatus(run.conclusion);

  return {
    id: `RUN-${run.id}`,
    title: `Actions: ${run.name} (${run.branch})`,
    description: `GitHub Actions 工作流「${run.name}」在分支 ${run.branch} 上执行，当前结论：${run.conclusion}。`,
    stage,
    priority: run.conclusion === 'failure' ? 'P0' : 'P1',
    altitude: 'LOW',
    loopId: run.conclusion === 'failure' ? 'KLtMgzvhtP8' : 'bJ12_be9kYk',
    insightSummary: `实时 Actions 遥测 · Run #${run.id} · 状态 ${run.status} (${run.conclusion})。`,
    progress: getStageProgress(stage),
    updatedAt: formatRelativeTime(run.updatedAt),
    pipeline: {
      codingTaskId: `GH-RUN-${run.id}`,
      codingStatus:
        run.conclusion === 'failure'
          ? 'failed'
          : isDone
            ? 'completed'
            : 'running',
      branch: run.branch,
      prUrl: run.url,
      checks: [
        {
          name: run.name,
          status: checkStatus,
          duration: formatRelativeTime(run.updatedAt),
        },
      ],
    },
  };
}

function mapCommitToTask(commit: GitHubCommitSummary): KanbanTask {
  return {
    id: `COMMIT-${commit.shortSha}`,
    title: commit.message,
    description: `主分支最新提交 ${commit.shortSha}（作者 @${commit.author}）。`,
    stage: 'done',
    priority: inferPriorityFromText(commit.message),
    altitude: inferAltitudeFromText(commit.message),
    loopId: inferLoopIdFromText(commit.message),
    insightSummary: `GitHub 实时提交 ${commit.shortSha} · @${commit.author}。`,
    progress: 100,
    updatedAt: formatRelativeTime(commit.date),
  };
}

/**
 * Derives Sprint / Kanban tasks purely from live GitHub PRs, Actions workflow runs,
 * recent commit, and any active pre-PR `/api/workflow` signal (e.g. `ISSUE #xx`).
 * Never injects demo seed tasks (like `SL-408`).
 */
export function deriveLiveTasksFromGitHubAndWorkflow({
  githubSnapshot,
  workflow,
}: DeriveLiveTasksInput): KanbanTask[] {
  const tasks: KanbanTask[] = [];
  const seenIds = new Set<string>();

  if (workflow) {
    const signalTask = mapWorkflowSignalToTask(workflow);
    if (signalTask) {
      tasks.push(signalTask);
      seenIds.add(signalTask.id);
    }
  }

  const prBranches = new Set<string>();
  for (const pr of githubSnapshot.pulls) {
    prBranches.add(pr.branch);
    const prTask = mapPullRequestToTask(pr, githubSnapshot.workflowRuns);
    if (!seenIds.has(prTask.id)) {
      tasks.push(prTask);
      seenIds.add(prTask.id);
    }
  }

  // Include active/failing workflow runs not already attached to an open/recent PR branch,
  // or featured runs when there are no PRs at all.
  const extraRuns = githubSnapshot.workflowRuns.filter((run) => {
    if (githubSnapshot.pulls.length === 0) return true;
    const isNotable =
      run.conclusion === 'in_progress' ||
      run.conclusion === 'queued' ||
      run.conclusion === 'failure';
    return isNotable && !prBranches.has(run.branch);
  });

  for (const run of extraRuns.slice(0, 3)) {
    const runTask = mapWorkflowRunToTask(run);
    if (!seenIds.has(runTask.id)) {
      tasks.push(runTask);
      seenIds.add(runTask.id);
    }
  }

  // Include the latest commit when there are no PRs or when it isn't already represented by a PR title
  if (githubSnapshot.latestCommit) {
    const commitMsg = githubSnapshot.latestCommit.message.toLowerCase();
    const alreadyCoveredByPr = githubSnapshot.pulls.some((pr) =>
      commitMsg.includes(pr.title.toLowerCase()) ||
      commitMsg.includes(`#${pr.number}`),
    );
    if (!alreadyCoveredByPr && tasks.length < 10) {
      const commitTask = mapCommitToTask(githubSnapshot.latestCommit);
      if (!seenIds.has(commitTask.id)) {
        tasks.push(commitTask);
        seenIds.add(commitTask.id);
      }
    }
  }

  return tasks;
}
