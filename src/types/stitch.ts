import type { CiFailureSummary } from '../../shared/ciFailureSummary';

export type { CiFailureSummary };

export type RoleGroup = 'coordinator' | 'management' | 'specialized';

export type AutonomyLevel =
  | 'CREATE_SUGGESTIONS'
  | 'CREATE_ASSETS'
  | 'SUBMIT_ASSETS';

export type HealthScore = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export interface LoopMetric {
  label: string;
  value: string;
  trend?: 'up' | 'down' | 'neutral';
}

export interface LoopAgent {
  id: string;
  employeeCode?: string;
  name: string;
  shortName: string;
  roleGroup: RoleGroup;
  responsibility: string;
  autonomyLevel: AutonomyLevel;
  healthScore: HealthScore;
  active: boolean;
  accentColor: 'cyan' | 'violet' | 'emerald' | 'amber';
  metrics: LoopMetric[];
}

export type KanbanStage =
  | 'discovery'
  | 'solutions'
  | 'coding'
  | 'review_qa'
  | 'done';

export type Priority = 'P0' | 'P1' | 'P2' | 'P3';

export type Altitude = 'HIGH' | 'MEDIUM' | 'LOW';

export type CodingTaskStatus = 'queued' | 'running' | 'completed' | 'failed';

export type PRStatus =
  | 'draft'
  | 'open'
  | 'changes_requested'
  | 'merged'
  | 'closed';

export type CICheckStatus = 'passed' | 'running' | 'failed' | 'pending';

export interface CICheckItem {
  name: string;
  status: CICheckStatus;
  duration: string;
  failureSummary?: CiFailureSummary | null;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  lineNumber: number;
  content: string;
}

export interface PRDiffPreview {
  filePath: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface CodingPipeline {
  codingTaskId: string;
  codingStatus: CodingTaskStatus;
  branch: string;
  prNumber?: number;
  prTitle?: string;
  prUrl?: string;
  prStatus?: PRStatus;
  checks: CICheckItem[];
  diffPreview?: PRDiffPreview;
}

export interface KanbanTask {
  id: string;
  title: string;
  description: string;
  stage: KanbanStage;
  priority: Priority;
  altitude: Altitude;
  loopId: string;
  insightSummary: string;
  solutionProposal?: string;
  progress?: number;
  updatedAt: string;
  isLocalDraft?: boolean;
  pipeline?: CodingPipeline;
}

export interface TaskFilters {
  loopId: string | 'ALL';
  roleGroup: RoleGroup | 'ALL';
  stage: KanbanStage | 'ALL';
  priority: Priority | 'ALL';
  search: string;
}
