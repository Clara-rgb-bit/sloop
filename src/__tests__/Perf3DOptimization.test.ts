import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildInstancedGlbBatch,
  computeAnalyticGlbPlacement,
  disposeObject3DResources,
  getGlbTemplateMetadata,
} from '../three/glbAssetLoader';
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
  buildCharactersStationSignature,
  Office3DCanvas,
  type Office3DCharacterInput,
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

  describe('5. Loop buffer reuse', () => {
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
  });
});
