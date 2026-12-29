import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { memo, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Office3DCanvasProps } from '../components/Office3DCanvas';
import { OrchestrationHubCard } from '../components/OrchestrationHubCard';
import {
  VirtualOfficeStage,
  type MobileHeroTelemetryMeta,
  type VirtualOfficeStageProps,
} from '../components/VirtualOfficeStage';
import { registerSyncVirtualOfficeStage } from '../components/VirtualOfficeStageLoader';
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
    registerSyncVirtualOfficeStage(VirtualOfficeStage);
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

  it('memoizes VirtualOfficeStage to skip renders on highlighted, lastSyncedAt, and desktop githubLoading while updating on selectedLoopId and mobile mobileHeroMeta', async () => {
    // 1. Confirm VirtualOfficeStage itself is wrapped in React.memo
    const memoDescriptor = VirtualOfficeStage as unknown as {
      $$typeof?: symbol;
      type?: (props: VirtualOfficeStageProps) => ReactNode;
    };
    expect(memoDescriptor.$$typeof).toBe(Symbol.for('react.memo'));
    expect(typeof memoDescriptor.type).toBe('function');

    const stageRenderSpy = vi.fn();
    const InnerVirtualOfficeStage = memoDescriptor.type!;
    const SpyVirtualOfficeStage = memo(function SpyVirtualOfficeStage(
      props: VirtualOfficeStageProps,
    ) {
      stageRenderSpy(props);
      return InnerVirtualOfficeStage(props);
    });
    registerSyncVirtualOfficeStage(SpyVirtualOfficeStage);

    const workflowEngine = createStableWorkflowEngine();
    const metrics = computeOverviewMetrics(SEED_LOOPS, SEED_TASKS);
    const taskCountByLoop = new Map<string, number>();
    const onToggleSingleKeyShortcuts = vi.fn();
    const onSelectLoop = vi.fn();
    const onClearLoopFilter = vi.fn();
    const onOpenTaskDetail = vi.fn();
    const onJumpToPrStream = vi.fn();
    const onRefreshGitHub = vi.fn();
    const emptyPulls: never[] = [];
    const emptyRuns: never[] = [];

    const makeMobileHeroMeta = (githubLoading: boolean): MobileHeroTelemetryMeta => ({
      repoFullName: 'Clara-rgb-bit/sloop',
      defaultBranch: 'main',
      loopCount: SEED_LOOPS.length,
      githubSource: 'live',
      githubLoading,
      githubFallbackReason: null,
      githubErrorMessage: undefined,
      latestCommit: null,
      onRefreshGitHub,
    });

    const baseProps = {
      loops: SEED_LOOPS,
      tasks: SEED_TASKS,
      activePrTask: SEED_TASKS[0],
      workflowEngine,
      metrics,
      githubPulls: emptyPulls,
      workflowRuns: emptyRuns,
      githubSource: 'live' as const,
      githubLoading: false,
      lastSyncedAt: 1700000000000,
      isMobileViewport: false,
      mobileHeroMeta: makeMobileHeroMeta(false),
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

    const baselineStageRenders = stageRenderSpy.mock.calls.length;
    expect(baselineStageRenders).toBeGreaterThan(0);
    expect(
      (stageRenderSpy.mock.calls[baselineStageRenders - 1][0] as VirtualOfficeStageProps)
        .mobileHeroMeta,
    ).toBeUndefined();

    // 2. Toggling highlighted must NOT re-render VirtualOfficeStage
    act(() => {
      rerender(<OrchestrationHubCard {...baseProps} highlighted={true} />);
    });
    expect(stageRenderSpy.mock.calls.length).toBe(baselineStageRenders);

    // 3. Updating lastSyncedAt must NOT re-render VirtualOfficeStage
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          highlighted={true}
          lastSyncedAt={1700000060000}
        />,
      );
    });
    expect(stageRenderSpy.mock.calls.length).toBe(baselineStageRenders);

    // 4. Desktop githubLoading transition + recreated mobileHeroMeta object must NOT re-render VirtualOfficeStage
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          highlighted={true}
          lastSyncedAt={1700000060000}
          githubLoading={true}
          mobileHeroMeta={makeMobileHeroMeta(true)}
        />,
      );
    });
    expect(stageRenderSpy.mock.calls.length).toBe(baselineStageRenders);

    // 5. Changing selectedLoopId MUST re-render VirtualOfficeStage
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          highlighted={true}
          lastSyncedAt={1700000060000}
          githubLoading={true}
          mobileHeroMeta={makeMobileHeroMeta(true)}
          selectedLoopId="nOMWV1Hacco"
        />,
      );
    });
    expect(stageRenderSpy.mock.calls.length).toBe(baselineStageRenders + 1);

    // 6. On mobile viewports, mobileHeroMeta MUST pass through and trigger re-renders when updated
    const mobileMetaLoading = makeMobileHeroMeta(true);
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          isMobileViewport={true}
          githubLoading={true}
          mobileHeroMeta={mobileMetaLoading}
          selectedLoopId="nOMWV1Hacco"
        />,
      );
    });
    const afterMobileMountRenders = stageRenderSpy.mock.calls.length;
    expect(afterMobileMountRenders).toBe(baselineStageRenders + 2);
    expect(
      (stageRenderSpy.mock.calls[afterMobileMountRenders - 1][0] as VirtualOfficeStageProps)
        .mobileHeroMeta,
    ).toBe(mobileMetaLoading);

    const mobileMetaDone = makeMobileHeroMeta(false);
    act(() => {
      rerender(
        <OrchestrationHubCard
          {...baseProps}
          isMobileViewport={true}
          githubLoading={false}
          mobileHeroMeta={mobileMetaDone}
          selectedLoopId="nOMWV1Hacco"
        />,
      );
    });
    expect(stageRenderSpy.mock.calls.length).toBe(afterMobileMountRenders + 1);
    expect(
      (stageRenderSpy.mock.calls[stageRenderSpy.mock.calls.length - 1][0] as VirtualOfficeStageProps)
        .mobileHeroMeta,
    ).toBe(mobileMetaDone);
  });
});
