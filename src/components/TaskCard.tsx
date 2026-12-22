import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  GitPullRequest,
  XCircle,
} from 'lucide-react';
import { KANBAN_STAGES } from '../data/seedData';
import type {
  CICheckStatus,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  PRStatus,
} from '../types/stitch';
import { getPipelineOverallCiStatus } from '../utils/metrics';
import { handleSpotlightMouseMove } from '../utils/spotlight';

interface TaskCardProps {
  task: KanbanTask;
  loop?: LoopAgent;
  onMoveStage: (taskId: string, nextStage: KanbanStage) => void;
  onSelectTask: (task: KanbanTask) => void;
  onDragStart: (taskId: string) => void;
}

const PR_STATUS_LABELS: Record<PRStatus, string> = {
  draft: 'Draft PR',
  open: 'Open PR',
  changes_requested: '待修改',
  merged: '已合入',
};

const CI_STATUS_LABELS: Record<CICheckStatus, string> = {
  passed: 'CI 通过',
  running: 'CI 运行中',
  failed: 'CI 失败',
  pending: 'CI 待执行',
};

function CiStatusIcon({ status }: { status: CICheckStatus }) {
  switch (status) {
    case 'passed':
      return <CheckCircle2 size={12} aria-hidden="true" />;
    case 'failed':
      return <XCircle size={12} aria-hidden="true" />;
    case 'running':
      return <span className="ci-pulse-dot" aria-hidden="true" />;
    default:
      return <Clock size={12} aria-hidden="true" />;
  }
}

export function TaskCard({
  task,
  loop,
  onMoveStage,
  onSelectTask,
  onDragStart,
}: TaskCardProps) {
  const stageIndex = KANBAN_STAGES.findIndex((s) => s.id === task.stage);
  const prevStage = stageIndex > 0 ? KANBAN_STAGES[stageIndex - 1] : null;
  const nextStage =
    stageIndex < KANBAN_STAGES.length - 1
      ? KANBAN_STAGES[stageIndex + 1]
      : null;

  const overallCi = task.pipeline
    ? getPipelineOverallCiStatus(task.pipeline.checks)
    : null;

  return (
    <article
      className="task-card spotlight-card"
      draggable
      onMouseMove={handleSpotlightMouseMove}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(task.id);
      }}
      data-testid={`task-card-${task.id}`}
    >
      <div className="task-card-top">
        <div className="task-badges">
          <span className={`badge priority-${task.priority}`}>
            {task.priority}
          </span>
          <span className="badge altitude-badge mono">{task.altitude}</span>
        </div>
        <span className="task-id mono">{task.id}</span>
      </div>

      <button
        type="button"
        className="task-title-btn"
        onClick={() => onSelectTask(task)}
      >
        {task.title}
      </button>

      <div className="task-loop-row">
        <span className="task-loop-tag">
          <Bot size={13} aria-hidden="true" />
          {loop ? loop.name : task.loopId}
        </span>
        <span className="task-updated tabular-nums">{task.updatedAt}</span>
      </div>

      {task.pipeline && (
        <div className="task-pipeline-box">
          <span className="task-pr-label mono">
            <GitPullRequest size={13} aria-hidden="true" />
            {task.pipeline.prNumber
              ? `PR #${task.pipeline.prNumber}`
              : task.pipeline.codingTaskId}
          </span>

          <div className="task-badges">
            {task.pipeline.prStatus && (
              <span className={`badge badge-${task.pipeline.prStatus}`}>
                {PR_STATUS_LABELS[task.pipeline.prStatus]}
              </span>
            )}
            {overallCi && (
              <span className={`badge badge-${overallCi}`}>
                <CiStatusIcon status={overallCi} />
                {CI_STATUS_LABELS[overallCi]}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="task-card-actions">
        <div className="stage-move-group">
          <button
            type="button"
            className="icon-btn"
            disabled={!prevStage}
            title={prevStage ? `移回「${prevStage.label}」` : '已在首个阶段'}
            aria-label={
              prevStage
                ? `将任务 ${task.title} 移回${prevStage.label}`
                : `任务 ${task.title} 已在首个阶段`
            }
            onClick={() => prevStage && onMoveStage(task.id, prevStage.id)}
          >
            <ArrowLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!nextStage}
            title={nextStage ? `推进至「${nextStage.label}」` : '已完成'}
            aria-label={
              nextStage
                ? `将任务 ${task.title} 推进至${nextStage.label}`
                : `任务 ${task.title} 已在最后阶段`
            }
            onClick={() => nextStage && onMoveStage(task.id, nextStage.id)}
          >
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onSelectTask(task)}
          aria-label={`查看任务 ${task.title} 详情`}
        >
          <Eye size={13} aria-hidden="true" />
          详情
        </button>
      </div>
    </article>
  );
}
