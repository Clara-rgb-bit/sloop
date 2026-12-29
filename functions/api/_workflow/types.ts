import type {
  CanonicalRoleId,
  GatewayCheckStatus,
  PrePrWorkflowStageId,
  QueuedTaskItem,
  QueuedTaskPriority,
  RoleTaskStage,
  RoleTaskState,
  WorkflowCiStatus,
  WorkflowCommitSummary,
  WorkflowGatewayLoopStatus,
  WorkflowGatewaySecurity,
  WorkflowGatewayTelemetry,
  WorkflowGatewayWcag,
  WorkflowHandoffEvent,
  WorkflowLifecyclePhase,
  WorkflowOwnerSummary,
  WorkflowSignalMeta,
  WorkflowSignalWriteStageId,
  WorkflowStageId,
  WorkflowStatePayload,
} from '../../../shared/workflowContracts';

export interface WorkflowEnv {
  GITHUB_TOKEN?: string;
  WORKFLOW_SIGNAL_SECRET?: string;
  TASK_DISPATCH_SECRET?: string;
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

export type EdgeWorkflowStageId = WorkflowStageId;
export type { PrePrWorkflowStageId, WorkflowSignalWriteStageId };
export type EdgeLifecyclePhase = WorkflowLifecyclePhase;
export type EdgeCiStatus = WorkflowCiStatus;
export type EdgeWorkflowOwner = WorkflowOwnerSummary;
export type EdgeWorkflowCommit = WorkflowCommitSummary;
export type EdgeWorkflowSignalMeta = WorkflowSignalMeta;
export type EdgeCanonicalRoleId = CanonicalRoleId;
export type EdgeRoleTaskStage = RoleTaskStage;
export type EdgeRoleTaskState = RoleTaskState;
export type EdgeWorkflowHandoffEvent = WorkflowHandoffEvent;
export type EdgeGatewayCheckStatus = GatewayCheckStatus;
export type EdgeGatewayWcag = WorkflowGatewayWcag;
export type EdgeGatewaySecurity = WorkflowGatewaySecurity;
export type EdgeGatewayLoopStatus = WorkflowGatewayLoopStatus;
export type EdgeGatewayTelemetry = WorkflowGatewayTelemetry;
export type EdgeQueuedTaskPriority = QueuedTaskPriority;
export type EdgeQueuedTaskItem = QueuedTaskItem;
export type EdgeWorkflowStatePayload = WorkflowStatePayload;

export interface RawGitHubPull {
  number?: unknown;
  title?: unknown;
  state?: unknown;
  draft?: unknown;
  merged_at?: unknown;
  updated_at?: unknown;
  head?: {
    ref?: unknown;
    sha?: unknown;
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
  head_sha?: unknown;
  head_repository?: { full_name?: unknown } | null;
  event?: unknown;
  actor?: { login?: unknown } | null;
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
  locked?: unknown;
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
  taskId?: string;
  task?: string;
  requestedBy?: string;
  updatedAt: string;
  updatedAtMs: number;
  ttlMinutes: number;
  expiresAt: string;
  roles?: Record<string, EdgeRoleTaskState>;
  lastHandoff?: EdgeWorkflowHandoffEvent | null;
  gateway?: EdgeGatewayTelemetry | null;
  queuedTasks?: EdgeQueuedTaskItem[];
  queuedTasksExplicitlyCleared?: boolean;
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
  taskId?: string;
  task?: string;
  requestedBy?: string;
  updatedAt?: string;
  ttlMinutes?: number;
  roles?: Record<string, ExtractedRawRoleInput>;
  handoff?: ExtractedRawHandoffInput;
  gateway?: EdgeGatewayTelemetry;
  queuedTasks?: EdgeQueuedTaskItem[];
}

export interface ValidatedWritePayload {
  stage?: WorkflowSignalWriteStageId;
  summary?: string;
  taskId?: string;
  task?: string;
  requestedBy?: string;
  ttlMinutes: number;
  roles?: Record<string, ExtractedRawRoleInput>;
  handoff?: ExtractedRawHandoffInput;
  gateway?: EdgeGatewayTelemetry;
  queuedTasks?: EdgeQueuedTaskItem[];
}

export const GITHUB_REPO = 'Clara-rgb-bit/sloop';
const GITHUB_REPO_OWNER = GITHUB_REPO.split('/')[0];
export const GITHUB_API_BASE = `https://api.github.com/repos/${GITHUB_REPO}`;
export const WORKFLOW_GITHUB_PULLS_URL = `${GITHUB_API_BASE}/pulls?state=all&sort=updated&direction=desc&per_page=20`;
export const WORKFLOW_GITHUB_RUNS_URL = `${GITHUB_API_BASE}/actions/runs?per_page=10`;
export const WORKFLOW_GITHUB_COMMITS_URL = `${GITHUB_API_BASE}/commits?per_page=1`;
export const WORKFLOW_SIGNAL_LABEL = 'workflow-signal';
export const STITCH_TASK_LABEL = 'stitch-task';
export const WORKFLOW_SIGNAL_TITLE_PREFIX = '[workflow-signal]';
export const WORKFLOW_GITHUB_SIGNAL_ISSUES_URL = `${GITHUB_API_BASE}/issues?state=open&labels=${WORKFLOW_SIGNAL_LABEL}&sort=updated&direction=desc&per_page=5`;
export const WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL = `${GITHUB_API_BASE}/issues?state=open&creator=${GITHUB_REPO_OWNER}&sort=updated&direction=desc&per_page=10`;
export const WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL = `${GITHUB_API_BASE}/issues?state=closed&labels=${WORKFLOW_SIGNAL_LABEL}&creator=${GITHUB_REPO_OWNER}&sort=updated&direction=desc&per_page=10`;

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
