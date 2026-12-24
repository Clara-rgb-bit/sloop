import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  attemptChunkReloadRecovery,
  buildCacheBustReloadUrl,
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_GUARD_KEY,
  DEFAULT_CHUNK_RETRY_DELAYS_MS,
  isChunkLoadError,
  loadOffice3DCanvas,
  loadVirtualOfficeStage,
  registerSyncVirtualOfficeStage,
  resetVirtualOfficeStageLoaderForTest,
  retryDynamicImport,
} from '../components/VirtualOfficeStageLoader';
import * as StageLoader from '../components/VirtualOfficeStageLoader';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { OrchestrationHubCard } from '../components/OrchestrationHubCard';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import type { UseWorkflowEngineResult } from '../hooks/useWorkflowEngine';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import { allowConsoleErrorsInCurrentTest } from '../test/setup';
import type { OverviewMetricsData } from '../utils/metrics';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

function createMockWorkflowEngine(): UseWorkflowEngineResult {
  return {
    workflow: {
      ...DEFAULT_WORKFLOW_STATE,
      requirementId: 'REQ-TEST-1',
      requirementTitle: 'Test Stage Load Resilience',
    },
    isReplaying: false,
    toggleReplay: vi.fn(),
    selectStageOverride: vi.fn(),
    clearManualOverride: vi.fn(),
    hasManualOverride: false,
    officeModeOverride: 'auto',
    officeActivityMode: 'work',
    setOfficeModeOverride: vi.fn(),
    claraSyncPulse: 0,
    syncState: 'synced',
    lastSignalAt: Date.now(),
    manualStageOverride: null,
  } as unknown as UseWorkflowEngineResult;
}

const MOCK_METRICS: OverviewMetricsData = {
  totalTasks: SEED_TASKS.length,
  completedTasks: 4,
  activeTasks: 6,
  blockedTasks: 0,
  closureRate: '40%',
  activeLoopsCount: SEED_LOOPS.length,
  openPrCount: 1,
  mergedPrCount: 3,
} as unknown as OverviewMetricsData;

afterEach(() => {
  resetVirtualOfficeStageLoaderForTest();
  registerSyncVirtualOfficeStage(VirtualOfficeStage);
  vi.restoreAllMocks();
});

describe('VirtualOfficeStageLoader resilience', () => {
  it('detects dynamic import and chunk-load error patterns across browsers', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/VirtualOfficeStage-abc.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/style.css'))).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'timeout' })).toBe(true);

    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });

  it('retries transient dynamic import failures with bounded backoff and succeeds', async () => {
    const delays: number[] = [];
    let attempts = 0;
    const importer = vi.fn(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new TypeError('Failed to fetch dynamically imported module');
      }
      return { ok: true };
    });

    const result = await retryDynamicImport(importer, {
      retryDelaysMs: DEFAULT_CHUNK_RETRY_DELAYS_MS,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(result).toEqual({ ok: true });
    expect(importer).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([250, 600]);
  });

  it('exhausts bounded retries and surfaces the final error', async () => {
    const delays: number[] = [];
    const importer = vi.fn(async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });

    await expect(
      retryDynamicImport(importer, {
        retryDelaysMs: [100, 200],
        sleep: async (ms) => {
          delays.push(ms);
        },
      }),
    ).rejects.toThrow('Failed to fetch dynamically imported module');

    expect(importer).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it('builds cache-busting reload URLs while preserving existing query parameters', () => {
    const url = buildCacheBustReloadUrl('https://sloop.example.com/dashboard?view=office&tab=1', 1700000000000);
    expect(url).toBe('https://sloop.example.com/dashboard?view=office&tab=1&_sloop_reload=1700000000000');

    const replaced = buildCacheBustReloadUrl(url, 1700000055555);
    expect(replaced).toBe('https://sloop.example.com/dashboard?view=office&tab=1&_sloop_reload=1700000055555');
  });

  it('guards cache-busting reload with sessionStorage to prevent infinite reload loops', () => {
    const storage = createMemoryStorage();
    const navigate = vi.fn();
    let nowMs = 1_000_000;
    const chunkErr = new TypeError('Failed to fetch dynamically imported module');

    // First failure triggers a single cache-busting reload
    const first = attemptChunkReloadRecovery(chunkErr, {
      storage,
      getHref: () => 'https://sloop.example.com/',
      navigate,
      now: () => nowMs,
      cooldownMs: CHUNK_RELOAD_COOLDOWN_MS,
    });
    expect(first).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('https://sloop.example.com/?_sloop_reload=1000000');
    expect(storage.getItem(CHUNK_RELOAD_GUARD_KEY)).toBe('1000000');

    // Second failure within cooldown is suppressed (no infinite loop)
    nowMs += 5_000;
    const second = attemptChunkReloadRecovery(chunkErr, {
      storage,
      getHref: () => 'https://sloop.example.com/?_sloop_reload=1000000',
      navigate,
      now: () => nowMs,
      cooldownMs: CHUNK_RELOAD_COOLDOWN_MS,
    });
    expect(second).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);

    // After cooldown expires, recovery is allowed again
    nowMs += CHUNK_RELOAD_COOLDOWN_MS + 1;
    const third = attemptChunkReloadRecovery(chunkErr, {
      storage,
      getHref: () => 'https://sloop.example.com/?_sloop_reload=1000000',
      navigate,
      now: () => nowMs,
      cooldownMs: CHUNK_RELOAD_COOLDOWN_MS,
    });
    expect(third).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(2);

    // Non-chunk errors never trigger reload
    const nonChunk = attemptChunkReloadRecovery(new Error('Normal runtime error'), {
      storage,
      getHref: () => 'https://sloop.example.com/',
      navigate,
      now: () => nowMs + CHUNK_RELOAD_COOLDOWN_MS + 1,
    });
    expect(nonChunk).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('recovers loadVirtualOfficeStage on transient failure and clears cached promise on exhaustion', async () => {
    const fakeModule = { VirtualOfficeStage } as typeof import('../components/VirtualOfficeStage');
    let calls = 0;

    // Transient failure -> automatic retry succeeds
    const loaded = await loadVirtualOfficeStage(
      async () => {
        calls += 1;
        if (calls === 1) {
          throw new TypeError('Failed to fetch dynamically imported module');
        }
        return fakeModule;
      },
      {
        skipPreload: true,
        retryOptions: { retryDelaysMs: [10], sleep: async () => {} },
      },
    );
    expect(loaded.default).toBe(VirtualOfficeStage);
    expect(calls).toBe(2);

    // Exhaustion clears promise cache and triggers guarded reload once
    resetVirtualOfficeStageLoaderForTest();
    const storage = createMemoryStorage();
    const navigate = vi.fn();
    await expect(
      loadVirtualOfficeStage(
        async () => {
          throw new TypeError('Failed to fetch dynamically imported module');
        },
        {
          skipPreload: true,
          retryOptions: { retryDelaysMs: [5], sleep: async () => {} },
          reloadOptions: {
            storage,
            getHref: () => 'https://sloop.example.com/',
            navigate,
            now: () => 2_000_000,
          },
        },
      ),
    ).rejects.toThrow('Failed to fetch dynamically imported module');
    expect(navigate).toHaveBeenCalledTimes(1);

    // Subsequent manual retry succeeds because the rejected promise was cleared
    const recovered = await loadVirtualOfficeStage(async () => fakeModule, {
      skipPreload: true,
      retryOptions: { retryDelaysMs: [5], sleep: async () => {} },
    });
    expect(recovered.default).toBe(VirtualOfficeStage);
  });

  it('retries loadOffice3DCanvas on transient failure and resets cache on exhaustion', async () => {
    const fakeCanvasModule = { Office3DCanvas: () => null } as unknown as typeof import('../components/Office3DCanvas');
    let attempts = 0;
    const mod = await loadOffice3DCanvas(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Loading chunk office-3d failed');
        }
        return fakeCanvasModule;
      },
      { retryDelaysMs: [5], sleep: async () => {} },
    );
    expect(mod).toBe(fakeCanvasModule);
    expect(attempts).toBe(2);
  });

  it('renders stage fallback UI in OrchestrationHubCard with manual retry and cache-busting reload', async () => {
    allowConsoleErrorsInCurrentTest();
    registerSyncVirtualOfficeStage(null);

    const FailingStage = () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    };
    const RecoveredStage = () => (
      <div data-testid="recovered-virtual-office-stage">Recovered Stage</div>
    );

    const createLazySpy = vi
      .spyOn(StageLoader, 'createLazyVirtualOfficeStage')
      .mockReturnValueOnce(RecoveredStage as unknown as ReturnType<typeof StageLoader.createLazyVirtualOfficeStage>);
    const reloadSpy = vi
      .spyOn(StageLoader, 'triggerManualCacheBustReload')
      .mockImplementation(() => {});

    // Temporarily replace LazyVirtualOfficeStage by mocking the getter / throwing via a wrapper
    // Trigger initial failure by registering a throwing sync stage first, then clearing it before retry
    registerSyncVirtualOfficeStage(FailingStage as unknown as typeof VirtualOfficeStage);

    render(
      <OrchestrationHubCard
        loops={SEED_LOOPS}
        tasks={SEED_TASKS}
        activePrTask={null}
        workflowEngine={createMockWorkflowEngine()}
        metrics={MOCK_METRICS}
        selectedLoopId="ALL"
        taskCountByLoop={new Map()}
        closureRate="40%"
        onSelectLoop={vi.fn()}
        onClearLoopFilter={vi.fn()}
      />,
    );

    // Fallback UI is shown with both manual retry and cache-busting reload buttons
    expect(screen.getByTestId('virtual-office-stage-load-fallback')).toBeInTheDocument();
    const retryBtn = screen.getByTestId('virtual-office-stage-retry-btn');
    const reloadBtn = screen.getByTestId('virtual-office-stage-reload-btn');

    // Clicking reload triggers manual cache-busting reload
    fireEvent.click(reloadBtn);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // Clicking retry clears sync failing override and mounts fresh createLazyVirtualOfficeStage()
    registerSyncVirtualOfficeStage(null);
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTestId('recovered-virtual-office-stage')).toBeInTheDocument();
    });
    expect(createLazySpy).toHaveBeenCalledTimes(1);
  });
});
