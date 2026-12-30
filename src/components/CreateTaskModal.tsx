import { useEffect, useRef, useState } from 'react';
import '../styles/overlays.css';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Unlock,
  X,
} from 'lucide-react';
import { SHOW_GITHUB_UI } from '../config/features';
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
import { buildTaskDispatchTemplate, isSafeHttpUrl } from '../utils/storage';

export const DISPATCH_TOKEN_STORAGE_KEY = 'sloop_dispatch_token_v1';

let draftIdSequence = 0;

export interface CreateTaskModalProps {
  isOpen: boolean;
  loops: LoopAgent[];
  editingTask?: KanbanTask | null;
  returnFocusTo?: HTMLElement | null;
  enableGitHubDispatch?: boolean;
  onMountChange?: (mounted: boolean) => void;
  onClose: () => void;
  onCreate: (task: KanbanTask) => void;
  onUpdate?: (task: KanbanTask) => void;
  onDispatched?: () => void;
}

interface DispatchErrorState {
  code: 'unauthorized' | 'forbidden' | 'unavailable' | 'invalid' | 'network';
  message: string;
}

interface DispatchSuccessState {
  issueNumber: number;
  issueUrl: string;
  title: string;
  signalUpdated: boolean;
  warning?: string;
}

function readStoredDispatchToken(): string {
  try {
    return window.sessionStorage?.getItem(DISPATCH_TOKEN_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeStoredDispatchToken(token: string): void {
  try {
    if (token) {
      window.sessionStorage?.setItem(DISPATCH_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage?.removeItem(DISPATCH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore sessionStorage errors in restricted browser environments
  }
}

export function CreateTaskModal({
  isOpen,
  loops,
  editingTask = null,
  returnFocusTo = null,
  enableGitHubDispatch = SHOW_GITHUB_UI,
  onMountChange,
  onClose,
  onCreate,
  onUpdate,
  onDispatched,
}: CreateTaskModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const tokenInputRef = useRef<HTMLInputElement>(null);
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
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const [error, setError] = useState('');
  const copyResetTimerRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const dispatchAbortRef = useRef<AbortController | null>(null);
  const dispatchSuccessHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const dispatchLockBtnRef = useRef<HTMLButtonElement | null>(null);
  const dispatchUnlockToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusTargetRef = useRef<
    'success' | 'lock' | 'unlock-toggle' | null
  >(null);

  // Authenticated real-dispatch state (new task mode only)
  const [dispatchToken, setDispatchToken] = useState<string>(() =>
    readStoredDispatchToken(),
  );
  const [isUnlockFormOpen, setIsUnlockFormOpen] = useState(false);
  const [tokenDraft, setTokenDraft] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState<DispatchErrorState | null>(
    null,
  );
  const [dispatchSuccess, setDispatchSuccess] =
    useState<DispatchSuccessState | null>(null);

  const isUnlocked = enableGitHubDispatch && !isEditMode && Boolean(dispatchToken);

  const clearCopyResetTimer = () => {
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
      copyResetTimerRef.current = null;
    }
  };

  const clearFocusTimer = () => {
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  };

  const abortInFlightDispatch = () => {
    if (dispatchAbortRef.current) {
      dispatchAbortRef.current.abort();
      dispatchAbortRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearCopyResetTimer();
      clearFocusTimer();
      abortInFlightDispatch();
    };
  }, []);

  useEffect(() => {
    clearCopyResetTimer();
    clearFocusTimer();
    if (!isOpen) {
      abortInFlightDispatch();
      setCopyStatus('idle');
      setIsUnlockFormOpen(false);
      setTokenDraft('');
      setShowToken(false);
      setUnlockError('');
      setIsDispatching(false);
      setDispatchError(null);
      setDispatchSuccess(null);
      return;
    }
    setDispatchToken(readStoredDispatchToken());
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
    setCopyStatus('idle');
    setError('');
    setIsUnlockFormOpen(false);
    setTokenDraft('');
    setShowToken(false);
    setUnlockError('');
    setIsDispatching(false);
    setDispatchError(null);
    setDispatchSuccess(null);
    pendingFocusTargetRef.current = null;
  }, [isOpen, editingTask, defaultLoopId]);

  useEffect(() => {
    if (!isOpen) return;
    const pending = pendingFocusTargetRef.current;
    if (!pending) return;

    if (pending === 'success' && dispatchSuccess) {
      pendingFocusTargetRef.current = null;
      dispatchSuccessHeadingRef.current?.focus();
    } else if (pending === 'lock' && isUnlocked && !isUnlockFormOpen) {
      pendingFocusTargetRef.current = null;
      dispatchLockBtnRef.current?.focus();
    } else if (pending === 'unlock-toggle' && !isUnlocked && !isUnlockFormOpen) {
      pendingFocusTargetRef.current = null;
      dispatchUnlockToggleBtnRef.current?.focus();
    }
  }, [isOpen, dispatchSuccess, isUnlocked, isUnlockFormOpen]);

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

  const createDraftId = () => {
    draftIdSequence = (draftIdSequence + 1) % 1296;
    const seq = draftIdSequence.toString(36).padStart(2, '0').toUpperCase();
    return `DRAFT-${Date.now().toString(36).slice(-4).toUpperCase()}${seq}`;
  };

  const saveAsLocalDraftAndClose = () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      titleInputRef.current?.focus();
      return;
    }

    const nextDescription =
      description.trim() ||
      (SHOW_GITHUB_UI
        ? '本地草稿（未同步 GitHub），仅保存在当前浏览器 localStorage。可一键复制派发模板提交至 GitHub Issue 或 Clara。'
        : '本地草稿，仅保存在当前浏览器 localStorage。可一键复制派发模板提交给 Clara。');

    const newTask: KanbanTask = {
      id: createDraftId(),
      title: trimmedTitle,
      description: nextDescription,
      stage,
      priority,
      altitude,
      loopId,
      insightSummary: SHOW_GITHUB_UI
        ? '本地草稿（未同步 GitHub）· 待提交至 GitHub Issue 或 Clara 编排。'
        : '本地草稿 · 待提交给 Clara 编排。',
      solutionProposal:
        stage !== 'discovery'
          ? SHOW_GITHUB_UI
            ? '本地草稿方案记录（未创建真实 GitHub PR 或 CI 流水线）。'
            : '本地草稿方案记录（仅保存在本地演示工作区）。'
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
    setCopyStatus('idle');
    setError('');
    setDispatchError(null);
    onClose();
  };

  const handleOpenUnlockForm = () => {
    setIsUnlockFormOpen(true);
    setUnlockError('');
    setDispatchError(null);
    clearFocusTimer();
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      tokenInputRef.current?.focus();
    }, 0);
  };

  const handleConfirmUnlock = () => {
    const trimmed = tokenDraft.trim();
    if (!trimmed) {
      setUnlockError('请输入派发口令');
      tokenInputRef.current?.focus();
      return;
    }
    writeStoredDispatchToken(trimmed);
    setDispatchToken(trimmed);
    setTokenDraft('');
    setShowToken(false);
    setUnlockError('');
    setIsUnlockFormOpen(false);
    setDispatchError(null);
    pendingFocusTargetRef.current = 'lock';
  };

  const handleLockDispatch = () => {
    writeStoredDispatchToken('');
    setDispatchToken('');
    setTokenDraft('');
    setShowToken(false);
    setUnlockError('');
    setIsUnlockFormOpen(false);
    setDispatchError(null);
    pendingFocusTargetRef.current = 'unlock-toggle';
  };

  const handleCreateAnotherTask = () => {
    setDispatchSuccess(null);
    setDispatchError(null);
    setTitle('');
    setDescription('');
    setPriority('P1');
    setAltitude('MEDIUM');
    setStage('discovery');
    setError('');
    clearFocusTimer();
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      titleInputRef.current?.focus();
    }, 0);
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDispatching) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      titleInputRef.current?.focus();
      return;
    }

    if (editingTask && onUpdate) {
      const nextDescription =
        description.trim() ||
        (SHOW_GITHUB_UI
          ? '本地草稿（未同步 GitHub），仅保存在当前浏览器 localStorage。可一键复制派发模板提交至 GitHub Issue 或 Clara。'
          : '本地草稿，仅保存在当前浏览器 localStorage。可一键复制派发模板提交给 Clara。');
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
              (SHOW_GITHUB_UI
                ? '本地草稿方案记录（未创建真实 GitHub PR 或 CI 流水线）。'
                : '本地草稿方案记录（仅保存在本地演示工作区）。')
            : editingTask.solutionProposal,
        progress: getStageProgress(stage),
        updatedAt: '刚刚',
        isLocalDraft: true,
        pipeline: undefined,
      };
      onUpdate(updatedTask);
      clearCopyResetTimer();
      setCopyStatus('idle');
      setError('');
      onClose();
      return;
    }

    if (!isUnlocked) {
      saveAsLocalDraftAndClose();
      return;
    }

    setIsDispatching(true);
    setDispatchError(null);
    setError('');
    abortInFlightDispatch();
    const controller = new AbortController();
    dispatchAbortRef.current = controller;

    try {
      const response = await fetch('/api/workflow/dispatch', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${dispatchToken}`,
        },
        body: JSON.stringify({
          title: trimmedTitle,
          ...(description.trim() ? { description: description.trim() } : {}),
          priority,
          altitude,
          loopId,
          ...(selectedLoop?.name ? { targetRole: selectedLoop.name } : {}),
        }),
      });

      if (controller.signal.aborted || dispatchAbortRef.current !== controller) {
        return;
      }

      let body: Record<string, unknown> | null = null;
      try {
        body = (await response.json()) as Record<string, unknown>;
      } catch {
        body = null;
      }

      if (response.status === 201 && body && body.ok === true) {
        const issueNumber =
          typeof body.issueNumber === 'number' ? body.issueNumber : 0;
        const rawIssueUrl =
          typeof body.issueUrl === 'string' ? body.issueUrl : '';
        const issueUrl = isSafeHttpUrl(rawIssueUrl)
          ? rawIssueUrl
          : `https://github.com/Clara-rgb-bit/sloop/issues/${issueNumber}`;
        const createdTitle =
          typeof body.title === 'string' ? body.title : trimmedTitle;
        const signalUpdated = body.signalUpdated === true;
        const warning =
          typeof body.warning === 'string' ? body.warning : undefined;

        pendingFocusTargetRef.current = 'success';
        setDispatchSuccess({
          issueNumber,
          issueUrl,
          title: createdTitle,
          signalUpdated,
          ...(warning ? { warning } : {}),
        });
        onDispatched?.();
        return;
      }

      if (response.status === 401) {
        setDispatchError({
          code: 'unauthorized',
          message:
            '派发口令无效或已失效（HTTP 401）。您的表单内容已完整保留，请重新输入口令后再试，或先保存为本地草稿。',
        });
        return;
      }

      if (response.status === 403) {
        setDispatchError({
          code: 'forbidden',
          message:
            'GitHub 权限不足（HTTP 403）：请检查 Cloudflare Pages 环境变量 GITHUB_TOKEN 是否已开启 Clara-rgb-bit/sloop 的 Issues: Read & Write 权限。表单内容已保留。',
        });
        return;
      }

      if (response.status === 503) {
        setDispatchError({
          code: 'unavailable',
          message:
            '服务端尚未配置真实派发密钥（HTTP 503）：请在 Cloudflare Pages 配置 TASK_DISPATCH_SECRET（或 WORKFLOW_SIGNAL_SECRET）与 GITHUB_TOKEN。表单内容已保留。',
        });
        return;
      }

      if (response.status === 400) {
        const serverMsg =
          typeof body?.message === 'string' && body.message.trim()
            ? body.message.trim()
            : '请检查标题、描述或字段格式是否符合要求。';
        setDispatchError({
          code: 'invalid',
          message: `任务参数校验未通过（HTTP 400）：${serverMsg}`,
        });
        return;
      }

      setDispatchError({
        code: 'network',
        message: `派发至 GitHub Issue 失败（HTTP ${response.status}）。您的表单内容已保留，请稍后重试或保存为本地草稿。`,
      });
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setDispatchError({
        code: 'network',
        message:
          '网络异常，无法连接到 /api/workflow/dispatch。您的表单内容已完整保留，可稍后重试或一键保存为本地草稿。',
      });
    } finally {
      if (dispatchAbortRef.current === controller) {
        dispatchAbortRef.current = null;
        setIsDispatching(false);
      }
    }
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
              <span
                className={`eyebrow-dot ${isUnlocked ? 'emerald' : 'cyan'}`}
                aria-hidden="true"
              />
              <span>
                {isEditMode
                  ? '本地草稿箱'
                  : isUnlocked
                    ? '安全派发通道'
                    : '本地草稿箱'}
              </span>
            </div>
            <h2 id="create-task-modal-title" className="panel-title">
              {isEditMode ? '编辑本地草稿' : '新建研发任务'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label={
              isEditMode ? '关闭编辑本地草稿弹窗' : '关闭新建研发任务弹窗'
            }
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {dispatchSuccess ? (
          <div className="panel-body">
            <div
              className="dispatch-success-panel"
              role="status"
              aria-live="polite"
              data-testid="dispatch-success-panel"
            >
              <div className="dispatch-success-header">
                <CheckCircle2 size={20} aria-hidden="true" />
                <div>
                  <h3
                    ref={dispatchSuccessHeadingRef}
                    tabIndex={-1}
                    className="dispatch-success-title"
                  >
                    已创建 GitHub 任务 Issue #{dispatchSuccess.issueNumber}
                  </h3>
                  <p className="dispatch-success-subtitle">
                    {dispatchSuccess.title}
                  </p>
                </div>
              </div>

              <a
                href={dispatchSuccess.issueUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="dispatch-issue-link"
                data-testid="dispatch-success-issue-link"
              >
                <span>在 GitHub 查看 Issue #{dispatchSuccess.issueNumber}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>

              {dispatchSuccess.signalUpdated ? (
                <p className="dispatch-success-note">
                  3D 虚拟办公室已同步进入{' '}
                  <code>intake_translate</code>（接单转译）阶段，Clara
                  已接手任务派发。
                </p>
              ) : (
                <p
                  className="dispatch-warning-note"
                  data-testid="dispatch-signal-warning"
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>
                    {dispatchSuccess.warning ||
                      'GitHub Issue 已创建成功，但实时工作流信号未能同步更新，不影响任务入队。'}
                  </span>
                </p>
              )}
            </div>

            <div className="panel-footer dispatch-success-footer">
              <button
                type="button"
                className="secondary-btn"
                onClick={handleCreateAnotherTask}
                data-testid="dispatch-create-another-btn"
              >
                继续新建任务
              </button>
              <button
                type="button"
                className="glow-cta-btn"
                onClick={onClose}
                data-testid="dispatch-success-close-btn"
              >
                完成并关闭
              </button>
            </div>
          </div>
        ) : (
          <form className="modal-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="panel-body">
              {isEditMode || !enableGitHubDispatch ? (
                <div
                  className="local-draft-notice"
                  data-testid="create-modal-draft-badge"
                >
                  <span className="local-draft-badge">
                    {enableGitHubDispatch ? '本地草稿（未同步 GitHub）' : '本地草稿'}
                  </span>
                  <span className="local-draft-notice-text">
                    {enableGitHubDispatch
                      ? '草稿仅保存在本地浏览器，不会生成伪造 PR 链接或模拟 CI。可复制模板直接创建 GitHub Issue 或派发给 Clara。'
                      : '草稿仅保存在本地浏览器，可一键复制派发模板提交给 Clara 编排。'}
                  </span>
                </div>
              ) : (
                <div
                  className={`dispatch-mode-bar ${isUnlocked ? 'is-unlocked' : 'is-locked'}`}
                  data-testid="dispatch-mode-bar"
                >
                  <div className="dispatch-mode-top">
                    <div
                      className="dispatch-mode-status"
                      data-testid={
                        isUnlocked
                          ? 'dispatch-unlocked-badge'
                          : 'create-modal-draft-badge'
                      }
                    >
                      {isUnlocked ? (
                        <span className="dispatch-live-badge">
                          <Unlock size={12} aria-hidden="true" />
                          <span>已解锁真实派发 (GitHub Issue)</span>
                        </span>
                      ) : (
                        <span className="local-draft-badge">
                          <Lock size={12} aria-hidden="true" />
                          <span>本地草稿（未同步 GitHub）</span>
                        </span>
                      )}
                    </div>

                    <div className="dispatch-mode-actions">
                      {isUnlocked ? (
                        <button
                          ref={dispatchLockBtnRef}
                          type="button"
                          className="dispatch-mode-btn"
                          onClick={handleLockDispatch}
                          disabled={isDispatching}
                          data-testid="dispatch-lock-btn"
                        >
                          <Lock size={12} aria-hidden="true" />
                          <span>锁定 / 清除口令</span>
                        </button>
                      ) : (
                        !isUnlockFormOpen && (
                          <button
                            ref={dispatchUnlockToggleBtnRef}
                            type="button"
                            className="dispatch-mode-btn is-accent"
                            onClick={handleOpenUnlockForm}
                            data-testid="dispatch-unlock-toggle-btn"
                          >
                            <Unlock size={12} aria-hidden="true" />
                            <span>解锁真实派发</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <p className="local-draft-notice-text">
                    {isUnlocked
                      ? '提交后将直接创建带有 stitch-task 标签的 GitHub Issue，并实时推进 3D 办公室至接单转译阶段。'
                      : '当前为匿名安全模式：草稿仅保存在本地浏览器，不会写入 GitHub。输入派发口令可解锁真实 GitHub Issue 派发。'}
                  </p>

                  {isUnlockFormOpen && !isUnlocked && (
                    <div
                      className="dispatch-unlock-form"
                      data-testid="dispatch-unlock-form"
                    >
                      <label
                        htmlFor="dispatch-token-input"
                        className="form-label"
                      >
                        派发口令（仅保存在当前标签页 sessionStorage）
                      </label>
                      <div className="dispatch-token-row">
                        <div className="dispatch-token-input-wrap">
                          <input
                            ref={tokenInputRef}
                            id="dispatch-token-input"
                            type={showToken ? 'text' : 'password'}
                            className="dark-input"
                            placeholder="输入 TASK_DISPATCH_SECRET / WORKFLOW_SIGNAL_SECRET"
                            autoComplete="off"
                            value={tokenDraft}
                            aria-invalid={unlockError ? 'true' : undefined}
                            aria-describedby={
                              unlockError ? 'dispatch-token-error' : undefined
                            }
                            onChange={(e) => {
                              setTokenDraft(e.target.value);
                              if (unlockError) setUnlockError('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleConfirmUnlock();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="dispatch-token-eye-btn"
                            onClick={() => setShowToken((prev) => !prev)}
                            aria-label={showToken ? '隐藏口令' : '显示口令'}
                            data-testid="dispatch-token-visibility-btn"
                          >
                            {showToken ? (
                              <EyeOff size={15} aria-hidden="true" />
                            ) : (
                              <Eye size={15} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          className="dispatch-mode-btn is-accent"
                          onClick={handleConfirmUnlock}
                          data-testid="dispatch-unlock-confirm-btn"
                        >
                          确认解锁
                        </button>
                        <button
                          type="button"
                          className="dispatch-mode-btn"
                          onClick={() => {
                            pendingFocusTargetRef.current = 'unlock-toggle';
                            setIsUnlockFormOpen(false);
                            setTokenDraft('');
                            setUnlockError('');
                          }}
                        >
                          取消
                        </button>
                      </div>
                      {unlockError && (
                        <p
                          id="dispatch-token-error"
                          className="form-error"
                          role="alert"
                        >
                          {unlockError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {dispatchError && (
                <div
                  className="dispatch-error-banner"
                  role="alert"
                  aria-live="assertive"
                  data-testid="dispatch-error-banner"
                >
                  <div className="dispatch-error-text">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span>{dispatchError.message}</span>
                  </div>
                  <div className="dispatch-error-actions">
                    {dispatchError.code === 'unauthorized' && (
                      <button
                        type="button"
                        className="dispatch-mode-btn is-accent"
                        onClick={() => {
                          handleLockDispatch();
                          handleOpenUnlockForm();
                        }}
                        data-testid="dispatch-reenter-token-btn"
                      >
                        重新输入口令
                      </button>
                    )}
                    <button
                      type="button"
                      className="dispatch-mode-btn"
                      onClick={saveAsLocalDraftAndClose}
                      data-testid="dispatch-fallback-draft-btn"
                    >
                      保存为本地草稿
                    </button>
                  </div>
                </div>
              )}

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
                    placeholder="例如：为 AI Office 控制台补充快捷键引导"
                    aria-required="true"
                    aria-invalid={error ? 'true' : undefined}
                    aria-describedby={
                      error ? 'new-task-title-error' : undefined
                    }
                    disabled={isDispatching}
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
                    disabled={isDispatching}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="new-task-loop" className="form-label">
                    负责角色 ({loops.length})
                  </label>
                  <select
                    id="new-task-loop"
                    className="dark-select"
                    disabled={isDispatching}
                    value={loopId}
                    onChange={(e) => setLoopId(e.target.value)}
                  >
                    {loops.map((loop) => (
                      <option key={loop.id} value={loop.id}>
                        {loop.name}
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
                    disabled={isDispatching}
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
                    disabled={isDispatching}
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
                    任务层级 / 影响范围
                  </label>
                  <select
                    id="new-task-altitude"
                    className="dark-select"
                    disabled={isDispatching}
                    value={altitude}
                    onChange={(e) => setAltitude(e.target.value as Altitude)}
                  >
                    <option value="HIGH">高（战略/架构层）</option>
                    <option value="MEDIUM">中（模块/体验层）</option>
                    <option value="LOW">低（具体实现/测试层）</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="panel-footer">
              <button
                type="button"
                className={`secondary-btn${copyStatus === 'failed' ? ' is-copy-failed' : ''}`}
                data-testid="create-modal-copy-template-btn"
                disabled={isDispatching}
                onClick={() => void handleCopyDispatchTemplate()}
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
                      : SHOW_GITHUB_UI
                        ? '复制 GitHub / Clara 模板'
                        : '复制 Clara 派发模板'}
                </span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                disabled={isDispatching}
                onClick={onClose}
              >
                取消
              </button>
              <button
                type="submit"
                className="glow-cta-btn"
                disabled={isDispatching}
                data-testid="create-modal-submit-btn"
              >
                {isDispatching ? (
                  <>
                    <Loader2 size={14} className="spin-icon" aria-hidden="true" />
                    <span>正在创建 GitHub Issue...</span>
                  </>
                ) : isEditMode ? (
                  '保存修改'
                ) : isUnlocked ? (
                  '派发至 GitHub Issue'
                ) : (
                  '创建任务'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
