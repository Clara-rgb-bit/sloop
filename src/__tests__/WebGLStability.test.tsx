import { Profiler } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render as renderComponent, cleanup, waitFor, act } from '@testing-library/react';
import * as THREE from 'three';
import { allowConsoleErrorsInCurrentTest } from '../test/setup';
import {
  isWebGLAvailable,
  resetWebGLSupportCacheForTest,
} from '../three/webglSupport';
import {
  disposeGlbTemplateCache,
  getGlbTemplateCacheSize,
} from '../three/glbAssetLoader';
import * as officeSceneBuilder from '../three/officeSceneBuilder';
import * as furnitureUpgradesModule from '../three/scene/furnitureUpgrades';
import * as screenTexturesModule from '../three/screenTextures';
import * as rigAdapterModule from '../three/rigAdapter';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import {
  Office3DCanvas,
  type Office3DCharacterInput,
} from '../components/Office3DCanvas';
import { WEBGL_CONTEXT_RESTORE_TIMEOUT_MS } from '../components/office3d/overlayLayout';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { SEED_LOOPS } from '../data/seedData';

interface MockEnvTarget {
  texture: THREE.Texture;
  dispose: ReturnType<typeof vi.fn>;
}

interface MockPmremInstance {
  fromScene: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

interface MockRendererInstance {
  domElement: HTMLCanvasElement;
  shadowMap: { enabled: boolean; type: number; autoUpdate: boolean; needsUpdate: boolean };
  toneMapping: number;
  toneMappingExposure: number;
  outputColorSpace: string;
  setPixelRatio: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

interface MockControlsInstance {
  target: THREE.Vector3;
  enableDamping: boolean;
  dampingFactor: number;
  minPolarAngle: number;
  maxPolarAngle: number;
  minAzimuthAngle: number;
  maxAzimuthAngle: number;
  minDistance: number;
  maxDistance: number;
  panSpeed: number;
  update: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emit: (eventName: string) => void;
  getListenerCount: (eventName: string) => number;
}

interface WebGLMockHarness {
  rendererThrows: boolean;
  lastRenderer: MockRendererInstance | null;
  pmremInstances: MockPmremInstance[];
  envTargets: MockEnvTarget[];
  lastControls: MockControlsInstance | null;
  reset: () => void;
}

const HARNESS_KEY = '__sloopWebglMockHarness__';

function getMockHarness(): WebGLMockHarness {
  const store = globalThis as Record<string, unknown>;
  if (!store[HARNESS_KEY]) {
    store[HARNESS_KEY] = {
      rendererThrows: false,
      lastRenderer: null,
      pmremInstances: [],
      envTargets: [],
      lastControls: null,
      reset() {
        this.rendererThrows = false;
        this.lastRenderer = null;
        this.pmremInstances = [];
        this.envTargets = [];
        this.lastControls = null;
      },
    } satisfies WebGLMockHarness;
  }
  return store[HARNESS_KEY] as WebGLMockHarness;
}

vi.mock('three', async (importOriginal) => {
  const { vi: mockVi } = await import('vitest');
  const actual = await importOriginal<typeof import('three')>();

  const getHarness = (): WebGLMockHarness => {
    const store = globalThis as Record<string, unknown>;
    if (!store['__sloopWebglMockHarness__']) {
      const created: WebGLMockHarness = {
        rendererThrows: false,
        lastRenderer: null,
        pmremInstances: [],
        envTargets: [],
        lastControls: null,
        reset() {
          created.rendererThrows = false;
          created.lastRenderer = null;
          created.pmremInstances = [];
          created.envTargets = [];
          created.lastControls = null;
        },
      };
      store['__sloopWebglMockHarness__'] = created;
    }
    return store['__sloopWebglMockHarness__'] as WebGLMockHarness;
  };

  class MockWebGLRenderer {
    domElement: HTMLCanvasElement;
    shadowMap = {
      enabled: false,
      type: actual.PCFShadowMap,
      autoUpdate: true,
      needsUpdate: false,
    };
    toneMapping = actual.NoToneMapping;
    toneMappingExposure = 1;
    outputColorSpace = actual.SRGBColorSpace;
    setPixelRatio = mockVi.fn();
    setSize = mockVi.fn();
    render = mockVi.fn();
    dispose = mockVi.fn();

    constructor() {
      const harness = getHarness();
      if (harness.rendererThrows) {
        throw new Error('Error creating WebGL context in jsdom');
      }
      this.domElement = document.createElement('canvas');
      harness.lastRenderer = this as unknown as MockRendererInstance;
    }
  }

  class MockPMREMGenerator {
    fromScene = mockVi.fn(() => {
      const harness = getHarness();
      const target: MockEnvTarget = {
        texture: new actual.Texture(),
        dispose: mockVi.fn(),
      };
      harness.envTargets.push(target);
      return target;
    });
    dispose = mockVi.fn();

    constructor() {
      getHarness().pmremInstances.push(this as unknown as MockPmremInstance);
    }
  }

  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
    PMREMGenerator: MockPMREMGenerator,
  };
});

vi.mock('three/examples/jsm/controls/OrbitControls.js', async () => {
  const { vi: mockVi } = await import('vitest');
  const threeMod = await import('three');

  const getHarness = (): WebGLMockHarness =>
    (globalThis as Record<string, unknown>)['__sloopWebglMockHarness__'] as WebGLMockHarness;

  class MockOrbitControls {
    target = new threeMod.Vector3();
    enableDamping = false;
    dampingFactor = 0.05;
    minPolarAngle = 0;
    maxPolarAngle = Math.PI;
    minAzimuthAngle = -Infinity;
    maxAzimuthAngle = Infinity;
    minDistance = 0;
    maxDistance = Infinity;
    panSpeed = 1;
    private listeners = new Map<string, Set<() => void>>();

    update = mockVi.fn(() => false);
    dispose = mockVi.fn();
    addEventListener = mockVi.fn((type: string, listener: () => void) => {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(listener);
    });
    removeEventListener = mockVi.fn((type: string, listener: () => void) => {
      this.listeners.get(type)?.delete(listener);
    });

    emit(eventName: string) {
      const set = this.listeners.get(eventName);
      if (!set) return;
      for (const listener of Array.from(set)) {
        listener();
      }
    }

    getListenerCount(eventName: string): number {
      return this.listeners.get(eventName)?.size ?? 0;
    }

    constructor() {
      const harness = getHarness();
      if (harness) {
        harness.lastControls = this as unknown as MockControlsInstance;
      }
    }
  }

  return {
    OrbitControls: MockOrbitControls,
  };
});

const mockHarness = getMockHarness();

interface MockObserverHandles {
  resizeObserverDisconnect: ReturnType<typeof vi.fn>;
  intersectionObserverDisconnect: ReturnType<typeof vi.fn>;
  triggerIntersection: (isIntersecting: boolean) => void;
  triggerResize: (width: number, height: number) => void;
}

function installObserverMocks(): MockObserverHandles {
  const resizeObserverDisconnect = vi.fn();
  const intersectionObserverDisconnect = vi.fn();
  let resizeCb: ResizeObserverCallback | null = null;
  let resizeInstance: ResizeObserver | null = null;
  let intersectionCb: IntersectionObserverCallback | null = null;
  let intersectionInstance: IntersectionObserver | null = null;

  class MockResizeObserver {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = resizeObserverDisconnect;
    constructor(cb: ResizeObserverCallback) {
      resizeCb = cb;
      resizeInstance = this as unknown as ResizeObserver;
    }
  }

  class MockIntersectionObserver {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = intersectionObserverDisconnect;
    constructor(cb: IntersectionObserverCallback) {
      intersectionCb = cb;
      intersectionInstance = this as unknown as IntersectionObserver;
    }
  }

  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

  return {
    resizeObserverDisconnect,
    intersectionObserverDisconnect,
    triggerIntersection(isIntersecting: boolean) {
      if (intersectionCb && intersectionInstance) {
        intersectionCb(
          [{ isIntersecting } as IntersectionObserverEntry],
          intersectionInstance,
        );
      }
    },
    triggerResize(width: number, height: number) {
      if (resizeCb && resizeInstance) {
        resizeCb(
          [
            {
              contentRect: { width, height } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          resizeInstance,
        );
      }
    },
  };
}

interface RafController {
  pending: Map<number, FrameRequestCallback>;
  requestSpy: ReturnType<typeof vi.fn>;
  cancelSpy: ReturnType<typeof vi.fn>;
  flushOne: (timestamp?: number) => boolean;
}

function installRafMocks(): RafController {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const requestSpy = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  const cancelSpy = vi.fn((id: number) => {
    pending.delete(id);
  });

  vi.stubGlobal('requestAnimationFrame', requestSpy);
  vi.stubGlobal('cancelAnimationFrame', cancelSpy);

  return {
    pending,
    requestSpy,
    cancelSpy,
    flushOne(timestamp = 16) {
      const first = pending.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      pending.delete(id);
      cb(timestamp);
      return true;
    },
  };
}

function makeTestCharacters(): Office3DCharacterInput[] {
  return [
    {
      id: 'nOMWV1Hacco',
      kind: 'permanent',
      roleKey: 'clara',
      displayName: 'Clara',
      accent: 'violet',
      station: { x: 0, z: 0, facingY: 0, pose: 'idle' },
      bubble: '正在巡检',
      isSelected: true,
      isSpeaking: true,
      isWorkingRole: true,
      isClara: true,
      taskCount: 3,
    },
  ];
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

describe('Workstream 1: WebGL Context-Loss Recovery, Error Boundary Fallback & Resource Disposal', () => {
  beforeEach(() => {
    mockHarness.reset();
    setDocumentHidden(false);
    vi.spyOn(
      rigAdapterModule,
      'loadFlagshipCharacterRigAdapter',
    ).mockResolvedValue(null);
    vi.spyOn(
      furnitureUpgradesModule,
      'upgradeFurnitureWithGlbs',
    ).mockResolvedValue({
      status: 'failed',
      loadedAssets: [],
      failedAssets: [
        'glam-velvet-sofa.glb',
        'sheen-chair.glb',
        'potted-plant.glb',
        'coffee-mug.glb',
        'mech-keyboard.glb',
      ],
      loadedCount: 0,
      totalCount: 5,
      hasSeatingGlbs: false,
    });
  });

  afterEach(() => {
    cleanup();
    resetWebGLSupportCacheForTest();
    setDocumentHidden(false);
    mockHarness.reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('releases the temporary WebGL capability probe context via WEBGL_lose_context', () => {
    resetWebGLSupportCacheForTest();
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 Chrome/120.0.0.0',
    );
    const loseContextMock = vi.fn();
    const fakeGl = {
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext: loseContextMock } : null,
      ),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        (el as HTMLCanvasElement).getContext = vi.fn(
          () => fakeGl,
        ) as unknown as HTMLCanvasElement['getContext'];
      }
      return el;
    });

    expect(isWebGLAvailable()).toBe(true);
    expect(fakeGl.getExtension).toHaveBeenCalledWith('WEBGL_lose_context');
    expect(loseContextMock).toHaveBeenCalledTimes(1);
  });

  it('disposes officeScene instanced meshes without disposing sharedTemplateResource-flagged assets, and exposes disposeGlbTemplateCache', () => {
    const screenTextures = screenTexturesModule.createOfficeScreenTextures();
    const officeScene = officeSceneBuilder.buildOfficeScene(screenTextures);

    // Mark a synthetic mesh with sharedTemplateResource = true and verify dispose() skips it
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedMat = new THREE.MeshStandardMaterial();
    const sharedGeoDispose = vi.spyOn(sharedGeo, 'dispose');
    const sharedMatDispose = vi.spyOn(sharedMat, 'dispose');
    const sharedMesh = new THREE.Mesh(sharedGeo, sharedMat);
    sharedMesh.userData.sharedTemplateResource = true;
    officeScene.root.add(sharedMesh);

    // Track disposal of scene-owned InstancedMesh objects (slats, canopy, flutes, serverLeds)
    const instancedDisposeSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    officeScene.root.traverse((obj: THREE.Object3D) => {
      if (obj instanceof THREE.InstancedMesh && !obj.userData?.sharedTemplateResource) {
        instancedDisposeSpies.push(vi.spyOn(obj.geometry, 'dispose'));
      }
    });
    expect(instancedDisposeSpies.length).toBeGreaterThanOrEqual(4);

    officeScene.dispose();

    for (const spy of instancedDisposeSpies) {
      expect(spy).toHaveBeenCalled();
    }
    expect(sharedGeoDispose).not.toHaveBeenCalled();
    expect(sharedMatDispose).not.toHaveBeenCalled();

    // Clean up our synthetic test mesh manually
    sharedGeo.dispose();
    sharedMat.dispose();

    // disposeGlbTemplateCache resets cache cleanly
    disposeGlbTemplateCache();
    expect(getGlbTemplateCacheSize()).toBe(0);
  });

  it('degrades VirtualOfficeStage cleanly to 2D OfficeDioramaFallback when WebGL renderer initialization fails', async () => {
    allowConsoleErrorsInCurrentTest();
    mockHarness.rendererThrows = true;
    resetWebGLSupportCacheForTest();
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 Chrome/120.0.0.0',
    );
    // Make isWebGLAvailable() return true so VirtualOfficeStage mounts LazyOffice3DCanvas
    const fakeGl = {
      getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        (el as HTMLCanvasElement).getContext = vi.fn(
          () => fakeGl,
        ) as unknown as HTMLCanvasElement['getContext'];
      }
      return el;
    });

    const workflow = deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: DEMO_GITHUB_SNAPSHOT.pulls,
      workflowRuns: DEMO_GITHUB_SNAPSHOT.workflowRuns,
      latestCommit: DEMO_GITHUB_SNAPSHOT.latestCommit,
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });

    const { container } = renderComponent(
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

    // THREE.WebGLRenderer throws -> triggers onFatalError -> degrades to fallback2d
    await waitFor(
      () => {
        const stage = container.querySelector('[data-render-mode="fallback2d"]');
        expect(stage).not.toBeNull();
      },
      { timeout: 5000 },
    );
  });

  it('omits compact 26x26px role-initials badges while preserving expanded nameplates and speech bubbles for selected, working, and speaking characters', () => {
    installObserverMocks();
    installRafMocks();

    const characters: Office3DCharacterInput[] = [
      {
        id: 'nOMWV1Hacco',
        kind: 'permanent',
        roleKey: 'clara',
        displayName: 'Clara',
        accent: 'violet',
        station: { x: 0, z: 0, facingY: 0, pose: 'idle' },
        bubble: '正在巡检',
        isSelected: true,
        isSpeaking: true,
        isWorkingRole: true,
        isClara: true,
        taskCount: 3,
      },
      {
        id: 'yEfP99g5IZw',
        kind: 'permanent',
        roleKey: 'pm',
        displayName: '产品经理',
        accent: 'cyan',
        station: { x: 2, z: -1, facingY: 0, pose: 'sit_type' },
        bubble: '需求评审中',
        isSelected: false,
        isSpeaking: false,
        isWorkingRole: true,
        taskCount: 2,
      },
      {
        id: 'dev-lead-1',
        kind: 'permanent',
        roleKey: 'dev-lead',
        displayName: '技术负责人',
        accent: 'emerald',
        station: { x: -2, z: 1, facingY: 0, pose: 'idle' },
        bubble: '同步架构方案',
        isSelected: false,
        isSpeaking: true,
        isWorkingRole: false,
        taskCount: 1,
      },
      {
        id: 'idle-artist',
        kind: 'permanent',
        roleKey: 'artist',
        displayName: '美工妹子',
        accent: 'amber',
        station: { x: 4, z: 2, facingY: 0, pose: 'idle' },
        bubble: '待命中',
        isSelected: false,
        isSpeaking: false,
        isWorkingRole: false,
      },
    ];

    const { container } = renderComponent(
      <Office3DCanvas
        characters={characters}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId="nOMWV1Hacco"
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-testid="office-3d-canvas"]')).not.toBeNull();
    expect(container.querySelector('.office-3d-overlay-layer')).not.toBeNull();

    // Zero compact 26x26px role-initials badges
    expect(container.querySelectorAll('.office-3d-dot-badge')).toHaveLength(0);
    expect(container.querySelectorAll('.office-3d-dot-glyph')).toHaveLength(0);
    expect(container.querySelectorAll('.office-3d-tag.is-compact')).toHaveLength(0);

    // Idle character renders no overhead tag at all
    expect(container.querySelector('[data-testid="office-3d-tag-idle-artist"]')).toBeNull();

    // Selected, working, and speaking characters render expanded tags with pills and bubbles
    const expandedTags = container.querySelectorAll('.office-3d-tag.is-expanded');
    expect(expandedTags).toHaveLength(3);
    expect(container.querySelector('[data-testid="office-3d-tag-nOMWV1Hacco"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="office-3d-tag-yEfP99g5IZw"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="office-3d-tag-dev-lead-1"]')).not.toBeNull();
    expect(container.querySelectorAll('.office-3d-pill')).toHaveLength(3);
    expect(container.querySelectorAll('.office-3d-bubble')).toHaveLength(3);
  });

  it('clears focusedCharacterId via onResetFocus when selecting a non-overview camera preset without snapping back to overview', async () => {
    installObserverMocks();
    installRafMocks();
    const onResetFocus = vi.fn();
    const characters = makeTestCharacters();

    const { container, rerender } = renderComponent(
      <Office3DCanvas
        characters={characters}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId="nOMWV1Hacco"
        onSelectCharacter={vi.fn()}
        onResetFocus={onResetFocus}
        onFatalError={vi.fn()}
      />,
    );

    const presetButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.office-camera-btn:not(.is-reset)'),
    );
    expect(presetButtons.length).toBeGreaterThanOrEqual(2);
    const nonOverviewBtn = presetButtons[1];
    act(() => {
      nonOverviewBtn.click();
    });

    expect(onResetFocus).toHaveBeenCalledTimes(1);

    // Parent responds to onResetFocus by setting focusedCharacterId={null};
    // Office3DCanvas must keep the selected non-overview preset active rather than snapping back to overview.
    rerender(
      <Office3DCanvas
        characters={characters}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onResetFocus={onResetFocus}
        onFatalError={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(nonOverviewBtn.getAttribute('aria-pressed')).toBe('true');
      expect(presetButtons[0].getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('handles webglcontextlost and webglcontextrestored by preventing default, cancelling RAF, rebuilding PMREM env map, and resuming playback', () => {
    vi.useFakeTimers();
    installObserverMocks();
    const raf = installRafMocks();
    const onFatalError = vi.fn();

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={onFatalError}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    expect(renderer).not.toBeNull();
    expect(raf.pending.size).toBe(1);
    // PMREM has not run synchronously during mount before frame 0
    expect(mockHarness.pmremInstances).toHaveLength(0);
    expect(mockHarness.envTargets).toHaveLength(0);

    // Flush frame 0: PMREM bakes before renderer.render() and disposes PMREMGenerator immediately
    expect(raf.flushOne(16)).toBe(true);
    expect(mockHarness.pmremInstances).toHaveLength(1);
    expect(mockHarness.envTargets).toHaveLength(1);

    const initialPmrem = mockHarness.pmremInstances[0];
    const initialEnvTarget = mockHarness.envTargets[0];
    expect(initialPmrem.fromScene).toHaveBeenCalledTimes(1);
    expect(initialPmrem.dispose).toHaveBeenCalledTimes(1);
    expect(initialEnvTarget.dispose).toHaveBeenCalledTimes(0);

    // Dispatch webglcontextlost
    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    renderer.domElement.dispatchEvent(lostEvent);

    expect(lostEvent.defaultPrevented).toBe(true);
    expect(raf.cancelSpy).toHaveBeenCalled();
    expect(raf.pending.size).toBe(0);

    // Restore before 5s timeout elapses
    vi.advanceTimersByTime(WEBGL_CONTEXT_RESTORE_TIMEOUT_MS - 1000);
    expect(onFatalError).not.toHaveBeenCalled();

    renderer.shadowMap.needsUpdate = false;
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));

    // Environment map rebuilt: previous envTarget disposed, new temporary PMREMGenerator baked & disposed
    expect(initialEnvTarget.dispose).toHaveBeenCalledTimes(1);
    expect(initialPmrem.dispose).toHaveBeenCalledTimes(1);
    expect(mockHarness.pmremInstances).toHaveLength(2);
    expect(mockHarness.envTargets).toHaveLength(2);
    expect(mockHarness.pmremInstances[1].fromScene).toHaveBeenCalledTimes(1);
    expect(mockHarness.pmremInstances[1].dispose).toHaveBeenCalledTimes(1);
    expect(renderer.shadowMap.needsUpdate).toBe(true);

    // RAF playback resumed and advancing past timeout does NOT trigger fatal error
    expect(raf.pending.size).toBe(1);
    vi.advanceTimersByTime(WEBGL_CONTEXT_RESTORE_TIMEOUT_MS + 1000);
    expect(onFatalError).not.toHaveBeenCalled();

    // Flushing resumed RAF renders a frame cleanly (frame 0 + post-restore frame)
    expect(raf.flushOne(32)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it('triggers onFatalError when webglcontextlost is not restored within WEBGL_CONTEXT_RESTORE_TIMEOUT_MS (5000ms)', () => {
    vi.useFakeTimers();
    installObserverMocks();
    installRafMocks();
    const onFatalError = vi.fn();

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={onFatalError}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    renderer.domElement.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);

    vi.advanceTimersByTime(WEBGL_CONTEXT_RESTORE_TIMEOUT_MS - 1);
    expect(onFatalError).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onFatalError).toHaveBeenCalledTimes(1);
    expect(onFatalError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect((onFatalError.mock.calls[0][0] as Error).message).toMatch(
      /timed out/i,
    );
  });

  it('pauses and resumes RAF playback in response to document visibilitychange and IntersectionObserver', () => {
    const observers = installObserverMocks();
    const raf = installRafMocks();

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    expect(raf.pending.size).toBe(1);

    // Tab becomes hidden -> RAF cancels
    setDocumentHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(raf.cancelSpy).toHaveBeenCalled();
    expect(raf.pending.size).toBe(0);

    // Tab becomes visible again -> RAF resumes
    setDocumentHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(raf.pending.size).toBe(1);

    // Canvas scrolls out of viewport -> RAF cancels
    observers.triggerIntersection(false);
    expect(raf.pending.size).toBe(0);

    // Canvas scrolls back into viewport -> RAF resumes
    observers.triggerIntersection(true);
    expect(raf.pending.size).toBe(1);
  });

  it('renders a single paused frame when OrbitControls emits change while isPaused is true', () => {
    installObserverMocks();
    const raf = installRafMocks();

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        isPaused={true}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    const controls = mockHarness.lastControls!;

    // Flush the initial paused frame scheduled on mount
    expect(raf.pending.size).toBe(1);
    expect(raf.flushOne(16)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    // Paused mode does not schedule a continuous RAF loop
    expect(raf.pending.size).toBe(0);

    // Emitting a controls 'change' event schedules exactly one paused frame
    controls.emit('change');
    expect(raf.pending.size).toBe(1);
    expect(raf.flushOne(32)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(raf.pending.size).toBe(0);
  });

  it('clears timers, disconnects observers, removes listeners, and disposes GPU resources on unmount', () => {
    vi.useFakeTimers();
    const observers = installObserverMocks();
    const raf = installRafMocks();

    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

    let officeSceneDisposeSpy: ReturnType<typeof vi.spyOn> | null = null;
    const origBuildOfficeScene = officeSceneBuilder.buildOfficeScene;
    vi.spyOn(officeSceneBuilder, 'buildOfficeScene').mockImplementation((textures) => {
      const built = origBuildOfficeScene(textures);
      officeSceneDisposeSpy = vi.spyOn(built, 'dispose');
      return built;
    });

    let screenTexturesDisposeSpy: ReturnType<typeof vi.spyOn> | null = null;
    const origCreateScreenTextures = screenTexturesModule.createOfficeScreenTextures;
    vi.spyOn(screenTexturesModule, 'createOfficeScreenTextures').mockImplementation(
      (snapshot) => {
        const textures = origCreateScreenTextures(snapshot);
        screenTexturesDisposeSpy = vi.spyOn(textures, 'dispose');
        return textures;
      },
    );

    const rigDisposeSpy = vi.spyOn(
      rigAdapterModule.PlaceholderRigAdapter.prototype,
      'dispose',
    );

    const { unmount } = renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    const controls = mockHarness.lastControls!;
    // Flush frame 0 so PMREM bakes before render, immediately disposes generator, and retains envTarget until unmount
    expect(raf.flushOne(16)).toBe(true);
    const pmrem = mockHarness.pmremInstances[0];
    const envTarget = mockHarness.envTargets[0];
    expect(pmrem).toBeDefined();
    expect(envTarget).toBeDefined();
    expect(pmrem.dispose).toHaveBeenCalledTimes(1);
    expect(envTarget.dispose).toHaveBeenCalledTimes(0);
    const canvasRemoveSpy = vi.spyOn(renderer.domElement, 'removeEventListener');

    // Start a pending context-lost timeout so unmount must clear it too
    renderer.domElement.dispatchEvent(
      new Event('webglcontextlost', { cancelable: true }),
    );

    unmount();

    // Timers & RAF cleared
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(raf.pending.size).toBe(0);

    // Observers disconnected
    expect(observers.resizeObserverDisconnect).toHaveBeenCalledTimes(1);
    expect(observers.intersectionObserverDisconnect).toHaveBeenCalledTimes(1);

    // Listeners removed
    expect(docRemoveSpy).toHaveBeenCalledWith(
      'visibilitychange',
      expect.any(Function),
    );
    expect(canvasRemoveSpy).toHaveBeenCalledWith(
      'webglcontextlost',
      expect.any(Function),
      false,
    );
    expect(canvasRemoveSpy).toHaveBeenCalledWith(
      'webglcontextrestored',
      expect.any(Function),
      false,
    );
    expect(controls.removeEventListener).toHaveBeenCalledWith(
      'start',
      expect.any(Function),
    );
    expect(controls.removeEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    );
    expect(controls.getListenerCount('change')).toBe(0);

    // GPU & scene resources disposed
    expect(rigDisposeSpy).toHaveBeenCalled();
    expect(officeSceneDisposeSpy).toHaveBeenCalledTimes(1);
    expect(screenTexturesDisposeSpy).toHaveBeenCalledTimes(1);
    expect(controls.dispose).toHaveBeenCalledTimes(1);
    expect(envTarget.dispose).toHaveBeenCalledTimes(1);
    expect(pmrem.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.domElement.parentNode).toBeNull();
  });

  it('exposes data-glb-furniture="partial" and data-glb-furniture-failed when furniture upgrades partially fail', async () => {
    installObserverMocks();
    installRafMocks();
    vi.spyOn(
      furnitureUpgradesModule,
      'upgradeFurnitureWithGlbs',
    ).mockResolvedValue({
      status: 'partial',
      loadedAssets: [
        'glam-velvet-sofa.glb',
        'sheen-chair.glb',
        'potted-plant.glb',
        'coffee-mug.glb',
      ],
      failedAssets: ['mech-keyboard.glb'],
      loadedCount: 4,
      totalCount: 5,
      hasSeatingGlbs: true,
    });

    const { getByTestId } = renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const shell = getByTestId('office-3d-canvas');
    expect(shell.getAttribute('data-glb-furniture')).toBe('partial');
    expect(shell.getAttribute('data-glb-furniture-failed')).toBe('mech-keyboard.glb');
  });

  it('syncs hitProxy.userData.kind when an ambient collaborator activates to temp and retries failed GLB upgrades with a bounded cap', async () => {
    installObserverMocks();
    installRafMocks();

    const loadRigSpy = vi
      .spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter')
      .mockRejectedValueOnce(new Error('transient network failure'))
      .mockResolvedValue(null);

    const onSelectCharacter = vi.fn();
    const baseChar = makeTestCharacters()[0];
    const initialChars: Office3DCharacterInput[] = [
      {
        ...baseChar,
        id: 'temp-dev-eng',
        kind: 'ambient',
        roleKey: 'dev-eng',
        dispatchedByLoopId: 'bJ12_be9kYk',
      },
    ];

    const { rerender } = renderComponent(
      <Office3DCanvas
        characters={initialChars}
        isEntranceActive={false}
        isHoloActive={false}
        onSelectCharacter={onSelectCharacter}
        onFatalError={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(loadRigSpy).toHaveBeenCalledTimes(1);

    // Promote character from ambient -> temp on re-render (triggers syncCharacters + bounded retry)
    const activatedChars: Office3DCharacterInput[] = [
      {
        ...initialChars[0],
        kind: 'temp',
        station: {
          ...initialChars[0].station,
          x: initialChars[0].station.x + 1.0,
        },
      },
    ];

    rerender(
      <Office3DCanvas
        characters={activatedChars}
        isEntranceActive={false}
        isHoloActive={false}
        onSelectCharacter={onSelectCharacter}
        onFatalError={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Failed first attempt must be retried on subsequent syncCharacters
    expect(loadRigSpy).toHaveBeenCalledTimes(2);

    // Trigger additional syncs to verify bounded attempt cap (max 3 attempts)
    for (let i = 0; i < 4; i += 1) {
      rerender(
        <Office3DCanvas
          characters={[
            {
              ...activatedChars[0],
              station: {
                ...activatedChars[0].station,
                x: activatedChars[0].station.x + (i + 1) * 0.5,
              },
            },
          ]}
          isEntranceActive={false}
          isHoloActive={false}
          onSelectCharacter={onSelectCharacter}
          onFatalError={vi.fn()}
        />,
      );
      await act(async () => {
        await Promise.resolve();
      });
    }
    expect(loadRigSpy.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('bakes PMREM environment before frame 0 renders after GLB fetches start and disposes PMREMGenerator immediately', () => {
    vi.useFakeTimers();
    installObserverMocks();
    const raf = installRafMocks();
    const callOrder: string[] = [];

    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockImplementation(async () => {
      callOrder.push('upgradeFurnitureWithGlbs');
      expect(mockHarness.pmremInstances).toHaveLength(0);
      return {
        status: 'loaded',
        loadedAssets: [],
        failedAssets: [],
        loadedCount: 0,
        totalCount: 5,
        hasSeatingGlbs: false,
      };
    });

    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockImplementation(async () => {
      callOrder.push('loadFlagshipCharacterRigAdapter');
      expect(mockHarness.pmremInstances).toHaveLength(0);
      return null;
    });

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    // Both furniture and character GLB loads started synchronously before any PMREM baking
    expect(callOrder).toContain('upgradeFurnitureWithGlbs');
    expect(callOrder).toContain('loadFlagshipCharacterRigAdapter');
    expect(mockHarness.pmremInstances).toHaveLength(0);

    // Assert PMREM has already baked & disposed its generator when renderer.render() runs on frame 0
    const renderer = mockHarness.lastRenderer!;
    let pmremCountDuringFirstRender = -1;
    let pmremDisposedDuringFirstRender = -1;
    renderer.render.mockImplementationOnce(() => {
      pmremCountDuringFirstRender = mockHarness.pmremInstances.length;
      pmremDisposedDuringFirstRender =
        mockHarness.pmremInstances[0]?.dispose.mock.calls.length ?? 0;
    });

    expect(raf.flushOne(16)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(pmremCountDuringFirstRender).toBe(1);
    expect(pmremDisposedDuringFirstRender).toBe(1);
    expect(mockHarness.pmremInstances).toHaveLength(1);
    expect(mockHarness.pmremInstances[0].fromScene).toHaveBeenCalledTimes(1);
    expect(mockHarness.pmremInstances[0].dispose).toHaveBeenCalledTimes(1);
    expect(mockHarness.envTargets).toHaveLength(1);
  });

  it('allocates zero PMREM targets if unmount or webglcontextlost occurs before frame 0', () => {
    vi.useFakeTimers();
    installObserverMocks();
    installRafMocks();

    // Case 1: unmount before frame 0 runs
    const { unmount } = renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );
    expect(mockHarness.pmremInstances).toHaveLength(0);
    unmount();
    vi.advanceTimersByTime(500);
    expect(mockHarness.pmremInstances).toHaveLength(0);
    expect(mockHarness.envTargets).toHaveLength(0);

    // Case 2: webglcontextlost before frame 0 runs
    mockHarness.reset();
    const raf2 = installRafMocks();
    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );
    const renderer2 = mockHarness.lastRenderer!;
    expect(mockHarness.pmremInstances).toHaveLength(0);
    renderer2.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(raf2.pending.size).toBe(0);
    vi.advanceTimersByTime(500);
    expect(mockHarness.pmremInstances).toHaveLength(0);
    expect(mockHarness.envTargets).toHaveLength(0);
  });

  it('completes paused initial render in a single draw with PMREM IBL attached and generator disposed', () => {
    vi.useFakeTimers();
    installObserverMocks();
    const raf = installRafMocks();

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        isPaused={true}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    // Frame 0 paused render bakes PMREM before draw and finishes in a single draw
    expect(raf.pending.size).toBe(1);
    expect(raf.flushOne(16)).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(raf.pending.size).toBe(0);
    expect(mockHarness.pmremInstances).toHaveLength(1);
    expect(mockHarness.pmremInstances[0].fromScene).toHaveBeenCalledTimes(1);
    expect(mockHarness.pmremInstances[0].dispose).toHaveBeenCalledTimes(1);
    expect(mockHarness.envTargets).toHaveLength(1);

    // No deferred timer schedules a redundant second draw
    vi.advanceTimersByTime(300);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(raf.pending.size).toBe(0);
  });

  it('bakes static shadow map with autoUpdate=false and updates needsUpdate only on mount, GLB furniture upgrade, and context restore', async () => {
    installObserverMocks();
    installRafMocks();

    let resolveFurniture!: (value: furnitureUpgradesModule.FurnitureGlbUpgradeResult) => void;
    const furniturePromise = new Promise<furnitureUpgradesModule.FurnitureGlbUpgradeResult>(
      (resolve) => {
        resolveFurniture = resolve;
      },
    );
    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockReturnValue(
      furniturePromise,
    );

    renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    const renderer = mockHarness.lastRenderer!;
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(renderer.shadowMap.autoUpdate).toBe(false);
    expect(renderer.shadowMap.needsUpdate).toBe(true);

    // Simulate Three.js clearing needsUpdate after initial bake
    renderer.shadowMap.needsUpdate = false;

    // Resolving furniture GLB upgrade triggers a single shadow-map rebake
    await act(async () => {
      resolveFurniture({
        status: 'loaded',
        loadedAssets: ['glam-velvet-sofa.glb', 'sheen-chair.glb', 'potted-plant.glb'],
        failedAssets: [],
        loadedCount: 3,
        totalCount: 5,
        hasSeatingGlbs: true,
      });
      await furniturePromise;
    });
    expect(renderer.shadowMap.needsUpdate).toBe(true);

    // Context restore also triggers a shadow-map rebake
    renderer.shadowMap.needsUpdate = false;
    renderer.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    expect(renderer.shadowMap.autoUpdate).toBe(false);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
  });

  it('dynamically imports and mounts ProceduralRigAdapter fallback only when a flagship GLB fails to load', async () => {
    installObserverMocks();
    installRafMocks();
    const proceduralModule = await import('../three/proceduralRigAdapter');
    const procUpdateSpy = vi.spyOn(
      proceduralModule.ProceduralRigAdapter.prototype,
      'updatePose',
    );
    const procDisposeSpy = vi.spyOn(
      proceduralModule.ProceduralRigAdapter.prototype,
      'dispose',
    );
    const placeholderDisposeSpy = vi.spyOn(
      rigAdapterModule.PlaceholderRigAdapter.prototype,
      'dispose',
    );
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockRejectedValue(
      new Error('simulated GLB 404'),
    );

    const { unmount } = renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    // Flush microtasks for rejected GLB load -> dynamic import('../three/proceduralRigAdapter')
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // PlaceholderRigAdapter was disposed and replaced by dynamically imported ProceduralRigAdapter
    expect(placeholderDisposeSpy).toHaveBeenCalled();
    expect(procUpdateSpy).toHaveBeenCalled();

    unmount();
    expect(procDisposeSpy).toHaveBeenCalled();
  });

  it('updates data-glb-rigs via ref without triggering React re-renders as flagship GLB rigs load', async () => {
    installObserverMocks();
    installRafMocks();
    const loadedRoles: string[] = [];
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockImplementation(
      async (characterId, kind, role) => {
        loadedRoles.push(role);
        const mockModel = new THREE.Group();
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 1.68, 0.3),
          new THREE.MeshStandardMaterial(),
        );
        mesh.position.y = 0.84;
        mockModel.add(mesh);
        return new rigAdapterModule.GlbSkinnedRigAdapter(
          characterId,
          kind,
          rigAdapterModule.FLAGSHIP_CHARACTER_CONFIGS[role]!,
          mockModel,
        );
      },
    );

    const multiChars: Office3DCharacterInput[] = [
      ...makeTestCharacters(),
      {
        ...makeTestCharacters()[0],
        id: 'dev-lead-1',
        roleKey: 'dev-lead',
        displayName: 'Dev Lead',
        isSelected: false,
      },
      {
        ...makeTestCharacters()[0],
        id: 'pm-1',
        roleKey: 'pm',
        displayName: 'PM',
        isSelected: false,
      },
    ];

    let renderCommits = 0;
    const { getByTestId, unmount } = renderComponent(
      <Profiler
        id="office-3d-canvas"
        onRender={() => {
          renderCommits += 1;
        }}
      >
        <Office3DCanvas
          characters={multiChars}
          isEntranceActive={false}
          isHoloActive={false}
          isBreakMode={false}
          lifecyclePhase="working"
          focusedCharacterId={null}
          onSelectCharacter={vi.fn()}
          onFatalError={vi.fn()}
        />
      </Profiler>,
    );

    const commitsAfterMount = renderCommits;
    const shell = getByTestId('office-3d-canvas');

    await waitFor(() => {
      const rigsAttr = shell.getAttribute('data-glb-rigs') ?? '';
      const rigList = rigsAttr.split(',').filter(Boolean);
      expect(rigList).toContain('clara');
      expect(rigList).toContain('dev-lead');
      expect(rigList).toContain('pm');
    });

    expect(loadedRoles).toHaveLength(3);
    // Zero extra React re-renders triggered by flagship GLB rig completions
    expect(renderCommits).toBe(commitsAfterMount);

    unmount();
  });

  it('aborts furniture and character GLB loads on unmount without triggering ProceduralRigAdapter fallback', async () => {
    installObserverMocks();
    installRafMocks();

    let capturedFurnitureSignal: AbortSignal | undefined;
    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockImplementation(
      (ctx, signal) => {
        capturedFurnitureSignal = signal ?? ctx.signal;
        return new Promise((_resolve, reject) => {
          capturedFurnitureSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('The operation was aborted.', 'AbortError')),
            { once: true },
          );
        });
      },
    );

    const charSignals: Array<AbortSignal | undefined> = [];
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockImplementation(
      (_charId, _kind, _role, signal) => {
        charSignals.push(signal);
        return new Promise((_resolve, reject) => {
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('The operation was aborted.', 'AbortError')),
            { once: true },
          );
        });
      },
    );

    const proceduralMod = await import('../three/proceduralRigAdapter');
    const procCtorSpy = vi.spyOn(proceduralMod, 'ProceduralRigAdapter');

    const { unmount } = renderComponent(
      <Office3DCanvas
        characters={makeTestCharacters()}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    expect(capturedFurnitureSignal).toBeDefined();
    expect(capturedFurnitureSignal?.aborted).toBe(false);
    expect(charSignals.length).toBeGreaterThan(0);

    unmount();

    expect(capturedFurnitureSignal?.aborted).toBe(true);
    for (const sig of charSignals) {
      expect(sig?.aborted).toBe(true);
    }

    // Flush microtasks/promises to verify aborted .catch() never instantiates ProceduralRigAdapter
    await new Promise((r) => setTimeout(r, 20));
    expect(procCtorSpy).not.toHaveBeenCalled();
  });

  it('re-syncs renderer.setPixelRatio (capped at 2) before setSize when ResizeObserver fires', () => {
    const observers = installObserverMocks();
    installRafMocks();
    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockReturnValue(
      new Promise(() => {}),
    );
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockReturnValue(
      new Promise(() => {}),
    );

    const originalDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });

    try {
      const { unmount } = renderComponent(
        <Office3DCanvas
          characters={makeTestCharacters()}
          isEntranceActive={false}
          isHoloActive={false}
          isBreakMode={false}
          lifecyclePhase="working"
          focusedCharacterId={null}
          onSelectCharacter={vi.fn()}
          onFatalError={vi.fn()}
        />,
      );

      const renderer = mockHarness.lastRenderer!;
      renderer.setPixelRatio.mockClear();
      renderer.setSize.mockClear();

      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });
      observers.triggerResize(960, 640);

      expect(renderer.setPixelRatio).toHaveBeenCalledTimes(1);
      expect(renderer.setPixelRatio).toHaveBeenCalledWith(2);
      expect(renderer.setSize).toHaveBeenCalledWith(960, 640);
      expect(renderer.setPixelRatio.mock.invocationCallOrder[0]).toBeLessThan(
        renderer.setSize.mock.invocationCallOrder[0],
      );

      unmount();
    } finally {
      if (originalDpr) {
        Object.defineProperty(window, 'devicePixelRatio', originalDpr);
      } else {
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
      }
    }
  });

  it('refreshes selection ring via updatePose(dt=0) and speech bubble visibility on paused frames without advancing animTime', async () => {
    installObserverMocks();
    const raf = installRafMocks();
    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockReturnValue(
      new Promise(() => {}),
    );

    let updatePoseSpy: ReturnType<typeof vi.spyOn> | null = null;
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockImplementation(
      async (characterId, kind, role) => {
        const mockModel = new THREE.Group();
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 1.68, 0.3),
          new THREE.MeshStandardMaterial(),
        );
        mesh.position.y = 0.84;
        mockModel.add(mesh);
        const rig = new rigAdapterModule.GlbSkinnedRigAdapter(
          characterId,
          kind,
          rigAdapterModule.FLAGSHIP_CHARACTER_CONFIGS[role]!,
          mockModel,
        );
        updatePoseSpy = vi.spyOn(rig, 'updatePose');
        return rig;
      },
    );

    const baseChars: Office3DCharacterInput[] = [
      {
        ...makeTestCharacters()[0],
        isSelected: false,
        isSpeaking: false,
        bubble: undefined,
      },
    ];

    const { rerender, unmount } = renderComponent(
      <Office3DCanvas
        characters={baseChars}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        isPaused={true}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(updatePoseSpy).not.toBeNull();
    });
    // Flush initial paused frame
    act(() => {
      raf.flushOne(1000);
    });
    updatePoseSpy!.mockClear();

    // Select character and attach a speech bubble while paused
    const selectedChars: Office3DCharacterInput[] = [
      {
        ...baseChars[0],
        isSelected: true,
        isSpeaking: true,
        bubble: '测试气泡',
      },
    ];
    rerender(
      <Office3DCanvas
        characters={selectedChars}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        isPaused={true}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    act(() => {
      raf.flushOne(5000);
    });

    expect(updatePoseSpy).toHaveBeenCalled();
    const lastCall = updatePoseSpy!.mock.calls[updatePoseSpy!.mock.calls.length - 1];
    // updatePose(pose, speed, animTime, dt, isHighlighted, isSyncPulsing, opts)
    expect(lastCall[2]).toBe(0); // animTime frozen (did not advance from 0)
    expect(lastCall[3]).toBe(0); // dt === 0 on paused frame
    expect(lastCall[4]).toBe(true); // selection ring highlight synced

    unmount();
  });

  it('resets hasSwappedRigInBurst after pendingRigSwapChain drains so a later isolated rig swap skips setTimeout(0)', async () => {
    installObserverMocks();
    installRafMocks();
    vi.spyOn(furnitureUpgradesModule, 'upgradeFurnitureWithGlbs').mockReturnValue(
      new Promise(() => {}),
    );

    const makeMockGlbRig = (
      characterId: string,
      kind: Office3DCharacterInput['kind'],
      role: Office3DCharacterInput['roleKey'],
    ) => {
      const mockModel = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 1.68, 0.3),
        new THREE.MeshStandardMaterial(),
      );
      mesh.position.y = 0.84;
      mockModel.add(mesh);
      return new rigAdapterModule.GlbSkinnedRigAdapter(
        characterId,
        kind,
        rigAdapterModule.FLAGSHIP_CHARACTER_CONFIGS[role]!,
        mockModel,
      );
    };

    const resolvers = new Map<string, (rig: rigAdapterModule.GlbSkinnedRigAdapter) => void>();
    vi.spyOn(rigAdapterModule, 'loadFlagshipCharacterRigAdapter').mockImplementation(
      (characterId, kind, role) =>
        new Promise((resolve) => {
          resolvers.set(characterId, () => resolve(makeMockGlbRig(characterId, kind, role)));
        }),
    );

    const baseChar = makeTestCharacters()[0];
    const chars: Office3DCharacterInput[] = [
      baseChar,
      {
        ...baseChar,
        id: 'dev-lead-isolated',
        roleKey: 'dev-lead',
        displayName: 'Dev Lead',
        isSelected: false,
      },
    ];

    const { getByTestId, unmount } = renderComponent(
      <Office3DCanvas
        characters={chars}
        isEntranceActive={false}
        isHoloActive={false}
        isBreakMode={false}
        lifecyclePhase="working"
        focusedCharacterId={null}
        onSelectCharacter={vi.fn()}
        onFatalError={vi.fn()}
      />,
    );

    const shell = getByTestId('office-3d-canvas');
    // Resolve first character and let the burst drain completely
    resolvers.get(baseChar.id)?.(null as unknown as rigAdapterModule.GlbSkinnedRigAdapter);
    await waitFor(() => {
      expect(shell.getAttribute('data-glb-rigs')).toContain('clara');
    });

    // Now spy on window.setTimeout(fn, 0) before resolving the isolated second character;
    // because hasSwappedRigInBurst reset to false, the swap completes in microtasks with 0 setTimeout(0) calls.
    const zeroTimeoutSpy = vi.spyOn(window, 'setTimeout');
    resolvers.get('dev-lead-isolated')?.(null as unknown as rigAdapterModule.GlbSkinnedRigAdapter);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(shell.getAttribute('data-glb-rigs')).toContain('dev-lead');
    const zeroDelayCalls = zeroTimeoutSpy.mock.calls.filter((call) => call[1] === 0);
    expect(zeroDelayCalls).toHaveLength(0);
    zeroTimeoutSpy.mockRestore();

    unmount();
  });
});
