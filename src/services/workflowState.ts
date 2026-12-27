import {
  ROSTER_LOOP_ID_TO_ROLE_ID,
  ROSTER_OWNER_LOOKUP,
  ROSTER_ROLE_DISPLAY_NAMES,
  ROSTER_ROLE_ID_ALIASES,
  ROSTER_ROLE_TO_LOOP_ID,
  isForbiddenPrototypeKey,
} from '../../shared/loopRoster';
import { STAGE_METADATA } from '../../shared/workflowContracts';
import {
  deriveCoreWorkflowFromGitHub,
  normalizeQueuedTasks,
  type SharedPrePrStageId,
} from '../../shared/workflowEngine';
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
    label: STAGE_METADATA.intake_translate.label,
    department: STAGE_METADATA.intake_translate.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.intake_translate.lifecyclePhase,
  },
  pm_analysis: {
    label: STAGE_METADATA.pm_analysis.label,
    department: STAGE_METADATA.pm_analysis.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.pm_analysis.lifecyclePhase,
  },
  dev_dispatch: {
    label: STAGE_METADATA.dev_dispatch.label,
    department: STAGE_METADATA.dev_dispatch.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.dev_dispatch.lifecyclePhase,
  },
  pr_review: {
    label: STAGE_METADATA.pr_review.label,
    department: STAGE_METADATA.pr_review.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.pr_review.lifecyclePhase,
  },
  qa_ci: {
    label: STAGE_METADATA.qa_ci.label,
    department: STAGE_METADATA.qa_ci.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.qa_ci.lifecyclePhase,
  },
  gate_audit: {
    label: STAGE_METADATA.gate_audit.label,
    department: STAGE_METADATA.gate_audit.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.gate_audit.lifecyclePhase,
  },
  deploy_release: {
    label: STAGE_METADATA.deploy_release.label,
    department: STAGE_METADATA.deploy_release.defaultDepartment,
    lifecyclePhase: STAGE_METADATA.deploy_release.lifecyclePhase,
  },
};

const OWNER_LOOKUP: Record<string, WorkflowOwnerSummary> = {
  ...ROSTER_OWNER_LOOKUP,
};

export const LOOP_ID_TO_ROLE_ID: Record<string, CanonicalRoleId> = {
  ...ROSTER_LOOP_ID_TO_ROLE_ID,
};

export const ROLE_ID_TO_LOOP_ID: Partial<Record<CanonicalRoleId, string>> = {
  ...ROSTER_ROLE_TO_LOOP_ID,
};

export const ROLE_DISPLAY_NAMES: Record<CanonicalRoleId, string> = {
  ...ROSTER_ROLE_DISPLAY_NAMES,
};

const ROLE_KEY_ALIASES: Record<string, CanonicalRoleId> = {
  ...ROSTER_ROLE_ID_ALIASES,
};

const OWNER_LOOKUP_MAP = new Map<string, WorkflowOwnerSummary>(
  Object.entries(OWNER_LOOKUP),
);

const LOOP_ID_TO_ROLE_ID_MAP = new Map<string, CanonicalRoleId>(
  Object.entries(LOOP_ID_TO_ROLE_ID),
);

const ROLE_ID_TO_LOOP_ID_MAP = new Map<CanonicalRoleId, string>(
  Object.entries(ROLE_ID_TO_LOOP_ID) as Array<[CanonicalRoleId, string]>,
);

const ROLE_DISPLAY_NAMES_MAP = new Map<CanonicalRoleId, string>(
  Object.entries(ROLE_DISPLAY_NAMES) as Array<[CanonicalRoleId, string]>,
);

const ROLE_KEY_ALIASES_MAP = new Map<string, CanonicalRoleId>(
  Object.entries(ROLE_KEY_ALIASES),
);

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
  const byLoopId = LOOP_ID_TO_ROLE_ID_MAP.get(trimmed);
  if (byLoopId !== undefined) return byLoopId;
  return ROLE_KEY_ALIASES_MAP.get(trimmed.toLowerCase());
}

export function getRoleDisplayName(roleId: string): string {
  const canonical = normalizeFrontendRoleId(roleId);
  if (canonical) {
    return ROLE_DISPLAY_NAMES_MAP.get(canonical) ?? roleId;
  }
  return OWNER_LOOKUP_MAP.get(roleId)?.name ?? roleId;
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
    LOOP_ID_TO_ROLE_ID_MAP.get(characterId) ??
    (roleKey ? ROLE_KEY_ALIASES_MAP.get(roleKey.toLowerCase()) : undefined) ??
    normalizeFrontendRoleId(characterId);
  const candidate =
    (canonical && Object.hasOwn(roles, canonical) ? roles[canonical] : undefined) ??
    (Object.hasOwn(roles, characterId) ? roles[characterId] : undefined) ??
    null;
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
    const owner = OWNER_LOOKUP_MAP.get(id);
    if (owner) owners.push(owner);
  }
  return owners;
}

export function getStageMetadata(stage: WorkflowStageId) {
  return Object.hasOwn(STAGE_META_LOOKUP, stage)
    ? STAGE_META_LOOKUP[stage]
    : STAGE_META_LOOKUP.pr_review;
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
  queuedTasks: [],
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
    queuedTasks: normalizeQueuedTasks(obj.queuedTasks ?? obj.scheduledQueue),
  };
}

function parseRolesMap(raw: unknown): Record<string, RoleTaskState> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result = Object.create(null) as Record<string, RoleTaskState>;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (isForbiddenPrototypeKey(key)) continue;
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
    const rawUpdatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt.trim()
        ? item.updatedAt.trim()
        : '';
    const parsedUpdatedMs = rawUpdatedAt ? Date.parse(rawUpdatedAt) : Number.NaN;
    const effectiveUpdatedMs = Number.isFinite(parsedUpdatedMs)
      ? parsedUpdatedMs
      : Date.now();
    const updatedAt = Number.isFinite(parsedUpdatedMs)
      ? rawUpdatedAt
      : new Date(effectiveUpdatedMs).toISOString();
    const ttlMinutes =
      typeof item.ttlMinutes === 'number' && Number.isFinite(item.ttlMinutes)
        ? Math.max(1, Math.round(item.ttlMinutes))
        : 30;
    const expiresAt =
      typeof item.expiresAt === 'string' && item.expiresAt.trim()
        ? item.expiresAt.trim()
        : new Date(effectiveUpdatedMs + ttlMinutes * 60_000).toISOString();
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
        : ROLE_ID_TO_LOOP_ID_MAP.has(roleId)
          ? { loopId: ROLE_ID_TO_LOOP_ID_MAP.get(roleId) }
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
    const parsedLoops = Object.create(null) as Record<
      string,
      { status: GatewayCheckStatus; value: string; updatedAt?: string }
    >;
    for (const [k, v] of Object.entries(obj.loops as Record<string, unknown>)) {
      if (isForbiddenPrototypeKey(k)) continue;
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
  const roles = Object.create(null) as Record<string, RoleTaskState>;
  if (explicitRoles) {
    for (const [key, role] of Object.entries(explicitRoles)) {
      if (isForbiddenPrototypeKey(key)) continue;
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
      const mergedMs = Date.parse(pr.mergedAt ?? pr.updatedAt);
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

  const normalizedQueuedTasks = normalizeQueuedTasks(fallbackState.queuedTasks);
  const sharedSyncedFields = {
    ...(fallbackState.lastHandoff ? { lastHandoff: fallbackState.lastHandoff } : {}),
    ...(fallbackState.gateway ? { gateway: fallbackState.gateway } : {}),
    queuedTasks: normalizedQueuedTasks,
  };

  if (githubSource === 'live') {
    const nowMs = Date.now();
    const syncedAt = new Date(nowMs).toISOString();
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

    const hasFreshPrePr = isFreshLivePrePrSignal(fallbackState);
    const prePrSignal = hasFreshPrePr
      ? {
          stage: fallbackState.stage as SharedPrePrStageId,
          updatedAt: fallbackState.updatedAt,
          updatedAtMs: Date.parse(fallbackState.updatedAt),
          isFresh: true,
        }
      : null;

    const coreResult = deriveCoreWorkflowFromGitHub({
      pulls: pulls.map((pr) => ({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        isDraft: pr.isDraft,
        branch: pr.branch,
        updatedAt: pr.updatedAt,
        mergedAt: pr.mergedAt ?? null,
      })),
      runs: workflowRuns.map((run) => ({
        id: run.id,
        name: run.name,
        status: run.status,
        conclusion: run.conclusion,
        branch: run.branch,
        updatedAt: run.updatedAt,
      })),
      recentCommit,
      syncedAtIso: syncedAt,
      nowMs,
      prePrSignal,
    });

    if (coreResult.kind === 'use_pre_pr_signal') {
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

    if (coreResult.kind === 'derived') {
      const derived = coreResult.payload;
      return {
        ...derived,
        stageIndex: getStageIndex(derived.stage),
        prNumber:
          derived.stage === 'deploy_release'
            ? (derived.prNumber ?? fallbackState.prNumber)
            : derived.prNumber,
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
    queuedTasks: normalizedQueuedTasks,
    mode:
      fallbackState.source === 'live_github' ? 'live_github' : 'workflow_state',
  };
}
