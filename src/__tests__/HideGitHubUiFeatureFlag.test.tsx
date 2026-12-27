import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { SHOW_GITHUB_UI } from '../config/features';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';
import { DISPATCH_TOKEN_STORAGE_KEY } from '../components/CreateTaskModal';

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
            head: { ref: 'stitch/demo-polish-210' },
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
              id: 8801,
              name: 'CI',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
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
                name: 'Clara-rgb-bit',
                date: new Date().toISOString(),
              },
            },
            author: { login: 'Clara-rgb-bit' },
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
});
