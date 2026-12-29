import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { SEED_LOOPS } from '../data/seedData';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import type { KanbanTask } from '../types/stitch';
import { loadUserTasksFromStorage } from '../utils/storage';

const LOOP_MAP = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

const SAMPLE_DRAFT: KanbanTask = {
  id: 'DRAFT-UX01',
  title: 'Sprint UX Safeguard Draft',
  description: 'Verify clipboard failure and two-step delete confirmation.',
  insightSummary: 'Local draft',
  solutionProposal: 'Keep this technical proposal intact when switching to discovery.',
  loopId: SEED_LOOPS[0].id,
  stage: 'coding',
  priority: 'P1',
  altitude: 'MEDIUM',
  updatedAt: '刚刚',
  isLocalDraft: true,
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function stubLiveGitHubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === GITHUB_API_BASE) {
        return Promise.resolve(
          jsonResponse({
            full_name: 'Clara-rgb-bit/sloop',
            default_branch: 'main',
            stargazers_count: 15,
            open_issues_count: 2,
            pushed_at: '2026-04-06T09:05:00Z',
            html_url: 'https://github.com/Clara-rgb-bit/sloop',
          }),
        );
      }
      if (url === GITHUB_COMMITS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              sha: '9a8b7c6d5e4f3210',
              commit: {
                message: 'feat: live sprint baseline',
                author: { name: 'Clara', date: '2026-04-06T09:05:00Z' },
              },
              html_url: 'https://github.com/Clara-rgb-bit/sloop/commit/9a8b7c6',
            },
          ]),
        );
      }
      if (url === GITHUB_PULLS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 204,
              title: 'feat(sprint): keyword search and safeguards',
              state: 'open',
              draft: false,
              html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/204',
              user: { login: 'dev-agent' },
              head: {
                ref: 'feat/sprint-search-branch',
                repo: { full_name: 'Clara-rgb-bit/sloop' },
              },
              base: { ref: 'main' },
              updated_at: '2026-04-06T09:00:00Z',
              merged_at: null,
              labels: [{ name: 'enhancement' }],
            },
          ]),
        );
      }
      if (url === GITHUB_ACTIONS_RUNS_URL) {
        return Promise.resolve(
          jsonResponse({
            workflow_runs: [
              {
                id: 8001,
                name: 'CI',
                status: 'completed',
                conclusion: 'success',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/8001',
                head_branch: 'feat/sprint-search-branch',
                updated_at: '2026-04-06T09:05:00Z',
                event: 'pull_request',
              },
            ],
          }),
        );
      }
      return Promise.resolve(jsonResponse({ ok: false }, 404));
    }),
  );
}

describe('Sprint search, draft safeguards, honest clipboard feedback & live draft creation', () => {
  beforeEach(() => {
    clearGitHubCache();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearGitHubCache();
    window.localStorage.clear();
  });

  it('filters tasks via accessible sprint search input, clears query, and does not trigger single-key shortcuts while typing', async () => {
    stubLiveGitHubFetch();
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('sprint-task-PR-204')).toBeInTheDocument();
    });

    const searchInput = screen.getByTestId('sprint-search-input');
    expect(searchInput).toHaveAttribute('aria-label', '搜索任务、角色、分支或 PR 编号');

    // Typing '1' or 'm' inside search input must NOT open character drawer or toggle sound
    await user.click(searchInput);
    await user.type(searchInput, '1m');
    expect(screen.queryByTestId('office-character-drawer')).not.toBeInTheDocument();
    expect(screen.getByTestId('office-sound-toggle')).toHaveAttribute('aria-pressed', 'false');

    // Clear button resets filters.search to empty
    const clearBtn = screen.getByTestId('sprint-search-clear-btn');
    await user.click(clearBtn);
    expect(searchInput).toHaveValue('');
    expect(screen.queryByTestId('sprint-search-clear-btn')).not.toBeInTheDocument();

    // Filter by branch name (#PR / branch field from 12-field filterTasks)
    await user.type(searchInput, 'sprint-search-branch');
    expect(screen.getByTestId('sprint-task-PR-204')).toBeInTheDocument();

    // Non-matching keyword hides the row
    await user.clear(searchInput);
    await user.type(searchInput, 'non-existent-keyword-xyz');
    expect(screen.queryByTestId('sprint-task-PR-204')).not.toBeInTheDocument();
  });

  it('requires inline two-step confirmation before deleting a draft or resetting data, and supports Undo restoration', async () => {
    stubLiveGitHubFetch();
    const user = userEvent.setup();
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('sprint-task-PR-204')).toBeInTheDocument();
    });

    // Create a local draft in live mode -> shows visible toast confirmation and scrolls into view
    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    const modal = screen.getByRole('dialog', { name: '新建研发任务' });
    await user.type(within(modal).getByLabelText(/任务标题/), '需要保护的本地草稿');
    await user.click(within(modal).getByRole('button', { name: '创建任务' }));

    const toastAfterCreate = screen.getByTestId('app-action-toast');
    expect(toastAfterCreate).toHaveAttribute('role', 'status');
    expect(toastAfterCreate).toHaveTextContent('已保存本地草稿「需要保护的本地草稿」');

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalled();
    });

    const stored = loadUserTasksFromStorage();
    expect(stored).toHaveLength(1);
    const draftId = stored[0].id;

    // First click on draft delete button enters inline confirmation without deleting
    const deleteBtn = screen.getByTestId(`delete-draft-${draftId}`);
    await user.click(deleteBtn);
    expect(deleteBtn).toHaveTextContent('确认删除');
    expect(loadUserTasksFromStorage()).toHaveLength(1);

    // Cancel exits confirmation cleanly
    await user.click(screen.getByTestId(`cancel-delete-draft-${draftId}`));
    expect(deleteBtn).toHaveTextContent('删除');
    expect(loadUserTasksFromStorage()).toHaveLength(1);

    // Two-step confirmation deletes draft and shows Undo toast
    await user.click(deleteBtn);
    await user.click(deleteBtn);
    expect(screen.queryByTestId(`sprint-task-${draftId}`)).not.toBeInTheDocument();
    expect(loadUserTasksFromStorage()).toHaveLength(0);

    const deleteToast = screen.getByTestId('app-action-toast');
    expect(deleteToast).toHaveTextContent('已删除本地草稿「需要保护的本地草稿」');

    // Undo restores the deleted draft in UI and localStorage
    await user.click(screen.getByTestId('app-toast-undo-btn'));
    expect(screen.getByTestId(`sprint-task-${draftId}`)).toBeInTheDocument();
    expect(loadUserTasksFromStorage()).toHaveLength(1);
    expect(loadUserTasksFromStorage()[0].id).toBe(draftId);

    // Two-step confirmation for Reset Local Data + Undo
    const resetBtn = screen.getByTestId('sprint-reset-data-btn');
    await user.click(resetBtn);
    expect(resetBtn).toHaveTextContent('确认重置本地');
    expect(loadUserTasksFromStorage()).toHaveLength(1);

    await user.click(resetBtn);
    expect(loadUserTasksFromStorage()).toHaveLength(0);

    const resetToast = screen.getByTestId('app-action-toast');
    expect(resetToast).toHaveTextContent('已清空本地草稿');
    await user.click(screen.getByTestId('app-toast-undo-btn'));
    expect(loadUserTasksFromStorage()).toHaveLength(1);
    expect(screen.getByTestId(`sprint-task-${draftId}`)).toBeInTheDocument();
  });

  it('shows copy-failed feedback across ActiveSprintCard, CreateTaskModal, and TaskDetailDrawer when clipboard is unavailable or rejects', async () => {
    // 1. Clipboard rejects
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error('Permission denied')),
      },
    });

    const { unmount: unmountSprint } = render(
      <ActiveSprintCard
        tasks={[SAMPLE_DRAFT]}
        totalCount={1}
        sprintProgress={40}
        filters={{ loopId: 'ALL', roleGroup: 'ALL', stage: 'ALL', priority: 'ALL', search: '' }}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    const sprintCopyBtn = screen.getByTestId(`copy-draft-template-${SAMPLE_DRAFT.id}`);
    await act(async () => {
      fireEvent.click(sprintCopyBtn);
    });
    expect(sprintCopyBtn).toHaveTextContent('复制失败');
    expect(sprintCopyBtn).not.toHaveTextContent('已复制');
    unmountSprint();

    // 2. Clipboard is undefined
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });

    const { unmount: unmountModal } = render(
      <CreateTaskModal
        isOpen={true}
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );
    const modalCopyBtn = screen.getByTestId('create-modal-copy-template-btn');
    await act(async () => {
      fireEvent.click(modalCopyBtn);
    });
    expect(modalCopyBtn).toHaveTextContent('复制失败');
    expect(modalCopyBtn).not.toHaveTextContent('已复制');
    unmountModal();

    const { unmount: unmountDrawer } = render(
      <TaskDetailDrawer
        task={SAMPLE_DRAFT}
        loop={SEED_LOOPS[0]}
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );
    const drawerCopyBtn = screen.getByTestId('drawer-copy-template-btn');
    await act(async () => {
      fireEvent.click(drawerCopyBtn);
    });
    expect(drawerCopyBtn).toHaveTextContent('复制失败');
    expect(drawerCopyBtn).not.toHaveTextContent('已复制');
    unmountDrawer();
  });

  it('preserves editingTask.solutionProposal when changing an edited draft stage to discovery', async () => {
    const onUpdate = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateTaskModal
        isOpen={true}
        loops={SEED_LOOPS}
        editingTask={SAMPLE_DRAFT}
        onClose={vi.fn()}
        onCreate={vi.fn()}
        onUpdate={onUpdate}
      />,
    );

    const stageSelect = screen.getByLabelText('初始阶段');
    await user.selectOptions(stageSelect, 'discovery');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const updatedTask = onUpdate.mock.calls[0][0] as KanbanTask;
    expect(updatedTask.stage).toBe('discovery');
    expect(updatedTask.solutionProposal).toBe(SAMPLE_DRAFT.solutionProposal);
  });

  it('merges drafts created during the undo-reset window when clicking Undo reset', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      'sloop_user_tasks_v1',
      JSON.stringify([SAMPLE_DRAFT]),
    );

    render(<App />);

    // Existing draft is visible
    expect(await screen.findByText(SAMPLE_DRAFT.title)).toBeInTheDocument();

    // Two-step reset
    const resetBtn = screen.getByTestId('sprint-reset-data-btn');
    await user.click(resetBtn);
    await user.click(resetBtn);

    // Undo toast is visible; create a brand-new draft before clicking Undo
    expect(screen.getByTestId('app-toast-undo-btn')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    const modal = await screen.findByRole('dialog', { name: '新建研发任务' });
    await user.type(within(modal).getByLabelText(/任务标题/), '撤销窗口内新建草稿');
    await user.click(within(modal).getByRole('button', { name: '创建任务' }));

    await waitFor(() => {
      expect(
        loadUserTasksFromStorage().some((t) => t.title === '撤销窗口内新建草稿'),
      ).toBe(true);
    });

    // Click Undo reset -> BOTH the restored draft and the newly created draft must remain
    await user.click(screen.getByTestId('app-toast-undo-btn'));
    await waitFor(() => {
      const titles = loadUserTasksFromStorage().map((t) => t.title);
      expect(titles).toContain(SAMPLE_DRAFT.title);
      expect(titles).toContain('撤销窗口内新建草稿');
    });
    expect(screen.getByTestId('sprint-local-drafts-section')).toHaveTextContent('2');
    expect(screen.getAllByText(SAMPLE_DRAFT.title).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('撤销窗口内新建草稿').length).toBeGreaterThanOrEqual(1);
  });
});
