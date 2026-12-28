import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../../index.html?raw';
import { clearGitHubCache } from '../services/github';
import { renderApp } from '../test/renderApp';
import { STORAGE_KEY, USER_TASKS_STORAGE_KEY } from '../utils/storage';

describe('AI Office Console (8 Roles)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
    // Isolate offline fallback UI tests from live api.github.com network flakiness
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline in unit test'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  it('renders the 5 asymmetric Bento modules and all 8 active Loops (excluding deleted execution Loops)', async () => {
    await renderApp();

    expect(
      screen.getByRole('heading', { name: '多智能体研发编排矩阵' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '实时 2.5D 虚拟办公室' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '实时 PR 代码流' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '当前活跃冲刺 / 研发任务流' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '8 角色效能雷达' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '安全与无障碍门禁 · 待同步' }),
    ).toBeInTheDocument();

    expect(screen.getByTestId('active-loops-ratio')).toHaveTextContent('8/8');

    // All 8 real Loops present in the 2.5D Virtual Office stage
    const activeLoopIds = [
      'nOMWV1Hacco',
      'yEfP99g5IZw',
      'bJ12_be9kYk',
      'KLtMgzvhtP8',
      '5lVbOYZ1IK4',
      'Up1trh_F8Hw',
      '6q03Q_Kh-H4',
      'Z5RnqIOqgY4',
    ];
    for (const id of activeLoopIds) {
      expect(screen.getByTestId(`office-character-${id}`)).toBeInTheDocument();
    }

    // Deleted execution Loops must not appear
    const deletedLoopIds = ['t5srfNtaqY8', 'vsSHTRnZ9p8', 'SwgMsOzqiuw'];
    for (const id of deletedLoopIds) {
      expect(screen.queryByText(id)).not.toBeInTheDocument();
    }
  });

  it('selects a 2.5D office character to inspect Loop details and filter the sprint task stream', async () => {
    const user = userEvent.setup();
    await renderApp();

    const sprintList = screen.getByRole('list', { name: '冲刺研发任务列表' });
    expect(within(sprintList).getByTestId('sprint-task-SL-408')).toBeInTheDocument();
    expect(within(sprintList).getByTestId('sprint-task-SL-409')).toBeInTheDocument();

    // Click 测试主管 (KLtMgzvhtP8) character in 2.5D virtual office
    const qaLeadNode = screen.getByTestId('office-character-KLtMgzvhtP8');
    await user.click(qaLeadNode);

    expect(qaLeadNode).toHaveAttribute('aria-pressed', 'true');
    const inspector = screen.getByTestId('loop-inspector');
    expect(inspector).toHaveTextContent('测试主管');
    expect(inspector).toHaveTextContent('004');
    expect(inspector).not.toHaveTextContent('KLtMgzvhtP8');
    expect(inspector).toHaveTextContent('已合并测试执行职责');

    // Sprint list filtered to KLtMgzvhtP8 tasks
    expect(within(sprintList).getByTestId('sprint-task-SL-409')).toBeInTheDocument();
    expect(
      within(sprintList).queryByTestId('sprint-task-SL-408'),
    ).not.toBeInTheDocument();

    // Clear filter restores all tasks
    await user.click(screen.getByRole('button', { name: /清除筛选/ }));
    expect(within(sprintList).getByTestId('sprint-task-SL-408')).toBeInTheDocument();
  });

  it('switches PRs in Live PR Code Stream, merges PR #1284, persists to v3 localStorage, and resets demo data', async () => {
    const user = userEvent.setup();
    const { unmount } = await renderApp();

    // Default PR #1284 (SL-408) diff is rendered
    expect(screen.getByText('src/engine/scheduler.ts')).toBeInTheDocument();
    expect(screen.getByTestId('pr-ci-badge')).toHaveTextContent('CI 全部通过');

    // Switch to PR #1286 (SL-409)
    await user.click(screen.getByRole('tab', { name: /#1286/ }));
    expect(screen.getByText('src/__tests__/App.test.tsx')).toBeInTheDocument();

    // Switch back to PR #1284 and merge it
    await user.click(screen.getByRole('tab', { name: /#1284/ }));
    const mergeBtn = screen.getByTestId('pr-merge-btn');
    expect(mergeBtn).toHaveTextContent('审查并合并');

    await user.click(mergeBtn);
    expect(screen.getByTestId('pr-merge-btn')).toHaveTextContent('已合入 main');
    expect(screen.getByTestId('pr-merge-btn')).toBeDisabled();

    // Verify localStorage v3 persistence
    const saved = window.localStorage.getItem(STORAGE_KEY);
    expect(STORAGE_KEY).toBe('sloop_dashboard_tasks_v3');
    expect(saved).toContain('"prStatus":"merged"');

    // Remount to confirm persisted merged state
    unmount();
    await renderApp();
    expect(screen.getByTestId('pr-merge-btn')).toHaveTextContent('已合入 main');

    // Reset demo data requires two-step inline confirmation and restores open PR state
    await user.click(screen.getByRole('button', { name: /重置数据/ }));
    await user.click(screen.getByRole('button', { name: /确认重置数据/ }));
    expect(screen.getByTestId('pr-merge-btn')).toHaveTextContent('审查并合并');
    expect(screen.getByTestId('pr-merge-btn')).not.toBeDisabled();
  });

  it('renders AI Office branding cleanly without CommandPalette, New Year badge, or legacy Bento/Loop jargon', async () => {
    const user = userEvent.setup();
    const { container } = await renderApp();

    // index.html <title> must be simplified to AI Office
    expect(indexHtml).toMatch(/<title>AI Office<\/title>/);
    expect(indexHtml).not.toContain('暗黑交互式');
    expect(indexHtml).not.toContain('Bento');

    expect(screen.getByRole('link', { name: 'AI Office' })).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'AI Office 控制台主网格' }),
    ).toBeInTheDocument();
    const footerStatus = screen.getByTestId('showcase-footer-status');
    expect(footerStatus).toHaveTextContent('AI Office');
    expect(footerStatus).not.toHaveTextContent('Dark Interactive Bento Showcase');

    // Rendered UI text must not leak legacy Bento/Showcase or user-facing Loop jargon
    const renderedText = container.textContent ?? '';
    expect(renderedText).not.toContain('暗黑交互式');
    expect(renderedText).not.toContain('Dark Interactive Bento Showcase');
    expect(renderedText).not.toMatch(/\bBento\b/i);
    expect(renderedText).not.toMatch(/专项\s*Loop|跨\s*Loop|8\s*Loop|8-Loop|活跃\s*Loop|显示全部\s*\d+\s*Loop|Loops Active/);

    expect(screen.queryByTestId('cmd-trigger-pill')).not.toBeInTheDocument();
    expect(screen.queryByTestId('newyear-hud-badge')).not.toBeInTheDocument();

    // Ctrl+K and '/' do not open any CommandPalette dialog
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('/');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens TaskDetailDrawer from sprint list and advances task stage', async () => {
    const user = userEvent.setup();
    await renderApp();

    const taskRow = screen.getByTestId('sprint-task-SL-413');
    await user.click(
      within(taskRow).getByRole('button', { name: /SL-413/ }),
    );

    const drawer = screen.getByRole('dialog', {
      name: '规划 AI Office 控制台核心指标卡片与用户故事拆解',
    });
    expect(drawer).toBeInTheDocument();

    await user.selectOptions(
      within(drawer).getByLabelText('当前研发阶段'),
      'done',
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(screen.getByTestId('sprint-task-SL-413')).toHaveTextContent('已完成');
    expect(screen.getByTestId('sprint-task-SL-413')).toHaveTextContent('100%');
  });

  it('creates a new task via CreateTaskModal assigned to one of the 8 Loops and persists it', async () => {
    const user = userEvent.setup();
    await renderApp();

    await user.click(screen.getByRole('button', { name: /\+ 新建研发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '新建研发任务' });

    // Empty title validation
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      '请填写任务标题',
    );

    // Ensure 8 role options exist in select
    const loopSelect = within(dialog).getByLabelText('归属角色 (8)');
    expect(within(loopSelect).getAllByRole('option')).toHaveLength(8);

    await user.type(
      within(dialog).getByLabelText('任务标题 *'),
      '接入 AI Office 实时遥测告警推送',
    );
    await user.selectOptions(loopSelect, 'bJ12_be9kYk');
    await user.selectOptions(
      within(dialog).getByLabelText('初始阶段'),
      'review_qa',
    );
    await user.selectOptions(within(dialog).getByLabelText('优先级'), 'P0');
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));

    expect(
      screen.queryByRole('dialog', { name: '新建研发任务' }),
    ).not.toBeInTheDocument();

    const draftList = screen.getByRole('list', {
      name: /本地草稿/,
    });
    expect(
      within(draftList).getByText('接入 AI Office 实时遥测告警推送'),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(USER_TASKS_STORAGE_KEY)).toContain(
      '接入 AI Office 实时遥测告警推送',
    );
  });

  it('ignores legacy v1 10-Loop localStorage cache and loads clean v3 7-Loop seed data', async () => {
    window.localStorage.setItem(
      'sloop_dashboard_tasks_v1',
      JSON.stringify([
        {
          id: 'OLD-1',
          title: '旧版 10-Loop 遗留任务',
          description: 'legacy',
          stage: 'coding',
          priority: 'P1',
          altitude: 'LOW',
          loopId: 't5srfNtaqY8',
          insightSummary: 'legacy',
          updatedAt: '昨天',
        },
      ]),
    );

    await renderApp();
    expect(screen.queryByText('旧版 10-Loop 遗留任务')).not.toBeInTheDocument();
    expect(screen.getByTestId('sprint-task-SL-408')).toBeInTheDocument();
  });

  it('persists single-key shortcut toggle exactly once per click under React StrictMode', async () => {
    const user = userEvent.setup();
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const { StrictMode } = await import('react');
    await renderApp({ wrapper: StrictMode });

    const toggleBtn = screen.getByRole('button', { name: /单键/ });
    setItemSpy.mockClear();

    await user.click(toggleBtn);

    const shortcutWrites = setItemSpy.mock.calls.filter(
      ([key]) => key === 'sloop_single_key_shortcuts_enabled_v1',
    );
    expect(shortcutWrites).toHaveLength(1);
    setItemSpy.mockRestore();
  });
});
