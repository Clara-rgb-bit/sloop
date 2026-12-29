import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  MAX_FAILURE_ENRICHMENT_REQUESTS,
  MAX_SNAPSHOT_PULLS,
  onRequestGet,
  resetGitHubSnapshotCachesForTests,
  type PagesFunctionContext,
} from '../../functions/api/github';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createContext(
  url = 'https://sloop.pages.dev/api/github',
  token?: string,
): {
  context: PagesFunctionContext;
  waitUntilMock: ReturnType<typeof vi.fn>;
} {
  const waitUntilMock = vi.fn();
  return {
    context: {
      request: new Request(url, { method: 'GET' }),
      env: token !== undefined ? { GITHUB_TOKEN: token } : {},
      waitUntil: waitUntilMock,
    },
    waitUntilMock,
  };
}

function stubUpstreamSuccess() {
  const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url === GITHUB_PULLS_URL) {
      return Promise.resolve(jsonResponse([{ number: 77, title: 'PR #77' }]));
    }
    if (url === GITHUB_ACTIONS_RUNS_URL) {
      return Promise.resolve(
        jsonResponse({ workflow_runs: [{ id: 3001, name: 'CI' }] }),
      );
    }
    if (url === GITHUB_API_BASE) {
      return Promise.resolve(
        jsonResponse({ full_name: 'Clara-rgb-bit/sloop', stargazers_count: 42 }),
      );
    }
    if (url === GITHUB_COMMITS_URL) {
      return Promise.resolve(
        jsonResponse([{ sha: '1234567890abcdef', commit: { message: 'init' } }]),
      );
    }
    return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Cloudflare Pages Function: functions/api/github.ts', () => {
  afterEach(() => {
    resetGitHubSnapshotCachesForTests();
    vi.unstubAllGlobals();
  });

  it('fetches all 4 GitHub endpoints in parallel with User-Agent, Accept, and optional Bearer token, and caches via caches.default', async () => {
    const fetchMock = stubUpstreamSuccess();
    const matchMock = vi.fn().mockResolvedValue(undefined);
    const putMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('caches', {
      default: { match: matchMock, put: putMock },
    });

    const { context, waitUntilMock } = createContext(
      'https://sloop.pages.dev/api/github?ignored=1',
      'ghp_test_secret_token_123',
    );

    const response = await onRequestGet(context);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=120, stale-while-revalidate=120',
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls) {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Accept).toBe('application/vnd.github+json');
      expect(headers['User-Agent']).toContain('sloop-cloudflare-pages-proxy');
      expect(headers.Authorization).toBe('Bearer ghp_test_secret_token_123');
    }

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.authenticated).toBe(true);
    expect(body.partial).toBe(false);
    expect((body.repo as Record<string, unknown>).stargazers_count).toBe(42);
    expect(Array.isArray(body.pulls)).toBe(true);
    expect(JSON.stringify(body)).not.toContain('ghp_test_secret_token_123');

    // Canonical cache key (strips query params) stored via waitUntil
    expect(matchMock).toHaveBeenCalledTimes(1);
    const cacheKeyReq = matchMock.mock.calls[0][0] as Request;
    expect(cacheKeyReq.url).toBe('https://sloop.pages.dev/api/github');
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    expect(putMock).toHaveBeenCalledTimes(1);
  });

  it('works unauthenticated when GITHUB_TOKEN is omitted', async () => {
    const fetchMock = stubUpstreamSuccess();
    vi.stubGlobal('caches', undefined);

    const { context } = createContext();
    const response = await onRequestGet(context);

    expect(response.status).toBe(200);
    for (const [, init] of fetchMock.mock.calls) {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBeUndefined();
      expect(headers['User-Agent']).toBeTruthy();
    }

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.authenticated).toBe(false);
  });

  it('returns cached response immediately on edge cache HIT without calling GitHub', async () => {
    const fetchMock = stubUpstreamSuccess();
    const cachedResponse = new Response(
      JSON.stringify({ cached: true, repo: {}, pulls: [] }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60, s-maxage=120',
        },
      },
    );
    const matchMock = vi.fn().mockResolvedValue(cachedResponse);
    vi.stubGlobal('caches', {
      default: { match: matchMock, put: vi.fn() },
    });

    const { context } = createContext();
    const response = await onRequestGet(context);

    expect(response).toBe(cachedResponse);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns HTTP 429 JSON error with no-store when all GitHub calls are rate-limited without leaking token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(jsonResponse({ message: 'API rate limit exceeded' }, 403)),
      ),
    );
    vi.stubGlobal('caches', undefined);

    const { context } = createContext(
      'https://sloop.pages.dev/api/github',
      'ghp_never_leak_this',
    );
    const response = await onRequestGet(context);

    expect(response.status).toBe(429);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const text = await response.text();
    expect(text).not.toContain('ghp_never_leak_this');
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(body.error).toBe('rate_limited');
  });

  it('returns partial payload with shorter cache TTL when one upstream endpoint fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(jsonResponse({ message: 'Server Error' }, 500));
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }),
          );
        }
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse([]));
      }),
    );
    vi.stubGlobal('caches', undefined);

    const { context } = createContext();
    const response = await onRequestGet(context);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=15, s-maxage=30',
    );
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.partial).toBe(true);
    expect(body.failedEndpoints).toEqual(['actions']);
  });

  it('whitelist-trims GitHub payloads (dropping commit email PII & unused fields), uses per_page=1 for commits, and attaches AbortSignal timeout', async () => {
    expect(GITHUB_COMMITS_URL).toContain('per_page=1');

    const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === GITHUB_PULLS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 88,
              title: 'feat: trim payloads',
              state: 'open',
              merged_at: null,
              draft: false,
              html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/88',
              updated_at: '2026-12-22T06:00:00Z',
              head: { ref: 'feat/trim', sha: 'deadbeef', repo: { secret: true } },
              user: { login: 'Clara-rgb-bit', email: 'private@example.com' },
              body: 'huge unused markdown body',
            },
          ]),
        );
      }
      if (url === GITHUB_ACTIONS_RUNS_URL) {
        return Promise.resolve(
          jsonResponse({
            total_count: 99,
            workflow_runs: [
              {
                id: 4001,
                name: 'CI',
                status: 'completed',
                conclusion: 'success',
                head_branch: 'main',
                updated_at: '2026-12-22T06:00:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/4001',
                actor: { login: 'Clara-rgb-bit', email: 'actor-pii@example.com' },
                head_commit: { author: { email: 'commit-pii@example.com' } },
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
            stargazers_count: 15,
            open_issues_count: 1,
            pushed_at: '2026-12-22T06:00:00Z',
            html_url: 'https://github.com/Clara-rgb-bit/sloop',
            permissions: { admin: true },
          }),
        );
      }
      if (url === GITHUB_COMMITS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              sha: '1234567890abcdef',
              html_url: 'https://github.com/Clara-rgb-bit/sloop/commit/1234567890abcdef',
              commit: {
                message: 'feat: trim proxy response',
                author: {
                  name: 'Clara',
                  email: 'clara-private@example.com',
                  date: '2026-12-22T06:00:00Z',
                },
                committer: { email: 'committer-private@example.com' },
              },
              author: { login: 'Clara-rgb-bit', avatar_url: 'https://example.com/a.png' },
            },
          ]),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('caches', undefined);

    const { context } = createContext();
    const response = await onRequestGet(context);
    expect(response.status).toBe(200);

    // Every upstream fetch receives an AbortSignal timeout
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.signal).toBeDefined();
    }

    const rawText = await response.text();
    expect(rawText).not.toContain('clara-private@example.com');
    expect(rawText).not.toContain('committer-private@example.com');
    expect(rawText).not.toContain('actor-pii@example.com');
    expect(rawText).not.toContain('commit-pii@example.com');
    expect(rawText).not.toContain('huge unused markdown body');

    const body = JSON.parse(rawText) as {
      pulls: Array<Record<string, unknown>>;
      commits: Array<{ sha: string; commit: { author: Record<string, unknown> } }>;
    };
    expect(body.pulls[0]).not.toHaveProperty('body');
    expect(body.commits).toHaveLength(1);
    expect(body.commits[0].commit.author).not.toHaveProperty('email');
    expect(body.commits[0].commit.author.name).toBe('Clara');
  });

  it('distinguishes non-rate-limit HTTP 403 (X-RateLimit-Remaining > 0) from rate-limited HTTP 403 (X-RateLimit-Remaining: 0 or Retry-After)', async () => {
    vi.stubGlobal('caches', undefined);

    // 1. Non-rate-limit 403 (e.g., SAML/SSO/bad-token) with X-RateLimit-Remaining: 4999 -> HTTP 502 upstream_error
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ message: 'Resource not accessible by integration' }), {
            status: 403,
            headers: {
              'Content-Type': 'application/json',
              'X-RateLimit-Remaining': '4999',
            },
          }),
        ),
      ),
    );
    const nonRateLimitRes = await onRequestGet(createContext().context);
    expect(nonRateLimitRes.status).toBe(502);
    const nonRateLimitBody = (await nonRateLimitRes.json()) as { error: string };
    expect(nonRateLimitBody.error).toBe('upstream_error');

    // 2. Rate-limited 403 with X-RateLimit-Remaining: 0 -> HTTP 429 rate_limited
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ message: 'Forbidden' }), {
            status: 403,
            headers: {
              'Content-Type': 'application/json',
              'X-RateLimit-Remaining': '0',
            },
          }),
        ),
      ),
    );
    const zeroRemainingRes = await onRequestGet(createContext().context);
    expect(zeroRemainingRes.status).toBe(429);
    const zeroRemainingBody = (await zeroRemainingRes.json()) as { error: string };
    expect(zeroRemainingBody.error).toBe('rate_limited');

    // 3. Secondary rate-limit 403 with Retry-After -> HTTP 429 rate_limited
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ message: 'Secondary rate limit' }), {
            status: 403,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '60',
            },
          }),
        ),
      ),
    );
    const retryAfterRes = await onRequestGet(createContext().context);
    expect(retryAfterRes.status).toBe(429);
  });

  it('filters untrusted fork PRs and fork CI workflow runs while preserving trusted repo runs and swallowing cache.put rejections', async () => {
    const nowIso = new Date().toISOString();
    const putMock = vi.fn().mockRejectedValue(new Error('edge cache unavailable'));
    vi.stubGlobal('caches', {
      default: { match: vi.fn().mockResolvedValue(undefined), put: putMock },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 999,
                title: 'MARKER_UNTRUSTED_FORK_PR',
                state: 'open',
                draft: false,
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'external-user' },
                head: { ref: 'fork-pr', repo: { full_name: 'external-user/sloop' } },
              },
              {
                number: 101,
                title: 'Trusted repo PR',
                state: 'open',
                draft: false,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                head: { ref: 'feat/trusted', repo: { full_name: 'Clara-rgb-bit/sloop' } },
              },
            ]),
          );
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 99901,
                  name: 'CI',
                  status: 'in_progress',
                  conclusion: null,
                  head_branch: 'fork-pr',
                  head_repository: { full_name: 'external-user/sloop' },
                  event: 'pull_request',
                  actor: { login: 'external-user', email: 'drop-me@example.com' },
                  updated_at: nowIso,
                },
                {
                  id: 4002,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit', email: 'drop-me-too@example.com' },
                  updated_at: nowIso,
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const waitUntilPromises: Promise<unknown>[] = [];
    const { context } = createContext();
    context.waitUntil = vi.fn((p: Promise<unknown>) => {
      waitUntilPromises.push(p);
    });

    const response = await onRequestGet(context);
    expect(response.status).toBe(200);
    const rawText = await response.text();
    expect(rawText).not.toContain('drop-me@example.com');
    expect(rawText).not.toContain('drop-me-too@example.com');

    const body = JSON.parse(rawText) as {
      pulls: Array<{ number: number }>;
      actions: { workflow_runs: Array<{ id: number; head_repository?: { full_name: string } }> };
    };
    expect(body.pulls.map((p) => p.number)).toEqual([101]);
    expect(body.actions.workflow_runs.map((r) => r.id)).toEqual([4002]);
    expect(body.actions.workflow_runs[0].head_repository?.full_name).toBe('Clara-rgb-bit/sloop');
    expect(putMock).toHaveBeenCalledTimes(1);
    await expect(Promise.all(waitUntilPromises)).resolves.toBeDefined();
  });

  it('bounds GITHUB_PULLS_URL to per_page=20 and caps serialized trusted pulls to MAX_SNAPSHOT_PULLS while preserving fork filtering', async () => {
    expect(GITHUB_PULLS_URL).toContain('per_page=20');
    expect(GITHUB_PULLS_URL).not.toContain('per_page=100');
    expect(MAX_SNAPSHOT_PULLS).toBeGreaterThanOrEqual(10);
    expect(MAX_SNAPSHOT_PULLS).toBeLessThanOrEqual(15);

    const nowIso = new Date().toISOString();
    const rawPulls = [
      // 2 untrusted fork PRs at the front
      {
        number: 901,
        title: 'Untrusted fork PR 1',
        state: 'open',
        draft: false,
        updated_at: nowIso,
        author_association: 'NONE',
        user: { login: 'outsider-1' },
        head: { ref: 'fork-1', repo: { full_name: 'outsider-1/sloop' } },
      },
      {
        number: 902,
        title: 'Untrusted fork PR 2',
        state: 'open',
        draft: false,
        updated_at: nowIso,
        author_association: 'NONE',
        user: { login: 'outsider-2' },
        head: { ref: 'fork-2', repo: { full_name: 'outsider-2/sloop' } },
      },
      // 18 trusted repo PRs
      ...Array.from({ length: 18 }, (_, idx) => ({
        number: 200 - idx,
        title: `Trusted PR #${200 - idx}`,
        state: 'closed',
        merged_at: nowIso,
        draft: false,
        updated_at: nowIso,
        author_association: 'OWNER',
        user: { login: 'Clara-rgb-bit' },
        head: {
          ref: `feat/pr-${200 - idx}`,
          repo: { full_name: 'Clara-rgb-bit/sloop' },
        },
      })),
    ];

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse(rawPulls));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const response = await onRequestGet(createContext().context);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      pulls: Array<{ number: number }>;
    };
    expect(body.pulls).toHaveLength(MAX_SNAPSHOT_PULLS);
    expect(body.pulls.map((p) => p.number)).not.toContain(901);
    expect(body.pulls.map((p) => p.number)).not.toContain(902);
    expect(body.pulls[0].number).toBe(200);
    expect(body.pulls[body.pulls.length - 1].number).toBe(
      200 - MAX_SNAPSHOT_PULLS + 1,
    );
  });

  it('revalidates all 4 upstream endpoints with If-None-Match/304 after edge cache expiry and returns downstream 304 Not Modified on matching ETag', async () => {
    const etagsByUrl: Record<string, string> = {
      [GITHUB_PULLS_URL]: '"pulls-v1"',
      [GITHUB_ACTIONS_RUNS_URL]: '"runs-v1"',
      [GITHUB_API_BASE]: '"repo-v1"',
      [GITHUB_COMMITS_URL]: '"commits-v1"',
    };
    const seenIfNoneMatchByUrl = new Map<string, string[]>();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const reqHeaders = new Headers(init?.headers);
        const inm = reqHeaders.get('If-None-Match');
        const list = seenIfNoneMatchByUrl.get(url) ?? [];
        list.push(inm ?? '');
        seenIfNoneMatchByUrl.set(url, list);

        const expectedEtag = etagsByUrl[url];
        if (expectedEtag && inm === expectedEtag) {
          return Promise.resolve(
            new Response(null, {
              status: 304,
              headers: { ETag: expectedEtag },
            }),
          );
        }

        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  number: 77,
                  title: 'PR #77',
                  state: 'open',
                  author_association: 'OWNER',
                  user: { login: 'Clara-rgb-bit' },
                  head: {
                    ref: 'feat/pr-77',
                    repo: { full_name: 'Clara-rgb-bit/sloop' },
                  },
                },
              ]),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: expectedEtag,
                },
              },
            ),
          );
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ workflow_runs: [{ id: 3001, name: 'CI' }] }),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: expectedEtag,
                },
              },
            ),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                full_name: 'Clara-rgb-bit/sloop',
                stargazers_count: 42,
              }),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: expectedEtag,
                },
              },
            ),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                { sha: '1234567890abcdef', commit: { message: 'init' } },
              ]),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: expectedEtag,
                },
              },
            ),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    // 1st GET: cold miss populates upstream ETag cache and emits deterministic downstream ETag
    const res1 = await onRequestGet(
      createContext('https://sloop.pages.dev/api/github', 'ghp_etag_test')
        .context,
    );
    expect(res1.status).toBe(200);
    const etag1 = res1.headers.get('ETag');
    expect(etag1).toBeTruthy();

    // 2nd GET (simulating expired edge cache): all 4 upstream calls send If-None-Match and reuse 304 cached payloads
    const res2 = await onRequestGet(
      createContext('https://sloop.pages.dev/api/github', 'ghp_etag_test')
        .context,
    );
    expect(res2.status).toBe(200);
    const etag2 = res2.headers.get('ETag');
    expect(etag2).toBe(etag1);
    for (const [url, expectedEtag] of Object.entries(etagsByUrl)) {
      expect(seenIfNoneMatchByUrl.get(url)).toEqual(['', expectedEtag]);
    }
    const body2 = (await res2.json()) as {
      repo: { stargazers_count: number };
      pulls: Array<{ number: number }>;
    };
    expect(body2.repo.stargazers_count).toBe(42);
    expect(body2.pulls[0].number).toBe(77);

    // 3rd GET with matching client If-None-Match returns HTTP 304 with ETag & Cache-Control
    const res3 = await onRequestGet({
      request: new Request('https://sloop.pages.dev/api/github', {
        method: 'GET',
        headers: { 'If-None-Match': etag2! },
      }),
      env: { GITHUB_TOKEN: 'ghp_etag_test' },
      waitUntil: vi.fn(),
    });
    expect(res3.status).toBe(304);
    expect(res3.headers.get('ETag')).toBe(etag2);
    expect(res3.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=120, stale-while-revalidate=120',
    );
    expect(await res3.text()).toBe('');
  });

  it('awaits caches.default.put before returning on cold miss so an immediate follower hits the populated edge cache', async () => {
    stubUpstreamSuccess();
    let resolvePut!: () => void;
    let putCompleted = false;
    const stored = new Map<string, Response>();

    const putMock = vi.fn((key: Request, value: Response) => {
      return new Promise<void>((resolve) => {
        resolvePut = () => {
          stored.set(key.url, value);
          putCompleted = true;
          resolve();
        };
      });
    });
    const matchMock = vi.fn((key: Request) =>
      Promise.resolve(stored.get(key.url)?.clone()),
    );
    vi.stubGlobal('caches', {
      default: { match: matchMock, put: putMock },
    });

    let settled = false;
    const reqPromise = onRequestGet(createContext().context).then((res) => {
      settled = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(putMock).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    expect(putCompleted).toBe(false);

    resolvePut();
    const res = await reqPromise;
    expect(res.status).toBe(200);
    expect(putCompleted).toBe(true);
    expect(stored.has('https://sloop.pages.dev/api/github')).toBe(true);
  });

  it('extracts and sanitizes inline check-run output summary for failed runs without querying annotations or jobs', async () => {
    vi.stubGlobal('caches', undefined);
    const sha = 'abc123def4567890';
    const checkRunsUrl = `${GITHUB_API_BASE}/commits/${sha}/check-runs?per_page=20`;
    const calledUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 5001,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'main',
                  head_sha: sha,
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                  updated_at: '2026-12-22T06:00:00Z',
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === checkRunsUrl) {
          return Promise.resolve(
            jsonResponse({
              check_runs: [
                {
                  id: 7001,
                  name: 'Typecheck, Lint, Test & Build',
                  status: 'completed',
                  conclusion: 'failure',
                  output: {
                    title: 'TypeScript typecheck failed',
                    summary:
                      'TS2322 in Clara-rgb-bit/sloop at https://github.com/Clara-rgb-bit/sloop/actions/runs/5001 Authorization: Bearer super_secret_token_999 ghp_abcdef1234567890',
                  },
                },
              ],
            }),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      actions: {
        workflow_runs: Array<{
          id: number;
          failure_summary?: {
            checkName?: string;
            summary: string;
            source?: string;
          } | null;
        }>;
      };
    };

    const failure = body.actions.workflow_runs[0].failure_summary;
    expect(failure).toBeTruthy();
    expect(failure?.checkName).toBe('Typecheck, Lint, Test & Build');
    expect(failure?.source).toBe('check_output');
    expect(failure?.summary).toContain('TypeScript typecheck failed');
    expect(failure?.summary).toContain('TS2322');
    expect(failure?.summary).not.toContain('super_secret_token_999');
    expect(failure?.summary).not.toContain('ghp_abcdef1234567890');
    expect(failure?.summary).not.toContain('github.com');
    expect(failure?.summary).not.toContain('Clara-rgb-bit/sloop');

    // Only 1 extra fetch (check-runs); annotations and jobs were NOT called
    expect(calledUrls.filter((u) => u.includes('/annotations'))).toHaveLength(0);
    expect(calledUrls.filter((u) => u.includes('/jobs'))).toHaveLength(0);
  });

  it('falls back to annotations when inline output is empty, and to workflow jobs with failed step name on timed_out runs', async () => {
    vi.stubGlobal('caches', undefined);
    const shaFail = 'sha_fail_no_output';
    const checkRunsFailUrl = `${GITHUB_API_BASE}/commits/${shaFail}/check-runs?per_page=20`;
    const annotationsUrl = `${GITHUB_API_BASE}/check-runs/7101/annotations?per_page=5`;
    const jobsUrl = `${GITHUB_API_BASE}/actions/runs/5003/jobs?per_page=20`;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }),
          );
        }
        if (url === GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 5002,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'feat/a',
                  head_sha: shaFail,
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
                {
                  id: 5003,
                  name: 'Headless WebGL',
                  status: 'completed',
                  conclusion: 'timed_out',
                  head_branch: 'feat/b',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
              ],
            }),
          );
        }
        if (url === checkRunsFailUrl) {
          return Promise.resolve(
            jsonResponse({
              check_runs: [
                {
                  id: 7101,
                  name: 'Lint & Test',
                  status: 'completed',
                  conclusion: 'failure',
                  output: { title: null, summary: '', text: null },
                },
              ],
            }),
          );
        }
        if (url === annotationsUrl) {
          return Promise.resolve(
            jsonResponse([
              {
                path: 'src/App.tsx',
                start_line: 88,
                annotation_level: 'failure',
                message: 'Expected 1 argument, but got 2.',
              },
            ]),
          );
        }
        if (url === jobsUrl) {
          return Promise.resolve(
            jsonResponse({
              jobs: [
                {
                  id: 8201,
                  name: 'Headless WebGL & Orbit Smoke Test',
                  status: 'completed',
                  conclusion: 'timed_out',
                  steps: [
                    {
                      name: 'Run headless SwiftShader WebGL smoke suite',
                      status: 'completed',
                      conclusion: 'timed_out',
                    },
                  ],
                },
              ],
            }),
          );
        }
        if (url.includes('/check-runs/8201/annotations')) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      actions: {
        workflow_runs: Array<{
          id: number;
          failure_summary?: {
            checkName?: string;
            stepName?: string;
            summary: string;
            source?: string;
          } | null;
        }>;
      };
    };

    const run1Summary = body.actions.workflow_runs[0].failure_summary;
    expect(run1Summary?.checkName).toBe('Lint & Test');
    expect(run1Summary?.source).toBe('annotation');
    expect(run1Summary?.summary).toContain('src/App.tsx:88');
    expect(run1Summary?.summary).toContain('Expected 1 argument');

    const run2Summary = body.actions.workflow_runs[1].failure_summary;
    expect(run2Summary?.checkName).toBe('Headless WebGL & Orbit Smoke Test');
    expect(run2Summary?.stepName).toBe(
      'Run headless SwiftShader WebGL smoke suite',
    );
    expect(run2Summary?.source).toBe('workflow_job');
    expect(run2Summary?.summary).toContain('执行超时');
  });

  it('caps extra failure-enrichment requests and falls back gracefully to null on rate-limit/API errors', async () => {
    vi.stubGlobal('caches', undefined);
    const extraUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }),
          );
        }
        if (url === GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: Array.from({ length: 5 }, (_, idx) => ({
                id: 6000 + idx,
                name: `CI-${idx}`,
                status: 'completed',
                conclusion: 'failure',
                head_branch: `feat/fail-${idx}`,
                head_sha: `sha_fail_${idx}`,
                head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                event: 'push',
                actor: { login: 'Clara-rgb-bit' },
              })),
            }),
          );
        }
        extraUrls.push(url);
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'rate limit exceeded' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);
    expect(extraUrls.length).toBeLessThanOrEqual(
      MAX_FAILURE_ENRICHMENT_REQUESTS,
    );

    const body = (await res.json()) as {
      partial: boolean;
      actions: {
        workflow_runs: Array<{
          id: number;
          failure_summary?: unknown;
        }>;
      };
    };
    expect(body.partial).toBe(false);
    expect(body.actions.workflow_runs).toHaveLength(5);
    for (const run of body.actions.workflow_runs) {
      expect(run.failure_summary).toBeNull();
    }
  });

  it('attaches ci_status (passed/running/failed) and sanitized failure_summary onto recent-5 pulls with bounded API calls', async () => {
    vi.stubGlobal('caches', undefined);
    const extraUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 301,
                title: 'PR failing CI',
                state: 'open',
                merged_at: null,
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/301',
                updated_at: '2026-12-28T07:55:00Z',
                head: {
                  ref: 'stitch/pr-301',
                  sha: 'sha_301',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'google-labs-stitch[bot]' },
              },
              {
                number: 300,
                title: 'PR running CI',
                state: 'open',
                merged_at: null,
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/300',
                updated_at: '2026-12-28T07:50:00Z',
                head: {
                  ref: 'stitch/pr-300',
                  sha: 'sha_300',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'google-labs-stitch[bot]' },
              },
              {
                number: 299,
                title: 'PR merged',
                state: 'closed',
                merged_at: '2026-12-28T07:40:00Z',
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/299',
                updated_at: '2026-12-28T07:40:00Z',
                head: {
                  ref: 'stitch/pr-299',
                  sha: 'sha_299',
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
                  id: 7101,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'stitch/pr-301',
                  head_sha: 'sha_301',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'pull_request',
                  actor: { login: 'google-labs-stitch[bot]' },
                  updated_at: '2026-12-28T07:55:00Z',
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/7101',
                },
                {
                  id: 7100,
                  name: 'CI',
                  status: 'in_progress',
                  conclusion: null,
                  head_branch: 'stitch/pr-300',
                  head_sha: 'sha_300',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'pull_request',
                  actor: { login: 'google-labs-stitch[bot]' },
                  updated_at: '2026-12-28T07:50:00Z',
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/7100',
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/commits/sha_301/check-runs')) {
          extraUrls.push(url);
          return Promise.resolve(
            jsonResponse({
              check_runs: [
                {
                  id: 8801,
                  name: 'Typecheck, Lint, Test & Build',
                  conclusion: 'failure',
                  output: {
                    title: 'Lint failed',
                    summary: 'Unused var in src/App.tsx (token ghp_secret1234567890)',
                  },
                },
              ],
            }),
          );
        }
        extraUrls.push(url);
        return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);
    expect(extraUrls.length).toBeLessThanOrEqual(
      MAX_FAILURE_ENRICHMENT_REQUESTS,
    );

    const body = (await res.json()) as {
      pulls: Array<{
        number: number;
        ci_status?: string;
        failure_summary?: { checkName?: string; summary?: string } | null;
      }>;
    };

    const pr301 = body.pulls.find((p) => p.number === 301);
    const pr300 = body.pulls.find((p) => p.number === 300);
    const pr299 = body.pulls.find((p) => p.number === 299);

    expect(pr301?.ci_status).toBe('failed');
    expect(pr301?.failure_summary?.checkName).toBe(
      'Typecheck, Lint, Test & Build',
    );
    expect(pr301?.failure_summary?.summary).toContain('Unused var in src/App.tsx');
    expect(pr301?.failure_summary?.summary).not.toContain('ghp_secret1234567890');
    expect(pr300?.ci_status).toBe('running');
    expect(pr299?.ci_status).toBe('passed');
  });

  it('assigns ci_status="unknown" to closed unmerged pulls without matched or conclusive runs while preserving open/merged/matched behaviors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes('/pulls')) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 405,
                title: 'Closed unmerged PR without recent runs',
                state: 'closed',
                draft: false,
                merged_at: null,
                updated_at: '2026-04-01T10:00:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/405',
                head: {
                  ref: 'feat/closed-unmerged',
                  sha: 'sha4050000',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'dev' },
              },
              {
                number: 404,
                title: 'Closed unmerged PR with cancelled run',
                state: 'closed',
                draft: false,
                merged_at: null,
                updated_at: '2026-04-01T09:50:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/404',
                head: {
                  ref: 'feat/closed-cancelled',
                  sha: 'sha4040000',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'dev' },
              },
              {
                number: 403,
                title: 'Closed unmerged PR with matched passed run',
                state: 'closed',
                draft: false,
                merged_at: null,
                updated_at: '2026-04-01T09:40:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/403',
                head: {
                  ref: 'feat/closed-passed',
                  sha: 'sha4030000',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'dev' },
              },
              {
                number: 402,
                title: 'Open PR without recent runs',
                state: 'open',
                draft: false,
                merged_at: null,
                updated_at: '2026-04-01T09:30:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/402',
                head: {
                  ref: 'feat/open-no-runs',
                  sha: 'sha4020000',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'dev' },
              },
              {
                number: 401,
                title: 'Merged PR without recent runs',
                state: 'closed',
                draft: false,
                merged_at: '2026-04-01T09:20:00Z',
                updated_at: '2026-04-01T09:20:00Z',
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/401',
                head: {
                  ref: 'feat/merged-no-runs',
                  sha: 'sha4010000',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'dev' },
              },
            ]),
          );
        }
        if (url.includes('/actions/runs')) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9404,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'cancelled',
                  head_branch: 'feat/closed-cancelled',
                  head_sha: 'sha4040000',
                  updated_at: '2026-04-01T09:50:00Z',
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9404',
                },
                {
                  id: 9403,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'feat/closed-passed',
                  head_sha: 'sha4030000',
                  updated_at: '2026-04-01T09:40:00Z',
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9403',
                },
              ],
            }),
          );
        }
        if (url.includes('/commits')) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/repos/Clara-rgb-bit/sloop')) {
          return Promise.resolve(
            jsonResponse({
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 1,
              open_issues_count: 1,
              pushed_at: '2026-04-01T10:00:00Z',
              html_url: 'https://github.com/Clara-rgb-bit/sloop',
            }),
          );
        }
        return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      pulls: Array<{ number: number; ci_status?: string }>;
    };

    expect(body.pulls.find((p) => p.number === 405)?.ci_status).toBe('unknown');
    expect(body.pulls.find((p) => p.number === 404)?.ci_status).toBe('unknown');
    expect(body.pulls.find((p) => p.number === 403)?.ci_status).toBe('passed');
    expect(body.pulls.find((p) => p.number === 402)?.ci_status).toBe('running');
    expect(body.pulls.find((p) => p.number === 401)?.ci_status).toBe('passed');
  });

  it('includes sort=updated&direction=desc on GITHUB_PULLS_URL and deduplicates check-run annotations when jobInfo.jobId === failedCheck.id', async () => {
    expect(GITHUB_PULLS_URL).toContain('sort=updated');
    expect(GITHUB_PULLS_URL).toContain('direction=desc');

    vi.stubGlobal('caches', undefined);
    const annotationUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9501,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'main',
                  head_sha: 'sha_dedup_9501',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                  updated_at: '2026-12-28T09:00:00Z',
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9501',
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/commits/sha_dedup_9501/check-runs')) {
          return Promise.resolve(
            jsonResponse({
              check_runs: [
                {
                  id: 55501,
                  name: 'verify',
                  conclusion: 'failure',
                  output: { title: '', summary: '', text: '' },
                },
              ],
            }),
          );
        }
        if (url.includes('/check-runs/55501/annotations')) {
          annotationUrls.push(url);
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/actions/runs/9501/jobs')) {
          return Promise.resolve(
            jsonResponse({
              jobs: [
                {
                  id: 55501,
                  name: 'verify',
                  conclusion: 'failure',
                  steps: [{ name: 'Run unit tests', conclusion: 'failure' }],
                },
              ],
            }),
          );
        }
        return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
      }),
    );

    const res = await onRequestGet(createContext().context);
    expect(res.status).toBe(200);
    expect(annotationUrls).toHaveLength(1);
    const body = (await res.json()) as {
      actions: { workflow_runs: Array<{ failure_summary?: { source?: string; stepName?: string } | null }> };
    };
    expect(body.actions.workflow_runs[0]?.failure_summary?.source).toBe('workflow_job');
    expect(body.actions.workflow_runs[0]?.failure_summary?.stepName).toBe('Run unit tests');
  });

  it('dispatches failed-run check-runs concurrently in a single wave (3 total waves instead of 5)', async () => {
    vi.stubGlobal('caches', undefined);

    const checkRunResolvers = new Map<string, () => void>();
    const startedCheckRunShas: string[] = [];
    const annotationUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9601,
                  name: 'CI-A',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'feat/a',
                  head_sha: 'sha_parallel_a',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
                {
                  id: 9602,
                  name: 'CI-B',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'feat/b',
                  head_sha: 'sha_parallel_b',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
              ],
            }),
          );
        }
        if (url.includes('/commits/sha_parallel_a/check-runs')) {
          startedCheckRunShas.push('sha_parallel_a');
          return new Promise<Response>((resolve) => {
            checkRunResolvers.set('sha_parallel_a', () =>
              resolve(
                jsonResponse({
                  check_runs: [
                    {
                      id: 71001,
                      name: 'verify-a',
                      conclusion: 'failure',
                      output: { title: '', summary: '', text: '' },
                    },
                  ],
                }),
              ),
            );
          });
        }
        if (url.includes('/commits/sha_parallel_b/check-runs')) {
          startedCheckRunShas.push('sha_parallel_b');
          return new Promise<Response>((resolve) => {
            checkRunResolvers.set('sha_parallel_b', () =>
              resolve(
                jsonResponse({
                  check_runs: [
                    {
                      id: 71002,
                      name: 'verify-b',
                      conclusion: 'failure',
                      output: { title: '', summary: '', text: '' },
                    },
                  ],
                }),
              ),
            );
          });
        }
        if (url.includes('/check-runs/71001/annotations')) {
          annotationUrls.push(url);
          return Promise.resolve(
            jsonResponse([{ annotation_level: 'failure', message: 'Assertion A failed' }]),
          );
        }
        if (url.includes('/check-runs/71002/annotations')) {
          annotationUrls.push(url);
          return Promise.resolve(
            jsonResponse([{ annotation_level: 'failure', message: 'Assertion B failed' }]),
          );
        }
        return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
      }),
    );

    const pendingRes = onRequestGet(createContext().context);

    // Wait for Wave 1 to settle and Wave 2 check-runs to start concurrently
    await vi.waitFor(() => {
      expect(startedCheckRunShas).toEqual(['sha_parallel_a', 'sha_parallel_b']);
    });

    // Both check-run requests are in-flight simultaneously before either resolves
    checkRunResolvers.get('sha_parallel_a')?.();
    checkRunResolvers.get('sha_parallel_b')?.();

    const res = await pendingRes;
    expect(res.status).toBe(200);
    expect(annotationUrls).toHaveLength(2);
    const body = (await res.json()) as {
      actions: {
        workflow_runs: Array<{
          id: number;
          failure_summary?: { summary?: string; source?: string } | null;
        }>;
      };
    };
    expect(body.actions.workflow_runs.find((r) => r.id === 9601)?.failure_summary?.summary).toContain(
      'Assertion A failed',
    );
    expect(body.actions.workflow_runs.find((r) => r.id === 9602)?.failure_summary?.summary).toContain(
      'Assertion B failed',
    );
  });

  it('coalesces in-flight check-run and annotation fetches for concurrent failed runs sharing head_sha without double-counting budget', async () => {
    vi.stubGlobal('caches', undefined);

    let checkRunsFetchCount = 0;
    let annotationFetchCount = 0;
    let resolveSharedCheckRuns!: () => void;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9701,
                  name: 'CI-1',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'feat/shared',
                  head_sha: 'sha_shared_commit',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
                {
                  id: 9702,
                  name: 'CI-2',
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'feat/shared',
                  head_sha: 'sha_shared_commit',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                },
              ],
            }),
          );
        }
        if (url.includes('/commits/sha_shared_commit/check-runs')) {
          checkRunsFetchCount += 1;
          return new Promise<Response>((resolve) => {
            resolveSharedCheckRuns = () =>
              resolve(
                jsonResponse({
                  check_runs: [
                    {
                      id: 72001,
                      name: 'verify',
                      conclusion: 'failure',
                      output: { title: '', summary: '', text: '' },
                    },
                  ],
                }),
              );
          });
        }
        if (url.includes('/check-runs/72001/annotations')) {
          annotationFetchCount += 1;
          return Promise.resolve(
            jsonResponse([{ annotation_level: 'failure', message: 'Shared lint failure' }]),
          );
        }
        return Promise.resolve(jsonResponse({ message: 'Not Found' }, 404));
      }),
    );

    const pendingRes = onRequestGet(createContext().context);

    await vi.waitFor(() => {
      expect(checkRunsFetchCount).toBe(1);
    });
    resolveSharedCheckRuns();

    const res = await pendingRes;
    expect(res.status).toBe(200);
    // Both runs share 1 check-runs fetch and 1 annotations fetch
    expect(checkRunsFetchCount).toBe(1);
    expect(annotationFetchCount).toBe(1);
    const body = (await res.json()) as {
      actions: {
        workflow_runs: Array<{
          id: number;
          failure_summary?: { summary?: string; source?: string } | null;
        }>;
      };
    };
    expect(body.actions.workflow_runs[0]?.failure_summary?.summary).toContain('Shared lint failure');
    expect(body.actions.workflow_runs[1]?.failure_summary?.summary).toContain('Shared lint failure');
  });
});
