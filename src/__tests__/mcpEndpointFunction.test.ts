import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest as apiSecurityMiddleware } from '../../functions/api/_middleware';
import {
  JSONRPC_INTERNAL_ERROR,
  JSONRPC_INVALID_PARAMS,
  JSONRPC_INVALID_REQUEST,
  JSONRPC_METHOD_NOT_FOUND,
  JSONRPC_PARSE_ERROR,
  MCP_DEFAULT_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  onRequestGet,
  onRequestOptions,
  onRequestPost,
} from '../../functions/api/mcp';
import {
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from '../../functions/api/workflow';

const TEST_SECRET = 'mcp-test-signal-secret-987654321';
const TEST_GITHUB_TOKEN = 'ghp_super_secret_token_do_not_leak';
const VALID_AUTH_HEADER = `Bearer ${TEST_SECRET}`;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMcpPostContext(
  body: unknown,
  options: {
    env?: WorkflowEnv;
    authHeader?: string;
    rawBody?: string;
    url?: string;
  } = {},
): {
  context: WorkflowPagesContext<WorkflowEnv>;
  waitUntilMock: ReturnType<typeof vi.fn>;
} {
  const waitUntilMock = vi.fn();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.authHeader !== undefined) {
    headers.Authorization = options.authHeader;
  }
  return {
    context: {
      request: new Request(options.url ?? 'https://sloop-4tt.pages.dev/api/mcp', {
        method: 'POST',
        headers,
        body: options.rawBody ?? JSON.stringify(body),
      }),
      env: options.env ?? {
        WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
        GITHUB_TOKEN: TEST_GITHUB_TOKEN,
      },
      waitUntil: waitUntilMock,
    },
    waitUntilMock,
  };
}

function createMcpGetContext(options: {
  env?: WorkflowEnv;
  authHeader?: string;
} = {}): WorkflowPagesContext<WorkflowEnv> {
  const headers: Record<string, string> = {};
  if (options.authHeader !== undefined) {
    headers.Authorization = options.authHeader;
  }
  return {
    request: new Request('https://sloop-4tt.pages.dev/api/mcp', {
      method: 'GET',
      headers,
    }),
    env: options.env ?? {
      WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
      GITHUB_TOKEN: TEST_GITHUB_TOKEN,
    },
    waitUntil: vi.fn(),
  };
}

function expectNoLeakedSecrets(text: string): void {
  expect(text).not.toContain(TEST_SECRET);
  expect(text).not.toContain(TEST_GITHUB_TOKEN);
}

describe('Remote MCP Endpoint: functions/api/mcp.ts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Authentication & HTTP methods', () => {
    it('returns 503 when WORKFLOW_SIGNAL_SECRET is not configured on POST and GET', async () => {
      const postRes = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { env: {}, authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(postRes.status).toBe(503);
      expect(postRes.headers.get('Cache-Control')).toBe('no-store');
      const postText = await postRes.text();
      expectNoLeakedSecrets(postText);
      expect(JSON.parse(postText)).toMatchObject({
        error: 'service_unavailable',
      });

      const getRes = await onRequestGet(
        createMcpGetContext({ env: {}, authHeader: VALID_AUTH_HEADER }),
      );
      expect(getRes.status).toBe(503);
      expect(getRes.headers.get('Cache-Control')).toBe('no-store');
    });

    it('returns 401 when Bearer token is missing or invalid on POST and GET', async () => {
      const missingRes = await onRequestPost(
        createMcpPostContext({ jsonrpc: '2.0', id: 1, method: 'ping' }).context,
      );
      expect(missingRes.status).toBe(401);
      expect(missingRes.headers.get('Cache-Control')).toBe('no-store');
      expectNoLeakedSecrets(await missingRes.text());

      const wrongRes = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { authHeader: 'Bearer wrong-secret' },
        ).context,
      );
      expect(wrongRes.status).toBe(401);
      expectNoLeakedSecrets(await wrongRes.text());

      const getUnauthRes = await onRequestGet(
        createMcpGetContext({ authHeader: 'Bearer wrong-secret' }),
      );
      expect(getUnauthRes.status).toBe(401);
      expectNoLeakedSecrets(await getUnauthRes.text());
    });

    it('returns 405 with Allow header for authenticated GET probe and 204 for OPTIONS', async () => {
      const getRes = await onRequestGet(
        createMcpGetContext({ authHeader: VALID_AUTH_HEADER }),
      );
      expect(getRes.status).toBe(405);
      expect(getRes.headers.get('Allow')).toBe('POST, OPTIONS');
      expect(getRes.headers.get('Cache-Control')).toBe('no-store');
      expect(await getRes.json()).toMatchObject({
        error: 'method_not_allowed',
      });

      const optionsRes = await onRequestOptions();
      expect(optionsRes.status).toBe(204);
      expect(optionsRes.headers.get('Allow')).toBe('POST, OPTIONS');
      expect(optionsRes.headers.get('Cache-Control')).toBe('no-store');
    });
  });

  describe('MCP JSON-RPC 2.0 Lifecycle', () => {
    it('handles initialize with serverInfo, capabilities, and protocolVersion negotiation', async () => {
      const defaultRes = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(defaultRes.status).toBe(200);
      expect(await defaultRes.json()).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: MCP_SERVER_NAME,
            version: MCP_SERVER_VERSION,
          },
        },
      });

      const negotiatedRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 'init-2',
            method: 'initialize',
            params: { protocolVersion: '2024-11-05' },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(negotiatedRes.status).toBe(200);
      expect(await negotiatedRes.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 'init-2',
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'sloop-workflow-mcp', version: '1.0.0' },
        },
      });
    });

    it('handles notifications/initialized cleanly with 202 Accepted and ping with {}', async () => {
      const notifRes = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', method: 'notifications/initialized' },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(notifRes.status).toBe(202);
      expect(notifRes.headers.get('Cache-Control')).toBe('no-store');

      const pingRes = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 2, method: 'ping' },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(pingRes.status).toBe(200);
      expect(await pingRes.json()).toEqual({
        jsonrpc: '2.0',
        id: 2,
        result: {},
      });
    });

    it('lists all workflow tools with JSON Schema definitions via tools/list', async () => {
      const res = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 3, method: 'tools/list' },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        jsonrpc: string;
        id: number;
        result: { tools: Array<{ name: string; inputSchema: Record<string, unknown> }> };
      };
      expect(body.jsonrpc).toBe('2.0');
      expect(body.id).toBe(3);
      const names = body.result.tools.map((tool) => tool.name);
      expect(names).toEqual([
        'push_workflow_signal',
        'handoff_role',
        'get_workflow_status',
        'update_task_issue',
      ]);
      for (const tool of body.result.tools) {
        expect(tool.inputSchema.type).toBe('object');
      }
    });
  });

  describe('JSON-RPC 2.0 Error Handling', () => {
    it('returns -32700 (400) for invalid JSON and -32600 (400) for invalid JSON-RPC envelope', async () => {
      const parseErr = await onRequestPost(
        createMcpPostContext(null, {
          authHeader: VALID_AUTH_HEADER,
          rawBody: '{not valid json',
        }).context,
      );
      expect(parseErr.status).toBe(400);
      expect(await parseErr.json()).toMatchObject({
        jsonrpc: '2.0',
        id: null,
        error: { code: JSONRPC_PARSE_ERROR },
      });

      const invalidReq = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '1.0', id: 9, method: 'ping' },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(invalidReq.status).toBe(400);
      expect(await invalidReq.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 9,
        error: { code: JSONRPC_INVALID_REQUEST },
      });

      const missingMethod = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 10 },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(missingMethod.status).toBe(400);
      expect(await missingMethod.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 10,
        error: { code: JSONRPC_INVALID_REQUEST },
      });
    });

    it('returns -32601 for unknown method and -32602 for unknown tool or invalid tools/call params', async () => {
      const unknownMethod = await onRequestPost(
        createMcpPostContext(
          { jsonrpc: '2.0', id: 11, method: 'resources/list' },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(unknownMethod.status).toBe(200);
      expect(await unknownMethod.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 11,
        error: { code: JSONRPC_METHOD_NOT_FOUND },
      });

      const unknownTool = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 12,
            method: 'tools/call',
            params: { name: 'nonexistent_tool', arguments: {} },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(unknownTool.status).toBe(200);
      expect(await unknownTool.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 12,
        error: { code: JSONRPC_INVALID_PARAMS },
      });

      const badArgs = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 13,
            method: 'tools/call',
            params: { name: 'push_workflow_signal', arguments: ['bad'] },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(badArgs.status).toBe(200);
      expect(await badArgs.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 13,
        error: { code: JSONRPC_INVALID_PARAMS },
      });
    });

    it('returns -32603 without leaking secrets when an unexpected internal error occurs', async () => {
      vi.stubGlobal('caches', undefined);
      vi.stubGlobal(
        'fetch',
        vi.fn(() => {
          throw new Error(`Boom with ${TEST_SECRET} and ${TEST_GITHUB_TOKEN}`);
        }),
      );

      // Force an unexpected throw from waitUntil inside the tool handler
      const { context } = createMcpPostContext(
        {
          jsonrpc: '2.0',
          id: 99,
          method: 'tools/call',
          params: { name: 'get_workflow_status', arguments: {} },
        },
        { authHeader: VALID_AUTH_HEADER },
      );
      Object.defineProperty(context.request, 'url', {
        get() {
          throw new Error(`Unexpected ${TEST_SECRET} ${TEST_GITHUB_TOKEN}`);
        },
      });

      const res = await onRequestPost(context);
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expectNoLeakedSecrets(rawText);
      expect(JSON.parse(rawText)).toMatchObject({
        jsonrpc: '2.0',
        id: 99,
        error: { code: JSONRPC_INTERNAL_ERROR },
      });
    });
  });

  describe('MCP Tools Execution (tools/call)', () => {
    it('executes push_workflow_signal via workflow signal write handler and invalidates edge cache', async () => {
      const cacheDelete = vi.fn().mockResolvedValue(true);
      vi.stubGlobal('caches', {
        default: {
          match: vi.fn().mockResolvedValue(undefined),
          put: vi.fn().mockResolvedValue(undefined),
          delete: cacheDelete,
        },
      });

      let createdPayload: Record<string, unknown> | null = null;
      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          if (
            url === 'https://api.github.com/repos/Clara-rgb-bit/sloop/issues' &&
            init?.method === 'POST'
          ) {
            createdPayload = JSON.parse(String(init.body)) as Record<
              string,
              unknown
            >;
            return Promise.resolve(jsonResponse({ number: 77 }, 201));
          }
          return Promise.resolve(jsonResponse({}, 404));
        }),
      );

      const { context, waitUntilMock } = createMcpPostContext(
        {
          jsonrpc: '2.0',
          id: 21,
          method: 'tools/call',
          params: {
            name: 'push_workflow_signal',
            arguments: {
              stage: 'pm_analysis',
              task: 'Add remote MCP endpoint',
              summary: 'PM validating MCP tool contracts',
              requestedBy: 'Clara-rgb-bit',
              ttlMinutes: 45,
              roles: {
                pm: {
                  stage: 'analyzing',
                  taskId: 'SL-601',
                  taskTitle: 'Add remote MCP endpoint',
                },
              },
            },
          },
        },
        { authHeader: VALID_AUTH_HEADER },
      );

      const res = await onRequestPost(context);
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expectNoLeakedSecrets(rawText);
      const rpc = JSON.parse(rawText) as {
        jsonrpc: string;
        id: number;
        result: { content: Array<{ type: string; text: string }>; isError: boolean };
      };
      expect(rpc.result.isError).toBe(false);
      expect(rpc.result.content[0]?.type).toBe('text');

      const toolResult = JSON.parse(rpc.result.content[0].text) as Record<
        string,
        unknown
      >;
      expect(toolResult).toMatchObject({
        ok: true,
        action: 'created',
        issueNumber: 77,
        signal: {
          stage: 'pm_analysis',
          task: 'Add remote MCP endpoint',
          summary: 'PM validating MCP tool contracts',
          requestedBy: 'Clara-rgb-bit',
          ttlMinutes: 45,
        },
      });
      expect(createdPayload).not.toBeNull();
      expect(cacheDelete).toHaveBeenCalledTimes(1);
      expect(waitUntilMock).toHaveBeenCalledTimes(2);
    });

    it('surfaces validation errors and missing GITHUB_TOKEN as MCP isError: true tool results', async () => {
      vi.stubGlobal('caches', undefined);

      const invalidStageRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 22,
            method: 'tools/call',
            params: {
              name: 'push_workflow_signal',
              arguments: { stage: 'invalid_stage' },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(invalidStageRes.status).toBe(200);
      const invalidRpc = (await invalidStageRes.json()) as {
        result: { content: Array<{ text: string }>; isError: boolean };
      };
      expect(invalidRpc.result.isError).toBe(true);
      expect(JSON.parse(invalidRpc.result.content[0].text)).toMatchObject({
        status: 400,
        error: 'invalid_payload',
      });

      const missingGhTokenRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 23,
            method: 'tools/call',
            params: {
              name: 'push_workflow_signal',
              arguments: { stage: 'intake_translate' },
            },
          },
          {
            env: { WORKFLOW_SIGNAL_SECRET: TEST_SECRET },
            authHeader: VALID_AUTH_HEADER,
          },
        ).context,
      );
      expect(missingGhTokenRes.status).toBe(200);
      const missingRpc = (await missingGhTokenRes.json()) as {
        result: { content: Array<{ text: string }>; isError: boolean };
      };
      expect(missingRpc.result.isError).toBe(true);
      expect(JSON.parse(missingRpc.result.content[0].text)).toMatchObject({
        status: 503,
        error: 'service_unavailable',
      });
    });

    it('executes handoff_role atomically and validates required from/to params', async () => {
      vi.stubGlobal('caches', undefined);
      const nowIso = new Date().toISOString();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
            return Promise.resolve(
              jsonResponse([
                {
                  number: 88,
                  title: '[workflow-signal] MCP Spec',
                  state: 'open',
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  labels: [{ name: 'workflow-signal' }],
                  body: JSON.stringify({
                    stage: 'pm_analysis',
                    roles: {
                      pm: {
                        roleId: 'pm',
                        stage: 'analyzing',
                        taskId: 'SL-602',
                        taskTitle: 'Remote MCP',
                      },
                    },
                  }),
                },
              ]),
            );
          }
          if (
            url === 'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/88' &&
            init?.method === 'PATCH'
          ) {
            return Promise.resolve(jsonResponse({ number: 88 }, 200));
          }
          return Promise.resolve(jsonResponse({}, 404));
        }),
      );

      // Missing required 'to' returns -32602
      const missingToRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 30,
            method: 'tools/call',
            params: { name: 'handoff_role', arguments: { from: 'pm' } },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(missingToRes.status).toBe(200);
      expect(await missingToRes.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 30,
        error: { code: JSONRPC_INVALID_PARAMS },
      });

      // Valid atomic handoff
      const handoffRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 31,
            method: 'tools/call',
            params: {
              name: 'handoff_role',
              arguments: {
                from: 'pm',
                to: 'dev-lead',
                taskId: 'SL-602',
                taskTitle: 'Remote MCP',
                statusText: 'Spec approved, handing off to dev-lead',
                prNumber: 150,
                ttlMinutes: 40,
                stage: 'dev_dispatch',
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(handoffRes.status).toBe(200);
      const rpc = (await handoffRes.json()) as {
        result: { content: Array<{ text: string }>; isError: boolean };
      };
      expect(rpc.result.isError).toBe(false);
      const parsed = JSON.parse(rpc.result.content[0].text) as {
        ok: boolean;
        action: string;
        issueNumber: number;
        signal: {
          stage: string;
          handoff: Record<string, unknown>;
          roles: Record<string, Record<string, unknown>>;
        };
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.action).toBe('updated');
      expect(parsed.issueNumber).toBe(88);
      expect(parsed.signal.stage).toBe('dev_dispatch');
      expect(parsed.signal.handoff).toMatchObject({
        from: 'pm',
        to: 'dev-lead',
        taskId: 'SL-602',
        taskTitle: 'Remote MCP',
        prNumber: 150,
      });
      expect(parsed.signal.roles.pm).toMatchObject({
        stage: 'idle',
        progress: 0,
      });
      expect(parsed.signal.roles['dev-lead']).toMatchObject({
        stage: 'accepted',
        progress: 15,
        from: 'pm',
        prNumber: 150,
      });
    });

    it('executes get_workflow_status to read live /api/workflow state even without GITHUB_TOKEN', async () => {
      vi.stubGlobal('caches', undefined);
      const nowIso = new Date().toISOString();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
          if (url === WORKFLOW_GITHUB_RUNS_URL) {
            return Promise.resolve(jsonResponse({ workflow_runs: [] }));
          }
          if (url === WORKFLOW_GITHUB_COMMITS_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
            return Promise.resolve(
              jsonResponse([
                {
                  number: 91,
                  title: '[workflow-signal] Live MCP verification',
                  state: 'open',
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  labels: [{ name: 'workflow-signal' }],
                  body: JSON.stringify({
                    stage: 'intake_translate',
                    task: 'Verify live MCP status read',
                    summary: 'Clara syncing live state via MCP',
                    updatedAt: nowIso,
                    ttlMinutes: 30,
                  }),
                },
              ]),
            );
          }
          return Promise.resolve(jsonResponse({}, 404));
        }),
      );

      const res = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 40,
            method: 'tools/call',
            params: { name: 'get_workflow_status' },
          },
          {
            env: { WORKFLOW_SIGNAL_SECRET: TEST_SECRET },
            authHeader: VALID_AUTH_HEADER,
          },
        ).context,
      );
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expectNoLeakedSecrets(rawText);
      const rpc = JSON.parse(rawText) as {
        result: { content: Array<{ text: string }>; isError: boolean };
      };
      expect(rpc.result.isError).toBe(false);
      const workflowState = JSON.parse(rpc.result.content[0].text) as Record<
        string,
        unknown
      >;
      expect(workflowState).toMatchObject({
        stage: 'intake_translate',
        requirementId: 'ISSUE #91',
        requirementTitle: 'Verify live MCP status read',
        source: 'live_github',
      });
    });
  });

  describe('Middleware security headers on /api/mcp', () => {
    it('applies all 5 _middleware.ts security headers across 200, 202, 204, 400, 401, 405, and 503 responses', async () => {
      const checkHeaders = (res: Response) => {
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(res.headers.get('X-Frame-Options')).toBe('DENY');
        expect(res.headers.get('Referrer-Policy')).toBe(
          'strict-origin-when-cross-origin',
        );
        expect(res.headers.get('Strict-Transport-Security')).toBe(
          'max-age=31536000; includeSubDomains',
        );
        expect(res.headers.get('Content-Security-Policy')).toBe(
          "default-src 'none'; frame-ancestors 'none'",
        );
      };

      const wrap = (req: Request, fn: () => Promise<Response>) =>
        apiSecurityMiddleware({ request: req, next: fn });

      // 200
      const okCtx = createMcpPostContext(
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { authHeader: VALID_AUTH_HEADER },
      ).context;
      const res200 = await wrap(okCtx.request, () => onRequestPost(okCtx));
      expect(res200.status).toBe(200);
      checkHeaders(res200);

      // 202
      const notifCtx = createMcpPostContext(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { authHeader: VALID_AUTH_HEADER },
      ).context;
      const res202 = await wrap(notifCtx.request, () => onRequestPost(notifCtx));
      expect(res202.status).toBe(202);
      checkHeaders(res202);

      // 204
      const optReq = new Request('https://sloop-4tt.pages.dev/api/mcp', {
        method: 'OPTIONS',
      });
      const res204 = await wrap(optReq, () => onRequestOptions());
      expect(res204.status).toBe(204);
      checkHeaders(res204);

      // 400
      const badJsonCtx = createMcpPostContext(null, {
        authHeader: VALID_AUTH_HEADER,
        rawBody: '{bad',
      }).context;
      const res400 = await wrap(badJsonCtx.request, () =>
        onRequestPost(badJsonCtx),
      );
      expect(res400.status).toBe(400);
      checkHeaders(res400);

      // 401
      const unauthCtx = createMcpPostContext({
        jsonrpc: '2.0',
        id: 1,
        method: 'ping',
      }).context;
      const res401 = await wrap(unauthCtx.request, () =>
        onRequestPost(unauthCtx),
      );
      expect(res401.status).toBe(401);
      checkHeaders(res401);

      // 405
      const getCtx = createMcpGetContext({ authHeader: VALID_AUTH_HEADER });
      const res405 = await wrap(getCtx.request, () => onRequestGet(getCtx));
      expect(res405.status).toBe(405);
      checkHeaders(res405);

      // 503
      const unconfCtx = createMcpPostContext(
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { env: {}, authHeader: VALID_AUTH_HEADER },
      ).context;
      const res503 = await wrap(unconfCtx.request, () =>
        onRequestPost(unconfCtx),
      );
      expect(res503.status).toBe(503);
      checkHeaders(res503);
    });
  });

  describe('P2 Edge Stability Regressions: bound waitUntil & universal JSON-RPC notifications', () => {
    it('binds context.waitUntil to context on both get_workflow_status and push_workflow_signal', async () => {
      const cachePut = vi.fn(async () => undefined);
      const cacheDelete = vi.fn(async () => true);
      vi.stubGlobal('caches', {
        default: {
          match: vi.fn(async () => undefined),
          put: cachePut,
          delete: cacheDelete,
        },
      });

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL || url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          if (url.endsWith('/issues') && init?.method === 'POST') {
            return Promise.resolve(jsonResponse({ number: 88 }, 201));
          }
          if (url === WORKFLOW_GITHUB_PULLS_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          if (url === WORKFLOW_GITHUB_RUNS_URL) {
            return Promise.resolve(jsonResponse({ workflow_runs: [] }));
          }
          if (url === WORKFLOW_GITHUB_COMMITS_URL) {
            return Promise.resolve(jsonResponse([]));
          }
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }),
      );

      class StrictExecutionContext implements WorkflowPagesContext<WorkflowEnv> {
        request: Request;
        env: WorkflowEnv;
        waitUntilCalls = 0;

        constructor(body: unknown) {
          this.request = new Request('https://sloop-4tt.pages.dev/api/mcp', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: VALID_AUTH_HEADER,
            },
            body: JSON.stringify(body),
          });
          this.env = {
            WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
            GITHUB_TOKEN: TEST_GITHUB_TOKEN,
          };
        }

        waitUntil(promise: Promise<unknown>): void {
          if (!(this instanceof StrictExecutionContext)) {
            throw new TypeError('Illegal invocation');
          }
          this.waitUntilCalls += 1;
          void promise;
        }
      }

      const readCtx = new StrictExecutionContext({
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: { name: 'get_workflow_status', arguments: {} },
      });
      const readRes = await onRequestPost(readCtx);
      expect(readRes.status).toBe(200);
      expect(readCtx.waitUntilCalls).toBeGreaterThanOrEqual(1);
      expect(cachePut).toHaveBeenCalled();

      const writeCtx = new StrictExecutionContext({
        jsonrpc: '2.0',
        id: 102,
        method: 'tools/call',
        params: {
          name: 'push_workflow_signal',
          arguments: { stage: 'pm_analysis', task: 'Verify bound waitUntil' },
        },
      });
      const writeRes = await onRequestPost(writeCtx);
      expect(writeRes.status).toBe(200);
      expect(writeCtx.waitUntilCalls).toBe(2);
      expect(cacheDelete).toHaveBeenCalledTimes(1);
    });

    it('returns HTTP 202 with empty body and Cache-Control: no-store for every valid JSON-RPC notification without id', async () => {
      for (const method of [
        'notifications/roots/list_changed',
        'notifications/progress',
        'custom/client_event',
      ]) {
        const res = await onRequestPost(
          createMcpPostContext(
            { jsonrpc: '2.0', method, params: { ok: true } },
            { authHeader: VALID_AUTH_HEADER },
          ).context,
        );
        expect(res.status).toBe(202);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.text()).toBe('');
      }
    });

    it('synthesizes gateway.loops and returns non-breaking warnings when push_workflow_signal omits optional numeric gateway metrics', async () => {
      vi.stubGlobal('caches', undefined);
      const fetchMock = vi.fn((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (url.includes('/issues?labels=workflow-signal') && url.includes('state=open')) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/issues?labels=workflow-signal') && url.includes('state=closed')) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues') && method === 'POST') {
          return Promise.resolve(
            jsonResponse(
              {
                number: 501,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/501',
              },
              201,
            ),
          );
        }
        if (url.includes('/issues/501/lock') && method === 'PUT') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse([]));
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 201,
            method: 'tools/call',
            params: {
              name: 'push_workflow_signal',
              arguments: {
                stage: 'dev_dispatch',
                task: 'Status-only gateway push',
                gateway: {
                  wcag: { status: 'pass', summary: 'WCAG 2.2 AA passed' },
                  security: { status: 'pass', summary: 'No high/critical issues' },
                },
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        result: {
          isError?: boolean;
          content: Array<{ text: string }>;
        };
      };
      expect(body.result.isError).toBeFalsy();
      const toolResult = JSON.parse(body.result.content[0].text) as {
        ok: boolean;
        warnings?: string[];
        signal?: {
          gateway?: {
            loops?: Record<string, { value: string; status: string }>;
          };
        };
      };
      expect(toolResult.ok).toBe(true);
      expect(toolResult.warnings).toBeDefined();
      expect(toolResult.warnings?.length).toBeGreaterThanOrEqual(2);
      expect(toolResult.signal?.gateway?.loops?.a11y).toMatchObject({
        value: '通过',
        status: 'pass',
      });
      expect(toolResult.signal?.gateway?.loops?.security).toMatchObject({
        value: '通过',
        status: 'pass',
      });
    });
  });

  describe('update_task_issue tool', () => {
    it('adds allowlisted labels, removes labels (ignoring 404), and posts a sanitized comment on an open trusted stitch-task issue', async () => {
      const fetchMock = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? 'GET';

          if (
            url === 'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/88' &&
            method === 'GET'
          ) {
            return jsonResponse({
              number: 88,
              state: 'open',
              user: { login: 'Clara-rgb-bit' },
              author_association: 'OWNER',
              labels: [{ name: 'stitch-task' }],
            });
          }
          if (
            url ===
              'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/88/labels' &&
            method === 'POST'
          ) {
            return jsonResponse(
              [{ name: 'stitch-task' }, { name: 'stitch-in-progress' }],
              200,
            );
          }
          if (
            url ===
              'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/88/labels/stitch-blocked' &&
            method === 'DELETE'
          ) {
            // Already absent -> 404 should be ignored
            return jsonResponse({ message: 'Label does not exist' }, 404);
          }
          if (
            url ===
              'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/88/comments' &&
            method === 'POST'
          ) {
            return jsonResponse(
              {
                html_url:
                  'https://github.com/Clara-rgb-bit/sloop/issues/88#issuecomment-999',
              },
              201,
            );
          }
          return jsonResponse({ message: 'unexpected' }, 500);
        },
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 301,
            method: 'tools/call',
            params: {
              name: 'update_task_issue',
              arguments: {
                issueNumber: 88,
                addLabels: ['stitch-in-progress'],
                removeLabels: ['stitch-blocked'],
                comment: 'Clara 已认领该任务，开始拆解规格。',
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(body.result.isError).toBe(false);
      const payload = JSON.parse(body.result.content[0].text) as {
        ok: boolean;
        issueNumber: number;
        labels: string[];
        commentUrl?: string;
      };
      expect(payload).toEqual({
        ok: true,
        issueNumber: 88,
        labels: ['stitch-task', 'stitch-in-progress'],
        commentUrl:
          'https://github.com/Clara-rgb-bit/sloop/issues/88#issuecomment-999',
      });
    });

    it('rejects arbitrary non-allowlisted labels with JSONRPC_INVALID_PARAMS without calling GitHub', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const badAddRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 302,
            method: 'tools/call',
            params: {
              name: 'update_task_issue',
              arguments: {
                issueNumber: 88,
                addLabels: ['workflow-signal'],
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(badAddRes.status).toBe(200);
      expect(await badAddRes.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 302,
        error: { code: JSONRPC_INVALID_PARAMS },
      });

      const badRemoveRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 303,
            method: 'tools/call',
            params: {
              name: 'update_task_issue',
              arguments: {
                issueNumber: 88,
                removeLabels: ['stitch-task'],
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      expect(badRemoveRes.status).toBe(200);
      expect(await badRemoveRes.json()).toMatchObject({
        jsonrpc: '2.0',
        id: 303,
        error: { code: JSONRPC_INVALID_PARAMS },
      });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects pull requests and non-stitch-task issues', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.endsWith('/issues/90')) {
            return jsonResponse({
              number: 90,
              state: 'open',
              pull_request: { url: 'https://api.github.com/repos/Clara-rgb-bit/sloop/pulls/90' },
              user: { login: 'Clara-rgb-bit' },
              author_association: 'OWNER',
              labels: [{ name: 'stitch-task' }],
            });
          }
          if (url.endsWith('/issues/91')) {
            return jsonResponse({
              number: 91,
              state: 'open',
              user: { login: 'Clara-rgb-bit' },
              author_association: 'OWNER',
              labels: [{ name: 'workflow-signal' }],
            });
          }
          return jsonResponse({ message: 'not found' }, 404);
        }),
      );

      const prRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 304,
            method: 'tools/call',
            params: {
              name: 'update_task_issue',
              arguments: {
                issueNumber: 90,
                addLabels: ['stitch-in-progress'],
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      const prBody = (await prRes.json()) as {
        result: { isError: boolean; content: Array<{ text: string }> };
      };
      expect(prBody.result.isError).toBe(true);
      expect(JSON.parse(prBody.result.content[0].text)).toMatchObject({
        error: 'invalid_target',
      });

      const nonTaskRes = await onRequestPost(
        createMcpPostContext(
          {
            jsonrpc: '2.0',
            id: 305,
            method: 'tools/call',
            params: {
              name: 'update_task_issue',
              arguments: {
                issueNumber: 91,
                addLabels: ['stitch-in-progress'],
              },
            },
          },
          { authHeader: VALID_AUTH_HEADER },
        ).context,
      );
      const nonTaskBody = (await nonTaskRes.json()) as {
        result: { isError: boolean; content: Array<{ text: string }> };
      };
      expect(nonTaskBody.result.isError).toBe(true);
      expect(JSON.parse(nonTaskBody.result.content[0].text)).toMatchObject({
        error: 'missing_stitch_task_label',
      });
    });
  });
});
