import {
  GITHUB_API_BASE,
  GITHUB_REPO,
  MAX_SUMMARY_LENGTH,
  MAX_TASK_LENGTH,
  STITCH_TASK_LABEL,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from '../_workflow/types';
import {
  extractBearerToken,
  onRequestPost as workflowOnRequestPost,
  sanitizeGitHubHandle,
  sanitizeShortText,
  timingSafeEqualString,
} from '../workflow';

const USER_AGENT =
  'sloop-workflow-dispatch/1.0 (+https://github.com/Clara-rgb-bit/sloop)';

const ALLOWED_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3'] as const);
type DispatchPriority = 'P0' | 'P1' | 'P2' | 'P3';

const ALLOWED_ALTITUDES = new Set(['HIGH', 'MEDIUM', 'LOW'] as const);
type DispatchAltitude = 'HIGH' | 'MEDIUM' | 'LOW';

const LOOP_ID_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;
const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_TARGET_ROLE_LENGTH = 40;

interface ValidatedDispatchPayload {
  title: string;
  description?: string;
  priority: DispatchPriority;
  altitude: DispatchAltitude;
  loopId?: string;
  targetRole?: string;
  requestedBy?: string;
}

function noStoreJson(
  body: unknown,
  status: number,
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

function createAbortSignal(timeoutMs = 8000): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeTitle(value: string): string | undefined {
  // Strip backticks and markdown heading/control characters before short-text normalization
  const withoutMarkdownInjection = value.replace(/[`]/g, '').replace(/^#+\s*/, '');
  return sanitizeShortText(withoutMarkdownInjection, MAX_TITLE_LENGTH);
}

function sanitizeDescription(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n');
  let cleaned = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code === 0x0a || code === 0x09) {
      cleaned += normalized[i];
    } else if (code < 0x20 || code === 0x7f) {
      cleaned += ' ';
    } else if (code !== 0x3c && code !== 0x3e) {
      cleaned += normalized[i];
    }
  }
  return cleaned.replace(/```/g, "'''").trim();
}

function validateDispatchPayload(
  raw: unknown,
):
  | { ok: true; value: ValidatedDispatchPayload }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      error: 'Request body must be a JSON object.',
    };
  }

  if (typeof raw.title !== 'string') {
    return {
      ok: false,
      error: "'title' is required and must be a non-empty string (1-120 chars).",
    };
  }
  const trimmedTitle = raw.title.trim();
  if (trimmedTitle.length === 0 || trimmedTitle.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      error: "'title' must be between 1 and 120 characters.",
    };
  }
  const sanitizedTitle = sanitizeTitle(trimmedTitle);
  if (!sanitizedTitle) {
    return {
      ok: false,
      error: "'title' must contain valid visible characters.",
    };
  }

  let description: string | undefined;
  if (raw.description !== undefined && raw.description !== null) {
    if (typeof raw.description !== 'string') {
      return {
        ok: false,
        error: "'description' must be a string.",
      };
    }
    const trimmedDesc = raw.description.trim();
    if (trimmedDesc.length > MAX_DESCRIPTION_LENGTH) {
      return {
        ok: false,
        error: `'description' must not exceed ${MAX_DESCRIPTION_LENGTH} characters.`,
      };
    }
    if (trimmedDesc.length > 0) {
      const sanitizedDesc = sanitizeDescription(trimmedDesc);
      if (sanitizedDesc) {
        description = sanitizedDesc;
      }
    }
  }

  let priority: DispatchPriority = 'P1';
  if (raw.priority !== undefined && raw.priority !== null && raw.priority !== '') {
    if (
      typeof raw.priority !== 'string' ||
      !ALLOWED_PRIORITIES.has(raw.priority.trim() as DispatchPriority)
    ) {
      return {
        ok: false,
        error: "'priority' must be one of: P0, P1, P2, P3.",
      };
    }
    priority = raw.priority.trim() as DispatchPriority;
  }

  let altitude: DispatchAltitude = 'MEDIUM';
  if (raw.altitude !== undefined && raw.altitude !== null && raw.altitude !== '') {
    if (
      typeof raw.altitude !== 'string' ||
      !ALLOWED_ALTITUDES.has(raw.altitude.trim() as DispatchAltitude)
    ) {
      return {
        ok: false,
        error: "'altitude' must be one of: HIGH, MEDIUM, LOW.",
      };
    }
    altitude = raw.altitude.trim() as DispatchAltitude;
  }

  let loopId: string | undefined;
  if (raw.loopId !== undefined && raw.loopId !== null && raw.loopId !== '') {
    if (typeof raw.loopId !== 'string') {
      return {
        ok: false,
        error: "'loopId' must be a string.",
      };
    }
    const trimmedLoopId = raw.loopId.trim();
    if (!LOOP_ID_PATTERN.test(trimmedLoopId)) {
      return {
        ok: false,
        error:
          "'loopId' must be 1-32 characters matching alphanumeric, underscore, or hyphen.",
      };
    }
    loopId = trimmedLoopId;
  }

  let targetRole: string | undefined;
  if (
    raw.targetRole !== undefined &&
    raw.targetRole !== null &&
    raw.targetRole !== ''
  ) {
    if (typeof raw.targetRole !== 'string') {
      return {
        ok: false,
        error: "'targetRole' must be a string.",
      };
    }
    const trimmedRole = raw.targetRole.trim();
    if (trimmedRole.length > MAX_TARGET_ROLE_LENGTH) {
      return {
        ok: false,
        error: `'targetRole' must not exceed ${MAX_TARGET_ROLE_LENGTH} characters.`,
      };
    }
    const sanitizedRole = sanitizeShortText(
      trimmedRole.replace(/[`]/g, ''),
      MAX_TARGET_ROLE_LENGTH,
    );
    if (!sanitizedRole) {
      return {
        ok: false,
        error: "'targetRole' must contain valid visible characters.",
      };
    }
    targetRole = sanitizedRole;
  }

  let requestedBy: string | undefined;
  if (
    raw.requestedBy !== undefined &&
    raw.requestedBy !== null &&
    raw.requestedBy !== ''
  ) {
    if (typeof raw.requestedBy !== 'string') {
      return {
        ok: false,
        error: "'requestedBy' must be a valid GitHub handle string.",
      };
    }
    const sanitizedHandle = sanitizeGitHubHandle(raw.requestedBy);
    if (!sanitizedHandle) {
      return {
        ok: false,
        error:
          "'requestedBy' must be a valid GitHub username handle (no emails or PII).",
      };
    }
    requestedBy = sanitizedHandle;
  }

  return {
    ok: true,
    value: {
      title: sanitizedTitle,
      ...(description ? { description } : {}),
      priority,
      altitude,
      ...(loopId ? { loopId } : {}),
      ...(targetRole ? { targetRole } : {}),
      ...(requestedBy ? { requestedBy } : {}),
    },
  };
}

function buildTaskIssueBody(
  payload: ValidatedDispatchPayload,
  dispatchedAtIso: string,
): string {
  const metadataLines = [
    `- **source**: \`web-dispatch\``,
    `- **priority**: \`${payload.priority}\``,
    `- **altitude**: \`${payload.altitude}\``,
    ...(payload.loopId ? [`- **loopId**: \`${payload.loopId}\``] : []),
    ...(payload.targetRole
      ? [`- **targetRole**: \`${payload.targetRole}\``]
      : []),
    ...(payload.requestedBy
      ? [`- **requestedBy**: \`@${payload.requestedBy}\``]
      : []),
    `- **dispatchedAt**: \`${dispatchedAtIso}\``,
  ];

  const descriptionSection = payload.description
    ? payload.description
    : '_未提供补充描述，待 Clara 与对应角色负责人进一步细化。_';

  return [
    '## 任务描述',
    '',
    descriptionSection,
    '',
    '## 派发元数据',
    '',
    ...metadataLines,
    '',
    '---',
    '_Lifecycle: Clara patrol claims via `stitch-in-progress` (or marks `stitch-blocked`), and the implementing PR closes this issue automatically via `Closes #<issue>` upon squash-merge._',
  ].join('\n');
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

export async function onRequestPost(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  const serverSecret =
    context.env?.TASK_DISPATCH_SECRET?.trim() ||
    context.env?.WORKFLOW_SIGNAL_SECRET?.trim();
  const githubToken = context.env?.GITHUB_TOKEN?.trim();

  if (!serverSecret || !githubToken) {
    const missing: string[] = [];
    if (!serverSecret) {
      missing.push('TASK_DISPATCH_SECRET (or WORKFLOW_SIGNAL_SECRET)');
    }
    if (!githubToken) {
      missing.push('GITHUB_TOKEN');
    }
    return noStoreJson(
      {
        error: 'service_unavailable',
        message: `Task dispatch endpoint is not configured (missing: ${missing.join(', ')}).`,
      },
      503,
    );
  }

  const bearer = extractBearerToken(
    context.request.headers.get('Authorization'),
  );
  if (!bearer || !timingSafeEqualString(bearer, serverSecret)) {
    return noStoreJson(
      {
        error: 'unauthorized',
        message: 'Missing or invalid Bearer token.',
      },
      401,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await context.request.json();
  } catch {
    return noStoreJson(
      {
        error: 'invalid_payload',
        message: 'Request body must be valid JSON.',
      },
      400,
    );
  }

  const validation = validateDispatchPayload(rawBody);
  if (!validation.ok) {
    return noStoreJson(
      {
        error: 'invalid_payload',
        message: validation.error,
      },
      400,
    );
  }

  const payload = validation.value;
  const dispatchedAtIso = new Date().toISOString();
  const issueTitle = `[Task][${payload.priority}] ${payload.title}`;
  const issueBody = buildTaskIssueBody(payload, dispatchedAtIso);
  const issueLabels = [STITCH_TASK_LABEL];

  const ghHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
    Authorization: `Bearer ${githubToken}`,
    'Content-Type': 'application/json',
  };

  let issueNumber: number;
  let issueUrl: string;
  let returnedLabels: string[] = [...issueLabels];

  try {
    const signal = createAbortSignal(8000);
    const ghRes = await fetch(`${GITHUB_API_BASE}/issues`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels: issueLabels,
      }),
      ...(signal ? { signal } : {}),
    });

    if (ghRes.status === 401 || ghRes.status === 403) {
      return noStoreJson(
        {
          error: 'github_permission_denied',
          message: `GitHub API returned HTTP ${ghRes.status}. Ensure GITHUB_TOKEN has Issues: Read & Write permission on ${GITHUB_REPO}.`,
        },
        403,
      );
    }

    if (!ghRes.ok) {
      return noStoreJson(
        {
          error: 'github_upstream_error',
          message: `GitHub API returned HTTP ${ghRes.status} while creating the task issue.`,
        },
        502,
      );
    }

    const created = (await ghRes.json()) as {
      number?: unknown;
      html_url?: unknown;
      labels?: unknown;
    };

    if (typeof created?.number !== 'number' || !Number.isFinite(created.number)) {
      return noStoreJson(
        {
          error: 'github_upstream_error',
          message: 'GitHub API returned an invalid issue payload.',
        },
        502,
      );
    }

    issueNumber = created.number;
    issueUrl =
      typeof created.html_url === 'string' &&
      created.html_url.startsWith('https://')
        ? created.html_url
        : `https://github.com/${GITHUB_REPO}/issues/${issueNumber}`;
    if (Array.isArray(created.labels)) {
      const parsedLabels = created.labels
        .map((label) =>
          typeof label === 'string'
            ? label
            : label &&
                typeof label === 'object' &&
                typeof (label as { name?: unknown }).name === 'string'
              ? ((label as { name: string }).name)
              : null,
        )
        .filter((name): name is string => Boolean(name));
      if (parsedLabels.length > 0) {
        returnedLabels = parsedLabels;
      }
    }
  } catch {
    return noStoreJson(
      {
        error: 'github_upstream_error',
        message: 'Network error communicating with GitHub API.',
      },
      502,
    );
  }

  // Best-effort live workflow signal update (intake_translate)
  let signalUpdated = false;
  let warning: string | undefined;
  const signalSecret = context.env?.WORKFLOW_SIGNAL_SECRET?.trim();

  if (!signalSecret) {
    warning =
      'GitHub Issue created, but WORKFLOW_SIGNAL_SECRET is not configured so live workflow signal was not updated.';
  } else {
    try {
      const signalUrl = new URL('/api/workflow/signal', context.request.url);
      const taskText =
        sanitizeShortText(`#${issueNumber} ${payload.title}`, MAX_TASK_LENGTH) ??
        `#${issueNumber}`;
      const summaryText =
        sanitizeShortText(
          `Web 任务派发 #${issueNumber} · ${payload.title}`,
          MAX_SUMMARY_LENGTH,
        ) ?? `Web 任务派发 #${issueNumber}`;
      const statusText =
        sanitizeShortText(
          `已接收 Web 派发任务 #${issueNumber}`,
          MAX_SUMMARY_LENGTH,
        ) ?? `已接收 Web 派发任务 #${issueNumber}`;

      const signalBody: Record<string, unknown> = {
        stage: 'intake_translate',
        taskId: `ISSUE #${issueNumber}`,
        task: taskText,
        summary: summaryText,
        ...(payload.requestedBy ? { requestedBy: payload.requestedBy } : {}),
        roles: {
          clara: {
            stage: 'accepted',
            taskId: `ISSUE #${issueNumber}`,
            taskTitle: payload.title,
            progress: 15,
            statusText,
          },
        },
      };

      const syntheticRequest = new Request(signalUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${signalSecret}`,
        },
        body: JSON.stringify(signalBody),
      });

      const signalRes = await workflowOnRequestPost({
        request: syntheticRequest,
        env: context.env,
        waitUntil:
          typeof context.waitUntil === 'function'
            ? context.waitUntil.bind(context)
            : () => {},
      });

      if (signalRes.ok) {
        signalUpdated = true;
      } else {
        warning = `GitHub Issue #${issueNumber} created, but live workflow signal update returned HTTP ${signalRes.status}.`;
      }
    } catch {
      warning = `GitHub Issue #${issueNumber} created, but live workflow signal update encountered an error.`;
    }
  }

  return noStoreJson(
    {
      ok: true,
      issueNumber,
      issueUrl,
      title: issueTitle,
      labels: returnedLabels,
      signalUpdated,
      ...(warning ? { warning } : {}),
    },
    201,
  );
}
