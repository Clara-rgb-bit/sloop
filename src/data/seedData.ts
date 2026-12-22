import type {
  AutonomyLevel,
  KanbanStage,
  KanbanTask,
  LoopAgent,
  Priority,
  RoleGroup,
} from '../types/stitch';

export const ROLE_GROUPS: {
  id: RoleGroup;
  label: string;
  englishLabel: string;
  description: string;
}[] = [
  {
    id: 'coordinator',
    label: '统筹',
    englishLabel: 'Coordinator',
    description: '全局目标拆解、跨 Loop 优先级对齐与交付闭环编排',
  },
  {
    id: 'management',
    label: '管理层',
    englishLabel: 'Management',
    description: '产品路线规划、架构治理、研发节奏与质量门禁决策',
  },
  {
    id: 'execution',
    label: '执行层',
    englishLabel: 'Execution',
    description: '核心功能实现、自动化测试覆盖与线上发布运维保障',
  },
  {
    id: 'specialized',
    label: '专项 Loop',
    englishLabel: 'Specialized',
    description: '围绕无障碍、系统性能与应用安全持续巡检与自治优化',
  },
];

export const KANBAN_STAGES: {
  id: KanbanStage;
  label: string;
  englishLabel: string;
  accent: string;
}[] = [
  {
    id: 'discovery',
    label: '问题发现',
    englishLabel: 'Discovery',
    accent: '#6366f1',
  },
  {
    id: 'solutions',
    label: '方案评估',
    englishLabel: 'Solutions',
    accent: '#8b5cf6',
  },
  {
    id: 'coding',
    label: '编码执行',
    englishLabel: 'Coding',
    accent: '#0284c7',
  },
  {
    id: 'review_qa',
    label: 'PR 评审与测试',
    englishLabel: 'Review & QA',
    accent: '#d97706',
  },
  {
    id: 'done',
    label: '已完成',
    englishLabel: 'Done',
    accent: '#059669',
  },
];

export const AUTONOMY_META: Record<
  AutonomyLevel,
  { label: string; shortLabel: string; description: string }
> = {
  CREATE_SUGGESTIONS: {
    label: 'CREATE_SUGGESTIONS',
    shortLabel: '建议生成',
    description: '自动产出洞察与方案建议，由人工确认后进入执行',
  },
  CREATE_ASSETS: {
    label: 'CREATE_ASSETS',
    shortLabel: '草稿产出',
    description: '自动生成代码分支、测试与 PR 草稿，待评审合并',
  },
  SUBMIT_ASSETS: {
    label: 'SUBMIT_ASSETS',
    shortLabel: '自动提交',
    description: '在通过全部 CI 与安全门禁后可直接提交并推进交付',
  },
};

export const PRIORITY_OPTIONS: Priority[] = ['P0', 'P1', 'P2', 'P3'];

export const SEED_LOOPS: LoopAgent[] = [
  {
    id: 'nOMWV1Hacco',
    name: 'Clara',
    roleGroup: 'coordinator',
    responsibility: '统筹跨角色 Loop 目标优先级、阻塞协调与迭代交付节奏',
    autonomyLevel: 'SUBMIT_ASSETS',
    healthScore: 3,
    active: true,
    metrics: [
      { label: '跨团队闭环率', value: '94%', trend: 'up' },
      { label: '阻塞平均消解', value: '1.8h', trend: 'down' },
    ],
  },
  {
    id: 'yEfP99g5IZw',
    name: '产品经理',
    roleGroup: 'management',
    responsibility: '挖掘用户反馈与核心指标，定义高价值需求与验收口径',
    autonomyLevel: 'CREATE_SUGGESTIONS',
    healthScore: 2,
    active: true,
    metrics: [
      { label: '需求采纳率', value: '86%', trend: 'up' },
      { label: '洞察转化周期', value: '1.2d', trend: 'neutral' },
    ],
  },
  {
    id: 'bJ12_be9kYk',
    name: '研发主管',
    roleGroup: 'management',
    responsibility: '把控技术架构演进、代码评审标准与研发吞吐稳定性',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 2,
    active: true,
    metrics: [
      { label: 'PR 首审耗时', value: '32m', trend: 'down' },
      { label: '架构债收敛', value: '+18%', trend: 'up' },
    ],
  },
  {
    id: 'KLtMgzvhtP8',
    name: '测试主管',
    roleGroup: 'management',
    responsibility: '制定质量门禁策略、回归矩阵与发布前风险评估',
    autonomyLevel: 'CREATE_SUGGESTIONS',
    healthScore: 1,
    active: true,
    metrics: [
      { label: '逃逸缺陷率', value: '0.4%', trend: 'down' },
      { label: '门禁拦截数', value: '11', trend: 'up' },
    ],
  },
  {
    id: 't5srfNtaqY8',
    name: '研发工程师',
    roleGroup: 'execution',
    responsibility: '将已评审方案转化为高质量代码、单元测试与可审查 PR',
    autonomyLevel: 'SUBMIT_ASSETS',
    healthScore: 2,
    active: true,
    metrics: [
      { label: '周均合入 PR', value: '14', trend: 'up' },
      { label: 'CI 一次通过率', value: '91%', trend: 'up' },
    ],
  },
  {
    id: 'vsSHTRnZ9p8',
    name: '测试工程师',
    roleGroup: 'execution',
    responsibility: '补充端到端与组件自动化测试，验证边界场景与回归稳定性',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 1,
    active: true,
    metrics: [
      { label: '核心覆盖率', value: '88.5%', trend: 'up' },
      { label: '不稳定用例', value: '2', trend: 'down' },
    ],
  },
  {
    id: 'SwgMsOzqiuw',
    name: '运维工程师',
    roleGroup: 'execution',
    responsibility: '维护 CI/CD 流水线、容器镜像、可观测性告警与回滚演练',
    autonomyLevel: 'SUBMIT_ASSETS',
    healthScore: 2,
    active: true,
    metrics: [
      { label: '构建平均耗时', value: '2m 14s', trend: 'down' },
      { label: '服务可用性', value: '99.96%', trend: 'neutral' },
    ],
  },
  {
    id: 'Up1trh_F8Hw',
    name: 'Ensure Web Accessibility',
    roleGroup: 'specialized',
    responsibility: '持续巡检 WCAG 2.2 AA 合规性、键盘导航、焦点管理与语义标签',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 1,
    active: true,
    metrics: [
      { label: 'WCAG AA 达标', value: '96%', trend: 'up' },
      { label: '键盘阻断项', value: '0', trend: 'down' },
    ],
  },
  {
    id: '6q03Q_Kh-H4',
    name: 'Optimize System Performance',
    roleGroup: 'specialized',
    responsibility: '监控 LCP/INP、接口 P95 延迟与包体体积，自动定位性能瓶颈',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: -1,
    active: true,
    metrics: [
      { label: 'API P95 延迟', value: '248ms', trend: 'up' },
      { label: '首屏 JS 体积', value: '142KB', trend: 'down' },
    ],
  },
  {
    id: 'Z5RnqIOqgY4',
    name: 'Harden Application Security',
    roleGroup: 'specialized',
    responsibility: '扫描依赖漏洞、权限边界、CSP 策略与输入校验，推进安全加固',
    autonomyLevel: 'CREATE_SUGGESTIONS',
    healthScore: 0,
    active: true,
    metrics: [
      { label: '高危 CVE 数', value: '0', trend: 'neutral' },
      { label: '待加固项', value: '3', trend: 'down' },
    ],
  },
];

export const SEED_TASKS: KanbanTask[] = [
  {
    id: 'SL-101',
    title: '统一工作区跨 Loop 目标对齐视图与阻塞预警规则',
    description:
      '统筹多个并行 Loop 的洞察优先级与资源冲突，当高优先级 P0/P1 任务在编码或评审阶段停滞超过 24 小时时自动触发预警。',
    stage: 'solutions',
    priority: 'P1',
    altitude: 'HIGH',
    loopId: 'nOMWV1Hacco',
    insightSummary:
      '过去两周有 3 项安全与性能修复在 PR 评审阶段等待超过 18 小时，缺少跨角色可见的阻塞聚合面板。',
    solutionProposal:
      '在统筹视图引入 SLA 阈值标色与一键分配评审人建议，同步输出周度闭环健康度摘要。',
    updatedAt: '10 分钟前',
  },
  {
    id: 'SL-102',
    title: '梳理看板筛选漏斗与关键留存埋点规范',
    description:
      '定义看板筛选器、任务抽屉展开与状态流转的语义化事件模型，支撑产品决策评估团队使用频率。',
    stage: 'discovery',
    priority: 'P2',
    altitude: 'HIGH',
    loopId: 'yEfP99g5IZw',
    insightSummary:
      '当前缺少按角色分组统计的看板操作漏斗，无法判断专项 Loop 洞察被采纳的真实转化率。',
    updatedAt: '35 分钟前',
  },
  {
    id: 'SL-103',
    title: '制定前后端契约校验与 PR 模板自动化门禁',
    description:
      '在代码仓库引入标准化 TypeScript 契约校验与 PR 变更检查清单，减少联调返工。',
    stage: 'solutions',
    priority: 'P1',
    altitude: 'MEDIUM',
    loopId: 'bJ12_be9kYk',
    insightSummary:
      '近 20 个 PR 中有 4 个因字段命名不一致触发测试回归，亟需前置静态类型约束。',
    solutionProposal:
      '通过 strict TypeScript 编译配置与 CI workflow 强制执行 typecheck + lint + test 三重门禁。',
    updatedAt: '1 小时前',
  },
  {
    id: 'SL-104',
    title: '建立发布前自动化回归矩阵与 Flaky 用例隔离机制',
    description:
      '为关键交互流转路径建立分层回归套件，自动标记连续抖动的异步断言用例。',
    stage: 'discovery',
    priority: 'P2',
    altitude: 'MEDIUM',
    loopId: 'KLtMgzvhtP8',
    insightSummary:
      '测试主管巡检发现 2 个端到端用例在并发环境下偶发超时，影响开发合入信心。',
    updatedAt: '2 小时前',
  },
  {
    id: 'SL-105',
    title: '实现看板卡片键盘流转与本地持久化状态机',
    description:
      '支持在 5 个研发阶段之间通过拖拽或键盘按钮流转卡片，自动持久化至 localStorage 并提供一键重置。',
    stage: 'coding',
    priority: 'P0',
    altitude: 'LOW',
    loopId: 't5srfNtaqY8',
    insightSummary:
      '纯鼠标拖拽无法覆盖键盘用户与触屏场景，需要同时提供语义化阶段切换控制与状态播报。',
    solutionProposal:
      '采用受控 React 状态 + localStorage schema 校验层，在卡片与详情抽屉均提供无障碍流转按钮。',
    updatedAt: '15 分钟前',
    pipeline: {
      codingTaskId: 'CT-4821',
      codingStatus: 'running',
      branch: 'stitch/kanban-state-machine-4821',
      prNumber: 12,
      prTitle: 'feat: implement accessible kanban stage transitions & storage',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/12',
      prStatus: 'draft',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '14s' },
        { name: 'lint', status: 'passed', duration: '9s' },
        { name: 'unit-tests', status: 'running', duration: '21s' },
        { name: 'vite-build', status: 'pending', duration: '-' },
      ],
    },
  },
  {
    id: 'SL-106',
    title: '补齐任务筛选、新建与抽屉交互集成测试覆盖',
    description:
      '使用 Vitest + Testing Library 验证按 Loop/职级/优先级筛选、关键字检索、新建任务与状态流转全链路。',
    stage: 'review_qa',
    priority: 'P1',
    altitude: 'LOW',
    loopId: 'vsSHTRnZ9p8',
    insightSummary:
      '核心看板交互模块需要稳定的组件级回归测试作为 CI 必过门禁。',
    solutionProposal:
      '编写覆盖渲染、多维筛选、键盘流转、弹窗表单与重置逻辑的自动化测试套件。',
    updatedAt: '42 分钟前',
    pipeline: {
      codingTaskId: 'CT-4819',
      codingStatus: 'completed',
      branch: 'stitch/vitest-kanban-coverage-4819',
      prNumber: 11,
      prTitle: 'test: add integration tests for filters, transitions and modals',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/11',
      prStatus: 'open',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '12s' },
        { name: 'lint', status: 'passed', duration: '8s' },
        { name: 'unit-tests', status: 'passed', duration: '19s' },
        { name: 'vite-build', status: 'passed', duration: '16s' },
      ],
    },
  },
  {
    id: 'SL-107',
    title: '配置 GitHub Actions CI 流水线与依赖缓存加速',
    description:
      '在 PR 事件中自动执行依赖安装、TypeScript 类型检查、ESLint、Vitest 单元测试和生产构建。',
    stage: 'done',
    priority: 'P1',
    altitude: 'LOW',
    loopId: 'SwgMsOzqiuw',
    insightSummary:
      '新初始化仓库缺少自动化验证流水线，需要在首个 PR 即建立质量门禁。',
    solutionProposal:
      '新增 .github/workflows/ci.yml 并启用 Node 22 npm 缓存，将 CI 总耗时控制在 90 秒内。',
    updatedAt: '3 小时前',
    pipeline: {
      codingTaskId: 'CT-4805',
      codingStatus: 'completed',
      branch: 'stitch/setup-github-actions-ci-4805',
      prNumber: 8,
      prTitle: 'ci: add GitHub Actions workflow for typecheck, lint, test and build',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/8',
      prStatus: 'merged',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '11s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '15s' },
        { name: 'vite-build', status: 'passed', duration: '14s' },
      ],
    },
  },
  {
    id: 'SL-108',
    title: '修复任务详情抽屉焦点管理与 WCAG 2.2 对比度达标',
    description:
      '确保抽屉与弹窗打开时自动聚焦关闭按钮或标题、Escape 键可退出并恢复焦点，同时所有徽章文字对比度 >= 4.5:1。',
    stage: 'review_qa',
    priority: 'P0',
    altitude: 'MEDIUM',
    loopId: 'Up1trh_F8Hw',
    insightSummary:
      'Web Accessibility 专项巡检发现部分浅色状态徽章对比度仅为 3.2:1，且弹窗关闭后焦点丢失。',
    solutionProposal:
      '加深语义色板文字色值至 700/800 阶，添加 role="dialog"、aria-modal 与 aria-live 播报区域。',
    updatedAt: '25 分钟前',
    pipeline: {
      codingTaskId: 'CT-4820',
      codingStatus: 'completed',
      branch: 'stitch/a11y-focus-and-contrast-4820',
      prNumber: 13,
      prTitle: 'fix(a11y): enforce WCAG AA contrast and dialog focus management',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/13',
      prStatus: 'open',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '13s' },
        { name: 'lint', status: 'passed', duration: '8s' },
        { name: 'unit-tests', status: 'passed', duration: '18s' },
        { name: 'a11y-audit', status: 'passed', duration: '24s' },
      ],
    },
  },
  {
    id: 'SL-109',
    title: '优化看板大列表重渲染与首屏指标计算缓存',
    description:
      '对多维筛选、KPI 聚合与 Loop 分组计算使用 useMemo 缓存，避免搜索输入时整页无效重排。',
    stage: 'coding',
    priority: 'P0',
    altitude: 'MEDIUM',
    loopId: '6q03Q_Kh-H4',
    insightSummary:
      'Performance 专项 Loop 监测到高频筛选输入下主线程长任务达到 84ms，健康度降至 -1。',
    solutionProposal:
      '拆分纯函数指标计算层并引入细粒度记忆化，保持单次交互 INP < 40ms。',
    updatedAt: '18 分钟前',
    pipeline: {
      codingTaskId: 'CT-4824',
      codingStatus: 'running',
      branch: 'stitch/perf-memoize-kanban-4824',
      prNumber: 14,
      prTitle: 'perf: memoize task filtering and KPI aggregations',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/14',
      prStatus: 'changes_requested',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '13s' },
        { name: 'lint', status: 'passed', duration: '9s' },
        { name: 'unit-tests', status: 'failed', duration: '22s' },
        { name: 'bundle-size', status: 'passed', duration: '10s' },
      ],
    },
  },
  {
    id: 'SL-110',
    title: '加固本地持久化反序列化校验与外部链接安全属性',
    description:
      '对 localStorage 读取的数据进行严格结构校验防止脏数据崩溃，并为所有外链 PR 补充 rel="noopener noreferrer"。',
    stage: 'done',
    priority: 'P1',
    altitude: 'MEDIUM',
    loopId: 'Z5RnqIOqgY4',
    insightSummary:
      'Application Security 专项扫描提示未经校验的本地存储解析可能导致运行时异常或非法 URL 注入。',
    solutionProposal:
      '实现白名单 URL 协议校验（仅允许 https://）与类型守卫，异常数据自动回退至安全种子集。',
    updatedAt: '5 小时前',
    pipeline: {
      codingTaskId: 'CT-4809',
      codingStatus: 'completed',
      branch: 'stitch/security-storage-validation-4809',
      prNumber: 9,
      prTitle: 'fix(security): validate localStorage schema and sanitize PR URLs',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/9',
      prStatus: 'merged',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '12s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '16s' },
        { name: 'security-scan', status: 'passed', duration: '28s' },
      ],
    },
  },
  {
    id: 'SL-111',
    title: '排查静态资源 CSP 头与第三方依赖供应链锁定',
    description:
      '审查生产构建产物的 Content-Security-Policy 建议与 package-lock 完整性校验策略。',
    stage: 'discovery',
    priority: 'P1',
    altitude: 'HIGH',
    loopId: 'Z5RnqIOqgY4',
    insightSummary:
      '建议在部署文档与 CI 中补充依赖审计步骤，防止供应链漂移。',
    updatedAt: '4 小时前',
  },
  {
    id: 'SL-112',
    title: '为移动端子视图增加紧凑折叠与触控热区优化',
    description:
      '在小于 768px 视口下折叠 Loop 架构面板并确保所有操作按钮满足 >= 36px 触控热区要求。',
    stage: 'done',
    priority: 'P3',
    altitude: 'LOW',
    loopId: 'Up1trh_F8Hw',
    insightSummary:
      '移动端用户查看看板时需要滚动过长才能看到任务列，且小按钮不易点按。',
    solutionProposal:
      '增加 Loop 架构视图展开/收起开关，优化移动端网格断点和按钮间距。',
    updatedAt: '昨天',
    pipeline: {
      codingTaskId: 'CT-4798',
      codingStatus: 'completed',
      branch: 'stitch/mobile-responsive-kanban-4798',
      prNumber: 6,
      prTitle: 'style(a11y): improve mobile touch targets and collapsible loop grid',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/6',
      prStatus: 'merged',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '11s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '14s' },
        { name: 'vite-build', status: 'passed', duration: '13s' },
      ],
    },
  },
];
