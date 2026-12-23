import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import {
  isWebGLAvailable,
  resetWebGLSupportCacheForTest,
} from '../three/webglSupport';
import {
  disposeGlbTemplateCache,
  getGlbTemplateCacheSize,
} from '../three/glbAssetLoader';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import {
  Office3DCanvas,
  type Office3DCharacterInput,
} from '../components/Office3DCanvas';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';
import { SEED_LOOPS } from '../data/seedData';

describe('Workstream 1: WebGL Context-Loss Recovery, Error Boundary Fallback & Resource Disposal', () => {
  afterEach(() => {
    cleanup();
    resetWebGLSupportCacheForTest();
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
    const screenTextures = createOfficeScreenTextures();
    const officeScene = buildOfficeScene(screenTextures);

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

    // Silence expected React error boundary / WebGL constructor error logs in test stderr
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const workflow = deriveLiveWorkflowState({
      githubSource: 'demo',
      pulls: DEMO_GITHUB_SNAPSHOT.pulls,
      workflowRuns: DEMO_GITHUB_SNAPSHOT.workflowRuns,
      latestCommit: DEMO_GITHUB_SNAPSHOT.latestCommit,
      fallbackState: DEFAULT_WORKFLOW_STATE,
    });

    const { container } = render(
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

    // THREE.WebGLRenderer will throw in jsdom -> triggers onFatalError or Office3DErrorBoundary -> degrades to fallback2d
    await waitFor(
      () => {
        const stage = container.querySelector('[data-render-mode="fallback2d"]');
        expect(stage).not.toBeNull();
      },
      { timeout: 5000 },
    );
  });

  it('omits compact 26x26px overhead role-initials badges while preserving expanded selected/working/speaking tags and bubbles', () => {
    // Silence expected jsdom WebGLRenderer constructor error log in test stderr
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const characters: Office3DCharacterInput[] = [
      {
        id: 'nOMWV1Hacco',
        kind: 'permanent',
        roleKey: 'clara',
        displayName: 'Clara',
        accent: 'violet',
        station: { x: 0, z: 0, facingY: 0, pose: 'idle' },
        bubble: '开发派单 · 48%',
        isSelected: true,
        isSpeaking: false,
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
        isWorkingRole: false,
        taskCount: 2,
      },
      {
        id: 'dev-speaking',
        kind: 'permanent',
        roleKey: 'dev-lead',
        displayName: '研发主管',
        accent: 'emerald',
        station: { x: -2, z: -1, facingY: 0, pose: 'idle' },
        bubble: '正在交接 PR 审查',
        isSelected: false,
        isSpeaking: true,
        isWorkingRole: false,
        taskCount: 1,
      },
    ];

    const { container } = render(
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

    // Compact 26x26px role-initials circle badges are completely removed
    expect(container.querySelectorAll('.office-3d-dot-badge')).toHaveLength(0);
    expect(container.querySelectorAll('.office-3d-dot-glyph')).toHaveLength(0);
    expect(container.querySelectorAll('.office-3d-tag.is-compact')).toHaveLength(0);
    expect(container.querySelector('[data-testid="office-3d-tag-yEfP99g5IZw"]')).toBeNull();

    // Expanded tags (selected/working Clara + speaking dev-lead) and their bubbles remain intact
    const claraTag = container.querySelector('[data-testid="office-3d-tag-nOMWV1Hacco"]');
    expect(claraTag).not.toBeNull();
    expect(claraTag?.getAttribute('data-expanded')).toBe('true');
    expect(claraTag?.querySelector('.office-3d-pill')?.textContent).toContain('Clara');
    expect(claraTag?.querySelector('.office-3d-bubble')?.textContent).toBe('开发派单 · 48%');

    const devTag = container.querySelector('[data-testid="office-3d-tag-dev-speaking"]');
    expect(devTag).not.toBeNull();
    expect(devTag?.getAttribute('data-expanded')).toBe('true');
    expect(devTag?.querySelector('.office-3d-pill')?.textContent).toContain('研发主管');
    expect(devTag?.querySelector('.office-3d-bubble')?.textContent).toBe('正在交接 PR 审查');
  });
});
