import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Send,
  Settings2,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildClaraSystemPrompt,
  clearClaraLlmConfig,
  formatClaraLlmBubble,
  loadClaraLlmConfig,
  saveClaraLlmConfig,
  streamClaraChatCompletion,
  type ClaraChatMessageInput,
  type ClaraDispatchIntent,
  type ClaraLlmActivityState,
  type ClaraLlmConfig,
} from '../services/claraLlm';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';

export interface ClaraDispatchResult {
  localDraftId: string;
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
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isStreaming?: boolean;
  dispatchIntent?: ClaraDispatchIntent | null;
  dispatchStatus?: 'pending' | 'dispatching' | 'confirmed' | 'cancelled';
  dispatchNote?: string;
}

let chatMessageSeq = 0;
function nextMessageId(): string {
  chatMessageSeq += 1;
  return `clara-msg-${Date.now().toString(36)}-${chatMessageSeq}`;
}

export function ClaraLlmPilotPanel({
  workflow,
  tasks,
  onLlmActivityChange,
  onConfirmDispatch,
}: ClaraLlmPilotPanelProps) {
  const [savedConfig, setSavedConfig] = useState<ClaraLlmConfig | null>(() =>
    loadClaraLlmConfig(),
  );
  const [isExpanded, setIsExpanded] = useState<boolean>(() =>
    Boolean(loadClaraLlmConfig()),
  );
  const [isConfigFormOpen, setIsConfigFormOpen] = useState<boolean>(false);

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

  // Chat state
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string>('');

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const stopActiveStream = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopActiveStream();
      onLlmActivityChange?.({ status: 'idle' });
    };
  }, [onLlmActivityChange, stopActiveStream]);

  useEffect(() => {
    if (messagesEndRef.current && typeof messagesEndRef.current.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [messages]);

  const handleOpenConfigurePrompt = () => {
    setIsExpanded(true);
    setIsConfigFormOpen(true);
    setConfigError('');
    setConfigNotice('');
  };

  const handleToggleSection = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      if (next && !savedConfig) {
        setIsConfigFormOpen(true);
      }
      return next;
    });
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

    setSavedConfig(result.normalized);
    setBaseUrlInput(result.normalized.baseUrl);
    setModelInput(result.normalized.model);
    setApiKeyInput(result.normalized.apiKey);
    setShowApiKey(false);
    setIsConfigFormOpen(false);
    setConfigNotice('已保存到本机浏览器');
    setChatError('');
  };

  const handleClearConfig = () => {
    stopActiveStream();
    clearClaraLlmConfig();
    setSavedConfig(null);
    setBaseUrlInput('');
    setModelInput('');
    setApiKeyInput('');
    setShowApiKey(false);
    setConfigError('');
    setConfigNotice('');
    setChatError('');
    setMessages([]);
    setIsStreaming(false);
    setIsConfigFormOpen(false);
    setIsExpanded(false);
    onLlmActivityChange?.({ status: 'idle' });
  };

  const sendMessage = async () => {
    if (!savedConfig || isStreaming) return;
    const trimmed = chatInput.trim();
    if (!trimmed) return;

    setChatError('');
    setConfigNotice('');

    const userMsg: ChatMessageItem = {
      id: nextMessageId(),
      role: 'user',
      content: trimmed,
    };
    const assistantMsgId = nextMessageId();
    const assistantPlaceholder: ChatMessageItem = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      isStreaming: true,
    };

    const historyForPrompt: ClaraChatMessageInput[] = [
      {
        role: 'system',
        content: buildClaraSystemPrompt({ workflow, tasks }),
      },
      ...messages
        .slice(-8)
        .filter((m) => m.content.trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.content,
        })),
      { role: 'user', content: trimmed },
    ];

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setChatInput('');
    setIsStreaming(true);
    onLlmActivityChange?.({
      status: 'thinking',
      bubbleText: formatClaraLlmBubble('thinking'),
    });

    stopActiveStream();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await streamClaraChatCompletion({
        config: savedConfig,
        messages: historyForPrompt,
        signal: controller.signal,
        onToken: (_delta, accumulated) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: accumulated } : m,
            ),
          );
          onLlmActivityChange?.({
            status: 'streaming',
            bubbleText: formatClaraLlmBubble('streaming', accumulated),
          });
        },
      });

      const finalContent =
        result.displayText ||
        (result.dispatchIntent
          ? `已为你整理任务派发建议，请确认是否派发给${result.dispatchIntent.targetRoleName}。`
          : '已收到你的消息。');

      setMessages((prev) =>
        prev.map((m) =>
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
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: m.content || '（已停止生成）',
                  isStreaming: false,
                }
              : m,
          ),
        );
      } else {
        const message =
          err instanceof Error && err.message
            ? err.message
            : '模型请求失败，请检查网络或端点配置。';
        setChatError(message);
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMsgId && !m.content)),
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
      onLlmActivityChange?.({ status: 'idle' });
    }
  };

  const handleChatSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleChatKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const handleConfirmDispatchCard = async (
    messageId: string,
    intent: ClaraDispatchIntent,
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, dispatchStatus: 'dispatching' } : m,
      ),
    );
    try {
      const outcome = await onConfirmDispatch?.(intent);
      const note =
        outcome?.note ??
        (outcome?.localDraftId
          ? `已触发 3D 交接并记录本地草稿 ${outcome.localDraftId}`
          : `已派发给 ${intent.targetRoleName}`);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, dispatchStatus: 'confirmed', dispatchNote: note }
            : m,
        ),
      );
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                dispatchStatus: 'pending',
                dispatchNote: '派发时出现异常，请重试。',
              }
            : m,
        ),
      );
    }
  };

  const handleCancelDispatchCard = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, dispatchStatus: 'cancelled' } : m,
      ),
    );
  };

  return (
    <section
      className="clara-llm-pilot"
      data-testid="clara-llm-pilot-section"
      aria-label="大模型试点 (BYOK)"
    >
      <div className="clara-llm-header">
        <button
          type="button"
          className="clara-llm-toggle-btn"
          data-testid="clara-llm-section-toggle"
          aria-expanded={isExpanded}
          onClick={handleToggleSection}
        >
          {isExpanded ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <Bot size={12} className="text-cyan" aria-hidden="true" />
          <span className="clara-llm-title">大模型试点 (BYOK)</span>
        </button>

        <div className="clara-llm-header-right">
          {savedConfig ? (
            <>
              <span
                className="clara-llm-status-pill is-ready mono-value"
                data-testid="clara-llm-status-pill"
              >
                {savedConfig.model}
              </span>
              <button
                type="button"
                className="clara-llm-icon-btn"
                data-testid="clara-llm-edit-config-btn"
                aria-label="编辑模型配置"
                title="编辑模型配置"
                onClick={() => {
                  setIsExpanded(true);
                  setIsConfigFormOpen((prev) => !prev);
                  setConfigError('');
                }}
              >
                <Settings2 size={12} aria-hidden="true" />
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

      {isExpanded && (
        <div className="clara-llm-body">
          {(isConfigFormOpen || !savedConfig) && (
            <form
              className="clara-llm-config-form"
              data-testid="clara-llm-config-form"
              onSubmit={handleSaveConfig}
              noValidate
            >
              <p className="clara-llm-privacy-note">
                配置仅保存在当前浏览器 localStorage，请求直连你指定的 OpenAI 兼容端点。
              </p>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">Base URL</span>
                <input
                  type="url"
                  className="clara-llm-input mono-value"
                  data-testid="clara-llm-base-url-input"
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                  placeholder="https://api.openai.com/v1 或 http://localhost:11434/v1"
                  autoComplete="off"
                />
              </label>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">Model</span>
                <input
                  type="text"
                  className="clara-llm-input mono-value"
                  data-testid="clara-llm-model-input"
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder="gpt-4o-mini / deepseek-chat / qwen2.5"
                  autoComplete="off"
                />
              </label>

              <label className="clara-llm-field">
                <span className="clara-llm-field-label">
                  API Key <span className="clara-llm-field-hint">（本地端点可留空）</span>
                </span>
                <div className="clara-llm-key-wrap">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    className="clara-llm-input mono-value"
                    data-testid="clara-llm-api-key-input"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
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

              {configError && (
                <p
                  className="clara-llm-error"
                  role="alert"
                  data-testid="clara-llm-config-error"
                >
                  {configError}
                </p>
              )}

              <div className="clara-llm-config-actions">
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
                    <span>清除配置</span>
                  </button>
                )}
              </div>
            </form>
          )}

          {savedConfig && !isConfigFormOpen && (
            <div className="clara-llm-chat" data-testid="clara-llm-chat">
              {configNotice && (
                <div className="clara-llm-notice" role="status">
                  {configNotice}
                </div>
              )}

              <div
                className="clara-llm-messages"
                data-testid="clara-llm-messages"
                aria-live="polite"
              >
                {messages.length === 0 ? (
                  <p className="clara-llm-empty-hint">
                    向 Clara 询问当前办公室进度，或直接说明需要派发给哪位成员的任务。
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`clara-llm-msg is-${msg.role}`}
                      data-testid={`clara-llm-msg-${msg.role}`}
                    >
                      <div className="clara-llm-msg-bubble">
                        {msg.content || (msg.isStreaming ? '正在思考…' : '')}
                        {msg.isStreaming && (
                          <span className="clara-llm-stream-cursor" aria-hidden="true" />
                        )}
                      </div>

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
                          {msg.dispatchStatus === 'pending' && (
                            <div className="clara-llm-dispatch-actions">
                              <button
                                type="button"
                                className="clara-llm-dispatch-confirm"
                                data-testid="clara-llm-dispatch-confirm-btn"
                                onClick={() =>
                                  void handleConfirmDispatchCard(
                                    msg.id,
                                    msg.dispatchIntent!,
                                  )
                                }
                              >
                                <Check size={11} aria-hidden="true" />
                                <span>确认派发</span>
                              </button>
                              <button
                                type="button"
                                className="clara-llm-dispatch-cancel"
                                data-testid="clara-llm-dispatch-cancel-btn"
                                onClick={() => handleCancelDispatchCard(msg.id)}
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
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {chatError && (
                <p
                  className="clara-llm-error"
                  role="alert"
                  data-testid="clara-llm-chat-error"
                >
                  {chatError}
                </p>
              )}

              <form
                className="clara-llm-input-row"
                onSubmit={handleChatSubmit}
              >
                <textarea
                  className="clara-llm-textarea"
                  data-testid="clara-llm-chat-input"
                  rows={2}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={handleChatKeyDown}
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
                    onClick={stopActiveStream}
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
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="clara-llm-text-btn"
                    data-testid="clara-llm-clear-chat-btn"
                    onClick={() => {
                      setMessages([]);
                      setChatError('');
                    }}
                  >
                    清空对话
                  </button>
                )}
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
      )}
    </section>
  );
}
