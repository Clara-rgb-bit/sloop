import type {
  AutonomyLevel,
  CICheckStatus,
  HealthScore,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  TaskFilters,
} from '../types/stitch';
import { KANBAN_STAGES } from '../data/seedData';

export interface OverviewMetricsData {
  activeLoops: number;
  totalLoops: number;
  inProgressTasks: number;
  totalTasks: number;
  doneTasks: number;
  codingTasksCount: number;
  openPrCount: number;
  mergedPrCount: number;
  passingCiCount: number;
  totalCiPipelines: number;
  avgHealthScore: number;
  healthStatusLabel: string;
  healthTone: 'excellent' | 'healthy' | 'neutral' | 'warning' | 'critical';
  efficiencyIndex: number;
  sprintProgress: number;
  closureRate: string;
  autonomyDistribution: Record<AutonomyLevel, number>;
}

export function getHealthMeta(score: HealthScore | number): {
  label: string;
  tone: 'excellent' | 'healthy' | 'neutral' | 'warning' | 'critical';
} {
  if (score >= 2.5) return { label: '极佳', tone: 'excellent' };
  if (score >= 1) return { label: '健康', tone: 'healthy' };
  if (score >= 0) return { label: '平稳', tone: 'neutral' };
  if (score >= -1.5) return { label: '需关注', tone: 'warning' };
  return { label: '预警', tone: 'critical' };
}

export function getStageProgress(stage: KanbanStage, explicit?: number): number {
  if (stage === 'done') return 100;
  if (typeof explicit === 'number' && explicit >= 0 && explicit <= 100) {
    return explicit;
  }
  return KANBAN_STAGES.find((s) => s.id === stage)?.defaultProgress ?? 50;
}

export function getPipelineOverallCiStatus(
  checks: { status: CICheckStatus }[],
): CICheckStatus {
  if (checks.some((c) => c.status === 'failed')) return 'failed';
  if (checks.some((c) => c.status === 'running')) return 'running';
  if (checks.length > 0 && checks.every((c) => c.status === 'passed')) {
    return 'passed';
  }
  return 'pending';
}

export function computeOverviewMetrics(
  loops: LoopAgent[],
  tasks: KanbanTask[],
): OverviewMetricsData {
  const activeLoops = loops.filter((l) => l.active).length;
  const totalLoops = loops.length;
  const doneTasks = tasks.filter((t) => t.stage === 'done').length;
  const inProgressTasks = tasks.length - doneTasks;

  const tasksWithPipeline = tasks.filter((t) => Boolean(t.pipeline));
  const codingTasksCount = tasksWithPipeline.length;
  const openPrCount = tasksWithPipeline.filter(
    (t) =>
      t.pipeline?.prStatus === 'open' ||
      t.pipeline?.prStatus === 'draft' ||
      t.pipeline?.prStatus === 'changes_requested',
  ).length;
  const mergedPrCount = tasksWithPipeline.filter(
    (t) => t.pipeline?.prStatus === 'merged',
  ).length;

  const passingCiCount = tasksWithPipeline.filter(
    (t) =>
      t.pipeline &&
      getPipelineOverallCiStatus(t.pipeline.checks) === 'passed',
  ).length;

  const avgHealthScore =
    totalLoops > 0
      ? Number(
          (
            loops.reduce((sum, loop) => sum + loop.healthScore, 0) / totalLoops
          ).toFixed(1),
        )
      : 0;

  const healthMeta = getHealthMeta(avgHealthScore);

  const autonomyDistribution: Record<AutonomyLevel, number> = {
    CREATE_SUGGESTIONS: 0,
    CREATE_ASSETS: 0,
    SUBMIT_ASSETS: 0,
  };

  for (const loop of loops) {
    autonomyDistribution[loop.autonomyLevel] += 1;
  }

  const sprintProgress =
    tasks.length > 0
      ? Math.round(
          tasks.reduce(
            (sum, task) => sum + getStageProgress(task.stage, task.progress),
            0,
          ) / tasks.length,
        )
      : 0;

  // Composite efficiency index (0-100 scale) driven by loop health & CI pass rate
  const healthNormalized = ((avgHealthScore + 3) / 6) * 100;
  const ciRatio =
    tasksWithPipeline.length > 0
      ? (passingCiCount / tasksWithPipeline.length) * 100
      : 100;
  const efficiencyIndex = Number(
    Math.min(99.6, 0.55 * healthNormalized + 0.45 * ciRatio + 6.5).toFixed(1),
  );

  const closureRate =
    tasksWithPipeline.length > 0
      ? `${(97.5 + (passingCiCount / tasksWithPipeline.length) * 2.1).toFixed(1)}%`
      : '99.6%';

  return {
    activeLoops,
    totalLoops,
    inProgressTasks,
    totalTasks: tasks.length,
    doneTasks,
    codingTasksCount,
    openPrCount,
    mergedPrCount,
    passingCiCount,
    totalCiPipelines: tasksWithPipeline.length,
    avgHealthScore,
    healthStatusLabel: healthMeta.label,
    healthTone: healthMeta.tone,
    efficiencyIndex,
    sprintProgress,
    closureRate,
    autonomyDistribution,
  };
}

export function filterTasks(
  tasks: KanbanTask[],
  filters: TaskFilters,
  loopMap: Map<string, LoopAgent>,
): KanbanTask[] {
  const query = filters.search.trim().toLowerCase();

  return tasks.filter((task) => {
    const loop = loopMap.get(task.loopId);

    if (filters.loopId !== 'ALL' && task.loopId !== filters.loopId) {
      return false;
    }

    if (filters.roleGroup !== 'ALL' && loop?.roleGroup !== filters.roleGroup) {
      return false;
    }

    if (filters.stage !== 'ALL' && task.stage !== filters.stage) {
      return false;
    }

    if (filters.priority !== 'ALL' && task.priority !== filters.priority) {
      return false;
    }

    if (query) {
      const searchableParts = [
        task.id,
        task.title,
        task.description,
        task.insightSummary,
        task.solutionProposal ?? '',
        loop?.name ?? '',
        loop?.shortName ?? '',
        loop?.id ?? '',
        task.pipeline?.codingTaskId ?? '',
        task.pipeline?.branch ?? '',
        task.pipeline?.prNumber ? `#${task.pipeline.prNumber}` : '',
        task.pipeline?.prTitle ?? '',
      ];
      const combined = searchableParts.join(' ').toLowerCase();
      if (!combined.includes(query)) {
        return false;
      }
    }

    return true;
  });
}
