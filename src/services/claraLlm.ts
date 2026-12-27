import {
  PERMANENT_LOOP_ROSTER,
  ROSTER_ROLE_DISPLAY_NAMES,
  ROSTER_ROLE_TO_LOOP_ID,
  TEMP_COLLABORATOR_ROSTER,
  normalizeCanonicalRoleId,
  type CanonicalRoleId,
} from '../../shared/loopRoster';
import { normalizeQueuedTasks } from '../../shared/workflowEngine';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoCopy,
  sanitizeDemoIdentity,
} from '../config/features';
import type { KanbanTask, Priority } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';

export const CLARA_LLM_CONFIG_STORAGE_KEY = 'sloop_clara_llm_config_v1';

export interface ClaraLlmConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface ClaraLlmConfigValidationResult {
  valid: boolean;
  normalized?: ClaraLlmConfig;
  error?: string;
}

export interface ClaraChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ClaraDispatchIntent {
  targetRoleId: CanonicalRoleId;
  targetRoleName: string;
  targetLoopId: string;
  targetCharacterId: string;
  title: string;
  summary: string;
  priority: Priority;
}

export interface ClaraOfficeContextSnapshot {
  workflow: ResolvedWorkflowState;
  tasks: readonly KanbanTask[];
}

export interface ClaraLlmActivityState {
  status: 'idle' | 'thinking' | 'streaming';
  bubbleText?: string;
}

export interface AccumulatedToolCall {
  index: number;
  id: string;
  name: string;
  argumentsText: string;
}

export interface SseParseResult {
  contentDeltas: string[];
  toolCallDeltas: AccumulatedToolCall[];
  done: boolean;
}

export interface StreamClaraChatOptions {
  config: ClaraLlmConfig;
  messages: ClaraChatMessageInput[];
  signal?: AbortSignal;
  onToken?: (delta: string, accumulatedText: string) => void;
  fetchImpl?: typeof fetch;
}

export interface StreamClaraChatResult {
  rawText: string;
  displayText: string;
  dispatchIntent: ClaraDispatchIntent | null;
  toolCalls: AccumulatedToolCall[];
  usedFallbackJsonResponse: boolean;
}

const TEMP_ROLE_TO_SUPERVISOR_LOOP_ID: Record<string, string> = {
  'dev-eng': 'bJ12_be9kYk',
  'qa-eng': 'KLtMgzvhtP8',
  ops: 'bJ12_be9kYk',
};

const TEMP_ROLE_TO_CHARACTER_ID: Record<string, string> = Object.fromEntries(
  TEMP_COLLABORATOR_ROSTER.map((entry) => [entry.roleId, entry.id]),
);

const TEMP_ROLE_RESPONSIBILITIES: Record<string, string> = {
  'dev-eng': '研发主管派发的执行协作者，负责具体模块编码实现、单元测试与 PR 修复。',
  'qa-eng': '测试主管派发的执行协作者，负责自动化回归测试、边界用例验证与缺陷复现。',
  ops: '研发主管派发的执行协作者，负责构建部署、环境配置与线上健康检查。',
};

export const CLARA_DISPATCH_TASK_TOOL = {
  type: 'function' as const,
  function: {
    name: 'dispatch_task',
    description:
      '当用户明确提出需要派发或安排给 AI Office 某位角色执行的可落地任务时调用此工具。',
    parameters: {
      type: 'object',
      properties: {
        targetRole: {
          type: 'string',
          description:
            '目标角色名称或角色 ID（如：产品经理、研发主管、测试主管、美工、无障碍体验官、疯狂性能专家、前台、研发工程师、测试工程师、运维工程师）',
        },
        title: {
          type: 'string',
          description: '简洁明确的任务标题（不超过 60 字）',
        },
        summary: {
          type: 'string',
          description: '任务上下文与验收要点摘要',
        },
        priority: {
          type: 'string',
          enum: ['P0', 'P1', 'P2'],
          description: '任务优先级，默认 P1',
        },
      },
      required: ['targetRole', 'title', 'summary'],
    },
  },
};

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function validateClaraLlmConfig(
  input: Partial<ClaraLlmConfig>,
): ClaraLlmConfigValidationResult {
  const baseUrl = (input.baseUrl ?? '').trim().replace(/\/+$/, '');
  const model = (input.model ?? '').trim();
  const apiKey = (input.apiKey ?? '').trim();

  if (!baseUrl) {
    return { valid: false, error: '请填写兼容 OpenAI 的 Base URL。' };
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return {
      valid: false,
      error: 'Base URL 格式无效，请输入完整的 https:// 或本地 http://localhost 地址。',
    };
  }

  const local = isLocalEndpoint(baseUrl);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
    return {
      valid: false,
      error:
        '出于安全限制，远程接口仅支持 https://；本地模型可使用 http://localhost 或 http://127.0.0.1。',
    };
  }

  if (!model) {
    return { valid: false, error: '请填写模型名称（Model），例如 gpt-4o-mini 或 qwen2.5。' };
  }

  if (!local && !apiKey) {
    return {
      valid: false,
      error: '远程端点需要填写 API Key（本地 localhost / 127.0.0.1 端点可留空）。',
    };
  }

  return {
    valid: true,
    normalized: {
      baseUrl,
      model,
      apiKey,
    },
  };
}

export function loadClaraLlmConfig(): ClaraLlmConfig | null {
  try {
    const raw = window.localStorage?.getItem(CLARA_LLM_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClaraLlmConfig>;
    const validation = validateClaraLlmConfig(parsed);
    return validation.valid && validation.normalized ? validation.normalized : null;
  } catch {
    return null;
  }
}

export function saveClaraLlmConfig(
  config: ClaraLlmConfig,
): ClaraLlmConfigValidationResult {
  const validation = validateClaraLlmConfig(config);
  if (!validation.valid || !validation.normalized) {
    return validation;
  }
  try {
    window.localStorage?.setItem(
      CLARA_LLM_CONFIG_STORAGE_KEY,
      JSON.stringify(validation.normalized),
    );
  } catch {
    return {
      valid: false,
      error: '无法写入浏览器 localStorage，请检查隐私模式或存储权限。',
    };
  }
  return validation;
}

export function clearClaraLlmConfig(): void {
  try {
    window.localStorage?.removeItem(CLARA_LLM_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore restricted storage errors
  }
}

export function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.toLowerCase().endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

function sanitizeContextText(value: string, showGithubUi: boolean): string {
  if (showGithubUi) return value;
  return sanitizeDemoCopy(sanitizeDemoIdentity(value));
}

export function buildClaraSystemPrompt(
  snapshot: ClaraOfficeContextSnapshot,
  options?: { showGithubUi?: boolean },
): string {
  const showGithubUi = options?.showGithubUi ?? SHOW_GITHUB_UI;
  const clean = (text: string) => sanitizeContextText(text, showGithubUi);

  const permanentRosterLines = PERMANENT_LOOP_ROSTER.map(
    (entry) =>
      `- ${entry.name}（roleId: ${entry.roleId}，${entry.department} · ${entry.roleTitle}）：${clean(entry.responsibility)}`,
  );

  const tempRosterLines = TEMP_COLLABORATOR_ROSTER.map(
    (entry) =>
      `- ${entry.name}（roleId: ${entry.roleId}，执行协作者）：${TEMP_ROLE_RESPONSIBILITIES[entry.roleId] ?? '负责执行具体研发、测试或运维子任务。'}`,
  );

  const { workflow, tasks } = snapshot;
  const roleProgressEntries = Object.entries(workflow.roles ?? {}).map(
    ([roleKey, state]) => {
      const canonical = normalizeCanonicalRoleId(roleKey);
      const displayName = canonical ? ROSTER_ROLE_DISPLAY_NAMES[canonical] : roleKey;
      const summary = clean(state.taskTitle || state.statusText || state.stageLabel);
      return `- ${displayName}：${clean(state.stageLabel)}（${state.progress}%）${summary ? ` · ${summary}` : ''}`;
    },
  );

  const activeSprintLines = tasks.slice(0, 6).map((task) => {
    const ownerEntry = PERMANENT_LOOP_ROSTER.find((r) => r.loopId === task.loopId);
    const ownerName = ownerEntry?.name ?? task.loopId;
    return `- [${task.priority}] ${clean(task.title)}（负责人：${ownerName}，阶段：${task.stage}，进度：${task.progress}%）`;
  });

  const normalizedQueuedTasks = normalizeQueuedTasks(workflow.queuedTasks);
  const queuedTaskLines = normalizedQueuedTasks.map((item, idx) => {
    const canonicalRole = item.role ? normalizeCanonicalRoleId(item.role) : undefined;
    const roleLabel = canonicalRole
      ? ROSTER_ROLE_DISPLAY_NAMES[canonicalRole]
      : item.role
        ? clean(item.role)
        : undefined;
    const meta: string[] = [];
    if (roleLabel) meta.push(`目标角色：${roleLabel}`);
    if (item.status) meta.push(`状态：${clean(item.status)}`);
    return `  ${idx + 1}. [${item.priority}] ${clean(item.title)}${meta.length > 0 ? `（${meta.join('，')}）` : ''}`;
  });

  const gateway = workflow.gateway;
  const wcagLabel =
    gateway?.wcag?.complianceRate !== undefined
      ? `${gateway.wcag.complianceRate}% (${gateway.wcag.status})`
      : (gateway?.wcag?.status ?? 'pass');
  const secAlerts = gateway?.security?.blockingAlerts ?? 0;
  const secLabel = `${gateway?.security?.status ?? 'pass'} / 阻断告警 ${secAlerts}`;
  const gatewaySummary = gateway
    ? `门禁状态：无障碍 ${wcagLabel} / 安全 ${secLabel}`
    : '门禁状态：正常巡检中（0 阻断告警）';

  const activeRoleNames = workflow.activeRoles
    .map((id) => {
      const canonical = normalizeCanonicalRoleId(id);
      return canonical ? ROSTER_ROLE_DISPLAY_NAMES[canonical] : id;
    })
    .filter(Boolean);

  const sections = [
    '你是 Clara，AI Office 的首席总控统筹（Chief Coordinator）与个人秘书。你性格干练、温暖、有条理，擅长需求转译、进度巡检、跨角色协调与清晰的任务派发。',
    '请始终用简洁、自然的中文回复用户，并严格遵守以下规则：',
    '1. 严格使用标准角色名称，尤其安全与入口接待角色必须称为「前台」，绝不使用其他旧称。',
    showGithubUi
      ? '2. 基于下方 AI Office 实时快照回答状态问题，不编造不存在的任务或指标。'
      : '2. 基于下方 AI Office 实时快照回答状态问题，不编造不存在的任务或指标，也不要在回复中输出任何 GitHub 仓库路径、外链或 bot 账号名。',
    '3. 当用户明确希望安排或派发可落地任务给某位角色时，优先调用 `dispatch_task` 工具；如果当前模型不支持工具调用，请在自然语言回复末尾附带一个 JSON 代码块，格式严格为：',
    '```json\n{"action":"dispatch_task","targetRole":"角色名","title":"任务标题","summary":"任务摘要与验收要点","priority":"P1"}\n```',
    '',
    '【AI Office 全员 11 角色职责花名册】',
    ...permanentRosterLines,
    ...tempRosterLines,
    '',
    '【当前 AI Office 实时快照】',
    `- 当前工作流阶段：${clean(workflow.stageLabel)}（${workflow.stage}，生命周期：${workflow.lifecyclePhase}）`,
    `- 当前主线需求：${clean(workflow.requirementTitle || workflow.activeTaskSummary || '日常巡检与待命')}`,
    `- 当前活跃角色：${activeRoleNames.length > 0 ? activeRoleNames.join('、') : 'Clara'}`,
    `- ${clean(gatewaySummary)}`,
    ...(roleProgressEntries.length > 0
      ? ['- 角色实时进度：', ...roleProgressEntries]
      : []),
    ...(activeSprintLines.length > 0
      ? ['- 活跃冲刺任务（节选）：', ...activeSprintLines]
      : ['- 活跃冲刺任务：暂无']),
    ...(queuedTaskLines.length > 0
      ? [`- Clara 排期任务队列（共 ${queuedTaskLines.length} 项）：`, ...queuedTaskLines]
      : ['- Clara 排期任务队列：当前暂无排期任务']),
  ];

  return sections.join('\n');
}

function normalizePriority(value: unknown): Priority {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (upper === 'P0' || upper === 'P1' || upper === 'P2') {
      return upper;
    }
  }
  return 'P1';
}

export function parseDispatchIntentFromPayload(
  raw: unknown,
): ClaraDispatchIntent | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  const rawTarget = record.targetRole ?? record.role ?? record.assignee;
  const rawTitle = record.title;
  const rawSummary = record.summary ?? record.description ?? '';

  if (typeof rawTarget !== 'string' || typeof rawTitle !== 'string') {
    return null;
  }

  const title = rawTitle.trim();
  if (!title) return null;

  const targetRoleId = normalizeCanonicalRoleId(rawTarget);
  if (!targetRoleId) return null;

  const targetRoleName = ROSTER_ROLE_DISPLAY_NAMES[targetRoleId];
  const permanentLoopId = ROSTER_ROLE_TO_LOOP_ID[targetRoleId];
  const targetLoopId =
    permanentLoopId ?? TEMP_ROLE_TO_SUPERVISOR_LOOP_ID[targetRoleId] ?? 'nOMWV1Hacco';
  const targetCharacterId =
    permanentLoopId ?? TEMP_ROLE_TO_CHARACTER_ID[targetRoleId] ?? targetLoopId;

  const summaryText =
    typeof rawSummary === 'string' && rawSummary.trim()
      ? rawSummary.trim()
      : `由 Clara 协调派发给${targetRoleName}执行：${title}`;

  return {
    targetRoleId,
    targetRoleName,
    targetLoopId,
    targetCharacterId,
    title: title.slice(0, 80),
    summary: summaryText.slice(0, 400),
    priority: normalizePriority(record.priority),
  };
}

const FENCED_JSON_BLOCK_RE = /```(?:json|dispatch)?\s*\n?([\s\S]*?)```/gi;

export function extractDispatchIntentFromText(text: string): {
  cleanText: string;
  intent: ClaraDispatchIntent | null;
} {
  let matchedIntent: ClaraDispatchIntent | null = null;
  let cleaned = text;

  const matches = Array.from(text.matchAll(FENCED_JSON_BLOCK_RE));
  for (const match of matches) {
    const fullBlock = match[0];
    const jsonBody = match[1]?.trim();
    if (!jsonBody) continue;
    try {
      const parsed = JSON.parse(jsonBody) as Record<string, unknown>;
      const isDispatchPayload =
        parsed &&
        typeof parsed === 'object' &&
        (parsed.action === 'dispatch_task' ||
          parsed.type === 'dispatch_task' ||
          ('targetRole' in parsed && 'title' in parsed));
      if (!isDispatchPayload) continue;
      const intent = parseDispatchIntentFromPayload(parsed);
      if (intent) {
        matchedIntent = intent;
        cleaned = cleaned.replace(fullBlock, '').trim();
        break;
      }
    } catch {
      // Ignore non-JSON or malformed fenced blocks
    }
  }

  return {
    cleanText: cleaned,
    intent: matchedIntent,
  };
}

export function createSseChunkParser() {
  let carry = '';
  const toolCallsByIndex = new Map<number, AccumulatedToolCall>();

  const processLine = (
    rawLine: string,
    contentDeltas: string[],
    toolCallDeltas: AccumulatedToolCall[],
  ): boolean => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) {
      return false;
    }

    const payload = line.slice(5).trim();
    if (!payload) return false;
    if (payload === '[DONE]') {
      return true;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return false;
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const firstChoice = choices[0] as Record<string, unknown> | undefined;
    const delta = firstChoice?.delta as Record<string, unknown> | undefined;

    if (delta) {
      if (typeof delta.content === 'string' && delta.content.length > 0) {
        contentDeltas.push(delta.content);
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const item of delta.tool_calls) {
          if (!item || typeof item !== 'object') continue;
          const tc = item as Record<string, unknown>;
          const index = typeof tc.index === 'number' ? tc.index : 0;
          const existing = toolCallsByIndex.get(index) ?? {
            index,
            id: '',
            name: '',
            argumentsText: '',
          };
          if (typeof tc.id === 'string' && tc.id) {
            existing.id = tc.id;
          }
          const fn = tc.function as Record<string, unknown> | undefined;
          if (fn) {
            if (typeof fn.name === 'string' && fn.name) {
              existing.name += fn.name;
            }
            if (typeof fn.arguments === 'string' && fn.arguments) {
              existing.argumentsText += fn.arguments;
            }
          }
          toolCallsByIndex.set(index, existing);
          toolCallDeltas.push({ ...existing });
        }
      }
    }

    return false;
  };

  return {
    push(chunk: string): SseParseResult {
      carry += chunk;
      const lines = carry.split(/\r?\n/);
      carry = lines.pop() ?? '';

      const contentDeltas: string[] = [];
      const toolCallDeltas: AccumulatedToolCall[] = [];
      let done = false;

      for (const line of lines) {
        if (processLine(line, contentDeltas, toolCallDeltas)) {
          done = true;
        }
      }

      return { contentDeltas, toolCallDeltas, done };
    },

    flush(): SseParseResult {
      const contentDeltas: string[] = [];
      const toolCallDeltas: AccumulatedToolCall[] = [];
      let done = false;
      if (carry.trim()) {
        done = processLine(carry, contentDeltas, toolCallDeltas);
      }
      carry = '';
      return { contentDeltas, toolCallDeltas, done };
    },

    getToolCalls(): AccumulatedToolCall[] {
      return Array.from(toolCallsByIndex.values()).sort(
        (a, b) => a.index - b.index,
      );
    },
  };
}

export function formatClaraLlmError(status: number | null, err?: unknown): string {
  if (status === 401 || status === 403) {
    return `鉴权失败（HTTP ${status}）：请检查 API Key 是否正确，以及该密钥是否有权访问所选模型。`;
  }
  if (status === 404) {
    return '接口路径或模型不存在（HTTP 404）：请确认 Base URL（通常以 /v1 结尾）与 Model 名称是否正确。';
  }
  if (status === 429) {
    return '请求频率受限或额度不足（HTTP 429）：请稍后重试或检查模型服务配额。';
  }
  if (status !== null && status >= 500) {
    return `模型服务暂时异常（HTTP ${status}）：请稍后重试。`;
  }
  if (status !== null && status >= 400) {
    return `请求参数不被目标接口接受（HTTP ${status}）：请检查模型名称与接口兼容性。`;
  }
  if (err instanceof Error && err.name === 'AbortError') {
    return '已停止生成。';
  }
  return '网络请求失败或被目标服务 CORS 策略拦截：请确认 Base URL 可达且支持浏览器跨域请求（本地 Ollama 可设置 OLLAMA_ORIGINS=*）。';
}

function resolveDispatchIntentFromToolCalls(
  toolCalls: readonly AccumulatedToolCall[],
): ClaraDispatchIntent | null {
  for (const call of toolCalls) {
    if (call.name !== 'dispatch_task') continue;
    try {
      const parsed = JSON.parse(call.argumentsText) as unknown;
      const intent = parseDispatchIntentFromPayload(parsed);
      if (intent) return intent;
    } catch {
      // Ignore malformed tool call arguments
    }
  }
  return null;
}

export async function streamClaraChatCompletion({
  config,
  messages,
  signal,
  onToken,
  fetchImpl = fetch,
}: StreamClaraChatOptions): Promise<StreamClaraChatResult> {
  const endpoint = resolveChatCompletionsUrl(config.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: config.model,
        messages,
        stream: true,
        tools: [CLARA_DISPATCH_TASK_TOOL],
        tool_choice: 'auto',
      }),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(formatClaraLlmError(null, err));
  }

  if (!response.ok) {
    throw new Error(formatClaraLlmError(response.status));
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

  // Graceful fallback for non-streaming JSON responses
  if (contentType.includes('application/json') || !response.body) {
    const json = (await response.json()) as Record<string, unknown>;
    const choices = Array.isArray(json.choices) ? json.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const rawText = typeof message?.content === 'string' ? message.content : '';
    const rawToolCalls = Array.isArray(message?.tool_calls)
      ? message.tool_calls
      : [];

    const toolCalls: AccumulatedToolCall[] = rawToolCalls.map((item, idx) => {
      const tc = (item ?? {}) as Record<string, unknown>;
      const fn = (tc.function ?? {}) as Record<string, unknown>;
      return {
        index: idx,
        id: typeof tc.id === 'string' ? tc.id : `call_${idx}`,
        name: typeof fn.name === 'string' ? fn.name : '',
        argumentsText:
          typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
      };
    });

    if (rawText) {
      onToken?.(rawText, rawText);
    }

    const extracted = extractDispatchIntentFromText(rawText);
    const toolIntent = resolveDispatchIntentFromToolCalls(toolCalls);

    return {
      rawText,
      displayText: extracted.cleanText,
      dispatchIntent: toolIntent ?? extracted.intent,
      toolCalls,
      usedFallbackJsonResponse: true,
    };
  }

  // Standard SSE streaming path
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  const parser = createSseChunkParser();
  let accumulatedText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunkText = decoder.decode(value, { stream: true });
      const parsed = parser.push(chunkText);
      for (const delta of parsed.contentDeltas) {
        accumulatedText += delta;
        onToken?.(delta, accumulatedText);
      }
      if (parsed.done) break;
    }

    const tailText = decoder.decode();
    if (tailText) {
      const tailParsed = parser.push(tailText);
      for (const delta of tailParsed.contentDeltas) {
        accumulatedText += delta;
        onToken?.(delta, accumulatedText);
      }
    }

    const flushed = parser.flush();
    for (const delta of flushed.contentDeltas) {
      accumulatedText += delta;
      onToken?.(delta, accumulatedText);
    }
  } finally {
    reader.releaseLock();
  }

  const toolCalls = parser.getToolCalls();
  const extracted = extractDispatchIntentFromText(accumulatedText);
  const toolIntent = resolveDispatchIntentFromToolCalls(toolCalls);

  return {
    rawText: accumulatedText,
    displayText: extracted.cleanText,
    dispatchIntent: toolIntent ?? extracted.intent,
    toolCalls,
    usedFallbackJsonResponse: false,
  };
}

export function formatClaraLlmBubble(
  status: 'thinking' | 'streaming',
  text?: string,
): string {
  if (status === 'thinking') {
    return 'Clara 正在思考…';
  }
  const compact = (text ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!compact) {
    return 'Clara 正在回复…';
  }
  return compact.length > 22 ? `${compact.slice(0, 21)}…` : compact;
}
