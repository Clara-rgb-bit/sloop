import * as THREE from 'three';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
  type ArticulatedHumanRig,
} from './humanCharacterBuilder';
import type { CharacterPoseType } from './officeLayout';
import {
  disposeObject3DResources,
  loadSharedOfficeAnimations,
  loadVrmAvatar,
  type SharedAnimationLibrary,
} from './glbAssetLoader';

export interface RigPoseUpdateOptions {
  hasCoffeeCup?: boolean;
  reducedMotion?: boolean;
  isSeated?: boolean;
}

/**
 * Unified abstraction for both procedural articulated rigs and skinned VRM/GLB rigs.
 * Allows Office3DCanvas to render procedural rigs at frame 0 and hot-swap flagship
 * characters to VRM/GLB asynchronously with zero regression.
 */
export interface CharacterRigAdapter {
  readonly root: THREE.Group;
  readonly headWorldAnchor: THREE.Object3D;
  readonly sitWeight: number;
  readonly isGlbRig: boolean;
  readonly role: HumanRoleKey;
  updatePose(
    pose: CharacterPoseType,
    speedMps: number,
    elapsedSec: number,
    dt: number,
    isSelected: boolean,
    isSyncPulsing: boolean,
    opts?: RigPoseUpdateOptions,
  ): void;
  dispose(): void;
}

export type CharacterGender = 'female' | 'male';

export interface FlagshipVrmConfig {
  role: HumanRoleKey;
  vrmPath: string;
  gender: CharacterGender;
  /** Target world height in meters to preserve distinct male/female proportions */
  targetHeightM: number;
  accentColor: number;
}

/**
 * Pilot flagship skinned VRM characters (Clara female benchmark + Dev Lead male benchmark).
 * Remaining 8 roles stay on ProceduralRigAdapter to demonstrate seamless mixed-rig coexistence.
 */
export const FLAGSHIP_VRM_CONFIGS: Partial<Record<HumanRoleKey, FlagshipVrmConfig>> = {
  clara: {
    role: 'clara',
    vrmPath: 'models/characters/clara.vrm',
    gender: 'female',
    targetHeightM: 1.66,
    accentColor: 0x22d3ee,
  },
  'dev-lead': {
    role: 'dev-lead',
    vrmPath: 'models/characters/dev-lead.vrm',
    gender: 'male',
    targetHeightM: 1.78,
    accentColor: 0x38bdf8,
  },
};

export type OfficeAnimClipName =
  | 'Idle_Loop'
  | 'Walk_Loop'
  | 'Walk_Formal_Loop'
  | 'Idle_Talking_Loop'
  | 'Sitting_Enter'
  | 'Sitting_Idle_Loop'
  | 'Sitting_Talking_Loop'
  | 'Sitting_Exit'
  | 'Interact'
  | 'Dance_Loop';

/**
 * Maps a `CharacterPoseType` + gender + movement state to the appropriate Quaternius UAL clip.
 * Female characters use `Walk_Formal_Loop` (graceful stride), while male characters use `Walk_Loop`.
 */
export function selectOfficeAnimClip(
  pose: CharacterPoseType,
  gender: CharacterGender,
  speedMps: number,
  isSeated = false,
): OfficeAnimClipName {
  if (speedMps > 0.08 || pose === 'walk') {
    return gender === 'female' ? 'Walk_Formal_Loop' : 'Walk_Loop';
  }
  switch (pose) {
    case 'sit_type':
      return 'Sitting_Idle_Loop';
    case 'present_discuss':
    case 'chat_talk':
      return isSeated ? 'Sitting_Talking_Loop' : 'Idle_Talking_Loop';
    case 'stretch':
      return 'Interact';
    case 'celebrate':
      return isSeated ? 'Sitting_Talking_Loop' : 'Dance_Loop';
    case 'patrol':
      return speedMps > 0.05
        ? gender === 'female'
          ? 'Walk_Formal_Loop'
          : 'Walk_Loop'
        : 'Idle_Loop';
    case 'chat_listen':
    case 'sip_coffee':
    case 'idle':
    default:
      return isSeated ? 'Sitting_Idle_Loop' : 'Idle_Loop';
  }
}

/**
 * Quaternius UAL (Blender Rigify DEF-*) bone name -> VRM 1.0 / 0.x normalized Humanoid bone name.
 * Keys are stored in both raw Rigify format and Three.js PropertyBinding-sanitized format
 * (dots stripped by GLTFLoader, e.g. `DEF-upper_arm.L` -> `DEF-upper_armL`).
 */
export const UAL_TO_VRM_BONE_MAP: Record<string, VRMHumanBoneName> = {
  'DEF-hips': 'hips',
  'DEF-spine': 'spine',
  'DEF-spine.001': 'spine',
  'DEF-spine001': 'spine',
  'DEF-spine.002': 'chest',
  'DEF-spine002': 'chest',
  'DEF-spine.003': 'upperChest',
  'DEF-spine003': 'upperChest',
  'DEF-neck': 'neck',
  'DEF-head': 'head',
  'DEF-shoulder.L': 'leftShoulder',
  'DEF-shoulderL': 'leftShoulder',
  'DEF-upper_arm.L': 'leftUpperArm',
  'DEF-upper_armL': 'leftUpperArm',
  'DEF-forearm.L': 'leftLowerArm',
  'DEF-forearmL': 'leftLowerArm',
  'DEF-hand.L': 'leftHand',
  'DEF-handL': 'leftHand',
  'DEF-shoulder.R': 'rightShoulder',
  'DEF-shoulderR': 'rightShoulder',
  'DEF-upper_arm.R': 'rightUpperArm',
  'DEF-upper_armR': 'rightUpperArm',
  'DEF-forearm.R': 'rightLowerArm',
  'DEF-forearmR': 'rightLowerArm',
  'DEF-hand.R': 'rightHand',
  'DEF-handR': 'rightHand',
  'DEF-thigh.L': 'leftUpperLeg',
  'DEF-thighL': 'leftUpperLeg',
  'DEF-shin.L': 'leftLowerLeg',
  'DEF-shinL': 'leftLowerLeg',
  'DEF-foot.L': 'leftFoot',
  'DEF-footL': 'leftFoot',
  'DEF-toe.L': 'leftToes',
  'DEF-toeL': 'leftToes',
  'DEF-thigh.R': 'rightUpperLeg',
  'DEF-thighR': 'rightUpperLeg',
  'DEF-shin.R': 'rightLowerLeg',
  'DEF-shinR': 'rightLowerLeg',
  'DEF-foot.R': 'rightFoot',
  'DEF-footR': 'rightFoot',
  'DEF-toe.R': 'rightToes',
  'DEF-toeR': 'rightToes',
};

function sanitizeBoneKey(name: string): string {
  return THREE.PropertyBinding.sanitizeNodeName(name);
}

/**
 * Rotation-only retargeting of a Quaternius UAL `AnimationClip` onto a VRM avatar's
 * normalized humanoid skeleton. Strips all non-root bone translations so male and female
 * meshes preserve their exact native height, shoulder width, waist, and limb proportions.
 */
export function retargetUalClipToVrm(
  sourceClip: THREE.AnimationClip,
  sourceScene: THREE.Object3D,
  vrm: VRM,
): THREE.AnimationClip {
  sourceScene.updateMatrixWorld(true);

  // Build lookup by both raw name and Three.js sanitized name (dots stripped by GLTFLoader)
  const srcNodeByName = new Map<string, THREE.Object3D>();
  sourceScene.traverse((obj) => {
    if (!obj.name) return;
    srcNodeByName.set(obj.name, obj);
    srcNodeByName.set(sanitizeBoneKey(obj.name), obj);
  });

  const tracks: THREE.KeyframeTrack[] = [];
  const restRotationInverse = new THREE.Quaternion();
  const parentRestWorldRotation = new THREE.Quaternion();
  const q = new THREE.Quaternion();

  const isVrm0 = vrm.meta?.metaVersion === '0';

  // Compute hips height ratio for subtle vertical root bob / sitting height
  const ualHipsNode = srcNodeByName.get('DEF-hips') ?? null;
  const vrmHipsNode = vrm.humanoid.getNormalizedBoneNode('hips');
  const ualHipsY = ualHipsNode ? ualHipsNode.getWorldPosition(new THREE.Vector3()).y : 0.92;
  const vrmHipsY = vrmHipsNode ? vrmHipsNode.getWorldPosition(new THREE.Vector3()).y : 0.92;
  const hipsHeightScale = ualHipsY > 0.1 ? vrmHipsY / ualHipsY : 1;

  const seenBones = new Set<string>();

  for (const track of sourceClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const rawBoneName = track.name.slice(0, dotIdx);
    const propertyName = track.name.slice(dotIdx + 1);
    const sanitizedName = sanitizeBoneKey(rawBoneName);

    const vrmBoneName =
      UAL_TO_VRM_BONE_MAP[rawBoneName] ?? UAL_TO_VRM_BONE_MAP[sanitizedName];
    if (!vrmBoneName) continue;

    const vrmNode = vrm.humanoid.getNormalizedBoneNode(vrmBoneName);
    if (!vrmNode) continue;

    const srcNode = srcNodeByName.get(rawBoneName) ?? srcNodeByName.get(sanitizedName);
    if (!srcNode || !srcNode.parent) continue;

    if (propertyName === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      const dedupKey = `${vrmBoneName}.quaternion`;
      if (seenBones.has(dedupKey)) continue;
      seenBones.add(dedupKey);

      srcNode.getWorldQuaternion(restRotationInverse).invert();
      srcNode.parent.getWorldQuaternion(parentRestWorldRotation);

      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 4) {
        q.set(
          track.values[i],
          track.values[i + 1],
          track.values[i + 2],
          track.values[i + 3],
        );
        q.premultiply(parentRestWorldRotation).multiply(restRotationInverse);

        if (isVrm0) {
          // VRM 0.x rotated 180° around Y: flip X and Z rotation components
          values[i] = -q.x;
          values[i + 1] = q.y;
          values[i + 2] = -q.z;
          values[i + 3] = q.w;
        } else {
          values[i] = q.x;
          values[i + 1] = q.y;
          values[i + 2] = q.z;
          values[i + 3] = q.w;
        }
      }

      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${vrmNode.name}.quaternion`,
          track.times,
          values,
        ),
      );
    } else if (
      propertyName === 'position' &&
      vrmBoneName === 'hips' &&
      track instanceof THREE.VectorKeyframeTrack
    ) {
      // Only preserve vertical (Y) hips offset for natural sit/stand/walk bob; zero X/Z drift
      const baseUalY = ualHipsNode ? ualHipsNode.position.y : 0.92;
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 3) {
        const deltaY = (track.values[i + 1] - baseUalY) * hipsHeightScale;
        values[i] = vrmNode.position.x;
        values[i + 1] = vrmNode.position.y + deltaY;
        values[i + 2] = vrmNode.position.z;
      }
      tracks.push(
        new THREE.VectorKeyframeTrack(`${vrmNode.name}.position`, track.times, values),
      );
    }
  }

  return new THREE.AnimationClip(sourceClip.name, sourceClip.duration, tracks);
}

// ============================================================================
// ProceduralRigAdapter (Instant Frame-0 & Non-Pilot Characters + Fallback)
// ============================================================================

export class ProceduralRigAdapter implements CharacterRigAdapter {
  private readonly rig: ArticulatedHumanRig;
  readonly isGlbRig = false;

  constructor(
    characterId: string,
    kind: 'permanent' | 'temp' | 'ambient',
    role: HumanRoleKey,
  ) {
    this.rig = buildArticulatedHuman(characterId, kind, role);
  }

  get root(): THREE.Group {
    return this.rig.root;
  }

  get headWorldAnchor(): THREE.Object3D {
    return this.rig.headWorldAnchor;
  }

  get sitWeight(): number {
    return this.rig.sitWeight;
  }

  get role(): HumanRoleKey {
    return this.rig.role;
  }

  updatePose(
    pose: CharacterPoseType,
    speedMps: number,
    elapsedSec: number,
    dt: number,
    isSelected: boolean,
    isSyncPulsing: boolean,
    opts?: RigPoseUpdateOptions,
  ): void {
    updateArticulatedHumanPose(
      this.rig,
      pose,
      speedMps,
      elapsedSec,
      dt,
      isSelected,
      isSyncPulsing,
      opts,
    );
  }

  dispose(): void {
    this.rig.dispose();
  }
}

// ============================================================================
// GlbSkinnedRigAdapter (VRM 1.0 / 0.x + Shared CC0 Animations + SpringBone)
// ============================================================================

const CROSSFADE_SEC = 0.25;
const REF_WALK_SPEED_FEMALE = 1.45;
const REF_WALK_SPEED_MALE = 1.55;

export class GlbSkinnedRigAdapter implements CharacterRigAdapter {
  readonly root: THREE.Group;
  readonly headWorldAnchor: THREE.Object3D;
  readonly isGlbRig = true;
  readonly role: HumanRoleKey;

  private readonly vrm: VRM;
  private readonly gender: CharacterGender;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<OfficeAnimClipName, THREE.AnimationAction>();
  private activeClipName: OfficeAnimClipName | null = null;
  private _sitWeight = 0;

  private readonly selectionRing: THREE.Mesh;
  private readonly syncPulseRing: THREE.Mesh | null;
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  private blinkTimer = 1.8;
  private blinkDuration = 0;
  private disposed = false;

  constructor(
    characterId: string,
    kind: 'permanent' | 'temp' | 'ambient',
    config: FlagshipVrmConfig,
    vrm: VRM,
    animLib: SharedAnimationLibrary,
  ) {
    this.role = config.role;
    this.gender = config.gender;
    this.vrm = vrm;

    this.root = new THREE.Group();
    this.root.name = `vrm-character-${characterId}`;
    this.root.userData = { characterId, kind, role: config.role, rigType: 'vrm' };

    // Normalize avatar height to targetHeightM and ground feet cleanly at y = 0
    vrm.scene.position.set(0, 0, 0);
    vrm.scene.scale.setScalar(1);
    vrm.scene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(vrm.scene);
    const rawHeight = rawBox.max.y - rawBox.min.y;
    const heightScale = rawHeight > 0.2 ? config.targetHeightM / rawHeight : 1;
    vrm.scene.scale.setScalar(heightScale);
    vrm.scene.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(vrm.scene);
    vrm.scene.position.y = -scaledBox.min.y;

    // Stamp characterId & kind on all child meshes so Office3DCanvas raycasting works seamlessly
    vrm.scene.traverse((obj) => {
      obj.userData.characterId = characterId;
      obj.userData.kind = kind;
    });

    this.root.add(vrm.scene);

    // Attach headWorldAnchor to VRM head humanoid bone so 60fps speech bubbles & nameplates track cleanly
    this.headWorldAnchor = new THREE.Object3D();
    this.headWorldAnchor.name = 'head-world-anchor';
    const headBone =
      vrm.humanoid.getNormalizedBoneNode('head') ?? vrm.humanoid.getRawBoneNode('head');
    if (headBone) {
      this.headWorldAnchor.position.set(0, 0.34, 0);
      headBone.add(this.headWorldAnchor);
    } else {
      this.headWorldAnchor.position.set(0, config.targetHeightM + 0.14, 0);
      this.root.add(this.headWorldAnchor);
    }

    // Floor selection & Clara sync pulse rings (matching ProceduralRigAdapter visual language)
    const ringGeo = new THREE.RingGeometry(0.32, 0.4, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: config.accentColor,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.extraGeometries.push(ringGeo);
    this.extraMaterials.push(ringMat);
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.015;
    this.selectionRing.visible = false;
    this.root.add(this.selectionRing);

    if (config.role === 'clara') {
      const pulseGeo = new THREE.RingGeometry(0.42, 0.49, 32);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.extraGeometries.push(pulseGeo);
      this.extraMaterials.push(pulseMat);
      this.syncPulseRing = new THREE.Mesh(pulseGeo, pulseMat);
      this.syncPulseRing.rotation.x = -Math.PI / 2;
      this.syncPulseRing.position.y = 0.014;
      this.syncPulseRing.visible = false;
      this.root.add(this.syncPulseRing);
    } else {
      this.syncPulseRing = null;
    }

    // Build AnimationMixer & retarget all 10 shared office clips onto VRM normalized bones
    this.mixer = new THREE.AnimationMixer(vrm.scene);
    for (const clip of animLib.clips) {
      const clipName = clip.name as OfficeAnimClipName;
      const retargeted = retargetUalClipToVrm(clip, animLib.scene, vrm);
      const action = this.mixer.clipAction(retargeted);
      action.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clipName, action);
    }

    // Start immediately in Idle_Loop so frame 0 after hot-swap is never T-posed
    const idleAction = this.actions.get('Idle_Loop');
    if (idleAction) {
      idleAction.reset().play();
      this.activeClipName = 'Idle_Loop';
      this.mixer.update(0.016);
      this.vrm.update(0.016);
    }
  }

  get sitWeight(): number {
    return this._sitWeight;
  }

  getActiveClipName(): OfficeAnimClipName | null {
    return this.activeClipName;
  }

  updatePose(
    pose: CharacterPoseType,
    speedMps: number,
    elapsedSec: number,
    dt: number,
    isSelected: boolean,
    isSyncPulsing: boolean,
    opts?: RigPoseUpdateOptions,
  ): void {
    if (this.disposed) return;

    const clampedDt = Math.max(0, Math.min(dt, 0.08));
    const isSeated = Boolean(opts?.isSeated) || pose === 'sit_type';
    const targetSit = isSeated && speedMps < 0.08 ? 1 : 0;
    this._sitWeight += (targetSit - this._sitWeight) * Math.min(1, clampedDt * 8);

    // 1. Select & crossFade animation clip cleanly
    const desiredClip = selectOfficeAnimClip(pose, this.gender, speedMps, isSeated);
    const nextAction = this.actions.get(desiredClip) ?? this.actions.get('Idle_Loop');

    if (nextAction && desiredClip !== this.activeClipName) {
      const prevAction = this.activeClipName ? this.actions.get(this.activeClipName) : undefined;
      nextAction.reset();
      nextAction.setEffectiveWeight(1);
      nextAction.play();
      if (prevAction && prevAction !== nextAction) {
        prevAction.crossFadeTo(nextAction, CROSSFADE_SEC, false);
      }
      this.activeClipName = desiredClip;
    }

    // 2. Velocity-synced walk timeScale (prevents foot sliding / moonwalking)
    const activeAction = this.activeClipName ? this.actions.get(this.activeClipName) : undefined;
    if (activeAction) {
      if (opts?.reducedMotion) {
        activeAction.timeScale = 0;
      } else if (
        this.activeClipName === 'Walk_Loop' ||
        this.activeClipName === 'Walk_Formal_Loop'
      ) {
        const refSpeed =
          this.gender === 'female' ? REF_WALK_SPEED_FEMALE : REF_WALK_SPEED_MALE;
        const velocityScale = Math.max(0.55, Math.min(1.75, speedMps / refSpeed));
        activeAction.timeScale = velocityScale;
      } else {
        activeAction.timeScale = 1.0;
      }
    }

    // 3. Advance AnimationMixer
    if (!opts?.reducedMotion && clampedDt > 0) {
      this.mixer.update(clampedDt);
    }

    // 4. Natural periodic eye blink & warm subtle smile via VRM ExpressionManager
    const expr = this.vrm.expressionManager;
    if (expr) {
      if (opts?.reducedMotion) {
        expr.setValue('blink', 0);
      } else {
        this.blinkTimer -= clampedDt;
        if (this.blinkTimer <= 0) {
          this.blinkDuration = 0.16;
          this.blinkTimer = 2.8 + ((Math.sin(elapsedSec * 1.7 + (this.gender === 'female' ? 0 : 2.1)) + 1) * 1.6);
        }
        if (this.blinkDuration > 0) {
          this.blinkDuration = Math.max(0, this.blinkDuration - clampedDt);
          const blinkWave = Math.sin((this.blinkDuration / 0.16) * Math.PI);
          expr.setValue('blink', blinkWave);
        } else {
          expr.setValue('blink', 0);
        }
      }

      // Gentle welcoming smile for Clara / happy expressions during celebrate or chat
      const smileTarget =
        pose === 'celebrate'
          ? 0.55
          : pose === 'chat_talk' || pose === 'present_discuss'
            ? 0.25
            : this.role === 'clara'
              ? 0.16
              : 0.06;
      expr.setValue('happy', smileTarget);
    }

    // 5. Update VRM (applies normalized humanoid pose -> raw bones + SpringBone hair physics + expressions)
    this.vrm.update(opts?.reducedMotion ? 0 : clampedDt);

    // 6. Selection & Clara Sync Pulse floor rings
    this.selectionRing.visible = isSelected;
    if (isSelected) {
      const pulse = opts?.reducedMotion ? 1.02 : 1 + Math.sin(elapsedSec * 4.5) * 0.08;
      this.selectionRing.scale.set(pulse, pulse, 1);
    }

    if (this.syncPulseRing) {
      this.syncPulseRing.visible = isSyncPulsing || isSelected;
      if (this.syncPulseRing.visible) {
        const wave = opts?.reducedMotion ? 0.35 : (elapsedSec * 0.9) % 1;
        const scale = 0.9 + wave * 1.15;
        this.syncPulseRing.scale.set(scale, scale, 1);
        (this.syncPulseRing.material as THREE.MeshBasicMaterial).opacity = (1 - wave) * 0.65;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.vrm.scene);
    this.extraGeometries.forEach((g) => g.dispose());
    this.extraMaterials.forEach((m) => m.dispose());
    disposeObject3DResources(this.vrm.scene);
  }
}

/**
 * Asynchronously loads a flagship VRM character rig (Clara or Dev Lead) paired with the
 * shared CC0 humanoid animation library. Throws on load failure so callers can seamlessly
 * keep the ProceduralRigAdapter fallback active.
 */
export async function loadFlagshipVrmRigAdapter(
  characterId: string,
  kind: 'permanent' | 'temp' | 'ambient',
  role: HumanRoleKey,
): Promise<GlbSkinnedRigAdapter | null> {
  const config = FLAGSHIP_VRM_CONFIGS[role];
  if (!config) return null;

  const [vrm, animLib] = await Promise.all([
    loadVrmAvatar(config.vrmPath),
    loadSharedOfficeAnimations(),
  ]);

  return new GlbSkinnedRigAdapter(characterId, kind, config, vrm, animLib);
}
