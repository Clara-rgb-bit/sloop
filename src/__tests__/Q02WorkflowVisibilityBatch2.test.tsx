import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { SEED_LOOPS } from '../data/seedData';
import type {
  GitHubCommitSummary,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { resolveLiveDeploymentReceipt } from '../utils/deployReceipt';
import { buildTaskStageTimeline } from '../utils/taskTimeline';

const LOOP_MAP = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

function makeWorkflowFixture(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    requirementId: 'PR-208',
    requirementTitle: '工作流可见性第二批优化',
    stage: 'deploy_release',
    stageIndex: 6,
    mode: 'live_github',
    lifecyclePhase: 'release',
    stageLabel: '自动合并与部署',
    activeDepartment: '运维发布部 · 总控统筹',
    activeRoles: ['nOMWV1Hacco'],
    activeOwners: [
      {
        loopId: 'nOMWV1Hacco',
        name: 'Clara',
        department: '总控统筹',
        roleTitle: '个人秘书',
      },
    ],
    activeTaskSummary: '最新改动已上线生效',
    broadcast: '最新改动已上线生效',
    updatedAt: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
    lastSyncedAt: new Date().toISOString(),
    prNumber: 208,
    runId: 9010,
    ciStatus: 'passing',
    source: 'live_github',
    recentCommit: {
      shortSha: 'a1b2c3d',
      message: 'feat(dashboard): workflow visibility batch 2 (#208)',
      author: 'google-labs-stitch[bot]',
      date: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
    },
    queuedTasks: [],
    ...overrides,
  };
}

describe('Q-02 Batch 2: Recent-5 PR Chinese CI badges & one-line failure summary', () => {
  it('renders Chinese CI status badges (通过 / 验证中 / 失败) and a sanitized one-line failure summary without raw branches, URLs, or bot usernames', () => {
    const nowIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const pulls: GitHubPullRequest[] = [
      {
        number: 208,
        title: 'feat(ui): workflow visibility batch 2 by google-labs-stitch[bot]',
        state: 'OPEN',
        isDraft: false,
        branch: 'stitch/q02-workflow-visibility-batch2-secret',
        headSha: 'sha208',
        author: 'google-labs-stitch[bot]',
        updatedAt: nowIso,
        url: 'https://github.com/Clara-rgb-bit/sloop/pull/208',
        ciStatus: 'failed',
        failureSummary: {
          checkName: 'Typecheck, Lint, Test & Build',
          stepName: 'Run unit tests',
          summary:
            'Bearer ghp_1234567890abcdef1234 failed at https://github.com/Clara-rgb-bit/sloop/runs/1',
          source: 'annotation',
        },
      },
      {
        number: 207,
        title: 'chore(ci): verify smoke pipeline',
        state: 'OPEN',
        isDraft: false,
        branch: 'stitch/smoke-running-207',
        headSha: 'sha207',
        author: 'google-labs-stitch[bot]',
        updatedAt: nowIso,
        url: 'https://github.com/Clara-rgb-bit/sloop/pull/207',
      },
      {
        number: 206,
        title: 'feat(dashboard): add Pre-PR active task row',
        state: 'MERGED',
        isDraft: false,
        branch: 'stitch/q01-batch1-206',
        headSha: 'sha206',
        author: 'google-labs-stitch[bot]',
        updatedAt: nowIso,
        mergedAt: nowIso,
        url: 'https://github.com/Clara-rgb-bit/sloop/pull/206',
      },
    ];

    const workflowRuns: GitHubWorkflowRun[] = [
      {
        id: 1002,
        name: 'CI',
        status: 'in_progress',
        conclusion: 'in_progress',
        branch: 'stitch/smoke-running-207',
        headSha: 'sha207',
        updatedAt: nowIso,
        url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/1002',
      },
    ];

    render(
      <LivePrStreamCard
        prTasks={[]}
        activePrTask={null}
        loopMap={LOOP_MAP}
        githubPulls={pulls}
        workflowRuns={workflowRuns}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const prList = screen.getByTestId('github-live-pr-list');
    expect(screen.getByTestId('github-pr-ci-badge-208')).toHaveTextContent('失败');
    expect(screen.getByTestId('github-pr-ci-badge-207')).toHaveTextContent('验证中');
    expect(screen.getByTestId('github-pr-ci-badge-206')).toHaveTextContent('通过');

    const failureSummary = screen.getByTestId('github-pr-failure-summary-208');
    expect(failureSummary).toHaveTextContent('Typecheck, Lint, Test & Build');
    expect(failureSummary).toHaveTextContent('Run unit tests');
    expect(failureSummary.textContent).not.toContain('ghp_1234567890abcdef1234');
    expect(failureSummary.textContent).not.toContain('github.com');

    // Privacy & SHOW_GITHUB_UI = false guarantees
    expect(prList.textContent).not.toContain('stitch/');
    expect(prList.textContent).not.toContain('google-labs-stitch[bot]');
    expect(within(prList).queryByRole('link')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('github-pr-failure-summary-207'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('github-pr-failure-summary-206'),
    ).not.toBeInTheDocument();
  });
});

describe('Q-02 Batch 2: TaskDetailDrawer 6-step per-task lifecycle timeline', () => {
  it('renders 6 steps (接单 → 研发 → PR → 验证 → 合入 → 上线) with failed verify highlight and real duration without fabricating timestamps for pending steps', () => {
    const failedTask: KanbanTask = {
      id: 'PR-208',
      title: '修复 CI 失败项并完善时间线',
      description: '验证失败时的六步时间线展示',
      stage: 'review_qa',
      priority: 'P1',
      altitude: 'MEDIUM',
      loopId: 'bJ12_be9kYk',
      insightSummary: '实时 PR #208',
      updatedAt: '4 分钟前',
      pipeline: {
        codingTaskId: 'GH-PR-208',
        codingStatus: 'failed',
        branch: 'stitch/q02-test',
        prNumber: 208,
        prTitle: '修复 CI 失败项',
        prStatus: 'changes_requested',
        checks: [
          {
            name: 'Typecheck, Lint, Test & Build',
            status: 'failed',
            duration: '38s',
            failureSummary: {
              checkName: 'Typecheck, Lint, Test & Build',
              summary: 'Assertion failed in Q02 test',
              source: 'annotation',
            },
          },
        ],
      },
    };

    render(
      <TaskDetailDrawer
        task={failedTask}
        loop={LOOP_MAP.get('bJ12_be9kYk')}
        githubSource="live"
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );

    const timeline = screen.getByTestId('drawer-stage-timeline');
    expect(timeline).toHaveTextContent('接单');
    expect(timeline).toHaveTextContent('研发');
    expect(timeline).toHaveTextContent('PR');
    expect(timeline).toHaveTextContent('验证');
    expect(timeline).toHaveTextContent('合入');
    expect(timeline).toHaveTextContent('上线');

    expect(screen.getByTestId('timeline-step-intake')).toHaveAttribute(
      'data-status',
      'completed',
    );
    expect(screen.getByTestId('timeline-step-coding')).toHaveAttribute(
      'data-status',
      'completed',
    );
    expect(screen.getByTestId('timeline-step-pr')).toHaveAttribute(
      'data-status',
      'completed',
    );
    expect(screen.getByTestId('timeline-step-verify')).toHaveAttribute(
      'data-status',
      'failed',
    );
    expect(screen.getByTestId('timeline-step-meta-verify')).toHaveTextContent(
      '38s',
    );
    expect(screen.getByTestId('timeline-step-merge')).toHaveAttribute(
      'data-status',
      'pending',
    );
    expect(screen.getByTestId('timeline-step-deploy')).toHaveAttribute(
      'data-status',
      'pending',
    );
    // Pending steps must NOT have fabricated timestamps
    expect(
      screen.queryByTestId('timeline-step-meta-merge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-step-meta-deploy'),
    ).not.toBeInTheDocument();
  });

  it('marks all 6 steps completed for a merged & deployed PR and attaches real mergedAt / deploy commit times', () => {
    const now = Date.parse('2026-12-28T08:00:00Z');
    const mergedTask: KanbanTask = {
      id: 'PR-206',
      title: '主看板工作流可见性优化',
      description: '已合入并上线',
      stage: 'done',
      priority: 'P1',
      altitude: 'HIGH',
      loopId: 'bJ12_be9kYk',
      insightSummary: '已合入',
      updatedAt: '10 分钟前',
      pipeline: {
        codingTaskId: 'GH-PR-206',
        codingStatus: 'completed',
        branch: 'stitch/q01-206',
        prNumber: 206,
        prStatus: 'merged',
        checks: [{ name: 'CI', status: 'passed', duration: '1m 12s' }],
      },
    };
    const pull: GitHubPullRequest = {
      number: 206,
      title: '主看板工作流可见性优化',
      state: 'MERGED',
      isDraft: false,
      branch: 'stitch/q01-206',
      author: 'ai-office',
      updatedAt: '2026-12-28T07:50:00Z',
      mergedAt: '2026-12-28T07:50:00Z',
      url: 'https://github.com/Clara-rgb-bit/sloop/pull/206',
    };
    const workflow = makeWorkflowFixture({
      stage: 'deploy_release',
      recentCommit: {
        shortSha: '384bcaa',
        message: 'feat(dashboard): batch 1 (#206)',
        author: 'ai-office',
        date: '2026-12-28T07:55:00Z',
      },
    });

    const timeline = buildTaskStageTimeline(mergedTask, {
      workflow,
      githubPull: pull,
      githubSource: 'live',
      now,
    });

    expect(timeline.completedCount).toBe(6);
    expect(timeline.steps.every((s) => s.status === 'completed')).toBe(true);
    expect(timeline.steps.find((s) => s.id === 'merge')?.meta).toBe('10 分钟前');
    expect(timeline.steps.find((s) => s.id === 'deploy')?.meta).toBe('5 分钟前');
  });

  it('does not fabricate timestamps when task is a local draft in discovery stage without timestamps', () => {
    const draftTask: KanbanTask = {
      id: 'DRAFT-1',
      title: '本地草稿任务',
      description: '草稿说明',
      stage: 'discovery',
      priority: 'P2',
      altitude: 'LOW',
      loopId: 'yEfP99g5IZw',
      insightSummary: '本地草稿',
      updatedAt: '未知时间',
      isLocalDraft: true,
    };

    const timeline = buildTaskStageTimeline(draftTask);
    expect(timeline.completedCount).toBe(0);
    expect(timeline.steps[0]?.status).toBe('current');
    expect(timeline.steps.slice(1).every((s) => s.status === 'pending')).toBe(
      true,
    );
    expect(timeline.steps.every((s) => s.meta === undefined)).toBe(true);
    expect(timeline.elapsedSummary).toBeUndefined();
  });
});

describe('Q-02 Batch 2: Live deployment receipt (最新改动已上线生效)', () => {
  it('resolves "最新改动已上线生效" with shortSha and relative deploy time without bot logins', () => {
    const now = Date.parse('2026-12-28T08:00:00Z');
    const workflow = makeWorkflowFixture({
      stage: 'deploy_release',
      recentCommit: {
        shortSha: '384bcaa',
        message: 'feat: batch 1 by google-labs-stitch[bot]',
        author: 'google-labs-stitch[bot]',
        date: '2026-12-28T07:45:00Z',
      },
    });

    const receipt = resolveLiveDeploymentReceipt({ workflow, now });
    expect(receipt).not.toBeNull();
    expect(receipt?.label).toBe('最新改动已上线生效');
    expect(receipt?.versionTag).toBe('384bcaa');
    expect(receipt?.timeLabel).toBe('15 分钟前');
    expect(receipt?.tooltip).not.toContain('google-labs-stitch[bot]');
    expect(receipt?.tooltip).not.toContain('github.com');
  });

  it('resolves from latestCommit + merged PR when workflow.recentCommit is null', () => {
    const now = Date.parse('2026-12-28T08:00:00Z');
    const latestCommit: GitHubCommitSummary = {
      sha: 'deadbeef1234567890',
      shortSha: 'deadbee',
      message: 'feat: merged release',
      author: 'Clara',
      date: '2026-12-28T07:52:00Z',
      url: 'https://github.com/Clara-rgb-bit/sloop/commit/deadbeef',
    };
    const mergedPull: GitHubPullRequest = {
      number: 206,
      title: 'feat: merged release',
      state: 'MERGED',
      isDraft: false,
      branch: 'stitch/release',
      author: 'ai-office',
      updatedAt: '2026-12-28T07:52:00Z',
      mergedAt: '2026-12-28T07:52:00Z',
      url: 'https://github.com/Clara-rgb-bit/sloop/pull/206',
    };

    const receipt = resolveLiveDeploymentReceipt({
      workflow: makeWorkflowFixture({
        stage: 'dev_dispatch',
        lifecyclePhase: 'dispatch',
        recentCommit: null,
      }),
      latestCommit,
      githubPulls: [mergedPull],
      now,
    });

    expect(receipt?.label).toBe('最新改动已上线生效');
    expect(receipt?.versionTag).toBe('deadbee');
    expect(receipt?.timeLabel).toBe('8 分钟前');
  });

  it('returns null when there is no deployed commit, no merged PR, and workflow is not in deploy_release', () => {
    const receipt = resolveLiveDeploymentReceipt({
      workflow: makeWorkflowFixture({
        stage: 'pm_analysis',
        lifecyclePhase: 'intake',
        recentCommit: null,
      }),
      latestCommit: null,
      githubPulls: [],
    });

    expect(receipt).toBeNull();
  });
});
