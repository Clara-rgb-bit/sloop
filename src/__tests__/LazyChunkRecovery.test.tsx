import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { HumanCharacter3D } from '../components/HumanCharacter3D';
import {
  configureOffice2DFallbackImportersForTest,
  registerSyncOffice2DFallback,
} from '../components/Office2DFallbackLoader';
import { OfficeDioramaSvg } from '../components/OfficeDioramaSvg';
import {
  configureOverlayImportersForTest,
  registerSyncOverlays,
} from '../components/OverlayLoader';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { createRetryableLazy } from '../components/VirtualOfficeStageLoader';
import { SEED_LOOPS } from '../data/seedData';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { allowConsoleErrorsInCurrentTest } from '../test/setup';
import type { ResolvedWorkflowState } from '../types/workflow';

const FAST_RETRY = {
  retryDelaysMs: [0],
  sleep: async () => {},
};

const MINIMAL_WORKFLOW: ResolvedWorkflowState = deriveLiveWorkflowState({
  githubSource: 'demo',
  pulls: DEMO_GITHUB_SNAPSHOT.pulls,
  workflowRuns: DEMO_GITHUB_SNAPSHOT.workflowRuns,
  fallbackState: DEFAULT_WORKFLOW_STATE,
});

describe('Shared retryable lazy factories & local ErrorBoundary isolation', () => {
  afterEach(() => {
    cleanup();
    // Always restore global sync registries and default importers so test order never leaks state
    registerSyncOverlays({ TaskDetailDrawer, CreateTaskModal });
    registerSyncOffice2DFallback({ OfficeDioramaSvg, HumanCharacter3D });
    configureOverlayImportersForTest();
    configureOffice2DFallbackImportersForTest();
    vi.restoreAllMocks();
  });

  it('createRetryableLazy retries transient failures and clears cached promise on permanent rejection', async () => {
    let calls = 0;
    const Dummy = () => <div>Loaded</div>;
    const handle = createRetryableLazy(
      async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('transient network blip');
        }
        return { default: Dummy };
      },
      { retryOptions: FAST_RETRY },
    );

    const mod = await handle.load();
    expect(mod.default).toBe(Dummy);
    expect(calls).toBe(2);

    // Permanent failure clears cache so a subsequent call invokes importer again
    let failCalls = 0;
    const failingHandle = createRetryableLazy(
      async () => {
        failCalls += 1;
        if (failCalls <= 2) {
          throw new Error('ChunkLoadError: failed');
        }
        return { default: Dummy };
      },
      { retryOptions: FAST_RETRY },
    );

    await expect(failingHandle.load()).rejects.toThrow('ChunkLoadError');
    expect(failCalls).toBe(2);
    const recovered = await failingHandle.load();
    expect(recovered.default).toBe(Dummy);
    expect(failCalls).toBe(3);
  });

  it('isolates CreateTaskModal chunk failure inside local ErrorBoundary without crashing App and recovers on retry', async () => {
    allowConsoleErrorsInCurrentTest();
    registerSyncOverlays(null);

    let modalAttempts = 0;
    configureOverlayImportersForTest({
      createTaskModalImporter: async () => {
        modalAttempts += 1;
        if (modalAttempts <= 2) {
          throw new Error('Failed to fetch dynamically imported module: CreateTaskModal');
        }
        return { default: CreateTaskModal };
      },
      retryOptions: FAST_RETRY,
    });

    render(
      <ErrorBoundary mode="root">
        <App />
      </ErrorBoundary>,
    );

    const createBtn = screen.getAllByRole('button', { name: /新建研发任务/i })[0];
    fireEvent.click(createBtn);

    // Local overlay fallback appears; root ErrorBoundary must NOT trigger
    const fallback = await screen.findByTestId(
      'create-task-modal-error-fallback',
      undefined,
      { timeout: 5000 },
    );
    expect(fallback).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('root-error-boundary-fallback')).not.toBeInTheDocument();

    // Clicking retry constructs a fresh lazy wrapper and loads CreateTaskModal
    fireEvent.click(screen.getByTestId('create-task-modal-error-retry'));
    await waitFor(
      () => {
        expect(screen.queryByTestId('create-task-modal-error-fallback')).not.toBeInTheDocument();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(modalAttempts).toBeGreaterThanOrEqual(3);
  });

  it('isolates TaskDetailDrawer chunk failure inside local ErrorBoundary and lets user dismiss cleanly', async () => {
    allowConsoleErrorsInCurrentTest();
    registerSyncOverlays(null);

    configureOverlayImportersForTest({
      taskDetailDrawerImporter: async () => {
        throw new Error('Failed to fetch dynamically imported module: TaskDetailDrawer');
      },
      retryOptions: FAST_RETRY,
    });

    render(
      <ErrorBoundary mode="root">
        <App />
      </ErrorBoundary>,
    );

    // Open first task detail drawer from sprint list
    const taskRow = await screen.findByTestId('sprint-task-SL-413', undefined, {
      timeout: 5000,
    });
    const taskTrigger = taskRow.querySelector('button');
    expect(taskTrigger).not.toBeNull();
    fireEvent.click(taskTrigger!);

    const fallback = await screen.findByTestId(
      'task-detail-drawer-error-fallback',
      undefined,
      { timeout: 5000 },
    );
    expect(fallback).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('root-error-boundary-fallback')).not.toBeInTheDocument();

    // Dismissing closes the local fallback while dashboard stays interactive
    fireEvent.click(screen.getByTestId('task-detail-drawer-error-close'));
    await waitFor(
      () => {
        expect(screen.queryByTestId('task-detail-drawer-error-fallback')).not.toBeInTheDocument();
      },
      { timeout: 5000 },
    );
  });

  it('recovers OfficeDioramaSvg on manual retry and isolates HumanCharacter3D chunk failure without crashing VirtualOfficeStage', async () => {
    allowConsoleErrorsInCurrentTest();
    registerSyncOffice2DFallback(null);

    let dioramaAttempts = 0;
    let humanAttempts = 0;
    configureOffice2DFallbackImportersForTest({
      officeDioramaImporter: async () => {
        dioramaAttempts += 1;
        if (dioramaAttempts <= 2) {
          throw new Error('ChunkLoadError: OfficeDioramaSvg');
        }
        return { default: OfficeDioramaSvg };
      },
      humanCharacterImporter: async () => {
        humanAttempts += 1;
        throw new Error('ChunkLoadError: HumanCharacter3D');
      },
      retryOptions: FAST_RETRY,
    });

    render(
      <ErrorBoundary mode="root">
        <VirtualOfficeStage
          loops={SEED_LOOPS}
          selectedLoopId="ALL"
          selectedCollaboratorId={null}
          workflow={MINIMAL_WORKFLOW}
          isReplaying={false}
          hasManualOverride={false}
          taskCountByLoop={new Map()}
          activePrNumber={null}
          activePrCiLabel="待命"
          activePrCiTone="emerald"
          githubActionsSummary="CI 正常"
          onToggleReplay={vi.fn()}
          onSelectStage={vi.fn()}
          onClearStageOverride={vi.fn()}
          onSelectLoop={vi.fn()}
          onSelectCollaborator={vi.fn()}
        />
      </ErrorBoundary>,
    );

    // HumanCharacter3D failure must not crash VirtualOfficeStage or trigger root boundary
    const retryBtn = await screen.findByTestId('office-diorama-static-retry');
    expect(screen.queryByTestId('root-error-boundary-fallback')).not.toBeInTheDocument();
    expect(humanAttempts).toBeGreaterThanOrEqual(1);

    // Clicking retry in OfficeDioramaStaticStatus constructs a fresh lazy wrapper and loads OfficeDioramaSvg
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(screen.queryByTestId('office-diorama-static-retry')).not.toBeInTheDocument();
    });
    expect(dioramaAttempts).toBeGreaterThanOrEqual(3);
  });
});
