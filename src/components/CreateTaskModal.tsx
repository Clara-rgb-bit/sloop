import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { KANBAN_STAGES, PRIORITY_OPTIONS } from '../data/seedData';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import type {
  Altitude,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  Priority,
} from '../types/stitch';
import { getStageProgress } from '../utils/metrics';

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
  const panelRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [loopId, setLoopId] = useState(loops[0]?.id ?? 'nOMWV1Hacco');
  const [priority, setPriority] = useState<Priority>('P1');
  const [altitude, setAltitude] = useState<Altitude>('MEDIUM');
  const [stage, setStage] = useState<KanbanStage>('coding');
  const [attachPipeline, setAttachPipeline] = useState(true);
  const [error, setError] = useState('');

  useOverlayFocus({
    isOpen,
    containerRef: panelRef,
    initialFocusRef: titleInputRef,
    mode: 'modal',
    onClose,
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      titleInputRef.current?.focus();
      return;
    }

    const randomCode = Math.floor(420 + Math.random() * 570);
    const shouldIncludePipeline =
      attachPipeline ||
      stage === 'coding' ||
      stage === 'review_qa' ||
      stage === 'done';

    const prNumber = 1290 + (randomCode % 90);

    const newTask: KanbanTask = {
      id: `SL-${randomCode}`,
      title: trimmedTitle,
      description:
        description.trim() ||
        '由 Stitch Loop 暗黑 Bento 展示台新建的研发任务，已自动同步至冲刺流与 localStorage。',
      stage,
      priority,
      altitude,
      loopId,
      insightSummary: '来自工作区实时编排与手动录入的研发任务洞察。',
      solutionProposal:
        stage !== 'discovery'
          ? `已完成初步方案拆解并纳入当前 ${loops.length}-Loop 冲刺闭环。`
          : undefined,
      progress: getStageProgress(stage),
      updatedAt: '刚刚',
      pipeline: shouldIncludePipeline
        ? {
            codingTaskId: `CT-${5120 + (randomCode % 80)}`,
            codingStatus: stage === 'done' ? 'completed' : 'running',
            branch: `stitch/bento-task-${randomCode}`,
            prNumber,
            prTitle: `feat: ${trimmedTitle}`,
            prUrl: `https://github.com/Clara-rgb-bit/sloop/pull/${prNumber}`,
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
                duration: '15s',
              },
              {
                name: 'vite-build',
                status: stage === 'coding' ? 'pending' : 'passed',
                duration: stage === 'coding' ? '-' : '13s',
              },
            ],
            diffPreview: {
              filePath: `src/loops/task-${randomCode}.ts`,
              additions: 14,
              deletions: 2,
              lines: [
                {
                  type: 'context',
                  lineNumber: 12,
                  content: `export async function runTask${randomCode}() {`,
                },
                {
                  type: 'remove',
                  lineNumber: 13,
                  content: '  return { status: "pending" };',
                },
                {
                  type: 'add',
                  lineNumber: 13,
                  content: `  const result = await orchestrator.dispatch('${loopId}');`,
                },
                {
                  type: 'add',
                  lineNumber: 14,
                  content: '  return { status: "verified", result };',
                },
                {
                  type: 'context',
                  lineNumber: 15,
                  content: '}',
                },
              ],
            },
          }
        : undefined,
    };

    onCreate(newTask);
    setTitle('');
    setDescription('');
    setPriority('P1');
    setAltitude('MEDIUM');
    setStage('coding');
    setAttachPipeline(true);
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
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-task-modal-title"
        tabIndex={-1}
      >
        <div className="panel-header">
          <div>
            <div className="bento-eyebrow" style={{ marginBottom: 4 }}>
              <span className="eyebrow-dot cyan" aria-hidden="true" />
              <span>NEW ORCHESTRATION TASK</span>
            </div>
            <h2 id="create-task-modal-title" className="panel-title">
              新建研发任务
            </h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="关闭新建研发任务弹窗"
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
                  className="dark-input"
                  placeholder="例如：为暗黑 Bento 展示台补充快捷键引导"
                  aria-required="true"
                  aria-invalid={error ? 'true' : undefined}
                  aria-describedby={error ? 'new-task-title-error' : undefined}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (error) setError('');
                  }}
                />
                {error && (
                  <p
                    id="new-task-title-error"
                    className="form-error"
                    role="alert"
                  >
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
                  className="dark-textarea"
                  rows={3}
                  placeholder="补充业务背景、目标或验收标准..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-task-loop" className="form-label">
                  归属 Loop ({loops.length})
                </label>
                <select
                  id="new-task-loop"
                  className="dark-select"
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
                  className="dark-select"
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
                  className="dark-select"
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
                  className="dark-select"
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
                  <span>立即关联编码任务、Git 分支与实时 PR 代码流预览</span>
                </label>
              </div>
            </div>
          </div>

          <div className="panel-footer">
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
            >
              取消
            </button>
            <button type="submit" className="glow-cta-btn">
              创建任务
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
