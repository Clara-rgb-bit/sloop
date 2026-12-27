import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CI_FAILURE_FALLBACK_SUMMARY } from '../../shared/ciFailureSummary';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { SHOW_GITHUB_UI } from '../config/features';
import type { KanbanTask, LoopAgent } from '../types/stitch';

const SAMPLE_LOOP: LoopAgent = {
  id: 'bJ12_be9kYk',
  name: '研发主管',
  shortName: '研发',
  roleGroup: 'management',
  responsibility: '负责架构设计、功能开发与 CI/CD 质量保障',
  autonomyLevel: 'SUBMIT_ASSETS',
  healthScore: 3,
  active: true,
  accentColor: 'cyan',
  metrics: [],
};

function makeFailedPrTask(
  failureSummary?: {
    checkName?: string;
    stepName?: string;
    summary: string;
    source?: 'check_output' | 'annotation' | 'workflow_job';
  } | null,
): KanbanTask {
  return {
    id: 'PR-312',
    title: 'feat(ci): display concise failure summaries',
    description: '在 PR 实时流与任务详情抽屉中展示脱敏后的 CI 失败摘要。',
    stage: 'review_qa',
    priority: 'P0',
    altitude: 'MEDIUM',
    loopId: SAMPLE_LOOP.id,
    insightSummary: 'CI 检查未通过，需定位失败步骤并修复。',
    updatedAt: '2 分钟前',
    pipeline: {
      codingTaskId: 'GH-PR-312',
      codingStatus: 'failed',
      branch: 'stitch/ci-failure-summaries',
      prNumber: 312,
      prTitle: 'feat(ci): display concise failure summaries',
      prUrl: 'https://github.com/Clara-rgb-bit/sloop/pull/312',
      prStatus: 'changes_requested',
      checks: [
        {
          name: 'CI',
          status: 'failed',
          duration: '2 分钟前',
          failureSummary,
        },
        {
          name: 'PM Acceptance Gates',
          status: 'passed',
          duration: '2 分钟前',
        },
      ],
    },
  };
}

function assertZeroGitHubExposure(container: HTMLElement): void {
  const anchors = Array.from(container.querySelectorAll('a'));
  const githubAnchors = anchors.filter((a) =>
    (a.getAttribute('href') ?? '').toLowerCase().includes('github.com'),
  );
  expect(githubAnchors).toEqual([]);

  const text = container.textContent ?? '';
  expect(text).not.toMatch(/github\.com/i);
  expect(text).not.toMatch(/Clara-rgb-bit\/sloop/i);

  const elements = Array.from(
    container.querySelectorAll('[href], [title], [aria-label]'),
  );
  for (const el of elements) {
    for (const attr of ['href', 'title', 'aria-label']) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      expect(val).not.toMatch(/github\.com/i);
      expect(val).not.toMatch(/Clara-rgb-bit\/sloop/i);
    }
  }
}

describe('CI failure summary UI (LivePrStreamCard & TaskDetailDrawer)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a compact expandable 1-line CI failure snippet in LivePrStreamCard and keeps SHOW_GITHUB_UI = false neutral', async () => {
    expect(SHOW_GITHUB_UI).toBe(false);
    const user = userEvent.setup();
    const task = makeFailedPrTask({
      checkName: 'Typecheck, Lint, Test & Build',
      stepName: 'Run unit tests',
      summary:
        'Vitest failed in Clara-rgb-bit/sloop (https://github.com/Clara-rgb-bit/sloop/runs/1): Expected 200, received 500 with Bearer secret_abc123456',
      source: 'annotation',
    });

    const { container } = render(
      <LivePrStreamCard
        prTasks={[task]}
        activePrTask={task}
        loopMap={new Map([[SAMPLE_LOOP.id, SAMPLE_LOOP]])}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const pill = screen.getByTestId('pr-ci-failure-pill');
    expect(pill).toHaveAttribute('aria-expanded', 'false');
    const snippet = screen.getByTestId('pr-ci-failure-snippet');
    expect(snippet.textContent).toContain('Typecheck, Lint, Test & Build');
    expect(snippet.textContent).toContain('Run unit tests');
    expect(snippet.textContent).toContain('Expected 200, received 500');
    expect(snippet.textContent).not.toContain('secret_abc123456');

    assertZeroGitHubExposure(container);

    await user.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'true');
    expect(pill.className).toContain('is-expanded');

    await user.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders graceful fallback text in LivePrStreamCard when no detailed failure summary is returned', () => {
    const task = makeFailedPrTask(null);

    render(
      <LivePrStreamCard
        prTasks={[task]}
        activePrTask={task}
        loopMap={new Map([[SAMPLE_LOOP.id, SAMPLE_LOOP]])}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const snippet = screen.getByTestId('pr-ci-failure-snippet');
    expect(snippet.textContent).toContain('CI');
    expect(snippet.textContent).toContain(CI_FAILURE_FALLBACK_SUMMARY);
  });

  it('renders readable CI failure block with one-click Copy button and copied feedback in TaskDetailDrawer', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const task = makeFailedPrTask({
      checkName: 'Typecheck, Lint, Test & Build',
      stepName: 'Lint',
      summary:
        'ESLint error at src/App.tsx:42 (https://github.com/Clara-rgb-bit/sloop/pull/312) ghp_neverleaktoken12345',
      source: 'check_output',
    });

    const { container } = render(
      <TaskDetailDrawer
        task={task}
        loop={SAMPLE_LOOP}
        githubSource="live"
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );

    const summaryBlock = screen.getByTestId('drawer-ci-failure-summary');
    expect(summaryBlock).toHaveTextContent('Typecheck, Lint, Test & Build');
    expect(summaryBlock).toHaveTextContent('步骤: Lint');
    expect(summaryBlock).toHaveTextContent('ESLint error at src/App.tsx:42');
    expect(summaryBlock).not.toHaveTextContent('ghp_neverleaktoken12345');

    assertZeroGitHubExposure(container);

    const copyBtn = screen.getByTestId('drawer-copy-ci-failure-btn');
    expect(copyBtn).toHaveTextContent('复制摘要');

    await user.click(copyBtn);
    await waitFor(() => {
      expect(copyBtn).toHaveTextContent('已复制');
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    const copiedText = writeTextMock.mock.calls[0][0] as string;
    expect(copiedText).toContain('Typecheck, Lint, Test & Build');
    expect(copiedText).toContain('失败步骤: Lint');
    expect(copiedText).toContain('ESLint error at src/App.tsx:42');
    expect(copiedText).not.toMatch(/github\.com/i);
    expect(copiedText).not.toMatch(/Clara-rgb-bit\/sloop/i);
    expect(copiedText).not.toContain('ghp_neverleaktoken12345');
  });

  it('shows graceful fallback text and handles clipboard copy failure in TaskDetailDrawer', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')),
      },
    });

    const task = makeFailedPrTask(undefined);

    const { container } = render(
      <TaskDetailDrawer
        task={task}
        loop={SAMPLE_LOOP}
        githubSource="live"
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );

    const summaryBlock = screen.getByTestId('drawer-ci-failure-summary');
    expect(summaryBlock).toHaveTextContent(CI_FAILURE_FALLBACK_SUMMARY);
    assertZeroGitHubExposure(container);

    const copyBtn = screen.getByTestId('drawer-copy-ci-failure-btn');
    await user.click(copyBtn);
    await waitFor(() => {
      expect(copyBtn).toHaveTextContent('复制失败');
    });
  });
});
