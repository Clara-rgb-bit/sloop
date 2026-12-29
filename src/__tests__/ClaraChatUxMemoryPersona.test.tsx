import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaraLlmPilotPanel } from '../components/ClaraLlmPilotPanel';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import * as claraMarkdown from '../components/claraMarkdown';
import { renderClaraMarkdown } from '../components/claraMarkdown';
import { layoutProjectedOverlays } from '../components/office3d/overlayLayout';
import { CLARA_LOOP_ID } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  emitClaraLlmActivity,
  getClaraLlmActivity,
  subscribeClaraLlmActivity,
} from '../services/claraActivityBus';
import {
  confirmClaraDispatchCard,
  getClaraChatStoreSnapshot,
  resetClaraChatOnConfigClear,
  sendClaraChatMessage,
  startNewClaraChat,
  stopClaraChatStream,
  subscribeClaraChatStore,
  syncClaraChatStoreFromStorage,
} from '../services/claraChatStore';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  CLARA_MEMORY_STORAGE_KEY,
  CLARA_SHORT_TERM_WINDOW,
  buildClaraLocalGreeting,
  buildClaraRequestMessages,
  buildClaraSystemPrompt,
  classifyClaraLlmError,
  clearClaraMemoryBook,
  distillConversationMemories,
  extractExplicitMemoryCandidates,
  formatClaraLlmBubble,
  formatLocalTimeContext,
  getLocalTimePeriodZh,
  loadClaraMemoryBook,
  loadClaraPersonaPrefs,
  removeClaraMemoryEntry,
  saveClaraLlmConfig,
  saveClaraPersonaPrefs,
  streamClaraChatCompletion,
  testClaraLlmConnection,
  updateClaraMemoryEntry,
  upsertClaraMemoryEntries,
} from '../services/claraLlm';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import { computeCharacterFocusCamera } from '../three/officeLayout';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { computeOverviewMetrics } from '../utils/metrics';
import { saveUserTasksToStorage } from '../utils/storage';

function makeWorkflowFixture(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    ...DEFAULT_WORKFLOW_STATE,
    mode: 'workflow_state',
    stage: 'dev_dispatch',
    stageIndex: 2,
    lifecyclePhase: 'dispatch',
    stageLabel: '派发与协同开发',
    activeDepartment: '研发工程部',
    activeOwners: [],
    activeTaskSummary: '优化 AI Office 3D 渲染',
    lastSyncedAt: '2026-12-27T10:00:00.000Z',
    ciStatus: 'passing',
    requirementTitle: '优化 AI Office 3D 渲染',
    activeRoles: [CLARA_LOOP_ID, 'bJ12_be9kYk', 'Z5RnqIOqgY4'],
    queuedTasks: [
      {
        id: 'q-1',
        title: '核查入口安全门禁',
        role: 'security',
        priority: 'P0',
        status: 'next',
      },
    ],
    ...overrides,
  };
}

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]));
        index += 1;
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('Clara Safe Markdown Renderer', () => {
  it('renders bold, italic, inline code, lists, headings, code blocks, and escapes raw HTML safely', () => {
    const md = [
      '### 办公室简报',
      '',
      '当前 **研发主管** 进度 `65%`，*无阻塞*。',
      '第二行内容',
      '',
      '- **前台**：门禁正常',
      '- 美工：场景待命',
      '',
      '1. 先确认排期',
      '2. 再触发交接',
      '',
      '```txt',
      'status=ok',
      '```',
      '',
      '<script>window.__xss=1</script><img src=x onerror=alert(1)>',
    ].join('\n');

    const { container } = render(<div>{renderClaraMarkdown(md)}</div>);

    expect(container.querySelector('strong')?.textContent).toBe('研发主管');
    expect(container.querySelector('code.clara-md-inline-code')?.textContent).toBe('65%');
    expect(container.querySelector('em')?.textContent).toBe('无阻塞');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(container.querySelector('pre code')?.textContent).toBe('status=ok');
    expect(container.querySelector('br')).toBeInTheDocument();

    // Strict XSS protection: zero injected script/img elements
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<script>window.__xss=1</script>');
  });
});

describe('Clara Two-Tier Memory Book, Persona Anchoring & Context Awareness', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetClaraChatOnConfigClear();
  });

  afterEach(() => {
    window.localStorage.clear();
    resetClaraChatOnConfigClear();
    vi.restoreAllMocks();
  });

  it('persists, deduplicates/merges, edits, deletes, and auto-distills Memory Book entries', () => {
    expect(loadClaraMemoryBook()).toEqual([]);

    const r1 = upsertClaraMemoryEntries(['优先汇报 P0 风险', '优先汇报 P0 风险！'], 'auto');
    expect(r1.addedCount).toBe(1);
    expect(r1.entries).toHaveLength(1);

    // Substring/longer phrasing merges rather than duplicating
    const r2 = upsertClaraMemoryEntries(['优先汇报 P0 风险与阻塞项'], 'auto');
    expect(r2.addedCount).toBe(0);
    expect(r2.updatedCount).toBe(1);
    expect(r2.entries).toHaveLength(1);
    expect(r2.entries[0].content).toBe('优先汇报 P0 风险与阻塞项');

    const id = r2.entries[0].id;
    const edited = updateClaraMemoryEntry(id, '每日先汇报 P0 阻塞');
    expect(edited[0].content).toBe('每日先汇报 P0 阻塞');
    expect(edited[0].source).toBe('manual');

    // Explicit remember distillation
    const candidates = extractExplicitMemoryCandidates(
      '请记住：每周五下午做发布复盘。\n叫我阿明。\n以后都用要点列表回复。',
    );
    expect(candidates).toContain('每周五下午做发布复盘');
    expect(candidates).toContain('用户称呼：阿明');
    expect(candidates.some((c) => c.includes('以后都用要点列表回复'))).toBe(true);

    const distilled = distillConversationMemories([
      { role: 'user', content: '记住：派发前先核对前台门禁' },
      { role: 'assistant', content: '好的，我记下了。' },
    ]);
    expect(distilled.addedCount).toBe(1);
    expect(window.localStorage.getItem(CLARA_MEMORY_STORAGE_KEY)).toContain(
      '派发前先核对前台门禁',
    );

    const afterRemove = removeClaraMemoryEntry(id);
    expect(afterRemove.find((e) => e.id === id)).toBeUndefined();

    clearClaraMemoryBook();
    expect(loadClaraMemoryBook()).toEqual([]);
  });

  it('pins 个人秘书 persona, few-shot examples, Memory Book, local time, recent local drafts, and history-growth reminder anchor', () => {
    upsertClaraMemoryEntries(['用户偏好简短结论先行'], 'manual');
    const savedPrefs = saveClaraPersonaPrefs({
      tone: 'bullet',
      customNote: '每条不超过 20 字',
    });
    expect(loadClaraPersonaPrefs()).toEqual(savedPrefs);

    const localDraft: KanbanTask = {
      id: 'DRAFT-LLM-A1B2',
      title: '核查入口安全策略',
      description: '由 Clara 派发',
      stage: 'discovery',
      priority: 'P0',
      altitude: 'MEDIUM',
      loopId: 'Z5RnqIOqgY4',
      insightSummary: '本地草稿',
      progress: 15,
      updatedAt: '刚刚',
      isLocalDraft: true,
    };
    saveUserTasksToStorage([localDraft]);

    const morningDate = new Date(2026, 11, 27, 9, 15);
    const prompt = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture(),
        tasks: SEED_TASKS,
      },
      { showGithubUi: false, now: morningDate },
    );

    // Core persona, few-shot, tone prefs, no AI disclaimers, proper terminology
    expect(prompt).toContain('Clara（工号 001）');
    expect(prompt).toContain('个人秘书');
    expect(prompt).not.toContain('贴身秘书');
    expect(prompt).toContain('前台');
    expect(prompt).not.toContain('保安');
    expect(prompt).toContain('绝不跳出角色');
    expect(prompt).toContain('Few-Shot');
    expect(prompt).toContain('结构化要点');
    expect(prompt).toContain('每条不超过 20 字');

    // Separate Memory Book section
    expect(prompt).toContain('【长期记忆本');
    expect(prompt).toContain('用户偏好简短结论先行');

    // Local time & recent local drafts from sloop_user_tasks_v1
    expect(prompt).toContain(formatLocalTimeContext(morningDate));
    expect(prompt).toContain('2026-12-27（星期日）上午 09:15');
    expect(prompt).toContain('近期本地派发草稿');
    expect(prompt).toContain('核查入口安全策略');
    expect(prompt).toContain('DRAFT-LLM-A1B2');

    // Bounded window & persona reminder anchor when history grows
    const longHistory = Array.from({ length: 16 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `历史消息 ${idx + 1}`,
    }));
    const reqMessages = buildClaraRequestMessages({
      snapshot: { workflow: makeWorkflowFixture(), tasks: SEED_TASKS },
      history: longHistory,
      userMessage: '最新问题',
      now: morningDate,
    });
    // 1 system + 12 bounded history + 1 persona reminder + 1 user = 15
    expect(reqMessages).toHaveLength(CLARA_SHORT_TERM_WINDOW + 3);
    expect(reqMessages[reqMessages.length - 2].role).toBe('system');
    expect(reqMessages[reqMessages.length - 2].content).toContain('人设锚点提醒');
    expect(reqMessages[reqMessages.length - 1].content).toBe('最新问题');

    // Dynamic local greeting across time periods
    expect(getLocalTimePeriodZh(8).greeting).toBe('早上好');
    expect(getLocalTimePeriodZh(12).greeting).toBe('中午好');
    expect(getLocalTimePeriodZh(15).greeting).toBe('下午好');
    expect(getLocalTimePeriodZh(20).greeting).toBe('晚上好');
    expect(getLocalTimePeriodZh(2).greeting).toBe('夜深了，辛苦了');

    const greeting = buildClaraLocalGreeting(
      { workflow: makeWorkflowFixture(), tasks: SEED_TASKS },
      morningDate,
    );
    expect(greeting).toContain('早上好');
    expect(greeting).toContain('Clara（001 · 个人秘书）');
    expect(greeting).toContain('排期队列里有 1 项待办');
  });

  it('classifies auth, model-not-found, rate-limit, server, and CORS/network errors and runs connection test', async () => {
    expect(classifyClaraLlmError(401).category).toBe('auth');
    expect(classifyClaraLlmError(404).category).toBe('model_not_found');
    expect(
      classifyClaraLlmError(400, undefined, '{"error":{"code":"model_not_found"}}').category,
    ).toBe('model_not_found');
    expect(classifyClaraLlmError(429).category).toBe('rate_limit');
    expect(classifyClaraLlmError(503).category).toBe('server');
    expect(classifyClaraLlmError(null, new TypeError('Failed to fetch')).category).toBe(
      'cors_network',
    );
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    expect(classifyClaraLlmError(null, abortErr).category).toBe('aborted');

    // Validation failure
    const invalidRes = await testClaraLlmConnection({
      baseUrl: '',
      model: '',
      apiKey: '',
    });
    expect(invalidRes.ok).toBe(false);

    // Success
    const okRes = await testClaraLlmConnection(
      { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5', apiKey: '' },
      vi.fn().mockResolvedValue(new Response('{}', { status: 200 })),
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.message).toContain('连接成功');

    // 401 failure
    const authRes = await testClaraLlmConnection(
      { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-bad' },
      vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 })),
    );
    expect(authRes.ok).toBe(false);
    expect(authRes.category).toBe('auth');
    expect(authRes.message).toContain('401');

    // Network/CORS failure
    const corsRes = await testClaraLlmConnection(
      { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5', apiKey: '' },
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    expect(corsRes.ok).toBe(false);
    expect(corsRes.category).toBe('cors_network');
    expect(corsRes.message).toContain('CORS');
  });
});

describe('Clara Two-Tab Drawer, Ergonomics, Editable Dispatch & Background Stream', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetClaraChatOnConfigClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    resetClaraChatOnConfigClear();
  });

  it('defaults to 详情 tab when unconfigured, defaults to 对话 tab when configured, and keeps other characters unchanged', async () => {
    const user = userEvent.setup();
    const baseStageProps = {
      loops: SEED_LOOPS,
      tasks: SEED_TASKS,
      workflow: makeWorkflowFixture(),
      selectedCollaboratorId: null,
      metrics: computeOverviewMetrics(SEED_LOOPS, SEED_TASKS),
      isReplaying: false,
      hasManualOverride: false,
      taskCountByLoop: new Map<string, number>(),
      activePrNumber: null,
      activePrCiLabel: 'CI 通过',
      activePrCiTone: 'emerald' as const,
      githubActionsSummary: '自动流水线正常',
      onSelectLoop: vi.fn(),
      onSelectCollaborator: vi.fn(),
      onClearSelection: vi.fn(),
      onToggleReplay: vi.fn(),
      onSelectStage: vi.fn(),
      onClearStageOverride: vi.fn(),
    };

    // 1) Unconfigured Clara -> defaults to 详情 tab with queuedTasks + lightweight configure entry
    const { rerender, unmount } = render(
      <VirtualOfficeStage {...baseStageProps} selectedLoopId={CLARA_LOOP_ID} />,
    );
    const drawer = screen.getByTestId('office-character-drawer');
    expect(within(drawer).getByTestId('clara-drawer-tab-details')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(drawer).getByTestId('clara-queued-tasks-section')).toBeInTheDocument();
    expect(within(drawer).getByTestId('clara-details-configure-btn')).toHaveTextContent(
      '配置本地模型',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Clicking 配置本地模型 switches to 对话 tab and opens config form
    await user.click(within(drawer).getByTestId('clara-details-configure-btn'));
    expect(within(drawer).getByTestId('clara-drawer-tab-chat')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await within(drawer).findByTestId('clara-llm-config-form')).toBeInTheDocument();

    // Non-Clara character (PM) has NO tab switcher
    rerender(<VirtualOfficeStage {...baseStageProps} selectedLoopId="yEfP99g5IZw" />);
    expect(screen.queryByTestId('clara-drawer-tablist')).not.toBeInTheDocument();
    unmount();

    // 2) Configured Clara -> defaults directly to 对话 tab with widened class
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });
    render(<VirtualOfficeStage {...baseStageProps} selectedLoopId={CLARA_LOOP_ID} />);
    const configuredDrawer = screen.getByTestId('office-character-drawer');
    expect(configuredDrawer).toHaveClass('is-clara-chat');
    expect(within(configuredDrawer).getByTestId('clara-drawer-tab-chat')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      await within(configuredDrawer).findByTestId('clara-llm-local-greeting'),
    ).toBeInTheDocument();

    // Seamless switch to 详情 tab shows queuedTasks
    await user.click(within(configuredDrawer).getByTestId('clara-drawer-tab-details'));
    expect(
      within(configuredDrawer).getByTestId('clara-queued-tasks-section'),
    ).toBeInTheDocument();
  });

  it('supports provider presets, connection test, collapsed-by-default 记忆本 CRUD, and 新对话 preserving 记忆本', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 200 })),
    );

    render(<ClaraLlmPilotPanel workflow={makeWorkflowFixture()} tasks={SEED_TASKS} />);

    // Open settings gear
    await user.click(screen.getByTestId('clara-llm-edit-config-btn'));

    // Provider preset prefills Base URL & Model
    await user.click(screen.getByTestId('clara-llm-preset-deepseek'));
    expect(screen.getByTestId('clara-llm-base-url-input')).toHaveValue(
      'https://api.deepseek.com/v1',
    );
    expect(screen.getByTestId('clara-llm-model-input')).toHaveValue('deepseek-chat');

    // Switch back to Ollama local preset and test connection
    await user.click(screen.getByTestId('clara-llm-preset-ollama'));
    await user.click(screen.getByTestId('clara-llm-test-connection-btn'));
    expect(await screen.findByTestId('clara-llm-test-result')).toHaveTextContent('连接成功');

    // 记忆本 is collapsed by default for screen-share privacy
    const memToggle = screen.getByTestId('clara-memory-toggle-btn');
    expect(memToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('clara-memory-body')).not.toBeInTheDocument();

    // Expand 记忆本 and add/edit entry
    await user.click(memToggle);
    expect(memToggle).toHaveAttribute('aria-expanded', 'true');
    await user.type(screen.getByTestId('clara-memory-add-input'), '汇报先说阻塞项');
    await user.click(screen.getByTestId('clara-memory-add-btn'));
    expect(screen.getByTestId('clara-memory-list')).toHaveTextContent('汇报先说阻塞项');

    await user.click(screen.getByTestId('clara-memory-edit-btn'));
    const editInput = screen.getByTestId('clara-memory-edit-input');
    await user.clear(editInput);
    await user.type(editInput, '汇报先说 P0 阻塞项');
    await user.click(screen.getByTestId('clara-memory-save-edit-btn'));
    expect(screen.getByTestId('clara-memory-list')).toHaveTextContent('汇报先说 P0 阻塞项');

    // Close settings, send a quick prompt, then click 新对话 -> thread clears but 记忆本 survives
    await user.click(screen.getByTestId('clara-llm-save-btn'));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"收到，办公室一切正常。"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
    );
    await user.click(screen.getByTestId('clara-llm-quick-prompt-0'));
    await screen.findByText('收到，办公室一切正常。');

    await user.click(screen.getByTestId('clara-llm-new-chat-btn'));
    expect(screen.getByTestId('clara-llm-local-greeting')).toBeInTheDocument();
    expect(loadClaraMemoryBook()).toHaveLength(1);
    expect(loadClaraMemoryBook()[0].content).toBe('汇报先说 P0 阻塞项');
  });

  it('guards IME composition on Enter, locks scroll with ↓ 回到最新 pill, and stays stable during background refreshes', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });
    const fetchSpy = vi.fn().mockResolvedValue(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"**进度正常**，已完成 80%。"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const { rerender } = render(
      <ClaraLlmPilotPanel workflow={makeWorkflowFixture()} tasks={SEED_TASKS} />,
    );

    const input = screen.getByTestId('clara-llm-chat-input') as HTMLTextAreaElement;
    await user.click(input);
    await user.type(input, '进度');

    // IME composition active -> Enter MUST NOT submit
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Background refresh while typing -> must NOT steal focus or clear input
    rerender(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture({ lastSyncedAt: '2026-12-27T10:05:00.000Z' })}
        tasks={SEED_TASKS}
      />,
    );
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('进度');

    // Composition ends -> Enter submits cleanly
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('进度正常');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Smart scroll lock: simulate user scrolled up -> shows ↓ 回到最新 pill
    const scroller = screen.getByTestId('clara-llm-messages');
    Object.defineProperty(scroller, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(scroller, 'scrollTop', {
      value: 100,
      writable: true,
      configurable: true,
    });
    fireEvent.scroll(scroller);

    const pill = screen.getByTestId('clara-llm-scroll-latest-btn');
    expect(pill).toHaveTextContent('回到最新');
    await user.click(pill);
    expect(scroller.scrollTop).toBe(600);
    expect(screen.queryByTestId('clara-llm-scroll-latest-btn')).not.toBeInTheDocument();

    // Copy & regenerate actions
    await user.click(screen.getByTestId('clara-llm-copy-btn'));
    expect(screen.getByTestId('clara-llm-copy-btn')).toHaveTextContent('已复制');

    await user.click(screen.getByTestId('clara-llm-regenerate-btn'));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
  });

  it('supports editable & idempotent dispatch card persisted across reload and completes streams in background after unmount', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    // 1) Controlled deferred SSE stream to test background completion across unmount
    const encoder = new TextEncoder();
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    const controlledStream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(controlledStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    );

    const activityEvents: string[] = [];
    const unsubBus = subscribeClaraLlmActivity((actState) =>
      activityEvents.push(actState.status),
    );

    const dispatchSpy = vi.fn().mockResolvedValue({
      localDraftId: 'DRAFT-LLM-IDEM',
    });

    const firstRender = render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
        onConfirmDispatch={dispatchSpy}
      />,
    );

    await user.type(screen.getByTestId('clara-llm-chat-input'), '让前台优化视觉');
    await user.click(screen.getByTestId('clara-llm-send-btn'));

    // Unmount panel mid-stream (simulates closing drawer or switching characters)
    firstRender.unmount();

    // Stream completes in background after unmount
    await act(async () => {
      streamController?.enqueue(
        encoder.encode(
          'data: {"choices":[{"delta":{"content":"后台流式已完成。\\n```json\\n{\\"action\\":\\"dispatch_task\\",\\"targetRole\\":\\"前台\\",\\"title\\":\\"原任务标题\\",\\"summary\\":\\"待微调\\",\\"priority\\":\\"P1\\"}\\n```"}}]}\n\n',
        ),
      );
      streamController?.enqueue(encoder.encode('data: [DONE]\n\n'));
      streamController?.close();
    });

    await waitFor(() => {
      expect(getClaraChatStoreSnapshot().isStreaming).toBe(false);
    });
    expect(getClaraLlmActivity().status).toBe('idle');
    expect(activityEvents).toContain('thinking');
    expect(activityEvents).toContain('streaming');
    unsubBus();

    // Persisted in localStorage even though panel was unmounted
    expect(window.localStorage.getItem(CLARA_CHAT_HISTORY_STORAGE_KEY)).toContain(
      '后台流式已完成',
    );

    // 2) Reopen Clara panel -> full reply & editable dispatch card are present
    const secondRender = render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
        onConfirmDispatch={dispatchSpy}
      />,
    );

    expect(screen.getByText('后台流式已完成。')).toBeInTheDocument();
    const card = screen.getByTestId('clara-llm-dispatch-card');
    expect(card).toHaveTextContent('确认派发给 前台: 原任务标题');

    // Edit role to 美工 and tweak title before confirming
    await user.click(screen.getByTestId('clara-llm-dispatch-edit-btn'));
    await user.selectOptions(screen.getByTestId('clara-llm-dispatch-role-select'), 'artist');
    const titleInput = screen.getByTestId('clara-llm-dispatch-title-input');
    await user.clear(titleInput);
    await user.type(titleInput, '精修大厅灯光');

    await user.click(screen.getByTestId('clara-llm-dispatch-confirm-btn'));
    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          targetRoleId: 'artist',
          targetRoleName: '美工',
          title: '精修大厅灯光',
        }),
      );
    });
    expect(screen.getByTestId('clara-llm-dispatch-confirmed')).toBeInTheDocument();

    // Idempotency: attempting confirm again on same message does nothing
    const confirmedMsgId = getClaraChatStoreSnapshot().messages[1].id;
    await confirmClaraDispatchCard(confirmedMsgId, dispatchSpy);
    expect(dispatchSpy).toHaveBeenCalledTimes(1);

    // Reload simulation: unmount, resync from storage, remount -> still locked as confirmed!
    secondRender.unmount();
    syncClaraChatStoreFromStorage();
    render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
        onConfirmDispatch={dispatchSpy}
      />,
    );
    expect(screen.getByTestId('clara-llm-dispatch-confirmed')).toBeInTheDocument();
    expect(screen.queryByTestId('clara-llm-dispatch-confirm-btn')).not.toBeInTheDocument();
  });

  it('adjusts 3D focus camera and overlay safe margin when Clara wide chat drawer is open', () => {
    const standardCam = computeCharacterFocusCamera({ x: 0, z: 0 }, 16 / 9, false);
    const wideCam = computeCharacterFocusCamera({ x: 0, z: 0 }, 16 / 9, true);
    expect(wideCam.target.x).toBeGreaterThan(standardCam.target.x);

    const item = {
      id: CLARA_LOOP_ID,
      kind: 'permanent' as const,
      displayName: 'Clara',
      accent: 'cyan' as const,
      bubble: 'Clara 正在回复…',
      isExpanded: true,
      showBubble: true,
      isSelected: true,
      screenX: 1100,
      screenY: 320,
      visible: true,
    };
    const normalLayout = layoutProjectedOverlays([item], 1280, 720, true, undefined, undefined, false);
    const wideLayout = layoutProjectedOverlays([item], 1280, 720, true, undefined, undefined, true);
    expect(wideLayout[0].screenX).toBeLessThan(normalLayout[0].screenX);

    // Sanity check activity bus direct emit
    emitClaraLlmActivity({ status: 'idle' });
    expect(getClaraLlmActivity()).toEqual({ status: 'idle' });
  });

  it('guards active streams with generation tokens when startNewClaraChat or resetClaraChatOnConfigClear interrupts an in-flight stream', async () => {
    const config = {
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    };
    const snapshot = {
      workflow: makeWorkflowFixture(),
      tasks: SEED_TASKS,
    };

    const makeDeferredFetch = () => {
      let rejectOld!: (err: unknown) => void;
      let resolveNew!: (res: Response) => void;
      let callIdx = 0;

      const fetchImpl = vi.fn((_input: RequestInfo | URL) => {
        callIdx += 1;
        if (callIdx === 1) {
          return new Promise<Response>((_resolve, reject) => {
            rejectOld = reject;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveNew = resolve;
        });
      }) as unknown as typeof fetch;

      return {
        fetchImpl,
        rejectOld: (err: unknown) => rejectOld(err),
        resolveNew: (res: Response) => resolveNew(res),
      };
    };

    // Case A: startNewClaraChat interrupts stream 1, then stream 2 starts immediately
    const caseA = makeDeferredFetch();
    const observedA: string[] = [];
    const unsubA = subscribeClaraLlmActivity((actState) => {
      observedA.push(actState.status);
    });

    const oldStreamA = sendClaraChatMessage({
      config,
      text: '旧会话消息',
      snapshot,
      fetchImpl: caseA.fetchImpl,
    });
    expect(getClaraChatStoreSnapshot().isStreaming).toBe(true);

    startNewClaraChat();
    observedA.length = 0;

    const newStreamA = sendClaraChatMessage({
      config,
      text: '新会话消息',
      snapshot,
      fetchImpl: caseA.fetchImpl,
    });
    expect(getClaraChatStoreSnapshot().isStreaming).toBe(true);
    expect(getClaraChatStoreSnapshot().messages[0]?.content).toBe('新会话消息');

    // Old aborted stream settles asynchronously AFTER new stream started
    caseA.rejectOld(new DOMException('Aborted', 'AbortError'));
    await oldStreamA;

    // New stream state and 3D activity must remain undisturbed (no stale 'idle' broadcast)
    expect(getClaraChatStoreSnapshot().isStreaming).toBe(true);
    expect(getClaraChatStoreSnapshot().messages[0]?.content).toBe('新会话消息');
    expect(observedA).not.toContain('idle');

    // Finish new stream cleanly
    const encoder = new TextEncoder();
    caseA.resolveNew(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"新会话回复"}}]}\n\n'),
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    await newStreamA;
    unsubA();

    expect(getClaraChatStoreSnapshot().isStreaming).toBe(false);
    expect(getClaraChatStoreSnapshot().messages[1]?.content).toBe('新会话回复');

    // Case B: resetClaraChatOnConfigClear interrupts stream 1, then stream 2 starts
    const caseB = makeDeferredFetch();
    const observedB: string[] = [];
    const unsubB = subscribeClaraLlmActivity((actState) => {
      observedB.push(actState.status);
    });

    const oldStreamB = sendClaraChatMessage({
      config,
      text: '清理前消息',
      snapshot,
      fetchImpl: caseB.fetchImpl,
    });
    resetClaraChatOnConfigClear();
    observedB.length = 0;

    const newStreamB = sendClaraChatMessage({
      config,
      text: '重配后消息',
      snapshot,
      fetchImpl: caseB.fetchImpl,
    });

    caseB.rejectOld(new DOMException('Aborted', 'AbortError'));
    await oldStreamB;

    expect(getClaraChatStoreSnapshot().isStreaming).toBe(true);
    expect(getClaraChatStoreSnapshot().messages[0]?.content).toBe('重配后消息');
    expect(observedB).not.toContain('idle');

    caseB.resolveNew(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"重配后回复"}}]}\n\n'),
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    await newStreamB;
    unsubB();
    expect(getClaraChatStoreSnapshot().messages[1]?.content).toBe('重配后回复');
  });

  it('finalizes assistant message with isStreaming: false when user manually calls stopClaraChatStream', async () => {
    const config = {
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    };
    const snapshot = {
      workflow: makeWorkflowFixture(),
      tasks: SEED_TASKS,
    };

    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }) as unknown as typeof fetch;

    const streamPromise = sendClaraChatMessage({
      config,
      text: '帮我写一份长报告',
      snapshot,
      fetchImpl,
    });
    expect(getClaraChatStoreSnapshot().isStreaming).toBe(true);

    stopClaraChatStream();
    await streamPromise;

    const snap = getClaraChatStoreSnapshot();
    expect(snap.isStreaming).toBe(false);
    const assistantMsg = snap.messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.isStreaming).toBe(false);
    expect(assistantMsg?.content).toBe('（已停止生成）');
    expect(getClaraLlmActivity()).toEqual({ status: 'idle' });
  });

  it('avoids redundant renderClaraMarkdown parses on composer keystrokes and parses only the active row during streaming', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    // Seed multi-message history (2 historical assistant Markdown replies)
    window.localStorage.setItem(
      CLARA_CHAT_HISTORY_STORAGE_KEY,
      JSON.stringify([
        { id: 'hist-u-1', role: 'user', content: '第一个问题' },
        { id: 'hist-a-1', role: 'assistant', content: '历史回复 **一**，包含 `code1`。' },
        { id: 'hist-u-2', role: 'user', content: '第二个问题' },
        { id: 'hist-a-2', role: 'assistant', content: '历史回复 **二**，包含 `code2`。' },
      ]),
    );
    syncClaraChatStoreFromStorage();

    const mdSpy = vi.spyOn(claraMarkdown, 'renderClaraMarkdown');

    render(<ClaraLlmPilotPanel workflow={makeWorkflowFixture()} tasks={SEED_TASKS} />);
    expect(mdSpy).toHaveBeenCalledTimes(2);
    mdSpy.mockClear();

    // 1) Typing in composer must trigger ZERO renderClaraMarkdown parses
    const input = screen.getByTestId('clara-llm-chat-input');
    await user.click(input);
    await user.type(input, '检查研发进度');
    expect(mdSpy).toHaveBeenCalledTimes(0);

    // 2) Toggling copied state on an assistant row must NOT reparse Markdown
    const copyButtons = screen.getAllByTestId('clara-llm-copy-btn');
    await user.click(copyButtons[0]);
    expect(copyButtons[0]).toHaveTextContent('已复制');
    expect(mdSpy).toHaveBeenCalledTimes(0);

    // 3) Streaming a new reply must parse ONLY the active assistant row per frame
    const encoder = new TextEncoder();
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    const controlledStream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(controlledStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    );

    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    await user.click(screen.getByTestId('clara-llm-send-btn'));
    expect(mdSpy).toHaveBeenCalledTimes(0);

    // Frame 1: enqueue chunk 1 and flush rAF
    await act(async () => {
      streamController?.enqueue(
        encoder.encode('data: {"choices":[{"delta":{"content":"第一段流式回复"}}]}\n\n'),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      const cb = rafQueue.shift();
      cb?.(16);
    });
    expect(mdSpy).toHaveBeenCalledTimes(1);
    expect(mdSpy).toHaveBeenLastCalledWith('第一段流式回复');

    // Frame 2: enqueue chunk 2 and flush rAF
    mdSpy.mockClear();
    await act(async () => {
      streamController?.enqueue(
        encoder.encode('data: {"choices":[{"delta":{"content":"，第二段内容。"}}]}\n\n'),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      const cb = rafQueue.shift();
      cb?.(32);
    });
    expect(mdSpy).toHaveBeenCalledTimes(1);
    expect(mdSpy).toHaveBeenLastCalledWith('第一段流式回复，第二段内容。');

    // Complete stream cleanly
    await act(async () => {
      streamController?.enqueue(encoder.encode('data: [DONE]\n\n'));
      streamController?.close();
    });
    await waitFor(() => {
      expect(getClaraChatStoreSnapshot().isStreaming).toBe(false);
    });
  });

  it('coalesces SSE deltas per chunk, batches store frames, flushes buffered text on abort/completion, deduplicates activity bus, and preserves formatClaraLlmBubble edge cases', async () => {
    const config = {
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    };
    const snapshot = {
      workflow: makeWorkflowFixture(),
      tasks: SEED_TASKS,
    };

    // 1) SSE chunk coalescing: 4 deltas in one network chunk -> 1 onToken call
    const onTokenSpy = vi.fn();
    const multiDeltaChunk = [
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"，"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Clara"}}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    const coalescedResult = await streamClaraChatCompletion({
      config,
      messages: [{ role: 'user', content: 'hi' }],
      onToken: onTokenSpy,
      fetchImpl: vi.fn().mockResolvedValue(makeSseResponse([multiDeltaChunk])),
    });
    expect(coalescedResult.displayText).toBe('你好，Clara');
    expect(onTokenSpy).toHaveBeenCalledTimes(1);
    expect(onTokenSpy).toHaveBeenCalledWith('你好，Clara', '你好，Clara');

    // 2) Activity bus shallow equality deduplication
    const busEvents: Array<{ status: string; bubbleText?: string }> = [];
    const unsubBus = subscribeClaraLlmActivity((state) => {
      busEvents.push(state);
    });
    emitClaraLlmActivity({ status: 'idle' }); // already idle -> ignored
    expect(busEvents).toHaveLength(0);
    emitClaraLlmActivity({ status: 'streaming', bubbleText: '相同预览文本' });
    emitClaraLlmActivity({ status: 'streaming', bubbleText: '相同预览文本' });
    expect(busEvents).toHaveLength(1);
    emitClaraLlmActivity({ status: 'streaming', bubbleText: '更新后的预览文本' });
    expect(busEvents).toHaveLength(2);
    emitClaraLlmActivity({ status: 'idle' });
    emitClaraLlmActivity({ status: 'idle' });
    expect(busEvents).toHaveLength(3);
    unsubBus();

    // 3) formatClaraLlmBubble exact edge cases
    expect(formatClaraLlmBubble('thinking')).toBe('Clara 正在思考…');
    expect(formatClaraLlmBubble('streaming', '')).toBe('Clara 正在回复…');
    expect(formatClaraLlmBubble('streaming', '   \n\t  ')).toBe('Clara 正在回复…');
    expect(formatClaraLlmBubble('streaming', '   ```json\n{"action":"dispatch_task"}\n```  ')).toBe(
      'Clara 正在回复…',
    );
    expect(
      formatClaraLlmBubble('streaming', '```ts\nconst x = 1;\n```\n  实际回复\n第二行'),
    ).toBe('实际回复 第二行');
    expect(formatClaraLlmBubble('streaming', '前缀```hidden```后缀')).toBe('前缀后缀');
    expect(formatClaraLlmBubble('streaming', '```ts\nconst a = 1')).toBe('```ts const a = 1');
    expect(formatClaraLlmBubble('streaming', `${'a'.repeat(22)}   `)).toBe('a'.repeat(22));
    expect(formatClaraLlmBubble('streaming', `${'a'.repeat(22)} b`)).toBe(`${'a'.repeat(21)}…`);
    expect(
      formatClaraLlmBubble('streaming', `这是一段很长的实时流式回复内容${'x'.repeat(20000)}`),
    ).toBe('这是一段很长的实时流式回复内容xxxxxx…');

    // 4) rAF batching + abort flush with zero lost buffered characters
    const encoder = new TextEncoder();
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let rafSeq = 0;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafSeq += 1;
      rafCallbacks.set(rafSeq, cb);
      return rafSeq;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    let abortStreamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    const abortStream = new ReadableStream<Uint8Array>({
      start(controller) {
        abortStreamController = controller;
      },
    });
    const storeNotifySpy = vi.fn();
    const unsubStore = subscribeClaraChatStore(storeNotifySpy);

    const abortPromise = sendClaraChatMessage({
      config,
      text: '测试中止刷新',
      snapshot,
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(abortStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    });
    storeNotifySpy.mockClear();

    // Enqueue 3 separate chunks before any rAF fires -> 0 synchronous store commits
    abortStreamController!.enqueue(
      encoder.encode('data: {"choices":[{"delta":{"content":"第一"}}]}\n\n'),
    );
    abortStreamController!.enqueue(
      encoder.encode('data: {"choices":[{"delta":{"content":"第二"}}]}\n\n'),
    );
    abortStreamController!.enqueue(
      encoder.encode('data: {"choices":[{"delta":{"content":"第三"}}]}\n\n'),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(storeNotifySpy).toHaveBeenCalledTimes(0);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Abort while text is still buffered in pending rAF -> must flush all 3 chunks synchronously
    stopClaraChatStream();
    await abortPromise;
    unsubStore();

    expect(cafSpy).toHaveBeenCalled();
    const snapAfterAbort = getClaraChatStoreSnapshot();
    expect(snapAfterAbort.isStreaming).toBe(false);
    const assistantAfterAbort = snapAfterAbort.messages.find((m) => m.role === 'assistant');
    expect(assistantAfterAbort?.content).toBe('第一第二第三');
    expect(assistantAfterAbort?.isStreaming).toBe(false);
    expect(getClaraLlmActivity()).toEqual({ status: 'idle' });
  });
});
