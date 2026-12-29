import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { configureClaraLlmPilotImporterForTest } from '../components/ClaraLlmPilotLoader';
import { ClaraLlmPilotPanel } from '../components/ClaraLlmPilotPanel';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { CLARA_LOOP_ID } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  confirmClaraDispatchCard,
  getClaraChatStoreSnapshot,
  resetClaraChatOnConfigClear,
  sendClaraChatMessage,
  syncClaraChatStoreFromStorage,
} from '../services/claraChatStore';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  CLARA_DISPATCH_TASK_TOOL,
  buildClaraSystemPrompt,
  parseDispatchIntentFromPayload,
  resetClaraToolCapabilityCacheForTests,
  saveClaraLlmConfig,
  streamClaraChatCompletion,
} from '../services/claraLlm';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import { allowConsoleErrorsInCurrentTest } from '../test/setup';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import { deriveLiveTasksFromGitHubAndWorkflow } from '../utils/liveTasks';
import { computeOverviewMetrics } from '../utils/metrics';

function makeWorkflowFixture(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    ...DEFAULT_WORKFLOW_STATE,
    lifecyclePhase: DEFAULT_WORKFLOW_STATE.lifecyclePhase ?? 'idle',
    stageLabel: DEFAULT_WORKFLOW_STATE.stageLabel ?? '待命',
    activeDepartment: DEFAULT_WORKFLOW_STATE.activeDepartment ?? '总控统筹',
    activeOwners: DEFAULT_WORKFLOW_STATE.activeOwners ?? [],
    activeTaskSummary: DEFAULT_WORKFLOW_STATE.activeTaskSummary ?? '',
    lastSyncedAt: DEFAULT_WORKFLOW_STATE.lastSyncedAt ?? DEFAULT_WORKFLOW_STATE.updatedAt,
    ciStatus: DEFAULT_WORKFLOW_STATE.ciStatus ?? 'idle',
    stageIndex: 0,
    mode: 'live_github',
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

describe('Q-02 Batch: Web Dispatch, Clara Context, LLM Transport & Lazy Recovery', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetClaraChatOnConfigClear();
    resetClaraToolCapabilityCacheForTests();
    configureClaraLlmPilotImporterForTest();
  });

  afterEach(() => {
    configureClaraLlmPilotImporterForTest();
    resetClaraToolCapabilityCacheForTests();
    vi.restoreAllMocks();
  });

  it('renders pre-PR banner in ActiveSprintCard with intake labels when stage is intake_translate and prNumber is null', () => {
    const loopMap = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));
    const intakeWorkflow = makeWorkflowFixture({
      requirementId: 'ISSUE #412',
      requirementTitle: '#412 优化 3D 办公室性能',
      stage: 'intake_translate',
      lifecyclePhase: 'intake',
      stageLabel: '',
      activeDepartment: '总控统筹 · 产品规划部',
      activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw'],
      activeOwners: [
        {
          loopId: 'nOMWV1Hacco',
          name: 'Clara',
          department: '总控统筹',
          roleTitle: '总控经理',
        },
      ],
      broadcast: 'Clara 已接单转译 · Web 任务派发 #412',
      prNumber: null,
      source: 'live_github',
      signalMeta: {
        issueNumber: 99,
        task: '#412 优化 3D 办公室性能',
        summary: 'Web 任务派发 #412',
        ttlMinutes: 45,
        expiresAt: new Date(Date.now() + 45 * 60_000).toISOString(),
      },
    });

    render(
      <ActiveSprintCard
        tasks={[]}
        totalCount={0}
        sprintProgress={0}
        loopMap={loopMap}
        activePrTaskId={null}
        githubSource="live"
        workflow={intakeWorkflow}
        filters={{
          loopId: 'ALL',
          roleGroup: 'ALL',
          stage: 'ALL',
          priority: 'ALL',
          search: '',
        }}
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
        onResetDemoData={vi.fn()}
      />,
    );

    const banner = screen.getByTestId('sprint-pre-pr-active-row');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent('正在接单转译中');
    expect(banner).toHaveTextContent('需求接单转译');
    expect(banner).toHaveTextContent('#412 优化 3D 办公室性能');
  });

  it('deduplicates overlapping pre-PR signalTask and roles.clara roleTask referencing the same dispatched issue', () => {
    const nowIso = new Date().toISOString();
    const workflow = makeWorkflowFixture({
      requirementId: 'ISSUE #99',
      requirementTitle: '#412 修复相机抖动',
      stage: 'intake_translate',
      lifecyclePhase: 'intake',
      prNumber: null,
      source: 'live_github',
      updatedAt: nowIso,
      signalMeta: {
        issueNumber: 99,
        task: '#412 修复相机抖动',
        summary: 'Web 任务派发 #412',
        ttlMinutes: 45,
        expiresAt: new Date(Date.now() + 45 * 60_000).toISOString(),
      },
      roles: {
        clara: {
          roleId: 'clara',
          stage: 'accepted',
          stageLabel: '已接单',
          taskId: 'ISSUE #412',
          taskTitle: '修复相机抖动',
          progress: 15,
          statusText: '已接收 Web 派发任务 #412',
          updatedAt: nowIso,
          ttlMinutes: 30,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        },
      },
    });

    const derived = deriveLiveTasksFromGitHubAndWorkflow({
      githubSnapshot: {
        ...DEMO_GITHUB_SNAPSHOT,
        pulls: [],
        workflowRuns: [],
        latestCommit: null,
      },
      workflow,
    });

    expect(derived).toHaveLength(1);
    expect(derived[0].title).toContain('修复相机抖动');
  });

  it('builds truthful Clara system prompt (pending gateway, no duplicate drafts, recentCommit, gateway.loops) and preserves P3 priority', () => {
    expect(CLARA_DISPATCH_TASK_TOOL.function.parameters.properties.priority.enum).toContain('P3');

    const parsedP3 = parseDispatchIntentFromPayload({
      targetRole: '产品经理',
      title: '补充低优文档',
      summary: '整理季度复盘模板',
      priority: 'P3',
    });
    expect(parsedP3?.priority).toBe('P3');

    const localDraft: KanbanTask = {
      id: 'DRAFT-LOCAL-1',
      title: '本地草稿任务（不应重复出现在活跃冲刺）',
      description: '草稿描述',
      stage: 'discovery',
      priority: 'P2',
      altitude: 'MEDIUM',
      loopId: 'yEfP99g5IZw',
      insightSummary: '本地草稿',
      progress: 10,
      updatedAt: '刚刚',
      isLocalDraft: true,
    };
    const liveTask: KanbanTask = {
      ...SEED_TASKS[0],
      id: 'PR-301',
      title: '真实冲刺任务',
      isLocalDraft: false,
    };

    const promptNoGateway = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture({
          gateway: null,
          recentCommit: {
            shortSha: '1603553',
            message: 'fix: harden edge cache',
            author: 'clara-bot',
            date: new Date().toISOString(),
          },
        }),
        tasks: [liveTask, localDraft],
        recentLocalDrafts: [localDraft],
      },
      { showGithubUi: false },
    );

    expect(promptNoGateway).toContain('暂无实时遥测数据');
    expect(promptNoGateway).not.toContain('正常巡检中（0 阻断告警）');
    expect(promptNoGateway).toContain('最近提交：1603553');
    // Local draft appears once in recentLocalDrafts section, NOT in activeSprintLines
    const draftOccurrences = promptNoGateway.split('本地草稿任务（不应重复出现在活跃冲刺）').length - 1;
    expect(draftOccurrences).toBe(1);

    const promptWithLoops = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture({
          gateway: {
            wcag: { status: 'pass', complianceRate: 98.5 },
            security: { status: 'pass', blockingAlerts: 0 },
            loops: {
              performance: { status: 'pass', value: '60 FPS' },
            },
            updatedAt: new Date().toISOString(),
          },
        }),
        tasks: [liveTask],
      },
      { showGithubUi: false },
    );
    expect(promptWithLoops).toContain('60 FPS');
    expect(promptWithLoops).toContain('专项门禁');
  });

  it('removes DRAFT-LLM on HTTP 201, clears token on HTTP 401, and reports failure text on 403/503/network errors in Clara dispatch', async () => {
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    const cases: Array<{
      name: string;
      dispatchResponse: () => Promise<Response>;
      expectRemoveDraft: boolean;
      expectTokenCleared: boolean;
      expectedNoteSubstring: string;
    }> = [
      {
        name: 'HTTP 201',
        dispatchResponse: () =>
          Promise.resolve(
            new Response(JSON.stringify({ ok: true, issueNumber: 510 }), {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            }),
          ),
        expectRemoveDraft: true,
        expectTokenCleared: false,
        expectedNoteSubstring: '任务 #510',
      },
      {
        name: 'HTTP 401',
        dispatchResponse: () =>
          Promise.resolve(new Response('Unauthorized', { status: 401 })),
        expectRemoveDraft: false,
        expectTokenCleared: true,
        expectedNoteSubstring: 'HTTP 401',
      },
      {
        name: 'HTTP 403',
        dispatchResponse: () =>
          Promise.resolve(new Response('Forbidden', { status: 403 })),
        expectRemoveDraft: false,
        expectTokenCleared: false,
        expectedNoteSubstring: 'HTTP 403',
      },
      {
        name: 'HTTP 503',
        dispatchResponse: () =>
          Promise.resolve(new Response('Unavailable', { status: 503 })),
        expectRemoveDraft: false,
        expectTokenCleared: false,
        expectedNoteSubstring: 'HTTP 503',
      },
      {
        name: 'network error',
        dispatchResponse: () => Promise.reject(new Error('network down')),
        expectRemoveDraft: false,
        expectTokenCleared: false,
        expectedNoteSubstring: '网络异常',
      },
    ];

    for (const tc of cases) {
      resetClaraChatOnConfigClear();
      window.sessionStorage.setItem('sloop_dispatch_token_v1', 'secret-token');
      const onCreateLocalDraft = vi.fn();
      const onRemoveLocalDraft = vi.fn();
      const onTaskDispatched = vi.fn();

      vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url.startsWith('http://localhost:11434/v1/chat/completions')) {
            return Promise.resolve(
              makeSseResponse([
                'data: {"choices":[{"delta":{"content":"准备派发。"}}]}\n\n',
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"dispatch_task","arguments":"{\\"targetRole\\":\\"产品经理\\",\\"title\\":\\"验证派发状态\\",\\"summary\\":\\"测试摘要\\",\\"priority\\":\\"P1\\"}"}}]}}]}\n\n',
                'data: [DONE]\n\n',
              ]),
            );
          }
          if (url === '/api/workflow/dispatch') {
            return tc.dispatchResponse();
          }
          return Promise.reject(new Error('unexpected fetch'));
        }),
      );

      const { unmount } = render(
        <VirtualOfficeStage
          loops={SEED_LOOPS}
          tasks={SEED_TASKS}
          workflow={makeWorkflowFixture()}
          selectedLoopId={CLARA_LOOP_ID}
          selectedCollaboratorId={null}
          metrics={computeOverviewMetrics(SEED_LOOPS, SEED_TASKS)}
          isReplaying={false}
          hasManualOverride={false}
          taskCountByLoop={new Map()}
          activePrNumber={null}
          activePrCiLabel="CI 通过"
          activePrCiTone="emerald"
          githubActionsSummary="正常"
          onSelectLoop={vi.fn()}
          onSelectCollaborator={vi.fn()}
          onClearSelection={vi.fn()}
          onToggleReplay={vi.fn()}
          onSelectStage={vi.fn()}
          onClearStageOverride={vi.fn()}
          onCreateLocalDraft={onCreateLocalDraft}
          onRemoveLocalDraft={onRemoveLocalDraft}
          onTaskDispatched={onTaskDispatched}
          enableRemoteDispatch={true}
        />,
      );

      const drawer = screen.getByTestId('office-character-drawer');
      const input = await within(drawer).findByTestId('clara-llm-chat-input');
      await user.type(input, `派发测试 ${tc.name}`);
      await user.click(within(drawer).getByTestId('clara-llm-send-btn'));

      const card = await within(drawer).findByTestId('clara-llm-dispatch-card');
      await user.click(within(card).getByTestId('clara-llm-dispatch-confirm-btn'));

      await waitFor(() => {
        expect(within(drawer).getByTestId('clara-llm-dispatch-confirmed')).toHaveTextContent(
          tc.expectedNoteSubstring,
        );
      });

      expect(onCreateLocalDraft).toHaveBeenCalledTimes(1);
      if (tc.expectRemoveDraft) {
        expect(onRemoveLocalDraft).toHaveBeenCalledTimes(1);
        expect(onTaskDispatched).toHaveBeenCalledTimes(1);
      } else {
        expect(onRemoveLocalDraft).not.toHaveBeenCalled();
      }
      if (tc.expectTokenCleared) {
        expect(window.sessionStorage.getItem('sloop_dispatch_token_v1')).toBeNull();
      } else {
        expect(window.sessionStorage.getItem('sloop_dispatch_token_v1')).toBe('secret-token');
      }

      unmount();
    }
  });

  it('retries without tools on HTTP 400/422, caches non-tool-capable endpoint+model, handles timeouts with reader.cancel, and guards invalid JSON fallback', async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    const toolFallbackFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      sentBodies.push(body);
      if (body.tools) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'tools not supported' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"无工具模式回复成功"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      );
    });

    const config = {
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3-no-tools',
      apiKey: '',
    };

    const first = await streamClaraChatCompletion({
      config,
      messages: [{ role: 'user', content: '你好' }],
      fetchImpl: toolFallbackFetch as unknown as typeof fetch,
    });
    expect(first.displayText).toBe('无工具模式回复成功');
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0].tools).toBeDefined();
    expect(sentBodies[1].tools).toBeUndefined();

    // Second turn reuses cached non-tool-capable state directly without sending tools
    const second = await streamClaraChatCompletion({
      config,
      messages: [{ role: 'user', content: '再问一次' }],
      fetchImpl: toolFallbackFetch as unknown as typeof fetch,
    });
    expect(second.displayText).toBe('无工具模式回复成功');
    expect(sentBodies).toHaveLength(3);
    expect(sentBodies[2].tools).toBeUndefined();

    // Non-streaming JSON fallback with invalid JSON throws formatted Clara error instead of raw SyntaxError
    const badJsonFetch = vi.fn(() =>
      Promise.resolve(
        new Response('{not-valid-json', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(
      streamClaraChatCompletion({
        config,
        messages: [{ role: 'user', content: 'test json' }],
        fetchImpl: badJsonFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/无法解析的 JSON/);

    // Idle SSE stream timeout aborts, calls reader.cancel(), and throws localized timeout error
    const cancelSpy = vi.fn(() => Promise.resolve());
    const stalledReader = {
      read: vi.fn(() => new Promise<ReadableStreamReadResult<Uint8Array>>(() => {})),
      cancel: cancelSpy,
      releaseLock: vi.fn(),
    };
    const stalledFetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'text/event-stream' }),
        body: { getReader: () => stalledReader },
      } as unknown as Response),
    );

    await expect(
      streamClaraChatCompletion({
        config,
        messages: [{ role: 'user', content: 'stall test' }],
        fetchImpl: stalledFetch as unknown as typeof fetch,
        idleTimeoutMs: 30,
      }),
    ).rejects.toThrow(/无响应|超时/);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(stalledReader.releaseLock).toHaveBeenCalledTimes(1);
  });

  it('aborts stale testClaraLlmConnection calls when starting a second test or unmounting ClaraLlmPilotPanel', async () => {
    const user = userEvent.setup();
    const signals: AbortSignal[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.signal) {
          signals.push(init.signal);
        }
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }),
    );

    const { unmount } = render(
      <ClaraLlmPilotPanel
        workflow={makeWorkflowFixture()}
        tasks={SEED_TASKS}
        openSettingsInitially={true}
      />,
    );

    await user.type(screen.getByTestId('clara-llm-base-url-input'), 'http://localhost:11434/v1');
    await user.type(screen.getByTestId('clara-llm-model-input'), 'qwen2.5');
    await user.click(screen.getByTestId('clara-llm-test-connection-btn'));

    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Editing credentials aborts the in-flight connection test
    await user.type(screen.getByTestId('clara-llm-model-input'), '-v2');
    expect(signals[0].aborted).toBe(true);

    // Starting another test and unmounting aborts it cleanly without stale state updates
    await user.click(screen.getByTestId('clara-llm-test-connection-btn'));
    expect(signals).toHaveLength(2);
    expect(signals[1].aborted).toBe(false);

    unmount();
    expect(signals[1].aborted).toBe(true);
  });

  it('preserves in-flight dispatching cards during syncClaraChatStoreFromStorage without persisting dispatching to localStorage', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        makeSseResponse([
          'data: {"choices":[{"delta":{"content":"准备派发。"}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_inflight","function":{"name":"dispatch_task","arguments":"{\\"targetRole\\":\\"产品经理\\",\\"title\\":\\"防重复派发\\",\\"summary\\":\\"切换 tab 不重置\\",\\"priority\\":\\"P1\\"}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
    );

    await sendClaraChatMessage({
      config: { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5', apiKey: '' },
      text: '派发防重复任务',
      snapshot: { workflow: makeWorkflowFixture(), tasks: SEED_TASKS },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const pendingMsg = getClaraChatStoreSnapshot().messages.find(
      (m) => m.dispatchStatus === 'pending',
    );
    expect(pendingMsg).toBeDefined();

    let resolveDispatch: (() => void) | null = null;
    const inflightPromise = confirmClaraDispatchCard(
      pendingMsg!.id,
      () =>
        new Promise((resolve) => {
          resolveDispatch = () =>
            resolve({ localDraftId: 'DRAFT-1', remoteDispatched: false, note: '已完成' });
        }),
    );

    expect(
      getClaraChatStoreSnapshot().messages.find((m) => m.id === pendingMsg!.id)
        ?.dispatchStatus,
    ).toBe('dispatching');
    // localStorage must NOT persist transient 'dispatching'
    expect(
      window.localStorage.getItem(CLARA_CHAT_HISTORY_STORAGE_KEY) ?? '',
    ).not.toContain('"dispatching"');

    // Simulate panel remount after tab switch
    syncClaraChatStoreFromStorage();
    expect(
      getClaraChatStoreSnapshot().messages.find((m) => m.id === pendingMsg!.id)
        ?.dispatchStatus,
    ).toBe('dispatching');

    resolveDispatch!();
    await inflightPromise;
    expect(
      getClaraChatStoreSnapshot().messages.find((m) => m.id === pendingMsg!.id)
        ?.dispatchStatus,
    ).toBe('confirmed');
  });

  it('renders retryable error fallback when ClaraLlmPilotPanel chunk fails and recovers on retry click', async () => {
    allowConsoleErrorsInCurrentTest();
    const user = userEvent.setup();
    saveClaraLlmConfig({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5',
      apiKey: '',
    });

    let shouldFailChunk = true;
    configureClaraLlmPilotImporterForTest({
      importer: async () => {
        if (shouldFailChunk) {
          throw new Error('Simulated Clara chunk load failure');
        }
        return { default: ClaraLlmPilotPanel };
      },
      retryOptions: { retryDelaysMs: [] },
    });

    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        tasks={SEED_TASKS}
        workflow={makeWorkflowFixture()}
        selectedLoopId={CLARA_LOOP_ID}
        selectedCollaboratorId={null}
        metrics={computeOverviewMetrics(SEED_LOOPS, SEED_TASKS)}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map()}
        activePrNumber={null}
        activePrCiLabel="CI 通过"
        activePrCiTone="emerald"
        githubActionsSummary="正常"
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={vi.fn()}
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
      />,
    );

    const errorFallback = await screen.findByTestId('clara-chat-error-fallback');
    expect(errorFallback).toHaveTextContent('Clara 对话面板加载失败');

    shouldFailChunk = false;
    await user.click(screen.getByTestId('clara-chat-retry-btn'));

    expect(await screen.findByTestId('clara-llm-pilot-section')).toBeInTheDocument();
  });
});
