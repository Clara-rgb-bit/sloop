import type { WorkflowStageId } from '../types/workflow';
import { pickFromShuffleBag } from './dialogueSelector';
import type { OfficeActivityMode } from './socialBreakMode';

export type LifecyclePhaseId =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'idle';

export type LifecycleTransitionKind =
  | 'intake'
  | 'dispatch'
  | 'working'
  | 'release'
  | 'release_to_idle'
  | 'idle_to_intake'
  | 'steady';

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
 * Duration of the "上线 (Release / Live)" wrap-up celebration beat before smoothly
 * transitioning characters (with staggered timing) into "待机 (Idle / Social Break Mode)".
 */
export const RELEASE_WRAPUP_DURATION_MS = 4200;

/**
 * Roles that gather inside the glass meeting room around the conference table
 * (facing the live `meetingTv` board) during key alignment workflow stages.
 */
export const MEETING_ROOM_STAGE_ROLES: Partial<Record<WorkflowStageId, string[]>> = {
  pm_analysis: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
  pr_review: ['nOMWV1Hacco', 'bJ12_be9kYk', 'KLtMgzvhtP8'],
  deploy_release: ['nOMWV1Hacco', 'bJ12_be9kYk', 'KLtMgzvhtP8'],
};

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

export function getLifecyclePhaseIndex(phase: LifecyclePhaseId): number {
  const idx = LIFECYCLE_PHASES.findIndex((p) => p.id === phase);
  return idx === -1 ? 0 : idx;
}

/**
 * Classifies a lifecycle phase transition so the 3D character controller can apply
 * natural, role-ordered staggered reaction delays (错峰接力) rather than robotic unison starts.
 */
export function classifyLifecycleTransition(
  prevPhase: LifecyclePhaseId,
  nextPhase: LifecyclePhaseId,
): LifecycleTransitionKind {
  if (prevPhase === nextPhase) return 'steady';
  if (prevPhase === 'idle' && nextPhase !== 'idle') return 'idle_to_intake';
  if (nextPhase === 'idle') return 'release_to_idle';
  if (nextPhase === 'dispatch') return 'dispatch';
  if (nextPhase === 'intake') return 'intake';
  if (nextPhase === 'release') return 'release';
  return 'working';
}

/**
 * Ordered reaction rosters for each transition type.
 * Index 0 is the initiator (0ms delay); subsequent roles respond with staggered
 * 180–420ms human reaction intervals so no two teammates snap on the exact same frame.
 */
const DISPATCH_ORDER = [
  'bJ12_be9kYk', // Dev Lead initiates dispatch (0ms)
  'nOMWV1Hacco', // Clara acknowledges (+200ms)
  'temp-dev-engineer', // Dev Eng reacts (+400ms)
  'KLtMgzvhtP8', // Test Lead reacts (+620ms)
  'temp-test-engineer', // Test Eng reacts (+840ms)
  'temp-ops-engineer', // Ops Eng reacts (+1060ms)
  'yEfP99g5IZw', // PM returns to command wall (+1260ms)
  '5lVbOYZ1IK4', // Artist (+1400ms)
  'Up1trh_F8Hw', // A11y (+1560ms)
  '6q03Q_Kh-H4', // Perf (+1620ms)
  'Z5RnqIOqgY4', // Security (+1800ms)
];

const RELEASE_TO_IDLE_ORDER = [
  'nOMWV1Hacco', // Clara wraps up & heads to lounge first (0ms)
  'bJ12_be9kYk', // Dev Lead stands up (+240ms)
  'yEfP99g5IZw', // PM heads to whiteboard chat (+480ms)
  'KLtMgzvhtP8', // Test Lead joins PM (+720ms)
  'temp-dev-engineer', // Dev Eng stands up from desk (+960ms)
  '6q03Q_Kh-H4', // Perf heads to pantry (+1200ms)
  'temp-ops-engineer', // Ops Eng leaves server bay (+1440ms)
  'Z5RnqIOqgY4', // Security strolls over (+1680ms)
  'temp-test-engineer', // Test Eng stretches & strolls (+1920ms)
  '5lVbOYZ1IK4', // Artist wraps up at creative desk (+2160ms)
  'Up1trh_F8Hw', // A11y wraps up at desk (+2400ms)
];

const IDLE_TO_INTAKE_ORDER = [
  'nOMWV1Hacco', // Clara responds immediately to new request (0ms)
  'yEfP99g5IZw', // PM finishes coffee & walks to whiteboard (+210ms)
  'bJ12_be9kYk', // Dev Lead heads back to workstation island (+420ms)
  'KLtMgzvhtP8', // Test Lead (+640ms)
  'temp-dev-engineer', // Dev Eng (+860ms)
  'temp-test-engineer', // Test Eng (+1080ms)
  'temp-ops-engineer', // Ops Eng (+1300ms)
  '6q03Q_Kh-H4', // Perf (+1520ms)
  'Z5RnqIOqgY4', // Security (+1740ms)
  '5lVbOYZ1IK4', // Artist (+1940ms)
  'Up1trh_F8Hw', // A11y (+2140ms)
];

const INTAKE_ORDER = [
  'nOMWV1Hacco', // Clara walks to PM immediately (0ms)
  'yEfP99g5IZw', // PM turns to greet Clara (+180ms)
  'bJ12_be9kYk', // Dev Lead (+380ms)
  'KLtMgzvhtP8', // Test Lead (+580ms)
  'temp-dev-engineer',
  'temp-test-engineer',
  'temp-ops-engineer',
  '5lVbOYZ1IK4',
  'Up1trh_F8Hw',
  '6q03Q_Kh-H4',
  'Z5RnqIOqgY4',
];

function normalizeCharId(id: string): string {
  return id.startsWith('ambient-') ? id.slice('ambient-'.length) : id;
}

/**
 * Computes a deterministic, human-like staggered reaction delay (in seconds) for a character
 * during a lifecycle phase transition. Step spacing is 180–260ms between consecutive responders
 * (never everyone snapping in unison on frame 0).
 */
export function computeTransitionStaggerSec(
  rawCharId: string,
  transition: LifecycleTransitionKind,
): number {
  if (transition === 'steady') return 0;
  const id = normalizeCharId(rawCharId);

  let roster: string[];
  let stepSec: number;

  switch (transition) {
    case 'dispatch':
      roster = DISPATCH_ORDER;
      stepSec = 0.22; // 220ms per responder
      break;
    case 'release_to_idle':
      roster = RELEASE_TO_IDLE_ORDER;
      stepSec = 0.24; // 240ms staggered stand-up into break mode
      break;
    case 'idle_to_intake':
      roster = IDLE_TO_INTAKE_ORDER;
      stepSec = 0.21; // 210ms staggered wrap-up returning to work
      break;
    case 'intake':
      roster = INTAKE_ORDER;
      stepSec = 0.19; // 190ms
      break;
    case 'release':
      roster = DISPATCH_ORDER;
      stepSec = 0.18; // 180ms subtle wave of relief/celebration
      break;
    default:
      roster = DISPATCH_ORDER;
      stepSec = 0.18;
      break;
  }

  const idx = roster.indexOf(id);
  if (idx <= 0) return 0;
  return Number((idx * stepSec).toFixed(3));
}

/**
 * Varied concise Chinese release wrap-up pools shown during the "上线 (Release)" beat
 * before characters transition into "待机 (Idle / Social Break Mode)".
 */
export const RELEASE_CELEBRATION_POOLS: Record<string, string[]> = {
  nOMWV1Hacco: [
    '上线成功！辛苦大家，去茶歇区歇会 ✓',
    '丝滑交付！下午茶拼单现在开团～',
    '全员配合满分，今晚安心吃火锅！',
    '版本稳稳上线，大家快伸个懒腰 ✓',
  ],
  yEfP99g5IZw: [
    '新需求顺利上线，体验验收通过 ✓',
    '需求闭环达成，下班前绝不加戏！',
    '这版体感超顺滑，白板明天再画～',
    '体验细节拉满，准备去茶水间摸鱼',
  ],
  bJ12_be9kYk: [
    'PR 合入且构建全绿，收尾打卡！',
    '零冲突上线，今晚彻底不用盯 CI',
    '代码优雅落地，冰美式功不可没 ✓',
    '丝滑发布，大家今晚都早点下班！',
  ],
  KLtMgzvhtP8: [
    '回归与门禁全绿放行，今晚安心 ✓',
    '0 报错上线，终于可以早点睡啦',
    '自动化套件全绿，收工吃顿好的！',
    '质量门禁稳稳过关，完美交付 ✓',
  ],
  '5lVbOYZ1IK4': [
    '视觉与 3D 精修顺利上线 ✨',
    '光影配色完美落地，去吃甜品啦！',
    '数位板收工，这版颜值我给满分',
    '视觉还原度拉满，喝杯拿铁庆祝～',
  ],
  Up1trh_F8Hw: [
    'WCAG AA 合规上线，伸个懒腰～',
    '键盘与读屏全绿，优雅收工喝茶',
    '无障碍门禁稳过，护眼休息一下 ✓',
    '全员友好体验上线，打卡下班！',
  ],
  '6q03Q_Kh-H4': [
    'LCP 0.8s 稳稳上线，性能达标 ✓',
    '首屏预算宽裕，60fps 丝滑起飞',
    '零帧率损耗交付，去喝口水回血～',
    '性能指标全绿，今晚奖励碗拉面！',
  ],
  Z5RnqIOqgY4: [
    '安全零告警上线，值守完毕 ✓',
    '门禁全绿放行，前台奶茶也到了',
    '零高危完美交付，提前打卡下班～',
    '安全策略全生效，放心去聚餐吧',
  ],
  'temp-dev-engineer': [
    '代码顺利上线，太丝滑了！',
    '静音轴敲完收工，微辣火锅走起',
    '零 Bug 交付，今晚早点回家打游戏',
    '顺利合入！饮水机接水溜达去～',
  ],
  'temp-test-engineer': [
    '自动化全绿通过，收工！',
    '回归一遍过，去零食架顺包坚果',
    '0 偶现失败，走廊伸个大懒腰～',
    '验证完美收官，今晚安心开黑！',
  ],
  'temp-ops-engineer': [
    'Pages 已正式上线，收工 ✓',
    '部署秒绿！机房稳稳的，收工～',
    '不是周五踩坑发版，太解压了！',
    '流水线全绿交付，去茶水间喘口气',
  ],
};

/**
 * Default Chinese release wrap-up bubbles (kept for backwards compatibility).
 */
export const RELEASE_CELEBRATION_BUBBLES: Record<string, string> = Object.fromEntries(
  Object.entries(RELEASE_CELEBRATION_POOLS).map(([id, lines]) => [id, lines[0]]),
);

/**
 * Picks a varied, anti-repeating release wrap-up bubble for a character.
 */
export function getReleaseCelebrationBubble(
  charId: string,
  step = 0,
): string | undefined {
  const pool = RELEASE_CELEBRATION_POOLS[charId];
  if (!pool || pool.length === 0) {
    return RELEASE_CELEBRATION_BUBBLES[charId];
  }
  return pickFromShuffleBag(pool, step, `release-celebration:${charId}`);
}
