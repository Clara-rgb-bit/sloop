import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  onRequestGet,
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
      'public, max-age=60, s-maxage=120',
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
});
