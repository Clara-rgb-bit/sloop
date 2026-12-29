import { memo, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Loader2,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import { formatCiFailureSingleLine } from '../../shared/ciFailureSummary';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoCopy,
  sanitizeDemoIdentity,
} from '../config/features';
import { formatRelativeTime } from '../services/github';
import {
  getRoleDisplayName,
  isRoleStateFresh,
} from '../services/workflowState';
import type {
  GitHubDataSource,
  GitHubPRCiStatus,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import type { RoleTaskState } from '../types/workflow';
import { useRovingTablist } from '../hooks/useRovingTablist';
import { getScrollRegionProps } from '../utils/accessibleScrollRegion';
import { getPipelineOverallCiStatus } from '../utils/metrics';
import { isSafeHttpUrl } from '../utils/storage';
import { BentoCard } from './BentoCard';

interface LivePrStreamCardProps {
  prTasks: KanbanTask[];
  activePrTask: KanbanTask | null;
  loopMap: Map<string, LoopAgent>;
  workflowRoles?: Record<string, RoleTaskState>;
  githubPulls?: GitHubPullRequest[];
  workflowRuns?: GitHubWorkflowRun[];
  githubSource?: GitHubDataSource;
  githubLoading?: boolean;
  highlighted?: boolean;
  showGitHubUi?: boolean;
  onSelectPrTask: (taskId: string) => void;
  onMergePr: (taskId: string) => void;
  onInspectTask: (task: KanbanTask) => void;
}

const PR_CI_STATUS_LABEL: Record<GitHubPRCiStatus, string> = {
  passed: '通过',
  running: '验证中',
  failed: '失败',
  unknown: '未运行',
};

function resolveRecentPullCi(
  pr: GitHubPullRequest,
  workflowRuns: GitHubWorkflowRun[],
  prTasksByNumber: Map<number, KanbanTask>,
): {
  status: GitHubPRCiStatus;
  label: string;
  failureLine?: string;
} {
  const matchedRuns = pr.headSha
    ? workflowRuns.filter((run) => run.headSha === pr.headSha)
    : [];
  const runsForPr =
    matchedRuns.length > 0
      ? matchedRuns
      : workflowRuns.filter((run) => run.branch === pr.branch);
  const matchedTask = prTasksByNumber.get(pr.number);
  const taskChecks = matchedTask?.pipeline?.checks ?? [];

  let status: GitHubPRCiStatus | undefined = pr.ciStatus;
  if (!status) {
    if (runsForPr.length > 0) {
      if (runsForPr.some((r) => r.conclusion === 'failure')) {
        status = 'failed';
      } else if (
        runsForPr.some(
          (r) =>
            r.conclusion === 'in_progress' ||
            r.conclusion === 'queued' ||
            r.status === 'in_progress' ||
            r.status === 'queued',
        )
      ) {
        status = 'running';
      } else if (runsForPr.some((r) => r.conclusion === 'success')) {
        status = 'passed';
      }
    }
    if (!status && taskChecks.length > 0) {
      if (taskChecks.some((c) => c.status === 'failed')) {
        status = 'failed';
      } else if (taskChecks.some((c) => c.status === 'running' || c.status === 'pending')) {
        status = 'running';
      } else if (taskChecks.every((c) => c.status === 'passed')) {
        status = 'passed';
      }
    }
    if (!status) {
      status =
        pr.state === 'MERGED'
          ? 'passed'
          : pr.state === 'CLOSED'
            ? 'unknown'
            : 'running';
    }
  }

  let failureLine: string | undefined;
  if (status === 'failed') {
    const failedRun = runsForPr.find((r) => r.conclusion === 'failure');
    const failedCheck = taskChecks.find((c) => c.status === 'failed');
    const summary =
      pr.failureSummary ??
      failedRun?.failureSummary ??
      failedCheck?.failureSummary ??
      null;
    const fallbackName =
      summary?.checkName ?? failedRun?.name ?? failedCheck?.name ?? 'CI';
    failureLine = formatCiFailureSingleLine(fallbackName, summary);
  }

  return {
    status,
    label: PR_CI_STATUS_LABEL[status],
    ...(failureLine ? { failureLine } : {}),
  };
}

export const LivePrStreamCard = memo(function LivePrStreamCard({
  prTasks,
  activePrTask,
  loopMap,
  workflowRoles,
  githubPulls = [],
  workflowRuns = [],
  githubSource = 'demo',
  githubLoading = false,
  highlighted = false,
  showGitHubUi = SHOW_GITHUB_UI,
  onSelectPrTask,
  onMergePr,
  onInspectTask,
}: LivePrStreamCardProps) {
  const [expandedFailureKey, setExpandedFailureKey] = useState<string | null>(
    null,
  );
  const pipeline = activePrTask?.pipeline;
  const activeTabId = activePrTask ? `pr-tab-${activePrTask.id}` : undefined;

  const prTaskIds = useMemo(() => prTasks.map((task) => task.id), [prTasks]);
  const { registerTabRef, getTabIndex, handleTabKeyDown } = useRovingTablist({
    tabIds: prTaskIds,
    activeTabId: activePrTask?.id,
    onSelectTab: onSelectPrTask,
  });
  const ownerLoop = activePrTask ? loopMap.get(activePrTask.loopId) : undefined;
  const ciStatus = pipeline
    ? getPipelineOverallCiStatus(pipeline.checks)
    : 'pending';
  const isMerged = pipeline?.prStatus === 'merged';

  const prTasksByNumber = new Map<number, KanbanTask>();
  for (const task of prTasks) {
    if (typeof task.pipeline?.prNumber === 'number') {
      prTasksByNumber.set(task.pipeline.prNumber, task);
    }
  }

  const activeRolesByPr = new Map<number, RoleTaskState[]>();
  for (const role of Object.values(workflowRoles ?? {})) {
    if (!isRoleStateFresh(role) || role.stage === 'idle') continue;
    if (typeof role.prNumber === 'number') {
      const list = activeRolesByPr.get(role.prNumber) ?? [];
      list.push(role);
      activeRolesByPr.set(role.prNumber, list);
    }
  }
  const activePrRoles =
    typeof pipeline?.prNumber === 'number'
      ? (activeRolesByPr.get(pipeline.prNumber) ?? [])
      : [];

  const diffPreview = pipeline?.diffPreview ?? {
    filePath: showGitHubUi
      ? (pipeline?.branch ?? `pr/${activePrTask?.id.toLowerCase() ?? 'live'}`)
      : pipeline?.prNumber
        ? `变更预览 · PR #${pipeline.prNumber}`
        : '变更预览',
    additions: pipeline?.checks.filter((c) => c.status === 'passed').length ?? 0,
    deletions: pipeline?.checks.filter((c) => c.status === 'failed').length ?? 0,
    lines: [
      {
        type: 'context' as const,
        lineNumber: 1,
        content: `PR: #${pipeline?.prNumber ?? '-'} · ${sanitizeDemoIdentity(pipeline?.prTitle ?? activePrTask?.title ?? '')}`,
      },
      {
        type: 'context' as const,
        lineNumber: 2,
        content: showGitHubUi
          ? `Branch: ${pipeline?.branch ?? 'main'} · Status: ${pipeline?.prStatus ?? 'open'}`
          : `状态: ${pipeline?.prStatus === 'merged' ? '已合入' : pipeline?.prStatus === 'closed' ? '已关闭（未合入）' : pipeline?.prStatus === 'draft' ? '草稿' : '审查中'}`,
      },
      {
        type: 'add' as const,
        lineNumber: 3,
        content: `验证项: ${pipeline?.checks.map((c) => `${c.name}=${c.status}`).join(', ') || '等待中'}`,
      },
      {
        type: 'context' as const,
        lineNumber: 4,
        content:
          showGitHubUi && pipeline?.prUrl
            ? `Updated: ${activePrTask?.updatedAt ?? '刚刚'} · ${pipeline.prUrl}`
            : `更新于: ${activePrTask?.updatedAt ?? '刚刚'} · 状态同步正常`,
      },
    ],
  };

  return (
    <BentoCard
      id="pr-stream"
      className="bento-cell-pr"
      highlighted={highlighted}
      ariaLabelledBy="pr-stream-heading"
    >
      <div className="bento-header">
        <div>
          <div className="bento-eyebrow">
            <Terminal size={13} className="text-violet" aria-hidden="true" />
            <span className="mono-value text-violet">
              {pipeline?.prNumber ? `PR #${pipeline.prNumber}` : '交付动态'}
            </span>
          </div>
          <h2 id="pr-stream-heading" className="bento-title">
            实时 PR 代码流
          </h2>
        </div>

        {pipeline && (
          <span
            className={`ci-status-badge ci-${ciStatus}`}
            data-testid="pr-ci-badge"
          >
            {ciStatus === 'passed' && (
              <>
                <CheckCircle2 size={13} aria-hidden="true" />
                <span>CI 全部通过</span>
              </>
            )}
            {ciStatus === 'running' && (
              <>
                <Loader2 size={13} className="spin-icon" aria-hidden="true" />
                <span>CI 执行中</span>
              </>
            )}
            {ciStatus === 'failed' && (
              <>
                <XCircle size={13} aria-hidden="true" />
                <span>CI 待修复</span>
              </>
            )}
            {ciStatus === 'pending' && (
              <>
                <Clock size={13} aria-hidden="true" />
                <span>等待检查</span>
              </>
            )}
          </span>
        )}
      </div>

      {/* PR Task Switcher */}
      {prTasks.length > 0 && (
        <div
          className="pr-switcher-row"
          role="tablist"
          aria-label="切换活跃 PR 代码流"
        >
          {prTasks.map((task, index) => {
            const isSelected = task.id === activePrTask?.id;
            const merged = task.pipeline?.prStatus === 'merged';
            const tabRoles =
              typeof task.pipeline?.prNumber === 'number'
                ? (activeRolesByPr.get(task.pipeline.prNumber) ?? [])
                : [];
            return (
              <button
                key={task.id}
                ref={registerTabRef(task.id)}
                id={`pr-tab-${task.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="pr-stream-tabpanel"
                tabIndex={getTabIndex(task.id)}
                className={`pr-tab-pill${isSelected ? ' is-active' : ''}${merged ? ' is-merged' : ''}${tabRoles.length > 0 ? ' is-role-referenced' : ''}`}
                onClick={() => onSelectPrTask(task.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <GitPullRequest size={12} aria-hidden="true" />
                <span className="mono-value">
                  #{task.pipeline?.prNumber ?? task.id}
                </span>
                {(!task.pipeline?.prNumber ||
                  task.id !== `PR-${task.pipeline.prNumber}`) && (
                  <span className="pr-tab-id">{task.id}</span>
                )}
                {tabRoles[0] && (
                  <span className="pr-tab-role-dot" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {activePrTask && pipeline ? (
        <div
          id="pr-stream-tabpanel"
          role="tabpanel"
          aria-labelledby={activeTabId}
          tabIndex={0}
          className="pr-tabpanel-body"
        >
          <div className="pr-meta-strip">
            <span
              className="pr-meta-title"
              title={
                pipeline.prTitle
                  ? sanitizeDemoIdentity(pipeline.prTitle)
                  : undefined
              }
            >
              {sanitizeDemoIdentity(pipeline.prTitle ?? activePrTask.title)}
            </span>
            {showGitHubUi && (
              <code className="pr-branch-tag">{pipeline.branch}</code>
            )}
          </div>

          {activePrRoles.length > 0 && pipeline.prNumber && (
            <div
              className="pr-active-roles-banner"
              data-testid={`pr-active-role-badge-${pipeline.prNumber}`}
            >
              {activePrRoles.map((role) => (
                <span key={role.roleId} className="pr-active-role-badge">
                  <span className="pr-active-role-dot" aria-hidden="true" />
                  <span>
                    {getRoleDisplayName(role.roleId)} · {role.stageLabel}{' '}
                    <span className="mono-value">{role.progress}%</span>
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* Terminal Diff Preview */}
          <div className="terminal-diff-box">
            <div className="terminal-diff-header">
              <div className="terminal-dots" aria-hidden="true">
                <span className="tdot red" />
                <span className="tdot amber" />
                <span className="tdot emerald" />
              </div>
              <span className="terminal-filepath mono-value">
                {diffPreview.filePath}
              </span>
              <span className="terminal-stats mono-value">
                <span className="stat-add">+{diffPreview.additions}</span>
                {' / '}
                <span className="stat-del">-{diffPreview.deletions}</span>
              </span>
            </div>

            <div
              className="terminal-diff-body mono-value"
              tabIndex={0}
              role="region"
              aria-label={`代码差异预览 ${diffPreview.filePath}`}
            >
              {diffPreview.lines.map((line, idx) => {
                const prefix =
                  line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';
                const srDiffType =
                  line.type === 'add'
                    ? '新增行 '
                    : line.type === 'remove'
                      ? '删除行 '
                      : null;
                return (
                  <div
                    key={`${line.type}-${line.lineNumber}-${idx}`}
                    className={`diff-line diff-${line.type}`}
                  >
                    <span className="diff-prefix" aria-hidden="true">
                      {prefix}
                    </span>
                    {srDiffType && <span className="sr-only">{srDiffType}</span>}
                    <span className="diff-lineno">{line.lineNumber}</span>
                    <span className="diff-sep" aria-hidden="true">
                      |
                    </span>
                    <span className="diff-code">
                      {showGitHubUi ? line.content : sanitizeDemoCopy(line.content)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Checks Mini Bar */}
          <div className="pr-checks-strip">
            {pipeline.checks.map((check) => {
              if (check.status === 'failed') {
                const failureKey = `${activePrTask.id}:${check.name}`;
                const isExpanded = expandedFailureKey === failureKey;
                const failureSnippet = formatCiFailureSingleLine(
                  check.name,
                  check.failureSummary,
                );
                return (
                  <button
                    key={check.name}
                    type="button"
                    className={`check-pill check-failed check-failed-expandable${isExpanded ? ' is-expanded' : ''}`}
                    data-testid="pr-ci-failure-pill"
                    aria-expanded={isExpanded}
                    title={failureSnippet}
                    onClick={() =>
                      setExpandedFailureKey((prev) =>
                        prev === failureKey ? null : failureKey,
                      )
                    }
                  >
                    <XCircle
                      size={11}
                      className="check-pill-icon"
                      aria-hidden="true"
                    />
                    <span
                      className="check-pill-failure-text mono-value"
                      data-testid="pr-ci-failure-snippet"
                    >
                      {failureSnippet}
                    </span>
                    <span className="sr-only">：失败，点击展开或收起详情</span>
                  </button>
                );
              }
              const checkStatusLabel =
                check.status === 'passed'
                  ? '已通过'
                  : check.status === 'running'
                    ? '运行中'
                    : '等待中';
              return (
                <span
                  key={check.name}
                  className={`check-pill check-${check.status}`}
                >
                  {check.status === 'passed' && (
                    <CheckCircle2
                      size={11}
                      className="check-pill-icon"
                      aria-hidden="true"
                    />
                  )}
                  {check.status === 'running' && (
                    <Loader2
                      size={11}
                      className="check-pill-icon spin-icon"
                      aria-hidden="true"
                    />
                  )}
                  {check.status === 'pending' && (
                    <Clock
                      size={11}
                      className="check-pill-icon"
                      aria-hidden="true"
                    />
                  )}
                  <span className="mono-value">{check.name}</span>
                  <span className="sr-only">：{checkStatusLabel}</span>
                </span>
              );
            })}
          </div>

          {/* Action Footer */}
          <div className="pr-action-footer">
            <div className="pr-author-meta">
              <ShieldCheck size={15} className="text-cyan" aria-hidden="true" />
              <span>
                由 <strong>{ownerLoop?.name ?? activePrTask.loopId}</strong> 自动生成
              </span>
            </div>

            <div className="pr-action-buttons">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => onInspectTask(activePrTask)}
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>查看 PR 详情</span>
              </button>

              {githubSource === 'live' ? (
                <>
                  <span
                    className="pr-auto-merge-badge mono-value"
                    data-testid="pr-auto-merge-badge"
                    title={
                      showGitHubUi
                        ? '由 .github/workflows/auto-merge.yml 在 CI 通过后自动合入 main'
                        : 'CI 门禁全部通过后自动合入主分支'
                    }
                  >
                    <ShieldCheck size={12} aria-hidden="true" />
                    <span>
                      {showGitHubUi
                        ? isMerged
                          ? '已由 auto-merge.yml 合入'
                          : 'CI 通过后 auto-merge.yml 自动合入'
                        : isMerged
                          ? '已自动合入主分支'
                          : 'CI 通过后自动合入'}
                    </span>
                  </span>
                  {showGitHubUi && isSafeHttpUrl(pipeline.prUrl) && (
                    <a
                      href={pipeline.prUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="pr-github-review-link"
                      className={`merge-action-btn${isMerged ? ' is-merged' : ''}`}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>在 GitHub 审查 PR</span>
                    </a>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  data-testid="pr-merge-btn"
                  className={`merge-action-btn${isMerged ? ' is-merged' : ''}`}
                  disabled={isMerged}
                  onClick={() => onMergePr(activePrTask.id)}
                >
                  {isMerged ? (
                    <>
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>已合入 main</span>
                    </>
                  ) : (
                    <>
                      <GitMerge size={14} aria-hidden="true" />
                      <span>审查并合并</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="empty-bento-state">
          {showGitHubUi
            ? '当前暂无关联的 GitHub PR 代码流。本地草稿仅保存在浏览器中，不会自动创建 PR 流水线；提交真实 GitHub PR 后将在此实时同步。'
            : '当前暂无关联的 PR 代码流。本地草稿仅保存在浏览器中，不会自动创建 PR 流水线；提交真实 PR 后将在此实时同步。'}
        </div>
      )}

      {/* Real GitHub Pull Requests Stream */}
      {githubPulls.length > 0 && (
        <div
          className="github-pr-stream-section"
          data-testid="github-live-pr-list"
        >
          <div className="github-pr-stream-header">
            <span className="github-pr-stream-title">
              <GitPullRequest
                size={13}
                className="text-cyan"
                aria-hidden="true"
              />
              <span>
                {showGitHubUi ? 'GitHub 仓库 PR 实时流' : '实时 PR 代码流'}
              </span>
            </span>
            <span className="github-pr-stream-badge mono-value">
              {githubLoading
                ? '同步中...'
                : githubSource === 'live'
                  ? `实时 · ${githubPulls.length}`
                  : `演示 · ${githubPulls.length}`}
            </span>
          </div>

          <div
            {...getScrollRegionProps({
              className: 'github-pr-list',
              role: 'list',
              ariaLabel: showGitHubUi
                ? 'GitHub 仓库 Pull Requests 列表'
                : '实时 Pull Requests 列表',
            })}
          >
            {githubPulls.slice(0, 5).map((pr) => {
              const safePrUrl = isSafeHttpUrl(pr.url);
              const prRoles = activeRolesByPr.get(pr.number) ?? [];
              const prCi = resolveRecentPullCi(pr, workflowRuns, prTasksByNumber);
              const matchedTask = prTasksByNumber.get(pr.number);
              const displayTitle = sanitizeDemoCopy(pr.title);
              const stateClass =
                pr.state === 'MERGED'
                  ? 'is-merged'
                  : pr.state === 'CLOSED'
                    ? 'is-closed'
                    : 'is-open';
              const handleOpenRecentPr = () => {
                if (!matchedTask) return;
                onSelectPrTask(matchedTask.id);
                onInspectTask(matchedTask);
              };
              return (
                <div
                  key={pr.number}
                  role="listitem"
                  data-testid={`github-pr-row-${pr.number}`}
                  className={`github-pr-row${prRoles.length > 0 ? ' is-role-referenced' : ''}${matchedTask ? ' is-interactive' : ''}`}
                  tabIndex={matchedTask ? 0 : undefined}
                  aria-label={
                    matchedTask
                      ? `查看 PR #${pr.number} ${displayTitle} 详情`
                      : undefined
                  }
                  onClick={matchedTask ? handleOpenRecentPr : undefined}
                  onKeyDown={
                    matchedTask
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            handleOpenRecentPr();
                          }
                        }
                      : undefined
                  }
                  style={matchedTask ? { cursor: 'pointer' } : undefined}
                >
                  <div className="github-pr-row-top">
                    <span className="github-pr-number mono-value">
                      #{pr.number}
                    </span>
                    <span className={`gh-pr-state ${stateClass} mono-value`}>
                      {pr.state}
                    </span>
                    <span
                      className={`gh-pr-ci ci-${prCi.status}`}
                      data-testid={`github-pr-ci-badge-${pr.number}`}
                    >
                      {prCi.status === 'passed' && (
                        <CheckCircle2 size={10} aria-hidden="true" />
                      )}
                      {prCi.status === 'running' && (
                        <Loader2 size={10} className="spin-icon" aria-hidden="true" />
                      )}
                      {prCi.status === 'failed' && (
                        <XCircle size={10} aria-hidden="true" />
                      )}
                      {prCi.status === 'unknown' && (
                        <Clock size={10} aria-hidden="true" />
                      )}
                      <span>{prCi.label}</span>
                    </span>
                    <span
                      className="github-pr-title"
                      title={displayTitle}
                    >
                      {displayTitle}
                    </span>
                    {prRoles[0] && (
                      <span
                        className="pr-row-role-badge mono-value"
                        data-testid={`github-pr-role-badge-${pr.number}`}
                      >
                        {getRoleDisplayName(prRoles[0].roleId)} · {prRoles[0].stageLabel}
                      </span>
                    )}
                    {showGitHubUi && safePrUrl && (
                      <a
                        href={pr.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="github-pr-ext-link"
                        aria-label={`在 GitHub 打开 PR #${pr.number} ${pr.title}`}
                        title="在 GitHub 查看此 PR"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  {prCi.failureLine && (
                    <div
                      className="gh-pr-fail mono-value"
                      data-testid={`github-pr-failure-summary-${pr.number}`}
                      title={prCi.failureLine}
                    >
                      {prCi.failureLine}
                    </div>
                  )}
                  <div className="github-pr-row-meta">
                    {showGitHubUi && (
                      <span className="github-pr-branch mono-value" title={pr.branch}>
                        <GitBranch size={11} aria-hidden="true" />
                        <span>{pr.branch}</span>
                      </span>
                    )}
                    <span className="github-pr-time">
                      {formatRelativeTime(pr.updatedAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </BentoCard>
  );
});
