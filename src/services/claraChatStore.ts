import {
  PERMANENT_LOOP_ROSTER,
  ROSTER_ROLE_DISPLAY_NAMES,
  ROSTER_ROLE_TO_LOOP_ID,
  TEMP_COLLABORATOR_ROSTER,
  normalizeCanonicalRoleId,
  type CanonicalRoleId,
} from '../../shared/loopRoster';
import type { Priority } from '../types/stitch';
import {
  emitClaraLlmActivity,
  getClaraLlmActivity,
  isSameClaraLlmActivity,
} from './claraActivityBus';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  buildClaraRequestMessages,
  distillConversationMemories,
  extractExplicitMemoryCandidates,
  formatClaraLlmBubble,
  loadClaraMemoryBook,
  loadClaraPersonaPrefs,
  parseDispatchIntentFromPayload,
  streamClaraChatCompletion,
  upsertClaraMemoryEntries,
  type ClaraDispatchIntent,
  type ClaraLlmActivityState,
  type ClaraLlmConfig,
  type ClaraOfficeContextSnapshot,
  type ClaraPersonaPrefs,
} from './claraLlm';

export interface ClaraChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isStreaming?: boolean;
  dispatchIntent?: ClaraDispatchIntent | null;
  dispatchStatus?: 'pending' | 'dispatching' | 'confirmed' | 'cancelled';
  dispatchNote?: string;
  dispatchedDraftId?: string;
}

export interface ClaraDispatchOutcome {
  localDraftId?: string;
  remoteDispatched?: boolean;
  note?: string;
}

export interface ClaraChatStoreSnapshot {
  messages: ClaraChatMessage[];
  isStreaming: boolean;
  chatError: string;
  lastFailedPrompt: string | null;
  memoryNotice: string;
}

const MAX_PERSISTED_MESSAGES = 40;

const TEMP_ROLE_TO_SUPERVISOR_LOOP_ID: Record<string, string> = {
  'dev-eng': 'bJ12_be9kYk',
  'qa-eng': 'KLtMgzvhtP8',
  ops: 'bJ12_be9kYk',
};

const TEMP_ROLE_TO_CHARACTER_ID: Record<string, string> = Object.fromEntries(
  TEMP_COLLABORATOR_ROSTER.map((entry) => [entry.roleId, entry.id]),
);

export const ALL_DISPATCHABLE_ROLES: ReadonlyArray<{
  roleId: CanonicalRoleId;
  name: string;
}> = [
  ...PERMANENT_LOOP_ROSTER.filter((r) => r.roleId !== 'clara').map((r) => ({
    roleId: r.roleId,
    name: r.name,
  })),
  ...TEMP_COLLABORATOR_ROSTER.map((r) => ({
    roleId: r.roleId,
    name: r.name,
  })),
];

let chatMessageSeq = 0;
function nextMessageId(): string {
  chatMessageSeq += 1;
  return `clara-msg-${Date.now().toString(36)}-${chatMessageSeq}`;
}

export function loadPersistedClaraChatHistory(): ClaraChatMessage[] {
  try {
    const raw = window.localStorage?.getItem(CLARA_CHAT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ClaraChatMessage[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (rec.role !== 'user' && rec.role !== 'assistant') continue;
      if (typeof rec.content !== 'string') continue;

      const intent = rec.dispatchIntent
        ? parseDispatchIntentFromPayload({
            targetRole: (rec.dispatchIntent as Record<string, unknown>).targetRoleId ??
              (rec.dispatchIntent as Record<string, unknown>).targetRoleName,
            title: (rec.dispatchIntent as Record<string, unknown>).title,
            summary: (rec.dispatchIntent as Record<string, unknown>).summary,
            priority: (rec.dispatchIntent as Record<string, unknown>).priority,
          })
        : null;

      let dispatchStatus: ClaraChatMessage['dispatchStatus'];
      if (intent) {
        if (rec.dispatchStatus === 'confirmed' || rec.dispatchStatus === 'cancelled') {
          dispatchStatus = rec.dispatchStatus;
        } else {
          dispatchStatus = 'pending';
        }
      }

      valid.push({
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : nextMessageId(),
        role: rec.role,
        content: rec.content,
        isStreaming: false,
        ...(intent ? { dispatchIntent: intent, dispatchStatus } : {}),
        ...(typeof rec.dispatchNote === 'string' ? { dispatchNote: rec.dispatchNote } : {}),
        ...(typeof rec.dispatchedDraftId === 'string'
          ? { dispatchedDraftId: rec.dispatchedDraftId }
          : {}),
      });
    }
    return valid.slice(-MAX_PERSISTED_MESSAGES);
  } catch {
    return [];
  }
}

function persistClaraChatHistory(messages: readonly ClaraChatMessage[]): void {
  try {
    const serializable = messages
      .filter((m) => m.content.trim().length > 0 || Boolean(m.dispatchIntent))
      .slice(-MAX_PERSISTED_MESSAGES)
      .map((m) => ({
        ...m,
        isStreaming: false,
      }));
    if (serializable.length === 0) {
      window.localStorage?.removeItem(CLARA_CHAT_HISTORY_STORAGE_KEY);
    } else {
      window.localStorage?.setItem(
        CLARA_CHAT_HISTORY_STORAGE_KEY,
        JSON.stringify(serializable),
      );
    }
  } catch {
    // Ignore restricted storage errors
  }
}

type StoreListener = () => void;

interface PendingStreamFrame {
  generation: number;
  assistantMsgId: string;
  accumulated: string;
}

const listeners = new Set<StoreListener>();
let activeAbortController: AbortController | null = null;
let activeStreamGeneration = 0;
let activeActivityCallback: ((activity: ClaraLlmActivityState) => void) | null = null;
let pendingStreamFrame: PendingStreamFrame | null = null;
let pendingFrameHandle: number | null = null;
let pendingMicrotaskActive = false;

let storeState: ClaraChatStoreSnapshot = {
  messages: loadPersistedClaraChatHistory(),
  isStreaming: false,
  chatError: '',
  lastFailedPrompt: null,
  memoryNotice: '',
};

function notifyStore(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setStoreState(
  updater: (prev: ClaraChatStoreSnapshot) => ClaraChatStoreSnapshot,
  shouldPersist = false,
): void {
  storeState = updater(storeState);
  if (shouldPersist) {
    persistClaraChatHistory(storeState.messages);
  }
  notifyStore();
}

function broadcastActivity(activity: ClaraLlmActivityState): void {
  if (isSameClaraLlmActivity(getClaraLlmActivity(), activity)) {
    return;
  }
  emitClaraLlmActivity(activity);
  activeActivityCallback?.(activity);
}

function cancelPendingStreamFrame(): void {
  if (
    pendingFrameHandle !== null &&
    typeof window !== 'undefined' &&
    typeof window.cancelAnimationFrame === 'function'
  ) {
    window.cancelAnimationFrame(pendingFrameHandle);
  }
  pendingFrameHandle = null;
  pendingMicrotaskActive = false;
  pendingStreamFrame = null;
}

function commitStreamFrame(frame: PendingStreamFrame): void {
  if (frame.generation !== activeStreamGeneration) return;
  setStoreState((prev) => ({
    ...prev,
    messages: prev.messages.map((m) =>
      m.id === frame.assistantMsgId ? { ...m, content: frame.accumulated } : m,
    ),
  }));
  broadcastActivity({
    status: 'streaming',
    bubbleText: formatClaraLlmBubble('streaming', frame.accumulated),
  });
}

function flushPendingStreamFrame(expectedGeneration?: number): void {
  const frame = pendingStreamFrame;
  cancelPendingStreamFrame();
  if (!frame) return;
  if (expectedGeneration !== undefined && frame.generation !== expectedGeneration) {
    return;
  }
  commitStreamFrame(frame);
}

function scheduleStreamFrame(
  generation: number,
  assistantMsgId: string,
  accumulated: string,
): void {
  if (generation !== activeStreamGeneration) return;
  pendingStreamFrame = { generation, assistantMsgId, accumulated };

  if (
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function'
  ) {
    if (pendingFrameHandle !== null) return;
    pendingFrameHandle = window.requestAnimationFrame(() => {
      pendingFrameHandle = null;
      const frame = pendingStreamFrame;
      pendingStreamFrame = null;
      if (!frame || frame.generation !== activeStreamGeneration) return;
      commitStreamFrame(frame);
    });
    return;
  }

  if (pendingMicrotaskActive) return;
  pendingMicrotaskActive = true;
  queueMicrotask(() => {
    pendingMicrotaskActive = false;
    const frame = pendingStreamFrame;
    pendingStreamFrame = null;
    if (!frame || frame.generation !== activeStreamGeneration) return;
    commitStreamFrame(frame);
  });
}

export function subscribeClaraChatStore(listener: StoreListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getClaraChatStoreSnapshot(): ClaraChatStoreSnapshot {
  return storeState;
}

/**
 * Syncs store from localStorage on panel mount when no stream is active.
 * Keeps in-flight background streams intact while staying consistent across reloads/test resets.
 */
export function syncClaraChatStoreFromStorage(): void {
  if (storeState.isStreaming) return;
  const persisted = loadPersistedClaraChatHistory();
  const dispatchingById = new Map<string, ClaraChatMessage>();
  for (const msg of storeState.messages) {
    if (msg.dispatchStatus === 'dispatching') {
      dispatchingById.set(msg.id, msg);
    }
  }

  const mergedMessages: ClaraChatMessage[] =
    dispatchingById.size === 0
      ? persisted
      : (() => {
          const seenIds = new Set<string>();
          const result = persisted.map((msg) => {
            seenIds.add(msg.id);
            return dispatchingById.get(msg.id) ?? msg;
          });
          for (const [id, msg] of dispatchingById.entries()) {
            if (!seenIds.has(id)) {
              result.push(msg);
            }
          }
          return result;
        })();

  const prevSerialized = JSON.stringify(storeState.messages);
  const nextSerialized = JSON.stringify(mergedMessages);
  if (prevSerialized !== nextSerialized || (mergedMessages.length === 0 && storeState.chatError)) {
    setStoreState(() => ({
      messages: mergedMessages,
      isStreaming: false,
      chatError: '',
      lastFailedPrompt: null,
      memoryNotice: '',
    }));
  }
}

export function clearClaraMemoryNotice(): void {
  if (!storeState.memoryNotice) return;
  setStoreState((prev) => ({ ...prev, memoryNotice: '' }));
}

export function stopClaraChatStream(): void {
  flushPendingStreamFrame(activeStreamGeneration);
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export interface SendClaraMessageOptions {
  config: ClaraLlmConfig;
  text: string;
  snapshot: ClaraOfficeContextSnapshot;
  personaPrefs?: ClaraPersonaPrefs;
  onLlmActivityChange?: (activity: ClaraLlmActivityState) => void;
  fetchImpl?: typeof fetch;
  now?: Date;
}

async function executeClaraStreamTurn(params: {
  config: ClaraLlmConfig;
  userText: string;
  baseMessages: ClaraChatMessage[];
  snapshot: ClaraOfficeContextSnapshot;
  personaPrefs?: ClaraPersonaPrefs;
  onLlmActivityChange?: (activity: ClaraLlmActivityState) => void;
  fetchImpl?: typeof fetch;
  now?: Date;
  skipUserAppend?: boolean;
}): Promise<void> {
  const { config, userText, snapshot, fetchImpl, now } = params;
  const generation = ++activeStreamGeneration;
  stopClaraChatStream();
  activeActivityCallback = params.onLlmActivityChange ?? null;

  let memoryNotice = '';
  if (!params.skipUserAppend) {
    const explicitCandidates = extractExplicitMemoryCandidates(userText);
    if (explicitCandidates.length > 0) {
      const res = upsertClaraMemoryEntries(explicitCandidates, 'auto');
      if (res.addedCount > 0 || res.updatedCount > 0) {
        memoryNotice =
          res.addedCount > 0
            ? `已自动记入记忆本（+${res.addedCount}）`
            : '已更新记忆本中的偏好';
      }
    }
  }

  const userMsg: ClaraChatMessage = {
    id: nextMessageId(),
    role: 'user',
    content: userText,
  };
  const assistantMsgId = nextMessageId();
  const assistantPlaceholder: ClaraChatMessage = {
    id: assistantMsgId,
    role: 'assistant',
    content: '',
    isStreaming: true,
  };

  const memoryEntries = loadClaraMemoryBook();
  const personaPrefs = params.personaPrefs ?? loadClaraPersonaPrefs();
  const requestHistory =
    params.skipUserAppend &&
    params.baseMessages.length > 0 &&
    params.baseMessages[params.baseMessages.length - 1].role === 'user'
      ? params.baseMessages.slice(0, -1)
      : params.baseMessages;
  const requestMessages = buildClaraRequestMessages({
    snapshot,
    history: requestHistory,
    userMessage: userText,
    memoryEntries,
    personaPrefs,
    now,
  });

  const nextMessages = params.skipUserAppend
    ? [...params.baseMessages, assistantPlaceholder]
    : [...params.baseMessages, userMsg, assistantPlaceholder];

  setStoreState(
    () => ({
      messages: nextMessages,
      isStreaming: true,
      chatError: '',
      lastFailedPrompt: null,
      memoryNotice,
    }),
    true,
  );

  broadcastActivity({
    status: 'thinking',
    bubbleText: formatClaraLlmBubble('thinking'),
  });

  const controller = new AbortController();
  activeAbortController = controller;

  try {
    const result = await streamClaraChatCompletion({
      config,
      messages: requestMessages,
      signal: controller.signal,
      fetchImpl,
      onToken: (_delta, accumulated) => {
        if (generation !== activeStreamGeneration) return;
        scheduleStreamFrame(generation, assistantMsgId, accumulated);
      },
    });

    if (generation !== activeStreamGeneration) return;
    flushPendingStreamFrame(generation);

    const finalContent =
      result.displayText ||
      (result.dispatchIntent
        ? `已为你整理任务派发建议，请确认是否派发给${result.dispatchIntent.targetRoleName}。`
        : '已收到你的消息。');

    setStoreState(
      (prev) => ({
        ...prev,
        isStreaming: false,
        messages: prev.messages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: finalContent,
                isStreaming: false,
                dispatchIntent: result.dispatchIntent,
                dispatchStatus: result.dispatchIntent ? 'pending' : undefined,
              }
            : m,
        ),
      }),
      true,
    );

    // Lightweight milestone distillation every 6 user turns
    const userTurns = storeState.messages.filter((m) => m.role === 'user').length;
    if (userTurns > 0 && userTurns % 6 === 0) {
      distillConversationMemories(storeState.messages);
    }
  } catch (err) {
    if (generation !== activeStreamGeneration) return;
    flushPendingStreamFrame(generation);
    const isAbort =
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: unknown }).name === 'AbortError';
    if (isAbort) {
      setStoreState(
        (prev) => ({
          ...prev,
          isStreaming: false,
          messages: prev.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: m.content || '（已停止生成）',
                  isStreaming: false,
                }
              : m,
          ),
        }),
        true,
      );
    } else {
      const message =
        err instanceof Error && err.message
          ? err.message
          : '模型请求失败，请检查网络或端点配置。';
      setStoreState(
        (prev) => ({
          ...prev,
          isStreaming: false,
          chatError: message,
          lastFailedPrompt: userText,
          messages: prev.messages
            .filter((m) => !(m.id === assistantMsgId && !m.content))
            .map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false } : m,
            ),
        }),
        true,
      );
    }
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
    if (generation === activeStreamGeneration) {
      broadcastActivity({ status: 'idle' });
    }
  }
}

export async function sendClaraChatMessage(
  options: SendClaraMessageOptions,
): Promise<void> {
  if (storeState.isStreaming) return;
  const trimmed = options.text.trim();
  if (!trimmed) return;

  await executeClaraStreamTurn({
    config: options.config,
    userText: trimmed,
    baseMessages: storeState.messages,
    snapshot: options.snapshot,
    personaPrefs: options.personaPrefs,
    onLlmActivityChange: options.onLlmActivityChange,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });
}

export async function regenerateLastClaraReply(options: {
  config: ClaraLlmConfig;
  snapshot: ClaraOfficeContextSnapshot;
  personaPrefs?: ClaraPersonaPrefs;
  onLlmActivityChange?: (activity: ClaraLlmActivityState) => void;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<void> {
  if (storeState.isStreaming) return;
  const msgs = storeState.messages;
  let lastUserIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    if (msgs[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx === -1) return;

  const userText = msgs[lastUserIdx].content;
  // Keep messages up to and including the last user message (dropping the previous assistant reply)
  const retained = msgs.slice(0, lastUserIdx + 1);

  await executeClaraStreamTurn({
    config: options.config,
    userText,
    baseMessages: retained,
    snapshot: options.snapshot,
    personaPrefs: options.personaPrefs,
    onLlmActivityChange: options.onLlmActivityChange,
    fetchImpl: options.fetchImpl,
    now: options.now,
    skipUserAppend: true,
  });
}

/**
 * Starts a new chat thread: distills any uncaptured explicit memories first,
 * then clears ONLY the active thread while preserving the Long-Term Memory Book.
 */
export function startNewClaraChat(): void {
  activeStreamGeneration += 1;
  cancelPendingStreamFrame();
  stopClaraChatStream();
  if (storeState.messages.length >= 2) {
    distillConversationMemories(storeState.messages);
  }
  setStoreState(
    () => ({
      messages: [],
      isStreaming: false,
      chatError: '',
      lastFailedPrompt: null,
      memoryNotice: '',
    }),
    true,
  );
  broadcastActivity({ status: 'idle' });
}

export function resetClaraChatOnConfigClear(): void {
  activeStreamGeneration += 1;
  cancelPendingStreamFrame();
  stopClaraChatStream();
  setStoreState(
    () => ({
      messages: [],
      isStreaming: false,
      chatError: '',
      lastFailedPrompt: null,
      memoryNotice: '',
    }),
    true,
  );
  broadcastActivity({ status: 'idle' });
}

export function updatePendingClaraDispatchIntent(
  messageId: string,
  patch: {
    targetRoleId?: CanonicalRoleId;
    title?: string;
    priority?: Priority;
  },
): void {
  setStoreState(
    (prev) => ({
      ...prev,
      messages: prev.messages.map((m) => {
        if (m.id !== messageId || !m.dispatchIntent || m.dispatchStatus !== 'pending') {
          return m;
        }
        const nextIntent = { ...m.dispatchIntent };
        if (patch.targetRoleId) {
          const canonical = normalizeCanonicalRoleId(patch.targetRoleId);
          if (canonical) {
            const permanentLoopId = ROSTER_ROLE_TO_LOOP_ID[canonical];
            nextIntent.targetRoleId = canonical;
            nextIntent.targetRoleName = ROSTER_ROLE_DISPLAY_NAMES[canonical];
            nextIntent.targetLoopId =
              permanentLoopId ?? TEMP_ROLE_TO_SUPERVISOR_LOOP_ID[canonical] ?? 'nOMWV1Hacco';
            nextIntent.targetCharacterId =
              permanentLoopId ?? TEMP_ROLE_TO_CHARACTER_ID[canonical] ?? nextIntent.targetLoopId;
          }
        }
        if (typeof patch.title === 'string') {
          nextIntent.title = patch.title.slice(0, 80);
        }
        if (patch.priority) {
          nextIntent.priority = patch.priority;
        }
        return { ...m, dispatchIntent: nextIntent };
      }),
    }),
    true,
  );
}

export async function confirmClaraDispatchCard(
  messageId: string,
  onConfirmDispatch?: (
    intent: ClaraDispatchIntent,
  ) => Promise<ClaraDispatchOutcome | void> | ClaraDispatchOutcome | void,
): Promise<void> {
  const target = storeState.messages.find((m) => m.id === messageId);
  if (!target || !target.dispatchIntent || target.dispatchStatus !== 'pending') {
    return;
  }

  const intent: ClaraDispatchIntent = {
    ...target.dispatchIntent,
    title: target.dispatchIntent.title.trim() || '未命名任务',
  };

  setStoreState((prev) => ({
    ...prev,
    messages: prev.messages.map((m) =>
      m.id === messageId ? { ...m, dispatchIntent: intent, dispatchStatus: 'dispatching' } : m,
    ),
  }));

  try {
    const outcome = await onConfirmDispatch?.(intent);
    const note =
      outcome?.note ??
      (outcome?.localDraftId
        ? `已派发 · 本地草稿 ${outcome.localDraftId}`
        : `已派发给 ${intent.targetRoleName}`);
    setStoreState(
      (prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                dispatchStatus: 'confirmed',
                dispatchNote: note,
                dispatchedDraftId: outcome?.localDraftId,
              }
            : m,
        ),
      }),
      true,
    );
  } catch {
    setStoreState(
      (prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                dispatchStatus: 'pending',
                dispatchNote: '派发时出现异常，请重试。',
              }
            : m,
        ),
      }),
      true,
    );
  }
}

export function cancelClaraDispatchCard(messageId: string): void {
  setStoreState(
    (prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === messageId && m.dispatchStatus === 'pending'
          ? { ...m, dispatchStatus: 'cancelled' }
          : m,
      ),
    }),
    true,
  );
}
