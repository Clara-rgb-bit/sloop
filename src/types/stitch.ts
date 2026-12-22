export type RoleGroup = 'coordinator' | 'management' | 'execution' | 'specialized';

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
  name: string;
  roleGroup: RoleGroup;
  responsibility: string;
  autonomyLevel: AutonomyLevel;
  healthScore: HealthScore;
  active: boolean;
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

export type PRStatus = 'draft' | 'open' | 'changes_requested' | 'merged';

export type CICheckStatus = 'passed' | 'running' | 'failed' | 'pending';

export interface CICheckItem {
  name: string;
  status: CICheckStatus;
  duration: string;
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
  updatedAt: string;
  pipeline?: CodingPipeline;
}

export interface TaskFilters {
  loopId: string | 'ALL';
  roleGroup: RoleGroup | 'ALL';
  priority: Priority | 'ALL';
  search: string;
}
