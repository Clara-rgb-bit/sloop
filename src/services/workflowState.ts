import type {
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type {
  ResolvedWorkflowState,
  WorkflowStageId,
  WorkflowStateSnapshot,
} from '../types/workflow';

export const WORKFLOW_STAGE_ORDER: WorkflowStageId[] = [
  'intake_translate',
  'pm_analysis',
  'dev_dispatch',
  'pr_review',
  'qa_ci',
  'gate_audit',
  'deploy_release',
];

export const DEFAULT_WORKFLOW_STATE: WorkflowStateSnapshot = {
  requirementId: 'SL-408',
  requirementTitle: '异步调度引擎重构与优先级队列背压控制',
  stage: 'pr_review',
  activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
  broadcast:
    '研发主管已提交 PR #1284，全息 PR 立方体正沿能量弧移交测试主管审查',
  updatedAt: '2026-12-21T22:50:00Z',
  prNumber: 1284,
  runId: null,
};

export function isValidWorkflowStageId(value: unknown): value is WorkflowStageId {
  return (
    typeof value === 'string' &&
    (WORKFLOW_STAGE_ORDER as string[]).includes(value)
  );
}

export function getStageIndex(stage: WorkflowStageId): number {
  const idx = WORKFLOW_STAGE_ORDER.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

function normalizeBaseUrl(): string {
  const raw = import.meta.env.BASE_URL || '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function shouldTryEdgeWorkflowApi(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return false;
  }
  if (host.endsWith('.github.io')) {
    return false;
  }
  return true;
}

function parseWorkflowSnapshot(raw: unknown): WorkflowStateSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isValidWorkflowStageId(obj.stage)) return null;

  return {
    requirementId:
      typeof obj.requirementId === 'string' && obj.requirementId.trim()
        ? obj.requirementId.trim()
        : DEFAULT_WORKFLOW_STATE.requirementId,
    requirementTitle:
      typeof obj.requirementTitle === 'string' && obj.requirementTitle.trim()
        ? obj.requirementTitle.trim()
        : DEFAULT_WORKFLOW_STATE.requirementTitle,
    stage: obj.stage,
    activeRoles: Array.isArray(obj.activeRoles)
      ? obj.activeRoles.filter((item): item is string => typeof item === 'string')
      : DEFAULT_WORKFLOW_STATE.activeRoles,
    broadcast:
      typeof obj.broadcast === 'string' && obj.broadcast.trim()
        ? obj.broadcast.trim()
        : DEFAULT_WORKFLOW_STATE.broadcast,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : DEFAULT_WORKFLOW_STATE.updatedAt,
    prNumber: typeof obj.prNumber === 'number' ? obj.prNumber : null,
    runId: typeof obj.runId === 'number' ? obj.runId : null,
  };
}

export async function fetchWorkflowState(
  signal?: AbortSignal,
): Promise<WorkflowStateSnapshot> {
  const candidates: string[] = [];
  if (shouldTryEdgeWorkflowApi()) {
    candidates.push('/api/workflow');
  }
  candidates.push(`${normalizeBaseUrl()}workflow-state.json`);

  for (const url of candidates) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!response.ok) continue;
      const json: unknown = await response.json();
      const parsed = parseWorkflowSnapshot(json);
      if (parsed) return parsed;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      // Try next candidate or fall back cleanly
    }
  }

  return DEFAULT_WORKFLOW_STATE;
}

function isDeployPagesWorkflow(name: string): boolean {
  const normalized = name.toLowerCase();
  return (
    normalized.includes('deploy to github pages') ||
    (normalized.includes('deploy') && normalized.includes('pages'))
  );
}

function isRecentRun(isoDate: string, maxAgeMs: number): boolean {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= maxAgeMs;
}

export interface DeriveLiveWorkflowInput {
  githubSource: GitHubDataSource;
  pulls: GitHubPullRequest[];
  workflowRuns: GitHubWorkflowRun[];
  fallbackState: WorkflowStateSnapshot;
}

/**
 * Automatically derives the active 7-stage office workflow state from live GitHub PRs and Actions runs,
 * falling back cleanly to `workflow-state.json` when no live PR or Pages deployment overrides it.
 */
export function deriveLiveWorkflowState({
  githubSource,
  pulls,
  workflowRuns,
  fallbackState,
}: DeriveLiveWorkflowInput): ResolvedWorkflowState {
  if (githubSource === 'live') {
    const openPr = pulls.find((pr) => pr.state === 'OPEN');
    const activeCiRun = workflowRuns.find(
      (run) => run.conclusion === 'in_progress' || run.conclusion === 'queued',
    );

    if (openPr && activeCiRun) {
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'qa_ci',
        stageIndex: getStageIndex('qa_ci'),
        activeRoles: ['KLtMgzvhtP8', 'bJ12_be9kYk'],
        broadcast: `Clara 已同步实时 CI (${activeCiRun.name}) 运行中 · 测试主管与测试工程师正在验证 PR #${openPr.number}`,
        updatedAt: activeCiRun.updatedAt || openPr.updatedAt,
        prNumber: openPr.number,
        runId: activeCiRun.id,
        mode: 'live_github',
      };
    }

    if (openPr) {
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'pr_review',
        stageIndex: getStageIndex('pr_review'),
        activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
        broadcast: `Clara 已同步 PR #${openPr.number}（${openPr.title}）· 研发主管正移交测试主管进行代码审查`,
        updatedAt: openPr.updatedAt,
        prNumber: openPr.number,
        runId: null,
        mode: 'live_github',
      };
    }

    const latestMainRun = workflowRuns.find((run) => run.branch === 'main');
    if (
      latestMainRun &&
      isDeployPagesWorkflow(latestMainRun.name) &&
      (latestMainRun.conclusion === 'in_progress' ||
        latestMainRun.conclusion === 'queued' ||
        (latestMainRun.conclusion === 'success' &&
          isRecentRun(latestMainRun.updatedAt, 72 * 60 * 60 * 1000)))
    ) {
      const isInProgress =
        latestMainRun.conclusion === 'in_progress' ||
        latestMainRun.conclusion === 'queued';
      return {
        requirementId: `RUN #${latestMainRun.id}`,
        requirementTitle: latestMainRun.name,
        stage: 'deploy_release',
        stageIndex: getStageIndex('deploy_release'),
        activeRoles: ['bJ12_be9kYk', 'nOMWV1Hacco'],
        broadcast: isInProgress
          ? `Clara 已同步部署流水线 · 研发主管与运维工程师正在执行 ${latestMainRun.name}`
          : `Clara 核验 ${latestMainRun.name} 部署完成，临时协作者离场，正在全员汇报交付结果`,
        updatedAt: latestMainRun.updatedAt,
        prNumber: fallbackState.prNumber,
        runId: latestMainRun.id,
        mode: 'live_github',
      };
    }
  }

  return {
    ...fallbackState,
    stageIndex: getStageIndex(fallbackState.stage),
    mode: 'workflow_state',
  };
}
