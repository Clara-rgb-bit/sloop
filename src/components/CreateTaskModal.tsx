import { useEffect, useRef, useState } from 'react';
import '../styles/overlays.css';
import { Check, Copy, X } from 'lucide-react';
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
import { buildTaskDispatchTemplate } from '../utils/storage';

export interface CreateTaskModalProps {
  isOpen: boolean;
  loops: LoopAgent[];
  editingTask?: KanbanTask | null;
  returnFocusTo?: HTMLElement | null;
  onMountChange?: (mounted: boolean) => void;
  onClose: () => void;
  onCreate: (task: KanbanTask) => void;
  onUpdate?: (task: KanbanTask) => void;
}

export function CreateTaskModal({
  isOpen,
  loops,
  editingTask = null,
  returnFocusTo = null,
  onMountChange,
  onClose,
  onCreate,
  onUpdate,
}: CreateTaskModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const defaultLoopId = loops[0]?.id ?? 'nOMWV1Hacco';
  const isEditMode = Boolean(editingTask);

  const [title, setTitle] = useState(editingTask?.title ?? '');
  const [description, setDescription] = useState(editingTask?.description ?? '');
  const [loopId, setLoopId] = useState(editingTask?.loopId ?? defaultLoopId);
  const [priority, setPriority] = useState<Priority>(
    editingTask?.priority ?? 'P1',
  );
  const [altitude, setAltitude] = useState<Altitude>(
    editingTask?.altitude ?? 'MEDIUM',
  );
  const [stage, setStage] = useState<KanbanStage>(
    editingTask?.stage ?? 'discovery',
  );
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [error, setError] = useState('');
  const copyResetTimerRef = useRef<number | null>(null);

  const clearCopyResetTimer = () => {
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearCopyResetTimer();
    };
  }, []);

  useEffect(() => {
    clearCopyResetTimer();
    if (!isOpen) {
      setCopiedTemplate(false);
      return;
    }
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description);
      setLoopId(editingTask.loopId);
      setPriority(editingTask.priority);
      setAltitude(editingTask.altitude);
      setStage(editingTask.stage);
    } else {
      setTitle('');
      setDescription('');
      setLoopId(defaultLoopId);
      setPriority('P1');
      setAltitude('MEDIUM');
      setStage('discovery');
    }
    setCopiedTemplate(false);
    setError('');
  }, [isOpen, editingTask, defaultLoopId]);

  useEffect(() => {
    if (!isOpen) return;
    onMountChange?.(true);
    return () => {
      onMountChange?.(false);
    };
  }, [isOpen, onMountChange]);

  useOverlayFocus({
    isOpen,
    containerRef: panelRef,
    initialFocusRef: titleInputRef,
    returnFocusTo,
    mode: 'modal',
    onClose,
  });

  if (!isOpen) return null;

  const selectedLoop = loops.find((l) => l.id === loopId);

  const createDraftId = () =>
    `DRAFT-${Date.now().toString(36).slice(-4).toUpperCase()}`;

  const handleCopyDispatchTemplate = async () => {
    const template = buildTaskDispatchTemplate(
      {
        id: editingTask?.id ?? 'DRAFT-NEW',
        title: title.trim() || '待补充任务标题',
        description: description.trim(),
        priority,
        altitude,
        stage,
        loopId,
      },
      selectedLoop,
    );
    try {
      await navigator.clipboard?.writeText(template);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedTemplate(true);
    clearCopyResetTimer();
    copyResetTimerRef.current = window.setTimeout(() => {
      copyResetTimerRef.current = null;
      setCopiedTemplate(false);
    }, 2000);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      titleInputRef.current?.focus();
      return;
    }

    const nextDescription =
      description.trim() ||
      '本地草稿（未同步 GitHub），仅保存在当前浏览器 localStorage。可一键复制派发模板提交至 GitHub Issue 或 Clara。';

    if (editingTask && onUpdate) {
      const updatedTask: KanbanTask = {
        ...editingTask,
        id: editingTask.id,
        title: trimmedTitle,
        description: nextDescription,
        stage,
        priority,
        altitude,
        loopId,
        solutionProposal:
          stage !== 'discovery'
            ? editingTask.solutionProposal ??
              '本地草稿方案记录（未创建真实 GitHub PR 或 CI 流水线）。'
            : undefined,
        progress: getStageProgress(stage),
        updatedAt: '刚刚',
        isLocalDraft: true,
        pipeline: undefined,
      };
      onUpdate(updatedTask);
      clearCopyResetTimer();
      setCopiedTemplate(false);
      setError('');
      onClose();
      return;
    }

    const newTask: KanbanTask = {
      id: createDraftId(),
      title: trimmedTitle,
      description: nextDescription,
      stage,
      priority,
      altitude,
      loopId,
      insightSummary: '本地草稿（未同步 GitHub）· 待提交至 GitHub Issue 或 Clara 编排。',
      solutionProposal:
        stage !== 'discovery'
          ? '本地草稿方案记录（未创建真实 GitHub PR 或 CI 流水线）。'
          : undefined,
      progress: getStageProgress(stage),
      updatedAt: '刚刚',
      isLocalDraft: true,
    };

    onCreate(newTask);
    setTitle('');
    setDescription('');
    setPriority('P1');
    setAltitude('MEDIUM');
    setStage('discovery');
    clearCopyResetTimer();
    setCopiedTemplate(false);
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
              <span>LOCAL DRAFT SCRATCHPAD</span>
            </div>
            <h2 id="create-task-modal-title" className="panel-title">
              {isEditMode ? '编辑本地草稿' : '新建研发任务'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={isEditMode ? '关闭编辑本地草稿弹窗' : '关闭新建研发任务弹窗'}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="panel-body">
            <div
              className="local-draft-notice"
              data-testid="create-modal-draft-badge"
            >
              <span className="local-draft-badge">本地草稿（未同步 GitHub）</span>
              <span className="local-draft-notice-text">
                草稿仅保存在本地浏览器，不会生成伪造 PR 链接或模拟 CI。可复制模板直接创建 GitHub Issue 或派发给 Clara。
              </span>
            </div>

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
            </div>
          </div>

          <div className="panel-footer">
            <button
              type="button"
              className="secondary-btn"
              data-testid="create-modal-copy-template-btn"
              onClick={() => void handleCopyDispatchTemplate()}
            >
              {copiedTemplate ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              <span>
                {copiedTemplate ? '已复制派发模板' : '复制 GitHub / Clara 模板'}
              </span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
            >
              取消
            </button>
            <button type="submit" className="glow-cta-btn">
              {isEditMode ? '保存修改' : '创建任务'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
