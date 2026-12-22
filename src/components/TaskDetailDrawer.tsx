import { useEffect, useRef } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Loader2,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { AUTONOMY_META, KANBAN_STAGES } from '../data/seedData';
import type {
  CICheckStatus,
  KanbanStage,
  KanbanTask,
  LoopAgent,
} from '../types/stitch';
import { isSafeHttpUrl } from '../utils/storage';

interface TaskDetailDrawerProps {
  task: KanbanTask | null;
  loop?: LoopAgent;
  onClose: () => void;
  onMoveStage: (taskId: string, nextStage: KanbanStage) => void;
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
};

function CheckIcon({ status }: { status: CICheckStatus }) {
  switch (status) {
    case 'passed':
      return <CheckCircle2 size={15} color="#047857" aria-hidden="true" />;
    case 'failed':
      return <XCircle size={15} color="#b91c1c" aria-hidden="true" />;
    case 'running':
      return <Loader2 size={15} color="#0369a1" aria-hidden="true" />;
    default:
      return <Clock size={15} color="#475569" aria-hidden="true" />;
  }
}

export function TaskDetailDrawer({
  task,
  loop,
  onClose,
  onMoveStage,
}: TaskDetailDrawerProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!task) return;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [task, onClose]);

  if (!task) return null;

  const hasSafePrUrl = isSafeHttpUrl(task.pipeline?.prUrl);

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
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-task-title"
      >
        <div className="panel-header">
          <div>
            <div className="task-badges" style={{ marginBottom: 8 }}>
              <span className="task-id">{task.id}</span>
              <span className={`badge priority-${task.priority}`}>
                {task.priority}
              </span>
              <span className="badge altitude-badge">{task.altitude}</span>
            </div>
            <h2 id="drawer-task-title" className="panel-title">
              {task.title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭任务详情"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="panel-body">
          <div className="detail-section">
            <label htmlFor="drawer-stage-select" className="detail-label">
              当前研发阶段
            </label>
            <select
              id="drawer-stage-select"
              className="select"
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
          </div>

          <div className="detail-section">
            <h3 className="detail-label">所属 Loop 与自主级别</h3>
            <div className="detail-box">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 6,
                }}
              >
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Bot size={15} aria-hidden="true" />
                  {loop ? `${loop.name} (${loop.id})` : task.loopId}
                </strong>
                {loop && (
                  <span className="autonomy-code">
                    {loop.autonomyLevel} ·{' '}
                    {AUTONOMY_META[loop.autonomyLevel].shortLabel}
                  </span>
                )}
              </div>
              {loop && <div>{loop.responsibility}</div>}
            </div>
          </div>

          <div className="detail-section">
            <h3 className="detail-label">任务说明与洞察背景</h3>
            <div className="detail-box">
              <p style={{ margin: '0 0 8px' }}>{task.description}</p>
              <p style={{ margin: 0, color: '#0f172a' }}>
                <strong>Loop 洞察摘要：</strong>
                {task.insightSummary}
              </p>
            </div>
          </div>

          {task.solutionProposal && (
            <div className="detail-section">
              <h3 className="detail-label">技术方案评估</h3>
              <div className="detail-box">{task.solutionProposal}</div>
            </div>
          )}

          <div className="detail-section">
            <h3 className="detail-label">编码任务与 PR 流水线状态</h3>
            {task.pipeline ? (
              <div className="detail-box" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <Terminal size={14} aria-hidden="true" />
                    编码任务 {task.pipeline.codingTaskId}
                  </span>
                  <span className={`badge badge-${task.pipeline.codingStatus === 'completed' ? 'passed' : task.pipeline.codingStatus === 'failed' ? 'failed' : 'running'}`}>
                    {CODING_STATUS_LABEL[task.pipeline.codingStatus]}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'ui-monospace, monospace', fontSize: '0.78rem' }}>
                  <GitBranch size={14} aria-hidden="true" />
                  <span>{task.pipeline.branch}</span>
                </div>

                {task.pipeline.prNumber && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 8,
                      borderTop: '1px dashed #cbd5e1',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <GitPullRequest size={14} aria-hidden="true" />
                      <strong>PR #{task.pipeline.prNumber}</strong>
                      {task.pipeline.prStatus && (
                        <span className={`badge badge-${task.pipeline.prStatus}`}>
                          {PR_STATUS_LABEL[task.pipeline.prStatus]}
                        </span>
                      )}
                    </div>
                    {hasSafePrUrl && (
                      <a
                        href={task.pipeline.prUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        查看 PR
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                {task.pipeline.prTitle && (
                  <div style={{ fontSize: '0.82rem', color: '#334155' }}>
                    {task.pipeline.prTitle}
                  </div>
                )}

                <div style={{ marginTop: 4 }}>
                  <div className="detail-label" style={{ marginBottom: 6 }}>
                    CI 检查项 ({task.pipeline.checks.length})
                  </div>
                  <ul className="ci-list">
                    {task.pipeline.checks.map((check) => (
                      <li key={check.name} className="ci-item">
                        <span className="ci-item-name">
                          <CheckIcon status={check.status} />
                          {check.name}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: '0.74rem', color: '#475569' }}>
                            {check.duration}
                          </span>
                          <span className={`badge badge-${check.status}`}>
                            {check.status}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="detail-box">
                当前任务尚未触发自动编码流水线。流转至「编码执行」阶段后可自动创建分支与 PR 检查项。
              </div>
            )}
          </div>
        </div>

        <div className="panel-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
        </div>
      </aside>
    </div>
  );
}
