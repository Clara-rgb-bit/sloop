import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { LEGACY_STORAGE_KEY_V1, STORAGE_KEY } from '../utils/storage';

describe('Stitch Loop 可视化研发看板 (Obsidian Command Deck)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders KPI overview, all 7 streamlined Stitch Loops, and 5 Kanban columns', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: '可视化 Stitch Loop 看板' }),
    ).toBeInTheDocument();

    // KPI cards reflect 7/7 active loops
    expect(screen.getByTestId('kpi-active-loops')).toHaveTextContent('7/7');
    expect(screen.getByTestId('kpi-in-progress')).toHaveTextContent('9');

    // All 7 real Loop IDs rendered in the directory
    const expectedLoopIds = [
      'nOMWV1Hacco',
      'yEfP99g5IZw',
      'bJ12_be9kYk',
      'KLtMgzvhtP8',
      'Up1trh_F8Hw',
      '6q03Q_Kh-H4',
      'Z5RnqIOqgY4',
    ];
    for (const id of expectedLoopIds) {
      expect(screen.getByText(id)).toBeInTheDocument();
    }

    // Removed 3 execution-layer Loop IDs must not appear
    const removedLoopIds = ['t5srfNtaqY8', 'vsSHTRnZ9p8', 'SwgMsOzqiuw'];
    for (const removedId of removedLoopIds) {
      expect(screen.queryByText(removedId)).not.toBeInTheDocument();
    }

    // 5 Kanban columns
    expect(screen.getByTestId('kanban-column-discovery')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-solutions')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-coding')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-review_qa')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-done')).toBeInTheDocument();
  });

  it('collapses and expands the Commander Hero overview strip', async () => {
    const user = userEvent.setup();
    render(<App />);

    const toggleBtn = screen.getByRole('button', { name: /收起概览带/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByTestId('overview-compact-bar')).not.toBeInTheDocument();

    await user.click(toggleBtn);

    const expandBtn = screen.getByRole('button', { name: /展开概览带/i });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('overview-compact-bar')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-active-loops')).toHaveTextContent('7/7');

    await user.click(expandBtn);
    expect(screen.queryByTestId('overview-compact-bar')).not.toBeInTheDocument();
  });

  it('focuses command search via Cmd+K / Ctrl+K and / shortcuts', async () => {
    const user = userEvent.setup();
    render(<App />);

    const searchInput = screen.getByLabelText(
      '搜索任务标题、Loop、分支或 PR 编号',
    );
    expect(searchInput).not.toHaveFocus();

    await user.keyboard('/');
    expect(searchInput).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(searchInput).not.toHaveFocus();

    await user.keyboard('{Control>}k{/Control}');
    expect(searchInput).toHaveFocus();
  });

  it('filters tasks by clicking a Loop card, priority pill, role group, and keyword search', async () => {
    const user = userEvent.setup();
    render(<App />);

    const board = screen.getByRole('region', { name: 'Stitch Loop 研发流转看板' });

    // Click Clara Loop card to filter
    const claraCard = screen.getByRole('button', { name: /nOMWV1Hacco/i });
    await user.click(claraCard);
    expect(claraCard).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(board).getByText('统一工作区跨 Loop 目标对齐视图与阻塞预警规则'),
    ).toBeInTheDocument();
    expect(
      within(board).queryByText('实现看板卡片键盘流转与本地持久化状态机'),
    ).not.toBeInTheDocument();

    // Clear filters
    await user.click(screen.getByRole('button', { name: /清除筛选/i }));
    expect(
      within(board).getByText('实现看板卡片键盘流转与本地持久化状态机'),
    ).toBeInTheDocument();

    // Filter by Priority P0
    const priorityGroup = screen.getByRole('group', { name: '按优先级筛选' });
    await user.click(within(priorityGroup).getByRole('button', { name: 'P0' }));
    expect(
      within(board).getByText('实现看板卡片键盘流转与本地持久化状态机'),
    ).toBeInTheDocument();
    expect(
      within(board).queryByText('梳理看板筛选漏斗与关键留存埋点规范'),
    ).not.toBeInTheDocument();

    // Keyword search in Command Navbar
    const searchInput = screen.getByLabelText(
      '搜索任务标题、Loop、分支或 PR 编号',
    );
    await user.type(searchInput, 'WCAG');
    expect(
      within(board).getByText('修复任务详情抽屉焦点管理与 WCAG 2.2 对比度达标'),
    ).toBeInTheDocument();
    expect(
      within(board).queryByText('实现看板卡片键盘流转与本地持久化状态机'),
    ).not.toBeInTheDocument();
  });

  it('moves a task between columns, persists to localStorage v2, ignores stale v1 cache, and resets demo data', async () => {
    // Seed a stale v1 10-Loop entry to confirm v2 cleanly ignores it
    window.localStorage.setItem(
      LEGACY_STORAGE_KEY_V1,
      JSON.stringify([{ id: 'STALE-1', loopId: 't5srfNtaqY8' }]),
    );

    const user = userEvent.setup();
    const { unmount } = render(<App />);

    // Stale v1 key is cleaned up and fresh 7-Loop seed data is loaded
    expect(window.localStorage.getItem(LEGACY_STORAGE_KEY_V1)).toBeNull();
    expect(screen.getByTestId('task-card-SL-105')).toHaveTextContent('研发主管');
    expect(screen.getByTestId('task-card-SL-106')).toHaveTextContent('测试主管');
    expect(screen.getByTestId('task-card-SL-107')).toHaveTextContent('研发主管');

    const discoveryCol = screen.getByTestId('kanban-column-discovery');
    const solutionsCol = screen.getByTestId('kanban-column-solutions');

    expect(
      within(discoveryCol).getByTestId('task-card-SL-102'),
    ).toBeInTheDocument();

    const moveRightBtn = within(
      within(discoveryCol).getByTestId('task-card-SL-102'),
    ).getByRole('button', { name: /推进至方案评估/i });
    await user.click(moveRightBtn);

    expect(
      within(solutionsCol).getByTestId('task-card-SL-102'),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain(
      '"stage":"solutions"',
    );

    // Remount to confirm persistence
    unmount();
    render(<App />);
    expect(
      within(screen.getByTestId('kanban-column-solutions')).getByTestId(
        'task-card-SL-102',
      ),
    ).toBeInTheDocument();

    // Reset demo data
    await user.click(screen.getByRole('button', { name: /重置演示数据/i }));
    expect(
      within(screen.getByTestId('kanban-column-discovery')).getByTestId(
        'task-card-SL-102',
      ),
    ).toBeInTheDocument();
  });

  it('creates a new task via modal and renders it in the selected column', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /新建研发任务/i }));
    const dialog = screen.getByRole('dialog', { name: '新建研发任务' });

    // Validation when title is empty
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      '请填写任务标题',
    );

    await user.type(
      within(dialog).getByLabelText('任务标题 *'),
      '新增自动化无障碍回归巡检任务',
    );
    await user.selectOptions(
      within(dialog).getByLabelText('所属 Loop'),
      'Up1trh_F8Hw',
    );
    await user.selectOptions(
      within(dialog).getByLabelText('初始阶段'),
      'coding',
    );
    await user.selectOptions(within(dialog).getByLabelText('优先级'), 'P0');
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));

    expect(
      screen.queryByRole('dialog', { name: '新建研发任务' }),
    ).not.toBeInTheDocument();

    const codingCol = screen.getByTestId('kanban-column-coding');
    expect(
      within(codingCol).getByText('新增自动化无障碍回归巡检任务'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('kpi-in-progress')).toHaveTextContent('10');
  });

  it('opens task detail drawer with PR/CI details, updates stage, and closes via Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    const card = screen.getByTestId('task-card-SL-108');
    await user.click(
      within(card).getByRole('button', { name: /^查看任务 .* 详情$/ }),
    );

    const drawer = screen.getByRole('dialog', {
      name: '修复任务详情抽屉焦点管理与 WCAG 2.2 对比度达标',
    });
    expect(drawer).toBeInTheDocument();
    expect(within(drawer).getByText(/CT-4820/)).toBeInTheDocument();
    expect(
      within(drawer).getByText('stitch/a11y-focus-and-contrast-4820'),
    ).toBeInTheDocument();
    expect(within(drawer).getByText('a11y-audit')).toBeInTheDocument();

    // Transition to Done from drawer
    await user.selectOptions(
      within(drawer).getByLabelText('当前研发阶段'),
      'done',
    );
    expect(
      within(screen.getByTestId('kanban-column-done')).getByTestId(
        'task-card-SL-108',
      ),
    ).toBeInTheDocument();

    // Close via Escape
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
