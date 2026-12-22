import { useEffect, useMemo, useRef, useState } from 'react';
import { Kanban } from 'lucide-react';
import { CreateTaskModal } from './components/CreateTaskModal';
import { FilterBar } from './components/FilterBar';
import { Header } from './components/Header';
import { KanbanBoard } from './components/KanbanBoard';
import { LoopDirectory } from './components/LoopDirectory';
import { OverviewMetrics } from './components/OverviewMetrics';
import { PipelineOverview } from './components/PipelineOverview';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { KANBAN_STAGES, SEED_LOOPS, SEED_TASKS } from './data/seedData';
import type { KanbanStage, KanbanTask, TaskFilters } from './types/stitch';
import { computeOverviewMetrics, filterTasks } from './utils/metrics';
import {
  clearTasksStorage,
  loadTasksFromStorage,
  saveTasksToStorage,
} from './utils/storage';

const INITIAL_FILTERS: TaskFilters = {
  loopId: 'ALL',
  roleGroup: 'ALL',
  priority: 'ALL',
  search: '',
};

export function App() {
  const [tasks, setTasks] = useState<KanbanTask[]>(() =>
    loadTasksFromStorage(),
  );
  const [filters, setFilters] = useState<TaskFilters>(INITIAL_FILTERS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isOverviewExpanded, setIsOverviewExpanded] = useState(true);
  const [isLoopDirectoryExpanded, setIsLoopDirectoryExpanded] = useState(true);
  const [announcement, setAnnouncement] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    saveTasksToStorage(tasks);
  }, [tasks]);

  // Global keyboard shortcuts: Cmd+K / Ctrl+K / '/' to focus command search
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (isCreateModalOpen || selectedTaskId !== null) return;

      const isCmdOrCtrlK =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';

      if (isCmdOrCtrlK) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const active = document.activeElement;
        const isTypingTarget =
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active instanceof HTMLSelectElement ||
          (active instanceof HTMLElement && active.isContentEditable);

        if (!isTypingTarget) {
          event.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isCreateModalOpen, selectedTaskId]);

  const loopMap = useMemo(
    () => new Map(SEED_LOOPS.map((loop) => [loop.id, loop])),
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

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  );

  const handleSelectLoopFromDirectory = (loopId: string) => {
    setFilters((prev) => {
      const nextLoopId = prev.loopId === loopId ? 'ALL' : loopId;
      const loopName = loopMap.get(loopId)?.name ?? loopId;
      setAnnouncement(
        nextLoopId === 'ALL'
          ? '已取消按 Loop 筛选，显示全部任务'
          : `已筛选所属 Loop：${loopName}`,
      );
      return {
        ...prev,
        loopId: nextLoopId,
        roleGroup: 'ALL',
      };
    });
  };

  const handleMoveStage = (taskId: string, nextStage: KanbanStage) => {
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== taskId || task.stage === nextStage) return task;
        const stageLabel =
          KANBAN_STAGES.find((s) => s.id === nextStage)?.label ?? nextStage;
        setAnnouncement(`已将任务「${task.title}」流转至${stageLabel}`);
        return {
          ...task,
          stage: nextStage,
          updatedAt: '刚刚',
        };
      }),
    );
  };

  const handleCreateTask = (newTask: KanbanTask) => {
    setTasks((prev) => [newTask, ...prev]);
    setAnnouncement(`已创建新任务「${newTask.title}」`);
  };

  const handleResetDemoData = () => {
    clearTasksStorage();
    setTasks(SEED_TASKS);
    setFilters(INITIAL_FILTERS);
    setSelectedTaskId(null);
    setAnnouncement('已重置为初始演示数据');
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        跳转到主内容区
      </a>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      <Header
        search={filters.search}
        onSearchChange={(value) =>
          setFilters((prev) => ({ ...prev, search: value }))
        }
        searchInputRef={searchInputRef}
        onOpenCreateModal={() => setIsCreateModalOpen(true)}
        onResetDemoData={handleResetDemoData}
        totalTasks={tasks.length}
      />

      <main id="main-content" className="app-main">
        <OverviewMetrics
          metrics={overviewMetrics}
          isExpanded={isOverviewExpanded}
          onToggleExpand={() => setIsOverviewExpanded((prev) => !prev)}
        />

        <LoopDirectory
          loops={SEED_LOOPS}
          selectedLoopId={filters.loopId}
          taskCountByLoop={taskCountByLoop}
          isExpanded={isLoopDirectoryExpanded}
          onToggleExpand={() => setIsLoopDirectoryExpanded((prev) => !prev)}
          onSelectLoop={handleSelectLoopFromDirectory}
        />

        <section
          className="kanban-section"
          aria-labelledby="kanban-section-heading"
        >
          <div className="section-header">
            <div className="section-title-group">
              <h2 id="kanban-section-heading" className="section-title">
                <Kanban size={17} aria-hidden="true" />
                交互式研发流转看板
              </h2>
              <p className="section-desc">
                支持拖拽或使用卡片箭头按钮流转阶段，所有变更自动保存至浏览器本地存储
              </p>
            </div>
          </div>

          <div className="kanban-workspace">
            <FilterBar
              filters={filters}
              loops={SEED_LOOPS}
              filteredCount={filteredTasks.length}
              totalCount={tasks.length}
              onChangeFilters={setFilters}
              onResetFilters={() => {
                setFilters(INITIAL_FILTERS);
                setAnnouncement('已清除所有筛选条件');
              }}
            />

            <KanbanBoard
              tasks={filteredTasks}
              loopMap={loopMap}
              onMoveStage={handleMoveStage}
              onSelectTask={(task) => setSelectedTaskId(task.id)}
            />
          </div>
        </section>

        <PipelineOverview
          tasks={filteredTasks}
          loopMap={loopMap}
          onSelectTask={(task) => setSelectedTaskId(task.id)}
        />
      </main>

      <footer className="app-footer">
        <div className="footer-inner">
          <span>
            Stitch Loop Visual Dashboard · Obsidian Command Deck · 数据持久化至
            localStorage (v2)
          </span>
          <span>遵循 WCAG 2.2 AA 语义化结构与键盘无障碍操作规范</span>
        </div>
      </footer>

      <TaskDetailDrawer
        task={selectedTask}
        loop={selectedTask ? loopMap.get(selectedTask.loopId) : undefined}
        onClose={() => setSelectedTaskId(null)}
        onMoveStage={handleMoveStage}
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
