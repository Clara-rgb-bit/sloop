import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowDown,
  BookMarked,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Square,
  SquarePen,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import '../styles/claraLlmPilot.css';
import type { CanonicalRoleId } from '../../shared/loopRoster';
import { getScrollRegionProps } from '../utils/accessibleScrollRegion';
import {
  ALL_DISPATCHABLE_ROLES,
  cancelClaraDispatchCard,
  clearClaraMemoryNotice,
  confirmClaraDispatchCard,
  getClaraChatStoreSnapshot,
  regenerateLastClaraReply,
  resetClaraChatOnConfigClear,
  sendClaraChatMessage,
  startNewClaraChat,
  stopClaraChatStream,
  subscribeClaraChatStore,
  syncClaraChatStoreFromStorage,
  updatePendingClaraDispatchIntent,
} from '../services/claraChatStore';
import {
  CLARA_PROVIDER_PRESETS,
  CLARA_TONE_PRESETS,
  buildClaraLocalGreeting,
  clearClaraLlmConfig,
  clearClaraMemoryBook,
  loadClaraLlmConfig,
  loadClaraMemoryBook,
  loadClaraPersonaPrefs,
  removeClaraMemoryEntry,
  saveClaraLlmConfig,
  saveClaraPersonaPrefs,
  testClaraLlmConnection,
  updateClaraMemoryEntry,
  upsertClaraMemoryEntries,
  type ClaraConnectionTestResult,
  type ClaraDispatchIntent,
  type ClaraLlmActivityState,
  type ClaraLlmConfig,
  type ClaraMemoryEntry,
  type ClaraPersonaPrefs,
  type ClaraPersonaTone,
} from '../services/claraLlm';
import type { KanbanTask, Priority } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { renderClaraMarkdown } from './claraMarkdown';

export interface ClaraDispatchResult {
  localDraftId?: string;
  remoteDispatched?: boolean;
  note?: string;
}

export interface ClaraLlmPilotPanelProps {
  workflow: ResolvedWorkflowState;
  tasks: readonly KanbanTask[];
  onLlmActivityChange?: (activity: ClaraLlmActivityState) => void;
  onConfirmDispatch?: (
    intent: ClaraDispatchIntent,
  ) => Promise<ClaraDispatchResult | void> | ClaraDispatchResult | void;
  openSettingsInitially?: boolean;
  onConfigChange?: (configured: boolean) => void;
}

export const CLARA_QUICK_PROMPTS: readonly string[] = [
  '汇报现在办公室进度',
  '谁现在比较闲',
  '帮我安排任务',
];

const TEXTAREA_MAX_HEIGHT_PX = 88;
const SCROLL_LOCK_THRESHOLD_PX = 36;

export function ClaraLlmPilotPanel({
  workflow,
  tasks,
  onLlmActivityChange,
  onConfirmDispatch,
  openSettingsInitially = false,
  onConfigChange,
}: ClaraLlmPilotPanelProps) {
  const [savedConfig, setSavedConfig] = useState<ClaraLlmConfig | null>(() =>
    loadClaraLlmConfig(),
  );
  const [isConfigFormOpen, setIsConfigFormOpen] = useState<boolean>(
    () => openSettingsInitially,
  );

  // Config form inputs (kept strictly in component state; apiKey never placed in DOM attributes or logs)
  const [baseUrlInput, setBaseUrlInput] = useState<string>(
    () => savedConfig?.baseUrl ?? '',
  );
  const [modelInput, setModelInput] = useState<string>(
    () => savedConfig?.model ?? '',
  );
  const [apiKeyInput, setApiKeyInput] = useState<string>(
    () => savedConfig?.apiKey ?? '',
  );
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [configError, setConfigError] = useState<string>('');
  const [configNotice, setConfigNotice] = useState<string>('');
  const [isTestingConnection, setIsTestingConnection] = useState<boolean>(false);
  const [connectionTestResult, setConnectionTestResult] =
    useState<ClaraConnectionTestResult | null>(null);

  // Persona prefs
  const [personaPrefs, setPersonaPrefs] = useState<ClaraPersonaPrefs>(() =>
    loadClaraPersonaPrefs(),
  );

  // Long-Term Memory Book (collapsed by default inside settings for screen-share privacy)
  const [isMemoryBookOpen, setIsMemoryBookOpen] = useState<boolean>(false);
  const [memoryEntries, setMemoryEntries] = useState<ClaraMemoryEntry[]>(() =>
    loadClaraMemoryBook(),
  );
  const [newMemoryInput, setNewMemoryInput] = useState<string>('');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState<string>('');

  // Chat store (decoupled from component lifecycle for background stream completion)
  const chatStore = useSyncExternalStore(
    subscribeClaraChatStore,
    getClaraChatStoreSnapshot,
  );
  const { messages, isStreaming, chatError, lastFailedPrompt, memoryNotice } = chatStore;

  const [chatInput, setChatInput] = useState<string>('');
  const [isUserScrolledUp, setIsUserScrolledUp] = useState<boolean>(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [editingDispatchId, setEditingDispatchId] = useState<string | null>(null);

  const isComposingRef = useRef<boolean>(false);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const connectionTestAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef<boolean>(true);
  const latestWorkflowRef = useRef(workflow);
  const latestTasksRef = useRef(tasks);
  latestWorkflowRef.current = workflow;
  latestTasksRef.current = tasks;

  // Sync persisted history on mount (without interrupting any in-flight background stream)
  useEffect(() => {
    syncClaraChatStoreFromStorage();
    setMemoryEntries(loadClaraMemoryBook());
  }, []);

  // Refresh memory list when auto-distillation updates it
  useEffect(() => {
    if (memoryNotice) {
      setMemoryEntries(loadClaraMemoryBook());
    }
  }, [memoryNotice]);

  // Cleanup copy feedback timer and any in-flight connection test on unmount — never abort background stream
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      connectionTestAbortRef.current?.abort();
      connectionTestAbortRef.current = null;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Auto-resize textarea smoothly between 1 and 4 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight || 34, TEXTAREA_MAX_HEIGHT_PX);
    el.style.height = `${Math.max(34, nextHeight)}px`;
  }, [chatInput]);

  // Smart scroll lock: only follow stream to bottom if user has NOT scrolled up
  const lastMessageContentLen =
    messages.length > 0 ? messages[messages.length - 1].content.length : 0;
  useEffect(() => {
    if (isUserScrolledUp) return;
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [messages.length, lastMessageContentLen, isUserScrolledUp]);

  const handleMessagesScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom > SCROLL_LOCK_THRESHOLD_PX) {
      setIsUserScrolledUp(true);
    } else if (distanceFromBottom <= 20) {
      setIsUserScrolledUp(false);
    }
  }, []);

  const scrollToLatest = useCallback(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
    setIsUserScrolledUp(false);
  }, []);

  const queuedCount = workflow.queuedTasks?.length ?? 0;
  const activeRoleCount = workflow.activeRoles.length;
  const localGreeting = useMemo(
    () => buildClaraLocalGreeting({ workflow, tasks }),
    // Recompute only when high-level stage/queue/active count changes, avoiding unnecessary jitter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workflow.stageLabel, queuedCount, activeRoleCount],
  );

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  const handleOpenConfigurePrompt = () => {
    setIsConfigFormOpen(true);
    setConfigError('');
    setConfigNotice('');
    setConnectionTestResult(null);
  };

  const abortPendingConnectionTest = useCallback(() => {
    if (connectionTestAbortRef.current) {
      connectionTestAbortRef.current.abort();
      connectionTestAbortRef.current = null;
      setIsTestingConnection(false);
    }
  }, []);

  const handleApplyPreset = (presetId: string) => {
    const preset = CLARA_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    abortPendingConnectionTest();
    setBaseUrlInput(preset.baseUrl);
    setModelInput(preset.model);
    setConfigError('');
    setConnectionTestResult(null);
  };

  const handleTestConnection = async () => {
    abortPendingConnectionTest();
    const controller = new AbortController();
    connectionTestAbortRef.current = controller;
    setIsTestingConnection(true);
    setConfigError('');
    setConnectionTestResult(null);
    try {
      const result = await testClaraLlmConnection(
        {
          baseUrl: baseUrlInput,
          model: modelInput,
          apiKey: apiKeyInput,
        },
        fetch,
        controller.signal,
      );
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        connectionTestAbortRef.current !== controller
      ) {
        return;
      }
      setConnectionTestResult(result);
    } finally {
      if (mountedRef.current && connectionTestAbortRef.current === controller) {
        connectionTestAbortRef.current = null;
        setIsTestingConnection(false);
      }
    }
  };

  const handleSaveConfig = (event: FormEvent) => {
    event.preventDefault();
    setConfigError('');
    setConfigNotice('');

    const result = saveClaraLlmConfig({
      baseUrl: baseUrlInput,
      model: modelInput,
      apiKey: apiKeyInput,
    });

    if (!result.valid || !result.normalized) {
      setConfigError(result.error ?? '配置校验失败，请检查输入。');
      return;
    }

    const savedPrefs = saveClaraPersonaPrefs(personaPrefs);
    setPersonaPrefs(savedPrefs);
    setSavedConfig(result.normalized);
    setBaseUrlInput(result.normalized.baseUrl);
    setModelInput(result.normalized.model);
    setApiKeyInput(result.normalized.apiKey);
    setShowApiKey(false);
    setIsConfigFormOpen(false);
    setConnectionTestResult(null);
    setConfigNotice('已保存到本机浏览器');
    onConfigChange?.(true);
  };

  const handleClearConfig = () => {
    abortPendingConnectionTest();
    clearClaraLlmConfig();
    resetClaraChatOnConfigClear();
    setSavedConfig(null);
    setBaseUrlInput('');
    setModelInput('');
    setApiKeyInput('');
    setShowApiKey(false);
    setConfigError('');
    setConfigNotice('');
    setConnectionTestResult(null);
    setIsConfigFormOpen(false);
    onLlmActivityChange?.({ status: 'idle' });
    onConfigChange?.(false);
  };

  const handleSendText = useCallback(
    async (textToSend: string) => {
      if (!savedConfig || isStreaming) return;
      const trimmed = textToSend.trim();
      if (!trimmed) return;
      setConfigNotice('');
      setIsUserScrolledUp(false);
      await sendClaraChatMessage({
        config: savedConfig,
        text: trimmed,
        snapshot: {
          workflow: latestWorkflowRef.current,
          tasks: latestTasksRef.current,
        },
        personaPrefs,
        onLlmActivityChange,
      });
    },
    [savedConfig, isStreaming, personaPrefs, onLlmActivityChange],
  );

  const handleChatSubmit = (event: FormEvent) => {
    event.preventDefault();
    const toSend = chatInput.trim();
    if (!toSend || !savedConfig || isStreaming) return;
    setChatInput('');
    void handleSendText(toSend);
  };

  const handleChatKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const nativeEvent = event.nativeEvent as unknown as {
      isComposing?: boolean;
      keyCode?: number;
    };
    if (
      isComposingRef.current ||
      nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      nativeEvent?.keyCode === 229
    ) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const toSend = chatInput.trim();
      if (!toSend || !savedConfig || isStreaming) return;
      setChatInput('');
      void handleSendText(toSend);
    }
  };

  const handleNewChat = () => {
    startNewClaraChat();
    setMemoryEntries(loadClaraMemoryBook());
    setEditingDispatchId(null);
    setIsUserScrolledUp(false);
    setConfigNotice('');
  };

  const handleRegenerate = () => {
    if (!savedConfig || isStreaming) return;
    setIsUserScrolledUp(false);
    void regenerateLastClaraReply({
      config: savedConfig,
      snapshot: {
        workflow: latestWorkflowRef.current,
        tasks: latestTasksRef.current,
      },
      personaPrefs,
      onLlmActivityChange,
    });
  };

  const handleCopyReply = async (messageId: string, content: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(content);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedMessageId(messageId);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMessageId(null);
      copyTimerRef.current = null;
    }, 1800);
  };

  // Memory Book handlers
  const handleAddMemory = () => {
    const trimmed = newMemoryInput.trim();
    if (!trimmed) return;
    const { entries } = upsertClaraMemoryEntries([trimmed], 'manual');
    setMemoryEntries(entries);
    setNewMemoryInput('');
  };

  const handleSaveMemoryEdit = (id: string) => {
    const updated = updateClaraMemoryEntry(id, editingMemoryText);
    setMemoryEntries(updated);
    setEditingMemoryId(null);
    setEditingMemoryText('');
  };

  const handleDeleteMemory = (id: string) => {
    setMemoryEntries(removeClaraMemoryEntry(id));
    if (editingMemoryId === id) {
      setEditingMemoryId(null);
      setEditingMemoryText('');
    }
  };

  const handleClearMemoryBook = () => {
    clearClaraMemoryBook();
    setMemoryEntries([]);
    setEditingMemoryId(null);
    setEditingMemoryText('');
  };

  const showConfigForm = isConfigFormOpen;

  return (
    <section
      className={`clara-llm-pilot${savedConfig && !showConfigForm ? ' is-chat-viewport' : ''}`}
      data-testid="clara-llm-pilot-section"
      aria-label="大模型试点 (BYOK)"
    >
      <div className="clara-llm-header">
        <div className="clara-llm-header-left">
          <Bot size={13} className="text-cyan" aria-hidden="true" />
          {savedConfig ? (
            <span
              className="clara-llm-status-pill is-ready mono-value"
              data-testid="clara-llm-status-pill"
              title={savedConfig.model}
            >
              {savedConfig.model}
            </span>
          ) : (
            <span className="clara-llm-title">大模型试点 (BYOK)</span>
          )}
        </div>

        <div className="clara-llm-header-right">
          {savedConfig ? (
            <>
              <button
                type="button"
                className="clara-llm-chip-action"
                data-testid="clara-llm-new-chat-btn"
                title="开启新对话（仅清空当前会话，保留记忆本）"
                onClick={handleNewChat}
              >
                <SquarePen size={11} aria-hidden="true" />
                <span>新对话</span>
              </button>
              <button
                type="button"
                className={`clara-llm-icon-btn${showConfigForm ? ' is-active' : ''}`}
                data-testid="clara-llm-edit-config-btn"
                aria-label="模型与记忆设置"
                aria-expanded={showConfigForm}
                title="模型与记忆设置"
                onClick={() => {
                  setIsConfigFormOpen((prev) => !prev);
                  setConfigError('');
                  setConnectionTestResult(null);
                  setMemoryEntries(loadClaraMemoryBook());
                }}
              >
                <Settings2 size={13} aria-hidden="true" />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="clara-llm-configure-pill"
              data-testid="clara-llm-configure-prompt"
              onClick={handleOpenConfigurePrompt}
            >
              配置本地模型
            </button>
          )}
        </div>
      </div>

      <div className="clara-llm-body">
        {!savedConfig && !showConfigForm && (
          <div className="clara-llm-unconfigured-card">
            <p className="clara-llm-privacy-note">
              接入你自己的 OpenAI 兼容模型（本地 Ollama、DeepSeek 等）即可与 Clara 实时对话并派发任务。配置仅保存在本机浏览器。
            </p>
            <button
              type="button"
              className="clara-llm-save-btn"
              onClick={handleOpenConfigurePrompt}
            >
              <Settings2 size={12} aria-hidden="true" />
              <span>立即配置本地模型</span>
            </button>
          </div>
        )}

        {showConfigForm && (
          <div className="clara-llm-settings-scroll">
            <form
              className="clara-llm-config-form"
              data-testid="clara-llm-config-form"
              onSubmit={handleSaveConfig}
              noValidate
            >
              <p className="clara-llm-privacy-note">
                配置仅保存在当前浏览器 localStorage，请求直连你指定的 OpenAI 兼容端点。
              </p>

              <div className="clara-llm-presets" role="group" aria-label="快捷服务预设">
                <span className="clara-llm-field-label">快捷预设</span>
                <div className="clara-llm-preset-row">
                  {CLARA_PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="clara-llm-preset-btn"
                      data-testid={`clara-llm-preset-${preset.id}`}
                      onClick={() => handleApplyPreset(preset.id)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">Base URL</span>
                <input
                  type="url"
                  className="clara-llm-input mono-value"
                  data-testid="clara-llm-base-url-input"
                  value={baseUrlInput}
                  onChange={(e) => {
                    abortPendingConnectionTest();
                    setBaseUrlInput(e.target.value);
                  }}
                  placeholder="https://api.openai.com/v1 或 http://localhost:11434/v1"
                  autoComplete="off"
                  aria-invalid={configError ? 'true' : undefined}
                  aria-describedby={configError ? 'clara-llm-config-error' : undefined}
                />
              </label>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">Model</span>
                <input
                  type="text"
                  className="clara-llm-input mono-value"
                  data-testid="clara-llm-model-input"
                  value={modelInput}
                  onChange={(e) => {
                    abortPendingConnectionTest();
                    setModelInput(e.target.value);
                  }}
                  placeholder="gpt-4o-mini / deepseek-chat / qwen2.5"
                  autoComplete="off"
                  aria-invalid={configError ? 'true' : undefined}
                  aria-describedby={configError ? 'clara-llm-config-error' : undefined}
                />
              </label>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">
                  API Key <span className="clara-llm-field-hint">（本地端点可留空，默认脱敏隐藏）</span>
                </span>
                <div className="clara-llm-key-wrap">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    className="clara-llm-input mono-value"
                    data-testid="clara-llm-api-key-input"
                    value={apiKeyInput}
                    onChange={(e) => {
                      abortPendingConnectionTest();
                      setApiKeyInput(e.target.value);
                    }}
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={configError ? 'true' : undefined}
                    aria-describedby={configError ? 'clara-llm-config-error' : undefined}
                  />
                  <button
                    type="button"
                    className="clara-llm-key-toggle"
                    data-testid="clara-llm-toggle-key-btn"
                    aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                    onClick={() => setShowApiKey((prev) => !prev)}
                  >
                    {showApiKey ? (
                      <EyeOff size={12} aria-hidden="true" />
                    ) : (
                      <Eye size={12} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </label>

              {/* Lightweight Persona Tone & Custom Note */}
              <div className="clara-llm-field">
                <span id="clara-tone-group-label" className="clara-llm-field-label">
                  Clara 语气偏好
                </span>
                <div
                  className="clara-llm-preset-row"
                  role="group"
                  aria-labelledby="clara-tone-group-label"
                >
                  {CLARA_TONE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`clara-llm-preset-btn${personaPrefs.tone === preset.id ? ' is-selected' : ''}`}
                      aria-pressed={personaPrefs.tone === preset.id}
                      data-testid={`clara-tone-${preset.id}`}
                      onClick={() => {
                        const next: ClaraPersonaPrefs = {
                          ...personaPrefs,
                          tone: preset.id as ClaraPersonaTone,
                        };
                        setPersonaPrefs(saveClaraPersonaPrefs(next));
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  className="clara-llm-input"
                  data-testid="clara-persona-note-input"
                  aria-label="Clara 风格备注"
                  value={personaPrefs.customNote}
                  onChange={(e) =>
                    setPersonaPrefs((prev) => ({ ...prev, customNote: e.target.value }))
                  }
                  onBlur={() => setPersonaPrefs(saveClaraPersonaPrefs(personaPrefs))}
                  placeholder="可选风格备注（如：汇报先给结论，少用寒暄）"
                  maxLength={140}
                />
              </div>

              {connectionTestResult && (
                <p
                  className={
                    connectionTestResult.ok ? 'clara-llm-notice' : 'clara-llm-error'
                  }
                  role={connectionTestResult.ok ? 'status' : 'alert'}
                  data-testid="clara-llm-test-result"
                >
                  {connectionTestResult.message}
                </p>
              )}

              {configError && (
                <p
                  id="clara-llm-config-error"
                  className="clara-llm-error"
                  role="alert"
                  data-testid="clara-llm-config-error"
                >
                  {configError}
                </p>
              )}

              <div className="clara-llm-config-actions">
                <button
                  type="button"
                  className="clara-llm-test-btn"
                  data-testid="clara-llm-test-connection-btn"
                  disabled={isTestingConnection}
                  onClick={() => void handleTestConnection()}
                >
                  {isTestingConnection ? (
                    <Loader2 size={11} className="spin-icon" aria-hidden="true" />
                  ) : (
                    <Wifi size={11} aria-hidden="true" />
                  )}
                  <span>{isTestingConnection ? '测试中…' : '测试连接'}</span>
                </button>
                <button
                  type="submit"
                  className="clara-llm-save-btn"
                  data-testid="clara-llm-save-btn"
                >
                  <Check size={11} aria-hidden="true" />
                  <span>保存配置</span>
                </button>
                {savedConfig && (
                  <button
                    type="button"
                    className="clara-llm-clear-btn"
                    data-testid="clara-llm-clear-btn"
                    onClick={handleClearConfig}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                    <span>清除</span>
                  </button>
                )}
              </div>
            </form>

            {/* Collapsible Long-Term Memory Book (collapsed by default for screen-share privacy) */}
            <div className="clara-memory-section" data-testid="clara-memory-section">
              <button
                type="button"
                className="clara-memory-toggle"
                data-testid="clara-memory-toggle-btn"
                aria-expanded={isMemoryBookOpen}
                onClick={() => {
                  setIsMemoryBookOpen((prev) => !prev);
                  setMemoryEntries(loadClaraMemoryBook());
                }}
              >
                <span className="clara-memory-toggle-left">
                  {isMemoryBookOpen ? (
                    <ChevronDown size={12} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={12} aria-hidden="true" />
                  )}
                  <BookMarked size={12} className="text-cyan" aria-hidden="true" />
                  <span>记忆本</span>
                </span>
                <span
                  className="clara-memory-count mono-value"
                  data-testid="clara-memory-count"
                >
                  {memoryEntries.length}
                </span>
              </button>

              {isMemoryBookOpen && (
                <div className="clara-memory-body" data-testid="clara-memory-body">
                  <p className="clara-llm-privacy-note">
                    长期记忆保存在本机浏览器，新对话时自动保留并注入 Clara 上下文。默认折叠以保护演示隐私。
                  </p>
                  <div className="clara-memory-add-row">
                    <input
                      type="text"
                      className="clara-llm-input"
                      data-testid="clara-memory-add-input"
                      aria-label="添加长期记忆"
                      value={newMemoryInput}
                      onChange={(e) => setNewMemoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddMemory();
                        }
                      }}
                      placeholder="添加长期偏好或事实（如：优先汇报 P0 风险）"
                      maxLength={160}
                    />
                    <button
                      type="button"
                      className="clara-llm-save-btn is-compact"
                      data-testid="clara-memory-add-btn"
                      onClick={handleAddMemory}
                      disabled={!newMemoryInput.trim()}
                    >
                      <Plus size={11} aria-hidden="true" />
                      <span>添加</span>
                    </button>
                  </div>

                  {memoryEntries.length === 0 ? (
                    <p
                      className="clara-memory-empty"
                      data-testid="clara-memory-empty"
                    >
                      暂无长期记忆条目。对话中说「记住…」也会自动归档到这里。
                    </p>
                  ) : (
                    <ul className="clara-memory-list" data-testid="clara-memory-list">
                      {memoryEntries.map((entry) => (
                        <li
                          key={entry.id}
                          className="clara-memory-item"
                          data-testid="clara-memory-item"
                        >
                          {editingMemoryId === entry.id ? (
                            <div className="clara-memory-edit-row">
                              <input
                                type="text"
                                className="clara-llm-input"
                                data-testid="clara-memory-edit-input"
                                aria-label="编辑长期记忆"
                                value={editingMemoryText}
                                onChange={(e) => setEditingMemoryText(e.target.value)}
                                maxLength={160}
                              />
                              <button
                                type="button"
                                className="clara-llm-icon-btn"
                                data-testid="clara-memory-save-edit-btn"
                                aria-label="保存记忆修改"
                                onClick={() => handleSaveMemoryEdit(entry.id)}
                              >
                                <Check size={11} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="clara-llm-icon-btn"
                                aria-label="取消编辑"
                                onClick={() => setEditingMemoryId(null)}
                              >
                                <X size={11} aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="clara-memory-text">{entry.content}</span>
                              <div className="clara-memory-item-actions">
                                <button
                                  type="button"
                                  className="clara-llm-icon-btn"
                                  data-testid="clara-memory-edit-btn"
                                  aria-label="编辑记忆"
                                  onClick={() => {
                                    setEditingMemoryId(entry.id);
                                    setEditingMemoryText(entry.content);
                                  }}
                                >
                                  <Edit3 size={11} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="clara-llm-icon-btn"
                                  data-testid="clara-memory-delete-btn"
                                  aria-label="删除记忆"
                                  onClick={() => handleDeleteMemory(entry.id)}
                                >
                                  <Trash2 size={11} aria-hidden="true" />
                                </button>
                              </div>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {memoryEntries.length > 0 && (
                    <div className="clara-memory-footer">
                      <button
                        type="button"
                        className="clara-llm-text-btn is-danger"
                        data-testid="clara-memory-clear-btn"
                        onClick={handleClearMemoryBook}
                      >
                        清空记忆本
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {savedConfig && !showConfigForm && (
          <div className="clara-llm-chat" data-testid="clara-llm-chat">
            {configNotice && (
              <div className="clara-llm-notice" role="status">
                {configNotice}
              </div>
            )}

            {memoryNotice && (
              <div
                className="clara-llm-memory-toast"
                role="status"
                data-testid="clara-memory-toast"
              >
                <BookMarked size={11} aria-hidden="true" />
                <span>{memoryNotice}</span>
                <button
                  type="button"
                  className="clara-llm-toast-dismiss"
                  aria-label="关闭记忆提示"
                  onClick={clearClaraMemoryNotice}
                >
                  <X size={10} aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="clara-llm-messages-wrap">
              <div
                ref={messagesContainerRef}
                {...getScrollRegionProps({
                  className: 'clara-llm-messages',
                  role: 'log',
                  ariaLabel: 'Clara 对话记录',
                })}
                data-testid="clara-llm-messages"
                aria-live="polite"
                aria-relevant="additions text"
                aria-busy={isStreaming}
                onScroll={handleMessagesScroll}
              >
                {messages.length === 0 ? (
                  <div className="clara-llm-empty-state">
                    <div
                      className="clara-llm-msg is-assistant"
                      data-testid="clara-llm-local-greeting"
                    >
                      <div className="clara-llm-msg-bubble">
                        {renderClaraMarkdown(localGreeting)}
                      </div>
                    </div>
                    <div
                      className="clara-llm-quick-prompts"
                      data-testid="clara-llm-quick-prompts"
                      aria-label="快捷提问"
                    >
                      {CLARA_QUICK_PROMPTS.map((prompt, idx) => (
                        <button
                          key={prompt}
                          type="button"
                          className="clara-llm-quick-chip"
                          data-testid={`clara-llm-quick-prompt-${idx}`}
                          onClick={() => void handleSendText(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isEditingDispatch = editingDispatchId === msg.id;
                    return (
                      <div
                        key={msg.id}
                        className={`clara-llm-msg is-${msg.role}`}
                        data-testid={`clara-llm-msg-${msg.role}`}
                      >
                        <div className="clara-llm-msg-bubble">
                          {msg.role === 'assistant' ? (
                            msg.content ? (
                              <div className="clara-md-content">
                                {renderClaraMarkdown(msg.content)}
                              </div>
                            ) : msg.isStreaming ? (
                              <span>正在思考…</span>
                            ) : null
                          ) : (
                            msg.content
                          )}
                          {msg.isStreaming && (
                            <span
                              className="clara-llm-stream-cursor"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        {msg.role === 'assistant' && !msg.isStreaming && msg.content && (
                          <div className="clara-llm-msg-actions">
                            <button
                              type="button"
                              className="clara-llm-msg-action-btn"
                              data-testid="clara-llm-copy-btn"
                              onClick={() => void handleCopyReply(msg.id, msg.content)}
                            >
                              {copiedMessageId === msg.id ? (
                                <>
                                  <Check size={10} aria-hidden="true" />
                                  <span>已复制</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={10} aria-hidden="true" />
                                  <span>一键复制</span>
                                </>
                              )}
                            </button>
                            {msg.id === lastAssistantId && !isStreaming && (
                              <button
                                type="button"
                                className="clara-llm-msg-action-btn"
                                data-testid="clara-llm-regenerate-btn"
                                onClick={handleRegenerate}
                              >
                                <RefreshCw size={10} aria-hidden="true" />
                                <span>重新生成</span>
                              </button>
                            )}
                          </div>
                        )}

                        {msg.dispatchIntent && (
                          <div
                            className={`clara-llm-dispatch-card is-${msg.dispatchStatus ?? 'pending'}`}
                            data-testid="clara-llm-dispatch-card"
                          >
                            <div className="clara-llm-dispatch-head">
                              <span className="clara-llm-dispatch-title">
                                确认派发给 {msg.dispatchIntent.targetRoleName}:{' '}
                                {msg.dispatchIntent.title}
                              </span>
                              <span className="clara-llm-dispatch-priority mono-value">
                                {msg.dispatchIntent.priority}
                              </span>
                            </div>
                            <p className="clara-llm-dispatch-summary">
                              {msg.dispatchIntent.summary}
                            </p>

                            {msg.dispatchStatus === 'pending' && isEditingDispatch && (
                              <div
                                id={`clara-dispatch-editor-${msg.id}`}
                                className="clara-llm-dispatch-editor"
                                data-testid="clara-llm-dispatch-editor"
                              >
                                <div className="clara-llm-dispatch-editor-row">
                                  <label className="clara-llm-dispatch-editor-field">
                                    <span>目标角色</span>
                                    <select
                                      className="clara-llm-input"
                                      data-testid="clara-llm-dispatch-role-select"
                                      value={msg.dispatchIntent.targetRoleId}
                                      onChange={(e) =>
                                        updatePendingClaraDispatchIntent(msg.id, {
                                          targetRoleId: e.target.value as CanonicalRoleId,
                                        })
                                      }
                                    >
                                      {ALL_DISPATCHABLE_ROLES.map((role) => (
                                        <option key={role.roleId} value={role.roleId}>
                                          {role.name}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <label className="clara-llm-dispatch-editor-field is-priority">
                                    <span>优先级</span>
                                    <select
                                      className="clara-llm-input mono-value"
                                      data-testid="clara-llm-dispatch-priority-select"
                                      value={msg.dispatchIntent.priority}
                                      onChange={(e) =>
                                        updatePendingClaraDispatchIntent(msg.id, {
                                          priority: e.target.value as Priority,
                                        })
                                      }
                                    >
                                      <option value="P0">P0</option>
                                      <option value="P1">P1</option>
                                      <option value="P2">P2</option>
                                    </select>
                                  </label>
                                </div>
                                <label className="clara-llm-dispatch-editor-field">
                                  <span>任务标题</span>
                                  <input
                                    type="text"
                                    className="clara-llm-input"
                                    data-testid="clara-llm-dispatch-title-input"
                                    value={msg.dispatchIntent.title}
                                    onChange={(e) =>
                                      updatePendingClaraDispatchIntent(msg.id, {
                                        title: e.target.value,
                                      })
                                    }
                                    maxLength={80}
                                  />
                                </label>
                              </div>
                            )}

                            {msg.dispatchStatus === 'pending' && (
                              <div className="clara-llm-dispatch-actions">
                                <button
                                  type="button"
                                  className="clara-llm-dispatch-confirm"
                                  data-testid="clara-llm-dispatch-confirm-btn"
                                  onClick={() => {
                                    setEditingDispatchId(null);
                                    void confirmClaraDispatchCard(
                                      msg.id,
                                      onConfirmDispatch,
                                    );
                                  }}
                                >
                                  <Check size={11} aria-hidden="true" />
                                  <span>确认派发</span>
                                </button>
                                <button
                                  type="button"
                                  className="clara-llm-dispatch-cancel"
                                  data-testid="clara-llm-dispatch-edit-btn"
                                  aria-expanded={isEditingDispatch}
                                  aria-controls={`clara-dispatch-editor-${msg.id}`}
                                  onClick={() =>
                                    setEditingDispatchId((prev) =>
                                      prev === msg.id ? null : msg.id,
                                    )
                                  }
                                >
                                  <Edit3 size={11} aria-hidden="true" />
                                  <span>{isEditingDispatch ? '收起' : '调整'}</span>
                                </button>
                                <button
                                  type="button"
                                  className="clara-llm-dispatch-cancel"
                                  data-testid="clara-llm-dispatch-cancel-btn"
                                  onClick={() => {
                                    setEditingDispatchId(null);
                                    cancelClaraDispatchCard(msg.id);
                                  }}
                                >
                                  <X size={11} aria-hidden="true" />
                                  <span>取消</span>
                                </button>
                              </div>
                            )}
                            {msg.dispatchStatus === 'dispatching' && (
                              <div className="clara-llm-dispatch-status">
                                <Loader2
                                  size={11}
                                  className="spin-icon"
                                  aria-hidden="true"
                                />
                                <span>正在派发…</span>
                              </div>
                            )}
                            {msg.dispatchStatus === 'confirmed' && (
                              <div
                                className="clara-llm-dispatch-status is-confirmed"
                                data-testid="clara-llm-dispatch-confirmed"
                              >
                                <Check size={11} aria-hidden="true" />
                                <span>{msg.dispatchNote ?? '已派发'}</span>
                              </div>
                            )}
                            {msg.dispatchStatus === 'cancelled' && (
                              <div
                                className="clara-llm-dispatch-status is-cancelled"
                                data-testid="clara-llm-dispatch-cancelled"
                              >
                                已取消派发
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {isUserScrolledUp && (
                <button
                  type="button"
                  className="clara-llm-scroll-latest-pill"
                  data-testid="clara-llm-scroll-latest-btn"
                  onClick={scrollToLatest}
                >
                  <ArrowDown size={11} aria-hidden="true" />
                  <span>回到最新</span>
                </button>
              )}
            </div>

            {chatError && (
              <div
                className="clara-llm-error-bar"
                role="alert"
                data-testid="clara-llm-chat-error"
              >
                <span>{chatError}</span>
                {lastFailedPrompt && !isStreaming && (
                  <button
                    type="button"
                    className="clara-llm-retry-btn"
                    data-testid="clara-llm-retry-btn"
                    onClick={handleRegenerate}
                  >
                    <RefreshCw size={10} aria-hidden="true" />
                    <span>重试</span>
                  </button>
                )}
              </div>
            )}

            <form className="clara-llm-input-row" onSubmit={handleChatSubmit}>
              <textarea
                ref={textareaRef}
                className="clara-llm-textarea"
                data-testid="clara-llm-chat-input"
                aria-label="给 Clara 发消息"
                rows={1}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={handleChatKeyDown}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                }}
                placeholder="给 Clara 发消息（Enter 发送，Shift+Enter 换行）"
                disabled={isStreaming}
              />
              {isStreaming ? (
                <button
                  type="button"
                  className="clara-llm-stop-btn"
                  data-testid="clara-llm-stop-btn"
                  aria-label="停止生成"
                  title="停止生成"
                  onClick={stopClaraChatStream}
                >
                  <Square size={11} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="clara-llm-send-btn"
                  data-testid="clara-llm-send-btn"
                  aria-label="发送消息给 Clara"
                  disabled={!chatInput.trim()}
                >
                  <Send size={12} aria-hidden="true" />
                </button>
              )}
            </form>

            <div className="clara-llm-chat-footer">
              <span className="clara-llm-footer-hint">
                本地会话记忆 · 记忆本 {memoryEntries.length} 条
              </span>
              <button
                type="button"
                className="clara-llm-text-btn is-danger"
                data-testid="clara-llm-clear-config-inline-btn"
                onClick={handleClearConfig}
              >
                清除配置
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
