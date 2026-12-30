import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';
import { ROLE_ANIMATION_PROFILES } from './roleAnimationProfiles';

export const DEG = Math.PI / 180;
export const LOCAL_Y = new THREE.Vector3(0, 1, 0);
const { sin, cos, max, pow, abs, PI } = Math;
const PI2 = PI * 2;

export type FlagshipAnimRole =
  | 'clara'
  | 'dev-lead'
  | 'dev-eng'
  | 'pm'
  | 'qa-lead'
  | 'qa-eng'
  | 'ops'
  | 'a11y'
  | 'artist'
  | 'perf'
  | 'sec';

export interface RoleClipDurations {
  idle: number;
  idleTalking: number;
  walk: number;
  sittingIdle: number;
  sittingTalking: number;
  interact: number;
  dance: number;
  idleSamples?: number;
  interactSamples?: number;
}

export interface RoleRelaxedArmsConfig {
  shoulderRz: number;
  armRx: number;
  armRy: number;
  armRz: number;
  foreArmRx: number;
  foreArmRz: number;
  foreArmTwistY: number;
  handRx: number;
  handRz: number;
}

export interface RoleStandingLegsConfig {
  hipsOffsetX: number;
  hipsRy: number;
  hipsRz: number;
  /** Which leg bears primary weight in standing idle/talking/interact */
  weightLeg: 'left' | 'right';
  primaryUpLegRz: number;
  /** Optional knee flexion override (degrees) for the weight-bearing leg (prevents bind-pose hyperextension) */
  primaryLegRx?: number;
  primaryFootRz: number;
  softUpLegRz: number;
  softLegRx: number;
  softFootRz: number;
}

export interface RoleSeatedLegsConfig {
  hipsOffsetY: number;
  hipsOffsetZ: number;
  hipsRx: number;
  upLegRx: number;
  upLegRy: number;
  upLegRz: number;
  legRx: number;
  legRz: number;
  footRx: number;
}

export interface RoleWalkConfig {
  hipRxBase: number;
  hipRxAmp: number;
  kneeRxBase: number;
  kneeRxAmp: number;
  hipBobBase: number;
  hipBobAmp: number;
  armSwingAmp: number;
  foreArmRxBase: number;
  upLegRz?: number;
  footRz?: number;
}

export interface RoleSittingIdleConfig {
  mode: 'typing' | 'relaxed' | 'sketch';
  typingFreq?: number;
  typeRPhase?: number;
  lookUpMode?: 'wall' | 'visitor';
  armRx: number;
  armRy: number;
  armRz: number;
  foreArmRx: number;
  foreArmRy: number;
  foreArmRz: number;
  foreArmTwistY: number;
  handRx: number;
}

export interface RoleExpressiveConfig {
  /** Gesture amplitude multiplier for standing/seated talking & interact */
  gestureScale: number;
  /** Dance bounce & arm energy multiplier */
  danceEnergy: number;
  /** Artist's lively multi-harmonic idle breathing, gaze & dynamic weight shift */
  expressiveIdle?: boolean;
  /** Receptionist welcoming wave oscillation in talking & interact clips */
  waveOsc?: boolean;
  /** Optional standing talking overrides */
  talkRightArmAmp?: number;
  talkForeArmRz?: number;
  /** Optional seated talking overrides */
  sitTalkArmRx?: number;
  sitTalkArmRz?: number;
  sitTalkRightArmAmp?: number;
  sitTalkRightArmRzLift?: number;
  sitTalkForeArmRx?: number;
  sitTalkForeArmRy?: number;
  sitTalkForeArmRz?: number;
  /** Optional interact overrides (e.g. Perf wall-dashboard look-up, Sec visitor wave) */
  interactNeckRx?: number;
  interactHeadRx?: number;
  interactArmRxAmp?: number;
  interactArmRzLift?: number;
  interactForeArmRxAmp?: number;
  /** Optional dance overrides */
  danceForeArmRx?: number;
  danceForeArmRy?: number;
  danceForeArmRz?: number;
}

export interface RoleAnimationProfile {
  role: FlagshipAnimRole;
  archetype: 'female' | 'male';
  refWalkSpeed: number;
  primaryWalkClip: 'Walk_Formal_Loop' | 'Walk_Loop';
  durations: RoleClipDurations;
  arms: RoleRelaxedArmsConfig;
  standingLegs: RoleStandingLegsConfig;
  seatedLegs: RoleSeatedLegsConfig;
  walk: RoleWalkConfig;
  sittingIdle: RoleSittingIdleConfig;
  expressive: RoleExpressiveConfig;
}

export interface BoneRestFrame {
  node: THREE.Object3D;
  restLocalPos: THREE.Vector3;
  restLocalQuat: THREE.Quaternion;
  restWorldQuat: THREE.Quaternion;
  parentRestWorldQuatInv: THREE.Quaternion;
  parentWorldScaleY: number;
}

/**
 * Character-space anatomical rotation delta (in radians) for a bone:
 * - `rx`: Pitch around character +X (Left).
 *         For downward limbs (legs/arms): negative swings FORWARD (+Z), positive swings BACKWARD (-Z).
 *         For upright spine/head: positive nods/leans FORWARD (+Z), negative tilts BACKWARD (-Z).
 * - `ry`: Yaw around character +Y (Up). Positive turns toward character's Left (+X -> -Z).
 * - `rz`: Roll around character +Z (Forward).
 *         For Left arm (+X): negative drops arm DOWN toward side; positive raises arm OUTWARD.
 *         For Right arm (-X): positive drops arm DOWN toward side; negative raises arm OUTWARD.
 *         For Left leg: negative adducts leg INWARD toward centerline.
 *         For Right leg: positive adducts leg INWARD toward centerline.
 * - `twistY`: Optional twist around the bone's own lengthwise local +Y axis (e.g. forearm pronation).
 */
export interface BonePoseDelta {
  rx?: number;
  ry?: number;
  rz?: number;
  twistY?: number;
}

export type PoseMap = Record<string, BonePoseDelta>;

export interface PoseSample {
  /** World-space hip translation offset in meters relative to bind pose */
  hipsOffset?: { x?: number; y?: number; z?: number };
  bones: PoseMap;
}

/**
 * Standard 22-bone Mixamo core hierarchy animated across all flagship character clip suites.
 */
export const MIXAMO_CORE_ANIMATED_BONES: readonly string[] = [
  'mixamorigHips',
  'mixamorigSpine',
  'mixamorigSpine1',
  'mixamorigSpine2',
  'mixamorigNeck',
  'mixamorigHead',
  'mixamorigLeftShoulder',
  'mixamorigLeftArm',
  'mixamorigLeftForeArm',
  'mixamorigLeftHand',
  'mixamorigRightShoulder',
  'mixamorigRightArm',
  'mixamorigRightForeArm',
  'mixamorigRightHand',
  'mixamorigLeftUpLeg',
  'mixamorigLeftLeg',
  'mixamorigLeftFoot',
  'mixamorigLeftToeBase',
  'mixamorigRightUpLeg',
  'mixamorigRightLeg',
  'mixamorigRightFoot',
  'mixamorigRightToeBase',
];

/**
 * Traverses a Three.js hierarchy and indexes named bones by raw name,
 * `PropertyBinding.sanitizeNodeName()` form, and colon-stripped Mixamo form
 * (`mixamorig:Hips` -> `mixamorigHips`).
 */
export function buildBoneLookup(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const map = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (!obj.name) return;
    map.set(obj.name, obj);
    map.set(THREE.PropertyBinding.sanitizeNodeName(obj.name), obj);
    // Support colon-prefixed Mixamo exports (`mixamorig:Hips` -> `mixamorigHips`)
    if (obj.name.includes(':')) {
      map.set(obj.name.replace(/:/g, ''), obj);
    }
  });
  return map;
}

/**
 * Captures bind-pose rest transforms for the requested Mixamo bones relative to `targetRoot`.
 */
export function captureRestFrames(
  targetRoot: THREE.Object3D,
  boneNames: readonly string[] = MIXAMO_CORE_ANIMATED_BONES,
): Map<string, BoneRestFrame> {
  targetRoot.updateMatrixWorld(true);
  const rootWorldQuatInv = targetRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const lookup = buildBoneLookup(targetRoot);
  const frames = new Map<string, BoneRestFrame>();

  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  for (const name of boneNames) {
    const node = lookup.get(name);
    if (!node || !node.parent) continue;

    node.getWorldQuaternion(tmpQuat);
    const restWorldQuat = rootWorldQuatInv.clone().multiply(tmpQuat).normalize();

    node.parent.getWorldQuaternion(tmpQuat);
    const parentRestWorldQuatInv = rootWorldQuatInv.clone().multiply(tmpQuat).normalize().invert();

    node.parent.getWorldScale(tmpScale);
    const parentWorldScaleY = tmpScale.y > 1e-4 ? tmpScale.y : 1;

    const restLocalQuat = node.quaternion.clone();
    if (restLocalQuat.lengthSq() > 1e-12) {
      restLocalQuat.normalize();
    } else {
      restLocalQuat.identity();
    }

    frames.set(name, {
      node,
      restLocalPos: node.position.clone(),
      restLocalQuat,
      restWorldQuat,
      parentRestWorldQuatInv,
      parentWorldScaleY,
    });
  }

  return frames;
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _charDeltaQuat = new THREE.Quaternion();
const _twistQuat = new THREE.Quaternion();
const _outQuat = new THREE.Quaternion();

/**
 * Converts a character-space anatomical delta + optional local-Y twist into a
 * valid unit local quaternion for a Mixamo bone in its bind-pose reference frame:
 * `q_local = inv(R_parent_rest) * D_char * R_rest * Q_localTwist`
 */
export function computeLocalQuat(
  frame: BoneRestFrame,
  delta: BonePoseDelta | undefined,
): THREE.Quaternion {
  const rx = delta?.rx ?? 0;
  const ry = delta?.ry ?? 0;
  const rz = delta?.rz ?? 0;
  const twistY = delta?.twistY ?? 0;

  _euler.set(rx, ry, rz, 'YXZ');
  _charDeltaQuat.setFromEuler(_euler);

  _outQuat
    .copy(frame.parentRestWorldQuatInv)
    .multiply(_charDeltaQuat)
    .multiply(frame.restWorldQuat);

  if (abs(twistY) > 1e-6) {
    _twistQuat.setFromAxisAngle(LOCAL_Y, twistY);
    _outQuat.multiply(_twistQuat);
  }

  if (
    Number.isFinite(_outQuat.x) &&
    Number.isFinite(_outQuat.y) &&
    Number.isFinite(_outQuat.z) &&
    Number.isFinite(_outQuat.w) &&
    _outQuat.lengthSq() > 1e-12
  ) {
    _outQuat.normalize();
  } else {
    _outQuat.identity();
  }

  return _outQuat.clone();
}

/**
 * Samples a procedural pose function `evalPose(phase)` over `[0, 1]` into a smooth
 * `THREE.AnimationClip` with guaranteed hemisphere continuity (shortest-path slerp)
 * and exact start/end loop matching.
 */
export function sampleClip(
  name: OfficeAnimClipName,
  duration: number,
  sampleCount: number,
  frames: Map<string, BoneRestFrame>,
  evalPose: (phase: number) => PoseSample,
): THREE.AnimationClip {
  const times = new Float32Array(sampleCount + 1);
  const samples: PoseSample[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const phase = i / sampleCount;
    times[i] = phase * duration;
    // Use exact phase 0 at the end sample for seamless periodic loops
    samples.push(evalPose(i === sampleCount ? 0 : phase));
  }

  const boneNames = new Set<string>();
  let hasHipsOffset = false;
  for (const s of samples) {
    if (s.hipsOffset) hasHipsOffset = true;
    for (const key of Object.keys(s.bones)) {
      boneNames.add(key);
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];

  // 1. Root hips position track (scaled by hips parent world scale)
  const hipsFrame = frames.get(B_HIPS);
  if (hipsFrame && hasHipsOffset) {
    const posValues = new Float32Array((sampleCount + 1) * 3);
    const invScale = 1 / hipsFrame.parentWorldScaleY;
    for (let i = 0; i <= sampleCount; i++) {
      const off = samples[i].hipsOffset;
      const dx = (off?.x ?? 0) * invScale;
      const dy = (off?.y ?? 0) * invScale;
      const dz = (off?.z ?? 0) * invScale;
      posValues[i * 3] = hipsFrame.restLocalPos.x + (Number.isFinite(dx) ? dx : 0);
      posValues[i * 3 + 1] = hipsFrame.restLocalPos.y + (Number.isFinite(dy) ? dy : 0);
      posValues[i * 3 + 2] = hipsFrame.restLocalPos.z + (Number.isFinite(dz) ? dz : 0);
    }
    tracks.push(
      new THREE.VectorKeyframeTrack(`${hipsFrame.node.name}.position`, times, posValues),
    );
  }

  // 2. Bone quaternion tracks with hemisphere continuity
  for (const boneName of boneNames) {
    const frame = frames.get(boneName);
    if (!frame) continue;

    const quatValues = new Float32Array((sampleCount + 1) * 4);
    // Anchor i = 0 against the bone's canonical bind-pose local quaternion so every
    // clip generated for this skeleton starts in the same quaternion hemisphere.
    let prevX = frame.restLocalQuat.x;
    let prevY = frame.restLocalQuat.y;
    let prevZ = frame.restLocalQuat.z;
    let prevW = frame.restLocalQuat.w;

    for (let i = 0; i <= sampleCount; i++) {
      const q = computeLocalQuat(frame, samples[i].bones[boneName]);
      const dot = prevX * q.x + prevY * q.y + prevZ * q.z + prevW * q.w;
      if (dot < 0) {
        q.set(-q.x, -q.y, -q.z, -q.w);
      }
      prevX = q.x;
      prevY = q.y;
      prevZ = q.z;
      prevW = q.w;

      quatValues[i * 4] = q.x;
      quatValues[i * 4 + 1] = q.y;
      quatValues[i * 4 + 2] = q.z;
      quatValues[i * 4 + 3] = q.w;
    }

    tracks.push(
      new THREE.QuaternionKeyframeTrack(`${frame.node.name}.quaternion`, times, quatValues),
    );
  }

  return new THREE.AnimationClip(name, duration, tracks);
}

/**
 * Registers a primary clip and a named clone alias (e.g. `Walk_Formal_Loop` <-> `Walk_Loop`)
 * in a character clip map.
 */
export function setClipWithAlias(
  clips: Map<OfficeAnimClipName, THREE.AnimationClip>,
  primaryName: OfficeAnimClipName,
  clip: THREE.AnimationClip,
  aliasName: OfficeAnimClipName,
): void {
  clips.set(primaryName, clip);
  const aliasClip = clip.clone();
  aliasClip.name = aliasName;
  clips.set(aliasName, aliasClip);
}

const [
  B_HIPS,
  B_SPINE,
  B_SPINE1,
  B_SPINE2,
  B_NECK,
  B_HEAD,
  B_L_SH,
  B_L_ARM,
  B_L_FORE,
  B_L_HAND,
  B_R_SH,
  B_R_ARM,
  B_R_FORE,
  B_R_HAND,
  B_L_UPLEG,
  B_L_LEG,
  B_L_FOOT,
  B_L_TOE,
  B_R_UPLEG,
  B_R_LEG,
  B_R_FOOT,
  B_R_TOE,
] = MIXAMO_CORE_ANIMATED_BONES;

/** Compact degree-to-radian BonePoseDelta constructor (rx, ry, rz, twistY in degrees). */
function d(rx = 0, ry = 0, rz = 0, twistY = 0): BonePoseDelta {
  return { rx: rx * DEG, ry: ry * DEG, rz: rz * DEG, twistY: twistY * DEG };
}

/**
 * Builds a shared procedural `Sitting_Stretch_Loop` clip that preserves each character's
 * calibrated seated lower-body leg & hip pose while smoothly animating an ergonomic
 * seated upper-spine, shoulder, neck, and bilateral arm stretch within safe anatomical limits.
 */
export function buildSittingStretchLoopClip(
  frames: Map<string, BoneRestFrame>,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
  duration = 5.2,
  sampleCount = 28,
): THREE.AnimationClip {
  return sampleClip('Sitting_Stretch_Loop', duration, sampleCount, frames, (phase) => {
    const theta = phase * PI2;
    const rawEnv = 0.5 - 0.5 * cos(theta); // 0 -> 1 -> 0 periodic smooth envelope
    // Smooth cubic ease for an unhurried peak hold without snapping
    const stretchW = rawEnv * rawEnv * (3 - 2 * rawEnv);
    const breath = sin(theta);
    const gentleRoll = sin(theta * 2) * stretchW;

    return {
      hipsOffset: {
        x: seatedLegs.hipsOffset.x,
        y: seatedLegs.hipsOffset.y,
        z: seatedLegs.hipsOffset.z,
      },
      bones: {
        ...seatedLegs.bones,
        [B_SPINE]: d(2 - 5 * stretchW, 0, gentleRoll * 1.4),
        [B_SPINE1]: d(1.5 - 5.5 * stretchW, 0, gentleRoll * 1.6),
        [B_SPINE2]: d(1 - 4.5 * stretchW, breath * 2.5 * stretchW),
        [B_NECK]: d(2 - 6 * stretchW, 0, gentleRoll * 2.5),
        [B_HEAD]: d(2 - 8 * stretchW, breath * 4.5 * stretchW, gentleRoll * 4),
        [B_L_SH]: d(-3 * stretchW, 0, -1.5 + 8.5 * stretchW + breath * 0.8),
        [B_R_SH]: d(-3 * stretchW, 0, 1.5 - 8.5 * stretchW - breath * 0.8),
        // Arms sweep cleanly forward and upward from relaxed seated sides (no torso, thigh, or backrest clipping)
        [B_L_ARM]: d(-18 - 52 * stretchW, -6 - 8 * stretchW, -20 + 34 * stretchW),
        [B_R_ARM]: d(-18 - 52 * stretchW, 6 + 8 * stretchW, 20 - 34 * stretchW),
        [B_L_FORE]: d(-44 - 20 * stretchW, 0, -8 + 12 * stretchW, 56 - 24 * stretchW),
        [B_R_FORE]: d(-44 - 20 * stretchW, 0, 8 - 12 * stretchW, -56 + 24 * stretchW),
        [B_L_HAND]: d(-6 - 8 * stretchW, 0, -3 + 5 * stretchW),
        [B_R_HAND]: d(-6 - 8 * stretchW, 0, 3 - 5 * stretchW),
      },
    };
  });
}

export interface SittingRelaxedArmCalibration {
  armRxDeg: number;
  armRyDeg: number;
  leftArmRzDeg: number;
  rightArmRzDeg: number;
  foreArmRxDeg: number;
  foreArmRyDeg: number;
  leftForeArmRzDeg: number;
  rightForeArmRzDeg: number;
  foreArmTwistDeg: number;
  handRxDeg: number;
  handRzDeg: number;
}

const DEFAULT_SITTING_RELAXED_CALIBRATION: SittingRelaxedArmCalibration = {
  armRxDeg: -19.0,
  armRyDeg: -5.0,
  leftArmRzDeg: -24.5,
  rightArmRzDeg: 24.5,
  foreArmRxDeg: -42.0,
  foreArmRyDeg: -16.0,
  leftForeArmRzDeg: -10.0,
  rightForeArmRzDeg: 10.0,
  foreArmTwistDeg: 96.0,
  handRxDeg: -14.0,
  handRzDeg: -2.0,
};

function clampNumber(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Measures each Mixamo rig's actual bind-pose A-pose upper-arm angle, forearm outward flare,
 * and shoulder-to-hip vertical geometry directly from `frames` so `Sitting_Relaxed_Loop`
 * drops every character's arms cleanly along their torso and rests both hands naturally on
 * top of their thighs/lap (accounting for thigh/skirt mesh radius, forearm/sleeve thickness,
 * and curled finger reach — zero mid-air floating, zero thigh/torso/sofa clipping).
 */
export function computeSittingRelaxedCalibration(
  frames: Map<string, BoneRestFrame>,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
): SittingRelaxedArmCalibration {
  const lArm = frames.get(B_L_ARM)?.node;
  const lFore = frames.get(B_L_FORE)?.node;
  const lHand = frames.get(B_L_HAND)?.node;
  const rArm = frames.get(B_R_ARM)?.node;
  const rFore = frames.get(B_R_FORE)?.node;
  const rHand = frames.get(B_R_HAND)?.node;
  const lUpLeg = frames.get(B_L_UPLEG)?.node;
  const rUpLeg = frames.get(B_R_UPLEG)?.node;

  if (!lArm || !lFore || !lHand || !rArm || !rFore || !rHand) {
    return DEFAULT_SITTING_RELAXED_CALIBRATION;
  }

  const pLA = lArm.getWorldPosition(new THREE.Vector3());
  const pLF = lFore.getWorldPosition(new THREE.Vector3());
  const pLH = lHand.getWorldPosition(new THREE.Vector3());
  const pRA = rArm.getWorldPosition(new THREE.Vector3());
  const pRF = rFore.getWorldPosition(new THREE.Vector3());
  const pRH = rHand.getWorldPosition(new THREE.Vector3());

  const armVecL = pLF.clone().sub(pLA);
  const armVecR = pRF.clone().sub(pRA);
  const foreVecL = pLH.clone().sub(pLF);
  const foreVecR = pRH.clone().sub(pRF);

  const armLenL = armVecL.length();
  const armLenR = armVecR.length();
  const foreLenL = foreVecL.length();
  const foreLenR = foreVecR.length();

  if (armLenL < 0.05 || armLenR < 0.05 || foreLenL < 0.05 || foreLenR < 0.05) {
    return DEFAULT_SITTING_RELAXED_CALIBRATION;
  }

  // Bind-pose outward angle from straight down (-Y) in character XY plane
  const bindArmDegL = Math.atan2(armVecL.x, -armVecL.y) / DEG;
  const bindArmDegR = Math.atan2(-armVecR.x, -armVecR.y) / DEG;
  const bindForeDegL = Math.atan2(foreVecL.x, -foreVecL.y) / DEG;
  const bindForeDegR = Math.atan2(-foreVecR.x, -foreVecR.y) / DEG;

  // Drop upper arms comfortably along sides (~8.5 deg outward clearance avoids ribcage,
  // blazer sleeve, utility-vest, and outer-hip/skirt clipping while keeping arms tucked).
  const targetArmSideClearanceDeg = 8.5;
  const leftArmRzDeg = -clampNumber(bindArmDegL - targetArmSideClearanceDeg, 14.0, 36.0);
  const rightArmRzDeg = clampNumber(bindArmDegR - targetArmSideClearanceDeg, 14.0, 36.0);

  // Compensate forearm bind-pose outward flare so forearms track cleanly over the top of each thigh
  const foreFlareL = bindForeDegL - bindArmDegL;
  const foreFlareR = bindForeDegR - bindArmDegR;
  const leftForeArmRzDeg = -clampNumber(foreFlareL + 7.5, 6.0, 22.0);
  const rightForeArmRzDeg = clampNumber(foreFlareR + 7.5, 6.0, 22.0);

  // Gentle inward yaw aligns each hand comfortably over its own thigh
  const shoulderHalfW = abs(pLA.x - pRA.x) * 0.5;
  const foreArmRyDeg = -clampNumber(14.5 + (shoulderHalfW - 0.13) * 85.0, 12.0, 24.0);
  const armRyDeg = -4.5;
  let armRxDeg = -19.0;
  let foreArmRxDeg = -38.0;
  const foreArmTwistDeg = 96.0;
  let handRxDeg = -10.0;

  // Exact 1-time FK calibration (runs once at clip-build time, restores all bone transforms):
  // adjusts forearm flexion, upper-arm forward pitch, and wrist pitch so the forearm, wrist,
  // and curled fingers rest cleanly on top of the seated thigh mesh (clearing ~87-101 mm
  // thigh/skirt radius + ~30-35 mm palm/sleeve thickness) with zero elbow twist distortion.
  const lLegNode = frames.get(B_L_LEG)?.node;
  const rLegNode = frames.get(B_R_LEG)?.node;
  const hipsFrame = frames.get(B_HIPS);
  if (lUpLeg && lLegNode && hipsFrame) {
    const tempBones = [
      B_HIPS,
      B_L_UPLEG,
      B_L_LEG,
      B_R_UPLEG,
      B_R_LEG,
      B_SPINE,
      B_SPINE1,
      B_SPINE2,
      B_L_SH,
      B_L_ARM,
      B_L_FORE,
      B_L_HAND,
      B_R_SH,
      B_R_ARM,
      B_R_FORE,
      B_R_HAND,
    ] as const;

    const savedQuats = new Map<THREE.Object3D, THREE.Quaternion>();
    for (const bName of tempBones) {
      const f = frames.get(bName);
      if (f) savedQuats.set(f.node, f.node.quaternion.clone());
    }
    const savedHipsPos = hipsFrame.node.position.clone();

    const applyStatic = (bName: string, delta: BonePoseDelta | undefined) => {
      const f = frames.get(bName);
      if (f && delta) {
        f.node.quaternion.copy(computeLocalQuat(f, delta));
      }
    };

    const invScale = 1 / hipsFrame.parentWorldScaleY;
    hipsFrame.node.position.set(
      hipsFrame.restLocalPos.x + seatedLegs.hipsOffset.x * invScale,
      hipsFrame.restLocalPos.y + seatedLegs.hipsOffset.y * invScale,
      hipsFrame.restLocalPos.z + seatedLegs.hipsOffset.z * invScale,
    );
    applyStatic(B_HIPS, seatedLegs.bones[B_HIPS]);
    applyStatic(B_L_UPLEG, seatedLegs.bones[B_L_UPLEG]);
    applyStatic(B_L_LEG, seatedLegs.bones[B_L_LEG]);
    applyStatic(B_R_UPLEG, seatedLegs.bones[B_R_UPLEG]);
    applyStatic(B_R_LEG, seatedLegs.bones[B_R_LEG]);
    applyStatic(B_SPINE, d(-1.5));
    applyStatic(B_SPINE1, d(-1.2));
    applyStatic(B_SPINE2, d(-0.8));
    applyStatic(B_L_SH, d(0, 0, -1.8));
    applyStatic(B_R_SH, d(0, 0, 1.8));

    const rootObj = hipsFrame.node.parent ?? hipsFrame.node;
    const boneLookup = buildBoneLookup(rootObj);
    const lFingerNode =
      boneLookup.get('mixamorigLeftHandMiddle3') ??
      boneLookup.get('mixamorigLeftHandMiddle2') ??
      boneLookup.get('mixamorigLeftHandMiddle1') ??
      null;
    const rFingerNode =
      boneLookup.get('mixamorigRightHandMiddle3') ??
      boneLookup.get('mixamorigRightHandMiddle2') ??
      boneLookup.get('mixamorigRightHandMiddle1') ??
      null;

    const tmpHip = new THREE.Vector3();
    const tmpKnee = new THREE.Vector3();
    const tmpElbow = new THREE.Vector3();
    const tmpHand = new THREE.Vector3();
    const tmpMid = new THREE.Vector3();
    const tmpFinger = new THREE.Vector3();
    const tmpAb = new THREE.Vector3();
    const tmpClosest = new THREE.Vector3();

    const pointAboveThigh = (
      pt: THREE.Vector3,
      hip: THREE.Vector3,
      knee: THREE.Vector3,
    ): number => {
      tmpAb.subVectors(knee, hip);
      const lenSq = tmpAb.lengthSq();
      const t =
        lenSq > 1e-6
          ? clampNumber(
              ((pt.x - hip.x) * tmpAb.x + (pt.y - hip.y) * tmpAb.y + (pt.z - hip.z) * tmpAb.z) /
                lenSq,
              0,
              1,
            )
          : 0.5;
      tmpClosest.copy(hip).addScaledVector(tmpAb, t);
      return pt.y - tmpClosest.y;
    };

    const evalSideClearance = (
      hipNode: THREE.Object3D,
      kneeNode: THREE.Object3D,
      foreNode: THREE.Object3D,
      handNode: THREE.Object3D,
      fingerNode: THREE.Object3D | null,
    ): { handDy: number; midDy: number; fingerDy: number } => {
      hipNode.getWorldPosition(tmpHip);
      kneeNode.getWorldPosition(tmpKnee);
      foreNode.getWorldPosition(tmpElbow);
      handNode.getWorldPosition(tmpHand);
      tmpMid.copy(tmpElbow).lerp(tmpHand, 0.55);

      const handDy = pointAboveThigh(tmpHand, tmpHip, tmpKnee);
      const midDy = pointAboveThigh(tmpMid, tmpHip, tmpKnee);

      if (fingerNode) {
        fingerNode.getWorldPosition(tmpFinger);
      } else {
        // Synthetic palm/finger projection (+0.10 m along forearm direction) when finger bones absent
        tmpFinger.subVectors(tmpHand, tmpElbow);
        if (tmpFinger.lengthSq() > 1e-6) {
          tmpFinger.normalize().multiplyScalar(0.1).add(tmpHand);
        } else {
          tmpFinger.copy(tmpHand);
        }
      }
      const fingerDy = pointAboveThigh(tmpFinger, tmpHip, tmpKnee);
      return { handDy, midDy, fingerDy };
    };

    const evalClearance = (
      testArmRxDeg: number,
      testForeRxDeg: number,
      testHandRxDeg: number,
    ): { minHandDy: number; minMidDy: number; minFingerDy: number } => {
      applyStatic(B_L_ARM, d(testArmRxDeg, armRyDeg, leftArmRzDeg));
      applyStatic(B_L_FORE, d(testForeRxDeg, foreArmRyDeg, leftForeArmRzDeg, foreArmTwistDeg));
      applyStatic(B_L_HAND, d(testHandRxDeg, 0, -2.0));
      applyStatic(B_R_ARM, d(testArmRxDeg, -armRyDeg, rightArmRzDeg));
      applyStatic(B_R_FORE, d(testForeRxDeg, -foreArmRyDeg, rightForeArmRzDeg, -foreArmTwistDeg));
      applyStatic(B_R_HAND, d(testHandRxDeg, 0, 2.0));
      rootObj.updateMatrixWorld(true);

      const left = evalSideClearance(lUpLeg, lLegNode, lFore, lHand, lFingerNode);
      if (rUpLeg && rLegNode) {
        const right = evalSideClearance(rUpLeg, rLegNode, rFore, rHand, rFingerNode);
        return {
          minHandDy: Math.min(left.handDy, right.handDy),
          minMidDy: Math.min(left.midDy, right.midDy),
          minFingerDy: Math.min(left.fingerDy, right.fingerDy),
        };
      }
      return {
        minHandDy: left.handDy,
        minMidDy: left.midDy,
        minFingerDy: left.fingerDy,
      };
    };

    // Target wrist & fingertip height above thigh bone centerline: ~0.136 m / ~0.132 m clears
    // 87-101 mm thigh/skirt mesh radius + ~30-35 mm wrist/palm/sleeve thickness so hands rest
    // flush on top of thighs with zero clipping and zero floating across all 11 GLB rigs.
    const targetHandAboveThighM = 0.136;
    const targetFingerAboveThighM = 0.132;

    // 1. Bisect foreArmRxDeg (more negative raises hand, more positive lowers hand)
    let lo = -72.0; // higher hand
    let hi = 8.0; // lower hand
    for (let iter = 0; iter < 10; iter++) {
      const mid = (lo + hi) * 0.5;
      const c = evalClearance(armRxDeg, mid, handRxDeg);
      if (c.minHandDy > targetHandAboveThighM) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    foreArmRxDeg = (lo + hi) * 0.5;

    // 2. If wrist is still too high on long-torso rigs (e.g. pm/a11y), ease armRx slightly
    const afterFore = evalClearance(armRxDeg, foreArmRxDeg, handRxDeg);
    if (afterFore.minHandDy > targetHandAboveThighM + 0.018) {
      let aLo = -19.0;
      let aHi = -8.0;
      for (let iter = 0; iter < 6; iter++) {
        const aMid = (aLo + aHi) * 0.5;
        const c = evalClearance(aMid, foreArmRxDeg, handRxDeg);
        if (c.minHandDy > targetHandAboveThighM) {
          aLo = aMid;
        } else {
          aHi = aMid;
        }
      }
      armRxDeg = (aLo + aHi) * 0.5;
    } else if (afterFore.minHandDy < targetHandAboveThighM - 0.008) {
      // Short-torso / low-shoulder rigs (e.g. sec/qa-eng): bring upper arm slightly forward so elbow clears thigh
      let aLo = -34.0;
      let aHi = -19.0;
      for (let iter = 0; iter < 6; iter++) {
        const aMid = (aLo + aHi) * 0.5;
        const c = evalClearance(aMid, foreArmRxDeg, handRxDeg);
        if (c.minHandDy > targetHandAboveThighM) {
          aLo = aMid;
        } else {
          aHi = aMid;
        }
      }
      armRxDeg = (aLo + aHi) * 0.5;
    }

    // 3. Calibrate wrist pitch (handRxDeg) within a natural relaxed range so curled fingers lie
    // gently along the top of the thigh rather than pitching downward into it.
    if (lFingerNode || rFingerNode) {
      let hLo = -26.0; // gentle upward wrist extension
      let hHi = 2.0; // slight downward relaxation
      for (let iter = 0; iter < 8; iter++) {
        const hMid = (hLo + hHi) * 0.5;
        const c = evalClearance(armRxDeg, foreArmRxDeg, hMid);
        if (c.minFingerDy > targetFingerAboveThighM) {
          hLo = hMid;
        } else {
          hHi = hMid;
        }
      }
      handRxDeg = (hLo + hHi) * 0.5;

      // If fingers still dip below target within the natural wrist range, raise forearm slightly
      const afterHand = evalClearance(armRxDeg, foreArmRxDeg, handRxDeg);
      if (afterHand.minFingerDy < targetFingerAboveThighM - 0.004) {
        let fLo = Math.max(-76.0, foreArmRxDeg - 22.0);
        let fHi = foreArmRxDeg;
        for (let iter = 0; iter < 8; iter++) {
          const fMid = (fLo + fHi) * 0.5;
          const c = evalClearance(armRxDeg, fMid, handRxDeg);
          if (c.minFingerDy > targetFingerAboveThighM) {
            fLo = fMid;
          } else {
            fHi = fMid;
          }
        }
        foreArmRxDeg = (fLo + fHi) * 0.5;
      }
    }

    // Restore original bind-pose transforms cleanly
    hipsFrame.node.position.copy(savedHipsPos);
    for (const [node, origQ] of savedQuats) {
      node.quaternion.copy(origQ);
    }
    rootObj.updateMatrixWorld(true);
  }

  return {
    armRxDeg,
    armRyDeg,
    leftArmRzDeg,
    rightArmRzDeg,
    foreArmRxDeg,
    foreArmRyDeg,
    leftForeArmRzDeg,
    rightForeArmRzDeg,
    foreArmTwistDeg,
    handRxDeg,
    handRzDeg: -2.0,
  };
}

/**
 * Builds a shared procedural `Sitting_Relaxed_Loop` clip for non-workstation lounge seating
 * (velvet sofa & lounge accent chair). Preserves each character's calibrated seated lower-body
 * leg & hip pose while adapting upper-arm drop, forearm flexion, and inward yaw to each rig's
 * actual bind-pose A-pose geometry so both hands rest naturally on the thighs/lap with zero
 * mid-air floating and zero clipping.
 */
export function buildSittingRelaxedLoopClip(
  frames: Map<string, BoneRestFrame>,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
  duration = 5.4,
  sampleCount = 24,
  calibrationOverride?: Partial<SittingRelaxedArmCalibration>,
): THREE.AnimationClip {
  const baseCal = computeSittingRelaxedCalibration(frames, seatedLegs);
  const cal: SittingRelaxedArmCalibration = calibrationOverride
    ? { ...baseCal, ...calibrationOverride }
    : baseCal;

  return sampleClip('Sitting_Relaxed_Loop', duration, sampleCount, frames, (phase) => {
    const tau = phase * PI2;
    const breath = sin(tau);
    const gentleLook = sin(tau);

    return {
      hipsOffset: seatedLegs.hipsOffset,
      bones: {
        ...seatedLegs.bones,
        // Relaxed slightly reclined lounge torso with calm breathing
        [B_SPINE]: d(-1.5 - breath * 0.45),
        [B_SPINE1]: d(-1.2 - breath * 0.55),
        [B_SPINE2]: d(-0.8 - breath * 0.6),
        [B_NECK]: d(1.2 + breath * 0.35, gentleLook * 3, gentleLook * 0.6),
        [B_HEAD]: d(1.5 - breath * 0.4, gentleLook * 4.2, gentleLook * 0.9),
        [B_L_SH]: d(0, 0, -1.8 + breath * 0.6),
        [B_R_SH]: d(0, 0, 1.8 - breath * 0.6),
        // Per-rig calibrated arms dropped comfortably along torso with hands resting on thighs/lap
        [B_L_ARM]: d(cal.armRxDeg + breath * 0.45, cal.armRyDeg, cal.leftArmRzDeg + breath * 0.35),
        [B_R_ARM]: d(cal.armRxDeg + breath * 0.45, -cal.armRyDeg, cal.rightArmRzDeg - breath * 0.35),
        [B_L_FORE]: d(cal.foreArmRxDeg + breath * 0.5, cal.foreArmRyDeg, cal.leftForeArmRzDeg, cal.foreArmTwistDeg),
        [B_R_FORE]: d(cal.foreArmRxDeg + breath * 0.5, -cal.foreArmRyDeg, cal.rightForeArmRzDeg, -cal.foreArmTwistDeg),
        [B_L_HAND]: d(cal.handRxDeg, 0, cal.handRzDeg),
        [B_R_HAND]: d(cal.handRxDeg, 0, -cal.handRzDeg),
      },
    };
  });
}

// ============================================================================
// Parametric Shared Pose & Clip Builders (driven by RoleAnimationProfile)
// ============================================================================

function evalRelaxedArms(
  profile: RoleAnimationProfile,
  breath: number,
  rightThink = 0,
  leftDrift = 0,
): PoseMap {
  const a = profile.arms;
  const fem = profile.archetype === 'female';
  const shB = profile.expressive.expressiveIdle ? 1.6 : fem ? 1.1 : 0.65;
  const rxB = profile.expressive.expressiveIdle ? 1.2 : fem ? 0.6 : 0.5;
  const rzB = profile.expressive.expressiveIdle ? 1.1 : fem ? 0.7 : 0.55;
  const fB = profile.expressive.expressiveIdle ? 1.8 : fem ? 1.0 : 0.8;

  if (profile.expressive.expressiveIdle) {
    return {
      [B_L_SH]: d(0, 0, a.shoulderRz + breath * shB + leftDrift),
      [B_R_SH]: d(0, 0, -a.shoulderRz - breath * shB - rightThink * 1.8),
      [B_L_ARM]: d(a.armRx + breath * rxB - leftDrift * 4.5, a.armRy - leftDrift * 4, a.armRz + breath * rzB + leftDrift * 1.5),
      [B_R_ARM]: d(a.armRx + breath * rxB - rightThink * 11, -a.armRy + rightThink * 7.5, -a.armRz - breath * rzB - rightThink * 2),
      [B_L_FORE]: d(a.foreArmRx - breath * fB - leftDrift * 9, -4 - leftDrift * 6, a.foreArmRz, a.foreArmTwistY - leftDrift * 14),
      [B_R_FORE]: d(a.foreArmRx - 1 - breath * fB - rightThink * 21, 5 + rightThink * 12, -a.foreArmRz, -a.foreArmTwistY + rightThink * 26),
      [B_L_HAND]: d(a.handRx - leftDrift * 5, 0, a.handRz - leftDrift * 3),
      [B_R_HAND]: d(a.handRx - rightThink * 8, rightThink * 6, -a.handRz + rightThink * 4),
    };
  }

  return {
    [B_L_SH]: d(0, 0, a.shoulderRz + breath * shB),
    [B_R_SH]: d(0, 0, -a.shoulderRz - breath * shB),
    [B_L_ARM]: d(a.armRx + breath * rxB, a.armRy, a.armRz + breath * rzB),
    [B_R_ARM]: d(a.armRx + breath * rxB, -a.armRy, -a.armRz - breath * rzB),
    [B_L_FORE]: d(a.foreArmRx - breath * fB, 0, a.foreArmRz, a.foreArmTwistY),
    [B_R_FORE]: d(a.foreArmRx - breath * fB, 0, -a.foreArmRz, -a.foreArmTwistY),
    [B_L_HAND]: d(a.handRx, 0, a.handRz),
    [B_R_HAND]: d(a.handRx, 0, -a.handRz),
  };
}

function evalStandingLegs(
  profile: RoleAnimationProfile,
  sway: number,
): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  const s = profile.standingLegs;
  const fem = profile.archetype === 'female';
  const isRight = s.weightLeg === 'right';
  const [pUp, pLeg, pFoot, pToe, sUp, sLeg, sFoot, sToe] = isRight
    ? [B_R_UPLEG, B_R_LEG, B_R_FOOT, B_R_TOE, B_L_UPLEG, B_L_LEG, B_L_FOOT, B_L_TOE]
    : [B_L_UPLEG, B_L_LEG, B_L_FOOT, B_L_TOE, B_R_UPLEG, B_R_LEG, B_R_FOOT, B_R_TOE];

  // Calm, grounded standing lower-body settle: keep thighs, knees, shins, and feet
  // steady and unhurried during rest/idle (no restless knee pumping or foot fidgeting).
  const hipXShift = fem ? 0.0018 : 0.0015;
  const hipYawSway = 0.35;
  const hipRollSway = 0.22;
  const legRollSway = fem ? 0.16 : 0.14;
  const primaryKneeDeg = s.primaryLegRx ?? (fem ? 2.8 : 2.4);
  const softKneeDeg = s.softLegRx;
  // Counter-pitch thigh & ankle slightly when primaryKneeDeg is elevated (e.g. artist bind-pose
  // knee offset) so the foot stays flat on the floor and the knee never hyperextends.
  const primaryKneeExtra = Math.max(0, primaryKneeDeg - 3.0);
  const primaryUpRx = (fem ? 0.5 : 0.4) - primaryKneeExtra * 0.5;
  const primaryFootRx = (fem ? -2.0 : -1.8) - primaryKneeExtra * 0.45;
  const softKneeExtra = Math.max(0, softKneeDeg - 6.0);
  const softUpRx = (fem ? -4.5 : -2.4) - softKneeExtra * 0.45;
  const softFootRx = (fem ? -3.0 : -1.8) - softKneeExtra * 0.4;

  return {
    hipsOffset: { x: s.hipsOffsetX + sway * hipXShift, y: fem ? 0.005 : 0.006, z: 0 },
    bones: {
      [B_HIPS]: d(0, s.hipsRy + sway * hipYawSway, s.hipsRz + sway * hipRollSway),
      [pUp]: d(primaryUpRx, fem ? -2.5 : 1.4, s.primaryUpLegRz - sway * legRollSway),
      [pLeg]: d(primaryKneeDeg),
      [pFoot]: d(primaryFootRx, 0, s.primaryFootRz),
      [pToe]: d(),
      [sUp]: d(softUpRx, fem ? 3.2 : -1.8, s.softUpLegRz - sway * legRollSway),
      [sLeg]: d(softKneeDeg),
      [sFoot]: d(softFootRx, 0, s.softFootRz),
      [sToe]: d(),
    },
  };
}

export function buildProfileSeatedLegs(profile: RoleAnimationProfile): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  const sl = profile.seatedLegs;
  return {
    hipsOffset: { x: 0, y: sl.hipsOffsetY, z: sl.hipsOffsetZ },
    bones: {
      [B_HIPS]: d(sl.hipsRx),
      [B_L_UPLEG]: d(sl.upLegRx, sl.upLegRy, sl.upLegRz),
      [B_R_UPLEG]: d(sl.upLegRx, -sl.upLegRy, -sl.upLegRz),
      [B_L_LEG]: d(sl.legRx, 0, sl.legRz),
      [B_R_LEG]: d(sl.legRx, 0, -sl.legRz),
      [B_L_FOOT]: d(sl.footRx),
      [B_R_FOOT]: d(sl.footRx),
      [B_L_TOE]: d(),
      [B_R_TOE]: d(),
    },
  };
}

/**
 * Builds a graceful, distortion-free crossed-ankle seated lower-body pose for female characters
 * during lounge/break sitting: pelvis stays level, thighs remain parallel with knees neatly
 * together (preventing skirt pinching/hem notches and modesty-shorts poke-through), and pure
 * 1-DOF hinge knees with gentle thigh axial twist cross the left ankle cleanly in front of the
 * right ankle with natural level feet.
 */
export function buildFemaleCrossedSeatedLegs(profile: RoleAnimationProfile): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  const sl = profile.seatedLegs;
  return {
    hipsOffset: { x: 0, y: sl.hipsOffsetY, z: sl.hipsOffsetZ },
    bones: {
      // Neutral level pelvis so skirt hems & inner modesty shorts stay completely undistorted
      [B_HIPS]: d(sl.hipsRx),
      // Parallel, knees-together thighs with gentle opposite axial twist so shins cross cleanly at the ankles
      // and both the planted right sole and crossed left sole remain level above y = 0.
      [B_R_UPLEG]: d(sl.upLegRx + 1.0, -sl.upLegRy, -sl.upLegRz, 8.5),
      [B_R_LEG]: d(sl.legRx + 14.0),
      [B_R_FOOT]: d(sl.footRx - 10.0),
      [B_R_TOE]: d(),
      [B_L_UPLEG]: d(sl.upLegRx - 0.5, sl.upLegRy, sl.upLegRz, -8.5),
      [B_L_LEG]: d(sl.legRx - 2.0),
      [B_L_FOOT]: d(sl.footRx + 2.0),
      [B_L_TOE]: d(),
    },
  };
}

/**
 * Builds a calm lounge `Sitting_Crossed_Loop` clip for female characters with graceful
 * crossed ankles and per-rig FK-calibrated hands resting naturally on the thighs/lap.
 */
export function buildSittingCrossedLoopClip(
  frames: Map<string, BoneRestFrame>,
  crossedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
  duration = 5.8,
  sampleCount = 24,
): THREE.AnimationClip {
  const cal = computeSittingRelaxedCalibration(frames, crossedLegs);
  // Gently tuck forearms slightly inward so hands rest naturally near lap center
  // while preserving PR #172 FK-calibrated arm-to-thigh clearance.
  const foreRy = cal.foreArmRyDeg - 3.0;

  return sampleClip('Sitting_Crossed_Loop', duration, sampleCount, frames, (phase) => {
    const tau = phase * PI2;
    const breath = sin(tau);
    const gentleLook = sin(tau);

    return {
      hipsOffset: crossedLegs.hipsOffset,
      bones: {
        ...crossedLegs.bones,
        // Balanced, subtly relaxed lounge torso without forced lateral twist/tilt
        [B_SPINE]: d(-1.5 - breath * 0.45),
        [B_SPINE1]: d(-1.2 - breath * 0.55),
        [B_SPINE2]: d(-0.8 - breath * 0.6),
        [B_NECK]: d(1.2 + breath * 0.35, gentleLook * 3, gentleLook * 0.6),
        [B_HEAD]: d(1.5 - breath * 0.4, gentleLook * 4.2, gentleLook * 0.9),
        [B_L_SH]: d(0, 0, -1.8 + breath * 0.6),
        [B_R_SH]: d(0, 0, 1.8 - breath * 0.6),
        // Per-rig FK-calibrated arms resting naturally on the thighs/lap
        [B_L_ARM]: d(cal.armRxDeg + breath * 0.45, cal.armRyDeg, cal.leftArmRzDeg + breath * 0.35),
        [B_R_ARM]: d(cal.armRxDeg + breath * 0.45, -cal.armRyDeg, cal.rightArmRzDeg - breath * 0.35),
        [B_L_FORE]: d(cal.foreArmRxDeg + breath * 0.5, foreRy, cal.leftForeArmRzDeg, cal.foreArmTwistDeg),
        [B_R_FORE]: d(cal.foreArmRxDeg + breath * 0.5, -foreRy, cal.rightForeArmRzDeg, -cal.foreArmTwistDeg),
        [B_L_HAND]: d(cal.handRxDeg, 0, cal.handRzDeg),
        [B_R_HAND]: d(cal.handRxDeg, 0, -cal.handRzDeg),
      },
    };
  });
}

export function buildIdleLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
): THREE.AnimationClip {
  const fem = profile.archetype === 'female';
  const st = profile.standingLegs;
  return sampleClip(
    'Idle_Loop',
    profile.durations.idle,
    profile.durations.idleSamples ?? 24,
    frames,
    (phase) => {
      const tau = phase * PI2;
      if (profile.expressive.expressiveIdle) {
        const breath = sin(tau * 2);
        const weightShift = sin(tau);
        const headYaw = sin(tau) * 0.68 + sin(tau * 2 + 0.65) * 0.32;
        const headNod = sin(tau * 2 - 0.45);
        const headTilt = sin(tau + 0.35);
        const rightThink = pow(max(0, sin(tau - 0.35)), 1.6);
        const leftDrift = pow(max(0, sin(tau - PI * 0.95)), 1.5);
        const legs = evalStandingLegs(profile, weightShift);
        const arms = evalRelaxedArms(profile, breath, rightThink, leftDrift);
        return {
          hipsOffset: legs.hipsOffset,
          bones: {
            ...legs.bones,
            [B_SPINE]: d(-0.8 - breath * 1.1, -weightShift * 0.5 + rightThink * 1.4, -st.hipsRz - weightShift * 0.25),
            [B_SPINE1]: d(-0.6 - breath * 1.3, -0.8 - weightShift * 0.4 + rightThink * 1.2),
            [B_SPINE2]: d(-0.4 - breath * 1.5, -0.6 - weightShift * 0.35 + rightThink * 1.0),
            [B_NECK]: d(1.2 + headNod * 2.2 + breath * 0.6, headYaw * 5.2, headTilt * 1.8),
            [B_HEAD]: d(0.8 + headNod * 3 - breath * 0.5, headYaw * 7.8, headTilt * 2.4),
            ...arms,
          },
        };
      }

      const breath = sin(tau);
      const slowSway = sin(tau);
      const legs = evalStandingLegs(profile, slowSway);
      const arms = evalRelaxedArms(profile, breath);
      const halfRySway = fem ? 0.6 : 0.375;

      return {
        hipsOffset: legs.hipsOffset,
        bones: {
          ...legs.bones,
          [B_SPINE]: d((fem ? -1.1 : -0.5) - breath * (fem ? 0.6 : 0.5), 0, -st.hipsRz - slowSway * (fem ? 0.7 : 0.45)),
          [B_SPINE1]: d((fem ? -0.8 : -0.5) - breath * (fem ? 0.9 : 0.68), (fem ? 1.1 : -0.6) - slowSway * halfRySway),
          [B_SPINE2]: d((fem ? -0.6 : -0.4) - breath * (fem ? 1.1 : 0.78), (fem ? 0.9 : -0.6) - slowSway * halfRySway),
          [B_NECK]: d((fem ? 1.5 : 1) + breath * 0.4, slowSway * (fem ? 2.4 : 2.1), slowSway * (fem ? 0.45 : 0.35)),
          [B_HEAD]: d((fem ? 1 : 0.8) - breath * 0.5, slowSway * (fem ? 3 : 2.6), slowSway * (fem ? 0.55 : 0.45)),
          ...arms,
        },
      };
    },
  );
}

export function buildIdleTalkingLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
): THREE.AnimationClip {
  const fem = profile.archetype === 'female';
  const a = profile.arms;
  const ex = profile.expressive;
  const armRz = a.armRz + 1;
  const gScale = ex.gestureScale;
  const foreRz = ex.talkForeArmRz ?? a.foreArmRz - 1;
  const armRxRightAmp = ex.talkRightArmAmp ?? (fem ? 18 : 19) * gScale;
  const armRxLeftAmp = (fem ? 16 : 17) * gScale;
  const foreLeftAmp = (fem ? 28 : 29) * gScale;
  const foreRightAmp = (fem ? 32 : 32) * gScale;
  return sampleClip('Idle_Talking_Loop', profile.durations.idleTalking, 24, frames, (phase) => {
    const tau = phase * PI2;
    const breath = sin(tau * (ex.expressiveIdle ? 2 : 1));
    const sway = sin(tau - 0.35);
    const gRight = max(0, sin(tau));
    const gLeft = max(0, sin(tau - PI * (ex.expressiveIdle ? 0.78 : fem ? 0.85 : 0.88)));
    const nod = sin(tau * 2 + 0.2);
    const sinTau = sin(tau);
    const spineRx = fem ? 1.5 : 1.1;

    const legs = evalStandingLegs(profile, sway * (fem ? 0.7 : 0.65));

    return {
      hipsOffset: legs.hipsOffset,
      bones: {
        ...legs.bones,
        [B_SPINE]: d(spineRx - breath * 0.45 * gScale, (gRight * 2.4 - gLeft * 2) * gScale, fem ? -1 : 0.38),
        [B_SPINE1]: d(spineRx * 0.85 - breath * 0.65 * gScale, (gRight * 2.2 - gLeft * 1.9) * gScale),
        [B_SPINE2]: d(spineRx * 0.62 - breath * 0.75 * gScale, (gRight * 1.8 - gLeft * 1.5) * gScale),
        [B_NECK]: d(1.5 + nod * 2.3 * gScale, sinTau * 3.6 * gScale, sinTau * 1.15 * gScale),
        [B_HEAD]: d(0.9 + nod * 3 * gScale, sinTau * 4.2 * gScale, sinTau * 1.4 * gScale),
        [B_L_SH]: d(0, 0, a.shoulderRz * 0.85 + gLeft * 3 * gScale),
        [B_R_SH]: d(0, 0, -a.shoulderRz * 0.85 - gRight * 3 * gScale),
        [B_L_ARM]: d(-4 - gLeft * armRxLeftAmp, (fem ? -6 : -3.2) - gLeft * (fem ? 10 : 7.5), armRz + gLeft * (fem ? 2 : 2.8)),
        [B_R_ARM]: d(-5 - gRight * armRxRightAmp, (fem ? 6 : 3.2) + gRight * (fem ? 12 : 9.5), -armRz - gRight * (fem ? 2 : 2.8)),
        [B_L_FORE]: d(-22 - gLeft * foreLeftAmp, (fem ? -14 : -9.5) - gLeft * (fem ? 16 : 11), foreRz, (fem ? 58 : 53) - gLeft * (fem ? 36 : 32)),
        [B_R_FORE]: d(-24 - gRight * foreRightAmp, (fem ? 14 : 9.5) + gRight * (fem ? 18 : 13), -foreRz, (fem ? -58 : -53) + gRight * (fem ? 40 : 36)),
        [B_L_HAND]: d(a.handRx - gLeft * 8 * gScale, 0, a.handRz),
        [B_R_HAND]: d(a.handRx - gRight * 9.5 * gScale, 0, -a.handRz),
      },
    };
  });
}

export function buildWalkLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
): THREE.AnimationClip {
  const w = profile.walk;
  const a = profile.arms;
  const sl = profile.standingLegs;
  const fem = profile.archetype === 'female';
  const armRz = a.armRz + 1;
  const upLegRz = w.upLegRz ?? (sl.weightLeg === 'left' ? sl.primaryUpLegRz : sl.softUpLegRz);
  const footRz = w.footRz ?? (sl.weightLeg === 'left' ? sl.primaryFootRz : sl.softFootRz);
  const hipYaw = fem ? 4.2 : 3.8;
  const hipRoll = fem ? -2.4 : -1.2;
  const spineRx = fem ? 1.5 : 1.3;
  return sampleClip(profile.primaryWalkClip, profile.durations.walk, 24, frames, (phase) => {
    const tau = phase * PI2;
    const s = sin(tau);
    const c = cos(tau);
    const doubleFreq = cos(tau * 2);

    const posS = max(0, s);
    const negS = max(0, -s);
    const spineYaw = hipYaw * 0.5;
    const spineRoll = -hipRoll * 0.5;

    return {
      hipsOffset: { x: (fem ? -0.011 : -0.006) * s, y: w.hipBobBase + w.hipBobAmp * doubleFreq, z: 0 },
      bones: {
        [B_HIPS]: d(fem ? 2 : 1.8, hipYaw * s, hipRoll * s),
        [B_SPINE]: d(spineRx, -spineYaw * s, spineRoll * s),
        [B_SPINE1]: d(spineRx * 0.62, -spineYaw * 1.1 * s, spineRoll * 0.75 * s),
        [B_SPINE2]: d(spineRx * 0.34, -spineYaw * s, spineRoll * 0.5 * s),
        [B_NECK]: d(-spineRx * 0.88, spineYaw * 0.55 * s),
        [B_HEAD]: d(-spineRx * 0.62 + 0.7 * doubleFreq, spineYaw * 0.38 * s),
        [B_L_SH]: d(0, 0, a.shoulderRz + 0.7 * c),
        [B_R_SH]: d(0, 0, -a.shoulderRz - 0.7 * c),
        [B_L_ARM]: d((fem ? 2 : 1.5) + w.armSwingAmp * s, a.armRy, armRz),
        [B_R_ARM]: d((fem ? 2 : 1.5) - w.armSwingAmp * s, -a.armRy, -armRz),
        [B_L_FORE]: d(w.foreArmRxBase - (fem ? 7 : 8.5) * negS, 0, a.foreArmRz, a.foreArmTwistY),
        [B_R_FORE]: d(w.foreArmRxBase - (fem ? 7 : 8.5) * posS, 0, -a.foreArmRz, -a.foreArmTwistY),
        [B_L_HAND]: d(a.handRx, 0, a.handRz),
        [B_R_HAND]: d(a.handRx, 0, -a.handRz),
        [B_L_UPLEG]: d(w.hipRxBase - w.hipRxAmp * s, 0, upLegRz),
        [B_R_UPLEG]: d(w.hipRxBase + w.hipRxAmp * s, 0, -upLegRz),
        [B_L_LEG]: d(w.kneeRxBase + w.kneeRxAmp * pow(max(0, c), 1.35)),
        [B_R_LEG]: d(w.kneeRxBase + w.kneeRxAmp * pow(max(0, -c), 1.35)),
        [B_L_FOOT]: d((fem ? -3.2 : -2.8) + (fem ? 9 : 9.5) * posS - (fem ? 8 : 8.5) * negS, 0, footRz),
        [B_R_FOOT]: d((fem ? -3.2 : -2.8) + (fem ? 9 : 9.5) * negS - (fem ? 8 : 8.5) * posS, 0, -footRz),
        [B_L_TOE]: d((fem ? 11.5 : 12.5) * negS),
        [B_R_TOE]: d((fem ? 11.5 : 12.5) * posS),
      },
    };
  });
}

export interface SittingWorkstationArmCalibration {
  armRxDeg: number;
  foreArmRxDeg: number;
  handRxDeg: number;
}

/**
 * Performs a 1-time per-rig forward-kinematics calibration for `Sitting_Idle_Loop` so every
 * character's hands, wrists, and forearms over the workstation desk (`y = 0.775 m`) hover cleanly
 * at ergonomic keyboard/pen-tablet height (`y ≈ 0.79–0.85 m`) with zero desk-surface clipping
 * and zero floating across all 11 GLB rigs.
 */
export function computeSittingWorkstationCalibration(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
): SittingWorkstationArmCalibration {
  const si = profile.sittingIdle;
  let armRxDeg = si.armRx;
  let foreArmRxDeg = si.foreArmRx;
  let handRxDeg = si.handRx;

  const hipsFrame = frames.get(B_HIPS);
  const lFore = frames.get(B_L_FORE)?.node;
  const lHand = frames.get(B_L_HAND)?.node;
  const rFore = frames.get(B_R_FORE)?.node;
  const rHand = frames.get(B_R_HAND)?.node;
  if (!hipsFrame || !lFore || !lHand || !rFore || !rHand) {
    return { armRxDeg, foreArmRxDeg, handRxDeg };
  }

  const tempBones = [
    B_HIPS,
    B_SPINE,
    B_SPINE1,
    B_SPINE2,
    B_L_SH,
    B_L_ARM,
    B_L_FORE,
    B_L_HAND,
    B_R_SH,
    B_R_ARM,
    B_R_FORE,
    B_R_HAND,
  ] as const;

  const savedQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const bName of tempBones) {
    const f = frames.get(bName);
    if (f) savedQuats.set(f.node, f.node.quaternion.clone());
  }
  const savedHipsPos = hipsFrame.node.position.clone();

  const applyStatic = (bName: string, delta: BonePoseDelta | undefined) => {
    const f = frames.get(bName);
    if (f && delta) {
      f.node.quaternion.copy(computeLocalQuat(f, delta));
    }
  };

  const fem = profile.archetype === 'female';
  const a = profile.arms;
  const invScale = 1 / hipsFrame.parentWorldScaleY;
  hipsFrame.node.position.set(
    hipsFrame.restLocalPos.x + seatedLegs.hipsOffset.x * invScale,
    hipsFrame.restLocalPos.y + seatedLegs.hipsOffset.y * invScale,
    hipsFrame.restLocalPos.z + seatedLegs.hipsOffset.z * invScale,
  );
  applyStatic(B_HIPS, seatedLegs.bones[B_HIPS]);
  if (si.mode === 'sketch') {
    applyStatic(B_SPINE, d(3.5));
    applyStatic(B_SPINE1, d(3.0));
    applyStatic(B_SPINE2, d(2.2));
    applyStatic(B_L_SH, d(0, 0, -1.5));
    applyStatic(B_R_SH, d(0, 0, 1.5));
  } else if (si.mode === 'relaxed') {
    applyStatic(B_SPINE, d(3.6));
    applyStatic(B_SPINE1, d(2.8));
    applyStatic(B_SPINE2, d(2.0));
    applyStatic(B_L_SH, d(0, 0, a.shoulderRz * 0.8));
    applyStatic(B_R_SH, d(0, 0, -a.shoulderRz * 0.8));
  } else {
    applyStatic(B_SPINE, d(fem ? 3.0 : 3.6));
    applyStatic(B_SPINE1, d(fem ? 2.5 : 2.8));
    applyStatic(B_SPINE2, d(2.0));
    applyStatic(B_L_SH, d(0, 0, a.shoulderRz * 0.85));
    applyStatic(B_R_SH, d(0, 0, -a.shoulderRz * 0.85));
  }

  const rootObj = hipsFrame.node.parent ?? hipsFrame.node;
  const boneLookup = buildBoneLookup(rootObj);
  const collectFingerNodes = (side: 'Left' | 'Right'): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      const node =
        boneLookup.get(`mixamorig${side}Hand${finger}3`) ??
        boneLookup.get(`mixamorig${side}Hand${finger}2`) ??
        boneLookup.get(`mixamorig${side}Hand${finger}1`) ??
        null;
      if (node) out.push(node);
    }
    return out;
  };
  const lFingerNodes = collectFingerNodes('Left');
  const rFingerNodes = collectFingerNodes('Right');

  const tmpElbow = new THREE.Vector3();
  const tmpHand = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const tmpFinger = new THREE.Vector3();

  const evalWorkstationHeights = (
    testArmRx: number,
    testForeRx: number,
    testHandRx: number,
  ): { minHandY: number; minForeOverDeskY: number; minFingerY: number } => {
    applyStatic(B_L_ARM, d(testArmRx, si.armRy, si.armRz));
    applyStatic(B_R_ARM, d(testArmRx, -si.armRy, -si.armRz));
    applyStatic(B_L_FORE, d(testForeRx, si.foreArmRy, si.foreArmRz, si.foreArmTwistY));
    applyStatic(B_R_FORE, d(testForeRx, -si.foreArmRy, -si.foreArmRz, -si.foreArmTwistY));
    applyStatic(B_L_HAND, d(testHandRx));
    applyStatic(B_R_HAND, d(testHandRx));
    rootObj.updateMatrixWorld(true);

    let minHandY = Infinity;
    let minForeOverDeskY = Infinity;
    let minFingerY = Infinity;

    const pairs: Array<[THREE.Object3D, THREE.Object3D, THREE.Object3D[]]> = [
      [lFore, lHand, lFingerNodes],
      [rFore, rHand, rFingerNodes],
    ];
    for (const [foreNode, handNode, fingerNodes] of pairs) {
      foreNode.getWorldPosition(tmpElbow);
      handNode.getWorldPosition(tmpHand);
      if (tmpHand.y < minHandY) minHandY = tmpHand.y;

      // Sample forearm points along [elbow -> hand] that extend over the desk (z >= 0.34 m)
      for (const t of [0.35, 0.55, 0.75, 0.9]) {
        tmpMid.copy(tmpElbow).lerp(tmpHand, t);
        if (tmpMid.z >= 0.34 && tmpMid.y < minForeOverDeskY) {
          minForeOverDeskY = tmpMid.y;
        }
      }

      if (fingerNodes.length > 0) {
        for (const fn of fingerNodes) {
          fn.getWorldPosition(tmpFinger);
          if (tmpFinger.y < minFingerY) minFingerY = tmpFinger.y;
        }
      } else {
        tmpFinger.subVectors(tmpHand, tmpElbow);
        if (tmpFinger.lengthSq() > 1e-6) {
          tmpFinger.normalize().multiplyScalar(0.1).add(tmpHand);
        } else {
          tmpFinger.copy(tmpHand);
        }
        if (tmpFinger.y < minFingerY) minFingerY = tmpFinger.y;
      }
    }

    if (!Number.isFinite(minForeOverDeskY)) {
      minForeOverDeskY = minHandY;
    }
    return { minHandY, minForeOverDeskY, minFingerY };
  };

  // Desk top surface is at y = 0.775 m (keyboard top ~0.785–0.815 m).
  // Targeting wrist bone y = 0.822 m, forearm over desk >= 0.841 m (clears blazer/sweater sleeve
  // cuffs at the desk front edge), and curled fingertip bones >= 0.814 m keeps hands close to the
  // keyboard keys with level wrists and zero desk-surface clipping across all 11 GLBs.
  const targetHandY = 0.822;
  const targetForeOverDeskY = 0.841;
  const targetFingerY = 0.814;

  // 1. First raise upper-arm forward pitch (more negative armRxDeg) so elbows reach desk height
  // and forearms stay horizontal rather than angling steeply upward.
  const initial = evalWorkstationHeights(armRxDeg, foreArmRxDeg, handRxDeg);
  if (initial.minHandY < targetHandY || initial.minForeOverDeskY < targetForeOverDeskY) {
    let aLo = -60.0; // higher elbow & forearm
    let aHi = armRxDeg;
    for (let iter = 0; iter < 10; iter++) {
      const aMid = (aLo + aHi) * 0.5;
      const h = evalWorkstationHeights(aMid, foreArmRxDeg, handRxDeg);
      if (h.minHandY > targetHandY && h.minForeOverDeskY > targetForeOverDeskY) {
        aLo = aMid;
      } else {
        aHi = aMid;
      }
    }
    armRxDeg = (aLo + aHi) * 0.5;

    // 2. If wrist or forearm over desk is still below target, gently fine-tune foreArmRxDeg
    // within a natural ergonomic typing range (never steep upward).
    const afterArm = evalWorkstationHeights(armRxDeg, foreArmRxDeg, handRxDeg);
    if (
      afterArm.minHandY < targetHandY - 0.004 ||
      afterArm.minForeOverDeskY < targetForeOverDeskY
    ) {
      let fLo = -64.0;
      let fHi = Math.min(0.0, foreArmRxDeg);
      for (let iter = 0; iter < 10; iter++) {
        const fMid = (fLo + fHi) * 0.5;
        const h = evalWorkstationHeights(armRxDeg, fMid, handRxDeg);
        if (h.minHandY > targetHandY && h.minForeOverDeskY > targetForeOverDeskY) {
          fLo = fMid;
        } else {
          fHi = fMid;
        }
      }
      foreArmRxDeg = (fLo + fHi) * 0.5;
    }
  }

  // 3. Calibrate wrist pitch (handRxDeg) within natural ergonomic typing bounds so curled fingertips
  // hover cleanly over keyboard keys instead of pitching downward into the desk slab.
  const beforeHand = evalWorkstationHeights(armRxDeg, foreArmRxDeg, handRxDeg);
  if (beforeHand.minFingerY < targetFingerY) {
    let hLo = -6.0; // subtle level wrist without upturned fingers
    let hHi = Math.min(8.0, handRxDeg);
    for (let iter = 0; iter < 8; iter++) {
      const hMid = (hLo + hHi) * 0.5;
      const h = evalWorkstationHeights(armRxDeg, foreArmRxDeg, hMid);
      if (h.minFingerY > targetFingerY) {
        hLo = hMid;
      } else {
        hHi = hMid;
      }
    }
    handRxDeg = (hLo + hHi) * 0.5;

    // Final micro-lift on upper arm / forearm if curled fingertips still dip below targetFingerY
    const afterHand = evalWorkstationHeights(armRxDeg, foreArmRxDeg, handRxDeg);
    if (afterHand.minFingerY < targetFingerY - 0.003) {
      let aLo = Math.max(-68.0, armRxDeg - 14.0);
      let aHi = armRxDeg;
      for (let iter = 0; iter < 8; iter++) {
        const aMid = (aLo + aHi) * 0.5;
        const h = evalWorkstationHeights(aMid, foreArmRxDeg, handRxDeg);
        if (h.minFingerY > targetFingerY) {
          aLo = aMid;
        } else {
          aHi = aMid;
        }
      }
      armRxDeg = (aLo + aHi) * 0.5;
    }
  }

  // Restore original bind-pose transforms cleanly
  hipsFrame.node.position.copy(savedHipsPos);
  for (const [node, origQ] of savedQuats) {
    node.quaternion.copy(origQ);
  }
  rootObj.updateMatrixWorld(true);

  return { armRxDeg, foreArmRxDeg, handRxDeg };
}

export function buildSittingIdleLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
  seatedLegs: { hipsOffset: { x: number; y: number; z: number }; bones: PoseMap },
): THREE.AnimationClip {
  const si = profile.sittingIdle;
  const a = profile.arms;
  const fem = profile.archetype === 'female';
  const wsCal = computeSittingWorkstationCalibration(frames, profile, seatedLegs);
  const armRx = wsCal.armRxDeg;
  const foreArmRx = wsCal.foreArmRxDeg;
  const handRx = wsCal.handRxDeg;
  return sampleClip('Sitting_Idle_Loop', profile.durations.sittingIdle, 24, frames, (phase) => {
    const tau = phase * PI2;

    if (si.mode === 'sketch') {
      const breath = sin(tau * 2);
      const sketchX = sin(tau * 3);
      const sketchZ = cos(tau * 2 + 0.4);
      const dialTap = sin(tau * 2 - 0.6);
      const headScan = sin(tau) * 0.72 + sin(tau * 2 + 0.5) * 0.28;
      const headLookDown = sin(tau * 2) * 0.5 + 0.5;

      return {
        hipsOffset: seatedLegs.hipsOffset,
        bones: {
          ...seatedLegs.bones,
          [B_SPINE]: d(3.5 - breath * 0.8 + headLookDown * 0.9, sketchX * 1.4),
          [B_SPINE1]: d(3 - breath + headLookDown * 0.8, sketchX * 1.2),
          [B_SPINE2]: d(2.2 - breath * 1.1, headScan * 1.4),
          [B_NECK]: d(3.8 + headLookDown * 3.8 + breath * 0.5, headScan * 5.2, headScan * 1.4),
          [B_HEAD]: d(4.2 + headLookDown * 4.6 - breath * 0.5, headScan * 7.4, headScan * 1.8),
          [B_L_SH]: d(0, 0, -1.5 + breath * 1.2 + dialTap * 0.8),
          [B_R_SH]: d(0, 0, 1.5 - breath * 1.2 - sketchX * 1.1),
          [B_L_ARM]: d(armRx + dialTap * 2.2, si.armRy + dialTap * 1.6, si.armRz),
          [B_R_ARM]: d(armRx - 2 + sketchZ * 3.8, -si.armRy + 2 + sketchX * 4.5, -si.armRz),
          [B_L_FORE]: d(foreArmRx + dialTap * 4.2, si.foreArmRy + dialTap * 2.2, si.foreArmRz, si.foreArmTwistY),
          [B_R_FORE]: d(foreArmRx + 2 + sketchZ * 6.5, -si.foreArmRy + 2 + sketchX * 7.2, -si.foreArmRz, -si.foreArmTwistY + 6 + sketchX * 8),
          [B_L_HAND]: d(handRx + dialTap * 4.5),
          [B_R_HAND]: d(handRx + 2 + sketchZ * 7.5, sketchX * 8.5),
        },
      };
    }

    const breath = sin(tau);
    const headScan = sin(tau);

    if (si.mode === 'relaxed') {
      return {
        hipsOffset: seatedLegs.hipsOffset,
        bones: {
          ...seatedLegs.bones,
          [B_SPINE]: d(3.6 - breath * 0.4),
          [B_SPINE1]: d(2.8 - breath * 0.6),
          [B_SPINE2]: d(2 - breath * 0.6),
          [B_NECK]: d(2.9 + breath * 0.4, headScan * 2.6, headScan * 0.3),
          [B_HEAD]: d(3.4 - breath * 0.5, headScan * 3.4, headScan * 0.4),
          [B_L_SH]: d(0, 0, a.shoulderRz * 0.8 + breath * 0.7),
          [B_R_SH]: d(0, 0, -a.shoulderRz * 0.8 - breath * 0.7),
          [B_L_ARM]: d(armRx + breath * 0.6, si.armRy, si.armRz),
          [B_R_ARM]: d(armRx + breath * 0.6, -si.armRy, -si.armRz),
          [B_L_FORE]: d(foreArmRx - breath, si.foreArmRy, si.foreArmRz, si.foreArmTwistY),
          [B_R_FORE]: d(foreArmRx - breath, -si.foreArmRy, -si.foreArmRz, -si.foreArmTwistY),
          [B_L_HAND]: d(handRx + breath * 0.8),
          [B_R_HAND]: d(handRx + breath * 0.8),
        },
      };
    }

    const freq = si.typingFreq ?? 6;
    const typeL = sin(tau * freq);
    const typeR = sin(tau * freq + (si.typeRPhase ?? 1.85));
    const lookUp = si.lookUpMode ? pow(max(0, sin(tau - 0.78)), 2) : 0;
    const lookNeckScale = si.lookUpMode === 'wall' ? 6.5 : 3.8;
    const lookHeadScale = si.lookUpMode === 'wall' ? 7.8 : 4.5;

    return {
      hipsOffset: seatedLegs.hipsOffset,
      bones: {
        ...seatedLegs.bones,
        [B_SPINE]: d((fem ? 3 : 3.6) - breath * 0.4 - lookUp * 0.85),
        [B_SPINE1]: d((fem ? 2.5 : 2.8) - breath * 0.55 - lookUp * 0.85),
        [B_SPINE2]: d(2 - breath * 0.6 - lookUp * 0.65),
        [B_NECK]: d((fem ? 3.5 : 2.9) - lookUp * lookNeckScale + breath * 0.4, headScan * 2.6, headScan * 0.32),
        [B_HEAD]: d((fem ? 4 : 3.4) - lookUp * lookHeadScale - breath * 0.48, headScan * (fem ? 3.6 : 3.4), headScan * 0.42),
        [B_L_SH]: d(0, 0, a.shoulderRz * 0.85 + breath * 0.6),
        [B_R_SH]: d(0, 0, -a.shoulderRz * 0.85 - breath * 0.6),
        [B_L_ARM]: d(armRx + typeL * 0.8, si.armRy, si.armRz),
        [B_R_ARM]: d(armRx + typeR * 0.8, -si.armRy, -si.armRz),
        [B_L_FORE]: d(foreArmRx + typeL * 2.2, si.foreArmRy, si.foreArmRz, si.foreArmTwistY),
        [B_R_FORE]: d(foreArmRx + typeR * 2.2, -si.foreArmRy, -si.foreArmRz, -si.foreArmTwistY),
        [B_L_HAND]: d(handRx + typeL * 2.8),
        [B_R_HAND]: d(handRx + typeR * 2.8),
      },
    };
  });
}

export function buildSittingTalkingLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
  seatedLegs: { hipsOffset: { x: number; y: number; z: number }; bones: PoseMap },
  relaxedCalibration?: SittingRelaxedArmCalibration,
): THREE.AnimationClip {
  const fem = profile.archetype === 'female';
  const a = profile.arms;
  const ex = profile.expressive;
  const cal = relaxedCalibration ?? computeSittingRelaxedCalibration(frames, seatedLegs);
  const rawArmRx = ex.sitTalkArmRx ?? -14;
  const rawArmRz = ex.sitTalkArmRz ?? a.armRz - 3;
  const rawForeRx = ex.sitTalkForeArmRx ?? (fem ? -28 : -26);
  // Keep resting hands cleanly above the calibrated thigh-surface baseline during non-gesturing beats,
  // compensating for Sitting_Talking_Loop's +5.7° forward spine lean vs Sitting_Relaxed_Loop's -3.5° recline.
  const armRx = Math.min(rawArmRx, cal.armRxDeg - 5);
  const leftArmRz = Math.max(rawArmRz, cal.leftArmRzDeg + 1.5);
  const rightArmRz = Math.min(-rawArmRz, cal.rightArmRzDeg - 1.5);
  const foreRx = Math.min(rawForeRx, cal.foreArmRxDeg - 11);
  const foreRy = ex.sitTalkForeArmRy ?? -24;
  const foreRz = ex.sitTalkForeArmRz ?? (fem ? -14 : -11.5);
  const baseHandRx = Math.min(-6, cal.handRxDeg - 4);
  const armLeftAmp = (fem ? 15 : 14.5) * ex.gestureScale;
  const armRightAmp = ex.sitTalkRightArmAmp ?? (fem ? 18 : 16) * ex.gestureScale;
  return sampleClip(
    'Sitting_Talking_Loop',
    profile.durations.sittingTalking,
    24,
    frames,
    (phase) => {
      const tau = phase * PI2;
      const breath = sin(tau);
      const gRight = max(0, sin(tau));
      const gLeft = max(0, sin(tau - PI * (ex.waveOsc ? 0.9 : fem ? 0.8 : 0.85)));
      const waveOsc = ex.waveOsc ? sin(tau * 4) * gRight : 0;
      const nod = sin(tau * 2 + (ex.waveOsc ? 0.2 : 0));
      const sinT = sin(tau + 0.3);
      const cosT = cos(tau);

      return {
        hipsOffset: seatedLegs.hipsOffset,
        bones: {
          ...seatedLegs.bones,
          [B_SPINE]: d(2.5 - breath * 0.4, gRight * 2.3 - gLeft * 1.9),
          [B_SPINE1]: d(1.9 - breath * 0.55, gRight * 2.1 - gLeft * 1.7),
          [B_SPINE2]: d(1.3 - breath * 0.6, gRight * 1.7 - gLeft * 1.3),
          [B_NECK]: d(1.8 + nod * 2.2, sinT * 4, cosT * 1.6),
          [B_HEAD]: d(1.2 + nod * 2.8, sinT * 4.6, cosT * 2),
          [B_L_SH]: d(0, 0, a.shoulderRz * 0.8 + gLeft * 2.5),
          [B_R_SH]: d(0, 0, -a.shoulderRz * 0.8 - gRight * 2.8),
          [B_L_ARM]: d(armRx - gLeft * armLeftAmp, (fem ? -6 : -5.5) - gLeft * (fem ? 8 : 6.5), leftArmRz),
          [B_R_ARM]: d(armRx - gRight * armRightAmp, (fem ? 6 : 5.5) + gRight * (fem ? 10 : 8.5), rightArmRz - gRight * (ex.sitTalkRightArmRzLift ?? 0)),
          [B_L_FORE]: d(foreRx - gLeft * (ex.waveOsc ? 28 : fem ? 36 : 35), foreRy - gLeft * 9.5, foreRz, (fem ? 82 : 80) - gLeft * (fem ? 48 : 39)),
          [B_R_FORE]: d(foreRx - gRight * (fem ? 40 : 37), -foreRy + gRight * 11, -foreRz + waveOsc * 8, (fem ? -82 : -80) + gRight * (ex.waveOsc ? 58 : fem ? 52 : 43)),
          [B_L_HAND]: d(baseHandRx - gLeft * 6),
          [B_R_HAND]: d(baseHandRx - gRight * 7.5, 0, ex.waveOsc ? 4 + waveOsc * 10 : 0),
        },
      };
    },
  );
}

export function buildInteractClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
): THREE.AnimationClip {
  const fem = profile.archetype === 'female';
  const a = profile.arms;
  const ex = profile.expressive;
  const neckRx = ex.interactNeckRx ?? (fem ? 3.5 : 2.8);
  const headRx = ex.interactHeadRx ?? (fem ? 5 : 4.2);
  const armRxAmp = ex.interactArmRxAmp ?? (fem ? 36 : 32);
  const armRzLift = ex.interactArmRzLift ?? (fem ? 4 : 3.2);
  const foreRxAmp = ex.interactForeArmRxAmp ?? (fem ? 32 : 27);
  return sampleClip(
    'Interact',
    profile.durations.interact,
    profile.durations.interactSamples ?? 20,
    frames,
    (phase) => {
      const env = sin(phase * PI);
      const smoothEnv = env * env;
      const wave = ex.waveOsc ? sin(phase * PI * 4) * smoothEnv : 0;
      const legs = evalStandingLegs(profile, smoothEnv * (fem ? 0.4 : 0.28));

      return {
        hipsOffset: legs.hipsOffset,
        bones: {
          ...legs.bones,
          [B_SPINE]: d(2.7 * smoothEnv, 3.2 * smoothEnv),
          [B_SPINE1]: d(2.2 * smoothEnv, 2.6 * smoothEnv),
          [B_SPINE2]: d(1.6 * smoothEnv),
          [B_NECK]: d(neckRx * smoothEnv),
          [B_HEAD]: d(headRx * smoothEnv, 0, (fem ? -2.5 : -1.1) * smoothEnv),
          [B_L_SH]: d(0, 0, a.shoulderRz),
          [B_R_SH]: d(0, 0, -a.shoulderRz - 3.5 * smoothEnv),
          [B_L_ARM]: d(a.armRx - 3 * smoothEnv, a.armRy, a.armRz),
          [B_L_FORE]: d(a.foreArmRx - 6.5 * smoothEnv, 0, a.foreArmRz, 65),
          [B_L_HAND]: d(a.handRx, 0, a.handRz),
          [B_R_ARM]: d(a.armRx - armRxAmp * smoothEnv, -a.armRy + (fem ? 14 : 8.5) * smoothEnv, -a.armRz - armRzLift * smoothEnv),
          [B_R_FORE]: d(a.foreArmRx - foreRxAmp * smoothEnv, (fem ? 18 : 10.5) * smoothEnv, -a.foreArmRz + wave * 9, -65 + (fem ? 62 : 42) * smoothEnv),
          [B_R_HAND]: d(a.handRx - (fem ? 12 : 8.5) * smoothEnv, 0, -a.handRz + wave * 12),
        },
      };
    },
  );
}

export function buildDanceLoopClip(
  frames: Map<string, BoneRestFrame>,
  profile: RoleAnimationProfile,
): THREE.AnimationClip {
  const isClap = profile.archetype === 'female';
  const a = profile.arms;
  const sl = profile.standingLegs;
  const ex = profile.expressive;
  const e = ex.danceEnergy;
  const armRz = a.armRz + (isClap ? 1 : 2);
  const upLegRz = profile.walk.upLegRz ?? (sl.weightLeg === 'left' ? sl.primaryUpLegRz : sl.softUpLegRz);
  const footRz = profile.walk.footRz ?? (sl.weightLeg === 'left' ? sl.primaryFootRz : sl.softFootRz);
  const foreRx = ex.danceForeArmRx ?? (isClap ? -56 : -50);
  const foreRy = ex.danceForeArmRy ?? (isClap ? -32 : -20);
  const foreRz = ex.danceForeArmRz ?? (isClap ? -12 : -6.2);

  return sampleClip('Dance_Loop', profile.durations.dance, 24, frames, (phase) => {
    const tau = phase * PI2;
    const sway = sin(tau);
    const bounce = abs(sin(tau * 2));
    const beat = pow(max(0, cos(tau * 2)), isClap ? 3 : 2.5);
    const legSway = isClap ? 1.3 : 0.9;

    return {
      hipsOffset: { x: sway * (isClap ? 0.022 : 0.015), y: (isClap ? 0.003 : 0.004) - bounce * (isClap ? 0.006 : 0.005), z: 0 },
      bones: {
        [B_HIPS]: d(0, sway * (isClap ? 6 : 4.2), sway * (isClap ? 3.5 : 1.9)),
        [B_L_UPLEG]: d(-2.8 - bounce * 4.5 * e, 0, upLegRz - sway * legSway),
        [B_R_UPLEG]: d(-2.8 - bounce * 4.5 * e, 0, -upLegRz - sway * legSway),
        [B_L_LEG]: d(4.8 + bounce * 8.5 * e),
        [B_R_LEG]: d(4.8 + bounce * 8.5 * e),
        [B_L_FOOT]: d(-2 - bounce * 4 * e, 0, footRz),
        [B_R_FOOT]: d(-2 - bounce * 4 * e, 0, -footRz),
        [B_SPINE]: d(-0.8 + bounce * 1.3 * e, -sway * (isClap ? 2.8 : 2.2), -sway * (isClap ? 1.8 : 1.1)),
        [B_SPINE1]: d(0, -sway * (isClap ? 2.3 : 1.8), -sway * (isClap ? 1.4 : 0.9)),
        [B_SPINE2]: d(0, -sway * (isClap ? 1.8 : 1.5)),
        [B_NECK]: d(bounce * 2.3 * e, 0, sway * (isClap ? 1.8 : 1.2)),
        [B_HEAD]: d(-0.6 + bounce * 3.4 * e, sway * (isClap ? 3.8 : 2.9), sway * (isClap ? 3.1 : 1.9)),
        [B_L_SH]: d(0, 0, a.shoulderRz * 0.75 + bounce * 1.9 * e),
        [B_R_SH]: d(0, 0, -a.shoulderRz * 0.75 - bounce * 1.9 * e),
        [B_L_ARM]: d((isClap ? -16 : -14.5) - beat * (isClap ? 6 : 9.5) * e, (isClap ? -10 : -7) - beat * (isClap ? 9 : 7.5) * e, armRz),
        [B_R_ARM]: d((isClap ? -16 : -16.5) - beat * (isClap ? 6 : 11) * e, (isClap ? 10 : 7) + beat * (isClap ? 9 : 7.5) * e, -armRz),
        [B_L_FORE]: d(foreRx - beat * (isClap ? 10 : 13) * e, foreRy - beat * (isClap ? 20 : 13.5) * e, foreRz, isClap ? 58 : 52),
        [B_R_FORE]: d((isClap ? foreRx : foreRx - 2) - beat * (isClap ? 10 : 14.5) * e, -foreRy + beat * (isClap ? 20 : 13.5) * e, -foreRz, isClap ? -58 : -52),
        [B_L_HAND]: d(isClap ? -4 : -3),
        [B_R_HAND]: d(isClap ? -4 : -3),
      },
    };
  });
}

/**
 * Builds the complete 10-clip Mixamo procedural animation suite for any of the 11 flagship
 * roles directly from its declarative `RoleAnimationProfile` and bind-pose skeleton (`targetRoot`).
 */
export function buildRoleCustomClips(
  role: FlagshipAnimRole,
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const profile = ROLE_ANIMATION_PROFILES[role];
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();
  const seatedLegs = buildProfileSeatedLegs(profile);

  const walkClip = buildWalkLoopClip(frames, profile);
  const walkAlias: OfficeAnimClipName =
    profile.primaryWalkClip === 'Walk_Formal_Loop' ? 'Walk_Loop' : 'Walk_Formal_Loop';

  const relaxedCalibration = computeSittingRelaxedCalibration(frames, seatedLegs);

  clips.set('Idle_Loop', buildIdleLoopClip(frames, profile));
  clips.set('Idle_Talking_Loop', buildIdleTalkingLoopClip(frames, profile));
  setClipWithAlias(clips, profile.primaryWalkClip, walkClip, walkAlias);
  clips.set('Sitting_Idle_Loop', buildSittingIdleLoopClip(frames, profile, seatedLegs));
  clips.set(
    'Sitting_Talking_Loop',
    buildSittingTalkingLoopClip(frames, profile, seatedLegs, relaxedCalibration),
  );
  clips.set(
    'Sitting_Relaxed_Loop',
    buildSittingRelaxedLoopClip(frames, seatedLegs, 5.4, 24, relaxedCalibration),
  );
  if (profile.archetype === 'female') {
    const crossedLegs = buildFemaleCrossedSeatedLegs(profile);
    clips.set('Sitting_Crossed_Loop', buildSittingCrossedLoopClip(frames, crossedLegs));
  }
  clips.set('Sitting_Stretch_Loop', buildSittingStretchLoopClip(frames, seatedLegs));
  clips.set('Interact', buildInteractClip(frames, profile));
  clips.set('Dance_Loop', buildDanceLoopClip(frames, profile));

  return clips;
}
