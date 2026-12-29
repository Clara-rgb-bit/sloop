import { SHOW_GITHUB_UI, sanitizeDemoIdentity } from '../config/features';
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
import {
  getRoleDisplayName,
  isRoleStateFresh,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
import type {
  ResolvedWorkflowState,
  RoleTaskStage,
  RoleTaskState,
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
    /\b(artist|art|3d|model|modeling|texture|material|shader|pbr|rig|visual|ui[\s-]?polish|polish|illustration|palette|design)\b|美工|美术|视觉|建模|贴图|材质|光影|造型|精修/.test(
      normalized,
    )
  ) {
    return '5lVbOYZ1IK4';
  }
  if (
    /\b(plan|prd|roadmap|ux|docs|readme)\b|需求|规划|原型|产品/.test(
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
        ...(run.failureSummary !== undefined
          ? { failureSummary: run.failureSummary }
          : {}),
      });
    }
    if (items.length > 0) return items;
  }

  return [
    {
      name: SHOW_GITHUB_UI ? 'GitHub Actions' : '自动流水线',
      status: pr.state === 'MERGED' ? 'passed' : pr.isDraft ? 'pending' : 'running',
      duration: formatRelativeTime(pr.updatedAt),
    },
  ];
}

function mapRoleTaskStageToKanbanStage(stage: RoleTaskStage): KanbanStage {
  switch (stage) {
    case 'accepted':
    case 'received':
      return 'discovery';
    case 'analyzing':
    case 'designing':
      return 'solutions';
    case 'working':
    case 'developing':
      return 'coding';
    case 'testing':
    case 'review':
    case 'ci':
      return 'review_qa';
    case 'handed_off':
    case 'done':
      return 'done';
    default:
      return 'discovery';
  }
}

function mapRoleStateToTask(role: RoleTaskState): KanbanTask | null {
  if (role.stage === 'idle') return null;
  if (!role.taskId && !role.taskTitle && !role.statusText) return null;
  const stage = mapRoleTaskStageToKanbanStage(role.stage);
  const mappedLoopId = ROLE_ID_TO_LOOP_ID[role.roleId];
  const loopId =
    mappedLoopId && VALID_LOOP_IDS.has(mappedLoopId)
      ? mappedLoopId
      : 'nOMWV1Hacco';
  const roleName = getRoleDisplayName(role.roleId);
  const id = role.taskId ?? `ROLE-${role.roleId.toUpperCase()}`;
  const title = role.taskTitle || role.statusText || `${roleName} · ${role.stageLabel}`;

  return {
    id,
    title,
    description:
      role.statusText ||
      `${roleName} 正在推进「${title}」（当前阶段：${role.stageLabel}，进度 ${role.progress}%）。`,
    stage,
    priority: inferPriorityFromText(title),
    altitude: inferAltitudeFromText(title),
    loopId,
    insightSummary: role.from
      ? `由 ${getRoleDisplayName(role.from)} 交接至 ${roleName} · ${role.stageLabel} (${role.progress}%)`
      : `${roleName} 实时推进 · ${role.stageLabel} (${role.progress}%)`,
    solutionProposal:
      role.statusText ||
      `当前由 ${roleName} 负责，处于「${role.stageLabel}」阶段。`,
    progress: role.progress,
    updatedAt: formatRelativeTime(role.updatedAt),
  };
}

function mapPullRequestToTask(
  pr: GitHubPullRequest,
  workflowRuns: GitHubWorkflowRun[],
  matchedRole?: RoleTaskState,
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
      : pr.state === 'CLOSED'
        ? 'closed'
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

  const syncedLoopId = matchedRole ? ROLE_ID_TO_LOOP_ID[matchedRole.roleId] : undefined;
  const resolvedLoopId =
    syncedLoopId && VALID_LOOP_IDS.has(syncedLoopId)
      ? syncedLoopId
      : inferLoopIdFromText(combinedText);
  const resolvedProgress =
    matchedRole && matchedRole.stage !== 'idle'
      ? matchedRole.progress
      : getStageProgress(stage);

  const displayAuthor = sanitizeDemoIdentity(pr.author);
  const displayTitle = sanitizeDemoIdentity(pr.title);

  return {
    id: `PR-${pr.number}`,
    title: displayTitle,
    description: SHOW_GITHUB_UI
      ? `来自 GitHub 实时 Pull Request #${pr.number}（作者 @${displayAuthor}，分支 ${pr.branch}，当前状态 ${pr.state}）。`
      : `来自实时 Pull Request #${pr.number}（作者 @${displayAuthor}，当前状态 ${pr.state}）。`,
    stage,
    priority: inferPriorityFromText(combinedText),
    altitude: inferAltitudeFromText(combinedText),
    loopId: resolvedLoopId,
    insightSummary: matchedRole
      ? `${getRoleDisplayName(matchedRole.roleId)} · ${matchedRole.stageLabel} (${matchedRole.progress}%) · ${SHOW_GITHUB_UI ? 'GitHub ' : ''}PR #${pr.number}`
      : SHOW_GITHUB_UI
        ? `GitHub 实时 PR #${pr.number} · 分支 ${pr.branch} · 由 @${displayAuthor} 维护。`
        : `实时 PR #${pr.number} · 由 @${displayAuthor} 维护。`,
    solutionProposal:
      pr.state === 'MERGED'
        ? `PR #${pr.number} 已合入主分支，相关变更已纳入当前交付闭环。`
        : pr.state === 'CLOSED'
          ? `PR #${pr.number} 已关闭且未合入主分支，未进入发布部署流程。`
          : matchedRole?.statusText ||
            `PR #${pr.number} 正在 ${pr.isDraft ? '草稿开发' : '代码审查与 CI 验证'} 阶段。`,
    progress: resolvedProgress,
    updatedAt: formatRelativeTime(pr.updatedAt),
    pipeline: {
      codingTaskId: SHOW_GITHUB_UI ? `GH-PR-${pr.number}` : `PR-${pr.number}`,
      codingStatus,
      branch: pr.branch,
      prNumber: pr.number,
      prTitle: displayTitle,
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
    title: sanitizeDemoIdentity(workflow.requirementTitle),
    description: sanitizeDemoIdentity(workflow.broadcast),
    stage,
    priority: 'P0',
    altitude: 'HIGH',
    loopId: primaryRole,
    insightSummary: sanitizeDemoIdentity(
      workflow.signalMeta?.summary ??
        workflow.activeTaskSummary ??
        `${workflow.requirementId} · ${workflow.requirementTitle}`,
    ),
    solutionProposal: workflow.signalMeta?.requestedBy
      ? `由 @${sanitizeDemoIdentity(workflow.signalMeta.requestedBy)} 发起，当前负责部门：${workflow.activeDepartment}。`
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
    title: SHOW_GITHUB_UI
      ? `Actions: ${run.name} (${run.branch})`
      : `流水线: ${run.name}`,
    description: SHOW_GITHUB_UI
      ? `GitHub Actions 工作流「${run.name}」在分支 ${run.branch} 上执行，当前结论：${run.conclusion}。`
      : `自动流水线「${run.name}」已执行，当前结论：${run.conclusion}。`,
    stage,
    priority: run.conclusion === 'failure' ? 'P0' : 'P1',
    altitude: 'LOW',
    loopId: run.conclusion === 'failure' ? 'KLtMgzvhtP8' : 'bJ12_be9kYk',
    insightSummary: SHOW_GITHUB_UI
      ? `实时 Actions 遥测 · Run #${run.id} · 状态 ${run.status} (${run.conclusion})。`
      : `实时流水线遥测 · Run #${run.id} · 状态 ${run.status} (${run.conclusion})。`,
    progress: getStageProgress(stage),
    updatedAt: formatRelativeTime(run.updatedAt),
    pipeline: {
      codingTaskId: SHOW_GITHUB_UI ? `GH-RUN-${run.id}` : `RUN-${run.id}`,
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
          ...(run.failureSummary !== undefined
            ? { failureSummary: run.failureSummary }
            : {}),
        },
      ],
    },
  };
}

function mapCommitToTask(commit: GitHubCommitSummary): KanbanTask {
  const displayAuthor = sanitizeDemoIdentity(commit.author);
  return {
    id: `COMMIT-${commit.shortSha}`,
    title: sanitizeDemoIdentity(commit.message),
    description: `主分支最新提交 ${commit.shortSha}（作者 @${displayAuthor}）。`,
    stage: 'done',
    priority: inferPriorityFromText(commit.message),
    altitude: inferAltitudeFromText(commit.message),
    loopId: inferLoopIdFromText(commit.message),
    insightSummary: `${SHOW_GITHUB_UI ? 'GitHub ' : ''}实时提交 ${commit.shortSha} · @${displayAuthor}。`,
    progress: 100,
    updatedAt: formatRelativeTime(commit.date),
  };
}

function extractIssueNumberFromText(value?: string): number | null {
  if (!value) return null;
  const match = /(?:ISSUE\s*#|#)(\d+)/i.exec(value);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeTaskTitleForDedup(value?: string): string {
  if (!value) return '';
  return value
    .replace(/^\s*(?:ISSUE\s*#\d+|#\d+)\s*[-:·]?\s*/i, '')
    .trim()
    .toLowerCase();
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
  const seenSignalIssueNumbers = new Set<number>();
  const seenSignalTitles = new Set<string>();

  const activeRoles = Object.values(workflow?.roles ?? {}).filter(
    (role): role is RoleTaskState =>
      isRoleStateFresh(role) && role.stage !== 'idle',
  );
  const roleByPrNumber = new Map<number, RoleTaskState>();
  for (const role of activeRoles) {
    if (typeof role.prNumber === 'number' && !roleByPrNumber.has(role.prNumber)) {
      roleByPrNumber.set(role.prNumber, role);
    }
  }

  if (workflow) {
    const signalTask = mapWorkflowSignalToTask(workflow);
    if (signalTask) {
      tasks.push(signalTask);
      seenIds.add(signalTask.id);
      const idIssueNum = extractIssueNumberFromText(signalTask.id);
      if (idIssueNum !== null) seenSignalIssueNumbers.add(idIssueNum);
      const titleIssueNum = extractIssueNumberFromText(signalTask.title);
      if (titleIssueNum !== null) seenSignalIssueNumbers.add(titleIssueNum);
      const metaIssueNum = extractIssueNumberFromText(workflow.signalMeta?.task);
      if (metaIssueNum !== null) seenSignalIssueNumbers.add(metaIssueNum);
      const normalizedTitle = normalizeTaskTitleForDedup(signalTask.title);
      if (normalizedTitle) seenSignalTitles.add(normalizedTitle);
    }
  }

  const pullNumberSet = new Set(githubSnapshot.pulls.map((pr) => pr.number));
  for (const role of activeRoles) {
    if (typeof role.prNumber === 'number' && pullNumberSet.has(role.prNumber)) {
      continue;
    }
    const roleTask = mapRoleStateToTask(role);
    if (!roleTask || seenIds.has(roleTask.id)) {
      continue;
    }
    const roleIssueNum =
      extractIssueNumberFromText(roleTask.id) ??
      extractIssueNumberFromText(role.taskTitle);
    const roleNormalizedTitle = normalizeTaskTitleForDedup(roleTask.title);
    if (
      (roleIssueNum !== null && seenSignalIssueNumbers.has(roleIssueNum)) ||
      (roleNormalizedTitle.length > 0 && seenSignalTitles.has(roleNormalizedTitle))
    ) {
      seenIds.add(roleTask.id);
      continue;
    }
    tasks.push(roleTask);
    seenIds.add(roleTask.id);
  }

  const prBranches = new Set<string>();
  for (const pr of githubSnapshot.pulls) {
    prBranches.add(pr.branch);
    const prTask = mapPullRequestToTask(
      pr,
      githubSnapshot.workflowRuns,
      roleByPrNumber.get(pr.number),
    );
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
