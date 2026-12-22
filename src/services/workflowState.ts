import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type {
  ResolvedWorkflowState,
  WorkflowCiStatus,
  WorkflowLifecyclePhase,
  WorkflowOwnerSummary,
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

const STAGE_META_LOOKUP: Record<
  WorkflowStageId,
  {
    label: string;
    department: string;
    lifecyclePhase: WorkflowLifecyclePhase;
  }
> = {
  intake_translate: {
    label: '需求接单转译',
    department: '总控统筹 · 产品规划部',
    lifecyclePhase: 'intake',
  },
  pm_analysis: {
    label: '需求分析拆解',
    department: '产品规划部',
    lifecyclePhase: 'intake',
  },
  dev_dispatch: {
    label: '派发与协同开发',
    department: '研发工程部',
    lifecyclePhase: 'dispatch',
  },
  pr_review: {
    label: '提交 PR 与代码审查',
    department: '研发工程部 · 质量保障部',
    lifecyclePhase: 'working',
  },
  qa_ci: {
    label: '测试与 CI 验证',
    department: '质量保障部',
    lifecyclePhase: 'working',
  },
  gate_audit: {
    label: '专项门禁巡检',
    department: '专项门禁委员会',
    lifecyclePhase: 'working',
  },
  deploy_release: {
    label: '自动合并与部署',
    department: '运维发布部 · 总控统筹',
    lifecyclePhase: 'release',
  },
};

const OWNER_LOOKUP: Record<string, WorkflowOwnerSummary> = {
  nOMWV1Hacco: {
    loopId: 'nOMWV1Hacco',
    name: 'Clara',
    department: '总控统筹中枢',
    roleTitle: '个人秘书 · 巡检同步',
  },
  yEfP99g5IZw: {
    loopId: 'yEfP99g5IZw',
    name: '产品经理',
    department: '产品规划部',
    roleTitle: '需求规划与优先级',
  },
  bJ12_be9kYk: {
    loopId: 'bJ12_be9kYk',
    name: '研发主管',
    department: '研发工程部',
    roleTitle: '研发架构与交付',
  },
  KLtMgzvhtP8: {
    loopId: 'KLtMgzvhtP8',
    name: '测试主管',
    department: '质量保障部',
    roleTitle: '质量门禁与自动化测试',
  },
  Up1trh_F8Hw: {
    loopId: 'Up1trh_F8Hw',
    name: 'Web Accessibility',
    department: '无障碍专项门禁',
    roleTitle: 'WCAG AA 门禁',
  },
  '6q03Q_Kh-H4': {
    loopId: '6q03Q_Kh-H4',
    name: 'Performance',
    department: '性能专项门禁',
    roleTitle: 'LCP 性能门禁',
  },
  Z5RnqIOqgY4: {
    loopId: 'Z5RnqIOqgY4',
    name: 'Security',
    department: '安全专项门禁',
    roleTitle: '安全门禁哨位',
  },
};

export function resolveWorkflowOwners(roleIds: readonly string[]): WorkflowOwnerSummary[] {
  const owners: WorkflowOwnerSummary[] = [];
  for (const id of roleIds) {
    const owner = OWNER_LOOKUP[id];
    if (owner) owners.push(owner);
  }
  return owners;
}

export function getStageMetadata(stage: WorkflowStageId) {
  return STAGE_META_LOOKUP[stage] ?? STAGE_META_LOOKUP.pr_review;
}

export const DEFAULT_WORKFLOW_STATE: WorkflowStateSnapshot = {
  requirementId: 'SL-408',
  requirementTitle: '异步调度引擎重构与优先级队列背压控制',
  stage: 'pr_review',
  lifecyclePhase: 'working',
  stageLabel: '提交 PR 与代码审查',
  activeDepartment: '研发工程部 · 质量保障部',
  activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
  activeOwners: resolveWorkflowOwners(['bJ12_be9kYk', 'KLtMgzvhtP8']),
  activeTaskSummary: 'PR #1284 · 异步调度引擎重构与优先级队列背压控制',
  broadcast:
    '研发主管已提交 PR #1284，全息 PR 立方体正沿能量弧移交测试主管审查',
  updatedAt: '2026-12-21T22:50:00Z',
  lastSyncedAt: '2026-12-21T22:50:00Z',
  prNumber: 1284,
  runId: null,
  ciStatus: 'passing',
  source: 'default_fallback',
  recentCommit: null,
};

export function isValidWorkflowStageId(value: unknown): value is WorkflowStageId {
  return (
    typeof value === 'string' &&
    (WORKFLOW_STAGE_ORDER as string[]).includes(value)
  );
}

function isValidLifecyclePhase(value: unknown): value is WorkflowLifecyclePhase {
  return (
    value === 'intake' ||
    value === 'dispatch' ||
    value === 'working' ||
    value === 'release' ||
    value === 'idle'
  );
}

function isValidCiStatus(value: unknown): value is WorkflowCiStatus {
  return (
    value === 'passing' ||
    value === 'running' ||
    value === 'failing' ||
    value === 'idle'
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

export function shouldTryEdgeWorkflowApi(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return false;
  }
  return true;
}

function parseWorkflowSnapshot(raw: unknown): WorkflowStateSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isValidWorkflowStageId(obj.stage)) return null;

  const meta = getStageMetadata(obj.stage);
  const activeRoles = Array.isArray(obj.activeRoles)
    ? obj.activeRoles.filter((item): item is string => typeof item === 'string')
    : DEFAULT_WORKFLOW_STATE.activeRoles;
  const requirementId =
    typeof obj.requirementId === 'string' && obj.requirementId.trim()
      ? obj.requirementId.trim()
      : DEFAULT_WORKFLOW_STATE.requirementId;
  const requirementTitle =
    typeof obj.requirementTitle === 'string' && obj.requirementTitle.trim()
      ? obj.requirementTitle.trim()
      : DEFAULT_WORKFLOW_STATE.requirementTitle;
  const prNumber = typeof obj.prNumber === 'number' ? obj.prNumber : null;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : DEFAULT_WORKFLOW_STATE.updatedAt;

  return {
    requirementId,
    requirementTitle,
    stage: obj.stage,
    lifecyclePhase: isValidLifecyclePhase(obj.lifecyclePhase)
      ? obj.lifecyclePhase
      : meta.lifecyclePhase,
    stageLabel:
      typeof obj.stageLabel === 'string' && obj.stageLabel.trim()
        ? obj.stageLabel.trim()
        : meta.label,
    activeDepartment:
      typeof obj.activeDepartment === 'string' && obj.activeDepartment.trim()
        ? obj.activeDepartment.trim()
        : meta.department,
    activeRoles,
    activeOwners: resolveWorkflowOwners(activeRoles),
    activeTaskSummary:
      typeof obj.activeTaskSummary === 'string' && obj.activeTaskSummary.trim()
        ? obj.activeTaskSummary.trim()
        : prNumber
          ? `PR #${prNumber} · ${requirementTitle}`
          : `${requirementId} · ${requirementTitle}`,
    broadcast:
      typeof obj.broadcast === 'string' && obj.broadcast.trim()
        ? obj.broadcast.trim()
        : DEFAULT_WORKFLOW_STATE.broadcast,
    updatedAt,
    lastSyncedAt:
      typeof obj.lastSyncedAt === 'string' && obj.lastSyncedAt.trim()
        ? obj.lastSyncedAt.trim()
        : updatedAt,
    prNumber,
    runId: typeof obj.runId === 'number' ? obj.runId : null,
    ciStatus: isValidCiStatus(obj.ciStatus) ? obj.ciStatus : 'passing',
    source:
      obj.source === 'live_github' ||
      obj.source === 'edge_asset' ||
      obj.source === 'default_fallback'
        ? obj.source
        : 'edge_asset',
    recentCommit:
      obj.recentCommit && typeof obj.recentCommit === 'object'
        ? (obj.recentCommit as WorkflowStateSnapshot['recentCommit'])
        : null,
    signalMeta: parseSignalMeta(obj.signalMeta),
  };
}

function parseSignalMeta(raw: unknown): WorkflowStateSnapshot['signalMeta'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.issueNumber !== 'number' ||
    typeof obj.ttlMinutes !== 'number' ||
    typeof obj.expiresAt !== 'string'
  ) {
    return null;
  }
  return {
    issueNumber: obj.issueNumber,
    ...(typeof obj.task === 'string' && obj.task.trim()
      ? { task: obj.task.trim() }
      : {}),
    ...(typeof obj.summary === 'string' && obj.summary.trim()
      ? { summary: obj.summary.trim() }
      : {}),
    ...(typeof obj.requestedBy === 'string' && obj.requestedBy.trim()
      ? { requestedBy: obj.requestedBy.trim() }
      : {}),
    ttlMinutes: obj.ttlMinutes,
    expiresAt: obj.expiresAt,
  };
}

function isFreshLivePrePrSignal(snapshot: WorkflowStateSnapshot): boolean {
  if (snapshot.source !== 'live_github' || snapshot.prNumber !== null) {
    return false;
  }
  if (
    snapshot.stage !== 'intake_translate' &&
    snapshot.stage !== 'pm_analysis' &&
    snapshot.stage !== 'dev_dispatch'
  ) {
    return false;
  }
  if (snapshot.signalMeta?.expiresAt) {
    const expiresMs = Date.parse(snapshot.signalMeta.expiresAt);
    if (!Number.isNaN(expiresMs) && Date.now() > expiresMs) {
      return false;
    }
  }
  return true;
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
    normalized.includes('cloudflare pages') ||
    (normalized.includes('deploy') && normalized.includes('pages')) ||
    normalized.includes('auto merge')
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
  latestCommit?: GitHubCommitSummary | null;
  fallbackState: WorkflowStateSnapshot;
}

/**
 * Automatically derives the active 7-stage & 5-phase office workflow state from live GitHub PRs,
 * Actions runs, and recent commits, falling back cleanly to `/api/workflow` or `workflow-state.json`.
 */
export function deriveLiveWorkflowState({
  githubSource,
  pulls,
  workflowRuns,
  latestCommit = null,
  fallbackState,
}: DeriveLiveWorkflowInput): ResolvedWorkflowState {
  const recentCommit = latestCommit
    ? {
        shortSha: latestCommit.shortSha,
        message: latestCommit.message,
        author: latestCommit.author,
        date: latestCommit.date,
      }
    : fallbackState.recentCommit ?? null;

  if (githubSource === 'live') {
    const syncedAt = new Date().toISOString();
    const openPr = pulls.find((pr) => pr.state === 'OPEN');
    const activeCiRun = workflowRuns.find(
      (run) => run.conclusion === 'in_progress' || run.conclusion === 'queued',
    );
    const prBranchRun = openPr
      ? workflowRuns.find((run) => run.branch === openPr.branch)
      : undefined;

    if (openPr && openPr.isDraft && !activeCiRun) {
      const activeRoles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      const meta = getStageMetadata('dev_dispatch');
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'dev_dispatch',
        stageIndex: getStageIndex('dev_dispatch'),
        lifecyclePhase: 'dispatch',
        stageLabel: meta.label,
        activeDepartment: '研发工程部',
        activeRoles,
        activeOwners: resolveWorkflowOwners(activeRoles),
        activeTaskSummary: `Draft PR #${openPr.number} · ${openPr.title}`,
        broadcast: `Clara 已同步 Draft PR #${openPr.number}（${openPr.title}）· 研发主管正在派发与协同编码`,
        updatedAt: openPr.updatedAt,
        lastSyncedAt: syncedAt,
        prNumber: openPr.number,
        runId: prBranchRun?.id ?? null,
        ciStatus: 'idle',
        source: 'live_github',
        recentCommit,
        mode: 'live_github',
      };
    }

    if (openPr && activeCiRun) {
      const activeRoles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      const meta = getStageMetadata('qa_ci');
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'qa_ci',
        stageIndex: getStageIndex('qa_ci'),
        lifecyclePhase: 'working',
        stageLabel: meta.label,
        activeDepartment: '质量保障部',
        activeRoles,
        activeOwners: resolveWorkflowOwners(activeRoles),
        activeTaskSummary: `PR #${openPr.number} · ${activeCiRun.name} 运行中`,
        broadcast: `Clara 已同步实时 CI (${activeCiRun.name}) 运行中 · 测试主管与测试工程师正在验证 PR #${openPr.number}`,
        updatedAt: activeCiRun.updatedAt || openPr.updatedAt,
        lastSyncedAt: syncedAt,
        prNumber: openPr.number,
        runId: activeCiRun.id,
        ciStatus: 'running',
        source: 'live_github',
        recentCommit,
        mode: 'live_github',
      };
    }

    if (openPr && prBranchRun?.conclusion === 'failure') {
      const activeRoles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      const meta = getStageMetadata('qa_ci');
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'qa_ci',
        stageIndex: getStageIndex('qa_ci'),
        lifecyclePhase: 'working',
        stageLabel: meta.label,
        activeDepartment: '质量保障部 · 研发工程部',
        activeRoles,
        activeOwners: resolveWorkflowOwners(activeRoles),
        activeTaskSummary: `PR #${openPr.number} · ${prBranchRun.name} 待修复`,
        broadcast: `Clara 捕获到 PR #${openPr.number} 的 ${prBranchRun.name} 告警 · 测试主管与研发主管正在联调排查`,
        updatedAt: prBranchRun.updatedAt || openPr.updatedAt,
        lastSyncedAt: syncedAt,
        prNumber: openPr.number,
        runId: prBranchRun.id,
        ciStatus: 'failing',
        source: 'live_github',
        recentCommit,
        mode: 'live_github',
      };
    }

    if (openPr) {
      const activeRoles = ['bJ12_be9kYk', 'KLtMgzvhtP8'];
      const meta = getStageMetadata('pr_review');
      return {
        requirementId: `PR #${openPr.number}`,
        requirementTitle: openPr.title,
        stage: 'pr_review',
        stageIndex: getStageIndex('pr_review'),
        lifecyclePhase: 'working',
        stageLabel: meta.label,
        activeDepartment: '研发工程部 · 质量保障部',
        activeRoles,
        activeOwners: resolveWorkflowOwners(activeRoles),
        activeTaskSummary: `PR #${openPr.number} · ${openPr.title}`,
        broadcast: `Clara 已同步 PR #${openPr.number}（${openPr.title}）· 研发主管正移交测试主管进行代码审查`,
        updatedAt: openPr.updatedAt,
        lastSyncedAt: syncedAt,
        prNumber: openPr.number,
        runId: prBranchRun?.id ?? null,
        ciStatus: prBranchRun?.conclusion === 'success' ? 'passing' : 'idle',
        source: 'live_github',
        recentCommit,
        mode: 'live_github',
      };
    }

    const latestMainRun = workflowRuns.find((run) => run.branch === 'main');
    const latestMergedPr = pulls.find((pr) => pr.state === 'MERGED');
    if (
      latestMainRun &&
      (latestMainRun.conclusion === 'in_progress' ||
        latestMainRun.conclusion === 'queued' ||
        (latestMainRun.conclusion === 'success' &&
          (isDeployPagesWorkflow(latestMainRun.name) ||
            isRecentRun(latestMainRun.updatedAt, 72 * 60 * 60 * 1000))))
    ) {
      const isInProgress =
        latestMainRun.conclusion === 'in_progress' ||
        latestMainRun.conclusion === 'queued';
      const settledIntoIdle =
        !isInProgress && !isRecentRun(latestMainRun.updatedAt, 15 * 60 * 1000);
      const signalTs = Date.parse(fallbackState.updatedAt);
      const mergedTs = latestMergedPr
        ? Date.parse(latestMergedPr.updatedAt)
        : Number.NaN;

      // Respect a fresh pre-PR live signal from /api/workflow when no PR or CI run is active
      if (
        !isInProgress &&
        isFreshLivePrePrSignal(fallbackState) &&
        (settledIntoIdle ||
          Number.isNaN(mergedTs) ||
          (!Number.isNaN(signalTs) && signalTs > mergedTs))
      ) {
        const signalMeta = getStageMetadata(fallbackState.stage);
        const signalOwners =
          fallbackState.activeOwners && fallbackState.activeOwners.length > 0
            ? fallbackState.activeOwners
            : resolveWorkflowOwners(fallbackState.activeRoles);
        return {
          ...fallbackState,
          stageIndex: getStageIndex(fallbackState.stage),
          lifecyclePhase:
            fallbackState.lifecyclePhase ?? signalMeta.lifecyclePhase,
          stageLabel: fallbackState.stageLabel ?? signalMeta.label,
          activeDepartment:
            fallbackState.activeDepartment ?? signalMeta.department,
          activeOwners: signalOwners,
          activeTaskSummary:
            fallbackState.activeTaskSummary ??
            `${fallbackState.requirementId} · ${fallbackState.requirementTitle}`,
          lastSyncedAt: fallbackState.lastSyncedAt ?? syncedAt,
          ciStatus: fallbackState.ciStatus ?? 'idle',
          recentCommit,
          mode: 'live_github',
        };
      }

      const activeRoles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      const meta = getStageMetadata('deploy_release');
      return {
        requirementId: latestMergedPr
          ? `PR #${latestMergedPr.number}`
          : `RUN #${latestMainRun.id}`,
        requirementTitle: latestMergedPr?.title ?? latestMainRun.name,
        stage: 'deploy_release',
        stageIndex: getStageIndex('deploy_release'),
        lifecyclePhase: 'release',
        stageLabel: meta.label,
        activeDepartment: '运维发布部 · 总控统筹',
        activeRoles,
        activeOwners: resolveWorkflowOwners(activeRoles),
        activeTaskSummary: isInProgress
          ? `${latestMainRun.name} 部署执行中`
          : recentCommit
            ? `${recentCommit.shortSha} · ${recentCommit.message}`
            : `${latestMainRun.name} 已绿灯上线`,
        broadcast: isInProgress
          ? `Clara 已同步部署流水线 · 研发主管与运维工程师正在执行 ${latestMainRun.name}`
          : `Clara 核验 ${latestMainRun.name} 部署完成，临时协作者离场，正在全员汇报交付结果`,
        updatedAt: latestMainRun.updatedAt,
        lastSyncedAt: syncedAt,
        prNumber: latestMergedPr?.number ?? fallbackState.prNumber,
        runId: latestMainRun.id,
        ciStatus: isInProgress ? 'running' : 'passing',
        source: 'live_github',
        recentCommit,
        mode: 'live_github',
      };
    }
  }

  const fallbackMeta = getStageMetadata(fallbackState.stage);
  const fallbackOwners =
    fallbackState.activeOwners && fallbackState.activeOwners.length > 0
      ? fallbackState.activeOwners
      : resolveWorkflowOwners(fallbackState.activeRoles);

  return {
    ...fallbackState,
    stageIndex: getStageIndex(fallbackState.stage),
    lifecyclePhase: fallbackState.lifecyclePhase ?? fallbackMeta.lifecyclePhase,
    stageLabel: fallbackState.stageLabel ?? fallbackMeta.label,
    activeDepartment: fallbackState.activeDepartment ?? fallbackMeta.department,
    activeOwners: fallbackOwners,
    activeTaskSummary:
      fallbackState.activeTaskSummary ??
      (fallbackState.prNumber
        ? `PR #${fallbackState.prNumber} · ${fallbackState.requirementTitle}`
        : `${fallbackState.requirementId} · ${fallbackState.requirementTitle}`),
    lastSyncedAt: fallbackState.lastSyncedAt ?? fallbackState.updatedAt,
    ciStatus: fallbackState.ciStatus ?? 'passing',
    recentCommit,
    mode:
      fallbackState.source === 'live_github' ? 'live_github' : 'workflow_state',
  };
}
