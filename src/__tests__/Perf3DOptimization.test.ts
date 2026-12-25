import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  applyPaddedSkinnedFrustumCulling,
  buildInstancedGlbBatch,
  computeAnalyticGlbPlacement,
  disposeGlbTemplateCache,
  disposeObject3DResources,
  getCharacterGlbBufferCacheSize,
  getGlbTemplateMetadata,
  getSharedGltfLoader,
  loadCachedGlb,
  loadCharacterGlb,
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
  FLAGSHIP_CHARACTER_CONFIGS,
  getSharedContactShadowRefCount,
  GlbSkinnedRigAdapter,
} from '../three/rigAdapter';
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
    it('caches character GLB ArrayBuffers across remounts, clones buffers for parseAsync, evicts errors, and isolates AbortSignal per caller', async () => {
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
        // Two loads of the same character GLB should fetch only once and pass distinct cloned buffers
        const groupA = await loadCharacterGlb('models/characters/clara-test-cache.glb');
        const groupB = await loadCharacterGlb('models/characters/clara-test-cache.glb');
        expect(fetchCalls).toBe(1);
        expect(getCharacterGlbBufferCacheSize()).toBe(1);
        expect(groupA).not.toBe(groupB);
        expect(observedBuffers).toHaveLength(2);
        expect(observedBuffers[0]).not.toBe(payload);
        expect(observedBuffers[1]).not.toBe(payload);
        expect(observedBuffers[0]).not.toBe(observedBuffers[1]);

        // Disposing template cache clears character buffer cache too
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

    it('attaches shared contact shadow discs at y=0.008 with depthWrite=false, modulates with sitWeight, and disposes cleanly', () => {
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

      expect(getSharedContactShadowRefCount()).toBe(refBefore + 2);

      const procShadow = procRig.root.getObjectByName('contact-shadow') as THREE.Mesh;
      const glbShadow = glbRig.root.getObjectByName('contact-shadow') as THREE.Mesh;
      expect(procShadow).toBeInstanceOf(THREE.Mesh);
      expect(glbShadow).toBeInstanceOf(THREE.Mesh);

      // Shared CircleGeometry across both rig adapters
      expect(procShadow.geometry).toBe(glbShadow.geometry);

      for (const shadow of [procShadow, glbShadow]) {
        expect(shadow.position.y).toBeCloseTo(0.008, 4);
        expect(shadow.castShadow).toBe(false);
        expect(shadow.receiveShadow).toBe(false);
        const mat = shadow.material as THREE.MeshBasicMaterial;
        expect(mat.transparent).toBe(true);
        expect(mat.depthWrite).toBe(false);
      }

      // Standing vs seated smoothly scales down and fades opacity
      glbRig.updatePose('idle', 0, 0, 0, false, false, { isSeated: false, reducedMotion: true });
      const standingScale = glbShadow.scale.x;
      const standingOpacity = (glbShadow.material as THREE.MeshBasicMaterial).opacity;

      glbRig.updatePose('sit_type', 0, 0, 0, false, false, { isSeated: true, reducedMotion: true });
      const seatedScale = glbShadow.scale.x;
      const seatedOpacity = (glbShadow.material as THREE.MeshBasicMaterial).opacity;

      expect(seatedScale).toBeLessThan(standingScale);
      expect(seatedOpacity).toBeLessThan(standingOpacity);

      procRig.dispose();
      glbRig.dispose();
      expect(getSharedContactShadowRefCount()).toBe(refBefore);
    });

    it('tightens validate-character-glbs.mjs limits to 512/256/256 and rejects KHR_materials_variants on furniture GLBs', async () => {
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

      expect(validatorSrc).toMatch(/MAX_BASE_COLOR_DIMENSION\s*=\s*512\b/);
      expect(validatorSrc).toMatch(/MAX_NORMAL_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toMatch(/MAX_METALLIC_ROUGHNESS_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toMatch(/MAX_FURNITURE_TEXTURE_DIMENSION\s*=\s*256\b/);
      expect(validatorSrc).toContain('KHR_materials_variants');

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
  });
});
