import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
  Undo2,
  X,
} from 'lucide-react';
import { ActiveSprintCard } from './components/ActiveSprintCard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LivePrStreamCard } from './components/LivePrStreamCard';
import { OrchestrationHubCard } from './components/OrchestrationHubCard';
import {
  createLazyCreateTaskModal,
  createLazyTaskDetailDrawer,
  getSyncOverlays,
} from './components/OverlayLoader';
import { PerformanceRadarCard } from './components/PerformanceRadarCard';
import { SecurityGatewayCard } from './components/SecurityGatewayCard';
import { TopNavbar, type NavSectionId } from './components/TopNavbar';
import { KANBAN_STAGES, SEED_LOOPS, SEED_TASKS } from './data/seedData';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoIdentity,
} from './config/features';
import { useGitHubLiveData } from './hooks/useGitHubLiveData';
import { useIsMobileViewport } from './hooks/useIsMobileViewport';
import { useWorkflowEngine } from './hooks/useWorkflowEngine';
import { formatRelativeTime } from './services/github';
import type { KanbanStage, KanbanTask, TaskFilters } from './types/stitch';
import { deriveLiveTasksFromGitHubAndWorkflow } from './utils/liveTasks';
import { resolveLiveDeploymentReceipt } from './utils/deployReceipt';
import {
  computeOverviewMetrics,
  filterTasks,
  getStageProgress,
} from './utils/metrics';
import {
  loadSingleKeyShortcutsPreference,
  saveSingleKeyShortcutsPreference,
} from './utils/shortcutPreference';
import {
  clearTasksStorage,
  clearUserTasksStorage,
  isSafeHttpUrl,
  loadInitialTasksAndDrafts,
  saveTasksToStorage,
  saveUserTasksToStorage,
} from './utils/storage';

const INITIAL_FILTERS: TaskFilters = {
  loopId: 'ALL',
  roleGroup: 'ALL',
  stage: 'ALL',
  priority: 'ALL',
  search: '',
};

interface ActionToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
  undoLabel?: string;
  onUndo?: () => void;
}

export function App() {
  const [initialTaskStore] = useState(() => loadInitialTasksAndDrafts());
  const [offlineTasks, setOfflineTasks] = useState<KanbanTask[]>(
    () => initialTaskStore.offlineTasks,
  );
  const [userTasks, setUserTasks] = useState<KanbanTask[]>(
    () => initialTaskStore.userTasks,
  );
  const [filters, setFilters] = useState<TaskFilters>(INITIAL_FILTERS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activePrTaskId, setActivePrTaskId] = useState<string | null>(null);
  const [drivenTask, setDrivenTask] = useState<KanbanTask | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<KanbanTask | null>(null);
  const [activeSection, setActiveSection] =
    useState<NavSectionId>('showcase-top');
  const [singleKeyShortcutsEnabled, setSingleKeyShortcutsEnabled] =
    useState<boolean>(() => loadSingleKeyShortcutsPreference());
  const [announcement, setAnnouncement] = useState('');
  const [actionToast, setActionToast] = useState<ActionToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const draftScrollTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  const dismissActionToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setActionToast(null);
  }, []);

  const showActionToast = useCallback(
    (
      next: Omit<ActionToastState, 'id'>,
      durationMs = 6000,
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setActionToast({ ...next, id });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setActionToast((prev) => (prev?.id === id ? null : prev));
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return;
    const sectionIds: NavSectionId[] = [
      'showcase-top',
      'orchestration-hub',
      'pr-stream',
      'active-sprint',
      'gateway-radar',
    ];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const visibleRatios = new Map<NavSectionId, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id as NavSectionId;
          visibleRatios.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let bestId: NavSectionId | null = null;
        let bestRatio = 0;
        for (const id of sectionIds) {
          const ratio = visibleRatios.get(id) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        }
        if (bestId) {
          setActiveSection(bestId);
        }
      },
      {
        rootMargin: '-64px 0px -45% 0px',
        threshold: [0, 0.15, 0.35, 0.6],
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (draftScrollTimerRef.current !== null) {
        window.clearTimeout(draftScrollTimerRef.current);
        draftScrollTimerRef.current = null;
      }
    };
  }, []);
  const {
    source: githubSource,
    loading: githubLoading,
    initialLoadComplete: githubInitialLoadComplete,
    data: githubSnapshot,
    fallbackReason: githubFallbackReason,
    errorMessage: githubErrorMessage,
    lastSyncedAt: githubLastSyncedAt,
    refresh: refreshGitHub,
  } = useGitHubLiveData();

  const workflowEngine = useWorkflowEngine({
    githubSource,
    githubPulls: githubSnapshot.pulls,
    workflowRuns: githubSnapshot.workflowRuns,
    latestCommit: githubSnapshot.latestCommit,
    drivenTask,
    deferInitialLoad: !githubInitialLoadComplete,
  });

  const { refreshWorkflow } = workflowEngine;

  const isMobileViewport = useIsMobileViewport();

  const handleManualRefreshGitHub = useCallback(async () => {
    setAnnouncement(
      SHOW_GITHUB_UI
        ? '正在拉取 Clara 最新工作流信号与 GitHub 实时数据...'
        : '正在拉取 Clara 最新工作流信号与实时数据...',
    );
    const nextSource = await refreshGitHub(true);
    await refreshWorkflow();
    setAnnouncement(
      nextSource === 'live'
        ? SHOW_GITHUB_UI
          ? '已同步 Clara 推送的工作流信号与 GitHub 实时 PR、CI 状态'
          : '已同步 Clara 推送的工作流信号与实时 PR、CI 状态'
        : SHOW_GITHUB_UI
          ? 'GitHub API 暂不可用，已优雅回退至本地演示模式'
          : '实时数据接口暂不可用，已优雅回退至本地演示模式',
    );
  }, [refreshGitHub, refreshWorkflow]);

  const mobileHeroMeta = useMemo(
    () => ({
      repoFullName: githubSnapshot.repo.fullName,
      defaultBranch: githubSnapshot.repo.defaultBranch,
      loopCount: SEED_LOOPS.length,
      githubSource,
      githubLoading,
      githubFallbackReason,
      githubErrorMessage,
      latestCommit: githubSnapshot.latestCommit,
      onRefreshGitHub: handleManualRefreshGitHub,
    }),
    [
      githubSnapshot.repo.fullName,
      githubSnapshot.repo.defaultBranch,
      githubSource,
      githubLoading,
      githubFallbackReason,
      githubErrorMessage,
      githubSnapshot.latestCommit,
      handleManualRefreshGitHub,
    ],
  );

  useEffect(() => {
    saveTasksToStorage(offlineTasks);
  }, [offlineTasks]);

  useEffect(() => {
    saveUserTasksToStorage(userTasks);
  }, [userTasks]);

  const liveDerivedTasks = useMemo(
    () =>
      deriveLiveTasksFromGitHubAndWorkflow({
        githubSnapshot,
        workflow: workflowEngine.workflow,
      }),
    [githubSnapshot, workflowEngine.workflow],
  );

  // When GitHub live data is connected, never inject fake SEED_TASKS (e.g. SL-408)
  // and never mutate live GitHub PRs with ephemeral overrides.
  // Local drafts (userTasks) persist in sloop_user_tasks_v1 across both live and demo modes.
  const tasks = useMemo<KanbanTask[]>(() => {
    if (githubSource !== 'live') {
      return [...offlineTasks, ...userTasks];
    }
    return [...liveDerivedTasks, ...userTasks];
  }, [githubSource, offlineTasks, userTasks, liveDerivedTasks]);

  const loopMap = useMemo(
    () => new Map(SEED_LOOPS.map((loop) => [loop.id, loop])),
    [],
  );

  const specializedLoops = useMemo(
    () => SEED_LOOPS.filter((loop) => loop.roleGroup === 'specialized'),
    [],
  );

  const overviewMetrics = useMemo(
    () =>
      computeOverviewMetrics(SEED_LOOPS, tasks, {
        githubSource,
        pulls: githubSnapshot.pulls,
        workflowRuns: githubSnapshot.workflowRuns,
        workflow: workflowEngine.workflow,
      }),
    [
      tasks,
      githubSource,
      githubSnapshot.pulls,
      githubSnapshot.workflowRuns,
      workflowEngine.workflow,
    ],
  );

  const taskCountByLoop = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) {
      counts.set(task.loopId, (counts.get(task.loopId) ?? 0) + 1);
    }
    return counts;
  }, [tasks]);

  const filteredTasks = useMemo(
    () => filterTasks(tasks, filters, loopMap),
    [tasks, filters, loopMap],
  );

  const prTasks = useMemo(
    () => tasks.filter((task) => Boolean(task.pipeline?.prNumber)),
    [tasks],
  );

  const activePrTask = useMemo(() => {
    if (activePrTaskId) {
      const found = prTasks.find((t) => t.id === activePrTaskId);
      if (found) return found;
    }
    return prTasks[0] ?? null;
  }, [prTasks, activePrTaskId]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  );

  const selectedTaskPull = useMemo(() => {
    const prNumber = selectedTask?.pipeline?.prNumber;
    if (typeof prNumber !== 'number') return null;
    return githubSnapshot.pulls.find((pr) => pr.number === prNumber) ?? null;
  }, [selectedTask, githubSnapshot.pulls]);

  const deployReceipt = useMemo(
    () =>
      resolveLiveDeploymentReceipt({
        workflow: workflowEngine.workflow,
        latestCommit: githubSnapshot.latestCommit,
        githubPulls: githubSnapshot.pulls,
      }),
    [
      workflowEngine.workflow,
      githubSnapshot.latestCommit,
      githubSnapshot.pulls,
    ],
  );

  const handleSelectLoop = useCallback(
    (loopId: string) => {
      const nextLoopId = filters.loopId === loopId ? 'ALL' : loopId;
      const loopName = loopMap.get(loopId)?.name ?? loopId;
      setFilters((prev) => ({
        ...prev,
        loopId: nextLoopId,
        roleGroup: 'ALL',
      }));
      setAnnouncement(
        nextLoopId === 'ALL'
          ? `已取消按角色筛选，显示全部 ${SEED_LOOPS.length} 位智能体任务`
          : `已选中编排节点：${loopName}`,
      );
    },
    [filters.loopId, loopMap],
  );

  const handleClearLoopFilter = useCallback(() => {
    setFilters((prev) => ({ ...prev, loopId: 'ALL' }));
  }, []);

  const handleNavigateSection = useCallback((sectionId: NavSectionId) => {
    setActiveSection(sectionId);
    const element = document.getElementById(sectionId);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleJumpToPrStream = useCallback(() => {
    handleNavigateSection('pr-stream');
  }, [handleNavigateSection]);

  const handleMoveStage = useCallback(
    (taskId: string, nextStage: KanbanStage) => {
      const stageLabel =
        KANBAN_STAGES.find((s) => s.id === nextStage)?.label ?? nextStage;

      const targetDraft = userTasks.find((t) => t.id === taskId);
      if (targetDraft) {
        if (targetDraft.stage === nextStage) {
          return;
        }
        setUserTasks((prev) =>
          prev.map((task) => {
            if (task.id !== taskId || task.stage === nextStage) return task;
            return {
              ...task,
              stage: nextStage,
              progress: getStageProgress(nextStage),
              updatedAt: '刚刚',
            };
          }),
        );
        setAnnouncement(
          SHOW_GITHUB_UI
            ? `已更新本地草稿「${targetDraft.title}」阶段至${stageLabel}（未同步 GitHub）`
            : `已更新本地草稿「${targetDraft.title}」阶段至${stageLabel}`,
        );
        return;
      }

      if (githubSource === 'live') {
        // GitHub-derived tasks are strictly read-only in live mode
        return;
      }

      const targetTask = offlineTasks.find((t) => t.id === taskId);
      if (!targetTask || targetTask.stage === nextStage) {
        return;
      }

      setOfflineTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId || task.stage === nextStage) return task;
          return {
            ...task,
            stage: nextStage,
            progress: getStageProgress(nextStage),
            updatedAt: '刚刚',
            pipeline:
              task.pipeline && nextStage === 'done'
                ? {
                    ...task.pipeline,
                    codingStatus: 'completed',
                    prStatus: 'merged',
                    checks: task.pipeline.checks.map((c) => ({
                      ...c,
                      status: 'passed',
                    })),
                  }
                : task.pipeline,
          };
        }),
      );
      setAnnouncement(`已将任务「${targetTask.title}」流转至${stageLabel}`);
    },
    [githubSource, offlineTasks, userTasks],
  );

  const handleMergePr = useCallback(
    (taskId: string) => {
      // Live GitHub PR merges are handled exclusively by .github/workflows/auto-merge.yml
      if (githubSource === 'live') {
        return;
      }

      const targetTask = offlineTasks.find((t) => t.id === taskId);
      if (!targetTask || !targetTask.pipeline) {
        return;
      }

      setOfflineTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId || !task.pipeline) return task;
          return {
            ...task,
            stage: 'done',
            progress: 100,
            updatedAt: '刚刚',
            pipeline: {
              ...task.pipeline,
              codingStatus: 'completed',
              prStatus: 'merged',
              checks: task.pipeline.checks.map((check) => ({
                ...check,
                status: 'passed',
              })),
            },
          };
        }),
      );
      setAnnouncement(
        `已合并 PR #${targetTask.pipeline.prNumber ?? targetTask.id} 至 main，任务已标记为已完成`,
      );
    },
    [githubSource, offlineTasks],
  );

  const handleCreateTask = useCallback(
    (newTask: KanbanTask) => {
      const normalizedDraft: KanbanTask = {
        ...newTask,
        isLocalDraft: true,
        pipeline: undefined,
      };
      setUserTasks((prev) => [normalizedDraft, ...prev]);

      if (githubSource === 'live') {
        const message = SHOW_GITHUB_UI
          ? `已保存本地草稿「${normalizedDraft.title}」（未同步 GitHub），可一键复制派发模板提交至 GitHub 或 Clara`
          : `已保存本地草稿「${normalizedDraft.title}」，可一键复制派发模板提交给 Clara`;
        setAnnouncement(message);
        showActionToast(
          {
            message: `已保存本地草稿「${normalizedDraft.title}」（仅保存在本地 localStorage）`,
            tone: 'success',
          },
          4500,
        );
        if (draftScrollTimerRef.current !== null) {
          window.clearTimeout(draftScrollTimerRef.current);
        }
        draftScrollTimerRef.current = window.setTimeout(() => {
          draftScrollTimerRef.current = null;
          const targetEl =
            document.querySelector(
              `[data-testid="sprint-task-${normalizedDraft.id}"]`,
            ) ??
            document.querySelector('[data-testid="sprint-local-drafts-section"]');
          if (targetEl && typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }, 0);
        return;
      }

      setDrivenTask(normalizedDraft);
      setAnnouncement(
        `已创建本地草稿「${normalizedDraft.title}」，虚拟办公室已启动 5 阶段全流程推进`,
      );
    },
    [githubSource, showActionToast],
  );

  const handleTaskDispatched = useCallback(() => {
    setAnnouncement(
      SHOW_GITHUB_UI
        ? '任务已派发至 GitHub Issue（stitch-task），正在刷新 Clara 工作流与 GitHub 实时数据...'
        : '任务已派发，正在刷新 Clara 工作流与实时数据...',
    );
    void refreshGitHub(true).then(() => refreshWorkflow());
  }, [refreshGitHub, refreshWorkflow]);

  const captureActiveTrigger = useCallback((): HTMLElement | null => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body
      ? active
      : null;
  }, []);

  const [createModalTrigger, setCreateModalTrigger] =
    useState<HTMLElement | null>(null);
  const [taskDetailTrigger, setTaskDetailTrigger] =
    useState<HTMLElement | null>(null);
  const [mountedModalCount, setMountedModalCount] = useState(0);

  const handleModalMountChange = useCallback((mounted: boolean) => {
    setMountedModalCount((count) => Math.max(0, count + (mounted ? 1 : -1)));
  }, []);

  const handleStartEditDraft = useCallback(
    (task: KanbanTask) => {
      if (!task.isLocalDraft) return;
      const active = captureActiveTrigger();
      const invokedFromDrawer = Boolean(
        active?.closest('[role="dialog"][aria-modal="true"]'),
      );
      setCreateModalTrigger(
        invokedFromDrawer ? taskDetailTrigger : active,
      );
      setEditingDraft(task);
      setIsCreateModalOpen(true);
    },
    [captureActiveTrigger, taskDetailTrigger],
  );

  const handleUpdateDraft = useCallback((updatedTask: KanbanTask) => {
    const normalized: KanbanTask = {
      ...updatedTask,
      isLocalDraft: true,
      pipeline: undefined,
    };
    setUserTasks((prev) =>
      prev.map((task) => (task.id === normalized.id ? normalized : task)),
    );
    setDrivenTask((prev) => (prev?.id === normalized.id ? normalized : prev));
    setAnnouncement(`已更新本地草稿「${normalized.title}」`);
  }, []);

  const handleRemoveLocalDraft = useCallback((taskId: string) => {
    setUserTasks((prev) => prev.filter((task) => task.id !== taskId));
    setSelectedTaskId((prev) => (prev === taskId ? null : prev));
    setDrivenTask((prev) => (prev?.id === taskId ? null : prev));
  }, []);

  const handleDeleteDraft = useCallback(
    (taskId: string) => {
      const deletedIndex = userTasks.findIndex((t) => t.id === taskId);
      if (deletedIndex === -1) return;
      const targetDraft = userTasks[deletedIndex];
      const previousDrivenTask = drivenTask;
      setUserTasks((prev) => prev.filter((task) => task.id !== taskId));
      setSelectedTaskId((prev) => (prev === taskId ? null : prev));
      setDrivenTask((prev) => (prev?.id === taskId ? null : prev));
      setAnnouncement(`已删除本地草稿「${targetDraft.title}」`);
      showActionToast({
        message: `已删除本地草稿「${targetDraft.title}」`,
        tone: 'warning',
        undoLabel: '撤销删除',
        onUndo: () => {
          setUserTasks((prev) => {
            if (prev.some((task) => task.id === targetDraft.id)) {
              return prev;
            }
            const next = [...prev];
            const insertAt = Math.min(deletedIndex, next.length);
            next.splice(insertAt, 0, targetDraft);
            return next;
          });
          if (previousDrivenTask?.id === taskId) {
            setDrivenTask(previousDrivenTask);
          }
          dismissActionToast();
          setAnnouncement(`已撤销删除本地草稿「${targetDraft.title}」`);
        },
      });
    },
    [userTasks, drivenTask, showActionToast, dismissActionToast],
  );

  const handleResetDemoData = useCallback(() => {
    const previousUserTasks = userTasks;
    const previousOfflineTasks = offlineTasks;
    const previousFilters = filters;
    const previousDrivenTask = drivenTask;

    if (githubSource === 'live') {
      clearUserTasksStorage();
      setUserTasks([]);
      setDrivenTask(null);
      setFilters(INITIAL_FILTERS);
      setSelectedTaskId(null);
      setActivePrTaskId(null);
      setAnnouncement(
        SHOW_GITHUB_UI
          ? '已清空本地草稿并恢复 Clara & GitHub 实时数据视图'
          : '已清空本地草稿并恢复 Clara 实时数据视图',
      );
      showActionToast({
        message: '已清空本地草稿并重置筛选条件',
        tone: 'warning',
        undoLabel: '撤销重置',
        onUndo: () => {
          setUserTasks((current) => {
            const seen = new Set(previousUserTasks.map((task) => task.id));
            const addedDuringWindow = current.filter((task) => !seen.has(task.id));
            return [...previousUserTasks, ...addedDuringWindow];
          });
          setFilters(previousFilters);
          setDrivenTask(previousDrivenTask);
          dismissActionToast();
          setAnnouncement('已撤销本地重置并恢复草稿与筛选状态');
        },
      });
      void refreshGitHub(true).then(() => refreshWorkflow());
      return;
    }
    clearTasksStorage();
    clearUserTasksStorage();
    setOfflineTasks(SEED_TASKS);
    setUserTasks([]);
    setDrivenTask(null);
    setFilters(INITIAL_FILTERS);
    setSelectedTaskId(null);
    setActivePrTaskId(null);
    setAnnouncement(`已重置为初始 ${SEED_LOOPS.length} 角色演示数据`);
    showActionToast({
      message: `已重置为初始 ${SEED_LOOPS.length} 角色演示数据`,
      tone: 'warning',
      undoLabel: '撤销重置',
      onUndo: () => {
        setOfflineTasks(previousOfflineTasks);
        setUserTasks((current) => {
          const seen = new Set(previousUserTasks.map((task) => task.id));
          const addedDuringWindow = current.filter((task) => !seen.has(task.id));
          return [...previousUserTasks, ...addedDuringWindow];
        });
        setFilters(previousFilters);
        setDrivenTask(previousDrivenTask);
        dismissActionToast();
        setAnnouncement('已撤销重置并恢复本地任务与草稿');
      },
    });
  }, [
    githubSource,
    userTasks,
    offlineTasks,
    filters,
    drivenTask,
    refreshGitHub,
    refreshWorkflow,
    showActionToast,
    dismissActionToast,
  ]);

  const handleToggleSingleKeyShortcuts = useCallback(() => {
    const next = !singleKeyShortcutsEnabled;
    setSingleKeyShortcutsEnabled(next);
    saveSingleKeyShortcutsPreference(next);
    setAnnouncement(
      next
        ? '已开启单键快捷键（?、M、P、R、[、]、0-9、-）；Esc 始终可用'
        : '已关闭单键快捷键；Esc 仍可使用',
    );
  }, [singleKeyShortcutsEnabled]);

  const handleSelectTaskRow = useCallback(
    (task: KanbanTask) => {
      setTaskDetailTrigger(captureActiveTrigger());
      setSelectedTaskId(task.id);
      if (task.pipeline?.prNumber) {
        setActivePrTaskId(task.id);
      }
    },
    [captureActiveTrigger],
  );

  const handleOpenCreateModal = useCallback(() => {
    setCreateModalTrigger(captureActiveTrigger());
    setEditingDraft(null);
    setIsCreateModalOpen(true);
  }, [captureActiveTrigger]);

  const handleInspectPrTask = useCallback(
    (task: KanbanTask) => {
      setTaskDetailTrigger(captureActiveTrigger());
      setSelectedTaskId(task.id);
    },
    [captureActiveTrigger],
  );

  const handleResetFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
    setAnnouncement('已清除所有筛选条件');
  }, []);

  const handlePreviewPr = useCallback(
    (taskId: string) => {
      setActivePrTaskId(taskId);
      handleNavigateSection('pr-stream');
    },
    [handleNavigateSection],
  );

  const isAnyModalOpen = isCreateModalOpen || Boolean(selectedTask);
  const isBackgroundInert = isAnyModalOpen && mountedModalCount > 0;

  const [drawerLazyState, setDrawerLazyState] = useState(() => ({
    Component: createLazyTaskDetailDrawer(),
    attempt: 0,
  }));
  const [modalLazyState, setModalLazyState] = useState(() => ({
    Component: createLazyCreateTaskModal(),
    attempt: 0,
  }));

  const handleRetryTaskDetailDrawer = useCallback(() => {
    setDrawerLazyState((prev) => ({
      Component: createLazyTaskDetailDrawer(),
      attempt: prev.attempt + 1,
    }));
  }, []);

  const handleRetryCreateTaskModal = useCallback(() => {
    setModalLazyState((prev) => ({
      Component: createLazyCreateTaskModal(),
      attempt: prev.attempt + 1,
    }));
  }, []);

  return (
    <div className="showcase-root">
      {/* Ambient top radial spotlight */}
      <div className="ambient-top-spotlight" aria-hidden="true" />

      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        data-testid="app-a11y-announcer"
      >
        {announcement}
      </div>

      {actionToast && (
        <div
          className={`app-action-toast is-${actionToast.tone}`}
          role="status"
          aria-live="polite"
          data-testid="app-action-toast"
        >
          <span className="app-action-toast-msg">{actionToast.message}</span>
          <div className="app-action-toast-actions">
            {actionToast.onUndo && (
              <button
                type="button"
                className="app-action-toast-undo"
                data-testid="app-toast-undo-btn"
                onClick={actionToast.onUndo}
              >
                <Undo2 size={13} aria-hidden="true" />
                <span>{actionToast.undoLabel ?? '撤销'}</span>
              </button>
            )}
            <button
              type="button"
              className="app-action-toast-close"
              aria-label="关闭提示"
              onClick={dismissActionToast}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div
        className="showcase-inert-shell"
        data-testid="showcase-background-shell"
        inert={isBackgroundInert || undefined}
      >
        <a href="#main-content" className="skip-link">
          跳转到 AI Office 主控制台
        </a>

        <TopNavbar
          activeSection={activeSection}
          githubSource={githubSource}
          metrics={overviewMetrics}
          singleKeyShortcutsEnabled={singleKeyShortcutsEnabled}
          onToggleSingleKeyShortcuts={handleToggleSingleKeyShortcuts}
          onNavigateSection={handleNavigateSection}
          onOpenCreateModal={handleOpenCreateModal}
        />

        <main id="main-content" tabIndex={-1} className="showcase-main">
        {/* Compact Repo Context Hero Bar */}
        <section
          id="showcase-top"
          className={`showcase-hero-bar${isMobileViewport ? ' is-mobile-collapsed' : ''}`}
        >
          <div className="hero-primary-cluster">
            <h1 className={`showcase-headline${isMobileViewport ? ' sr-only' : ''}`}>
              多智能体研发编排矩阵
            </h1>

            {deployReceipt && (
              <div
                className="sync-status-badge is-live live-deploy-receipt"
                role="status"
                data-testid="live-deploy-receipt"
                title={deployReceipt.tooltip}
              >
                <CheckCircle2 size={12} aria-hidden="true" />
                <span>{deployReceipt.label}</span>
                <span className="live-deploy-tag mono-value">
                  {deployReceipt.versionTag}
                </span>
                {deployReceipt.timeLabel && (
                  <span className="live-deploy-time mono-value">
                    · {deployReceipt.timeLabel}
                  </span>
                )}
              </div>
            )}

            {!isMobileViewport && (
              <>
                <div className="hero-meta-row">
                  <div className="repo-context-pill">
                    <span className="mono-value text-cyan">
                      {SHOW_GITHUB_UI ? githubSnapshot.repo.fullName : 'AI Office'}
                    </span>
                    <span className="pill-divider" aria-hidden="true">
                      ·
                    </span>
                    <span className="mono-value text-muted">
                      {SHOW_GITHUB_UI
                        ? `${githubSnapshot.repo.defaultBranch} · ${SEED_LOOPS.length} 角色协同 v3`
                        : `${SEED_LOOPS.length} 角色协同 v3`}
                    </span>
                  </div>

                  <div className="sync-status-cluster">
                    <span
                      data-testid="github-data-source-badge"
                      className={`sync-status-badge ${
                        githubLoading
                          ? 'is-loading'
                          : githubSource === 'live'
                            ? 'is-live'
                            : 'is-demo'
                      }`}
                      title={
                        githubLoading
                          ? SHOW_GITHUB_UI
                            ? '正在拉取 Clara 工作流信号与 GitHub 公开数据'
                            : '正在拉取 Clara 工作流信号与实时数据'
                          : githubSource === 'live'
                            ? '由各部门同步至 Clara 后更新推送（页面聚焦时自动校验，支持手动刷新）'
                            : SHOW_GITHUB_UI
                              ? githubErrorMessage ??
                                '未获取到实时接口数据，已自动回退至本地演示模式'
                              : '未获取到实时接口数据，已自动回退至本地演示模式'
                      }
                    >
                      {githubLoading ? (
                        <Loader2
                          size={11}
                          className="spin-icon"
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="sync-status-dot" aria-hidden="true" />
                      )}
                      <span>
                        {githubLoading
                          ? SHOW_GITHUB_UI
                            ? 'GitHub 同步中...'
                            : '同步中...'
                          : githubSource === 'live'
                            ? SHOW_GITHUB_UI
                              ? 'GitHub 实时同步'
                              : '实时同步'
                            : githubFallbackReason === 'rate_limited'
                              ? '本地演示模式 · 已限流'
                              : '本地演示模式'}
                      </span>
                    </span>

                    <button
                      type="button"
                      data-testid="github-refresh-btn"
                      className="sync-refresh-btn"
                      onClick={() => void handleManualRefreshGitHub()}
                      disabled={githubLoading}
                      aria-label={SHOW_GITHUB_UI ? '刷新 GitHub 实时数据' : '刷新实时数据'}
                      title={
                        SHOW_GITHUB_UI
                          ? '立即拉取 Clara 推送的最新工作流信号与 GitHub 实时数据'
                          : '立即拉取 Clara 推送的最新工作流信号与实时数据'
                      }
                    >
                      <RefreshCw
                        size={12}
                        className={githubLoading ? 'spin-icon' : undefined}
                        aria-hidden="true"
                      />
                      <span>刷新</span>
                    </button>
                  </div>
                </div>

                {githubSnapshot.latestCommit && (
                  <div
                    className="latest-commit-strip"
                    data-testid="github-latest-commit"
                  >
                    <GitCommitHorizontal
                      size={13}
                      className="text-violet"
                      aria-hidden="true"
                    />
                    <span className="mono-value text-cyan">
                      {githubSnapshot.latestCommit.shortSha}
                    </span>
                    <span
                      className="latest-commit-msg"
                      title={sanitizeDemoIdentity(githubSnapshot.latestCommit.message)}
                    >
                      {sanitizeDemoIdentity(githubSnapshot.latestCommit.message)}
                    </span>
                    <span className="latest-commit-meta">
                      {sanitizeDemoIdentity(githubSnapshot.latestCommit.author)} ·{' '}
                      {formatRelativeTime(githubSnapshot.latestCommit.date)}
                    </span>
                    {SHOW_GITHUB_UI && isSafeHttpUrl(githubSnapshot.latestCommit.url) && (
                      <a
                        href={githubSnapshot.latestCommit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="latest-commit-link"
                        aria-label={`查看最新提交 ${githubSnapshot.latestCommit.shortSha}`}
                      >
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {!isMobileViewport && (
            <p className="showcase-subtitle">
              {SEED_LOOPS.length} 个自治 AI Office 智能体协同驱动
            </p>
          )}
        </section>

        {/* 12-Column Asymmetric Bento Grid */}
        <section
          className="bento-grid"
          aria-label="AI Office 控制台主网格"
        >
          {/* Module 1: Top-Left 2x2 Hero — 2.5D Virtual Office & Orchestration Hub */}
          <ErrorBoundary
            mode="card"
            cardTitle="3D 虚拟办公室与编排中枢"
            className="bento-cell-hub"
            testId="error-boundary-orchestration-hub"
          >
            <OrchestrationHubCard
              loops={SEED_LOOPS}
              tasks={tasks}
              activePrTask={activePrTask}
              workflowEngine={workflowEngine}
              metrics={overviewMetrics}
              githubPulls={githubSnapshot.pulls}
              workflowRuns={githubSnapshot.workflowRuns}
              githubSource={githubSource}
              githubLoading={githubLoading}
              lastSyncedAt={githubLastSyncedAt}
              mobileHeroMeta={mobileHeroMeta}
              isMobileViewport={isMobileViewport}
              selectedLoopId={filters.loopId}
              taskCountByLoop={taskCountByLoop}
              closureRate={overviewMetrics.closureRate}
              highlighted={activeSection === 'orchestration-hub'}
              singleKeyShortcutsEnabled={singleKeyShortcutsEnabled}
              onToggleSingleKeyShortcuts={handleToggleSingleKeyShortcuts}
              onSelectLoop={handleSelectLoop}
              onClearLoopFilter={handleClearLoopFilter}
              onOpenTaskDetail={handleSelectTaskRow}
              onJumpToPrStream={handleJumpToPrStream}
              onCreateLocalDraft={handleCreateTask}
              onRemoveLocalDraft={handleRemoveLocalDraft}
              onTaskDispatched={handleTaskDispatched}
            />
          </ErrorBoundary>

          {/* Module 2: Right Tall — Live PR Code Stream */}
          <ErrorBoundary
            mode="card"
            cardTitle="实时 PR 代码流"
            className="bento-cell-pr"
            testId="error-boundary-live-pr-stream"
          >
            <LivePrStreamCard
              prTasks={prTasks}
              activePrTask={activePrTask}
              loopMap={loopMap}
              workflowRoles={workflowEngine.workflow.roles}
              githubPulls={githubSnapshot.pulls}
              workflowRuns={githubSnapshot.workflowRuns}
              githubSource={githubSource}
              githubLoading={githubLoading}
              highlighted={activeSection === 'pr-stream'}
              onSelectPrTask={setActivePrTaskId}
              onMergePr={handleMergePr}
              onInspectTask={handleInspectPrTask}
            />
          </ErrorBoundary>

          {/* Module 3: Bottom-Left Wide — Active Sprint / Task Stream */}
          <ErrorBoundary
            mode="card"
            cardTitle="当前活跃冲刺 / 研发任务流"
            className="bento-cell-sprint"
            testId="error-boundary-active-sprint"
          >
            <ActiveSprintCard
              tasks={filteredTasks}
              totalCount={tasks.length}
              sprintProgress={overviewMetrics.sprintProgress}
              filters={filters}
              loopMap={loopMap}
              activePrTaskId={activePrTask?.id ?? null}
              workflow={workflowEngine.workflow}
              workflowRoles={workflowEngine.workflow.roles}
              githubSource={githubSource}
              highlighted={activeSection === 'active-sprint'}
              onChangeFilters={setFilters}
              onResetFilters={handleResetFilters}
              onResetDemoData={handleResetDemoData}
              onSelectTask={handleSelectTaskRow}
              onEditDraft={handleStartEditDraft}
              onDeleteDraft={handleDeleteDraft}
              onPreviewPr={handlePreviewPr}
            />
          </ErrorBoundary>

          {/* Module 4: Bottom-Middle Compact — Dynamic Loop Efficiency Radar */}
          <ErrorBoundary
            mode="card"
            cardTitle="智能体效能雷达"
            className="bento-cell-radar"
            testId="error-boundary-performance-radar"
          >
            <PerformanceRadarCard
              metrics={overviewMetrics}
              loopCount={SEED_LOOPS.length}
              highlighted={activeSection === 'gateway-radar'}
            />
          </ErrorBoundary>

          {/* Module 5: Bottom-Right Compact — Security & Accessibility Gateway */}
          <ErrorBoundary
            mode="card"
            cardTitle="安全与无障碍门禁"
            className="bento-cell-gateway"
            testId="error-boundary-security-gateway"
          >
            <SecurityGatewayCard
              specializedLoops={specializedLoops}
              selectedLoopId={filters.loopId}
              gateway={workflowEngine.workflow.gateway}
              workflowRuns={githubSnapshot.workflowRuns}
              githubSource={githubSource}
              githubLoading={githubLoading}
              highlighted={activeSection === 'gateway-radar'}
              onSelectLoop={handleSelectLoop}
            />
          </ErrorBoundary>
        </section>
      </main>

        <footer className="showcase-footer">
          <div className="showcase-footer-inner">
            <span data-testid="showcase-footer-status">
              {githubSource === 'live'
                ? SHOW_GITHUB_UI
                  ? 'AI Office · 实时遥测来自 GitHub & Clara，仅本地草稿持久化至 localStorage'
                  : 'AI Office · 实时遥测来自 Clara 工作流引擎，仅本地草稿持久化至 localStorage'
                : 'AI Office · 离线演示数据自动持久化至 localStorage (v3)'}
            </span>
            <span className="mono-value">
              WCAG 2.1/2.2 AA · {overviewMetrics.activeLoops}/{SEED_LOOPS.length} 位智能体在线
            </span>
          </div>
        </footer>
      </div>

      {selectedTask &&
        (() => {
          const SyncTaskDetailDrawer = getSyncOverlays()?.TaskDetailDrawer;
          const drawerProps = {
            task: selectedTask,
            loop: loopMap.get(selectedTask.loopId),
            githubSource,
            workflow: workflowEngine.workflow,
            githubPull: selectedTaskPull,
            latestCommit: githubSnapshot.latestCommit,
            returnFocusTo: taskDetailTrigger,
            onMountChange: handleModalMountChange,
            onClose: () => setSelectedTaskId(null),
            onMoveStage: handleMoveStage,
            onMergePr: handleMergePr,
            onEditDraft: handleStartEditDraft,
            onDeleteDraft: handleDeleteDraft,
          };
          const LazyDrawer = drawerLazyState.Component;
          return SyncTaskDetailDrawer ? (
            <SyncTaskDetailDrawer {...drawerProps} />
          ) : (
            <ErrorBoundary
              key={`task-detail-drawer-boundary-${drawerLazyState.attempt}`}
              onRetry={handleRetryTaskDetailDrawer}
              fallbackRender={({ error, retry }) => (
                <div
                  className="modal-backdrop"
                  role="alert"
                  aria-live="polite"
                  data-testid="task-detail-drawer-error-fallback"
                >
                  <div className="bento-card error-boundary-card" style={{ maxWidth: 420 }}>
                    <div className="bento-card-content error-boundary-card-content">
                      <h2 className="error-boundary-card-title">任务详情面板加载失败</h2>
                      <p className="error-boundary-card-desc">
                        {error?.message?.trim() || '网络连接波动导致模块加载中断，请重试或关闭。'}
                      </p>
                      <div className="error-boundary-actions">
                        <button
                          type="button"
                          className="error-boundary-btn error-boundary-btn-primary"
                          onClick={retry}
                          data-testid="task-detail-drawer-error-retry"
                        >
                          重试加载
                        </button>
                        <button
                          type="button"
                          className="error-boundary-btn error-boundary-btn-secondary"
                          onClick={drawerProps.onClose}
                          data-testid="task-detail-drawer-error-close"
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            >
              <Suspense fallback={null}>
                <LazyDrawer {...drawerProps} />
              </Suspense>
            </ErrorBoundary>
          );
        })()}

      {isCreateModalOpen &&
        (() => {
          const SyncCreateTaskModal = getSyncOverlays()?.CreateTaskModal;
          const modalProps = {
            isOpen: isCreateModalOpen,
            loops: SEED_LOOPS,
            editingTask: editingDraft,
            returnFocusTo: createModalTrigger,
            onMountChange: handleModalMountChange,
            onClose: () => {
              setIsCreateModalOpen(false);
              setEditingDraft(null);
            },
            onCreate: handleCreateTask,
            onUpdate: handleUpdateDraft,
            onDispatched: handleTaskDispatched,
          };
          const LazyModal = modalLazyState.Component;
          return SyncCreateTaskModal ? (
            <SyncCreateTaskModal {...modalProps} />
          ) : (
            <ErrorBoundary
              key={`create-task-modal-boundary-${modalLazyState.attempt}`}
              onRetry={handleRetryCreateTaskModal}
              fallbackRender={({ error, retry }) => (
                <div
                  className="modal-backdrop"
                  role="alert"
                  aria-live="polite"
                  data-testid="create-task-modal-error-fallback"
                >
                  <div className="bento-card error-boundary-card" style={{ maxWidth: 420 }}>
                    <div className="bento-card-content error-boundary-card-content">
                      <h2 className="error-boundary-card-title">新建任务弹窗加载失败</h2>
                      <p className="error-boundary-card-desc">
                        {error?.message?.trim() || '网络连接波动导致模块加载中断，请重试或关闭。'}
                      </p>
                      <div className="error-boundary-actions">
                        <button
                          type="button"
                          className="error-boundary-btn error-boundary-btn-primary"
                          onClick={retry}
                          data-testid="create-task-modal-error-retry"
                        >
                          重试加载
                        </button>
                        <button
                          type="button"
                          className="error-boundary-btn error-boundary-btn-secondary"
                          onClick={modalProps.onClose}
                          data-testid="create-task-modal-error-close"
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            >
              <Suspense fallback={null}>
                <LazyModal {...modalProps} />
              </Suspense>
            </ErrorBoundary>
          );
        })()}
    </div>
  );
}

export default App;
