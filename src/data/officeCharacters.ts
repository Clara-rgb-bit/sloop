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

export type OfficeZoneId = 'meeting' | 'workstations' | 'gates';

export type OfficeScenarioId =
  | 'meeting'
  | 'dispatch'
  | 'pr_handoff'
  | 'gate_guard';

export interface OfficeScenarioConfig {
  id: OfficeScenarioId;
  label: string;
  shortLabel: string;
  focusZone: OfficeZoneId;
  focusZoneLabel: string;
  headline: string;
  description: string;
  showCollaborators: boolean;
}

export interface PermanentOfficeCharacter {
  loopId: string;
  displayName: string;
  roleTitle: string;
  zone: OfficeZoneId;
  stationLabel: string;
  avatarSrc: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  gateMetricPrefix?: string;
  scenarioStatus: Record<OfficeScenarioId, string>;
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
}

export const OFFICE_SCENARIOS: OfficeScenarioConfig[] = [
  {
    id: 'meeting',
    label: '开会拆解',
    shortLabel: '开会拆解',
    focusZone: 'meeting',
    focusZoneLabel: '战术会议桌',
    headline: 'Clara · 产品经理 正在圆桌拆解 SL-408',
    description:
      '围绕高优需求 SL-408 梳理技术边界、验收标准与排期，准备向管理层派发子任务。',
    showCollaborators: false,
  },
  {
    id: 'dispatch',
    label: '派发子任务',
    shortLabel: '派发子任务',
    focusZone: 'workstations',
    focusZoneLabel: '协作者支援工位',
    headline: '3 位临时协作者已按需入场执行子任务',
    description:
      '研发工程师、测试工程师与运维工程师响应子任务派发临时进入工位，完成后自动离场释放资源。',
    showCollaborators: true,
  },
  {
    id: 'pr_handoff',
    label: 'PR 提测交接',
    shortLabel: 'PR 提测交接',
    focusZone: 'workstations',
    focusZoneLabel: '研发与测试工位',
    headline: '研发主管 → 测试主管 · 全息 PR 立方体交接',
    description:
      '代码实现与 CI 检查完成后，PR 产物通过发光能量弧实时移交测试主管进行自动化回归验收。',
    showCollaborators: false,
  },
  {
    id: 'gate_guard',
    label: '门禁巡检',
    shortLabel: '门禁巡检',
    focusZone: 'gates',
    focusZoneLabel: '三大专项门禁卡位',
    headline: '无障碍 · 性能 · 安全三大专项门禁全绿护航',
    description:
      '持续校验 WCAG 2.2 AA、LCP 首屏性能与零高危漏洞，联动 GitHub Actions 实时状态放行。',
    showCollaborators: false,
  },
];

export const PERMANENT_OFFICE_CHARACTERS: Record<
  string,
  PermanentOfficeCharacter
> = {
  nOMWV1Hacco: {
    loopId: 'nOMWV1Hacco',
    displayName: 'Clara',
    roleTitle: '统筹中枢 · 个人秘书',
    zone: 'meeting',
    stationLabel: '圆桌主位',
    avatarSrc: claraAvatar,
    accent: 'cyan',
    scenarioStatus: {
      meeting: '拆解 SL-408 里程碑',
      dispatch: '派发 3 项子任务支援',
      pr_handoff: '同步 PR 提测节奏',
      gate_guard: '汇总门禁放行报告',
    },
  },
  yEfP99g5IZw: {
    loopId: 'yEfP99g5IZw',
    displayName: '产品经理',
    roleTitle: '需求规划与优先级',
    zone: 'meeting',
    stationLabel: '圆桌策略位',
    avatarSrc: pmAvatar,
    accent: 'violet',
    scenarioStatus: {
      meeting: '确认验收标准 · SL-408',
      dispatch: '对齐子任务优先级',
      pr_handoff: '复核交互体验细节',
      gate_guard: '审阅发布上线清单',
    },
  },
  bJ12_be9kYk: {
    loopId: 'bJ12_be9kYk',
    displayName: '研发主管',
    roleTitle: '研发架构与运维交付',
    zone: 'workstations',
    stationLabel: '研发主工位',
    avatarSrc: devLeadAvatar,
    accent: 'cyan',
    scenarioStatus: {
      meeting: '评估调度器架构方案',
      dispatch: '召唤研发/运维支援',
      pr_handoff: '移交 PR 全息代码包',
      gate_guard: '响应门禁优化建议',
    },
  },
  KLtMgzvhtP8: {
    loopId: 'KLtMgzvhtP8',
    displayName: '测试主管',
    roleTitle: '质量门禁与自动化测试',
    zone: 'workstations',
    stationLabel: '测试主工位',
    avatarSrc: testLeadAvatar,
    accent: 'emerald',
    scenarioStatus: {
      meeting: '制定回归测试策略',
      dispatch: '召唤测试工程师压测',
      pr_handoff: '接收 PR 执行回归验证',
      gate_guard: '签署发布验收门禁',
    },
  },
  Up1trh_F8Hw: {
    loopId: 'Up1trh_F8Hw',
    displayName: 'Web Accessibility',
    roleTitle: '无障碍专项门禁',
    zone: 'gates',
    stationLabel: '无障碍门禁卡位',
    avatarSrc: a11yAvatar,
    accent: 'emerald',
    gateMetricPrefix: 'WCAG AA ✓',
    scenarioStatus: {
      meeting: '标注键盘可达性要求',
      dispatch: '监听新组件 ARIA 语义',
      pr_handoff: '校验 PR 焦点与对比度',
      gate_guard: 'WCAG AA 98.5% 通过',
    },
  },
  '6q03Q_Kh-H4': {
    loopId: '6q03Q_Kh-H4',
    displayName: 'Performance',
    roleTitle: '性能专项门禁',
    zone: 'gates',
    stationLabel: '性能门禁卡位',
    avatarSrc: perfAvatar,
    accent: 'cyan',
    gateMetricPrefix: 'LCP 0.8s',
    scenarioStatus: {
      meeting: '设定 14ms 延迟预算',
      dispatch: '剖析子任务包体增量',
      pr_handoff: '基准测试调度吞吐',
      gate_guard: 'LCP 0.8s · 14.2ms 达标',
    },
  },
  Z5RnqIOqgY4: {
    loopId: 'Z5RnqIOqgY4',
    displayName: 'Security',
    roleTitle: '安全专项门禁',
    zone: 'gates',
    stationLabel: '安全门禁卡位',
    avatarSrc: securityAvatar,
    accent: 'violet',
    gateMetricPrefix: '0 告警',
    scenarioStatus: {
      meeting: '审查外链与存储边界',
      dispatch: '沙箱隔离协作者权限',
      pr_handoff: '扫描 PR 依赖与 XSS',
      gate_guard: '0 高危告警 · 100% 放行',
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
    statusBubble: '编码子任务 · SL-408',
    stationLabel: '临时研发支援位',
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
    statusBubble: '自动化回归 · SL-409',
    stationLabel: '临时测试支援位',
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
    statusBubble: '构建部署校验 · Pages',
    stationLabel: '临时运维支援位',
  },
];
