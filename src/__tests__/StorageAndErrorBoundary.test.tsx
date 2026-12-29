import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import { computeOverviewMetrics } from '../utils/metrics';
import {
  isValidTask,
  loadTasksFromStorage,
  loadUserTasksFromStorage,
  STORAGE_KEY,
  USER_TASKS_STORAGE_KEY,
} from '../utils/storage';
import {
  clearGitHubCache,
  DEMO_GITHUB_SNAPSHOT,
  GITHUB_CACHE_KEY,
  isValidSnapshot,
  readGitHubCache,
} from '../services/github';
import { ErrorBoundary, clearAllSloopLocalCache } from '../components/ErrorBoundary';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  CLARA_LLM_CONFIG_STORAGE_KEY,
  CLARA_MEMORY_STORAGE_KEY,
  CLARA_PERSONA_PREFS_STORAGE_KEY,
} from '../services/claraLlm';
import { SINGLE_KEY_SHORTCUTS_STORAGE_KEY } from '../utils/shortcutPreference';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import {
  allowConsoleErrorsInCurrentTest,
  getCapturedConsoleErrorsForCurrentTest,
} from '../test/setup';

function createValidBaseTask() {
  return {
    id: 'TASK-TEST-1',
    title: 'Valid task',
    description: 'Task description',
    stage: 'review_qa' as const,
    priority: 'P1' as const,
    altitude: 'HIGH' as const,
    loopId: SEED_LOOPS[0].id,
    insightSummary: 'Summary',
    updatedAt: '刚刚',
  };
}

describe('Deep localStorage validators (tasks & GitHub cache)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearGitHubCache();
  });

  it('rejects tasks with malformed pipeline/checks/diffPreview so computeOverviewMetrics never throws', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const malformedPipelineTask = {
      ...createValidBaseTask(),
      id: 'BAD-PIPELINE',
      pipeline: { currentStage: 'design', status: 'in_progress' },
    };
    const malformedCheckTask = {
      ...createValidBaseTask(),
      id: 'BAD-CHECK',
      pipeline: {
        codingTaskId: 'CT-1',
        codingStatus: 'running',
        branch: 'feat/test',
        checks: [{ name: 'Lint', status: 'INVALID_STATUS', duration: '1s' }],
      },
    };
    const malformedDiffTask = {
      ...createValidBaseTask(),
      id: 'BAD-DIFF',
      pipeline: {
        codingTaskId: 'CT-2',
        codingStatus: 'completed',
        branch: 'feat/test-2',
        checks: [{ name: 'Lint', status: 'passed', duration: '1s' }],
        diffPreview: {
          filePath: 'src/App.tsx',
          additions: 'not-a-number',
          deletions: 1,
          lines: [],
        },
      },
    };
    const validTask = {
      ...createValidBaseTask(),
      id: 'GOOD-TASK',
      pipeline: {
        codingTaskId: 'CT-3',
        codingStatus: 'completed',
        branch: 'feat/good',
        prNumber: 99,
        prTitle: 'Good PR',
        prStatus: 'open',
        checks: [{ name: 'CI', status: 'passed', duration: '12s' }],
        diffPreview: {
          filePath: 'src/utils/storage.ts',
          additions: 10,
          deletions: 2,
          lines: [{ type: 'add', lineNumber: 42, content: '+check()' }],
        },
      },
    };

    expect(isValidTask(malformedPipelineTask)).toBe(false);
    expect(isValidTask(malformedCheckTask)).toBe(false);
    expect(isValidTask(malformedDiffTask)).toBe(false);
    expect(isValidTask(validTask)).toBe(true);

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        malformedPipelineTask,
        malformedCheckTask,
        malformedDiffTask,
        validTask,
      ]),
    );

    const loaded = loadTasksFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('GOOD-TASK');
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Passing loaded tasks into computeOverviewMetrics must not throw TypeError
    expect(() => computeOverviewMetrics(SEED_LOOPS, loaded)).not.toThrow();

    // When all records are malformed, fall back cleanly to SEED_TASKS
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([malformedPipelineTask]),
    );
    const fallback = loadTasksFromStorage();
    expect(fallback).toEqual(SEED_TASKS);
    expect(() => computeOverviewMetrics(SEED_LOOPS, fallback)).not.toThrow();
  });

  it('preserves loadUserTasksFromStorage local-draft behavior while dropping malformed user tasks', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const validDraftWithPipeline = {
      ...createValidBaseTask(),
      id: 'USER-DRAFT-1',
      pipeline: {
        codingTaskId: 'CT-SYNTH',
        codingStatus: 'queued',
        branch: 'draft/local',
        checks: [],
      },
    };
    const malformedDraft = {
      ...createValidBaseTask(),
      id: 'USER-DRAFT-BAD',
      pipeline: { broken: true },
    };

    window.localStorage.setItem(
      USER_TASKS_STORAGE_KEY,
      JSON.stringify([validDraftWithPipeline, malformedDraft]),
    );

    const drafts = loadUserTasksFromStorage();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].id).toBe('USER-DRAFT-1');
    expect(drafts[0].isLocalDraft).toBe(true);
    expect(drafts[0].pipeline).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('validates GitHub snapshot nested fields and evicts malformed cache entries with a single console.warn', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(isValidSnapshot(DEMO_GITHUB_SNAPSHOT)).toBe(true);

    // Corrupted pull request element
    const badPullsSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      pulls: [{ number: 'not-a-num', title: 123 }],
    };
    expect(isValidSnapshot(badPullsSnapshot)).toBe(false);

    window.localStorage.setItem(
      GITHUB_CACHE_KEY,
      JSON.stringify({
        snapshot: badPullsSnapshot,
        expiresAt: Date.now() + 60_000,
      }),
    );

    expect(readGitHubCache()).toBeNull();
    expect(window.localStorage.getItem(GITHUB_CACHE_KEY)).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Corrupted workflowRuns element
    warnSpy.mockClear();
    const badRunsSnapshot = {
      ...DEMO_GITHUB_SNAPSHOT,
      workflowRuns: [{ id: 1, name: 'CI', status: 'completed', conclusion: 'bogus' }],
    };
    expect(isValidSnapshot(badRunsSnapshot)).toBe(false);
    window.localStorage.setItem(
      GITHUB_CACHE_KEY,
      JSON.stringify({
        snapshot: badRunsSnapshot,
        expiresAt: Date.now() + 60_000,
      }),
    );
    expect(readGitHubCache()).toBeNull();
    expect(window.localStorage.getItem(GITHUB_CACHE_KEY)).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Corrupted repo field
    expect(
      isValidSnapshot({
        ...DEMO_GITHUB_SNAPSHOT,
        repo: { fullName: 'Clara-rgb-bit/sloop' },
      }),
    ).toBe(false);

    // Corrupted latestCommit
    expect(
      isValidSnapshot({
        ...DEMO_GITHUB_SNAPSHOT,
        latestCommit: { sha: 123 },
      }),
    ).toBe(false);
  });
});

describe('Layered React Error Boundaries (Root, Bento Card Isolation, 2D Fallback Isolation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearGitHubCache();
  });

  it('supports root recovery with Retry and Reset local cache clearing all three localStorage keys', () => {
    allowConsoleErrorsInCurrentTest();
    let shouldThrow = true;

    function Bomb() {
      if (shouldThrow) {
        throw new Error('Root crash test');
      }
      return <div data-testid="root-recovered">Recovered root</div>;
    }

    window.localStorage.setItem(STORAGE_KEY, '[]');
    window.localStorage.setItem(USER_TASKS_STORAGE_KEY, '[]');
    window.localStorage.setItem(GITHUB_CACHE_KEY, '{}');

    const onResetCache = vi.fn();

    render(
      <ErrorBoundary mode="root" onResetCache={onResetCache}>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(
      screen.getByTestId('root-error-boundary-fallback'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Root crash test/)).toBeInTheDocument();

    // Reset local cache clears all three keys and invokes reload handler
    fireEvent.click(screen.getByTestId('root-error-reset-cache-btn'));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_TASKS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GITHUB_CACHE_KEY)).toBeNull();
      expect(onResetCache).toHaveBeenCalledTimes(1);

      // Retry recovers once the child stops throwing
      shouldThrow = false;
      fireEvent.click(screen.getByTestId('root-error-retry-btn'));
      expect(screen.getByTestId('root-recovered')).toBeInTheDocument();
    });

    it('clearAllSloopLocalCache clears Clara and single-key shortcut storage keys and continues past per-key errors', () => {
      const keys = [
        CLARA_CHAT_HISTORY_STORAGE_KEY,
        CLARA_LLM_CONFIG_STORAGE_KEY,
        CLARA_MEMORY_STORAGE_KEY,
        CLARA_PERSONA_PREFS_STORAGE_KEY,
        SINGLE_KEY_SHORTCUTS_STORAGE_KEY,
      ];
      for (const key of keys) {
        window.localStorage.setItem(key, 'persisted-value');
      }

      const originalRemoveItem = Storage.prototype.removeItem;
      const removeSpy = vi
        .spyOn(Storage.prototype, 'removeItem')
        .mockImplementation(function (this: Storage, key: string) {
          if (key === CLARA_LLM_CONFIG_STORAGE_KEY) {
            throw new Error('Quota / private browsing error');
          }
          return originalRemoveItem.call(this, key);
        });

      expect(() => clearAllSloopLocalCache()).not.toThrow();
      expect(window.localStorage.getItem(CLARA_CHAT_HISTORY_STORAGE_KEY)).toBeNull();
      expect(window.localStorage.getItem(CLARA_MEMORY_STORAGE_KEY)).toBeNull();
      expect(window.localStorage.getItem(CLARA_PERSONA_PREFS_STORAGE_KEY)).toBeNull();
      expect(window.localStorage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY)).toBeNull();
      removeSpy.mockRestore();
    });

  it('isolates a throwing Bento card inside its card-level ErrorBoundary while sibling cards stay interactive', () => {
    allowConsoleErrorsInCurrentTest();
    let cardShouldThrow = true;
    const siblingClicks = vi.fn();

    function CrashingCard() {
      if (cardShouldThrow) {
        throw new Error('Radar render failure');
      }
      return <div data-testid="radar-healthy">Radar OK</div>;
    }

    render(
      <div className="bento-grid">
        <ErrorBoundary
          mode="card"
          cardTitle="Loop 效能雷达"
          className="bento-cell-radar"
          testId="error-boundary-performance-radar"
        >
          <CrashingCard />
        </ErrorBoundary>
        <ErrorBoundary
          mode="card"
          cardTitle="安全与无障碍门禁"
          className="bento-cell-gateway"
          testId="error-boundary-security-gateway"
        >
          <button type="button" onClick={siblingClicks}>
            Sibling Interactive Action
          </button>
        </ErrorBoundary>
      </div>,
    );

    expect(
      screen.getByTestId('error-boundary-performance-radar'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Radar render failure/)).toBeInTheDocument();

    // Sibling card remains mounted and interactive
    fireEvent.click(screen.getByText('Sibling Interactive Action'));
    expect(siblingClicks).toHaveBeenCalledTimes(1);

    // Localized retry recovers the failed card
    cardShouldThrow = false;
    fireEvent.click(screen.getByTestId('error-boundary-performance-radar-retry'));
    expect(screen.getByTestId('radar-healthy')).toBeInTheDocument();
  });

  it('isolates a failing OfficeDioramaSvg chunk inside VirtualOfficeStage without unmounting the dashboard', async () => {
    allowConsoleErrorsInCurrentTest();

    const loader = await import('../components/Office2DFallbackLoader');
    const prevRegistry = loader.getSyncOffice2DFallback();
    loader.registerSyncOffice2DFallback({
      OfficeDioramaSvg: () => {
        throw new Error('Simulated 2D chunk failure');
      },
      HumanCharacter3D: () => null,
    });

    const { VirtualOfficeStage } = await import(
      '../components/VirtualOfficeStage'
    );

    const workflow = deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: DEMO_GITHUB_SNAPSHOT.pulls,
      workflowRuns: DEMO_GITHUB_SNAPSHOT.workflowRuns,
      latestCommit: DEMO_GITHUB_SNAPSHOT.latestCommit,
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });

    try {
      render(
        <VirtualOfficeStage
          loops={SEED_LOOPS}
          selectedLoopId="ALL"
          selectedCollaboratorId={null}
          workflow={workflow}
          isReplaying={false}
          hasManualOverride={false}
          taskCountByLoop={new Map()}
          activePrNumber={42}
          activePrCiLabel="CI 通过"
          activePrCiTone="emerald"
          githubActionsSummary="All checks passed"
          onToggleReplay={vi.fn()}
          onSelectStage={vi.fn()}
          onClearStageOverride={vi.fn()}
          onSelectLoop={vi.fn()}
          onSelectCollaborator={vi.fn()}
        />,
      );

      expect(screen.getByTestId('virtual-office-stage')).toBeInTheDocument();
      expect(
        screen.getByTestId('office-diorama-static-fallback'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('office-diorama-static-retry')).toBeInTheDocument();
    } finally {
      if (prevRegistry) {
        loader.registerSyncOffice2DFallback(prevRegistry);
      }
    }
  });
});

describe('Global console.error guard resilience', () => {
  let capturedDuringTeardown: readonly string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    console.error('post-restoreAllMocks teardown error');
    capturedDuringTeardown = getCapturedConsoleErrorsForCurrentTest();
    expect(capturedDuringTeardown).toContain('post-restoreAllMocks teardown error');
  });

  it('keeps console.error wrapper active after suite-level vi.restoreAllMocks() during teardown', () => {
    allowConsoleErrorsInCurrentTest();
    const wrapperRef = console.error;
    vi.restoreAllMocks();
    expect(console.error).toBe(wrapperRef);
  });
});
