import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MToonMaterial, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import {
  fitGlbToAABB,
  normalizeGlbMaterials,
  normalizeVrmMaterials,
  resolvePublicAssetUrl,
} from '../three/glbAssetLoader';
import {
  FLAGSHIP_VRM_CONFIGS,
  GlbSkinnedRigAdapter,
  loadFlagshipVrmRigAdapter,
  ProceduralRigAdapter,
  retargetUalClipToVrm,
  selectOfficeAnimClip,
  UAL_TO_VRM_BONE_MAP,
} from '../three/rigAdapter';
import {
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  pointIntersectsFurniture,
  type CharacterPoseType,
} from '../three/officeLayout';

function createMockVrm(): {
  vrm: VRM;
  updateSpy: ReturnType<typeof vi.fn>;
  setExprSpy: ReturnType<typeof vi.fn>;
  headBone: THREE.Bone;
} {
  const scene = new THREE.Group();
  const rootBone = new THREE.Bone();
  rootBone.name = 'Normalized_hips';
  rootBone.position.set(0, 0.9, 0);

  const spineBone = new THREE.Bone();
  spineBone.name = 'Normalized_spine';
  spineBone.position.set(0, 0.2, 0);
  rootBone.add(spineBone);

  const headBone = new THREE.Bone();
  headBone.name = 'Normalized_head';
  headBone.position.set(0, 0.45, 0);
  spineBone.add(headBone);

  const leftUpperArm = new THREE.Bone();
  leftUpperArm.name = 'Normalized_leftUpperArm';
  spineBone.add(leftUpperArm);

  scene.add(rootBone);

  // Add a simple body mesh so Box3 height normalization works realistically
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 1.62, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xf4eee3 }),
  );
  bodyMesh.position.set(0, 0.81, 0);
  scene.add(bodyMesh);

  const boneMap: Partial<Record<VRMHumanBoneName, THREE.Object3D>> = {
    hips: rootBone,
    spine: spineBone,
    head: headBone,
    leftUpperArm,
  };

  const updateSpy = vi.fn();
  const setExprSpy = vi.fn();

  const vrm = {
    scene,
    meta: { metaVersion: '0' },
    humanoid: {
      getNormalizedBoneNode: (name: VRMHumanBoneName) => boneMap[name] ?? null,
      getRawBoneNode: (name: VRMHumanBoneName) => boneMap[name] ?? null,
    },
    expressionManager: {
      setValue: setExprSpy,
    },
    update: updateSpy,
  } as unknown as VRM;

  return { vrm, updateSpy, setExprSpy, headBone };
}

function createMockAnimLibrary() {
  const scene = new THREE.Group();
  const hips = new THREE.Object3D();
  hips.name = 'DEF-hips';
  hips.position.set(0, 0.92, 0);
  scene.add(hips);

  const spine = new THREE.Object3D();
  spine.name = 'DEF-spine.001';
  spine.position.set(0, 0.14, 0);
  hips.add(spine);

  const arm = new THREE.Object3D();
  arm.name = 'DEF-upper_arm.L';
  arm.position.set(0.18, 0.35, 0);
  spine.add(arm);

  const times = new Float32Array([0, 0.5, 1.0]);
  const identQuat = new Float32Array([0, 0, 0, 1, 0, 0.1, 0, 0.995, 0, 0, 0, 1]);
  const hipsPos = new Float32Array([0.5, 0.92, 0.4, 0.5, 0.96, 0.4, 0.5, 0.92, 0.4]);
  const armPos = new Float32Array([0.18, 0.35, 0, 0.22, 0.4, 0, 0.18, 0.35, 0]);

  const makeClip = (name: string) =>
    new THREE.AnimationClip(name, 1.0, [
      new THREE.QuaternionKeyframeTrack('DEF-hips.quaternion', times, identQuat),
      new THREE.VectorKeyframeTrack('DEF-hips.position', times, hipsPos),
      new THREE.QuaternionKeyframeTrack('DEF-spine.001.quaternion', times, identQuat),
      new THREE.QuaternionKeyframeTrack('DEF-upper_arm.L.quaternion', times, identQuat),
      // Non-root translation track — must be stripped by rotation-only retargeting!
      new THREE.VectorKeyframeTrack('DEF-upper_arm.L.position', times, armPos),
    ]);

  return {
    scene,
    clips: [
      makeClip('Idle_Loop'),
      makeClip('Walk_Loop'),
      makeClip('Walk_Formal_Loop'),
      makeClip('Idle_Talking_Loop'),
      makeClip('Sitting_Idle_Loop'),
      makeClip('Sitting_Talking_Loop'),
      makeClip('Interact'),
      makeClip('Dance_Loop'),
    ],
  };
}

describe('GLB Asset Loader & fitGlbToAABB Normalization', () => {
  it('uniformly fits an oversized mesh inside target AABB, centers X/Z, and grounds minY cleanly', () => {
    const sofaMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, 2.0, 6.0),
      new THREE.MeshPhysicalMaterial({
        color: 0x334455,
        transmission: 0.9,
        emissive: 0xffffff,
        emissiveIntensity: 3.5,
      }),
    );
    // Offset mesh off-origin intentionally to test centering & grounding
    sofaMesh.position.set(10, -5, -8);

    const sofaAABB = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa')!;
    const { wrapper, scale, fittedBox } = fitGlbToAABB(sofaMesh, sofaAABB, {
      groundY: 0,
      maxHeight: 0.96,
      padding: 0.04,
    });

    expect(scale).toBeGreaterThan(0);
    expect(fittedBox.min.x).toBeGreaterThanOrEqual(sofaAABB.minX - 1e-4);
    expect(fittedBox.max.x).toBeLessThanOrEqual(sofaAABB.maxX + 1e-4);
    expect(fittedBox.min.z).toBeGreaterThanOrEqual(sofaAABB.minZ - 1e-4);
    expect(fittedBox.max.z).toBeLessThanOrEqual(sofaAABB.maxZ + 1e-4);
    expect(fittedBox.min.y).toBeCloseTo(0, 4);
    expect(fittedBox.max.y).toBeLessThanOrEqual(0.96 + 1e-4);

    // Verify material normalization stripped unstable transmission & clamped emissive blowout
    const mat = sofaMesh.material as THREE.MeshPhysicalMaterial;
    expect(mat.transmission).toBe(0);
    expect(mat.emissiveIntensity).toBeLessThanOrEqual(0.85);
    expect(sofaMesh.castShadow).toBe(true);
    expect(sofaMesh.receiveShadow).toBe(true);
    expect(wrapper.children).toContain(sofaMesh);
  });

  it('grounds tabletop props accurately at elevated desk height (y = 0.776)', () => {
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.25, 12),
      new THREE.MeshStandardMaterial({ color: 0xffffff }),
    );
    const { fittedBox } = fitGlbToAABB(
      mug,
      { minX: -4.48, maxX: -4.36, minZ: 3.68, maxZ: 3.8 },
      { groundY: 0.776, maxHeight: 0.11, padding: 0 },
    );

    expect(fittedBox.min.y).toBeCloseTo(0.776, 4);
    expect(fittedBox.max.y).toBeLessThanOrEqual(0.776 + 0.11 + 1e-4);
  });

  it('normalizes public asset URLs and preserves non-overlapping AABBs for upgraded furniture', () => {
    expect(resolvePublicAssetUrl('models/characters/clara.vrm')).toMatch(
      /\/models\/characters\/clara\.vrm$/,
    );

    // Meeting room accent chairs (SheenChair) must not overlap meeting-table or corridor nodes
    const meetingTable = FURNITURE_AABBS.find((b) => b.id === 'meeting-table')!;
    const meetingChairCenters: [number, number][] = [
      [0.7, -4.05],
      [1.5, -4.05],
      [2.3, -4.05],
      [0.7, -1.95],
      [1.5, -1.95],
      [2.3, -1.95],
    ];
    for (const [cx, cz] of meetingChairCenters) {
      const chairBox = { minX: cx - 0.29, maxX: cx + 0.29, minZ: cz - 0.29, maxZ: cz + 0.29 };
      const overlapsTable =
        chairBox.minX < meetingTable.maxX &&
        chairBox.maxX > meetingTable.minX &&
        chairBox.minZ < meetingTable.maxZ &&
        chairBox.maxZ > meetingTable.minZ;
      expect(overlapsTable).toBe(false);

      for (const node of CORRIDOR_NODES) {
        const dist = Math.hypot(node.x - cx, node.z - cz);
        expect(dist).toBeGreaterThan(0.5);
      }
    }

    // Verify all corridor nodes remain strictly clear of FURNITURE_AABBS
    for (const node of CORRIDOR_NODES) {
      expect(pointIntersectsFurniture(node, 0.15)).toBe(false);
    }

    // Smoke test normalizeGlbMaterials on empty group
    const empty = new THREE.Group();
    expect(() => normalizeGlbMaterials(empty)).not.toThrow();
  });

  it('normalizes VRM MToonMaterial to prevent studio lighting blowout without double-scaling shared materials', () => {
    const sharedMtoon = new MToonMaterial({
      color: new THREE.Color(1, 1, 1),
      shadeColorFactor: new THREE.Color(1, 1, 1),
      shadingToonyFactor: 0.95,
      giEqualizationFactor: 0.1,
      outlineWidthFactor: 0.008,
      emissiveIntensity: 1.5,
    });

    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), sharedMtoon));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), sharedMtoon));

    normalizeVrmMaterials(group);

    // Scaled once (0.62), not twice (0.3844)
    expect(sharedMtoon.color.r).toBeCloseTo(0.62, 3);
    expect(sharedMtoon.shadeColorFactor.r).toBeCloseTo(0.78, 3);
    expect(sharedMtoon.shadingToonyFactor).toBeCloseTo(0.72, 3);
    expect(sharedMtoon.giEqualizationFactor).toBeCloseTo(0.35, 3);
    expect(sharedMtoon.outlineWidthFactor).toBeCloseTo(0.0022, 4);
    expect(sharedMtoon.emissiveIntensity).toBeLessThanOrEqual(0.5);
  });
});

describe('CharacterRigAdapter — Pose Mapping, Gendered Clips, Retargeting & Fallback', () => {
  it('selects gendered walk clips (Walk_Formal_Loop for female vs Walk_Loop for male) and maps all poses cleanly', () => {
    expect(selectOfficeAnimClip('walk', 'female', 1.6)).toBe('Walk_Formal_Loop');
    expect(selectOfficeAnimClip('walk', 'male', 1.6)).toBe('Walk_Loop');
    expect(selectOfficeAnimClip('patrol', 'female', 1.4)).toBe('Walk_Formal_Loop');
    expect(selectOfficeAnimClip('patrol', 'male', 1.4)).toBe('Walk_Loop');
    expect(selectOfficeAnimClip('idle', 'female', 0)).toBe('Idle_Loop');
    expect(selectOfficeAnimClip('sit_type', 'female', 0, true)).toBe('Sitting_Idle_Loop');
    expect(selectOfficeAnimClip('present_discuss', 'male', 0, false)).toBe('Idle_Talking_Loop');
    expect(selectOfficeAnimClip('chat_talk', 'female', 0, true)).toBe('Sitting_Talking_Loop');
    expect(selectOfficeAnimClip('stretch', 'male', 0, false)).toBe('Interact');
    expect(selectOfficeAnimClip('celebrate', 'female', 0, false)).toBe('Dance_Loop');
    expect(selectOfficeAnimClip('celebrate', 'male', 0, true)).toBe('Sitting_Talking_Loop');
  });

  it('performs rotation-only retargeting stripping non-root bone translations and zeroing root X/Z drift', () => {
    const { vrm } = createMockVrm();
    const animLib = createMockAnimLibrary();
    const retargeted = retargetUalClipToVrm(animLib.clips[0], animLib.scene, vrm);

    const trackNames = retargeted.tracks.map((t) => t.name);
    expect(trackNames).toContain('Normalized_hips.quaternion');
    expect(trackNames).toContain('Normalized_hips.position');
    expect(trackNames).toContain('Normalized_spine.quaternion');
    expect(trackNames).toContain('Normalized_leftUpperArm.quaternion');
    // Non-root bone translation MUST be stripped to preserve male/female limb proportions
    expect(trackNames).not.toContain('Normalized_leftUpperArm.position');

    // Hips X/Z translation must stay anchored at 0 (no world navigation drift)
    const hipsPosTrack = retargeted.tracks.find((t) => t.name === 'Normalized_hips.position')!;
    for (let i = 0; i < hipsPosTrack.values.length; i += 3) {
      expect(hipsPosTrack.values[i]).toBeCloseTo(0, 5);
      expect(hipsPosTrack.values[i + 2]).toBeCloseTo(0, 5);
    }

    expect(Object.keys(UAL_TO_VRM_BONE_MAP).length).toBeGreaterThanOrEqual(20);
  });

  it('drives ProceduralRigAdapter cleanly as frame-0 and non-pilot fallback and disposes safely', () => {
    const adapter = new ProceduralRigAdapter('nOMWV1Hacco', 'permanent', 'clara');
    expect(adapter.isGlbRig).toBe(false);
    expect(adapter.role).toBe('clara');
    expect(adapter.root.userData.characterId).toBe('nOMWV1Hacco');

    adapter.updatePose('walk', 1.6, 1.2, 0.016, true, true);
    expect(adapter.sitWeight).toBeLessThan(0.1);

    for (let i = 0; i < 20; i++) {
      adapter.updatePose('sit_type', 0, i * 0.05, 0.05, false, false, { isSeated: true });
    }
    expect(adapter.sitWeight).toBeGreaterThan(0.7);
    expect(() => adapter.dispose()).not.toThrow();
  });

  it('drives GlbSkinnedRigAdapter across all poses, attaches headWorldAnchor to head bone, updates VRM expressions, and disposes cleanly', () => {
    const { vrm, updateSpy, setExprSpy, headBone } = createMockVrm();
    const animLib = createMockAnimLibrary();
    const claraCfg = FLAGSHIP_VRM_CONFIGS.clara!;

    const adapter = new GlbSkinnedRigAdapter('nOMWV1Hacco', 'permanent', claraCfg, vrm, animLib);
    expect(adapter.isGlbRig).toBe(true);
    expect(adapter.root.userData.characterId).toBe('nOMWV1Hacco');
    expect(adapter.headWorldAnchor.parent).toBe(headBone);

    const poses: CharacterPoseType[] = [
      'idle',
      'walk',
      'present_discuss',
      'sit_type',
      'stretch',
      'celebrate',
    ];
    for (const pose of poses) {
      const speed = pose === 'walk' ? 1.8 : 0;
      adapter.updatePose(pose, speed, 2.5, 0.033, pose === 'idle', pose === 'idle', {
        isSeated: pose === 'sit_type',
      });
    }

    // Verify female flagship uses Walk_Formal_Loop when walking
    adapter.updatePose('walk', 1.75, 3.0, 0.033, false, false);
    expect(adapter.getActiveClipName()).toBe('Walk_Formal_Loop');

    // Verify VRM update (SpringBone + humanoid) and expressions (blink + happy) were driven
    expect(updateSpy).toHaveBeenCalled();
    expect(setExprSpy).toHaveBeenCalledWith('blink', expect.any(Number));
    expect(setExprSpy).toHaveBeenCalledWith('happy', expect.any(Number));

    expect(() => adapter.dispose()).not.toThrow();
  });

  it('returns null for non-pilot roles so remaining 8 characters remain on ProceduralRigAdapter', async () => {
    const result = await loadFlagshipVrmRigAdapter('yEfP99g5IZw', 'permanent', 'pm');
    expect(result).toBeNull();
    expect(Object.keys(FLAGSHIP_VRM_CONFIGS).sort()).toEqual(['clara', 'dev-lead']);
  });
});
