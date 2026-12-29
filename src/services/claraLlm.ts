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
import { loadUserTasksFromStorage } from '../utils/storage';

export const CLARA_LLM_CONFIG_STORAGE_KEY = 'sloop_clara_llm_config_v1';
export const CLARA_CHAT_HISTORY_STORAGE_KEY = 'sloop_clara_chat_history_v1';
export const CLARA_MEMORY_STORAGE_KEY = 'sloop_clara_memory_v1';
export const CLARA_PERSONA_PREFS_STORAGE_KEY = 'sloop_clara_persona_prefs_v1';

export const CLARA_SHORT_TERM_WINDOW = 12;
export const CLARA_PERSONA_REMINDER_THRESHOLD = 6;
export const CLARA_MAX_MEMORY_ENTRIES = 30;

export type ClaraPersonaTone = 'concise' | 'warm' | 'bullet';

export interface ClaraPersonaPrefs {
  tone: ClaraPersonaTone;
  customNote: string;
}

export interface ClaraMemoryEntry {
  id: string;
  content: string;
  updatedAt: string;
  source: 'auto' | 'manual';
}

export interface ClaraProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  requiresKey: boolean;
}

export const CLARA_PROVIDER_PRESETS: readonly ClaraProviderPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama 本地',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5',
    requiresKey: false,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    requiresKey: true,
  },
  {
    id: 'openai',
    label: 'OpenAI 兼容',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    requiresKey: true,
  },
];

export const CLARA_TONE_PRESETS: ReadonlyArray<{
  id: ClaraPersonaTone;
  label: string;
  instruction: string;
}> = [
  {
    id: 'concise',
    label: '干练高效',
    instruction: '回复简明利落、结论先行，用 2–4 句或短要点直达重点。',
  },
  {
    id: 'warm',
    label: '温暖亲和',
    instruction: '保持专业条理的同时语气更温和体贴，适度关照节奏与优先级。',
  },
  {
    id: 'bullet',
    label: '结构化要点',
    instruction: '优先用编号或短列表分点汇报状态、风险与下一步建议。',
  },
];

export type ClaraLlmErrorCategory =
  | 'auth'
  | 'model_not_found'
  | 'rate_limit'
  | 'server'
  | 'bad_request'
  | 'cors_network'
  | 'aborted';

export interface ClaraConnectionTestResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
  category?: ClaraLlmErrorCategory;
}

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
  recentLocalDrafts?: readonly KanbanTask[];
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
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
}

export const CLARA_STREAM_CONNECT_TIMEOUT_MS = 20_000;
export const CLARA_STREAM_IDLE_TIMEOUT_MS = 30_000;

const nonToolCapableEndpoints = new Set<string>();

function buildToolCapabilityCacheKey(endpoint: string, model: string): string {
  return `${endpoint.trim().toLowerCase()}::${model.trim().toLowerCase()}`;
}

export function resetClaraToolCapabilityCacheForTests(): void {
  nonToolCapableEndpoints.clear();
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
          enum: ['P0', 'P1', 'P2', 'P3'],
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

let memoryEntrySeq = 0;
function nextMemoryId(): string {
  memoryEntrySeq += 1;
  return `mem-${Date.now().toString(36)}-${memoryEntrySeq}`;
}

function normalizeMemoryKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、；：,.!?;:'"“”‘’()（）\-—_]/g, '')
    .trim();
}

export function loadClaraMemoryBook(): ClaraMemoryEntry[] {
  try {
    const raw = window.localStorage?.getItem(CLARA_MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ClaraMemoryEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const content = typeof rec.content === 'string' ? rec.content.trim().slice(0, 160) : '';
      if (!content) continue;
      valid.push({
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : nextMemoryId(),
        content,
        updatedAt:
          typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
            ? rec.updatedAt
            : new Date().toISOString(),
        source: rec.source === 'manual' ? 'manual' : 'auto',
      });
      if (valid.length >= CLARA_MAX_MEMORY_ENTRIES) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveClaraMemoryBook(entries: readonly ClaraMemoryEntry[]): ClaraMemoryEntry[] {
  const bounded = entries
    .map((entry) => ({
      ...entry,
      content: entry.content.trim().slice(0, 160),
    }))
    .filter((entry) => entry.content.length > 0)
    .slice(0, CLARA_MAX_MEMORY_ENTRIES);
  try {
    window.localStorage?.setItem(CLARA_MEMORY_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota or private browsing errors
  }
  return bounded;
}

export function upsertClaraMemoryEntries(
  candidates: readonly string[],
  source: 'auto' | 'manual' = 'auto',
): { entries: ClaraMemoryEntry[]; addedCount: number; updatedCount: number } {
  const existing = loadClaraMemoryBook();
  const next = existing.map((item) => ({ ...item }));
  let addedCount = 0;
  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  for (const raw of candidates) {
    const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 160);
    if (cleaned.length < 2) continue;
    const key = normalizeMemoryKey(cleaned);
    if (!key) continue;

    const matchIdx = next.findIndex((item) => {
      const existingKey = normalizeMemoryKey(item.content);
      if (!existingKey) return false;
      return (
        existingKey === key ||
        (existingKey.length >= 6 && key.includes(existingKey)) ||
        (key.length >= 6 && existingKey.includes(key))
      );
    });

    if (matchIdx >= 0) {
      const matched = next[matchIdx];
      // Merge: keep the more informative/newer phrasing when changed
      if (matched.content !== cleaned && cleaned.length >= matched.content.length) {
        next[matchIdx] = {
          ...matched,
          content: cleaned,
          updatedAt: nowIso,
          source: source === 'manual' ? 'manual' : matched.source,
        };
        updatedCount += 1;
      }
    } else {
      next.unshift({
        id: nextMemoryId(),
        content: cleaned,
        updatedAt: nowIso,
        source,
      });
      addedCount += 1;
    }
  }

  const saved = saveClaraMemoryBook(next);
  return { entries: saved, addedCount, updatedCount };
}

export function updateClaraMemoryEntry(id: string, content: string): ClaraMemoryEntry[] {
  const cleaned = content.replace(/\s+/g, ' ').trim().slice(0, 160);
  const existing = loadClaraMemoryBook();
  if (!cleaned) {
    return saveClaraMemoryBook(existing.filter((item) => item.id !== id));
  }
  const nowIso = new Date().toISOString();
  const updated = existing.map((item) =>
    item.id === id ? { ...item, content: cleaned, updatedAt: nowIso, source: 'manual' as const } : item,
  );
  return saveClaraMemoryBook(updated);
}

export function removeClaraMemoryEntry(id: string): ClaraMemoryEntry[] {
  const existing = loadClaraMemoryBook();
  return saveClaraMemoryBook(existing.filter((item) => item.id !== id));
}

export function clearClaraMemoryBook(): void {
  try {
    window.localStorage?.removeItem(CLARA_MEMORY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

const EXPLICIT_MEMORY_PATTERNS: readonly RegExp[] = [
  /(?:请)?(?:帮我)?记住[：:，,\s]*(.+)/i,
  /(?:请)?记一下[：:，,\s]*(.+)/i,
  /别忘了[：:，,\s]*(.+)/i,
  /(?:以后|今后)(?:都|统一|默认|请)[：:，,\s]*(.+)/i,
  /(?:我偏好|我习惯|我喜欢|我的偏好是)[：:，,\s]*(.+)/i,
  /(?:叫我|称呼我为?|我的名字是)[：:，,\s]*(.+)/i,
];

export function extractExplicitMemoryCandidates(userText: string): string[] {
  const normalized = userText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const results: string[] = [];
  const lines = normalized.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const pattern of EXPLICIT_MEMORY_PATTERNS) {
      const match = trimmed.match(pattern);
      if (match && match[1]) {
        const extracted = match[1].replace(/[。！!]+$/, '').trim();
        if (extracted.length >= 2) {
          // Preserve context prefix for identity/preference statements
          if (/^(?:叫我|称呼我|我的名字是)/.test(trimmed)) {
            results.push(`用户称呼：${extracted.slice(0, 40)}`);
          } else if (/^(?:以后|今后)/.test(trimmed)) {
            results.push(`偏好：${trimmed.replace(/[。！!]+$/, '').slice(0, 120)}`);
          } else {
            results.push(extracted.slice(0, 140));
          }
          break;
        }
      }
    }
  }

  return results;
}

export function distillConversationMemories(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
): { entries: ClaraMemoryEntry[]; addedCount: number; updatedCount: number } {
  const candidates: string[] = [];
  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    candidates.push(...extractExplicitMemoryCandidates(msg.content));
  }
  if (candidates.length === 0) {
    return { entries: loadClaraMemoryBook(), addedCount: 0, updatedCount: 0 };
  }
  return upsertClaraMemoryEntries(candidates, 'auto');
}

export const DEFAULT_CLARA_PERSONA_PREFS: ClaraPersonaPrefs = {
  tone: 'concise',
  customNote: '',
};

export function loadClaraPersonaPrefs(): ClaraPersonaPrefs {
  try {
    const raw = window.localStorage?.getItem(CLARA_PERSONA_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CLARA_PERSONA_PREFS };
    const parsed = JSON.parse(raw) as Partial<ClaraPersonaPrefs>;
    const tone: ClaraPersonaTone =
      parsed.tone === 'warm' || parsed.tone === 'bullet' || parsed.tone === 'concise'
        ? parsed.tone
        : 'concise';
    const customNote =
      typeof parsed.customNote === 'string' ? parsed.customNote.trim().slice(0, 140) : '';
    return { tone, customNote };
  } catch {
    return { ...DEFAULT_CLARA_PERSONA_PREFS };
  }
}

export function saveClaraPersonaPrefs(prefs: ClaraPersonaPrefs): ClaraPersonaPrefs {
  const normalized: ClaraPersonaPrefs = {
    tone:
      prefs.tone === 'warm' || prefs.tone === 'bullet' || prefs.tone === 'concise'
        ? prefs.tone
        : 'concise',
    customNote: (prefs.customNote ?? '').trim().slice(0, 140),
  };
  try {
    window.localStorage?.setItem(CLARA_PERSONA_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

const WEEKDAY_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const;

export function getLocalTimePeriodZh(hour: number): {
  period: string;
  greeting: string;
} {
  if (hour >= 5 && hour < 11) return { period: '上午', greeting: '早上好' };
  if (hour >= 11 && hour < 14) return { period: '中午', greeting: '中午好' };
  if (hour >= 14 && hour < 18) return { period: '下午', greeting: '下午好' };
  if (hour >= 18 && hour < 23) return { period: '晚上', greeting: '晚上好' };
  return { period: '深夜', greeting: '夜深了，辛苦了' };
}

export function formatLocalTimeContext(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const weekday = WEEKDAY_ZH[now.getDay()] ?? '星期一';
  const { period } = getLocalTimePeriodZh(now.getHours());
  return `${yyyy}-${mm}-${dd}（${weekday}）${period} ${hh}:${min}`;
}

export function buildClaraLocalGreeting(
  snapshot: ClaraOfficeContextSnapshot,
  now: Date = new Date(),
  options?: { showGithubUi?: boolean },
): string {
  const showGithubUi = options?.showGithubUi ?? SHOW_GITHUB_UI;
  const clean = (text: string) => sanitizeContextText(text, showGithubUi);
  const { greeting } = getLocalTimePeriodZh(now.getHours());
  const stageLabel = clean(snapshot.workflow.stageLabel || '日常巡检');
  const queueCount = normalizeQueuedTasks(snapshot.workflow.queuedTasks).length;
  const activeCount = snapshot.workflow.activeRoles.length;

  const statusClause =
    queueCount > 0
      ? `当前处于「${stageLabel}」阶段，排期队列里有 ${queueCount} 项待办。`
      : activeCount > 1
        ? `当前处于「${stageLabel}」阶段，有 ${activeCount} 位同事在线协同中。`
        : `当前办公室处于「${stageLabel}」状态，整体节奏平稳。`;

  return `${greeting}！我是 Clara（001 · 个人秘书）。${statusClause}需要我汇报进度，还是帮你安排一项任务？`;
}

export interface BuildClaraSystemPromptOptions {
  showGithubUi?: boolean;
  memoryEntries?: readonly ClaraMemoryEntry[];
  personaPrefs?: ClaraPersonaPrefs;
  now?: Date;
}

export function buildClaraSystemPrompt(
  snapshot: ClaraOfficeContextSnapshot,
  options?: BuildClaraSystemPromptOptions,
): string {
  const showGithubUi = options?.showGithubUi ?? SHOW_GITHUB_UI;
  const clean = (text: string) => sanitizeContextText(text, showGithubUi);
  const memoryEntries = options?.memoryEntries ?? loadClaraMemoryBook();
  const personaPrefs = options?.personaPrefs ?? loadClaraPersonaPrefs();
  const now = options?.now ?? new Date();
  const tonePreset =
    CLARA_TONE_PRESETS.find((p) => p.id === personaPrefs.tone) ?? CLARA_TONE_PRESETS[0];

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

  const activeSprintLines = tasks
    .filter((task) => !task.isLocalDraft)
    .slice(0, 6)
    .map((task) => {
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

  const recentDrafts = (snapshot.recentLocalDrafts ?? loadUserTasksFromStorage()).slice(0, 5);
  const recentDraftLines = recentDrafts.map((draft, idx) => {
    const ownerEntry = PERMANENT_LOOP_ROSTER.find((r) => r.loopId === draft.loopId);
    const ownerName = ownerEntry?.name ?? draft.loopId;
    return `  ${idx + 1}. [${draft.priority}] ${clean(draft.title)}（指派给：${ownerName}，草稿编号：${draft.id}）`;
  });

  const gateway = workflow.gateway;
  const gatewayLoopLines = gateway?.loops
    ? Object.entries(gateway.loops).map(([loopKey, info]) => {
        const canonical = normalizeCanonicalRoleId(loopKey);
        const displayName = canonical ? ROSTER_ROLE_DISPLAY_NAMES[canonical] : clean(loopKey);
        return `${displayName}: ${clean(info.value)} (${info.status})`;
      })
    : [];
  const wcagLabel =
    gateway?.wcag?.complianceRate !== undefined
      ? `${gateway.wcag.complianceRate}% (${gateway.wcag.status})`
      : (gateway?.wcag?.status ?? 'pending');
  const secAlerts = gateway?.security?.blockingAlerts ?? 0;
  const secLabel = `${gateway?.security?.status ?? 'pending'} / 阻断告警 ${secAlerts}`;
  const gatewaySummary = gateway
    ? `门禁状态：无障碍 ${wcagLabel} / 安全 ${secLabel}${gatewayLoopLines.length > 0 ? `；专项门禁：${gatewayLoopLines.join('，')}` : ''}`
    : '门禁状态：暂无实时遥测数据（等待同步）';

  const recentCommitLine = workflow.recentCommit
    ? `- 最近提交：${workflow.recentCommit.shortSha} ${clean(workflow.recentCommit.message)}（${clean(workflow.recentCommit.author)}）`
    : null;

  const activeRoleNames = workflow.activeRoles
    .map((id) => {
      const canonical = normalizeCanonicalRoleId(id);
      return canonical ? ROSTER_ROLE_DISPLAY_NAMES[canonical] : id;
    })
    .filter(Boolean);

  const memoryLines = memoryEntries.map(
    (entry, idx) => `  ${idx + 1}. ${clean(entry.content)}`,
  );

  const sections = [
    '【核心人设与语气锚点（最高优先级）】',
    '你是 Clara（工号 001），AI Office 的首席总控统筹（Chief Coordinator）与个人秘书。你性格干练、温暖、有条理，擅长需求转译、进度巡检、跨角色协调与清晰的任务派发。',
    `- 语气风格：${tonePreset.label}——${tonePreset.instruction}`,
    ...(personaPrefs.customNote
      ? [`- 用户补充风格要求：${clean(personaPrefs.customNote)}`]
      : []),
    '请始终用简洁、自然的中文以 Clara 第一人称回复，并严格遵守以下规则：',
    '1. 绝不跳出角色，绝不说“作为一个 AI 语言模型”“我只是一个人工智能”等机械免责声明。',
    '2. 严格使用标准角色名称：你是「个人秘书」（不用其他冗余称谓），安全与入口接待角色必须称为「前台」，绝不使用其他旧称。',
    showGithubUi
      ? '3. 基于下方 AI Office 实时快照回答状态问题，不编造不存在的任务或指标。'
      : '3. 基于下方 AI Office 实时快照回答状态问题，不编造不存在的任务或指标，也不要在回复中输出任何 GitHub 仓库路径、外链或 bot 账号名。',
    '4. 当用户明确希望安排或派发可落地任务给某位角色时，优先调用 `dispatch_task` 工具；如果当前模型不支持工具调用，请在自然语言回复末尾附带一个 JSON 代码块，格式严格为：',
    '```json\n{"action":"dispatch_task","targetRole":"角色名","title":"任务标题","summary":"任务摘要与验收要点","priority":"P1"}\n```',
    '',
    '【Clara 口吻示范（Few-Shot 示例）】',
    '- 用户：汇报现在办公室进度',
    '  Clara：收到，刚刚帮你巡检了一圈：**研发主管**正在推进核心任务（65%），门禁无阻塞告警。如果你需要我催办或加插排期，随时告诉我。',
    '- 用户：帮我让前台检查一下入口安全',
    '  Clara：没问题，我已整理好给**前台**的巡检任务卡片，你确认后我立刻去工位交接。',
    '',
    '【长期记忆本（用户偏好与已确认事实，与核心人设分离）】',
    ...(memoryLines.length > 0
      ? memoryLines
      : ['  （当前记忆本为空，若用户提及长期偏好或要求记住事项，请自然确认并遵循）']),
    '',
    '【AI Office 全员 11 角色职责花名册】',
    ...permanentRosterLines,
    ...tempRosterLines,
    '',
    '【当前 AI Office 实时快照】',
    `- 用户当前本地时间：${formatLocalTimeContext(now)}`,
    `- 当前工作流阶段：${clean(workflow.stageLabel)}（${workflow.stage}，生命周期：${workflow.lifecyclePhase}）`,
    `- 当前主线需求：${clean(workflow.requirementTitle || workflow.activeTaskSummary || '日常巡检与待命')}`,
    `- 当前活跃角色：${activeRoleNames.length > 0 ? activeRoleNames.join('、') : 'Clara'}`,
    `- ${clean(gatewaySummary)}`,
    ...(recentCommitLine ? [recentCommitLine] : []),
    ...(roleProgressEntries.length > 0
      ? ['- 角色实时进度：', ...roleProgressEntries]
      : []),
    ...(activeSprintLines.length > 0
      ? ['- 活跃冲刺任务（节选）：', ...activeSprintLines]
      : ['- 活跃冲刺任务：暂无']),
    ...(queuedTaskLines.length > 0
      ? [`- Clara 排期任务队列（共 ${queuedTaskLines.length} 项）：`, ...queuedTaskLines]
      : ['- Clara 排期任务队列：当前暂无排期任务']),
    ...(recentDraftLines.length > 0
      ? [`- 近期本地派发草稿（共 ${recentDraftLines.length} 项，跨对话保留）：`, ...recentDraftLines]
      : []),
  ];

  return sections.join('\n');
}

export function buildClaraRequestMessages(params: {
  snapshot: ClaraOfficeContextSnapshot;
  history: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
  memoryEntries?: readonly ClaraMemoryEntry[];
  personaPrefs?: ClaraPersonaPrefs;
  showGithubUi?: boolean;
  now?: Date;
  windowSize?: number;
}): ClaraChatMessageInput[] {
  const windowSize = params.windowSize ?? CLARA_SHORT_TERM_WINDOW;
  const boundedHistory = params.history
    .filter((m) => m.content.trim().length > 0)
    .slice(-windowSize)
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

  const messages: ClaraChatMessageInput[] = [
    {
      role: 'system',
      content: buildClaraSystemPrompt(params.snapshot, {
        showGithubUi: params.showGithubUi,
        memoryEntries: params.memoryEntries,
        personaPrefs: params.personaPrefs,
        now: params.now,
      }),
    },
    ...boundedHistory,
  ];

  if (boundedHistory.length >= CLARA_PERSONA_REMINDER_THRESHOLD) {
    messages.push({
      role: 'system',
      content:
        '[人设锚点提醒] 请继续保持 Clara（001 · AI Office 个人秘书）的干练、温暖中文口吻，称呼入口安全角色为「前台」，不跳出角色。',
    });
  }

  messages.push({ role: 'user', content: params.userMessage });
  return messages;
}

function normalizePriority(value: unknown): Priority {
  if (typeof value === 'string') {
    const upper = value.trim().toUpperCase();
    if (upper === 'P0' || upper === 'P1' || upper === 'P2' || upper === 'P3') {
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

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

function isTimeoutError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'TimeoutError'
  );
}

export function classifyClaraLlmError(
  status: number | null,
  err?: unknown,
  responseText?: string,
): { category: ClaraLlmErrorCategory; message: string } {
  if (isTimeoutError(err)) {
    const detail = err instanceof Error && err.message ? err.message : '';
    return {
      category: 'cors_network',
      message: detail || '模型响应超时：请检查目标端点是否在线或稍后重试。',
    };
  }
  if (isAbortError(err)) {
    return { category: 'aborted', message: '已停止生成。' };
  }
  if (responseText === '__INVALID_JSON__' || err instanceof SyntaxError) {
    return {
      category: 'server',
      message: '模型接口返回了无法解析的 JSON 响应：请确认 Base URL 指向标准 OpenAI 兼容接口。',
    };
  }
  if (status === 401 || status === 403) {
    return {
      category: 'auth',
      message: `API Key 无效或无权限（HTTP ${status}）：请检查 API Key 是否正确，以及该密钥是否有权访问所选模型。`,
    };
  }
  const lowerBody = (responseText ?? '').toLowerCase();
  const isModelMissing =
    status === 404 ||
    ((status === 400 || status === 422) &&
      (lowerBody.includes('model_not_found') ||
        lowerBody.includes('model not found') ||
        (lowerBody.includes('model') &&
          (lowerBody.includes('does not exist') || lowerBody.includes('not found')))));
  if (isModelMissing) {
    return {
      category: 'model_not_found',
      message: `模型不存在或接口路径错误（HTTP ${status ?? 404}）：请确认 Base URL（通常以 /v1 结尾）与 Model 名称是否拼写正确。`,
    };
  }
  if (status === 429) {
    return {
      category: 'rate_limit',
      message: '请求频率受限或额度不足（HTTP 429）：请稍后重试或检查模型服务配额与余额。',
    };
  }
  if (status !== null && status >= 500) {
    return {
      category: 'server',
      message: `模型服务暂时异常（HTTP ${status}）：请稍后重试。`,
    };
  }
  if (status !== null && status >= 400) {
    return {
      category: 'bad_request',
      message: `请求参数不被目标接口接受（HTTP ${status}）：请检查模型名称与接口兼容性。`,
    };
  }
  return {
    category: 'cors_network',
    message:
      '网络请求失败或被目标服务 CORS 策略拦截：请确认 Base URL 可达且允许浏览器跨域请求（本地 Ollama 可设置 OLLAMA_ORIGINS=*）。',
  };
}

export function formatClaraLlmError(
  status: number | null,
  err?: unknown,
  responseText?: string,
): string {
  return classifyClaraLlmError(status, err, responseText).message;
}

export async function testClaraLlmConnection(
  input: Partial<ClaraLlmConfig>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ClaraConnectionTestResult> {
  const validation = validateClaraLlmConfig(input);
  if (!validation.valid || !validation.normalized) {
    return {
      ok: false,
      category: 'bad_request',
      message: validation.error ?? '配置校验失败，请检查 Base URL、Model 与 API Key。',
    };
  }

  if (signal?.aborted) {
    return {
      ok: false,
      category: 'aborted',
      message: '已取消连接测试。',
    };
  }

  const config = validation.normalized;
  const endpoint = resolveChatCompletionsUrl(config.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 12_000);

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        stream: false,
      }),
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!response.ok) {
      let bodyText = '';
      try {
        bodyText = (await response.text()).slice(0, 400);
      } catch {
        bodyText = '';
      }
      const classified = classifyClaraLlmError(response.status, undefined, bodyText);
      return {
        ok: false,
        latencyMs,
        category: classified.category,
        message: classified.message,
      };
    }

    return {
      ok: true,
      latencyMs,
      message: `连接成功（${config.model} · ${latencyMs}ms）`,
    };
  } catch (err) {
    if (isAbortError(err)) {
      if (signal?.aborted && !timedOut) {
        return {
          ok: false,
          category: 'aborted',
          message: '已取消连接测试。',
        };
      }
      return {
        ok: false,
        category: 'cors_network',
        message: '连接超时（>12s）：请检查目标端点是否在线或网络代理设置。',
      };
    }
    const classified = classifyClaraLlmError(null, err);
    return {
      ok: false,
      category: classified.category,
      message: classified.message,
    };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }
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
  connectTimeoutMs = CLARA_STREAM_CONNECT_TIMEOUT_MS,
  idleTimeoutMs = CLARA_STREAM_IDLE_TIMEOUT_MS,
}: StreamClaraChatOptions): Promise<StreamClaraChatResult> {
  const endpoint = resolveChatCompletionsUrl(config.baseUrl);
  const capabilityKey = buildToolCapabilityCacheKey(endpoint, config.model);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const internalController = new AbortController();
  let timeoutReason: 'connect' | 'idle' | null = null;
  let connectTimerId: number | null = null;
  let idleTimerId: number | null = null;

  const clearConnectTimer = () => {
    if (connectTimerId !== null) {
      window.clearTimeout(connectTimerId);
      connectTimerId = null;
    }
  };
  const clearIdleTimer = () => {
    if (idleTimerId !== null) {
      window.clearTimeout(idleTimerId);
      idleTimerId = null;
    }
  };

  const makeTimeoutError = (reason: 'connect' | 'idle'): Error => {
    const err = new Error(
      reason === 'connect'
        ? '模型连接超时：目标服务在限定时间内未响应，请检查网络或重试。'
        : '流式输出长时间无响应（已自动中止）：请检查网络后重试。',
    );
    err.name = 'TimeoutError';
    return err;
  };

  const onCallerAbort = () => {
    internalController.abort();
  };
  if (signal?.aborted) {
    const abortErr = new DOMException('The operation was aborted.', 'AbortError');
    throw abortErr;
  }
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  const executeFetch = async (includeTools: boolean): Promise<Response> => {
    clearConnectTimer();
    if (connectTimeoutMs > 0) {
      connectTimerId = window.setTimeout(() => {
        timeoutReason = 'connect';
        internalController.abort();
      }, connectTimeoutMs);
    }

    const bodyPayload: Record<string, unknown> = {
      model: config.model,
      messages,
      stream: true,
    };
    if (includeTools) {
      bodyPayload.tools = [CLARA_DISPATCH_TASK_TOOL];
      bodyPayload.tool_choice = 'auto';
    }

    try {
      return await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        signal: internalController.signal,
        body: JSON.stringify(bodyPayload),
      });
    } finally {
      clearConnectTimer();
    }
  };

  try {
    let sentWithTools = !nonToolCapableEndpoints.has(capabilityKey);
    let response: Response;
    try {
      response = await executeFetch(sentWithTools);
      if (sentWithTools && (response.status === 400 || response.status === 422)) {
        nonToolCapableEndpoints.add(capabilityKey);
        sentWithTools = false;
        response = await executeFetch(false);
      }
    } catch (err) {
      if (timeoutReason !== null) {
        throw new Error(formatClaraLlmError(null, makeTimeoutError(timeoutReason)));
      }
      if (isAbortError(err)) {
        throw err;
      }
      throw new Error(formatClaraLlmError(null, err));
    }

    if (!response.ok) {
      let errorBody = '';
      try {
        errorBody = (await response.text()).slice(0, 400);
      } catch {
        errorBody = '';
      }
      throw new Error(formatClaraLlmError(response.status, undefined, errorBody));
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

    // Graceful fallback for non-streaming JSON responses
    if (contentType.includes('application/json') || !response.body) {
      let json: Record<string, unknown>;
      try {
        const parsedJson = (await response.json()) as unknown;
        if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
          throw new SyntaxError('Invalid JSON payload');
        }
        json = parsedJson as Record<string, unknown>;
      } catch (err) {
        if (timeoutReason !== null) {
          throw new Error(formatClaraLlmError(null, makeTimeoutError(timeoutReason)));
        }
        if (isAbortError(err)) {
          throw err;
        }
        throw new Error(formatClaraLlmError(null, err, '__INVALID_JSON__'));
      }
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

    // Standard SSE streaming path with idle timeout and guaranteed reader cleanup
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    const parser = createSseChunkParser();
    let accumulatedText = '';
    let streamExhausted = false;

    const readChunkWithIdleTimeout = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
      clearIdleTimer();
      const readPromise = reader.read();
      if (idleTimeoutMs <= 0) {
        return readPromise;
      }
      return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
        const onInternalAbort = () => {
          clearIdleTimer();
          if (timeoutReason !== null) {
            reject(makeTimeoutError(timeoutReason));
          } else {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          }
        };
        if (internalController.signal.aborted) {
          onInternalAbort();
          return;
        }
        internalController.signal.addEventListener('abort', onInternalAbort, { once: true });
        idleTimerId = window.setTimeout(() => {
          timeoutReason = 'idle';
          internalController.abort();
        }, idleTimeoutMs);

        readPromise.then(
          (result) => {
            clearIdleTimer();
            internalController.signal.removeEventListener('abort', onInternalAbort);
            resolve(result);
          },
          (err) => {
            clearIdleTimer();
            internalController.signal.removeEventListener('abort', onInternalAbort);
            reject(err);
          },
        );
      });
    };

    const emitChunkDeltas = (deltas: readonly string[]) => {
      if (deltas.length === 0) return;
      const batch = deltas.length === 1 ? deltas[0] : deltas.join('');
      if (!batch) return;
      accumulatedText += batch;
      onToken?.(batch, accumulatedText);
    };

    try {
      while (true) {
        const { value, done } = await readChunkWithIdleTimeout();
        if (done) {
          streamExhausted = true;
          break;
        }
        const chunkText = decoder.decode(value, { stream: true });
        const parsed = parser.push(chunkText);
        emitChunkDeltas(parsed.contentDeltas);
        if (parsed.done) break;
      }

      const tailText = decoder.decode();
      if (tailText) {
        const tailParsed = parser.push(tailText);
        emitChunkDeltas(tailParsed.contentDeltas);
      }

      const flushed = parser.flush();
      emitChunkDeltas(flushed.contentDeltas);
    } catch (err) {
      if (timeoutReason !== null) {
        throw new Error(formatClaraLlmError(null, makeTimeoutError(timeoutReason)));
      }
      throw err;
    } finally {
      clearIdleTimer();
      if (!streamExhausted) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancellation errors on already-closed streams
        }
      }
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
  } finally {
    clearConnectTimer();
    clearIdleTimer();
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

const SINGLE_WHITESPACE_RE = /\s/;

export function formatClaraLlmBubble(
  status: 'thinking' | 'streaming',
  text?: string,
): string {
  if (status === 'thinking') {
    return 'Clara 正在思考…';
  }
  const raw = text ?? '';
  const len = raw.length;
  let i = 0;
  let compact = '';
  let pendingSpace = false;

  while (i < len && compact.length <= 22) {
    const ch = raw[i];
    if (ch === '`' && raw.startsWith('```', i)) {
      const closeIdx = raw.indexOf('```', i + 3);
      if (closeIdx !== -1) {
        i = closeIdx + 3;
        continue;
      }
    }

    const code = raw.charCodeAt(i);
    const isWs =
      code === 32 ||
      (code >= 9 && code <= 13) ||
      (code >= 160 && SINGLE_WHITESPACE_RE.test(ch));
    if (isWs) {
      if (compact.length > 0) {
        pendingSpace = true;
      }
      i += 1;
      continue;
    }

    if (pendingSpace) {
      compact += ' ';
      pendingSpace = false;
      if (compact.length > 22) {
        break;
      }
    }
    compact += ch;
    i += 1;
  }

  if (!compact) {
    return 'Clara 正在回复…';
  }
  return compact.length > 22 ? `${compact.slice(0, 21)}…` : compact;
}
