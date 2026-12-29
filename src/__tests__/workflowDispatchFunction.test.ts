import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest as apiSecurityMiddleware } from '../../functions/api/_middleware';
import {
  GITHUB_API_BASE,
  STITCH_TASK_LABEL,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from '../../functions/api/_workflow/types';
import {
  WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  resetWorkflowEdgeCachesForTests,
} from '../../functions/api/workflow';
import {
  onRequestOptions,
  onRequestPost,
} from '../../functions/api/workflow/dispatch';

const TEST_DISPATCH_SECRET = 'dispatch-secret-xyz-123456';
const TEST_SIGNAL_SECRET = 'signal-secret-abc-987654';
const TEST_GITHUB_TOKEN = 'ghp_dispatch_test_token_do_not_leak';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createDispatchContext(
  body: unknown,
  options: {
    env?: WorkflowEnv;
    authHeader?: string;
    rawBody?: string;
  } = {},
): WorkflowPagesContext<WorkflowEnv> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.authHeader !== undefined) {
    headers.Authorization = options.authHeader;
  }
  return {
    request: new Request('https://sloop-4tt.pages.dev/api/workflow/dispatch', {
      method: 'POST',
      headers,
      body: options.rawBody ?? JSON.stringify(body),
    }),
    env: options.env ?? {
      TASK_DISPATCH_SECRET: TEST_DISPATCH_SECRET,
      WORKFLOW_SIGNAL_SECRET: TEST_SIGNAL_SECRET,
      GITHUB_TOKEN: TEST_GITHUB_TOKEN,
    },
    waitUntil: vi.fn(),
  };
}

function expectNoLeakedSecrets(text: string): void {
  expect(text).not.toContain(TEST_DISPATCH_SECRET);
  expect(text).not.toContain(TEST_SIGNAL_SECRET);
  expect(text).not.toContain(TEST_GITHUB_TOKEN);
}

describe('Authenticated Web Task Dispatch API: functions/api/workflow/dispatch.ts', () => {
  afterEach(() => {
    resetWorkflowEdgeCachesForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('handles OPTIONS with 204, Allow: POST, OPTIONS, and Cache-Control: no-store', async () => {
    const res = await onRequestOptions();
    expect(res.status).toBe(204);
    expect(res.headers.get('Allow')).toBe('POST, OPTIONS');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('inherits API security headers via _middleware.ts', async () => {
    const ctx = createDispatchContext(
      { title: 'Test' },
      { env: {}, authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
    );
    const wrapped = await apiSecurityMiddleware({
      request: ctx.request,
      next: () => onRequestPost(ctx),
    });
    expect(wrapped.status).toBe(503);
    expect(wrapped.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(wrapped.headers.get('X-Frame-Options')).toBe('DENY');
    expect(wrapped.headers.get('Cache-Control')).toBe('no-store');
  });

  describe('Authentication & configuration checks (503 / 401)', () => {
    it('returns 503 naming missing env vars when secret or GITHUB_TOKEN is not configured', async () => {
      const noSecretRes = await onRequestPost(
        createDispatchContext(
          { title: 'Test' },
          {
            env: { GITHUB_TOKEN: TEST_GITHUB_TOKEN },
            authHeader: `Bearer ${TEST_DISPATCH_SECRET}`,
          },
        ),
      );
      expect(noSecretRes.status).toBe(503);
      expect(noSecretRes.headers.get('Cache-Control')).toBe('no-store');
      const noSecretBody = (await noSecretRes.json()) as {
        error: string;
        message: string;
      };
      expect(noSecretBody.error).toBe('service_unavailable');
      expect(noSecretBody.message).toContain('TASK_DISPATCH_SECRET');

      const noGhRes = await onRequestPost(
        createDispatchContext(
          { title: 'Test' },
          {
            env: { WORKFLOW_SIGNAL_SECRET: TEST_SIGNAL_SECRET },
            authHeader: `Bearer ${TEST_SIGNAL_SECRET}`,
          },
        ),
      );
      expect(noGhRes.status).toBe(503);
      const noGhBody = (await noGhRes.json()) as {
        error: string;
        message: string;
      };
      expect(noGhBody.error).toBe('service_unavailable');
      expect(noGhBody.message).toContain('GITHUB_TOKEN');
    });

    it('returns 401 when Authorization header is missing or invalid', async () => {
      const missingRes = await onRequestPost(
        createDispatchContext({ title: 'Test' }),
      );
      expect(missingRes.status).toBe(401);
      expect(missingRes.headers.get('Cache-Control')).toBe('no-store');
      expect(await missingRes.json()).toMatchObject({ error: 'unauthorized' });

      const wrongRes = await onRequestPost(
        createDispatchContext(
          { title: 'Test' },
          { authHeader: 'Bearer wrong-token' },
        ),
      );
      expect(wrongRes.status).toBe(401);
      const wrongText = await wrongRes.text();
      expectNoLeakedSecrets(wrongText);
      expect(JSON.parse(wrongText)).toMatchObject({ error: 'unauthorized' });
    });

    it('falls back to WORKFLOW_SIGNAL_SECRET when TASK_DISPATCH_SECRET is unset', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === `${GITHUB_API_BASE}/issues`) {
          return jsonResponse(
            {
              number: 501,
              html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/501',
              labels: [{ name: STITCH_TASK_LABEL }],
            },
            201,
          );
        }
        return jsonResponse([], 200);
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await onRequestPost(
        createDispatchContext(
          { title: 'Fallback secret test' },
          {
            env: {
              WORKFLOW_SIGNAL_SECRET: TEST_SIGNAL_SECRET,
              GITHUB_TOKEN: TEST_GITHUB_TOKEN,
            },
            authHeader: `Bearer ${TEST_SIGNAL_SECRET}`,
          },
        ),
      );
      expect(res.status).toBe(201);
    });
  });

  describe('Input validation & sanitization (400)', () => {
    it('rejects malformed JSON and non-object payloads with 400 invalid_payload', async () => {
      const badJson = await onRequestPost(
        createDispatchContext(null, {
          authHeader: `Bearer ${TEST_DISPATCH_SECRET}`,
          rawBody: '{not-json',
        }),
      );
      expect(badJson.status).toBe(400);
      expect(await badJson.json()).toMatchObject({ error: 'invalid_payload' });

      const arrayBody = await onRequestPost(
        createDispatchContext(['not', 'an', 'object'], {
          authHeader: `Bearer ${TEST_DISPATCH_SECRET}`,
        }),
      );
      expect(arrayBody.status).toBe(400);
      expect(await arrayBody.json()).toMatchObject({ error: 'invalid_payload' });
    });

    it('rejects missing/too-long title, invalid priority/altitude, bad loopId, and email PII in requestedBy', async () => {
      const invalidCases = [
        {},
        { title: '   ' },
        { title: 'a'.repeat(121) },
        { title: 'Valid', description: 'x'.repeat(2001) },
        { title: 'Valid', priority: 'P9' },
        { title: 'Valid', altitude: 'EXTREME' },
        { title: 'Valid', loopId: 'bad loop id!' },
        { title: 'Valid', targetRole: 'r'.repeat(41) },
        { title: 'Valid', requestedBy: 'user@example.com' },
      ];

      for (const payload of invalidCases) {
        const res = await onRequestPost(
          createDispatchContext(payload, {
            authHeader: `Bearer ${TEST_DISPATCH_SECRET}`,
          }),
        );
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: 'invalid_payload' });
      }
    });
  });

  describe('GitHub API error mapping (403 / 502)', () => {
    it('returns 403 github_permission_denied when GitHub returns 401 or 403', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ message: 'Resource not accessible' }, 403)),
      );

      const res = await onRequestPost(
        createDispatchContext(
          { title: 'Test permission error' },
          { authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
        ),
      );
      expect(res.status).toBe(403);
      const text = await res.text();
      expectNoLeakedSecrets(text);
      const body = JSON.parse(text) as { error: string; message: string };
      expect(body.error).toBe('github_permission_denied');
      expect(body.message).toContain('Issues: Read & Write');
    });

    it('returns 502 github_upstream_error on 500 or network error', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ message: 'Internal Server Error' }, 500)),
      );

      const res500 = await onRequestPost(
        createDispatchContext(
          { title: 'Test upstream error' },
          { authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
        ),
      );
      expect(res500.status).toBe(502);
      expect(await res500.json()).toMatchObject({
        error: 'github_upstream_error',
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new Error('ECONNRESET');
        }),
      );
      const resNet = await onRequestPost(
        createDispatchContext(
          { title: 'Test network error' },
          { authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
        ),
      );
      expect(resNet.status).toBe(502);
      expect(await resNet.json()).toMatchObject({
        error: 'github_upstream_error',
      });
    });
  });

  describe('Happy path (201) & non-fatal signal push', () => {
    it('creates a stitch-task-only Issue and immediately pushes intake_translate signal', async () => {
      const createdPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];

      const fetchMock = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? 'GET';

          if (url === `${GITHUB_API_BASE}/issues` && method === 'POST') {
            const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<
              string,
              unknown
            >;
            createdPayloads.push({ url, body: parsed });

            if (
              Array.isArray(parsed.labels) &&
              parsed.labels.includes(STITCH_TASK_LABEL)
            ) {
              return jsonResponse(
                {
                  number: 412,
                  html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/412',
                  labels: [{ name: STITCH_TASK_LABEL }],
                },
                201,
              );
            }

            // Second POST is the workflow-signal issue creation
            return jsonResponse(
              {
                number: 413,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/413',
                labels: [{ name: 'workflow-signal' }],
              },
              201,
            );
          }

          if (
            url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL ||
            url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL ||
            url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL
          ) {
            return jsonResponse([], 200);
          }

          if (url.endsWith('/lock') && method === 'PUT') {
            return new Response(null, { status: 204 });
          }

          return jsonResponse([], 200);
        },
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await onRequestPost(
        createDispatchContext(
          {
            title: '## `Fix` <script>3D</script> camera jitter',
            description: 'Improve camera damping on orbit release',
            priority: 'P0',
            altitude: 'HIGH',
            loopId: 'bJ12_be9kYk',
            targetRole: '研发主管',
            requestedBy: '@Clara-rgb-bit',
          },
          { authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
        ),
      );

      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const body = (await res.json()) as {
        ok: boolean;
        issueNumber: number;
        issueUrl: string;
        title: string;
        labels: string[];
        signalUpdated: boolean;
      };

      expect(body).toEqual({
        ok: true,
        issueNumber: 412,
        issueUrl: 'https://github.com/Clara-rgb-bit/sloop/issues/412',
        title: '[Task][P0] Fix script3D/script camera jitter',
        labels: ['stitch-task'],
        signalUpdated: true,
      });

      // Verify strict label separation on the created task issue
      expect(createdPayloads.length).toBeGreaterThanOrEqual(2);
      const taskIssuePost = createdPayloads[0].body;
      expect(taskIssuePost.labels).toEqual(['stitch-task']);
      expect(String(taskIssuePost.title)).toMatch(/^\[Task\]\[P0\] /);
      expect(String(taskIssuePost.title).toLowerCase()).not.toContain(
        '[workflow-signal]',
      );
      expect(String(taskIssuePost.body)).toContain('source');
      expect(String(taskIssuePost.body)).toContain('web-dispatch');
      expect(String(taskIssuePost.body)).toContain('bJ12_be9kYk');
      expect(String(taskIssuePost.body)).toContain('@Clara-rgb-bit');

      // Verify live workflow-signal push used intake_translate, canonical taskId, and Clara accepted (15%)
      const signalIssuePost = createdPayloads[1].body;
      expect(signalIssuePost.labels).toEqual(['workflow-signal']);
      expect(String(signalIssuePost.body)).toContain('"stage": "intake_translate"');
      expect(String(signalIssuePost.body)).toContain('"taskId": "ISSUE #412"');
      expect(String(signalIssuePost.body)).toContain('"progress": 15');
    });

    it('still returns 201 Created with signalUpdated: false and warning when signal push fails', async () => {
      const fetchMock = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? 'GET';
          if (url === `${GITHUB_API_BASE}/issues` && method === 'POST') {
            return jsonResponse(
              {
                number: 420,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/420',
                labels: [{ name: STITCH_TASK_LABEL }],
              },
              201,
            );
          }
          // Fail the workflow-signal lookup to simulate signal push failure
          return jsonResponse({ message: 'rate limited' }, 503);
        },
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await onRequestPost(
        createDispatchContext(
          { title: 'Non-fatal signal failure test' },
          { authHeader: `Bearer ${TEST_DISPATCH_SECRET}` },
        ),
      );

      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        ok: boolean;
        issueNumber: number;
        issueUrl: string;
        labels: string[];
        signalUpdated: boolean;
        warning?: string;
      };
      expect(body.ok).toBe(true);
      expect(body.issueNumber).toBe(420);
      expect(body.issueUrl).toBe(
        'https://github.com/Clara-rgb-bit/sloop/issues/420',
      );
      expect(body.labels).toEqual(['stitch-task']);
      expect(body.signalUpdated).toBe(false);
      expect(body.warning).toBeTruthy();
    });
  });
});
