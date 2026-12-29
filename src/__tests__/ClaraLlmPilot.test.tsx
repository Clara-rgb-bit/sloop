import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ClaraLlmPilotPanel } from '../components/ClaraLlmPilotPanel';
import {
  VirtualOfficeStage,
  buildCharacters3D,
} from '../components/VirtualOfficeStage';
import { CLARA_LOOP_ID } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  getClaraChatStoreSnapshot,
  regenerateLastClaraReply,
  resetClaraChatOnConfigClear,
  sendClaraChatMessage,
} from '../services/claraChatStore';
import {
  CLARA_LLM_CONFIG_STORAGE_KEY,
  buildClaraSystemPrompt,
  clearClaraLlmConfig,
  createSseChunkParser,
  extractDispatchIntentFromText,
  formatClaraLlmBubble,
  formatClaraLlmError,
  isLocalEndpoint,
  loadClaraLlmConfig,
  loadClaraMemoryBook,
  parseDispatchIntentFromPayload,
  resolveChatCompletionsUrl,
  saveClaraLlmConfig,
  streamClaraChatCompletion,
  validateClaraLlmConfig,
} from '../services/claraLlm';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import {
  EXCHANGE_TOTAL_DURATION_MS,
  RECEIVER_BEAT_DELAY_MS,
} from '../three/handoffDialogue';
import type { ResolvedWorkflowState } from '../types/workflow';
import { computeOverviewMetrics } from '../utils/metrics';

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
    lastSyncedAt: new Date().toISOString(),
    ciStatus: 'passing',
    requirementTitle: '优化 AI Office 3D 渲染与 Clara-rgb-bit/sloop 同步',
    activeRoles: ['nOMWV1Hacco', 'bJ12_be9kYk', 'Z5RnqIOqgY4'],
    roles: {
      'dev-lead': {
        roleId: 'dev-lead',
        stage: 'developing',
        stageLabel: '派发与协同开发',
        progress: 65,
        taskTitle: '重构工作流同步（https://github.com/Clara-rgb-bit/sloop/pull/99）',
        statusText: 'google-labs-stitch[bot] 推进中',
        updatedAt: new Date().toISOString(),
        ttlMinutes: 60,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
    },
    gateway: {
      wcag: {
        status: 'pass',
        complianceRate: 98.5,
      },
      security: {
        status: 'pass',
        blockingAlerts: 0,
      },
      updatedAt: new Date().toISOString(),
    },
    ...overrides,
  };
}

describe('Clara BYOK LLM service — config persistence & validation', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('validates HTTPS remote endpoints, allows empty key on localhost/127.0.0.1, and rejects insecure remote HTTP', () => {
    expect(isLocalEndpoint('http://localhost:11434/v1')).toBe(true);
    expect(isLocalEndpoint('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isLocalEndpoint('https://api.openai.com/v1')).toBe(false);
    expect(isLocalEndpoint('not-a-url')).toBe(false);

    // Local Ollama with empty key succeeds
    const localResult = validateClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1/',
      model: 'qwen2.5',
      apiKey: '',
    });
    expect(localResult.valid).toBe(true);
    expect(localResult.normalized).toEqual({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    // Remote HTTPS without key fails
    const missingKey = validateClaraLlmConfig({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: '',
    });
    expect(missingKey.valid).toBe(false);
    expect(missingKey.error).toContain('API Key');

    // Remote plain HTTP fails
    const insecureHttp = validateClaraLlmConfig({
      baseUrl: 'http://example.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-test',
    });
    expect(insecureHttp.valid).toBe(false);
    expect(insecureHttp.error).toContain('https://');

    // Missing URL / invalid URL / missing model
    expect(validateClaraLlmConfig({ baseUrl: '', model: 'm', apiKey: 'k' }).valid).toBe(false);
    expect(validateClaraLlmConfig({ baseUrl: 'bad://', model: 'm', apiKey: 'k' }).valid).toBe(false);
    expect(
      validateClaraLlmConfig({ baseUrl: 'https://api.openai.com/v1', model: '', apiKey: 'k' }).valid,
    ).toBe(false);
  });

  it('persists config strictly in sloop_clara_llm_config_v1 and completely removes it on clear', () => {
    expect(loadClaraLlmConfig()).toBeNull();

    const saved = saveClaraLlmConfig({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-4o-mini',
      apiKey: 'sk-secret-value-123',
    });
    expect(saved.valid).toBe(true);
    expect(window.localStorage.getItem(CLARA_LLM_CONFIG_STORAGE_KEY)).toContain(
      'gpt-4o-mini',
    );
    expect(loadClaraLlmConfig()).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-secret-value-123',
    });

    clearClaraLlmConfig();
    expect(window.localStorage.getItem(CLARA_LLM_CONFIG_STORAGE_KEY)).toBeNull();
    expect(loadClaraLlmConfig()).toBeNull();
  });

  it('resolves /chat/completions endpoint cleanly without duplicating path', () => {
    expect(resolveChatCompletionsUrl('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(
      resolveChatCompletionsUrl('https://api.openai.com/v1/chat/completions'),
    ).toBe('https://api.openai.com/v1/chat/completions');
  });
});

describe('Clara BYOK LLM service — system prompt & 11-role context neutrality', () => {
  it('includes Clara persona, all 11 roles using 前台 (never 保安), and sanitizes GitHub strings when SHOW_GITHUB_UI is false', () => {
    const prompt = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture(),
        tasks: SEED_TASKS,
      },
      { showGithubUi: false },
    );

    // All 11 canonical roles present
    const expectedRoles = [
      'Clara',
      '产品经理',
      '研发主管',
      '测试主管',
      '美工',
      '无障碍体验官',
      '疯狂性能专家',
      '前台',
      '研发工程师',
      '测试工程师',
      '运维工程师',
    ];
    for (const role of expectedRoles) {
      expect(prompt).toContain(role);
    }
    expect(prompt).not.toContain('保安');
    expect(prompt).toContain('首席总控统筹（Chief Coordinator）与个人秘书');

    // Live office snapshot context
    expect(prompt).toContain('派发与协同开发');
    expect(prompt).toContain('65%');
    expect(prompt).toContain('98.5%');

    // SHOW_GITHUB_UI = false neutrality
    expect(prompt).not.toMatch(/Clara-rgb-bit\/sloop/i);
    expect(prompt).not.toMatch(/github\.com/i);
    expect(prompt).not.toMatch(/google-labs-stitch/i);
    expect(prompt).not.toMatch(/\[bot\]/i);
  });
});

describe('Clara BYOK LLM service — SSE parser, tool calls & JSON fallback', () => {
  it('parses split SSE chunks, incremental content deltas, tool_calls accumulation, and [DONE]', () => {
    const parser = createSseChunkParser();

    const r1 = parser.push(
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"dispatch_","arguments":"{\\"targetRole\\":\\""}}]}}]}\n\n',
    );
    expect(r1.contentDeltas).toEqual(['你好']);
    expect(r1.done).toBe(false);

    // Split across chunk boundary
    const r2 = parser.push('data: {"choices":[{"delta":{"content":"，Cla');
    expect(r2.contentDeltas).toEqual([]);

    const r3 = parser.push(
      'ra 在线"}}]}\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"task","arguments":"前台\\",\\"title\\":\\"核查 CSP 策略\\",\\"summary\\":\\"确认本地端点白名单\\",\\"priority\\":\\"P0\\"}"}}]}}]}\n\ndata: [DONE]\n\n',
    );
    expect(r3.contentDeltas).toEqual(['，Clara 在线']);
    expect(r3.done).toBe(true);

    const calls = parser.getToolCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe('dispatch_task');
    const intent = parseDispatchIntentFromPayload(JSON.parse(calls[0].argumentsText));
    expect(intent).toMatchObject({
      targetRoleId: 'security',
      targetRoleName: '前台',
      targetLoopId: 'Z5RnqIOqgY4',
      targetCharacterId: 'Z5RnqIOqgY4',
      title: '核查 CSP 策略',
      priority: 'P0',
    });
  });

  it('extracts structured dispatch intent from fenced JSON fallback and maps temp collaborators cleanly', () => {
    const reply = [
      '好的，我来安排研发工程师跟进这项优化。',
      '```json',
      '{"action":"dispatch_task","targetRole":"dev-eng","title":"优化首屏包体","summary":"拆分非关键模块","priority":"P1"}',
      '```',
    ].join('\n');

    const { cleanText, intent } = extractDispatchIntentFromText(reply);
    expect(cleanText).toBe('好的，我来安排研发工程师跟进这项优化。');
    expect(intent).toMatchObject({
      targetRoleId: 'dev-eng',
      targetRoleName: '研发工程师',
      targetLoopId: 'bJ12_be9kYk',
      targetCharacterId: 'temp-dev-engineer',
      title: '优化首屏包体',
      priority: 'P1',
    });
  });

  it('streams SSE tokens via streamClaraChatCompletion and supports non-streaming JSON fallback', async () => {
    const tokens: string[] = [];
    const sseFetch = vi.fn().mockResolvedValue(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"正在核对"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"办公室进度。"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const sseResult = await streamClaraChatCompletion({
      config: {
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-123',
      },
      messages: [{ role: 'user', content: '当前进度如何？' }],
      onToken: (delta) => tokens.push(delta),
      fetchImpl: sseFetch,
    });

    expect(tokens).toEqual(['正在核对', '办公室进度。']);
    expect(sseResult.displayText).toBe('正在核对办公室进度。');
    expect(sseResult.usedFallbackJsonResponse).toBe(false);

    // Non-streaming JSON fallback
    const jsonFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '当前全部门运行正常。',
                tool_calls: [
                  {
                    id: 'call_json_1',
                    function: {
                      name: 'dispatch_task',
                      arguments: JSON.stringify({
                        targetRole: '产品经理',
                        title: '整理下周期需求池',
                        summary: '按优先级梳理 3 项特性',
                        priority: 'P2',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const jsonResult = await streamClaraChatCompletion({
      config: {
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5',
        apiKey: '',
      },
      messages: [{ role: 'user', content: '帮我派发给产品经理' }],
      fetchImpl: jsonFetch,
    });

    expect(jsonResult.usedFallbackJsonResponse).toBe(true);
    expect(jsonResult.displayText).toBe('当前全部门运行正常。');
    expect(jsonResult.dispatchIntent?.targetRoleName).toBe('产品经理');
  });

  it('produces friendly actionable error messages for auth, 404, 429, 5xx, and CORS/network failures', () => {
    expect(formatClaraLlmError(401)).toContain('401');
    expect(formatClaraLlmError(404)).toContain('404');
    expect(formatClaraLlmError(429)).toContain('429');
    expect(formatClaraLlmError(502)).toContain('502');
    expect(formatClaraLlmError(400)).toContain('400');
    expect(formatClaraLlmError(null, new TypeError('Failed to fetch'))).toContain(
      'CORS',
    );
    expect(formatClaraLlmBubble('thinking')).toBe('Clara 正在思考…');
    expect(formatClaraLlmBubble('streaming', '这是一条非常非常长的流式回复内容用于测试截断效果')).toMatch(
      /…$/,
    );
  });
});

describe('Clara BYOK LLM UI, 3D linkage & dispatch integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('reflects Clara thinking/streaming state in buildCharacters3D and returns cleanly to normal on idle', () => {
    const loopById = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));
    const baseParams = {
      loopById,
      stage: 'dev_dispatch' as const,
      roles: {},
      activeTempIds: [],
      claraMotion: { targetLoopId: null, bubble: '平时巡检中' },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: false,
      isReleaseBeat: false,
      breakTick: 0,
      activeBeatBubbles: {},
      strollTick: 0,
      selectedLoopId: CLARA_LOOP_ID,
      claraSyncPulse: false,
      taskCountByLoop: new Map<string, number>(),
      selectedCollaboratorId: null,
      officeModeOverride: 'auto' as const,
      isActiveHandoff: false,
    };

    const thinkingChars = buildCharacters3D({
      ...baseParams,
      claraLlmActivity: { status: 'thinking', bubbleText: 'Clara 正在思考…' },
    });
    const claraThinking = thinkingChars.find((c) => c.id === CLARA_LOOP_ID);
    expect(claraThinking?.isSpeaking).toBe(true);
    expect(claraThinking?.isSyncPulsing).toBe(true);
    expect(claraThinking?.bubble).toBe('Clara 正在思考…');

    const idleChars = buildCharacters3D({
      ...baseParams,
      claraLlmActivity: { status: 'idle' },
    });
    const claraIdle = idleChars.find((c) => c.id === CLARA_LOOP_ID);
    expect(claraIdle?.isSpeaking).toBe(false);
    expect(claraIdle?.isSyncPulsing).toBe(false);
    expect(claraIdle?.bubble).toBe('平时巡检中');
  });

  it('renders compact unconfigured UX, masks API key with zero DOM attribute leaks, streams replies, and handles dispatch confirm/cancel', async () => {
    const user = userEvent.setup();
    const activitySpy = vi.fn();
    const dispatchSpy = vi.fn().mockResolvedValue({
      localDraftId: 'DRAFT-LLM-TEST',
      remoteDispatched: false,
    });

    const { container } = render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
        onLlmActivityChange={activitySpy}
        onConfirmDispatch={dispatchSpy}
      />,
    );

    // Unconfigured visitor sees compact toggle with zero noisy errors and zero GitHub leaks
    expect(screen.getByTestId('clara-llm-pilot-section')).toHaveTextContent(
      '大模型试点 (BYOK)',
    );
    expect(screen.getByTestId('clara-llm-configure-prompt')).toHaveTextContent(
      '配置本地模型',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/github|Clara-rgb-bit\/sloop/i);

    // Open config form, enter credentials, verify masked input & zero key in attributes
    await user.click(screen.getByTestId('clara-llm-configure-prompt'));
    const secretKey = 'sk-never-leak-this-key-999';
    await user.type(
      screen.getByTestId('clara-llm-base-url-input'),
      'https://api.openai.com/v1',
    );
    await user.type(screen.getByTestId('clara-llm-model-input'), 'gpt-4o-mini');
    const keyInput = screen.getByTestId('clara-llm-api-key-input');
    expect(keyInput).toHaveAttribute('type', 'password');
    await user.type(keyInput, secretKey);

    // Toggle visibility on and off
    await user.click(screen.getByTestId('clara-llm-toggle-key-btn'));
    expect(keyInput).toHaveAttribute('type', 'text');
    await user.click(screen.getByTestId('clara-llm-toggle-key-btn'));
    expect(keyInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByTestId('clara-llm-save-btn'));
    expect(screen.getByTestId('clara-llm-status-pill')).toHaveTextContent(
      'gpt-4o-mini',
    );

    // Ensure secret key never appears in DOM text or attributes
    expect(container.textContent).not.toContain(secretKey);
    for (const el of Array.from(container.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.value).not.toContain(secretKey);
      }
    }

    // Stream a response with a structured JSON dispatch intent
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"好的，建议派发给前台核查。\\n```json\\n{\\"action\\":\\"dispatch_task\\",\\"targetRole\\":\\"前台\\",\\"title\\":\\"核查 CSP 策略\\",\\"summary\\":\\"确认本地端点白名单\\",\\"priority\\":\\"P0\\"}\\n```"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
    );

    await user.type(
      screen.getByTestId('clara-llm-chat-input'),
      '帮我让前台检查一下 CSP 策略',
    );
    await user.click(screen.getByTestId('clara-llm-send-btn'));

    const card = await screen.findByTestId('clara-llm-dispatch-card');
    expect(card).toHaveTextContent('确认派发给 前台: 核查 CSP 策略');
    expect(activitySpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'thinking' }),
    );
    expect(activitySpy).toHaveBeenLastCalledWith({ status: 'idle' });

    // Confirm dispatch -> calls onConfirmDispatch
    await user.click(screen.getByTestId('clara-llm-dispatch-confirm-btn'));
    await waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          targetRoleId: 'security',
          targetRoleName: '前台',
          title: '核查 CSP 策略',
        }),
      );
    });
    expect(screen.getByTestId('clara-llm-dispatch-confirmed')).toBeInTheDocument();

    // Clear config completely removes localStorage entry
    await user.click(screen.getByTestId('clara-llm-clear-config-inline-btn'));
    expect(window.localStorage.getItem(CLARA_LLM_CONFIG_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('clara-llm-configure-prompt')).toBeInTheDocument();
  });

  it('shows BYOK pilot section inside office-character-drawer only when Clara is selected and records local draft + 3D handoff on confirm', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('http://localhost:11434/v1/chat/completions')) {
          return Promise.resolve(
            makeSseResponse([
              'data: {"choices":[{"delta":{"content":"已准备派发给产品经理。"}}]}\n\n',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_pm","function":{"name":"dispatch_task","arguments":"{\\"targetRole\\":\\"产品经理\\",\\"title\\":\\"梳理 Q3 路线图\\",\\"summary\\":\\"对齐核心体验优先级\\",\\"priority\\":\\"P1\\"}"}}]}}]}\n\n',
              'data: [DONE]\n\n',
            ]),
          );
        }
        return Promise.reject(new Error('offline in unit test'));
      }),
    );

    render(<App />);

    // Select PM first -> BYOK pilot must NOT render in PM's drawer
    await user.click(screen.getByTestId('office-character-yEfP99g5IZw'));
    const pmDrawer = screen.getByTestId('office-character-drawer');
    expect(pmDrawer).toHaveTextContent('产品经理');
    expect(
      within(pmDrawer).queryByTestId('clara-llm-pilot-section'),
    ).not.toBeInTheDocument();

    // Select Clara -> BYOK pilot renders inside Clara's drawer
    await user.click(screen.getByTestId(`office-character-${CLARA_LOOP_ID}`));
    const claraDrawer = screen.getByTestId('office-character-drawer');
    expect(claraDrawer).toHaveTextContent('Clara');
    expect(
      await within(claraDrawer).findByTestId('clara-llm-pilot-section'),
    ).toBeInTheDocument();

    // Send prompt and confirm dispatch card
    await user.type(
      within(claraDrawer).getByTestId('clara-llm-chat-input'),
      '让产品经理梳理 Q3 路线图',
    );
    await user.click(within(claraDrawer).getByTestId('clara-llm-send-btn'));

    const dispatchCard = await within(claraDrawer).findByTestId(
      'clara-llm-dispatch-card',
    );
    expect(dispatchCard).toHaveTextContent('确认派发给 产品经理: 梳理 Q3 路线图');

    await user.click(
      within(dispatchCard).getByTestId('clara-llm-dispatch-confirm-btn'),
    );

    // Local draft recorded in sloop_user_tasks_v1 and Clara bubble reflects handoff
    await waitFor(() => {
      const storedDrafts = window.localStorage.getItem('sloop_user_tasks_v1') ?? '';
      expect(storedDrafts).toContain('梳理 Q3 路线图');
    });
    expect(
      screen.getByTestId(`office-character-bubble-${CLARA_LOOP_ID}`),
    ).toHaveTextContent('派发：梳理 Q3 路线图');
  });

  it('displays user-confirmed Clara dispatch bubbles during break mode in 2D and 3D while keeping automated handoff bubbles suppressed', async () => {
    const loopById = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

    // 1) 3D character builder: automated handoffExchange remains hidden during break mode,
    //    whereas user-initiated customHandoffExchange renders on both permanent and temp roles.
    const breakBeatBubbles = {
      [CLARA_LOOP_ID]: {
        characterId: CLARA_LOOP_ID,
        role: 'sender' as const,
        text: '派发：梳理 Q3 路线图',
      },
      yEfP99g5IZw: {
        characterId: 'yEfP99g5IZw',
        role: 'receiver' as const,
        text: '收到，马上跟进处理',
      },
      'temp-dev-engineer': {
        characterId: 'temp-dev-engineer',
        role: 'receiver' as const,
        text: '收到，马上跟进处理',
      },
    };
    const automatedChars3D = buildCharacters3D({
      loopById,
      stage: 'deploy_release',
      roles: {},
      activeTempIds: [],
      claraMotion: { targetLoopId: null, bubble: '茶歇待机' },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: true,
      isReleaseBeat: false,
      breakTick: 0,
      activeBeatBubbles: breakBeatBubbles,
      strollTick: 0,
      selectedLoopId: 'ALL',
      claraSyncPulse: false,
      taskCountByLoop: new Map(),
      selectedCollaboratorId: null,
      officeModeOverride: 'auto',
      isActiveHandoff: false,
      hasCustomHandoffExchange: false,
    });
    expect(automatedChars3D.find((c) => c.id === CLARA_LOOP_ID)?.bubble).not.toBe(
      '派发：梳理 Q3 路线图',
    );
    expect(automatedChars3D.find((c) => c.id === 'yEfP99g5IZw')?.bubble).not.toBe(
      '收到，马上跟进处理',
    );
    expect(automatedChars3D.find((c) => c.id === 'temp-dev-engineer')?.bubble).not.toBe(
      '收到，马上跟进处理',
    );

    const customChars3D = buildCharacters3D({
      loopById,
      stage: 'deploy_release',
      roles: {},
      activeTempIds: [],
      claraMotion: { targetLoopId: null, bubble: '茶歇待机' },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: true,
      isReleaseBeat: false,
      breakTick: 0,
      activeBeatBubbles: breakBeatBubbles,
      strollTick: 0,
      selectedLoopId: 'ALL',
      claraSyncPulse: false,
      taskCountByLoop: new Map(),
      selectedCollaboratorId: null,
      officeModeOverride: 'auto',
      isActiveHandoff: false,
      hasCustomHandoffExchange: true,
    });
    expect(customChars3D.find((c) => c.id === CLARA_LOOP_ID)?.bubble).toBe(
      '派发：梳理 Q3 路线图',
    );
    expect(customChars3D.find((c) => c.id === 'yEfP99g5IZw')?.bubble).toBe(
      '收到，马上跟进处理',
    );
    expect(customChars3D.find((c) => c.id === 'temp-dev-engineer')?.bubble).toBe(
      '收到，马上跟进处理',
    );

    // 2) 2D VirtualOfficeStage: confirming Clara dispatch while in settled break mode
    //    renders sender + receiver bubbles and auto-dismisses after EXCHANGE_TOTAL_DURATION_MS.
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('http://localhost:11434/v1/chat/completions')) {
          return Promise.resolve(
            makeSseResponse([
              'data: {"choices":[{"delta":{"content":"已准备派发给产品经理。"}}]}\n\n',
              'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_pm_break","function":{"name":"dispatch_task","arguments":"{\\"targetRole\\":\\"产品经理\\",\\"title\\":\\"梳理 Q3 路线图\\",\\"summary\\":\\"对齐核心体验优先级\\",\\"priority\\":\\"P1\\"}"}}]}}]}\n\n',
              'data: [DONE]\n\n',
            ]),
          );
        }
        return Promise.reject(new Error('offline in unit test'));
      }),
    );

    const idleBreakWorkflow = makeWorkflowFixture({
      stage: 'deploy_release',
      stageIndex: 6,
      lifecyclePhase: 'idle',
      stageLabel: '茶歇待机',
      activeDepartment: '全员茶歇待机',
      activeRoles: [],
    });

    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        tasks={SEED_TASKS}
        workflow={idleBreakWorkflow}
        selectedLoopId={CLARA_LOOP_ID}
        selectedCollaboratorId={null}
        metrics={computeOverviewMetrics(SEED_LOOPS, SEED_TASKS)}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map()}
        activePrNumber={null}
        activePrCiLabel="CI 通过"
        activePrCiTone="emerald"
        githubActionsSummary="自动流水线正常"
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={vi.fn()}
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
      />,
    );

    const claraDrawer = screen.getByTestId('office-character-drawer');
    await user.type(
      within(claraDrawer).getByTestId('clara-llm-chat-input'),
      '让产品经理梳理 Q3 路线图',
    );
    await user.click(within(claraDrawer).getByTestId('clara-llm-send-btn'));

    const dispatchCard = await within(claraDrawer).findByTestId('clara-llm-dispatch-card');

    vi.useFakeTimers();
    try {
      await act(async () => {
        within(dispatchCard).getByTestId('clara-llm-dispatch-confirm-btn').click();
        await Promise.resolve();
      });

      expect(
        screen.getByTestId(`office-character-bubble-${CLARA_LOOP_ID}`),
      ).toHaveTextContent('派发：梳理 Q3 路线图');

      await act(async () => {
        vi.advanceTimersByTime(RECEIVER_BEAT_DELAY_MS);
      });
      expect(
        screen.getByTestId('office-character-bubble-yEfP99g5IZw'),
      ).toHaveTextContent('收到，马上跟进处理');

      await act(async () => {
        vi.advanceTimersByTime(EXCHANGE_TOTAL_DURATION_MS);
      });
      expect(
        screen.getByTestId(`office-character-bubble-${CLARA_LOOP_ID}`),
      ).not.toHaveTextContent('派发：梳理 Q3 路线图');
    } finally {
      vi.useRealTimers();
    }
  });

  it('slices trailing user turn on regenerateLastClaraReply so no consecutive user messages are sent and memory extraction is not re-triggered', async () => {
    resetClaraChatOnConfigClear();
    const sentPayloads: Array<Array<{ role: string; content: string }>> = [];
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentPayloads.push(body.messages);
      return Promise.resolve(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"好的，我会保持简短回答。"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      );
    });

    const config = {
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    };
    const snapshot = {
      workflow: makeWorkflowFixture(),
      tasks: SEED_TASKS,
    };

    await sendClaraChatMessage({
      config,
      text: '请记住以后回答尽量简短',
      snapshot,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(loadClaraMemoryBook().length).toBeGreaterThan(0);
    expect(getClaraChatStoreSnapshot().memoryNotice).toContain('记忆本');

    await regenerateLastClaraReply({
      config,
      snapshot,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(sentPayloads).toHaveLength(2);
    const retryMessages = sentPayloads[1];
    // Verify no consecutive role: 'user' messages exist in the retry payload
    for (let i = 1; i < retryMessages.length; i += 1) {
      expect(
        retryMessages[i - 1].role === 'user' && retryMessages[i].role === 'user',
      ).toBe(false);
    }
    const userTurnsInRetry = retryMessages.filter((m) => m.role === 'user');
    expect(userTurnsInRetry).toHaveLength(1);
    expect(userTurnsInRetry[0].content).toBe('请记住以后回答尽量简短');
    // Retry must not re-trigger memory capture notice
    expect(getClaraChatStoreSnapshot().memoryNotice).toBe('');
  });

  it('clears isStreaming on partial assistant reply after mid-stream error and unlocks copy and regenerate buttons', async () => {
    resetClaraChatOnConfigClear();
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    const encoder = new TextEncoder();
    const fetchMock = vi.fn(() => {
      let sentFirst = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (!sentFirst) {
            sentFirst = true;
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"先同步一半进度"}}]}\n\n'),
            );
          } else {
            controller.error(new Error('Stream connection reset'));
          }
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
      />,
    );

    await user.type(screen.getByTestId('clara-llm-chat-input'), '汇报当前状态');
    await user.click(screen.getByTestId('clara-llm-send-btn'));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Stream connection reset');
    });

    // Partial assistant reply is preserved with isStreaming === false
    const snap = getClaraChatStoreSnapshot();
    const partialMsg = snap.messages.find((m) => m.role === 'assistant');
    expect(partialMsg?.content).toBe('先同步一半进度');
    expect(partialMsg?.isStreaming).toBe(false);

    // Blinking stream cursor is gone and copy + regenerate controls are rendered
    expect(document.querySelector('.clara-llm-stream-cursor')).toBeNull();
    expect(screen.getByTestId('clara-llm-copy-btn')).toBeInTheDocument();
    expect(screen.getByTestId('clara-llm-regenerate-btn')).toBeInTheDocument();
  });
});
