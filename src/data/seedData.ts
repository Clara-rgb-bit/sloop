import {
  PERMANENT_LOOP_IDS,
  PERMANENT_LOOP_ROSTER,
} from '../../shared/loopRoster';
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
    description:
      '个人秘书与全局统筹中枢，主动巡检各工位 PR/CI/门禁/部署进度、同步实时状态并驱动阶段切换与杂活统筹',
  },
  {
    id: 'management',
    label: '管理与统筹层',
    englishLabel: 'Management',
    description: '融合产品规划、研发与运维交付、测试策略与自动化质量门禁',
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
  defaultProgress: number;
}[] = [
  {
    id: 'discovery',
    label: '问题发现',
    englishLabel: 'Discovery',
    accent: '#8b5cf6',
    defaultProgress: 20,
  },
  {
    id: 'solutions',
    label: '方案评估',
    englishLabel: 'Solutions',
    accent: '#a78bfa',
    defaultProgress: 42,
  },
  {
    id: 'coding',
    label: '编码执行',
    englishLabel: 'Coding',
    accent: '#06b6d4',
    defaultProgress: 68,
  },
  {
    id: 'review_qa',
    label: 'PR 评审与测试',
    englishLabel: 'Review & QA',
    accent: '#f59e0b',
    defaultProgress: 86,
  },
  {
    id: 'done',
    label: '已完成',
    englishLabel: 'Done',
    accent: '#10b981',
    defaultProgress: 100,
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

export const SEED_LOOPS: LoopAgent[] = PERMANENT_LOOP_ROSTER.map((entry) => ({
  id: entry.loopId,
  employeeCode: entry.employeeCode,
  name: entry.name,
  shortName: entry.shortName,
  roleGroup: entry.roleGroup,
  responsibility: entry.responsibility,
  autonomyLevel: entry.autonomyLevel,
  healthScore: entry.healthScore,
  active: entry.active,
  accentColor: entry.accentColor,
  metrics: entry.metrics.map((metric) => ({ ...metric })),
}));

export const VALID_LOOP_IDS = new Set(PERMANENT_LOOP_IDS);

export const SEED_TASKS: KanbanTask[] = [
  {
    id: 'SL-408',
    title: '异步调度引擎重构与优先级队列背压控制',
    description:
      '将旧版串行队列替换为支持优先级抢占与指数退避重试的 SchedulerPool，降低 8 Loop 并发编排延迟并提升吞吐量。',
    stage: 'review_qa',
    priority: 'P0',
    altitude: 'HIGH',
    loopId: 'bJ12_be9kYk',
    insightSummary:
      '多 Loop 并发触发代码生成与回归扫描时，旧队列连接存在 62ms 队头阻塞。',
    solutionProposal:
      '引入单例 SchedulerPool 连接池、1500ms 超时熔断与指数退避重试策略，并补齐并发单测。',
    progress: 84,
    updatedAt: '6 分钟前',
    pipeline: {
      codingTaskId: 'CT-5108',
      codingStatus: 'completed',
      branch: 'stitch/async-scheduler-pool-408',
      prNumber: 1284,
      prTitle: 'perf(engine): replace legacyQueue with priority SchedulerPool',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1284',
      prStatus: 'open',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '11s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '18s' },
        { name: 'vite-build', status: 'passed', duration: '14s' },
      ],
      diffPreview: {
        filePath: 'src/engine/scheduler.ts',
        additions: 18,
        deletions: 4,
        lines: [
          {
            type: 'context',
            lineNumber: 42,
            content: 'export async function dispatchLoop(task: LoopTask) {',
          },
          {
            type: 'remove',
            lineNumber: 43,
            content: '  const queue = await legacyQueue.connect();',
          },
          {
            type: 'remove',
            lineNumber: 44,
            content: '  return queue.push(task.payload);',
          },
          {
            type: 'add',
            lineNumber: 43,
            content: '  const pool = SchedulerPool.getInstance();',
          },
          {
            type: 'add',
            lineNumber: 44,
            content: '  return await pool.enqueueWithPriority(task, {',
          },
          {
            type: 'add',
            lineNumber: 45,
            content: '    timeoutMs: 1500,',
          },
          {
            type: 'add',
            lineNumber: 46,
            content: "    retryPolicy: 'exponential-backoff'",
          },
          {
            type: 'add',
            lineNumber: 47,
            content: '  });',
          },
          {
            type: 'context',
            lineNumber: 48,
            content: '}',
          },
        ],
      },
    },
  },
  {
    id: 'SL-409',
    title: '补齐 Bento 展示台、3D 虚拟办公室与 PR 审查交互集成测试套件',
    description:
      '由测试主管统一编写并执行 8 Loop 拓扑切换、角色联动与筛选、PR 审查合并与 localStorage v3 持久化自动化测试。',
    stage: 'review_qa',
    priority: 'P1',
    altitude: 'MEDIUM',
    loopId: 'KLtMgzvhtP8',
    insightSummary:
      '架构演进至 8 Loop 协同模型后，需要同步回归测试断言以确保零脏数据残留与零回归缺陷。',
    solutionProposal:
      '采用 Vitest + Testing Library 覆盖核心交互闭环，并在 CI 中强制作为合并门禁。',
    progress: 90,
    updatedAt: '14 分钟前',
    pipeline: {
      codingTaskId: 'CT-5109',
      codingStatus: 'completed',
      branch: 'stitch/vitest-bento-8loop-suite-409',
      prNumber: 1286,
      prTitle: 'test(bento): verify 8-loop virtual office, role filters & PR merge',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1286',
      prStatus: 'open',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '10s' },
        { name: 'lint', status: 'passed', duration: '6s' },
        { name: 'unit-tests', status: 'passed', duration: '15s' },
        { name: 'vite-build', status: 'passed', duration: '13s' },
      ],
      diffPreview: {
        filePath: 'src/__tests__/App.test.tsx',
        additions: 24,
        deletions: 6,
        lines: [
          {
            type: 'context',
            lineNumber: 18,
            content: "describe('Dark Interactive Bento Showcase', () => {",
          },
          {
            type: 'remove',
            lineNumber: 19,
            content: "  expect(screen.getByTestId('kpi-active-loops')).toHaveTextContent('10');",
          },
          {
            type: 'add',
            lineNumber: 19,
            content: "  expect(screen.getByTestId('active-loops-ratio')).toHaveTextContent('8/8');",
          },
          {
            type: 'add',
            lineNumber: 20,
            content: "  await user.click(screen.getByRole('button', { name: /审查并合并/ }));",
          },
          {
            type: 'add',
            lineNumber: 21,
            content: "  expect(window.localStorage.getItem(STORAGE_KEY)).toContain('\"merged\"');",
          },
          {
            type: 'context',
            lineNumber: 22,
            content: '});',
          },
        ],
      },
    },
  },
  {
    id: 'SL-410',
    title: '修复暗黑 Bento 抽屉焦点陷阱与 WCAG 2.2 AA 对比度校验',
    description:
      '确保所有暗黑玻璃态弹窗、任务创建弹层与侧滑抽屉满足 >= 4.5:1 对比度、焦点自动回落及 Escape 键退出。',
    stage: 'review_qa',
    priority: 'P0',
    altitude: 'MEDIUM',
    loopId: 'Up1trh_F8Hw',
    insightSummary:
      'Web Accessibility 专项巡检确认碳黑画布 #09090B 上主文字 #FAFAFA 与次文字 #A1A1AA 均满足 AA 标准。',
    solutionProposal:
      '为侧滑抽屉与虚拟办公室角色节点补充语义化 ARIA 属性、键盘焦点轮廓与 prefers-reduced-motion 降级策略。',
    progress: 92,
    updatedAt: '22 分钟前',
    pipeline: {
      codingTaskId: 'CT-5110',
      codingStatus: 'completed',
      branch: 'stitch/a11y-dark-bento-wcag-410',
      prNumber: 1285,
      prTitle: 'fix(a11y): enforce WCAG 2.2 AA contrast & reduced-motion spotlight',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1285',
      prStatus: 'open',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '11s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '16s' },
        { name: 'a11y-audit', status: 'passed', duration: '19s' },
      ],
      diffPreview: {
        filePath: 'src/styles/global.css',
        additions: 14,
        deletions: 3,
        lines: [
          {
            type: 'context',
            lineNumber: 112,
            content: '@media (prefers-reduced-motion: reduce) {',
          },
          {
            type: 'remove',
            lineNumber: 113,
            content: '  .bento-card { transition: border-color 0.25s ease; }',
          },
          {
            type: 'add',
            lineNumber: 113,
            content: '  .bento-card::before { display: none; }',
          },
          {
            type: 'add',
            lineNumber: 114,
            content: '  .pulse-dot, .node-pulse { animation: none; }',
          },
          {
            type: 'context',
            lineNumber: 115,
            content: '}',
          },
        ],
      },
    },
  },
  {
    id: 'SL-411',
    title: '优化 Bento 径向聚光灯与高频筛选记忆化缓存',
    description:
      '对 Bento 卡片的鼠标聚光灯追踪与任务流多维筛选做细粒度 useMemo 与 CSS 变量更新，保持 INP < 32ms。',
    stage: 'coding',
    priority: 'P1',
    altitude: 'MEDIUM',
    loopId: '6q03Q_Kh-H4',
    insightSummary:
      'Performance 专项 Loop 监测到高频搜索与鼠标移动若触发 React 重渲染会增加主线程开销。',
    solutionProposal:
      '直接通过 DOM ref 写入 --mouse-x / --mouse-y CSS 自定义属性，零 React 重渲染开销。',
    progress: 72,
    updatedAt: '31 分钟前',
    pipeline: {
      codingTaskId: 'CT-5112',
      codingStatus: 'running',
      branch: 'stitch/perf-spotlight-css-vars-411',
      prNumber: 1287,
      prTitle: 'perf(ui): drive bento radial spotlight via zero-rerender CSS vars',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1287',
      prStatus: 'draft',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '10s' },
        { name: 'lint', status: 'passed', duration: '6s' },
        { name: 'unit-tests', status: 'running', duration: '14s' },
        { name: 'bundle-size', status: 'passed', duration: '8s' },
      ],
      diffPreview: {
        filePath: 'src/components/BentoCard.tsx',
        additions: 11,
        deletions: 5,
        lines: [
          {
            type: 'context',
            lineNumber: 24,
            content: 'const handleMouseMove = (e: MouseEvent<HTMLElement>) => {',
          },
          {
            type: 'remove',
            lineNumber: 25,
            content: '  setCoords({ x: e.clientX, y: e.clientY });',
          },
          {
            type: 'add',
            lineNumber: 25,
            content: '  const rect = e.currentTarget.getBoundingClientRect();',
          },
          {
            type: 'add',
            lineNumber: 26,
            content: "  e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);",
          },
          {
            type: 'add',
            lineNumber: 27,
            content: "  e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);",
          },
          {
            type: 'context',
            lineNumber: 28,
            content: '};',
          },
        ],
      },
    },
  },
  {
    id: 'SL-412',
    title: '统一跨 Loop 日常进度对齐与阻塞 SLA 自动提醒',
    description:
      'Clara 作为个人秘书与全局统筹中枢，持续轮询巡检各工位 PR、CI、专项门禁与部署进度，实时同步状态驱动阶段切换，并承接跨角色杂活统筹与超时提醒。',
    stage: 'solutions',
    priority: 'P1',
    altitude: 'HIGH',
    loopId: 'nOMWV1Hacco',
    insightSummary:
      '8 Loop 协作链路需要由 Clara 主动巡检各工位状态并同步至实时办公室，避免 PR/CI/门禁信息割裂。',
    solutionProposal:
      '由 Clara 持续轮询 GitHub 与工作流状态，触发阶段交接动画与实时播报，并在抽屉中沉淀巡检与杂活统筹清单。',
    progress: 48,
    updatedAt: '45 分钟前',
  },
  {
    id: 'SL-413',
    title: '规划暗黑 Bento 展示台核心指标卡片与用户故事拆解',
    description:
      '梳理研发主管、测试主管与专项 Loop 在商业展示台中的关键信息层级与交互闭环路径。',
    stage: 'discovery',
    priority: 'P2',
    altitude: 'HIGH',
    loopId: 'yEfP99g5IZw',
    insightSummary:
      '传统 5 列均分看板信息密度分散，商业级非对称 Bento 布局可在一屏内凸显编排中枢与 PR 代码流。',
    progress: 26,
    updatedAt: '1 小时前',
  },
  {
    id: 'SL-414',
    title: '升级本地持久化至 v3 Schema 校验与外链安全白名单',
    description:
      '升级 localStorage 存储键至 sloop_dashboard_tasks_v3，自动过滤旧版 10-Loop 脏数据并强制校验 https PR 外链。',
    stage: 'done',
    priority: 'P1',
    altitude: 'MEDIUM',
    loopId: 'Z5RnqIOqgY4',
    insightSummary:
      'Application Security 专项审计要求旧缓存平滑隔离，杜绝无效 Loop ID 与非安全协议注入。',
    solutionProposal:
      '在 storage.ts 增加版本键升级与 VALID_LOOP_IDS 白名单校验，异常数据自动回退至安全种子集。',
    progress: 100,
    updatedAt: '2 小时前',
    pipeline: {
      codingTaskId: 'CT-5096',
      codingStatus: 'completed',
      branch: 'stitch/security-storage-v3-guard-414',
      prNumber: 1280,
      prTitle: 'fix(security): upgrade storage key to v3 and enforce Loop ID guard',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1280',
      prStatus: 'merged',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '11s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '15s' },
        { name: 'security-scan', status: 'passed', duration: '22s' },
      ],
      diffPreview: {
        filePath: 'src/utils/storage.ts',
        additions: 9,
        deletions: 2,
        lines: [
          {
            type: 'remove',
            lineNumber: 4,
            content: "export const STORAGE_KEY = 'sloop_dashboard_tasks_v1';",
          },
          {
            type: 'add',
            lineNumber: 4,
            content: "export const STORAGE_KEY = 'sloop_dashboard_tasks_v3';",
          },
          {
            type: 'context',
            lineNumber: 24,
            content: "  typeof candidate.loopId === 'string' &&",
          },
          {
            type: 'add',
            lineNumber: 25,
            content: '  VALID_LOOP_IDS.has(candidate.loopId) &&',
          },
        ],
      },
    },
  },
  {
    id: 'SL-415',
    title: '配置 Cloudflare Pages 生产构建与 CI 自动化发布流水线',
    description:
      '由研发主管统筹 CI/CD 流水线，确保 PR 阶段执行 typecheck / lint / test / build，并在合入 main 后自动发布至 Cloudflare Pages。',
    stage: 'done',
    priority: 'P1',
    altitude: 'LOW',
    loopId: 'bJ12_be9kYk',
    insightSummary:
      '合并原运维职责后，由研发主管统一保障构建产物根路径 / 兼容性与 Cloudflare Pages 发布稳定性。',
    solutionProposal:
      '保持 vite.config.ts 生产构建 base 为 /，并固化 GitHub Actions Node 22 缓存流水线与 Cloudflare Pages 自动部署。',
    progress: 100,
    updatedAt: '3 小时前',
    pipeline: {
      codingTaskId: 'CT-5092',
      codingStatus: 'completed',
      branch: 'stitch/ci-cloudflare-pages-base-415',
      prNumber: 1278,
      prTitle: 'ci: verify root production base path and Cloudflare Pages deploy',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1278',
      prStatus: 'merged',
      checks: [
        { name: 'typecheck', status: 'passed', duration: '10s' },
        { name: 'lint', status: 'passed', duration: '7s' },
        { name: 'unit-tests', status: 'passed', duration: '14s' },
        { name: 'vite-build', status: 'passed', duration: '13s' },
      ],
    },
  },
];
