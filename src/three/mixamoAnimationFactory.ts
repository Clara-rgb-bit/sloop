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

/**
 * Builds a shared procedural `Sitting_Relaxed_Loop` clip for non-workstation lounge seating
 * (velvet sofa & lounge accent chair). Preserves each character's calibrated seated lower-body
 * leg & hip pose while resting arms and hands naturally in the lap with calm breathing and a
 * slow ambient head glance — zero keyboard-typing oscillation.
 */
export function buildSittingRelaxedLoopClip(
  frames: Map<string, BoneRestFrame>,
  seatedLegs: {
    hipsOffset: { x: number; y: number; z: number };
    bones: PoseMap;
  },
  duration = 4.6,
  sampleCount = 24,
): THREE.AnimationClip {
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
        mixamorigLeftShoulder: { rz: (-1.8 + breath * 0.7) * DEG },
        mixamorigRightShoulder: { rz: (1.8 - breath * 0.7) * DEG },
        // Arms dropped comfortably along torso with forearms & hands resting calmly on lap/thighs
        mixamorigLeftArm: {
          rx: (-9.0 + breath * 0.5) * DEG,
          ry: -6.0 * DEG,
          rz: (-24.5 + breath * 0.4) * DEG,
        },
        mixamorigRightArm: {
          rx: (-9.0 + breath * 0.5) * DEG,
          ry: 6.0 * DEG,
          rz: (24.5 - breath * 0.4) * DEG,
        },
        mixamorigLeftForeArm: {
          rx: (-32.0 + breath * 0.6) * DEG,
          ry: -20.0 * DEG,
          rz: -6.0 * DEG,
          twistY: 96 * DEG,
        },
        mixamorigRightForeArm: {
          rx: (-32.0 + breath * 0.6) * DEG,
          ry: 20.0 * DEG,
          rz: 6.0 * DEG,
          twistY: -96 * DEG,
        },
        mixamorigLeftHand: { rx: 3.0 * DEG, rz: -2.0 * DEG },
        mixamorigRightHand: { rx: 3.0 * DEG, rz: 2.0 * DEG },
      },
    };
  });
}
