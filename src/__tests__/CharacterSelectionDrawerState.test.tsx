import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import {
  buildCharacters3D,
  buildFocusedCharacterDetail,
  VirtualOfficeStage,
} from '../components/VirtualOfficeStage';
import { TEMPORARY_COLLABORATORS } from '../data/officeCharacters';
import { SEED_LOOPS } from '../data/seedData';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import claraLlmPilotCssRaw from '../styles/claraLlmPilot.css?raw';
import globalCssRaw from '../styles/global.css?raw';
import virtualOfficeCssRaw from '../styles/virtualOfficeStage.css?raw';
import type { ResolvedWorkflowState, RoleTaskState } from '../types/workflow';

const NOW_ISO = new Date().toISOString();
const EXPIRED_ISO = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const FUTURE_ISO = new Date(Date.now() + 30 * 60 * 1000).toISOString();

function makeWorkflow(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    ...DEFAULT_WORKFLOW_STATE,
    mode: 'live_github',
    stage: 'dev_dispatch',
    stageIndex: 2,
    lifecyclePhase: 'dispatch',
    stageLabel: '派发与协同开发',
    activeDepartment: '研发工程部',
    activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
    activeOwners: [],
    activeTaskSummary: 'SL-777 · 修复虚拟办公室角色选中与抽屉状态',
    requirementId: 'SL-777',
    requirementTitle: '修复虚拟办公室角色选中与抽屉状态',
    lastSyncedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ciStatus: 'passing',
    source: 'live_github',
    roles: {},
    ...overrides,
  };
}

describe('Character Selection & Drawer State Regressions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('Bug 1: selecting 研发工程师 (temp-dev-engineer) in intake_translate focuses 研发工程师 instead of 研发主管 across 2D, roster, and keyboard shortcut', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Switch to 派活 (intake_translate), where temp-dev-engineer is NOT in activeTempIds
    await user.click(screen.getByTestId('lifecycle-phase-intake'));
    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toHaveAttribute('data-stage', 'intake_translate');

    // 1) Click 2D fallback ambient resident button for 研发工程师 (dev-eng)
    await user.click(within(stage).getByTestId('ambient-resident-dev-eng'));

    const drawer = screen.getByTestId('office-character-drawer');
    expect(drawer).toHaveTextContent('研发工程师');
    expect(drawer).not.toHaveTextContent('研发主管（');
    expect(screen.getByTestId('drawer-stage-label')).toHaveTextContent('在岗待命');
    expect(screen.getByTestId('drawer-progress-pct')).toHaveTextContent('0%');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发工程师');

    // Close drawer
    await user.click(screen.getByTestId('office-drawer-close-btn'));
    expect(screen.queryByTestId('office-character-drawer')).not.toBeInTheDocument();

    // 2) Select 研发工程师 via member roster popover
    await user.click(screen.getByTestId('office-roster-toggle'));
    await user.click(screen.getByTestId('office-roster-item-temp-dev-engineer'));
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发工程师');

    // Close drawer
    await user.click(screen.getByTestId('office-drawer-close-btn'));
    expect(screen.queryByTestId('office-character-drawer')).not.toBeInTheDocument();

    // 3) Select 研发工程师 via keyboard shortcut (slot 9 -> key '9' for index 8, first temp collaborator after 8 permanent loops)
    fireEvent.keyDown(window, { key: '9' });
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发工程师');
  });

  it('Bug 1 (unit): buildCharacters3D marks standby collaborator selected when selectedCollaboratorId matches', () => {
    const loopById = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));
    const chars = buildCharacters3D({
      loopById,
      stage: 'intake_translate',
      roles: {},
      activeTempIds: [],
      claraMotion: { targetLoopId: null, bubble: '接单转译中' },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: false,
      isReleaseBeat: false,
      breakTick: 0,
      activeBeatBubbles: {},
      strollTick: 0,
      selectedLoopId: 'ALL',
      claraSyncPulse: false,
      taskCountByLoop: new Map(),
      selectedCollaboratorId: 'temp-dev-engineer',
      officeModeOverride: 'auto',
      isActiveHandoff: false,
    });

    const devEng = chars.find((c) => c.id === 'temp-dev-engineer');
    expect(devEng).toBeDefined();
    expect(devEng?.kind).toBe('ambient');
    expect(devEng?.isSelected).toBe(true);
  });

  it('Bug 2: switching 研发主管 -> 研发工程师 -> 研发主管 keeps drawer open on 研发主管 instead of closing/resetting', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Enter 分发 (dev_dispatch) so 研发工程师 is an active collaborator
    await user.click(screen.getByTestId('lifecycle-phase-dispatch'));
    const stage = screen.getByTestId('virtual-office-stage');

    // Step 1: Click 研发主管
    await user.click(within(stage).getByTestId('office-character-bJ12_be9kYk'));
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发主管');

    // Step 2: Click 研发工程师
    await user.click(
      within(stage).getByTestId('temp-collaborator-temp-dev-engineer'),
    );
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发工程师');

    // Step 3: Click 研发主管 again — must stay open on 研发主管, NOT toggle off / close
    await user.click(within(stage).getByTestId('office-character-bJ12_be9kYk'));
    const drawer = screen.getByTestId('office-character-drawer');
    expect(drawer).toBeInTheDocument();
    expect(drawer).toHaveTextContent('研发主管');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发主管');
  });

  it('Bug 2: clicking sprint-role-chip-dev-lead while 研发工程师 is selected clears collaborator selection and focuses 研发主管', async () => {
    const user = userEvent.setup();
    const freshDevLeadRole: RoleTaskState = {
      roleId: 'dev-lead',
      stage: 'developing',
      stageLabel: '开发中',
      progress: 65,
      taskId: 'SL-777',
      taskTitle: '修复角色选中状态',
      statusText: '正在推进研发子任务',
      updatedAt: NOW_ISO,
      ttlMinutes: 30,
      expiresAt: FUTURE_ISO,
    };

    const workflowPayload = {
      requirementId: 'SL-777',
      requirementTitle: '修复角色选中状态',
      stage: 'dev_dispatch',
      lifecyclePhase: 'dispatch',
      stageLabel: '派发与协同开发',
      activeDepartment: '研发工程部',
      activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
      activeTaskSummary: 'SL-777 · 修复角色选中状态',
      broadcast: '研发主管正在派发子任务',
      updatedAt: NOW_ISO,
      lastSyncedAt: NOW_ISO,
      prNumber: null,
      runId: null,
      ciStatus: 'passing',
      source: 'edge_asset',
      recentCommit: null,
      roles: {
        'dev-lead': freshDevLeadRole,
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('workflow')) {
          return Promise.resolve(
            new Response(JSON.stringify(workflowPayload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );

    render(<App />);

    // Wait for synced role chip in ActiveSprintCard to appear
    const devLeadChip = await screen.findByTestId(
      'sprint-role-chip-dev-lead',
      {},
      { timeout: 4000 },
    );

    // Select 研发工程师 in the office stage
    const stage = screen.getByTestId('virtual-office-stage');
    const devEngBtn =
      within(stage).queryByTestId('temp-collaborator-temp-dev-engineer') ??
      within(stage).getByTestId('ambient-resident-dev-eng');
    await user.click(devEngBtn);
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发工程师');

    // Now click sprint-role-chip-dev-lead in ActiveSprintCard
    await user.click(devLeadChip);

    // Collaborator selection must clear and drawer/inspector must focus 研发主管
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发主管');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发主管');
  });

  it('Bug 3: buildFocusedCharacterDetail for 研发主管 during active dev_dispatch with expired/empty roles falls back to active stage status and non-zero progress', () => {
    const loopById = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

    const expiredRoles: Record<string, RoleTaskState> = {
      'dev-lead': {
        roleId: 'dev-lead',
        stage: 'developing',
        stageLabel: '开发中',
        progress: 50,
        taskId: 'SL-777',
        taskTitle: '过期任务',
        statusText: '已过期状态',
        updatedAt: EXPIRED_ISO,
        ttlMinutes: 10,
        expiresAt: EXPIRED_ISO,
      },
    };

    const detail = buildFocusedCharacterDetail({
      focusedCharacterId: 'bJ12_be9kYk',
      activeTempCollaborators: TEMPORARY_COLLABORATORS,
      loopById,
      stage: 'dev_dispatch',
      stageIndex: 2,
      stageLabel: '派发与协同开发',
      lifecyclePhase: 'dispatch',
      isBreakMode: false,
      activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
      roles: expiredRoles,
      updatedAt: NOW_ISO,
      requirementId: 'SL-777',
      requirementTitle: '修复角色选中与抽屉状态',
      claraBubble: '研发派发中',
    });

    expect(detail).not.toBeNull();
    expect(detail?.isIdle).toBe(false);
    expect(detail?.stageLabel).toBe('派发与协同开发');
    expect(detail?.progress).toBeGreaterThan(0);
    expect(detail?.taskLabel).toBe('SL-777 · 修复角色选中与抽屉状态');

    // In break/idle mode, fallback must NOT fabricate active progress
    const breakDetail = buildFocusedCharacterDetail({
      focusedCharacterId: 'bJ12_be9kYk',
      activeTempCollaborators: [],
      loopById,
      stage: 'dev_dispatch',
      stageIndex: 2,
      stageLabel: '派发与协同开发',
      lifecyclePhase: 'idle',
      isBreakMode: true,
      activeRoles: ['bJ12_be9kYk'],
      roles: {},
      updatedAt: NOW_ISO,
      requirementId: 'SL-777',
      requirementTitle: '修复角色选中与抽屉状态',
      claraBubble: '茶歇中',
    });

    expect(breakDetail?.isIdle).toBe(true);
    expect(breakDetail?.stageLabel).toBe('待命');
    expect(breakDetail?.progress).toBe(0);
    expect(breakDetail?.taskLabel).toBe('暂无进行中任务');
  });

  it('Bug 3 (component): VirtualOfficeStage drawer for 研发主管 during active dev_dispatch with empty roles shows active stage and non-zero progress', () => {
    const workflow = makeWorkflow({
      stage: 'dev_dispatch',
      stageIndex: 2,
      lifecyclePhase: 'dispatch',
      stageLabel: '派发与协同开发',
      activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
      roles: {},
    });

    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        selectedLoopId="bJ12_be9kYk"
        selectedCollaboratorId={null}
        workflow={workflow}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map([['bJ12_be9kYk', 1]])}
        activePrNumber={null}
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

    expect(screen.getByTestId('drawer-stage-label')).toHaveTextContent('派发与协同开发');
    expect(screen.getByTestId('drawer-progress-pct')).toHaveTextContent('43%');
    expect(screen.getByTestId('drawer-task-info')).toHaveTextContent(
      'SL-777 · 修复虚拟办公室角色选中与抽屉状态',
    );
  });

  it('defines .clara-llm-configure-pill and .office-drawer-clara-loading in virtualOfficeStage.css without duplicating in claraLlmPilot.css or global.css', () => {
    expect(virtualOfficeCssRaw).toMatch(
      /\.clara-llm-configure-pill\s*\{[^}]*border-radius:\s*999px;[^}]*background:/,
    );
    expect(virtualOfficeCssRaw).toMatch(/\.clara-llm-configure-pill:hover\s*\{/);
    expect(virtualOfficeCssRaw).toMatch(
      /\.office-drawer-clara-loading\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;/,
    );
    expect(virtualOfficeCssRaw).toMatch(
      /\.office-3d-detail-drawer\s*\{[^}]*overflow-y:\s*auto;/,
    );
    expect(claraLlmPilotCssRaw).not.toMatch(/\.clara-llm-configure-pill\s*\{/);
    expect(globalCssRaw).not.toMatch(/\.clara-llm-configure-pill\s*\{/);
  });
});
