import {
  isForbiddenPrototypeKey,
  isTrustedPullRequest,
  isTrustedWorkflowRun,
  normalizeQueuedTasks,
} from '../../../shared/workflowEngine';
import {
  DEFAULT_SIGNAL_TTL_MINUTES,
  GITHUB_HANDLE_PATTERN,
  MAX_CLOCK_SKEW_MS,
  MAX_SIGNAL_TTL_MINUTES,
  MAX_SUMMARY_LENGTH,
  MAX_TASK_LENGTH,
  PRE_PR_STAGE_ALLOWLIST,
  TRUSTED_AUTHOR_ASSOCIATIONS,
  TRUSTED_AUTHOR_LOGINS,
  WORKFLOW_SIGNAL_LABEL,
  WORKFLOW_SIGNAL_TITLE_PREFIX,
  type EdgeGatewayCheckStatus,
  type EdgeGatewayLoopStatus,
  type EdgeGatewaySecurity,
  type EdgeGatewayTelemetry,
  type EdgeGatewayWcag,
  type EdgeQueuedTaskItem,
  type EdgeRoleTaskState,
  type EdgeWorkflowHandoffEvent,
  type ExtractedRawHandoffInput,
  type ExtractedRawRoleInput,
  type ExtractedRawSignal,
  type ParsedWorkflowSignal,
  type PrePrWorkflowStageId,
  type RawGitHubIssue,
  type RawGitHubIssueComment,
  type RawGitHubIssueLabel,
  type ValidatedWritePayload,
  type WorkflowSignalWriteStageId,
} from './types';

export { isTrustedPullRequest, isTrustedWorkflowRun };
import {
  VALID_GATEWAY_STATUSES,
  applyHandoffTransition,
  buildRoleTaskState,
  mergeGatewayTelemetry,
  normalizeRoleId,
  normalizeRoleTaskStage,
  pruneExpiredRoles,
} from './roles';

export function sanitizeShortText(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  let stripped = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      stripped += ' ';
    } else if (code !== 0x3c && code !== 0x3e) {
      stripped += value[i];
    }
  }
  const cleaned = stripped.replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLength
    ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
    : cleaned;
}

export function sanitizeGitHubHandle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || !GITHUB_HANDLE_PATTERN.test(trimmed)) {
    return undefined;
  }
  return trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
}

export function normalizeSignalTtlMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_SIGNAL_TTL_MINUTES;
  }
  return Math.min(MAX_SIGNAL_TTL_MINUTES, Math.max(1, Math.round(value)));
}

export function parseIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

export function parsePositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}

export function parseNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

export function parseGatewayStatus(value: unknown): EdgeGatewayCheckStatus | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toLowerCase();
  return VALID_GATEWAY_STATUSES.has(key)
    ? (key as EdgeGatewayCheckStatus)
    : undefined;
}

export function parseRawRoleEntry(
  roleKey: string,
  raw: unknown,
): ExtractedRawRoleInput | null {
  const roleId = normalizeRoleId(
    raw && typeof raw === 'object' && !Array.isArray(raw) && typeof (raw as Record<string, unknown>).roleId === 'string'
      ? (raw as Record<string, unknown>).roleId
      : roleKey,
  );
  if (!roleId || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const stage = normalizeRoleTaskStage(obj.stage ?? obj.roleStage);
  if (!stage) return null;

  const progress =
    typeof obj.progress === 'number' && Number.isFinite(obj.progress)
      ? Math.min(100, Math.max(0, Math.round(obj.progress)))
      : undefined;

  return {
    roleId,
    taskId: sanitizeShortText(obj.taskId, 48),
    taskTitle: sanitizeShortText(obj.taskTitle ?? obj.task, MAX_TASK_LENGTH),
    stage,
    progress,
    statusText: sanitizeShortText(obj.statusText ?? obj.summary, MAX_SUMMARY_LENGTH),
    from:
      obj.from === null
        ? null
        : obj.from !== undefined
          ? (normalizeRoleId(obj.from) ?? null)
          : undefined,
    prNumber:
      obj.prNumber === undefined
        ? undefined
        : obj.prNumber === null
          ? null
          : parsePositiveInt(obj.prNumber),
    updatedAt: parseIsoTimestamp(obj.updatedAt),
    ttlMinutes:
      typeof obj.ttlMinutes === 'number' &&
      Number.isFinite(obj.ttlMinutes) &&
      obj.ttlMinutes > 0
        ? normalizeSignalTtlMinutes(obj.ttlMinutes)
        : undefined,
  };
}

export function parseRawHandoff(raw: unknown): ExtractedRawHandoffInput | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const from = normalizeRoleId(obj.from);
  const to = normalizeRoleId(obj.to);
  if (!from || !to || from === to) return undefined;

  return {
    from,
    to,
    taskId: sanitizeShortText(obj.taskId, 48),
    taskTitle: sanitizeShortText(obj.taskTitle ?? obj.task, MAX_TASK_LENGTH),
    statusText: sanitizeShortText(obj.statusText ?? obj.summary, MAX_SUMMARY_LENGTH),
    prNumber:
      obj.prNumber === undefined
        ? undefined
        : obj.prNumber === null
          ? null
          : parsePositiveInt(obj.prNumber),
    updatedAt: parseIsoTimestamp(obj.updatedAt),
    ttlMinutes:
      typeof obj.ttlMinutes === 'number' &&
      Number.isFinite(obj.ttlMinutes) &&
      obj.ttlMinutes > 0
        ? normalizeSignalTtlMinutes(obj.ttlMinutes)
        : undefined,
  };
}

export function parseRawGateway(
  raw: unknown,
  fallbackIso?: string,
): EdgeGatewayTelemetry | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;

  let wcag: EdgeGatewayWcag | undefined;
  if (obj.wcag && typeof obj.wcag === 'object' && !Array.isArray(obj.wcag)) {
    const w = obj.wcag as Record<string, unknown>;
    const status = parseGatewayStatus(w.status);
    if (status) {
      const rate =
        typeof w.complianceRate === 'number' && Number.isFinite(w.complianceRate)
          ? Math.min(100, Math.max(0, Math.round(w.complianceRate * 10) / 10))
          : undefined;
      wcag = {
        status,
        ...(rate !== undefined ? { complianceRate: rate } : {}),
        ...(sanitizeShortText(w.summary, 80)
          ? { summary: sanitizeShortText(w.summary, 80) }
          : {}),
        ...(parseIsoTimestamp(w.updatedAt)
          ? { updatedAt: parseIsoTimestamp(w.updatedAt) }
          : {}),
      };
    }
  }

  let security: EdgeGatewaySecurity | undefined;
  if (
    obj.security &&
    typeof obj.security === 'object' &&
    !Array.isArray(obj.security)
  ) {
    const s = obj.security as Record<string, unknown>;
    const status = parseGatewayStatus(s.status);
    if (status) {
      const highVulnCount = parseNonNegativeInt(s.highVulnCount);
      const criticalVulnCount = parseNonNegativeInt(s.criticalVulnCount);
      const blockingAlerts = parseNonNegativeInt(s.blockingAlerts);
      security = {
        status,
        ...(highVulnCount !== undefined ? { highVulnCount } : {}),
        ...(criticalVulnCount !== undefined ? { criticalVulnCount } : {}),
        ...(blockingAlerts !== undefined ? { blockingAlerts } : {}),
        ...(sanitizeShortText(s.summary, 80)
          ? { summary: sanitizeShortText(s.summary, 80) }
          : {}),
        ...(parseIsoTimestamp(s.updatedAt)
          ? { updatedAt: parseIsoTimestamp(s.updatedAt) }
          : {}),
      };
    }
  }

  let loops: Record<string, EdgeGatewayLoopStatus> | undefined;
  if (obj.loops && typeof obj.loops === 'object' && !Array.isArray(obj.loops)) {
    const parsedLoops = Object.create(null) as Record<
      string,
      EdgeGatewayLoopStatus
    >;
    for (const [k, v] of Object.entries(obj.loops as Record<string, unknown>)) {
      if (isForbiddenPrototypeKey(k)) continue;
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const item = v as Record<string, unknown>;
      const status = parseGatewayStatus(item.status) ?? 'pending';
      const val = sanitizeShortText(item.value, 48);
      if (!val) continue;
      const canonicalKey = normalizeRoleId(k) ?? sanitizeShortText(k, 32);
      if (!canonicalKey || isForbiddenPrototypeKey(canonicalKey)) continue;
      parsedLoops[canonicalKey] = {
        status,
        value: val,
        ...(parseIsoTimestamp(item.updatedAt)
          ? { updatedAt: parseIsoTimestamp(item.updatedAt) }
          : {}),
      };
    }
    if (Object.keys(parsedLoops).length > 0) {
      loops = parsedLoops;
    }
  }

  if (!wcag && !security && !loops) return undefined;

  return {
    ...(wcag ? { wcag } : {}),
    ...(security ? { security } : {}),
    ...(loops ? { loops } : {}),
    updatedAt:
      parseIsoTimestamp(obj.updatedAt) ??
      fallbackIso ??
      new Date().toISOString(),
  };
}

function tryParseSignalObject(rawJson: string): ExtractedRawSignal | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const stage =
      typeof obj.stage === 'string' && obj.stage.trim()
        ? obj.stage.trim()
        : undefined;

    let roles: Record<string, ExtractedRawRoleInput> | undefined;
    if (obj.roles && typeof obj.roles === 'object' && !Array.isArray(obj.roles)) {
      const parsedRoles = Object.create(null) as Record<
        string,
        ExtractedRawRoleInput
      >;
      for (const [key, val] of Object.entries(
        obj.roles as Record<string, unknown>,
      )) {
        if (isForbiddenPrototypeKey(key)) continue;
        const entry = parseRawRoleEntry(key, val);
        if (entry) {
          parsedRoles[entry.roleId] = entry;
        }
      }
      if (Object.keys(parsedRoles).length > 0) {
        roles = parsedRoles;
      }
    }

    // Single-role shorthand: { roleId: "dev-lead", roleStage: "developing", progress: 50, ... }
    if (typeof obj.roleId === 'string') {
      const single = parseRawRoleEntry(obj.roleId, obj);
      if (single) {
        roles = { ...(roles ?? {}), [single.roleId]: single };
      }
    }

    const handoff =
      parseRawHandoff(obj.handoff) ??
      (obj.from !== undefined && obj.to !== undefined
        ? parseRawHandoff(obj)
        : undefined);

    const updatedAt = parseIsoTimestamp(obj.updatedAt);
    const gateway = parseRawGateway(obj.gateway, updatedAt);
    const rawQueuedTasks = Object.hasOwn(obj, 'queuedTasks')
      ? obj.queuedTasks
      : Object.hasOwn(obj, 'scheduledQueue')
        ? obj.scheduledQueue
        : undefined;
    const queuedTasks = Array.isArray(rawQueuedTasks)
      ? normalizeQueuedTasks(rawQueuedTasks)
      : undefined;

    if (!stage && !roles && !handoff && !gateway && queuedTasks === undefined) {
      return null;
    }

    return {
      ...(stage ? { stage } : {}),
      summary: sanitizeShortText(obj.summary, MAX_SUMMARY_LENGTH),
      taskId: sanitizeShortText(obj.taskId, 48),
      task: sanitizeShortText(obj.task, MAX_TASK_LENGTH),
      requestedBy: sanitizeGitHubHandle(obj.requestedBy),
      updatedAt,
      ttlMinutes:
        typeof obj.ttlMinutes === 'number' &&
        Number.isFinite(obj.ttlMinutes) &&
        obj.ttlMinutes > 0
          ? normalizeSignalTtlMinutes(obj.ttlMinutes)
          : undefined,
      ...(roles ? { roles } : {}),
      ...(handoff ? { handoff } : {}),
      ...(gateway ? { gateway } : {}),
      ...(queuedTasks !== undefined ? { queuedTasks } : {}),
    };
  } catch {
    return null;
  }
}

export function extractSignalFromMarkdown(
  content: unknown,
): ExtractedRawSignal | null {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  if (!trimmed) return null;

  // 1. Prefer line-anchored CommonMark fenced code blocks (```json, ```workflow-signal, or ```)
  const lines = trimmed.split(/\r?\n/);
  const openFencePattern = /^\s*(`{3,})\s*(?:json|workflow-signal)?\s*$/i;
  const closeFencePattern = /^\s*(`{3,})\s*$/;
  let openFenceLen: number | null = null;
  let blockLines: string[] = [];
  let lastValid: ExtractedRawSignal | null = null;

  for (const line of lines) {
    if (openFenceLen === null) {
      const openMatch = openFencePattern.exec(line);
      if (openMatch) {
        openFenceLen = openMatch[1].length;
        blockLines = [];
      }
    } else {
      const closeMatch = closeFencePattern.exec(line);
      if (closeMatch && closeMatch[1].length >= openFenceLen) {
        const candidate = blockLines.join('\n').trim();
        if (candidate) {
          const parsed = tryParseSignalObject(candidate);
          if (parsed) {
            lastValid = parsed;
          }
        }
        openFenceLen = null;
        blockLines = [];
      } else {
        blockLines.push(line);
      }
    }
  }

  if (lastValid) {
    return lastValid;
  }

  // 2. Fallback: raw JSON object body
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return tryParseSignalObject(trimmed);
  }

  return null;
}

export function hasSignalLabel(issue: RawGitHubIssue): boolean {
  if (!Array.isArray(issue.labels)) return false;
  return issue.labels.some((label) => {
    if (typeof label === 'string') {
      return label.toLowerCase() === WORKFLOW_SIGNAL_LABEL;
    }
    if (label && typeof label === 'object') {
      const name = (label as RawGitHubIssueLabel).name;
      return (
        typeof name === 'string' &&
        name.toLowerCase() === WORKFLOW_SIGNAL_LABEL
      );
    }
    return false;
  });
}

export function hasSignalTitlePrefix(issue: RawGitHubIssue): boolean {
  if (typeof issue.title !== 'string') return false;
  return issue.title
    .trim()
    .toLowerCase()
    .startsWith(WORKFLOW_SIGNAL_TITLE_PREFIX);
}

export function isTrustedSignalAuthor(
  item:
    | {
        user?: { login?: unknown };
        author_association?: unknown;
      }
    | null
    | undefined,
): boolean {
  if (!item) return false;
  if (typeof item.author_association === 'string') {
    const association = item.author_association.trim().toUpperCase();
    if (TRUSTED_AUTHOR_ASSOCIATIONS.has(association)) {
      return true;
    }
  }
  if (typeof item.user?.login === 'string') {
    const login = item.user.login.trim().toLowerCase();
    if (TRUSTED_AUTHOR_LOGINS.has(login)) {
      return true;
    }
  }
  return false;
}

export function cleanIssueTitle(title: unknown): string {
  if (typeof title !== 'string') return '';
  const stripped = title
    .replace(/^\[workflow-signal\]\s*/i, '')
    .trim();
  return sanitizeShortText(stripped, MAX_TASK_LENGTH) ?? '';
}

export function resolveBoundedSignalTimestamp(
  explicitIso: string | undefined,
  githubIso: string | undefined,
  nowMs: number,
): { iso: string; ms: number } | null {
  const explicitMs = explicitIso ? Date.parse(explicitIso) : Number.NaN;
  const githubMs = githubIso ? Date.parse(githubIso) : Number.NaN;
  const hasExplicit = !Number.isNaN(explicitMs);
  const hasGithub = !Number.isNaN(githubMs);

  if (!hasExplicit && !hasGithub) {
    return null;
  }

  if (hasGithub) {
    const trustedServerMs = Math.min(githubMs, nowMs);
    if (!hasExplicit) {
      const boundedGithubMs =
        githubMs > nowMs + MAX_CLOCK_SKEW_MS ? nowMs : githubMs;
      return {
        iso: new Date(boundedGithubMs).toISOString(),
        ms: boundedGithubMs,
      };
    }
    const upperBoundMs = trustedServerMs + MAX_CLOCK_SKEW_MS;
    const boundedMs = explicitMs > upperBoundMs ? trustedServerMs : explicitMs;
    return {
      iso: new Date(boundedMs).toISOString(),
      ms: boundedMs,
    };
  }

  const boundedMs =
    explicitMs > nowMs + MAX_CLOCK_SKEW_MS ? nowMs : explicitMs;
  return {
    iso: new Date(boundedMs).toISOString(),
    ms: boundedMs,
  };
}

const MAX_OPEN_PR_QUEUE_TTL_MS = 24 * 60 * 60_000;

export function resolveSignalFromIssueAndComments(
  issue: RawGitHubIssue,
  comments: RawGitHubIssueComment[] | null,
  nowMs: number = Date.now(),
  options?: { hasActiveOpenPull?: boolean },
): ParsedWorkflowSignal | null {
  if (typeof issue.number !== 'number' || !isTrustedSignalAuthor(issue)) {
    return null;
  }

  const bodySignal = extractSignalFromMarkdown(issue.body);
  const issueFallbackIso =
    parseIsoTimestamp(issue.updated_at) ?? parseIsoTimestamp(issue.created_at);
  const bodyBoundedTimestamp = resolveBoundedSignalTimestamp(
    bodySignal?.updatedAt,
    issueFallbackIso,
    nowMs,
  );

  let latestCommentStageSignal: {
    signal: ExtractedRawSignal;
    effectiveIso: string;
    effectiveMs: number;
  } | null = null;

  // Fold roles, handoff, and gateway chronologically (body first, then timestamp-gated trusted comments)
  let mergedRoles: Record<string, EdgeRoleTaskState> = Object.create(
    null,
  ) as Record<string, EdgeRoleTaskState>;
  const roleTimestamps = new Map<string, number>();
  let lastHandoff: EdgeWorkflowHandoffEvent | null = null;
  let lastHandoffMs = Number.NEGATIVE_INFINITY;
  let mergedGateway: EdgeGatewayTelemetry | null = null;
  let lastGatewayMs = Number.NEGATIVE_INFINITY;
  let latestQueuedTasks: EdgeQueuedTaskItem[] | undefined;
  let lastQueuedTasksMs = Number.NEGATIVE_INFINITY;
  let queuedTasksExpiresMs = Number.NEGATIVE_INFINITY;
  let latestMetaIso: string | undefined = bodyBoundedTimestamp?.iso;
  let latestMetaMs: number = bodyBoundedTimestamp?.ms ?? Number.NaN;

  const applyExtendedFields = (
    sig: ExtractedRawSignal,
    effectiveIso: string,
    effectiveMs: number,
  ) => {
    const sigTtl = normalizeSignalTtlMinutes(sig.ttlMinutes);
    if (sig.roles) {
      for (const roleInput of Object.values(sig.roles)) {
        if (isForbiddenPrototypeKey(roleInput.roleId)) continue;
        const roleBounded = resolveBoundedSignalTimestamp(
          roleInput.updatedAt,
          effectiveIso,
          nowMs,
        );
        const rIso = roleBounded?.iso ?? effectiveIso;
        const rMs = roleBounded?.ms ?? effectiveMs;
        const prevRoleMs = roleTimestamps.get(roleInput.roleId);
        if (prevRoleMs !== undefined && rMs < prevRoleMs) {
          continue;
        }
        mergedRoles[roleInput.roleId] = buildRoleTaskState(
          roleInput,
          rIso,
          rMs,
          sigTtl,
        );
        roleTimestamps.set(roleInput.roleId, rMs);
      }
    }
    if (sig.handoff) {
      const hBounded = resolveBoundedSignalTimestamp(
        sig.handoff.updatedAt,
        effectiveIso,
        nowMs,
      );
      const hIso = hBounded?.iso ?? effectiveIso;
      const hMs = hBounded?.ms ?? effectiveMs;
      if (hMs >= lastHandoffMs) {
        const result = applyHandoffTransition(
          mergedRoles,
          sig.handoff,
          hIso,
          sig.handoff.ttlMinutes ?? sigTtl,
        );
        mergedRoles = result.roles;
        lastHandoff = result.handoffEvent;
        lastHandoffMs = hMs;
        roleTimestamps.set(sig.handoff.from, hMs);
        roleTimestamps.set(sig.handoff.to, hMs);
      }
    }
    if (sig.gateway && effectiveMs >= lastGatewayMs) {
      mergedGateway = mergeGatewayTelemetry(mergedGateway, sig.gateway, effectiveIso);
      lastGatewayMs = effectiveMs;
    }
    if (sig.queuedTasks !== undefined && effectiveMs >= lastQueuedTasksMs) {
      latestQueuedTasks = sig.queuedTasks;
      lastQueuedTasksMs = effectiveMs;
      queuedTasksExpiresMs = effectiveMs + sigTtl * 60_000;
    }
    if (Number.isNaN(latestMetaMs) || effectiveMs >= latestMetaMs) {
      latestMetaIso = effectiveIso;
      latestMetaMs = effectiveMs;
    }
  };

  if (bodySignal && bodyBoundedTimestamp) {
    applyExtendedFields(
      bodySignal,
      bodyBoundedTimestamp.iso,
      bodyBoundedTimestamp.ms,
    );
  }

  if (Array.isArray(comments) && comments.length > 0) {
    const parsedComments: Array<{
      extracted: ExtractedRawSignal;
      timestamp: { iso: string; ms: number };
      commentId: number;
      index: number;
    }> = [];

    for (let index = 0; index < comments.length; index += 1) {
      const comment = comments[index];
      if (!isTrustedSignalAuthor(comment)) continue;
      const extracted = extractSignalFromMarkdown(comment?.body);
      if (!extracted) continue;
      const commentGithubIso =
        parseIsoTimestamp(comment.updated_at) ??
        parseIsoTimestamp(comment.created_at) ??
        issueFallbackIso;
      const boundedCommentTimestamp = resolveBoundedSignalTimestamp(
        extracted.updatedAt,
        commentGithubIso,
        nowMs,
      );
      if (!boundedCommentTimestamp) continue;
      const commentId =
        typeof comment.id === 'number' && Number.isFinite(comment.id)
          ? comment.id
          : index;
      parsedComments.push({
        extracted,
        timestamp: boundedCommentTimestamp,
        commentId,
        index,
      });
    }

    parsedComments.sort((a, b) => {
      if (a.timestamp.ms !== b.timestamp.ms) {
        return a.timestamp.ms - b.timestamp.ms;
      }
      if (a.commentId !== b.commentId) {
        return a.commentId - b.commentId;
      }
      return a.index - b.index;
    });

    for (const item of parsedComments) {
      if (
        bodySignal &&
        bodyBoundedTimestamp &&
        item.timestamp.ms < bodyBoundedTimestamp.ms
      ) {
        continue;
      }

      applyExtendedFields(
        item.extracted,
        item.timestamp.iso,
        item.timestamp.ms,
      );

      if (
        item.extracted.stage &&
        (!latestCommentStageSignal ||
          item.timestamp.ms >= latestCommentStageSignal.effectiveMs)
      ) {
        latestCommentStageSignal = {
          signal: item.extracted,
          effectiveIso: item.timestamp.iso,
          effectiveMs: item.timestamp.ms,
        };
      }
    }
  }

  let chosenStageSignal: ExtractedRawSignal | null = bodySignal?.stage
    ? bodySignal
    : null;
  let chosenStageUpdatedAt: string | undefined = bodySignal?.stage
    ? bodyBoundedTimestamp?.iso
    : undefined;

  if (latestCommentStageSignal) {
    const bodyExplicitMs =
      bodySignal?.stage && bodySignal?.updatedAt && bodyBoundedTimestamp
        ? bodyBoundedTimestamp.ms
        : Number.NaN;
    if (
      Number.isNaN(bodyExplicitMs) ||
      latestCommentStageSignal.effectiveMs >= bodyExplicitMs
    ) {
      chosenStageSignal = latestCommentStageSignal.signal;
      chosenStageUpdatedAt = latestCommentStageSignal.effectiveIso;
    }
  }

  const freshRoles = pruneExpiredRoles(mergedRoles, nowMs);
  const hasRoles = Object.keys(freshRoles).length > 0;
  const effectiveQueueExpiresMs = options?.hasActiveOpenPull
    ? Math.max(
        queuedTasksExpiresMs,
        lastQueuedTasksMs + MAX_OPEN_PR_QUEUE_TTL_MS,
      )
    : queuedTasksExpiresMs;
  const freshQueuedTasks =
    latestQueuedTasks &&
    latestQueuedTasks.length > 0 &&
    nowMs <= effectiveQueueExpiresMs &&
    nowMs - lastQueuedTasksMs >= -MAX_CLOCK_SKEW_MS
      ? latestQueuedTasks
      : undefined;
  const queuedTasksExplicitlyCleared =
    Array.isArray(latestQueuedTasks) && latestQueuedTasks.length === 0;
  const hasQueuedTasks = Boolean(freshQueuedTasks && freshQueuedTasks.length > 0);
  const hasExtended =
    hasRoles || Boolean(mergedGateway) || Boolean(lastHandoff) || hasQueuedTasks;

  const validStage =
    chosenStageSignal?.stage && PRE_PR_STAGE_ALLOWLIST.has(chosenStageSignal.stage)
      ? (chosenStageSignal.stage as PrePrWorkflowStageId)
      : undefined;

  if (!validStage && !hasExtended) {
    return null;
  }

  const effectiveUpdatedAt = chosenStageUpdatedAt ?? latestMetaIso;
  if (!effectiveUpdatedAt) {
    return null;
  }
  const updatedAtMs = Date.parse(effectiveUpdatedAt);
  if (Number.isNaN(updatedAtMs)) {
    return null;
  }

  const ttlMinutes = normalizeSignalTtlMinutes(
    chosenStageSignal?.ttlMinutes ?? bodySignal?.ttlMinutes,
  );
  const expiresAt = new Date(updatedAtMs + ttlMinutes * 60_000).toISOString();

  return {
    issueNumber: issue.number,
    issueTitle: cleanIssueTitle(issue.title),
    ...(validStage ? { stage: validStage } : {}),
    summary: chosenStageSignal?.summary ?? bodySignal?.summary,
    taskId: chosenStageSignal?.taskId ?? bodySignal?.taskId,
    task: chosenStageSignal?.task ?? bodySignal?.task,
    requestedBy: chosenStageSignal?.requestedBy ?? bodySignal?.requestedBy,
    updatedAt: effectiveUpdatedAt,
    updatedAtMs,
    ttlMinutes,
    expiresAt,
    ...(hasRoles ? { roles: freshRoles } : {}),
    ...(lastHandoff ? { lastHandoff } : {}),
    ...(mergedGateway ? { gateway: mergedGateway } : {}),
    ...(freshQueuedTasks ? { queuedTasks: freshQueuedTasks } : {}),
    ...(queuedTasksExplicitlyCleared
      ? { queuedTasksExplicitlyCleared: true }
      : {}),
  };
}

export function selectPrioritizedSignalIssue(
  issues: RawGitHubIssue[] | null,
): RawGitHubIssue | null {
  if (!Array.isArray(issues)) return null;
  let titlePrefixFallback: RawGitHubIssue | null = null;
  for (const issue of issues) {
    if (
      typeof issue.number !== 'number' ||
      issue.state !== 'open' ||
      issue.pull_request !== undefined ||
      !isTrustedSignalAuthor(issue)
    ) {
      continue;
    }
    if (hasSignalLabel(issue)) {
      return issue;
    }
    if (!titlePrefixFallback && hasSignalTitlePrefix(issue)) {
      titlePrefixFallback = issue;
    }
  }
  return titlePrefixFallback;
}

export function hasValidTrustedSignalComment(
  comments: RawGitHubIssueComment[] | null,
): boolean {
  if (!Array.isArray(comments) || comments.length === 0) return false;
  for (const comment of comments) {
    if (!isTrustedSignalAuthor(comment)) continue;
    if (extractSignalFromMarkdown(comment?.body) !== null) {
      return true;
    }
  }
  return false;
}

export function isSignalFresh(
  signal: ParsedWorkflowSignal | null,
  nowMs: number,
): signal is ParsedWorkflowSignal & { stage: PrePrWorkflowStageId } {
  if (!signal || !signal.stage) return false;
  const ageMs = nowMs - signal.updatedAtMs;
  return ageMs >= -MAX_CLOCK_SKEW_MS && ageMs <= signal.ttlMinutes * 60_000;
}

export function validateWritePayload(
  raw: unknown,
): { ok: true; value: ValidatedWritePayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  let stage: WorkflowSignalWriteStageId | undefined;
  if (obj.stage !== undefined && obj.stage !== null) {
    if (
      typeof obj.stage !== 'string' ||
      (obj.stage !== 'idle' && !PRE_PR_STAGE_ALLOWLIST.has(obj.stage))
    ) {
      return {
        ok: false,
        error:
          "Invalid 'stage'. Expected one of: intake_translate, pm_analysis, dev_dispatch, idle.",
      };
    }
    stage = obj.stage as WorkflowSignalWriteStageId;
  }

  let summary: string | undefined;
  if (obj.summary !== undefined && obj.summary !== null) {
    if (typeof obj.summary !== 'string') {
      return { ok: false, error: "'summary' must be a string." };
    }
    summary = sanitizeShortText(obj.summary, MAX_SUMMARY_LENGTH);
  }

  let taskId: string | undefined;
  if (obj.taskId !== undefined && obj.taskId !== null) {
    if (typeof obj.taskId !== 'string') {
      return { ok: false, error: "'taskId' must be a string." };
    }
    taskId = sanitizeShortText(obj.taskId, 48);
  }

  let task: string | undefined;
  if (obj.task !== undefined && obj.task !== null) {
    if (typeof obj.task !== 'string') {
      return { ok: false, error: "'task' must be a string." };
    }
    task = sanitizeShortText(obj.task, MAX_TASK_LENGTH);
  }

  let requestedBy: string | undefined;
  if (obj.requestedBy !== undefined && obj.requestedBy !== null) {
    if (typeof obj.requestedBy !== 'string') {
      return { ok: false, error: "'requestedBy' must be a GitHub handle string." };
    }
    const sanitizedHandle = sanitizeGitHubHandle(obj.requestedBy);
    if (!sanitizedHandle) {
      return {
        ok: false,
        error:
          "Invalid 'requestedBy'. Must be a valid GitHub handle (no emails or PII).",
      };
    }
    requestedBy = sanitizedHandle;
  }

  let ttlMinutes = DEFAULT_SIGNAL_TTL_MINUTES;
  if (obj.ttlMinutes !== undefined && obj.ttlMinutes !== null) {
    if (
      typeof obj.ttlMinutes !== 'number' ||
      !Number.isFinite(obj.ttlMinutes) ||
      obj.ttlMinutes <= 0
    ) {
      return {
        ok: false,
        error: "'ttlMinutes' must be a positive finite number.",
      };
    }
    ttlMinutes = normalizeSignalTtlMinutes(obj.ttlMinutes);
  }

  let roles: Record<string, ExtractedRawRoleInput> | undefined;
  if (obj.roles !== undefined && obj.roles !== null) {
    if (typeof obj.roles !== 'object' || Array.isArray(obj.roles)) {
      return { ok: false, error: "'roles' must be a JSON object keyed by role ID." };
    }
    const parsedRoles = Object.create(null) as Record<
      string,
      ExtractedRawRoleInput
    >;
    for (const [key, val] of Object.entries(obj.roles as Record<string, unknown>)) {
      if (isForbiddenPrototypeKey(key)) {
        return {
          ok: false,
          error: `Invalid role entry for '${key}'. Expected valid roleId and stage.`,
        };
      }
      const entry = parseRawRoleEntry(key, val);
      if (!entry) {
        return {
          ok: false,
          error: `Invalid role entry for '${key}'. Expected valid roleId and stage.`,
        };
      }
      parsedRoles[entry.roleId] = entry;
    }
    if (Object.keys(parsedRoles).length > 0) {
      roles = parsedRoles;
    }
  }

  if (obj.roleId !== undefined && obj.roleId !== null) {
    if (typeof obj.roleId !== 'string') {
      return { ok: false, error: "'roleId' must be a string." };
    }
    const single = parseRawRoleEntry(obj.roleId, obj);
    if (!single) {
      return {
        ok: false,
        error: "Invalid single-role payload. Expected valid 'roleId' and 'roleStage'/'stage'.",
      };
    }
    roles = { ...(roles ?? {}), [single.roleId]: single };
  }

  let handoff: ExtractedRawHandoffInput | undefined;
  if (obj.handoff !== undefined && obj.handoff !== null) {
    handoff = parseRawHandoff(obj.handoff);
    if (!handoff) {
      return {
        ok: false,
        error: "Invalid 'handoff'. Expected distinct valid 'from' and 'to' role IDs.",
      };
    }
  } else if (obj.from !== undefined && obj.to !== undefined) {
    handoff = parseRawHandoff(obj);
    if (!handoff) {
      return {
        ok: false,
        error: "Invalid handoff 'from'/'to'. Expected distinct valid role IDs.",
      };
    }
  }

  let gateway: EdgeGatewayTelemetry | undefined;
  if (obj.gateway !== undefined && obj.gateway !== null) {
    gateway = parseRawGateway(obj.gateway);
    if (!gateway) {
      return {
        ok: false,
        error: "Invalid 'gateway'. Expected wcag, security, and/or loops telemetry.",
      };
    }
  }

  let queuedTasks: EdgeQueuedTaskItem[] | undefined;
  const hasQueuedTasksField =
    Object.hasOwn(obj, 'queuedTasks') &&
    obj.queuedTasks !== undefined &&
    obj.queuedTasks !== null;
  const hasScheduledQueueField =
    Object.hasOwn(obj, 'scheduledQueue') &&
    obj.scheduledQueue !== undefined &&
    obj.scheduledQueue !== null;
  if (hasQueuedTasksField || hasScheduledQueueField) {
    const rawQueue = hasQueuedTasksField ? obj.queuedTasks : obj.scheduledQueue;
    if (!Array.isArray(rawQueue)) {
      return {
        ok: false,
        error:
          "Invalid 'queuedTasks' (or 'scheduledQueue'). Expected an array of queued task objects.",
      };
    }
    queuedTasks = normalizeQueuedTasks(rawQueue);
  }

  if (!stage && !roles && !handoff && !gateway && queuedTasks === undefined) {
    return {
      ok: false,
      error:
        "Payload must specify 'stage', 'roles'/'roleId', 'handoff', 'gateway', or 'queuedTasks'.",
    };
  }

  return {
    ok: true,
    value: {
      ...(stage ? { stage } : {}),
      summary,
      ...(taskId ? { taskId } : {}),
      task,
      requestedBy,
      ttlMinutes,
      ...(roles ? { roles } : {}),
      ...(handoff ? { handoff } : {}),
      ...(gateway ? { gateway } : {}),
      ...(queuedTasks !== undefined ? { queuedTasks } : {}),
    },
  };
}

export function buildSignalIssueBody(signalJson: Record<string, unknown>): string {
  const escapedJson = JSON.stringify(signalJson, null, 2).replace(
    /`/g,
    '\\u0060',
  );
  return [
    'Automated pre-PR live workflow signal for `Clara-rgb-bit/sloop`.',
    '',
    '```json',
    escapedJson,
    '```',
  ].join('\n');
}

export function buildPreservedSignalLabels(issue: RawGitHubIssue): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(issue.labels)) {
    for (const label of issue.labels) {
      const name =
        typeof label === 'string'
          ? label.trim()
          : label &&
              typeof label === 'object' &&
              typeof (label as RawGitHubIssueLabel).name === 'string'
            ? ((label as RawGitHubIssueLabel).name as string).trim()
            : '';
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        labels.push(name);
      }
    }
  }
  if (!seen.has(WORKFLOW_SIGNAL_LABEL)) {
    labels.push(WORKFLOW_SIGNAL_LABEL);
  }
  return labels;
}
