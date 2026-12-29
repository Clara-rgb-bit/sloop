import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as glbAssetLoader from '../three/glbAssetLoader';
import {
  FURNITURE_GLB_ASSETS,
  upgradeFurnitureWithGlbs,
  type FurnitureGlbUpgradeContext,
} from '../three/scene/furnitureUpgrades';

function createFakeGlbTemplate(): GLTF {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.5, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x334155 }),
  );
  mesh.position.y = 0.25;
  group.add(mesh);
  return {
    scene: group,
    scenes: [group],
    animations: [],
    cameras: [],
    asset: {},
    parser: {} as GLTF['parser'],
    userData: {},
  };
}

function createUpgradeContext(disposed = false): FurnitureGlbUpgradeContext {
  const glbUpgradeRoot = new THREE.Group();
  const proceduralSofaGroup = new THREE.Group();
  const plantGroup = new THREE.Group();
  const chairGroup = new THREE.Group();
  const keyboardMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.02, 0.14),
    new THREE.MeshStandardMaterial(),
  );

  return {
    glbUpgradeRoot,
    proceduralSofaGroup,
    proceduralPlants: [
      { group: plantGroup, x: -9.5, z: -2.0, scale: 1, maxRadius: 0.35, maxHeight: 1.1 },
    ],
    proceduralMeetingChairs: [
      { group: chairGroup, x: 1.0, z: -2.5, facingY: 0 },
    ],
    proceduralKeyboards: [
      { mesh: keyboardMesh, x: -4.2, y: 0.776, z: 3.6, facingY: 0 },
    ],
    isDisposed: () => disposed,
  };
}

describe('upgradeFurnitureWithGlbs (per-asset status & warning diagnostics)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns status="loaded" with 5/5 loadedAssets and hasSeatingGlbs=true when all furniture GLBs succeed', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(glbAssetLoader, 'loadCachedGlb').mockImplementation(async () =>
      createFakeGlbTemplate(),
    );

    const ctx = createUpgradeContext(false);
    const result = await upgradeFurnitureWithGlbs(ctx);

    expect(result.status).toBe('loaded');
    expect(result.loadedCount).toBe(5);
    expect(result.totalCount).toBe(FURNITURE_GLB_ASSETS.length);
    expect(result.failedAssets).toEqual([]);
    expect(result.hasSeatingGlbs).toBe(true);
    expect(ctx.proceduralSofaGroup.visible).toBe(false);
    expect(ctx.proceduralMeetingChairs[0].group.visible).toBe(false);
    expect(ctx.proceduralPlants[0].group.visible).toBe(false);
    expect(ctx.proceduralKeyboards[0].mesh.visible).toBe(false);
    expect(ctx.glbUpgradeRoot.children.length).toBe(5);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('returns status="partial", logs console.warn for rejected assets, and gates hasSeatingGlbs on seating GLBs', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(glbAssetLoader, 'loadCachedGlb').mockImplementation(async (assetPath) => {
      if (assetPath.includes('sheen-chair.glb') || assetPath.includes('mech-keyboard.glb')) {
        throw new Error(`HTTP 404 fetching ${assetPath}`);
      }
      return createFakeGlbTemplate();
    });

    const ctx = createUpgradeContext(false);
    const result = await upgradeFurnitureWithGlbs(ctx);

    expect(result.status).toBe('partial');
    expect(result.loadedCount).toBe(3);
    expect(result.totalCount).toBe(5);
    expect(result.failedAssets).toEqual(['sheen-chair.glb', 'mech-keyboard.glb']);
    expect(result.hasSeatingGlbs).toBe(false);
    // Loaded furniture hides procedural fallback; failed furniture preserves procedural fallback
    expect(ctx.proceduralSofaGroup.visible).toBe(false);
    expect(ctx.proceduralMeetingChairs[0].group.visible).toBe(true);
    expect(ctx.proceduralKeyboards[0].mesh.visible).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(warnSpy.mock.calls[0][0]).toContain('models/furniture/sheen-chair.glb');
    expect(warnSpy.mock.calls[1][0]).toContain('models/furniture/mech-keyboard.glb');
  });

  it('returns status="failed" when all 5 furniture GLBs reject', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(glbAssetLoader, 'loadCachedGlb').mockRejectedValue(new Error('offline'));

    const ctx = createUpgradeContext(false);
    const result = await upgradeFurnitureWithGlbs(ctx);

    expect(result.status).toBe('failed');
    expect(result.loadedCount).toBe(0);
    expect(result.failedAssets).toHaveLength(5);
    expect(result.hasSeatingGlbs).toBe(false);
    expect(ctx.glbUpgradeRoot.children.length).toBe(0);
    expect(warnSpy).toHaveBeenCalledTimes(5);
  });

  it('returns status="failed" immediately without mutating scene when disposed before settlement', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(glbAssetLoader, 'loadCachedGlb').mockImplementation(async () =>
      createFakeGlbTemplate(),
    );

    const ctx = createUpgradeContext(true);
    const result = await upgradeFurnitureWithGlbs(ctx);

    expect(result.status).toBe('failed');
    expect(result.loadedCount).toBe(0);
    expect(result.hasSeatingGlbs).toBe(false);
    expect(ctx.glbUpgradeRoot.children.length).toBe(0);
    expect(ctx.proceduralSofaGroup.visible).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('forwards AbortSignal to all 5 loadCachedGlb calls and exits silently without mutating scene on abort', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const controller = new AbortController();
    const receivedSignals: Array<AbortSignal | undefined> = [];

    vi.spyOn(glbAssetLoader, 'loadCachedGlb').mockImplementation((_assetPath, options) => {
      receivedSignals.push(options?.signal);
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true },
        );
      });
    });

    const ctx = createUpgradeContext(false);
    const pending = upgradeFurnitureWithGlbs({ ...ctx, signal: controller.signal });
    expect(receivedSignals).toHaveLength(FURNITURE_GLB_ASSETS.length);
    for (const sig of receivedSignals) {
      expect(sig).toBe(controller.signal);
    }

    controller.abort();
    const result = await pending;

    expect(result.status).toBe('failed');
    expect(result.loadedCount).toBe(0);
    expect(result.hasSeatingGlbs).toBe(false);
    expect(ctx.glbUpgradeRoot.children.length).toBe(0);
    expect(ctx.proceduralSofaGroup.visible).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
