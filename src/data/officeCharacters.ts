import pmAvatar from '../assets/characters/01-product-manager.png';
import devLeadAvatar from '../assets/characters/02-dev-lead.png';
import devEngineerAvatar from '../assets/characters/03-dev-engineer.png';
import testLeadAvatar from '../assets/characters/04-test-lead.png';
import testEngineerAvatar from '../assets/characters/05-test-engineer.png';
import opsEngineerAvatar from '../assets/characters/06-ops-engineer.png';
import claraAvatar from '../assets/characters/07-secretary-clara.png';
import a11yAvatar from '../assets/characters/08-accessibility.png';
import perfAvatar from '../assets/characters/09-performance.png';
import securityAvatar from '../assets/characters/10-security.png';
import type {
  CharacterCoordinate,
  WorkflowStageDefinition,
  WorkflowStageId,
} from '../types/workflow';

export type OfficeZoneId = 'meeting' | 'workstations' | 'gates';

export interface PermanentOfficeCharacter {
  loopId: string;
  displayName: string;
  roleTitle: string;
  zone: OfficeZoneId;
  stationLabel: string;
  avatarSrc: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  gateMetricPrefix?: string;
  stagePositions: Record<WorkflowStageId, CharacterCoordinate>;
  stageBubbles: Record<WorkflowStageId, string>;
}

export interface TemporaryCollaborator {
  id: string;
  name: string;
  roleTitle: string;
  avatarSrc: string;
  accent: 'cyan' | 'emerald' | 'amber';
  dispatchedByLoopId: string;
  dispatchedByName: string;
  taskId: string;
  subtaskTitle: string;
  statusBubble: string;
  stationLabel: string;
  entrancePosition: CharacterCoordinate;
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
    focusAreaLabel: '全息会议圆桌',
    defaultBroadcast: 'Clara 正在转译原始需求并将发光需求水晶移交产品经理',
    activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    collaboratorPresence: 'hidden',
    activeTempIds: [],
    handoffArc: {
      from: { x: 16, y: 36 },
      to: { x: 34, y: 36 },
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
    focusAreaLabel: '全息会议圆桌',
    defaultBroadcast: 'Clara 与产品经理在全息圆桌拆解任务规格并交接至研发主管',
    activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
    collaboratorPresence: 'hidden',
    activeTempIds: [],
    handoffArc: {
      from: { x: 35, y: 38 },
      to: { x: 56, y: 35 },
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
    focusAreaLabel: '研发与测试双屏工位',
    defaultBroadcast: '研发主管在工位派发子任务，研发/测试/运维 3 位临时协作者入场协同',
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
    focusAreaLabel: '研发与测试双屏工位',
    defaultBroadcast: '研发主管沿全息能量弧向测试主管移交 PR 代码立方体',
    activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
    collaboratorPresence: 'active',
    activeTempIds: ['temp-dev-engineer', 'temp-test-engineer'],
    handoffArc: {
      from: { x: 58, y: 31 },
      to: { x: 84, y: 31 },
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
    defaultBroadcast: '测试主管与测试工程师联动执行回归测试与实时 GitHub CI 验证',
    activeRoles: ['KLtMgzvhtP8', 'bJ12_be9kYk'],
    collaboratorPresence: 'active',
    activeTempIds: ['temp-test-engineer'],
    handoffArc: {
      from: { x: 74, y: 52 },
      to: { x: 83, y: 36 },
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
    focusAreaLabel: '三大专项门禁终端',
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
    focusAreaLabel: '自动部署与交付中枢',
    defaultBroadcast: '研发主管与运维工程师完成合入与 Pages 部署，临时协作者离场，Clara 汇报完成',
    activeRoles: ['bJ12_be9kYk', 'nOMWV1Hacco'],
    collaboratorPresence: 'exiting',
    activeTempIds: ['temp-ops-engineer'],
    handoffArc: {
      from: { x: 62, y: 38 },
      to: { x: 25, y: 44 },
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
 * Clara smoothly strolls across all 6 departments (PM, Dev Lead, QA Lead,
 * and the 3 Quality Gate terminals) checking progress when no single-point
 * handoff/blocker or department summon is active.
 */
export const CLARA_PATROL_LOOP: ClaraPatrolWaypoint[] = [
  {
    id: 'patrol-pm',
    targetLoopId: 'yEfP99g5IZw',
    departmentLabel: '产品经理',
    position: { x: 22, y: 42 },
    bubble: '同步各部门最新进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：同步各部门最新进展',
  },
  {
    id: 'patrol-dev',
    targetLoopId: 'bJ12_be9kYk',
    departmentLabel: '研发主管',
    position: { x: 48, y: 46 },
    bubble: '正在巡检研发进度',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：正在巡检研发进度',
  },
  {
    id: 'patrol-qa',
    targetLoopId: 'KLtMgzvhtP8',
    departmentLabel: '测试主管',
    position: { x: 68, y: 48 },
    bubble: '巡检测试与 CI 验证进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：巡检测试与 CI 进展',
  },
  {
    id: 'patrol-a11y',
    targetLoopId: 'Up1trh_F8Hw',
    departmentLabel: 'Web Accessibility',
    position: { x: 31, y: 71 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：查看无障碍与性能门禁状态',
  },
  {
    id: 'patrol-perf',
    targetLoopId: '6q03Q_Kh-H4',
    departmentLabel: 'Performance',
    position: { x: 42, y: 71 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：核验性能门禁 LCP 0.8s',
  },
  {
    id: 'patrol-security',
    targetLoopId: 'Z5RnqIOqgY4',
    departmentLabel: 'Security',
    position: { x: 69, y: 71 },
    bubble: '同步各部门最新进展',
    patrolStatus: 'Clara 巡检同步 · 平时巡检溜达：巡检安全门禁终端',
  },
];

/**
 * On-call department coordination stations ("随叫随到协同"):
 * Whenever any department has an active handoff, issue report, or is clicked/summoned,
 * Clara immediately walks smoothly to that station to coordinate directly.
 */
export const CLARA_DEPARTMENT_RESPONSES: Record<
  string,
  ClaraDepartmentResponse
> = {
  yEfP99g5IZw: {
    targetLoopId: 'yEfP99g5IZw',
    departmentLabel: '产品经理',
    position: { x: 22, y: 42 },
    bubble: '已对齐产品需求，正在派发',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：已对齐产品需求，正在派发',
  },
  bJ12_be9kYk: {
    targetLoopId: 'bJ12_be9kYk',
    departmentLabel: '研发主管',
    position: { x: 48, y: 46 },
    bubble: '正在了解研发进度',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：正在了解研发进度',
  },
  KLtMgzvhtP8: {
    targetLoopId: 'KLtMgzvhtP8',
    departmentLabel: '测试主管',
    position: { x: 68, y: 48 },
    bubble: '已收到测试反馈，先由我协调',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：已收到测试反馈，先由我协调',
  },
  Up1trh_F8Hw: {
    targetLoopId: 'Up1trh_F8Hw',
    departmentLabel: 'Web Accessibility',
    position: { x: 31, y: 71 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：协同无障碍门禁巡检',
  },
  '6q03Q_Kh-H4': {
    targetLoopId: '6q03Q_Kh-H4',
    departmentLabel: 'Performance',
    position: { x: 42, y: 71 },
    bubble: '查看无障碍与性能门禁状态',
    patrolStatus: 'Clara 巡检同步 · 随叫随到：协同性能门禁指标核验',
  },
  Z5RnqIOqgY4: {
    targetLoopId: 'Z5RnqIOqgY4',
    departmentLabel: 'Security',
    position: { x: 69, y: 71 },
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
  '同步 GitHub 与工作流实时状态，驱动阶段与动画切换',
  '跨工位杂活统筹、进度提醒与阻塞跟进',
];

export const CLARA_PATROL_STATUS_BY_STAGE: Record<WorkflowStageId, string> = {
  intake_translate: 'Clara 巡检同步 · 接单转译并驱动阶段 1 交接',
  pm_analysis: 'Clara 巡检同步 · 圆桌跟进拆解与杂活统筹',
  dev_dispatch: 'Clara 巡检同步 · 巡检研发工位与协作者派发进度',
  pr_review: 'Clara 巡检同步 · 轮询 PR 审查进度并驱动交接动画',
  qa_ci: 'Clara 巡检同步 · 实时拉取 GitHub CI 并同步工位状态',
  gate_audit: 'Clara 巡检同步 · 巡检三大门禁终端并汇总放行结论',
  deploy_release: 'Clara 巡检同步 · 核验 Pages 部署并广播交付完成',
};

export const PERMANENT_OFFICE_CHARACTERS: Record<
  string,
  PermanentOfficeCharacter
> = {
  nOMWV1Hacco: {
    loopId: 'nOMWV1Hacco',
    displayName: 'Clara',
    roleTitle: '个人秘书 · 巡检同步与杂活统筹',
    zone: 'meeting',
    stationLabel: '全息圆桌 · 全场巡检中枢',
    avatarSrc: claraAvatar,
    accent: 'cyan',
    stagePositions: {
      intake_translate: { x: 22, y: 42 },
      pm_analysis: { x: 22, y: 42 },
      dev_dispatch: { x: 48, y: 46 },
      pr_review: { x: 48, y: 46 },
      qa_ci: { x: 68, y: 48 },
      gate_audit: { x: 42, y: 71 },
      deploy_release: { x: 24, y: 46 },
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
    displayName: '产品经理',
    roleTitle: '需求规划与优先级',
    zone: 'meeting',
    stationLabel: '全息圆桌策略位',
    avatarSrc: pmAvatar,
    accent: 'violet',
    stagePositions: {
      intake_translate: { x: 34, y: 40 },
      pm_analysis: { x: 35, y: 42 },
      dev_dispatch: { x: 33, y: 37 },
      pr_review: { x: 33, y: 37 },
      qa_ci: { x: 33, y: 37 },
      gate_audit: { x: 33, y: 38 },
      deploy_release: { x: 36, y: 40 },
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
    displayName: '研发主管',
    roleTitle: '研发架构与运维交付',
    zone: 'workstations',
    stationLabel: '研发双屏工位',
    avatarSrc: devLeadAvatar,
    accent: 'cyan',
    stagePositions: {
      intake_translate: { x: 58, y: 36 },
      pm_analysis: { x: 55, y: 38 },
      dev_dispatch: { x: 58, y: 35 },
      pr_review: { x: 58, y: 36 },
      qa_ci: { x: 59, y: 35 },
      gate_audit: { x: 59, y: 35 },
      deploy_release: { x: 61, y: 38 },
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
    displayName: '测试主管',
    roleTitle: '质量门禁与自动化测试',
    zone: 'workstations',
    stationLabel: '测试双屏工位',
    avatarSrc: testLeadAvatar,
    accent: 'emerald',
    stagePositions: {
      intake_translate: { x: 84, y: 36 },
      pm_analysis: { x: 84, y: 36 },
      dev_dispatch: { x: 84, y: 36 },
      pr_review: { x: 84, y: 36 },
      qa_ci: { x: 83, y: 38 },
      gate_audit: { x: 84, y: 37 },
      deploy_release: { x: 84, y: 36 },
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
  Up1trh_F8Hw: {
    loopId: 'Up1trh_F8Hw',
    displayName: 'Web Accessibility',
    roleTitle: '无障碍专项门禁',
    zone: 'gates',
    stationLabel: '无障碍门禁终端',
    avatarSrc: a11yAvatar,
    accent: 'emerald',
    gateMetricPrefix: 'WCAG AA',
    stagePositions: {
      intake_translate: { x: 22, y: 81 },
      pm_analysis: { x: 22, y: 81 },
      dev_dispatch: { x: 22, y: 81 },
      pr_review: { x: 22, y: 81 },
      qa_ci: { x: 22, y: 81 },
      gate_audit: { x: 22, y: 78 },
      deploy_release: { x: 22, y: 81 },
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
    displayName: 'Performance',
    roleTitle: '性能专项门禁',
    zone: 'gates',
    stationLabel: '性能门禁终端',
    avatarSrc: perfAvatar,
    accent: 'cyan',
    gateMetricPrefix: 'LCP 0.8s',
    stagePositions: {
      intake_translate: { x: 50, y: 81 },
      pm_analysis: { x: 50, y: 81 },
      dev_dispatch: { x: 50, y: 81 },
      pr_review: { x: 50, y: 81 },
      qa_ci: { x: 50, y: 81 },
      gate_audit: { x: 50, y: 78 },
      deploy_release: { x: 50, y: 81 },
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
    displayName: 'Security',
    roleTitle: '安全专项门禁',
    zone: 'gates',
    stationLabel: '安全门禁终端',
    avatarSrc: securityAvatar,
    accent: 'violet',
    gateMetricPrefix: '0 告警',
    stagePositions: {
      intake_translate: { x: 78, y: 81 },
      pm_analysis: { x: 78, y: 81 },
      dev_dispatch: { x: 78, y: 81 },
      pr_review: { x: 78, y: 81 },
      qa_ci: { x: 78, y: 81 },
      gate_audit: { x: 78, y: 78 },
      deploy_release: { x: 78, y: 81 },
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
    name: '研发工程师',
    roleTitle: '临时协作者 · 编码实现',
    avatarSrc: devEngineerAvatar,
    accent: 'cyan',
    dispatchedByLoopId: 'bJ12_be9kYk',
    dispatchedByName: '研发主管',
    taskId: 'SL-408',
    subtaskTitle: '实现 SchedulerPool 优先级队列与退避重试单测',
    statusBubble: '编码子任务 · 协同实现',
    stationLabel: '研发协同位',
    entrancePosition: { x: 6, y: 57 },
    stagePositions: {
      dev_dispatch: { x: 52, y: 60 },
      pr_review: { x: 54, y: 60 },
      deploy_release: { x: 8, y: 59 },
    },
    stageBubbles: {
      dev_dispatch: '已入场 · 编码实现子任务',
      pr_review: '提交变更 · 协助 PR 审查',
      deploy_release: '任务完成 · 正在离场',
    },
  },
  {
    id: 'temp-test-engineer',
    name: '测试工程师',
    roleTitle: '临时协作者 · 自动化用例',
    avatarSrc: testEngineerAvatar,
    accent: 'emerald',
    dispatchedByLoopId: 'KLtMgzvhtP8',
    dispatchedByName: '测试主管',
    taskId: 'SL-409',
    subtaskTitle: '执行 Vitest 回归套件与 2.5D 交互边界断言',
    statusBubble: '自动化回归 · CI 验证',
    stationLabel: '测试协同位',
    entrancePosition: { x: 6, y: 57 },
    stagePositions: {
      dev_dispatch: { x: 77, y: 59 },
      pr_review: { x: 76, y: 60 },
      qa_ci: { x: 74, y: 58 },
      deploy_release: { x: 8, y: 59 },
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
    name: '运维工程师',
    roleTitle: '临时协作者 · CI/CD 部署',
    avatarSrc: opsEngineerAvatar,
    accent: 'amber',
    dispatchedByLoopId: 'bJ12_be9kYk',
    dispatchedByName: '研发主管',
    taskId: 'SL-415',
    subtaskTitle: '校验 /sloop/ 静态资源打包与 GitHub Pages 发布',
    statusBubble: 'CI/CD 流水线部署',
    stationLabel: '运维部署位',
    entrancePosition: { x: 6, y: 57 },
    stagePositions: {
      dev_dispatch: { x: 64, y: 60 },
      deploy_release: { x: 46, y: 59 },
    },
    stageBubbles: {
      dev_dispatch: '已入场 · 预检 CI/CD 环境',
      deploy_release: 'Pages 部署完成 · 即将离场',
    },
  },
];
