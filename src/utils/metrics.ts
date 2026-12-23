import type {
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type {
  AutonomyLevel,
  CICheckStatus,
  HealthScore,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  TaskFilters,
} from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { KANBAN_STAGES } from '../data/seedData';

export interface LiveMetricsContext {
  githubSource: GitHubDataSource;
  pulls: GitHubPullRequest[];
  workflowRuns: GitHubWorkflowRun[];
  workflow?: ResolvedWorkflowState | null;
}

export interface OverviewMetricsData {
  activeLoops: number;
  totalLoops: number;
  inProgressTasks: number;
  totalTasks: number;
  doneTasks: number;
  codingTasksCount: number;
  openPrCount: number;
  mergedPrCount: number;
  totalPrCount: number;
  prMergeRate: number;
  passingCiCount: number;
  totalCiPipelines: number;
  ciPassRate: number;
  avgHealthScore: number;
  healthStatusLabel: string;
  healthTone: 'excellent' | 'healthy' | 'neutral' | 'warning' | 'critical';
  efficiencyIndex: number;
  sprintProgress: number;
  closureRate: string;
  isLiveMetrics: boolean;
  sparklinePoints: number[];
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

function computeSparklinePoints(
  liveContext: LiveMetricsContext | undefined,
  tasks: KanbanTask[],
): number[] {
  if (liveContext?.githubSource === 'live' && liveContext.workflowRuns.length > 0) {
    // Chronological order (oldest -> newest) for up to 7 recent workflow runs
    const recent = [...liveContext.workflowRuns].slice(0, 7).reverse();
    return recent.map((run) => {
      switch (run.conclusion) {
        case 'success':
          return 94;
        case 'in_progress':
        case 'queued':
          return 72;
        case 'failure':
          return 28;
        case 'cancelled':
          return 45;
        default:
          return 65;
      }
    });
  }

  if (tasks.length > 0) {
    return tasks
      .slice(0, 7)
      .reverse()
      .map((t) => getStageProgress(t.stage, t.progress));
  }

  return [50, 50, 50, 50, 50];
}

export function computeOverviewMetrics(
  loops: LoopAgent[],
  tasks: KanbanTask[],
  liveContext?: LiveMetricsContext,
): OverviewMetricsData {
  const activeLoops = loops.filter((l) => l.active).length;
  const totalLoops = loops.length;
  const doneTasks = tasks.filter((t) => t.stage === 'done').length;
  const inProgressTasks = tasks.length - doneTasks;

  const isLiveMetrics = liveContext?.githubSource === 'live';

  const tasksWithPipeline = tasks.filter((t) => Boolean(t.pipeline));
  const codingTasksCount = tasksWithPipeline.length;

  let openPrCount: number;
  let mergedPrCount: number;
  let totalPrCount: number;
  let passingCiCount: number;
  let totalCiPipelines: number;
  let ciPassRate: number;
  let avgHealthScore: number;

  if (isLiveMetrics && liveContext) {
    const { pulls, workflowRuns, workflow } = liveContext;
    openPrCount = pulls.filter((p) => p.state === 'OPEN').length;
    mergedPrCount = pulls.filter((p) => p.state === 'MERGED').length;
    totalPrCount = pulls.length;

    const concludedRuns = workflowRuns.filter(
      (r) =>
        r.conclusion === 'success' ||
        r.conclusion === 'failure' ||
        r.conclusion === 'cancelled',
    );
    passingCiCount = workflowRuns.filter(
      (r) => r.conclusion === 'success',
    ).length;
    totalCiPipelines =
      concludedRuns.length > 0 ? concludedRuns.length : workflowRuns.length;
    ciPassRate =
      concludedRuns.length > 0
        ? Math.round((passingCiCount / concludedRuns.length) * 100)
        : workflowRuns.length > 0
          ? 100
          : workflow?.ciStatus === 'failing'
            ? 0
            : 100;

    // Derive honest health score (-3..+3) from real CI pass rate and failure signals
    const hasFailure =
      workflowRuns.some((r) => r.conclusion === 'failure') ||
      workflow?.ciStatus === 'failing';
    if (totalCiPipelines === 0) {
      avgHealthScore = 1.5;
    } else if (ciPassRate >= 95 && !hasFailure) {
      avgHealthScore = 2.8;
    } else if (ciPassRate >= 80) {
      avgHealthScore = 2.1;
    } else if (ciPassRate >= 60) {
      avgHealthScore = 1.1;
    } else if (ciPassRate >= 40) {
      avgHealthScore = 0.0;
    } else {
      avgHealthScore = -1.2;
    }
  } else {
    openPrCount = tasksWithPipeline.filter(
      (t) =>
        t.pipeline?.prStatus === 'open' ||
        t.pipeline?.prStatus === 'draft' ||
        t.pipeline?.prStatus === 'changes_requested',
    ).length;
    mergedPrCount = tasksWithPipeline.filter(
      (t) => t.pipeline?.prStatus === 'merged',
    ).length;
    totalPrCount = openPrCount + mergedPrCount;

    passingCiCount = tasksWithPipeline.filter(
      (t) =>
        t.pipeline &&
        getPipelineOverallCiStatus(t.pipeline.checks) === 'passed',
    ).length;
    totalCiPipelines = tasksWithPipeline.length;
    ciPassRate =
      totalCiPipelines > 0
        ? Math.round((passingCiCount / totalCiPipelines) * 100)
        : 0;

    avgHealthScore =
      totalLoops > 0
        ? Number(
            (
              loops.reduce((sum, loop) => sum + loop.healthScore, 0) / totalLoops
            ).toFixed(1),
          )
        : 0;
  }

  const prMergeRate =
    totalPrCount > 0 ? Math.round((mergedPrCount / totalPrCount) * 100) : 0;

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

  // Honest composite efficiency index (0-100) from CI pass rate, PR merge / delivery rate, and sprint progress
  const deliverySignal = totalPrCount > 0 ? prMergeRate : sprintProgress;
  const efficiencyIndex = Number(
    Math.min(
      100,
      Math.max(
        0,
        0.5 * ciPassRate + 0.3 * deliverySignal + 0.2 * sprintProgress,
      ),
    ).toFixed(1),
  );

  const closurePct =
    totalPrCount > 0
      ? Number((0.55 * ciPassRate + 0.45 * prMergeRate).toFixed(1))
      : ciPassRate;
  const closureRate = `${closurePct.toFixed(1)}%`;

  const sparklinePoints = computeSparklinePoints(liveContext, tasks);

  return {
    activeLoops,
    totalLoops,
    inProgressTasks,
    totalTasks: tasks.length,
    doneTasks,
    codingTasksCount,
    openPrCount,
    mergedPrCount,
    totalPrCount,
    prMergeRate,
    passingCiCount,
    totalCiPipelines,
    ciPassRate,
    avgHealthScore,
    healthStatusLabel: healthMeta.label,
    healthTone: healthMeta.tone,
    efficiencyIndex,
    sprintProgress,
    closureRate,
    isLiveMetrics,
    sparklinePoints,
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
