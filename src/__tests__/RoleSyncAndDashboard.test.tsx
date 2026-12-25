import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { SecurityGatewayCard } from '../components/SecurityGatewayCard';
import {
  buildWallScreensSnapshot,
  VirtualOfficeStage,
} from '../components/VirtualOfficeStage';
import { WORKFLOW_STAGES } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  DEFAULT_WORKFLOW_STATE,
  formatRoleOverheadBubble,
} from '../services/workflowState';
import type {
  ResolvedWorkflowState,
  RoleTaskState,
  WorkflowGatewayTelemetry,
} from '../types/workflow';

const NOW_ISO = new Date().toISOString();
const FUTURE_ISO = new Date(Date.now() + 30 * 60 * 1000).toISOString();

const SAMPLE_ROLES: Record<string, RoleTaskState> = {
  'dev-lead': {
    roleId: 'dev-lead',
    stage: 'developing',
    stageLabel: '开发中',
    progress: 50,
    taskId: 'SL-701',
    taskTitle: 'Per-Role Task Sync UI',
    statusText: '实现角色进度条与交接气泡',
    from: 'pm',
    prNumber: 142,
    updatedAt: NOW_ISO,
    ttlMinutes: 30,
    expiresAt: FUTURE_ISO,
  },
  'qa-lead': {
    roleId: 'qa-lead',
    stage: 'review',
    stageLabel: '验收中',
    progress: 75,
    taskId: 'SL-701',
    taskTitle: 'Per-Role Task Sync UI',
    statusText: '核验 PR #142 单测与无障碍',
    from: 'dev-lead',
    prNumber: 142,
    updatedAt: NOW_ISO,
    ttlMinutes: 30,
    expiresAt: FUTURE_ISO,
  },
  pm: {
    roleId: 'pm',
    stage: 'idle',
    stageLabel: '待命',
    progress: 0,
    statusText: '待命中',
    updatedAt: NOW_ISO,
    ttlMinutes: 30,
    expiresAt: FUTURE_ISO,
  },
};

function makeWorkflow(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    ...DEFAULT_WORKFLOW_STATE,
    mode: 'live_github',
    stage: 'pr_review',
    stageIndex: 3,
    lifecyclePhase: 'working',
    stageLabel: '提交 PR 与代码审查',
    activeDepartment: '研发工程部 · 质量保障部',
    activeOwners: [],
    activeTaskSummary: 'Per-Role Task Sync UI',
    lastSyncedAt: NOW_ISO,
    ciStatus: 'passing',
    source: 'live_github',
    roles: SAMPLE_ROLES,
    ...overrides,
  };
}

describe('Per-Role Overhead Bubbles & Character Drawer Progress UI', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats concise stage + progress overhead bubble for working roles and keeps idle roles clean', () => {
    const working = formatRoleOverheadBubble(
      SAMPLE_ROLES['dev-lead'],
      '默认气泡',
      false,
    );
    expect(working).toEqual({ text: '开发中 · 50%', isWorking: true });

    const idle = formatRoleOverheadBubble(SAMPLE_ROLES.pm, '待命巡检', false);
    expect(idle).toEqual({ text: '待命巡检', isWorking: false });
    expect(idle.text).not.toContain('0%');

    const breakMode = formatRoleOverheadBubble(
      SAMPLE_ROLES['dev-lead'],
      '茶歇中',
      true,
    );
    expect(breakMode).toEqual({ text: '茶歇中', isWorking: false });
  });

  it('renders single continuous progress bar, stage/pct, task info, handoff badge, and updated time without fake timer progression', () => {
    vi.useFakeTimers();

    const workflow = makeWorkflow();
    const { rerender } = render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        selectedLoopId="bJ12_be9kYk"
        selectedCollaboratorId={null}
        workflow={workflow}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map([['bJ12_be9kYk', 2]])}
        activePrNumber={142}
        activePrCiLabel="CI 通过"
        activePrCiTone="emerald"
        githubActionsSummary="CI 正常"
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId('office-character-drawer');
    expect(drawer).toBeInTheDocument();

    // Single continuous progress bar (exact ARIA progressbar)
    const bar = screen.getByTestId('drawer-progress-bar');
    expect(bar).toHaveAttribute('role', 'progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');

    expect(screen.getByTestId('drawer-stage-label')).toHaveTextContent('开发中');
    expect(screen.getByTestId('drawer-progress-pct')).toHaveTextContent('50%');
    expect(screen.getByTestId('drawer-task-info')).toHaveTextContent(
      'SL-701 · Per-Role Task Sync UI',
    );
    expect(screen.getByTestId('drawer-handoff-from')).toHaveTextContent(
      '交接自 产品经理',
    );
    expect(screen.getByTestId('drawer-status-summary')).toHaveTextContent(
      '实现角色进度条与交接气泡',
    );
    expect(screen.getByTestId('drawer-updated-time')).toHaveTextContent(
      '最近更新',
    );

    // Advance fake timers by 15 seconds — progress MUST stay deterministically at 50% (zero fake 1%/sec timer)
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByTestId('drawer-progress-pct')).toHaveTextContent('50%');
    expect(screen.getByTestId('drawer-progress-bar')).toHaveAttribute(
      'aria-valuenow',
      '50',
    );

    // Switching focus to an idle role shows 0% / 待命 without handoff badge
    rerender(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        selectedLoopId="yEfP99g5IZw"
        selectedCollaboratorId={null}
        workflow={workflow}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map()}
        activePrNumber={142}
        activePrCiLabel="CI 通过"
        activePrCiTone="emerald"
        githubActionsSummary="CI 正常"
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={vi.fn()}
      />,
    );
    expect(screen.getByTestId('drawer-stage-label')).toHaveTextContent('待命');
    expect(screen.getByTestId('drawer-progress-pct')).toHaveTextContent('0%');
    expect(screen.queryByTestId('drawer-handoff-from')).not.toBeInTheDocument();
  });
});

describe('Lower Bento Dashboard Cards Per-Role & Gateway Integration', () => {
  const loopMap = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

  it('ActiveSprintCard displays synced per-role assignment strip and live task progress badge', () => {
    const onChangeFilters = vi.fn();
    const prTask = {
      ...SEED_TASKS[0],
      id: 'SL-701',
      title: 'Per-Role Task Sync UI',
      progress: 40,
      pipeline: {
        ...SEED_TASKS[0].pipeline!,
        prNumber: 142,
      },
    };

    render(
      <ActiveSprintCard
        tasks={[prTask]}
        totalCount={1}
        sprintProgress={50}
        filters={{
          loopId: 'ALL',
          roleGroup: 'ALL',
          stage: 'ALL',
          priority: 'ALL',
          search: '',
        }}
        loopMap={loopMap}
        activePrTaskId="SL-701"
        workflowRoles={SAMPLE_ROLES}
        githubSource="live"
        onChangeFilters={onChangeFilters}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    expect(screen.getByTestId('sprint-active-roles-strip')).toBeInTheDocument();
    expect(screen.getByTestId('sprint-role-chip-dev-lead')).toHaveTextContent(
      '研发主管',
    );
    expect(screen.getByTestId('sprint-role-chip-dev-lead')).toHaveTextContent(
      '开发中 · 50%',
    );
    expect(screen.getByTestId('sprint-role-sync-badge-SL-701')).toHaveTextContent(
      '开发中 · 50%',
    );

    // Clicking a synced role chip filters by that role's Loop ID
    fireEvent.click(screen.getByTestId('sprint-role-chip-dev-lead'));
    expect(onChangeFilters).toHaveBeenCalledWith(
      expect.objectContaining({ loopId: 'bJ12_be9kYk' }),
    );
  });

  it('LivePrStreamCard highlights and badges PR referenced by active roles', () => {
    const prTask = {
      ...SEED_TASKS[0],
      id: 'PR-142',
      title: 'feat: per-role task sync',
      pipeline: {
        ...SEED_TASKS[0].pipeline!,
        prNumber: 142,
        prTitle: 'feat: per-role task sync',
      },
    };

    render(
      <LivePrStreamCard
        prTasks={[prTask]}
        activePrTask={prTask}
        loopMap={loopMap}
        workflowRoles={SAMPLE_ROLES}
        githubPulls={[
          {
            number: 142,
            title: 'feat: per-role task sync',
            state: 'OPEN',
            isDraft: false,
            branch: 'feat/role-sync',
            author: 'Clara-rgb-bit',
            updatedAt: NOW_ISO,
            url: 'https://github.com/Clara-rgb-bit/sloop/pull/142',
          },
        ]}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const activeBanner = screen.getByTestId('pr-active-role-badge-142');
    expect(activeBanner).toHaveTextContent('研发主管 · 开发中 50%');
    expect(activeBanner).toHaveTextContent('测试主管 · 验收中 75%');
    expect(screen.getByTestId('github-pr-role-badge-142')).toHaveTextContent(
      '研发主管 · 开发中',
    );
  });

  it('SecurityGatewayCard shows honest neutral pending fallback when unsynced and live telemetry when synced', () => {
    const specializedLoops = SEED_LOOPS.filter(
      (loop) => loop.roleGroup === 'specialized',
    );

    const { rerender } = render(
      <SecurityGatewayCard
        specializedLoops={specializedLoops}
        selectedLoopId="ALL"
        gateway={null}
        onSelectLoop={vi.fn()}
      />,
    );

    // Honest neutral fallback — zero hardcoded 98.5% or fake 0 阻断告警
    expect(
      screen.getByRole('heading', { name: '安全与无障碍门禁 · 待同步' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('gateway-wcag-status')).toHaveTextContent('待同步');
    expect(screen.getByTestId('gateway-security-status')).toHaveTextContent(
      '待同步',
    );
    expect(screen.getByTestId('gateway-loop-val-Up1trh_F8Hw')).toHaveTextContent(
      '待同步',
    );

    // Live synced gateway telemetry
    const liveGateway: WorkflowGatewayTelemetry = {
      wcag: { complianceRate: 99.2, status: 'pass', summary: '99.2% · 通过' },
      security: { blockingAlerts: 0, status: 'pass', summary: '0 阻断告警' },
      loops: {
        a11y: { value: 'WCAG 99.2%', status: 'pass' },
        perf: { value: 'LCP 0.7s', status: 'pass' },
        security: { value: '0 告警', status: 'pass' },
      },
      updatedAt: NOW_ISO,
    };

    rerender(
      <SecurityGatewayCard
        specializedLoops={specializedLoops}
        selectedLoopId="ALL"
        gateway={liveGateway}
        onSelectLoop={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: '安全与无障碍门禁 · 0 阻断告警' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('gateway-wcag-status')).toHaveTextContent(
      '99.2% · 通过',
    );
    expect(screen.getByTestId('gateway-security-status')).toHaveTextContent(
      '0 阻断告警',
    );
    expect(screen.getByTestId('gateway-loop-val-Up1trh_F8Hw')).toHaveTextContent(
      'WCAG 99.2%',
    );
    expect(screen.getByTestId('gateway-loop-val-6q03Q_Kh-H4')).toHaveTextContent(
      'LCP 0.7s',
    );
    expect(screen.getByTestId('gateway-loop-val-Z5RnqIOqgY4')).toHaveTextContent(
      '0 告警',
    );
  });

  it('SecurityGatewayCard renders concise heading suffix and loop pill fallbacks for status-only gateway', () => {
    const specializedLoops = SEED_LOOPS.filter(
      (loop) => loop.roleGroup === 'specialized',
    );

    const statusOnlyGateway: WorkflowGatewayTelemetry = {
      wcag: { status: 'pass', summary: 'WCAG 2.2 AA 巡检通过' },
      security: { status: 'pass', summary: '安全巡检全部通过，无高危风险' },
      updatedAt: NOW_ISO,
    };

    render(
      <SecurityGatewayCard
        specializedLoops={specializedLoops}
        selectedLoopId="ALL"
        gateway={statusOnlyGateway}
        onSelectLoop={vi.fn()}
      />,
    );

    // Heading suffix must stay concise ('通过') rather than repeating the long summary
    expect(
      screen.getByRole('heading', { name: '安全与无障碍门禁 · 通过' }),
    ).toBeInTheDocument();
    // a11y and security loop pills fall back to status label instead of '待同步'
    expect(screen.getByTestId('gateway-loop-val-Up1trh_F8Hw')).toHaveTextContent(
      '通过',
    );
    expect(screen.getByTestId('gateway-loop-val-Z5RnqIOqgY4')).toHaveTextContent(
      '通过',
    );
    // perf loop has no top-level metric fallback and remains '待同步'
    expect(screen.getByTestId('gateway-loop-val-6q03Q_Kh-H4')).toHaveTextContent(
      '待同步',
    );
  });
});

describe('Product Command Wall activeWorkingRoles fallback (pre-PR stages)', () => {
  const getStageDef = (id: string) => {
    const found = WORKFLOW_STAGES.find((s) => s.id === id);
    if (!found) throw new Error(`Unknown stage: ${id}`);
    return found;
  };

  it('falls back to workflow.activeRoles during active pre-PR stages when workflow.roles is empty', () => {
    const stageDef = getStageDef('pm_analysis');
    const workflow = makeWorkflow({
      stage: 'pm_analysis',
      stageIndex: 1,
      lifecyclePhase: 'dispatch',
      stageLabel: '产品分析与拆解',
      roles: {},
      activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    });

    const snapshot = buildWallScreensSnapshot({
      workflow,
      stageDef,
      isBreakMode: false,
      activePrCiTone: 'slate',
      activePrCiLabel: 'STANDBY',
    });

    expect(snapshot.totalRoles).toBe(8);
    expect(snapshot.activeWorkingRoles).toBe(2);
    expect(snapshot.roles.filter((r) => r.isWorking).map((r) => r.roleId)).toEqual([
      'clara',
      'pm',
    ]);
    expect(snapshot.roles.find((r) => r.roleId === 'pm')?.stageLabel).toBe(
      '产品分析与拆解',
    );
  });

  it('falls back to stageDef.activeRoles when both workflow.roles and workflow.activeRoles are empty', () => {
    const stageDef = getStageDef('dev_dispatch');
    const workflow = makeWorkflow({
      stage: 'dev_dispatch',
      stageIndex: 2,
      lifecyclePhase: 'working',
      stageLabel: '研发派发与编码',
      roles: {},
      activeRoles: [],
    });

    const snapshot = buildWallScreensSnapshot({
      workflow,
      stageDef,
      isBreakMode: false,
      activePrCiTone: 'slate',
      activePrCiLabel: 'STANDBY',
    });

    expect(snapshot.activeWorkingRoles).toBe(stageDef.activeRoles.length);
    expect(snapshot.activeWorkingRoles).toBeGreaterThan(0);
    expect(snapshot.roles.filter((r) => r.isWorking).map((r) => r.roleId)).toEqual([
      'dev-lead',
      'qa-lead',
    ]);
  });

  it('preserves explicit idle role overrides and keeps 0 active working roles during break mode or idle lifecycle', () => {
    const pmStage = getStageDef('pm_analysis');
    const workflowWithExplicitIdle = makeWorkflow({
      stage: 'pm_analysis',
      stageIndex: 1,
      lifecyclePhase: 'dispatch',
      stageLabel: '产品分析与拆解',
      roles: {
        pm: SAMPLE_ROLES.pm, // explicit idle
      },
      activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
    });

    const partialSnapshot = buildWallScreensSnapshot({
      workflow: workflowWithExplicitIdle,
      stageDef: pmStage,
      isBreakMode: false,
      activePrCiTone: 'slate',
      activePrCiLabel: 'STANDBY',
    });
    // pm has explicit idle state, so only clara falls back to working
    expect(partialSnapshot.activeWorkingRoles).toBe(1);
    expect(partialSnapshot.roles.find((r) => r.roleId === 'pm')?.isWorking).toBe(false);

    const breakSnapshot = buildWallScreensSnapshot({
      workflow: makeWorkflow({
        stage: 'pm_analysis',
        stageIndex: 1,
        lifecyclePhase: 'dispatch',
        roles: {},
        activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
      }),
      stageDef: pmStage,
      isBreakMode: true,
      activePrCiTone: 'slate',
      activePrCiLabel: 'STANDBY',
    });
    expect(breakSnapshot.activeWorkingRoles).toBe(0);

    const idleSnapshot = buildWallScreensSnapshot({
      workflow: makeWorkflow({
        stage: 'intake_translate',
        stageIndex: 0,
        lifecyclePhase: 'idle',
        roles: {},
        activeRoles: ['nOMWV1Hacco'],
      }),
      stageDef: getStageDef('intake_translate'),
      isBreakMode: false,
      activePrCiTone: 'slate',
      activePrCiLabel: 'STANDBY',
    });
    expect(idleSnapshot.activeWorkingRoles).toBe(0);
  });
});
