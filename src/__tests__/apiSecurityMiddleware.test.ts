import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_SECURITY_HEADERS,
  onRequest as apiSecurityMiddleware,
} from '../../functions/api/_middleware';
import {
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  onRequestGet as githubOnRequestGet,
} from '../../functions/api/github';
import {
  onRequestGet as workflowOnRequestGet,
  onRequestPost as workflowOnRequestPost,
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
} from '../../functions/api/workflow';
import { onRequestPost as workflowSignalOnRequestPost } from '../../functions/api/workflow/signal';
import {
  onRequestGet as mcpOnRequestGet,
  onRequestPost as mcpOnRequestPost,
} from '../../functions/api/mcp';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function expectAllApiSecurityHeaders(response: Response): void {
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(response.headers.get('X-Frame-Options')).toBe('DENY');
  expect(response.headers.get('Referrer-Policy')).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(response.headers.get('Strict-Transport-Security')).toBe(
    'max-age=31536000; includeSubDomains',
  );
  expect(response.headers.get('Content-Security-Policy')).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
}

async function runWithMiddleware(
  request: Request,
  handler: () => Promise<Response>,
): Promise<Response> {
  return apiSecurityMiddleware({
    request,
    next: handler,
  });
}

describe('Cloudflare Pages Function Middleware: functions/api/_middleware.ts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('attaches all 5 defensive security headers to /api/github 200 and 502 responses while preserving status, body, and caching headers', async () => {
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const okRequest = new Request('https://sloop-4tt.pages.dev/api/github', {
      method: 'GET',
    });
    const okResponse = await runWithMiddleware(okRequest, () =>
      githubOnRequestGet({
        request: okRequest,
        env: {},
        waitUntil: vi.fn(),
      }),
    );

    expect(okResponse.status).toBe(200);
    expect(okResponse.headers.get('Content-Type')).toContain('application/json');
    expect(okResponse.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=120, stale-while-revalidate=120',
    );
    expectAllApiSecurityHeaders(okResponse);
    const okBody = (await okResponse.json()) as Record<string, unknown>;
    expect(okBody.partial).toBe(false);

    // Upstream failure (502)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse({ message: 'Bad Gateway' }, 502))),
    );

    const errResponse = await runWithMiddleware(okRequest, () =>
      githubOnRequestGet({
        request: okRequest,
        env: {},
        waitUntil: vi.fn(),
      }),
    );
    expect(errResponse.status).toBe(502);
    expect(errResponse.headers.get('Cache-Control')).toBe('no-store');
    expectAllApiSecurityHeaders(errResponse);
    const errBody = (await errResponse.json()) as Record<string, unknown>;
    expect(errBody.error).toBe('upstream_error');
  });

  it('attaches all 5 defensive security headers to /api/workflow live, fallback, POST 401, and /api/workflow/signal POST 401 responses', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    // 1. GET /api/workflow live 200
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 1001,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: nowIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const getReq = new Request('https://sloop-4tt.pages.dev/api/workflow', {
      method: 'GET',
    });
    const liveRes = await runWithMiddleware(getReq, () =>
      workflowOnRequestGet({
        request: getReq,
        env: {},
        waitUntil: vi.fn(),
      }),
    );
    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get('Cache-Control')).toContain('max-age=20');
    expectAllApiSecurityHeaders(liveRes);

    // 2. GET /api/workflow fallback 200
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse({ message: 'error' }, 500))),
    );
    const fallbackRes = await runWithMiddleware(getReq, () =>
      workflowOnRequestGet({
        request: getReq,
        env: {},
        waitUntil: vi.fn(),
      }),
    );
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers.get('Cache-Control')).toBe(
      'public, max-age=15, s-maxage=30',
    );
    expectAllApiSecurityHeaders(fallbackRes);
    const fallbackBody = (await fallbackRes.json()) as Record<string, unknown>;
    expect(fallbackBody.source).toBe('default_fallback');

    // 3. POST /api/workflow 401
    const env = {
      WORKFLOW_SIGNAL_SECRET: 'secret-value',
      GITHUB_TOKEN: 'ghp_token',
    };
    const postWorkflowReq = new Request(
      'https://sloop-4tt.pages.dev/api/workflow',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: 'intake_translate' }),
      },
    );
    const postWorkflowRes = await runWithMiddleware(postWorkflowReq, () =>
      workflowOnRequestPost({
        request: postWorkflowReq,
        env,
        waitUntil: vi.fn(),
      }),
    );
    expect(postWorkflowRes.status).toBe(401);
    expect(postWorkflowRes.headers.get('Cache-Control')).toBe('no-store');
    expectAllApiSecurityHeaders(postWorkflowRes);

    // 4. POST /api/workflow/signal 401
    const postSignalReq = new Request(
      'https://sloop-4tt.pages.dev/api/workflow/signal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: 'intake_translate' }),
      },
    );
    const postSignalRes = await runWithMiddleware(postSignalReq, () =>
      workflowSignalOnRequestPost({
        request: postSignalReq,
        env,
        waitUntil: vi.fn(),
      }),
    );
    expect(postSignalRes.status).toBe(401);
    expect(postSignalRes.headers.get('Cache-Control')).toBe('no-store');
    expectAllApiSecurityHeaders(postSignalRes);
  });

  it('safely wraps immutable cached Response objects and does not overwrite headers already present', async () => {
    const cachedResponse = new Response(JSON.stringify({ cached: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=120',
      },
    });
    // Simulate Cloudflare Workers immutable Headers on caches.default responses
    vi.spyOn(cachedResponse.headers, 'set').mockImplementation(() => {
      throw new TypeError("Can't modify immutable headers.");
    });

    vi.stubGlobal('caches', {
      default: {
        match: vi.fn().mockResolvedValue(cachedResponse),
        put: vi.fn(),
      },
    });

    const req = new Request('https://sloop-4tt.pages.dev/api/github', {
      method: 'GET',
    });
    const res = await runWithMiddleware(req, () =>
      githubOnRequestGet({
        request: req,
        env: {},
        waitUntil: vi.fn(),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=120',
    );
    expectAllApiSecurityHeaders(res);
    expect(await res.json()).toEqual({ cached: true });

    // Does not overwrite an existing header already set by a handler
    const customRes = await runWithMiddleware(req, async () =>
      new Response('ok', {
        status: 200,
        headers: {
          'Referrer-Policy': 'no-referrer',
        },
      }),
    );
    expect(customRes.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(customRes.headers.get('X-Content-Type-Options')).toBe(
      API_SECURITY_HEADERS['X-Content-Type-Options'],
    );
  });

  it('attaches all 5 defensive security headers to /api/mcp 200, 202, 400, 401, 405, and 503 responses', async () => {
    const env = {
      WORKFLOW_SIGNAL_SECRET: 'mcp-secret-value',
      GITHUB_TOKEN: 'ghp_token',
    };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer mcp-secret-value',
    };

    const okReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    const okRes = await runWithMiddleware(okReq, () =>
      mcpOnRequestPost({ request: okReq, env, waitUntil: vi.fn() }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expectAllApiSecurityHeaders(okRes);

    const notifReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      }),
    });
    const notifRes = await runWithMiddleware(notifReq, () =>
      mcpOnRequestPost({ request: notifReq, env, waitUntil: vi.fn() }),
    );
    expect(notifRes.status).toBe(202);
    expectAllApiSecurityHeaders(notifRes);

    const badReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'POST',
      headers: authHeaders,
      body: '{invalid',
    });
    const badRes = await runWithMiddleware(badReq, () =>
      mcpOnRequestPost({ request: badReq, env, waitUntil: vi.fn() }),
    );
    expect(badRes.status).toBe(400);
    expectAllApiSecurityHeaders(badRes);

    const unauthReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    const unauthRes = await runWithMiddleware(unauthReq, () =>
      mcpOnRequestPost({ request: unauthReq, env, waitUntil: vi.fn() }),
    );
    expect(unauthRes.status).toBe(401);
    expectAllApiSecurityHeaders(unauthRes);

    const getReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'GET',
      headers: { Authorization: 'Bearer mcp-secret-value' },
    });
    const getRes = await runWithMiddleware(getReq, () =>
      mcpOnRequestGet({ request: getReq, env, waitUntil: vi.fn() }),
    );
    expect(getRes.status).toBe(405);
    expectAllApiSecurityHeaders(getRes);

    const unconfReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    const unconfRes = await runWithMiddleware(unconfReq, () =>
      mcpOnRequestPost({ request: unconfReq, env: {}, waitUntil: vi.fn() }),
    );
    expect(unconfRes.status).toBe(503);
    expectAllApiSecurityHeaders(unconfRes);
  });
});
