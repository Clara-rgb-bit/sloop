import { API_SECURITY_HEADERS } from './_middleware';

export interface WorkflowEnv {
  GITHUB_TOKEN?: string;
  WORKFLOW_SIGNAL_SECRET?: string;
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

export type PrePrWorkflowStageId =
  | 'intake_translate'
  | 'pm_analysis'
  | 'dev_dispatch';

export type WorkflowSignalWriteStageId = PrePrWorkflowStageId | 'idle';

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

export interface EdgeWorkflowSignalMeta {
  issueNumber: number;
  task?: string;
  summary?: string;
  requestedBy?: string;
  ttlMinutes: number;
  expiresAt: string;
}

export type EdgeCanonicalRoleId =
  | 'clara'
  | 'pm'
  | 'dev-lead'
  | 'qa-lead'
  | 'artist'
  | 'a11y'
  | 'perf'
  | 'security'
  | 'dev-eng'
  | 'qa-eng'
  | 'ops';

export type EdgeRoleTaskStage =
  | 'idle'
  | 'accepted'
  | 'received'
  | 'working'
  | 'developing'
  | 'designing'
  | 'testing'
  | 'analyzing'
  | 'review'
  | 'ci'
  | 'handed_off'
  | 'done';

export interface EdgeRoleTaskState {
  roleId: EdgeCanonicalRoleId;
  loopId?: string;
  taskId?: string;
  taskTitle?: string;
  stage: EdgeRoleTaskStage;
  stageLabel: string;
  progress: number;
  statusText: string;
  from?: EdgeCanonicalRoleId | null;
  prNumber?: number | null;
  updatedAt: string;
  ttlMinutes: number;
  expiresAt: string;
}

export interface EdgeWorkflowHandoffEvent {
  from: EdgeCanonicalRoleId;
  to: EdgeCanonicalRoleId;
  taskId?: string;
  taskTitle?: string;
  prNumber?: number | null;
  statusText?: string;
  updatedAt: string;
}

export type EdgeGatewayCheckStatus = 'pass' | 'warn' | 'fail' | 'pending';

export interface EdgeGatewayWcag {
  status: EdgeGatewayCheckStatus;
  complianceRate?: number;
  summary?: string;
  updatedAt?: string;
}

export interface EdgeGatewaySecurity {
  status: EdgeGatewayCheckStatus;
  highVulnCount?: number;
  criticalVulnCount?: number;
  blockingAlerts?: number;
  summary?: string;
  updatedAt?: string;
}

export interface EdgeGatewayLoopStatus {
  status: EdgeGatewayCheckStatus;
  value: string;
  updatedAt?: string;
}

export interface EdgeGatewayTelemetry {
  wcag?: EdgeGatewayWcag;
  security?: EdgeGatewaySecurity;
  loops?: Record<string, EdgeGatewayLoopStatus>;
  updatedAt: string;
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
  signalMeta?: EdgeWorkflowSignalMeta | null;
  roles?: Record<string, EdgeRoleTaskState>;
  lastHandoff?: EdgeWorkflowHandoffEvent | null;
  gateway?: EdgeGatewayTelemetry | null;
}

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const WORKFLOW_GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&per_page=10`;
export const WORKFLOW_GITHUB_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const WORKFLOW_GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=5`;
export const WORKFLOW_SIGNAL_LABEL = 'workflow-signal';
export const WORKFLOW_SIGNAL_TITLE_PREFIX = '[workflow-signal]';
export const WORKFLOW_GITHUB_SIGNAL_ISSUES_URL = `${GITHUB_API_BASE}/issues?state=open&labels=${WORKFLOW_SIGNAL_LABEL}&sort=updated&direction=desc&per_page=5`;
export const WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL = `${GITHUB_API_BASE}/issues?state=open&sort=updated&direction=desc&per_page=10`;

const DEFAULT_SIGNAL_TTL_MINUTES = 30;
const MAX_SIGNAL_TTL_MINUTES = 120;
const MAX_CLOCK_SKEW_MS = 60_000;
const MAX_SUMMARY_LENGTH = 140;
const MAX_TASK_LENGTH = 120;
const TRUSTED_AUTHOR_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);
const TRUSTED_AUTHOR_LOGINS: ReadonlySet<string> = new Set([
  GITHUB_REPO.split('/')[0].toLowerCase(),
]);
const PRE_PR_STAGE_ALLOWLIST: ReadonlySet<string> = new Set<PrePrWorkflowStageId>([
  'intake_translate',
  'pm_analysis',
  'dev_dispatch',
]);
const GITHUB_HANDLE_PATTERN =
  /^@?[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const MERGED_PR_COMPLETION_WINDOW_MS = 15 * 60_000;

const ROLE_ID_ALIASES: Record<string, EdgeCanonicalRoleId> = {
  clara: 'clara',
  nomwv1hacco: 'clara',
  pm: 'pm',
  yefp99g5izw: 'pm',
  'dev-lead': 'dev-lead',
  dev_lead: 'dev-lead',
  dev: 'dev-lead',
  bj12_be9kyk: 'dev-lead',
  'qa-lead': 'qa-lead',
  qa_lead: 'qa-lead',
  qa: 'qa-lead',
  kltmgzvhtp8: 'qa-lead',
  artist: 'artist',
  a11y: 'a11y',
  accessibility: 'a11y',
  up1trh_f8hw: 'a11y',
  perf: 'perf',
  performance: 'perf',
  '6q03q_kh-h4': 'perf',
  security: 'security',
  sec: 'security',
  z5rnqioqgy4: 'security',
  'dev-eng': 'dev-eng',
  'temp-dev-engineer': 'dev-eng',
  'qa-eng': 'qa-eng',
  'temp-test-engineer': 'qa-eng',
  ops: 'ops',
  'temp-ops-engineer': 'ops',
};

const ROLE_TO_LOOP_ID: Partial<Record<EdgeCanonicalRoleId, string>> = {
  clara: 'nOMWV1Hacco',
  pm: 'yEfP99g5IZw',
  'dev-lead': 'bJ12_be9kYk',
  'qa-lead': 'KLtMgzvhtP8',
  a11y: 'Up1trh_F8Hw',
  perf: '6q03Q_Kh-H4',
  security: 'Z5RnqIOqgY4',
};

const ROLE_DISPLAY_NAMES: Record<EdgeCanonicalRoleId, string> = {
  clara: 'Clara',
  pm: '产品经理',
  'dev-lead': '研发主管',
  'qa-lead': '测试主管',
  artist: '美术设计',
  a11y: '无障碍体验官',
  perf: '性能专项',
  security: '安全门禁',
  'dev-eng': '研发工程师',
  'qa-eng': '测试工程师',
  ops: '运维工程师',
};

const VALID_ROLE_STAGES: ReadonlySet<string> = new Set<EdgeRoleTaskStage>([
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

const VALID_GATEWAY_STATUSES: ReadonlySet<string> = new Set<EdgeGatewayCheckStatus>([
  'pass',
  'warn',
  'fail',
  'pending',
]);

export function normalizeRoleId(value: unknown): EdgeCanonicalRoleId | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  return ROLE_ID_ALIASES[key];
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

interface RawGitHubIssueLabel {
  name?: unknown;
}

interface RawGitHubIssue {
  number?: unknown;
  title?: unknown;
  body?: unknown;
  state?: unknown;
  updated_at?: unknown;
  created_at?: unknown;
  comments?: unknown;
  labels?: unknown;
  pull_request?: unknown;
  user?: { login?: unknown };
  author_association?: unknown;
}

interface RawGitHubIssueComment {
  id?: unknown;
  body?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  user?: { login?: unknown };
  author_association?: unknown;
}

export interface ParsedWorkflowSignal {
  issueNumber: number;
  issueTitle: string;
  stage?: PrePrWorkflowStageId;
  summary?: string;
  task?: string;
  requestedBy?: string;
  updatedAt: string;
  updatedAtMs: number;
  ttlMinutes: number;
  expiresAt: string;
  roles?: Record<string, EdgeRoleTaskState>;
  lastHandoff?: EdgeWorkflowHandoffEvent | null;
  gateway?: EdgeGatewayTelemetry | null;
}

interface ExtractedRawRoleInput {
  roleId: EdgeCanonicalRoleId;
  taskId?: string;
  taskTitle?: string;
  stage: EdgeRoleTaskStage;
  progress?: number;
  statusText?: string;
  from?: EdgeCanonicalRoleId | null;
  prNumber?: number | null;
  updatedAt?: string;
  ttlMinutes?: number;
}

interface ExtractedRawHandoffInput {
  from: EdgeCanonicalRoleId;
  to: EdgeCanonicalRoleId;
  taskId?: string;
  taskTitle?: string;
  statusText?: string;
  prNumber?: number | null;
  updatedAt?: string;
  ttlMinutes?: number;
}

interface ExtractedRawSignal {
  stage?: string;
  summary?: string;
  task?: string;
  requestedBy?: string;
  updatedAt?: string;
  ttlMinutes?: number;
  roles?: Record<string, ExtractedRawRoleInput>;
  handoff?: ExtractedRawHandoffInput;
  gateway?: EdgeGatewayTelemetry;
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

function createAbortSignal(timeoutMs = 8000): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
}

async function fetchJsonSafe<T>(
  url: string,
  headers: Record<string, string>,
): Promise<T | null> {
  try {
    const signal = createAbortSignal(8000);
    const res = await fetch(url, signal ? { headers, signal } : { headers });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function sanitizeShortText(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  let stripped = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      stripped += ' ';
    } else if (code !== 0x3c && code !== 0x3e) {
      stripped += value[i];
    }
  }
  const cleaned = stripped.replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLength
    ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
    : cleaned;
}

export function sanitizeGitHubHandle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || !GITHUB_HANDLE_PATTERN.test(trimmed)) {
    return undefined;
  }
  return trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
}

export function normalizeSignalTtlMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_SIGNAL_TTL_MINUTES;
  }
  return Math.min(MAX_SIGNAL_TTL_MINUTES, Math.max(1, Math.round(value)));
}

function parseIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}

function parseNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

function parseGatewayStatus(value: unknown): EdgeGatewayCheckStatus | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  return VALID_GATEWAY_STATUSES.has(key)
    ? (key as EdgeGatewayCheckStatus)
    : undefined;
}

function parseRawRoleEntry(
  roleKey: string,
  raw: unknown,
): ExtractedRawRoleInput | null {
  const roleId = normalizeRoleId(
    raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as Record<string, unknown>).roleId === 'string'
      ? (raw as Record<string, unknown>).roleId
      : roleKey,
  );
  if (!roleId || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const stage = normalizeRoleTaskStage(obj.stage ?? obj.roleStage);
  if (!stage) return null;

  const progress =
    typeof obj.progress === 'number' && Number.isFinite(obj.progress)
      ? Math.min(100, Math.max(0, Math.round(obj.progress)))
      : undefined;

  return {
    roleId,
    taskId: sanitizeShortText(obj.taskId, 48),
    taskTitle: sanitizeShortText(obj.taskTitle ?? obj.task, MAX_TASK_LENGTH),
    stage,
    progress,
    statusText: sanitizeShortText(obj.statusText ?? obj.summary, MAX_SUMMARY_LENGTH),
    from:
      obj.from === null
        ? null
        : obj.from !== undefined
          ? (normalizeRoleId(obj.from) ?? null)
          : undefined,
    prNumber:
      obj.prNumber === null ? null : parsePositiveInt(obj.prNumber),
    updatedAt: parseIsoTimestamp(obj.updatedAt),
    ttlMinutes:
      typeof obj.ttlMinutes === 'number' &&
      Number.isFinite(obj.ttlMinutes) &&
      obj.ttlMinutes > 0
        ? normalizeSignalTtlMinutes(obj.ttlMinutes)
        : undefined,
  };
}

function parseRawHandoff(raw: unknown): ExtractedRawHandoffInput | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const from = normalizeRoleId(obj.from);
  const to = normalizeRoleId(obj.to);
  if (!from || !to || from === to) return undefined;

  return {
    from,
    to,
    taskId: sanitizeShortText(obj.taskId, 48),
    taskTitle: sanitizeShortText(obj.taskTitle ?? obj.task, MAX_TASK_LENGTH),
    statusText: sanitizeShortText(obj.statusText ?? obj.summary, MAX_SUMMARY_LENGTH),
    prNumber: obj.prNumber === null ? null : parsePositiveInt(obj.prNumber),
    updatedAt: parseIsoTimestamp(obj.updatedAt),
    ttlMinutes:
      typeof obj.ttlMinutes === 'number' &&
      Number.isFinite(obj.ttlMinutes) &&
      obj.ttlMinutes > 0
        ? normalizeSignalTtlMinutes(obj.ttlMinutes)
        : undefined,
  };
}

function parseRawGateway(
  raw: unknown,
  fallbackIso?: string,
): EdgeGatewayTelemetry | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;

  let wcag: EdgeGatewayWcag | undefined;
  if (obj.wcag && typeof obj.wcag === 'object' && !Array.isArray(obj.wcag)) {
    const w = obj.wcag as Record<string, unknown>;
    const status = parseGatewayStatus(w.status);
    if (status) {
      const rate =
        typeof w.complianceRate === 'number' && Number.isFinite(w.complianceRate)
          ? Math.min(100, Math.max(0, Math.round(w.complianceRate * 10) / 10))
          : undefined;
      wcag = {
        status,
        ...(rate !== undefined ? { complianceRate: rate } : {}),
        ...(sanitizeShortText(w.summary, 80)
          ? { summary: sanitizeShortText(w.summary, 80) }
          : {}),
        ...(parseIsoTimestamp(w.updatedAt)
          ? { updatedAt: parseIsoTimestamp(w.updatedAt) }
          : {}),
      };
    }
  }

  let security: EdgeGatewaySecurity | undefined;
  if (
    obj.security &&
    typeof obj.security === 'object' &&
    !Array.isArray(obj.security)
  ) {
    const s = obj.security as Record<string, unknown>;
    const status = parseGatewayStatus(s.status);
    if (status) {
      const highVulnCount = parseNonNegativeInt(s.highVulnCount);
      const criticalVulnCount = parseNonNegativeInt(s.criticalVulnCount);
      const blockingAlerts = parseNonNegativeInt(s.blockingAlerts);
      security = {
        status,
        ...(highVulnCount !== undefined ? { highVulnCount } : {}),
        ...(criticalVulnCount !== undefined ? { criticalVulnCount } : {}),
        ...(blockingAlerts !== undefined ? { blockingAlerts } : {}),
        ...(sanitizeShortText(s.summary, 80)
          ? { summary: sanitizeShortText(s.summary, 80) }
          : {}),
        ...(parseIsoTimestamp(s.updatedAt)
          ? { updatedAt: parseIsoTimestamp(s.updatedAt) }
          : {}),
      };
    }
  }

  let loops: Record<string, EdgeGatewayLoopStatus> | undefined;
  if (obj.loops && typeof obj.loops === 'object' && !Array.isArray(obj.loops)) {
    const parsedLoops: Record<string, EdgeGatewayLoopStatus> = {};
    for (const [k, v] of Object.entries(obj.loops as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const item = v as Record<string, unknown>;
      const status = parseGatewayStatus(item.status) ?? 'pending';
      const val = sanitizeShortText(item.value, 48);
      if (!val) continue;
      const canonicalKey = normalizeRoleId(k) ?? sanitizeShortText(k, 32);
      if (!canonicalKey) continue;
      parsedLoops[canonicalKey] = {
        status,
        value: val,
        ...(parseIsoTimestamp(item.updatedAt)
          ? { updatedAt: parseIsoTimestamp(item.updatedAt) }
          : {}),
      };
    }
    if (Object.keys(parsedLoops).length > 0) {
      loops = parsedLoops;
    }
  }

  if (!wcag && !security && !loops) return undefined;

  return {
    ...(wcag ? { wcag } : {}),
    ...(security ? { security } : {}),
    ...(loops ? { loops } : {}),
    updatedAt:
      parseIsoTimestamp(obj.updatedAt) ??
      fallbackIso ??
      new Date().toISOString(),
  };
}

function tryParseSignalObject(rawJson: string): ExtractedRawSignal | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const stage =
      typeof obj.stage === 'string' && obj.stage.trim()
        ? obj.stage.trim()
        : undefined;

    let roles: Record<string, ExtractedRawRoleInput> | undefined;
    if (obj.roles && typeof obj.roles === 'object' && !Array.isArray(obj.roles)) {
      const parsedRoles: Record<string, ExtractedRawRoleInput> = {};
      for (const [key, val] of Object.entries(
        obj.roles as Record<string, unknown>,
      )) {
        const entry = parseRawRoleEntry(key, val);
        if (entry) {
          parsedRoles[entry.roleId] = entry;
        }
      }
      if (Object.keys(parsedRoles).length > 0) {
        roles = parsedRoles;
      }
    }

    // Single-role shorthand: { roleId: "dev-lead", roleStage: "developing", progress: 50, ... }
    if (typeof obj.roleId === 'string') {
      const single = parseRawRoleEntry(obj.roleId, obj);
      if (single) {
        roles = { ...(roles ?? {}), [single.roleId]: single };
      }
    }

    const handoff =
      parseRawHandoff(obj.handoff) ??
      (obj.from !== undefined && obj.to !== undefined
        ? parseRawHandoff(obj)
        : undefined);

    const updatedAt = parseIsoTimestamp(obj.updatedAt);
    const gateway = parseRawGateway(obj.gateway, updatedAt);

    if (!stage && !roles && !handoff && !gateway) {
      return null;
    }

    return {
      ...(stage ? { stage } : {}),
      summary: sanitizeShortText(obj.summary, MAX_SUMMARY_LENGTH),
      task: sanitizeShortText(obj.task, MAX_TASK_LENGTH),
      requestedBy: sanitizeGitHubHandle(obj.requestedBy),
      updatedAt,
      ttlMinutes:
        typeof obj.ttlMinutes === 'number' &&
        Number.isFinite(obj.ttlMinutes) &&
        obj.ttlMinutes > 0
          ? normalizeSignalTtlMinutes(obj.ttlMinutes)
          : undefined,
      ...(roles ? { roles } : {}),
      ...(handoff ? { handoff } : {}),
      ...(gateway ? { gateway } : {}),
    };
  } catch {
    return null;
  }
}

export function extractSignalFromMarkdown(
  content: unknown,
): ExtractedRawSignal | null {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  if (!trimmed) return null;

  // 1. Prefer fenced code blocks (```json ... ```, ```workflow-signal ... ```, or ``` ... ```)
  const fenceRegex = /```(?:json|workflow-signal)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let lastValid: ExtractedRawSignal | null = null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    const parsed = tryParseSignalObject(candidate);
    if (parsed) {
      lastValid = parsed;
    }
  }
  if (lastValid) {
    return lastValid;
  }

  // 2. Fallback: raw JSON object body
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return tryParseSignalObject(trimmed);
  }

  return null;
}

function hasSignalLabel(issue: RawGitHubIssue): boolean {
  if (!Array.isArray(issue.labels)) return false;
  return issue.labels.some((label) => {
    if (typeof label === 'string') {
      return label.toLowerCase() === WORKFLOW_SIGNAL_LABEL;
    }
    if (label && typeof label === 'object') {
      const name = (label as RawGitHubIssueLabel).name;
      return (
        typeof name === 'string' &&
        name.toLowerCase() === WORKFLOW_SIGNAL_LABEL
      );
    }
    return false;
  });
}

function hasSignalTitlePrefix(issue: RawGitHubIssue): boolean {
  if (typeof issue.title !== 'string') return false;
  return issue.title
    .trim()
    .toLowerCase()
    .startsWith(WORKFLOW_SIGNAL_TITLE_PREFIX);
}

export function isTrustedSignalAuthor(
  item:
    | {
        user?: { login?: unknown };
        author_association?: unknown;
      }
    | null
    | undefined,
): boolean {
  if (!item) return false;
  if (typeof item.author_association === 'string') {
    const association = item.author_association.trim().toUpperCase();
    if (TRUSTED_AUTHOR_ASSOCIATIONS.has(association)) {
      return true;
    }
  }
  if (typeof item.user?.login === 'string') {
    const login = item.user.login.trim().toLowerCase();
    if (TRUSTED_AUTHOR_LOGINS.has(login)) {
      return true;
    }
  }
  return false;
}

function selectSignalIssue(
  issues: RawGitHubIssue[] | null,
  requireTitlePrefix = false,
): RawGitHubIssue | null {
  if (!Array.isArray(issues)) return null;
  for (const issue of issues) {
    if (
      typeof issue.number !== 'number' ||
      issue.state !== 'open' ||
      issue.pull_request !== undefined ||
      !isTrustedSignalAuthor(issue)
    ) {
      continue;
    }
    if (requireTitlePrefix) {
      if (hasSignalLabel(issue) || hasSignalTitlePrefix(issue)) {
        return issue;
      }
    } else {
      return issue;
    }
  }
  return null;
}

function cleanIssueTitle(title: unknown): string {
  if (typeof title !== 'string') return '';
  const stripped = title
    .replace(/^\[workflow-signal\]\s*/i, '')
    .trim();
  return sanitizeShortText(stripped, MAX_TASK_LENGTH) ?? '';
}

function resolveBoundedSignalTimestamp(
  explicitIso: string | undefined,
  githubIso: string | undefined,
  nowMs: number,
): { iso: string; ms: number } | null {
  const explicitMs = explicitIso ? Date.parse(explicitIso) : Number.NaN;
  const githubMs = githubIso ? Date.parse(githubIso) : Number.NaN;
  const hasExplicit = !Number.isNaN(explicitMs);
  const hasGithub = !Number.isNaN(githubMs);

  if (!hasExplicit && !hasGithub) {
    return null;
  }

  if (hasGithub) {
    const trustedServerMs = Math.min(githubMs, nowMs);
    if (!hasExplicit) {
      const boundedGithubMs =
        githubMs > nowMs + MAX_CLOCK_SKEW_MS ? nowMs : githubMs;
      return {
        iso: new Date(boundedGithubMs).toISOString(),
        ms: boundedGithubMs,
      };
    }
    const upperBoundMs = trustedServerMs + MAX_CLOCK_SKEW_MS;
    const boundedMs = explicitMs > upperBoundMs ? trustedServerMs : explicitMs;
    return {
      iso: new Date(boundedMs).toISOString(),
      ms: boundedMs,
    };
  }

  const boundedMs =
    explicitMs > nowMs + MAX_CLOCK_SKEW_MS ? nowMs : explicitMs;
  return {
    iso: new Date(boundedMs).toISOString(),
    ms: boundedMs,
  };
}

function buildRoleTaskState(
  input: ExtractedRawRoleInput,
  effectiveIso: string,
  effectiveMs: number,
  defaultTtlMinutes: number,
): EdgeRoleTaskState {
  const ttlMinutes = normalizeSignalTtlMinutes(
    input.ttlMinutes ?? defaultTtlMinutes,
  );
  const progress = normalizeRoleProgress(input.progress, input.stage);
  const stageLabel = getRoleStageLabel(input.roleId, input.stage);
  const loopId = ROLE_TO_LOOP_ID[input.roleId];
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
  const next: Record<string, EdgeRoleTaskState> = { ...roles };
  const effectiveMs = Date.parse(effectiveIso) || Date.now();
  const normalizedTtl = normalizeSignalTtlMinutes(ttlMinutes);
  const expiresAt = new Date(effectiveMs + normalizedTtl * 60_000).toISOString();

  const prevSender = next[handoff.from];
  const carriedTaskId = handoff.taskId ?? prevSender?.taskId;
  const carriedTaskTitle = handoff.taskTitle ?? prevSender?.taskTitle;
  const carriedPrNumber =
    handoff.prNumber !== undefined ? handoff.prNumber : (prevSender?.prNumber ?? null);

  const senderLoopId = ROLE_TO_LOOP_ID[handoff.from];
  const receiverLoopId = ROLE_TO_LOOP_ID[handoff.to];
  const senderDisplay = ROLE_DISPLAY_NAMES[handoff.from];
  const receiverDisplay = ROLE_DISPLAY_NAMES[handoff.to];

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

function mergeGatewayTelemetry(
  base: EdgeGatewayTelemetry | null,
  incoming: EdgeGatewayTelemetry,
  effectiveIso: string,
): EdgeGatewayTelemetry {
  return {
    ...(base?.wcag ? { wcag: base.wcag } : {}),
    ...(incoming.wcag ? { wcag: { ...incoming.wcag, updatedAt: incoming.wcag.updatedAt ?? effectiveIso } } : {}),
    ...(base?.security ? { security: base.security } : {}),
    ...(incoming.security ? { security: { ...incoming.security, updatedAt: incoming.security.updatedAt ?? effectiveIso } } : {}),
    ...(base?.loops || incoming.loops
      ? {
          loops: {
            ...(base?.loops ?? {}),
            ...(incoming.loops ?? {}),
          },
        }
      : {}),
    updatedAt: effectiveIso,
  };
}

function pruneExpiredRoles(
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

function resolveSignalFromIssueAndComments(
  issue: RawGitHubIssue,
  comments: RawGitHubIssueComment[] | null,
  nowMs: number = Date.now(),
): ParsedWorkflowSignal | null {
  if (typeof issue.number !== 'number' || !isTrustedSignalAuthor(issue)) {
    return null;
  }

  const bodySignal = extractSignalFromMarkdown(issue.body);
  const issueFallbackIso =
    parseIsoTimestamp(issue.updated_at) ?? parseIsoTimestamp(issue.created_at);
  const bodyBoundedTimestamp = resolveBoundedSignalTimestamp(
    bodySignal?.updatedAt,
    issueFallbackIso,
    nowMs,
  );

  let latestCommentStageSignal: {
    signal: ExtractedRawSignal;
    effectiveIso: string;
    effectiveMs: number;
  } | null = null;

  // Fold roles, handoff, and gateway chronologically (body first, then trusted comments)
  let mergedRoles: Record<string, EdgeRoleTaskState> = {};
  let lastHandoff: EdgeWorkflowHandoffEvent | null = null;
  let mergedGateway: EdgeGatewayTelemetry | null = null;
  let latestMetaIso: string | undefined = bodyBoundedTimestamp?.iso;
  let latestMetaMs: number = bodyBoundedTimestamp?.ms ?? Number.NaN;

  const applyExtendedFields = (
    sig: ExtractedRawSignal,
    effectiveIso: string,
    effectiveMs: number,
  ) => {
    const sigTtl = normalizeSignalTtlMinutes(sig.ttlMinutes);
    if (sig.roles) {
      for (const roleInput of Object.values(sig.roles)) {
        const roleBounded = resolveBoundedSignalTimestamp(
          roleInput.updatedAt,
          effectiveIso,
          nowMs,
        );
        const rIso = roleBounded?.iso ?? effectiveIso;
        const rMs = roleBounded?.ms ?? effectiveMs;
        mergedRoles[roleInput.roleId] = buildRoleTaskState(
          roleInput,
          rIso,
          rMs,
          sigTtl,
        );
      }
    }
    if (sig.handoff) {
      const hBounded = resolveBoundedSignalTimestamp(
        sig.handoff.updatedAt,
        effectiveIso,
        nowMs,
      );
      const hIso = hBounded?.iso ?? effectiveIso;
      const result = applyHandoffTransition(
        mergedRoles,
        sig.handoff,
        hIso,
        sig.handoff.ttlMinutes ?? sigTtl,
      );
      mergedRoles = result.roles;
      lastHandoff = result.handoffEvent;
    }
    if (sig.gateway) {
      mergedGateway = mergeGatewayTelemetry(mergedGateway, sig.gateway, effectiveIso);
    }
    if (Number.isNaN(latestMetaMs) || effectiveMs >= latestMetaMs) {
      latestMetaIso = effectiveIso;
      latestMetaMs = effectiveMs;
    }
  };

  if (bodySignal && bodyBoundedTimestamp) {
    applyExtendedFields(
      bodySignal,
      bodyBoundedTimestamp.iso,
      bodyBoundedTimestamp.ms,
    );
  }

  if (Array.isArray(comments) && comments.length > 0) {
    for (const comment of comments) {
      if (!isTrustedSignalAuthor(comment)) continue;
      const extracted = extractSignalFromMarkdown(comment?.body);
      if (!extracted) continue;
      const commentGithubIso =
        parseIsoTimestamp(comment.updated_at) ??
        parseIsoTimestamp(comment.created_at) ??
        issueFallbackIso;
      const boundedCommentTimestamp = resolveBoundedSignalTimestamp(
        extracted.updatedAt,
        commentGithubIso,
        nowMs,
      );
      if (!boundedCommentTimestamp) continue;

      applyExtendedFields(
        extracted,
        boundedCommentTimestamp.iso,
        boundedCommentTimestamp.ms,
      );

      if (extracted.stage) {
        latestCommentStageSignal = {
          signal: extracted,
          effectiveIso: boundedCommentTimestamp.iso,
          effectiveMs: boundedCommentTimestamp.ms,
        };
      }
    }
  }

  let chosenStageSignal: ExtractedRawSignal | null = bodySignal?.stage
    ? bodySignal
    : null;
  let chosenStageUpdatedAt: string | undefined = bodySignal?.stage
    ? bodyBoundedTimestamp?.iso
    : undefined;

  if (latestCommentStageSignal) {
    const bodyExplicitMs =
      bodySignal?.stage && bodySignal?.updatedAt && bodyBoundedTimestamp
        ? bodyBoundedTimestamp.ms
        : Number.NaN;
    if (
      Number.isNaN(bodyExplicitMs) ||
      latestCommentStageSignal.effectiveMs >= bodyExplicitMs
    ) {
      chosenStageSignal = latestCommentStageSignal.signal;
      chosenStageUpdatedAt = latestCommentStageSignal.effectiveIso;
    }
  }

  const freshRoles = pruneExpiredRoles(mergedRoles, nowMs);
  const hasRoles = Object.keys(freshRoles).length > 0;
  const hasExtended = hasRoles || Boolean(mergedGateway) || Boolean(lastHandoff);

  const validStage =
    chosenStageSignal?.stage && PRE_PR_STAGE_ALLOWLIST.has(chosenStageSignal.stage)
      ? (chosenStageSignal.stage as PrePrWorkflowStageId)
      : undefined;

  if (!validStage && !hasExtended) {
    return null;
  }

  const effectiveUpdatedAt = chosenStageUpdatedAt ?? latestMetaIso;
  if (!effectiveUpdatedAt) {
    return null;
  }
  const updatedAtMs = Date.parse(effectiveUpdatedAt);
  if (Number.isNaN(updatedAtMs)) {
    return null;
  }

  const ttlMinutes = normalizeSignalTtlMinutes(
    chosenStageSignal?.ttlMinutes ?? bodySignal?.ttlMinutes,
  );
  const expiresAt = new Date(updatedAtMs + ttlMinutes * 60_000).toISOString();

  return {
    issueNumber: issue.number,
    issueTitle: cleanIssueTitle(issue.title),
    ...(validStage ? { stage: validStage } : {}),
    summary: chosenStageSignal?.summary ?? bodySignal?.summary,
    task: chosenStageSignal?.task ?? bodySignal?.task,
    requestedBy: chosenStageSignal?.requestedBy ?? bodySignal?.requestedBy,
    updatedAt: effectiveUpdatedAt,
    updatedAtMs,
    ttlMinutes,
    expiresAt,
    ...(hasRoles ? { roles: freshRoles } : {}),
    ...(lastHandoff ? { lastHandoff } : {}),
    ...(mergedGateway ? { gateway: mergedGateway } : {}),
  };
}

async function fetchLatestPrePrSignal(
  headers: Record<string, string>,
  nowMs: number = Date.now(),
): Promise<ParsedWorkflowSignal | null> {
  const labeledIssues = await fetchJsonSafe<RawGitHubIssue[]>(
    WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
    headers,
  );

  let matchedIssue = selectSignalIssue(labeledIssues, false);

  // Only query open issues fallback if the labeled endpoint succeeded with an empty list
  if (!matchedIssue && Array.isArray(labeledIssues) && labeledIssues.length === 0) {
    const fallbackIssues = await fetchJsonSafe<RawGitHubIssue[]>(
      WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
      headers,
    );
    matchedIssue = selectSignalIssue(fallbackIssues, true);
  }

  if (!matchedIssue || typeof matchedIssue.number !== 'number') {
    return null;
  }

  let comments: RawGitHubIssueComment[] | null = null;
  const commentCount =
    typeof matchedIssue.comments === 'number' ? matchedIssue.comments : 0;
  if (commentCount > 0) {
    const page = Math.max(1, Math.ceil(commentCount / 30));
    const commentsUrl = `${GITHUB_API_BASE}/issues/${matchedIssue.number}/comments?per_page=30&page=${page}`;
    comments = await fetchJsonSafe<RawGitHubIssueComment[]>(
      commentsUrl,
      headers,
    );
  }

  return resolveSignalFromIssueAndComments(matchedIssue, comments, nowMs);
}

function buildPrePrSignalPayload(
  signal: ParsedWorkflowSignal & { stage: PrePrWorkflowStageId },
  recentCommit: EdgeWorkflowCommit | null,
  syncedAtIso: string,
  roles?: Record<string, EdgeRoleTaskState>,
): EdgeWorkflowStatePayload {
  const meta = STAGE_METADATA[signal.stage];
  const rolesByStage: Record<PrePrWorkflowStageId, string[]> = {
    intake_translate: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    pm_analysis: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
    dev_dispatch: ['bJ12_be9kYk', 'KLtMgzvhtP8', 'nOMWV1Hacco'],
  };
  const activeRoles = rolesByStage[signal.stage];
  const requirementTitle =
    signal.task || signal.summary || signal.issueTitle || meta.label;
  const activeTaskSummary =
    signal.summary || signal.task || signal.issueTitle || meta.label;
  const requesterSegment = signal.requestedBy ? `（@${signal.requestedBy}）` : '';

  const broadcastByStage: Record<PrePrWorkflowStageId, string> = {
    intake_translate: `Clara 已接单转译${requesterSegment} · ${activeTaskSummary}`,
    pm_analysis: `产品经理正在拆解需求${requesterSegment} · ${activeTaskSummary}`,
    dev_dispatch: `研发主管正在派发与协同开发${requesterSegment} · ${activeTaskSummary}`,
  };

  return {
    requirementId: `ISSUE #${signal.issueNumber}`,
    requirementTitle,
    stage: signal.stage,
    lifecyclePhase: meta.lifecyclePhase,
    stageLabel: meta.label,
    activeDepartment: meta.defaultDepartment,
    activeRoles,
    activeOwners: resolveOwners(activeRoles),
    activeTaskSummary,
    broadcast: broadcastByStage[signal.stage],
    updatedAt: signal.updatedAt,
    lastSyncedAt: syncedAtIso,
    prNumber: null,
    runId: null,
    ciStatus: 'idle',
    source: 'live_github',
    recentCommit,
    signalMeta: {
      issueNumber: signal.issueNumber,
      task: signal.task,
      summary: signal.summary,
      requestedBy: signal.requestedBy,
      ttlMinutes: signal.ttlMinutes,
      expiresAt: signal.expiresAt,
    },
    ...(roles && Object.keys(roles).length > 0 ? { roles } : {}),
    ...(signal.lastHandoff ? { lastHandoff: signal.lastHandoff } : {}),
    ...(signal.gateway ? { gateway: signal.gateway } : {}),
  };
}

function isSignalFresh(
  signal: ParsedWorkflowSignal | null,
  nowMs: number,
): signal is ParsedWorkflowSignal & { stage: PrePrWorkflowStageId } {
  if (!signal || !signal.stage) return false;
  const ageMs = nowMs - signal.updatedAtMs;
  return ageMs >= -MAX_CLOCK_SKEW_MS && ageMs <= signal.ttlMinutes * 60_000;
}

export function applyGitHubRoleFallback(
  explicitRoles: Record<string, EdgeRoleTaskState> | undefined,
  pulls: RawGitHubPull[],
  runs: RawGitHubRun[],
  nowMs: number,
  syncedAtIso: string,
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
      const ciPassing = branchRun?.conclusion === 'success';
      const ciRunning =
        branchRun?.status === 'in_progress' || branchRun?.status === 'queued';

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
    const prBranch = typeof openPull.head?.ref === 'string' ? openPull.head.ref : '';
    const branchRun = findBranchRun(prBranch);
    const prUpdatedIso =
      typeof openPull.updated_at === 'string' ? openPull.updated_at : syncedAtIso;
    const expiresAt = new Date(
      nowMs + DEFAULT_SIGNAL_TTL_MINUTES * 60_000,
    ).toISOString();
    const ciPassing = branchRun?.conclusion === 'success';
    const ciRunning =
      branchRun?.status === 'in_progress' || branchRun?.status === 'queued';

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
        taskTitle: openPull.title,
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
        taskTitle: openPull.title,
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
  } else {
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
          taskTitle: typeof latestMergedPr.title === 'string' ? latestMergedPr.title : undefined,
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

function attachExtendedTelemetry(
  payload: EdgeWorkflowStatePayload,
  roles: Record<string, EdgeRoleTaskState>,
  prePrSignal: ParsedWorkflowSignal | null,
): EdgeWorkflowStatePayload {
  return {
    ...payload,
    ...(Object.keys(roles).length > 0 ? { roles } : {}),
    ...(prePrSignal?.lastHandoff ? { lastHandoff: prePrSignal.lastHandoff } : {}),
    ...(prePrSignal?.gateway ? { gateway: prePrSignal.gateway } : {}),
  };
}

function deriveEdgeWorkflowFromGitHub(
  pulls: RawGitHubPull[],
  runs: RawGitHubRun[],
  recentCommit: EdgeWorkflowCommit | null,
  syncedAtIso: string,
  prePrSignal: ParsedWorkflowSignal | null = null,
  nowMs: number = Date.now(),
): EdgeWorkflowStatePayload | null {
  const resolvedRoles = applyGitHubRoleFallback(
    prePrSignal?.roles,
    pulls,
    runs,
    nowMs,
    syncedAtIso,
  );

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
      return attachExtendedTelemetry(
        {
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
        },
        resolvedRoles,
        prePrSignal,
      );
    }

    if (activeCiRun && typeof activeCiRun.id === 'number') {
      const runName =
        typeof activeCiRun.name === 'string' ? activeCiRun.name : 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return attachExtendedTelemetry(
        {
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
        },
        resolvedRoles,
        prePrSignal,
      );
    }

    if (branchRun && branchRun.conclusion === 'failure' && typeof branchRun.id === 'number') {
      const runName =
        typeof branchRun.name === 'string' ? branchRun.name : 'CI';
      const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
      return attachExtendedTelemetry(
        {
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
        },
        resolvedRoles,
        prePrSignal,
      );
    }

    const roles = ['bJ12_be9kYk', 'KLtMgzvhtP8'];
    return attachExtendedTelemetry(
      {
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
      },
      resolvedRoles,
      prePrSignal,
    );
  }

  // Any in-progress/queued CI run on a non-main branch also takes precedence over pre-PR signals
  if (
    runningRun &&
    typeof runningRun.id === 'number' &&
    runningRun.head_branch !== 'main'
  ) {
    const runName = typeof runningRun.name === 'string' ? runningRun.name : 'CI';
    const roles = ['KLtMgzvhtP8', 'bJ12_be9kYk'];
    return attachExtendedTelemetry(
      {
        requirementId: `RUN #${runningRun.id}`,
        requirementTitle: runName,
        stage: 'qa_ci',
        lifecyclePhase: 'working',
        stageLabel: STAGE_METADATA.qa_ci.label,
        activeDepartment: '质量保障部',
        activeRoles: roles,
        activeOwners: resolveOwners(roles),
        activeTaskSummary: `RUN #${runningRun.id} · ${runName} 运行中`,
        broadcast: `Clara 已同步实时 CI (${runName}) 运行中 · 测试主管与测试工程师正在验证流水线`,
        updatedAt:
          typeof runningRun.updated_at === 'string'
            ? runningRun.updated_at
            : syncedAtIso,
        lastSyncedAt: syncedAtIso,
        prNumber: null,
        runId: runningRun.id,
        ciStatus: 'running',
        source: 'live_github',
        recentCommit,
      },
      resolvedRoles,
      prePrSignal,
    );
  }

  const latestMainRun = runs.find(
    (run) => typeof run.id === 'number' && run.head_branch === 'main',
  );
  const latestMergedPr = pulls.find(
    (pr) => typeof pr.number === 'number' && Boolean(pr.merged_at),
  );
  const latestMergedAtMs =
    typeof latestMergedPr?.merged_at === 'string'
      ? Date.parse(latestMergedPr.merged_at)
      : Number.NaN;
  const freshPrePrSignal = isSignalFresh(prePrSignal, nowMs) ? prePrSignal : null;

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

    if (
      isRunning ||
      (isSuccess &&
        (isDeployWorkflowName(runName) ||
          isRecentIso(updatedAt, 72 * 60 * 60 * 1000)))
    ) {
      const settledIntoIdle = !isRunning && !isRecentIso(updatedAt, 15 * 60 * 1000);

      // When not actively running CI, a fresh pre-PR signal takes precedence over idle,
      // and over deploy_release if the signal timestamp is newer than the latest merged PR's merged_at.
      if (
        !isRunning &&
        freshPrePrSignal &&
        (settledIntoIdle ||
          Number.isNaN(latestMergedAtMs) ||
          freshPrePrSignal.updatedAtMs > latestMergedAtMs)
      ) {
        return buildPrePrSignalPayload(
          freshPrePrSignal,
          recentCommit,
          syncedAtIso,
          resolvedRoles,
        );
      }

      const roles = ['bJ12_be9kYk', 'nOMWV1Hacco'];
      const prNum =
        typeof latestMergedPr?.number === 'number' ? latestMergedPr.number : null;
      return attachExtendedTelemetry(
        {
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
        },
        resolvedRoles,
        prePrSignal,
      );
    }
  }

  if (freshPrePrSignal) {
    return buildPrePrSignalPayload(
      freshPrePrSignal,
      recentCommit,
      syncedAtIso,
      resolvedRoles,
    );
  }

  if (
    Object.keys(resolvedRoles).length > 0 ||
    prePrSignal?.gateway ||
    prePrSignal?.lastHandoff
  ) {
    const activeRoleStates = Object.values(resolvedRoles).filter(
      (r) => r.stage !== 'idle',
    );
    const activeLoopIds = activeRoleStates
      .map((r) => r.loopId)
      .filter((id): id is string => Boolean(id));
    const leadRole = activeRoleStates[0];
    return attachExtendedTelemetry(
      {
        requirementId: leadRole?.taskId ?? (prePrSignal ? `ISSUE #${prePrSignal.issueNumber}` : DEFAULT_EDGE_WORKFLOW_STATE.requirementId),
        requirementTitle:
          leadRole?.taskTitle ??
          prePrSignal?.task ??
          prePrSignal?.issueTitle ??
          DEFAULT_EDGE_WORKFLOW_STATE.requirementTitle,
        stage: leadRole?.stage === 'review' ? 'pr_review' : leadRole?.stage === 'ci' ? 'qa_ci' : 'dev_dispatch',
        lifecyclePhase: activeRoleStates.length > 0 ? 'working' : 'idle',
        stageLabel: leadRole?.stageLabel ?? STAGE_METADATA.dev_dispatch.label,
        activeDepartment: activeRoleStates.length > 0 ? '多角色协同执行中' : '全员茶歇待机',
        activeRoles: activeLoopIds.length > 0 ? activeLoopIds : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles,
        activeOwners: resolveOwners(activeLoopIds.length > 0 ? activeLoopIds : DEFAULT_EDGE_WORKFLOW_STATE.activeRoles),
        activeTaskSummary: leadRole?.statusText ?? '实时角色与门禁状态已同步',
        broadcast: leadRole
          ? `${ROLE_DISPLAY_NAMES[leadRole.roleId]} · ${leadRole.statusText}（${leadRole.progress}%）`
          : 'Clara 已同步最新门禁与团队状态',
        updatedAt: prePrSignal?.updatedAt ?? syncedAtIso,
        lastSyncedAt: syncedAtIso,
        prNumber: leadRole?.prNumber ?? null,
        runId: null,
        ciStatus: 'idle',
        source: 'live_github',
        recentCommit,
      },
      resolvedRoles,
      prePrSignal,
    );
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

  const nowMs = Date.now();
  const syncedAtIso = new Date(nowMs).toISOString();
  const headers = buildGitHubHeaders(context.env?.GITHUB_TOKEN);

  // Attempt lightweight live GitHub sync first; falls back cleanly when offline or rate-limited
  const [rawPulls, rawActions, rawCommits, prePrSignal] = await Promise.all([
    fetchJsonSafe<RawGitHubPull[]>(WORKFLOW_GITHUB_PULLS_URL, headers),
    fetchJsonSafe<{ workflow_runs?: RawGitHubRun[] }>(
      WORKFLOW_GITHUB_RUNS_URL,
      headers,
    ),
    fetchJsonSafe<RawGitHubCommit[]>(WORKFLOW_GITHUB_COMMITS_URL, headers),
    fetchLatestPrePrSignal(headers, nowMs),
  ]);

  const recentCommit = parseLatestCommit(rawCommits);
  if (
    Array.isArray(rawPulls) ||
    Array.isArray(rawActions?.workflow_runs) ||
    prePrSignal !== null
  ) {
    const livePayload = deriveEdgeWorkflowFromGitHub(
      Array.isArray(rawPulls) ? rawPulls : [],
      Array.isArray(rawActions?.workflow_runs) ? rawActions.workflow_runs : [],
      recentCommit,
      syncedAtIso,
      prePrSignal,
      nowMs,
    );
    if (livePayload) {
      const response = new Response(JSON.stringify(livePayload), {
        status: 200,
        headers: {
          ...API_SECURITY_HEADERS,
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

function noStoreJson(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export function extractBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

interface ValidatedWritePayload {
  stage?: WorkflowSignalWriteStageId;
  summary?: string;
  task?: string;
  requestedBy?: string;
  ttlMinutes: number;
  roles?: Record<string, ExtractedRawRoleInput>;
  handoff?: ExtractedRawHandoffInput;
  gateway?: EdgeGatewayTelemetry;
}

function validateWritePayload(
  raw: unknown,
): { ok: true; value: ValidatedWritePayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  let stage: WorkflowSignalWriteStageId | undefined;
  if (obj.stage !== undefined && obj.stage !== null) {
    if (
      typeof obj.stage !== 'string' ||
      (obj.stage !== 'idle' && !PRE_PR_STAGE_ALLOWLIST.has(obj.stage))
    ) {
      return {
        ok: false,
        error:
          "Invalid 'stage'. Expected one of: intake_translate, pm_analysis, dev_dispatch, idle.",
      };
    }
    stage = obj.stage as WorkflowSignalWriteStageId;
  }

  let summary: string | undefined;
  if (obj.summary !== undefined && obj.summary !== null) {
    if (typeof obj.summary !== 'string') {
      return { ok: false, error: "'summary' must be a string." };
    }
    summary = sanitizeShortText(obj.summary, MAX_SUMMARY_LENGTH);
  }

  let task: string | undefined;
  if (obj.task !== undefined && obj.task !== null) {
    if (typeof obj.task !== 'string') {
      return { ok: false, error: "'task' must be a string." };
    }
    task = sanitizeShortText(obj.task, MAX_TASK_LENGTH);
  }

  let requestedBy: string | undefined;
  if (obj.requestedBy !== undefined && obj.requestedBy !== null) {
    if (typeof obj.requestedBy !== 'string') {
      return { ok: false, error: "'requestedBy' must be a GitHub handle string." };
    }
    const sanitizedHandle = sanitizeGitHubHandle(obj.requestedBy);
    if (!sanitizedHandle) {
      return {
        ok: false,
        error:
          "Invalid 'requestedBy'. Must be a valid GitHub handle (no emails or PII).",
      };
    }
    requestedBy = sanitizedHandle;
  }

  let ttlMinutes = DEFAULT_SIGNAL_TTL_MINUTES;
  if (obj.ttlMinutes !== undefined && obj.ttlMinutes !== null) {
    if (
      typeof obj.ttlMinutes !== 'number' ||
      !Number.isFinite(obj.ttlMinutes) ||
      obj.ttlMinutes <= 0
    ) {
      return {
        ok: false,
        error: "'ttlMinutes' must be a positive finite number.",
      };
    }
    ttlMinutes = normalizeSignalTtlMinutes(obj.ttlMinutes);
  }

  let roles: Record<string, ExtractedRawRoleInput> | undefined;
  if (obj.roles !== undefined && obj.roles !== null) {
    if (typeof obj.roles !== 'object' || Array.isArray(obj.roles)) {
      return { ok: false, error: "'roles' must be a JSON object keyed by role ID." };
    }
    const parsedRoles: Record<string, ExtractedRawRoleInput> = {};
    for (const [key, val] of Object.entries(obj.roles as Record<string, unknown>)) {
      const entry = parseRawRoleEntry(key, val);
      if (!entry) {
        return {
          ok: false,
          error: `Invalid role entry for '${key}'. Expected valid roleId and stage.`,
        };
      }
      parsedRoles[entry.roleId] = entry;
    }
    if (Object.keys(parsedRoles).length > 0) {
      roles = parsedRoles;
    }
  }

  if (obj.roleId !== undefined && obj.roleId !== null) {
    if (typeof obj.roleId !== 'string') {
      return { ok: false, error: "'roleId' must be a string." };
    }
    const single = parseRawRoleEntry(obj.roleId, obj);
    if (!single) {
      return {
        ok: false,
        error: "Invalid single-role payload. Expected valid 'roleId' and 'roleStage'/'stage'.",
      };
    }
    roles = { ...(roles ?? {}), [single.roleId]: single };
  }

  let handoff: ExtractedRawHandoffInput | undefined;
  if (obj.handoff !== undefined && obj.handoff !== null) {
    handoff = parseRawHandoff(obj.handoff);
    if (!handoff) {
      return {
        ok: false,
        error: "Invalid 'handoff'. Expected distinct valid 'from' and 'to' role IDs.",
      };
    }
  } else if (obj.from !== undefined && obj.to !== undefined) {
    handoff = parseRawHandoff(obj);
    if (!handoff) {
      return {
        ok: false,
        error: "Invalid handoff 'from'/'to'. Expected distinct valid role IDs.",
      };
    }
  }

  let gateway: EdgeGatewayTelemetry | undefined;
  if (obj.gateway !== undefined && obj.gateway !== null) {
    gateway = parseRawGateway(obj.gateway);
    if (!gateway) {
      return {
        ok: false,
        error: "Invalid 'gateway'. Expected wcag, security, and/or loops telemetry.",
      };
    }
  }

  if (!stage && !roles && !handoff && !gateway) {
    return {
      ok: false,
      error:
        "Payload must specify 'stage', 'roles'/'roleId', 'handoff', or 'gateway'.",
    };
  }

  return {
    ok: true,
    value: {
      ...(stage ? { stage } : {}),
      summary,
      task,
      requestedBy,
      ttlMinutes,
      ...(roles ? { roles } : {}),
      ...(handoff ? { handoff } : {}),
      ...(gateway ? { gateway } : {}),
    },
  };
}

function buildSignalIssueBody(signalJson: Record<string, unknown>): string {
  return [
    'Automated pre-PR live workflow signal for `Clara-rgb-bit/sloop`.',
    '',
    '```json',
    JSON.stringify(signalJson, null, 2),
    '```',
  ].join('\n');
}

function buildPreservedSignalLabels(issue: RawGitHubIssue): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(issue.labels)) {
    for (const label of issue.labels) {
      const name =
        typeof label === 'string'
          ? label.trim()
          : label &&
              typeof label === 'object' &&
              typeof (label as RawGitHubIssueLabel).name === 'string'
            ? ((label as RawGitHubIssueLabel).name as string).trim()
            : '';
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        labels.push(name);
      }
    }
  }
  if (!seen.has(WORKFLOW_SIGNAL_LABEL)) {
    labels.push(WORKFLOW_SIGNAL_LABEL);
  }
  return labels;
}

async function findOpenSignalIssue(
  headers: Record<string, string>,
): Promise<RawGitHubIssue | null> {
  const labeled = await fetchJsonSafe<RawGitHubIssue[]>(
    WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
    headers,
  );
  const matched = selectSignalIssue(labeled, false);
  if (matched && hasSignalLabel(matched)) return matched;
  if (Array.isArray(labeled) && labeled.length === 0) {
    const fallback = await fetchJsonSafe<RawGitHubIssue[]>(
      WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
      headers,
    );
    const fallbackMatched = selectSignalIssue(fallback, true);
    if (fallbackMatched && hasSignalLabel(fallbackMatched)) {
      return fallbackMatched;
    }
  }
  return null;
}

export async function onRequestPost(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const secret = context.env?.WORKFLOW_SIGNAL_SECRET?.trim();
  const githubToken = context.env?.GITHUB_TOKEN?.trim();

  if (!secret || !githubToken) {
    return noStoreJson(
      {
        error: 'service_unavailable',
        message:
          'Workflow signal write endpoint is not configured (WORKFLOW_SIGNAL_SECRET and GITHUB_TOKEN are required).',
      },
      503,
    );
  }

  const bearer = extractBearerToken(
    context.request.headers.get('Authorization'),
  );
  if (!bearer || !timingSafeEqualString(bearer, secret)) {
    return noStoreJson(
      {
        error: 'unauthorized',
        message: 'Missing or invalid Bearer token.',
      },
      401,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await context.request.json();
  } catch {
    return noStoreJson(
      {
        error: 'invalid_json',
        message: 'Request body must be valid JSON.',
      },
      400,
    );
  }

  const validation = validateWritePayload(rawBody);
  if (!validation.ok) {
    return noStoreJson(
      {
        error: 'invalid_payload',
        message: validation.error,
      },
      400,
    );
  }

  const payload = validation.value;
  const nowIso = new Date().toISOString();
  const ghHeaders = {
    ...buildGitHubHeaders(githubToken),
    'Content-Type': 'application/json',
  };

  const existingIssue = await findOpenSignalIssue(ghHeaders);
  const cache = getDefaultEdgeCache();
  const cacheKey = buildCanonicalCacheKey(context.request.url);
  const invalidateCache = () => {
    if (!cache || typeof cache.delete !== 'function') return;
    try {
      context.waitUntil(cache.delete(cacheKey));
    } catch {
      // Ignore cache invalidation errors
    }
  };

  if (
    payload.stage === 'idle' &&
    !payload.roles &&
    !payload.handoff &&
    !payload.gateway
  ) {
    if (!existingIssue || typeof existingIssue.number !== 'number') {
      invalidateCache();
      return noStoreJson(
        {
          ok: true,
          action: 'noop',
          stage: 'idle',
          issueNumber: null,
        },
        200,
      );
    }

    try {
      const signal = createAbortSignal(8000);
      const patchRes = await fetch(
        `${GITHUB_API_BASE}/issues/${existingIssue.number}`,
        {
          method: 'PATCH',
          headers: ghHeaders,
          body: JSON.stringify({
            state: 'closed',
            labels: buildPreservedSignalLabels(existingIssue),
            body: buildSignalIssueBody({
              stage: 'idle',
              updatedAt: nowIso,
            }),
          }),
          ...(signal ? { signal } : {}),
        },
      );
      if (!patchRes.ok) {
        return noStoreJson(
          {
            error: 'upstream_error',
            message: 'Failed to close workflow-signal GitHub issue.',
          },
          502,
        );
      }
      invalidateCache();
      return noStoreJson(
        {
          ok: true,
          action: 'closed',
          stage: 'idle',
          issueNumber: existingIssue.number,
        },
        200,
      );
    } catch {
      return noStoreJson(
        {
          error: 'upstream_error',
          message: 'Network error closing workflow-signal GitHub issue.',
        },
        502,
      );
    }
  }

  const nowMs = Date.parse(nowIso) || Date.now();
  const existingParsed = existingIssue
    ? resolveSignalFromIssueAndComments(existingIssue, null, nowMs)
    : null;

  let mergedRoles: Record<string, EdgeRoleTaskState> = {
    ...(existingParsed?.roles ?? {}),
  };

  if (payload.roles) {
    for (const roleInput of Object.values(payload.roles)) {
      mergedRoles[roleInput.roleId] = buildRoleTaskState(
        roleInput,
        nowIso,
        nowMs,
        payload.ttlMinutes,
      );
    }
  }

  let handoffEvent: EdgeWorkflowHandoffEvent | undefined;
  if (payload.handoff) {
    const transitioned = applyHandoffTransition(
      mergedRoles,
      payload.handoff,
      nowIso,
      payload.handoff.ttlMinutes ?? payload.ttlMinutes,
    );
    mergedRoles = transitioned.roles;
    handoffEvent = transitioned.handoffEvent;
  }

  const mergedGateway = payload.gateway
    ? mergeGatewayTelemetry(existingParsed?.gateway ?? null, payload.gateway, nowIso)
    : existingParsed?.gateway ?? undefined;

  const effectiveStage =
    payload.stage && payload.stage !== 'idle'
      ? payload.stage
      : existingParsed?.stage;

  const signalRecord: Record<string, unknown> = {
    ...(effectiveStage ? { stage: effectiveStage } : {}),
    ...(payload.summary
      ? { summary: payload.summary }
      : existingParsed?.summary
        ? { summary: existingParsed.summary }
        : {}),
    ...(payload.task
      ? { task: payload.task }
      : existingParsed?.task
        ? { task: existingParsed.task }
        : {}),
    ...(payload.requestedBy
      ? { requestedBy: payload.requestedBy }
      : existingParsed?.requestedBy
        ? { requestedBy: existingParsed.requestedBy }
        : {}),
    updatedAt: nowIso,
    ttlMinutes: payload.ttlMinutes,
    ...(Object.keys(mergedRoles).length > 0 ? { roles: mergedRoles } : {}),
    ...(handoffEvent ? { handoff: handoffEvent } : {}),
    ...(mergedGateway ? { gateway: mergedGateway } : {}),
  };
  const fallbackTitleSegment = effectiveStage
    ? STAGE_METADATA[effectiveStage].label
    : handoffEvent
      ? `${ROLE_DISPLAY_NAMES[handoffEvent.from]} → ${ROLE_DISPLAY_NAMES[handoffEvent.to]}`
      : mergedGateway
        ? 'Gateway Telemetry Sync'
        : 'Role Task Sync';
  const issueTitle = `${WORKFLOW_SIGNAL_TITLE_PREFIX} ${payload.task || payload.summary || fallbackTitleSegment}`;
  const issueBody = buildSignalIssueBody(signalRecord);

  try {
    const signal = createAbortSignal(8000);
    if (existingIssue && typeof existingIssue.number === 'number') {
      const patchRes = await fetch(
        `${GITHUB_API_BASE}/issues/${existingIssue.number}`,
        {
          method: 'PATCH',
          headers: ghHeaders,
          body: JSON.stringify({
            title: issueTitle,
            body: issueBody,
            state: 'open',
            labels: buildPreservedSignalLabels(existingIssue),
          }),
          ...(signal ? { signal } : {}),
        },
      );
      if (!patchRes.ok) {
        return noStoreJson(
          {
            error: 'upstream_error',
            message: 'Failed to update workflow-signal GitHub issue.',
          },
          502,
        );
      }
      invalidateCache();
      return noStoreJson(
        {
          ok: true,
          action: 'updated',
          issueNumber: existingIssue.number,
          signal: signalRecord,
        },
        200,
      );
    }

    const createRes = await fetch(`${GITHUB_API_BASE}/issues`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels: [WORKFLOW_SIGNAL_LABEL],
      }),
      ...(signal ? { signal } : {}),
    });
    if (!createRes.ok) {
      return noStoreJson(
        {
          error: 'upstream_error',
          message: 'Failed to create workflow-signal GitHub issue.',
        },
        502,
      );
    }
    const created = (await createRes.json()) as RawGitHubIssue;
    invalidateCache();
    return noStoreJson(
      {
        ok: true,
        action: 'created',
        issueNumber: typeof created.number === 'number' ? created.number : null,
        signal: signalRecord,
      },
      201,
    );
  } catch {
    return noStoreJson(
      {
        error: 'upstream_error',
        message: 'Network error upserting workflow-signal GitHub issue.',
      },
      502,
    );
  }
}
