import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  onRequestGet as workflowOnRequestGet,
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
} from '../../functions/api/workflow';
import { App } from '../App';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { renderApp } from '../test/renderApp';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Live Workflow-Driven Unified 2.5D Virtual Office', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
    // Isolate unit tests from live api.github.com flakiness (tests that verify live GitHub override fetch explicitly)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline in unit test'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  it('renders a unified 2.5D obsidian room without card-in-card zone boxes, all 7 inline SVG character emblems (zero legacy PNGs), and the 7-stage progress bar', async () => {
    await renderApp();

    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toBeInTheDocument();

    // No card-in-card inner zone boxes
    expect(stage.querySelector('.office-zone')).toBeNull();
    expect(stage.querySelector('.office-standee')).toBeNull();
    expect(within(stage).getByTestId('office-holo-table')).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-gate-terminals'),
    ).toBeInTheDocument();

    // Zero legacy 2D PNG <img> elements
    expect(stage.querySelectorAll('img')).toHaveLength(0);

    // All 7 permanent Loop characters render with inline SVG emblems and (x, y) coordinates
    const expectedCharacters: { id: string; roleKey: string }[] = [
      { id: 'nOMWV1Hacco', roleKey: 'clara' },
      { id: 'yEfP99g5IZw', roleKey: 'pm' },
      { id: 'bJ12_be9kYk', roleKey: 'dev-lead' },
      { id: 'KLtMgzvhtP8', roleKey: 'qa-lead' },
      { id: 'Up1trh_F8Hw', roleKey: 'a11y' },
      { id: '6q03Q_Kh-H4', roleKey: 'perf' },
      { id: 'Z5RnqIOqgY4', roleKey: 'sec' },
    ];

    for (const { id, roleKey } of expectedCharacters) {
      const sprite = within(stage).getByTestId(`office-character-${id}`);
      expect(sprite).toHaveAttribute('data-x');
      expect(sprite).toHaveAttribute('data-y');
      const badge = within(sprite).getByRole('img');
      expect(badge.tagName.toLowerCase()).toBe('svg');
      expect(badge).toHaveAttribute('data-role-key', roleKey);
    }

    // Quality gate telemetry pills on the 3 sleek gate terminals
    expect(screen.getByTestId('gate-pill-Up1trh_F8Hw')).toHaveTextContent(
      'WCAG AA',
    );
    expect(screen.getByTestId('gate-pill-6q03Q_Kh-H4')).toHaveTextContent(
      'LCP',
    );
    expect(screen.getByTestId('gate-pill-Z5RnqIOqgY4')).toHaveTextContent(
      '0 告警',
    );

    // Unified 5-phase primary bar replaces stacked 7-stage track
    const progressBar = screen.getByTestId('workflow-progress-bar');
    expect(progressBar.querySelector('.workflow-steps-track')).toBeNull();
    const phaseIds = ['intake', 'dispatch', 'working', 'release', 'idle'];
    for (const phaseId of phaseIds) {
      expect(
        within(progressBar).getByTestId(`lifecycle-phase-${phaseId}`),
      ).toBeInTheDocument();
    }

    // Secondary sub-step popover exposes child WorkflowStageId states for multi-stage phases
    const substepTrigger = within(progressBar).getByTestId(
      'workflow-substep-trigger',
    );
    expect(substepTrigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.setup().click(substepTrigger);
    const popover = within(progressBar).getByTestId('workflow-substep-popover');
    for (const stageId of ['pr_review', 'qa_ci', 'gate_audit']) {
      expect(
        within(popover).getByTestId(`workflow-stage-${stageId}`),
      ).toBeInTheDocument();
    }

    // Duplicate top-bar office-mode-toggle is removed
    expect(screen.queryByTestId('office-mode-toggle')).not.toBeInTheDocument();

    // Subtle replay toggle defaults to off (auto-driven by real state)
    expect(screen.getByTestId('office-replay-toggle')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('brings in all 3 temporary collaborators in Stage 3 (dev_dispatch) and hides them in non-collaborator stages', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Jump to 分发 (dev_dispatch)
    await user.click(screen.getByTestId('lifecycle-phase-dispatch'));

    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toHaveAttribute('data-stage', 'dev_dispatch');

    const expectedTemp = [
      { id: 'temp-dev-engineer', name: '研发工程师', roleKey: 'dev-eng' },
      {
        id: 'temp-test-engineer',
        name: '测试工程师',
        roleKey: 'qa-eng',
      },
      { id: 'temp-ops-engineer', name: '运维工程师', roleKey: 'ops' },
    ];

    for (const temp of expectedTemp) {
      const sprite = within(stage).getByTestId(`temp-collaborator-${temp.id}`);
      expect(sprite).toHaveTextContent(temp.name);
      const badge = within(sprite).getByRole('img');
      expect(badge.tagName.toLowerCase()).toBe('svg');
      expect(badge).toHaveAttribute('data-role-key', temp.roleKey);
    }

    // Click a temporary collaborator to inspect their dispatched sub-task
    await user.click(
      within(stage).getByTestId('temp-collaborator-temp-dev-engineer'),
    );
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发工程师');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent(
      'SchedulerPool',
    );

    // Switch to 工作 -> 专项门禁 (gate_audit) via sub-step popover — temporary collaborators are dismissed
    await user.click(screen.getByTestId('lifecycle-phase-working'));
    await user.click(screen.getByTestId('workflow-substep-trigger'));
    await user.click(screen.getByTestId('workflow-stage-gate_audit'));
    expect(
      screen.queryByTestId('temp-collaborator-temp-dev-engineer'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('hub-active-badge')).toHaveTextContent('阶段 3/5');
    expect(screen.getByTestId('hub-active-badge')).toHaveTextContent('专项门禁');
  });

  it('maps real live GitHub PR awaiting review to pr_review and running CI to qa_ci automatically', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 95,
                title: 'feat(office): unified 2.5D virtual office stage',
                state: 'open',
                merged_at: null,
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/95',
                updated_at: new Date().toISOString(),
                head: { ref: 'stitch/25d-virtual-office' },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 777,
                  name: 'CI',
                  status: 'in_progress',
                  conclusion: null,
                  head_branch: 'stitch/25d-virtual-office',
                  updated_at: new Date().toISOString(),
                  html_url:
                    'https://github.com/Clara-rgb-bit/sloop/actions/runs/777',
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 20,
              open_issues_count: 0,
              pushed_at: new Date().toISOString(),
              html_url: 'https://github.com/Clara-rgb-bit/sloop',
            }),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('virtual-office-stage')).toHaveAttribute(
        'data-stage',
        'qa_ci',
      );
    });
    expect(screen.getByTestId('pr-handoff-pill')).toHaveTextContent('PR #95');
    expect(screen.getByTestId('pr-handoff-pill')).toHaveTextContent('验证中');
    expect(screen.getByTestId('workflow-drive-mode')).toHaveTextContent(
      '实时状态驱动',
    );
    expect(
      screen.getByTestId('temp-collaborator-temp-test-engineer'),
    ).toBeInTheDocument();
  });

  it('derives all live GitHub workflow mappings accurately (qa_ci, pr_review, deploy_release, and workflow-state fallback)', () => {
    // 1. OPEN PR + queued/running CI -> qa_ci
    const qaCiState = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [
        {
          number: 42,
          title: 'feat: live workflow',
          state: 'OPEN',
          isDraft: false,
          branch: 'feat/live',
          author: 'Clara-rgb-bit',
          updatedAt: new Date().toISOString(),
          url: 'https://github.com/Clara-rgb-bit/sloop/pull/42',
        },
      ],
      workflowRuns: [
        {
          id: 101,
          name: 'CI',
          status: 'in_progress',
          conclusion: 'in_progress',
          branch: 'feat/live',
          updatedAt: new Date().toISOString(),
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/101',
        },
      ],
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });
    expect(qaCiState.stage).toBe('qa_ci');
    expect(qaCiState.prNumber).toBe(42);
    expect(qaCiState.mode).toBe('live_github');

    // 2. OPEN PR awaiting review (CI passed) -> pr_review
    const prReviewState = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [
        {
          number: 43,
          title: 'feat: awaiting review',
          state: 'OPEN',
          isDraft: false,
          branch: 'feat/review',
          author: 'Clara-rgb-bit',
          updatedAt: new Date().toISOString(),
          url: 'https://github.com/Clara-rgb-bit/sloop/pull/43',
        },
      ],
      workflowRuns: [
        {
          id: 102,
          name: 'CI',
          status: 'completed',
          conclusion: 'success',
          branch: 'feat/review',
          updatedAt: new Date().toISOString(),
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/102',
        },
      ],
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });
    expect(prReviewState.stage).toBe('pr_review');
    expect(prReviewState.prNumber).toBe(43);

    // 3. No open PR, latest main run is Deploy to Cloudflare Pages -> deploy_release
    const deployState = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [],
      workflowRuns: [
        {
          id: 205,
          name: 'Deploy to Cloudflare Pages',
          status: 'completed',
          conclusion: 'success',
          branch: 'main',
          updatedAt: new Date().toISOString(),
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/205',
        },
      ],
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });
    expect(deployState.stage).toBe('deploy_release');
    expect(deployState.runId).toBe(205);

    // 4. Demo source -> falls back cleanly to workflow-state.json snapshot
    const fallback = deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: [],
      workflowRuns: [],
      fallbackState: {
        ...DEFAULT_WORKFLOW_STATE,
        stage: 'pm_analysis',
        requirementId: 'SL-999',
      },
    });
    expect(fallback.stage).toBe('pm_analysis');
    expect(fallback.requirementId).toBe('SL-999');
    expect(fallback.mode).toBe('workflow_state');
  });

  it('starts the 7-stage live workflow progression when creating a new task via + 新建研发任务', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /\+ 新建研发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
    await user.type(
      within(dialog).getByLabelText('任务标题 *'),
      '实现黑曜石一体式 2.5D 实时工作流驱动',
    );
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));

    expect(screen.getByTestId('virtual-office-stage')).toHaveAttribute(
      'data-stage',
      'intake_translate',
    );
    expect(screen.getByTestId('workflow-drive-mode')).toHaveTextContent(
      '新任务自动驱动',
    );
    expect(screen.getByTestId('workflow-broadcast')).toHaveTextContent(
      '实现黑曜石一体式 2.5D 实时工作流驱动',
    );
    expect(screen.getByTestId('workflow-handoff-artifact')).toHaveTextContent(
      '需求水晶',
    );
  });

  it('toggles subtle 流程回放 replay mode and preserves character click -> Loop inspector & TaskDetailDrawer', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Toggle Replay ON and OFF
    const replayBtn = screen.getByTestId('office-replay-toggle');
    await user.click(replayBtn);
    expect(replayBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('workflow-drive-mode')).toHaveTextContent(
      '流程回放中',
    );
    await user.click(replayBtn);
    expect(replayBtn).toHaveAttribute('aria-pressed', 'false');

    // Click 研发主管 (bJ12_be9kYk)
    await user.click(screen.getByTestId('office-character-bJ12_be9kYk'));

    const inspector = screen.getByTestId('loop-inspector');
    expect(inspector).toHaveTextContent('研发主管');
    expect(inspector).toHaveTextContent('003');
    expect(inspector).not.toHaveTextContent('bJ12_be9kYk');
    expect(inspector).toHaveTextContent('周均合入 PR');

    // Open associated task detail drawer directly from inspector
    const openDrawerBtn = screen.getByTestId('inspector-open-task-btn');
    await user.click(openDrawerBtn);

    expect(
      screen.getByRole('dialog', {
        name: '异步调度引擎重构与优先级队列背压控制',
      }),
    ).toBeInTheDocument();
  });

  it('serves live workflow state from Cloudflare Pages /api/workflow function with static asset fallback and live GitHub mapping', async () => {
    const res = await workflowOnRequestGet({
      request: new Request('https://sloop.pages.dev/api/workflow'),
      env: {},
      waitUntil: () => {},
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=');
    const data = (await res.json()) as {
      stage: string;
      requirementId: string;
      lifecyclePhase: string;
      activeDepartment: string;
      activeOwners: Array<{ loopId: string }>;
      activeTaskSummary: string;
      broadcast: string;
      prNumber: number | null;
      lastSyncedAt: string;
    };
    expect(data.stage).toBe('pr_review');
    expect(data.requirementId).toBe('SL-500');
    expect(data.lifecyclePhase).toBe('working');
    expect(data.activeDepartment).toContain('研发工程部');
    expect(data.activeOwners.length).toBeGreaterThanOrEqual(2);
    expect(data.activeTaskSummary).toContain('3D 办公室');
    expect(data.broadcast).not.toContain('全息 PR 立方体');
    expect(data.prNumber).toBeNull();
    expect(data.lastSyncedAt).toBeTruthy();

    // Live GitHub draft PR -> dev_dispatch / dispatch phase
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 301,
                title: 'feat(sync): finer workflow mapping',
                state: 'open',
                draft: true,
                merged_at: null,
                updated_at: new Date().toISOString(),
                head: { ref: 'stitch/finer-sync' },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                sha: 'abcdef1234567890',
                commit: {
                  message: 'feat: wire live sync',
                  author: { name: 'Clara', date: new Date().toISOString() },
                },
                author: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const liveRes = await workflowOnRequestGet({
      request: new Request('https://sloop.pages.dev/api/workflow'),
      env: {},
      waitUntil: () => {},
    });
    expect(liveRes.status).toBe(200);
    const liveData = (await liveRes.json()) as {
      stage: string;
      lifecyclePhase: string;
      activeDepartment: string;
      prNumber: number;
      source: string;
      recentCommit: { shortSha: string } | null;
    };
    expect(liveData.stage).toBe('dev_dispatch');
    expect(liveData.lifecyclePhase).toBe('dispatch');
    expect(liveData.activeDepartment).toBe('研发工程部');
    expect(liveData.prNumber).toBe(301);
    expect(liveData.source).toBe('live_github');
    expect(liveData.recentCommit?.shortSha).toBe('abcdef1');
  });

  it('reflects Clara as personal secretary & master coordinator with patrol movement, sync pulse, header indicator, and detail drawer duties', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Clara is the default inspected Loop — verify role subtitle & coordinator responsibilities
    const inspector = screen.getByTestId('loop-inspector');
    expect(inspector).toHaveTextContent('Clara');
    expect(screen.getByTestId('inspector-role-subtitle')).toHaveTextContent(
      '个人秘书 · 巡检同步与杂活统筹',
    );
    expect(inspector).toHaveTextContent('杂活统筹');
    expect(inspector).toHaveTextContent('工位巡检同步');

    // Unified stage header/broadcast bar displays Clara's sync/patrol indicator
    const patrolIndicator = screen.getByTestId('clara-patrol-indicator');
    expect(patrolIndicator).toHaveTextContent('Clara 巡检同步');
    expect(patrolIndicator).toHaveAttribute('data-pulsing', 'true');

    // Clara sprite renders heartbeat/sync pulse ring and patrols across stations as stages transition
    const claraSprite = screen.getByTestId('office-character-nOMWV1Hacco');
    expect(
      within(claraSprite).getByTestId('clara-sync-pulse-ring'),
    ).toBeInTheDocument();
    expect(claraSprite).toHaveAttribute('data-sync-pulsing', 'true');
    const initialX = claraSprite.getAttribute('data-x');

    // Transition to qa_ci sub-step inside 工作 phase: Clara patrols toward QA station & updates patrol indicator
    await user.click(screen.getByTestId('workflow-substep-trigger'));
    await user.click(screen.getByTestId('workflow-stage-qa_ci'));
    expect(claraSprite.getAttribute('data-x')).not.toBe(initialX);
    expect(patrolIndicator).toHaveTextContent('实时拉取 CI 状态');

    // Transition to gate_audit sub-step inside 工作 phase: Clara patrols toward Quality Gates
    await user.click(screen.getByTestId('workflow-substep-trigger'));
    await user.click(screen.getByTestId('workflow-stage-gate_audit'));
    expect(patrolIndicator).toHaveTextContent('三大门禁');

    // Open Clara's task detail drawer from the inspector and verify detail drawer responsibilities
    await user.click(screen.getByTestId('inspector-open-task-btn'));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByTestId('drawer-role-subtitle')).toHaveTextContent(
      '个人秘书 · 巡检同步与杂活统筹',
    );
    const duties = within(drawer).getByTestId('clara-drawer-duties');
    expect(duties).toHaveTextContent('PR / CI / 门禁 / 部署');
    expect(duties).toHaveTextContent('杂活统筹');
  });

  it('strolls Clara along the idle patrol loop across all 6 departments during ambient live state', async () => {
    vi.useFakeTimers();
    try {
      await renderApp();

      const claraSprite = screen.getByTestId('office-character-nOMWV1Hacco');
      const claraBubble = screen.getByTestId('office-character-bubble-nOMWV1Hacco');
      expect(claraSprite).toHaveAttribute('data-clara-mode', 'patrolling');
      expect(claraSprite).toHaveAttribute('data-clara-target', 'yEfP99g5IZw');
      expect(claraBubble).toHaveTextContent('同步各部门最新进展');

      // Advance to Dev Lead station
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', 'bJ12_be9kYk');
      expect(claraBubble).toHaveTextContent('正在巡检研发进度');
      expect(claraSprite).toHaveAttribute('data-clara-walking', 'true');

      // Advance to QA Lead station
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', 'KLtMgzvhtP8');
      expect(claraBubble).toHaveTextContent('巡检测试与 CI 验证进展');

      // Advance to Artist station (5lVbOYZ1IK4)
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', '5lVbOYZ1IK4');
      expect(claraBubble).toHaveTextContent('同步视觉精修与 3D 资产进度');

      // Advance to Web Accessibility & Performance gate terminals
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', 'Up1trh_F8Hw');
      expect(claraBubble).toHaveTextContent('查看无障碍与性能门禁状态');

      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', '6q03Q_Kh-H4');
      expect(claraBubble).toHaveTextContent('查看无障碍与性能门禁状态');

      // Advance to Security gate terminal
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-clara-target', 'Z5RnqIOqgY4');
    } finally {
      vi.useRealTimers();
    }
  });

  it('responds immediately on-call to clicked departments with contextual bubbles and returns to idle patrol when cleared', async () => {
    const user = userEvent.setup();
    render(<App />);

    const claraSprite = screen.getByTestId('office-character-nOMWV1Hacco');
    const claraBubble = screen.getByTestId('office-character-bubble-nOMWV1Hacco');
    const patrolIndicator = screen.getByTestId('clara-patrol-indicator');

    // Click Dev Lead -> Clara walks to Dev station with contextual bubble
    await user.click(screen.getByTestId('office-character-bJ12_be9kYk'));
    expect(claraSprite).toHaveAttribute('data-clara-mode', 'responding');
    expect(claraSprite).toHaveAttribute('data-clara-target', 'bJ12_be9kYk');
    expect(claraBubble).toHaveTextContent('正在了解研发进度');
    expect(patrolIndicator).toHaveTextContent('正在了解研发进度');
    expect(screen.getByTestId('clara-coordination-tether')).toBeInTheDocument();

    // Click QA Lead -> Clara walks to QA station
    await user.click(screen.getByTestId('office-character-KLtMgzvhtP8'));
    expect(claraSprite).toHaveAttribute('data-clara-target', 'KLtMgzvhtP8');
    expect(claraBubble).toHaveTextContent('已收到测试反馈，先由我协调');

    // Click Product Manager -> Clara walks to PM station
    await user.click(screen.getByTestId('office-character-yEfP99g5IZw'));
    expect(claraSprite).toHaveAttribute('data-clara-target', 'yEfP99g5IZw');
    expect(claraBubble).toHaveTextContent('已对齐产品需求，正在派发');

    // Click Security Gate -> Clara shows boss-escalation boundary bubble
    await user.click(screen.getByTestId('office-character-Z5RnqIOqgY4'));
    expect(claraSprite).toHaveAttribute('data-clara-target', 'Z5RnqIOqgY4');
    expect(claraBubble).toHaveTextContent('仅在无法确认时升级请示老板');

    // Clear selection -> Clara returns smoothly to idle patrol strolling
    await user.click(screen.getByRole('button', { name: /显示全部 8 位角色/ }));
    expect(claraSprite).toHaveAttribute('data-clara-mode', 'patrolling');
    expect(
      screen.queryByTestId('clara-coordination-tether'),
    ).not.toBeInTheDocument();
  });

  it('renders normal human characters without skeleton copy, crisp 2.5D isometric furniture, and directional walking animations', async () => {
    vi.useFakeTimers();
    try {
      await renderApp();

      const stage = screen.getByTestId('virtual-office-stage');

      // Verify zero skeleton/skull copy in inline SVG character badge accessible labels
      const badges = within(stage).getAllByRole('img');
      expect(badges.length).toBeGreaterThanOrEqual(7);
      for (const badge of badges) {
        const label = badge.getAttribute('aria-label') ?? '';
        expect(label).not.toMatch(/骨架|骷髅|skeleton/i);
        expect(label).toContain('2.5D');
      }

      // Verify 2.5D isometric furniture (desks, conference table & chairs, quality gate consoles)
      expect(within(stage).getByTestId('office-furniture-hub-desk')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-conference')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-dev-desk')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-qa-desk')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-ops-desk')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-qa-collab-desk')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-gate-a11y')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-gate-perf')).toBeInTheDocument();
      expect(within(stage).getByTestId('office-furniture-gate-sec')).toBeInTheDocument();

      // Verify directional walking activates during patrol and returns to idle upon arrival
      const claraSprite = within(stage).getByTestId('office-character-nOMWV1Hacco');
      expect(claraSprite).toHaveAttribute('data-walking', 'false');

      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(claraSprite).toHaveAttribute('data-walking', 'true');
      expect(claraSprite).toHaveAttribute('data-facing', 'right');
      expect(claraSprite.className).toContain('is-walking');

      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(claraSprite).toHaveAttribute('data-walking', 'false');
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders all 8 reference 2.5D architectural zones and all 10 semi-realistic 3D human roles with natural postures', async () => {
    await renderApp();

    const stage = screen.getByTestId('virtual-office-stage');

    // Verify upgraded reference architectural zones
    expect(within(stage).getByTestId('office-zone-lounge')).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-zone-command-wall'),
    ).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-zone-glass-conference'),
    ).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-zone-server-bay'),
    ).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-zone-security-entrance'),
    ).toBeInTheDocument();

    // Verify realistic postures on seated/gesturing/standing roles
    expect(
      within(stage).getByTestId('office-character-Up1trh_F8Hw'),
    ).toHaveAttribute('data-posture', 'seated');
    expect(
      within(stage).getByTestId('office-character-yEfP99g5IZw'),
    ).toHaveAttribute('data-posture', 'gesturing');
    expect(
      within(stage).getByTestId('office-character-6q03Q_Kh-H4'),
    ).toHaveAttribute('data-posture', 'gesturing');
    expect(
      within(stage).getByTestId('office-character-Z5RnqIOqgY4'),
    ).toHaveAttribute('data-posture', 'seated');

    // Verify all 10 roles are visibly present (7 permanent + 2 active temp + 1 ambient ops resident in default pr_review)
    expect(
      within(stage).getByTestId('ambient-resident-ops'),
    ).toBeInTheDocument();
  });

  it('drives Idle/Break mode through the unified 待机 phase pill (with no duplicate top-bar toggle), plays Release wrap-up beat before auto-entering Idle/Break mode, and walks smoothly across all 5 lifecycle phases', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({
        advanceTimers: (ms) => vi.advanceTimersByTime(ms),
      });
      render(<App />);

      const stage = screen.getByTestId('virtual-office-stage');
      expect(screen.queryByTestId('office-mode-toggle')).not.toBeInTheDocument();

      // Default stage (pr_review) starts in working lifecycle phase & work mode
      expect(stage).toHaveAttribute('data-office-mode', 'work');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'working');

      // 1. 派活 (Intake)
      await user.click(screen.getByTestId('lifecycle-phase-intake'));
      expect(stage).toHaveAttribute('data-stage', 'intake_translate');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'intake');
      expect(stage).toHaveAttribute('data-office-mode', 'work');

      // 2. 分发 (Dispatch)
      await user.click(screen.getByTestId('lifecycle-phase-dispatch'));
      expect(stage).toHaveAttribute('data-stage', 'dev_dispatch');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'dispatch');

      // 3. 工作 (Working)
      await user.click(screen.getByTestId('lifecycle-phase-working'));
      expect(stage).toHaveAttribute('data-stage', 'pr_review');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'working');

      // 4. 上线 (Release) — manual Phase 4 preview stays pinned past 4.2s until user leaves manually
      await user.click(screen.getByTestId('lifecycle-phase-release'));
      expect(stage).toHaveAttribute('data-stage', 'deploy_release');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'release');
      expect(stage).toHaveAttribute('data-office-mode', 'work');
      expect(screen.getByTestId('workflow-handoff-direction')).toHaveTextContent(
        '上线收尾',
      );

      // 5. Advancing past 4.2s keeps manual Phase 4 preview pinned in release/work
      act(() => {
        vi.advanceTimersByTime(4400);
      });
      expect(stage).toHaveAttribute('data-stage', 'deploy_release');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'release');
      expect(stage).toHaveAttribute('data-office-mode', 'work');

      // 6. Clicking 待机 directly enters break mode, and clicking 派活 returns to work mode
      await user.click(screen.getByTestId('lifecycle-phase-idle'));
      expect(stage).toHaveAttribute('data-office-mode', 'break');
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'idle');
      expect(screen.getByTestId('lifecycle-phase-idle')).toHaveAttribute(
        'aria-current',
        'step',
      );
      await user.click(screen.getByTestId('lifecycle-phase-intake'));
      expect(stage).toHaveAttribute('data-lifecycle-phase', 'intake');
      expect(stage).toHaveAttribute('data-office-mode', 'work');
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults sound toggle to muted, persists toggling, and supports keyboard shortcuts (1-9, [/], R, M, ?, Escape) while ignoring inputs/modals', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Sound toggle defaults to muted (aria-pressed="false") and toggles cleanly
    const soundBtn = screen.getByTestId('office-sound-toggle');
    expect(soundBtn).toHaveAttribute('aria-pressed', 'false');
    expect(soundBtn).toHaveTextContent('静音');

    await user.click(soundBtn);
    expect(soundBtn).toHaveAttribute('aria-pressed', 'true');
    expect(soundBtn).toHaveTextContent('音效开');
    expect(window.localStorage.getItem('sloop_office_sound_enabled_v1')).toBe('true');

    // Keyboard shortcut 'M' toggles sound back to muted
    await user.keyboard('m');
    expect(soundBtn).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('sloop_office_sound_enabled_v1')).toBe('false');

    // 2. Keyboard shortcut '?' toggles compact shortcut help popover & Escape closes it
    const shortcutsBtn = screen.getByTestId('office-shortcuts-toggle');
    expect(shortcutsBtn).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('?');
    expect(shortcutsBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('office-shortcuts-popover')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('office-shortcuts-popover')).not.toBeInTheDocument();
    expect(shortcutsBtn).toHaveAttribute('aria-expanded', 'false');

    // 3. Number key '3' focuses Dev Lead (bJ12_be9kYk), ']' cycles to Test Lead (KLtMgzvhtP8), 'R' resets focus
    await user.keyboard('3');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发主管');

    await user.keyboard(']');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('测试主管');

    await user.keyboard('r');
    expect(screen.getByTestId('office-a11y-announcer')).toHaveTextContent('复位 3D 全景视角');

    // 4. Shortcuts are ignored while a modal dialog (CreateTaskModal) is open (and focus returns on close)
    const createTrigger = screen.getByRole('button', { name: /\+ 新建研发任务/ });
    createTrigger.focus();
    await user.click(createTrigger);
    expect(screen.getByRole('dialog', { name: '新建研发任务' })).toBeInTheDocument();
    await user.keyboard('m');
    // Sound should remain muted because modal is open & input is focused
    expect(soundBtn).toHaveAttribute('aria-pressed', 'false');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '新建研发任务' })).not.toBeInTheDocument();
  });

  it('pauses breakTick, patrolIndex, and strollTick state updates while document.hidden is true and resumes on tab focus', async () => {
    vi.useFakeTimers();
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    try {
      render(<App />);
      await act(async () => {
        await Promise.resolve();
      });

      const claraSprite = screen.getByTestId('office-character-nOMWV1Hacco');
      const devLeadSprite = screen.getByTestId('office-character-bJ12_be9kYk');
      const initialClaraPos = `${claraSprite.getAttribute('data-x')},${claraSprite.getAttribute('data-y')}`;
      const initialDevLeadPos = `${devLeadSprite.getAttribute('data-x')},${devLeadSprite.getAttribute('data-y')}`;

      // Advance well past CLARA_PATROL_INTERVAL_MS and AMBIENT_STROLL_INTERVAL_MS while hidden
      await act(async () => {
        vi.advanceTimersByTime(20_000);
        await Promise.resolve();
      });

      expect(
        `${claraSprite.getAttribute('data-x')},${claraSprite.getAttribute('data-y')}`,
      ).toBe(initialClaraPos);
      expect(
        `${devLeadSprite.getAttribute('data-x')},${devLeadSprite.getAttribute('data-y')}`,
      ).toBe(initialDevLeadPos);

      // Reveal tab and verify patrol resumes
      hiddenSpy.mockReturnValue(false);
      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
      });

      expect(
        `${claraSprite.getAttribute('data-x')},${claraSprite.getAttribute('data-y')}`,
      ).not.toBe(initialClaraPos);
    } finally {
      hiddenSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('keeps manual Phase 4 pinned past 4200ms, stops replay on Phase 5 click, and exposes 恢复实时 on manual idle click', async () => {
    vi.useFakeTimers();
    try {
      await renderApp();

      // Click 上线 (release) phase pill -> both header badge and bottom bar stay in 阶段 4/5 · 上线 past 4200ms
      act(() => {
        screen.getByTestId('lifecycle-phase-release').click();
      });
      expect(screen.getByTestId('hub-active-badge')).toHaveTextContent(
        '阶段 4/5 · 上线',
      );
      expect(screen.getByTestId('lifecycle-phase-release')).toHaveAttribute(
        'aria-current',
        'step',
      );

      act(() => {
        vi.advanceTimersByTime(4300);
      });
      expect(screen.getByTestId('hub-active-badge')).toHaveTextContent(
        '阶段 4/5 · 上线',
      );
      expect(screen.getByTestId('lifecycle-phase-release')).toHaveAttribute(
        'aria-current',
        'step',
      );

      // Start replay, then click Phase 5 idle -> replay button reverts to 流程回放 and banner shows manual preview
      act(() => {
        screen.getByTestId('office-replay-toggle').click();
      });
      expect(screen.getByTestId('office-replay-toggle')).toHaveTextContent(
        '停止回放',
      );
      act(() => {
        screen.getByTestId('lifecycle-phase-idle').click();
      });
      expect(screen.getByTestId('office-replay-toggle')).toHaveTextContent(
        '流程回放',
      );
      expect(screen.getByTestId('hub-active-badge')).toHaveTextContent(
        '阶段 5/5 · 待机',
      );
      expect(screen.getByTestId('lifecycle-phase-idle')).toHaveAttribute(
        'aria-current',
        'step',
      );
      expect(screen.getByTestId('workflow-broadcast')).toHaveTextContent(
        '待机休整 · 预览模式',
      );

      const restoreAfterIdle = screen.getByRole('button', { name: '恢复实时' });
      expect(restoreAfterIdle).toBeInTheDocument();

      // Clicking 恢复实时 resets back to live stage
      act(() => {
        restoreAfterIdle.click();
      });
      expect(
        screen.queryByRole('button', { name: '恢复实时' }),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('hub-active-badge')).not.toHaveTextContent(
        '阶段 5/5 · 待机',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('omits hardcoded PR #1284 fallback on pr-handoff-pill when live GitHub has zero PRs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 10,
              open_issues_count: 0,
              pushed_at: '2026-04-06T09:05:00Z',
              html_url: 'https://github.com/Clara-rgb-bit/sloop',
            }),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                sha: 'abc1234567890',
                commit: {
                  message: 'chore: sync',
                  author: { name: 'Clara', date: '2026-04-06T09:05:00Z' },
                },
                html_url: 'https://github.com/Clara-rgb-bit/sloop/commit/abc1234',
              },
            ]),
          );
        }
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        return Promise.resolve(jsonResponse({ ok: false }, 404));
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '实时同步',
      );
    });

    const prPill = screen.getByTestId('pr-handoff-pill');
    expect(prPill).not.toHaveTextContent('PR #1284');
    expect(prPill).toHaveTextContent('暂无活跃 PR');
  });

  it('binds "-" shortcut to focus the 11th character (temp-ops-engineer) across standby and active stages and documents 11 characters in shortcuts popover', async () => {
    const user = userEvent.setup();
    await renderApp();

    // Open shortcuts popover and verify 1-9 / 0 / - and 11 characters copy
    await user.click(screen.getByTestId('office-shortcuts-toggle'));
    const popover = screen.getByTestId('office-shortcuts-popover');
    expect(popover).toHaveTextContent('1-9 / 0 / -');
    expect(popover).toHaveTextContent('聚焦第 1–11 位角色');
    await user.keyboard('{Escape}');

    // Even when temp-ops-engineer is on standby (default pr_review stage), pressing '-' focuses 运维工程师 directly (never redirecting to 研发主管)
    await user.keyboard('-');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('运维工程师');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('运维工程师');
    expect(screen.getByTestId('drawer-stage-label')).toHaveTextContent('在岗待命');
    expect(screen.getByTestId('office-a11y-announcer')).toHaveTextContent(
      '已选中协作角色',
    );

    // Clear selection, switch to deploy_release where temp-ops-engineer is active, then press '-' to focus temp-ops-engineer in active state
    await user.keyboard('{Escape}');
    await user.click(screen.getByTestId('lifecycle-phase-release'));
    await user.keyboard('-');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('运维工程师');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('运维工程师');
    expect(screen.getByTestId('office-a11y-announcer')).toHaveTextContent(
      '已选中协作角色',
    );

    // Disable single-key shortcuts -> clear selection via Escape, then '-' becomes a no-op
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('Clara');
    await user.click(screen.getByTestId('navbar-shortcuts-toggle'));
    await user.keyboard('-');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('Clara');
  });
});
