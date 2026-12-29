import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { OrchestrationHubCard } from '../components/OrchestrationHubCard';
import { SEED_LOOPS } from '../data/seedData';
import type { UseWorkflowEngineResult } from '../hooks/useWorkflowEngine';
import type { KanbanTask, TaskFilters } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { computeOverviewMetrics } from '../utils/metrics';

const DEFAULT_FILTERS: TaskFilters = {
  loopId: 'ALL',
  roleGroup: 'ALL',
  stage: 'ALL',
  priority: 'ALL',
  search: '',
};

const LOOP_MAP = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

function makeWorkflowFixture(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    requirementId: 'ISSUE-205',
    requirementTitle: '主看板工作流可见性优化',
    stage: 'dev_dispatch',
    stageIndex: 2,
    mode: 'live_github',
    lifecyclePhase: 'dispatch',
    stageLabel: '派发与协同开发',
    activeDepartment: '研发工程部',
    activeRoles: ['bJ12_be9kYk'],
    activeOwners: [
      {
        loopId: 'bJ12_be9kYk',
        name: '研发主管',
        department: '研发工程部',
        roleTitle: 'Dev Lead',
      },
    ],
    activeTaskSummary: '研发主管正在实现 Pre-PR 任务行与排期总览',
    broadcast: '研发主管已领取需求，正在编码实现主看板工作流状态行',
    updatedAt: new Date().toISOString(),
    lastSyncedAt: new Date().toISOString(),
    prNumber: null,
    runId: null,
    ciStatus: 'idle',
    source: 'live_github',
    recentCommit: null,
    queuedTasks: [],
    ...overrides,
  };
}

describe('Dashboard workflow visibility & Chinese copy cleanup (Q-01)', () => {
  it('renders a prominent "正在开发中" Pre-PR active task row when prNumber is null and stage is dev_dispatch even with zero tasks', () => {
    const workflow = makeWorkflowFixture({
      stage: 'dev_dispatch',
      lifecyclePhase: 'dispatch',
      prNumber: null,
      signalMeta: {
        issueNumber: 205,
        task: '实现 Pre-PR 实时开发任务行',
        ttlMinutes: 60,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={35}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={workflow}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    const prePrRow = screen.getByTestId('sprint-pre-pr-active-row');
    expect(screen.getByTestId('sprint-pre-pr-status')).toHaveTextContent(
      '正在开发中',
    );
    expect(screen.getByTestId('sprint-pre-pr-title')).toHaveTextContent(
      '实现 Pre-PR 实时开发任务行',
    );
    expect(screen.getByTestId('sprint-pre-pr-owner')).toHaveTextContent(
      '研发主管',
    );
    expect(screen.getByTestId('sprint-pre-pr-owner')).toHaveTextContent(
      '研发工程部',
    );
    expect(prePrRow).toHaveTextContent('派发与协同开发');
    expect(screen.getByTestId('sprint-pre-pr-broadcast')).toHaveTextContent(
      '研发主管已领取需求，正在编码实现主看板工作流状态行',
    );
    // No empty-list gap while Pre-PR active row is displayed
    expect(
      screen.queryByText(/当前筛选条件下暂无匹配任务/),
    ).not.toBeInTheDocument();
  });

  it('renders "正在需求分析中" Pre-PR active task row when prNumber is null and stage is pm_analysis', () => {
    const workflow = makeWorkflowFixture({
      stage: 'pm_analysis',
      lifecyclePhase: 'intake',
      stageLabel: '需求分析拆解',
      activeDepartment: '产品规划部',
      activeOwners: [
        {
          loopId: 'yEfP99g5IZw',
          name: '产品经理',
          department: '产品规划部',
          roleTitle: 'Product Manager',
        },
      ],
      requirementTitle: '拆解 AI Office 排期队列交互方案',
      broadcast: '产品经理正在梳理排期总览验收标准',
      prNumber: null,
    });

    render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={20}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={workflow}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    expect(screen.getByTestId('sprint-pre-pr-status')).toHaveTextContent(
      '正在需求分析中',
    );
    expect(screen.getByTestId('sprint-pre-pr-title')).toHaveTextContent(
      '拆解 AI Office 排期队列交互方案',
    );
    expect(screen.getByTestId('sprint-pre-pr-owner')).toHaveTextContent(
      '产品经理 · 产品规划部',
    );
  });

  it('does not render Pre-PR active row when workflow is idle or already backed by a PR', () => {
    const { rerender } = render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={0}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={makeWorkflowFixture({
          lifecyclePhase: 'idle',
          prNumber: null,
        })}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    expect(
      screen.queryByTestId('sprint-pre-pr-active-row'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/当前筛选条件下暂无匹配任务/),
    ).toBeInTheDocument();

    rerender(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={60}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={makeWorkflowFixture({
          stage: 'dev_dispatch',
          lifecyclePhase: 'working',
          prNumber: 206,
        })}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    expect(
      screen.queryByTestId('sprint-pre-pr-active-row'),
    ).not.toBeInTheDocument();
  });

  it('surfaces workflow.queuedTasks directly on the main dashboard with count, role, and Chinese status pills, and hides when empty', () => {
    const workflowWithQueue = makeWorkflowFixture({
      lifecyclePhase: 'idle',
      queuedTasks: [
        {
          id: 'Q-01',
          title: '主看板 Pre-PR 任务状态与排期可见性',
          role: 'dev-lead',
          priority: 'P0',
          status: 'queued',
        },
        {
          id: 'Q-02',
          title: '移动端 390px 卡片高度与交互精修',
          role: 'artist',
          priority: 'P1',
          status: 'queued',
        },
        {
          id: 'Q-03',
          title: '3D 办公室茶歇彩蛋音效调优',
          role: 'pm',
          priority: 'P2',
          status: 'scheduled',
        },
      ],
    });

    const { rerender } = render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={0}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={workflowWithQueue}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    const queueSection = screen.getByTestId('sprint-queued-tasks-section');
    expect(screen.getByTestId('sprint-queued-tasks-count')).toHaveTextContent(
      '3 项待排',
    );
    const items = within(queueSection).getAllByTestId('sprint-queued-task-item');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Q-01');
    expect(items[0]).toHaveTextContent('主看板 Pre-PR 任务状态与排期可见性');
    expect(items[0]).toHaveTextContent('研发主管');
    expect(items[0]).toHaveTextContent('下一顺位');
    expect(items[1]).toHaveTextContent('排队中');
    expect(items[2]).toHaveTextContent('已排期');

    // Collapses / hides cleanly when queuedTasks is empty
    rerender(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={0}
        filters={DEFAULT_FILTERS}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        workflow={makeWorkflowFixture({ lifecyclePhase: 'idle', queuedTasks: [] })}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    expect(
      screen.queryByTestId('sprint-queued-tasks-section'),
    ).not.toBeInTheDocument();
  });

  it('cleans CreateTaskModal copy and removes exposed internal loop IDs', () => {
    render(
      <CreateTaskModal
        isOpen={true}
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
    expect(dialog).toHaveTextContent('本地草稿箱');
    expect(dialog).not.toHaveTextContent('LOCAL DRAFT SCRATCHPAD');
    expect(dialog).not.toHaveTextContent('层级 / 海拔');
    expect(dialog).not.toHaveTextContent('Altitude');
    expect(dialog).not.toHaveTextContent('归属 Loop');

    const roleSelect = within(dialog).getByLabelText('负责角色 (8)');
    const options = within(roleSelect).getAllByRole('option');
    expect(options).toHaveLength(SEED_LOOPS.length);
    for (const loop of SEED_LOOPS) {
      expect(dialog.textContent).not.toContain(loop.id);
    }

    const altitudeSelect = within(dialog).getByLabelText('任务层级 / 影响范围');
    expect(altitudeSelect).toHaveTextContent('高（战略/架构层）');
    expect(altitudeSelect).toHaveTextContent('中（模块/体验层）');
    expect(altitudeSelect).toHaveTextContent('低（具体实现/测试层）');
  });

  it('hides raw stitch/* branch names and uses clean Chinese labels across ActiveSprintCard, LivePrStreamCard, and OrchestrationHubCard', () => {
    const samplePrTask: KanbanTask = {
      id: 'PR-205',
      title: '优化主看板工作流可见性',
      description: '示例描述',
      stage: 'review_qa',
      priority: 'P0',
      altitude: 'HIGH',
      loopId: 'bJ12_be9kYk',
      insightSummary: '示例洞察',
      progress: 80,
      updatedAt: '刚刚',
      pipeline: {
        codingTaskId: 'GH-PR-205',
        codingStatus: 'completed',
        branch: 'stitch/feat/dashboard-workflow-visibility-secret-branch',
        prNumber: 205,
        prTitle: '优化主看板工作流可见性',
        prStatus: 'open',
        checks: [{ name: 'CI', status: 'passed', duration: '1m' }],
      },
    };

    const { container: prContainer } = render(
      <LivePrStreamCard
        prTasks={[samplePrTask]}
        activePrTask={samplePrTask}
        loopMap={LOOP_MAP}
        githubPulls={[
          {
            number: 205,
            title: '优化主看板工作流可见性',
            state: 'OPEN',
            isDraft: false,
            branch: 'stitch/feat/dashboard-workflow-visibility-secret-branch',
            author: 'clara',
            url: 'https://github.com/Clara-rgb-bit/sloop/pull/205',
            updatedAt: new Date().toISOString(),
          },
        ]}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    expect(prContainer.textContent).not.toContain(
      'stitch/feat/dashboard-workflow-visibility-secret-branch',
    );
    expect(prContainer.textContent).not.toContain('LIVE PR STREAM');
    expect(prContainer.textContent).toContain('实时 · 1');

    const { container: emptyPrContainer } = render(
      <LivePrStreamCard
        prTasks={[]}
        activePrTask={null}
        loopMap={LOOP_MAP}
        githubPulls={[]}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );
    expect(emptyPrContainer.textContent).toContain('交付动态');
    expect(emptyPrContainer.textContent).not.toContain('LIVE PR STREAM');

    const { container: sprintContainer } = render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={0}
        filters={{ ...DEFAULT_FILTERS, loopId: 'bJ12_be9kYk' }}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        githubSource="live"
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );
    expect(sprintContainer.textContent).toContain('实时迭代');
    expect(sprintContainer.textContent).not.toContain('LIVE SPRINT');
    expect(sprintContainer.textContent).not.toContain('bJ12_be9kYk');

    const workflow = makeWorkflowFixture({ prNumber: 205 });
    const mockEngine: UseWorkflowEngineResult = {
      workflow,
      isReplaying: false,
      toggleReplay: vi.fn(),
      selectLifecyclePhase: vi.fn(),
      selectStageOverride: vi.fn(),
      clearManualOverride: vi.fn(),
      hasManualOverride: false,
      officeModeOverride: 'auto',
      officeActivityMode: 'work',
      setOfficeModeOverride: vi.fn(),
      claraSyncPulse: false,
      claraSyncSeq: 0,
      refreshWorkflow: vi.fn(),
    };
    const metrics = computeOverviewMetrics(SEED_LOOPS, [samplePrTask]);

    const { container: hubContainer } = render(
      <OrchestrationHubCard
        loops={SEED_LOOPS}
        tasks={[samplePrTask]}
        activePrTask={samplePrTask}
        workflowEngine={mockEngine}
        metrics={metrics}
        githubSource="live"
        selectedLoopId="ALL"
        taskCountByLoop={new Map()}
        closureRate="100%"
        onSelectLoop={vi.fn()}
        onClearLoopFilter={vi.fn()}
      />,
    );

    expect(hubContainer.textContent).not.toContain('LIVE 3D WEBGL OFFICE');
    expect(hubContainer.textContent).not.toContain('LIVE 2.5D OFFICE');
    expect(hubContainer.textContent).not.toContain('CI PASS');
    expect(hubContainer.textContent).not.toContain('CI RUN');
    expect(hubContainer.textContent).not.toContain('CI FAIL');
    expect(hubContainer.textContent).toMatch(/3D 实时办公场景|2\.5D 实时办公场景/);
  });
});
