import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { QUICK_LINKS } from '../data/quickLinks';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';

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
            number: 88,
            title: 'feat(github): wire live public PR stream',
            state: 'open',
            merged_at: null,
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/88',
            updated_at: new Date().toISOString(),
            head: { ref: 'stitch/live-github-pr-88' },
            user: { login: 'Clara-rgb-bit' },
          },
          {
            number: 87,
            title: 'fix(ci): harden GitHub Pages deploy workflow',
            state: 'closed',
            merged_at: new Date().toISOString(),
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/87',
            updated_at: new Date().toISOString(),
            head: { ref: 'stitch/pages-workflow' },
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
              id: 5001,
              name: 'CI',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              updated_at: new Date().toISOString(),
              html_url:
                'https://github.com/Clara-rgb-bit/sloop/actions/runs/5001',
            },
            {
              id: 5002,
              name: 'Deploy to GitHub Pages',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              updated_at: new Date().toISOString(),
              html_url:
                'https://github.com/Clara-rgb-bit/sloop/actions/runs/5002',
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
          stargazers_count: 19,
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
            sha: 'deadbeef1234567890abcdef1234567890abcdef',
            html_url:
              'https://github.com/Clara-rgb-bit/sloop/commit/deadbeef1234567890abcdef1234567890abcdef',
            commit: {
              message: 'feat(live): sync real GitHub telemetry on dashboard',
              author: {
                name: 'Clara',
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

describe('GitHub Live Data & Quick Links UI Integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  it('renders live GitHub PRs, Actions CI runs, latest commit, and GitHub 实时同步 badge on success', async () => {
    vi.stubGlobal('fetch', createLiveFetchMock());

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        'GitHub 实时同步',
      );
    });

    // Latest commit strip
    const commitStrip = screen.getByTestId('github-latest-commit');
    expect(commitStrip).toHaveTextContent('deadbee');
    expect(commitStrip).toHaveTextContent(
      'feat(live): sync real GitHub telemetry on dashboard',
    );

    // Live PR stream list inside LivePrStreamCard
    const prList = screen.getByTestId('github-live-pr-list');
    expect(prList).toHaveTextContent('#88');
    expect(prList).toHaveTextContent('OPEN');
    expect(prList).toHaveTextContent('stitch/live-github-pr-88');
    expect(prList).toHaveTextContent('#87');
    expect(prList).toHaveTextContent('MERGED');

    const prLink = within(prList).getByRole('link', {
      name: /在 GitHub 打开 PR #88/,
    });
    expect(prLink).toHaveAttribute(
      'href',
      'https://github.com/Clara-rgb-bit/sloop/pull/88',
    );
    expect(prLink).toHaveAttribute('rel', 'noopener noreferrer');

    // GitHub Actions CI telemetry inside SecurityGatewayCard
    const ciTelemetry = screen.getByTestId('github-ci-telemetry');
    expect(ciTelemetry).toHaveTextContent('CI');
    expect(ciTelemetry).toHaveTextContent('Deploy to GitHub Pages');
    expect(ciTelemetry).toHaveTextContent('LIVE');
  });

  it('shows 本地演示模式 badge on HTTP 403 rate limit and allows manual refresh recovery', async () => {
    const user = userEvent.setup();
    const rateLimitedFetch = vi.fn(() =>
      Promise.resolve(jsonResponse({ message: 'rate limit exceeded' }, 403)),
    );
    vi.stubGlobal('fetch', rateLimitedFetch);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        '本地演示模式 · 已限流',
      );
    });

    // Swap fetch to succeed and click manual refresh button
    const recoveredFetch = createLiveFetchMock();
    vi.stubGlobal('fetch', recoveredFetch);

    await user.click(screen.getByTestId('github-refresh-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('github-data-source-badge')).toHaveTextContent(
        'GitHub 实时同步',
      );
    });
    expect(recoveredFetch).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId('github-live-pr-list')).toHaveTextContent('#88');
  });

  it('renders all 4 quick external links with rel="noopener noreferrer" in TopNavbar and ⌘K CommandPalette', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', createLiveFetchMock());

    render(<App />);

    // Verify quick links in TopNavbar
    const navQuickGroup = screen.getByRole('group', { name: '常用入口链接' });
    for (const link of QUICK_LINKS) {
      const anchor = within(navQuickGroup).getByRole('link', {
        name: link.label,
      });
      expect(anchor).toHaveAttribute('href', link.url);
      expect(anchor).toHaveAttribute('target', '_blank');
      expect(anchor).toHaveAttribute('rel', 'noopener noreferrer');
    }

    // Open CommandPalette and verify all 4 quick links exist there too
    await user.keyboard('{Control>}k{/Control}');
    const palette = screen.getByRole('dialog', { name: '快速命令面板' });

    for (const link of QUICK_LINKS) {
      const option = within(palette).getByRole('option', {
        name: new RegExp(link.label),
      });
      expect(option).toHaveAttribute('href', link.url);
      expect(option).toHaveAttribute('target', '_blank');
      expect(option).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });
});
