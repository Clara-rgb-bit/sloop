export interface WorkflowEnv {
  GITHUB_TOKEN?: string;
  ASSETS?: {
    fetch(request: Request | string): Promise<Response>;
  };
}

export interface WorkflowPagesContext<TEnv = WorkflowEnv> {
  request: Request;
  env: TEnv;
  waitUntil(promise: Promise<unknown>): void;
}

interface CloudflareCacheStorage {
  default?: Cache;
}

export type EdgeWorkflowStageId =
  | 'intake_translate'
  | 'pm_analysis'
  | 'dev_dispatch'
  | 'pr_review'
  | 'qa_ci'
  | 'gate_audit'
  | 'deploy_release';

export type EdgeLifecyclePhase =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export type EdgeCiStatus = 'passing' | 'running' | 'failing' | 'idle';

export interface EdgeWorkflowOwner {
  loopId: string;
  name: string;
  department: string;
  roleTitle: string;
}

export interface EdgeWorkflowCommit {
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface EdgeWorkflowStatePayload {
  requirementId: string;
  requirementTitle: string;
  stage: EdgeWorkflowStageId;
  lifecyclePhase: EdgeLifecyclePhase;
  stageLabel: string;
  activeDepartment: string;
  activeRoles: string[];
  activeOwners: EdgeWorkflowOwner[];
  activeTaskSummary: string;
  broadcast: string;
  updatedAt: string;
  lastSyncedAt: string;
  prNumber: number | null;
  runId: number | null;
  ciStatus: EdgeCiStatus;
  source: 'live_github' | 'edge_asset' | 'default_fallback';
  recentCommit: EdgeWorkflowCommit | null;
}

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const WORKFLOW_GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&per_page=10`;
export const WORKFLOW_GITHUB_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const WORKFLOW_GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=5`;

const USER_AGENT =
  'sloop-workflow-edge/1.0 (+https://github.com/Clara-rgb-bit/sloop)';
const LIVE_CACHE_CONTROL =
  'public, max-age=20, s-maxage=45, stale-while-revalidate=60';
const FALLBACK_CACHE_CONTROL = 'public, max-age=15, s-maxage=30';

const OWNER_DIRECTORY: Record<string, EdgeWorkflowOwner> = {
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

const STAGE_METADATA: Record<
  EdgeWorkflowStageId,
  { label: string; defaultDepartment: string; lifecyclePhase: EdgeLifecyclePhase }
> = {
  intake_translate: {
    label: '需求接单转译',
    defaultDepartment: '总控统筹 · 产品规划部',
    lifecyclePhase: 'intake',
  },
  pm_analysis: {
    label: '需求分析拆解',
    defaultDepartment: '产品规划部',
    lifecyclePhase: 'intake',
  },
  dev_dispatch: {
    label: '派发与协同开发',
    defaultDepartment: '研发工程部',
    lifecyclePhase: 'dispatch',
  },
  pr_review: {
    label: '提交 PR 与代码审查',
    defaultDepartment: '研发工程部 · 质量保障部',
    lifecyclePhase: 'working',
  },
  qa_ci: {
    label: '测试与 CI 验证',
    defaultDepartment: '质量保障部',
    lifecyclePhase: 'working',
  },
  gate_audit: {
    label: '专项门禁巡检',
    defaultDepartment: '专项门禁委员会',
    lifecyclePhase: 'working',
  },
  deploy_release: {
    label: '自动合并与部署',
    defaultDepartment: '运维发布部 · 总控统筹',
    lifecyclePhase: 'release',
  },
};

function resolveOwners(roleIds: readonly string[]): EdgeWorkflowOwner[] {
  const owners: EdgeWorkflowOwner[] = [];
  for (const id of roleIds) {
    const found = OWNER_DIRECTORY[id];
    if (found) owners.push(found);
  }
  return owners;
}

export const DEFAULT_EDGE_WORKFLOW_STATE: EdgeWorkflowStatePayload = {
  requirementId: 'SL-500',
  requirementTitle: '3D 虚拟办公室全流程协同与专项门禁巡检',
  stage: 'pr_review',
  lifecyclePhase: 'working',
  stageLabel: '提交 PR 与代码审查',
  activeDepartment: '研发工程部 · 质量保障部',
  activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
  activeOwners: resolveOwners(['bJ12_be9kYk', 'KLtMgzvhtP8']),
  activeTaskSummary: '3D 办公室实时协同 · 研发与质量保障代码审查中',
  broadcast:
    '研发主管与测试主管正在 3D 办公室同步 PR 代码审查与五阶段生命周期门禁状态',
  updatedAt: '2026-12-22T06:00:00Z',
  lastSyncedAt: '2026-12-22T06:00:00Z',
  prNumber: null,
  runId: null,
  ciStatus: 'passing',
  source: 'default_fallback',
  recentCommit: null,
};

interface RawGitHubPull {
  number?: unknown;
  title?: unknown;
  state?: unknown;
  draft?: unknown;
  merged_at?: unknown;
  updated_at?: unknown;
  head?: { ref?: unknown };
  user?: { login?: unknown };
}

interface RawGitHubRun {
  id?: unknown;
  name?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_branch?: unknown;
  updated_at?: unknown;
}

interface RawGitHubCommit {
  sha?: unknown;
  commit?: {
    message?: unknown;
    author?: { name?: unknown; date?: unknown };
  };
  author?: { login?: unknown };
}

function getDefaultEdgeCache(): Cache | null {
  const cacheStorage = (globalThis as { caches?: CloudflareCacheStorage })
    .caches;
  return cacheStorage?.default ?? null;
}

function buildCanonicalCacheKey(requestUrl: string): Request {
  const url = new URL(requestUrl);
  url.pathname = '/api/workflow';
  url.search = '';
  url.hash = '';
  return new Request(url.toString(), { method: 'GET' });
}

function buildGitHubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const trimmed = token?.trim();
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

async function fetchJsonSafe<T>(
  url: string,
  headers: Record<string, string>,
): Promise<T | null> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' &&
      typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(8000)
        : undefined;
    const res = await fetch(url, signal ? { headers, signal } : { headers });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function isDeployWorkflowName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('cloudflare pages') ||
    (lower.includes('deploy') && lower.includes('pages')) ||
    lower.includes('auto merge')
  );
}

function isRecentIso(iso: string, maxAgeMs: number): boolean {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= maxAgeMs;
}

function parseLatestCommit(rawCommits: RawGitHubCommit[] | null): EdgeWorkflowCommit | null {
  if (!Array.isArray(rawCommits) || rawCommits.length === 0) return null;
  const first = rawCommits[0];
  if (typeof first?.sha !== 'string' || !first.sha.trim()) return null;
  const fullMessage =
    typeof first.commit?.message === 'string' ? first.commit.message : '';
  const subject = fullMessage.split('\n')[0]?.trim() || 'chore: update workspace';
  const author =
    (typeof first.author?.login === 'string' && first.author.login.trim()) ||
    (typeof first.commit?.author?.name === 'string' &&
      first.commit.author.name.trim()) ||
    'contributor';
  const date =
    typeof first.commit?.author?.date === 'string'
      ? first.commit.author.date
      : new Date().toISOString();

  return {
    shortSha: first.sha.slice(0, 7),
    message: subject,
    author,
    date,
  };
}

function deriveEdgeWorkflowFromGitHub(
  pulls: RawGitHubPull[],
  runs: RawGitHubRun[],
  recentCommit: EdgeWorkflowCommit | null,
  syncedAtIso: string,
): EdgeWorkflowStatePayload | null {
  const openPull = pulls.find(
    (pr) =>
      typeof pr.number === 'number' &&
      typeof pr.title === 'string' &&
      pr.state === 'open' &&
      !pr.merged_at,
  );

  const runningRun = runs.find(
    (run) =>
      typeof run.id === 'number' &&
      (run.status === 'in_progress' || run.status === 'queued'),
  );

  if (openPull && typeof openPull.number === 'number' && typeof openPull.title === 'string') {
    const prBranch = typeof openPull.head?.ref === 'string' ? openPull.head.ref : '';
    const updatedAt =
      typeof openPull.updated_at === 'string' ? openPull.updated_at : syncedAtIso;
    const branchRun = runs.find(
      (run) =>
        typeof run.id === 'number' &&
        (prBranch ? run.head_branch === prBranch : true),
    );
    const activeCiRun =
      (branchRun && (branchRun.status === 'in_progress' || branchRun.status === 'queued')
        ? branchRun
        : runningRun) ?? null;

    if (Boolean(openPull.draft) && !activeCiRun) {
      const roles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      return {
        requirementId: `PR #${openPull.number}`,
        requirementTitle: openPull.title,
        stage: 'dev_dispatch',
        lifecyclePhase: 'dispatch',
        stageLabel: STAGE_METADATA.dev_dispatch.label,
        activeDepartment: '研发工程部',
        activeRoles: roles,
        activeOwners: resolveOwners(roles),
        activeTaskSummary: `Draft PR #${openPull.number} · ${openPull.title}`,
        broadcast: `Clara 已同步 Draft PR #${openPull.number}（${openPull.title}）· 研发主管正在派发与协同编码`,
        updatedAt,
        lastSyncedAt: syncedAtIso,
        prNumber: openPull.number,
        runId: typeof branchRun?.id === 'number' ? branchRun.id : null,
        ciStatus: 'idle',
        source: 'live_github',
        recentCommit,
      };
    }

    if (activeCiRun && typeof activeCiRun.id === 'number') {
      const runName =
        typeof activeCiRun.name === 'string' ? activeCiRun.name : 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return {
        requirementId: `PR #${openPull.number}`,
        requirementTitle: openPull.title,
        stage: 'qa_ci',
        lifecyclePhase: 'working',
        stageLabel: STAGE_METADATA.qa_ci.label,
        activeDepartment: '质量保障部',
        activeRoles: roles,
        activeOwners: resolveOwners(roles),
        activeTaskSummary: `PR #${openPull.number} · ${runName} 运行中`,
        broadcast: `Clara 已同步实时 CI (${runName}) 运行中 · 测试主管与测试工程师正在验证 PR #${openPull.number}`,
        updatedAt:
          typeof activeCiRun.updated_at === 'string'
            ? activeCiRun.updated_at
            : updatedAt,
        lastSyncedAt: syncedAtIso,
        prNumber: openPull.number,
        runId: activeCiRun.id,
        ciStatus: 'running',
        source: 'live_github',
        recentCommit,
      };
    }

    if (branchRun && branchRun.conclusion === 'failure' && typeof branchRun.id === 'number') {
      const runName =
        typeof branchRun.name === 'string' ? branchRun.name : 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return {
        requirementId: `PR #${openPull.number}`,
        requirementTitle: openPull.title,
        stage: 'qa_ci',
        lifecyclePhase: 'working',
        stageLabel: STAGE_METADATA.qa_ci.label,
        activeDepartment: '质量保障部 · 研发工程部',
        activeRoles: roles,
        activeOwners: resolveOwners(roles),
        activeTaskSummary: `PR #${openPull.number} · ${runName} 待修复`,
        broadcast: `Clara 捕获到 PR #${openPull.number} 的 ${runName} 告警 · 测试主管与研发主管正在联调排查`,
        updatedAt:
          typeof branchRun.updated_at === 'string'
            ? branchRun.updated_at
            : updatedAt,
        lastSyncedAt: syncedAtIso,
        prNumber: openPull.number,
        runId: branchRun.id,
        ciStatus: 'failing',
        source: 'live_github',
        recentCommit,
      };
    }

    const roles = ['bJ12_be9kYk', 'KLtMgzvhtP8'];
    return {
      requirementId: `PR #${openPull.number}`,
      requirementTitle: openPull.title,
      stage: 'pr_review',
      lifecyclePhase: 'working',
      stageLabel: STAGE_METADATA.pr_review.label,
      activeDepartment: '研发工程部 · 质量保障部',
      activeRoles: roles,
      activeOwners: resolveOwners(roles),
      activeTaskSummary: `PR #${openPull.number} · ${openPull.title}`,
      broadcast: `Clara 已同步 PR #${openPull.number}（${openPull.title}）· 研发主管正移交测试主管进行代码审查`,
      updatedAt,
      lastSyncedAt: syncedAtIso,
      prNumber: openPull.number,
      runId: typeof branchRun?.id === 'number' ? branchRun.id : null,
      ciStatus: branchRun?.conclusion === 'success' ? 'passing' : 'idle',
      source: 'live_github',
      recentCommit,
    };
  }

  const latestMainRun = runs.find(
    (run) => typeof run.id === 'number' && run.head_branch === 'main',
  );
  const latestMergedPr = pulls.find(
    (pr) => typeof pr.number === 'number' && Boolean(pr.merged_at),
  );

  if (latestMainRun && typeof latestMainRun.id === 'number') {
    const runName =
      typeof latestMainRun.name === 'string' ? latestMainRun.name : 'CI';
    const updatedAt =
      typeof latestMainRun.updated_at === 'string'
        ? latestMainRun.updated_at
        : syncedAtIso;
    const isRunning =
      latestMainRun.status === 'in_progress' || latestMainRun.status === 'queued';
    const isSuccess = latestMainRun.conclusion === 'success';

    if (isRunning || (isSuccess && (isDeployWorkflowName(runName) || isRecentIso(updatedAt, 72 * 60 * 60 * 1000)))) {
      const settledIntoIdle = !isRunning && !isRecentIso(updatedAt, 15 * 60 * 1000);
      const roles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      const prNum =
        typeof latestMergedPr?.number === 'number' ? latestMergedPr.number : null;
      return {
        requirementId: prNum ? `PR #${prNum}` : `RUN #${latestMainRun.id}`,
        requirementTitle:
          typeof latestMergedPr?.title === 'string'
            ? latestMergedPr.title
            : runName,
        stage: 'deploy_release',
        lifecyclePhase: settledIntoIdle ? 'idle' : 'release',
        stageLabel: STAGE_METADATA.deploy_release.label,
        activeDepartment: settledIntoIdle
          ? '全员茶歇待机'
          : '运维发布部 · 总控统筹',
        activeRoles: roles,
        activeOwners: resolveOwners(roles),
        activeTaskSummary: isRunning
          ? `${runName} 部署执行中`
          : recentCommit
            ? `${recentCommit.shortSha} · ${recentCommit.message}`
            : `${runName} 已绿灯上线`,
        broadcast: isRunning
          ? `Clara 已同步部署流水线 · 研发主管与运维工程师正在执行 ${runName}`
          : `Clara 核验 ${runName} 绿灯上线，全员收尾并逐步切入茶歇社交待机`,
        updatedAt,
        lastSyncedAt: syncedAtIso,
        prNumber: prNum,
        runId: latestMainRun.id,
        ciStatus: isRunning ? 'running' : 'passing',
        source: 'live_github',
        recentCommit,
      };
    }
  }

  return null;
}

function enrichFallbackSnapshot(
  raw: Record<string, unknown>,
  source: 'edge_asset' | 'default_fallback',
  syncedAtIso: string,
): EdgeWorkflowStatePayload {
  const candidateStage = raw.stage;
  const stage: EdgeWorkflowStageId =
    typeof candidateStage === 'string' && candidateStage in STAGE_METADATA
      ? (candidateStage as EdgeWorkflowStageId)
      : DEFAULT_EDGE_WORKFLOW_STATE.stage;
  const meta = STAGE_METADATA[stage];
  const activeRoles = Array.isArray(raw.activeRoles)
    ? raw.activeRoles.filter((item): item is string => typeof item === 'string')
    : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles;
  const requirementId =
    typeof raw.requirementId === 'string' && raw.requirementId.trim()
      ? raw.requirementId.trim()
      : DEFAULT_EDGE_WORKFLOW_STATE.requirementId;
  const requirementTitle =
    typeof raw.requirementTitle === 'string' && raw.requirementTitle.trim()
      ? raw.requirementTitle.trim()
      : DEFAULT_EDGE_WORKFLOW_STATE.requirementTitle;
  const prNumber = typeof raw.prNumber === 'number' ? raw.prNumber : null;

  return {
    requirementId,
    requirementTitle,
    stage,
    lifecyclePhase: meta.lifecyclePhase,
    stageLabel: meta.label,
    activeDepartment:
      typeof raw.activeDepartment === 'string' && raw.activeDepartment.trim()
        ? raw.activeDepartment.trim()
        : meta.defaultDepartment,
    activeRoles,
    activeOwners: resolveOwners(activeRoles),
    activeTaskSummary:
      typeof raw.activeTaskSummary === 'string' && raw.activeTaskSummary.trim()
        ? raw.activeTaskSummary.trim()
        : prNumber
          ? `PR #${prNumber} · ${requirementTitle}`
          : `${requirementId} · ${requirementTitle}`,
    broadcast:
      typeof raw.broadcast === 'string' && raw.broadcast.trim()
        ? raw.broadcast.trim()
        : DEFAULT_EDGE_WORKFLOW_STATE.broadcast,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim()
        : DEFAULT_EDGE_WORKFLOW_STATE.updatedAt,
    lastSyncedAt: syncedAtIso,
    prNumber,
    runId: typeof raw.runId === 'number' ? raw.runId : null,
    ciStatus:
      raw.ciStatus === 'passing' ||
      raw.ciStatus === 'running' ||
      raw.ciStatus === 'failing' ||
      raw.ciStatus === 'idle'
        ? raw.ciStatus
        : 'passing',
    source,
    recentCommit: null,
  };
}

export async function onRequestGet(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const cache = getDefaultEdgeCache();
  const cacheKey = buildCanonicalCacheKey(context.request.url);

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return cached;
      }
    } catch {
      // Ignore edge cache lookup errors
    }
  }

  const syncedAtIso = new Date().toISOString();
  const headers = buildGitHubHeaders(context.env?.GITHUB_TOKEN);

  // Attempt lightweight live GitHub sync first; falls back cleanly when offline or rate-limited
  const [rawPulls, rawActions, rawCommits] = await Promise.all([
    fetchJsonSafe<RawGitHubPull[]>(WORKFLOW_GITHUB_PULLS_URL, headers),
    fetchJsonSafe<{ workflow_runs?: RawGitHubRun[] }>(
      WORKFLOW_GITHUB_RUNS_URL,
      headers,
    ),
    fetchJsonSafe<RawGitHubCommit[]>(WORKFLOW_GITHUB_COMMITS_URL, headers),
  ]);

  const recentCommit = parseLatestCommit(rawCommits);
  if (Array.isArray(rawPulls) || Array.isArray(rawActions?.workflow_runs)) {
    const livePayload = deriveEdgeWorkflowFromGitHub(
      Array.isArray(rawPulls) ? rawPulls : [],
      Array.isArray(rawActions?.workflow_runs) ? rawActions.workflow_runs : [],
      recentCommit,
      syncedAtIso,
    );
    if (livePayload) {
      const response = new Response(JSON.stringify(livePayload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': LIVE_CACHE_CONTROL,
        },
      });
      if (cache) {
        try {
          context.waitUntil(cache.put(cacheKey, response.clone()));
        } catch {
          // Ignore edge cache storage errors
        }
      }
      return response;
    }
  }

  if (context.env?.ASSETS) {
    try {
      const assetUrl = new URL('/workflow-state.json', context.request.url);
      const assetResponse = await context.env.ASSETS.fetch(assetUrl.toString());
      if (assetResponse.ok) {
        const assetJson = (await assetResponse.json()) as Record<string, unknown>;
        const enriched = enrichFallbackSnapshot(
          assetJson,
          'edge_asset',
          syncedAtIso,
        );
        return new Response(JSON.stringify(enriched), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': FALLBACK_CACHE_CONTROL,
          },
        });
      }
    } catch {
      // Fall through to default edge workflow state
    }
  }

  const fallbackPayload: EdgeWorkflowStatePayload = {
    ...DEFAULT_EDGE_WORKFLOW_STATE,
    lastSyncedAt: syncedAtIso,
    recentCommit,
  };

  return new Response(JSON.stringify(fallbackPayload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': FALLBACK_CACHE_CONTROL,
    },
  });
}
