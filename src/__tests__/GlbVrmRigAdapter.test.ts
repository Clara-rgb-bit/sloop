import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  disposeObject3DResources,
  fitGlbToAABB,
  normalizeCharacterPbrMaterials,
  normalizeGlbMaterials,
  resolvePublicAssetUrl,
} from '../three/glbAssetLoader';
import { ProceduralRigAdapter } from '../three/proceduralRigAdapter';
import {
  applyRelaxedFingerCurl,
  computeClipCrossfadeSec,
  DEFAULT_CROSSFADE_SEC,
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  loadFlagshipCharacterRigAdapter,
  PlaceholderRigAdapter,
  REF_WALK_SPEED_ARTIST,
  REF_WALK_SPEED_FEMALE,
  REF_WALK_SPEED_MALE,
  REF_WALK_SPEED_PERF,
  REF_WALK_SPEED_PM,
  REF_WALK_SPEED_QA_LEAD,
  REF_WALK_SPEED_A11Y,
  REF_WALK_SPEED_DEV_ENG,
  REF_WALK_SPEED_QA_ENG,
  REF_WALK_SPEED_OPS,
  retargetUalClipToMixamo,
  SEAT_TRANSITION_CROSSFADE_SEC,
  selectOfficeAnimClip,
  UAL_TO_MIXAMO_BONE_MAP,
  WALK_TIMESCALE_MAX,
  WALK_TIMESCALE_MIN,
  WALK_TRANSITION_CROSSFADE_SEC,
} from '../three/rigAdapter';
import { buildRoleCustomClips, type FlagshipAnimRole } from '../three/mixamoAnimationFactory';
import { ROLE_ANIMATION_PROFILES } from '../three/roleAnimationProfiles';

const buildClaraCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('clara', r);
const buildDevLeadCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('dev-lead', r);
const buildArtistCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('artist', r);
const buildReceptionistCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('sec', r);
const buildPerfCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('perf', r);
const buildPmCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('pm', r);
const buildQaLeadCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('qa-lead', r);
const buildA11yCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('a11y', r);
const buildDevEngCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('dev-eng', r);
const buildQaEngCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('qa-eng', r);
const buildOpsCustomClips = (r: THREE.Object3D) => buildRoleCustomClips('ops', r);

const CLARA_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.clara.refWalkSpeed;
const DEV_LEAD_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES['dev-lead'].refWalkSpeed;
const ARTIST_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.artist.refWalkSpeed;
const RECEPTIONIST_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.sec.refWalkSpeed;
const PERF_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.perf.refWalkSpeed;
const PM_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.pm.refWalkSpeed;
const QA_LEAD_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES['qa-lead'].refWalkSpeed;
const A11Y_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.a11y.refWalkSpeed;
const DEV_ENG_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES['dev-eng'].refWalkSpeed;
const QA_ENG_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES['qa-eng'].refWalkSpeed;
const OPS_REF_WALK_SPEED = ROLE_ANIMATION_PROFILES.ops.refWalkSpeed;
import { getSharedCharPool } from '../three/character/characterMaterials';
import {
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  LOUNGE_ACCENT_CHAIR_SEAT_Y,
  OFFICE_CHAIR_SEAT_Y,
  pointIntersectsFurniture,
  type CharacterPoseType,
} from '../three/officeLayout';

/**
 * Builds a realistic Mixamo-rigged character hierarchy with A-pose (~45° downward) arms,
 * scaled armature parent (like FBX-converted GLBs), finger bones, and a body mesh.
 */
function createMockMixamoCharacter(): {
  scene: THREE.Group;
  hips: THREE.Bone;
  headBone: THREE.Bone;
  leftArm: THREE.Bone;
  leftForeArm: THREE.Bone;
  rightArm: THREE.Bone;
  rightForeArm: THREE.Bone;
  indexFinger1: THREE.Bone;
  thumb1: THREE.Bone;
} {
  const scene = new THREE.Group();
  const armature = new THREE.Group();
  armature.name = 'Armature';
  // Realistic parent world scale (similar to normalized FBX -> GLB export)
  armature.scale.setScalar(1.42);
  scene.add(armature);

  const hips = new THREE.Bone();
  hips.name = 'mixamorigHips';
  hips.position.set(0, 0.675, 0);
  armature.add(hips);

  const spine = new THREE.Bone();
  spine.name = 'mixamorigSpine';
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  const spine1 = new THREE.Bone();
  spine1.name = 'mixamorigSpine1';
  spine1.position.set(0, 0.1, 0);
  spine.add(spine1);

  const spine2 = new THREE.Bone();
  spine2.name = 'mixamorigSpine2';
  spine2.position.set(0, 0.1, 0);
  spine1.add(spine2);

  const neck = new THREE.Bone();
  neck.name = 'mixamorigNeck';
  neck.position.set(0, 0.1, 0);
  spine2.add(neck);

  const headBone = new THREE.Bone();
  headBone.name = 'mixamorigHead';
  headBone.position.set(0, 0.08, 0);
  neck.add(headBone);

  // Left arm in ~45° downward A-pose
  const leftShoulder = new THREE.Bone();
  leftShoulder.name = 'mixamorigLeftShoulder';
  leftShoulder.position.set(0.05, 0.08, 0);
  spine2.add(leftShoulder);

  const leftArm = new THREE.Bone();
  leftArm.name = 'mixamorigLeftArm';
  leftArm.position.set(0.08, 0, 0);
  leftShoulder.add(leftArm);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = 'mixamorigLeftForeArm';
  leftForeArm.position.set(0.12, -0.16, 0.02);
  leftArm.add(leftForeArm);

  const leftHand = new THREE.Bone();
  leftHand.name = 'mixamorigLeftHand';
  leftHand.position.set(0.11, -0.12, 0.04);
  leftForeArm.add(leftHand);

  const indexFinger1 = new THREE.Bone();
  indexFinger1.name = 'mixamorigLeftHandIndex1';
  indexFinger1.position.set(0.03, -0.02, 0.01);
  leftHand.add(indexFinger1);

  const thumb1 = new THREE.Bone();
  thumb1.name = 'mixamorigLeftHandThumb1';
  thumb1.position.set(0.01, -0.02, 0.02);
  leftHand.add(thumb1);

  // Right arm in ~45° downward A-pose
  const rightShoulder = new THREE.Bone();
  rightShoulder.name = 'mixamorigRightShoulder';
  rightShoulder.position.set(-0.05, 0.08, 0);
  spine2.add(rightShoulder);

  const rightArm = new THREE.Bone();
  rightArm.name = 'mixamorigRightArm';
  rightArm.position.set(-0.08, 0, 0);
  rightShoulder.add(rightArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = 'mixamorigRightForeArm';
  rightForeArm.position.set(-0.12, -0.16, 0.02);
  rightArm.add(rightForeArm);

  const rightHand = new THREE.Bone();
  rightHand.name = 'mixamorigRightHand';
  rightHand.position.set(-0.11, -0.12, 0.04);
  rightForeArm.add(rightHand);

  // Body mesh so Box3 height normalization works realistically
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 1.68, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xffffff }),
  );
  bodyMesh.position.set(0, 0.84, 0);
  scene.add(bodyMesh);

  return {
    scene,
    hips,
    headBone,
    leftArm,
    leftForeArm,
    rightArm,
    rightForeArm,
    indexFinger1,
    thumb1,
  };
}

/**
 * Builds a mock Quaternius UAL T-pose source skeleton and 8 core animation clips.
 */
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

  // UAL T-pose horizontal arms (+X for Left, -X for Right)
  const lUpper = new THREE.Object3D();
  lUpper.name = 'DEF-upper_arm.L';
  lUpper.position.set(0.18, 0.35, 0);
  spine.add(lUpper);

  const lFore = new THREE.Object3D();
  lFore.name = 'DEF-forearm.L';
  lFore.position.set(0.28, 0, 0);
  lUpper.add(lFore);

  const lHand = new THREE.Object3D();
  lHand.name = 'DEF-hand.L';
  lHand.position.set(0.24, 0, 0);
  lFore.add(lHand);

  const rUpper = new THREE.Object3D();
  rUpper.name = 'DEF-upper_arm.R';
  rUpper.position.set(-0.18, 0.35, 0);
  spine.add(rUpper);

  const rFore = new THREE.Object3D();
  rFore.name = 'DEF-forearm.R';
  rFore.position.set(-0.28, 0, 0);
  rUpper.add(rFore);

  const rHand = new THREE.Object3D();
  rHand.name = 'DEF-hand.R';
  rHand.position.set(-0.24, 0, 0);
  rFore.add(rHand);

  const times = new Float32Array([0, 0.5, 1.0]);
  const identQuat = new Float32Array([0, 0, 0, 1, 0, 0.1, 0, 0.995, 0, 0, 0, 1]);
  const hipsPos = new Float32Array([0.5, 0.92, 0.4, 0.5, 0.98, 0.4, 0.5, 0.92, 0.4]);
  const armPos = new Float32Array([0.18, 0.35, 0, 0.22, 0.4, 0, 0.18, 0.35, 0]);

  const makeClip = (name: string) =>
    new THREE.AnimationClip(name, 1.0, [
      new THREE.QuaternionKeyframeTrack('DEF-hips.quaternion', times, identQuat),
      new THREE.VectorKeyframeTrack('DEF-hips.position', times, hipsPos),
      new THREE.QuaternionKeyframeTrack('DEF-spine.001.quaternion', times, identQuat),
      new THREE.QuaternionKeyframeTrack('DEF-upper_arm.L.quaternion', times, identQuat),
      new THREE.QuaternionKeyframeTrack('DEF-forearm.L.quaternion', times, identQuat),
      new THREE.QuaternionKeyframeTrack('DEF-upper_arm.R.quaternion', times, identQuat),
      new THREE.QuaternionKeyframeTrack('DEF-forearm.R.quaternion', times, identQuat),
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

describe('GLB Asset Loader, PBR Normalization & fitGlbToAABB', () => {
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
    expect(resolvePublicAssetUrl('models/characters/clara.glb')).toMatch(
      /\/models\/characters\/clara\.glb$/,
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

  it('normalizes character PBR materials with anisotropy = 4 and balanced studio highlights', () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const roughnessMap = new THREE.Texture();
    const sharedPbr = new THREE.MeshStandardMaterial({
      color: new THREE.Color(1, 1, 1),
      map,
      normalMap,
      roughnessMap,
      roughness: 1,
      metalness: 1,
      envMapIntensity: 1.4,
      emissiveIntensity: 1.2,
    });

    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), sharedPbr));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), sharedPbr));

    normalizeCharacterPbrMaterials(group, { anisotropy: 4 });

    expect(map.anisotropy).toBe(4);
    expect(normalMap.anisotropy).toBe(4);
    expect(roughnessMap.anisotropy).toBe(4);
    expect(sharedPbr.color.r).toBeCloseTo(0.92, 3);
    expect(sharedPbr.envMapIntensity).toBeLessThanOrEqual(0.85);
    expect(sharedPbr.emissiveIntensity).toBeLessThanOrEqual(0.5);
  });
});

describe('CharacterRigAdapter — Mixamo Retargeting, Walk Calibration & Fallback', () => {
  it('selects gendered walk clips (Walk_Formal_Loop for female vs Walk_Loop for male) and maps all poses cleanly', () => {
    expect(selectOfficeAnimClip('walk', 'female', 1.48)).toBe('Walk_Formal_Loop');
    expect(selectOfficeAnimClip('walk', 'male', 1.48)).toBe('Walk_Loop');
    expect(selectOfficeAnimClip('patrol', 'female', 1.12)).toBe('Walk_Formal_Loop');
    expect(selectOfficeAnimClip('patrol', 'male', 1.12)).toBe('Walk_Loop');
    expect(selectOfficeAnimClip('idle', 'female', 0)).toBe('Idle_Loop');
    expect(selectOfficeAnimClip('sit_type', 'female', 0, true)).toBe('Sitting_Idle_Loop');
    expect(selectOfficeAnimClip('present_discuss', 'male', 0, false)).toBe('Idle_Talking_Loop');
    expect(selectOfficeAnimClip('chat_talk', 'female', 0, true)).toBe('Sitting_Talking_Loop');
    expect(selectOfficeAnimClip('stretch', 'male', 0, false)).toBe('Idle_Loop');
    expect(selectOfficeAnimClip('celebrate', 'female', 0, false)).toBe('Dance_Loop');
    expect(selectOfficeAnimClip('celebrate', 'male', 0, true)).toBe('Sitting_Talking_Loop');
  });

  it('retargets UAL T-pose clips onto Mixamo A-pose rig with arm alignment, valid unit quaternions, and scaled hips Y delta', () => {
    const { scene, hips, leftArm, leftForeArm, rightArm, rightForeArm } =
      createMockMixamoCharacter();
    const animLib = createMockAnimLibrary();

    const origLeftArmQuat = leftArm.quaternion.clone();
    const origLeftForeQuat = leftForeArm.quaternion.clone();
    const origRightArmQuat = rightArm.quaternion.clone();
    const origRightForeQuat = rightForeArm.quaternion.clone();

    const retargeted = retargetUalClipToMixamo(animLib.clips[0], animLib.scene, scene);

    // Original bind rotations on arm/forearm bones must be restored after retargeting
    expect(leftArm.quaternion.angleTo(origLeftArmQuat)).toBeLessThan(1e-5);
    expect(leftForeArm.quaternion.angleTo(origLeftForeQuat)).toBeLessThan(1e-5);
    expect(rightArm.quaternion.angleTo(origRightArmQuat)).toBeLessThan(1e-5);
    expect(rightForeArm.quaternion.angleTo(origRightForeQuat)).toBeLessThan(1e-5);

    const trackNames = retargeted.tracks.map((t) => t.name);
    expect(trackNames).toContain('mixamorigHips.quaternion');
    expect(trackNames).toContain('mixamorigHips.position');
    expect(trackNames).toContain('mixamorigSpine.quaternion');
    expect(trackNames).toContain('mixamorigLeftArm.quaternion');
    expect(trackNames).toContain('mixamorigLeftForeArm.quaternion');
    // Non-root bone translation MUST be stripped to preserve native limb proportions
    expect(trackNames).not.toContain('mixamorigLeftArm.position');

    // Every quaternion keyframe must be finite and unit-length (zero NaNs)
    for (const track of retargeted.tracks) {
      if (track instanceof THREE.QuaternionKeyframeTrack) {
        for (let i = 0; i < track.values.length; i += 4) {
          const x = track.values[i];
          const y = track.values[i + 1];
          const z = track.values[i + 2];
          const w = track.values[i + 3];
          expect(Number.isFinite(x)).toBe(true);
          expect(Number.isFinite(y)).toBe(true);
          expect(Number.isFinite(z)).toBe(true);
          expect(Number.isFinite(w)).toBe(true);
          const len = Math.hypot(x, y, z, w);
          expect(len).toBeCloseTo(1, 4);
        }
      }
    }

    // LeftArm keyframe 0 (source at rest T-pose) must reflect A-pose -> T-pose lift (non-identity)
    const leftArmTrack = retargeted.tracks.find((t) => t.name === 'mixamorigLeftArm.quaternion')!;
    const liftedQuat = new THREE.Quaternion(
      leftArmTrack.values[0],
      leftArmTrack.values[1],
      leftArmTrack.values[2],
      leftArmTrack.values[3],
    );
    expect(liftedQuat.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.4);

    // Hips X/Z translation must stay anchored at bind X/Z (no drift), while Y scales by parent world scale
    const hipsPosTrack = retargeted.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    for (let i = 0; i < hipsPosTrack.values.length; i += 3) {
      expect(hipsPosTrack.values[i]).toBeCloseTo(hips.position.x, 5);
      expect(hipsPosTrack.values[i + 2]).toBeCloseTo(hips.position.z, 5);
    }
    // Frame 1 has +0.06m UAL hips delta; divided by parent scale 1.42 and scaled by dstHipsY/srcHipsY
    const expectedScaleY = ((0.675 * 1.42) / 0.92) / 1.42;
    expect(hipsPosTrack.values[4] - hips.position.y).toBeCloseTo(0.06 * expectedScaleY, 4);

    expect(Object.keys(UAL_TO_MIXAMO_BONE_MAP).length).toBeGreaterThanOrEqual(24);
  });

  it('applies soft finger curl to Index/Middle/Ring/Pinky phalanges without affecting thumbs', () => {
    const { scene, indexFinger1, thumb1 } = createMockMixamoCharacter();
    const curled = applyRelaxedFingerCurl(scene, 0.25);

    expect(curled).toBe(1);
    expect(indexFinger1.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0.25, 4);
    expect(thumb1.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 5);
  });

  it('drives ProceduralRigAdapter cleanly as frame-0 and non-pilot fallback and disposes safely', () => {
    const adapter = new ProceduralRigAdapter('nOMWV1Hacco', 'permanent', 'clara');
    expect(adapter.isGlbRig).toBe(false);
    expect(adapter.role).toBe('clara');
    expect(adapter.root.userData.characterId).toBe('nOMWV1Hacco');

    adapter.updatePose('walk', 1.48, 1.2, 0.016, true, true);
    expect(adapter.sitWeight).toBeLessThan(0.1);

    for (let i = 0; i < 20; i++) {
      adapter.updatePose('sit_type', 0, i * 0.05, 0.05, false, false, { isSeated: true });
    }
    expect(adapter.sitWeight).toBeGreaterThan(0.7);
    expect(() => adapter.dispose()).not.toThrow();
  });

  it('mounts lightweight PlaceholderRigAdapter with headWorldAnchor and raycast hitProxy on frame 0 and disposes cleanly', () => {
    const adapter = new PlaceholderRigAdapter('nOMWV1Hacco', 'permanent', 'clara');
    expect(adapter.isGlbRig).toBe(false);
    expect(adapter.role).toBe('clara');
    expect(adapter.root.userData.isPlaceholderRig).toBe(true);
    expect(adapter.hitProxy.userData.characterId).toBe('nOMWV1Hacco');
    expect(adapter.hitProxy.userData.isHitProxy).toBe(true);
    expect(adapter.headWorldAnchor.position.y).toBeCloseTo(1.7, 2);

    adapter.updatePose('sit_type', 0, 0.5, 0.016, false, false, { isSeated: true });
    expect(adapter.sitWeight).toBe(1);
    expect(adapter.headWorldAnchor.position.y).toBeLessThan(1.5);

    adapter.updatePose('idle', 0, 1.0, 0.016, false, false, { isSeated: false });
    expect(adapter.sitWeight).toBe(0);
    expect(() => adapter.dispose()).not.toThrow();
    expect(() => adapter.dispose()).not.toThrow();
  });

  it('drives GlbSkinnedRigAdapter with calibrated walk timeScale, headWorldAnchor on mixamorigHead, reduced-motion freeze, and clean disposal', () => {
    const { scene, headBone } = createMockMixamoCharacter();
    const animLib = createMockAnimLibrary();
    const claraCfg = FLAGSHIP_CHARACTER_CONFIGS.clara!;

    expect(claraCfg.modelPath).toBe('models/characters/clara.glb');
    expect(claraCfg.targetHeightM).toBe(1.68);
    expect(FLAGSHIP_CHARACTER_CONFIGS['dev-lead']?.modelPath).toBe('models/characters/dev-lead.glb');
    expect(FLAGSHIP_CHARACTER_CONFIGS['dev-lead']?.targetHeightM).toBe(1.78);
    expect(FLAGSHIP_CHARACTER_CONFIGS.artist?.modelPath).toBe('models/characters/artist.glb');
    expect(FLAGSHIP_CHARACTER_CONFIGS.artist?.targetHeightM).toBe(1.66);
    expect(REF_WALK_SPEED_FEMALE).toBe(CLARA_REF_WALK_SPEED);
    expect(REF_WALK_SPEED_FEMALE).toBe(0.94);
    expect(REF_WALK_SPEED_ARTIST).toBe(ARTIST_REF_WALK_SPEED);
    expect(REF_WALK_SPEED_ARTIST).toBe(0.85);
    expect(REF_WALK_SPEED_MALE).toBe(DEV_LEAD_REF_WALK_SPEED);
    expect(REF_WALK_SPEED_MALE).toBe(1.05);

    const adapter = new GlbSkinnedRigAdapter('nOMWV1Hacco', 'permanent', claraCfg, scene, animLib);
    expect(adapter.isGlbRig).toBe(true);
    expect(adapter.root.userData.characterId).toBe('nOMWV1Hacco');
    expect(adapter.headWorldAnchor.parent).toBe(headBone);

    // Walk at calibrated speed -> timeScale = speed / REF_WALK_SPEED_FEMALE clamped to [0.55, 1.85]
    adapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(adapter.getActiveClipName()).toBe('Walk_Formal_Loop');
    expect(adapter.getActiveTimeScale()).toBeCloseTo(1.48 / REF_WALK_SPEED_FEMALE, 3);

    // Clamp upper and lower walk timeScale bounds
    adapter.updatePose('walk', 5.0, 1.1, 0.033, false, false);
    expect(adapter.getActiveTimeScale()).toBe(WALK_TIMESCALE_MAX);
    adapter.updatePose('walk', 0.2, 1.2, 0.033, false, false);
    expect(adapter.getActiveTimeScale()).toBe(WALK_TIMESCALE_MIN);

    // Reduced motion freezes active animation timeScale to 0
    adapter.updatePose('walk', 1.48, 1.3, 0.033, true, true, { reducedMotion: true });
    expect(adapter.getActiveTimeScale()).toBe(0);

    const poses: CharacterPoseType[] = [
      'idle',
      'walk',
      'present_discuss',
      'sit_type',
      'stretch',
      'celebrate',
    ];
    for (const pose of poses) {
      const speed = pose === 'walk' ? 1.48 : 0;
      adapter.updatePose(pose, speed, 2.5, 0.033, pose === 'idle', pose === 'idle', {
        isSeated: pose === 'sit_type',
      });
    }

    expect(() => adapter.dispose()).not.toThrow();
  });

  it('generates custom persona-aligned Mixamo clips for Clara and Dev Lead with valid finite unit quaternions and standalone loading', () => {
    const { scene: claraScene, hips } = createMockMixamoCharacter();
    const clips = buildClaraCustomClips(claraScene);

    const expectedClaraClips = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Formal_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const clipName of expectedClaraClips) {
      const clip = clips.get(clipName);
      expect(clip, `missing custom Clara clip ${clipName}`).toBeDefined();
      expect(clip!.duration).toBeGreaterThan(0.5);
      expect(clip!.tracks.length).toBeGreaterThan(0);

      for (const track of clip!.tracks) {
        expect(track.name).toMatch(/^mixamorig/);
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const x = track.values[i];
            const y = track.values[i + 1];
            const z = track.values[i + 2];
            const w = track.values[i + 3];
            expect(Number.isFinite(x)).toBe(true);
            expect(Number.isFinite(y)).toBe(true);
            expect(Number.isFinite(z)).toBe(true);
            expect(Number.isFinite(w)).toBe(true);
            expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 4);
          }
        } else if (track instanceof THREE.VectorKeyframeTrack) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i])).toBe(true);
          }
        }
      }
    }

    // Sitting clip lowers hips Y cleanly scaled by armature parent scale (1.42)
    const sitClip = clips.get('Sitting_Idle_Loop')!;
    const sitHipsPos = sitClip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(sitHipsPos).toBeDefined();
    expect(sitHipsPos.values[1]).toBeLessThan(hips.position.y - 0.2);

    // Clara GlbSkinnedRigAdapter initializes cleanly without external animLib (regression check)
    const claraAdapter = new GlbSkinnedRigAdapter(
      'nOMWV1Hacco',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      claraScene,
    );
    expect(claraAdapter.getActiveClipName()).toBe('Idle_Loop');
    claraAdapter.updatePose('walk', 1.48, 0.5, 0.033, false, false);
    expect(claraAdapter.getActiveClipName()).toBe('Walk_Formal_Loop');
    expect(claraAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / CLARA_REF_WALK_SPEED, 3);
    claraAdapter.updatePose('sit_type', 0, 1.0, 0.033, false, false, { isSeated: true });
    expect(claraAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    claraAdapter.dispose();

    // Dev Lead custom persona-aligned Mixamo clips
    const { scene: devScene, hips: devHips } = createMockMixamoCharacter();
    const devClips = buildDevLeadCustomClips(devScene);

    const expectedDevClips = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Loop',
      'Walk_Formal_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const clipName of expectedDevClips) {
      const clip = devClips.get(clipName);
      expect(clip, `missing custom Dev Lead clip ${clipName}`).toBeDefined();
      expect(clip!.duration).toBeGreaterThan(0.5);
      expect(clip!.tracks.length).toBeGreaterThan(0);

      for (const track of clip!.tracks) {
        expect(track.name).toMatch(/^mixamorig/);
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const x = track.values[i];
            const y = track.values[i + 1];
            const z = track.values[i + 2];
            const w = track.values[i + 3];
            expect(Number.isFinite(x)).toBe(true);
            expect(Number.isFinite(y)).toBe(true);
            expect(Number.isFinite(z)).toBe(true);
            expect(Number.isFinite(w)).toBe(true);
            expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 4);
          }
        } else if (track instanceof THREE.VectorKeyframeTrack) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i])).toBe(true);
          }
        }
      }
    }

    // Dev Lead sitting clip lowers hips Y cleanly scaled by armature parent scale (1.42)
    const devSitClip = devClips.get('Sitting_Idle_Loop')!;
    const devSitHipsPos = devSitClip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(devSitHipsPos).toBeDefined();
    expect(devSitHipsPos.values[1]).toBeLessThan(devHips.position.y - 0.2);

    // Dev Lead GlbSkinnedRigAdapter initializes standalone without external animLib (no office-anims.glb dependency)
    const devAdapter = new GlbSkinnedRigAdapter(
      'bJ12_be9kYk',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS['dev-lead']!,
      devScene,
    );
    expect(devAdapter.getActiveClipName()).toBe('Idle_Loop');
    devAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(devAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(devAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / DEV_LEAD_REF_WALK_SPEED, 3);
    devAdapter.updatePose('walk', 1.12, 1.2, 0.033, false, false);
    expect(devAdapter.getActiveTimeScale()).toBeCloseTo(1.12 / DEV_LEAD_REF_WALK_SPEED, 3);
    devAdapter.updatePose('present_discuss', 0, 1.5, 0.033, false, false, { isSeated: false });
    expect(devAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    devAdapter.updatePose('sit_type', 0, 2.0, 0.033, false, false, { isSeated: true });
    expect(devAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    devAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(devAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    devAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: false });
    expect(devAdapter.getActiveClipName()).toBe('Idle_Loop');
    devAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(devAdapter.getActiveClipName()).toBe('Dance_Loop');
    devAdapter.dispose();

    // Artist (美工妹子) custom persona-aligned Mixamo clips
    const { scene: artistScene, hips: artistHips } = createMockMixamoCharacter();
    const artistClips = buildArtistCustomClips(artistScene);

    const expectedArtistClips = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Formal_Loop',
      'Walk_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const clipName of expectedArtistClips) {
      const clip = artistClips.get(clipName);
      expect(clip, `missing custom Artist clip ${clipName}`).toBeDefined();
      expect(clip!.duration).toBeGreaterThan(0.5);
      expect(clip!.tracks.length).toBeGreaterThan(0);

      for (const track of clip!.tracks) {
        expect(track.name).toMatch(/^mixamorig/);
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const x = track.values[i];
            const y = track.values[i + 1];
            const z = track.values[i + 2];
            const w = track.values[i + 3];
            expect(Number.isFinite(x)).toBe(true);
            expect(Number.isFinite(y)).toBe(true);
            expect(Number.isFinite(z)).toBe(true);
            expect(Number.isFinite(w)).toBe(true);
            expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 4);
          }
        } else if (track instanceof THREE.VectorKeyframeTrack) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i])).toBe(true);
          }
        }
      }
    }

    // Artist sitting clip lowers hips Y cleanly scaled by armature parent scale (1.42)
    const artistSitClip = artistClips.get('Sitting_Idle_Loop')!;
    const artistSitHipsPos = artistSitClip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(artistSitHipsPos).toBeDefined();
    expect(artistSitHipsPos.values[1]).toBeLessThan(artistHips.position.y - 0.2);

    // Verify Artist has clearly visible, non-frozen micro-motion in Idle_Loop, Idle_Talking_Loop, and Sitting_Idle_Loop
    const measureTrackAngularSpanRad = (clip: THREE.AnimationClip, trackName: string): number => {
      const track = clip.tracks.find((t) => t.name === trackName);
      expect(track, `Missing track ${trackName} in ${clip.name}`).toBeDefined();
      const q0 = new THREE.Quaternion(
        track!.values[0],
        track!.values[1],
        track!.values[2],
        track!.values[3],
      );
      const qi = new THREE.Quaternion();
      let maxAngle = 0;
      for (let i = 4; i < track!.values.length; i += 4) {
        qi.set(track!.values[i], track!.values[i + 1], track!.values[i + 2], track!.values[i + 3]);
        maxAngle = Math.max(maxAngle, q0.angleTo(qi));
      }
      return maxAngle;
    };

    const artistIdleClip = artistClips.get('Idle_Loop')!;
    expect(measureTrackAngularSpanRad(artistIdleClip, 'mixamorigHead.quaternion')).toBeGreaterThan(0.12);
    expect(measureTrackAngularSpanRad(artistIdleClip, 'mixamorigRightForeArm.quaternion')).toBeGreaterThan(0.25);
    // Lower-body idle hips stay intentionally calm & grounded (no restless leg/hip fidgeting)
    expect(measureTrackAngularSpanRad(artistIdleClip, 'mixamorigHips.quaternion')).toBeLessThan(0.03);

    const artistTalkClip = artistClips.get('Idle_Talking_Loop')!;
    expect(measureTrackAngularSpanRad(artistTalkClip, 'mixamorigRightForeArm.quaternion')).toBeGreaterThan(0.45);
    expect(measureTrackAngularSpanRad(artistTalkClip, 'mixamorigHead.quaternion')).toBeGreaterThan(0.12);

    expect(measureTrackAngularSpanRad(artistSitClip, 'mixamorigRightForeArm.quaternion')).toBeGreaterThan(0.15);
    expect(measureTrackAngularSpanRad(artistSitClip, 'mixamorigHead.quaternion')).toBeGreaterThan(0.12);

    // Artist GlbSkinnedRigAdapter initializes standalone without external animLib
    const artistAdapter = new GlbSkinnedRigAdapter(
      '5lVbOYZ1IK4',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.artist!,
      artistScene,
    );
    expect(artistAdapter.getActiveClipName()).toBe('Idle_Loop');
    artistAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(artistAdapter.getActiveClipName()).toBe('Walk_Formal_Loop');
    expect(artistAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / ARTIST_REF_WALK_SPEED, 3);
    artistAdapter.updatePose('walk', 1.12, 1.2, 0.033, false, false);
    expect(artistAdapter.getActiveTimeScale()).toBeCloseTo(1.12 / ARTIST_REF_WALK_SPEED, 3);
    artistAdapter.updatePose('sit_type', 0, 2.0, 0.033, false, false, { isSeated: true });
    expect(artistAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    artistAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(artistAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    artistAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: false });
    expect(artistAdapter.getActiveClipName()).toBe('Idle_Loop');
    artistAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(artistAdapter.getActiveClipName()).toBe('Dance_Loop');
    artistAdapter.dispose();

    // Receptionist (`sec`) custom persona-aligned Mixamo clips
    const { scene: secScene, hips: secHips } = createMockMixamoCharacter();
    const secClips = buildReceptionistCustomClips(secScene);

    const expectedSecClips = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Formal_Loop',
      'Walk_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const clipName of expectedSecClips) {
      const clip = secClips.get(clipName);
      expect(clip, `missing custom Receptionist clip ${clipName}`).toBeDefined();
      expect(clip!.duration).toBeGreaterThan(0.5);
      expect(clip!.tracks.length).toBeGreaterThan(0);

      for (const track of clip!.tracks) {
        expect(track.name).toMatch(/^mixamorig/);
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const x = track.values[i];
            const y = track.values[i + 1];
            const z = track.values[i + 2];
            const w = track.values[i + 3];
            expect(Number.isFinite(x)).toBe(true);
            expect(Number.isFinite(y)).toBe(true);
            expect(Number.isFinite(z)).toBe(true);
            expect(Number.isFinite(w)).toBe(true);
            expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 4);
          }
        } else if (track instanceof THREE.VectorKeyframeTrack) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i])).toBe(true);
          }
        }
      }
    }

    // Receptionist sitting clip lowers hips Y cleanly scaled by armature parent scale (1.42)
    const secSitClip = secClips.get('Sitting_Idle_Loop')!;
    const secSitHipsPos = secSitClip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(secSitHipsPos).toBeDefined();
    expect(secSitHipsPos.values[1]).toBeLessThan(secHips.position.y - 0.2);

    // Receptionist GlbSkinnedRigAdapter initializes standalone without external animLib
    const secConfig = FLAGSHIP_CHARACTER_CONFIGS.sec!;
    expect(secConfig.modelPath).toBe('models/characters/receptionist.glb');
    expect(secConfig.targetHeightM).toBe(1.67);
    const secAdapter = new GlbSkinnedRigAdapter('Z5RnqIOqgY4', 'permanent', secConfig, secScene);
    expect(secAdapter.getActiveClipName()).toBe('Idle_Loop');
    secAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(secAdapter.getActiveClipName()).toBe('Walk_Formal_Loop');
    expect(secAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / RECEPTIONIST_REF_WALK_SPEED, 3);
    secAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(secAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    secAdapter.updatePose('chat_talk', 0, 2.0, 0.033, false, false, { isSeated: true });
    expect(secAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    secAdapter.updatePose('stretch', 0, 2.5, 0.033, false, false, { isSeated: false });
    expect(secAdapter.getActiveClipName()).toBe('Idle_Loop');
    secAdapter.dispose();

    // Performance Specialist (`perf`, 疯狂性能专家) custom persona-aligned Mixamo clips
    const { scene: perfScene, hips: perfHips } = createMockMixamoCharacter();
    const perfClips = buildPerfCustomClips(perfScene);

    const expectedPerfClips = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Formal_Loop',
      'Walk_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const clipName of expectedPerfClips) {
      const clip = perfClips.get(clipName);
      expect(clip, `missing custom Perf clip ${clipName}`).toBeDefined();
      expect(clip!.duration).toBeGreaterThan(0.5);
      expect(clip!.tracks.length).toBeGreaterThan(0);

      for (const track of clip!.tracks) {
        expect(track.name).toMatch(/^mixamorig/);
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const x = track.values[i];
            const y = track.values[i + 1];
            const z = track.values[i + 2];
            const w = track.values[i + 3];
            expect(Number.isFinite(x)).toBe(true);
            expect(Number.isFinite(y)).toBe(true);
            expect(Number.isFinite(z)).toBe(true);
            expect(Number.isFinite(w)).toBe(true);
            expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 4);
          }
        } else if (track instanceof THREE.VectorKeyframeTrack) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i])).toBe(true);
          }
        }
      }
    }

    // Performance Specialist sitting clip lowers hips Y cleanly scaled by armature parent scale (1.42)
    const perfSitClip = perfClips.get('Sitting_Idle_Loop')!;
    const perfSitHipsPos = perfSitClip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(perfSitHipsPos).toBeDefined();
    expect(perfSitHipsPos.values[1]).toBeLessThan(perfHips.position.y - 0.2);

    // Performance Specialist GlbSkinnedRigAdapter initializes standalone without external animLib
    const perfConfig = FLAGSHIP_CHARACTER_CONFIGS.perf!;
    expect(perfConfig.modelPath).toBe('models/characters/perf.glb');
    expect(perfConfig.targetHeightM).toBe(1.67);
    expect(perfConfig.gender).toBe('female');
    expect(REF_WALK_SPEED_PERF).toBe(PERF_REF_WALK_SPEED);
    const perfAdapter = new GlbSkinnedRigAdapter('6q03Q_Kh-H4', 'permanent', perfConfig, perfScene);
    expect(perfAdapter.getActiveClipName()).toBe('Idle_Loop');
    perfAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(perfAdapter.getActiveClipName()).toBe('Walk_Formal_Loop');
    expect(perfAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / PERF_REF_WALK_SPEED, 3);
    perfAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(perfAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    perfAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(perfAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    perfAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(perfAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    perfAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: false });
    expect(perfAdapter.getActiveClipName()).toBe('Idle_Loop');
    perfAdapter.dispose();
  });

  it('builds persona-aligned custom Mixamo clips and GlbSkinnedRigAdapter transitions for Product Manager (pm)', () => {
    const { scene: pmScene, hips: pmHips } = createMockMixamoCharacter();
    const pmClips = buildPmCustomClips(pmScene);
    expect(pmClips.size).toBeGreaterThanOrEqual(8);
    expect(pmClips.has('Idle_Loop')).toBe(true);
    expect(pmClips.has('Idle_Talking_Loop')).toBe(true);
    expect(pmClips.has('Walk_Loop')).toBe(true);
    expect(pmClips.has('Walk_Formal_Loop')).toBe(true);
    expect(pmClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(pmClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(pmClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(pmClips.has('Interact')).toBe(true);
    expect(pmClips.has('Dance_Loop')).toBe(true);

    const pmSitHipsPos = pmClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(pmSitHipsPos).toBeDefined();
    expect(pmSitHipsPos.values[1]).toBeLessThan(pmHips.position.y - 0.2);

    const pmConfig = FLAGSHIP_CHARACTER_CONFIGS.pm!;
    expect(pmConfig.modelPath).toBe('models/characters/pm.glb');
    expect(pmConfig.targetHeightM).toBe(1.76);
    expect(pmConfig.gender).toBe('male');
    expect(REF_WALK_SPEED_PM).toBe(PM_REF_WALK_SPEED);

    const pmAdapter = new GlbSkinnedRigAdapter('yEfP99g5IZw', 'permanent', pmConfig, pmScene);
    expect(pmAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(pmAdapter.getCoffeeMugMesh()).toBeNull();
    pmAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(pmAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(pmAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / PM_REF_WALK_SPEED, 3);
    pmAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(pmAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    pmAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(pmAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    pmAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(pmAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    pmAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(pmAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    pmAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(pmAdapter.getActiveClipName()).toBe('Dance_Loop');
    pmAdapter.dispose();
  });

  it('builds persona-aligned custom Mixamo clips and GlbSkinnedRigAdapter transitions for QA Lead (qa-lead)', () => {
    const { scene: qaScene, hips: qaHips } = createMockMixamoCharacter();
    const qaClips = buildQaLeadCustomClips(qaScene);
    expect(qaClips.size).toBeGreaterThanOrEqual(8);
    expect(qaClips.has('Idle_Loop')).toBe(true);
    expect(qaClips.has('Idle_Talking_Loop')).toBe(true);
    expect(qaClips.has('Walk_Loop')).toBe(true);
    expect(qaClips.has('Walk_Formal_Loop')).toBe(true);
    expect(qaClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(qaClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(qaClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(qaClips.has('Interact')).toBe(true);
    expect(qaClips.has('Dance_Loop')).toBe(true);

    const qaSitHipsPos = qaClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(qaSitHipsPos).toBeDefined();
    expect(qaSitHipsPos.values[1]).toBeLessThan(qaHips.position.y - 0.2);

    const qaConfig = FLAGSHIP_CHARACTER_CONFIGS['qa-lead']!;
    expect(qaConfig.modelPath).toBe('models/characters/qa-lead.glb');
    expect(qaConfig.targetHeightM).toBe(1.77);
    expect(qaConfig.gender).toBe('male');
    expect(qaConfig.accentColor).toBe(0x10b981);
    expect(REF_WALK_SPEED_QA_LEAD).toBe(QA_LEAD_REF_WALK_SPEED);

    const qaAdapter = new GlbSkinnedRigAdapter('KLtMgzvhtP8', 'permanent', qaConfig, qaScene);
    expect(qaAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(qaAdapter.getCoffeeMugMesh()).toBeNull();
    qaAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(qaAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(qaAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / QA_LEAD_REF_WALK_SPEED, 3);
    qaAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(qaAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    qaAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(qaAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    qaAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(qaAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    qaAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(qaAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    qaAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(qaAdapter.getActiveClipName()).toBe('Dance_Loop');
    qaAdapter.dispose();
  });

  it('builds persona-aligned custom Mixamo clips and GlbSkinnedRigAdapter transitions for Accessibility Specialist (a11y)', () => {
    const { scene: a11yScene, hips: a11yHips } = createMockMixamoCharacter();
    const a11yClips = buildA11yCustomClips(a11yScene);
    expect(a11yClips.size).toBeGreaterThanOrEqual(8);
    expect(a11yClips.has('Idle_Loop')).toBe(true);
    expect(a11yClips.has('Idle_Talking_Loop')).toBe(true);
    expect(a11yClips.has('Walk_Loop')).toBe(true);
    expect(a11yClips.has('Walk_Formal_Loop')).toBe(true);
    expect(a11yClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(a11yClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(a11yClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(a11yClips.has('Interact')).toBe(true);
    expect(a11yClips.has('Dance_Loop')).toBe(true);

    const a11ySitHipsPos = a11yClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(a11ySitHipsPos).toBeDefined();
    expect(a11ySitHipsPos.values[1]).toBeLessThan(a11yHips.position.y - 0.2);

    const a11yConfig = FLAGSHIP_CHARACTER_CONFIGS.a11y!;
    expect(a11yConfig.modelPath).toBe('models/characters/a11y.glb');
    expect(a11yConfig.targetHeightM).toBe(1.77);
    expect(a11yConfig.gender).toBe('male');
    expect(a11yConfig.accentColor).toBe(0x22d3ee);
    expect(REF_WALK_SPEED_A11Y).toBe(A11Y_REF_WALK_SPEED);

    const a11yAdapter = new GlbSkinnedRigAdapter('Up1trh_F8Hw', 'permanent', a11yConfig, a11yScene);
    expect(a11yAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(a11yAdapter.getCoffeeMugMesh()).toBeNull();
    a11yAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(a11yAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(a11yAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / A11Y_REF_WALK_SPEED, 3);
    a11yAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(a11yAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    a11yAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(a11yAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    a11yAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(a11yAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    a11yAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(a11yAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    a11yAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(a11yAdapter.getActiveClipName()).toBe('Dance_Loop');
    a11yAdapter.dispose();
  });

  it('builds persona-aligned Mixamo clips for Dev Engineer (dev-eng / temp-dev-engineer) and wires temp flagship config', () => {
    const { scene: devEngScene, hips: devEngHips } = createMockMixamoCharacter();
    const devEngClips = buildDevEngCustomClips(devEngScene);
    expect(devEngClips.has('Idle_Loop')).toBe(true);
    expect(devEngClips.has('Idle_Talking_Loop')).toBe(true);
    expect(devEngClips.has('Walk_Loop')).toBe(true);
    expect(devEngClips.has('Walk_Formal_Loop')).toBe(true);
    expect(devEngClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(devEngClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(devEngClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(devEngClips.has('Interact')).toBe(true);
    expect(devEngClips.has('Dance_Loop')).toBe(true);

    const devEngSitHipsPos = devEngClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(devEngSitHipsPos).toBeDefined();
    expect(devEngSitHipsPos.values[1]).toBeLessThan(devEngHips.position.y - 0.2);

    const devEngConfig = FLAGSHIP_CHARACTER_CONFIGS['dev-eng']!;
    expect(devEngConfig.modelPath).toBe('models/characters/dev-eng.glb');
    expect(devEngConfig.targetHeightM).toBe(1.76);
    expect(devEngConfig.gender).toBe('male');
    expect(devEngConfig.accentColor).toBe(0x22d3ee);
    expect(REF_WALK_SPEED_DEV_ENG).toBe(DEV_ENG_REF_WALK_SPEED);

    const devEngAdapter = new GlbSkinnedRigAdapter(
      'temp-dev-engineer',
      'temp',
      devEngConfig,
      devEngScene,
    );
    expect(devEngAdapter.root.userData.kind).toBe('temp');
    expect(devEngAdapter.root.userData.role).toBe('dev-eng');
    expect(devEngAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(devEngAdapter.getCoffeeMugMesh()).toBeNull();
    devEngAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(devEngAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(devEngAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / DEV_ENG_REF_WALK_SPEED, 3);
    devEngAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(devEngAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    devEngAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(devEngAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    devEngAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(devEngAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    devEngAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(devEngAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    devEngAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(devEngAdapter.getActiveClipName()).toBe('Dance_Loop');
    devEngAdapter.dispose();
  });

  it('builds persona-aligned Mixamo clips for QA Engineer (qa-eng / temp-test-engineer) and wires temp flagship config', () => {
    const { scene: qaEngScene, hips: qaEngHips } = createMockMixamoCharacter();
    const qaEngClips = buildQaEngCustomClips(qaEngScene);
    expect(qaEngClips.has('Idle_Loop')).toBe(true);
    expect(qaEngClips.has('Idle_Talking_Loop')).toBe(true);
    expect(qaEngClips.has('Walk_Loop')).toBe(true);
    expect(qaEngClips.has('Walk_Formal_Loop')).toBe(true);
    expect(qaEngClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(qaEngClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(qaEngClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(qaEngClips.has('Interact')).toBe(true);
    expect(qaEngClips.has('Dance_Loop')).toBe(true);

    const qaEngSitHipsPos = qaEngClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(qaEngSitHipsPos).toBeDefined();
    expect(qaEngSitHipsPos.values[1]).toBeLessThan(qaEngHips.position.y - 0.2);

    const qaEngConfig = FLAGSHIP_CHARACTER_CONFIGS['qa-eng']!;
    expect(qaEngConfig.modelPath).toBe('models/characters/qa-eng.glb');
    expect(qaEngConfig.targetHeightM).toBe(1.75);
    expect(qaEngConfig.gender).toBe('male');
    expect(qaEngConfig.accentColor).toBe(0x10b981);
    expect(REF_WALK_SPEED_QA_ENG).toBe(QA_ENG_REF_WALK_SPEED);

    const qaEngAdapter = new GlbSkinnedRigAdapter(
      'temp-test-engineer',
      'temp',
      qaEngConfig,
      qaEngScene,
    );
    expect(qaEngAdapter.root.userData.kind).toBe('temp');
    expect(qaEngAdapter.root.userData.role).toBe('qa-eng');
    expect(qaEngAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(qaEngAdapter.getCoffeeMugMesh()).toBeNull();
    qaEngAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(qaEngAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(qaEngAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / QA_ENG_REF_WALK_SPEED, 3);
    qaEngAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(qaEngAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    qaEngAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(qaEngAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    qaEngAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(qaEngAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    qaEngAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(qaEngAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    qaEngAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(qaEngAdapter.getActiveClipName()).toBe('Dance_Loop');
    qaEngAdapter.dispose();
  });

  it('builds persona-aligned Mixamo clips for Ops Engineer (ops / temp-ops-engineer) and wires temp flagship config', () => {
    const { scene: opsScene, hips: opsHips } = createMockMixamoCharacter();
    const opsClips = buildOpsCustomClips(opsScene);
    expect(opsClips.has('Idle_Loop')).toBe(true);
    expect(opsClips.has('Idle_Talking_Loop')).toBe(true);
    expect(opsClips.has('Walk_Loop')).toBe(true);
    expect(opsClips.has('Walk_Formal_Loop')).toBe(true);
    expect(opsClips.has('Sitting_Idle_Loop')).toBe(true);
    expect(opsClips.has('Sitting_Talking_Loop')).toBe(true);
    expect(opsClips.has('Sitting_Stretch_Loop')).toBe(true);
    expect(opsClips.has('Interact')).toBe(true);
    expect(opsClips.has('Dance_Loop')).toBe(true);

    const opsSitHipsPos = opsClips
      .get('Sitting_Idle_Loop')!
      .tracks.find((t) => t.name === 'mixamorigHips.position')!;
    expect(opsSitHipsPos).toBeDefined();
    expect(opsSitHipsPos.values[1]).toBeLessThan(opsHips.position.y - 0.2);

    const opsConfig = FLAGSHIP_CHARACTER_CONFIGS.ops!;
    expect(opsConfig.modelPath).toBe('models/characters/ops.glb');
    expect(opsConfig.targetHeightM).toBe(1.77);
    expect(opsConfig.gender).toBe('male');
    expect(opsConfig.accentColor).toBe(0xf59e0b);
    expect(REF_WALK_SPEED_OPS).toBe(OPS_REF_WALK_SPEED);

    const opsAdapter = new GlbSkinnedRigAdapter(
      'temp-ops-engineer',
      'temp',
      opsConfig,
      opsScene,
    );
    expect(opsAdapter.root.userData.kind).toBe('temp');
    expect(opsAdapter.root.userData.role).toBe('ops');
    expect(opsAdapter.getActiveClipName()).toBe('Idle_Loop');
    expect(opsAdapter.getCoffeeMugMesh()).toBeNull();
    opsAdapter.updatePose('walk', 1.48, 1.0, 0.033, false, false);
    expect(opsAdapter.getActiveClipName()).toBe('Walk_Loop');
    expect(opsAdapter.getActiveTimeScale()).toBeCloseTo(1.48 / OPS_REF_WALK_SPEED, 3);
    opsAdapter.updatePose('sit_type', 0, 1.5, 0.033, false, false, { isSeated: true });
    expect(opsAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    opsAdapter.updatePose('present_discuss', 0, 2.0, 0.033, false, false, { isSeated: false });
    expect(opsAdapter.getActiveClipName()).toBe('Idle_Talking_Loop');
    opsAdapter.updatePose('chat_talk', 0, 2.5, 0.033, false, false, { isSeated: true });
    expect(opsAdapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    opsAdapter.updatePose('stretch', 0, 3.0, 0.033, false, false, { isSeated: true });
    expect(opsAdapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    opsAdapter.updatePose('celebrate', 0, 3.5, 0.033, false, false, { isSeated: false });
    expect(opsAdapter.getActiveClipName()).toBe('Dance_Loop');
    opsAdapter.dispose();
  });

  it('registers all 11 flagship GLB roles and returns null for unknown non-flagship roles', async () => {
    const unknownResult = await loadFlagshipCharacterRigAdapter(
      'temp-unknown',
      'temp',
      'unknown-role' as unknown as 'ops',
    );
    expect(unknownResult).toBeNull();
    expect(Object.keys(FLAGSHIP_CHARACTER_CONFIGS).sort()).toEqual([
      'a11y',
      'artist',
      'clara',
      'dev-eng',
      'dev-lead',
      'ops',
      'perf',
      'pm',
      'qa-eng',
      'qa-lead',
      'sec',
    ]);
  });

  it('keeps public/models/ total asset size within the 4.5 MB budget with all 11 flagship GLBs including ops.glb present', async () => {
    interface MinimalDirent {
      name: string;
      isDirectory(): boolean;
      isFile(): boolean;
    }
    interface MinimalFs {
      existsSync(p: string): boolean;
      readdirSync(p: string, opts: { withFileTypes: true }): MinimalDirent[];
      statSync(p: string): { size: number };
    }
    interface MinimalPath {
      join(...paths: string[]): string;
      resolve(...paths: string[]): string;
    }
    const fsSpecifier = 'node:fs';
    const pathSpecifier = 'node:path';
    const [fs, path] = (await Promise.all([
      import(/* @vite-ignore */ fsSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [MinimalFs, MinimalPath];
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    const modelsRoot = path.resolve(cwd, 'public', 'models');
    const perfGlbPath = path.join(modelsRoot, 'characters', 'perf.glb');
    const pmGlbPath = path.join(modelsRoot, 'characters', 'pm.glb');
    const qaLeadGlbPath = path.join(modelsRoot, 'characters', 'qa-lead.glb');
    const a11yGlbPath = path.join(modelsRoot, 'characters', 'a11y.glb');
    const devEngGlbPath = path.join(modelsRoot, 'characters', 'dev-eng.glb');
    const qaEngGlbPath = path.join(modelsRoot, 'characters', 'qa-eng.glb');
    const opsGlbPath = path.join(modelsRoot, 'characters', 'ops.glb');
    expect(fs.existsSync(perfGlbPath)).toBe(true);
    expect(fs.existsSync(pmGlbPath)).toBe(true);
    expect(fs.existsSync(qaLeadGlbPath)).toBe(true);
    expect(fs.existsSync(a11yGlbPath)).toBe(true);
    expect(fs.existsSync(devEngGlbPath)).toBe(true);
    expect(fs.existsSync(qaEngGlbPath)).toBe(true);
    expect(fs.existsSync(opsGlbPath)).toBe(true);
    expect(fs.statSync(pmGlbPath).size).toBeLessThanOrEqual(750 * 1024);
    expect(fs.statSync(qaLeadGlbPath).size).toBeLessThanOrEqual(750 * 1024);
    expect(fs.statSync(a11yGlbPath).size).toBeLessThanOrEqual(750 * 1024);
    expect(fs.statSync(devEngGlbPath).size).toBeLessThanOrEqual(750 * 1024);
    expect(fs.statSync(qaEngGlbPath).size).toBeLessThanOrEqual(750 * 1024);
    expect(fs.statSync(opsGlbPath).size).toBeLessThanOrEqual(750 * 1024);

    let totalBytes = 0;
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          totalBytes += fs.statSync(full).size;
        }
      }
    };
    walk(modelsRoot);

    const maxBudgetBytes = 4.5 * 1024 * 1024;
    expect(totalBytes).toBeLessThanOrEqual(maxBudgetBytes);
  });

  it('uses smooth context-aware crossfade durations for standing<->seated and walk transitions', () => {
    expect(computeClipCrossfadeSec('Idle_Loop', 'Sitting_Idle_Loop')).toBe(
      SEAT_TRANSITION_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Sitting_Idle_Loop', 'Walk_Formal_Loop')).toBe(
      SEAT_TRANSITION_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Sitting_Talking_Loop', 'Idle_Loop')).toBe(
      SEAT_TRANSITION_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Idle_Loop', 'Walk_Loop')).toBe(WALK_TRANSITION_CROSSFADE_SEC);
    expect(computeClipCrossfadeSec('Walk_Formal_Loop', 'Idle_Loop')).toBe(
      WALK_TRANSITION_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Idle_Loop', 'Idle_Talking_Loop')).toBe(DEFAULT_CROSSFADE_SEC);
    expect(computeClipCrossfadeSec('Sitting_Idle_Loop', 'Sitting_Talking_Loop')).toBe(
      DEFAULT_CROSSFADE_SEC,
    );
  });

  it('caps character PBR normalScale and balances envMapIntensity for clean facial shading', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.7,
      metalness: 0.0,
      normalMap: new THREE.Texture(),
      normalScale: new THREE.Vector2(1.0, 1.0),
      envMapIntensity: 1.35,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat);
    root.add(mesh);

    normalizeCharacterPbrMaterials(root);

    expect(mat.normalScale.x).toBeLessThanOrEqual(0.62);
    expect(mat.normalScale.y).toBeLessThanOrEqual(0.62);
    expect(mat.envMapIntensity).toBeGreaterThanOrEqual(0.6);
    expect(mat.envMapIntensity).toBeLessThanOrEqual(0.85);
  });

  it('keeps resting Idle_Loop and Sitting_Idle_Loop head/neck poses symmetrically centered at t=0 across all 11 flagship characters', () => {
    const builders = [
      { name: 'clara', build: buildClaraCustomClips },
      { name: 'dev-lead', build: buildDevLeadCustomClips },
      { name: 'dev-eng', build: buildDevEngCustomClips },
      { name: 'pm', build: buildPmCustomClips },
      { name: 'qa-lead', build: buildQaLeadCustomClips },
      { name: 'qa-eng', build: buildQaEngCustomClips },
      { name: 'ops', build: buildOpsCustomClips },
      { name: 'a11y', build: buildA11yCustomClips },
      { name: 'artist', build: buildArtistCustomClips },
      { name: 'receptionist', build: buildReceptionistCustomClips },
      { name: 'perf', build: buildPerfCustomClips },
    ];

    const q = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');

    for (const { name, build } of builders) {
      const { scene } = createMockMixamoCharacter();
      const clips = build(scene);

      for (const clipName of ['Idle_Loop', 'Sitting_Idle_Loop'] as const) {
        const clip = clips.get(clipName)!;
        expect(clip, `${name} missing ${clipName}`).toBeDefined();

        for (const boneName of ['mixamorigNeck', 'mixamorigHead']) {
          const track = clip.tracks.find((t) => t.name === `${boneName}.quaternion`);
          if (!track) continue;
          q.set(track.values[0], track.values[1], track.values[2], track.values[3]);
          euler.setFromQuaternion(q, 'YXZ');
          // Symmetrically centered around ry = 0, rz = 0 (within 0.03 rad ≈ 1.7°)
          expect(Math.abs(euler.y), `${name} ${clipName} ${boneName} yaw`).toBeLessThan(0.03);
          expect(Math.abs(euler.z), `${name} ${clipName} ${boneName} roll`).toBeLessThan(0.03);
        }
      }
    }
  });

  it('plays Sitting_Talking_Loop and Sitting_Idle_Loop on flagship GLB rigs when seated in the lounge', () => {
    expect(selectOfficeAnimClip('chat_talk', 'female', 0, true)).toBe('Sitting_Talking_Loop');
    expect(selectOfficeAnimClip('chat_talk', 'male', 0, true)).toBe('Sitting_Talking_Loop');
    expect(selectOfficeAnimClip('chat_listen', 'female', 0, true)).toBe('Sitting_Idle_Loop');
    expect(selectOfficeAnimClip('chat_listen', 'male', 0, true)).toBe('Sitting_Idle_Loop');
    // Walking to or from the lounge always overrides seated clip selection
    expect(selectOfficeAnimClip('chat_talk', 'female', 1.1, true)).toBe('Walk_Formal_Loop');
    expect(selectOfficeAnimClip('chat_listen', 'male', 1.1, true)).toBe('Walk_Loop');

    const { scene } = createMockMixamoCharacter();
    const adapter = new GlbSkinnedRigAdapter(
      '5lVbOYZ1IK4',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.artist!,
      scene,
    );

    // Seated speaker in lounge plays Sitting_Talking_Loop and raises sitWeight toward 1
    for (let i = 0; i < 20; i++) {
      adapter.updatePose('chat_talk', 0, i * 0.05, 0.05, false, false, { isSeated: true });
    }
    expect(adapter.getActiveClipName()).toBe('Sitting_Talking_Loop');
    expect(adapter.sitWeight).toBeGreaterThan(0.95);

    // Seated listener in lounge switches to Sitting_Idle_Loop while remaining seated
    adapter.updatePose('chat_listen', 0, 1.05, 0.05, false, false, { isSeated: true });
    expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    expect(adapter.sitWeight).toBeGreaterThan(0.95);

    // Standing up to walk switches cleanly to Walk_Formal_Loop
    adapter.updatePose('walk', 1.12, 1.1, 0.05, false, false, { isSeated: false });
    expect(adapter.getActiveClipName()).toBe('Walk_Formal_Loop');

    adapter.dispose();
  });

  it('calibrates seated hip drop across all 11 flagship GLB rigs and adapts vertical root height per seatSurfaceY', () => {
    const builders = [
      { role: 'clara' as const, build: buildClaraCustomClips },
      { role: 'dev-lead' as const, build: buildDevLeadCustomClips },
      { role: 'dev-eng' as const, build: buildDevEngCustomClips },
      { role: 'pm' as const, build: buildPmCustomClips },
      { role: 'qa-lead' as const, build: buildQaLeadCustomClips },
      { role: 'qa-eng' as const, build: buildQaEngCustomClips },
      { role: 'ops' as const, build: buildOpsCustomClips },
      { role: 'a11y' as const, build: buildA11yCustomClips },
      { role: 'artist' as const, build: buildArtistCustomClips },
      { role: 'perf' as const, build: buildPerfCustomClips },
      { role: 'sec' as const, build: buildReceptionistCustomClips },
    ];

    for (const { role, build } of builders) {
      const { scene, hips } = createMockMixamoCharacter();
      const restHipsLocalY = hips.position.y;
      const parentScaleY = hips.parent!.getWorldScale(new THREE.Vector3()).y;
      const clips = build(scene);

      for (const clipName of [
        'Sitting_Idle_Loop',
        'Sitting_Talking_Loop',
        'Sitting_Stretch_Loop',
      ] as const) {
        const clip = clips.get(clipName)!;
        const hipsPosTrack = clip.tracks.find((t) => t.name === 'mixamorigHips.position')!;
        expect(hipsPosTrack, `${role} ${clipName} missing hips position track`).toBeDefined();
        const worldDropY = (restHipsLocalY - hipsPosTrack.values[1]) * parentScaleY;
        // Every flagship rig lowers hips by 0.31m..0.45m calibrated to its standing hip height
        // so seated hips consistently rest ~0.56m above floor / cleanly atop 0.48m seat cushions
        expect(worldDropY, `${role} ${clipName} seated hip drop`).toBeGreaterThanOrEqual(0.31);
        expect(worldDropY, `${role} ${clipName} seated hip drop`).toBeLessThanOrEqual(0.45);
      }
    }

    // Verify GlbSkinnedRigAdapter lowers modelScene smoothly on lower 0.45m lounge accent chair and restores on stand
    const { scene } = createMockMixamoCharacter();
    const adapter = new GlbSkinnedRigAdapter(
      'nOMWV1Hacco',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
    );
    const standingModelY = scene.position.y;

    // Seated on 0.48m desk chair -> zero extra delta beyond calibrated animation hipsOffset
    for (let i = 0; i < 30; i++) {
      adapter.updatePose('sit_type', 0, i * 0.05, 0.05, false, false, {
        isSeated: true,
        seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
      });
    }
    expect(scene.position.y).toBeCloseTo(standingModelY, 4);

    // Seated on 0.45m lounge accent chair -> lowered by ~0.03m
    for (let i = 0; i < 30; i++) {
      adapter.updatePose('chat_talk', 0, i * 0.05, 0.05, false, false, {
        isSeated: true,
        seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y,
      });
    }
    expect(scene.position.y).toBeCloseTo(
      standingModelY + (LOUNGE_ACCENT_CHAIR_SEAT_Y - OFFICE_CHAIR_SEAT_Y),
      3,
    );

    // Standing up returns modelScene.position.y cleanly back to grounded standingModelY
    for (let i = 0; i < 40; i++) {
      adapter.updatePose('idle', 0, i * 0.05, 0.05, false, false, {
        isSeated: false,
        seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
      });
    }
    expect(scene.position.y).toBeCloseTo(standingModelY, 3);

    adapter.dispose();
  });

  it('routes seated stretch to Sitting_Stretch_Loop and treats it as a seated clip for crossfades', () => {
    expect(selectOfficeAnimClip('stretch', 'female', 0, true)).toBe('Sitting_Stretch_Loop');
    expect(selectOfficeAnimClip('stretch', 'male', 0, true)).toBe('Sitting_Stretch_Loop');
    expect(selectOfficeAnimClip('stretch', 'female', 0, false)).toBe('Idle_Loop');

    expect(computeClipCrossfadeSec('Sitting_Idle_Loop', 'Sitting_Stretch_Loop')).toBe(
      DEFAULT_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Sitting_Stretch_Loop', 'Idle_Loop')).toBe(
      SEAT_TRANSITION_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Idle_Loop', 'Sitting_Stretch_Loop')).toBe(
      SEAT_TRANSITION_CROSSFADE_SEC,
    );
  });

  it('applies rest-frame character-space head glance/nod/roll even when mixamorigHead has a rotated bind pose', () => {
    const { scene, headBone } = createMockMixamoCharacter();
    // Rotate parent neck bone by 90 deg around Z in bind pose to verify world-basis conversion
    const neck = headBone.parent!;
    neck.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    scene.updateMatrixWorld(true);

    const adapter = new GlbSkinnedRigAdapter(
      'clara-head-basis',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
    );

    // Baseline frame with zero offsets
    adapter.updatePose('idle', 0, 0, 0, false, false, {
      glanceYawOffset: 0,
      nodPitchOffset: 0,
      headRollOffset: 0,
    });
    scene.updateMatrixWorld(true);
    const baseWorldQ = headBone.getWorldQuaternion(new THREE.Quaternion());

    // Apply pure character-space yaw (+0.32 rad around +Y)
    const yawRad = 0.32;
    adapter.updatePose('idle', 0, 0, 0, false, false, {
      glanceYawOffset: yawRad,
      nodPitchOffset: 0,
      headRollOffset: 0,
    });
    scene.updateMatrixWorld(true);
    const glaredWorldQ = headBone.getWorldQuaternion(new THREE.Quaternion());

    // Relative world rotation delta = glaredWorldQ * inv(baseWorldQ) should be pure +Y yaw
    const deltaWorldQ = glaredWorldQ.clone().multiply(baseWorldQ.clone().invert()).normalize();
    const expectedYawQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      yawRad,
    );
    expect(Math.abs(deltaWorldQ.dot(expectedYawQ))).toBeGreaterThan(0.999);

    adapter.dispose();
  });

  it('animates waveWeight, stretchBoost, reducedMotion gating, keeps handheld coffee mugs disabled, and preserves shared pool on dispose', () => {
    const { scene, headBone, rightArm, rightForeArm } = createMockMixamoCharacter();
    const spine2 = scene.getObjectByName('mixamorigSpine2')!;
    const adapter = new GlbSkinnedRigAdapter(
      'clara-micro-habits',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
    );

    // Handheld coffee mug prop is intentionally disabled
    expect(adapter.getCoffeeMugMesh()).toBeNull();
    expect(scene.getObjectByName('glb-coffee-mug')).toBeUndefined();

    // Baseline pose (dt=0 so mixer stays at exact same sample)
    adapter.updatePose('idle', 0, 1.0, 0, false, false, {});
    const baseHeadQ = headBone.quaternion.clone();
    const baseSpine2Q = spine2.quaternion.clone();
    const baseRightArmQ = rightArm.quaternion.clone();
    const baseRightForeArmQ = rightForeArm.quaternion.clone();

    // 1. stretchBoost rotates spine2 when standing idle
    adapter.updatePose('idle', 0, 1.0, 0, false, false, { stretchBoost: 0.85 });
    expect(spine2.quaternion.angleTo(baseSpine2Q)).toBeGreaterThan(0.02);

    // 2. waveWeight raises right arm & forearm when standing (even if legacy hasCoffeeCup flag is passed)
    adapter.updatePose('idle', 0, 1.0, 0, false, false, { waveWeight: 0.9, hasCoffeeCup: false });
    expect(rightArm.quaternion.angleTo(baseRightArmQ)).toBeGreaterThan(0.15);
    expect(rightForeArm.quaternion.angleTo(baseRightForeArmQ)).toBeGreaterThan(0.15);

    // 3. hasCoffeeCup never attaches/shows a mug; stretch & celebrate clips still work cleanly
    adapter.updatePose('idle', 0, 1.0, 0, false, false, { waveWeight: 0.9, hasCoffeeCup: true });
    expect(adapter.getCoffeeMugMesh()).toBeNull();
    adapter.updatePose('stretch', 0, 1.0, 0, false, false, { hasCoffeeCup: true, isSeated: true });
    expect(adapter.getActiveClipName()).toBe('Sitting_Stretch_Loop');
    adapter.updatePose('celebrate', 0, 1.0, 0, false, false, { hasCoffeeCup: true });
    expect(adapter.getCoffeeMugMesh()).toBeNull();

    // 4. reducedMotion skips all additive bone overlays and keeps quaternions unchanged
    adapter.updatePose('idle', 0, 1.0, 0, false, false, { reducedMotion: true });
    const frozenHeadQ = headBone.quaternion.clone();
    const frozenSpine2Q = spine2.quaternion.clone();
    const frozenArmQ = rightArm.quaternion.clone();
    adapter.updatePose('idle', 0, 1.5, 0.05, false, false, {
      reducedMotion: true,
      glanceYawOffset: 0.4,
      nodPitchOffset: 0.2,
      stretchBoost: 1.0,
      waveWeight: 1.0,
    });
    expect(headBone.quaternion.angleTo(frozenHeadQ)).toBeLessThan(1e-5);
    expect(spine2.quaternion.angleTo(frozenSpine2Q)).toBeLessThan(1e-5);
    expect(rightArm.quaternion.angleTo(frozenArmQ)).toBeLessThan(1e-5);
    expect(baseHeadQ.length()).toBeCloseTo(1, 5);

    // 5. dispose() must NOT dispose shared getSharedCharPool() mug geometry or material
    const pool = getSharedCharPool();
    let mugGeoDisposed = false;
    let mugMatDisposed = false;
    const onGeoDispose = () => {
      mugGeoDisposed = true;
    };
    const onMatDispose = () => {
      mugMatDisposed = true;
    };
    pool.coffeeMugGeo.addEventListener('dispose', onGeoDispose);
    pool.coffeeMugMat.addEventListener('dispose', onMatDispose);

    adapter.dispose();

    pool.coffeeMugGeo.removeEventListener('dispose', onGeoDispose);
    pool.coffeeMugMat.removeEventListener('dispose', onMatDispose);
    expect(mugGeoDisposed).toBe(false);
    expect(mugMatDisposed).toBe(false);
  });

  it('snaps _sitWeight and evaluates Sitting_Idle_Loop immediately at weight 1 / time 0 under reducedMotion or dt === 0', () => {
    const { scene, hips } = createMockMixamoCharacter();
    const leftUpLeg = new THREE.Bone();
    leftUpLeg.name = 'mixamorigLeftUpLeg';
    hips.add(leftUpLeg);
    const animLib = createMockAnimLibrary();

    const adapter = new GlbSkinnedRigAdapter(
      'clara-static-snap',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
      animLib,
    );

    expect(adapter.getActiveClipName()).toBe('Idle_Loop');
    expect(adapter.sitWeight).toBe(0);
    const standingLeftUpLegQuat = leftUpLeg.quaternion.clone();

    // 1. reducedMotion: true snaps _sitWeight to 1 and evaluates Sitting_Idle_Loop at t=0
    adapter.updatePose('sit_type', 0, 0, 0.016, false, false, {
      isSeated: true,
      reducedMotion: true,
      seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y,
    });

    expect(adapter.sitWeight).toBe(1);
    expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    expect(adapter.getActiveTimeScale()).toBe(0);
    expect(leftUpLeg.quaternion.angleTo(standingLeftUpLegQuat)).toBeGreaterThan(0.5);

    // 2. dt === 0 (paused GLB hot-swap) also snaps _sitWeight directly to targetSit without crossfade
    const pausedChar = createMockMixamoCharacter();
    const pausedLeftUpLeg = new THREE.Bone();
    pausedLeftUpLeg.name = 'mixamorigLeftUpLeg';
    pausedChar.hips.add(pausedLeftUpLeg);
    const pausedAdapter = new GlbSkinnedRigAdapter(
      'clara-paused-swap',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      pausedChar.scene,
      animLib,
    );
    const pausedStandingLegQuat = pausedLeftUpLeg.quaternion.clone();
    pausedAdapter.updatePose('sit_type', 0, 0, 0, false, false, {
      isSeated: true,
      reducedMotion: false,
      seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
    });

    expect(pausedAdapter.sitWeight).toBe(1);
    expect(pausedAdapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
    expect(pausedLeftUpLeg.quaternion.angleTo(pausedStandingLegQuat)).toBeGreaterThan(0.5);

    adapter.dispose();
    pausedAdapter.dispose();
  });

  it('closes owned ImageBitmap textures on disposeObject3DResources while skipping sharedTemplateResource meshes', () => {
    class FakeImageBitmap {
      closed = false;
      close() {
        this.closed = true;
      }
    }
    const origImageBitmap = (globalThis as { ImageBitmap?: unknown }).ImageBitmap;
    (globalThis as { ImageBitmap?: unknown }).ImageBitmap = FakeImageBitmap;

    try {
      const ownedBitmap = new FakeImageBitmap();
      const sharedBitmap = new FakeImageBitmap();

      const ownedTex = new THREE.Texture();
      ownedTex.image = ownedBitmap;
      const sharedTex = new THREE.Texture();
      sharedTex.image = sharedBitmap;

      const ownedMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ map: ownedTex }),
      );
      const sharedMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ map: sharedTex }),
      );
      sharedMesh.userData.sharedTemplateResource = true;

      const group = new THREE.Group();
      group.add(ownedMesh, sharedMesh);

      disposeObject3DResources(group);

      expect(ownedBitmap.closed).toBe(true);
      expect(sharedBitmap.closed).toBe(false);
    } finally {
      (globalThis as { ImageBitmap?: unknown }).ImageBitmap = origImageBitmap;
    }
  });

  it('stops all earlier crossfading actions during isStaticSnap in GlbSkinnedRigAdapter.updatePose', () => {
    const { scene } = createMockMixamoCharacter();
    const animLib = createMockAnimLibrary();
    const adapter = new GlbSkinnedRigAdapter(
      'clara-snap-stop-all',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
      animLib,
    );

    // Start crossfade Idle_Loop -> Walk_Formal_Loop -> Talk_Formal_Loop
    adapter.updatePose('walk', 1.2, 0.1, 0.05, false, false);
    adapter.updatePose('chat_talk', 0, 0.15, 0.05, false, false, {
      hasConversationPartner: true,
    });

    // Now trigger isStaticSnap (reducedMotion: true) to Sitting_Idle_Loop
    adapter.updatePose('sit_type', 0, 0.2, 0.016, false, false, {
      isSeated: true,
      reducedMotion: true,
    });

    expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');

    // Inspect internal actions map: every action other than Sitting_Idle_Loop must be stopped
    const actionsMap = (
      adapter as unknown as { actions: Map<string, THREE.AnimationAction> }
    ).actions;
    for (const [name, action] of actionsMap.entries()) {
      if (name === 'Sitting_Idle_Loop') {
        expect(action.isScheduled()).toBe(true);
        expect(action.getEffectiveWeight()).toBe(1);
      } else {
        expect(action.isRunning(), `Expected ${name} to be stopped on isStaticSnap`).toBe(false);
        expect(action.isScheduled(), `Expected ${name} to be unscheduled on isStaticSnap`).toBe(false);
      }
    }

    adapter.dispose();
  });

  it('generates valid AnimationClips with finite unit quaternions for all 11 roles and all 10 OfficeAnimClipName keys via buildRoleCustomClips', () => {
    const roles = Object.keys(ROLE_ANIMATION_PROFILES) as FlagshipAnimRole[];
    expect(roles).toHaveLength(11);

    const requiredClipNames = [
      'Idle_Loop',
      'Idle_Talking_Loop',
      'Walk_Loop',
      'Walk_Formal_Loop',
      'Sitting_Idle_Loop',
      'Sitting_Talking_Loop',
      'Sitting_Relaxed_Loop',
      'Sitting_Stretch_Loop',
      'Interact',
      'Dance_Loop',
    ] as const;

    for (const role of roles) {
      const { scene } = createMockMixamoCharacter();
      const clips = buildRoleCustomClips(role, scene);
      const expectedClipNames =
        ROLE_ANIMATION_PROFILES[role].archetype === 'female'
          ? ([...requiredClipNames, 'Sitting_Crossed_Loop'] as const)
          : requiredClipNames;

      expect(clips.size).toBe(expectedClipNames.length);
      for (const clipName of expectedClipNames) {
        const clip = clips.get(clipName);
        expect(clip, `${role} missing ${clipName}`).toBeInstanceOf(THREE.AnimationClip);
        expect(clip!.name).toBe(clipName);
        expect(clip!.duration).toBeGreaterThan(0.5);
        expect(clip!.tracks.length).toBeGreaterThan(0);

        let hasQuatTrack = false;
        for (const track of clip!.tracks) {
          for (let i = 0; i < track.values.length; i++) {
            expect(Number.isFinite(track.values[i]), `${role}/${clipName}/${track.name}[${i}]`).toBe(
              true,
            );
          }
          if (track instanceof THREE.QuaternionKeyframeTrack) {
            hasQuatTrack = true;
            for (let k = 0; k < track.values.length; k += 4) {
              const len = Math.hypot(
                track.values[k],
                track.values[k + 1],
                track.values[k + 2],
                track.values[k + 3],
              );
              expect(len).toBeCloseTo(1, 4);
            }
          }
        }
        expect(hasQuatTrack, `${role}/${clipName} missing quaternion tracks`).toBe(true);
      }
    }
  });
});
