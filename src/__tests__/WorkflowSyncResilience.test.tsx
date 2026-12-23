import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import {
  onRequestGet as workflowOnRequestGet,
  type WorkflowEnv,
} from '../../functions/api/workflow';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import * as githubService from '../services/github';
import type { GitHubLiveSnapshot } from '../types/github';
import { useGitHubLiveData } from '../hooks/useGitHubLiveData';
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

  it('preserves prior live snapshot when a silent background poll returns demo fallback, and resets loading when a manual refresh is aborted by a silent poll', async () => {
    const liveSnapshot: GitHubLiveSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      fetchedAt: Date.parse('2026-12-23T08:00:00.000Z'),
    };

    let callCount = 0;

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
          return new Promise<GitHubSnapshotResult>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => {
              const err = new DOMException('Aborted', 'AbortError');
              reject(err);
            });
          });
        }
        return Promise.resolve<GitHubSnapshotResult>({
          data: DEMO_GITHUB_SNAPSHOT,
          source: 'demo',
          fromCache: false,
          reason: 'rate_limited',
          errorMessage: 'HTTP 429',
        });
      },
    );

    const { result } = renderHook(() =>
      useGitHubLiveData({ enableAutoPolling: true, pollIntervalMs: 80 }),
    );

    await waitFor(() => {
      expect(result.current.source).toBe('live');
      expect(result.current.loading).toBe(false);
    });

    // Trigger manual refresh (sets loading = true, hangs until interval fires)
    let manualPromise!: Promise<unknown>;
    act(() => {
      manualPromise = result.current.refresh(true);
    });
    expect(result.current.loading).toBe(true);

    // Wait for the 80ms silent interval poll to abort the manual refresh and resolve with demo fallback
    await waitFor(
      () => {
        expect(callCount).toBeGreaterThanOrEqual(3);
        expect(result.current.loading).toBe(false);
      },
      { timeout: 2000 },
    );
    await manualPromise;

    // Loading must be reset to false AND prior live snapshot must be preserved
    expect(result.current.loading).toBe(false);
    expect(result.current.source).toBe('live');
    expect(result.current.data.fetchedAt).toBe(liveSnapshot.fetchedAt);
  });

  it('auto-merge.yml grants issues: write and scopes post-merge cleanup strictly to workflow-signal issues', () => {
    expect(autoMergeYaml).toContain('issues: write');
    expect(autoMergeYaml).toContain('close_stale_workflow_signal_issues');
    expect(autoMergeYaml).toContain('workflow-signal');
    expect(autoMergeYaml).toContain('[workflow-signal]');
  });
});
