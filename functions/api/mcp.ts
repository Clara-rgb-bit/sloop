import {
  extractBearerToken,
  onRequestGet as workflowOnRequestGet,
  onRequestPost as workflowOnRequestPost,
  timingSafeEqualString,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from './workflow';

export const MCP_SERVER_NAME = 'sloop-workflow-mcp';
export const MCP_SERVER_VERSION = '1.0.0';
export const MCP_DEFAULT_PROTOCOL_VERSION = '2025-03-26';

const SUPPORTED_PROTOCOL_VERSIONS: ReadonlySet<string> = new Set([
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

export const JSONRPC_PARSE_ERROR = -32700;
export const JSONRPC_INVALID_REQUEST = -32600;
export const JSONRPC_METHOD_NOT_FOUND = -32601;
export const JSONRPC_INVALID_PARAMS = -32602;
export const JSONRPC_INTERNAL_ERROR = -32603;

type JsonRpcId = string | number | null;

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const CANONICAL_ROLE_ENUM = [
  'clara',
  'pm',
  'dev-lead',
  'qa-lead',
  'artist',
  'a11y',
  'perf',
  'security',
  'dev-eng',
  'qa-eng',
  'ops',
] as const;

const WRITE_STAGE_ENUM = [
  'intake_translate',
  'pm_analysis',
  'dev_dispatch',
  'idle',
] as const;

const ROLE_STAGE_ENUM = [
  'idle',
  'accepted',
  'received',
  'working',
  'developing',
  'designing',
  'testing',
  'analyzing',
  'review',
  'ci',
  'handed_off',
  'done',
] as const;

const GATEWAY_STATUS_ENUM = ['pass', 'warn', 'fail', 'pending'] as const;

const HANDOFF_INPUT_SCHEMA = {
  type: 'object',
  description:
    'Atomic handoff transitioning sender role to idle (0%) and receiver role to accepted (15%).',
  properties: {
    from: {
      type: 'string',
      description: `Sender canonical role ID (${CANONICAL_ROLE_ENUM.join(', ')}) or supported alias.`,
    },
    to: {
      type: 'string',
      description: `Receiver canonical role ID (${CANONICAL_ROLE_ENUM.join(', ')}) or supported alias.`,
    },
    taskId: {
      type: 'string',
      description: 'Optional task identifier (max 48 chars).',
    },
    taskTitle: {
      type: 'string',
      description: 'Optional task title (max 120 chars).',
    },
    statusText: {
      type: 'string',
      description: 'Optional short handoff status message (max 140 chars).',
    },
    prNumber: {
      type: ['integer', 'null'],
      description: 'Optional linked GitHub PR number (positive integer or null).',
    },
    ttlMinutes: {
      type: 'number',
      description: 'Optional TTL in minutes (1–120, default 30).',
    },
  },
  required: ['from', 'to'],
  additionalProperties: false,
} as const;

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'push_workflow_signal',
    description:
      'Push a live workflow signal to Clara-rgb-bit/sloop (backed by POST /api/workflow/signal). Supports pre-PR stage updates (intake_translate, pm_analysis, dev_dispatch, idle), per-role task states, atomic handoffs, and gateway telemetry.',
    inputSchema: {
      type: 'object',
      properties: {
        stage: {
          type: 'string',
          enum: [...WRITE_STAGE_ENUM],
          description:
            'Overall pre-PR workflow stage (intake_translate, pm_analysis, dev_dispatch) or idle to clear the active signal.',
        },
        task: {
          type: 'string',
          description: 'Short task title (max 120 chars).',
        },
        summary: {
          type: 'string',
          description:
            'Short status summary displayed in the live broadcast bar (max 140 chars).',
        },
        requestedBy: {
          type: 'string',
          description: 'GitHub username handle (optional leading @; no emails/PII).',
        },
        ttlMinutes: {
          type: 'number',
          description: 'Signal TTL in minutes (positive number, default 30, max 120).',
        },
        roles: {
          type: 'object',
          description:
            'Map of canonical role ID (or alias) to per-role task state.',
          additionalProperties: {
            type: 'object',
            properties: {
              stage: {
                type: 'string',
                enum: [...ROLE_STAGE_ENUM],
                description: 'Role task stage.',
              },
              taskId: { type: 'string' },
              taskTitle: { type: 'string' },
              progress: {
                type: 'number',
                minimum: 0,
                maximum: 100,
              },
              statusText: { type: 'string' },
              from: { type: ['string', 'null'] },
              prNumber: { type: ['integer', 'null'] },
              ttlMinutes: { type: 'number' },
            },
            required: ['stage'],
          },
        },
        handoff: HANDOFF_INPUT_SCHEMA,
        gateway: {
          type: 'object',
          description:
            'Specialized gateway telemetry (wcag, security, loops). Recommended: populate wcag.complianceRate, security.blockingAlerts, and loops.perf for full dashboard pills (omitted optional metrics return non-breaking warnings).',
          properties: {
            wcag: {
              type: 'object',
              properties: {
                status: { type: 'string', enum: [...GATEWAY_STATUS_ENUM] },
                complianceRate: {
                  type: 'number',
                  minimum: 0,
                  maximum: 100,
                  description:
                    'Recommended WCAG AA compliance percentage (0-100). Omitting returns a non-breaking warning and preserves prior numeric rate if available.',
                },
                summary: { type: 'string' },
              },
              required: ['status'],
            },
            security: {
              type: 'object',
              properties: {
                status: { type: 'string', enum: [...GATEWAY_STATUS_ENUM] },
                highVulnCount: { type: 'integer', minimum: 0 },
                criticalVulnCount: { type: 'integer', minimum: 0 },
                blockingAlerts: {
                  type: 'integer',
                  minimum: 0,
                  description:
                    'Recommended count of blocking security alerts. Omitting returns a non-breaking warning and preserves prior count if available.',
                },
                summary: { type: 'string' },
              },
              required: ['status'],
            },
            loops: {
              type: 'object',
              description:
                'Per-specialized-loop pill values (a11y, perf, security). Missing a11y/security entries are synthesized from wcag/security; omitting perf returns a non-breaking warning.',
              additionalProperties: {
                type: 'object',
                properties: {
                  status: { type: 'string', enum: [...GATEWAY_STATUS_ENUM] },
                  value: { type: 'string' },
                },
                required: ['value'],
              },
            },
          },
        },
      },
    },
  },
  {
    name: 'handoff_role',
    description:
      'Atomically hand off a task from one canonical role (from) to another (to), transitioning the sender to idle (0%) and activating the receiver at accepted (15%).',
    inputSchema: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: `Sender canonical role ID (${CANONICAL_ROLE_ENUM.join(', ')}) or supported alias.`,
        },
        to: {
          type: 'string',
          description: `Receiver canonical role ID (${CANONICAL_ROLE_ENUM.join(', ')}) or supported alias.`,
        },
        taskId: {
          type: 'string',
          description: 'Optional task identifier (max 48 chars).',
        },
        taskTitle: {
          type: 'string',
          description: 'Optional task title (max 120 chars).',
        },
        statusText: {
          type: 'string',
          description: 'Optional handoff status text (max 140 chars).',
        },
        prNumber: {
          type: ['integer', 'null'],
          description: 'Optional linked GitHub PR number.',
        },
        ttlMinutes: {
          type: 'number',
          description: 'Optional TTL in minutes (1–120, default 30).',
        },
        stage: {
          type: 'string',
          enum: [...WRITE_STAGE_ENUM],
          description: 'Optional overall pre-PR workflow stage to set alongside the handoff.',
        },
        summary: {
          type: 'string',
          description: 'Optional top-level broadcast summary (max 140 chars).',
        },
        requestedBy: {
          type: 'string',
          description: 'Optional GitHub username handle.',
        },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_workflow_status',
    description:
      'Read the current live /api/workflow state for Clara-rgb-bit/sloop, including overall stage, active owners, per-role task states, last handoff, and gateway telemetry.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

function noStoreJson(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function jsonRpcResult(id: JsonRpcId, result: unknown, status = 200): Response {
  return noStoreJson(
    {
      jsonrpc: '2.0',
      id,
      result,
    },
    status,
  );
}

function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  status = 200,
): Response {
  return noStoreJson(
    {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
      },
    },
    status,
  );
}

function authenticateMcpRequest(
  context: WorkflowPagesContext<WorkflowEnv>,
): Response | null {
  const secret = context.env?.WORKFLOW_SIGNAL_SECRET?.trim();
  if (!secret) {
    return noStoreJson(
      {
        error: 'service_unavailable',
        message:
          'MCP endpoint is not configured (WORKFLOW_SIGNAL_SECRET is required).',
      },
      503,
    );
  }

  const bearer = extractBearerToken(
    context.request.headers.get('Authorization'),
  );
  if (!bearer || !timingSafeEqualString(bearer, secret)) {
    return noStoreJson(
      {
        error: 'unauthorized',
        message: 'Missing or invalid Bearer token.',
      },
      401,
    );
  }

  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseJsonRpcRequest(
  raw: unknown,
):
  | { ok: true; value: JsonRpcRequest }
  | { ok: false; id: JsonRpcId; message: string } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      id: null,
      message: 'Invalid Request: JSON-RPC payload must be a JSON object.',
    };
  }

  let id: JsonRpcId | undefined;
  if ('id' in raw && raw.id !== undefined) {
    if (
      typeof raw.id === 'string' ||
      (typeof raw.id === 'number' && Number.isFinite(raw.id)) ||
      raw.id === null
    ) {
      id = raw.id;
    } else {
      return {
        ok: false,
        id: null,
        message:
          "Invalid Request: 'id' must be a string, finite number, or null.",
      };
    }
  }

  const safeId: JsonRpcId = id ?? null;
  if (raw.jsonrpc !== '2.0') {
    return {
      ok: false,
      id: safeId,
      message: "Invalid Request: 'jsonrpc' must be '2.0'.",
    };
  }

  if (typeof raw.method !== 'string' || !raw.method.trim()) {
    return {
      ok: false,
      id: safeId,
      message: "Invalid Request: 'method' must be a non-empty string.",
    };
  }

  let params: Record<string, unknown> | undefined;
  if ('params' in raw && raw.params !== undefined) {
    if (!isPlainObject(raw.params)) {
      return {
        ok: false,
        id: safeId,
        message: "Invalid Request: 'params' must be a JSON object.",
      };
    }
    params = raw.params;
  }

  return {
    ok: true,
    value: {
      jsonrpc: '2.0',
      ...(id !== undefined ? { id } : {}),
      method: raw.method.trim(),
      ...(params !== undefined ? { params } : {}),
    },
  };
}

function buildToolTextResponse(
  id: JsonRpcId,
  payload: unknown,
  isError = false,
): Response {
  return jsonRpcResult(id, {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload),
      },
    ],
    isError,
  });
}

async function parseResponseBodySafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return {
      error: 'invalid_upstream_response',
      status: response.status,
    };
  }
}

async function invokeWorkflowSignalWrite(
  context: WorkflowPagesContext<WorkflowEnv>,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const signalUrl = new URL('/api/workflow/signal', context.request.url);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const authHeader = context.request.headers.get('Authorization');
  if (authHeader) {
    headers.Authorization = authHeader;
  }

  const syntheticRequest = new Request(signalUrl.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const response = await workflowOnRequestPost({
    request: syntheticRequest,
    env: context.env,
    waitUntil:
      typeof context.waitUntil === 'function'
        ? context.waitUntil.bind(context)
        : () => {},
  });

  const body = await parseResponseBodySafe(response);
  return {
    ok: response.ok,
    status: response.status,
    body,
  };
}

async function invokeWorkflowStatusRead(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const workflowUrl = new URL('/api/workflow', context.request.url);
  const syntheticRequest = new Request(workflowUrl.toString(), {
    method: 'GET',
  });

  const response = await workflowOnRequestGet({
    request: syntheticRequest,
    env: context.env,
    waitUntil:
      typeof context.waitUntil === 'function'
        ? context.waitUntil.bind(context)
        : () => {},
  });

  const body = await parseResponseBodySafe(response);
  return {
    ok: response.ok,
    status: response.status,
    body,
  };
}

async function handleToolsCall(
  id: JsonRpcId,
  params: Record<string, unknown> | undefined,
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  if (!params || typeof params.name !== 'string' || !params.name.trim()) {
    return jsonRpcError(
      id,
      JSONRPC_INVALID_PARAMS,
      "Invalid params: 'name' must be a non-empty string.",
    );
  }

  const toolName = params.name.trim();
  let args: Record<string, unknown> = {};
  if ('arguments' in params && params.arguments !== undefined) {
    if (!isPlainObject(params.arguments)) {
      return jsonRpcError(
        id,
        JSONRPC_INVALID_PARAMS,
        "Invalid params: 'arguments' must be a JSON object.",
      );
    }
    args = params.arguments;
  }

  if (toolName === 'push_workflow_signal') {
    const result = await invokeWorkflowSignalWrite(context, args);
    return buildToolTextResponse(
      id,
      result.ok
        ? result.body
        : {
            status: result.status,
            ...(isPlainObject(result.body)
              ? result.body
              : { error: 'signal_write_failed' }),
          },
      !result.ok,
    );
  }

  if (toolName === 'handoff_role') {
    if (
      typeof args.from !== 'string' ||
      !args.from.trim() ||
      typeof args.to !== 'string' ||
      !args.to.trim()
    ) {
      return jsonRpcError(
        id,
        JSONRPC_INVALID_PARAMS,
        "Invalid params for 'handoff_role': 'from' and 'to' role IDs are required strings.",
      );
    }

    const handoffPayload: Record<string, unknown> = {
      handoff: {
        from: args.from,
        to: args.to,
        ...(args.taskId !== undefined ? { taskId: args.taskId } : {}),
        ...(args.taskTitle !== undefined ? { taskTitle: args.taskTitle } : {}),
        ...(args.statusText !== undefined
          ? { statusText: args.statusText }
          : {}),
        ...(args.prNumber !== undefined ? { prNumber: args.prNumber } : {}),
        ...(args.ttlMinutes !== undefined
          ? { ttlMinutes: args.ttlMinutes }
          : {}),
      },
      ...(args.stage !== undefined ? { stage: args.stage } : {}),
      ...(args.summary !== undefined ? { summary: args.summary } : {}),
      ...(args.taskTitle !== undefined ? { task: args.taskTitle } : {}),
      ...(args.ttlMinutes !== undefined ? { ttlMinutes: args.ttlMinutes } : {}),
      ...(args.requestedBy !== undefined
        ? { requestedBy: args.requestedBy }
        : {}),
    };

    const result = await invokeWorkflowSignalWrite(context, handoffPayload);
    return buildToolTextResponse(
      id,
      result.ok
        ? result.body
        : {
            status: result.status,
            ...(isPlainObject(result.body)
              ? result.body
              : { error: 'handoff_failed' }),
          },
      !result.ok,
    );
  }

  if (toolName === 'get_workflow_status') {
    const result = await invokeWorkflowStatusRead(context);
    return buildToolTextResponse(
      id,
      result.ok
        ? result.body
        : {
            status: result.status,
            ...(isPlainObject(result.body)
              ? result.body
              : { error: 'workflow_read_failed' }),
          },
      !result.ok,
    );
  }

  return jsonRpcError(
    id,
    JSONRPC_INVALID_PARAMS,
    `Unknown tool: '${toolName.slice(0, 64)}'.`,
  );
}

export async function onRequestPost(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const authError = authenticateMcpRequest(context);
  if (authError) {
    return authError;
  }

  let rawBody: unknown;
  try {
    rawBody = await context.request.json();
  } catch {
    return jsonRpcError(
      null,
      JSONRPC_PARSE_ERROR,
      'Parse error: request body must be valid JSON.',
      400,
    );
  }

  const parsed = parseJsonRpcRequest(rawBody);
  if (!parsed.ok) {
    return jsonRpcError(parsed.id, JSONRPC_INVALID_REQUEST, parsed.message, 400);
  }

  const { id, method, params } = parsed.value;
  const responseId: JsonRpcId = id ?? null;

  try {
    if (id === undefined) {
      return new Response(null, {
        status: 202,
        headers: {
          'Cache-Control': 'no-store',
        },
      });
    }

    if (
      method === 'notifications/initialized' ||
      method === 'notifications/cancelled'
    ) {
      return jsonRpcResult(responseId, {});
    }

    if (method === 'initialize') {
      const requestedVersion =
        params && typeof params.protocolVersion === 'string'
          ? params.protocolVersion.trim()
          : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : MCP_DEFAULT_PROTOCOL_VERSION;

      return jsonRpcResult(responseId, {
        protocolVersion,
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
      });
    }

    if (method === 'ping') {
      return jsonRpcResult(responseId, {});
    }

    if (method === 'tools/list') {
      return jsonRpcResult(responseId, {
        tools: MCP_TOOLS,
      });
    }

    if (method === 'tools/call') {
      return await handleToolsCall(responseId, params, context);
    }

    return jsonRpcError(
      responseId,
      JSONRPC_METHOD_NOT_FOUND,
      `Method not found: '${method.slice(0, 64)}'.`,
    );
  } catch {
    return jsonRpcError(
      responseId,
      JSONRPC_INTERNAL_ERROR,
      'Internal error while processing MCP request.',
    );
  }
}

export async function onRequestGet(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const authError = authenticateMcpRequest(context);
  if (authError) {
    return authError;
  }

  return noStoreJson(
    {
      error: 'method_not_allowed',
      message:
        'This MCP endpoint uses JSON-RPC 2.0 over HTTP POST; SSE GET streams are not supported.',
    },
    405,
    {
      Allow: 'POST, OPTIONS',
    },
  );
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'POST, OPTIONS',
      'Cache-Control': 'no-store',
    },
  });
}
