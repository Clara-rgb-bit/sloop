import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { ActiveSprintCard } from './components/ActiveSprintCard';
import { CommandPalette } from './components/CommandPalette';
import { CreateTaskModal } from './components/CreateTaskModal';
import { LivePrStreamCard } from './components/LivePrStreamCard';
import { OrchestrationHubCard } from './components/OrchestrationHubCard';
import { PerformanceRadarCard } from './components/PerformanceRadarCard';
import { SecurityGatewayCard } from './components/SecurityGatewayCard';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { TopNavbar, type NavSectionId } from './components/TopNavbar';
import { KANBAN_STAGES, SEED_LOOPS, SEED_TASKS } from './data/seedData';
import { useGitHubLiveData } from './hooks/useGitHubLiveData';
import { useWorkflowEngine } from './hooks/useWorkflowEngine';
import { formatRelativeTime } from './services/github';
import type { KanbanStage, KanbanTask, TaskFilters } from './types/stitch';
import { deriveLiveTasksFromGitHubAndWorkflow } from './utils/liveTasks';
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
  loadTasksFromStorage,
  loadUserTasksFromStorage,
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

export function App() {
  const [offlineTasks, setOfflineTasks] = useState<KanbanTask[]>(() =>
    loadTasksFromStorage(),
  );
  const [userTasks, setUserTasks] = useState<KanbanTask[]>(() =>
    loadUserTasksFromStorage(),
  );
  const [liveTaskOverrides, setLiveTaskOverrides] = useState<
    Record<string, Partial<KanbanTask>>
  >({});
  const [filters, setFilters] = useState<TaskFilters>(INITIAL_FILTERS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activePrTaskId, setActivePrTaskId] = useState<string | null>(null);
  const [drivenTask, setDrivenTask] = useState<KanbanTask | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [activeSection, setActiveSection] =
    useState<NavSectionId>('showcase-top');
  const [singleKeyShortcutsEnabled, setSingleKeyShortcutsEnabled] =
    useState<boolean>(() => loadSingleKeyShortcutsPreference());
  const [announcement, setAnnouncement] = useState('');
  const {
    source: githubSource,
    loading: githubLoading,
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
  });

  const { refreshWorkflow } = workflowEngine;

  const handleManualRefreshGitHub = useCallback(async () => {
    setAnnouncement('正在拉取 Clara 最新工作流信号与 GitHub 实时数据...');
    const [nextSource] = await Promise.all([
      refreshGitHub(true),
      refreshWorkflow(),
    ]);
    setAnnouncement(
      nextSource === 'live'
        ? '已同步 Clara 推送的工作流信号与 GitHub 实时 PR、CI 状态'
        : 'GitHub API 暂不可用，已优雅回退至本地演示模式',
    );
  }, [refreshGitHub, refreshWorkflow]);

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

  // When GitHub live data is connected, never inject fake SEED_TASKS (e.g. SL-408).
  // Combine any user-created local tasks with live GitHub PRs / Actions / workflow signals.
  const tasks = useMemo<KanbanTask[]>(() => {
    if (githubSource !== 'live') {
      return offlineTasks;
    }
    const mergedLive = liveDerivedTasks.map((task) => {
      const override = liveTaskOverrides[task.id];
      return override ? { ...task, ...override } : task;
    });
    return [...userTasks, ...mergedLive];
  }, [githubSource, offlineTasks, userTasks, liveDerivedTasks, liveTaskOverrides]);

  // Global keyboard shortcuts: ⌘K / Ctrl+K / /
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (
        singleKeyShortcutsEnabled &&
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isEditable &&
        !isCreateModalOpen &&
        !selectedTaskId
      ) {
        event.preventDefault();
        setIsCommandPaletteOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCreateModalOpen, selectedTaskId, singleKeyShortcutsEnabled]);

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

  const handleSelectLoop = useCallback(
    (loopId: string) => {
      setFilters((prev) => {
        const nextLoopId = prev.loopId === loopId ? 'ALL' : loopId;
        const loopName = loopMap.get(loopId)?.name ?? loopId;
        setAnnouncement(
          nextLoopId === 'ALL'
            ? `已取消按 Loop 筛选，显示全部 ${SEED_LOOPS.length} 个 Loop 任务`
            : `已选中编排节点：${loopName}`,
        );
        return {
          ...prev,
          loopId: nextLoopId,
          roleGroup: 'ALL',
        };
      });
    },
    [loopMap],
  );

  const handleNavigateSection = useCallback((sectionId: NavSectionId) => {
    setActiveSection(sectionId);
    const element = document.getElementById(sectionId);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleMoveStage = useCallback(
    (taskId: string, nextStage: KanbanStage) => {
      const applyStageMove = (task: KanbanTask): KanbanTask => {
        if (task.id !== taskId || task.stage === nextStage) return task;
        const stageLabel =
          KANBAN_STAGES.find((s) => s.id === nextStage)?.label ?? nextStage;
        setAnnouncement(`已将任务「${task.title}」流转至${stageLabel}`);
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
      };

      if (githubSource === 'live') {
        const isUserTask = userTasks.some((t) => t.id === taskId);
        if (isUserTask) {
          setUserTasks((prev) => prev.map(applyStageMove));
        } else {
          const target = tasks.find((t) => t.id === taskId);
          if (target) {
            const updated = applyStageMove(target);
            setLiveTaskOverrides((prev) => ({
              ...prev,
              [taskId]: {
                stage: updated.stage,
                progress: updated.progress,
                updatedAt: updated.updatedAt,
                pipeline: updated.pipeline,
              },
            }));
          }
        }
        return;
      }

      setOfflineTasks((prev) => prev.map(applyStageMove));
    },
    [githubSource, userTasks, tasks],
  );

  const handleMergePr = useCallback(
    (taskId: string) => {
      const applyMerge = (task: KanbanTask): KanbanTask => {
        if (task.id !== taskId || !task.pipeline) return task;
        setAnnouncement(
          `已合并 PR #${task.pipeline.prNumber ?? task.id} 至 main，任务已标记为已完成`,
        );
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
      };

      if (githubSource === 'live') {
        const isUserTask = userTasks.some((t) => t.id === taskId);
        if (isUserTask) {
          setUserTasks((prev) => prev.map(applyMerge));
        } else {
          const target = tasks.find((t) => t.id === taskId);
          if (target) {
            const updated = applyMerge(target);
            setLiveTaskOverrides((prev) => ({
              ...prev,
              [taskId]: {
                stage: updated.stage,
                progress: updated.progress,
                updatedAt: updated.updatedAt,
                pipeline: updated.pipeline,
              },
            }));
          }
        }
        return;
      }

      setOfflineTasks((prev) => prev.map(applyMerge));
    },
    [githubSource, userTasks, tasks],
  );

  const handleCreateTask = useCallback(
    (newTask: KanbanTask) => {
      if (githubSource === 'live') {
        setUserTasks((prev) => [newTask, ...prev]);
      } else {
        setOfflineTasks((prev) => [newTask, ...prev]);
      }
      setDrivenTask(newTask);
      if (newTask.pipeline?.prNumber) {
        setActivePrTaskId(newTask.id);
      }
      setAnnouncement(
        `已创建新研发任务「${newTask.title}」，虚拟办公室已启动 7 阶段全流程推进`,
      );
    },
    [githubSource],
  );

  const handleResetDemoData = useCallback(() => {
    if (githubSource === 'live') {
      clearUserTasksStorage();
      setUserTasks([]);
      setLiveTaskOverrides({});
      setDrivenTask(null);
      setFilters(INITIAL_FILTERS);
      setSelectedTaskId(null);
      setActivePrTaskId(null);
      setAnnouncement('已清空本地任务并恢复 Clara & GitHub 实时数据视图');
      void Promise.all([refreshGitHub(true), refreshWorkflow()]);
      return;
    }
    clearTasksStorage();
    setOfflineTasks(SEED_TASKS);
    setDrivenTask(null);
    setFilters(INITIAL_FILTERS);
    setSelectedTaskId(null);
    setActivePrTaskId(null);
    setAnnouncement(`已重置为初始 ${SEED_LOOPS.length}-Loop 演示数据`);
  }, [githubSource, refreshGitHub, refreshWorkflow]);

  const handleToggleSingleKeyShortcuts = useCallback(() => {
    setSingleKeyShortcutsEnabled((prev) => {
      const next = !prev;
      saveSingleKeyShortcutsPreference(next);
      setAnnouncement(
        next
          ? '已开启单键快捷键（/、?、M、R、[、]、0-9）；⌘K 与 Esc 始终可用'
          : '已关闭单键快捷键；⌘K 与 Esc 仍可使用',
      );
      return next;
    });
  }, []);

  const handleSelectTaskRow = useCallback((task: KanbanTask) => {
    setSelectedTaskId(task.id);
    if (task.pipeline?.prNumber) {
      setActivePrTaskId(task.id);
    }
  }, []);

  const isAnyModalOpen =
    isCreateModalOpen || isCommandPaletteOpen || Boolean(selectedTask);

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

      <div
        className="showcase-inert-shell"
        data-testid="showcase-background-shell"
        inert={isAnyModalOpen || undefined}
      >
        <a href="#main-content" className="skip-link">
          跳转到主展示台
        </a>

        <TopNavbar
          activeSection={activeSection}
          githubSource={githubSource}
          metrics={overviewMetrics}
          singleKeyShortcutsEnabled={singleKeyShortcutsEnabled}
          onToggleSingleKeyShortcuts={handleToggleSingleKeyShortcuts}
          onNavigateSection={handleNavigateSection}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onOpenCreateModal={() => setIsCreateModalOpen(true)}
        />

        <main id="main-content" tabIndex={-1} className="showcase-main">
        {/* Compact Repo Context Hero Bar */}
        <section id="showcase-top" className="showcase-hero-bar">
          <div className="hero-primary-cluster">
            <h1 className="showcase-headline">多智能体研发编排矩阵</h1>

            <div className="hero-meta-row">
              <div className="repo-context-pill">
                <span className="mono-value text-cyan">
                  {githubSnapshot.repo.fullName}
                </span>
                <span className="pill-divider" aria-hidden="true">
                  ·
                </span>
                <span className="mono-value text-muted">
                  {githubSnapshot.repo.defaultBranch} · {SEED_LOOPS.length}-Loop Bento v3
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
                      ? '正在拉取 Clara 工作流信号与 GitHub 公开数据'
                      : githubSource === 'live'
                        ? '由各部门同步至 Clara 后更新推送（页面聚焦时自动校验，支持手动刷新）'
                        : githubErrorMessage ??
                          '未获取到实时接口数据，已自动回退至本地演示模式'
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
                      ? 'GitHub 同步中...'
                      : githubSource === 'live'
                        ? 'GitHub 实时同步'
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
                  aria-label="刷新 GitHub 实时数据"
                  title="立即拉取 Clara 推送的最新工作流信号与 GitHub 实时数据"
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
                  title={githubSnapshot.latestCommit.message}
                >
                  {githubSnapshot.latestCommit.message}
                </span>
                <span className="latest-commit-meta">
                  {githubSnapshot.latestCommit.author} ·{' '}
                  {formatRelativeTime(githubSnapshot.latestCommit.date)}
                </span>
                {isSafeHttpUrl(githubSnapshot.latestCommit.url) && (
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
          </div>

          <p className="showcase-subtitle">
            {SEED_LOOPS.length} 个自治 Stitch Loop 协同驱动，按{' '}
            <kbd className="inline-kbd">⌘K</kbd> 唤起命令面板
          </p>
        </section>

        {/* 12-Column Asymmetric Bento Grid */}
        <section
          className="bento-grid"
          aria-label="暗黑交互式 Bento 展示台主网格"
        >
          {/* Module 1: Top-Left 2x2 Hero — 2.5D Virtual Office & Orchestration Hub */}
          <OrchestrationHubCard
            loops={SEED_LOOPS}
            tasks={tasks}
            activePrTask={activePrTask}
            workflowEngine={workflowEngine}
            metrics={overviewMetrics}
            githubPulls={githubSnapshot.pulls}
            workflowRuns={githubSnapshot.workflowRuns}
            githubSource={githubSource}
            lastSyncedAt={githubLastSyncedAt}
            selectedLoopId={filters.loopId}
            taskCountByLoop={taskCountByLoop}
            closureRate={overviewMetrics.closureRate}
            highlighted={activeSection === 'orchestration-hub'}
            singleKeyShortcutsEnabled={singleKeyShortcutsEnabled}
            onToggleSingleKeyShortcuts={handleToggleSingleKeyShortcuts}
            onSelectLoop={handleSelectLoop}
            onClearLoopFilter={() =>
              setFilters((prev) => ({ ...prev, loopId: 'ALL' }))
            }
            onOpenTaskDetail={handleSelectTaskRow}
            onJumpToPrStream={() => handleNavigateSection('pr-stream')}
          />

          {/* Module 2: Right Tall — Live PR Code Stream */}
          <LivePrStreamCard
            prTasks={prTasks}
            activePrTask={activePrTask}
            loopMap={loopMap}
            workflowRoles={workflowEngine.workflow.roles}
            githubPulls={githubSnapshot.pulls}
            githubSource={githubSource}
            githubLoading={githubLoading}
            highlighted={activeSection === 'pr-stream'}
            onSelectPrTask={(taskId) => setActivePrTaskId(taskId)}
            onMergePr={handleMergePr}
            onInspectTask={(task) => setSelectedTaskId(task.id)}
          />

          {/* Module 3: Bottom-Left Wide — Active Sprint / Task Stream */}
          <ActiveSprintCard
            tasks={filteredTasks}
            totalCount={tasks.length}
            sprintProgress={overviewMetrics.sprintProgress}
            filters={filters}
            loopMap={loopMap}
            activePrTaskId={activePrTask?.id ?? null}
            workflowRoles={workflowEngine.workflow.roles}
            githubSource={githubSource}
            highlighted={activeSection === 'active-sprint'}
            onChangeFilters={setFilters}
            onResetFilters={() => {
              setFilters(INITIAL_FILTERS);
              setAnnouncement('已清除所有筛选条件');
            }}
            onResetDemoData={handleResetDemoData}
            onSelectTask={handleSelectTaskRow}
            onPreviewPr={(taskId) => {
              setActivePrTaskId(taskId);
              setActiveSection('pr-stream');
            }}
          />

          {/* Module 4: Bottom-Middle Compact — Dynamic Loop Efficiency Radar */}
          <PerformanceRadarCard
            metrics={overviewMetrics}
            loopCount={SEED_LOOPS.length}
            highlighted={activeSection === 'gateway-radar'}
          />

          {/* Module 5: Bottom-Right Compact — Security & Accessibility Gateway */}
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
        </section>
      </main>

        <footer className="showcase-footer">
          <div className="showcase-footer-inner">
            <span>
              Stitch Loop · Dark Interactive Bento Showcase · 数据自动持久化至
              localStorage (v3)
            </span>
            <span className="mono-value">
              WCAG 2.1/2.2 AA · {overviewMetrics.activeLoops}/{SEED_LOOPS.length} Loops Active
            </span>
          </div>
        </footer>
      </div>

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        tasks={tasks}
        loops={SEED_LOOPS}
        githubSource={githubSource}
        onClose={() => setIsCommandPaletteOpen(false)}
        onSelectTask={handleSelectTaskRow}
        onFilterByLoop={handleSelectLoop}
        onClearFilters={() => {
          setFilters(INITIAL_FILTERS);
          setAnnouncement('已清除所有筛选条件');
        }}
        onNavigateSection={handleNavigateSection}
        onOpenCreateModal={() => setIsCreateModalOpen(true)}
        onResetDemoData={handleResetDemoData}
        onRefreshGitHub={() => void handleManualRefreshGitHub()}
      />

      <TaskDetailDrawer
        task={selectedTask}
        loop={selectedTask ? loopMap.get(selectedTask.loopId) : undefined}
        onClose={() => setSelectedTaskId(null)}
        onMoveStage={handleMoveStage}
        onMergePr={handleMergePr}
      />

      <CreateTaskModal
        isOpen={isCreateModalOpen}
        loops={SEED_LOOPS}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={handleCreateTask}
      />
    </div>
  );
}

export default App;
