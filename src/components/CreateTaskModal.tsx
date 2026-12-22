import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { KANBAN_STAGES, PRIORITY_OPTIONS } from '../data/seedData';
import type {
  Altitude,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  Priority,
} from '../types/stitch';

interface CreateTaskModalProps {
  isOpen: boolean;
  loops: LoopAgent[];
  onClose: () => void;
  onCreate: (task: KanbanTask) => void;
}

export function CreateTaskModal({
  isOpen,
  loops,
  onClose,
  onCreate,
}: CreateTaskModalProps) {
  const titleInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [loopId, setLoopId] = useState(loops[0]?.id ?? 'nOMWV1Hacco');
  const [priority, setPriority] = useState<Priority>('P1');
  const [altitude, setAltitude] = useState<Altitude>('MEDIUM');
  const [stage, setStage] = useState<KanbanStage>('discovery');
  const [attachPipeline, setAttachPipeline] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    titleInputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      titleInputRef.current?.focus();
      return;
    }

    const randomCode = Math.floor(200 + Math.random() * 790);
    const shouldIncludePipeline =
      attachPipeline ||
      stage === 'coding' ||
      stage === 'review_qa' ||
      stage === 'done';

    const newTask: KanbanTask = {
      id: `SL-${randomCode}`,
      title: trimmedTitle,
      description:
        description.trim() ||
        '由 Stitch Loop 看板新建的研发任务，用于验证端到端流转与本地持久化。',
      stage,
      priority,
      altitude,
      loopId,
      insightSummary: '来自工作区实时巡检与手动录入的洞察。',
      solutionProposal:
        stage !== 'discovery'
          ? '已完成初步技术方案拆解并纳入当前迭代冲刺。'
          : undefined,
      updatedAt: '刚刚',
      pipeline: shouldIncludePipeline
        ? {
            codingTaskId: `CT-${4850 + (randomCode % 100)}`,
            codingStatus: stage === 'done' ? 'completed' : 'running',
            branch: `stitch/demo-task-${randomCode}`,
            prNumber: 15 + (randomCode % 50),
            prTitle: `feat: ${trimmedTitle}`,
            prUrl: `https://github.com/Clara-rgb-bit/sloop/pull/${15 + (randomCode % 50)}`,
            prStatus:
              stage === 'done'
                ? 'merged'
                : stage === 'review_qa'
                  ? 'open'
                  : 'draft',
            checks: [
              { name: 'typecheck', status: 'passed', duration: '11s' },
              { name: 'lint', status: 'passed', duration: '7s' },
              {
                name: 'unit-tests',
                status: stage === 'coding' ? 'running' : 'passed',
                duration: '16s',
              },
              {
                name: 'vite-build',
                status: stage === 'coding' ? 'pending' : 'passed',
                duration: stage === 'coding' ? '-' : '14s',
              },
            ],
          }
        : undefined,
    };

    onCreate(newTask);
    setTitle('');
    setDescription('');
    setPriority('P1');
    setAltitude('MEDIUM');
    setStage('discovery');
    setAttachPipeline(false);
    setError('');
    onClose();
  };

  return (
    <div
      className="overlay-backdrop is-centered"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-task-modal-title"
      >
        <div className="panel-header">
          <h2 id="create-task-modal-title" className="panel-title">
            新建研发任务
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭新建任务弹窗"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div className="form-grid">
              <div className="form-field full-width">
                <label htmlFor="new-task-title" className="form-label">
                  任务标题 *
                </label>
                <input
                  ref={titleInputRef}
                  id="new-task-title"
                  type="text"
                  className="input"
                  placeholder="例如：为移动端看板增加快捷键提示面板"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (error) setError('');
                  }}
                />
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <div className="form-field full-width">
                <label htmlFor="new-task-desc" className="form-label">
                  任务描述
                </label>
                <textarea
                  id="new-task-desc"
                  className="textarea"
                  rows={3}
                  placeholder="补充业务背景、目标或验收标准..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-task-loop" className="form-label">
                  所属 Loop
                </label>
                <select
                  id="new-task-loop"
                  className="select"
                  value={loopId}
                  onChange={(e) => setLoopId(e.target.value)}
                >
                  {loops.map((loop) => (
                    <option key={loop.id} value={loop.id}>
                      {loop.name} ({loop.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-task-stage" className="form-label">
                  初始阶段
                </label>
                <select
                  id="new-task-stage"
                  className="select"
                  value={stage}
                  onChange={(e) => setStage(e.target.value as KanbanStage)}
                >
                  {KANBAN_STAGES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.englishLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-task-priority" className="form-label">
                  优先级
                </label>
                <select
                  id="new-task-priority"
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-task-altitude" className="form-label">
                  层级 / 海拔 (Altitude)
                </label>
                <select
                  id="new-task-altitude"
                  className="select"
                  value={altitude}
                  onChange={(e) => setAltitude(e.target.value as Altitude)}
                >
                  <option value="HIGH">HIGH（战略/架构层）</option>
                  <option value="MEDIUM">MEDIUM（模块/体验层）</option>
                  <option value="LOW">LOW（具体实现/测试层）</option>
                </select>
              </div>

              <div className="form-field full-width">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={attachPipeline}
                    onChange={(e) => setAttachPipeline(e.target.checked)}
                  />
                  <span>立即关联编码任务、分支与 PR 流水线</span>
                </label>
              </div>
            </div>
          </div>

          <div className="panel-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
            >
              取消
            </button>
            <button type="submit" className="btn btn-cta-primary">
              创建任务
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
