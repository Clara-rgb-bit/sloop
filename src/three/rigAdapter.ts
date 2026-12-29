import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import { OFFICE_CHAIR_SEAT_Y, type CharacterPoseType } from './officeLayout';
import {
  disposeObject3DResources,
  loadCharacterGlb,
  type SharedAnimationLibrary,
} from './glbAssetLoader';
import {
  buildBoneLookup,
  buildRoleCustomClips,
  captureRestFrames,
  type FlagshipAnimRole,
} from './mixamoAnimationFactory';
import { ROLE_ANIMATION_PROFILES } from './roleAnimationProfiles';

export interface RigPoseUpdateOptions {
  hasCoffeeCup?: boolean;
  reducedMotion?: boolean;
  isSeated?: boolean;
  /** World-space top Y (meters) of the chair or sofa cushion the character is sitting on */
  seatSurfaceY?: number;
  glanceYawOffset?: number;
  nodPitchOffset?: number;
  headRollOffset?: number;
  waveWeight?: number;
  stretchBoost?: number;
  /**
   * True when a real conversation partner is physically present nearby (multi-person cluster,
   * face-to-face encounter/pass-by, or multi-person meeting/handoff). When explicitly `false`,
   * talking/gesturing poses downgrade to calm solo idle (`Idle_Loop` / `Sitting_Idle_Loop`).
   */
  hasConversationPartner?: boolean;
  /**
   * True when seated on the left lounge velvet sofa or lounge accent chair (no desk/keyboard),
   * switching seated idle/listening to calm `Sitting_Relaxed_Loop` instead of workstation typing.
   */
  isLoungeSeat?: boolean;
  /**
   * True when a female character on a lounge seat should occasionally adopt the graceful
   * crossed-legs (`Sitting_Crossed_Loop`) variation alongside `Sitting_Relaxed_Loop`.
   */
  preferCrossedLegs?: boolean;
}

/**
 * Unified abstraction for both procedural articulated rigs and skinned Mixamo GLB rigs.
 * Allows Office3DCanvas to render procedural rigs at frame 0 and hot-swap flagship
 * characters to custom Mixamo GLBs asynchronously with zero regression.
 */
export interface CharacterRigAdapter {
  readonly root: THREE.Group;
  readonly headWorldAnchor: THREE.Object3D;
  /** Lightweight invisible proxy hitbox mesh used for non-recursive O(N) character raycasting */
  readonly hitProxy: THREE.Mesh;
  readonly sitWeight: number;
  readonly isGlbRig: boolean;
  readonly isPlaceholderRig: boolean;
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

export const DEFAULT_PROCEDURAL_HEIGHT_M = 1.7;

export function createCharacterHitProxy(
  characterId: string,
  kind: 'permanent' | 'temp' | 'ambient',
  role: HumanRoleKey,
  standingHeightM: number,
): {
  mesh: THREE.Mesh;
  geometry: THREE.CylinderGeometry;
  material: THREE.MeshBasicMaterial;
} {
  // Low-segment cylinder (8 radial segments = 16 side + 16 cap tris) wrapping torso + head.
  // `material.visible = false` skips WebGL rendering (0 draw calls) while `mesh.visible = true`
  // keeps it raycastable via non-recursive `raycaster.intersectObjects(hitProxies, false)`.
  const geometry = new THREE.CylinderGeometry(0.32, 0.32, 1.0, 8, 1);
  const material = new THREE.MeshBasicMaterial({
    visible: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `hit-proxy-${characterId}`;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.scale.set(1, standingHeightM, 1);
  mesh.position.set(0, standingHeightM * 0.52, 0);
  mesh.userData = { characterId, kind, role, isHitProxy: true };
  return { mesh, geometry, material };
}

export function syncHitProxyForSitWeight(
  hitProxy: THREE.Mesh,
  standingHeightM: number,
  sitWeight: number,
): void {
  const seatedHeight = standingHeightM * (1 - 0.22 * sitWeight);
  const centerY = standingHeightM * 0.52 - 0.18 * sitWeight;
  hitProxy.scale.y = seatedHeight;
  hitProxy.position.y = centerY;
}

export const CONTACT_SHADOW_Y = 0.02;
const CONTACT_SHADOW_RADIUS = 0.36;
const CONTACT_SHADOW_STANDING_OPACITY = 0.42;
const CONTACT_SHADOW_SEATED_OPACITY = 0.18;
const CONTACT_SHADOW_SEATED_SCALE = 0.78;

let sharedContactShadowGeo: THREE.CircleGeometry | null = null;
let sharedContactShadowTex: THREE.CanvasTexture | null = null;
let sharedContactShadowRefCount = 0;

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return null;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(4, 8, 18, 0.92)');
  grad.addColorStop(0.45, 'rgba(4, 8, 18, 0.48)');
  grad.addColorStop(0.8, 'rgba(4, 8, 18, 0.12)');
  grad.addColorStop(1, 'rgba(4, 8, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function acquireSharedContactShadowResources(): {
  geometry: THREE.CircleGeometry;
  texture: THREE.CanvasTexture | null;
} {
  if (!sharedContactShadowGeo) {
    sharedContactShadowGeo = new THREE.CircleGeometry(CONTACT_SHADOW_RADIUS, 24);
  }
  if (!sharedContactShadowTex) {
    sharedContactShadowTex = createContactShadowTexture();
  }
  sharedContactShadowRefCount += 1;
  return { geometry: sharedContactShadowGeo, texture: sharedContactShadowTex };
}

export function releaseSharedContactShadowResources(): void {
  sharedContactShadowRefCount = Math.max(0, sharedContactShadowRefCount - 1);
  if (sharedContactShadowRefCount === 0) {
    sharedContactShadowGeo?.dispose();
    sharedContactShadowGeo = null;
    sharedContactShadowTex?.dispose();
    sharedContactShadowTex = null;
  }
}

export function getSharedContactShadowRefCount(): number {
  return sharedContactShadowRefCount;
}

export function createCharacterContactShadow(): {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
} {
  const { geometry, texture } = acquireSharedContactShadowResources();
  const material = new THREE.MeshBasicMaterial({
    color: texture ? 0xffffff : 0x040812,
    map: texture,
    transparent: true,
    opacity: CONTACT_SHADOW_STANDING_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'contact-shadow';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = CONTACT_SHADOW_Y;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData = { isContactShadow: true, sharedTemplateResource: true };
  return { mesh, material };
}

export function computeContactShadowScale(sitWeight: number): number {
  const clamped = Math.max(0, Math.min(1, sitWeight));
  return 1 - (1 - CONTACT_SHADOW_SEATED_SCALE) * clamped;
}

export function computeContactShadowOpacity(sitWeight: number): number {
  const clamped = Math.max(0, Math.min(1, sitWeight));
  return (
    CONTACT_SHADOW_STANDING_OPACITY +
    (CONTACT_SHADOW_SEATED_OPACITY - CONTACT_SHADOW_STANDING_OPACITY) * clamped
  );
}

export function syncContactShadowForSitWeight(
  contactShadow: THREE.Mesh,
  material: THREE.MeshBasicMaterial,
  sitWeight: number,
): void {
  const scale = computeContactShadowScale(sitWeight);
  contactShadow.scale.set(scale, scale, 1);
  material.opacity = computeContactShadowOpacity(sitWeight);
}

export interface InstancedCharacterContactShadows {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.MeshBasicMaterial;
  readonly maxInstances: number;
  readonly opacityAttribute: THREE.InstancedBufferAttribute;
  setInstance(index: number, x: number, z: number, sitWeight: number): void;
  commit(activeCount: number): void;
  dispose(): void;
}

const _contactShadowPos = new THREE.Vector3();
const _contactShadowScale = new THREE.Vector3();
const _contactShadowQuat = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
);
const _contactShadowMat4 = new THREE.Matrix4();

/**
 * Creates a single `THREE.InstancedMesh` rendering all character floor contact shadows in 1 draw call
 * with zero-allocation per-instance matrix and opacity updates.
 */
export function createInstancedCharacterContactShadows(
  maxInstances = 24,
): InstancedCharacterContactShadows {
  const capacity = Math.max(1, maxInstances);
  const { texture } = acquireSharedContactShadowResources();
  const geometry = new THREE.CircleGeometry(CONTACT_SHADOW_RADIUS, 24);
  const opacityArray = new Float32Array(capacity);
  opacityArray.fill(CONTACT_SHADOW_STANDING_OPACITY);
  const opacityAttribute = new THREE.InstancedBufferAttribute(opacityArray, 1);
  opacityAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('instanceOpacity', opacityAttribute);

  const material = new THREE.MeshBasicMaterial({
    color: texture ? 0xffffff : 0x040812,
    map: texture,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.customProgramCacheKey = () => 'instanced-contact-shadow-v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvInstanceOpacity = instanceOpacity;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vInstanceOpacity;',
      )
      .replace(
        '#include <alphamap_fragment>',
        '#include <alphamap_fragment>\ndiffuseColor.a *= vInstanceOpacity;',
      );
  };

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'contact-shadows-instanced';
  mesh.position.set(0, CONTACT_SHADOW_Y, 0);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.userData = {
    isContactShadow: true,
    isInstancedContactShadow: true,
    sharedTemplateResource: true,
  };

  let disposed = false;

  return {
    mesh,
    material,
    maxInstances: capacity,
    opacityAttribute,
    setInstance(index: number, x: number, z: number, sitWeight: number): void {
      if (disposed || index < 0 || index >= capacity) return;
      const scale = computeContactShadowScale(sitWeight);
      _contactShadowPos.set(x, 0, z);
      _contactShadowScale.set(scale, scale, 1);
      _contactShadowMat4.compose(_contactShadowPos, _contactShadowQuat, _contactShadowScale);
      mesh.setMatrixAt(index, _contactShadowMat4);
      opacityAttribute.setX(index, computeContactShadowOpacity(sitWeight));
    },
    commit(activeCount: number): void {
      if (disposed) return;
      const clampedCount = Math.max(0, Math.min(activeCount, capacity));
      mesh.count = clampedCount;
      mesh.visible = clampedCount > 0;
      if (clampedCount > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        opacityAttribute.needsUpdate = true;
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      releaseSharedContactShadowResources();
    },
  };
}

export type CharacterGender = 'female' | 'male';

export interface FlagshipCharacterConfig {
  role: HumanRoleKey;
  modelPath: string;
  gender: CharacterGender;
  /** Target world height in meters to preserve distinct male/female proportions */
  targetHeightM: number;
  accentColor: number;
}

/**
 * Flagship skinned Mixamo PBR GLB characters — all 11/11 office roles (8 permanent Loops + 3 temp collaborators):
 * Clara 1.68 m, Dev Lead 1.78 m, Dev Engineer 1.76 m, PM 1.76 m, QA Lead 1.77 m, QA Engineer 1.75 m,
 * Ops Engineer 1.77 m, Accessibility 1.77 m, Artist 1.66 m, Performance 1.67 m, Receptionist 1.67 m.
 */
export const FLAGSHIP_CHARACTER_CONFIGS: Partial<Record<HumanRoleKey, FlagshipCharacterConfig>> = {
  clara: {
    role: 'clara',
    modelPath: 'models/characters/clara.glb',
    gender: 'female',
    targetHeightM: 1.68,
    accentColor: 0x22d3ee,
  },
  'dev-lead': {
    role: 'dev-lead',
    modelPath: 'models/characters/dev-lead.glb',
    gender: 'male',
    targetHeightM: 1.78,
    accentColor: 0x38bdf8,
  },
  'dev-eng': {
    role: 'dev-eng',
    modelPath: 'models/characters/dev-eng.glb',
    gender: 'male',
    targetHeightM: 1.76,
    accentColor: 0x22d3ee,
  },
  pm: {
    role: 'pm',
    modelPath: 'models/characters/pm.glb',
    gender: 'male',
    targetHeightM: 1.76,
    accentColor: 0xa78bfa,
  },
  'qa-lead': {
    role: 'qa-lead',
    modelPath: 'models/characters/qa-lead.glb',
    gender: 'male',
    targetHeightM: 1.77,
    accentColor: 0x10b981,
  },
  'qa-eng': {
    role: 'qa-eng',
    modelPath: 'models/characters/qa-eng.glb',
    gender: 'male',
    targetHeightM: 1.75,
    accentColor: 0x10b981,
  },
  ops: {
    role: 'ops',
    modelPath: 'models/characters/ops.glb',
    gender: 'male',
    targetHeightM: 1.77,
    accentColor: 0xf59e0b,
  },
  a11y: {
    role: 'a11y',
    modelPath: 'models/characters/a11y.glb',
    gender: 'male',
    targetHeightM: 1.77,
    accentColor: 0x22d3ee,
  },
  artist: {
    role: 'artist',
    modelPath: 'models/characters/artist.glb',
    gender: 'female',
    targetHeightM: 1.66,
    accentColor: 0xa78bfa,
  },
  perf: {
    role: 'perf',
    modelPath: 'models/characters/perf.glb',
    gender: 'female',
    targetHeightM: 1.67,
    accentColor: 0xf59e0b,
  },
  sec: {
    role: 'sec',
    modelPath: 'models/characters/receptionist.glb',
    gender: 'female',
    targetHeightM: 1.67,
    accentColor: 0x34d399,
  },
};

export type OfficeAnimClipName =
  | 'Idle_Loop'
  | 'Walk_Loop'
  | 'Walk_Formal_Loop'
  | 'Idle_Talking_Loop'
  | 'Sitting_Enter'
  | 'Sitting_Idle_Loop'
  | 'Sitting_Relaxed_Loop'
  | 'Sitting_Crossed_Loop'
  | 'Sitting_Talking_Loop'
  | 'Sitting_Stretch_Loop'
  | 'Sitting_Exit'
  | 'Interact'
  | 'Dance_Loop';

/**
 * Downgrades talking/gesturing/celebrating poses (`chat_talk`, `present_discuss`, `celebrate`)
 * to calm solo `'idle'` whenever no real conversation partner is present nearby so characters
 * never talk, gesture, or dance to thin air.
 */
export function resolveNonSoloPose(
  pose: CharacterPoseType,
  hasConversationPartner = true,
): CharacterPoseType {
  if (
    !hasConversationPartner &&
    (pose === 'chat_talk' || pose === 'present_discuss' || pose === 'celebrate')
  ) {
    return 'idle';
  }
  return pose;
}

/** Unhurried lounge seated posture window (55 s) so female characters stay calmly settled. */
export const CROSSED_LEGS_WINDOW_SEC = 55;

/**
 * Deterministically decides whether a female character currently resting on a lounge seat
 * should adopt the graceful crossed-ankle (`Sitting_Crossed_Loop`) posture during the current
 * unhurried ~55 s posture window (~32% of lounge sitting windows, staggered per character so
 * seated female colleagues transition only occasionally instead of shifting legs frequently).
 */
export function shouldPreferCrossedLegs(
  characterId: string,
  elapsedSec: number,
): boolean {
  let hash = 2166136261;
  for (let i = 0; i < characterId.length; i++) {
    hash ^= characterId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const phaseOffset = (hash >>> 0) % CROSSED_LEGS_WINDOW_SEC;
  const windowIdx = Math.floor((Math.max(0, elapsedSec) + phaseOffset) / CROSSED_LEGS_WINDOW_SEC);
  const bucket = ((hash ^ Math.imul(windowIdx + 1, 2654435761)) >>> 0) % 100;
  return bucket < 32;
}

/**
 * Maps a `CharacterPoseType` + gender + movement state to the appropriate Quaternius UAL clip.
 * Female characters use `Walk_Formal_Loop` (graceful stride), while male characters use `Walk_Loop`.
 * When `hasConversationPartner` is explicitly `false`, talking/gesturing/celebrating clips are
 * strictly downgraded to calm solo idle (`Idle_Loop` or `Sitting_Idle_Loop` / `Sitting_Relaxed_Loop`).
 * Standing `'stretch'` always uses calm `'Idle_Loop'` (never `'Interact'`, which plays waving/presenting gestures).
 */
export function selectOfficeAnimClip(
  pose: CharacterPoseType,
  gender: CharacterGender,
  speedMps: number,
  isSeated = false,
  hasConversationPartner = true,
  isLoungeSeat = false,
  preferCrossedLegs = false,
): OfficeAnimClipName {
  if (speedMps > 0.08 || pose === 'walk') {
    return gender === 'female' ? 'Walk_Formal_Loop' : 'Walk_Loop';
  }
  const seatedIdleClip: OfficeAnimClipName = isLoungeSeat
    ? gender === 'female' && preferCrossedLegs
      ? 'Sitting_Crossed_Loop'
      : 'Sitting_Relaxed_Loop'
    : 'Sitting_Idle_Loop';
  const effectivePose = resolveNonSoloPose(pose, hasConversationPartner);
  switch (effectivePose) {
    case 'sit_type':
      return seatedIdleClip;
    case 'present_discuss':
    case 'chat_talk':
      return isSeated ? 'Sitting_Talking_Loop' : 'Idle_Talking_Loop';
    case 'stretch':
      return isSeated ? 'Sitting_Stretch_Loop' : 'Idle_Loop';
    case 'celebrate':
      return isSeated
        ? hasConversationPartner
          ? 'Sitting_Talking_Loop'
          : seatedIdleClip
        : hasConversationPartner
          ? 'Dance_Loop'
          : 'Idle_Loop';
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
      return isSeated ? seatedIdleClip : 'Idle_Loop';
  }
}

/**
 * Quaternius UAL (Blender Rigify `DEF-*`) bone name -> Mixamo (`mixamorig*`) bone name.
 * Keys are stored in both raw Rigify format and Three.js PropertyBinding-sanitized format
 * (dots stripped by GLTFLoader, e.g. `DEF-upper_arm.L` -> `DEF-upper_armL`).
 */
export const UAL_TO_MIXAMO_BONE_MAP: Record<string, string> = {
  'DEF-hips': 'mixamorigHips',
  'DEF-spine': 'mixamorigSpine',
  'DEF-spine.001': 'mixamorigSpine',
  'DEF-spine001': 'mixamorigSpine',
  'DEF-spine.002': 'mixamorigSpine1',
  'DEF-spine002': 'mixamorigSpine1',
  'DEF-spine.003': 'mixamorigSpine2',
  'DEF-spine003': 'mixamorigSpine2',
  'DEF-neck': 'mixamorigNeck',
  'DEF-head': 'mixamorigHead',
  'DEF-shoulder.L': 'mixamorigLeftShoulder',
  'DEF-shoulderL': 'mixamorigLeftShoulder',
  'DEF-upper_arm.L': 'mixamorigLeftArm',
  'DEF-upper_armL': 'mixamorigLeftArm',
  'DEF-forearm.L': 'mixamorigLeftForeArm',
  'DEF-forearmL': 'mixamorigLeftForeArm',
  'DEF-hand.L': 'mixamorigLeftHand',
  'DEF-handL': 'mixamorigLeftHand',
  'DEF-shoulder.R': 'mixamorigRightShoulder',
  'DEF-shoulderR': 'mixamorigRightShoulder',
  'DEF-upper_arm.R': 'mixamorigRightArm',
  'DEF-upper_armR': 'mixamorigRightArm',
  'DEF-forearm.R': 'mixamorigRightForeArm',
  'DEF-forearmR': 'mixamorigRightForeArm',
  'DEF-hand.R': 'mixamorigRightHand',
  'DEF-handR': 'mixamorigRightHand',
  'DEF-thigh.L': 'mixamorigLeftUpLeg',
  'DEF-thighL': 'mixamorigLeftUpLeg',
  'DEF-shin.L': 'mixamorigLeftLeg',
  'DEF-shinL': 'mixamorigLeftLeg',
  'DEF-foot.L': 'mixamorigLeftFoot',
  'DEF-footL': 'mixamorigLeftFoot',
  'DEF-toe.L': 'mixamorigLeftToeBase',
  'DEF-toeL': 'mixamorigLeftToeBase',
  'DEF-thigh.R': 'mixamorigRightUpLeg',
  'DEF-thighR': 'mixamorigRightUpLeg',
  'DEF-shin.R': 'mixamorigRightLeg',
  'DEF-shinR': 'mixamorigRightLeg',
  'DEF-foot.R': 'mixamorigRightFoot',
  'DEF-footR': 'mixamorigRightFoot',
  'DEF-toe.R': 'mixamorigRightToeBase',
  'DEF-toeR': 'mixamorigRightToeBase',
};

function sanitizeBoneKey(name: string): string {
  return THREE.PropertyBinding.sanitizeNodeName(name);
}

const ARM_ALIGNMENT_PAIRS: ReadonlyArray<{
  dstBone: string;
  dstChild: string;
  srcBone: string;
  srcChild: string;
}> = [
  {
    dstBone: 'mixamorigLeftArm',
    dstChild: 'mixamorigLeftForeArm',
    srcBone: 'DEF-upper_arm.L',
    srcChild: 'DEF-forearm.L',
  },
  {
    dstBone: 'mixamorigLeftForeArm',
    dstChild: 'mixamorigLeftHand',
    srcBone: 'DEF-forearm.L',
    srcChild: 'DEF-hand.L',
  },
  {
    dstBone: 'mixamorigRightArm',
    dstChild: 'mixamorigRightForeArm',
    srcBone: 'DEF-upper_arm.R',
    srcChild: 'DEF-forearm.R',
  },
  {
    dstBone: 'mixamorigRightForeArm',
    dstChild: 'mixamorigRightHand',
    srcBone: 'DEF-forearm.R',
    srcChild: 'DEF-hand.R',
  },
];

const FOREARM_PRONATION_RAD = 1.15;
const LOCAL_Y_AXIS = new THREE.Vector3(0, 1, 0);
const LOCAL_X_AXIS = new THREE.Vector3(1, 0, 0);
const FINGER_CURL_PATTERN = /^mixamorig:?((Left|Right)Hand(Index|Middle|Ring|Pinky)[123])$/;

/**
 * Softly curls Mixamo finger phalanges around local X so hands look relaxed instead of splayed.
 */
export function applyRelaxedFingerCurl(targetRoot: THREE.Object3D, curlRad = 0.25): number {
  const curlQuat = new THREE.Quaternion().setFromAxisAngle(LOCAL_X_AXIS, curlRad);
  let curledCount = 0;
  targetRoot.traverse((obj) => {
    if (obj.name && FINGER_CURL_PATTERN.test(obj.name)) {
      obj.quaternion.multiply(curlQuat).normalize();
      curledCount++;
    }
  });
  return curledCount;
}

/**
 * Rotation-only retargeting of a Quaternius UAL (`DEF-*` T-pose) `AnimationClip` onto a
 * Mixamo (`mixamorig*` A-pose) skinned skeleton.
 *
 * Temporarily aligns `mixamorigLeft/RightArm` & `ForeArm` directions to match UAL T-pose
 * vectors and pronates forearms (`-1.15 rad` Left, `+1.15 rad` Right around local Y) before
 * evaluating `Qt(t) = inv(Rpt) * Rps * Qs(t) * inv(Rs) * Rt`, then restores bind rotations.
 * Scales `mixamorigHips` vertical Y delta by `(dstHipsY / srcHipsY) / dstHipsParentWorldScale.y`
 * and zeroes X/Z drift.
 */
export function retargetUalClipToMixamo(
  sourceClip: THREE.AnimationClip,
  sourceScene: THREE.Object3D,
  targetRoot: THREE.Object3D,
): THREE.AnimationClip {
  sourceScene.updateMatrixWorld(true);
  targetRoot.updateMatrixWorld(true);

  const srcNodeByName = buildBoneLookup(sourceScene);
  const dstNodeByName = buildBoneLookup(targetRoot);

  // Save bind rotations on Mixamo arm/forearm bones before temporary A-pose -> T-pose alignment
  const savedQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const saveBoneQuat = (bone: THREE.Object3D) => {
    if (!savedQuats.has(bone)) {
      savedQuats.set(bone, bone.quaternion.clone());
    }
  };

  const srcPosA = new THREE.Vector3();
  const srcPosB = new THREE.Vector3();
  const dstPosA = new THREE.Vector3();
  const dstPosB = new THREE.Vector3();
  const srcDir = new THREE.Vector3();
  const dstDir = new THREE.Vector3();
  const deltaWorld = new THREE.Quaternion();
  const dstWorldQuat = new THREE.Quaternion();
  const dstParentWorldQuatInv = new THREE.Quaternion();

  // 1. Temporarily align Mixamo A-pose arms/forearms to UAL T-pose bone vectors
  for (const pair of ARM_ALIGNMENT_PAIRS) {
    const dstBone = dstNodeByName.get(pair.dstBone);
    const dstChild = dstNodeByName.get(pair.dstChild);
    const srcBone =
      srcNodeByName.get(pair.srcBone) ?? srcNodeByName.get(sanitizeBoneKey(pair.srcBone));
    const srcChild =
      srcNodeByName.get(pair.srcChild) ?? srcNodeByName.get(sanitizeBoneKey(pair.srcChild));
    if (!dstBone || !dstChild || !dstBone.parent || !srcBone || !srcChild) continue;

    saveBoneQuat(dstBone);

    srcBone.getWorldPosition(srcPosA);
    srcChild.getWorldPosition(srcPosB);
    srcDir.subVectors(srcPosB, srcPosA);

    dstBone.getWorldPosition(dstPosA);
    dstChild.getWorldPosition(dstPosB);
    dstDir.subVectors(dstPosB, dstPosA);

    if (srcDir.lengthSq() > 1e-8 && dstDir.lengthSq() > 1e-8) {
      srcDir.normalize();
      dstDir.normalize();
      deltaWorld.setFromUnitVectors(dstDir, srcDir);
      dstBone.getWorldQuaternion(dstWorldQuat);
      dstBone.parent.getWorldQuaternion(dstParentWorldQuatInv).invert();
      dstBone.quaternion
        .copy(dstParentWorldQuatInv)
        .multiply(deltaWorld)
        .multiply(dstWorldQuat)
        .normalize();
      targetRoot.updateMatrixWorld(true);
    }
  }

  // 2. Pronate forearms so palms face downward matching UAL T-pose
  const leftForeArm = dstNodeByName.get('mixamorigLeftForeArm');
  if (leftForeArm) {
    saveBoneQuat(leftForeArm);
    leftForeArm.quaternion
      .multiply(new THREE.Quaternion().setFromAxisAngle(LOCAL_Y_AXIS, -FOREARM_PRONATION_RAD))
      .normalize();
  }
  const rightForeArm = dstNodeByName.get('mixamorigRightForeArm');
  if (rightForeArm) {
    saveBoneQuat(rightForeArm);
    rightForeArm.quaternion
      .multiply(new THREE.Quaternion().setFromAxisAngle(LOCAL_Y_AXIS, FOREARM_PRONATION_RAD))
      .normalize();
  }
  targetRoot.updateMatrixWorld(true);

  // 3. Compute retargeted tracks in aligned T-pose reference frame
  const tracks: THREE.KeyframeTrack[] = [];
  const rps = new THREE.Quaternion();
  const rsInv = new THREE.Quaternion();
  const rt = new THREE.Quaternion();
  const rptInv = new THREE.Quaternion();
  const qs = new THREE.Quaternion();
  const qt = new THREE.Quaternion();

  const srcHipsNode = srcNodeByName.get('DEF-hips') ?? null;
  const dstHipsNode = dstNodeByName.get('mixamorigHips') ?? null;
  const srcHipsY = srcHipsNode ? srcHipsNode.getWorldPosition(new THREE.Vector3()).y : 0.92;
  const dstHipsY = dstHipsNode ? dstHipsNode.getWorldPosition(new THREE.Vector3()).y : 0.92;
  const dstHipsParentWorldScale = dstHipsNode?.parent
    ? dstHipsNode.parent.getWorldScale(new THREE.Vector3())
    : new THREE.Vector3(1, 1, 1);
  const hipsScaleY =
    srcHipsY > 0.1 && dstHipsParentWorldScale.y > 1e-4
      ? dstHipsY / srcHipsY / dstHipsParentWorldScale.y
      : 1;

  const seenTracks = new Set<string>();

  for (const track of sourceClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const rawBoneName = track.name.slice(0, dotIdx);
    const propertyName = track.name.slice(dotIdx + 1);
    const sanitizedName = sanitizeBoneKey(rawBoneName);

    const mixamoBoneName =
      UAL_TO_MIXAMO_BONE_MAP[rawBoneName] ?? UAL_TO_MIXAMO_BONE_MAP[sanitizedName];
    if (!mixamoBoneName) continue;

    const dstNode = dstNodeByName.get(mixamoBoneName);
    if (!dstNode || !dstNode.parent) continue;

    const srcNode = srcNodeByName.get(rawBoneName) ?? srcNodeByName.get(sanitizedName);
    if (!srcNode || !srcNode.parent) continue;

    if (propertyName === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      const dedupKey = `${dstNode.name}.quaternion`;
      if (seenTracks.has(dedupKey)) continue;
      seenTracks.add(dedupKey);

      srcNode.parent.getWorldQuaternion(rps);
      srcNode.getWorldQuaternion(rsInv).invert();
      dstNode.getWorldQuaternion(rt);
      dstNode.parent.getWorldQuaternion(rptInv).invert();

      const values = new Float32Array(track.values.length);
      const bindLocalQuat = savedQuats.get(dstNode) ?? dstNode.quaternion;
      let prevX = bindLocalQuat.x;
      let prevY = bindLocalQuat.y;
      let prevZ = bindLocalQuat.z;
      let prevW = bindLocalQuat.w;
      const prevLenSq = prevX * prevX + prevY * prevY + prevZ * prevZ + prevW * prevW;
      if (prevLenSq > 1e-12) {
        const invLen = 1 / Math.sqrt(prevLenSq);
        prevX *= invLen;
        prevY *= invLen;
        prevZ *= invLen;
        prevW *= invLen;
      } else {
        prevX = 0;
        prevY = 0;
        prevZ = 0;
        prevW = 1;
      }

      for (let i = 0; i < track.values.length; i += 4) {
        qs.set(
          track.values[i],
          track.values[i + 1],
          track.values[i + 2],
          track.values[i + 3],
        );
        // Qt(t) = inv(Rpt) * Rps * Qs(t) * inv(Rs) * Rt
        qt.copy(rptInv)
          .multiply(rps)
          .multiply(qs)
          .multiply(rsInv)
          .multiply(rt);

        if (
          Number.isFinite(qt.x) &&
          Number.isFinite(qt.y) &&
          Number.isFinite(qt.z) &&
          Number.isFinite(qt.w) &&
          qt.lengthSq() > 1e-12
        ) {
          qt.normalize();
        } else {
          qt.identity();
        }

        // Enforce shortest-path quaternion hemisphere continuity (against bind pose at i=0 and prev keyframe thereafter)
        const dot = prevX * qt.x + prevY * qt.y + prevZ * qt.z + prevW * qt.w;
        if (dot < 0) {
          qt.set(-qt.x, -qt.y, -qt.z, -qt.w);
        }
        prevX = qt.x;
        prevY = qt.y;
        prevZ = qt.z;
        prevW = qt.w;

        values[i] = qt.x;
        values[i + 1] = qt.y;
        values[i + 2] = qt.z;
        values[i + 3] = qt.w;
      }

      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${dstNode.name}.quaternion`,
          track.times,
          values,
        ),
      );
    } else if (
      propertyName === 'position' &&
      mixamoBoneName === 'mixamorigHips' &&
      track instanceof THREE.VectorKeyframeTrack
    ) {
      const dedupKey = `${dstNode.name}.position`;
      if (seenTracks.has(dedupKey)) continue;
      seenTracks.add(dedupKey);

      const baseUalY = srcHipsNode ? srcHipsNode.position.y : 0.92;
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 3) {
        const deltaY = (track.values[i + 1] - baseUalY) * hipsScaleY;
        values[i] = dstNode.position.x;
        values[i + 1] = dstNode.position.y + (Number.isFinite(deltaY) ? deltaY : 0);
        values[i + 2] = dstNode.position.z;
      }
      tracks.push(
        new THREE.VectorKeyframeTrack(`${dstNode.name}.position`, track.times, values),
      );
    }
  }

  // 4. Restore original Mixamo bind rotations on arm/forearm bones
  for (const [bone, origQuat] of savedQuats) {
    bone.quaternion.copy(origQuat);
  }
  targetRoot.updateMatrixWorld(true);

  return new THREE.AnimationClip(sourceClip.name, sourceClip.duration, tracks);
}

// ============================================================================
// PlaceholderRigAdapter (Zero-Geometry Frame-0 Anchor + Hitbox While GLB Loads)
// ============================================================================

export class PlaceholderRigAdapter implements CharacterRigAdapter {
  readonly root: THREE.Group;
  readonly headWorldAnchor: THREE.Object3D;
  readonly hitProxy: THREE.Mesh;
  private readonly hitProxyGeo: THREE.CylinderGeometry;
  private readonly hitProxyMat: THREE.MeshBasicMaterial;
  private readonly standingHeightM = DEFAULT_PROCEDURAL_HEIGHT_M;
  readonly isGlbRig = false;
  readonly isPlaceholderRig = true;
  readonly role: HumanRoleKey;
  private _sitWeight = 0;
  private disposed = false;

  constructor(
    characterId: string,
    kind: 'permanent' | 'temp' | 'ambient',
    role: HumanRoleKey,
  ) {
    this.role = role;
    this.root = new THREE.Group();
    this.root.name = `placeholder-rig-${characterId}`;
    this.root.userData = { characterId, kind, role, isPlaceholderRig: true };

    this.headWorldAnchor = new THREE.Object3D();
    this.headWorldAnchor.name = `head-anchor-${characterId}`;
    this.headWorldAnchor.position.set(0, this.standingHeightM, 0);
    this.root.add(this.headWorldAnchor);

    const proxy = createCharacterHitProxy(characterId, kind, role, this.standingHeightM);
    this.hitProxy = proxy.mesh;
    this.hitProxyGeo = proxy.geometry;
    this.hitProxyMat = proxy.material;
    this.root.add(this.hitProxy);
  }

  get sitWeight(): number {
    return this._sitWeight;
  }

  updatePose(
    _pose: CharacterPoseType,
    _speedMps: number,
    _elapsedSec: number,
    _dt: number,
    _isSelected: boolean,
    _isSyncPulsing: boolean,
    opts?: RigPoseUpdateOptions,
  ): void {
    const nextSit = opts?.isSeated ? 1 : 0;
    if (nextSit !== this._sitWeight) {
      this._sitWeight = nextSit;
      this.headWorldAnchor.position.y = this.standingHeightM - 0.36 * nextSit;
      syncHitProxyForSitWeight(this.hitProxy, this.standingHeightM, nextSit);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.remove(this.hitProxy);
    this.hitProxyGeo.dispose();
    this.hitProxyMat.dispose();
  }
}

// ============================================================================
// GlbSkinnedRigAdapter (Mixamo PBR GLB + Shared CC0 Animations)
// ============================================================================

export const DEFAULT_CROSSFADE_SEC = 0.3;
export const WALK_TRANSITION_CROSSFADE_SEC = 0.28;
export const SEAT_TRANSITION_CROSSFADE_SEC = 0.42;
export const SEATED_POSTURE_CROSSFADE_SEC = 0.9;
/** Cooldown (seconds) after seated talking before allowing a transition into crossed ankles. */
export const CROSSED_LEGS_TALK_COOLDOWN_SEC = 20;

function isSeatedAnimClip(clip: OfficeAnimClipName | null): boolean {
  return (
    clip === 'Sitting_Idle_Loop' ||
    clip === 'Sitting_Relaxed_Loop' ||
    clip === 'Sitting_Crossed_Loop' ||
    clip === 'Sitting_Talking_Loop' ||
    clip === 'Sitting_Stretch_Loop' ||
    clip === 'Sitting_Enter' ||
    clip === 'Sitting_Exit'
  );
}

type RoleCustomClipBuilder = (
  modelScene: THREE.Object3D,
) => Map<OfficeAnimClipName, THREE.AnimationClip>;

const FLAGSHIP_ANIM_ROLES = Object.keys(ROLE_ANIMATION_PROFILES) as FlagshipAnimRole[];

const ROLE_CUSTOM_CLIP_BUILDERS: Partial<Record<HumanRoleKey, RoleCustomClipBuilder>> =
  Object.fromEntries(
    FLAGSHIP_ANIM_ROLES.map((role) => [
      role,
      (modelScene: THREE.Object3D) => buildRoleCustomClips(role, modelScene),
    ]),
  );

const ROLE_REF_WALK_SPEEDS: Partial<Record<HumanRoleKey, number>> = Object.fromEntries(
  FLAGSHIP_ANIM_ROLES.map((role) => [role, ROLE_ANIMATION_PROFILES[role].refWalkSpeed]),
);

function isWalkAnimClip(clip: OfficeAnimClipName | null): boolean {
  return clip === 'Walk_Loop' || clip === 'Walk_Formal_Loop';
}

/**
 * Selects a natural blend duration between two animation clips:
 * - Standing <-> Seated uses a longer 0.42 s ease so hip drop and knee flexion never pop.
 * - Walk entry/exit uses a crisp 0.28 s blend to stay locked to locomotion velocity.
 * - All other state switches use a balanced 0.30 s crossfade.
 */
export function computeClipCrossfadeSec(
  fromClip: OfficeAnimClipName | null,
  toClip: OfficeAnimClipName,
): number {
  if (fromClip && isSeatedAnimClip(fromClip) !== isSeatedAnimClip(toClip)) {
    return SEAT_TRANSITION_CROSSFADE_SEC;
  }
  if (
    fromClip &&
    (fromClip === 'Sitting_Crossed_Loop' || toClip === 'Sitting_Crossed_Loop') &&
    fromClip !== toClip
  ) {
    return SEATED_POSTURE_CROSSFADE_SEC;
  }
  if (isWalkAnimClip(fromClip) || isWalkAnimClip(toClip)) {
    return WALK_TRANSITION_CROSSFADE_SEC;
  }
  return DEFAULT_CROSSFADE_SEC;
}
/**
 * Calibrated walk reference speeds (m/s) to eliminate foot-sliding:
 * - Female (Clara): calibrated to Clara's custom `Walk_Formal_Loop` on her 1.68 m Mixamo rig.
 * - Female (Artist): calibrated to Artist's custom `Walk_Formal_Loop` on her 1.66 m Mixamo rig.
 * - Male (Dev Lead): calibrated to Dev Lead's custom `Walk_Loop` on his 1.78 m Mixamo rig.
 */
export const REF_WALK_SPEED_FEMALE = ROLE_ANIMATION_PROFILES.clara.refWalkSpeed;
export const REF_WALK_SPEED_ARTIST = ROLE_ANIMATION_PROFILES.artist.refWalkSpeed;
export const REF_WALK_SPEED_PERF = ROLE_ANIMATION_PROFILES.perf.refWalkSpeed;
export const REF_WALK_SPEED_PM = ROLE_ANIMATION_PROFILES.pm.refWalkSpeed;
export const REF_WALK_SPEED_QA_LEAD = ROLE_ANIMATION_PROFILES['qa-lead'].refWalkSpeed;
export const REF_WALK_SPEED_A11Y = ROLE_ANIMATION_PROFILES.a11y.refWalkSpeed;
export const REF_WALK_SPEED_DEV_ENG = ROLE_ANIMATION_PROFILES['dev-eng'].refWalkSpeed;
export const REF_WALK_SPEED_QA_ENG = ROLE_ANIMATION_PROFILES['qa-eng'].refWalkSpeed;
export const REF_WALK_SPEED_OPS = ROLE_ANIMATION_PROFILES.ops.refWalkSpeed;
export const REF_WALK_SPEED_MALE = ROLE_ANIMATION_PROFILES['dev-lead'].refWalkSpeed;
export const WALK_TIMESCALE_MIN = 0.55;
export const WALK_TIMESCALE_MAX = 1.85;

// Zero-alloc scratch objects for character-space additive GLB micro-habits
const _glbAdditiveEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _glbCharDeltaQuat = new THREE.Quaternion();
const _glbLocalDeltaQuat = new THREE.Quaternion();
const _glbFootScratch = new THREE.Vector3();

interface GlbBoneAdditiveBasis {
  bone: THREE.Object3D;
  parentRestWorldQuat: THREE.Quaternion;
  parentRestWorldQuatInv: THREE.Quaternion;
  /** Pre-allocated snapshot of `bone.quaternion` before additive micro-habit overlay is applied */
  preAdditiveQuat: THREE.Quaternion;
  /** Whether an additive micro-habit overlay is currently applied on `bone.quaternion` */
  hasAdditiveOverlay: boolean;
}

const GLB_MICRO_HABIT_BONES = [
  'mixamorigHead',
  'mixamorigSpine1',
  'mixamorigSpine2',
  'mixamorigLeftShoulder',
  'mixamorigRightShoulder',
  'mixamorigRightArm',
  'mixamorigRightForeArm',
  'mixamorigLeftUpLeg',
  'mixamorigRightUpLeg',
  'mixamorigLeftLeg',
  'mixamorigRightLeg',
] as const;

/**
 * Computes the compensatory hip-flexion / knee-flexion angle (radians) needed to keep seated
 * feet planted cleanly on `y = 0` when sitting on a chair lower than `OFFICE_CHAIR_SEAT_Y`
 * (e.g. `0.45 m` lounge accent or meeting chair where `seatDeltaY = -0.03 m`).
 */
export function computeLowerSeatKneeLiftRad(
  seatDeltaY: number,
  sitWeight: number,
  thighLengthM = 0.42,
): number {
  const seatDrop = Math.max(0, -seatDeltaY * Math.max(0, Math.min(1, sitWeight)));
  if (seatDrop <= 1e-4) return 0;
  const safeThighLen = Math.max(0.25, thighLengthM);
  return Math.asin(Math.min(0.35, seatDrop / safeThighLen));
}

function clampAngle(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

/**
 * Applies a character-space Euler rotation delta (`rx`, `ry`, `rz` in radians) as a
 * zero-allocation additive overlay onto an animated Mixamo bone using its cached
 * bind-pose parent world basis:
 * `q_new = (inv(R_parent_rest) * D_char * R_parent_rest) * q_anim`.
 *
 * Snapshots the un-overlaid `bone.quaternion` into `basis.preAdditiveQuat` before the first
 * overlay on the frame so `GlbSkinnedRigAdapter.restoreAdditiveOverlays()` can cleanly undo
 * it before the next `AnimationMixer.update()`. This prevents cumulative 360° arm/shoulder
 * spinning on constant animation track segments where Three.js `PropertyMixer.apply()` skips
 * writing unchanged keyframe values.
 */
function applyCharSpaceAdditiveDelta(
  basis: GlbBoneAdditiveBasis | null,
  rx: number,
  ry: number,
  rz: number,
): void {
  if (!basis) return;
  if (!basis.hasAdditiveOverlay) {
    basis.preAdditiveQuat.copy(basis.bone.quaternion);
    basis.hasAdditiveOverlay = true;
  }
  _glbAdditiveEuler.set(rx, ry, rz, 'YXZ');
  _glbCharDeltaQuat.setFromEuler(_glbAdditiveEuler);
  _glbLocalDeltaQuat
    .copy(basis.parentRestWorldQuatInv)
    .multiply(_glbCharDeltaQuat)
    .multiply(basis.parentRestWorldQuat);
  basis.bone.quaternion.premultiply(_glbLocalDeltaQuat).normalize();
}

export class GlbSkinnedRigAdapter implements CharacterRigAdapter {
  readonly root: THREE.Group;
  readonly headWorldAnchor: THREE.Object3D;
  readonly hitProxy: THREE.Mesh;
  readonly isGlbRig = true;
  readonly isPlaceholderRig = false;
  readonly role: HumanRoleKey;

  private readonly modelScene: THREE.Group;
  private readonly baseModelY: number;
  private readonly headBasis: GlbBoneAdditiveBasis | null;
  private readonly spine1Basis: GlbBoneAdditiveBasis | null;
  private readonly spine2Basis: GlbBoneAdditiveBasis | null;
  private readonly leftShoulderBasis: GlbBoneAdditiveBasis | null;
  private readonly rightShoulderBasis: GlbBoneAdditiveBasis | null;
  private readonly rightArmBasis: GlbBoneAdditiveBasis | null;
  private readonly rightForeArmBasis: GlbBoneAdditiveBasis | null;
  private readonly leftUpLegBasis: GlbBoneAdditiveBasis | null;
  private readonly rightUpLegBasis: GlbBoneAdditiveBasis | null;
  private readonly leftLegBasis: GlbBoneAdditiveBasis | null;
  private readonly rightLegBasis: GlbBoneAdditiveBasis | null;
  private readonly thighLengthM: number;
  private readonly leftFootNode: THREE.Object3D | null;
  private readonly rightFootNode: THREE.Object3D | null;
  private readonly leftToeNode: THREE.Object3D | null;
  private readonly rightToeNode: THREE.Object3D | null;
  private readonly standingFootMinY: number;
  private readonly standingToeMinY: number;
  private readonly additiveBases: GlbBoneAdditiveBasis[];
  private readonly coffeeMug: THREE.Mesh | null;
  private readonly standingHeightM: number;
  private readonly gender: CharacterGender;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<OfficeAnimClipName, THREE.AnimationAction>();
  private activeClipName: OfficeAnimClipName | null = null;
  private _sitWeight = 0;
  private lastSeatDeltaY = 0;
  private lastSeatedTalkingSec = -Infinity;
  private seatTransitionRemainingSec = 0;
  private seatTransitionDurationSec = 0;

  private readonly selectionRing: THREE.Mesh;
  private readonly syncPulseRing: THREE.Mesh | null;
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  private disposed = false;

  constructor(
    characterId: string,
    kind: 'permanent' | 'temp' | 'ambient',
    config: FlagshipCharacterConfig,
    modelScene: THREE.Group,
    animLib?: SharedAnimationLibrary,
  ) {
    this.role = config.role;
    this.gender = config.gender;
    this.standingHeightM = config.targetHeightM;
    this.modelScene = modelScene;

    this.root = new THREE.Group();
    this.root.name = `glb-character-${characterId}`;
    this.root.userData = { characterId, kind, role: config.role, rigType: 'glb-mixamo' };

    // Normalize avatar height to targetHeightM and ground feet cleanly at y = 0
    // using a single Box3.setFromObject traversal + analytic scaled minY offset.
    modelScene.position.set(0, 0, 0);
    modelScene.scale.setScalar(1);
    modelScene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(modelScene);
    const rawHeight = rawBox.max.y - rawBox.min.y;
    const heightScale = rawHeight > 0.2 ? config.targetHeightM / rawHeight : 1;
    modelScene.scale.setScalar(heightScale);
    this.baseModelY = Number.isFinite(rawBox.min.y) ? -rawBox.min.y * heightScale : 0;
    modelScene.position.y = this.baseModelY;
    modelScene.updateMatrixWorld(true);

    this.root.add(modelScene);

    // Attach lightweight invisible proxy hitbox so raycasting never traverses SkinnedMesh triangles
    const proxy = createCharacterHitProxy(characterId, kind, config.role, this.standingHeightM);
    this.hitProxy = proxy.mesh;
    this.extraGeometries.push(proxy.geometry);
    this.extraMaterials.push(proxy.material);
    this.root.add(this.hitProxy);

    // Softly curl finger joints so hands look natural and relaxed instead of splayed
    applyRelaxedFingerCurl(modelScene, 0.25);

    // Runtime privacy safety net: ensure opaque skirt/garment materials on female GLBs render double-sided
    if (config.gender === 'female') {
      modelScene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (
            (mat instanceof THREE.MeshStandardMaterial ||
              mat instanceof THREE.MeshPhysicalMaterial) &&
            !mat.transparent &&
            mat.side !== THREE.DoubleSide
          ) {
            mat.side = THREE.DoubleSide;
            mat.needsUpdate = true;
          }
        }
      });
    }

    // Attach headWorldAnchor cleanly above mixamorigHead so 60fps nameplates & bubbles track smoothly
    this.headWorldAnchor = new THREE.Object3D();
    this.headWorldAnchor.name = 'head-world-anchor';
    const boneLookup = buildBoneLookup(modelScene);
    const headBone = boneLookup.get('mixamorigHead') ?? null;
    if (headBone) {
      const headWorldScale = headBone.getWorldScale(new THREE.Vector3());
      const localOffsetY = 0.34 / Math.max(0.01, headWorldScale.y);
      this.headWorldAnchor.position.set(0, localOffsetY, 0);
      headBone.add(this.headWorldAnchor);
    } else {
      this.headWorldAnchor.position.set(0, config.targetHeightM + 0.14, 0);
      this.root.add(this.headWorldAnchor);
    }

    // Cache bind-pose rest-frame parent basis quaternions for zero-alloc additive micro-habits
    const restFrames = captureRestFrames(modelScene, GLB_MICRO_HABIT_BONES);
    const additiveBases: GlbBoneAdditiveBasis[] = [];
    const makeBasis = (boneName: string): GlbBoneAdditiveBasis | null => {
      const frame = restFrames.get(boneName);
      if (!frame) return null;
      const basis: GlbBoneAdditiveBasis = {
        bone: frame.node,
        parentRestWorldQuat: frame.parentRestWorldQuatInv.clone().invert(),
        parentRestWorldQuatInv: frame.parentRestWorldQuatInv.clone(),
        preAdditiveQuat: frame.node.quaternion.clone(),
        hasAdditiveOverlay: false,
      };
      additiveBases.push(basis);
      return basis;
    };
    this.headBasis = makeBasis('mixamorigHead');
    this.spine1Basis = makeBasis('mixamorigSpine1');
    this.spine2Basis = makeBasis('mixamorigSpine2');
    this.leftShoulderBasis = makeBasis('mixamorigLeftShoulder');
    this.rightShoulderBasis = makeBasis('mixamorigRightShoulder');
    this.rightArmBasis = makeBasis('mixamorigRightArm');
    this.rightForeArmBasis = makeBasis('mixamorigRightForeArm');
    this.leftUpLegBasis = makeBasis('mixamorigLeftUpLeg');
    this.rightUpLegBasis = makeBasis('mixamorigRightUpLeg');
    this.leftLegBasis = makeBasis('mixamorigLeftLeg');
    this.rightLegBasis = makeBasis('mixamorigRightLeg');
    this.additiveBases = additiveBases;

    const lUpNode = boneLookup.get('mixamorigLeftUpLeg');
    const lLegNode = boneLookup.get('mixamorigLeftLeg');
    let measuredThighLen = 0.42;
    if (lUpNode && lLegNode) {
      const dist = lUpNode
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(lLegNode.getWorldPosition(new THREE.Vector3()));
      if (Number.isFinite(dist) && dist > 0.2 && dist < 0.7) {
        measuredThighLen = dist;
      }
    }
    this.thighLengthM = measuredThighLen;

    // Cache bind-pose grounded foot & toe bone Y heights for zero-alloc seat-transition floor guarding
    this.leftFootNode = boneLookup.get('mixamorigLeftFoot') ?? null;
    this.rightFootNode = boneLookup.get('mixamorigRightFoot') ?? null;
    this.leftToeNode = boneLookup.get('mixamorigLeftToeBase') ?? null;
    this.rightToeNode = boneLookup.get('mixamorigRightToeBase') ?? null;
    let standFootY = Infinity;
    if (this.leftFootNode) {
      standFootY = Math.min(standFootY, this.leftFootNode.getWorldPosition(_glbFootScratch).y);
    }
    if (this.rightFootNode) {
      standFootY = Math.min(standFootY, this.rightFootNode.getWorldPosition(_glbFootScratch).y);
    }
    this.standingFootMinY = Number.isFinite(standFootY) ? standFootY : 0.08;
    let standToeY = Infinity;
    if (this.leftToeNode) {
      standToeY = Math.min(standToeY, this.leftToeNode.getWorldPosition(_glbFootScratch).y);
    }
    if (this.rightToeNode) {
      standToeY = Math.min(standToeY, this.rightToeNode.getWorldPosition(_glbFootScratch).y);
    }
    this.standingToeMinY = Number.isFinite(standToeY) ? standToeY : 0.03;

    // Handheld coffee mug props are intentionally disabled so characters use natural empty-handed poses.
    this.coffeeMug = null;

    // Floor selection & Clara sync pulse rings (matching ProceduralRigAdapter visual language)
    const ringGeo = new THREE.RingGeometry(0.32, 0.4, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: config.accentColor,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.extraGeometries.push(ringGeo);
    this.extraMaterials.push(ringMat);
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.name = 'selection-ring';
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.026;
    this.selectionRing.renderOrder = 2;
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
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      this.extraGeometries.push(pulseGeo);
      this.extraMaterials.push(pulseMat);
      this.syncPulseRing = new THREE.Mesh(pulseGeo, pulseMat);
      this.syncPulseRing.name = 'sync-pulse-ring';
      this.syncPulseRing.rotation.x = -Math.PI / 2;
      this.syncPulseRing.position.y = 0.03;
      this.syncPulseRing.renderOrder = 3;
      this.syncPulseRing.visible = false;
      this.root.add(this.syncPulseRing);
    } else {
      this.syncPulseRing = null;
    }

    // Build AnimationMixer & register clips via declarative role builder registry:
    // all 11 flagship rigs use custom persona-aligned Mixamo clips authored directly for their skeletons;
    // any future flagship rigs can still retarget shared CC0 office-anims.glb clips.
    this.mixer = new THREE.AnimationMixer(modelScene);
    const customClipBuilder = ROLE_CUSTOM_CLIP_BUILDERS[config.role];
    if (customClipBuilder) {
      const customClips = customClipBuilder(modelScene);
      for (const [clipName, clip] of customClips) {
        const action = this.mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        this.actions.set(clipName, action);
      }
    } else if (animLib) {
      for (const clip of animLib.clips) {
        const clipName = clip.name as OfficeAnimClipName;
        const retargeted = retargetUalClipToMixamo(clip, animLib.scene, modelScene);
        const action = this.mixer.clipAction(retargeted);
        action.setLoop(THREE.LoopRepeat, Infinity);
        this.actions.set(clipName, action);
      }
    }

    // Start immediately in Idle_Loop so frame 0 after hot-swap is never A/T-posed
    const idleAction = this.actions.get('Idle_Loop');
    if (idleAction) {
      idleAction.reset().play();
      this.activeClipName = 'Idle_Loop';
      this.mixer.update(0.016);
    }
  }

  get sitWeight(): number {
    return this._sitWeight;
  }

  getActiveClipName(): OfficeAnimClipName | null {
    return this.activeClipName;
  }

  getActiveTimeScale(): number {
    if (!this.activeClipName) return 1;
    return this.actions.get(this.activeClipName)?.timeScale ?? 1;
  }

  getCoffeeMugMesh(): THREE.Mesh | null {
    return this.coffeeMug;
  }

  private restoreAdditiveOverlays(): void {
    for (let i = 0; i < this.additiveBases.length; i++) {
      const basis = this.additiveBases[i];
      if (basis.hasAdditiveOverlay) {
        basis.bone.quaternion.copy(basis.preAdditiveQuat);
        basis.hasAdditiveOverlay = false;
      }
    }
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

    // 0. Restore any previous-frame additive micro-habit overlays before mixer updates so
    // constant animation track segments (skipped by Three.js PropertyMixer dirty check)
    // and dt=0 frames never accumulate rotational windup.
    this.restoreAdditiveOverlays();

    const clampedDt = Math.max(0, Math.min(dt, 0.08));
    const isStaticSnap = Boolean(opts?.reducedMotion) || clampedDt === 0;
    const isSeated = Boolean(opts?.isSeated) || pose === 'sit_type';
    const targetSit = isSeated && speedMps < 0.08 ? 1 : 0;
    if (isStaticSnap) {
      this._sitWeight = targetSit;
    } else {
      const sitAlpha = 1 - Math.exp(-7.5 * clampedDt);
      this._sitWeight += (targetSit - this._sitWeight) * sitAlpha;
    }
    syncHitProxyForSitWeight(this.hitProxy, this.standingHeightM, this._sitWeight);

    // Smoothly adapt vertical root height to the actual seat cushion surface Y (e.g. 0.45m SheenChair vs 0.48m desk chair).
    // Preserve lastSeatDeltaY while _sitWeight decays on stand-up so standing up from lower chairs never pops vertically.
    const seatSurfaceY = opts?.seatSurfaceY ?? OFFICE_CHAIR_SEAT_Y;
    if (isSeated) {
      this.lastSeatDeltaY = Math.max(-0.08, Math.min(0.06, seatSurfaceY - OFFICE_CHAIR_SEAT_Y));
    } else if (this._sitWeight < 1e-4) {
      this.lastSeatDeltaY = 0;
    }
    this.modelScene.position.y = this.baseModelY + this.lastSeatDeltaY * this._sitWeight;

    // 1. Select & crossFade animation clip cleanly (or snap directly under reducedMotion / dt === 0)
    const hasConversationPartner = opts?.hasConversationPartner !== false;
    const isLoungeSeat = Boolean(opts?.isLoungeSeat);
    const rawPreferCrossedLegs = Boolean(opts?.preferCrossedLegs);
    if (!isSeated) {
      this.lastSeatedTalkingSec = -Infinity;
    }
    // Suppress frequent ankle crossing/uncrossing between back-and-forth lounge conversation turns
    const inTalkCooldown =
      !isStaticSnap &&
      Number.isFinite(this.lastSeatedTalkingSec) &&
      elapsedSec - this.lastSeatedTalkingSec < CROSSED_LEGS_TALK_COOLDOWN_SEC;
    const preferCrossedLegs = rawPreferCrossedLegs && !inTalkCooldown;
    const desiredClip = selectOfficeAnimClip(
      pose,
      this.gender,
      speedMps,
      isSeated,
      hasConversationPartner,
      isLoungeSeat,
      preferCrossedLegs,
    );
    const resolvedClip: OfficeAnimClipName = this.actions.has(desiredClip)
      ? desiredClip
      : desiredClip === 'Sitting_Crossed_Loop' && this.actions.has('Sitting_Relaxed_Loop')
        ? 'Sitting_Relaxed_Loop'
        : (desiredClip === 'Sitting_Relaxed_Loop' || desiredClip === 'Sitting_Crossed_Loop') &&
            this.actions.has('Sitting_Idle_Loop')
          ? 'Sitting_Idle_Loop'
          : 'Idle_Loop';
    if (isSeated && resolvedClip === 'Sitting_Talking_Loop') {
      this.lastSeatedTalkingSec = elapsedSec;
    }
    const nextAction = this.actions.get(resolvedClip);

    if (isStaticSnap) {
      this.seatTransitionRemainingSec = 0;
      this.seatTransitionDurationSec = 0;
    } else if (this.seatTransitionRemainingSec > 0) {
      this.seatTransitionRemainingSec = Math.max(0, this.seatTransitionRemainingSec - clampedDt);
    }

    if (nextAction && resolvedClip !== this.activeClipName) {
      const prevAction = this.activeClipName ? this.actions.get(this.activeClipName) : undefined;
      if (isStaticSnap) {
        for (const action of this.actions.values()) {
          if (action !== nextAction) {
            action.stop();
          }
        }
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.setEffectiveWeight(1);
        nextAction.time = 0;
        nextAction.play();
      } else {
        const crossfadeSec = computeClipCrossfadeSec(this.activeClipName, resolvedClip);
        if (
          this.activeClipName &&
          isSeatedAnimClip(this.activeClipName) !== isSeatedAnimClip(resolvedClip)
        ) {
          this.seatTransitionDurationSec = crossfadeSec + 0.08;
          this.seatTransitionRemainingSec = this.seatTransitionDurationSec;
        }
        nextAction.reset();
        nextAction.setEffectiveWeight(1);
        nextAction.play();
        if (prevAction && prevAction !== nextAction) {
          prevAction.crossFadeTo(nextAction, crossfadeSec, false);
        }
      }
      this.activeClipName = resolvedClip;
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
          ROLE_REF_WALK_SPEEDS[this.role] ??
          (this.gender === 'female' ? REF_WALK_SPEED_FEMALE : REF_WALK_SPEED_MALE);
        const velocityScale = Math.max(
          WALK_TIMESCALE_MIN,
          Math.min(WALK_TIMESCALE_MAX, speedMps / refSpeed),
        );
        activeAction.timeScale = velocityScale;
      } else {
        activeAction.timeScale = 1.0;
      }
    }

    // 3. Advance AnimationMixer (evaluate static pose once at dt=0 under reducedMotion or static snap)
    if (isStaticSnap) {
      this.mixer.update(0);
    } else if (clampedDt > 0) {
      this.mixer.update(clampedDt);
    }

    // 3a. Zero-alloc lower-seat foot-grounding compensation: when seated on a chair lower than
    // OFFICE_CHAIR_SEAT_Y (e.g. 0.45 m lounge accent or meeting chair, seatDeltaY = -0.03 m),
    // lift thighs and counter-flex knees by the exact arcsin(seatDrop / thighLengthM) angle so
    // pelvis stays flush on the lower cushion while shoes remain planted cleanly on y = 0.
    const kneeLiftRad = computeLowerSeatKneeLiftRad(
      this.lastSeatDeltaY,
      this._sitWeight,
      this.thighLengthM,
    );
    if (kneeLiftRad > 1e-4) {
      applyCharSpaceAdditiveDelta(this.leftUpLegBasis, -kneeLiftRad, 0, 0);
      applyCharSpaceAdditiveDelta(this.rightUpLegBasis, -kneeLiftRad, 0, 0);
      applyCharSpaceAdditiveDelta(this.leftLegBasis, kneeLiftRad, 0, 0);
      applyCharSpaceAdditiveDelta(this.rightLegBasis, kneeLiftRad, 0, 0);
    }

    // 3a-ii. Zero-alloc seat-transition floor-grounding guard: during Sitting_* <-> Walk/Idle
    // crossfades, leg quaternions slerp toward straight faster than hipsOffsetY linearly
    // interpolates, which would briefly push feet beneath y = 0. Lift modelScene.position.y
    // by the exact ankle/toe deficit whenever a seat transition is active.
    if (this.seatTransitionRemainingSec > 0 && (this.leftFootNode || this.rightFootNode)) {
      this.root.updateMatrixWorld(false);
      this.modelScene.updateMatrixWorld(true);
      const rootWorldY = this.root.matrixWorld.elements[13];
      let curFootMinY = Infinity;
      if (this.leftFootNode) {
        curFootMinY = Math.min(
          curFootMinY,
          this.leftFootNode.getWorldPosition(_glbFootScratch).y - rootWorldY,
        );
      }
      if (this.rightFootNode) {
        curFootMinY = Math.min(
          curFootMinY,
          this.rightFootNode.getWorldPosition(_glbFootScratch).y - rootWorldY,
        );
      }
      let curToeMinY = Infinity;
      if (this.leftToeNode) {
        curToeMinY = Math.min(
          curToeMinY,
          this.leftToeNode.getWorldPosition(_glbFootScratch).y - rootWorldY,
        );
      }
      if (this.rightToeNode) {
        curToeMinY = Math.min(
          curToeMinY,
          this.rightToeNode.getWorldPosition(_glbFootScratch).y - rootWorldY,
        );
      }
      // Include a 22 mm sole-pitch margin with smooth ramp-in (first 0.045 s) and ramp-out (final 0.12 s)
      // so stand-up from lower chairs never pops on frame 1 while pitched shoes stay above y = 0.
      const elapsedTrans = Math.max(
        0,
        this.seatTransitionDurationSec - this.seatTransitionRemainingSec + clampedDt,
      );
      const rampIn = Math.min(1, Math.max(0, (elapsedTrans - 0.02) / 0.03));
      const rampOut = Math.min(1, this.seatTransitionRemainingSec / 0.12);
      const margin = 0.022 * rampIn * rampOut;
      const footDeficit = Number.isFinite(curFootMinY)
        ? this.standingFootMinY + margin - curFootMinY
        : 0;
      const toeDeficit = Number.isFinite(curToeMinY)
        ? this.standingToeMinY + margin - curToeMinY
        : 0;
      const liftY = Math.max(0, Math.min(0.28, Math.max(footDeficit, toeDeficit)));
      if (liftY > 1e-4) {
        this.modelScene.position.y += liftY;
      }
    }

    // 3b. Zero-alloc character-space additive micro-habits (head glance/nod/roll, micro-stretch, passerby wave)
    if (!opts?.reducedMotion && opts) {
      const yaw = clampAngle(opts.glanceYawOffset ?? 0, -0.65, 0.65);
      const pitch = clampAngle(opts.nodPitchOffset ?? 0, -0.45, 0.45);
      const roll = clampAngle(opts.headRollOffset ?? 0, -0.35, 0.35);
      if (
        Math.abs(yaw) > 0.002 ||
        Math.abs(pitch) > 0.002 ||
        Math.abs(roll) > 0.002
      ) {
        applyCharSpaceAdditiveDelta(this.headBasis, pitch, yaw, roll);
      }

      const isWalking = speedMps > 0.08 || pose === 'walk';
      const stretchBoost = opts.stretchBoost ?? 0;
      if (stretchBoost > 0.01 && !isWalking) {
        const sb = clampAngle(stretchBoost, 0, 1);
        applyCharSpaceAdditiveDelta(this.spine1Basis, -0.04 * sb, 0, 0);
        applyCharSpaceAdditiveDelta(this.spine2Basis, -0.05 * sb, 0, 0);
        applyCharSpaceAdditiveDelta(this.leftShoulderBasis, 0, 0, 0.08 * sb);
        applyCharSpaceAdditiveDelta(this.rightShoulderBasis, 0, 0, -0.08 * sb);
      }

      const waveWeight = opts.waveWeight ?? 0;
      if (waveWeight > 0.04 && !isSeated) {
        const ww = clampAngle(waveWeight, 0, 1);
        const waveOsc = Math.sin(elapsedSec * 9.5) * 0.14 * ww;
        applyCharSpaceAdditiveDelta(
          this.rightArmBasis,
          clampAngle(-0.82 * ww, -1.05, 0),
          0,
          clampAngle((-0.28 + waveOsc * 0.5) * ww, -0.55, 0.05),
        );
        applyCharSpaceAdditiveDelta(
          this.rightForeArmBasis,
          clampAngle(-0.68 * ww, -0.95, 0),
          0,
          clampAngle((-0.18 + waveOsc) * ww, -0.45, 0.25),
        );
      }
    }

    // 4. Selection & Clara Sync Pulse floor rings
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
    for (const action of this.actions.values()) {
      this.mixer.uncacheClip(action.getClip());
    }
    this.actions.clear();
    this.activeClipName = null;
    this.mixer.uncacheRoot(this.modelScene);
    this.extraGeometries.forEach((g) => g.dispose());
    this.extraMaterials.forEach((m) => m.dispose());
    disposeObject3DResources(this.modelScene);
  }
}

/**
 * Asynchronously loads a flagship Mixamo GLB character rig (Clara, Dev Lead, Artist, or Receptionist).
 * Throws on load failure so callers can seamlessly keep the ProceduralRigAdapter fallback active.
 */
export async function loadFlagshipCharacterRigAdapter(
  characterId: string,
  kind: 'permanent' | 'temp' | 'ambient',
  role: HumanRoleKey,
  signal?: AbortSignal,
  priority?: number,
): Promise<GlbSkinnedRigAdapter | null> {
  const config = FLAGSHIP_CHARACTER_CONFIGS[role];
  if (!config) return null;

  const modelScene = await loadCharacterGlb(config.modelPath, signal, { priority });
  return new GlbSkinnedRigAdapter(characterId, kind, config, modelScene);
}
