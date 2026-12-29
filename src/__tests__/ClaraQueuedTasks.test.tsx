import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  onRequestGet as workflowOnRequestGet,
  onRequestPost as workflowOnRequestPost,
  resetWorkflowEdgeCachesForTests,
  WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from '../../functions/api/workflow';
import { onRequestPost as mcpOnRequestPost } from '../../functions/api/mcp';
import {
  MAX_QUEUED_TASKS,
  deriveCoreWorkflowFromGitHub,
  normalizeQueuedTasks,
} from '../../shared/workflowEngine';
import { VirtualOfficeStage, buildCharacters3D } from '../components/VirtualOfficeStage';
import { CLARA_LOOP_ID } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import { buildClaraSystemPrompt } from '../services/claraLlm';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { computeOverviewMetrics } from '../utils/metrics';
import type { ResolvedWorkflowState } from '../types/workflow';

const TEST_SECRET = 'queued-tasks-test-secret-2026';
const TEST_GITHUB_TOKEN = 'ghp_queued_tasks_test_token';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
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
    lastSyncedAt: '2026-12-27T10:00:00.000Z',
    ciStatus: 'passing',
    requirementTitle: '优化 AI Office 3D 渲染',
    activeRoles: [CLARA_LOOP_ID, 'bJ12_be9kYk'],
    queuedTasks: [],
    ...overrides,
  };
}

function createWorkflowContext(
  method: 'GET' | 'POST',
  body?: unknown,
  authHeader?: string,
): WorkflowPagesContext<WorkflowEnv> {
  const headers: Record<string, string> = {};
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  if (authHeader) {
    headers.Authorization = authHeader;
  }
  return {
    request: new Request('https://sloop-4tt.pages.dev/api/workflow', {
      method,
      headers,
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
    }),
    env: {
      WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
      GITHUB_TOKEN: TEST_GITHUB_TOKEN,
    },
    waitUntil: vi.fn(),
  };
}

describe('Shared queuedTasks normalization & privacy sanitization', () => {
  it('normalizes fields, supports owner alias, maps 保安 to security, defaults priority/status, and bounds to max 12 items', () => {
    const raw = [
      {
        id: 'Q-1',
        title: '完成入口门禁巡检 https://github.com/Clara-rgb-bit/sloop/pull/182',
        owner: '保安',
        priority: 'p0',
        status: 'NEXT',
      },
      {
        id: 'tasks/secret-999',
        title: '整理排期（Clara-rgb-bit/sloop · tasks/abc-123 · intakes/xyz-456）',
        role: 'dev-lead',
      },
      {
        // Only raw GitHub URL -> stripped to empty -> rejected
        title: 'https://github.com/Clara-rgb-bit/sloop/issues/99',
        role: 'pm',
      },
      ...Array.from({ length: 15 }, (_, idx) => ({
        title: `排期任务 ${idx + 3}`,
        role: 'artist',
        priority: 'P3',
        status: 'scheduled',
      })),
    ];

    const normalized = normalizeQueuedTasks(raw);
    expect(normalized).toHaveLength(MAX_QUEUED_TASKS);
    expect(normalized[0]).toEqual({
      id: 'Q-1',
      title: '完成入口门禁巡检',
      role: 'security',
      priority: 'P0',
      status: 'next',
    });
    expect(normalized[1]).toEqual({
      title: '整理排期',
      role: 'dev-lead',
      priority: 'P2',
      status: 'queued',
    });
    // Sensitive strings never survive normalization
    const serialized = JSON.stringify(normalized);
    expect(serialized).not.toContain('github.com');
    expect(serialized).not.toContain('Clara-rgb-bit/sloop');
    expect(serialized).not.toContain('tasks/');
    expect(serialized).not.toContain('intakes/');
    expect(serialized).not.toContain('保安');
  });

  it('defaults queuedTasks to [] in deriveCoreWorkflowFromGitHub and deriveLiveWorkflowState', () => {
    const derived = deriveCoreWorkflowFromGitHub({
      pulls: [
        {
          number: 201,
          title: '优化 3D 渲染管线',
          state: 'OPEN',
          isDraft: false,
          branch: 'feat/render',
          updatedAt: '2026-12-27T09:00:00Z',
        },
      ],
      runs: [],
      recentCommit: null,
      syncedAtIso: '2026-12-27T09:05:00Z',
    });

    expect(derived.kind).toBe('derived');
    if (derived.kind === 'derived') {
      expect(derived.payload.queuedTasks).toEqual([]);
    }

    const liveState = deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: [],
      workflowRuns: [],
      fallbackState: {
        ...DEFAULT_WORKFLOW_STATE,
        queuedTasks: undefined,
      },
    });
    expect(liveState.queuedTasks).toEqual([]);
  });
});

describe('Workflow API & MCP push_workflow_signal queuedTasks support', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetWorkflowEdgeCachesForTests();
  });

  it('persists scheduledQueue alias via POST /api/workflow, escapes backticks, and returns queuedTasks on GET /api/workflow', async () => {
    let persistedIssueBody = '';
    const nowIso = new Date().toISOString();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();

        if (method === 'GET' && url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          if (persistedIssueBody) {
            return jsonResponse([
              {
                number: 77,
                title: '[workflow-signal] Clara Scheduled Queue Sync',
                body: persistedIssueBody,
                state: 'open',
                updated_at: nowIso,
                created_at: nowIso,
                comments: 0,
                labels: [{ name: 'workflow-signal' }],
                user: { login: 'Clara-rgb-bit' },
                author_association: 'OWNER',
              },
            ]);
          }
          return jsonResponse([]);
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return jsonResponse([]);
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return jsonResponse([]);
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_PULLS_URL) {
          return jsonResponse([]);
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_RUNS_URL) {
          return jsonResponse({ workflow_runs: [] });
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_COMMITS_URL) {
          return jsonResponse([]);
        }
        if (method === 'POST' && url.endsWith('/issues')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { body?: string };
          persistedIssueBody = parsed.body ?? '';
          return jsonResponse({ number: 77 }, 201);
        }
        if (method === 'PUT' && url.endsWith('/issues/77/lock')) {
          return new Response(null, { status: 204 });
        }
        return jsonResponse({});
      }),
    );

    const postRes = await workflowOnRequestPost(
      createWorkflowContext(
        'POST',
        {
          stage: 'intake_translate',
          task: '排期同步测试',
          scheduledQueue: [
            {
              title: '打磨 3D 灯光 ```inject``` https://github.com/Clara-rgb-bit/sloop/pull/1',
              owner: '美工',
              priority: 'P1',
              status: 'scheduled',
            },
            {
              title: '入口安全门禁核查 tasks/internal-42',
              owner: '保安',
              priority: 'P0',
            },
          ],
        },
        `Bearer ${TEST_SECRET}`,
      ),
    );

    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      signal: { queuedTasks?: Array<{ title: string; role?: string; priority: string; status: string }> };
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.signal.queuedTasks).toEqual([
      {
        title: '打磨 3D 灯光 inject',
        role: 'artist',
        priority: 'P1',
        status: 'scheduled',
      },
      {
        title: '入口安全门禁核查',
        role: 'security',
        priority: 'P0',
        status: 'queued',
      },
    ]);
    expect(persistedIssueBody).not.toContain('github.com');
    expect(persistedIssueBody).not.toContain('tasks/internal-42');

    // Now verify GET /api/workflow returns normalized queuedTasks
    const getRes = await workflowOnRequestGet(createWorkflowContext('GET'));
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      queuedTasks: Array<{ title: string; role?: string; priority: string; status: string }>;
    };
    expect(getJson.queuedTasks).toEqual([
      {
        title: '打磨 3D 灯光 inject',
        role: 'artist',
        priority: 'P1',
        status: 'scheduled',
      },
      {
        title: '入口安全门禁核查',
        role: 'security',
        priority: 'P0',
        status: 'queued',
      },
    ]);
  });

  it('expires queuedTasks when signal TTL has elapsed and exposes queuedTasks/scheduledQueue in MCP tools/list', async () => {
    const expiredIso = new Date(Date.now() - 90 * 60_000).toISOString();
    const expiredBody = [
      '```json',
      JSON.stringify({
        stage: 'intake_translate',
        updatedAt: expiredIso,
        ttlMinutes: 15,
        queuedTasks: [{ title: '已过期的排期任务', role: 'pm', priority: 'P1' }],
      }),
      '```',
    ].join('\n');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return jsonResponse([
            {
              number: 88,
              title: '[workflow-signal] Expired Queue',
              body: expiredBody,
              state: 'open',
              updated_at: expiredIso,
              created_at: expiredIso,
              comments: 0,
              labels: [{ name: 'workflow-signal' }],
              user: { login: 'Clara-rgb-bit' },
              author_association: 'OWNER',
            },
          ]);
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return jsonResponse([]);
        if (url === WORKFLOW_GITHUB_RUNS_URL) return jsonResponse({ workflow_runs: [] });
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return jsonResponse([]);
        return jsonResponse([]);
      }),
    );

    const getRes = await workflowOnRequestGet(createWorkflowContext('GET'));
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { queuedTasks: unknown[] };
    expect(getJson.queuedTasks).toEqual([]);

    // Verify MCP tools/list advertises queuedTasks and scheduledQueue on push_workflow_signal
    const mcpListRes = await mcpOnRequestPost({
      request: new Request('https://sloop-4tt.pages.dev/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_SECRET}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
        }),
      }),
      env: {
        WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
        GITHUB_TOKEN: TEST_GITHUB_TOKEN,
      },
      waitUntil: vi.fn(),
    });

    const mcpListJson = (await mcpListRes.json()) as {
      result: {
        tools: Array<{
          name: string;
          inputSchema: { properties: Record<string, unknown> };
        }>;
      };
    };
    const pushTool = mcpListJson.result.tools.find(
      (t) => t.name === 'push_workflow_signal',
    );
    expect(pushTool).toBeDefined();
    expect(pushTool?.inputSchema.properties).toHaveProperty('queuedTasks');
    expect(pushTool?.inputSchema.properties).toHaveProperty('scheduledQueue');
  });

  it('handles MCP push_workflow_signal queuedTasks, preserves queue when omitted, clears on [], and resists prototype pollution', async () => {
    let persistedIssueBody = '';
    const nowIso = new Date().toISOString();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();

        if (method === 'GET' && url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return jsonResponse(
            persistedIssueBody
              ? [
                  {
                    number: 91,
                    title: '[workflow-signal] Queue Test',
                    body: persistedIssueBody,
                    state: 'open',
                    updated_at: nowIso,
                    created_at: nowIso,
                    comments: 0,
                    labels: [{ name: 'workflow-signal' }],
                    user: { login: 'Clara-rgb-bit' },
                    author_association: 'OWNER',
                  },
                ]
              : [],
          );
        }
        if (
          method === 'GET' &&
          (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL ||
            url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL)
        ) {
          return jsonResponse([]);
        }
        if (method === 'POST' && url.endsWith('/issues')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { body?: string };
          persistedIssueBody = parsed.body ?? '';
          return jsonResponse({ number: 91 }, 201);
        }
        if (method === 'PATCH' && url.endsWith('/issues/91')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { body?: string };
          persistedIssueBody = parsed.body ?? '';
          return jsonResponse({ number: 91 }, 200);
        }
        if (method === 'PUT' && url.endsWith('/issues/91/lock')) {
          return new Response(null, { status: 204 });
        }
        return jsonResponse({});
      }),
    );

    const callPush = async (args: Record<string, unknown>) => {
      const res = await mcpOnRequestPost({
        request: new Request('https://sloop-4tt.pages.dev/api/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${TEST_SECRET}`,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'push_workflow_signal',
              arguments: args,
            },
          }),
        }),
        env: {
          WORKFLOW_SIGNAL_SECRET: TEST_SECRET,
          GITHUB_TOKEN: TEST_GITHUB_TOKEN,
        },
        waitUntil: vi.fn(),
      });
      const json = (await res.json()) as {
        result: { isError: boolean; content: Array<{ text: string }> };
      };
      return {
        isError: json.result.isError,
        payload: JSON.parse(json.result.content[0].text) as {
          ok: boolean;
          signal?: { queuedTasks?: Array<{ title: string; role?: string; priority: string }> };
        },
      };
    };

    // 1. Push queuedTasks via MCP including prototype-pollution attempt
    const pollutedItem = JSON.parse(
      '{"title":"巡检排期","role":"__proto__","__proto__":{"polluted":true},"priority":"P1"}',
    ) as Record<string, unknown>;
    const first = await callPush({
      queuedTasks: [pollutedItem],
    });
    expect(first.isError).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(first.payload.signal?.queuedTasks).toEqual([
      {
        title: '巡检排期',
        priority: 'P1',
        status: 'queued',
      },
    ]);

    // 2. Backwards-compatible update without queuedTasks preserves existing queue
    const second = await callPush({
      stage: 'pm_analysis',
      summary: '需求拆解中',
    });
    expect(second.isError).toBe(false);
    expect(second.payload.signal?.queuedTasks).toEqual([
      {
        title: '巡检排期',
        priority: 'P1',
        status: 'queued',
      },
    ]);

    // 3. Explicit empty array clears queuedTasks (serializing [] tombstone)
    const third = await callPush({
      queuedTasks: [],
    });
    expect(third.isError).toBe(false);
    expect(third.payload.signal?.queuedTasks).toEqual([]);
  });
});

describe('Clara Drawer UI, 3D Overhead Bubble, and BYOK LLM Context', () => {
  const loopById = new Map(SEED_LOOPS.map((l) => [l.id, l]));

  it('renders 「排期任务队列」 only in Clara drawer with ordered items and hides sensitive strings', () => {
    const workflow = makeWorkflowFixture({
      queuedTasks: [
        {
          id: 'q-1',
          title: '优化首页加载性能 https://github.com/Clara-rgb-bit/sloop/pull/5',
          role: 'perf',
          priority: 'P0',
          status: 'next',
        },
        {
          id: 'q-2',
          title: '入口安全门禁核验 tasks/session-123',
          role: 'security',
          priority: 'P1',
          status: 'queued',
        },
      ],
    });

    const baseStageProps = {
      loops: SEED_LOOPS,
      tasks: SEED_TASKS,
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

    const { rerender } = render(
      <VirtualOfficeStage
        {...baseStageProps}
        workflow={workflow}
        selectedLoopId={CLARA_LOOP_ID}
      />,
    );

    const drawer = screen.getByTestId('office-character-drawer');
    const section = within(drawer).getByTestId('clara-queued-tasks-section');
    expect(section).toHaveTextContent('排期任务队列');
    expect(within(section).getByTestId('clara-queued-tasks-count')).toHaveTextContent('2');

    const items = within(section).getAllByTestId('clara-queued-task-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('#1');
    expect(items[0]).toHaveTextContent('P0');
    expect(items[0]).toHaveTextContent('优化首页加载性能');
    expect(items[0]).toHaveTextContent('疯狂性能专家');

    expect(items[1]).toHaveTextContent('#2');
    expect(items[1]).toHaveTextContent('P1');
    expect(items[1]).toHaveTextContent('入口安全门禁核验');
    expect(items[1]).toHaveTextContent('前台');

    expect(section.textContent).not.toContain('github.com');
    expect(section.textContent).not.toContain('Clara-rgb-bit/sloop');
    expect(section.textContent).not.toContain('tasks/session-123');
    expect(section.textContent).not.toContain('保安');

    // Empty state on Clara
    rerender(
      <VirtualOfficeStage
        {...baseStageProps}
        workflow={makeWorkflowFixture({ queuedTasks: [] })}
        selectedLoopId={CLARA_LOOP_ID}
      />,
    );
    expect(screen.getByTestId('clara-queued-tasks-empty')).toHaveTextContent(
      '当前暂无排期任务',
    );

    // Non-Clara role (PM) must NOT render the queued tasks section
    rerender(
      <VirtualOfficeStage
        {...baseStageProps}
        workflow={workflow}
        selectedLoopId="yEfP99g5IZw"
      />,
    );
    expect(screen.queryByTestId('clara-queued-tasks-section')).not.toBeInTheDocument();
  });

  it('shows concise 排期中 N 项 hint in Clara 3D overhead bubble without breaking idle badge rules', () => {
    const baseParams = {
      loopById,
      stage: 'dev_dispatch' as const,
      activeTempIds: [],
      claraMotion: {
        mode: 'patrol' as const,
        position: { x: 50, y: 50 },
        targetLoopId: null,
        targetName: null,
        bubble: '全局巡检同步',
        statusLine: '巡检中',
      },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: false,
      isReleaseBeat: false,
      breakTick: 0,
      activeBeatBubbles: {},
      strollTick: 0,
      selectedLoopId: 'ALL' as const,
      claraSyncPulse: false,
      taskCountByLoop: new Map<string, number>(),
      selectedCollaboratorId: null,
      officeModeOverride: 'auto' as const,
      isActiveHandoff: false,
    };

    // Idle Clara with queued tasks: concise bubble hint, isWorkingRole & isSpeaking stay false (no idle badge)
    const idleChars = buildCharacters3D({
      ...baseParams,
      roles: undefined,
      claraQueuedTaskCount: 3,
    });
    const idleClara = idleChars.find((c) => c.id === CLARA_LOOP_ID);
    expect(idleClara?.bubble).toBe('排期中 3 项');
    expect(idleClara?.isWorkingRole).toBe(false);
    expect(idleClara?.isSpeaking).toBe(false);

    // Working Clara with queued tasks: combines status + progress + queue hint cleanly
    const workingChars = buildCharacters3D({
      ...baseParams,
      roles: {
        clara: {
          roleId: 'clara',
          stage: 'working',
          stageLabel: '派活调度',
          progress: 50,
          statusText: '派活调度中',
          updatedAt: new Date().toISOString(),
          ttlMinutes: 30,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        },
      },
      claraQueuedTaskCount: 2,
    });
    const workingClara = workingChars.find((c) => c.id === CLARA_LOOP_ID);
    expect(workingClara?.bubble).toBe('派活调度 · 50% · 排期中 2 项');
    expect(workingClara?.isWorkingRole).toBe(true);

    // LLM active bubble takes precedence over queue hint
    const llmChars = buildCharacters3D({
      ...baseParams,
      roles: undefined,
      claraQueuedTaskCount: 2,
      claraLlmActivity: { status: 'thinking', bubbleText: 'Clara 正在思考…' },
    });
    const llmClara = llmChars.find((c) => c.id === CLARA_LOOP_ID);
    expect(llmClara?.bubble).toBe('Clara 正在思考…');
  });

  it('injects sanitized queuedTasks into Clara BYOK LLM system prompt context', () => {
    const prompt = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture({
          queuedTasks: [
            {
              title: '上线暗黑看板升级 https://github.com/Clara-rgb-bit/sloop/pull/188',
              role: 'dev-lead',
              priority: 'P1',
              status: 'scheduled',
            },
            {
              title: '巡检前台安全门禁 intakes/abc-77',
              role: '保安',
              priority: 'P0',
              status: 'next',
            },
          ],
        }),
        tasks: SEED_TASKS,
      },
      { showGithubUi: false },
    );

    expect(prompt).toContain('Clara 排期任务队列（共 2 项）');
    expect(prompt).toContain('1. [P1] 上线暗黑看板升级（目标角色：研发主管，状态：scheduled）');
    expect(prompt).toContain('2. [P0] 巡检前台安全门禁（目标角色：前台，状态：next）');
    expect(prompt).not.toContain('github.com');
    expect(prompt).not.toContain('Clara-rgb-bit/sloop');
    expect(prompt).not.toContain('intakes/abc-77');
    expect(prompt).not.toContain('保安');
    expect(prompt).not.toContain('贴身秘书');

    const emptyPrompt = buildClaraSystemPrompt(
      {
        workflow: makeWorkflowFixture({ queuedTasks: [] }),
        tasks: SEED_TASKS,
      },
      { showGithubUi: false },
    );
    expect(emptyPrompt).toContain('Clara 排期任务队列：当前暂无排期任务');
  });

  it('forwards liveDerived.queuedTasks across all four override views in useWorkflowEngine (replay active, replay idle, manual stage, task-driven)', async () => {
    const { renderHook, act } = await import('@testing-library/react');
    const { useWorkflowEngine } = await import('../hooks/useWorkflowEngine');
    const { WORKFLOW_STAGE_ORDER } = await import('../services/workflowState');

    const queuedTasks = [
      { id: 'Q-01', title: '边缘工作流与队列持久化加固', role: 'dev-lead', priority: 'P0' as const, status: 'queued' },
      { id: 'Q-02', title: '3D 办公桌光影巡检', role: 'artist', priority: 'P1' as const, status: 'scheduled' },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            requirementId: 'ISSUE #211',
            requirementTitle: 'Live Queue Snapshot',
            stage: 'dev_dispatch',
            lifecyclePhase: 'dispatch',
            stageLabel: '派发与协同开发',
            activeDepartment: '研发工程部',
            activeRoles: ['bJ12_be9kYk'],
            activeOwners: [],
            activeTaskSummary: 'Live Queue Snapshot',
            broadcast: 'Live Queue Snapshot',
            updatedAt: new Date().toISOString(),
            lastSyncedAt: new Date().toISOString(),
            prNumber: null,
            runId: null,
            ciStatus: 'idle',
            source: 'live_github',
            recentCommit: null,
            queuedTasks,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(
        ({ drivenTask }: { drivenTask: (typeof SEED_TASKS)[number] | null }) =>
          useWorkflowEngine({
            githubSource: 'demo',
            githubPulls: [],
            workflowRuns: [],
            drivenTask,
            stepIntervalMs: 1000,
            enablePassiveFallback: false,
          }),
        { initialProps: { drivenTask: null as (typeof SEED_TASKS)[number] | null } },
      );

      // Flush initial loadWorkflowSnapshot promise
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(result.current.workflow.queuedTasks).toEqual(queuedTasks);

      // 1. Active replay override
      act(() => {
        result.current.toggleReplay();
      });
      expect(result.current.isReplaying).toBe(true);
      expect(result.current.workflow.queuedTasks).toEqual(queuedTasks);

      // 2. Replay idle override (advance past all 7 work stages)
      for (let i = 0; i < WORKFLOW_STAGE_ORDER.length; i += 1) {
        act(() => {
          vi.advanceTimersByTime(1000);
        });
      }
      expect(result.current.workflow.lifecyclePhase).toBe('idle');
      expect(result.current.workflow.queuedTasks).toEqual(queuedTasks);

      // 3. Manual stage override
      act(() => {
        result.current.selectStageOverride('qa_ci');
      });
      expect(result.current.workflow.stage).toBe('qa_ci');
      expect(result.current.workflow.queuedTasks).toEqual(queuedTasks);

      // 4. Task-driven override
      rerender({ drivenTask: SEED_TASKS[0] });
      expect(result.current.workflow.mode).toBe('task_driven');
      expect(result.current.workflow.queuedTasks).toEqual(queuedTasks);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
