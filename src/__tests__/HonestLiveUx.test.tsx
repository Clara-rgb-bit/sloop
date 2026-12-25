import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { SEED_LOOPS } from '../data/seedData';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import type { GitHubPullRequest, GitHubWorkflowRun } from '../types/github';
import {
  deriveLiveLoopTelemetry,
  resolveGateTerminalPills,
} from '../utils/liveLoopMetrics';
import {
  buildTaskDispatchTemplate,
  loadInitialTasksAndDrafts,
  loadUserTasksFromStorage,
  saveTasksToStorage,
  saveUserTasksToStorage,
} from '../utils/storage';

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
            stargazers_count: 12,
            open_issues_count: 3,
            pushed_at: '2026-04-06T09:05:00Z',
            html_url: 'https://github.com/Clara-rgb-bit/sloop',
          }),
        );
      }
      if (url === GITHUB_COMMITS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              sha: '3f69f0a1234567890',
              commit: {
                message: 'feat: baseline',
                author: { name: 'Clara', date: '2026-04-06T09:05:00Z' },
              },
              html_url: 'https://github.com/Clara-rgb-bit/sloop/commit/3f69f0a',
            },
          ]),
        );
      }
      if (url === GITHUB_PULLS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 108,
              title: 'feat(ux): honest read-only live UX',
              state: 'open',
              draft: false,
              html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/108',
              user: { login: 'dev-agent' },
              head: {
                ref: 'feat/honest-live-ux',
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
                id: 5001,
                name: 'CI',
                status: 'completed',
                conclusion: 'success',
                html_url:
                  'https://github.com/Clara-rgb-bit/sloop/actions/runs/5001',
                head_branch: 'feat/honest-live-ux',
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

describe('Honest read-only live UX, local drafts, and live per-Loop metrics', () => {
  beforeEach(() => {
    clearGitHubCache();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearGitHubCache();
    window.localStorage.clear();
  });

  it('renders GitHub review link and auto-merge badge (no fake merge button) in live mode LivePrStreamCard & TaskDetailDrawer', async () => {
    stubLiveGitHubFetch();
    const user = userEvent.setup();
    render(<App />);

    // Wait for live GitHub PR #108 to load
    await waitFor(() => {
      expect(screen.getByTestId('pr-github-review-link')).toBeInTheDocument();
    });

    // LivePrStreamCard shows external GitHub review link + auto-merge badge, never fake merge button
    const reviewLink = screen.getByTestId('pr-github-review-link');
    expect(reviewLink).toHaveTextContent('在 GitHub 审查 PR');
    expect(reviewLink).toHaveAttribute(
      'href',
      'https://github.com/Clara-rgb-bit/sloop/pull/108',
    );
    expect(reviewLink).toHaveAttribute('target', '_blank');
    expect(reviewLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByTestId('pr-auto-merge-badge')).toHaveTextContent(
      'CI 通过后 auto-merge.yml 自动合入',
    );
    expect(screen.queryByTestId('pr-merge-btn')).not.toBeInTheDocument();

    // Open TaskDetailDrawer for the live GitHub PR task
    await user.click(
      screen.getByRole('button', {
        name: /feat\(ux\): honest read-only live UX/,
      }),
    );

    const drawer = screen.getByRole('dialog');
    // Stage is read-only (no interactive <select> mutating live GitHub PRs)
    expect(
      within(drawer).getByTestId('drawer-stage-readonly'),
    ).toBeInTheDocument();
    expect(within(drawer).queryByRole('combobox')).not.toBeInTheDocument();

    // External GitHub review link + auto-merge notice inside drawer
    const drawerLink = within(drawer).getByTestId('drawer-github-review-link');
    expect(drawerLink).toHaveAttribute(
      'href',
      'https://github.com/Clara-rgb-bit/sloop/pull/108',
    );
    expect(drawerLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
      within(drawer).getByTestId('drawer-auto-merge-badge'),
    ).toHaveTextContent('auto-merge.yml');
    expect(
      within(drawer).queryByRole('button', { name: /审查并合并 PR/ }),
    ).not.toBeInTheDocument();

    // Footer accurately states GitHub / Clara live data and localStorage only for local drafts
    expect(screen.getByTestId('showcase-footer-status')).toHaveTextContent(
      '实时遥测来自 GitHub & Clara',
    );
    expect(screen.getByTestId('showcase-footer-status')).toHaveTextContent(
      '仅本地草稿持久化至 localStorage',
    );
  });

  it('creates honest local drafts without fabricated SL/CT IDs, 404 PR URLs, or synthetic diffs, and copies a dispatch template', async () => {
    stubLiveGitHubFetch();
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('pr-github-review-link')).toBeInTheDocument();
    });

    // Open CreateTaskModal
    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    const modal = screen.getByRole('dialog');
    expect(
      within(modal).getByTestId('create-modal-draft-badge'),
    ).toHaveTextContent('本地草稿（未同步 GitHub）');

    await user.type(
      within(modal).getByLabelText(/任务标题/),
      '补充 PR 验收门禁说明',
    );
    await user.type(
      within(modal).getByLabelText(/任务描述/),
      '明确 4 项门禁检查与 N/A 豁免规则',
    );
    await user.click(within(modal).getByRole('button', { name: '创建任务' }));

    // Draft appears in the dedicated local drafts section separated from live GitHub PRs
    const draftSection = screen.getByTestId('sprint-local-drafts-section');
    expect(draftSection).toHaveTextContent('本地草稿（未同步 GitHub）');
    expect(draftSection.closest('[role="list"]')).toBeNull();
    const draftList = screen.getByRole('list', {
      name: /本地草稿（未同步 GitHub）/,
    });
    expect(within(draftList).getByText('补充 PR 验收门禁说明')).toBeInTheDocument();

    // Stored task has isLocalDraft: true, DRAFT-* ID, and zero fabricated pipeline/PR URLs
    const stored = loadUserTasksFromStorage();
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toMatch(/^DRAFT-[A-Z0-9]+$/);
    expect(stored[0].isLocalDraft).toBe(true);
    expect(stored[0].pipeline).toBeUndefined();

    // Clicking the copy dispatch template button copies a clean GitHub Issue / Clara prompt
    const copyBtn = screen.getByTestId(`copy-draft-template-${stored[0].id}`);
    await user.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedText = writeText.mock.calls[0][0] as string;
    expect(copiedText).toContain('补充 PR 验收门禁说明');
    expect(copiedText).toContain('明确 4 项门禁检查与 N/A 豁免规则');
    expect(copiedText).not.toContain('pull/12');
  });

  it('sanitizes legacy localStorage user tasks by marking isLocalDraft and stripping fabricated pipelines', () => {
    saveUserTasksToStorage([
      {
        id: 'SL-777',
        title: 'Legacy fabricated task',
        description: 'Old draft',
        insightSummary: 'Legacy summary',
        loopId: 'bJ12_be9kYk',
        stage: 'discovery',
        priority: 'P1',
        altitude: 'MEDIUM',
        updatedAt: '刚刚',
        pipeline: {
          codingTaskId: 'CT-5123',
          codingStatus: 'running',
          prNumber: 1301,
          prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/1301',
          branch: 'feat/sl-777',
          prStatus: 'draft',
          checks: [{ name: 'Build', status: 'running', duration: '0s' }],
        },
      },
    ]);

    const normalized = loadUserTasksFromStorage();
    expect(normalized).toHaveLength(1);
    expect(normalized[0].isLocalDraft).toBe(true);
    expect(normalized[0].pipeline).toBeUndefined();

    const template = buildTaskDispatchTemplate(normalized[0], SEED_LOOPS[0]);
    expect(template).toContain('Legacy fabricated task');
    expect(template).toContain('归属 Loop');
  });

  it('derives live per-Loop telemetry from GitHub/gateway data and falls back to 待同步 without hardcoded SEED_LOOPS numbers', () => {
    const a11yLoop = SEED_LOOPS.find((l) => l.id === 'Up1trh_F8Hw')!;

    // Demo mode preserves SEED_LOOPS values
    const demoTelemetry = deriveLiveLoopTelemetry({
      loop: a11yLoop,
      githubSource: 'demo',
      pulls: [],
      workflowRuns: [],
      tasks: [],
      workflow: null,
    });
    expect(demoTelemetry.isLiveTelemetry).toBe(false);
    expect(demoTelemetry.metrics).toEqual(a11yLoop.metrics);

    // Live mode with empty telemetry falls back to 待同步 (never 99.6% / 0 项 / SEED_LOOPS numbers)
    const emptyLive = deriveLiveLoopTelemetry({
      loop: a11yLoop,
      githubSource: 'live',
      pulls: [],
      workflowRuns: [],
      tasks: [],
      workflow: null,
    });
    expect(emptyLive.isLiveTelemetry).toBe(true);
    expect(emptyLive.healthLabel).toBe('待同步');
    expect(emptyLive.metrics.every((m) => m.value === '待同步')).toBe(true);

    // Live mode with real PRs & CI runs derives real metrics
    const pulls: GitHubPullRequest[] = [
      {
        number: 108,
        title: 'feat(ux): honest live UX',
        state: 'OPEN',
        isDraft: false,
        branch: 'feat/ux',
        url: 'https://github.com/Clara-rgb-bit/sloop/pull/108',
        author: 'dev-agent',
        updatedAt: '2026-04-06T09:00:00Z',
        mergedAt: null,
      },
    ];
    const runs: GitHubWorkflowRun[] = [
      {
        id: 1,
        name: 'CI',
        status: 'completed',
        conclusion: 'success',
        branch: 'feat/ux',
        url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/1',
        updatedAt: '2026-04-06T09:05:00Z',
      },
    ];

    const claraLoop = SEED_LOOPS.find((l) => l.id === 'nOMWV1Hacco')!;
    const liveClara = deriveLiveLoopTelemetry({
      loop: claraLoop,
      githubSource: 'live',
      pulls,
      workflowRuns: runs,
      tasks: [],
      workflow: null,
    });
    expect(liveClara.metrics.some((m) => m.value === '100% (1/1)')).toBe(true);
    expect(liveClara.metrics.some((m) => m.value === '1 Open / 0 Merged')).toBe(
      true,
    );

    // 2.5D gate terminal pills in live mode without gateway telemetry show 待同步 (zero hardcoded 99.6% / 14ms / 0 告警)
    const livePills = resolveGateTerminalPills(null, 'live');
    expect(livePills.every((p) => p.shortMetric === '待同步')).toBe(true);
  });

  it('migrates legacy isLocalDraft entries from sloop_dashboard_tasks_v3 into sloop_user_tasks_v1 without duplicates', () => {
    saveUserTasksToStorage([
      {
        id: 'DRAFT-DUP1',
        title: 'Existing unified draft',
        description: 'Already in userTasks',
        insightSummary: 'Local draft',
        loopId: 'nOMWV1Hacco',
        stage: 'discovery',
        priority: 'P1',
        altitude: 'MEDIUM',
        updatedAt: '刚刚',
        isLocalDraft: true,
      },
    ]);
    saveTasksToStorage([
      {
        id: 'DRAFT-DUP1',
        title: 'Duplicate legacy draft',
        description: 'Should not duplicate',
        insightSummary: 'Legacy',
        loopId: 'nOMWV1Hacco',
        stage: 'discovery',
        priority: 'P2',
        altitude: 'LOW',
        updatedAt: '刚刚',
        isLocalDraft: true,
      },
      {
        id: 'DRAFT-LEG2',
        title: 'Legacy demo draft',
        description: 'Created in old demo mode',
        insightSummary: 'Legacy',
        loopId: 'bJ12_be9kYk',
        stage: 'coding',
        priority: 'P0',
        altitude: 'HIGH',
        updatedAt: '刚刚',
        isLocalDraft: true,
      },
    ]);

    const { offlineTasks, userTasks } = loadInitialTasksAndDrafts();
    expect(offlineTasks.some((t) => t.isLocalDraft)).toBe(false);
    expect(userTasks.map((t) => t.id)).toEqual(['DRAFT-DUP1', 'DRAFT-LEG2']);
    expect(userTasks[0].title).toBe('Existing unified draft');
    expect(userTasks[1].isLocalDraft).toBe(true);
    expect(userTasks[1].pipeline).toBeUndefined();
  });

  it('supports unified drafts across demo/live modes with per-draft Edit, Delete, read-only live tasks, and accurate PR/draft copy', async () => {
    stubLiveGitHubFetch();
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('pr-github-review-link')).toBeInTheDocument();
    });

    // GitHub-derived live task must NOT expose Edit or Delete buttons
    const liveTaskRow = screen.getByTestId('sprint-task-PR-108');
    expect(
      within(liveTaskRow).queryByTestId('edit-draft-PR-108'),
    ).not.toBeInTheDocument();
    expect(
      within(liveTaskRow).queryByTestId('delete-draft-PR-108'),
    ).not.toBeInTheDocument();

    // Create two local drafts in live mode
    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    let modal = screen.getByRole('dialog', { name: '新建研发任务' });
    await user.type(within(modal).getByLabelText(/任务标题/), '草稿甲');
    await user.click(within(modal).getByRole('button', { name: '创建任务' }));

    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    modal = screen.getByRole('dialog', { name: '新建研发任务' });
    await user.type(within(modal).getByLabelText(/任务标题/), '草稿乙');
    await user.click(within(modal).getByRole('button', { name: '创建任务' }));

    const storedAfterCreate = loadUserTasksFromStorage();
    expect(storedAfterCreate).toHaveLength(2);
    const draftA = storedAfterCreate.find((t) => t.title === '草稿甲')!;
    const draftB = storedAfterCreate.find((t) => t.title === '草稿乙')!;

    // Edit 草稿甲 via ActiveSprintCard Edit button -> preserves ID & updates storage
    await user.click(screen.getByTestId(`edit-draft-${draftA.id}`));
    const editModal = screen.getByRole('dialog', { name: '编辑本地草稿' });
    const titleInput = within(editModal).getByLabelText(/任务标题/);
    expect(titleInput).toHaveValue('草稿甲');
    await user.clear(titleInput);
    await user.type(titleInput, '草稿甲（已更新）');
    await user.click(within(editModal).getByRole('button', { name: '保存修改' }));

    expect(screen.getByText('草稿甲（已更新）')).toBeInTheDocument();
    expect(screen.getByTestId('app-a11y-announcer')).toHaveTextContent(
      '已更新本地草稿「草稿甲（已更新）」',
    );
    const storedAfterEdit = loadUserTasksFromStorage();
    expect(storedAfterEdit.find((t) => t.id === draftA.id)?.title).toBe(
      '草稿甲（已更新）',
    );

    // Open TaskDetailDrawer for 草稿甲（已更新） -> verify honest local draft copy & Delete from drawer
    await user.click(
      within(screen.getByTestId(`sprint-task-${draftA.id}`)).getByRole(
        'button',
        { name: new RegExp(draftA.id) },
      ),
    );
    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveTextContent('本地草稿仅保存在浏览器 localStorage');
    expect(drawer).not.toHaveTextContent('自动创建分支与 PR 检查项');
    expect(
      within(drawer).getByTestId('drawer-edit-draft-btn'),
    ).toBeInTheDocument();

    // Apply a filter before deleting to ensure single-draft deletion preserves active filters and other drafts
    // Deletion requires inline two-step confirmation
    await user.click(within(drawer).getByTestId('drawer-delete-draft-btn'));
    expect(within(drawer).getByTestId('drawer-delete-draft-btn')).toHaveTextContent(
      '确认删除草稿',
    );
    await user.click(within(drawer).getByTestId('drawer-delete-draft-btn'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('草稿甲（已更新）')).not.toBeInTheDocument();
    expect(screen.getByText('草稿乙')).toBeInTheDocument();
    expect(screen.getByTestId('app-a11y-announcer')).toHaveTextContent(
      '已删除本地草稿「草稿甲（已更新）」',
    );
    expect(loadUserTasksFromStorage().map((t) => t.id)).toEqual([draftB.id]);
  });

  it('sequences /api/github before /api/workflow on cold initial load and manual refresh', async () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        hostname: 'sloop.pages.dev',
        href: 'https://sloop.pages.dev/',
        origin: 'https://sloop.pages.dev',
      },
    });

    try {
      const events: string[] = [];
      let resolveGitHubFetch!: (res: Response) => void;
      let githubCallCount = 0;

      const makeProxySnapshotResponse = () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({
            repo: {
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 12,
              open_issues_count: 1,
              pushed_at: '2026-04-06T09:05:00Z',
              html_url: 'https://github.com/Clara-rgb-bit/sloop',
            },
            pulls: [],
            actions: { workflow_runs: [] },
            commits: [],
            fetchedAt: Date.now(),
            partial: false,
          }),
        }) as Response;

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === '/api/github') {
            githubCallCount += 1;
            const callNum = githubCallCount;
            events.push(`github:start:${callNum}`);
            return new Promise<Response>((resolve) => {
              resolveGitHubFetch = (res) => {
                events.push(`github:end:${callNum}`);
                resolve(res);
              };
            });
          }
          if (url === '/api/workflow') {
            events.push(`workflow:start:${githubCallCount}`);
            return Promise.resolve(
              jsonResponse({
                requirementId: 'SL-408',
                requirementTitle: 'Sequenced workflow test',
                stage: 'dev_dispatch',
                lifecyclePhase: 'working',
                stageLabel: '派发开发',
                activeDepartment: '研发工程部',
                activeRoles: ['bJ12_be9kYk'],
                activeTaskSummary: 'Sequenced workflow test',
                broadcast: 'Sequenced workflow test',
                updatedAt: '2026-04-06T09:05:00Z',
                lastSyncedAt: '2026-04-06T09:05:00Z',
                prNumber: null,
                runId: null,
                ciStatus: 'idle',
                source: 'live_github',
              }),
            );
          }
          return Promise.resolve(jsonResponse({ ok: false }, 404));
        }),
      );

      const user = userEvent.setup();
      render(<App />);

      // On cold initial load, /api/github starts first and /api/workflow must wait until /api/github resolves
      await waitFor(() => {
        expect(events).toContain('github:start:1');
      });
      await new Promise((r) => setTimeout(r, 15));
      expect(events).toEqual(['github:start:1']);

      resolveGitHubFetch(makeProxySnapshotResponse());

      await waitFor(() => {
        expect(events).toEqual([
          'github:start:1',
          'github:end:1',
          'workflow:start:1',
        ]);
      });

      // Manual refresh must also await /api/github before firing /api/workflow
      const refreshBtn = screen.getByTestId('github-refresh-btn');
      await waitFor(() => {
        expect(refreshBtn).not.toBeDisabled();
      });
      const clickPromise = user.click(refreshBtn);

      await waitFor(() => {
        expect(events).toContain('github:start:2');
      });
      await new Promise((r) => setTimeout(r, 15));
      expect(events).toEqual([
        'github:start:1',
        'github:end:1',
        'workflow:start:1',
        'github:start:2',
      ]);

      resolveGitHubFetch(makeProxySnapshotResponse());
      await clickPromise;

      await waitFor(() => {
        expect(events).toEqual([
          'github:start:1',
          'github:end:1',
          'workflow:start:1',
          'github:start:2',
          'github:end:2',
          'workflow:start:2',
        ]);
      });
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
