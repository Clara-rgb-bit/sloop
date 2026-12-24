import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  applyPaddedSkinnedFrustumCulling,
  buildInstancedGlbBatch,
  computeAnalyticGlbPlacement,
  disposeObject3DResources,
  getGlbTemplateMetadata,
  stripEmbeddedLightsAndCameras,
} from '../three/glbAssetLoader';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  ProceduralRigAdapter,
} from '../three/rigAdapter';
import {
  createNavAgentState,
  stepCharacterNavigation,
  type NavStepResult,
} from '../three/characterNavigation';
import type { CharacterStation3D } from '../three/officeLayout';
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

  describe('5. Zero per-frame backdrop-filter on translating 3D tags', () => {
    it('keeps backdrop-filter off .office-3d-bubble and .office-3d-pill while preserving blur on static HUD overlays', async () => {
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
      const css = fs.readFileSync(
        path.resolve(proc?.cwd?.() ?? '.', 'src/styles/global.css'),
        'utf8',
      );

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

      const bubbleRules = extractRuleBodies('.office-3d-bubble');
      const pillRules = extractRuleBodies('.office-3d-pill');
      expect(bubbleRules.length).toBeGreaterThan(0);
      expect(pillRules.length).toBeGreaterThan(0);

      for (const body of [...bubbleRules, ...pillRules]) {
        expect(body).not.toMatch(/(?:-webkit-)?backdrop-filter\s*:/i);
      }

      // Static non-translating overlays retain frosted-glass backdrop blur
      const drawerRules = extractRuleBodies('.office-3d-detail-drawer');
      const presetsRules = extractRuleBodies('.office-camera-presets');
      expect(drawerRules.some((b) => /backdrop-filter\s*:\s*blur\(/i.test(b))).toBe(true);
      expect(presetsRules.some((b) => /backdrop-filter\s*:\s*blur\(/i.test(b))).toBe(true);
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

      // Batched workstation monitors
      const monStands = built.root.getObjectByName('workstation-monitor-stands-instanced');
      const monBodies = built.root.getObjectByName('workstation-monitor-bodies-instanced');
      expect(monStands).toBeInstanceOf(THREE.InstancedMesh);
      expect(monBodies).toBeInstanceOf(THREE.InstancedMesh);
      expect((monStands as THREE.InstancedMesh).count).toBe(12);
      expect((monBodies as THREE.InstancedMesh).count).toBe(13);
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

      // Overall scene draw-call and shadow-caster budgets stay low after batching
      let totalMeshes = 0;
      let totalShadowCasters = 0;
      built.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          totalMeshes += 1;
          if (obj.castShadow) totalShadowCasters += 1;
        }
      });
      expect(totalMeshes).toBeLessThanOrEqual(290);
      expect(totalShadowCasters).toBeLessThanOrEqual(115);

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
});
