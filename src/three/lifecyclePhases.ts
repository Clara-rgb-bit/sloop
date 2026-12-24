import type { WorkflowStageId } from '../types/workflow';
import type { OfficeActivityMode } from './socialBreakMode';

export type LifecyclePhaseId =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export interface LifecyclePhaseDefinition {
  id: LifecyclePhaseId;
  stepNumber: number;
  label: string;
  enLabel: string;
  subtitle: string;
  /** Workflow stage jumped to when user clicks this lifecycle phase pill (null for idle/break) */
  targetStage: WorkflowStageId | null;
  /** Ordered underlying WorkflowStageId sub-steps exposed by this phase */
  childStages: WorkflowStageId[];
}

/**
 * The 5 human-readable end-to-end lifecycle phases mapped cleanly onto the 7 granular workflow stages + Break Mode.
 */
export const LIFECYCLE_PHASES: LifecyclePhaseDefinition[] = [
  {
    id: 'intake',
    stepNumber: 1,
    label: '派活',
    enLabel: 'Intake',
    subtitle: 'Clara 交接需求并与产品、研发在会议室对齐规格',
    targetStage: 'intake_translate',
    childStages: ['intake_translate', 'pm_analysis'],
  },
  {
    id: 'dispatch',
    stepNumber: 2,
    label: '分发',
    enLabel: 'Dispatch',
    subtitle: '研发主管错峰派发任务，成员依次响应就位',
    targetStage: 'dev_dispatch',
    childStages: ['dev_dispatch'],
  },
  {
    id: 'working',
    stepNumber: 3,
    label: '工作',
    enLabel: 'Working',
    subtitle: '工位协同编码、会议室 PR 对齐、CI 验证与门禁巡检',
    targetStage: 'pr_review',
    childStages: ['pr_review', 'qa_ci', 'gate_audit'],
  },
  {
    id: 'release',
    stepNumber: 4,
    label: '上线',
    enLabel: 'Release',
    subtitle: '会议室发布对齐后部署上线，全员收尾微庆祝',
    targetStage: 'deploy_release',
    childStages: ['deploy_release'],
  },
  {
    id: 'idle',
    stepNumber: 5,
    label: '待机',
    enLabel: 'Idle',
    subtitle: '错峰离座进入茶歇与会议室闲聊社交',
    targetStage: null,
    childStages: [],
  },
];

export function getLifecyclePhaseById(
  phaseId: LifecyclePhaseId,
): LifecyclePhaseDefinition {
  return (
    LIFECYCLE_PHASES.find((phase) => phase.id === phaseId) ?? LIFECYCLE_PHASES[0]
  );
}

/**
 * Maps the current granular workflow stage and office activity mode to one of the 5 lifecycle phases.
 */
export function resolveLifecyclePhase(
  stage: WorkflowStageId,
  activityMode: OfficeActivityMode,
): LifecyclePhaseId {
  if (activityMode === 'break') {
    return 'idle';
  }
  switch (stage) {
    case 'intake_translate':
    case 'pm_analysis':
      return 'intake';
    case 'dev_dispatch':
      return 'dispatch';
    case 'pr_review':
    case 'qa_ci':
    case 'gate_audit':
      return 'working';
    case 'deploy_release':
      return 'release';
  }
}
