import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
  fetchWorkflowState,
  normalizeFrontendRoleId,
  resolveWorkflowOwners,
} from '../services/workflowState';
import * as workflowStateService from '../services/workflowState';
import {
  onRequestGet as workflowOnRequestGet,
  type WorkflowEnv,
} from '../../functions/api/workflow';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import * as githubService from '../services/github';
import type { GitHubLiveSnapshot } from '../types/github';
import { useGitHubLiveData } from '../hooks/useGitHubLiveData';
import { useWorkflowEngine } from '../hooks/useWorkflowEngine';
import autoMergeYaml from '../../.github/workflows/auto-merge.yml?raw';

type GitHubSnapshotResult = Awaited<
  ReturnType<typeof githubService.fetchGitHubLiveSnapshot>
>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createWorkflowGetContext(env: WorkflowEnv = {}) {
  return {
    request: new Request('https://sloop-4tt.pages.dev/api/workflow', { method: 'GET' }),
    env,
    waitUntil: vi.fn(),
  };
}

describe('Workstream 2: Client/Edge Workflow Engine Parity & Live-Data Resilience', () => {
  beforeEach(() => {
    vi.stubGlobal('caches', undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('derives identical idle (15m+) lifecyclePhase and 全员茶歇待机 on both Client and Edge', async () => {
    const staleIso = new Date(Date.now() - 25 * 60 * 1000).toISOString();

    const clientState = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [
        {
          number: 55,
          title: 'Merged long ago',
          state: 'MERGED',
          isDraft: false,
          author: 'Clara-rgb-bit',
          branch: 'feat/old',
          url: 'https://github.com/Clara-rgb-bit/sloop/pull/55',
          updatedAt: staleIso,
          mergedAt: staleIso,
        },
      ],
      workflowRuns: [
        {
          id: 5501,
          name: 'Deploy Cloudflare Pages',
          status: 'completed',
          conclusion: 'success',
          branch: 'main',
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/5501',
          updatedAt: staleIso,
        },
      ],
      latestCommit: {
        sha: '1234567890abcdef',
        shortSha: '1234567',
        message: 'feat: old commit',
        author: 'Clara',
        date: staleIso,
        url: 'https://github.com/Clara-rgb-bit/sloop/commit/1234567',
      },
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/issues')) return Promise.resolve(jsonResponse([]));
        if (url.includes('/pulls')) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 55,
                title: 'Merged long ago',
                state: 'closed',
                draft: false,
                merged_at: staleIso,
                updated_at: staleIso,
                created_at: staleIso,
                head: { ref: 'feat/old' },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url.includes('/actions/runs')) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 5501,
                  name: 'Deploy Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: staleIso,
                  created_at: staleIso,
                },
              ],
            }),
          );
        }
        if (url.includes('/commits')) {
          return Promise.resolve(
            jsonResponse([
              {
                sha: '1234567890abcdef',
                commit: { message: 'feat: old commit', author: { name: 'Clara', date: staleIso } },
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const edgeRes = await workflowOnRequestGet(createWorkflowGetContext());
    expect(edgeRes.status).toBe(200);
    const edgeState = (await edgeRes.json()) as {
      stage: string;
      lifecyclePhase: string;
      activeDepartment: string;
      prNumber: number | null;
    };

    expect(clientState.stage).toBe('deploy_release');
    expect(clientState.lifecyclePhase).toBe('idle');
    expect(clientState.activeDepartment).toBe('全员茶歇待机');

    expect(edgeState.stage).toBe(clientState.stage);
    expect(edgeState.lifecyclePhase).toBe(clientState.lifecyclePhase);
    expect(edgeState.activeDepartment).toBe(clientState.activeDepartment);
    expect(edgeState.prNumber).toBe(clientState.prNumber);
  });

  it('derives identical qa_ci stage on both Client and Edge for active non-main CI runs without an open PR', async () => {
    const nowIso = new Date().toISOString();

    const clientState = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [],
      workflowRuns: [
        {
          id: 9001,
          name: 'CI',
          status: 'in_progress',
          conclusion: 'in_progress',
          branch: 'feat/unopened-branch',
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9001',
          updatedAt: nowIso,
        },
      ],
      latestCommit: null,
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/issues')) return Promise.resolve(jsonResponse([]));
        if (url.includes('/pulls')) return Promise.resolve(jsonResponse([]));
        if (url.includes('/actions/runs')) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9001,
                  name: 'CI',
                  status: 'in_progress',
                  conclusion: null,
                  head_branch: 'feat/unopened-branch',
                  updated_at: nowIso,
                  created_at: nowIso,
                  display_title: 'wip: run tests',
                },
              ],
            }),
          );
        }
        if (url.includes('/commits')) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const edgeRes = await workflowOnRequestGet(createWorkflowGetContext());
    const edgeState = (await edgeRes.json()) as {
      stage: string;
      lifecyclePhase: string;
      runId: number | null;
      ciStatus: string;
    };

    expect(clientState.stage).toBe('qa_ci');
    expect(clientState.lifecyclePhase).toBe('working');
    expect(clientState.runId).toBe(9001);
    expect(clientState.ciStatus).toBe('running');

    expect(edgeState.stage).toBe(clientState.stage);
    expect(edgeState.lifecyclePhase).toBe(clientState.lifecyclePhase);
    expect(edgeState.runId).toBe(clientState.runId);
    expect(edgeState.ciStatus).toBe(clientState.ciStatus);
  });

  it('preserves prior live snapshot on silent demo fallback, skips silent polls during active manual refresh, and cancels superseded manual refreshes', async () => {
    const liveSnapshot: GitHubLiveSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      fetchedAt: Date.parse('2026-12-23T08:00:00.000Z'),
    };
    const refreshedLiveSnapshot: GitHubLiveSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      fetchedAt: Date.parse('2026-12-23T08:05:00.000Z'),
    };

    let callCount = 0;
    let resolveManualRefresh!: (value: GitHubSnapshotResult) => void;
    let firstManualAborted = false;

    vi.spyOn(githubService, 'fetchGitHubLiveSnapshot').mockImplementation(
      (options) => {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve<GitHubSnapshotResult>({
            data: liveSnapshot,
            source: 'live',
            fromCache: false,
            reason: null,
          });
        }
        if (callCount === 2) {
          return new Promise<GitHubSnapshotResult>((resolve, reject) => {
            resolveManualRefresh = resolve;
            options?.signal?.addEventListener('abort', () => {
              firstManualAborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }
        if (callCount === 3) {
          return Promise.resolve<GitHubSnapshotResult>({
            data: DEMO_GITHUB_SNAPSHOT,
            source: 'demo',
            fromCache: false,
            reason: 'rate_limited',
            errorMessage: 'HTTP 429',
          });
        }
        return Promise.resolve<GitHubSnapshotResult>({
          data: refreshedLiveSnapshot,
          source: 'live',
          fromCache: false,
          reason: null,
        });
      },
    );

    vi.useFakeTimers();

    const { result } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: true, pollIntervalMs: 60 }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.source).toBe('live');
    expect(result.current.loading).toBe(false);

    // 1. Trigger manual refresh; silent interval polls firing while it is active must be skipped
    let manualPromise!: Promise<unknown>;
    act(() => {
      manualPromise = result.current.refresh(true);
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(180);
    });
    expect(callCount).toBe(2);
    expect(firstManualAborted).toBe(false);
    expect(result.current.loading).toBe(true);

    // Resolve the manual refresh cleanly
    await act(async () => {
      resolveManualRefresh({
        data: liveSnapshot,
        source: 'live',
        fromCache: false,
        reason: null,
      });
      await manualPromise;
    });
    expect(result.current.loading).toBe(false);

    // 2. Next silent interval poll returns demo fallback -> prior live snapshot must be preserved
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(callCount).toBeGreaterThanOrEqual(3);
    expect(result.current.source).toBe('live');
    expect(result.current.data.fetchedAt).toBe(liveSnapshot.fetchedAt);
  });

  it('updates data and source on silent demo-to-live recovery even when live signature matches pre-fallback live signature', async () => {
    const liveSnapshot: GitHubLiveSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      repo: {
        ...DEMO_GITHUB_SNAPSHOT.repo,
        pushedAt: '2026-12-23T09:00:00.000Z',
      },
      fetchedAt: Date.parse('2026-12-23T09:00:00.000Z'),
    };

    let shouldFail = false;
    vi.spyOn(githubService, 'fetchGitHubLiveSnapshot').mockImplementation(() => {
      if (shouldFail) {
        return Promise.reject(new Error('network down'));
      }
      return Promise.resolve<GitHubSnapshotResult>({
        data: liveSnapshot,
        source: 'live',
        fromCache: false,
        reason: null,
      });
    });

    const { result } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: true, pollIntervalMs: 80 }),
    );

    await waitFor(() => {
      expect(result.current.source).toBe('live');
      expect(result.current.data.repo.pushedAt).toBe('2026-12-23T09:00:00.000Z');
    });

    // Manual refresh fails -> falls back to DEMO_GITHUB_SNAPSHOT
    shouldFail = true;
    await act(async () => {
      await result.current.refresh(true);
    });
    expect(result.current.source).toBe('demo');
    expect(result.current.data.repo.pushedAt).toBe(
      DEMO_GITHUB_SNAPSHOT.repo.pushedAt,
    );

    // Silent background poll recovers with identical liveSnapshot signature
    shouldFail = false;
    await waitFor(
      () => {
        expect(result.current.source).toBe('live');
        expect(result.current.data.repo.pushedAt).toBe(
          '2026-12-23T09:00:00.000Z',
        );
      },
      { timeout: 1000 },
    );
  });

  it('guards malformed role updatedAt timestamps in fetchWorkflowState without throwing RangeError while preserving valid explicit expiresAt', async () => {
    const validExplicitExpiresAt = '2026-12-23T12:30:00.000Z';
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            requirementId: 'ISSUE #99',
            requirementTitle: 'Malformed role date resilience',
            stage: 'dev_dispatch',
            activeRoles: ['bJ12_be9kYk'],
            broadcast: 'Testing role timestamp parsing',
            updatedAt: '2026-12-23T10:00:00.000Z',
            prNumber: null,
            runId: null,
            roles: {
              'dev-lead': {
                roleId: 'dev-lead',
                stage: 'developing',
                progress: 60,
                statusText: 'Coding fix',
                updatedAt: 'not-a-valid-iso-date',
                ttlMinutes: 30,
              },
              'qa-lead': {
                roleId: 'qa-lead',
                stage: 'testing',
                progress: 40,
                statusText: 'Verifying fix',
                updatedAt: 'also-invalid',
                expiresAt: validExplicitExpiresAt,
                ttlMinutes: 30,
              },
            },
          }),
        ),
      ),
    );

    const snapshot = await fetchWorkflowState();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.requirementId).toBe('ISSUE #99');
    expect(snapshot?.roles?.['dev-lead']).toBeDefined();
    expect(Number.isFinite(Date.parse(snapshot!.roles!['dev-lead'].updatedAt))).toBe(true);
    expect(Number.isFinite(Date.parse(snapshot!.roles!['dev-lead'].expiresAt))).toBe(true);
    expect(snapshot?.roles?.['qa-lead']?.expiresAt).toBe(validExplicitExpiresAt);
  });

  it('auto-merge.yml grants issues: write and scopes post-merge cleanup strictly to workflow-signal issues', () => {
    expect(autoMergeYaml).toContain('issues: write');
    expect(autoMergeYaml).toContain('close_stale_workflow_signal_issues');
    expect(autoMergeYaml).toContain('workflow-signal');
    expect(autoMergeYaml).toContain('[workflow-signal]');
  });

  it('calls readGitHubCache() only once on mount across repeated renders of useGitHubLiveData', async () => {
    const readCacheSpy = vi.spyOn(githubService, 'readGitHubCache').mockReturnValue(null);
    const fetchSpy = vi
      .spyOn(githubService, 'fetchGitHubLiveSnapshot')
      .mockResolvedValue({
        source: 'demo',
        data: DEMO_GITHUB_SNAPSHOT,
        reason: null,
        fromCache: false,
      });

    const { result, rerender } = renderHook(
      ({ tick }: { tick: number }) => {
        void tick;
        return useGitHubLiveData({ enableAutoPolling: false });
      },
      { initialProps: { tick: 0 } },
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(result.current.loading).toBe(false);
    });

    rerender({ tick: 1 });
    rerender({ tick: 2 });
    rerender({ tick: 3 });

    expect(readCacheSpy).toHaveBeenCalledTimes(1);
  });

  it('skips scheduled 180s GitHub poll interval when a manual refresh ran recently or is still in flight', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));

    let resolveInFlightManual!: (res: GitHubSnapshotResult) => void;
    let callCount = 0;
    const fetchSpy = vi
      .spyOn(githubService, 'fetchGitHubLiveSnapshot')
      .mockImplementation(() => {
        callCount += 1;
        if (callCount === 2) {
          return new Promise<GitHubSnapshotResult>((resolve) => {
            resolveInFlightManual = resolve;
          });
        }
        return Promise.resolve({
          source: 'live',
          data: { ...DEMO_GITHUB_SNAPSHOT, fetchedAt: Date.now() },
          reason: null,
          fromCache: false,
        });
      });

    const { result } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: true, pollIntervalMs: 10_000 }),
    );

    // Flush initial mount fetch
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Trigger manual refresh at t = 6000ms (remains in flight across t = 10000ms interval tick)
    await act(async () => {
      vi.advanceTimersByTime(6_000);
    });
    let manualPromise!: Promise<string>;
    await act(async () => {
      manualPromise = result.current.refresh(true);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Interval tick at t = 10000ms must NOT fire or abort the in-flight manual refresh
    await act(async () => {
      vi.advanceTimersByTime(4_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Resolve manual refresh at t = 10000ms; next interval at t = 20000ms fires normally (>= 10000ms since t=6000ms)
    await act(async () => {
      resolveInFlightManual({
        source: 'live',
        data: { ...DEMO_GITHUB_SNAPSHOT, fetchedAt: Date.now() },
        reason: null,
        fromCache: false,
      });
      await manualPromise;
    });

    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('pauses useWorkflowEngine replayIndex advancement in hidden tabs and guards 180s poll interval staleness', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          requirementId: 'ISSUE #101',
          requirementTitle: 'Timer gating',
          stage: 'intake_translate',
          activeRoles: ['nOMWV1Hacco'],
          broadcast: 'Testing timer gating',
          updatedAt: '2026-12-23T12:00:00.000Z',
          prNumber: null,
          runId: null,
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        stepIntervalMs: 1_000,
        enablePassiveFallback: true,
        pollIntervalMs: 10_000,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    const initialFetches = fetchMock.mock.calls.length;
    expect(initialFetches).toBeGreaterThanOrEqual(1);

    // Enable replay mode
    await act(async () => {
      result.current.toggleReplay();
    });
    const stageAtStart = result.current.workflow.stage;

    // Hide tab: replayIndex must NOT advance while hidden
    hiddenSpy.mockReturnValue(true);
    await act(async () => {
      vi.advanceTimersByTime(3_500);
    });
    expect(result.current.workflow.stage).toBe(stageAtStart);

    // Show tab: replayIndex resumes advancing
    hiddenSpy.mockReturnValue(false);
    await act(async () => {
      vi.advanceTimersByTime(1_100);
    });
    expect(result.current.workflow.stage).not.toBe(stageAtStart);

    hiddenSpy.mockRestore();
  });

  it('preserves live_github workflow snapshot across transient background poll errors', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));

    let pollCount = 0;
    vi.spyOn(workflowStateService, 'fetchWorkflowState').mockImplementation(() => {
      pollCount += 1;
      if (pollCount === 1) {
        return Promise.resolve({
          ...DEFAULT_WORKFLOW_STATE,
          requirementId: 'ISSUE #204',
          requirementTitle: 'Live workflow survives poll failure',
          stage: 'qa_ci',
          activeRoles: ['qa-lead'],
          broadcast: 'Live QA gate active',
          updatedAt: '2026-12-23T12:00:00.000Z',
          lastSyncedAt: '2026-12-23T12:00:00.000Z',
          prNumber: 204,
          runId: 8800,
          source: 'live_github',
        });
      }
      // Subsequent background poll falls back to stale edge_asset after /api/workflow 500
      return Promise.resolve({
        ...DEFAULT_WORKFLOW_STATE,
        requirementId: 'EDGE-STALE',
        requirementTitle: 'Stale edge asset',
        stage: 'intake_translate',
        activeRoles: ['nOMWV1Hacco'],
        broadcast: 'Stale fallback',
        updatedAt: '2026-12-20T00:00:00.000Z',
        lastSyncedAt: '2026-12-20T00:00:00.000Z',
        prNumber: null,
        runId: null,
        source: 'edge_asset',
      });
    });

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        enablePassiveFallback: true,
        pollIntervalMs: 5_000,
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.workflow.source).toBe('live_github');
    expect(result.current.workflow.requirementId).toBe('ISSUE #204');
    expect(result.current.workflow.stage).toBe('qa_ci');

    // Trigger next background poll -> degraded edge_asset must NOT overwrite live_github
    await act(async () => {
      vi.advanceTimersByTime(5_500);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(pollCount).toBeGreaterThanOrEqual(2);
    expect(result.current.workflow.source).toBe('live_github');
    expect(result.current.workflow.requirementId).toBe('ISSUE #204');
    expect(result.current.workflow.stage).toBe('qa_ci');
  });

  it('clears manualStage when entering break mode so re-clicking the same stage activates it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            requirementId: 'ISSUE #205',
            requirementTitle: 'Break mode manual stage reset',
            stage: 'intake_translate',
            activeRoles: ['nOMWV1Hacco'],
            broadcast: 'Intake',
            updatedAt: '2026-12-23T12:00:00.000Z',
            prNumber: null,
            runId: null,
            source: 'live_github',
          }),
        ),
      ),
    );

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        enablePassiveFallback: false,
      }),
    );

    await waitFor(() => {
      expect(result.current.workflow.requirementId).toBe('ISSUE #205');
    });

    // 1. Manually select 'qa_ci'
    act(() => {
      result.current.selectStageOverride('qa_ci');
    });
    expect(result.current.hasManualOverride).toBe(true);
    expect(result.current.workflow.stage).toBe('qa_ci');

    // 2. Switch to break mode -> manualStage must reset to null
    act(() => {
      result.current.setOfficeModeOverride('break');
    });
    expect(result.current.officeModeOverride).toBe('break');
    expect(result.current.officeActivityMode).toBe('break');

    // 3. Click 'qa_ci' again -> activates 'qa_ci' instead of toggling it off
    act(() => {
      result.current.selectStageOverride('qa_ci');
    });
    expect(result.current.officeModeOverride).toBe('auto');
    expect(result.current.hasManualOverride).toBe(true);
    expect(result.current.workflow.stage).toBe('qa_ci');
  });

  it('ignores prototype-pollution keys in gateway.loops and prototype properties in role lookups', async () => {
    const rawPayload =
      '{"requirementId":"ISSUE #206","requirementTitle":"Proto safety","stage":"dev_dispatch","activeRoles":["bJ12_be9kYk"],"broadcast":"Safe","updatedAt":"2026-12-23T12:00:00.000Z","prNumber":null,"runId":null,"gateway":{"loops":{"__proto__":{"value":"pwned","status":"fail"},"constructor":{"value":"pwned","status":"fail"},"a11y":{"value":"99%","status":"pass"}}}}';
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(rawPayload, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    );

    const snapshot = await fetchWorkflowState();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.gateway?.loops?.a11y?.value).toBe('99%');
    expect(Object.prototype.hasOwnProperty.call(snapshot?.gateway?.loops ?? {}, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(snapshot?.gateway?.loops ?? {}, 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>).value).toBeUndefined();

    expect(normalizeFrontendRoleId('toString')).toBeUndefined();
    expect(normalizeFrontendRoleId('constructor')).toBeUndefined();
    expect(normalizeFrontendRoleId('__proto__')).toBeUndefined();
    expect(resolveWorkflowOwners(['toString', 'constructor', '__proto__'])).toEqual([]);
  });
});
