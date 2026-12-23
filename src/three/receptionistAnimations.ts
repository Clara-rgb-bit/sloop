import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';

/**
 * Calibrated reference ground speed (m/s) for the Receptionist (`sec`, 前台小姐姐)'s
 * custom `Walk_Formal_Loop` on her 1.67 m Mixamo skeleton (`LeftFoot` Y ≈ 0.056 m,
 * `mixamorigHips` Y ≈ 0.994 m).
 *
 * Calibrated from forward-kinematics foot travel on `public/models/characters/receptionist.glb`
 * with a compact, graceful stride suited to her fitted black pencil skirt and strappy heels.
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / RECEPTIONIST_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` and `BREAK_WALK_SPEED` 1:1 with zero foot sliding.
 */
export const RECEPTIONIST_REF_WALK_SPEED = 0.92;

const DEG = Math.PI / 180;
const LOCAL_Y = new THREE.Vector3(0, 1, 0);

interface BoneRestFrame {
  node: THREE.Object3D;
  restLocalPos: THREE.Vector3;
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
interface BonePoseDelta {
  rx?: number;
  ry?: number;
  rz?: number;
  twistY?: number;
}

type PoseMap = Record<string, BonePoseDelta>;

interface PoseSample {
  /** World-space hip translation offset in meters relative to bind pose */
  hipsOffset?: { x?: number; y?: number; z?: number };
  bones: PoseMap;
}

function buildBoneLookup(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const map = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (!obj.name) return;
    map.set(obj.name, obj);
    map.set(THREE.PropertyBinding.sanitizeNodeName(obj.name), obj);
    if (obj.name.includes(':')) {
      map.set(obj.name.replace(/:/g, ''), obj);
    }
  });
  return map;
}

function captureRestFrames(
  targetRoot: THREE.Object3D,
  boneNames: string[],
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

    frames.set(name, {
      node,
      restLocalPos: node.position.clone(),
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
function computeLocalQuat(frame: BoneRestFrame, delta: BonePoseDelta | undefined): THREE.Quaternion {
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
function sampleClip(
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
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    let prevW = 1;

    for (let i = 0; i <= sampleCount; i++) {
      const q = computeLocalQuat(frame, samples[i].bones[boneName]);
      if (i > 0) {
        const dot = prevX * q.x + prevY * q.y + prevZ * q.z + prevW * q.w;
        if (dot < 0) {
          q.set(-q.x, -q.y, -q.z, -q.w);
        }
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

const RECEPTIONIST_ANIMATED_BONES = [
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
 * Relaxed feminine arms-at-sides baseline for the Receptionist:
 * Her bind-pose upper arms sit at ~36.2° from vertical. Dropping ~27.5° lowers her arms
 * cleanly alongside her off-shoulder cream top and black pencil skirt with zero clipping,
 * soft natural elbow bend, and gently pronated forearms.
 */
function gracefulReceptionArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.8 + breath * 1.0) * DEG },
    mixamorigRightShoulder: { rz: (1.8 - breath * 1.0) * DEG },
    mixamorigLeftArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: -4 * DEG,
      rz: (-27.5 + breath * 0.6) * DEG,
    },
    mixamorigRightArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: 4 * DEG,
      rz: (27.5 - breath * 0.6) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-13 - breath * 0.9) * DEG,
      rz: -9 * DEG,
      twistY: 66 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-13 - breath * 0.9) * DEG,
      rz: 9 * DEG,
      twistY: -66 * DEG,
    },
    mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
    mixamorigRightHand: { rx: 3 * DEG, rz: 4 * DEG },
  };
}

/**
 * Graceful, poised narrow feminine standing stance for the Receptionist in strappy heels:
 * Her bind-pose ankle separation is 0.133 m (`LeftFoot` Y ≈ 0.056 m). Slight asymmetric
 * weight shift keeps her stance warm and welcoming with heels grounded cleanly at y = 0.
 */
function welcomingStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: -0.007 + sway * 0.005,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: -2.0 * DEG + sway * 1.1 * DEG,
        rz: (1.5 + sway * 0.6) * DEG,
      },
      // Right leg bears primary weight (straight, poised)
      mixamorigRightUpLeg: {
        rx: 0.4 * DEG,
        ry: -3.0 * DEG,
        rz: (0.8 - sway * 0.4) * DEG,
      },
      mixamorigRightLeg: { rx: 1.2 * DEG },
      mixamorigRightFoot: { rx: -1.6 * DEG, rz: -0.8 * DEG },
      mixamorigRightToeBase: { rx: 0 },
      // Left leg slightly softened near centerline
      mixamorigLeftUpLeg: {
        rx: -4.0 * DEG,
        ry: 4.0 * DEG,
        rz: (-1.4 - sway * 0.4) * DEG,
      },
      mixamorigLeftLeg: { rx: 6.8 * DEG },
      mixamorigLeftFoot: { rx: -2.8 * DEG, rz: 1.0 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
    },
  };
}

/**
 * Graceful, knees-together reception-chair seated lower-body pose:
 * - Moderate hip flexion (-80°) so her fitted black high-waisted pencil skirt never clips
 *   through her thighs or the reception chair cushion (~0.48 m).
 * - Knees & thighs neatly together, shins slightly tucked (+86°), strappy heels planted
 *   cleanly on the floor (`LeftFoot` Y ≈ 0.062 m, zero floor penetration).
 */
function receptionSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.39, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2 * DEG, ry: 0, rz: 0 },
      // Moderate hip flexion (-80°) + subtle adduction keeps pencil skirt clean & knees together
      mixamorigLeftUpLeg: { rx: -80 * DEG, ry: 1.8 * DEG, rz: -2.0 * DEG },
      mixamorigRightUpLeg: { rx: -80 * DEG, ry: -1.8 * DEG, rz: 2.0 * DEG },
      // Shins bent 86° (graceful slight tuck under reception seat)
      mixamorigLeftLeg: { rx: 86 * DEG, rz: 1.2 * DEG },
      mixamorigRightLeg: { rx: 86 * DEG, rz: -1.2 * DEG },
      // Ankles level so strappy heels rest cleanly on the floor
      mixamorigLeftFoot: { rx: -6 * DEG },
      mixamorigRightFoot: { rx: -6 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.0s) — Graceful Welcoming Standing Reception Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau - 0.5);
  const headLook = Math.sin(tau + 0.35);
  const headTilt = Math.cos(tau + 0.75);

  const legs = welcomingStandingLegs(slowSway);
  const arms = gracefulReceptionArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (-1.0 - breath * 0.5) * DEG,
        rz: (-1.0 - slowSway * 0.4) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.8 - breath * 0.8) * DEG,
        ry: 1.0 * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.5 - breath * 1.0) * DEG,
        ry: 0.8 * DEG,
      },
      mixamorigNeck: {
        rx: (1.4 + breath * 0.4) * DEG,
        ry: headLook * 3.2 * DEG,
        rz: headTilt * 1.5 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 4.2 * DEG,
        rz: headTilt * 1.9 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Warm Standing Reception Greeting & Guidance
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.35);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2 + 0.25);

  const legs = welcomingStandingLegs(sway * 0.75);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.5 - breath * 0.4) * DEG,
        ry: (gRight * 2.4 - gLeft * 2.0) * DEG,
        rz: -0.9 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.4 - breath * 0.6) * DEG,
        ry: (gRight * 2.4 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.9 - breath * 0.7) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.5) * DEG,
      },
      mixamorigNeck: {
        rx: (2.0 + nod * 2.4) * DEG,
        ry: Math.sin(tau + 0.45) * 4.2 * DEG,
        rz: Math.cos(tau) * 2.2 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 3.2) * DEG,
        ry: Math.sin(tau + 0.45) * 4.8 * DEG,
        rz: Math.cos(tau) * 2.8 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 3.2) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 3.2) * DEG },
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 15) * DEG,
        ry: (-5 - gLeft * 9) * DEG,
        rz: (-26.5 + gLeft * 2) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 18) * DEG,
        ry: (5 + gRight * 11) * DEG,
        rz: (26.5 - gRight * 2) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 28) * DEG,
        ry: (-14 - gLeft * 16) * DEG,
        rz: -10 * DEG,
        twistY: (58 - gLeft * 36) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 32) * DEG,
        ry: (14 + gRight * 18) * DEG,
        rz: 10 * DEG,
        twistY: (-58 + gRight * 40) * DEG,
      },
      mixamorigLeftHand: { rx: (4 - gLeft * 8) * DEG, rz: -4 * DEG },
      mixamorigRightHand: { rx: (4 - gRight * 10) * DEG, rz: 4 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Formal_Loop (1.18s) — Graceful Compact Pencil-Skirt & Heels Stride
// ============================================================================
function evalWalkFormalLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Compact, feminine stride tailored to her fitted black pencil skirt & strappy heels:
  // Thigh swings between -18° (forward) and +13.5° (rear push-off) -> ~31.5° arc
  const leftHipRx = (-2.25 - 15.75 * s) * DEG;
  const rightHipRx = (-2.25 + 15.75 * s) * DEG;

  // Smooth swing-phase knee bend (peak ~32°) and composed stance (3°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.0 + 29.5 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.0 + 29.5 * Math.pow(rightSwing, 1.35)) * DEG;

  // Gentle heel-to-toe roll calibrated for strappy heels
  const leftFootRx = (-3.0 + 8.5 * Math.max(0, s) - 7.5 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-3.0 + 8.5 * Math.max(0, -s) - 7.5 * Math.max(0, s)) * DEG;
  const leftToeRx = 11 * Math.max(0, -s) * DEG;
  const rightToeRx = 11 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance heel stays grounded at y >= 0 with zero penetration
  const hipBobY = 0.004 + 0.009 * doubleFreq;
  const hipSwayX = -0.01 * s;
  const hipYaw = 3.8 * s * DEG;
  const hipRoll = -2.2 * s * DEG;

  // Relaxed opposite arm swing at sides
  const leftArmSwing = (2 + 12.5 * s) * DEG;
  const rightArmSwing = (2 - 12.5 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.8 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.4 * DEG,
        ry: -1.8 * s * DEG,
        rz: 1.1 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.8 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.8 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.4 * DEG,
        ry: -1.8 * s * DEG,
        rz: 0.5 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.4 * DEG,
        ry: 1.1 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.9 + 0.7 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + 0.7 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - 0.7 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -4 * DEG,
        rz: -26.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 4 * DEG,
        rz: 26.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-13 - 6.5 * Math.max(0, -s)) * DEG,
        rz: -9 * DEG,
        twistY: 66 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-13 - 6.5 * Math.max(0, s)) * DEG,
        rz: 9 * DEG,
        twistY: -66 * DEG,
      },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
      mixamorigRightHand: { rx: 3 * DEG, rz: 4 * DEG },
      // Narrow centerline foot track suited to pencil skirt
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.4 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.4 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 0.8 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -0.8 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.4s) — Reception Counter Check-In Typing & Attentive Look-Up
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.85);
  // Periodic attentive glance toward entrance visitors + gentle greeting nod
  const lookUp = Math.pow(Math.max(0, Math.sin(tau - 0.8)), 2);
  const headScan = Math.sin(tau + 0.4);

  const legs = receptionSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Poised upright reception posture with gentle forward lean toward inner desk
      mixamorigSpine: { rx: (2.8 - breath * 0.4 - lookUp * 0.8) * DEG },
      mixamorigSpine1: { rx: (2.4 - breath * 0.5 - lookUp * 0.8) * DEG },
      mixamorigSpine2: { rx: (1.8 - breath * 0.6 - lookUp * 0.6) * DEG },
      mixamorigNeck: {
        rx: (3.2 - lookUp * 3.8 + breath * 0.4) * DEG,
        ry: headScan * 4.0 * DEG,
      },
      mixamorigHead: {
        rx: (3.4 - lookUp * 4.5 - breath * 0.5) * DEG,
        ry: headScan * 5.2 * DEG,
        rz: Math.cos(tau) * 1.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + breath * 0.7) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - breath * 0.7) * DEG },
      // Upper arms angled forward so forearms/hands hover cleanly ABOVE the 0.775 m inner reception desk (~0.81 m, ~0.48 m forward)
      mixamorigLeftArm: {
        rx: (-40 + typeL * 0.8) * DEG,
        ry: -8 * DEG,
        rz: -24 * DEG,
      },
      mixamorigRightArm: {
        rx: (-40 + typeR * 0.8) * DEG,
        ry: 8 * DEG,
        rz: 24 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-34 + typeL * 2.0) * DEG,
        ry: -28 * DEG,
        rz: -8 * DEG,
        twistY: 128 * DEG, // palms facing cleanly downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-34 + typeR * 2.0) * DEG,
        ry: 28 * DEG,
        rz: 8 * DEG,
        twistY: -128 * DEG,
      },
      mixamorigLeftHand: { rx: (5 + typeL * 2.8) * DEG },
      mixamorigRightHand: { rx: (5 + typeR * 2.8) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Reception Greeting Nod & Welcoming Hand Wave
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Warm right-hand welcoming wave/check-in gesture while left hand stays poised near desk
  const waveEnv = Math.max(0, Math.sin(tau));
  const waveOsc = Math.sin(tau * 4) * waveEnv;
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.9));
  const nod = Math.sin(tau * 2 + 0.2);

  const legs = receptionSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.2 - breath * 0.4) * DEG,
        ry: (waveEnv * 2.5 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.8 - breath * 0.5) * DEG,
        ry: (waveEnv * 2.4 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.2 - breath * 0.6) * DEG,
        ry: (waveEnv * 2.0 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.8 + nod * 2.6) * DEG,
        ry: Math.sin(tau + 0.3) * 4.5 * DEG,
        rz: Math.cos(tau) * 2.2 * DEG,
      },
      mixamorigHead: {
        rx: (1.2 + nod * 3.4) * DEG,
        ry: Math.sin(tau + 0.3) * 5.2 * DEG,
        rz: Math.cos(tau) * 2.6 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 2.5) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - waveEnv * 3.5) * DEG },
      // Left hand rests politely above the desk / gestures gently
      mixamorigLeftArm: {
        rx: (-20 - gLeft * 12) * DEG,
        ry: (-8 - gLeft * 6) * DEG,
        rz: -26 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-54 - gLeft * 14) * DEG,
        ry: (-26 - gLeft * 8) * DEG,
        rz: -10 * DEG,
        twistY: (84 - gLeft * 40) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 5) * DEG },
      // Right arm lifts cleanly above the reception counter for a warm welcoming wave/gesture
      mixamorigRightArm: {
        rx: (-22 - waveEnv * 24) * DEG,
        ry: (8 + waveEnv * 10) * DEG,
        rz: (26 - waveEnv * 8) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-52 - waveEnv * 26) * DEG,
        ry: (24 + waveEnv * 12) * DEG,
        rz: (10 + waveOsc * 8) * DEG,
        twistY: (-78 + waveEnv * 58) * DEG,
      },
      mixamorigRightHand: {
        rx: (-4 - waveEnv * 8) * DEG,
        rz: (4 + waveOsc * 10) * DEG,
      },
    },
  };
}

// ============================================================================
// 6. Interact (2.2s) — Warm Receptionist Greeting Nod & Gentle Hand Wave
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const wave = Math.sin(phase * Math.PI * 4) * smoothEnv;
  const legs = welcomingStandingLegs(smoothEnv * 0.35);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (3.2 * smoothEnv) * DEG, ry: (3.5 * smoothEnv) * DEG },
      mixamorigSpine1: { rx: (2.8 * smoothEnv) * DEG, ry: (2.8 * smoothEnv) * DEG },
      mixamorigSpine2: { rx: (1.8 * smoothEnv) * DEG },
      mixamorigNeck: { rx: (4.0 * smoothEnv) * DEG },
      mixamorigHead: { rx: (5.5 * smoothEnv) * DEG, rz: (-2.8 * smoothEnv) * DEG },
      mixamorigLeftShoulder: { rz: -1.8 * DEG },
      mixamorigRightShoulder: { rz: (1.8 - 4.5 * smoothEnv) * DEG },
      // Left arm stays gracefully relaxed at her side
      mixamorigLeftArm: { rx: (2 - 4 * smoothEnv) * DEG, ry: -4 * DEG, rz: -27.5 * DEG },
      mixamorigLeftForeArm: { rx: (-14 - 8 * smoothEnv) * DEG, rz: -9 * DEG, twistY: 66 * DEG },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
      // Right arm offers a friendly welcoming hand wave
      mixamorigRightArm: {
        rx: (2 - 42 * smoothEnv) * DEG,
        ry: (4 + 14 * smoothEnv) * DEG,
        rz: (27.5 - 12 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-14 - 46 * smoothEnv) * DEG,
        ry: (14 * smoothEnv) * DEG,
        rz: (9 + wave * 9) * DEG,
        twistY: (-66 + 62 * smoothEnv) * DEG,
      },
      mixamorigRightHand: {
        rx: (3 - 10 * smoothEnv) * DEG,
        rz: (4 + wave * 12) * DEG,
      },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.4s) — Classy Office-Appropriate Celebratory Sway & Light Clap
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const clap = Math.pow(Math.max(0, Math.cos(tau * 2)), 3);

  return {
    hipsOffset: {
      x: sway * 0.02,
      y: -0.007 - bounce * 0.011,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 5.5 * DEG,
        rz: sway * 3.0 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-2.8 - bounce * 4.5) * DEG,
        rz: (-1.2 - sway * 1.2) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-2.8 - bounce * 4.5) * DEG,
        rz: (1.2 - sway * 1.2) * DEG,
      },
      mixamorigLeftLeg: { rx: (4.8 + bounce * 8.5) * DEG },
      mixamorigRightLeg: { rx: (4.8 + bounce * 8.5) * DEG },
      mixamorigLeftFoot: { rx: (-2.0 - bounce * 4.0) * DEG },
      mixamorigRightFoot: { rx: (-2.0 - bounce * 4.0) * DEG },
      mixamorigSpine: {
        rx: (-0.9 + bounce * 1.4) * DEG,
        ry: -sway * 2.8 * DEG,
        rz: -sway * 1.8 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.2 * DEG, rz: -sway * 1.4 * DEG },
      mixamorigSpine2: { ry: -sway * 1.8 * DEG },
      mixamorigNeck: { rx: (bounce * 2.2) * DEG, rz: sway * 1.8 * DEG },
      mixamorigHead: {
        rx: (-0.8 + bounce * 3.2) * DEG,
        ry: sway * 3.8 * DEG,
        rz: sway * 3.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.2 + bounce * 1.8) * DEG },
      mixamorigRightShoulder: { rz: (1.2 - bounce * 1.8) * DEG },
      mixamorigLeftArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (-10 - clap * 9) * DEG,
        rz: -26.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (10 + clap * 9) * DEG,
        rz: 26.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-54 - clap * 10) * DEG,
        ry: (-30 - clap * 20) * DEG,
        rz: -12 * DEG,
        twistY: 58 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-54 - clap * 10) * DEG,
        ry: (30 + clap * 20) * DEG,
        rz: 12 * DEG,
        twistY: -58 * DEG,
      },
      mixamorigLeftHand: { rx: -4 * DEG },
      mixamorigRightHand: { rx: -4 * DEG },
    },
  };
}

/**
 * Builds the Receptionist (`sec`, 前台小姐姐)'s full suite of custom Mixamo `THREE.AnimationClip`s
 * calibrated to her 1.67 m skeleton and the entrance reception counter & seat.
 */
export function buildReceptionistCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, RECEPTIONIST_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.0, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkFormalClip = sampleClip('Walk_Formal_Loop', 1.18, 24, frames, evalWalkFormalLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.4, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.6,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const interactClip = sampleClip('Interact', 2.2, 22, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.4, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  clips.set('Walk_Formal_Loop', walkFormalClip);
  clips.set('Walk_Loop', walkFormalClip.clone());
  clips.get('Walk_Loop')!.name = 'Walk_Loop';
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
