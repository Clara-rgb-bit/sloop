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

export interface CloudflareCacheStorage {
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

export interface RawGitHubPull {
  number?: unknown;
  title?: unknown;
  state?: unknown;
  draft?: unknown;
  merged_at?: unknown;
  updated_at?: unknown;
  head?: {
    ref?: unknown;
    repo?: { full_name?: unknown } | null;
  };
  user?: { login?: unknown };
  author_association?: unknown;
}

export interface RawGitHubRun {
  id?: unknown;
  name?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_branch?: unknown;
  updated_at?: unknown;
}

export interface RawGitHubCommit {
  sha?: unknown;
  commit?: {
    message?: unknown;
    author?: { name?: unknown; date?: unknown };
  };
  author?: { login?: unknown };
}

export interface RawGitHubIssueLabel {
  name?: unknown;
}

export interface RawGitHubIssue {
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

export interface RawGitHubIssueComment {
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

export interface ExtractedRawRoleInput {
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

export interface ExtractedRawHandoffInput {
  from: EdgeCanonicalRoleId;
  to: EdgeCanonicalRoleId;
  taskId?: string;
  taskTitle?: string;
  statusText?: string;
  prNumber?: number | null;
  updatedAt?: string;
  ttlMinutes?: number;
}

export interface ExtractedRawSignal {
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

export interface ValidatedWritePayload {
  stage?: WorkflowSignalWriteStageId;
  summary?: string;
  task?: string;
  requestedBy?: string;
  ttlMinutes: number;
  roles?: Record<string, ExtractedRawRoleInput>;
  handoff?: ExtractedRawHandoffInput;
  gateway?: EdgeGatewayTelemetry;
}

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const WORKFLOW_GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&per_page=10`;
export const WORKFLOW_GITHUB_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const WORKFLOW_GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=1`;
export const WORKFLOW_SIGNAL_LABEL = 'workflow-signal';
export const WORKFLOW_SIGNAL_TITLE_PREFIX = '[workflow-signal]';
export const WORKFLOW_GITHUB_SIGNAL_ISSUES_URL = `${GITHUB_API_BASE}/issues?state=open&labels=${WORKFLOW_SIGNAL_LABEL}&sort=updated&direction=desc&per_page=5`;
export const WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL = `${GITHUB_API_BASE}/issues?state=open&sort=updated&direction=desc&per_page=10`;

export const DEFAULT_SIGNAL_TTL_MINUTES = 30;
export const MAX_SIGNAL_TTL_MINUTES = 120;
export const MAX_CLOCK_SKEW_MS = 60_000;
export const MAX_SUMMARY_LENGTH = 140;
export const MAX_TASK_LENGTH = 120;
export const TRUSTED_AUTHOR_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
]);
export const TRUSTED_AUTHOR_LOGINS: ReadonlySet<string> = new Set([
  GITHUB_REPO.split('/')[0].toLowerCase(),
]);
export const PRE_PR_STAGE_ALLOWLIST: ReadonlySet<string> = new Set<PrePrWorkflowStageId>([
  'intake_translate',
  'pm_analysis',
  'dev_dispatch',
]);
export const GITHUB_HANDLE_PATTERN =
  /^@?[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
export const MERGED_PR_COMPLETION_WINDOW_MS = 15 * 60_000;
