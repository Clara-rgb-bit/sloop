import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoCopy,
  sanitizeDemoIdentity,
} from '../config/features';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import { DISPATCH_TOKEN_STORAGE_KEY } from '../components/CreateTaskModal';
import { deriveLiveTasksFromGitHubAndWorkflow } from '../utils/liveTasks';
import { buildTaskDispatchTemplate } from '../utils/storage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createLiveFetchMock() {
  return vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === GITHUB_PULLS_URL) {
      return Promise.resolve(
        jsonResponse([
          {
            number: 210,
            title: 'feat(demo): polish virtual office HUD',
            state: 'open',
            merged_at: null,
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/210',
            updated_at: new Date().toISOString(),
            head: {
              ref: 'stitch/demo-polish-210',
              repo: { full_name: 'Clara-rgb-bit/sloop' },
            },
            user: { login: 'google-labs-stitch[bot]' },
          },
        ]),
      );
    }
    if (url === GITHUB_ACTIONS_RUNS_URL) {
      return Promise.resolve(
        jsonResponse({
          workflow_runs: [
            {
              id: 8801,
              name: 'CI',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              event: 'push',
              head_repository: { full_name: 'Clara-rgb-bit/sloop' },
              actor: { login: 'github-actions[bot]' },
              updated_at: new Date().toISOString(),
              html_url:
                'https://github.com/Clara-rgb-bit/sloop/actions/runs/8801',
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
          stargazers_count: 42,
          open_issues_count: 1,
          pushed_at: new Date().toISOString(),
          html_url: 'https://github.com/Clara-rgb-bit/sloop',
        }),
      );
    }
    if (url === GITHUB_COMMITS_URL) {
      return Promise.resolve(
        jsonResponse([
          {
            sha: 'abcdef1234567890abcdef1234567890abcdef12',
            html_url:
              'https://github.com/Clara-rgb-bit/sloop/commit/abcdef1234567890abcdef1234567890abcdef12',
            commit: {
              message: 'chore: update virtual office telemetry',
              author: {
                name: 'google-labs-stitch[bot]',
                date: new Date().toISOString(),
              },
            },
            author: { login: 'google-labs-stitch[bot]' },
          },
        ]),
      );
    }
    return Promise.resolve(jsonResponse({}, 404));
  });
}

function assertZeroGitHubExposure(container: HTMLElement): void {
  const anchors = Array.from(container.querySelectorAll('a'));
  const githubAnchors = anchors.filter((a) =>
    (a.getAttribute('href') ?? '').toLowerCase().includes('github.com'),
  );
  expect(githubAnchors).toEqual([]);

  const visibleText = container.textContent ?? '';
  expect(visibleText).not.toMatch(/Clara-rgb-bit\/sloop/i);
  expect(visibleText).not.toMatch(/github\.com/i);
  expect(visibleText).not.toMatch(/google-labs-stitch/i);
  expect(visibleText).not.toMatch(/\[bot\]/i);
  expect(visibleText).not.toContain('解锁真实派发');

  const elementsWithAttrs = Array.from(
    container.querySelectorAll('[href], [title], [aria-label]'),
  );
  for (const el of elementsWithAttrs) {
    for (const attr of ['href', 'title', 'aria-label']) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      expect(value).not.toMatch(/Clara-rgb-bit\/sloop/i);
      expect(value).not.toMatch(/github\.com/i);
      expect(value).not.toMatch(/google-labs-stitch/i);
      expect(value).not.toMatch(/\[bot\]/i);
      expect(value).not.toContain('解锁真实派发');
    }
  }
}

describe('SHOW_GITHUB_UI feature flag regression guard', () => {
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

  it('defaults SHOW_GITHUB_UI to false', () => {
    expect(SHOW_GITHUB_UI).toBe(false);
  });

  it('masks google-labs-stitch[bot], github-actions[bot], dependabot[bot], generic [bot] logins, and repo/owner handles in sanitizeDemoIdentity when SHOW_GITHUB_UI is false', () => {
    expect(sanitizeDemoIdentity('google-labs-stitch[bot]')).toBe('AI Office');
    expect(sanitizeDemoIdentity('GOOGLE-LABS-STITCH[BOT]')).toBe('AI Office');
    expect(sanitizeDemoIdentity('app/google-labs-stitch')).toBe('AI Office');
    expect(sanitizeDemoIdentity('google-labs-stitch')).toBe('AI Office');
    expect(sanitizeDemoIdentity('github-actions[bot]')).toBe('自动流水线');
    expect(sanitizeDemoIdentity('app/github-actions[bot]')).toBe('自动流水线');
    expect(sanitizeDemoIdentity('dependabot[bot]')).toBe('依赖助手');
    expect(sanitizeDemoIdentity('renovate[bot]')).toBe('renovate');
    expect(sanitizeDemoIdentity('Clara-rgb-bit/sloop')).toBe('AI Office');
    expect(sanitizeDemoIdentity('Clara-rgb-bit')).toBe('Clara');
    expect(
      sanitizeDemoIdentity(
        'PR by google-labs-stitch[bot] on Clara-rgb-bit/sloop (CI: github-actions[bot])',
      ),
    ).toBe('PR by AI Office on AI Office (CI: 自动流水线)');
  });

  it('exposes zero github.com links, zero Clara-rgb-bit/sloop slugs, and zero real-dispatch unlock UI across navbar, cards, stage HUD, footer, TaskDetailDrawer, and CreateTaskModal', async () => {
    // Even if a stale dispatch token exists in sessionStorage, real-dispatch UI must stay hidden when SHOW_GITHUB_UI is false
    window.sessionStorage.setItem(DISPATCH_TOKEN_STORAGE_KEY, 'stale-token');
    vi.stubGlobal('fetch', createLiveFetchMock());
    const user = userEvent.setup();

    const { container } = render(<App />);

    // Live background sync still operates normally and populates dashboard telemetry
    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '实时同步',
      );
    });
    expect(screen.getByTestId('github-live-pr-list')).toHaveTextContent('#210');
    expect(screen.getByTestId('github-ci-telemetry')).toHaveTextContent('LIVE');

    // Main dashboard (navbar, hero, 3D stage HUD, PR stream, sprint, radar, gateway, footer)
    assertZeroGitHubExposure(container);

    // Open TaskDetailDrawer for live PR #210 and verify zero GitHub links/exposure inside drawer
    await user.click(
      screen.getByRole('button', {
        name: /feat\(demo\): polish virtual office HUD/,
      }),
    );
    const detailDrawer = await screen.findByRole('dialog');
    assertZeroGitHubExposure(detailDrawer);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open CreateTaskModal and verify unlock / GitHub Issue dispatch controls are hidden
    await user.click(screen.getByRole('button', { name: '+ 新建研发任务' }));
    const createModal = await screen.findByRole('dialog');
    expect(
      within(createModal).queryByTestId('dispatch-unlock-toggle-btn'),
    ).not.toBeInTheDocument();
    expect(
      within(createModal).queryByTestId('dispatch-mode-bar'),
    ).not.toBeInTheDocument();
    expect(
      within(createModal).getByTestId('create-modal-submit-btn'),
    ).toHaveTextContent('创建任务');
    assertZeroGitHubExposure(createModal);
  });

  it('hides branch rows, GH-PR/GH-RUN prefixes, GitHub wording, and internal storage keys in TaskDetailDrawer and buildTaskDispatchTemplate when SHOW_GITHUB_UI is false', () => {
    expect(sanitizeDemoCopy('存储键 sloop_dashboard_tasks_v3 与 GitHub Actions')).not.toContain(
      'sloop_dashboard_tasks_v3',
    );
    expect(sanitizeDemoCopy('存储键 sloop_dashboard_tasks_v3 与 GitHub Actions')).not.toMatch(
      /GitHub/i,
    );

    // Live PR and Workflow Run tasks emit neutral PR-*/RUN-* codingTaskId and omit raw branch names
    const liveTasks = deriveLiveTasksFromGitHubAndWorkflow({
      githubSnapshot: {
        repo: {
          fullName: 'Clara-rgb-bit/sloop',
          defaultBranch: 'main',
          stargazersCount: 1,
          openIssuesCount: 0,
          pushedAt: new Date().toISOString(),
          htmlUrl: 'https://github.com/Clara-rgb-bit/sloop',
        },
        pulls: [
          {
            number: 305,
            title: 'feat(demo): unify branding',
            state: 'OPEN',
            isDraft: false,
            branch: 'stitch/internal-branch-305',
            author: 'google-labs-stitch[bot]',
            updatedAt: new Date().toISOString(),
            url: 'https://github.com/Clara-rgb-bit/sloop/pull/305',
          },
        ],
        workflowRuns: [
          {
            id: 9901,
            name: 'CI',
            status: 'in_progress',
            conclusion: 'in_progress',
            branch: 'stitch/run-only-branch-9901',
            updatedAt: new Date().toISOString(),
            url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9901',
          },
        ],
        latestCommit: null,
        fetchedAt: Date.now(),
      },
    });
    const prTask = liveTasks.find((t) => t.id === 'PR-305');
    const runTask = liveTasks.find((t) => t.id === 'RUN-9901');
    expect(prTask?.pipeline?.codingTaskId).toBe('PR-305');
    expect(prTask?.description).not.toContain('stitch/internal-branch-305');
    expect(prTask?.insightSummary).not.toContain('stitch/internal-branch-305');
    expect(runTask?.pipeline?.codingTaskId).toBe('RUN-9901');
    expect(runTask?.title).not.toContain('stitch/internal-branch-305');
    expect(runTask?.description).not.toContain('stitch/internal-branch-305');

    // TaskDetailDrawer hides branch rows and neutralizes seed tasks SL-412, SL-414, SL-415
    const targets = [
      prTask!,
      ...SEED_TASKS.filter((t) => ['SL-412', 'SL-414', 'SL-415'].includes(t.id)),
    ];
    for (const task of targets) {
      const loop = SEED_LOOPS.find((l) => l.id === task.loopId);
      const { container, unmount } = render(
        <TaskDetailDrawer
          task={task}
          loop={loop}
          onClose={vi.fn()}
          onMoveStage={vi.fn()}
          onMergePr={vi.fn()}
        />,
      );
      const text = container.textContent ?? '';
      expect(container.querySelector('.detail-branch-row')).toBeNull();
      expect(text).not.toContain('stitch/');
      expect(text).not.toContain('GH-PR-');
      expect(text).not.toContain('GH-RUN-');
      expect(text).not.toMatch(/GitHub/i);
      expect(text).not.toContain('sloop_dashboard_tasks_v3');
      unmount();
    }

    // buildTaskDispatchTemplate hides internal loop.id in demo mode and restores it when showGitHubUi is true
    const clara = SEED_LOOPS.find((l) => l.id === 'nOMWV1Hacco')!;
    const draftTask = {
      id: 'DRAFT-1',
      title: '演示草稿',
      description: '验证模板中立性',
      priority: 'P1' as const,
      altitude: 'MEDIUM' as const,
      stage: 'discovery' as const,
      loopId: clara.id,
    };
    const demoTemplate = buildTaskDispatchTemplate(draftTask, clara, false);
    expect(demoTemplate).toContain(`- **归属角色**: ${clara.name}`);
    expect(demoTemplate).not.toContain(clara.id);

    const internalTemplate = buildTaskDispatchTemplate(draftTask, clara, true);
    expect(internalTemplate).toContain(
      `- **归属角色**: ${clara.name} (${clara.id})`,
    );
  });
});
