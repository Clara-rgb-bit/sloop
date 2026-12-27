import { SHOW_GITHUB_UI } from '../config/features';
import type { HumanPosture, HumanRoleKey } from '../components/HumanCharacter3D';
import type {
  CharacterCoordinate,
  WorkflowStageDefinition,
  WorkflowStageId,
} from '../types/workflow';

export type OfficeZoneId = 'meeting' | 'workstations' | 'gates';

export interface PermanentOfficeCharacter {
  loopId: string;
  roleKey: HumanRoleKey;
  defaultPosture: HumanPosture;
  displayName: string;
  roleTitle: string;
  zone: OfficeZoneId;
  stationLabel: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  gateMetricPrefix?: string;
  stagePositions: Record<WorkflowStageId, CharacterCoordinate>;
  stageBubbles: Record<WorkflowStageId, string>;
  ambientStrollWaypoints?: CharacterCoordinate[];
}

export interface TemporaryCollaborator {
  id: string;
  roleKey: HumanRoleKey;
  defaultPosture: HumanPosture;
  name: string;
  roleTitle: string;
  accent: 'cyan' | 'emerald' | 'amber';
  dispatchedByLoopId: string;
  dispatchedByName: string;
  taskId: string;
  subtaskTitle: string;
  statusBubble: string;
  stationLabel: string;
  entrancePosition: CharacterCoordinate;
  ambientStationPosition: CharacterCoordinate;
  stagePositions: Partial<Record<WorkflowStageId, CharacterCoordinate>>;
  stageBubbles: Partial<Record<WorkflowStageId, string>>;
}

export const WORKFLOW_STAGES: WorkflowStageDefinition[] = [
  {
    id: 'intake_translate',
    stepNumber: 1,
    label: '需求接单转译',
    shortLabel: '接单转译',
    handoffLabel: 'Clara → 产品经理',
    focusAreaLabel: '玻璃会议中枢 · 指挥大屏',
    defaultBroadcast: 'Clara 正在转译原始需求并将发光需求水晶移交产品经理',
    activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    collaboratorPresence: 'hidden',
    activeTempIds: [],
    handoffArc: {
      from: { x: 46, y: 55 },
      to: { x: 25, y: 42 },
      artifactType: 'crystal',
      label: '需求水晶',
      accent: 'cyan',
    },
  },
  {
    id: 'pm_analysis',
    stepNumber: 2,
    label: '需求分析拆解',
    shortLabel: '分析拆解',
    handoffLabel: '产品经理 → 研发主管',
    focusAreaLabel: '玻璃会议中枢',
    defaultBroadcast: 'Clara 与产品经理在玻璃会议室拆解任务规格并交接至研发主管',
    activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
    collaboratorPresence: 'hidden',
    activeTempIds: [],
    handoffArc: {
      from: { x: 52, y: 47 },
      to: { x: 38, y: 53 },
      artifactType: 'spec',
      label: '任务规格书',
      accent: 'violet',
    },
  },
  {
    id: 'dev_dispatch',
    stepNumber: 3,
    label: '派发与协同开发',
    shortLabel: '派发开发',
    handoffLabel: '研发主管 → 3 位临时协作者',
    focusAreaLabel: '研发与测试双屏工位岛',
    defaultBroadcast: '研发主管在工位岛派发子任务，研发/测试/运维 3 位协作者协同推进',
    activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
    collaboratorPresence: 'active',
    activeTempIds: [
      'temp-dev-engineer',
      'temp-test-engineer',
      'temp-ops-engineer',
    ],
  },
  {
    id: 'pr_review',
    stepNumber: 4,
    label: '提交 PR 与代码审查',
    shortLabel: 'PR 审查',
    handoffLabel: '研发主管 → 测试主管',
    focusAreaLabel: '研发与测试双屏工位岛',
    defaultBroadcast: '研发主管沿全息能量弧向测试主管移交 PR 代码立方体',
    activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
    collaboratorPresence: 'active',
    activeTempIds: ['temp-dev-engineer', 'temp-test-engineer'],
    handoffArc: {
      from: { x: 34, y: 50 },
      to: { x: 46, y: 78 },
      artifactType: 'pr_cube',
      label: '全息 PR 立方体',
      accent: 'cyan',
    },
  },
  {
    id: 'qa_ci',
    stepNumber: 5,
    label: '测试与 CI 验证',
    shortLabel: '测试 CI',
    handoffLabel: '测试主管 ↔ 测试工程师',
    focusAreaLabel: '测试与 CI 联调工位',
    defaultBroadcast: SHOW_GITHUB_UI
      ? '测试主管与测试工程师联动执行回归测试与实时 GitHub CI 验证'
      : '测试主管与测试工程师联动执行回归测试与实时 CI 验证',
    activeRoles: ['KLtMgzvhtP8', 'bJ12_be9kYk'],
    collaboratorPresence: 'active',
    activeTempIds: ['temp-test-engineer'],
    handoffArc: {
      from: { x: 38, y: 65 },
      to: { x: 46, y: 78 },
      artifactType: 'ci_pulse',
      label: 'CI 实时验证',
      accent: 'emerald',
    },
  },
  {
    id: 'gate_audit',
    stepNumber: 6,
    label: '专项门禁巡检',
    shortLabel: '专项门禁',
    handoffLabel: '无障碍 · 性能 · 安全三门禁',
    focusAreaLabel: '三大专项门禁工位',
    defaultBroadcast: '无障碍 (WCAG AA)、性能 (LCP 0.8s) 与安全 (0 告警) 门禁终端协同放行',
    activeRoles: ['Up1trh_F8Hw', '6q03Q_Kh-H4', 'Z5RnqIOqgY4'],
    collaboratorPresence: 'hidden',
    activeTempIds: [],
  },
  {
    id: 'deploy_release',
    stepNumber: 7,
    label: '自动合并与部署',
    shortLabel: '合并部署',
    handoffLabel: '研发/运维 → Clara 汇报完成',
    focusAreaLabel: '机房机柜与玻璃会议中枢',
    defaultBroadcast: '研发主管与运维工程师完成合入与 Pages 部署，临时协作者离场，Clara 汇报完成',
    activeRoles: ['bJ12_be9kYk', 'nOMWV1Hacco'],
    collaboratorPresence: 'exiting',
    activeTempIds: ['temp-ops-engineer'],
    handoffArc: {
      from: { x: 84, y: 52 },
      to: { x: 54, y: 62 },
      artifactType: 'deploy_beam',
      label: 'Pages 已部署',
      accent: 'emerald',
    },
  },
];

export const CLARA_LOOP_ID = 'nOMWV1Hacco';

export interface ClaraPatrolWaypoint {
  id: string;
  targetLoopId: string;
  departmentLabel: string;
  position: CharacterCoordinate;
  bubble: string;
  patrolStatus: string;
}

export interface ClaraDepartmentResponse {
  targetLoopId: string;
  departmentLabel: string;
  position: CharacterCoordinate;
  bubble: string;
  patrolStatus: string;
}

/**
 * Ambient idle patrol loop ("平时巡检溜达"):
 * Clara smoothly patrols along the central open corridor & aisles across all 6 departments
 * (never cutting through desks or glass walls).
 */
export const CLARA_PATROL_LOOP: ClaraPatrolWaypoint[] = [
  {
    id: 'patrol-pm',
    targetLoopId: 'yEfP99g5IZw',
    departmentLabel: '产品经理',
    position: { x: 29, y: 54 },
    bubble: '同步各部门最新进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：同步各部门最新进展',
  },
  {
    id: 'patrol-dev',
    targetLoopId: 'bJ12_be9kYk',
    departmentLabel: '研发主管',
    position: { x: 44, y: 58 },
    bubble: '正在巡检研发进度',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：正在巡检研发进度',
  },
  {
    id: 'patrol-qa',
    targetLoopId: 'KLtMgzvhtP8',
    departmentLabel: '测试主管',
    position: { x: 52, y: 66 },
    bubble: '巡检测试与 CI 验证进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：巡检测试与 CI 进展',
  },
  {
    id: 'patrol-artist',
    targetLoopId: '5lVbOYZ1IK4',
    departmentLabel: '美工',
    position: { x: 65, y: 78 },
    bubble: '同步视觉精修与 3D 资产进度',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：查看美工 3D 与 UI 精修进度',
  },
  {
    id: 'patrol-a11y',
    targetLoopId: 'Up1trh_F8Hw',
    departmentLabel: '无障碍体验官',
    position: { x: 58, y: 74 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：查看无障碍与性能门禁状态',
  },
  {
    id: 'patrol-perf',
    targetLoopId: '6q03Q_Kh-H4',
    departmentLabel: '疯狂性能专家',
    position: { x: 70, y: 72 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：核验性能门禁 LCP 0.8s',
  },
  {
    id: 'patrol-security',
    targetLoopId: 'Z5RnqIOqgY4',
    departmentLabel: '前台',
    position: { x: 84, y: 68 },
    bubble: '同步各部门最新进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：巡检安全门禁终端',
  },
];

/**
 * On-call department coordination stations ("随叫随到协同"):
 * Whenever any department has an active handoff, issue report, or is clicked/summoned,
 * Clara walks along the corridor directly to that department to coordinate.
 */
export const CLARA_DEPARTMENT_RESPONSES: Record<
  string,
  ClaraDepartmentResponse
> = {
  yEfP99g5IZw: {
    targetLoopId: 'yEfP99g5IZw',
    departmentLabel: '产品经理',
    position: { x: 29, y: 47 },
    bubble: '已对齐产品需求，正在派发',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：已对齐产品需求，正在派发',
  },
  bJ12_be9kYk: {
    targetLoopId: 'bJ12_be9kYk',
    departmentLabel: '研发主管',
    position: { x: 42, y: 55 },
    bubble: '正在了解研发进度',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：正在了解研发进度',
  },
  KLtMgzvhtP8: {
    targetLoopId: 'KLtMgzvhtP8',
    departmentLabel: '测试主管',
    position: { x: 52, y: 67 },
    bubble: '已收到测试反馈，先由我协调',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：已收到测试反馈，先由我协调',
  },
  '5lVbOYZ1IK4': {
    targetLoopId: '5lVbOYZ1IK4',
    departmentLabel: '美工',
    position: { x: 65, y: 78 },
    bubble: '正在对接视觉方案与 3D 精修细节',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：协同美工确认视觉与 3D 模型细节',
  },
  Up1trh_F8Hw: {
    targetLoopId: 'Up1trh_F8Hw',
    departmentLabel: '无障碍体验官',
    position: { x: 56, y: 74 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：协同无障碍门禁巡检',
  },
  '6q03Q_Kh-H4': {
    targetLoopId: '6q03Q_Kh-H4',
    departmentLabel: '疯狂性能专家',
    position: { x: 70, y: 71 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：协同性能门禁指标核验',
  },
  Z5RnqIOqgY4: {
    targetLoopId: 'Z5RnqIOqgY4',
    departmentLabel: '前台',
    position: { x: 86, y: 67 },
    bubble: '仅在无法确认时升级请示老板',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：安全策略核验，无法确认时请示老板',
  },
};

export const CLARA_STAGE_TARGET_LOOP: Record<WorkflowStageId, string | null> = {
  intake_translate: 'yEfP99g5IZw',
  pm_analysis: 'yEfP99g5IZw',
  dev_dispatch: 'bJ12_be9kYk',
  pr_review: 'bJ12_be9kYk',
  qa_ci: 'KLtMgzvhtP8',
  gate_audit: '6q03Q_Kh-H4',
  deploy_release: null,
};

export const CLARA_COORDINATION_DUTIES: string[] = [
  '阶段 1 需求接单转译与圆桌交接',
  '主动轮询巡检各工位 PR / CI / 门禁 / 部署进度',
  SHOW_GITHUB_UI
    ? '同步 GitHub 与工作流实时状态，驱动阶段与动画切换'
    : '同步实时工作流状态，驱动阶段与动画切换',
  '跨工位杂活统筹、进度提醒与阻塞跟进',
];

export const CLARA_PATROL_STATUS_BY_STAGE: Record<WorkflowStageId, string> = {
  intake_translate: 'Clara 巡检同步 · 接单转译并驱动阶段 1 交接',
  pm_analysis: 'Clara 巡检同步 · 会议室跟进拆解与杂活统筹',
  dev_dispatch: 'Clara 巡检同步 · 巡检研发工位与协作者派发进度',
  pr_review: 'Clara 巡检同步 · 轮询 PR 审查进度并驱动交接动画',
  qa_ci: SHOW_GITHUB_UI
    ? 'Clara 巡检同步 · 实时拉取 GitHub CI 并同步工位状态'
    : 'Clara 巡检同步 · 实时拉取 CI 状态并同步工位进度',
  gate_audit: 'Clara 巡检同步 · 巡检三大门禁终端并汇总放行结论',
  deploy_release: 'Clara 巡检同步 · 核验 Pages 部署并广播交付完成',
};

export const PERMANENT_OFFICE_CHARACTERS: Record<
  string,
  PermanentOfficeCharacter
> = {
  nOMWV1Hacco: {
    loopId: 'nOMWV1Hacco',
    roleKey: 'clara',
    defaultPosture: 'standing',
    displayName: 'Clara',
    roleTitle: '个人秘书 · 巡检同步与杂活统筹',
    zone: 'meeting',
    stationLabel: '专属秘书工位 · 会议中枢巡视',
    accent: 'cyan',
    stagePositions: {
      intake_translate: { x: 46, y: 56 },
      pm_analysis: { x: 54, y: 58 },
      dev_dispatch: { x: 43, y: 58 },
      pr_review: { x: 53, y: 63 },
      qa_ci: { x: 51, y: 67 },
      gate_audit: { x: 66, y: 74 },
      deploy_release: { x: 55, y: 62 },
    },
    stageBubbles: {
      intake_translate: '已对齐产品需求，正在派发',
      pm_analysis: '已对齐产品需求，正在派发',
      dev_dispatch: '正在了解研发进度',
      pr_review: '正在了解研发进度',
      qa_ci: '已收到测试反馈，先由我协调',
      gate_audit: '查看无障碍与性能门禁状态',
      deploy_release: '核验部署完成 · 全员广播汇报 ✓',
    },
  },
  yEfP99g5IZw: {
    loopId: 'yEfP99g5IZw',
    roleKey: 'pm',
    defaultPosture: 'gesturing',
    displayName: '产品经理',
    roleTitle: '需求规划与优先级',
    zone: 'meeting',
    stationLabel: '左上产品指挥大屏',
    accent: 'violet',
    stagePositions: {
      intake_translate: { x: 23, y: 42 },
      pm_analysis: { x: 52, y: 48 },
      dev_dispatch: { x: 23, y: 42 },
      pr_review: { x: 23, y: 42 },
      qa_ci: { x: 23, y: 42 },
      gate_audit: { x: 24, y: 43 },
      deploy_release: { x: 49, y: 50 },
    },
    stageBubbles: {
      intake_translate: '接收需求水晶 · 校验上下文',
      pm_analysis: '拆解规格书 → 交接研发主管',
      dev_dispatch: '对齐子任务验收标准',
      pr_review: '复核交互体验与边界',
      qa_ci: '确认回归验收用例',
      gate_audit: '核验发布上线清单',
      deploy_release: '确认需求闭环上线',
    },
  },
  bJ12_be9kYk: {
    loopId: 'bJ12_be9kYk',
    roleKey: 'dev-lead',
    defaultPosture: 'standing',
    displayName: '研发主管',
    roleTitle: '研发架构与运维交付',
    zone: 'workstations',
    stationLabel: '工程工位岛前排右座',
    accent: 'cyan',
    ambientStrollWaypoints: [
      { x: 33, y: 49 },
      { x: 39, y: 56 },
      { x: 35, y: 52 },
    ],
    stagePositions: {
      intake_translate: { x: 33, y: 49 },
      pm_analysis: { x: 45, y: 53 },
      dev_dispatch: { x: 35, y: 53 },
      pr_review: { x: 34, y: 50 },
      qa_ci: { x: 37, y: 55 },
      gate_audit: { x: 33, y: 49 },
      deploy_release: { x: 74, y: 63 },
    },
    stageBubbles: {
      intake_translate: '待命 · 监听新需求转译',
      pm_analysis: '接收规格书 · 架构评估',
      dev_dispatch: '派发 3 项子任务 · 协作者入场',
      pr_review: '提交全息 PR 立方体 → 提测',
      qa_ci: '配合 CI 日志排查调优',
      gate_audit: '响应性能与安全门禁建议',
      deploy_release: 'Squash 合并 · 触发 Pages 部署',
    },
  },
  KLtMgzvhtP8: {
    loopId: 'KLtMgzvhtP8',
    roleKey: 'qa-lead',
    defaultPosture: 'standing',
    displayName: '测试主管',
    roleTitle: '质量门禁与自动化测试',
    zone: 'workstations',
    stationLabel: '工程工位岛后排左座',
    accent: 'emerald',
    ambientStrollWaypoints: [
      { x: 46, y: 79 },
      { x: 42, y: 74 },
      { x: 47, y: 77 },
    ],
    stagePositions: {
      intake_translate: { x: 46, y: 79 },
      pm_analysis: { x: 47, y: 75 },
      dev_dispatch: { x: 45, y: 76 },
      pr_review: { x: 46, y: 78 },
      qa_ci: { x: 45, y: 77 },
      gate_audit: { x: 48, y: 79 },
      deploy_release: { x: 46, y: 79 },
    },
    stageBubbles: {
      intake_translate: '准备验收基线',
      pm_analysis: '同步测试策略与覆盖率',
      dev_dispatch: '协同测试工程师编写用例',
      pr_review: '接收 PR · 审查代码变更',
      qa_ci: '执行自动化测试与 CI 验证',
      gate_audit: '复核三大门禁放行结论',
      deploy_release: '签署生产发布验收',
    },
  },
  '5lVbOYZ1IK4': {
    loopId: '5lVbOYZ1IK4',
    roleKey: 'artist',
    defaultPosture: 'seated',
    displayName: '美工',
    roleTitle: '3D 建模 · 视觉与 UI 精修',
    zone: 'workstations',
    stationLabel: '前右创意视觉工位（双屏数位板）',
    accent: 'violet',
    stagePositions: {
      intake_translate: { x: 71, y: 84 },
      pm_analysis: { x: 71, y: 84 },
      dev_dispatch: { x: 71, y: 84 },
      pr_review: { x: 71, y: 84 },
      qa_ci: { x: 71, y: 84 },
      gate_audit: { x: 71, y: 84 },
      deploy_release: { x: 71, y: 84 },
    },
    stageBubbles: {
      intake_translate: '梳理视觉风格与配色板',
      pm_analysis: '对齐界面层级与 3D 造型',
      dev_dispatch: '精修 PBR 材质与数位板贴图',
      pr_review: '走查视觉还原度与光影细节',
      qa_ci: '复核动效帧率与防穿模效果',
      gate_audit: '视觉规范与明暗对比全达标 ✓',
      deploy_release: '视觉精修上线，完美收工 ✨',
    },
  },
  Up1trh_F8Hw: {
    loopId: 'Up1trh_F8Hw',
    roleKey: 'a11y',
    defaultPosture: 'seated',
    displayName: '无障碍体验官',
    roleTitle: '无障碍专项门禁',
    zone: 'gates',
    stationLabel: '中前无障碍审计工位 (♿)',
    accent: 'emerald',
    gateMetricPrefix: 'WCAG AA',
    stagePositions: {
      intake_translate: { x: 56, y: 88 },
      pm_analysis: { x: 56, y: 88 },
      dev_dispatch: { x: 56, y: 88 },
      pr_review: { x: 56, y: 88 },
      qa_ci: { x: 56, y: 88 },
      gate_audit: { x: 55, y: 82 },
      deploy_release: { x: 56, y: 88 },
    },
    stageBubbles: {
      intake_translate: '标注 WCAG AA 要求',
      pm_analysis: '检查交互键盘路径',
      dev_dispatch: '监听新组件 ARIA 语义',
      pr_review: '预审 PR 焦点与对比度',
      qa_ci: '校验可访问性断言',
      gate_audit: 'WCAG AA 98.5% · 门禁通过 ✓',
      deploy_release: '无障碍合规已放行',
    },
  },
  '6q03Q_Kh-H4': {
    loopId: '6q03Q_Kh-H4',
    roleKey: 'perf',
    defaultPosture: 'gesturing',
    displayName: '疯狂性能专家',
    roleTitle: '性能专项门禁',
    zone: 'gates',
    stationLabel: '中右性能遥测大屏',
    accent: 'cyan',
    gateMetricPrefix: 'LCP 0.8s',
    stagePositions: {
      intake_translate: { x: 77, y: 67 },
      pm_analysis: { x: 77, y: 67 },
      dev_dispatch: { x: 77, y: 67 },
      pr_review: { x: 77, y: 67 },
      qa_ci: { x: 77, y: 67 },
      gate_audit: { x: 75, y: 65 },
      deploy_release: { x: 77, y: 67 },
    },
    stageBubbles: {
      intake_translate: '设定 LCP 预算',
      pm_analysis: '评估渲染开销',
      dev_dispatch: '监控子任务包体增量',
      pr_review: '分析 PR 帧率与体积',
      qa_ci: '采样构建产物性能',
      gate_audit: 'LCP 0.8s · 延迟 14.2ms ✓',
      deploy_release: '性能指标全绿达标',
    },
  },
  Z5RnqIOqgY4: {
    loopId: 'Z5RnqIOqgY4',
    roleKey: 'sec',
    defaultPosture: 'seated',
    displayName: '前台',
    roleTitle: '前台接待 · 安全门禁',
    zone: 'gates',
    stationLabel: '入口接待前台 · 安全门禁',
    accent: 'violet',
    gateMetricPrefix: '0 告警',
    stagePositions: {
      intake_translate: { x: 95, y: 60 },
      pm_analysis: { x: 95, y: 60 },
      dev_dispatch: { x: 95, y: 60 },
      pr_review: { x: 95, y: 60 },
      qa_ci: { x: 95, y: 60 },
      gate_audit: { x: 90, y: 66 },
      deploy_release: { x: 95, y: 60 },
    },
    stageBubbles: {
      intake_translate: '核查数据边界',
      pm_analysis: '评估接口安全策略',
      dev_dispatch: '隔离协作者沙箱权限',
      pr_review: '扫描 PR 依赖与 XSS',
      qa_ci: '复核 CI 安全扫描',
      gate_audit: '0 高危告警 · 安全放行 ✓',
      deploy_release: '安全门禁已签名',
    },
  },
};

export const TEMPORARY_COLLABORATORS: TemporaryCollaborator[] = [
  {
    id: 'temp-dev-engineer',
    roleKey: 'dev-eng',
    defaultPosture: 'seated',
    name: '研发工程师',
    roleTitle: '临时协作者 · 编码实现',
    accent: 'cyan',
    dispatchedByLoopId: 'bJ12_be9kYk',
    dispatchedByName: '研发主管',
    taskId: 'SL-408',
    subtaskTitle: '实现 SchedulerPool 优先级队列与退避重试单测',
    statusBubble: '编码子任务 · 协同实现',
    stationLabel: '工程工位岛前排双屏',
    entrancePosition: { x: 91, y: 64 },
    ambientStationPosition: { x: 20, y: 72 },
    stagePositions: {
      dev_dispatch: { x: 20, y: 72 },
      pr_review: { x: 20, y: 72 },
      deploy_release: { x: 88, y: 65 },
    },
    stageBubbles: {
      dev_dispatch: '已入场 · 编码实现子任务',
      pr_review: '提交变更 · 协助 PR 审查',
      deploy_release: '任务完成 · 正在离场',
    },
  },
  {
    id: 'temp-test-engineer',
    roleKey: 'qa-eng',
    defaultPosture: 'seated',
    name: '测试工程师',
    roleTitle: '临时协作者 · 自动化用例',
    accent: 'emerald',
    dispatchedByLoopId: 'KLtMgzvhtP8',
    dispatchedByName: '测试主管',
    taskId: 'SL-409',
    subtaskTitle: '执行 Vitest 回归套件与 2.5D 交互边界断言',
    statusBubble: '自动化回归 · CI 验证',
    stationLabel: '工位岛 QA 缺陷巡检位',
    entrancePosition: { x: 91, y: 64 },
    ambientStationPosition: { x: 38, y: 65 },
    stagePositions: {
      dev_dispatch: { x: 38, y: 65 },
      pr_review: { x: 38, y: 65 },
      qa_ci: { x: 38, y: 65 },
      deploy_release: { x: 88, y: 65 },
    },
    stageBubbles: {
      dev_dispatch: '已入场 · 编写自动化用例',
      pr_review: '预跑 PR 回归用例集',
      qa_ci: '与测试主管联动验证 CI',
      deploy_release: '验证完成 · 正在离场',
    },
  },
  {
    id: 'temp-ops-engineer',
    roleKey: 'ops',
    defaultPosture: 'gesturing',
    name: '运维工程师',
    roleTitle: '临时协作者 · CI/CD 部署',
    accent: 'amber',
    dispatchedByLoopId: 'bJ12_be9kYk',
    dispatchedByName: '研发主管',
    taskId: 'SL-415',
    subtaskTitle: '校验静态资源打包与 Cloudflare Pages 发布',
    statusBubble: 'CI/CD 流水线部署',
    stationLabel: '最右服务器机房机柜区',
    entrancePosition: { x: 91, y: 64 },
    ambientStationPosition: { x: 84, y: 52 },
    stagePositions: {
      dev_dispatch: { x: 84, y: 52 },
      deploy_release: { x: 84, y: 52 },
    },
    stageBubbles: {
      dev_dispatch: '已入场 · 巡检服务器集群',
      deploy_release: 'Cloudflare Pages 部署完成 · 即将离场',
    },
  },
];
