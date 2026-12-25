import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';

export const DEG = Math.PI / 180;
export const LOCAL_Y = new THREE.Vector3(0, 1, 0);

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

  if (Math.abs(twistY) > 1e-6) {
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
  const hipsFrame = frames.get('mixamorigHips');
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
    const theta = phase * Math.PI * 2;
    const rawEnv = 0.5 - 0.5 * Math.cos(theta); // 0 -> 1 -> 0 periodic smooth envelope
    // Smooth cubic ease for an unhurried peak hold without snapping
    const stretchW = rawEnv * rawEnv * (3 - 2 * rawEnv);
    const breath = Math.sin(theta);
    const gentleRoll = Math.sin(theta * 2) * stretchW;

    return {
      hipsOffset: {
        x: seatedLegs.hipsOffset.x,
        y: seatedLegs.hipsOffset.y + stretchW * 0.008,
        z: seatedLegs.hipsOffset.z,
      },
      bones: {
        ...seatedLegs.bones,
        mixamorigSpine: {
          rx: (2.0 - 5.0 * stretchW) * DEG,
          rz: gentleRoll * 1.4 * DEG,
        },
        mixamorigSpine1: {
          rx: (1.5 - 5.5 * stretchW) * DEG,
          rz: gentleRoll * 1.6 * DEG,
        },
        mixamorigSpine2: {
          rx: (1.0 - 4.5 * stretchW) * DEG,
          ry: Math.sin(theta) * 2.5 * DEG * stretchW,
        },
        mixamorigNeck: {
          rx: (2.0 - 6.0 * stretchW) * DEG,
          rz: gentleRoll * 2.5 * DEG,
        },
        mixamorigHead: {
          rx: (2.0 - 8.0 * stretchW) * DEG,
          ry: Math.sin(theta) * 4.5 * DEG * stretchW,
          rz: gentleRoll * 4.0 * DEG,
        },
        mixamorigLeftShoulder: {
          rx: (-3.0 * stretchW) * DEG,
          rz: (-1.5 + 8.5 * stretchW + breath * 0.8) * DEG,
        },
        mixamorigRightShoulder: {
          rx: (-3.0 * stretchW) * DEG,
          rz: (1.5 - 8.5 * stretchW - breath * 0.8) * DEG,
        },
        // Arms sweep cleanly forward and upward from relaxed seated sides (no torso or backrest clipping)
        mixamorigLeftArm: {
          rx: (-14.0 - 56.0 * stretchW) * DEG,
          ry: (-6.0 - 8.0 * stretchW) * DEG,
          rz: (-22.0 + 36.0 * stretchW) * DEG,
        },
        mixamorigRightArm: {
          rx: (-14.0 - 56.0 * stretchW) * DEG,
          ry: (6.0 + 8.0 * stretchW) * DEG,
          rz: (22.0 - 36.0 * stretchW) * DEG,
        },
        mixamorigLeftForeArm: {
          rx: (-38.0 - 24.0 * stretchW) * DEG,
          rz: (-8.0 + 12.0 * stretchW) * DEG,
          twistY: (56.0 - 24.0 * stretchW) * DEG,
        },
        mixamorigRightForeArm: {
          rx: (-38.0 - 24.0 * stretchW) * DEG,
          rz: (8.0 - 12.0 * stretchW) * DEG,
          twistY: (-56.0 + 24.0 * stretchW) * DEG,
        },
        mixamorigLeftHand: {
          rx: (4.0 - 10.0 * stretchW) * DEG,
          rz: (-3.0 + 5.0 * stretchW) * DEG,
        },
        mixamorigRightHand: {
          rx: (4.0 - 10.0 * stretchW) * DEG,
          rz: (3.0 - 5.0 * stretchW) * DEG,
        },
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
  armRxDeg: -10.5,
  armRyDeg: -4.0,
  leftArmRzDeg: -27.5,
  rightArmRzDeg: 27.5,
  foreArmRxDeg: -16.0,
  foreArmRyDeg: -18.0,
  leftForeArmRzDeg: -11.0,
  rightForeArmRzDeg: 11.0,
  foreArmTwistDeg: 96.0,
  handRxDeg: 4.0,
  handRzDeg: -2.5,
};

function clampNumber(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Measures each Mixamo rig's actual bind-pose A-pose upper-arm angle, forearm outward flare,
 * and shoulder-to-hip vertical geometry directly from `frames` so `Sitting_Relaxed_Loop`
 * drops every character's arms cleanly along their torso and rests both hands naturally on
 * their thighs/lap (zero mid-air floating, zero thigh/torso/sofa clipping).
 */
export function computeSittingRelaxedCalibration(
  frames: Map<string, BoneRestFrame>,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
): SittingRelaxedArmCalibration {
  const lArm = frames.get('mixamorigLeftArm')?.node;
  const lFore = frames.get('mixamorigLeftForeArm')?.node;
  const lHand = frames.get('mixamorigLeftHand')?.node;
  const rArm = frames.get('mixamorigRightArm')?.node;
  const rFore = frames.get('mixamorigRightForeArm')?.node;
  const rHand = frames.get('mixamorigRightHand')?.node;
  const lUpLeg = frames.get('mixamorigLeftUpLeg')?.node;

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

  // Drop upper arms close to sides (~4.5 deg outward clearance to avoid ribcage clipping)
  const targetArmSideClearanceDeg = 4.5;
  const leftArmRzDeg = -clampNumber(bindArmDegL - targetArmSideClearanceDeg, 18.0, 39.0);
  const rightArmRzDeg = clampNumber(bindArmDegR - targetArmSideClearanceDeg, 18.0, 39.0);

  // Compensate forearm bind-pose outward flare so forearms angle inward directly over mid-thigh
  const foreFlareL = bindForeDegL - bindArmDegL;
  const foreFlareR = bindForeDegR - bindArmDegR;
  const leftForeArmRzDeg = -clampNumber(foreFlareL + 8.5, 8.0, 24.0);
  const rightForeArmRzDeg = clampNumber(foreFlareR + 8.5, 8.0, 24.0);

  // Inward yaw brings hands neatly centered over each thigh without crossing centerline
  const shoulderHalfW = Math.abs(pLA.x - pRA.x) * 0.5;
  const foreArmRyDeg = -clampNumber(20.0 + (shoulderHalfW - 0.13) * 110.0, 16.0, 32.0);
  const armRyDeg = -6.0;
  let armRxDeg = -13.0;
  let foreArmRxDeg = -14.0;

  // Exact 1-time FK calibration (runs once at clip-build time, restores all bone transforms):
  // adjusts forearm flexion (and gently eases upper-arm forward pitch if needed) so the wrist
  // rests flush on the top surface of the seated mid-thigh (~0.082 m above thigh bone centerline).
  const lLegNode = frames.get('mixamorigLeftLeg')?.node;
  const hipsFrame = frames.get('mixamorigHips');
  if (lUpLeg && lLegNode && hipsFrame) {
    const tempBones = [
      'mixamorigHips',
      'mixamorigLeftUpLeg',
      'mixamorigLeftLeg',
      'mixamorigSpine',
      'mixamorigSpine1',
      'mixamorigSpine2',
      'mixamorigLeftShoulder',
      'mixamorigLeftArm',
      'mixamorigLeftForeArm',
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
    applyStatic('mixamorigHips', seatedLegs.bones.mixamorigHips);
    applyStatic('mixamorigLeftUpLeg', seatedLegs.bones.mixamorigLeftUpLeg);
    applyStatic('mixamorigLeftLeg', seatedLegs.bones.mixamorigLeftLeg);
    applyStatic('mixamorigSpine', { rx: -1.5 * DEG });
    applyStatic('mixamorigSpine1', { rx: -1.2 * DEG });
    applyStatic('mixamorigSpine2', { rx: -0.8 * DEG });
    applyStatic('mixamorigLeftShoulder', { rz: -1.8 * DEG });

    const rootObj = hipsFrame.node.parent ?? hipsFrame.node;
    const tmpHip = new THREE.Vector3();
    const tmpKnee = new THREE.Vector3();
    const tmpHand = new THREE.Vector3();
    const tmpAb = new THREE.Vector3();
    const tmpClosest = new THREE.Vector3();

    const evalHandAboveThigh = (testArmRxDeg: number, testForeRxDeg: number): number => {
      applyStatic('mixamorigLeftArm', {
        rx: testArmRxDeg * DEG,
        ry: armRyDeg * DEG,
        rz: leftArmRzDeg * DEG,
      });
      applyStatic('mixamorigLeftForeArm', {
        rx: testForeRxDeg * DEG,
        ry: foreArmRyDeg * DEG,
        rz: leftForeArmRzDeg * DEG,
        twistY: 96.0 * DEG,
      });
      rootObj.updateMatrixWorld(true);
      lUpLeg.getWorldPosition(tmpHip);
      lLegNode.getWorldPosition(tmpKnee);
      lHand.getWorldPosition(tmpHand);
      tmpAb.subVectors(tmpKnee, tmpHip);
      const lenSq = tmpAb.lengthSq();
      const t =
        lenSq > 1e-6
          ? clampNumber(tmpHand.clone().sub(tmpHip).dot(tmpAb) / lenSq, 0, 1)
          : 0.5;
      tmpClosest.copy(tmpHip).addScaledVector(tmpAb, t);
      return tmpHand.y - tmpClosest.y;
    };

    const targetHandAboveThighM = 0.082;
    // Lowering foreRx (more positive) lowers handY; raising foreRx (more negative) raises handY
    let lo = -36.0; // higher hand
    let hi = 14.0; // lower hand
    for (let iter = 0; iter < 8; iter++) {
      const mid = (lo + hi) * 0.5;
      const dY = evalHandAboveThigh(armRxDeg, mid);
      if (dY > targetHandAboveThighM) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    foreArmRxDeg = (lo + hi) * 0.5;

    // If hand is still slightly high on long-torso rigs (e.g. pm/a11y), relax armRx slightly
    if (evalHandAboveThigh(armRxDeg, foreArmRxDeg) > targetHandAboveThighM + 0.025) {
      let aLo = -13.0;
      let aHi = -4.0;
      for (let iter = 0; iter < 6; iter++) {
        const aMid = (aLo + aHi) * 0.5;
        const dY = evalHandAboveThigh(aMid, foreArmRxDeg);
        if (dY > targetHandAboveThighM) {
          aLo = aMid;
        } else {
          aHi = aMid;
        }
      }
      armRxDeg = (aLo + aHi) * 0.5;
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
    foreArmTwistDeg: 96.0,
    handRxDeg: 4.0,
    handRzDeg: -2.5,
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
  duration = 4.6,
  sampleCount = 24,
  calibrationOverride?: Partial<SittingRelaxedArmCalibration>,
): THREE.AnimationClip {
  const baseCal = computeSittingRelaxedCalibration(frames, seatedLegs);
  const cal: SittingRelaxedArmCalibration = calibrationOverride
    ? { ...baseCal, ...calibrationOverride }
    : baseCal;

  return sampleClip('Sitting_Relaxed_Loop', duration, sampleCount, frames, (phase) => {
    const tau = phase * Math.PI * 2;
    const breath = Math.sin(tau);
    const gentleLook = Math.sin(tau);

    return {
      hipsOffset: seatedLegs.hipsOffset,
      bones: {
        ...seatedLegs.bones,
        // Relaxed slightly reclined lounge torso with calm breathing
        mixamorigSpine: { rx: (-1.5 - breath * 0.45) * DEG },
        mixamorigSpine1: { rx: (-1.2 - breath * 0.55) * DEG },
        mixamorigSpine2: { rx: (-0.8 - breath * 0.6) * DEG },
        mixamorigNeck: {
          rx: (1.2 + breath * 0.35) * DEG,
          ry: gentleLook * 3.0 * DEG,
          rz: gentleLook * 0.6 * DEG,
        },
        mixamorigHead: {
          rx: (1.5 - breath * 0.4) * DEG,
          ry: gentleLook * 4.2 * DEG,
          rz: gentleLook * 0.9 * DEG,
        },
        mixamorigLeftShoulder: { rz: (-1.8 + breath * 0.6) * DEG },
        mixamorigRightShoulder: { rz: (1.8 - breath * 0.6) * DEG },
        // Per-rig calibrated arms dropped comfortably along torso with hands resting on thighs/lap
        mixamorigLeftArm: {
          rx: (cal.armRxDeg + breath * 0.45) * DEG,
          ry: cal.armRyDeg * DEG,
          rz: (cal.leftArmRzDeg + breath * 0.35) * DEG,
        },
        mixamorigRightArm: {
          rx: (cal.armRxDeg + breath * 0.45) * DEG,
          ry: -cal.armRyDeg * DEG,
          rz: (cal.rightArmRzDeg - breath * 0.35) * DEG,
        },
        mixamorigLeftForeArm: {
          rx: (cal.foreArmRxDeg + breath * 0.5) * DEG,
          ry: cal.foreArmRyDeg * DEG,
          rz: cal.leftForeArmRzDeg * DEG,
          twistY: cal.foreArmTwistDeg * DEG,
        },
        mixamorigRightForeArm: {
          rx: (cal.foreArmRxDeg + breath * 0.5) * DEG,
          ry: -cal.foreArmRyDeg * DEG,
          rz: cal.rightForeArmRzDeg * DEG,
          twistY: -cal.foreArmTwistDeg * DEG,
        },
        mixamorigLeftHand: { rx: cal.handRxDeg * DEG, rz: cal.handRzDeg * DEG },
        mixamorigRightHand: { rx: cal.handRxDeg * DEG, rz: -cal.handRzDeg * DEG },
      },
    };
  });
}
