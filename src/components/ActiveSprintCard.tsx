import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  GitPullRequest,
  Pencil,
  RotateCcw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { KANBAN_STAGES, PRIORITY_OPTIONS } from '../data/seedData';
import {
  getRoleDisplayName,
  isRoleStateFresh,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
import type { GitHubDataSource } from '../types/github';
import type {
  KanbanStage,
  KanbanTask,
  LoopAgent,
  Priority,
  TaskFilters,
} from '../types/stitch';
import type { RoleTaskState } from '../types/workflow';
import { formatLabelInName } from '../utils/accessibleName';
import { getStageProgress } from '../utils/metrics';
import { buildTaskDispatchTemplate } from '../utils/storage';
import { BentoCard } from './BentoCard';

interface ActiveSprintCardProps {
  tasks: KanbanTask[];
  totalCount: number;
  sprintProgress: number;
  filters: TaskFilters;
  loopMap: Map<string, LoopAgent>;
  activePrTaskId: string | null;
  workflowRoles?: Record<string, RoleTaskState>;
  githubSource?: GitHubDataSource;
  highlighted?: boolean;
  onChangeFilters: (next: TaskFilters) => void;
  onResetFilters: () => void;
  onResetDemoData: () => void;
  onSelectTask: (task: KanbanTask) => void;
  onPreviewPr: (taskId: string) => void;
  onEditDraft?: (task: KanbanTask) => void;
  onDeleteDraft?: (taskId: string) => void;
}

export function ActiveSprintCard({
  tasks,
  totalCount,
  sprintProgress,
  filters,
  loopMap,
  activePrTaskId,
  workflowRoles,
  githubSource = 'demo',
  highlighted = false,
  onChangeFilters,
  onResetFilters,
  onResetDemoData,
  onSelectTask,
  onPreviewPr,
  onEditDraft,
  onDeleteDraft,
}: ActiveSprintCardProps) {
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, []);
  const isLive = githubSource === 'live';
  const activeSyncedRoles = Object.values(workflowRoles ?? {}).filter(
    (role): role is RoleTaskState =>
      isRoleStateFresh(role) && role.stage !== 'idle',
  );
  const activeLoop =
    filters.loopId !== 'ALL' ? loopMap.get(filters.loopId) : undefined;
  const hasActiveFilter =
    filters.loopId !== 'ALL' ||
    filters.stage !== 'ALL' ||
    filters.priority !== 'ALL' ||
    filters.search.trim().length > 0;

  const liveTasks = tasks.filter((t) => !t.isLocalDraft);
  const localDraftTasks = tasks.filter((t) => Boolean(t.isLocalDraft));

  const handleCopyDraftTemplate = async (task: KanbanTask) => {
    const template = buildTaskDispatchTemplate(task, loopMap.get(task.loopId));
    try {
      await navigator.clipboard?.writeText(template);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedDraftId(task.id);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      copyResetTimerRef.current = null;
      setCopiedDraftId((prev) => (prev === task.id ? null : prev));
    }, 2000);
  };

  const renderTaskRow = (task: KanbanTask) => {
    const loop = loopMap.get(task.loopId);
    const stageMeta = KANBAN_STAGES.find((s) => s.id === task.stage);
    const matchedRole = !task.isLocalDraft
      ? activeSyncedRoles.find(
          (r) =>
            (typeof r.prNumber === 'number' &&
              r.prNumber === task.pipeline?.prNumber) ||
            (r.taskId && r.taskId === task.id),
        )
      : undefined;
    const progress = matchedRole
      ? matchedRole.progress
      : getStageProgress(task.stage, task.progress);
    const isPreviewedPr = task.id === activePrTaskId;
    const isCopied = copiedDraftId === task.id;

    return (
      <div
        key={task.id}
        role="listitem"
        data-testid={`sprint-task-${task.id}`}
        className={`sprint-task-row${isPreviewedPr ? ' is-pr-active' : ''}${task.isLocalDraft ? ' is-local-draft' : ''}`}
      >
        <button
          type="button"
          className="sprint-task-main-btn"
          onClick={() => onSelectTask(task)}
          aria-describedby="sprint-task-open-hint"
        >
          <div className="sprint-task-top">
            <div className="sprint-task-badges">
              <span className="task-id-mono mono-value">{task.id}</span>
              <span className={`priority-tag priority-${task.priority}`}>
                {task.priority}
              </span>
              <span className={`stage-tag stage-${task.stage}`}>
                {stageMeta?.label ?? task.stage}
              </span>
              {task.isLocalDraft && (
                <span
                  className="local-draft-badge"
                  data-testid={`local-draft-badge-${task.id}`}
                >
                  本地草稿（未同步 GitHub）
                </span>
              )}
              {loop && (
                <span className={`loop-chip accent-${loop.accentColor}`}>
                  {loop.shortName}
                </span>
              )}
              {matchedRole && (
                <span
                  className="sprint-task-role-sync-badge mono-value"
                  data-testid={`sprint-role-sync-badge-${task.id}`}
                >
                  {matchedRole.stageLabel} · {matchedRole.progress}%
                </span>
              )}
            </div>

            <div className="sprint-task-right-meta">
              <span className="task-progress-pct mono-value">{progress}%</span>
              <ChevronRight
                size={14}
                className="row-chevron"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="sprint-task-title">{task.title}</div>

          <div className="sprint-task-bottom">
            <div className="mini-progress-track" aria-hidden="true">
              <div
                className={`mini-progress-fill stage-${task.stage}`}
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="task-updated-time">{task.updatedAt}</span>
          </div>
        </button>

        {task.isLocalDraft ? (
          <div className="draft-row-actions">
            <button
              type="button"
              className="pr-preview-chip draft-copy-chip"
              data-testid={`copy-draft-template-${task.id}`}
              onClick={() => void handleCopyDraftTemplate(task)}
              title="复制 GitHub Issue / Clara 派发模板"
            >
              {isCopied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
              <span>{isCopied ? '已复制' : '复制模板'}</span>
            </button>
            {onEditDraft && (
              <button
                type="button"
                className="pr-preview-chip draft-edit-chip"
                data-testid={`edit-draft-${task.id}`}
                onClick={() => onEditDraft(task)}
                aria-label={`编辑本地草稿 ${task.title}`}
                title="编辑此本地草稿"
              >
                <Pencil size={12} aria-hidden="true" />
                <span>编辑</span>
              </button>
            )}
            {onDeleteDraft && (
              <button
                type="button"
                className="pr-preview-chip draft-delete-chip"
                data-testid={`delete-draft-${task.id}`}
                onClick={() => onDeleteDraft(task.id)}
                aria-label={`删除本地草稿 ${task.title}`}
                title="删除此本地草稿"
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>删除</span>
              </button>
            )}
          </div>
        ) : (
          task.pipeline?.prNumber && (
            <button
              type="button"
              className={`pr-preview-chip${isPreviewedPr ? ' is-active' : ''}`}
              onClick={() => onPreviewPr(task.id)}
              aria-label={formatLabelInName(
                `#${task.pipeline.prNumber}`,
                `在 PR 代码流中预览 ${task.id} 的 PR`,
              )}
              title="切换到右侧 PR 代码流预览"
            >
              {isPreviewedPr ? (
                <Terminal size={12} aria-hidden="true" />
              ) : (
                <GitPullRequest size={12} aria-hidden="true" />
              )}
              <span className="mono-value">#{task.pipeline.prNumber}</span>
            </button>
          )
        )}
      </div>
    );
  };

  return (
    <BentoCard
      id="active-sprint"
      className="bento-cell-sprint"
      highlighted={highlighted}
      ariaLabelledBy="sprint-card-heading"
    >
      <div className="bento-header">
        <div>
          <div className="bento-eyebrow">
            <span className="eyebrow-dot violet" aria-hidden="true" />
            <span>
              {isLive
                ? 'LIVE SPRINT · GITHUB 实时任务流'
                : 'ACTIVE SPRINT · 离线演示任务流'}
            </span>
          </div>
          <h2 id="sprint-card-heading" className="bento-title">
            当前活跃冲刺 / 研发任务流
          </h2>
        </div>

        <div className="sprint-progress-badge">
          <span
            className="sprint-progress-pct mono-value"
            data-testid="sprint-progress-pct"
          >
            {sprintProgress}%
          </span>
          <span className="sprint-progress-label">综合推进</span>
        </div>
      </div>

      {/* Sprint Overall Progress Bar */}
      <div className="sprint-bar-track" aria-hidden="true">
        <div
          className="sprint-bar-fill"
          style={{ width: `${sprintProgress}%` }}
        />
      </div>

      {/* Synced Per-Role Real-Time Assignment & Progress Strip */}
      {activeSyncedRoles.length > 0 && (
        <div
          className="sprint-active-roles-strip"
          data-testid="sprint-active-roles-strip"
          aria-label="实时同步中的角色任务进度"
        >
          {activeSyncedRoles.map((role) => {
            const targetLoopId = ROLE_ID_TO_LOOP_ID[role.roleId];
            const isSelected = Boolean(
              targetLoopId && filters.loopId === targetLoopId,
            );
            return (
              <button
                key={role.roleId}
                type="button"
                data-testid={`sprint-role-chip-${role.roleId}`}
                className={`sprint-role-sync-chip${isSelected ? ' is-active' : ''}`}
                onClick={() => {
                  if (!targetLoopId) return;
                  onChangeFilters({
                    ...filters,
                    loopId: isSelected ? 'ALL' : targetLoopId,
                  });
                }}
                title={role.statusText || role.taskTitle || `${getRoleDisplayName(role.roleId)} ${role.stageLabel}`}
              >
                <span className="sprint-role-sync-name">
                  {getRoleDisplayName(role.roleId)}
                </span>
                <span className="sprint-role-sync-meta mono-value">
                  {role.stageLabel} · {role.progress}%
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Filters Row */}
      <div className="sprint-toolbar">
        <div
          className="stage-filter-pills"
          role="group"
          aria-label="按阶段筛选任务"
        >
          <button
            type="button"
            className={`filter-pill${filters.stage === 'ALL' ? ' is-active' : ''}`}
            aria-pressed={filters.stage === 'ALL'}
            onClick={() => onChangeFilters({ ...filters, stage: 'ALL' })}
          >
            全部 ({totalCount})
          </button>
          {KANBAN_STAGES.map((stage) => {
            const active = filters.stage === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                className={`filter-pill${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() =>
                  onChangeFilters({
                    ...filters,
                    stage: active ? 'ALL' : (stage.id as KanbanStage),
                  })
                }
              >
                {stage.label}
              </button>
            );
          })}
        </div>

        <div className="sprint-toolbar-right">
          <div
            className="priority-mini-group"
            role="group"
            aria-label="按优先级筛选"
          >
            {PRIORITY_OPTIONS.map((p) => {
              const active = filters.priority === p;
              return (
                <button
                  key={p}
                  type="button"
                  className={`priority-mini-btn priority-${p}${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      priority: active ? 'ALL' : (p as Priority),
                    })
                  }
                >
                  {p}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="ghost-icon-text-btn"
            onClick={onResetDemoData}
            title={
              isLive
                ? '清空本地新增任务并重新同步 GitHub 实时数据'
                : `重置为初始 ${loopMap.size}-Loop 演示数据`
            }
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>{isLive ? '重置本地' : '重置数据'}</span>
          </button>
        </div>
      </div>

      {/* Active Loop / Filter Chip */}
      {hasActiveFilter && (
        <div className="active-filter-banner">
          <span className="active-filter-text">
            当前显示 <strong className="mono-value">{tasks.length}</strong> /{' '}
            <span className="mono-value">{totalCount}</span> 项任务
            {activeLoop && (
              <>
                {' · '}已联动 Loop：<strong>{activeLoop.name}</strong> (
                <code className="mono-value">{activeLoop.id}</code>)
              </>
            )}
            {filters.search.trim() && (
              <>
                {' · '}关键词：「<strong>{filters.search.trim()}</strong>」
              </>
            )}
          </span>
          <button
            type="button"
            className="clear-filter-btn"
            onClick={onResetFilters}
          >
            <X size={12} aria-hidden="true" />
            <span>清除筛选</span>
          </button>
        </div>
      )}

      {/* Task Stream List */}
      <span id="sprint-task-open-hint" className="sr-only">
        点击查看任务详情抽屉
      </span>
      <div className="sprint-task-list">
        {tasks.length === 0 ? (
          <div className="empty-bento-state" role="status">
            当前筛选条件下暂无匹配任务，请尝试切换阶段或清除筛选条件。
          </div>
        ) : (
          <>
            {liveTasks.length > 0 && (
              <div
                className="sprint-task-list-group"
                role="list"
                aria-label="冲刺研发任务列表"
              >
                {liveTasks.map(renderTaskRow)}
              </div>
            )}
            {localDraftTasks.length > 0 && (
              <>
                <div
                  id="sprint-local-drafts-heading"
                  className="sprint-local-drafts-divider"
                  data-testid="sprint-local-drafts-section"
                >
                  <span className="local-draft-badge">
                    本地草稿（未同步 GitHub） · {localDraftTasks.length}
                  </span>
                  <span className="sprint-local-drafts-hint">
                    {isLive
                      ? '仅保存在浏览器 localStorage，与实时 GitHub PR 分离显示'
                      : '仅保存在浏览器 localStorage，切换实时/演示模式均保留'}
                  </span>
                </div>
                <div
                  className="sprint-task-list-group"
                  role="list"
                  aria-labelledby="sprint-local-drafts-heading"
                >
                  {localDraftTasks.map(renderTaskRow)}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </BentoCard>
  );
}
