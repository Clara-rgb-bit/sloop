import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearGitHubCache,
  DEMO_GITHUB_SNAPSHOT,
  fetchGitHubLiveSnapshot,
  formatRelativeTime,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_CACHE_KEY,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  selectFeaturedWorkflowRuns,
} from '../services/github';

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockGitHubApiSuccess() {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url === GITHUB_PULLS_URL) {
      return Promise.resolve(
        createJsonResponse([
          {
            number: 42,
            title: 'feat: integrate live GitHub REST API',
            state: 'open',
            merged_at: null,
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/42',
            updated_at: '2026-12-21T20:00:00Z',
            head: { ref: 'stitch/github-live-data' },
            user: { login: 'Clara-rgb-bit' },
          },
          {
            number: 41,
            title: 'chore: deploy bento showcase',
            state: 'closed',
            merged_at: '2026-12-21T18:00:00Z',
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/41',
            updated_at: '2026-12-21T18:00:00Z',
            head: { ref: 'stitch/bento-v3' },
            user: { login: 'Clara-rgb-bit' },
          },
          {
            number: 40,
            title: 'wip: abandoned prototype',
            state: 'closed',
            merged_at: null,
            draft: false,
            html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/40',
            updated_at: '2026-12-20T12:00:00Z',
            head: { ref: 'experiment/old' },
            user: { login: 'Clara-rgb-bit' },
          },
        ]),
      );
    }

    if (url === GITHUB_ACTIONS_RUNS_URL) {
      return Promise.resolve(
        createJsonResponse({
          workflow_runs: [
            {
              id: 1001,
              name: 'CI',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              updated_at: '2026-12-21T20:10:00Z',
              html_url:
                'https://github.com/Clara-rgb-bit/sloop/actions/runs/1001',
            },
            {
              id: 1002,
              name: 'Deploy to GitHub Pages',
              status: 'completed',
              conclusion: 'success',
              head_branch: 'main',
              updated_at: '2026-12-21T20:12:00Z',
              html_url:
                'https://github.com/Clara-rgb-bit/sloop/actions/runs/1002',
            },
          ],
        }),
      );
    }

    if (url === GITHUB_API_BASE) {
      return Promise.resolve(
        createJsonResponse({
          full_name: 'Clara-rgb-bit/sloop',
          default_branch: 'main',
          stargazers_count: 25,
          open_issues_count: 3,
          pushed_at: '2026-12-21T20:10:00Z',
          html_url: 'https://github.com/Clara-rgb-bit/sloop',
        }),
      );
    }

    if (url === GITHUB_COMMITS_URL) {
      return Promise.resolve(
        createJsonResponse([
          {
            sha: 'abc1234def5678901234567890abcdef12345678',
            html_url:
              'https://github.com/Clara-rgb-bit/sloop/commit/abc1234def5678901234567890abcdef12345678',
            commit: {
              message: 'feat(sync): add live GitHub data & quick links\n\nDetails',
              author: {
                name: 'Clara',
                date: '2026-12-21T20:08:00Z',
              },
            },
            author: { login: 'Clara-rgb-bit' },
          },
        ]),
      );
    }

    return Promise.resolve(createJsonResponse({ message: 'Not Found' }, 404));
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('GitHub REST API service (fetch, cache & graceful fallback)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  it('fetches and normalizes live PRs (OPEN/MERGED/CLOSED), workflow runs, repo info, and latest commit', async () => {
    const fetchMock = mockGitHubApiSuccess();

    const result = await fetchGitHubLiveSnapshot();

    expect(result.source).toBe('live');
    expect(result.fromCache).toBe(false);
    expect(result.reason).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);

    expect(result.data.repo.fullName).toBe('Clara-rgb-bit/sloop');
    expect(result.data.repo.defaultBranch).toBe('main');
    expect(result.data.latestCommit?.shortSha).toBe('abc1234');
    expect(result.data.latestCommit?.message).toBe(
      'feat(sync): add live GitHub data & quick links',
    );

    expect(result.data.pulls).toHaveLength(3);
    expect(result.data.pulls.map((p) => [p.number, p.state])).toEqual([
      [42, 'OPEN'],
      [41, 'MERGED'],
      [40, 'CLOSED'],
    ]);
    expect(result.data.pulls[0].branch).toBe('stitch/github-live-data');

    expect(result.data.workflowRuns).toHaveLength(2);
    expect(result.data.workflowRuns[0].name).toBe('CI');
    expect(result.data.workflowRuns[1].name).toBe('Deploy to GitHub Pages');
  });

  it('serves cached data within TTL without extra network calls and bypasses cache on forceRefresh', async () => {
    const fetchMock = mockGitHubApiSuccess();

    const first = await fetchGitHubLiveSnapshot();
    expect(first.source).toBe('live');
    expect(first.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(window.localStorage.getItem(GITHUB_CACHE_KEY)).toContain('abc1234');

    // Second call hits cache
    const second = await fetchGitHubLiveSnapshot();
    expect(second.source).toBe('live');
    expect(second.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Manual forceRefresh bypasses cache
    const third = await fetchGitHubLiveSnapshot({ forceRefresh: true });
    expect(third.source).toBe('live');
    expect(third.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('gracefully falls back to demo data on HTTP 403 rate limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          createJsonResponse({ message: 'API rate limit exceeded' }, 403),
        ),
      ),
    );

    const result = await fetchGitHubLiveSnapshot();

    expect(result.source).toBe('demo');
    expect(result.reason).toBe('rate_limited');
    expect(result.data).toEqual(DEMO_GITHUB_SNAPSHOT);
    expect(result.errorMessage).toContain('403');
  });

  it('gracefully falls back to demo data on HTTP 429 rate limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          createJsonResponse({ message: 'Too Many Requests' }, 429),
        ),
      ),
    );

    const result = await fetchGitHubLiveSnapshot();

    expect(result.source).toBe('demo');
    expect(result.reason).toBe('rate_limited');
    expect(result.data).toEqual(DEMO_GITHUB_SNAPSHOT);
  });

  it('gracefully falls back to demo data on non-2xx HTTP 500 error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(createJsonResponse({ message: 'Server Error' }, 500)),
      ),
    );

    const result = await fetchGitHubLiveSnapshot();

    expect(result.source).toBe('demo');
    expect(result.reason).toBe('http_error');
    expect(result.data).toEqual(DEMO_GITHUB_SNAPSHOT);
  });

  it('gracefully falls back to demo data on network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    const result = await fetchGitHubLiveSnapshot();

    expect(result.source).toBe('demo');
    expect(result.reason).toBe('network_error');
    expect(result.data).toEqual(DEMO_GITHUB_SNAPSHOT);
  });

  it('prioritizes CI and Deploy to GitHub Pages in featured workflow runs', () => {
    const picked = selectFeaturedWorkflowRuns([
      {
        id: 1,
        name: 'CodeQL',
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        updatedAt: '2026-12-21T20:00:00Z',
        url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/1',
      },
      {
        id: 2,
        name: 'Deploy to GitHub Pages',
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        updatedAt: '2026-12-21T20:02:00Z',
        url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/2',
      },
      {
        id: 3,
        name: 'CI',
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        updatedAt: '2026-12-21T20:05:00Z',
        url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/3',
      },
    ]);

    expect(picked.map((r) => r.name)).toEqual([
      'CI',
      'Deploy to GitHub Pages',
      'CodeQL',
    ]);
  });

  it('formats relative time concisely in Chinese', () => {
    const now = Date.parse('2026-12-21T20:00:00Z');
    expect(formatRelativeTime('2026-12-21T19:59:45Z', now)).toBe('刚刚');
    expect(formatRelativeTime('2026-12-21T19:45:00Z', now)).toBe('15 分钟前');
    expect(formatRelativeTime('2026-12-21T17:00:00Z', now)).toBe('3 小时前');
    expect(formatRelativeTime('2026-12-19T20:00:00Z', now)).toBe('2 天前');
    expect(formatRelativeTime('invalid-date', now)).toBe('未知时间');
  });
});
