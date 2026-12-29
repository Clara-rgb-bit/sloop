import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildWallScreensSnapshot } from '../components/virtualOffice/officeStageHelpers';
import { WORKFLOW_STAGES } from '../data/officeCharacters';
import { createVisitorCheckinTexture } from '../three/scene/sceneTextures';
import {
  computeMeetingTvSignature,
  computePerfWallSignature,
  computeProductWallSignature,
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
  type WallScreensSnapshot,
} from '../three/screenTextures';

function createMockCanvas2DContext(): CanvasRenderingContext2D {
  const gradient = {
    addColorStop: vi.fn(),
  };
  return {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
  } as unknown as CanvasRenderingContext2D;
}

describe('screenTextures 2D canvas drawing & signature caching', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;

  afterEach(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      writable: true,
      value: originalGetContext,
    });
    vi.restoreAllMocks();
  });

  it('draws all 3 wall screens, desk monitors, and whiteboard when a 2D context is available and updates cleanly on snapshot changes', () => {
    const mockCtx = createMockCanvas2DContext();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      writable: true,
      value: (type: string) => (type === '2d' ? mockCtx : null),
    });

    const bundle = createOfficeScreenTextures(DEFAULT_WALL_SCREENS_SNAPSHOT);
    expect(bundle.productWall).toBeDefined();
    expect(bundle.perfWall).toBeDefined();
    expect(bundle.a11yMonitor).toBeDefined();
    expect(bundle.codeMonitor).toBeDefined();
    expect(bundle.qaMonitor).toBeDefined();
    expect(bundle.artistMonitor).toBeDefined();
    expect(bundle.meetingTv).toBeDefined();
    expect(bundle.whiteboard).toBeDefined();

    // Verify 2D drawing primitives were invoked extensively
    expect((mockCtx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(20);
    expect((mockCtx.fillText as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(20);

    // Syncing an identical snapshot is a no-op (signature cache hit)
    const fillRectCallsBeforeNoop = (mockCtx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length;
    const noopResult = bundle.syncWallScreens(DEFAULT_WALL_SCREENS_SNAPSHOT);
    expect(noopResult).toEqual({ productWall: false, meetingTv: false, perfWall: false });
    expect((mockCtx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      fillRectCallsBeforeNoop,
    );

    // Syncing a changed live snapshot + break mode + failing build exercises alternate color/layout branches
    const updatedSnapshot: WallScreensSnapshot = {
      ...DEFAULT_WALL_SCREENS_SNAPSHOT,
      isSynced: true,
      isBreakMode: true,
      requirementId: 'REQ-42',
      requirementTitle: 'A very long requirement title that exercises truncation in product wall',
      overallProgress: 84,
      prMergeRate: 92,
      openPrCount: 2,
      mergedPrCount: 15,
      activeWorkingRoles: 4,
      stageLabel: '发布上线',
      latestBuildStatus: 'failing',
      latestBuildLabel: 'CI #99 FAIL',
      ciPassRate: 72,
      efficiencyIndex: 94.5,
      passingCiCount: 3,
      totalCiPipelines: 4,
      roles: DEFAULT_WALL_SCREENS_SNAPSHOT.roles.map((r, idx) => ({
        ...r,
        isWorking: idx % 2 === 0,
        progress: (idx * 25) % 100,
      })),
    };
    const changedResult = bundle.syncWallScreens(updatedSnapshot);
    expect(changedResult).toEqual({ productWall: true, meetingTv: true, perfWall: true });
    expect((mockCtx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(
      fillRectCallsBeforeNoop,
    );

    // Also exercise running and passing build status branches + non-finite efficiencyIndex
    bundle.syncWallScreens({
      ...updatedSnapshot,
      isBreakMode: false,
      latestBuildStatus: 'running',
      latestBuildLabel: 'CI #100 RUN',
      efficiencyIndex: Number.NaN,
    });
    bundle.syncWallScreens({
      ...updatedSnapshot,
      isBreakMode: false,
      latestBuildStatus: 'passing',
      latestBuildLabel: 'CI #101 PASS',
      efficiencyIndex: 98,
    });

    expect(computeProductWallSignature(updatedSnapshot)).not.toBe(
      computeProductWallSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );
    expect(computeMeetingTvSignature(updatedSnapshot)).not.toBe(
      computeMeetingTvSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );
    expect(computePerfWallSignature(updatedSnapshot)).not.toBe(
      computePerfWallSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );

    expect(() => bundle.dispose()).not.toThrow();

    // Assert zero legacy SLOOP or Sloop 3D branding across all rendered 3D screen textures
    const renderedTexts = (mockCtx.fillText as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => String(call[0] ?? ''),
    );
    expect(DEFAULT_WALL_SCREENS_SNAPSHOT.requirementId).toBe('AI-OFFICE');
    expect(renderedTexts.some((t) => /\bSLOOP\b|Sloop 3D/i.test(t))).toBe(false);
    expect(renderedTexts.some((t) => t.includes('AI Office 3D'))).toBe(true);
    expect(renderedTexts.some((t) => t.includes('[AI-OFFICE]'))).toBe(true);
  });

  it('uses AI Office branding on visitor kiosk texture and sanitizes requirementTitle in buildWallScreensSnapshot', () => {
    const kioskTex = createVisitorCheckinTexture();
    expect(kioskTex).toBeDefined();
    kioskTex.dispose();

    const snapshot = buildWallScreensSnapshot({
      workflow: {
        stage: 'pr_review',
        stageIndex: 3,
        stageLabel: 'PR 代码审查',
        lifecyclePhase: 'working',
        roles: undefined,
        activeRoles: ['bJ12_be9kYk'],
        source: 'live_github',
        requirementId: '',
        requirementTitle: '同步 GitHub Actions 与 Clara-rgb-bit/sloop 流水线',
        ciStatus: 'passing',
      },
      stageDef: WORKFLOW_STAGES[3],
      activePrCiTone: 'emerald',
      activePrCiLabel: '通过',
      isBreakMode: false,
    });
    expect(snapshot.requirementId).toBe('AI-OFFICE');
    expect(snapshot.requirementTitle).not.toMatch(/GitHub/i);
    expect(snapshot.requirementTitle).not.toMatch(/Clara-rgb-bit\/sloop/i);
  });
});
