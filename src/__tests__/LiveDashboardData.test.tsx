import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { SEED_LOOPS } from '../data/seedData';
import {
  GITHUB_POLL_INTERVAL_MS,
  useGitHubLiveData,
} from '../hooks/useGitHubLiveData';
import { WORKFLOW_POLL_INTERVAL_MS } from '../hooks/useWorkflowEngine';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import type { GitHubLiveSnapshot } from '../types/github';
import type { ResolvedWorkflowState } from '../types/workflow';
import { deriveLiveTasksFromGitHubAndWorkflow } from '../utils/liveTasks';
import { computeOverviewMetrics } from '../utils/metrics';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createLiveGitHubFetchMock(options?: {
  pulls?: unknown[];
  runs?: unknown[];
  commits?: unknown[];
  workflowSignal?: Record<string, unknown>;
}) {
  const pulls = options?.pulls ?? [
    {
      number: 108,
      title: 'feat(dashboard): wire live GitHub workflow data',
      state: 'open',
      merged_at: null,
      draft: false,
      html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/108',
      updated_at: new Date().toISOString(),
      head: { ref: 'stitch/live-github-workflow-108' },
      user: { login: 'Clara-rgb-bit' },
    },
    {
      number: 107,
      title: 'fix(security): harden CSP headers for Pages',
      state: 'closed',
      merged_at: new Date().toISOString(),
      draft: false,
      html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/107',
      updated_at: new Date().toISOString(),
      head: { ref: 'stitch/security-csp-107' },
      user: { login: 'Clara-rgb-bit' },
    },
  ];

  const runs = options?.runs ?? [
    {
      id: 8001,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      head_branch: 'stitch/live-github-workflow-108',
      updated_at: new Date().toISOString(),
      html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/8001',
    },
    {
      id: 8002,
      name: 'Auto Merge',
      status: 'completed',
      conclusion: 'success',
      head_branch: 'main',
      updated_at: new Date().toISOString(),
      html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/8002',
    },
  ];

  const commits = options?.commits ?? [
    {
      sha: 'cafe1234567890abcdef1234567890abcdef1234',
      html_url:
        'https://github.com/Clara-rgb-bit/sloop/commit/cafe1234567890abcdef1234567890abcdef1234',
      commit: {
        message: 'chore(release): publish latest live telemetry build',
        author: { name: 'Clara', date: new Date().toISOString() },
      },
      author: { login: 'Clara-rgb-bit' },
    },
  ];

  const stableNowIso = new Date().toISOString();

  return vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === GITHUB_PULLS_URL) {
      return Promise.resolve(jsonResponse(pulls));
    }
    if (url === GITHUB_ACTIONS_RUNS_URL) {
      return Promise.resolve(jsonResponse({ workflow_runs: runs }));
    }
    if (url === GITHUB_API_BASE) {
      return Promise.resolve(
        jsonResponse({
          full_name: 'Clara-rgb-bit/sloop',
          default_branch: 'main',
          stargazers_count: 28,
          open_issues_count: 2,
          pushed_at: stableNowIso,
          html_url: 'https://github.com/Clara-rgb-bit/sloop',
        }),
      );
    }
    if (url === GITHUB_COMMITS_URL) {
      return Promise.resolve(jsonResponse(commits));
    }
    if (url.endsWith('/api/workflow') || url.endsWith('workflow-state.json')) {
      if (options?.workflowSignal) {
        return Promise.resolve(jsonResponse(options.workflowSignal));
      }
      return Promise.resolve(jsonResponse({}, 404));
    }
    return Promise.resolve(jsonResponse({}, 404));
  });
}

describe('Live GitHub & Workflow Dashboard Data + Task Title + Calm Cadence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    clearGitHubCache();
  });

  it('displays workflow.requirementTitle next to requirementId in the Virtual Office live bar with full-text tooltip', async () => {
    vi.stubGlobal('fetch', createLiveGitHubFetchMock());

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('workflow-requirement-chip')).toHaveTextContent(
        'PR #108',
      );
    });

    const titleEl = screen.getByTestId('workflow-requirement-title');
    expect(titleEl).toHaveTextContent(
      'feat(dashboard): wire live GitHub workflow data',
    );
    expect(titleEl).toHaveAttribute(
      'title',
      'feat(dashboard): wire live GitHub workflow data',
    );
  });

  it('replaces SEED_TASKS (SL-408) with real live GitHub PR tasks, derives live metrics, and supports local user-created tasks', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', createLiveGitHubFetchMock());

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '实时同步',
      );
    });

    // Sprint list shows real live GitHub PR tasks and ZERO fake SL-408 demo tasks
    const sprintList = screen.getByRole('list', { name: '冲刺研发任务列表' });
    expect(within(sprintList).getByTestId('sprint-task-PR-108')).toBeInTheDocument();
    expect(within(sprintList).getByTestId('sprint-task-PR-107')).toBeInTheDocument();
    expect(within(sprintList).queryByTestId('sprint-task-SL-408')).not.toBeInTheDocument();

    // TopNavbar & PerformanceRadarCard & OrchestrationHubCard reflect real live metrics (2 PRs: 1 open, 1 merged => 50% merge rate; 2/2 CI => 100%)
    expect(screen.getByTestId('navbar-health-pill')).toHaveTextContent('CI 100% · 实时');
    expect(screen.getByTestId('radar-trend-pill')).toHaveTextContent('合入 50%');
    expect(screen.getByTestId('radar-pr-merge-rate')).toHaveTextContent('50% (1/2)');
    expect(screen.getByTestId('radar-ci-pass-rate')).toHaveTextContent('100%');
    expect(screen.getByTestId('hub-pr-counts')).toHaveTextContent('1 Open / 1 Merged');
    expect(screen.getByTestId('hub-ci-pass-rate')).toHaveTextContent('100% (2/2)');

    // Hardcoded demo telemetry strings must not appear
    expect(screen.queryByText('98.4% 在线')).not.toBeInTheDocument();
    expect(screen.queryByText('+14.8%')).not.toBeInTheDocument();
    expect(screen.queryByText('1,420')).not.toBeInTheDocument();

    // User can still create a local task in live mode without injecting SEED_TASKS
    await user.click(screen.getByRole('button', { name: /\+ 新建研发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
    await user.type(
      within(dialog).getByLabelText('任务标题 *'),
      '本地自定义巡检任务',
    );
    await user.click(within(dialog).getByRole('button', { name: '创建任务' }));

    const draftList = screen.getByRole('list', {
      name: /本地草稿/,
    });
    expect(within(draftList).getByText('本地自定义巡检任务')).toBeInTheDocument();
    expect(within(sprintList).getByTestId('sprint-task-PR-108')).toBeInTheDocument();
    expect(within(sprintList).queryByTestId('sprint-task-SL-408')).not.toBeInTheDocument();
  });

  it('derives tasks from pre-PR /api/workflow ISSUE signal, PRs, failing workflow runs, and latest commit', () => {
    const snapshot: GitHubLiveSnapshot = {
      repo: {
        fullName: 'Clara-rgb-bit/sloop',
        defaultBranch: 'main',
        stargazersCount: 25,
        openIssuesCount: 1,
        pushedAt: '2026-12-22T18:00:00Z',
        htmlUrl: 'https://github.com/Clara-rgb-bit/sloop',
      },
      latestCommit: {
        sha: '1234567890abcdef1234567890abcdef12345678',
        shortSha: '1234567',
        message: 'perf: trim bundle chunks',
        author: 'Clara-rgb-bit',
        date: '2026-12-22T17:55:00Z',
        url: 'https://github.com/Clara-rgb-bit/sloop/commit/1234567',
      },
      pulls: [
        {
          number: 55,
          title: 'fix(a11y): improve focus ring contrast',
          state: 'OPEN',
          isDraft: false,
          branch: 'stitch/a11y-focus-55',
          author: 'Clara-rgb-bit',
          updatedAt: '2026-12-22T18:00:00Z',
          url: 'https://github.com/Clara-rgb-bit/sloop/pull/55',
        },
      ],
      workflowRuns: [
        {
          id: 901,
          name: 'CI',
          status: 'completed',
          conclusion: 'failure',
          branch: 'main',
          updatedAt: '2026-12-22T17:59:00Z',
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/901',
        },
      ],
      fetchedAt: Date.now(),
    };

    const prePrWorkflow: ResolvedWorkflowState = {
      requirementId: 'ISSUE #33',
      requirementTitle: '接入真实 GitHub 工作流数据并展示当前任务标题',
      stage: 'pm_analysis',
      stageIndex: 1,
      lifecyclePhase: 'intake',
      stageLabel: '需求分析拆解',
      activeDepartment: '产品规划部',
      activeRoles: ['yEfP99g5IZw', 'nOMWV1Hacco'],
      activeOwners: [],
      activeTaskSummary: 'ISSUE #33 · 接入真实 GitHub 工作流数据并展示当前任务标题',
      broadcast: '产品经理正在拆解 ISSUE #33',
      updatedAt: '2026-12-22T18:05:00Z',
      lastSyncedAt: '2026-12-22T18:05:00Z',
      prNumber: null,
      runId: null,
      ciStatus: 'idle',
      source: 'live_github',
      mode: 'live_github',
      signalMeta: {
        issueNumber: 33,
        requestedBy: 'Clara-rgb-bit',
        ttlMinutes: 60,
        expiresAt: '2026-12-22T19:05:00Z',
      },
    };

    const tasks = deriveLiveTasksFromGitHubAndWorkflow({
      githubSnapshot: snapshot,
      workflow: prePrWorkflow,
    });

    expect(tasks.map((t) => t.id)).toEqual([
      'ISSUE #33',
      'PR-55',
      'RUN-901',
      'COMMIT-1234567',
    ]);
    expect(tasks[0].stage).toBe('solutions');
    expect(tasks[0].loopId).toBe('yEfP99g5IZw');
    expect(tasks[1].loopId).toBe('Up1trh_F8Hw'); // a11y keyword -> Web Accessibility Loop
    expect(tasks[2].priority).toBe('P0'); // failing CI run
    expect(tasks[3].loopId).toBe('6q03Q_Kh-H4'); // perf keyword -> Performance Loop

    // Verify real metrics reflect the failing CI run & 0% PR merge rate
    const metrics = computeOverviewMetrics(SEED_LOOPS, tasks, {
      githubSource: 'live',
      pulls: snapshot.pulls,
      workflowRuns: snapshot.workflowRuns,
      workflow: prePrWorkflow,
    });
    expect(metrics.isLiveMetrics).toBe(true);
    expect(metrics.openPrCount).toBe(1);
    expect(metrics.mergedPrCount).toBe(0);
    expect(metrics.prMergeRate).toBe(0);
    expect(metrics.ciPassRate).toBe(0);
    expect(metrics.avgHealthScore).toBeLessThan(0);
  });

  it('falls back cleanly to offline demo tasks when GitHub endpoints are unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('offline'))),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '本地演示模式',
      );
    });

    expect(screen.getByTestId('navbar-health-pill')).toHaveTextContent('离线演示');
    expect(screen.getByTestId('sprint-task-SL-408')).toBeInTheDocument();
  });

  it('uses minimal passive refresh (3m fallback + focus when stale) without loading flicker or redundant state churn', async () => {
    expect(WORKFLOW_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(120_000);
    expect(WORKFLOW_POLL_INTERVAL_MS).toBeLessThanOrEqual(300_000);
    expect(GITHUB_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(120_000);
    expect(GITHUB_POLL_INTERVAL_MS).toBeLessThanOrEqual(300_000);

    vi.useFakeTimers();
    const fetchMock = createLiveGitHubFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const { result, unmount } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: true }),
    );

    // Flush initial mount fetch
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.source).toBe('live');
    expect(result.current.loading).toBe(false);
    const initialDataRef = result.current.data;
    const initialSyncedAt = result.current.lastSyncedAt;
    const initialCalls = fetchMock.mock.calls.length;
    expect(initialCalls).toBe(4);

    // Advance 2 minutes (< 3m passive fallback) -> no frequent timer polling
    await act(async () => {
      vi.advanceTimersByTime(120_000);
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(initialCalls);

    // Window focus while still fresh (< 3m) -> no extra fetch
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(initialCalls);

    // Hide document and advance another 60s (total 3m) -> skipped because tab is hidden
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(initialCalls);

    // Restore visibility when stale -> triggers one silent check without loading flicker or redundant data/lastSyncedAt churn
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.loading).toBe(false);
    expect(fetchMock.mock.calls.length).toBe(initialCalls + 4);
    expect(result.current.data).toBe(initialDataRef);
    expect(result.current.lastSyncedAt).toBe(initialSyncedAt);

    unmount();
  });

  it('refreshes live GitHub data when clicking the manual refresh button', async () => {
    const user = userEvent.setup();
    const fetchMock = createLiveGitHubFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '实时同步',
      );
    });

    const githubCallsBefore = fetchMock.mock.calls.filter(([url]) =>
      String(url).startsWith('https://api.github.com/'),
    ).length;

    await user.click(screen.getByTestId('github-refresh-btn'));

    await waitFor(() => {
      const githubCallsAfter = fetchMock.mock.calls.filter(([url]) =>
        String(url).startsWith('https://api.github.com/'),
      ).length;
      expect(githubCallsAfter).toBeGreaterThan(githubCallsBefore);
    });
  });

  it('preserves live GitHub data on manual refresh failure instead of overwriting with DEMO_GITHUB_SNAPSHOT', async () => {
    let failRefresh = false;
    const baseFetch = createLiveGitHubFetchMock();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (failRefresh) {
        return Promise.reject(new Error('transient upstream 503'));
      }
      return baseFetch(input);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: false }),
    );

    await waitFor(() => {
      expect(result.current.source).toBe('live');
      expect(result.current.loading).toBe(false);
    });
    const liveDataBefore = result.current.data;

    failRefresh = true;
    await act(async () => {
      await result.current.refresh(true);
    });

    expect(result.current.source).toBe('live');
    expect(result.current.data).toBe(liveDataBefore);
    expect(result.current.fallbackReason).toBe('network_error');
    expect(result.current.loading).toBe(false);
  });

  it('blocks focus and visibilitychange workflow fetches while deferInitialLoad is true', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('should not fire')));
    vi.stubGlobal('fetch', fetchMock);

    const { useWorkflowEngine } = await import('../hooks/useWorkflowEngine');
    const { unmount } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        enablePassiveFallback: true,
        deferInitialLoad: true,
      }),
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    unmount();
  });
});
