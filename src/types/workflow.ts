export type WorkflowStageId =
  | 'intake_translate'
  | 'pm_analysis'
  | 'dev_dispatch'
  | 'pr_review'
  | 'qa_ci'
  | 'gate_audit'
  | 'deploy_release';

export type WorkflowLifecyclePhase =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export type WorkflowCiStatus = 'passing' | 'running' | 'failing' | 'idle';

export type WorkflowDriveMode =
  | 'live_github'
  | 'workflow_state'
  | 'task_driven'
  | 'replay';

export type CollaboratorPresence = 'hidden' | 'active' | 'exiting';

export interface CharacterCoordinate {
  /** Horizontal percentage within the unified 2.5D room (0–100) */
  x: number;
  /** Vertical percentage within the unified 2.5D room (0–100) */
  y: number;
}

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

export interface WorkflowStateSnapshot {
  requirementId: string;
  requirementTitle: string;
  stage: WorkflowStageId;
  activeRoles: string[];
  broadcast: string;
  updatedAt: string;
  prNumber: number | null;
  runId: number | null;
  lifecyclePhase?: WorkflowLifecyclePhase;
  stageLabel?: string;
  activeDepartment?: string;
  activeOwners?: WorkflowOwnerSummary[];
  activeTaskSummary?: string;
  lastSyncedAt?: string;
  ciStatus?: WorkflowCiStatus;
  source?: 'live_github' | 'edge_asset' | 'default_fallback';
  recentCommit?: WorkflowCommitSummary | null;
  signalMeta?: WorkflowSignalMeta | null;
  roles?: Record<string, RoleTaskState>;
  lastHandoff?: WorkflowHandoffEvent | null;
  gateway?: WorkflowGatewayTelemetry | null;
}

export interface ResolvedWorkflowState extends WorkflowStateSnapshot {
  mode: WorkflowDriveMode;
  stageIndex: number;
  lifecyclePhase: WorkflowLifecyclePhase;
  stageLabel: string;
  activeDepartment: string;
  activeOwners: WorkflowOwnerSummary[];
  activeTaskSummary: string;
  lastSyncedAt: string;
  ciStatus: WorkflowCiStatus;
}

export interface WorkflowStageDefinition {
  id: WorkflowStageId;
  stepNumber: number;
  label: string;
  shortLabel: string;
  handoffLabel: string;
  focusAreaLabel: string;
  defaultBroadcast: string;
  activeRoles: string[];
  collaboratorPresence: CollaboratorPresence;
  activeTempIds: string[];
  handoffArc?: {
    from: CharacterCoordinate;
    to: CharacterCoordinate;
    artifactType: 'crystal' | 'spec' | 'pr_cube' | 'ci_pulse' | 'deploy_beam';
    label: string;
    accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  };
}
