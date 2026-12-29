import { useEffect, useRef, useState } from 'react';
import '../styles/overlays.css';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Loader2,
  Pencil,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CI_FAILURE_FALLBACK_SUMMARY,
  formatCiFailureCopyText,
  normalizeCiFailureSummary,
  type CiFailureSummary,
} from '../../shared/ciFailureSummary';
import {
  CLARA_COORDINATION_DUTIES,
  CLARA_LOOP_ID,
  PERMANENT_OFFICE_CHARACTERS,
} from '../data/officeCharacters';
import { AUTONOMY_META, KANBAN_STAGES } from '../data/seedData';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import { formatLabelInName } from '../utils/accessibleName';
import { getScrollRegionProps } from '../utils/accessibleScrollRegion';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoCopy,
  sanitizeDemoIdentity,
} from '../config/features';
import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubPullRequest,
} from '../types/github';
import type {
  CICheckStatus,
  KanbanStage,
  KanbanTask,
  LoopAgent,
} from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { buildTaskDispatchTemplate, isSafeHttpUrl } from '../utils/storage';
import { buildTaskStageTimeline } from '../utils/taskTimeline';

export interface TaskDetailDrawerProps {
  task: KanbanTask | null;
  loop?: LoopAgent;
  githubSource?: GitHubDataSource;
  workflow?: ResolvedWorkflowState | null;
  githubPull?: GitHubPullRequest | null;
  latestCommit?: GitHubCommitSummary | null;
  returnFocusTo?: HTMLElement | null;
  onMountChange?: (mounted: boolean) => void;
  onClose: () => void;
  onMoveStage: (taskId: string, nextStage: KanbanStage) => void;
  onMergePr: (taskId: string) => void;
  onEditDraft?: (task: KanbanTask) => void;
  onDeleteDraft?: (taskId: string) => void;
}

const CODING_STATUS_LABEL: Record<string, string> = {
  queued: '排队中',
  running: '编码执行中',
  completed: '已完成提交',
  failed: '执行失败',
};

const PR_STATUS_LABEL: Record<string, string> = {
  draft: 'Draft PR',
  open: 'Open · 待评审',
  changes_requested: 'Changes Requested · 待修改',
  merged: 'Merged · 已合入',
  closed: 'Closed · 未合入关闭',
};

function CheckIcon({ status }: { status: CICheckStatus }) {
  switch (status) {
    case 'passed':
      return <CheckCircle2 size={15} color="#10B981" aria-hidden="true" />;
    case 'failed':
      return <XCircle size={15} color="#EF4444" aria-hidden="true" />;
    case 'running':
      return <Loader2 size={15} color="#06B6D4" aria-hidden="true" />;
    default:
      return <Clock size={15} color="#A1A1AA" aria-hidden="true" />;
  }
}

export function TaskDetailDrawer({
  task,
  loop,
  githubSource = 'demo',
  workflow = null,
  githubPull = null,
  latestCommit = null,
  returnFocusTo = null,
  onMountChange,
  onClose,
  onMoveStage,
  onMergePr,
  onEditDraft,
  onDeleteDraft,
}: TaskDetailDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const [ciCopyState, setCiCopyState] = useState<{
    checkKey: string;
    status: 'copied' | 'failed';
  } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const copyResetTimerRef = useRef<number | null>(null);
  const ciCopyResetTimerRef = useRef<number | null>(null);
  const deleteConfirmTimerRef = useRef<number | null>(null);

  const clearCopyResetTimer = () => {
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  };

  const clearCiCopyResetTimer = () => {
    if (ciCopyResetTimerRef.current !== null) {
      window.clearTimeout(ciCopyResetTimerRef.current);
      ciCopyResetTimerRef.current = null;
    }
  };

  const clearDeleteConfirmTimer = () => {
    if (deleteConfirmTimerRef.current !== null) {
      window.clearTimeout(deleteConfirmTimerRef.current);
      deleteConfirmTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearCopyResetTimer();
    clearCiCopyResetTimer();
    clearDeleteConfirmTimer();
    setCopyStatus('idle');
    setCiCopyState(null);
    setConfirmingDelete(false);
  }, [task?.id]);

  useEffect(() => {
    return () => {
      clearCopyResetTimer();
      clearCiCopyResetTimer();
      clearDeleteConfirmTimer();
    };
  }, []);

  const isDrawerOpen = Boolean(task);

  useEffect(() => {
    if (!isDrawerOpen) return;
    onMountChange?.(true);
    return () => {
      onMountChange?.(false);
    };
  }, [isDrawerOpen, onMountChange]);

  useOverlayFocus({
    isOpen: isDrawerOpen,
    containerRef: panelRef,
    initialFocusRef: closeButtonRef,
    returnFocusTo,
    mode: 'modal',
    onClose,
  });

  if (!task) return null;

  const isLive = githubSource === 'live';
  const isLocalDraft = Boolean(task.isLocalDraft);
  const isLiveReadOnly = isLive && !isLocalDraft;
  const hasSafePrUrl = isSafeHttpUrl(task.pipeline?.prUrl);
  const isMerged = task.pipeline?.prStatus === 'merged';
  const canMergeInDemo =
    !isLive && Boolean(task.pipeline?.prNumber) && !isMerged;
  const currentStageMeta = KANBAN_STAGES.find((s) => s.id === task.stage);
  const stageTimeline = buildTaskStageTimeline(task, {
    workflow,
    githubPull,
    latestCommit,
    githubSource,
  });

  const handleCopyTemplate = async () => {
    const template = buildTaskDispatchTemplate(task, loop);
    let nextStatus: 'copied' | 'failed' = 'failed';
    try {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.clipboard?.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(template);
        nextStatus = 'copied';
      }
    } catch {
      nextStatus = 'failed';
    }
    setCopyStatus(nextStatus);
    clearCopyResetTimer();
    copyResetTimerRef.current = window.setTimeout(() => {
      copyResetTimerRef.current = null;
      setCopyStatus('idle');
    }, 2000);
  };

  const handleCopyCiFailure = async (
    checkKey: string,
    checkName: string,
    failureSummary?: CiFailureSummary | null,
  ) => {
    const text = formatCiFailureCopyText(checkName, failureSummary);
    let nextStatus: 'copied' | 'failed' = 'failed';
    try {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.clipboard?.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(text);
        nextStatus = 'copied';
      }
    } catch {
      nextStatus = 'failed';
    }
    setCiCopyState({ checkKey, status: nextStatus });
    clearCiCopyResetTimer();
    ciCopyResetTimerRef.current = window.setTimeout(() => {
      ciCopyResetTimerRef.current = null;
      setCiCopyState(null);
    }, 2000);
  };

  const handleRequestDeleteDraft = () => {
    if (confirmingDelete) {
      clearDeleteConfirmTimer();
      setConfirmingDelete(false);
      onDeleteDraft?.(task.id);
      return;
    }
    clearDeleteConfirmTimer();
    setConfirmingDelete(true);
    deleteConfirmTimerRef.current = window.setTimeout(() => {
      deleteConfirmTimerRef.current = null;
      setConfirmingDelete(false);
    }, 4500);
  };

  const handleCancelDeleteDraft = () => {
    clearDeleteConfirmTimer();
    setConfirmingDelete(false);
  };

  return (
    <div
      className="overlay-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-task-title"
        tabIndex={-1}
      >
        <div className="panel-header">
          <div>
            <div className="drawer-badges-row">
              <span className="task-id-mono mono-value">{task.id}</span>
              <span className={`priority-tag priority-${task.priority}`}>
                {task.priority}
              </span>
              <span className="altitude-pill mono-value">{task.altitude}</span>
              {isLocalDraft && (
                <span
                  className="local-draft-badge"
                  data-testid="drawer-local-draft-badge"
                >
                  {SHOW_GITHUB_UI ? '本地草稿（未同步 GitHub）' : '本地草稿'}
                </span>
              )}
            </div>
            <h2 id="drawer-task-title" className="panel-title">
              {sanitizeDemoIdentity(task.title)}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="关闭任务详情"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div
          {...getScrollRegionProps({
            className: 'panel-body',
            role: 'region',
            ariaLabel: '任务详情内容',
          })}
        >
          <div className="detail-section">
            {isLiveReadOnly ? (
              <>
                <span className="detail-label">当前研发阶段（只读）</span>
                <div
                  className="detail-box detail-stage-readonly"
                  data-testid="drawer-stage-readonly"
                >
                  <span className={`stage-tag stage-${task.stage}`}>
                    {currentStageMeta
                      ? `${currentStageMeta.label} / ${currentStageMeta.englishLabel}`
                      : task.stage}
                  </span>
                  <span className="detail-muted-text">
                    {SHOW_GITHUB_UI
                      ? '由 GitHub 与 Clara 实时同步，阶段变更请通过 GitHub PR / Actions 推进'
                      : '由 Clara 工作流引擎实时同步，阶段变更请通过研发流水线推进'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <label htmlFor="drawer-stage-select" className="detail-label">
                  当前研发阶段
                </label>
                <select
                  id="drawer-stage-select"
                  className="dark-select"
                  value={task.stage}
                  onChange={(e) =>
                    onMoveStage(task.id, e.target.value as KanbanStage)
                  }
                >
                  {KANBAN_STAGES.map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.label} / {stage.englishLabel}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="detail-section">
            <div className="detail-box-header">
              <h3 className="detail-label">交付阶段时间线</h3>
              <span className="timeline-summary mono-value">
                已完成 {stageTimeline.completedCount}/{stageTimeline.totalCount}
                {stageTimeline.elapsedSummary
                  ? ` · ${stageTimeline.elapsedSummary}`
                  : ''}
              </span>
            </div>
            <ol
              className="drawer-stage-timeline"
              data-testid="drawer-stage-timeline"
              aria-label="任务六步交付时间线"
            >
              {stageTimeline.steps.map((step) => {
                const statusText =
                  step.status === 'completed'
                    ? '已完成'
                    : step.status === 'failed'
                      ? '失败'
                      : step.status === 'current'
                        ? '进行中'
                        : '待开始';
                return (
                  <li
                    key={step.id}
                    className={`timeline-step is-${step.status}`}
                    data-testid={`timeline-step-${step.id}`}
                    data-status={step.status}
                    aria-current={step.status === 'current' ? 'step' : undefined}
                  >
                    <span className="timeline-step-node" aria-hidden="true">
                      {step.status === 'completed' ? (
                        <Check size={10} />
                      ) : step.status === 'failed' ? (
                        <X size={10} />
                      ) : (
                        <span className="timeline-step-dot" />
                      )}
                    </span>
                    <span className="timeline-step-label">{step.label}</span>
                    <span className="sr-only">（{statusText}）</span>
                    {step.meta && (
                      <span
                        className="timeline-step-meta mono-value"
                        data-testid={`timeline-step-meta-${step.id}`}
                        title={step.meta}
                      >
                        {step.meta}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="detail-section">
            <h3 className="detail-label">所属角色与自主级别</h3>
            <div className="detail-box">
              <div className="detail-box-header">
                <strong className="detail-loop-name">
                  <Bot size={15} className="text-cyan" aria-hidden="true" />
                  {loop ? loop.name : task.loopId}
                </strong>
                {loop && (
                  <span className="autonomy-pill mono-value">
                    {loop.autonomyLevel} ·{' '}
                    {AUTONOMY_META[loop.autonomyLevel].shortLabel}
                  </span>
                )}
              </div>
              {loop && PERMANENT_OFFICE_CHARACTERS[loop.id] && (
                <div
                  className="detail-role-subtitle"
                  data-testid="drawer-role-subtitle"
                >
                  {PERMANENT_OFFICE_CHARACTERS[loop.id].roleTitle}
                </div>
              )}
              {loop && (
                <p className="detail-muted-text">
                  {sanitizeDemoCopy(loop.responsibility)}
                </p>
              )}
              {loop?.id === CLARA_LOOP_ID && (
                <ul
                  className="detail-clara-duties"
                  data-testid="clara-drawer-duties"
                  aria-label="Clara 核心统筹职责"
                >
                  {CLARA_COORDINATION_DUTIES.map((duty) => (
                    <li key={duty} className="detail-clara-duty-item">
                      {duty}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="detail-section">
            <h3 className="detail-label">任务说明与洞察背景</h3>
            <div className="detail-box">
              <p className="detail-paragraph">
                {sanitizeDemoCopy(task.description)}
              </p>
              <p className="detail-insight-line">
                <strong>智能体洞察摘要：</strong>
                {sanitizeDemoCopy(task.insightSummary)}
              </p>
            </div>
          </div>

          {task.solutionProposal && (
            <div className="detail-section">
              <h3 className="detail-label">技术方案评估</h3>
              <div className="detail-box">
                <p className="detail-paragraph">
                  {sanitizeDemoCopy(task.solutionProposal)}
                </p>
              </div>
            </div>
          )}

          <div className="detail-section">
            <h3 className="detail-label">编码任务与 PR 流水线状态</h3>
            {task.pipeline ? (
              <div className="detail-box detail-pipeline-box">
                <div className="detail-box-header">
                  <span className="detail-loop-name mono-value">
                    <Terminal size={14} className="text-violet" aria-hidden="true" />
                    编码任务 {task.pipeline.codingTaskId}
                  </span>
                  <span
                    className={`ci-status-badge ci-${
                      task.pipeline.codingStatus === 'completed'
                        ? 'passed'
                        : task.pipeline.codingStatus === 'failed'
                          ? 'failed'
                          : 'running'
                    }`}
                  >
                    {CODING_STATUS_LABEL[task.pipeline.codingStatus]}
                  </span>
                </div>

                {SHOW_GITHUB_UI && task.pipeline.branch && (
                  <div className="detail-branch-row mono-value">
                    <GitBranch size={14} aria-hidden="true" />
                    <span>{task.pipeline.branch}</span>
                  </div>
                )}

                {task.pipeline.prNumber && (
                  <div className="detail-pr-row">
                    <div className="detail-pr-left">
                      <GitPullRequest
                        size={14}
                        className="text-cyan"
                        aria-hidden="true"
                      />
                      <strong className="mono-value">
                        PR #{task.pipeline.prNumber}
                      </strong>
                      {task.pipeline.prStatus && (
                        <span
                          className={`pr-state-badge pr-${task.pipeline.prStatus}`}
                        >
                          {PR_STATUS_LABEL[task.pipeline.prStatus]}
                        </span>
                      )}
                    </div>
                    {SHOW_GITHUB_UI && hasSafePrUrl && (
                      <a
                        href={task.pipeline.prUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="secondary-btn"
                      >
                        <span>GitHub PR</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                {task.pipeline.prTitle && (
                  <div className="detail-muted-text">
                    {sanitizeDemoCopy(task.pipeline.prTitle)}
                  </div>
                )}

                <div>
                  <div className="detail-label" style={{ marginBottom: 8 }}>
                    CI 检查项 ({task.pipeline.checks.length})
                  </div>
                  <ul className="ci-list">
                    {task.pipeline.checks.map((check) => {
                      const isFailed = check.status === 'failed';
                      const normalizedFailure = isFailed
                        ? normalizeCiFailureSummary(check.failureSummary)
                        : null;
                      const checkKey = `${task.id}:${check.name}`;
                      const checkCopyStatus =
                        ciCopyState?.checkKey === checkKey
                          ? ciCopyState.status
                          : 'idle';
                      return (
                        <li
                          key={check.name}
                          className={`ci-item${isFailed ? ' is-failed' : ''}`}
                        >
                          <div className="ci-item-row">
                            <span className="ci-item-name mono-value">
                              <CheckIcon status={check.status} />
                              {check.name}
                            </span>
                            <span className="ci-item-right">
                              <span className="ci-duration mono-value">
                                {check.duration}
                              </span>
                              <span
                                className={`ci-mini-badge ci-${check.status} mono-value`}
                              >
                                {check.status}
                              </span>
                            </span>
                          </div>
                          {isFailed && (
                            <div
                              className="ci-failure-block"
                              data-testid="drawer-ci-failure-summary"
                            >
                              <div className="ci-failure-header">
                                <div className="ci-failure-meta">
                                  <span className="ci-failure-title mono-value">
                                    {normalizedFailure?.checkName || check.name}
                                  </span>
                                  {normalizedFailure?.stepName && (
                                    <span className="ci-failure-step mono-value">
                                      步骤: {normalizedFailure.stepName}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  className={`ci-failure-copy-btn${
                                    checkCopyStatus === 'copied'
                                      ? ' is-copied'
                                      : checkCopyStatus === 'failed'
                                        ? ' is-copy-failed'
                                        : ''
                                  }`}
                                  data-testid="drawer-copy-ci-failure-btn"
                                  aria-label={formatLabelInName(
                                    checkCopyStatus === 'copied'
                                      ? '已复制'
                                      : checkCopyStatus === 'failed'
                                        ? '复制失败'
                                        : '复制摘要',
                                    `${normalizedFailure?.checkName || check.name} 失败摘要`,
                                  )}
                                  onClick={() =>
                                    void handleCopyCiFailure(
                                      checkKey,
                                      check.name,
                                      check.failureSummary,
                                    )
                                  }
                                >
                                  {checkCopyStatus === 'copied' ? (
                                    <Check size={12} aria-hidden="true" />
                                  ) : checkCopyStatus === 'failed' ? (
                                    <AlertCircle size={12} aria-hidden="true" />
                                  ) : (
                                    <Copy size={12} aria-hidden="true" />
                                  )}
                                  <span>
                                    {checkCopyStatus === 'copied'
                                      ? '已复制'
                                      : checkCopyStatus === 'failed'
                                        ? '复制失败'
                                        : '复制摘要'}
                                  </span>
                                </button>
                              </div>
                              <p className="ci-failure-text mono-value">
                                {normalizedFailure?.summary ??
                                  CI_FAILURE_FALLBACK_SUMMARY}
                              </p>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="detail-box detail-muted-text">
                {isLocalDraft
                  ? SHOW_GITHUB_UI
                    ? '本地草稿仅保存在浏览器 localStorage，不会自动创建分支、GitHub PR 或 CI 检查项；可复制派发模板提交至 GitHub Issue 或 Clara。'
                    : '本地草稿仅保存在浏览器 localStorage，不会自动创建分支、PR 或 CI 检查项；可复制派发模板提交给 Clara。'
                  : SHOW_GITHUB_UI
                    ? '当前任务尚未关联 GitHub PR 或 CI 检查项。'
                    : '当前任务尚未关联 PR 或 CI 检查项。'}
              </div>
            )}
          </div>
        </div>

        <div className="panel-footer">
          {isLocalDraft && (
            <>
              <button
                type="button"
                className={`secondary-btn${copyStatus === 'failed' ? ' is-copy-failed' : ''}`}
                data-testid="drawer-copy-template-btn"
                onClick={() => void handleCopyTemplate()}
              >
                {copyStatus === 'copied' ? (
                  <Check size={14} aria-hidden="true" />
                ) : copyStatus === 'failed' ? (
                  <AlertCircle size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                <span>
                  {copyStatus === 'copied'
                    ? '已复制派发模板'
                    : copyStatus === 'failed'
                      ? '复制失败'
                      : '复制派发模板'}
                </span>
              </button>
              {onEditDraft && (
                <button
                  type="button"
                  className="secondary-btn"
                  data-testid="drawer-edit-draft-btn"
                  aria-label={formatLabelInName('编辑草稿', task.title)}
                  onClick={() => {
                    onClose();
                    onEditDraft(task);
                  }}
                >
                  <Pencil size={14} aria-hidden="true" />
                  <span>编辑草稿</span>
                </button>
              )}
              {onDeleteDraft && (
                <>
                  <button
                    type="button"
                    className={`secondary-btn draft-delete-btn${confirmingDelete ? ' is-confirming' : ''}`}
                    data-testid="drawer-delete-draft-btn"
                    aria-label={formatLabelInName(
                      confirmingDelete ? '确认删除草稿' : '删除草稿',
                      task.title,
                    )}
                    onClick={handleRequestDeleteDraft}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>{confirmingDelete ? '确认删除草稿' : '删除草稿'}</span>
                  </button>
                  {confirmingDelete && (
                    <button
                      type="button"
                      className="secondary-btn"
                      data-testid="drawer-cancel-delete-btn"
                      onClick={handleCancelDeleteDraft}
                    >
                      取消
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {isLive && task.pipeline?.prNumber && (
            <>
              <span
                className="pr-auto-merge-badge mono-value"
                data-testid="drawer-auto-merge-badge"
                title={
                  SHOW_GITHUB_UI
                    ? '由 .github/workflows/auto-merge.yml 在 CI 通过后自动合入 main'
                    : 'CI 门禁全部通过后自动合入主分支'
                }
              >
                <ShieldCheck size={12} aria-hidden="true" />
                <span>
                  {SHOW_GITHUB_UI
                    ? isMerged
                      ? '已由 auto-merge.yml 合入'
                      : 'auto-merge.yml 自动合入'
                    : isMerged
                      ? '已自动合入'
                      : 'CI 通过后自动合入'}
                </span>
              </span>
              {SHOW_GITHUB_UI && hasSafePrUrl && (
                <a
                  href={task.pipeline.prUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="drawer-github-review-link"
                  className={`merge-action-btn${isMerged ? ' is-merged' : ''}`}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>在 GitHub 审查 PR</span>
                </a>
              )}
            </>
          )}
          {canMergeInDemo && (
            <button
              type="button"
              className="merge-action-btn"
              onClick={() => onMergePr(task.id)}
            >
              <GitMerge size={14} aria-hidden="true" />
              <span>审查并合并 PR</span>
            </button>
          )}
          <button type="button" className="secondary-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
