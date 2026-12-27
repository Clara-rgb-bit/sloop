/**
 * Canonical, runtime-agnostic workflow types and stage metadata shared between
 * Cloudflare Pages Functions (`functions/api/workflow.ts`, `_workflow/*`) and
 * the Vite React frontend (`src/types/workflow.ts`, `src/services/workflowState.ts`).
 *
 * IMPORTANT: Strictly ES2022 with zero DOM, React, or Worker globals so both
 * `tsconfig.app.json` and `tsconfig.functions.json` compile cleanly.
 */

export type WorkflowStageId =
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

export type WorkflowLifecyclePhase =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export type WorkflowCiStatus = 'passing' | 'running' | 'failing' | 'idle';

export type WorkflowStateSource =
  | 'live_github'
  | 'edge_asset'
  | 'default_fallback';

export interface WorkflowOwnerSummary {
  loopId: string;
  name: string;
  department: string;
  roleTitle: string;
}

export interface WorkflowCommitSummary {
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface WorkflowSignalMeta {
  issueNumber: number;
  task?: string;
  summary?: string;
  requestedBy?: string;
  ttlMinutes: number;
  expiresAt: string;
}

export type CanonicalRoleId =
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

export type RoleTaskStage =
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

export interface RoleTaskState {
  roleId: CanonicalRoleId;
  loopId?: string;
  taskId?: string;
  taskTitle?: string;
  stage: RoleTaskStage;
  stageLabel: string;
  progress: number;
  statusText: string;
  from?: CanonicalRoleId | null;
  prNumber?: number | null;
  updatedAt: string;
  ttlMinutes: number;
  expiresAt: string;
}

export interface WorkflowHandoffEvent {
  from: CanonicalRoleId;
  to: CanonicalRoleId;
  taskId?: string;
  taskTitle?: string;
  prNumber?: number | null;
  statusText?: string;
  updatedAt: string;
}

export type GatewayCheckStatus = 'pass' | 'warn' | 'fail' | 'pending';

export interface WorkflowGatewayWcag {
  status: GatewayCheckStatus;
  complianceRate?: number;
  summary?: string;
  updatedAt?: string;
}

export interface WorkflowGatewaySecurity {
  status: GatewayCheckStatus;
  highVulnCount?: number;
  criticalVulnCount?: number;
  blockingAlerts?: number;
  summary?: string;
  updatedAt?: string;
}

export interface WorkflowGatewayLoopStatus {
  status: GatewayCheckStatus;
  value: string;
  updatedAt?: string;
}

export interface WorkflowGatewayTelemetry {
  wcag?: WorkflowGatewayWcag;
  security?: WorkflowGatewaySecurity;
  loops?: Record<string, WorkflowGatewayLoopStatus>;
  updatedAt: string;
}

export type QueuedTaskPriority = 'P0' | 'P1' | 'P2' | 'P3';

export interface QueuedTaskItem {
  id?: string;
  title: string;
  role?: string;
  priority: QueuedTaskPriority;
  status: string;
}

export interface WorkflowStatePayload {
  requirementId: string;
  requirementTitle: string;
  stage: WorkflowStageId;
  lifecyclePhase: WorkflowLifecyclePhase;
  stageLabel: string;
  activeDepartment: string;
  activeRoles: string[];
  activeOwners: WorkflowOwnerSummary[];
  activeTaskSummary: string;
  broadcast: string;
  updatedAt: string;
  lastSyncedAt: string;
  prNumber: number | null;
  runId: number | null;
  ciStatus: WorkflowCiStatus;
  source: WorkflowStateSource;
  recentCommit: WorkflowCommitSummary | null;
  signalMeta?: WorkflowSignalMeta | null;
  roles?: Record<string, RoleTaskState>;
  lastHandoff?: WorkflowHandoffEvent | null;
  gateway?: WorkflowGatewayTelemetry | null;
  queuedTasks?: QueuedTaskItem[];
}

export interface WorkflowStageMetadata {
  label: string;
  defaultDepartment: string;
  lifecyclePhase: WorkflowLifecyclePhase;
}

export const STAGE_METADATA: Record<WorkflowStageId, WorkflowStageMetadata> = {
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
