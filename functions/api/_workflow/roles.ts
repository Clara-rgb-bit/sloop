import {
  ROSTER_OWNER_LOOKUP,
  ROSTER_ROLE_DISPLAY_NAMES,
  ROSTER_ROLE_ID_ALIASES,
  ROSTER_ROLE_TO_LOOP_ID,
  isForbiddenPrototypeKey,
} from '../../../shared/loopRoster';
import { STAGE_METADATA } from '../../../shared/workflowContracts';
import {
  normalizeWorkflowRunConclusion,
  normalizeWorkflowRunStatus,
} from '../../../shared/workflowEngine';
import {
  DEFAULT_SIGNAL_TTL_MINUTES,
  MAX_CLOCK_SKEW_MS,
  MAX_SIGNAL_TTL_MINUTES,
  MAX_TASK_LENGTH,
  MERGED_PR_COMPLETION_WINDOW_MS,
  type EdgeCanonicalRoleId,
  type EdgeGatewayCheckStatus,
  type EdgeGatewayTelemetry,
  type EdgeRoleTaskStage,
  type EdgeRoleTaskState,
  type EdgeWorkflowHandoffEvent,
  type EdgeWorkflowOwner,
  type EdgeWorkflowStatePayload,
  type ExtractedRawRoleInput,
  type RawGitHubPull,
  type RawGitHubRun,
} from './types';
import { sanitizeShortText } from './signalParser';

export const ROLE_ID_ALIASES: Record<string, EdgeCanonicalRoleId> = {
  ...ROSTER_ROLE_ID_ALIASES,
};

export const ROLE_TO_LOOP_ID: Partial<Record<EdgeCanonicalRoleId, string>> = {
  ...ROSTER_ROLE_TO_LOOP_ID,
};

export const ROLE_DISPLAY_NAMES: Record<EdgeCanonicalRoleId, string> = {
  ...ROSTER_ROLE_DISPLAY_NAMES,
};

export const VALID_ROLE_STAGES: ReadonlySet<string> = new Set<EdgeRoleTaskStage>([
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

export const VALID_GATEWAY_STATUSES: ReadonlySet<string> = new Set<EdgeGatewayCheckStatus>([
  'pass',
  'warn',
  'fail',
  'pending',
]);

export const OWNER_DIRECTORY: Record<string, EdgeWorkflowOwner> = {
  ...ROSTER_OWNER_LOOKUP,
};

const ROLE_ID_ALIASES_MAP = new Map<string, EdgeCanonicalRoleId>(
  Object.entries(ROLE_ID_ALIASES),
);

const ROLE_TO_LOOP_ID_MAP = new Map<EdgeCanonicalRoleId, string>(
  Object.entries(ROLE_TO_LOOP_ID) as Array<[EdgeCanonicalRoleId, string]>,
);

const ROLE_DISPLAY_NAMES_MAP = new Map<EdgeCanonicalRoleId, string>(
  Object.entries(ROLE_DISPLAY_NAMES) as Array<[EdgeCanonicalRoleId, string]>,
);

const OWNER_DIRECTORY_MAP = new Map<string, EdgeWorkflowOwner>(
  Object.entries(OWNER_DIRECTORY),
);

export { STAGE_METADATA };

export function resolveOwners(roleIds: readonly string[]): EdgeWorkflowOwner[] {
  const owners: EdgeWorkflowOwner[] = [];
  for (const id of roleIds) {
    const found = OWNER_DIRECTORY_MAP.get(id);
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
  queuedTasks: [],
};

function clampTtlMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_SIGNAL_TTL_MINUTES;
  }
  return Math.min(MAX_SIGNAL_TTL_MINUTES, Math.max(1, Math.round(value)));
}

export function normalizeRoleId(value: unknown): EdgeCanonicalRoleId | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  return ROLE_ID_ALIASES_MAP.get(key);
}

export function normalizeRoleTaskStage(value: unknown): EdgeRoleTaskStage | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  return VALID_ROLE_STAGES.has(key) ? (key as EdgeRoleTaskStage) : undefined;
}

export function getDefaultRoleStageProgress(stage: EdgeRoleTaskStage): number {
  switch (stage) {
    case 'idle':
      return 0;
    case 'accepted':
    case 'received':
      return 15;
    case 'working':
    case 'developing':
    case 'designing':
    case 'testing':
    case 'analyzing':
      return 50;
    case 'review':
    case 'ci':
      return 75;
    case 'handed_off':
    case 'done':
      return 100;
  }
}

export function normalizeRoleProgress(
  progress: unknown,
  stage: EdgeRoleTaskStage,
): number {
  if (typeof progress === 'number' && Number.isFinite(progress)) {
    return Math.min(100, Math.max(0, Math.round(progress)));
  }
  return getDefaultRoleStageProgress(stage);
}

export function getRoleStageLabel(
  roleId: EdgeCanonicalRoleId,
  stage: EdgeRoleTaskStage,
): string {
  if (stage === 'idle') return '待命';
  if (stage === 'accepted' || stage === 'received') return '已接单';
  if (stage === 'handed_off') return '已交接';

  switch (roleId) {
    case 'clara':
      if (stage === 'review' || stage === 'ci') return '进度巡检';
      if (stage === 'done') return '已同步完成';
      return '派活调度';
    case 'pm':
      if (stage === 'review' || stage === 'ci') return '规格评审';
      if (stage === 'done') return '拆解完成';
      return '需求分析';
    case 'dev-lead':
    case 'dev-eng':
      if (stage === 'review') return 'PR 审查';
      if (stage === 'ci') return 'CI 验证';
      if (stage === 'done') return '已交付';
      return '开发中';
    case 'qa-lead':
    case 'qa-eng':
      if (stage === 'review' || stage === 'ci') return '回归验证';
      if (stage === 'done') return '验收通过';
      return '测试中';
    case 'artist':
      if (stage === 'review' || stage === 'ci') return '视觉评审';
      if (stage === 'done') return '打磨完成';
      return '美术打磨';
    case 'security':
      if (stage === 'review' || stage === 'ci') return '漏洞复核';
      if (stage === 'done') return '安全放行';
      return '安全巡检';
    case 'a11y':
      if (stage === 'review' || stage === 'ci') return 'WCAG 复核';
      if (stage === 'done') return '合规放行';
      return '无障碍审计';
    case 'perf':
      if (stage === 'review' || stage === 'ci') return '性能压测';
      if (stage === 'done') return '指标达标';
      return '性能优化';
    case 'ops':
      if (stage === 'review' || stage === 'ci') return '发布验证';
      if (stage === 'done') return '发布完成';
      return '部署运维';
  }
}

export function buildRoleTaskState(
  input: ExtractedRawRoleInput,
  effectiveIso: string,
  effectiveMs: number,
  defaultTtlMinutes: number,
): EdgeRoleTaskState {
  const ttlMinutes = clampTtlMinutes(input.ttlMinutes ?? defaultTtlMinutes);
  const progress = normalizeRoleProgress(input.progress, input.stage);
  const stageLabel = getRoleStageLabel(input.roleId, input.stage);
  const loopId = ROLE_TO_LOOP_ID_MAP.get(input.roleId);
  const statusText =
    input.statusText ||
    (input.taskTitle
      ? `${stageLabel} · ${input.taskTitle}`
      : stageLabel);

  return {
    roleId: input.roleId,
    ...(loopId ? { loopId } : {}),
    ...(input.taskId ? { taskId: input.taskId } : {}),
    ...(input.taskTitle ? { taskTitle: input.taskTitle } : {}),
    stage: input.stage,
    stageLabel,
    progress,
    statusText,
    ...(input.from !== undefined ? { from: input.from } : {}),
    ...(input.prNumber !== undefined ? { prNumber: input.prNumber } : {}),
    updatedAt: effectiveIso,
    ttlMinutes,
    expiresAt: new Date(effectiveMs + ttlMinutes * 60_000).toISOString(),
  };
}

export function applyHandoffTransition(
  roles: Record<string, EdgeRoleTaskState>,
  handoff: {
    from: EdgeCanonicalRoleId;
    to: EdgeCanonicalRoleId;
    taskId?: string;
    taskTitle?: string;
    statusText?: string;
    prNumber?: number | null;
  },
  effectiveIso: string,
  ttlMinutes: number = DEFAULT_SIGNAL_TTL_MINUTES,
): {
  roles: Record<string, EdgeRoleTaskState>;
  handoffEvent: EdgeWorkflowHandoffEvent;
} {
  const next: Record<string, EdgeRoleTaskState> = Object.create(null) as Record<
    string,
    EdgeRoleTaskState
  >;
  for (const [k, v] of Object.entries(roles)) {
    if (!isForbiddenPrototypeKey(k)) {
      next[k] = v;
    }
  }
  const effectiveMs = Date.parse(effectiveIso) || Date.now();
  const normalizedTtl = clampTtlMinutes(ttlMinutes);
  const expiresAt = new Date(effectiveMs + normalizedTtl * 60_000).toISOString();

  const prevSender = Object.hasOwn(next, handoff.from)
    ? next[handoff.from]
    : undefined;
  const carriedTaskId = handoff.taskId ?? prevSender?.taskId;
  const carriedTaskTitle = handoff.taskTitle ?? prevSender?.taskTitle;
  const carriedPrNumber =
    handoff.prNumber !== undefined ? handoff.prNumber : (prevSender?.prNumber ?? null);

  const senderLoopId = ROLE_TO_LOOP_ID_MAP.get(handoff.from);
  const receiverLoopId = ROLE_TO_LOOP_ID_MAP.get(handoff.to);
  const senderDisplay = ROLE_DISPLAY_NAMES_MAP.get(handoff.from) ?? handoff.from;
  const receiverDisplay = ROLE_DISPLAY_NAMES_MAP.get(handoff.to) ?? handoff.to;

  next[handoff.from] = {
    roleId: handoff.from,
    ...(senderLoopId ? { loopId: senderLoopId } : {}),
    stage: 'idle',
    stageLabel: getRoleStageLabel(handoff.from, 'idle'),
    progress: 0,
    statusText: `已交接给 ${receiverDisplay}`,
    from: null,
    prNumber: null,
    updatedAt: effectiveIso,
    ttlMinutes: normalizedTtl,
    expiresAt,
  };

  const receiverStageLabel = getRoleStageLabel(handoff.to, 'accepted');
  next[handoff.to] = {
    roleId: handoff.to,
    ...(receiverLoopId ? { loopId: receiverLoopId } : {}),
    ...(carriedTaskId ? { taskId: carriedTaskId } : {}),
    ...(carriedTaskTitle ? { taskTitle: carriedTaskTitle } : {}),
    stage: 'accepted',
    stageLabel: receiverStageLabel,
    progress: getDefaultRoleStageProgress('accepted'),
    statusText:
      handoff.statusText ??
      (carriedTaskTitle
        ? `已接单 · ${carriedTaskTitle}`
        : `已接单 · 来自 ${senderDisplay}`),
    from: handoff.from,
    ...(carriedPrNumber !== null ? { prNumber: carriedPrNumber } : {}),
    updatedAt: effectiveIso,
    ttlMinutes: normalizedTtl,
    expiresAt,
  };

  return {
    roles: next,
    handoffEvent: {
      from: handoff.from,
      to: handoff.to,
      ...(carriedTaskId ? { taskId: carriedTaskId } : {}),
      ...(carriedTaskTitle ? { taskTitle: carriedTaskTitle } : {}),
      ...(carriedPrNumber !== null ? { prNumber: carriedPrNumber } : {}),
      ...(handoff.statusText ? { statusText: handoff.statusText } : {}),
      updatedAt: effectiveIso,
    },
  };
}

export function getEdgeGatewayStatusLabel(
  status: EdgeGatewayCheckStatus,
): string {
  switch (status) {
    case 'pass':
      return '通过';
    case 'warn':
      return '告警';
    case 'fail':
      return '阻断';
    default:
      return '待同步';
  }
}

export const MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS = 7 * 24 * 60 * 60_000;

function isTimestampWithinAge(
  iso: string | undefined,
  nowMs: number,
  maxAgeMs: number,
): boolean {
  if (!iso) return false;
  const parsedMs = Date.parse(iso);
  if (Number.isNaN(parsedMs)) return false;
  return nowMs - parsedMs <= maxAgeMs;
}

export function pruneStaleGatewayTelemetry(
  gateway: EdgeGatewayTelemetry | null | undefined,
  nowMs: number,
  maxAgeMs: number = MAX_CLOSED_GATEWAY_FALLBACK_AGE_MS,
): EdgeGatewayTelemetry | null {
  if (!gateway) return null;
  const fallbackIso = gateway.updatedAt;

  const wcag =
    gateway.wcag &&
    isTimestampWithinAge(gateway.wcag.updatedAt ?? fallbackIso, nowMs, maxAgeMs)
      ? gateway.wcag
      : undefined;

  const security =
    gateway.security &&
    isTimestampWithinAge(
      gateway.security.updatedAt ?? fallbackIso,
      nowMs,
      maxAgeMs,
    )
      ? gateway.security
      : undefined;

  let loops: EdgeGatewayTelemetry['loops'];
  if (gateway.loops) {
    const freshLoops: NonNullable<EdgeGatewayTelemetry['loops']> = Object.create(
      null,
    ) as NonNullable<EdgeGatewayTelemetry['loops']>;
    for (const [k, v] of Object.entries(gateway.loops)) {
      if (isForbiddenPrototypeKey(k)) continue;
      if (isTimestampWithinAge(v.updatedAt ?? fallbackIso, nowMs, maxAgeMs)) {
        freshLoops[k] = v;
      }
    }
    if (Object.keys(freshLoops).length > 0) {
      loops = freshLoops;
    }
  }

  if (!wcag && !security && !loops) {
    return null;
  }

  return {
    ...(wcag ? { wcag } : {}),
    ...(security ? { security } : {}),
    ...(loops ? { loops } : {}),
    updatedAt: fallbackIso,
  };
}

export function mergeGatewayTelemetry(
  base: EdgeGatewayTelemetry | null,
  incoming: EdgeGatewayTelemetry,
  effectiveIso: string,
  options?: { maxAgeMs?: number; nowMs?: number },
): EdgeGatewayTelemetry {
  const effectiveBase =
    base && typeof options?.maxAgeMs === 'number'
      ? pruneStaleGatewayTelemetry(
          base,
          options.nowMs ?? Date.now(),
          options.maxAgeMs,
        )
      : base;

  const incomingFallbackIso = incoming.updatedAt || effectiveIso;

  const mergedWcag = incoming.wcag
    ? {
        ...(effectiveBase?.wcag ?? {}),
        ...incoming.wcag,
        ...(incoming.wcag.complianceRate === undefined &&
        effectiveBase?.wcag?.complianceRate !== undefined
          ? { complianceRate: effectiveBase.wcag.complianceRate }
          : {}),
        ...(incoming.wcag.summary === undefined &&
        effectiveBase?.wcag?.summary !== undefined
          ? { summary: effectiveBase.wcag.summary }
          : {}),
        updatedAt: incoming.wcag.updatedAt ?? incomingFallbackIso,
      }
    : effectiveBase?.wcag;

  const mergedSecurity = incoming.security
    ? {
        ...(effectiveBase?.security ?? {}),
        ...incoming.security,
        ...(incoming.security.blockingAlerts === undefined &&
        effectiveBase?.security?.blockingAlerts !== undefined
          ? { blockingAlerts: effectiveBase.security.blockingAlerts }
          : {}),
        ...(incoming.security.highVulnCount === undefined &&
        effectiveBase?.security?.highVulnCount !== undefined
          ? { highVulnCount: effectiveBase.security.highVulnCount }
          : {}),
        ...(incoming.security.criticalVulnCount === undefined &&
        effectiveBase?.security?.criticalVulnCount !== undefined
          ? { criticalVulnCount: effectiveBase.security.criticalVulnCount }
          : {}),
        ...(incoming.security.summary === undefined &&
        effectiveBase?.security?.summary !== undefined
          ? { summary: effectiveBase.security.summary }
          : {}),
        updatedAt: incoming.security.updatedAt ?? incomingFallbackIso,
      }
    : effectiveBase?.security;

  const shouldRederiveA11yLoop = Boolean(incoming.wcag && !incoming.loops?.a11y);
  const shouldRederiveSecurityLoop = Boolean(
    incoming.security && !incoming.loops?.security,
  );

  let mergedLoops: EdgeGatewayTelemetry['loops'];
  if (effectiveBase?.loops || incoming.loops) {
    const safeLoops: NonNullable<EdgeGatewayTelemetry['loops']> = Object.create(
      null,
    ) as NonNullable<EdgeGatewayTelemetry['loops']>;
    if (effectiveBase?.loops) {
      for (const [k, v] of Object.entries(effectiveBase.loops)) {
        if (isForbiddenPrototypeKey(k)) continue;
        if (k === 'a11y' && shouldRederiveA11yLoop) continue;
        if (k === 'security' && shouldRederiveSecurityLoop) continue;
        safeLoops[k] = v;
      }
    }
    if (incoming.loops) {
      for (const [k, v] of Object.entries(incoming.loops)) {
        if (!isForbiddenPrototypeKey(k)) {
          safeLoops[k] = v;
        }
      }
    }
    if (Object.keys(safeLoops).length > 0) {
      mergedLoops = safeLoops;
    }
  }

  return {
    ...(mergedWcag ? { wcag: mergedWcag } : {}),
    ...(mergedSecurity ? { security: mergedSecurity } : {}),
    ...(mergedLoops ? { loops: mergedLoops } : {}),
    updatedAt: incoming.updatedAt || effectiveBase?.updatedAt || effectiveIso,
  };
}

export function normalizeAndSynthesizeGatewayTelemetry(
  gateway: EdgeGatewayTelemetry,
  effectiveIso: string,
): EdgeGatewayTelemetry {
  const safeLoops: NonNullable<EdgeGatewayTelemetry['loops']> = Object.create(
    null,
  ) as NonNullable<EdgeGatewayTelemetry['loops']>;
  if (gateway.loops) {
    for (const [k, v] of Object.entries(gateway.loops)) {
      if (!isForbiddenPrototypeKey(k)) {
        safeLoops[k] = v;
      }
    }
  }

  if (gateway.wcag && gateway.wcag.status !== 'pending' && !safeLoops.a11y) {
    safeLoops.a11y = {
      status: gateway.wcag.status,
      value:
        typeof gateway.wcag.complianceRate === 'number'
          ? `${gateway.wcag.complianceRate}%`
          : getEdgeGatewayStatusLabel(gateway.wcag.status),
      updatedAt: gateway.wcag.updatedAt ?? effectiveIso,
    };
  }

  if (
    gateway.security &&
    gateway.security.status !== 'pending' &&
    !safeLoops.security
  ) {
    safeLoops.security = {
      status: gateway.security.status,
      value:
        typeof gateway.security.blockingAlerts === 'number'
          ? `${gateway.security.blockingAlerts} 告警`
          : getEdgeGatewayStatusLabel(gateway.security.status),
      updatedAt: gateway.security.updatedAt ?? effectiveIso,
    };
  }

  return {
    ...gateway,
    ...(Object.keys(safeLoops).length > 0 ? { loops: safeLoops } : {}),
    updatedAt: gateway.updatedAt ?? effectiveIso,
  };
}

export function pruneExpiredRoles(
  roles: Record<string, EdgeRoleTaskState>,
  nowMs: number,
): Record<string, EdgeRoleTaskState> {
  const active: Record<string, EdgeRoleTaskState> = {};
  for (const [key, role] of Object.entries(roles)) {
    const expiresMs = Date.parse(role.expiresAt);
    const updatedMs = Date.parse(role.updatedAt);
    if (
      !Number.isNaN(expiresMs) &&
      nowMs <= expiresMs &&
      (Number.isNaN(updatedMs) || nowMs - updatedMs >= -MAX_CLOCK_SKEW_MS)
    ) {
      active[key] = role;
    }
  }
  return active;
}

export function applyGitHubRoleFallback(
  explicitRoles: Record<string, EdgeRoleTaskState> | undefined,
  pulls: RawGitHubPull[],
  runs: RawGitHubRun[],
  nowMs: number,
  syncedAtIso: string,
  options?: { skipMergedPrFallback?: boolean },
): Record<string, EdgeRoleTaskState> {
  const roles: Record<string, EdgeRoleTaskState> = explicitRoles
    ? pruneExpiredRoles(explicitRoles, nowMs)
    : {};

  const pullByNumber = new Map<number, RawGitHubPull>();
  for (const pr of pulls) {
    if (typeof pr.number === 'number') {
      pullByNumber.set(pr.number, pr);
    }
  }

  const findBranchRun = (branch: string): RawGitHubRun | undefined =>
    runs.find(
      (run) =>
        typeof run.id === 'number' &&
        (branch ? run.head_branch === branch : true),
    );

  // 1. Advance explicit roles linked to a prNumber using live GitHub PR & CI status
  for (const [roleKey, role] of Object.entries(roles)) {
    if (typeof role.prNumber !== 'number') continue;
    const pr = pullByNumber.get(role.prNumber);
    if (!pr) continue;

    if (pr.merged_at && typeof pr.merged_at === 'string') {
      const mergedMs = Date.parse(pr.merged_at);
      const withinWindow =
        !Number.isNaN(mergedMs) &&
        nowMs - mergedMs <= MERGED_PR_COMPLETION_WINDOW_MS;
      if (withinWindow) {
        roles[roleKey] = {
          ...role,
          stage: 'done',
          stageLabel: getRoleStageLabel(role.roleId, 'done'),
          progress: 100,
          statusText: `PR #${role.prNumber} 已合入主分支`,
          updatedAt: pr.merged_at,
        };
      } else {
        roles[roleKey] = {
          ...role,
          stage: 'idle',
          stageLabel: getRoleStageLabel(role.roleId, 'idle'),
          progress: 0,
          statusText: `PR #${role.prNumber} 已完成交付`,
          updatedAt: pr.merged_at,
        };
      }
      continue;
    }

    if (pr.state === 'open') {
      const prBranch = typeof pr.head?.ref === 'string' ? pr.head.ref : '';
      const branchRun = findBranchRun(prBranch);
      const branchStatus = normalizeWorkflowRunStatus(branchRun?.status);
      const branchConclusion = branchRun
        ? normalizeWorkflowRunConclusion(branchRun.status, branchRun.conclusion)
        : undefined;
      const ciPassing = branchConclusion === 'success';
      const ciRunning =
        branchStatus === 'in_progress' || branchStatus === 'queued';

      if (!pr.draft) {
        if (ciPassing) {
          const nextStage: EdgeRoleTaskStage = 'review';
          roles[roleKey] = {
            ...role,
            stage: nextStage,
            stageLabel: getRoleStageLabel(role.roleId, nextStage),
            progress: Math.max(role.progress, 95),
            statusText: `PR #${role.prNumber} CI 已通过 · 待合入`,
          };
        } else if (ciRunning) {
          const nextStage: EdgeRoleTaskStage = 'ci';
          roles[roleKey] = {
            ...role,
            stage: nextStage,
            stageLabel: getRoleStageLabel(role.roleId, nextStage),
            progress: Math.max(role.progress, 75),
            statusText: `PR #${role.prNumber} CI 运行验证中`,
          };
        } else {
          const nextStage: EdgeRoleTaskStage = 'review';
          roles[roleKey] = {
            ...role,
            stage: nextStage,
            stageLabel: getRoleStageLabel(role.roleId, nextStage),
            progress: Math.max(role.progress, 75),
            statusText: role.statusText || `PR #${role.prNumber} 审查中`,
          };
        }
      }
    }
  }

  // 2. Auto-populate dev-lead / qa-lead from active open PR if not explicitly set
  const openPull = pulls.find(
    (pr) =>
      typeof pr.number === 'number' &&
      typeof pr.title === 'string' &&
      pr.state === 'open' &&
      !pr.merged_at,
  );

  if (openPull && typeof openPull.number === 'number' && typeof openPull.title === 'string') {
    const sanitizedPrTitle =
      sanitizeShortText(openPull.title, MAX_TASK_LENGTH) ??
      `PR #${openPull.number}`;
    const prBranch = typeof openPull.head?.ref === 'string' ? openPull.head.ref : '';
    const branchRun = findBranchRun(prBranch);
    const prUpdatedIso =
      typeof openPull.updated_at === 'string' ? openPull.updated_at : syncedAtIso;
    const expiresAt = new Date(
      nowMs + DEFAULT_SIGNAL_TTL_MINUTES * 60_000,
    ).toISOString();
    const branchStatus = normalizeWorkflowRunStatus(branchRun?.status);
    const branchConclusion = branchRun
      ? normalizeWorkflowRunConclusion(branchRun.status, branchRun.conclusion)
      : undefined;
    const ciPassing = branchConclusion === 'success';
    const ciRunning =
      branchStatus === 'in_progress' || branchStatus === 'queued';

    const existingDev = roles['dev-lead'];
    if (!existingDev || existingDev.stage === 'idle') {
      const devStage: EdgeRoleTaskStage = openPull.draft
        ? 'developing'
        : ciRunning
          ? 'ci'
          : 'review';
      const devProgress = openPull.draft ? 50 : ciPassing ? 95 : 75;
      roles['dev-lead'] = {
        roleId: 'dev-lead',
        loopId: ROLE_TO_LOOP_ID['dev-lead'],
        taskId: `PR-${openPull.number}`,
        taskTitle: sanitizedPrTitle,
        stage: devStage,
        stageLabel: getRoleStageLabel('dev-lead', devStage),
        progress: devProgress,
        statusText: openPull.draft
          ? `Draft PR #${openPull.number} 开发中`
          : ciPassing
            ? `PR #${openPull.number} CI 已通过 · 待合入`
            : `PR #${openPull.number} 审查中`,
        prNumber: openPull.number,
        updatedAt: prUpdatedIso,
        ttlMinutes: DEFAULT_SIGNAL_TTL_MINUTES,
        expiresAt,
      };
    }

    const existingQa = roles['qa-lead'];
    if (!openPull.draft && (!existingQa || existingQa.stage === 'idle')) {
      const qaStage: EdgeRoleTaskStage = ciRunning ? 'ci' : 'review';
      const qaProgress = ciPassing ? 95 : 75;
      roles['qa-lead'] = {
        roleId: 'qa-lead',
        loopId: ROLE_TO_LOOP_ID['qa-lead'],
        taskId: `PR-${openPull.number}`,
        taskTitle: sanitizedPrTitle,
        stage: qaStage,
        stageLabel: getRoleStageLabel('qa-lead', qaStage),
        progress: qaProgress,
        statusText: ciRunning
          ? `PR #${openPull.number} CI 回归验证中`
          : ciPassing
            ? `PR #${openPull.number} 回归检查已通过`
            : `PR #${openPull.number} 代码审查中`,
        prNumber: openPull.number,
        updatedAt: prUpdatedIso,
        ttlMinutes: DEFAULT_SIGNAL_TTL_MINUTES,
        expiresAt,
      };
    }
  } else if (!options?.skipMergedPrFallback) {
    // Recently merged PR completion window fallback when no open PR exists
    const latestMergedPr = pulls.find(
      (pr) =>
        typeof pr.number === 'number' &&
        typeof pr.title === 'string' &&
        typeof pr.merged_at === 'string',
    );
    if (latestMergedPr && typeof latestMergedPr.number === 'number' && typeof latestMergedPr.merged_at === 'string') {
      const mergedMs = Date.parse(latestMergedPr.merged_at);
      if (
        !Number.isNaN(mergedMs) &&
        nowMs - mergedMs <= MERGED_PR_COMPLETION_WINDOW_MS &&
        (!roles['dev-lead'] || roles['dev-lead'].stage === 'idle')
      ) {
        roles['dev-lead'] = {
          roleId: 'dev-lead',
          loopId: ROLE_TO_LOOP_ID['dev-lead'],
          taskId: `PR-${latestMergedPr.number}`,
          taskTitle: sanitizeShortText(latestMergedPr.title, MAX_TASK_LENGTH),
          stage: 'done',
          stageLabel: getRoleStageLabel('dev-lead', 'done'),
          progress: 100,
          statusText: `PR #${latestMergedPr.number} 已合入发布`,
          prNumber: latestMergedPr.number,
          updatedAt: latestMergedPr.merged_at,
          ttlMinutes: DEFAULT_SIGNAL_TTL_MINUTES,
          expiresAt: new Date(
            mergedMs + MERGED_PR_COMPLETION_WINDOW_MS,
          ).toISOString(),
        };
      }
    }
  }

  return roles;
}
