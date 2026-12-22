import { useCallback, useEffect, useMemo, useState } from 'react';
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
import type { KanbanStage, KanbanTask, TaskFilters } from './types/stitch';
import {
  computeOverviewMetrics,
  filterTasks,
  getStageProgress,
} from './utils/metrics';
import {
  clearTasksStorage,
  loadTasksFromStorage,
  saveTasksToStorage,
} from './utils/storage';

const INITIAL_FILTERS: TaskFilters = {
  loopId: 'ALL',
  roleGroup: 'ALL',
  stage: 'ALL',
  priority: 'ALL',
  search: '',
};

export function App() {
  const [tasks, setTasks] = useState<KanbanTask[]>(() =>
    loadTasksFromStorage(),
  );
  const [filters, setFilters] = useState<TaskFilters>(INITIAL_FILTERS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activePrTaskId, setActivePrTaskId] = useState<string | null>('SL-408');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [activeSection, setActiveSection] =
    useState<NavSectionId>('showcase-top');
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    saveTasksToStorage(tasks);
  }, [tasks]);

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
  }, [isCreateModalOpen, selectedTaskId]);

  const loopMap = useMemo(
    () => new Map(SEED_LOOPS.map((loop) => [loop.id, loop])),
    [],
  );

  const specializedLoops = useMemo(
    () => SEED_LOOPS.filter((loop) => loop.roleGroup === 'specialized'),
    [],
  );

  const overviewMetrics = useMemo(
    () => computeOverviewMetrics(SEED_LOOPS, tasks),
    [tasks],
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
            ? '已取消按 Loop 筛选，显示全部 7 个 Loop 任务'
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
      setTasks((prev) =>
        prev.map((task) => {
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
        }),
      );
    },
    [],
  );

  const handleMergePr = useCallback((taskId: string) => {
    setTasks((prev) =>
      prev.map((task) => {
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
      }),
    );
  }, []);

  const handleCreateTask = useCallback((newTask: KanbanTask) => {
    setTasks((prev) => [newTask, ...prev]);
    if (newTask.pipeline?.prNumber) {
      setActivePrTaskId(newTask.id);
    }
    setAnnouncement(`已创建新研发任务「${newTask.title}」`);
  }, []);

  const handleResetDemoData = useCallback(() => {
    clearTasksStorage();
    setTasks(SEED_TASKS);
    setFilters(INITIAL_FILTERS);
    setSelectedTaskId(null);
    setActivePrTaskId('SL-408');
    setAnnouncement('已重置为初始 7-Loop 演示数据');
  }, []);

  const handleSelectTaskRow = useCallback((task: KanbanTask) => {
    setSelectedTaskId(task.id);
    if (task.pipeline?.prNumber) {
      setActivePrTaskId(task.id);
    }
  }, []);

  return (
    <div className="showcase-root">
      {/* Ambient top radial spotlight */}
      <div className="ambient-top-spotlight" aria-hidden="true" />

      <a href="#main-content" className="skip-link">
        跳转到主展示台
      </a>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      <TopNavbar
        activeSection={activeSection}
        onNavigateSection={handleNavigateSection}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenCreateModal={() => setIsCreateModalOpen(true)}
      />

      <main id="main-content" className="showcase-main">
        {/* Repo Context Hero Bar */}
        <section id="showcase-top" className="showcase-hero-bar">
          <div>
            <div className="repo-context-pill">
              <span className="mono-value text-cyan">Clara-rgb-bit/sloop</span>
              <span className="pill-divider" aria-hidden="true">
                ·
              </span>
              <span className="mono-value text-muted">7-Loop Bento v3</span>
            </div>
            <h1 className="showcase-headline">多智能体研发编排矩阵</h1>
          </div>

          <p className="showcase-subtitle">
            7 个自治 Stitch Loop 协同驱动需求拆解、代码生成、自动化测试与安全门禁闭环，按{' '}
            <kbd className="inline-kbd">⌘K</kbd> 随时唤起全局命令面板。
          </p>
        </section>

        {/* 12-Column Asymmetric Bento Grid */}
        <section
          className="bento-grid"
          aria-label="暗黑交互式 Bento 展示台主网格"
        >
          {/* Module 1: Top-Left 2x2 Hero — Clara Orchestration Hub */}
          <OrchestrationHubCard
            loops={SEED_LOOPS}
            selectedLoopId={filters.loopId}
            taskCountByLoop={taskCountByLoop}
            closureRate={overviewMetrics.closureRate}
            highlighted={activeSection === 'orchestration-hub'}
            onSelectLoop={handleSelectLoop}
            onClearLoopFilter={() =>
              setFilters((prev) => ({ ...prev, loopId: 'ALL' }))
            }
          />

          {/* Module 2: Right Tall — Live PR Code Stream */}
          <LivePrStreamCard
            prTasks={prTasks}
            activePrTask={activePrTask}
            loopMap={loopMap}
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

          {/* Module 4: Bottom-Middle Compact — 7 Loop Efficiency Radar */}
          <PerformanceRadarCard
            metrics={overviewMetrics}
            highlighted={activeSection === 'gateway-radar'}
          />

          {/* Module 5: Bottom-Right Compact — Security & Accessibility Gateway */}
          <SecurityGatewayCard
            specializedLoops={specializedLoops}
            selectedLoopId={filters.loopId}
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
            WCAG 2.1/2.2 AA · 7/7 Loops Active
          </span>
        </div>
      </footer>

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        tasks={tasks}
        loops={SEED_LOOPS}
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
