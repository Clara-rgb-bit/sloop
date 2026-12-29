import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { OrchestrationHubCard } from '../components/OrchestrationHubCard';
import { SEED_LOOPS } from '../data/seedData';
import type { UseWorkflowEngineResult } from '../hooks/useWorkflowEngine';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import { DEFAULT_WORKFLOW_STATE, deriveLiveWorkflowState } from '../services/workflowState';
import type { GitHubCommitSummary, GitHubPullRequest } from '../types/github';
import type { KanbanTask } from '../types/stitch';
import { deriveLiveTasksFromGitHubAndWorkflow } from '../utils/liveTasks';
import { computeOverviewMetrics } from '../utils/metrics';
import { buildTaskStageTimeline } from '../utils/taskTimeline';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Q-04 Part 1 — Truthful timeline states & direct live drill-downs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('keeps pr/verify/merge/deploy pending and omits global commit dates for done local drafts without a pipeline', () => {
    const draftDoneTask: KanbanTask = {
      id: 'LOCAL-DRAFT-99',
      title: '本地草稿任务',
      description: '用户在本地创建并手动移至 done',
      stage: 'done',
      priority: 'P1',
      altitude: 'MEDIUM',
      loopId: 'bJ12_be9kYk',
      insightSummary: '本地草稿验证',
      progress: 100,
      updatedAt: '刚刚',
      isLocalDraft: true,
    };

    const unrelatedCommit: GitHubCommitSummary = {
      sha: '1111111222222233333334444444555555566666',
      shortSha: '1111111',
      message: 'chore: unrelated main commit',
      author: 'Clara',
      date: '2026-12-20T10:00:00.000Z',
      url: 'https://github.com/Clara-rgb-bit/sloop/commit/1111111',
    };

    const timeline = buildTaskStageTimeline(draftDoneTask, {
      latestCommit: unrelatedCommit,
      githubSource: 'live',
      now: Date.parse('2026-12-28T10:00:00.000Z'),
    });

    const statusById = Object.fromEntries(
      timeline.steps.map((s) => [s.id, s.status]),
    );
    expect(statusById).toEqual({
      intake: 'completed',
      coding: 'completed',
      pr: 'pending',
      verify: 'pending',
      merge: 'pending',
      deploy: 'pending',
    });
    expect(timeline.completedCount).toBe(2);
    expect(timeline.steps.find((s) => s.id === 'deploy')?.meta).toBeUndefined();
    expect(timeline.elapsedSummary).toBe('更新于 刚刚');
  });

  it('maps CLOSED unmerged PRs to prStatus closed and never marks merge or deploy completed', () => {
    const closedPr: GitHubPullRequest = {
      number: 410,
      title: 'chore: abandoned experiment',
      state: 'CLOSED',
      isDraft: false,
      branch: 'feat/abandoned-410',
      author: 'Clara',
      updatedAt: '2026-12-28T09:00:00.000Z',
      mergedAt: null,
      url: 'https://github.com/Clara-rgb-bit/sloop/pull/410',
    };

    const tasks = deriveLiveTasksFromGitHubAndWorkflow({
      githubSnapshot: {
        repo: {
          fullName: 'Clara-rgb-bit/sloop',
          defaultBranch: 'main',
          stargazersCount: 1,
          openIssuesCount: 0,
          pushedAt: '2026-12-28T09:00:00.000Z',
          htmlUrl: 'https://github.com/Clara-rgb-bit/sloop',
        },
        pulls: [closedPr],
        workflowRuns: [],
        latestCommit: null,
        fetchedAt: Date.parse('2026-12-28T10:00:00.000Z'),
      },
    });

    const mapped = tasks.find((t) => t.id === 'PR-410');
    expect(mapped).toBeDefined();
    expect(mapped?.pipeline?.prStatus).toBe('closed');
    expect(mapped?.solutionProposal).toContain('未合入');

    const timeline = buildTaskStageTimeline(mapped!, {
      githubPull: closedPr,
      latestCommit: {
        sha: 'aaaaaaa',
        shortSha: 'aaaaaaa',
        message: 'chore: main commit',
        author: 'Clara',
        date: '2026-12-28T09:50:00.000Z',
        url: 'https://github.com/Clara-rgb-bit/sloop/commit/aaaaaaa',
      },
      githubSource: 'live',
      now: Date.parse('2026-12-28T10:00:00.000Z'),
    });

    const statusById = Object.fromEntries(
      timeline.steps.map((s) => [s.id, s.status]),
    );
    expect(statusById.merge).toBe('failed');
    expect(statusById.deploy).toBe('pending');
    expect(timeline.steps.find((s) => s.id === 'deploy')?.meta).toBeUndefined();
  });

  it('wires mouse click and Enter key on recent PR rows in LivePrStreamCard when SHOW_GITHUB_UI is false', async () => {
    const user = userEvent.setup();
    const prTask: KanbanTask = {
      id: 'PR-512',
      title: 'feat: live drill-down PR',
      description: 'Live PR description',
      stage: 'review_qa',
      priority: 'P1',
      altitude: 'MEDIUM',
      loopId: 'bJ12_be9kYk',
      insightSummary: 'Live PR insight',
      updatedAt: '2 分钟前',
      pipeline: {
        codingTaskId: 'PR-512',
        codingStatus: 'completed',
        branch: 'feat/live-512',
        prNumber: 512,
        prTitle: 'feat: live drill-down PR',
        prStatus: 'open',
        checks: [{ name: 'CI', status: 'passed', duration: '12s' }],
      },
    };
    const pr: GitHubPullRequest = {
      number: 512,
      title: 'feat: live drill-down PR',
      state: 'OPEN',
      isDraft: false,
      branch: 'feat/live-512',
      author: 'Clara',
      updatedAt: new Date().toISOString(),
      url: 'https://github.com/Clara-rgb-bit/sloop/pull/512',
    };

    const onSelectPrTask = vi.fn();
    const onInspectTask = vi.fn();

    render(
      <LivePrStreamCard
        prTasks={[prTask]}
        activePrTask={prTask}
        loopMap={new Map(SEED_LOOPS.map((l) => [l.id, l]))}
        githubPulls={[pr]}
        workflowRuns={[]}
        githubSource="live"
        showGitHubUi={false}
        onSelectPrTask={onSelectPrTask}
        onMergePr={vi.fn()}
        onInspectTask={onInspectTask}
      />,
    );

    const row = screen.getByTestId('github-pr-row-512');
    await user.click(row);
    expect(onSelectPrTask).toHaveBeenCalledWith('PR-512');
    expect(onInspectTask).toHaveBeenCalledWith(prTask);

    onSelectPrTask.mockClear();
    onInspectTask.mockClear();

    row.focus();
    await user.keyboard('{Enter}');
    expect(onSelectPrTask).toHaveBeenCalledWith('PR-512');
    expect(onInspectTask).toHaveBeenCalledWith(prTask);
  });

  it('resolves a live task for active temporary collaborators in OrchestrationHubCard and opens task detail drawer', async () => {
    const user = userEvent.setup();
    const liveDevTask: KanbanTask = {
      id: 'PR-777',
      title: 'feat: live collaborator task',
      description: 'Live PR owned by dev lead',
      stage: 'coding',
      priority: 'P1',
      altitude: 'MEDIUM',
      loopId: 'bJ12_be9kYk',
      insightSummary: 'Live task for dev lead',
      updatedAt: '刚刚',
      pipeline: {
        codingTaskId: 'PR-777',
        codingStatus: 'running',
        branch: 'feat/live-777',
        prNumber: 777,
        prTitle: 'feat: live collaborator task',
        prStatus: 'open',
        checks: [],
      },
    };

    const workflow = {
      ...deriveLiveWorkflowState({
        githubSource: 'live',
        pulls: [],
        workflowRuns: [],
        fallbackState: DEFAULT_WORKFLOW_STATE,
      }),
      stage: 'dev_dispatch' as const,
      lifecyclePhase: 'dispatch' as const,
    };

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

    const onOpenTaskDetail = vi.fn();

    render(
      <OrchestrationHubCard
        loops={SEED_LOOPS}
        tasks={[liveDevTask]}
        selectedLoopId="ALL"
        metrics={computeOverviewMetrics(SEED_LOOPS, [liveDevTask])}
        taskCountByLoop={new Map([['bJ12_be9kYk', 1]])}
        closureRate="0%"
        activePrTask={liveDevTask}
        githubPulls={[]}
        workflowRuns={[]}
        githubSource="live"
        workflowEngine={mockEngine}
        onSelectLoop={vi.fn()}
        onClearLoopFilter={vi.fn()}
        onOpenTaskDetail={onOpenTaskDetail}
      />,
    );

    // Select active temporary collaborator '研发工程师' (dispatchedByLoopId: bJ12_be9kYk)
    const devEngButtons = screen.getAllByRole('button', {
      name: /研发工程师/,
    });
    await user.click(devEngButtons[0]);
    const detailBtns = await screen.findAllByRole('button', {
      name: /查看.*详情/,
    });
    const drawerPrimaryBtn =
      detailBtns.find((btn) =>
        btn.classList.contains('office-drawer-primary-btn'),
      ) ?? detailBtns[0];
    await user.click(drawerPrimaryBtn);
    expect(onOpenTaskDetail).toHaveBeenCalledWith(liveDevTask);
  });

  it('scrolls #pr-stream into view when clicking a #PR chip in ActiveSprintCard', async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 601,
                title: 'feat: chip scroll verification',
                state: 'open',
                merged_at: null,
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/601',
                updated_at: new Date().toISOString(),
                head: {
                  ref: 'feat/chip-scroll-601',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'Clara' },
              },
            ]),
          );
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 1,
              open_issues_count: 1,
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

    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '实时同步',
      );
    });

    const sprintCard = document.getElementById('active-sprint')!;
    const prChip = within(sprintCard).getByRole('button', { name: /#601/ });
    await user.click(prChip);

    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
  });
});
