import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  applyPaddedSkinnedFrustumCulling,
  buildInstancedGlbBatch,
  classifyPbrSurfaceBucket,
  computeAnalyticGlbPlacement,
  disposeGlbTemplateCache,
  disposeObject3DResources,
  evictUnusedCharacterGlbTemplates,
  getActiveCharacterCloneCount,
  getCharacterGlbBufferCacheSize,
  getGlbTemplateMetadata,
  getSharedGltfLoader,
  GLB_LOAD_PRIORITY_CHARACTER,
  GLB_LOAD_PRIORITY_FURNITURE,
  GLB_LOAD_PRIORITY_PRIMARY_CHARACTER,
  loadCachedGlb,
  loadCharacterGlb,
  MAX_CONCURRENT_GLB_LOADS,
  normalizeCharacterPbrMaterials,
  normalizeGlbMaterials,
  stripEmbeddedLightsAndCameras,
} from '../three/glbAssetLoader';
import {
  LOUNGE_ACCENT_CHAIR_SEAT_Y,
  LOUNGE_SOFA_SEAT_Y,
  MEETING_CHAIR_SEAT_Y,
  OFFICE_CHAIR_SEAT_Y,
  PROCEDURAL_SOFA_SEAT_Y,
  resolveSeatSurfaceY,
  type CharacterStation3D,
} from '../three/officeLayout';
import {
  computeIndividualMicroHabitInto,
  createMicroHabitScratch,
} from '../three/socialMicroHabits';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import {
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
} from '../three/screenTextures';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  computeContactShadowOpacity,
  computeContactShadowScale,
  CONTACT_SHADOW_Y,
  createInstancedCharacterContactShadows,
  FLAGSHIP_CHARACTER_CONFIGS,
  getSharedContactShadowRefCount,
  GlbSkinnedRigAdapter,
  PlaceholderRigAdapter,
} from '../three/rigAdapter';
import office3DCanvasRaw from '../components/Office3DCanvas.tsx?raw';
import { ProceduralRigAdapter } from '../three/proceduralRigAdapter';
import { OFFICE_RENDER_STABILITY } from '../components/office3d/overlayLayout';
import * as glbAssetLoaderModule from '../three/glbAssetLoader';
import { upgradeFurnitureWithGlbs } from '../three/scene/furnitureUpgrades';
import {
  createNavAgentState,
  stepCharacterNavigation,
  type NavStepResult,
} from '../three/characterNavigation';
import {
  applyOverlayTagStyle,
  buildCharactersStationSignature,
  layoutProjectedOverlays,
  Office3DCanvas,
  type LayoutOverlayScratch,
  type Office3DCharacterInput,
  type ProjectedOverlayItem,
  type TagDomStyleCache,
} from '../components/Office3DCanvas';
import { getCachedTagRefCallback } from '../components/office3d/overlayLayout';

function makeStation(
  x: number,
  z: number,
  pose: CharacterStation3D['pose'] = 'sit_type',
  facingY = 0,
): CharacterStation3D {
  return {
    x,
    z,
    facingY,
    pose,
  };
}

describe('3D Performance Optimization PR 2 — Regression Guardrails', () => {
  describe('1. Cached GLB template metadata, analytic placement & InstancedMesh batching', () => {
    it('batches repeated GLB placements into THREE.InstancedMesh and protects cached templates on dispose', () => {
      const template = new THREE.Group();
      const geo = new THREE.BoxGeometry(1, 2, 1);
      const mat = new THREE.MeshStandardMaterial({ color: 0x336699 });
      const mesh = new THREE.Mesh(geo, mat);
      template.add(mesh);

      const meta1 = getGlbTemplateMetadata(template);
      const meta2 = getGlbTemplateMetadata(template);
      expect(meta1).toBe(meta2);
      expect(meta1.submeshes).toHaveLength(1);

      const placement = computeAnalyticGlbPlacement(
        meta1.localBox,
        { minX: 1.5, maxX: 2.5, minZ: -3.5, maxZ: -2.5 },
        { groundY: 0, rotationY: Math.PI / 2, maxHeight: 1.0, padding: 0 },
      );
      expect(placement.scale).toBeCloseTo(0.5, 4);
      expect(placement.fittedBox.min.y).toBeCloseTo(0, 4);
      expect(placement.fittedBox.max.y).toBeCloseTo(1.0, 4);

      const batch = buildInstancedGlbBatch(
        template,
        [
          { targetAABB: { minX: 0.9, maxX: 1.1, minZ: 0.9, maxZ: 1.1 }, groundY: 0.75, maxHeight: 0.12 },
          { targetAABB: { minX: 1.9, maxX: 2.1, minZ: 0.9, maxZ: 1.1 }, groundY: 0.75, maxHeight: 0.12 },
          { targetAABB: { minX: 2.9, maxX: 3.1, minZ: 0.9, maxZ: 1.1 }, groundY: 0.75, maxHeight: 0.12 },
        ],
        {
          castShadow: false,
          receiveShadow: true,
          name: 'coffee-mug-batch',
        },
      );

      expect(batch.children).toHaveLength(1);
      const im = batch.children[0];
      expect(im).toBeInstanceOf(THREE.InstancedMesh);
      const instanced = im as THREE.InstancedMesh;
      expect(instanced.count).toBe(3);
      expect(instanced.castShadow).toBe(false);
      expect(instanced.receiveShadow).toBe(true);
      expect(instanced.userData.sharedTemplateResource).toBe(true);

      // Disposing the scene batch must NOT dispose the shared template geometry or material
      let geoDisposed = false;
      let matDisposed = false;
      geo.addEventListener('dispose', () => {
        geoDisposed = true;
      });
      mat.addEventListener('dispose', () => {
        matDisposed = true;
      });

      disposeObject3DResources(batch);
      expect(geoDisposed).toBe(false);
      expect(matDisposed).toBe(false);

      geo.dispose();
      mat.dispose();
    });
  });

  describe('2. Per-character proxy hitboxes & non-recursive raycasting', () => {
    it('attaches invisible proxy hitboxes to ProceduralRigAdapter (including artist) and GlbSkinnedRigAdapter', () => {
      const procRig = new ProceduralRigAdapter('5lVbOYZ1IK4', 'permanent', 'artist');
      expect(procRig.hitProxy).toBeInstanceOf(THREE.Mesh);
      expect(procRig.hitProxy.castShadow).toBe(false);
      expect(procRig.hitProxy.receiveShadow).toBe(false);
      expect(procRig.hitProxy.userData.characterId).toBe('5lVbOYZ1IK4');
      expect((procRig.hitProxy.material as THREE.Material).visible).toBe(false);

      // Verify non-recursive raycasting hits the proxy
      procRig.root.position.set(0, 0, 0);
      procRig.root.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster(
        new THREE.Vector3(0, 0.9, 5),
        new THREE.Vector3(0, 0, -1),
      );
      const hits = raycaster.intersectObjects([procRig.hitProxy], false);
      expect(hits).toHaveLength(1);
      expect(hits[0].object.userData.characterId).toBe('5lVbOYZ1IK4');

      // Standing vs seated proxy height adapts smoothly
      const standingY = procRig.hitProxy.position.y;
      for (let i = 0; i < 30; i += 1) {
        procRig.updatePose('sit_type', 0, i * 0.05, 0.05, false, false, { isSeated: true });
      }
      expect(procRig.hitProxy.position.y).toBeLessThan(standingY);

      // GlbSkinnedRigAdapter should also expose hitProxy and NOT stamp userData onto inner model meshes
      const mockModel = new THREE.Group();
      const innerMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 1.6, 0.3),
        new THREE.MeshStandardMaterial(),
      );
      innerMesh.position.y = 0.8;
      mockModel.add(innerMesh);

      const claraConfig = FLAGSHIP_CHARACTER_CONFIGS.clara!;
      const glbRig = new GlbSkinnedRigAdapter('clara', 'permanent', claraConfig, mockModel);
      expect(glbRig.hitProxy).toBeInstanceOf(THREE.Mesh);
      expect(glbRig.hitProxy.userData.characterId).toBe('clara');
      expect((glbRig.hitProxy.material as THREE.Material).visible).toBe(false);
      expect(innerMesh.userData.characterId).toBeUndefined();

      glbRig.root.position.set(2, 0, 0);
      glbRig.root.updateMatrixWorld(true);
      const glbRay = new THREE.Raycaster(
        new THREE.Vector3(2, 0.9, 5),
        new THREE.Vector3(0, 0, -1),
      );
      const glbHits = glbRay.intersectObjects([procRig.hitProxy, glbRig.hitProxy], false);
      expect(glbHits).toHaveLength(1);
      expect(glbHits[0].object.userData.characterId).toBe('clara');

      procRig.dispose();
      glbRig.dispose();
    });
  });

  describe('3. Procedural character bone-group merging & resource pooling', () => {
    it('keeps 8 non-flagship procedural roles within <= 120 visible meshes and <= 48 shadow casters while preserving pose animation', () => {
      const eightNonFlagshipRoles: HumanRoleKey[] = [
        'pm',
        'qa-lead',
        'a11y',
        'perf',
        'sec',
        'dev-eng',
        'qa-eng',
        'ops',
      ];

      let totalVisibleMeshes = 0;
      let totalShadowCasters = 0;
      const rigs = eightNonFlagshipRoles.map((role) =>
        buildArticulatedHuman(`pool-${role}`, 'permanent', role),
      );

      const sharedMaterials = new Set<THREE.Material>();
      for (const rig of rigs) {
        rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.visible) {
            totalVisibleMeshes += 1;
            if (obj.castShadow) totalShadowCasters += 1;
            if (!Array.isArray(obj.material)) {
              sharedMaterials.add(obj.material);
            }
          }
        });
      }

      expect(totalVisibleMeshes).toBeLessThanOrEqual(120);
      expect(totalShadowCasters).toBeLessThanOrEqual(48);
      // Shared matte + metallic materials drastically reduce unique materials across 8 roles
      expect(sharedMaterials.size).toBeLessThanOrEqual(12);

      // Disposing one rig must not corrupt shared materials/geometries used by other rigs
      rigs[0].dispose();
      updateArticulatedHumanPose(rigs[1], 'walk', 0.9, 1.25, 0.05, true, false);
      expect(rigs[1].leftHip.rotation.x).not.toBe(0);
      expect(rigs[1].rightShoulder.rotation.x).not.toBe(0);

      for (let i = 1; i < rigs.length; i += 1) {
        rigs[i].dispose();
      }
    });

    it('preserves artist (美工妹子) visual accents and merged bone hierarchy', () => {
      const artistRig = buildArticulatedHuman('5lVbOYZ1IK4', 'permanent', 'artist');
      let visibleMeshes = 0;
      let shadowCasters = 0;
      let hasTransparentAccent = false;

      artistRig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          visibleMeshes += 1;
          if (obj.castShadow) shadowCasters += 1;
          if (!Array.isArray(obj.material) && obj.material.transparent) {
            hasTransparentAccent = true;
          }
        }
      });

      expect(visibleMeshes).toBeLessThanOrEqual(18);
      expect(shadowCasters).toBeLessThanOrEqual(6);
      expect(hasTransparentAccent).toBe(true);
      artistRig.dispose();
    });
  });

  describe('4. Memoization boundary & station signature stability', () => {
    it('wraps Office3DCanvas in React.memo and produces stable station signatures', () => {
      expect((Office3DCanvas as unknown as { $$typeof?: symbol }).$$typeof).toBe(
        Symbol.for('react.memo'),
      );

      const baseChars: Office3DCharacterInput[] = [
        {
          id: 'clara',
          kind: 'permanent',
          roleKey: 'clara',
          displayName: 'Clara',
          accent: 'violet',
          station: makeStation(-1.2, 0.8, 'sit_type', 0),
          isSelected: false,
          isSpeaking: false,
          isWorkingRole: true,
          isSyncPulsing: false,
          taskCount: 3,
        },
      ];

      const sig1 = buildCharactersStationSignature(baseChars, 'working');
      // Selection / speech / taskCount changes should NOT alter station signature
      const sig2 = buildCharactersStationSignature(
        [
          {
            ...baseChars[0],
            isSelected: true,
            bubble: '收到！',
            isSpeaking: true,
            taskCount: 9,
          },
        ],
        'working',
      );
      expect(sig1).toBe(sig2);

      // Station or lifecyclePhase changes MUST alter station signature
      const sig3 = buildCharactersStationSignature(
        [
          {
            ...baseChars[0],
            station: makeStation(2.5, 1.5, 'idle', Math.PI),
          },
        ],
        'working',
      );
      expect(sig3).not.toBe(sig1);

      const sig4 = buildCharactersStationSignature(baseChars, 'idle');
      expect(sig4).not.toBe(sig1);
    });
  });

  describe('5. Loop buffer reuse & dirty-checked overlay DOM styles', () => {
    it('reuses LayoutOverlayScratch identically to pure layoutProjectedOverlays', () => {
      const makeItems = (): ProjectedOverlayItem[] => [
        {
          id: 'clara',
          kind: 'permanent',
          displayName: 'Clara',
          accent: 'violet',
          bubble: '正在推进',
          isExpanded: true,
          showBubble: true,
          isSelected: true,
          isHovered: false,
          isSpeaking: true,
          screenX: 400,
          screenY: 300,
          visible: true,
        },
        {
          id: 'pm',
          kind: 'permanent',
          displayName: 'PM',
          accent: 'cyan',
          bubble: '需求评审中',
          isExpanded: true,
          showBubble: true,
          isSelected: false,
          isHovered: false,
          isWorkingRole: true,
          screenX: 410,
          screenY: 305,
          visible: true,
        },
        {
          id: 'artist',
          kind: 'permanent',
          displayName: '美工妹子',
          accent: 'amber',
          isExpanded: false,
          showBubble: false,
          isSelected: false,
          isHovered: false,
          screenX: 700,
          screenY: 260,
          visible: true,
        },
      ];

      const scratch: LayoutOverlayScratch = {
        sorted: [],
        placed: [],
        out: [],
      };

      const pure = layoutProjectedOverlays(makeItems(), 1280, 720, false);
      const reused1 = layoutProjectedOverlays(makeItems(), 1280, 720, false, scratch);
      const reused2 = layoutProjectedOverlays(makeItems(), 1280, 720, false, scratch);

      expect(pure.map((it) => it.id)).toEqual(['clara', 'pm']);
      expect(reused1).toBe(scratch.out);
      expect(reused2).toBe(scratch.out);
      expect(reused1).toEqual(pure);
      expect(reused2).toEqual(pure);

      // Keep-out rect reuse matches pure output with zero stale placed rects
      const keepOut = [{ left: 320, right: 480, top: 250, bottom: 310 }];
      const pureWithKeepOut = layoutProjectedOverlays(makeItems(), 1280, 720, false, undefined, keepOut);
      const reusedWithKeepOut = layoutProjectedOverlays(makeItems(), 1280, 720, false, scratch, keepOut);
      expect(reusedWithKeepOut).toBe(scratch.out);
      expect(reusedWithKeepOut).toEqual(pureWithKeepOut);
    });

    it('reuses outResults in stepCharacterNavigation identically to fresh calls', () => {
      const agentsA = [
        createNavAgentState('clara', makeStation(-1, 1, 'idle', 0)),
        createNavAgentState('pm', makeStation(3, 2, 'idle', 0)),
      ];
      const agentsB = [
        createNavAgentState('clara', makeStation(-1, 1, 'idle', 0)),
        createNavAgentState('pm', makeStation(3, 2, 'idle', 0)),
      ];
      const outResults = new Map<string, NavStepResult>();

      for (let i = 0; i < 10; i += 1) {
        const fresh = stepCharacterNavigation(agentsA, 0.05, 1.4);
        const reused = stepCharacterNavigation(agentsB, 0.05, 1.4, outResults);
        expect(reused).toBe(outResults);
        expect(reused.size).toBe(fresh.size);
        for (const [id, val] of fresh) {
          expect(reused.get(id)).toEqual(val);
        }
      }
    });

    it('dirty-checks overlay DOM style writes and preserves culled-tag WCAG accessibility attributes', () => {
      let styleWrites = 0;
      let tabIndexWrites = 0;
      const styleBacking: Record<string, string> = {
        transform: '',
        opacity: '',
        visibility: '',
        pointerEvents: '',
      };
      const fakeStyle = new Proxy(styleBacking, {
        set(target, prop, value) {
          styleWrites += 1;
          target[String(prop)] = String(value);
          return true;
        },
      });
      let backingTabIndex = 0;
      const fakeBtn = {
        style: fakeStyle,
        get tabIndex() {
          return backingTabIndex;
        },
        set tabIndex(v: number) {
          tabIndexWrites += 1;
          backingTabIndex = v;
        },
      } as unknown as HTMLButtonElement;

      const cache: TagDomStyleCache = {
        x: 0,
        y: 0,
        initialized: false,
        lastTransform: '',
        lastVisible: null,
        lastEl: null,
      };

      // First visible frame writes all properties
      const wroteFirst = applyOverlayTagStyle(fakeBtn, cache, 120.4, 240.6, true);
      expect(wroteFirst).toBe(true);
      expect(styleWrites).toBe(4);
      expect(tabIndexWrites).toBe(1);
      expect(styleBacking.transform).toBe('translate3d(120.4px, 240.6px, 0) translate(-50%, -100%)');
      expect(styleBacking.visibility).toBe('visible');
      expect(backingTabIndex).toBe(0);

      // Identical second frame performs ZERO writes
      styleWrites = 0;
      tabIndexWrites = 0;
      const wroteSecond = applyOverlayTagStyle(fakeBtn, cache, 120.41, 240.62, true);
      expect(wroteSecond).toBe(false);
      expect(styleWrites).toBe(0);
      expect(tabIndexWrites).toBe(0);

      // Culled frame sets visibility: hidden and tabIndex = -1 (WCAG 2.2 SC 2.4.11)
      const wroteCulled = applyOverlayTagStyle(fakeBtn, cache, 120.41, 240.62, false);
      expect(wroteCulled).toBe(true);
      expect(styleBacking.opacity).toBe('0');
      expect(styleBacking.visibility).toBe('hidden');
      expect(styleBacking.pointerEvents).toBe('none');
      expect(backingTabIndex).toBe(-1);
    });
  });

  describe('5. Zero per-frame backdrop-filter on all 3D canvas overlays', () => {
    it('keeps backdrop-filter and -webkit-backdrop-filter off all 6 canvas overlay selectors', async () => {
      const fsSpecifier = 'node:fs';
      const pathSpecifier = 'node:path';
      const [fs, path] = (await Promise.all([
        import(/* @vite-ignore */ fsSpecifier),
        import(/* @vite-ignore */ pathSpecifier),
      ])) as [
        { readFileSync(filePath: string, encoding: string): string },
        { resolve(...parts: string[]): string },
      ];
      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const cwd = proc?.cwd?.() ?? '.';
      const css = [
        'src/styles/global.css',
        'src/styles/virtualOfficeStage.css',
        'src/styles/office3DCanvas.css',
      ]
        .map((relPath) => fs.readFileSync(path.resolve(cwd, relPath), 'utf8'))
        .join('\n');

      const extractRuleBodies = (selector: string): string[] => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g');
        const matches: string[] = [];
        let m: RegExpExecArray | null;
        while ((m = re.exec(css)) !== null) {
          matches.push(m[1]);
        }
        return matches;
      };

      const overlaySelectors = [
        '.office-3d-bubble',
        '.office-3d-pill',
        '.office-camera-presets',
        '.office-3d-detail-drawer',
        '.office-shortcuts-popover',
        '.workflow-substep-popover',
      ];

      for (const selector of overlaySelectors) {
        const rules = extractRuleBodies(selector);
        expect(rules.length, `${selector} should exist in global.css`).toBeGreaterThan(0);
        for (const body of rules) {
          expect(body, `${selector} must not use backdrop-filter`).not.toMatch(
            /(?:-webkit-)?backdrop-filter\s*:/i,
          );
        }
      }
    });

    it('keeps @keyframes holo-cube-bob and holo-cube-glow compositor-only without box-shadow or filter repaints', async () => {
      const fsSpecifier = 'node:fs';
      const pathSpecifier = 'node:path';
      const [fs, path] = (await Promise.all([
        import(/* @vite-ignore */ fsSpecifier),
        import(/* @vite-ignore */ pathSpecifier),
      ])) as [
        { readFileSync(filePath: string, encoding: string): string },
        { resolve(...parts: string[]): string },
      ];
      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const cwd = proc?.cwd?.() ?? '.';
      const stageCss = fs.readFileSync(
        path.resolve(cwd, 'src/styles/virtualOfficeStage.css'),
        'utf8',
      );

      const extractKeyframesBlock = (name: string): string => {
        const marker = `@keyframes ${name}`;
        const start = stageCss.indexOf(marker);
        expect(start, `${marker} should exist in virtualOfficeStage.css`).toBeGreaterThan(-1);
        const openBrace = stageCss.indexOf('{', start);
        let depth = 0;
        for (let i = openBrace; i < stageCss.length; i += 1) {
          if (stageCss[i] === '{') depth += 1;
          else if (stageCss[i] === '}') {
            depth -= 1;
            if (depth === 0) {
              return stageCss.slice(openBrace + 1, i);
            }
          }
        }
        return '';
      };

      const bobBody = extractKeyframesBlock('holo-cube-bob');
      expect(bobBody).toMatch(/transform\s*:/i);
      expect(bobBody).not.toMatch(/box-shadow\s*:/i);
      expect(bobBody).not.toMatch(/filter\s*:/i);

      const glowBody = extractKeyframesBlock('holo-cube-glow');
      expect(glowBody).toMatch(/opacity\s*:/i);
      expect(glowBody).not.toMatch(/box-shadow\s*:/i);
      expect(glowBody).not.toMatch(/filter\s*:/i);

      expect(stageCss).toContain('.room-handoff-artifact::after');
      expect(stageCss).toContain('.room-pr-cube-beacon.is-arc-active::after');
      expect(stageCss).toContain('.virtual-office-stage.is-motion-paused .room-pr-cube-beacon::after');
      expect(stageCss).toContain('.virtual-office-stage.is-motion-paused .room-handoff-artifact::after');
      expect(stageCss).toMatch(
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.room-pr-cube-beacon::after[^}]*\.room-handoff-artifact::after/s,
      );
    });
  });

  describe('6. Strip embedded GLB lights and cameras', () => {
    it('strips DirectionalLight, PointLight, and PerspectiveCamera while preserving meshes and reparented children', () => {
      const root = new THREE.Group();
      const sofaMesh = new THREE.Mesh(
        new THREE.BoxGeometry(2, 0.8, 0.9),
        new THREE.MeshStandardMaterial(),
      );
      sofaMesh.name = 'sofa-mesh';

      const dirLight = new THREE.DirectionalLight(0xffffff, 3);
      dirLight.name = 'Key Light';
      dirLight.position.set(1, 2, 3);

      // Attach a non-light child mesh under the light to verify world-transform-preserving reparenting
      const nestedMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial(),
      );
      nestedMesh.name = 'reparented-mesh';
      nestedMesh.position.set(0.5, 0, -0.5);
      dirLight.add(nestedMesh);

      const pointLight = new THREE.PointLight(0xffeecc, 2);
      pointLight.name = 'Accent Light';

      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
      camera.name = 'Embedded Camera';

      root.add(sofaMesh, dirLight, pointLight, camera);
      root.updateMatrixWorld(true);
      const expectedNestedWorldPos = new THREE.Vector3();
      nestedMesh.getWorldPosition(expectedNestedWorldPos);

      stripEmbeddedLightsAndCameras(root);

      const remainingMeshes: string[] = [];
      let lightCount = 0;
      let cameraCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Light) lightCount += 1;
        if (obj instanceof THREE.Camera) cameraCount += 1;
        if (obj instanceof THREE.Mesh) remainingMeshes.push(obj.name);
      });

      expect(lightCount).toBe(0);
      expect(cameraCount).toBe(0);
      expect(remainingMeshes).toEqual(['sofa-mesh', 'reparented-mesh']);

      root.updateMatrixWorld(true);
      const actualNestedWorldPos = new THREE.Vector3();
      nestedMesh.getWorldPosition(actualNestedWorldPos);
      expect(actualNestedWorldPos.x).toBeCloseTo(expectedNestedWorldPos.x, 5);
      expect(actualNestedWorldPos.y).toBeCloseTo(expectedNestedWorldPos.y, 5);
      expect(actualNestedWorldPos.z).toBeCloseTo(expectedNestedWorldPos.z, 5);

      disposeObject3DResources(root);
    });

    it('ships public/models/furniture/glam-velvet-sofa.glb without KHR_lights_punctual', async () => {
      const fsSpecifier = 'node:fs';
      const pathSpecifier = 'node:path';
      const [fs, path] = (await Promise.all([
        import(/* @vite-ignore */ fsSpecifier),
        import(/* @vite-ignore */ pathSpecifier),
      ])) as [
        { readFileSync(filePath: string): Uint8Array },
        { resolve(...parts: string[]): string },
      ];
      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const buf = fs.readFileSync(
        path.resolve(proc?.cwd?.() ?? '.', 'public/models/furniture/glam-velvet-sofa.glb'),
      );
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const jsonChunkLength = view.getUint32(12, true);
      const jsonText = new TextDecoder('utf-8').decode(buf.subarray(20, 20 + jsonChunkLength));
      const gltf = JSON.parse(jsonText) as {
        extensionsUsed?: string[];
        extensionsRequired?: string[];
        extensions?: Record<string, unknown>;
        nodes?: Array<{ extensions?: Record<string, unknown> }>;
      };

      expect(gltf.extensionsUsed ?? []).not.toContain('KHR_lights_punctual');
      expect(gltf.extensionsRequired ?? []).not.toContain('KHR_lights_punctual');
      expect(gltf.extensions?.KHR_lights_punctual).toBeUndefined();
      for (const node of gltf.nodes ?? []) {
        expect(node.extensions?.KHR_lights_punctual).toBeUndefined();
      }
    });
  });

  describe('7. Batch 2 Rendering Batching, Shadow Pruning, GLB Decimation & Padded Frustum Culling', () => {
    it('batches ergonomic chairs, workstation monitors, and snack shelf while pruning sub-10cm shadow casters', () => {
      const textures = createOfficeScreenTextures();
      const built = buildOfficeScene(textures);

      // Batched ergonomic chairs (9 desk chairs -> 2 InstancedMeshes)
      const chairMetal = built.root.getObjectByName('ergonomic-chairs-metal-instanced');
      const chairFabric = built.root.getObjectByName('ergonomic-chairs-fabric-instanced');
      expect(chairMetal).toBeInstanceOf(THREE.InstancedMesh);
      expect(chairFabric).toBeInstanceOf(THREE.InstancedMesh);
      expect((chairMetal as THREE.InstancedMesh).count).toBe(9);
      expect((chairFabric as THREE.InstancedMesh).count).toBe(9);
      expect(chairMetal?.castShadow).toBe(true);
      expect(chairFabric?.castShadow).toBe(true);

      // Batched workstation monitors (8 island + 2 Artist + 1 Reception = 11 flat instanced; Clara has dedicated curved dual monitors)
      const monStands = built.root.getObjectByName('workstation-monitor-stands-instanced');
      const monBodies = built.root.getObjectByName('workstation-monitor-bodies-instanced');
      const claraCurvedMonitors = built.root.getObjectByName('clara-curved-monitors');
      expect(monStands).toBeInstanceOf(THREE.InstancedMesh);
      expect(monBodies).toBeInstanceOf(THREE.InstancedMesh);
      expect(claraCurvedMonitors).toBeDefined();
      expect((monStands as THREE.InstancedMesh).count).toBe(12);
      expect((monBodies as THREE.InstancedMesh).count).toBe(11);
      expect(monBodies?.castShadow).toBe(true);

      // Preserved named groups with pruned sub-10cm shadows
      const snackShelf = built.root.getObjectByName('office-snack-shelf');
      expect(snackShelf).toBeDefined();
      let snackShadowCasters = 0;
      let snackMeshes = 0;
      snackShelf?.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          snackMeshes += 1;
          if (obj.castShadow) snackShadowCasters += 1;
        }
      });
      expect(snackMeshes).toBeLessThanOrEqual(4);
      expect(snackShadowCasters).toBeLessThanOrEqual(2);

      for (const propGroupName of [
        'clara-coffee-mug',
        'clara-desk-plant',
        'clara-nameplate',
        'reception-rfid-reader',
        'reception-desk-organizer',
      ]) {
        const grp = built.root.getObjectByName(propGroupName);
        expect(grp, `Named group ${propGroupName} must be preserved`).toBeDefined();
        let casters = 0;
        grp?.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.castShadow) casters += 1;
        });
        expect(casters, `${propGroupName} should have 0 sub-10cm shadow casters`).toBe(0);
      }

      // Overall scene draw-call and shadow-caster budgets stay low after static geometry batching
      let totalMeshes = 0;
      let totalShadowCasters = 0;
      let uninstancedShadowCasters = 0;
      built.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          totalMeshes += 1;
          if (obj.castShadow) {
            totalShadowCasters += 1;
            if (!(obj instanceof THREE.InstancedMesh)) {
              uninstancedShadowCasters += 1;
            }
          }
        }
      });
      expect(totalMeshes).toBeLessThanOrEqual(110);
      expect(uninstancedShadowCasters).toBeLessThanOrEqual(45);
      expect(totalShadowCasters).toBeLessThanOrEqual(55);

      built.dispose();
      textures.dispose();
    });

    it('ships potted-plant.glb with <= 3 merged primitives and decimates artist/perf/receptionist GLBs to 15k-20k triangles with 52 joints', async () => {
      const fsSpecifier = 'node:fs';
      const pathSpecifier = 'node:path';
      const [fs, path] = (await Promise.all([
        import(/* @vite-ignore */ fsSpecifier),
        import(/* @vite-ignore */ pathSpecifier),
      ])) as [
        { readFileSync(filePath: string): Uint8Array },
        { resolve(...parts: string[]): string },
      ];
      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const cwd = proc?.cwd?.() ?? '.';

      const readGlbJson = (relPath: string) => {
        const buf = fs.readFileSync(path.resolve(cwd, relPath));
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const jsonChunkLength = view.getUint32(12, true);
        const jsonText = new TextDecoder('utf-8').decode(buf.subarray(20, 20 + jsonChunkLength));
        return JSON.parse(jsonText) as {
          meshes?: Array<{
            primitives?: Array<{ indices?: number; mode?: number; attributes?: { POSITION?: number } }>;
          }>;
          accessors?: Array<{ count?: number }>;
          skins?: Array<{ joints?: number[] }>;
        };
      };

      const plantGltf = readGlbJson('public/models/furniture/potted-plant.glb');
      const plantPrimCount = (plantGltf.meshes ?? []).reduce(
        (sum, m) => sum + (m.primitives?.length ?? 0),
        0,
      );
      expect(plantPrimCount).toBeGreaterThan(0);
      expect(plantPrimCount).toBeLessThanOrEqual(3);

      for (const file of ['artist.glb', 'perf.glb', 'receptionist.glb']) {
        const gltf = readGlbJson(`public/models/characters/${file}`);
        const accessors = gltf.accessors ?? [];
        let tris = 0;
        for (const mesh of gltf.meshes ?? []) {
          for (const prim of mesh.primitives ?? []) {
            const count =
              prim.indices != null
                ? (accessors[prim.indices]?.count ?? 0)
                : (accessors[prim.attributes?.POSITION ?? -1]?.count ?? 0);
            tris += count / 3;
          }
        }
        expect(Math.round(tris), `${file} triangle count`).toBeGreaterThanOrEqual(15_000);
        expect(Math.round(tris), `${file} triangle count`).toBeLessThanOrEqual(20_000);
        expect(gltf.skins?.[0]?.joints?.length, `${file} Mixamo joints`).toBe(52);
      }
    });

    it('enables frustumCulled with generously padded bounding spheres on skinned character meshes', () => {
      const root = new THREE.Group();
      const geo = new THREE.BoxGeometry(0.5, 1.7, 0.3);
      geo.computeBoundingSphere();
      const origRadius = geo.boundingSphere!.radius;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      mesh.frustumCulled = false;
      root.add(mesh);

      applyPaddedSkinnedFrustumCulling(root);

      expect(mesh.frustumCulled).toBe(true);
      expect(geo.boundingSphere).not.toBeNull();
      expect(geo.boundingSphere!.radius).toBeGreaterThanOrEqual(origRadius * 1.75 - 1e-5);

      disposeObject3DResources(root);
    });
  });

  describe('8. Frontend Perf Batch 3 — GLB buffer cache, loop micro-optimizations & reduced-motion LED guard', () => {
    it('caches parsed character GLB templates across remounts without buf.slice(0), evicts errors, and isolates AbortSignal per caller', async () => {
      await disposeGlbTemplateCache();
      expect(getCharacterGlbBufferCacheSize()).toBe(0);

      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(function (this: DRACOLoader) {
          return this;
        });
      const loader = getSharedGltfLoader();
      const observedBuffers: ArrayBuffer[] = [];
      const parseSpy = vi
        .spyOn(loader, 'parseAsync')
        .mockImplementation(async (data: ArrayBuffer | string) => {
          if (data instanceof ArrayBuffer) {
            observedBuffers.push(data);
          }
          return {
            scene: new THREE.Group(),
            scenes: [],
            animations: [],
            cameras: [],
            asset: {},
            parser: {} as GLTF['parser'],
            userData: {},
          } as unknown as GLTF;
        });
      const sliceSpy = vi.spyOn(ArrayBuffer.prototype, 'slice');

      const payload = new Uint8Array([1, 2, 3, 4]).buffer;
      let fetchCalls = 0;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        fetchCalls += 1;
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => payload,
        } as unknown as Response;
      });

      try {
        // Two loads of the same character GLB fetch & parse only once with zero ArrayBuffer.prototype.slice copies
        const groupA = await loadCharacterGlb('models/characters/clara-test-cache.glb');
        const groupB = await loadCharacterGlb('models/characters/clara-test-cache.glb');
        expect(fetchCalls).toBe(1);
        expect(getCharacterGlbBufferCacheSize()).toBe(1);
        expect(groupA).not.toBe(groupB);
        expect(observedBuffers).toHaveLength(1);
        expect(observedBuffers[0]).toBe(payload);
        expect(sliceSpy).not.toHaveBeenCalled();

        // Disposing template cache clears character template cache too
        await disposeGlbTemplateCache();
        expect(getCharacterGlbBufferCacheSize()).toBe(0);

        // Failed fetch is evicted so subsequent retries can succeed
        fetchSpy.mockImplementationOnce(async () => ({
          ok: false,
          status: 503,
          arrayBuffer: async () => payload,
        }) as unknown as Response);
        await expect(
          loadCharacterGlb('models/characters/flaky-char.glb'),
        ).rejects.toThrow(/HTTP 503/);
        expect(getCharacterGlbBufferCacheSize()).toBe(0);

        // Aborting one caller does not cancel a shared in-flight fetch for another concurrent caller
        let resolveSharedFetch!: (res: Response) => void;
        fetchSpy.mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              resolveSharedFetch = resolve;
            }),
        );
        const abortController = new AbortController();
        const abortedPromise = loadCharacterGlb(
          'models/characters/shared-char.glb',
          abortController.signal,
        );
        const survivingPromise = loadCharacterGlb('models/characters/shared-char.glb');

        abortController.abort();
        await expect(abortedPromise).rejects.toThrow(/abort/i);

        resolveSharedFetch({
          ok: true,
          status: 200,
          arrayBuffer: async () => payload,
        } as unknown as Response);
        const survivingGroup = await survivingPromise;
        expect(survivingGroup).toBeInstanceOf(THREE.Group);

        // loadCachedGlb also pre-initializes shared loader before fetch resolves
        let loaderReadyDuringFetch = false;
        const parseProtoSpy = vi.spyOn(GLTFLoader.prototype, 'parseAsync');
        fetchSpy.mockImplementationOnce(async () => {
          loaderReadyDuringFetch = Boolean(getSharedGltfLoader().dracoLoader);
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () => payload,
          } as unknown as Response;
        });
        await loadCachedGlb('models/furniture/preload-order-test.glb');
        expect(loaderReadyDuringFetch).toBe(true);
        parseProtoSpy.mockRestore();
      } finally {
        sliceSpy.mockRestore();
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('resolves identical seat surface heights using hoisted lounge AABB constants', () => {
      // Lounge chair center (-6.75, 1.0)
      expect(resolveSeatSurfaceY({ x: -6.75, z: 1.0 }, true)).toBe(LOUNGE_ACCENT_CHAIR_SEAT_Y);
      expect(resolveSeatSurfaceY({ x: -6.75, z: 1.0 }, false)).toBe(OFFICE_CHAIR_SEAT_Y);

      // Lounge sofa center (-9.6, 1.0)
      expect(resolveSeatSurfaceY({ x: -9.6, z: 1.0 }, true)).toBe(LOUNGE_SOFA_SEAT_Y);
      expect(resolveSeatSurfaceY({ x: -9.6, z: 1.0 }, false)).toBe(PROCEDURAL_SOFA_SEAT_Y);

      // Meeting chair inside glass room
      expect(resolveSeatSurfaceY({ x: 1.5, z: -2.0 }, true)).toBe(MEETING_CHAIR_SEAT_Y);
      expect(resolveSeatSurfaceY({ x: 1.5, z: -2.0 }, false)).toBe(OFFICE_CHAIR_SEAT_Y);

      // Standard workstation desk chair
      expect(resolveSeatSurfaceY({ x: -4.8, z: 4.35 }, true)).toBe(OFFICE_CHAIR_SEAT_Y);
    });

    it('returns deterministic micro-habit offsets with cached FNV-1a seeds across roles and repeated frames', () => {
      const scratchA = createMicroHabitScratch();
      const scratchB = createMicroHabitScratch();

      computeIndividualMicroHabitInto('nOMWV1Hacco', 'clara', 3.25, 'idle', false, 0, false, scratchA);
      computeIndividualMicroHabitInto('nOMWV1Hacco', 'clara', 3.25, 'idle', false, 0, false, scratchB);
      expect(scratchB).toEqual(scratchA);

      // Same charId paired with a different roleKey scales phaseUnit by the role profile's periodSec
      const scratchOtherRole = createMicroHabitScratch();
      computeIndividualMicroHabitInto('nOMWV1Hacco', 'artist', 3.25, 'idle', false, 0, false, scratchOtherRole);
      expect(Number.isFinite(scratchOtherRole.glanceYawOffset)).toBe(true);
      expect(Number.isFinite(scratchOtherRole.nodPitchOffset)).toBe(true);
    });

    it('uploads serverLeds.instanceColor once on initial frame under reducedMotion and resumes immediately when reducedMotion turns false', () => {
      const textures = createOfficeScreenTextures(DEFAULT_WALL_SCREENS_SNAPSHOT);
      const officeScene = buildOfficeScene(textures);
      try {
        const instanceColor = officeScene.serverLeds.instanceColor;
        expect(instanceColor).not.toBeNull();

        // First frame under reducedMotion uploads initial LED colors once
        let needsUpdateWrites = 0;
        let currentNeedsUpdate = false;
        Object.defineProperty(instanceColor!, 'needsUpdate', {
          configurable: true,
          get: () => currentNeedsUpdate,
          set: (val: boolean) => {
            currentNeedsUpdate = val;
            if (val) needsUpdateWrites += 1;
          },
        });

        officeScene.updateAmbient(0, false, false, true);
        expect(needsUpdateWrites).toBe(1);

        // Subsequent frames under reducedMotion (elapsedSec pinned to 0) must NOT upload at 60Hz
        for (let i = 0; i < 10; i += 1) {
          officeScene.updateAmbient(0, false, false, true);
        }
        expect(needsUpdateWrites).toBe(1);

        // Turning reducedMotion off resumes 12Hz updates immediately once interval elapses
        officeScene.updateAmbient(0.1, false, false, false);
        expect(needsUpdateWrites).toBe(2);
      } finally {
        officeScene.dispose();
        textures.dispose();
      }
    });

    it('reuses stable per-character overlay ref callbacks across rerenders, survives React StrictMode, and cleans up on real unmount', () => {
      const callbacks = new Map<string, (el: HTMLButtonElement | null) => void>();
      const domRefs = new Map<string, HTMLButtonElement>();
      const screenPosRefs = new Map<string, TagDomStyleCache>();

      const btn = document.createElement('button');
      const cb1 = getCachedTagRefCallback('nOMWV1Hacco', callbacks, domRefs, screenPosRefs);
      const cb2 = getCachedTagRefCallback('nOMWV1Hacco', callbacks, domRefs, screenPosRefs);
      expect(cb1).toBe(cb2);

      // Initial mount attaches element and initializes hidden state until first RAF projection
      cb1(btn);
      expect(domRefs.get('nOMWV1Hacco')).toBe(btn);
      const cachedPos = screenPosRefs.get('nOMWV1Hacco')!;
      expect(cachedPos).toBeDefined();
      expect(btn.style.visibility).toBe('hidden');

      // Simulate RAF projection positioning & showing the tag
      cachedPos.x = 320;
      cachedPos.y = 180;
      cachedPos.initialized = true;
      applyOverlayTagStyle(btn, cachedPos, 320, 180, true);
      expect(btn.style.visibility).toBe('visible');

      // Parent rerender requests callback for same ID -> identical function reference, no ref(null) flicker
      const cbAfterRerender = getCachedTagRefCallback('nOMWV1Hacco', callbacks, domRefs, screenPosRefs);
      expect(cbAfterRerender).toBe(cb1);
      expect(btn.style.visibility).toBe('visible');
      expect(screenPosRefs.get('nOMWV1Hacco')?.initialized).toBe(true);

      // React StrictMode double-invocation: ref(null) followed by ref(btn) restores same callback identity
      cb1(null);
      expect(callbacks.has('nOMWV1Hacco')).toBe(false);
      cb1(btn);
      expect(callbacks.get('nOMWV1Hacco')).toBe(cb1);
      expect(domRefs.get('nOMWV1Hacco')).toBe(btn);

      // Real unmount clears all three maps cleanly
      cb1(null);
      expect(domRefs.has('nOMWV1Hacco')).toBe(false);
      expect(screenPosRefs.has('nOMWV1Hacco')).toBe(false);
      expect(callbacks.has('nOMWV1Hacco')).toBe(false);
    });
  });

  describe('9. Performance Batch 1 — Static 1024 Shadow Map, Contact Shadows & Tightened GLB Budgets', () => {
    it('sets OFFICE_RENDER_STABILITY.shadowMapSize to 1024 globally', () => {
      expect(OFFICE_RENDER_STABILITY.shadowMapSize).toBe(1024);
    });

    it('disables castShadow while keeping receiveShadow on skinned character GLBs', async () => {
      const dummyGroup = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 1.7, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xffffff }),
      );
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      dummyGroup.add(mesh);

      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(() => DRACOLoader.prototype);
      const parseSpy = vi
        .spyOn(GLTFLoader.prototype, 'parseAsync')
        .mockResolvedValue({ scene: dummyGroup } as unknown as GLTF);
      const origFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(8),
      }) as unknown as typeof fetch;

      try {
        const loaded = await loadCharacterGlb('models/characters/clara-shadow-test.glb');
        let checkedMeshes = 0;
        loaded.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            checkedMeshes += 1;
            expect(obj.castShadow).toBe(false);
            expect(obj.receiveShadow).toBe(true);
          }
        });
        expect(checkedMeshes).toBeGreaterThan(0);
        disposeObject3DResources(loaded);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        globalThis.fetch = origFetch;
      }
    });

    it('disables castShadow on instanced sheen-chair.glb and potted-plant.glb while preserving glam-velvet-sofa.glb castShadow', async () => {
      const makeTemplate = () => {
        const g = new THREE.Group();
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.6, 0.8, 0.6),
          new THREE.MeshStandardMaterial({ color: 0x888888 }),
        );
        g.add(m);
        return { scene: g } as unknown as GLTF;
      };

      const loadCachedSpy = vi
        .spyOn(glbAssetLoaderModule, 'loadCachedGlb')
        .mockImplementation(async () => makeTemplate());

      try {
        const glbUpgradeRoot = new THREE.Group();
        const proceduralSofaGroup = new THREE.Group();
        const chairSpotGroup = new THREE.Group();
        const plantSpotGroup = new THREE.Group();
        const kbMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 0.04, 0.16),
          new THREE.MeshBasicMaterial(),
        );

        const result = await upgradeFurnitureWithGlbs({
          glbUpgradeRoot,
          proceduralSofaGroup,
          proceduralMeetingChairs: [{ group: chairSpotGroup, x: 1.5, z: -2.2, facingY: 0 }],
          proceduralPlants: [
            { group: plantSpotGroup, x: -5.0, z: -2.0, scale: 1, maxRadius: 0.4, maxHeight: 1.2 },
          ],
          proceduralKeyboards: [{ mesh: kbMesh, x: -3.0, y: 0.776, z: 3.0, facingY: 0 }],
          isDisposed: () => false,
        });

        expect(result.status).toBe('loaded');

        const sofaGroup = glbUpgradeRoot.getObjectByName('glb-lounge-sofa');
        expect(sofaGroup).toBeDefined();
        sofaGroup?.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.castShadow).toBe(true);
            expect(obj.receiveShadow).toBe(true);
          }
        });

        const chairBatch = glbUpgradeRoot.getObjectByName('glb-meeting-chairs-instanced');
        expect(chairBatch).toBeDefined();
        chairBatch?.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.castShadow).toBe(false);
            expect(obj.receiveShadow).toBe(true);
          }
        });

        const plantBatch = glbUpgradeRoot.getObjectByName('glb-potted-plants-instanced');
        expect(plantBatch).toBeDefined();
        plantBatch?.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            expect(obj.castShadow).toBe(false);
            expect(obj.receiveShadow).toBe(true);
          }
        });

        disposeObject3DResources(glbUpgradeRoot);
        kbMesh.geometry.dispose();
        (kbMesh.material as THREE.Material).dispose();
      } finally {
        loadCachedSpy.mockRestore();
      }
    });

    it('renders all 11 character contact shadows via a single InstancedMesh at CONTACT_SHADOW_Y with depthWrite=false, modulates with sitWeight, and disposes cleanly', () => {
      const refBefore = getSharedContactShadowRefCount();
      const procRig = new ProceduralRigAdapter('shadow-proc', 'permanent', 'pm');
      const mockModel = new THREE.Group();
      const bodyMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 1.68, 0.3),
        new THREE.MeshStandardMaterial(),
      );
      bodyMesh.position.y = 0.84;
      mockModel.add(bodyMesh);
      const glbRig = new GlbSkinnedRigAdapter(
        'shadow-glb',
        'permanent',
        FLAGSHIP_CHARACTER_CONFIGS.clara!,
        mockModel,
      );

      // Neither rig adapter allocates its own per-character contact-shadow mesh anymore
      expect(procRig.root.getObjectByName('contact-shadow')).toBeUndefined();
      expect(glbRig.root.getObjectByName('contact-shadow')).toBeUndefined();
      expect(getSharedContactShadowRefCount()).toBe(refBefore);

      const instancedShadows = createInstancedCharacterContactShadows(24);
      expect(getSharedContactShadowRefCount()).toBe(refBefore + 1);
      expect(instancedShadows.mesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(CONTACT_SHADOW_Y).toBe(0.02);
      expect(instancedShadows.mesh.position.y).toBeCloseTo(CONTACT_SHADOW_Y, 4);
      expect(instancedShadows.mesh.castShadow).toBe(false);
      expect(instancedShadows.mesh.receiveShadow).toBe(false);
      expect(instancedShadows.mesh.renderOrder).toBe(1);
      expect(instancedShadows.material.transparent).toBe(true);
      expect(instancedShadows.material.depthWrite).toBe(false);
      expect(instancedShadows.material.polygonOffset).toBe(true);

      // Standing vs seated smoothly scales down and fades per-instance opacity across 11 characters
      glbRig.updatePose('idle', 0, 0, 0, false, false, { isSeated: false, reducedMotion: true });
      const standingSitWeight = glbRig.sitWeight;
      glbRig.updatePose('sit_type', 0, 0, 0, false, false, { isSeated: true, reducedMotion: true });
      const seatedSitWeight = glbRig.sitWeight;

      for (let i = 0; i < 11; i += 1) {
        const sitW = i % 2 === 0 ? standingSitWeight : seatedSitWeight;
        instancedShadows.setInstance(i, i * 0.8 - 4, 1.5, sitW);
      }
      instancedShadows.commit(11);
      expect(instancedShadows.mesh.count).toBe(11);
      expect(instancedShadows.mesh.visible).toBe(true);

      const matStanding = new THREE.Matrix4();
      const matSeated = new THREE.Matrix4();
      const posStanding = new THREE.Vector3();
      const posSeated = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scaleStanding = new THREE.Vector3();
      const scaleSeated = new THREE.Vector3();
      instancedShadows.mesh.getMatrixAt(0, matStanding);
      instancedShadows.mesh.getMatrixAt(1, matSeated);
      matStanding.decompose(posStanding, quat, scaleStanding);
      matSeated.decompose(posSeated, quat, scaleSeated);

      expect(scaleStanding.x).toBeCloseTo(computeContactShadowScale(standingSitWeight), 5);
      expect(scaleSeated.x).toBeCloseTo(computeContactShadowScale(seatedSitWeight), 5);
      expect(scaleSeated.x).toBeLessThan(scaleStanding.x);

      const standingOpacity = instancedShadows.opacityAttribute.getX(0);
      const seatedOpacity = instancedShadows.opacityAttribute.getX(1);
      expect(standingOpacity).toBeCloseTo(computeContactShadowOpacity(standingSitWeight), 5);
      expect(seatedOpacity).toBeCloseTo(computeContactShadowOpacity(seatedSitWeight), 5);
      expect(seatedOpacity).toBeLessThan(standingOpacity);

      instancedShadows.dispose();
      procRig.dispose();
      glbRig.dispose();
      expect(getSharedContactShadowRefCount()).toBe(refBefore);
    });

    it('enforces validate-character-glbs.mjs and optimize-character-glbs.mjs limits of 1024/256/256 for characters, 256 for furniture, and rejects KHR_materials_variants on furniture GLBs', async () => {
      const fsSpecifier = 'node:fs';
      const pathSpecifier = 'node:path';
      const [fs, path] = (await Promise.all([
        import(/* @vite-ignore */ fsSpecifier),
        import(/* @vite-ignore */ pathSpecifier),
      ])) as [
        { readFileSync(filePath: string, encoding?: string): string | Uint8Array },
        { resolve(...parts: string[]): string },
      ];
      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const cwd = proc?.cwd?.() ?? '.';
      const validatorSrc = fs.readFileSync(
        path.resolve(cwd, 'scripts/validate-character-glbs.mjs'),
        'utf8',
      ) as string;
      const optimizerSrc = fs.readFileSync(
        path.resolve(cwd, 'scripts/optimize-character-glbs.mjs'),
        'utf8',
      ) as string;

      expect(validatorSrc).toMatch(/MAX_BASE_COLOR_DIMENSION\s*=\s*1024\b/);
      expect(validatorSrc).toMatch(/MAX_NORMAL_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toMatch(/MAX_METALLIC_ROUGHNESS_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toMatch(/MAX_FURNITURE_TEXTURE_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toContain('KHR_materials_variants');

      expect(optimizerSrc).toMatch(/baseColor:\s*\{\s*maxSize:\s*1024\b/);
      expect(optimizerSrc).toMatch(/normal:\s*\{\s*maxSize:\s*256\b/);
      expect(optimizerSrc).toMatch(/metallicRoughness:\s*\{\s*maxSize:\s*256\b/);
      expect(optimizerSrc).toContain('renormalizeNormalPixels');

      // Also verify live furniture GLBs contain zero KHR_materials_variants extensions
      for (const file of ['glam-velvet-sofa.glb', 'sheen-chair.glb']) {
        const buf = fs.readFileSync(
          path.resolve(cwd, `public/models/furniture/${file}`),
        ) as Uint8Array;
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const jsonChunkLength = view.getUint32(12, true);
        const jsonText = new TextDecoder('utf-8').decode(buf.subarray(20, 20 + jsonChunkLength));
        expect(jsonText).not.toContain('KHR_materials_variants');
      }
    });

    it('preserves 1024x1024 baseColor facial resolution and zero sharp head normal seams across all 11 flagship character GLBs', async () => {
      const pathSpecifier = 'node:path';
      const gltfCoreSpecifier = '@gltf-transform/core';
      const gltfExtSpecifier = '@gltf-transform/extensions';
      const dracoSpecifier = 'draco3dgltf';

      interface GltfAccessorLike {
        getCount(): number;
        getArray(): Float32Array | Uint16Array | Uint32Array | null;
      }
      interface GltfPrimLike {
        getAttribute(name: string): GltfAccessorLike | null;
      }
      interface GltfMeshLike {
        listPrimitives(): GltfPrimLike[];
      }
      interface GltfTexLike {
        getSize(): [number, number] | null;
      }
      interface GltfMatLike {
        getBaseColorTexture(): GltfTexLike | null;
      }
      interface GltfDocLike {
        getRoot(): {
          listMeshes(): GltfMeshLike[];
          listMaterials(): GltfMatLike[];
        };
      }
      interface NodeIOInstance {
        registerExtensions(exts: unknown[]): NodeIOInstance;
        registerDependencies(deps: Record<string, unknown>): NodeIOInstance;
        read(filePath: string): Promise<GltfDocLike>;
      }

      const [path, gltfCore, gltfExt, dracoMod] = (await Promise.all([
        import(/* @vite-ignore */ pathSpecifier),
        import(/* @vite-ignore */ gltfCoreSpecifier),
        import(/* @vite-ignore */ gltfExtSpecifier),
        import(/* @vite-ignore */ dracoSpecifier),
      ])) as [
        { resolve(...parts: string[]): string },
        { NodeIO: new () => NodeIOInstance },
        { ALL_EXTENSIONS: unknown[] },
        { default: { createDecoderModule(): Promise<unknown> } },
      ];

      const io = new gltfCore.NodeIO()
        .registerExtensions(gltfExt.ALL_EXTENSIONS)
        .registerDependencies({
          'draco3d.decoder': await dracoMod.default.createDecoderModule(),
        });

      const proc = (globalThis as { process?: { cwd?: () => string } }).process;
      const cwd = proc?.cwd?.() ?? '.';
      const flagshipCharacters = [
        'clara.glb',
        'dev-lead.glb',
        'artist.glb',
        'receptionist.glb',
        'perf.glb',
        'pm.glb',
        'qa-lead.glb',
        'a11y.glb',
        'dev-eng.glb',
        'qa-eng.glb',
        'ops.glb',
      ];

      for (const file of flagshipCharacters) {
        const doc = await io.read(path.resolve(cwd, `public/models/characters/${file}`));

        // 1. Verify 1024x1024 baseColor texture resolution for crisp close-up facial detail
        const materials = doc.getRoot().listMaterials();
        const baseColorSizes = materials
          .map((m) => m.getBaseColorTexture()?.getSize())
          .filter((s): s is [number, number] => Array.isArray(s));
        expect(baseColorSizes.length, `${file} missing baseColorTexture`).toBeGreaterThan(0);
        for (const [w, h] of baseColorSizes) {
          expect(w, `${file} baseColor width`).toBe(1024);
          expect(h, `${file} baseColor height`).toBe(1024);
        }

        // 2. Verify zero sharp split-normal seams across coincident head vertices (top 18% of height)
        let minY = Infinity;
        let maxY = -Infinity;
        const posList: [number, number, number][] = [];
        const normList: [number, number, number][] = [];

        for (const mesh of doc.getRoot().listMeshes()) {
          for (const prim of mesh.listPrimitives()) {
            const pos = prim.getAttribute('POSITION');
            const norm = prim.getAttribute('NORMAL');
            const pArr = pos?.getArray();
            const nArr = norm?.getArray();
            if (!pos || !norm || !pArr || !nArr) continue;
            for (let i = 0; i < pos.getCount(); i++) {
              const y = pArr[i * 3 + 1];
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
              posList.push([pArr[i * 3], y, pArr[i * 3 + 2]]);
              normList.push([nArr[i * 3], nArr[i * 3 + 1], nArr[i * 3 + 2]]);
            }
          }
        }

        const headThreshold = maxY - (maxY - minY) * 0.18;
        const buckets = new Map<string, number[]>();
        for (let i = 0; i < posList.length; i++) {
          const [x, y, z] = posList[i];
          if (y < headThreshold) continue;
          const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
          let bucket = buckets.get(key);
          if (!bucket) {
            bucket = [];
            buckets.set(key, bucket);
          }
          bucket.push(i);
        }

        let sharpHeadSeams = 0;
        let minDot = 1.0;
        for (const idxs of buckets.values()) {
          if (idxs.length < 2) continue;
          for (let a = 0; a < idxs.length; a++) {
            for (let b = a + 1; b < idxs.length; b++) {
              const na = normList[idxs[a]];
              const nb = normList[idxs[b]];
              const la = Math.hypot(na[0], na[1], na[2]) || 1;
              const lb = Math.hypot(nb[0], nb[1], nb[2]) || 1;
              const dot = (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]) / (la * lb);
              if (dot < minDot) minDot = dot;
              if (dot < 0.99) sharpHeadSeams += 1;
            }
          }
        }

        expect(sharpHeadSeams, `${file} has sharp head normal seams`).toBe(0);
        expect(minDot, `${file} head normal minDot`).toBeGreaterThanOrEqual(0.99);
      }
    }, 30_000);
  });

  describe('10. Performance Batch 4 — PBR Unification, Static Matrix Freezing, Bounded GLB Queue & Zero-Copy Character Clones', () => {
    it('eliminates MeshPhysicalMaterial from static office scene and freezes static matrices while keeping animated subtrees dynamic', () => {
      const textures = createOfficeScreenTextures(DEFAULT_WALL_SCREENS_SNAPSHOT);
      const built = buildOfficeScene(textures);
      try {
        // 1. Zero MeshPhysicalMaterial instances remain on static office scene meshes
        let physicalCount = 0;
        built.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshPhysicalMaterial) {
                physicalCount += 1;
              }
            }
          }
        });
        expect(physicalCount).toBe(0);

        // 2. All static objects under virtual-office-3d-root have matrixAutoUpdate = false,
        //    while holoRingMesh, serverLeds, and environmentalLife.root keep matrixAutoUpdate = true.
        const dynamicRoots = new Set<THREE.Object3D>([
          built.holoRingMesh,
          built.serverLeds,
          built.environmentalLife.root,
        ]);
        const isInsideDynamicSubtree = (obj: THREE.Object3D): boolean => {
          let cur: THREE.Object3D | null = obj;
          while (cur) {
            if (dynamicRoots.has(cur)) return true;
            cur = cur.parent;
          }
          return false;
        };

        let staticFrozenCount = 0;
        let staticUnfrozenCount = 0;
        built.root.traverse((obj) => {
          if (isInsideDynamicSubtree(obj)) {
            if (dynamicRoots.has(obj)) {
              expect(obj.matrixAutoUpdate).toBe(true);
            }
          } else if (obj.matrixAutoUpdate) {
            staticUnfrozenCount += 1;
          } else {
            staticFrozenCount += 1;
          }
        });

        expect(staticUnfrozenCount).toBe(0);
        expect(staticFrozenCount).toBeGreaterThan(20);
      } finally {
        built.dispose();
        textures.dispose();
      }
    });

    it('converts sheen/specular MeshPhysicalMaterial to shared MeshStandardMaterial, merges same-material submeshes in buildInstancedGlbBatch, and freezes glbUpgradeRoot', async () => {
      const sharedSheenMat = new THREE.MeshPhysicalMaterial({
        color: 0x3b82f6,
        sheen: 0.8,
        sheenRoughness: 0.4,
        roughness: 0.65,
        metalness: 0.05,
        emissive: 0x222222,
        emissiveIntensity: 2.0,
      });
      const specularMat = new THREE.MeshPhysicalMaterial({
        color: 0x94a3b8,
        specularIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.2,
      });

      const template = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5), sharedSheenMat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.1), sharedSheenMat);
      back.position.set(0, 0.35, -0.2);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.45), specularMat);
      legs.position.set(0, -0.25, 0);
      template.add(seat, back, legs);

      // Direct normalizeGlbMaterials converts sheen/specular physical materials into MeshStandardMaterial
      normalizeGlbMaterials(template);
      expect(seat.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(seat.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(back.material).toBe(seat.material);
      expect((seat.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeLessThanOrEqual(
        0.85,
      );
      expect(legs.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(legs.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);

      // Same-material submeshes (seat + back) merge into 1 InstancedMesh -> 2 total instead of 3
      const batch = buildInstancedGlbBatch(
        template,
        [
          { targetAABB: { minX: 0, maxX: 0.8, minZ: 0, maxZ: 0.8 }, groundY: 0 },
          { targetAABB: { minX: 1, maxX: 1.8, minZ: 0, maxZ: 0.8 }, groundY: 0 },
        ],
        { name: 'merged-sheen-chair-batch', castShadow: false, receiveShadow: true },
      );
      expect(batch.children).toHaveLength(2);
      for (const child of batch.children) {
        expect(child).toBeInstanceOf(THREE.InstancedMesh);
        expect(child.userData.sharedTemplateResource).toBe(true);
      }

      // upgradeFurnitureWithGlbs freezes glbUpgradeRoot and keeps zero MeshPhysicalMaterial
      const loadCachedSpy = vi
        .spyOn(glbAssetLoaderModule, 'loadCachedGlb')
        .mockImplementation(async () => {
          const g = new THREE.Group();
          const m = new THREE.Mesh(
            new THREE.BoxGeometry(0.5, 0.5, 0.5),
            new THREE.MeshPhysicalMaterial({ color: 0x1e293b, sheen: 0.6 }),
          );
          g.add(m);
          return { scene: g } as unknown as GLTF;
        });

      const glbUpgradeRoot = new THREE.Group();
      const proceduralSofaGroup = new THREE.Group();
      const chairGroup = new THREE.Group();
      const plantGroup = new THREE.Group();
      const kbMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.04, 0.16),
        new THREE.MeshStandardMaterial(),
      );
      try {
        await upgradeFurnitureWithGlbs({
          glbUpgradeRoot,
          proceduralSofaGroup,
          proceduralMeetingChairs: [{ group: chairGroup, x: 1.0, z: -2.0, facingY: 0 }],
          proceduralPlants: [
            { group: plantGroup, x: -5.0, z: -2.0, scale: 1, maxRadius: 0.4, maxHeight: 1.1 },
          ],
          proceduralKeyboards: [{ mesh: kbMesh, x: -3.0, y: 0.776, z: 3.0, facingY: 0 }],
          isDisposed: () => false,
        });

        glbUpgradeRoot.traverse((obj) => {
          expect(obj.matrixAutoUpdate).toBe(false);
          if (obj instanceof THREE.Mesh) {
            expect(obj.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);
            expect(obj.userData.sharedTemplateResource).toBe(true);
          }
        });
      } finally {
        loadCachedSpy.mockRestore();
        disposeObject3DResources(batch);
        disposeObject3DResources(glbUpgradeRoot);
        disposeObject3DResources(template, true);
        kbMesh.geometry.dispose();
        (kbMesh.material as THREE.Material).dispose();
        await disposeGlbTemplateCache();
      }
    });

    it('bounds concurrent parseAsync calls across 16 same-tick requests and prioritizes furniture & primary characters', async () => {
      await disposeGlbTemplateCache();
      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(function (this: DRACOLoader) {
          return this;
        });
      const loader = getSharedGltfLoader();

      let activeParses = 0;
      let peakConcurrentParses = 0;
      const parseStartOrder: string[] = [];
      const pendingResolvers: Array<() => void> = [];

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        const tag = url.split('/').pop() ?? url;
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new TextEncoder().encode(tag).buffer,
        } as unknown as Response;
      });

      const parseSpy = vi
        .spyOn(loader, 'parseAsync')
        .mockImplementation(async (data: ArrayBuffer | string) => {
          const tag =
            data instanceof ArrayBuffer
              ? new TextDecoder().decode(new Uint8Array(data))
              : String(data);
          activeParses += 1;
          peakConcurrentParses = Math.max(peakConcurrentParses, activeParses);
          parseStartOrder.push(tag);
          await new Promise<void>((resolve) => {
            pendingResolvers.push(() => {
              activeParses -= 1;
              resolve();
            });
          });
          return {
            scene: new THREE.Group(),
            scenes: [],
            animations: [],
            cameras: [],
            asset: {},
            parser: {} as GLTF['parser'],
            userData: {},
          } as unknown as GLTF;
        });

      try {
        const promises: Promise<unknown>[] = [];
        // Enqueue 11 character loads (2 primary + 9 normal) and 5 furniture loads on the same tick
        for (let i = 0; i < 9; i += 1) {
          promises.push(
            loadCharacterGlb(`models/characters/bg-char-${i}.glb`, undefined, {
              priority: GLB_LOAD_PRIORITY_CHARACTER,
            }),
          );
        }
        for (let i = 0; i < 2; i += 1) {
          promises.push(
            loadCharacterGlb(`models/characters/primary-char-${i}.glb`, undefined, {
              priority: GLB_LOAD_PRIORITY_PRIMARY_CHARACTER,
            }),
          );
        }
        for (let i = 0; i < 5; i += 1) {
          promises.push(
            loadCachedGlb(`models/furniture/furn-${i}.glb`, {
              priority: GLB_LOAD_PRIORITY_FURNITURE,
            }),
          );
        }

        // Pump pending parse resolvers until all 16 complete
        let guard = 0;
        while (guard < 200) {
          await new Promise((r) => setTimeout(r, 0));
          const next = pendingResolvers.shift();
          if (next) {
            next();
          } else if (parseStartOrder.length >= 16) {
            break;
          }
          guard += 1;
        }
        await Promise.all(promises);

        expect(parseStartOrder).toHaveLength(16);
        expect(peakConcurrentParses).toBeLessThanOrEqual(MAX_CONCURRENT_GLB_LOADS);
        expect(peakConcurrentParses).toBeGreaterThanOrEqual(1);
        expect(GLB_LOAD_PRIORITY_PRIMARY_CHARACTER).toBeGreaterThan(
          GLB_LOAD_PRIORITY_CHARACTER,
        );
        expect(GLB_LOAD_PRIORITY_CHARACTER).toBeGreaterThan(
          GLB_LOAD_PRIORITY_FURNITURE,
        );

        // After the initial active slots that started immediately, primary characters and
        // background characters must execute ahead of queued furniture upgrades.
        const queuedOrder = parseStartOrder.slice(MAX_CONCURRENT_GLB_LOADS);
        const lastPrimaryIdx = Math.max(
          ...queuedOrder
            .map((name, idx) => (name.startsWith('primary-char-') ? idx : -1))
            .filter((idx) => idx >= 0),
        );
        const firstBgAfterQueueIdx = queuedOrder.findIndex((name) =>
          name.startsWith('bg-char-'),
        );
        const lastBgAfterQueueIdx = Math.max(
          ...queuedOrder
            .map((name, idx) => (name.startsWith('bg-char-') ? idx : -1))
            .filter((idx) => idx >= 0),
        );
        const firstFurnitureIdx = queuedOrder.findIndex((name) =>
          name.startsWith('furn-'),
        );
        expect(lastPrimaryIdx).toBeLessThan(firstBgAfterQueueIdx);
        expect(lastBgAfterQueueIdx).toBeLessThan(firstFurnitureIdx);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('overlaps character fetch downloads while furniture parseAsync holds queue slots and cancels aborted fetch/queued parse cleanly', async () => {
      await disposeGlbTemplateCache();
      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(function (this: DRACOLoader) {
          return this;
        });
      const loader = getSharedGltfLoader();

      const blockers: Array<() => void> = [];
      const fetchedUrls: string[] = [];
      const abortedFetchUrls: string[] = [];
      const parsedUrls: string[] = [];
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.includes('aborted-during-fetch.glb')) {
          return new Promise<Response>((_resolve, reject) => {
            const onAbort = () => {
              abortedFetchUrls.push(url);
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            };
            if (init?.signal?.aborted) {
              onAbort();
              return;
            }
            init?.signal?.addEventListener('abort', onAbort, { once: true });
          });
        }
        const tag = url.split('/').pop() ?? url;
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new TextEncoder().encode(tag).buffer,
        } as unknown as Response;
      });
      const parseSpy = vi.spyOn(loader, 'parseAsync').mockImplementation(async (buf) => {
        const tag = new TextDecoder().decode(new Uint8Array(buf as ArrayBuffer));
        parsedUrls.push(tag);
        await new Promise<void>((resolve) => {
          blockers.push(resolve);
        });
        return {
          scene: new THREE.Group(),
          scenes: [],
          animations: [],
          cameras: [],
          asset: {},
          parser: {} as GLTF['parser'],
          userData: {},
        } as unknown as GLTF;
      });

      try {
        // Fill all active parseAsync slots with furniture loads
        const activeLoads: Promise<unknown>[] = [];
        for (let i = 0; i < MAX_CONCURRENT_GLB_LOADS; i += 1) {
          activeLoads.push(
            loadCachedGlb(`models/furniture/blocker-furn-${i}.glb`, {
              priority: GLB_LOAD_PRIORITY_FURNITURE,
            }),
          );
        }
        // Wait for furniture parses to occupy both parseAsync slots
        await new Promise((r) => setTimeout(r, 0));
        expect(blockers).toHaveLength(MAX_CONCURRENT_GLB_LOADS);

        // 1. Character fetch starts immediately without waiting for furniture parseAsync to finish
        const overlappingCharPromise = loadCharacterGlb(
          'models/characters/clara-overlap.glb',
          undefined,
          { priority: GLB_LOAD_PRIORITY_PRIMARY_CHARACTER },
        );
        expect(fetchedUrls.some((u) => u.includes('clara-overlap.glb'))).toBe(true);

        // 2. Abort while queued for parseAsync (after fetch resolves)
        const queuedAbortController = new AbortController();
        const queuedAbortPromise = loadCharacterGlb(
          'models/characters/aborted-while-queued.glb',
          queuedAbortController.signal,
        );
        await new Promise((r) => setTimeout(r, 0));
        queuedAbortController.abort();
        await expect(queuedAbortPromise).rejects.toThrow(/abort/i);

        // 3. Abort while fetch is still in-flight
        const fetchAbortController = new AbortController();
        const fetchAbortPromise = loadCharacterGlb(
          'models/characters/aborted-during-fetch.glb',
          fetchAbortController.signal,
        );
        fetchAbortController.abort();
        await expect(fetchAbortPromise).rejects.toThrow(/abort/i);

        // Release blockers and let overlappingCharPromise finish parsing
        let guard = 0;
        while (guard < 50) {
          await new Promise((r) => setTimeout(r, 0));
          const next = blockers.shift();
          if (next) {
            next();
          } else if (parsedUrls.length >= MAX_CONCURRENT_GLB_LOADS + 1) {
            break;
          }
          guard += 1;
        }
        await Promise.all([...activeLoads, overlappingCharPromise]);

        // In-flight fetch was aborted, neither aborted asset ever invoked parseAsync, and cache holds only the valid character
        expect(abortedFetchUrls.some((u) => u.includes('aborted-during-fetch.glb'))).toBe(true);
        expect(parsedUrls).not.toContain('aborted-while-queued.glb');
        expect(parsedUrls).not.toContain('aborted-during-fetch.glb');
        expect(parsedUrls).toContain('clara-overlap.glb');
        expect(parseSpy).toHaveBeenCalledTimes(MAX_CONCURRENT_GLB_LOADS + 1);
        expect(getCharacterGlbBufferCacheSize()).toBe(1);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('keeps cancelQueuedParse null when pumpGlbLoadQueue starts parsing synchronously so post-start abort does not cancel an active parse', async () => {
      await disposeGlbTemplateCache();
      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(function (this: DRACOLoader) {
          return this;
        });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          ({
            ok: true,
            status: 200,
            arrayBuffer: async () => new ArrayBuffer(16),
          }) as unknown as Response,
      );

      let resolveParse!: () => void;
      let parseInvoked = false;
      const parseSpy = vi
        .spyOn(GLTFLoader.prototype, 'parseAsync')
        .mockImplementation(async () => {
          parseInvoked = true;
          await new Promise<void>((resolve) => {
            resolveParse = resolve;
          });
          const group = new THREE.Group();
          group.add(
            new THREE.Mesh(
              new THREE.BoxGeometry(0.5, 0.5, 0.5),
              new THREE.MeshStandardMaterial(),
            ),
          );
          return {
            scene: group,
            scenes: [group],
            animations: [],
            cameras: [],
            asset: {},
            parser: {} as GLTF['parser'],
            userData: {},
          } as unknown as GLTF;
        });

      try {
        const controllerA = new AbortController();
        const loadA = loadCachedGlb('models/furniture/sync-start-test.glb', {
          signal: controllerA.signal,
        });

        // Allow fetch + arrayBuffer + synchronous pumpGlbLoadQueue() start to run
        await new Promise((r) => setTimeout(r, 0));
        expect(parseInvoked).toBe(true);

        // Aborting caller A after synchronous parse start must reject caller A cleanly
        // without corrupting the in-flight cache entry for a second caller
        controllerA.abort();
        await expect(loadA).rejects.toThrow(/abort/i);

        const loadB = loadCachedGlb('models/furniture/sync-start-test.glb');
        resolveParse();
        const gltfB = await loadB;
        expect(gltfB.scene.children.length).toBeGreaterThan(0);
        expect(parseSpy).toHaveBeenCalledTimes(1);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('marks PlaceholderRigAdapter with isPlaceholderRig=true, visible rigs with false, and gates 2D overlay projection in Office3DCanvas', () => {
      const placeholder = new PlaceholderRigAdapter('clara-test', 'permanent', 'clara');
      const procedural = new ProceduralRigAdapter('clara-proc-test', 'permanent', 'clara');
      try {
        expect(placeholder.isPlaceholderRig).toBe(true);
        expect(placeholder.isGlbRig).toBe(false);
        expect(procedural.isPlaceholderRig).toBe(false);
        expect(procedural.isGlbRig).toBe(false);
        expect(office3DCanvasRaw).toContain('if (sim.rig.isPlaceholderRig) continue;');
      } finally {
        placeholder.dispose();
        procedural.dispose();
      }
    });

    it('returns independent cloned SkinnedMesh skeletons on repeated loadCharacterGlb calls and protects shared template geometry/material/textures on dispose', async () => {
      await disposeGlbTemplateCache();
      const preloadSpy = vi
        .spyOn(DRACOLoader.prototype, 'preload')
        .mockImplementation(function (this: DRACOLoader) {
          return this;
        });
      const loader = getSharedGltfLoader();

      const sharedGeo = new THREE.BoxGeometry(0.4, 1.6, 0.3);
      const posCount = sharedGeo.getAttribute('position').count;
      sharedGeo.setAttribute(
        'skinIndex',
        new THREE.Uint16BufferAttribute(new Uint16Array(posCount * 4), 4),
      );
      const weights = new Float32Array(posCount * 4);
      for (let i = 0; i < posCount; i += 1) weights[i * 4] = 1;
      sharedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
      const sharedTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const sharedMat = new THREE.MeshStandardMaterial({ map: sharedTex });

      const templateScene = new THREE.Group();
      const rootBone = new THREE.Bone();
      rootBone.name = 'mixamorigHips';
      const skinnedMesh = new THREE.SkinnedMesh(sharedGeo, sharedMat);
      skinnedMesh.add(rootBone);
      skinnedMesh.bind(new THREE.Skeleton([rootBone]));
      templateScene.add(skinnedMesh);

      let geoDisposed = false;
      let matDisposed = false;
      let texDisposed = false;
      sharedGeo.addEventListener('dispose', () => {
        geoDisposed = true;
      });
      sharedMat.addEventListener('dispose', () => {
        matDisposed = true;
      });
      sharedTex.addEventListener('dispose', () => {
        texDisposed = true;
      });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      } as unknown as Response);
      const parseSpy = vi.spyOn(loader, 'parseAsync').mockResolvedValue({
        scene: templateScene,
        scenes: [templateScene],
        animations: [],
        cameras: [],
        asset: {},
        parser: {} as GLTF['parser'],
        userData: {},
      } as unknown as GLTF);

      try {
        const cloneA = await loadCharacterGlb('models/characters/skinned-clone-test.glb');
        const cloneB = await loadCharacterGlb('models/characters/skinned-clone-test.glb');

        const meshA = cloneA.children.find((c): c is THREE.SkinnedMesh => c instanceof THREE.SkinnedMesh);
        const meshB = cloneB.children.find((c): c is THREE.SkinnedMesh => c instanceof THREE.SkinnedMesh);
        expect(meshA).toBeDefined();
        expect(meshB).toBeDefined();
        expect(meshA!.skeleton).not.toBe(meshB!.skeleton);
        expect(meshA!.skeleton.bones[0]).not.toBe(meshB!.skeleton.bones[0]);
        expect(meshA!.userData.sharedTemplateResource).toBe(true);
        expect(meshB!.userData.sharedTemplateResource).toBe(true);

        // Disposing cloneA disposes its independent skeleton without disposing shared template GPU resources
        const skeletonADisposeSpy = vi.spyOn(meshA!.skeleton, 'dispose');
        disposeObject3DResources(cloneA);
        expect(skeletonADisposeSpy).toHaveBeenCalledTimes(1);
        expect(geoDisposed).toBe(false);
        expect(matDisposed).toBe(false);
        expect(texDisposed).toBe(false);

        disposeObject3DResources(cloneB);
        await disposeGlbTemplateCache();
        expect(geoDisposed).toBe(true);
        expect(matDisposed).toBe(true);
        expect(texDisposed).toBe(true);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('disables mipmaps on roughnessMap/metalnessMap while preserving SRGBColorSpace and mipmaps on map and normalMap', () => {
      const baseColorMap = new THREE.Texture();
      baseColorMap.colorSpace = THREE.NoColorSpace;
      const normalMap = new THREE.Texture();
      const metallicRoughnessMap = new THREE.Texture();
      const separateMetalnessMap = new THREE.Texture();

      const matA = new THREE.MeshStandardMaterial({
        map: baseColorMap,
        normalMap,
        roughnessMap: metallicRoughnessMap,
        metalnessMap: metallicRoughnessMap,
      });
      const matB = new THREE.MeshStandardMaterial({
        metalnessMap: separateMetalnessMap,
      });

      const root = new THREE.Group();
      root.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), matA));
      root.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), matB));

      normalizeCharacterPbrMaterials(root, { anisotropy: 8 });

      expect(baseColorMap.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(baseColorMap.generateMipmaps).toBe(true);
      expect(baseColorMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(baseColorMap.anisotropy).toBe(8);

      expect(normalMap.generateMipmaps).toBe(true);
      expect(normalMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(normalMap.anisotropy).toBe(8);

      expect(metallicRoughnessMap.generateMipmaps).toBe(false);
      expect(metallicRoughnessMap.minFilter).toBe(THREE.LinearFilter);
      expect(separateMetalnessMap.generateMipmaps).toBe(false);
      expect(separateMetalnessMap.minFilter).toBe(THREE.LinearFilter);

      disposeObject3DResources(root);
    });

    it('evicts only unused characterGlbTemplateCache entries without breaking active clones and supports targeted/forced eviction', async () => {
      await disposeGlbTemplateCache();
      const preloadSpy = vi.spyOn(DRACOLoader.prototype, 'preload').mockReturnThis();
      const loader = getSharedGltfLoader();

      const makeTemplate = () => {
        const disposed = { geo: false, mat: false, tex: false };
        const geo = new THREE.BoxGeometry(0.5, 1.5, 0.3);
        const origGeoDispose = geo.dispose.bind(geo);
        geo.dispose = () => {
          disposed.geo = true;
          origGeoDispose();
        };
        const tex = new THREE.Texture();
        const origTexDispose = tex.dispose.bind(tex);
        tex.dispose = () => {
          disposed.tex = true;
          origTexDispose();
        };
        const mat = new THREE.MeshStandardMaterial({ map: tex });
        const origMatDispose = mat.dispose.bind(mat);
        mat.dispose = () => {
          disposed.mat = true;
          origMatDispose();
        };
        const scene = new THREE.Group();
        scene.add(new THREE.Mesh(geo, mat));
        return { scene, disposed };
      };

      const tplA = makeTemplate();
      const tplB = makeTemplate();
      let parseCall = 0;

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      } as unknown as Response);
      const parseSpy = vi.spyOn(loader, 'parseAsync').mockImplementation(async () => {
        parseCall += 1;
        const scene = parseCall === 1 ? tplA.scene : tplB.scene;
        return {
          scene,
          scenes: [scene],
          animations: [],
          cameras: [],
          asset: {},
          parser: {} as GLTF['parser'],
          userData: {},
        } as unknown as GLTF;
      });

      try {
        const cloneA1 = await loadCharacterGlb('models/characters/evict-a.glb');
        const cloneA2 = await loadCharacterGlb('models/characters/evict-a.glb');
        const cloneB1 = await loadCharacterGlb('models/characters/evict-b.glb');

        expect(getCharacterGlbBufferCacheSize()).toBe(2);
        expect(getActiveCharacterCloneCount('models/characters/evict-a.glb')).toBe(2);
        expect(getActiveCharacterCloneCount('models/characters/evict-b.glb')).toBe(1);
        expect(getActiveCharacterCloneCount()).toBe(3);

        // Active clones protect both templates from non-forced eviction
        expect(await evictUnusedCharacterGlbTemplates()).toBe(0);
        expect(getCharacterGlbBufferCacheSize()).toBe(2);
        expect(tplA.disposed.tex).toBe(false);
        expect(tplB.disposed.tex).toBe(false);

        // Disposing only one clone of A still keeps template A pinned for cloneA2
        disposeObject3DResources(cloneA1);
        expect(getActiveCharacterCloneCount('models/characters/evict-a.glb')).toBe(1);
        expect(await evictUnusedCharacterGlbTemplates()).toBe(0);
        expect(tplA.disposed.tex).toBe(false);

        // Disposing the last clone of A makes template A eligible for targeted eviction
        disposeObject3DResources(cloneA2);
        expect(getActiveCharacterCloneCount('models/characters/evict-a.glb')).toBe(0);

        // Targeting only B (which still has cloneB1) evicts nothing
        expect(
          await evictUnusedCharacterGlbTemplates({ urls: ['models/characters/evict-b.glb'] }),
        ).toBe(0);
        expect(tplA.disposed.tex).toBe(false);

        // Evicting unused templates disposes A and leaves B intact for cloneB1
        expect(await evictUnusedCharacterGlbTemplates()).toBe(1);
        expect(getCharacterGlbBufferCacheSize()).toBe(1);
        expect(tplA.disposed.geo).toBe(true);
        expect(tplA.disposed.mat).toBe(true);
        expect(tplA.disposed.tex).toBe(true);
        expect(tplB.disposed.tex).toBe(false);

        // Forced eviction disposes B even while cloneB1 is tracked
        expect(
          await evictUnusedCharacterGlbTemplates({
            urls: ['models/characters/evict-b.glb'],
            force: true,
          }),
        ).toBe(1);
        expect(getCharacterGlbBufferCacheSize()).toBe(0);
        expect(tplB.disposed.geo).toBe(true);
        expect(tplB.disposed.mat).toBe(true);
        expect(tplB.disposed.tex).toBe(true);

        disposeObject3DResources(cloneB1);
      } finally {
        preloadSpy.mockRestore();
        parseSpy.mockRestore();
        fetchSpy.mockRestore();
        await disposeGlbTemplateCache();
      }
    });

    it('runs Box3.setFromObject only once in GlbSkinnedRigAdapter and computes identical analytic baseModelY grounding', () => {
      const model = new THREE.Group();
      // Deliberately offset minY to -0.35 and height to 2.0 to verify analytic -rawBox.min.y * heightScale
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 2.0, 0.3),
        new THREE.MeshStandardMaterial(),
      );
      body.position.y = 0.65; // minY = -0.35, maxY = 1.65, rawHeight = 2.0
      model.add(body);

      const boxSpy = vi.spyOn(THREE.Box3.prototype, 'setFromObject');
      const claraConfig = FLAGSHIP_CHARACTER_CONFIGS.clara!;
      const rig = new GlbSkinnedRigAdapter('single-box-test', 'permanent', claraConfig, model);
      try {
        expect(boxSpy).toHaveBeenCalledTimes(1);
        const expectedScale = claraConfig.targetHeightM / 2.0;
        const expectedBaseModelY = 0.35 * expectedScale;
        expect(model.scale.y).toBeCloseTo(expectedScale, 5);
        expect(model.position.y).toBeCloseTo(expectedBaseModelY, 5);

        // Verify resulting grounded world minY is 0
        boxSpy.mockRestore();
        rig.root.updateMatrixWorld(true);
        const groundedBox = new THREE.Box3().setFromObject(model);
        expect(groundedBox.min.y).toBeCloseTo(0, 4);
        expect(groundedBox.max.y).toBeCloseTo(claraConfig.targetHeightM, 4);
      } finally {
        boxSpy.mockRestore();
        rig.dispose();
      }
    });
  });

  describe('12. Q-08 Runtime-Only Static Mesh Vertex-Color Batching, Instanced Contact Shadows & GLB Material Normalization', () => {
    it('merges untextured opaque flat-color static meshes via vertexColors while preserving bounds proxies and animated/interactive exclusions', () => {
      const textures = createOfficeScreenTextures();
      const built = buildOfficeScene(textures);
      try {
        let vertexColorMergedMeshes = 0;
        let visibleStaticMeshes = 0;
        let boundsProxies = 0;

        built.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            if (obj.userData?.isBoundsProxy) {
              boundsProxies += 1;
              expect(obj.visible).toBe(false);
              return;
            }
            if (!obj.visible) return;
            visibleStaticMeshes += 1;
            const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
            if (mat && 'vertexColors' in mat && mat.vertexColors) {
              expect(obj.geometry.getAttribute('color')).toBeDefined();
              vertexColorMergedMeshes += 1;
            }
          }
        });

        // Flat-color static meshes merged into vertex-colored batches
        expect(vertexColorMergedMeshes).toBeGreaterThanOrEqual(4);
        // Total visible meshes in officeScene.root (including procedural fallbacks) drops well below 75
        expect(visibleStaticMeshes).toBeLessThanOrEqual(75);
        // Named architectural/desk meshes preserved as non-rendering bounds proxies
        expect(boundsProxies).toBeGreaterThan(0);

        // Animated emissive material still updates independently in updateAmbient
        const beforeIntensity = built.entranceGlowMat.emissiveIntensity;
        built.updateAmbient(1.25, true, true, false);
        expect(built.entranceGlowMat.emissiveIntensity).not.toBe(beforeIntensity);

        // Interactive props remain excluded and visible
        expect(built.interactivePropMeshes.length).toBeGreaterThan(0);
        for (const prop of built.interactivePropMeshes) {
          expect(prop.visible).toBe(true);
        }
      } finally {
        built.dispose();
        textures.dispose();
      }
    });

    it('strips redundant no-op GLB material maps/vertexColors, deduplicates identical materials, and consolidates untextured template submeshes via vertex colors', () => {
      const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const dupMatA = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.7,
        metalness: 0.1,
        emissive: 0x000000,
        emissiveMap: dummyTex,
        aoMap: dummyTex,
        aoMapIntensity: 0,
        normalMap: dummyTex,
        normalScale: new THREE.Vector2(0, 0),
        vertexColors: true,
      });
      const dupMatB = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.7,
        metalness: 0.1,
      });
      const compatColorMat = new THREE.MeshStandardMaterial({
        color: 0x4ade80,
        roughness: 0.75,
        metalness: 0.05,
      });

      const template = new THREE.Group();
      const m1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), dupMatA);
      const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), dupMatB);
      const m3 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), compatColorMat);
      m2.position.x = 0.5;
      m3.position.x = 1.0;
      template.add(m1, m2, m3);

      normalizeGlbMaterials(template);

      // No-op texture bindings and unused vertexColors stripped
      const normM1 = m1.material as THREE.MeshStandardMaterial;
      expect(normM1.emissiveMap).toBeNull();
      expect(normM1.aoMap).toBeNull();
      expect(normM1.normalMap).toBeNull();
      expect(normM1.vertexColors).toBe(false);

      // Structurally identical materials deduplicated to the exact same instance
      expect(m2.material).toBe(m1.material);

      // Compatible untextured submeshes consolidate into 1 vertex-colored InstancedMesh
      const batch = buildInstancedGlbBatch(
        template,
        [
          { targetAABB: { minX: 0, maxX: 0.5, minZ: 0, maxZ: 0.5 }, groundY: 0 },
          { targetAABB: { minX: 1, maxX: 1.5, minZ: 0, maxZ: 0.5 }, groundY: 0 },
        ],
        { name: 'q08-vc-template-batch' },
      );
      expect(batch.children).toHaveLength(1);
      const im = batch.children[0] as THREE.InstancedMesh;
      expect(im).toBeInstanceOf(THREE.InstancedMesh);
      expect(im.geometry.getAttribute('color')).toBeDefined();
      expect((im.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);

      disposeObject3DResources(batch);
      disposeObject3DResources(template, true);
      dummyTex.dispose();
    });

    it('wires createInstancedCharacterContactShadows and shader-variant setOpaqueSort into Office3DCanvas', () => {
      expect(office3DCanvasRaw).toContain('createInstancedCharacterContactShadows');
      expect(office3DCanvasRaw).toContain('contactShadows.setInstance');
      expect(office3DCanvasRaw).toContain('contactShadows.commit');
      expect(office3DCanvasRaw).toContain('contactShadows.dispose');
      expect(office3DCanvasRaw).toContain('renderer.setOpaqueSort');
    });

    it('quantizes untextured opaque PBR buckets by 3 roughness bands x 2 metallic tiers without custom GLSL shaders', () => {
      // 1. Office dielectric materials: stoneTrimMat (0.32), woodLightMat (0.46), rugMat (0.94)
      expect(classifyPbrSurfaceBucket(0.32, 0.16)).toBe('dielectric-glossy');
      expect(classifyPbrSurfaceBucket(0.46, 0.04)).toBe('dielectric-satin');
      expect(classifyPbrSurfaceBucket(0.94, 0.02)).toBe('dielectric-matte');

      // 2. Metallic materials: titaniumGoldMat (0.25, 0.86) vs screenBezelMat (0.35, 0.60)
      expect(classifyPbrSurfaceBucket(0.25, 0.86)).toBe('polished-metal-glossy');
      expect(classifyPbrSurfaceBucket(0.35, 0.6)).toBe('satin-metal-satin');

      // 3. GLB template batching preserves glossy ceramic pot (0.109) separate from foliage (0.395) & soil (0.50)
      const plantTemplate = new THREE.Group();
      const potMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.109, metalness: 0.02 }),
      );
      const foliageMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.395, metalness: 0.0 }),
      );
      const soilMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.5, metalness: 0.0 }),
      );
      plantTemplate.add(potMesh, foliageMesh, soilMesh);
      const plantBatch = buildInstancedGlbBatch(
        plantTemplate,
        [{ targetAABB: { minX: 0, maxX: 0.4, minZ: 0, maxZ: 0.4 }, groundY: 0 }],
        { name: 'pbr-quantized-plant-batch' },
      );
      // Glossy pot (1 bucket) + satin foliage+soil merged via vertexColors (1 bucket) = 2 buckets
      expect(plantBatch.children).toHaveLength(2);
      const plantRoughnesses = plantBatch.children
        .map((c) => ((c as THREE.InstancedMesh).material as THREE.MeshStandardMaterial).roughness)
        .sort((a, b) => a - b);
      expect(plantRoughnesses[0]).toBeCloseTo(0.109, 3);
      expect(plantRoughnesses[1]).toBeCloseTo((0.395 + 0.5) / 2, 3);
      disposeObject3DResources(plantBatch);
      disposeObject3DResources(plantTemplate, true);

      // 4. GLB template batching preserves glossy keycaps (0.287) separate from matte rubber (0.761)
      const kbTemplate = new THREE.Group();
      const keycapMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.02, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.287, metalness: 0.0 }),
      );
      const rubberMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.02, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.761, metalness: 0.0 }),
      );
      kbTemplate.add(keycapMesh, rubberMesh);
      const kbBatch = buildInstancedGlbBatch(
        kbTemplate,
        [{ targetAABB: { minX: 0, maxX: 0.4, minZ: 0, maxZ: 0.2 }, groundY: 0.78 }],
        { name: 'pbr-quantized-keyboard-batch' },
      );
      expect(kbBatch.children).toHaveLength(2);
      const kbRoughnesses = kbBatch.children
        .map((c) => ((c as THREE.InstancedMesh).material as THREE.MeshStandardMaterial).roughness)
        .sort((a, b) => a - b);
      expect(kbRoughnesses[0]).toBeCloseTo(0.287, 3);
      expect(kbRoughnesses[1]).toBeCloseTo(0.761, 3);
      disposeObject3DResources(kbBatch);
      disposeObject3DResources(kbTemplate, true);

      // 5. Full office scene maintains distinct PBR roughness/metalness classes within static draw-call budget
      const textures = createOfficeScreenTextures();
      const built = buildOfficeScene(textures);
      try {
        const allPbrClasses = new Set<string>();
        const vcPbrClasses = new Set<string>();
        let visibleStaticMeshes = 0;
        built.root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
          visibleStaticMeshes += 1;
          const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          if (mat instanceof THREE.MeshStandardMaterial) {
            const cls = classifyPbrSurfaceBucket(mat.roughness, mat.metalness);
            allPbrClasses.add(cls);
            if (mat.vertexColors) {
              vcPbrClasses.add(cls);
            }
          }
        });
        expect(allPbrClasses.has('dielectric-glossy')).toBe(true);
        expect(allPbrClasses.has('dielectric-satin')).toBe(true);
        expect(allPbrClasses.has('dielectric-matte')).toBe(true);
        expect(allPbrClasses.has('polished-metal-glossy')).toBe(true);
        expect(allPbrClasses.has('satin-metal-satin')).toBe(true);
        expect(vcPbrClasses.size).toBeGreaterThanOrEqual(3);
        expect(visibleStaticMeshes).toBeLessThanOrEqual(75);
      } finally {
        built.dispose();
        textures.dispose();
      }
    });
  });
});
