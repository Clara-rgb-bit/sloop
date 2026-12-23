import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type {
  CanonicalRoleId,
  GatewayCheckStatus,
  ResolvedWorkflowState,
  RoleTaskStage,
  RoleTaskState,
  WorkflowCiStatus,
  WorkflowGatewayTelemetry,
  WorkflowHandoffEvent,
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
    name: '前台 · 安全门禁',
    department: '安全专项门禁',
    roleTitle: '前台接待 · 安全门禁',
  },
};

export const LOOP_ID_TO_ROLE_ID: Record<string, CanonicalRoleId> = {
  nOMWV1Hacco: 'clara',
  yEfP99g5IZw: 'pm',
  bJ12_be9kYk: 'dev-lead',
  KLtMgzvhtP8: 'qa-lead',
  Up1trh_F8Hw: 'a11y',
  '6q03Q_Kh-H4': 'perf',
  Z5RnqIOqgY4: 'security',
  'temp-dev-engineer': 'dev-eng',
  'temp-test-engineer': 'qa-eng',
  'temp-ops-engineer': 'ops',
};

export const ROLE_ID_TO_LOOP_ID: Partial<Record<CanonicalRoleId, string>> = {
  clara: 'nOMWV1Hacco',
  pm: 'yEfP99g5IZw',
  'dev-lead': 'bJ12_be9kYk',
  'qa-lead': 'KLtMgzvhtP8',
  a11y: 'Up1trh_F8Hw',
  perf: '6q03Q_Kh-H4',
  security: 'Z5RnqIOqgY4',
};

export const ROLE_DISPLAY_NAMES: Record<CanonicalRoleId, string> = {
  clara: 'Clara',
  pm: '产品经理',
  'dev-lead': '研发主管',
  'qa-lead': '测试主管',
  artist: '美术设计',
  a11y: '无障碍体验官',
  perf: '性能专项',
  security: '前台 · 安全门禁',
  'dev-eng': '研发工程师',
  'qa-eng': '测试工程师',
  ops: '运维工程师',
};

const ROLE_KEY_ALIASES: Record<string, CanonicalRoleId> = {
  clara: 'clara',
  pm: 'pm',
  'dev-lead': 'dev-lead',
  'qa-lead': 'qa-lead',
  artist: 'artist',
  a11y: 'a11y',
  perf: 'perf',
  sec: 'security',
  security: 'security',
  'dev-eng': 'dev-eng',
  'qa-eng': 'qa-eng',
  ops: 'ops',
};

const VALID_ROLE_TASK_STAGES: ReadonlySet<string> = new Set<RoleTaskStage>([
  'idle',
  'accepted',
  'received',
  'working',
  'developing',
  'designing',
  'testing',
  'analyzing',
  'review',
  'ci',
  'handed_off',
  'done',
]);

const VALID_GATEWAY_STATUSES: ReadonlySet<string> = new Set<GatewayCheckStatus>([
  'pass',
  'warn',
  'fail',
  'pending',
]);

export function normalizeFrontendRoleId(value: unknown): CanonicalRoleId | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (LOOP_ID_TO_ROLE_ID[trimmed]) return LOOP_ID_TO_ROLE_ID[trimmed];
  return ROLE_KEY_ALIASES[trimmed.toLowerCase()];
}

export function getRoleDisplayName(roleId: string): string {
  const canonical = normalizeFrontendRoleId(roleId);
  if (canonical) return ROLE_DISPLAY_NAMES[canonical];
  return OWNER_LOOKUP[roleId]?.name ?? roleId;
}

export function isRoleStateFresh(
  role: RoleTaskState | null | undefined,
  nowMs: number = Date.now(),
): role is RoleTaskState {
  if (!role) return false;
  if (!role.expiresAt) return true;
  const expiresMs = Date.parse(role.expiresAt);
  if (Number.isNaN(expiresMs)) return true;
  return nowMs <= expiresMs;
}

export function resolveRoleStateForCharacter(
  roles: Record<string, RoleTaskState> | undefined,
  characterId: string,
  roleKey?: string,
  nowMs: number = Date.now(),
): RoleTaskState | null {
  if (!roles) return null;
  const canonical =
    LOOP_ID_TO_ROLE_ID[characterId] ??
    (roleKey ? ROLE_KEY_ALIASES[roleKey.toLowerCase()] : undefined) ??
    normalizeFrontendRoleId(characterId);
  const candidate =
    (canonical ? roles[canonical] : undefined) ?? roles[characterId] ?? null;
  return isRoleStateFresh(candidate, nowMs) ? candidate : null;
}

/**
 * Formats a concise overhead bubble for 3D/2D office characters:
 * - Working roles with synced progress show `${stageLabel} · ${progress}%` (e.g. `开发中 · 50%`).
 * - Idle roles (or break mode) stay clean without noisy `0%` percentages.
 */
export function formatRoleOverheadBubble(
  roleState: RoleTaskState | null | undefined,
  fallbackBubble: string,
  isBreakMode = false,
): { text: string; isWorking: boolean } {
  if (
    !isBreakMode &&
    roleState &&
    roleState.stage !== 'idle' &&
    roleState.progress > 0
  ) {
    return {
      text: `${roleState.stageLabel} · ${roleState.progress}%`,
      isWorking: true,
    };
  }
  return {
    text: fallbackBubble,
    isWorking: false,
  };
}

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
    roles: parseRolesMap(obj.roles),
    lastHandoff: parseLastHandoff(obj.lastHandoff),
    gateway: parseGatewayTelemetry(obj.gateway),
  };
}

function parseRolesMap(raw: unknown): Record<string, RoleTaskState> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: Record<string, RoleTaskState> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const roleId = normalizeFrontendRoleId(item.roleId ?? key);
    if (!roleId) continue;
    const stage =
      typeof item.stage === 'string' && VALID_ROLE_TASK_STAGES.has(item.stage)
        ? (item.stage as RoleTaskStage)
        : undefined;
    if (!stage) continue;
    const progress =
      typeof item.progress === 'number' && Number.isFinite(item.progress)
        ? Math.min(100, Math.max(0, Math.round(item.progress)))
        : 0;
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt.trim()
        ? item.updatedAt.trim()
        : new Date().toISOString();
    const ttlMinutes =
      typeof item.ttlMinutes === 'number' && Number.isFinite(item.ttlMinutes)
        ? Math.max(1, Math.round(item.ttlMinutes))
        : 30;
    const expiresAt =
      typeof item.expiresAt === 'string' && item.expiresAt.trim()
        ? item.expiresAt.trim()
        : new Date(Date.parse(updatedAt) + ttlMinutes * 60_000).toISOString();
    const fromRole =
      item.from === null
        ? null
        : item.from !== undefined
          ? (normalizeFrontendRoleId(item.from) ?? null)
          : undefined;

    result[roleId] = {
      roleId,
      ...(typeof item.loopId === 'string'
        ? { loopId: item.loopId }
        : ROLE_ID_TO_LOOP_ID[roleId]
          ? { loopId: ROLE_ID_TO_LOOP_ID[roleId] }
          : {}),
      ...(typeof item.taskId === 'string' && item.taskId.trim()
        ? { taskId: item.taskId.trim() }
        : {}),
      ...(typeof item.taskTitle === 'string' && item.taskTitle.trim()
        ? { taskTitle: item.taskTitle.trim() }
        : {}),
      stage,
      stageLabel:
        typeof item.stageLabel === 'string' && item.stageLabel.trim()
          ? item.stageLabel.trim()
          : stage === 'idle'
            ? '待命'
            : '执行中',
      progress,
      statusText:
        typeof item.statusText === 'string' && item.statusText.trim()
          ? item.statusText.trim()
          : typeof item.stageLabel === 'string'
            ? item.stageLabel
            : '',
      ...(fromRole !== undefined ? { from: fromRole } : {}),
      ...(typeof item.prNumber === 'number' && Number.isFinite(item.prNumber)
        ? { prNumber: Math.round(item.prNumber) }
        : item.prNumber === null
          ? { prNumber: null }
          : {}),
      updatedAt,
      ttlMinutes,
      expiresAt,
    };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function parseLastHandoff(raw: unknown): WorkflowHandoffEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const from = normalizeFrontendRoleId(obj.from);
  const to = normalizeFrontendRoleId(obj.to);
  if (!from || !to || from === to) return null;
  return {
    from,
    to,
    ...(typeof obj.taskId === 'string' && obj.taskId.trim()
      ? { taskId: obj.taskId.trim() }
      : {}),
    ...(typeof obj.taskTitle === 'string' && obj.taskTitle.trim()
      ? { taskTitle: obj.taskTitle.trim() }
      : {}),
    ...(typeof obj.prNumber === 'number' && Number.isFinite(obj.prNumber)
      ? { prNumber: Math.round(obj.prNumber) }
      : obj.prNumber === null
        ? { prNumber: null }
        : {}),
    ...(typeof obj.statusText === 'string' && obj.statusText.trim()
      ? { statusText: obj.statusText.trim() }
      : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

function parseGatewayTelemetry(raw: unknown): WorkflowGatewayTelemetry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const parseStatus = (v: unknown): GatewayCheckStatus | undefined =>
    typeof v === 'string' && VALID_GATEWAY_STATUSES.has(v)
      ? (v as GatewayCheckStatus)
      : undefined;

  let wcag: WorkflowGatewayTelemetry['wcag'];
  if (obj.wcag && typeof obj.wcag === 'object' && !Array.isArray(obj.wcag)) {
    const w = obj.wcag as Record<string, unknown>;
    const status = parseStatus(w.status);
    if (status) {
      wcag = {
        status,
        ...(typeof w.complianceRate === 'number' && Number.isFinite(w.complianceRate)
          ? { complianceRate: w.complianceRate }
          : {}),
        ...(typeof w.summary === 'string' && w.summary.trim()
          ? { summary: w.summary.trim() }
          : {}),
        ...(typeof w.updatedAt === 'string' && w.updatedAt.trim()
          ? { updatedAt: w.updatedAt.trim() }
          : {}),
      };
    }
  }

  let security: WorkflowGatewayTelemetry['security'];
  if (
    obj.security &&
    typeof obj.security === 'object' &&
    !Array.isArray(obj.security)
  ) {
    const s = obj.security as Record<string, unknown>;
    const status = parseStatus(s.status);
    if (status) {
      security = {
        status,
        ...(typeof s.highVulnCount === 'number' && Number.isFinite(s.highVulnCount)
          ? { highVulnCount: s.highVulnCount }
          : {}),
        ...(typeof s.criticalVulnCount === 'number' && Number.isFinite(s.criticalVulnCount)
          ? { criticalVulnCount: s.criticalVulnCount }
          : {}),
        ...(typeof s.blockingAlerts === 'number' && Number.isFinite(s.blockingAlerts)
          ? { blockingAlerts: s.blockingAlerts }
          : {}),
        ...(typeof s.summary === 'string' && s.summary.trim()
          ? { summary: s.summary.trim() }
          : {}),
        ...(typeof s.updatedAt === 'string' && s.updatedAt.trim()
          ? { updatedAt: s.updatedAt.trim() }
          : {}),
      };
    }
  }

  let loops: WorkflowGatewayTelemetry['loops'];
  if (obj.loops && typeof obj.loops === 'object' && !Array.isArray(obj.loops)) {
    const parsedLoops: Record<string, { status: GatewayCheckStatus; value: string; updatedAt?: string }> = {};
    for (const [k, v] of Object.entries(obj.loops as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const item = v as Record<string, unknown>;
      if (typeof item.value !== 'string' || !item.value.trim()) continue;
      parsedLoops[k] = {
        status: parseStatus(item.status) ?? 'pending',
        value: item.value.trim(),
        ...(typeof item.updatedAt === 'string' && item.updatedAt.trim()
          ? { updatedAt: item.updatedAt.trim() }
          : {}),
      };
    }
    if (Object.keys(parsedLoops).length > 0) {
      loops = parsedLoops;
    }
  }

  if (!wcag && !security && !loops) return null;

  return {
    ...(wcag ? { wcag } : {}),
    ...(security ? { security } : {}),
    ...(loops ? { loops } : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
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

function deriveRolesWithGitHubFallback(
  explicitRoles: Record<string, RoleTaskState> | undefined,
  pulls: GitHubPullRequest[],
  workflowRuns: GitHubWorkflowRun[],
  syncedAtIso: string,
): Record<string, RoleTaskState> | undefined {
  const nowMs = Date.now();
  const roles: Record<string, RoleTaskState> = {};
  if (explicitRoles) {
    for (const [key, role] of Object.entries(explicitRoles)) {
      if (isRoleStateFresh(role, nowMs)) {
        roles[key] = role;
      }
    }
  }

  const pullByNum = new Map(pulls.map((p) => [p.number, p]));
  for (const [key, role] of Object.entries(roles)) {
    if (typeof role.prNumber !== 'number') continue;
    const pr = pullByNum.get(role.prNumber);
    if (!pr) continue;
    if (pr.state === 'MERGED') {
      const mergedMs = Date.parse(pr.updatedAt);
      const recent = !Number.isNaN(mergedMs) && nowMs - mergedMs <= 15 * 60_000;
      roles[key] = recent
        ? {
            ...role,
            stage: 'done',
            stageLabel: '已交付',
            progress: 100,
            statusText: `PR #${pr.number} 已合入主分支`,
          }
        : {
            ...role,
            stage: 'idle',
            stageLabel: '待命',
            progress: 0,
            statusText: `PR #${pr.number} 已完成交付`,
          };
      continue;
    }
    if (pr.state === 'OPEN' && !pr.isDraft) {
      const branchRun = workflowRuns.find((r) => r.branch === pr.branch);
      const ciPassing = branchRun?.conclusion === 'success';
      const ciRunning =
        branchRun?.conclusion === 'in_progress' || branchRun?.conclusion === 'queued';
      roles[key] = {
        ...role,
        stage: ciRunning ? 'ci' : 'review',
        stageLabel: ciRunning ? 'CI 验证' : 'PR 审查',
        progress: Math.max(role.progress, ciPassing ? 95 : 75),
      };
    }
  }

  const openPr = pulls.find((pr) => pr.state === 'OPEN');
  if (openPr) {
    const branchRun = workflowRuns.find((r) => r.branch === openPr.branch);
    const ciPassing = branchRun?.conclusion === 'success';
    const ciRunning =
      branchRun?.conclusion === 'in_progress' || branchRun?.conclusion === 'queued';
    const expiresAt = new Date(nowMs + 30 * 60_000).toISOString();

    if (!roles['dev-lead'] || roles['dev-lead'].stage === 'idle') {
      roles['dev-lead'] = {
        roleId: 'dev-lead',
        loopId: 'bJ12_be9kYk',
        taskId: `PR-${openPr.number}`,
        taskTitle: openPr.title,
        stage: openPr.isDraft ? 'developing' : ciRunning ? 'ci' : 'review',
        stageLabel: openPr.isDraft ? '开发中' : ciRunning ? 'CI 验证' : 'PR 审查',
        progress: openPr.isDraft ? 50 : ciPassing ? 95 : 75,
        statusText: openPr.isDraft
          ? `Draft PR #${openPr.number} 开发中`
          : ciPassing
            ? `PR #${openPr.number} CI 已通过 · 待合入`
            : `PR #${openPr.number} 审查中`,
        prNumber: openPr.number,
        updatedAt: openPr.updatedAt || syncedAtIso,
        ttlMinutes: 30,
        expiresAt,
      };
    }

    if (!openPr.isDraft && (!roles['qa-lead'] || roles['qa-lead'].stage === 'idle')) {
      roles['qa-lead'] = {
        roleId: 'qa-lead',
        loopId: 'KLtMgzvhtP8',
        taskId: `PR-${openPr.number}`,
        taskTitle: openPr.title,
        stage: ciRunning ? 'ci' : 'review',
        stageLabel: '回归验证',
        progress: ciPassing ? 95 : 75,
        statusText: ciRunning
          ? `PR #${openPr.number} CI 回归验证中`
          : ciPassing
            ? `PR #${openPr.number} 回归检查已通过`
            : `PR #${openPr.number} 代码审查中`,
        prNumber: openPr.number,
        updatedAt: openPr.updatedAt || syncedAtIso,
        ttlMinutes: 30,
        expiresAt,
      };
    }
  }

  return Object.keys(roles).length > 0 ? roles : undefined;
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

  const sharedSyncedFields = {
    ...(fallbackState.lastHandoff ? { lastHandoff: fallbackState.lastHandoff } : {}),
    ...(fallbackState.gateway ? { gateway: fallbackState.gateway } : {}),
  };

  if (githubSource === 'live') {
    const syncedAt = new Date().toISOString();
    const resolvedRoles = deriveRolesWithGitHubFallback(
      fallbackState.roles,
      pulls,
      workflowRuns,
      syncedAt,
    );
    const extendedLive = {
      ...sharedSyncedFields,
      ...(resolvedRoles ? { roles: resolvedRoles } : {}),
    };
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
        ...extendedLive,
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
        ...extendedLive,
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
        ...extendedLive,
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
        ...extendedLive,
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
          ...extendedLive,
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
        ...extendedLive,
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
