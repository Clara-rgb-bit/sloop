import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { memo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Office3DCanvasProps } from '../components/Office3DCanvas';
import { OrchestrationHubCard } from '../components/OrchestrationHubCard';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import type { UseWorkflowEngineResult } from '../hooks/useWorkflowEngine';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { resetWebGLSupportCacheForTest } from '../three/webglSupport';
import { computeOverviewMetrics } from '../utils/metrics';

const canvasRenderSpy = vi.fn();
const capturedProps: Office3DCanvasProps[] = [];

vi.mock('../components/Office3DCanvas', () => {
  const MockOffice3DCanvas = memo(function MockOffice3DCanvas(
    props: Office3DCanvasProps,
  ) {
    canvasRenderSpy(props.focusedCharacterId);
    capturedProps.push(props);
    return (
      <div data-testid="mock-office-3d-canvas">
        <button
          type="button"
          data-testid="mock-select-clara"
          onClick={() => props.onSelectCharacter('nOMWV1Hacco', 'permanent')}
        >
          Select Clara
        </button>
        <button
          type="button"
          data-testid="mock-reset-focus"
          onClick={() => props.onResetFocus?.()}
        >
          Reset Focus
        </button>
      </div>
    );
  });
  return { Office3DCanvas: MockOffice3DCanvas };
});

function createStableWorkflowEngine(): UseWorkflowEngineResult {
  return {
    workflow: deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: [],
      workflowRuns: [],
      fallbackState: DEFAULT_WORKFLOW_STATE,
    }),
    isReplaying: false,
    toggleReplay: vi.fn(),
    selectLifecyclePhase: vi.fn(),
    selectStageOverride: vi.fn(),
    clearManualOverride: vi.fn(),
    hasManualOverride: false,
    officeModeOverride: 'auto',
    officeActivityMode: 'work',
    setOfficeModeOverride: vi.fn(),
    claraSyncPulse: false,
    claraSyncSeq: 0,
    refreshWorkflow: vi.fn().mockResolvedValue(undefined),
  };
}

describe('Office3DCanvas callback & OrchestrationHubCard memoization stability', () => {
  const originalUserAgent = navigator.userAgent;

  beforeEach(async () => {
    canvasRenderSpy.mockClear();
    capturedProps.length = 0;
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 Chrome/120.0.0.0',
      configurable: true,
    });
    (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext =
      function WebGLRenderingContext() {};
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (contextId: string) =>
        contextId === 'webgl2' || contextId === 'webgl'
          ? ({ getExtension: () => null } as unknown as RenderingContext)
          : null,
    );
    resetWebGLSupportCacheForTest();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: originalUserAgent,
      configurable: true,
    });
    vi.restoreAllMocks();
    resetWebGLSupportCacheForTest();
  });

  it('skips Office3DCanvas re-renders on unrelated parent updates while preserving selection and reset callbacks', async () => {
    const workflowEngine = createStableWorkflowEngine();
    const metrics = computeOverviewMetrics(SEED_LOOPS, SEED_TASKS);
    const taskCountByLoop = new Map<string, number>();
    const onToggleSingleKeyShortcuts = vi.fn();
    const onSelectLoop = vi.fn();
    const onClearLoopFilter = vi.fn();
    const onOpenTaskDetail = vi.fn();
    const onJumpToPrStream = vi.fn();
    const emptyPulls: never[] = [];
    const emptyRuns: never[] = [];

    const baseProps = {
      loops: SEED_LOOPS,
      tasks: SEED_TASKS,
      activePrTask: SEED_TASKS[0],
      workflowEngine,
      metrics,
      githubPulls: emptyPulls,
      workflowRuns: emptyRuns,
      githubSource: 'demo' as const,
      lastSyncedAt: 1700000000000,
      selectedLoopId: 'ALL' as string | 'ALL',
      taskCountByLoop,
      closureRate: metrics.closureRate,
      highlighted: false,
      singleKeyShortcutsEnabled: true,
      onToggleSingleKeyShortcuts,
      onSelectLoop,
      onClearLoopFilter,
      onOpenTaskDetail,
      onJumpToPrStream,
    };

    const { rerender } = render(<OrchestrationHubCard {...baseProps} />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-office-3d-canvas')).toBeInTheDocument();
    });

    const initialRenders = canvasRenderSpy.mock.calls.length;
    expect(initialRenders).toBeGreaterThan(0);
    const initialLastProps = capturedProps[capturedProps.length - 1];

    // 1. Re-render parent with identical props (simulating unrelated App state/polling updates)
    act(() => {
      rerender(<OrchestrationHubCard {...baseProps} />);
    });
    expect(canvasRenderSpy.mock.calls.length).toBe(initialRenders);

    // 2. Re-render OrchestrationHubCard itself with an unrelated hub prop (`highlighted` toggle)
    //    VirtualOfficeStage re-renders, but memoized callbacks keep Office3DCanvas render count at 0!
    act(() => {
      rerender(<OrchestrationHubCard {...baseProps} highlighted={true} />);
    });
    expect(canvasRenderSpy.mock.calls.length).toBe(initialRenders);

    // 3. Selection and reset callbacks still work
    fireEvent.click(screen.getByTestId('mock-select-clara'));
    expect(onSelectLoop).toHaveBeenCalledWith('nOMWV1Hacco');

    // 4. Changing selectedLoopId DOES re-render Office3DCanvas with updated focusedCharacterId
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          highlighted={true}
          selectedLoopId="nOMWV1Hacco"
        />,
      );
    });
    expect(canvasRenderSpy.mock.calls.length).toBeGreaterThan(initialRenders);
    const updatedLastProps = capturedProps[capturedProps.length - 1];
    expect(updatedLastProps.focusedCharacterId).toBe('nOMWV1Hacco');
    expect(updatedLastProps.onSelectCharacter).toBeDefined();
    expect(initialLastProps.onResetFocus).toBeDefined();

    fireEvent.click(screen.getByTestId('mock-reset-focus'));
    expect(onClearLoopFilter).toHaveBeenCalledTimes(1);
  });
});
