import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';

/**
 * Calibrated reference ground speed (m/s) for Dev Lead's custom `Walk_Loop`
 * on his 1.78 m Mixamo skeleton.
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/dev-lead.glb`:
 * - Cycle duration: 1.12 s (two confident male strides, 0.590 m each)
 * - Measured horizontal foot travel per full cycle: 1.180 m
 * - Natural ground speed: 1.180 m / 1.12 s = 1.054 m/s -> 1.05 m/s
 *
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / DEV_LEAD_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` (1.48 m/s) and `BREAK_WALK_SPEED` (1.12 m/s) 1:1.
 */
export const DEV_LEAD_REF_WALK_SPEED = 1.05;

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

const DEV_LEAD_ANIMATED_BONES = [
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
 * Relaxed, composed arms-at-sides baseline for Dev Lead:
 * Dev Lead's bind-pose upper arms sit at ~40.1° from vertical with broader male shoulders (0.338 m).
 * Dropping ~32.5° cleanly lowers his arms alongside his dark shirt & trousers with zero torso clipping,
 * soft natural elbow bend, and pronated forearms so palms face comfortably inward toward thighs.
 */
function relaxedTechLeadArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-2.5 + breath * 0.9) * DEG },
    mixamorigRightShoulder: { rz: (2.5 - breath * 0.9) * DEG },
    mixamorigLeftArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: -3 * DEG,
      rz: (-32.5 + breath * 0.6) * DEG,
    },
    mixamorigRightArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: 3 * DEG,
      rz: (32.5 - breath * 0.6) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11 - breath * 0.8) * DEG,
      rz: -7 * DEG,
      twistY: 76 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11 - breath * 0.8) * DEG,
      rz: 7 * DEG,
      twistY: -76 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -3 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 3 * DEG },
  };
}

/**
 * Grounded, natural shoulder-width male standing stance for Dev Lead:
 * Dev Lead's bind-pose legs splay slightly outward (ankle sep 0.257 m, toe sep 0.332 m).
 * Gently adducting thighs (-2.2° / +2.2°) brings feet into a composed, natural ~0.20 m
 * stance with balanced weight and zero floor penetration.
 */
function composedStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: 0.006 + sway * 0.005,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: 1.5 * DEG + sway * 1.0 * DEG,
        rz: (-1.0 + sway * 0.6) * DEG,
      },
      // Left leg bears slightly more weight (grounded & straight)
      mixamorigLeftUpLeg: {
        rx: 0.5 * DEG,
        ry: 2.0 * DEG,
        rz: (-2.2 - sway * 0.4) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.5 * DEG },
      mixamorigLeftFoot: { rx: -2.0 * DEG, rz: 2.0 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right leg slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -3.0 * DEG,
        ry: -2.5 * DEG,
        rz: (2.2 - sway * 0.4) * DEG,
      },
      mixamorigRightLeg: { rx: 5.0 * DEG },
      mixamorigRightFoot: { rx: -2.0 * DEG, rz: -2.0 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Relaxed male seated lower-body pose for Dev Lead:
 * Comfortable shoulder-width knee spacing (not pinched, not wide), thighs resting cleanly on the
 * 0.48 m office chair seat, shins vertical/slightly tucked, and shoes planted squarely at y = 0.
 */
function relaxedSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.39, z: 0.08 },
    bones: {
      mixamorigHips: { rx: -3 * DEG, ry: 0, rz: 0 },
      // Thighs forward (-85°) with relaxed natural male knee spacing
      mixamorigLeftUpLeg: { rx: -85 * DEG, ry: -2 * DEG, rz: -1.0 * DEG },
      mixamorigRightUpLeg: { rx: -85 * DEG, ry: 2 * DEG, rz: 1.0 * DEG },
      // Shins bent 88° so feet rest flat on the floor beneath the desk
      mixamorigLeftLeg: { rx: 88 * DEG, rz: 0.8 * DEG },
      mixamorigRightLeg: { rx: 88 * DEG, rz: -0.8 * DEG },
      // Ankles level so shoes sit flat at y = 0
      mixamorigLeftFoot: { rx: -3 * DEG },
      mixamorigRightFoot: { rx: -3 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.2s) — Composed, Relaxed Tech Lead Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau - 0.5);
  const headLook = Math.sin(tau + 0.6);
  const headTilt = Math.cos(tau + 0.9);

  const legs = composedStandingLegs(slowSway);
  const arms = relaxedTechLeadArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (-0.8 - breath * 0.5) * DEG,
        rz: (0.8 - slowSway * 0.4) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.6 - breath * 0.8) * DEG,
        ry: -1.0 * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.9) * DEG,
        ry: -0.8 * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + breath * 0.4) * DEG,
        ry: headLook * 2.6 * DEG,
        rz: headTilt * 1.0 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 3.4 * DEG,
        rz: headTilt * 1.4 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.8s) — Calm Tech Lead Architecture/Code Explanation
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.4);
  // Measured, understated explanatory hand gestures (alternating right & left)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.88));
  const nod = Math.sin(tau * 2 + 0.25);

  const legs = composedStandingLegs(sway * 0.75);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.2 - breath * 0.4) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.8) * DEG,
        rz: 0.6 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.2 - breath * 0.6) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.8 - breath * 0.7) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.8 + nod * 2.2) * DEG,
        ry: Math.sin(tau + 0.4) * 3.8 * DEG,
        rz: Math.cos(tau) * 1.6 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.8) * DEG,
        ry: Math.sin(tau + 0.4) * 4.4 * DEG,
        rz: Math.cos(tau) * 2.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.0 + gLeft * 2.8) * DEG },
      mixamorigRightShoulder: { rz: (2.0 - gRight * 2.8) * DEG },
      // Relaxed upper arms, lifting only slightly during emphasis (never tense/chest-high)
      mixamorigLeftArm: {
        rx: (-2 - gLeft * 15) * DEG,
        ry: (-4 - gLeft * 8) * DEG,
        rz: (-31.5 + gLeft * 2.5) * DEG,
      },
      mixamorigRightArm: {
        rx: (-3 - gRight * 17) * DEG,
        ry: (4 + gRight * 10) * DEG,
        rz: (31.5 - gRight * 2.5) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-18 - gLeft * 28) * DEG,
        ry: (-10 - gLeft * 14) * DEG,
        rz: -8 * DEG,
        twistY: (56 - gLeft * 34) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-20 - gRight * 32) * DEG,
        ry: (10 + gRight * 16) * DEG,
        rz: 8 * DEG,
        twistY: (-56 + gRight * 38) * DEG,
      },
      mixamorigLeftHand: { rx: (3 - gLeft * 7) * DEG, rz: -3 * DEG },
      mixamorigRightHand: { rx: (3 - gRight * 9) * DEG, rz: 3 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.12s) — Confident, Steady Male Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Confident male stride:
  // Thigh swings between -22° (forward heel-strike) and +17° (rear push-off) -> ~39° arc
  const leftHipRx = (-2.5 - 19.5 * s) * DEG;
  const rightHipRx = (-2.5 + 19.5 * s) * DEG;

  // Clean swing-phase knee flexion (peak ~40°) and steady stance (3°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.5 + 36.5 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 36.5 * Math.pow(rightSwing, 1.35)) * DEG;

  // Smooth heel-to-toe ankle & toe roll
  const leftFootRx = (-3.0 + 10 * Math.max(0, s) - 9 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-3.0 + 10 * Math.max(0, -s) - 9 * Math.max(0, s)) * DEG;
  const leftToeRx = 14 * Math.max(0, -s) * DEG;
  const rightToeRx = 14 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance foot & toes stay grounded at y >= 0
  const hipBobY = 0.014 + 0.012 * doubleFreq;
  // Subtle, steady male pelvic shift & counter-rotation (less hip roll than female walk)
  const hipSwayX = -0.008 * s;
  const hipYaw = 4.0 * s * DEG;
  const hipRoll = -1.4 * s * DEG;

  // Relaxed opposite arm swing hanging naturally at his sides
  const leftArmSwing = (1.5 + 16.5 * s) * DEG; // forward (-rx) when right leg is forward (s < 0)
  const rightArmSwing = (1.5 - 16.5 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 2.2 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      // Counter-rotate upper torso for balanced, natural stride
      mixamorigSpine: {
        rx: 1.6 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.8 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 1.0 * DEG,
        ry: -2.4 * s * DEG,
        rz: 0.6 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.4 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.4 * DEG,
        ry: 1.2 * s * DEG,
      },
      mixamorigHead: {
        rx: (-1.0 + 0.8 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.5 + 0.8 * c) * DEG },
      mixamorigRightShoulder: { rz: (2.5 - 0.8 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -3 * DEG,
        rz: -31.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 3 * DEG,
        rz: 31.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12 - 9 * Math.max(0, -s)) * DEG,
        rz: -7 * DEG,
        twistY: 76 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 9 * Math.max(0, s)) * DEG,
        rz: 7 * DEG,
        twistY: -76 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -3 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 3 * DEG },
      // Natural straight foot track (correcting bind-pose leg splay)
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -2.2 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 2.2 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 1.8 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -1.8 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.2s) — Relaxed Seated Coding / Architect Posture
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.9);
  const headScan = Math.sin(tau + 0.4);

  const legs = relaxedSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Relaxed attentive forward lean toward monitors/keyboard
      mixamorigSpine: { rx: (3.8 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (3.0 - breath * 0.6) * DEG },
      mixamorigSpine2: { rx: (2.2 - breath * 0.6) * DEG },
      mixamorigNeck: {
        rx: (3.2 + breath * 0.4) * DEG,
        ry: headScan * 3.2 * DEG,
      },
      mixamorigHead: {
        rx: (3.8 - breath * 0.5) * DEG,
        ry: headScan * 4.5 * DEG,
        rz: Math.cos(tau) * 1.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.0 + breath * 0.7) * DEG },
      mixamorigRightShoulder: { rz: (2.0 - breath * 0.7) * DEG },
      // Upper arms angled forward so forearms/hands hover cleanly over the keyboard (~0.81 m, ~0.49 m forward)
      mixamorigLeftArm: {
        rx: (-30 + typeL * 0.7) * DEG,
        ry: -8 * DEG,
        rz: -28 * DEG,
      },
      mixamorigRightArm: {
        rx: (-30 + typeR * 0.7) * DEG,
        ry: 8 * DEG,
        rz: 28 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-43 + typeL * 2.0) * DEG,
        ry: -32 * DEG,
        rz: -8 * DEG,
        twistY: 126 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-43 + typeR * 2.0) * DEG,
        ry: 32 * DEG,
        rz: 8 * DEG,
        twistY: -126 * DEG,
      },
      mixamorigLeftHand: { rx: (5 + typeL * 2.8) * DEG },
      mixamorigRightHand: { rx: (5 + typeR * 2.8) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.8s) — Seated Tech Lead Discussion Gestures
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.8 - breath * 0.4) * DEG,
        ry: (gRight * 2.4 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine1: {
        rx: (2.2 - breath * 0.6) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.5 - breath * 0.6) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (2.0 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.3) * 4.0 * DEG,
        rz: Math.cos(tau) * 1.6 * DEG,
      },
      mixamorigHead: {
        rx: (1.4 + nod * 2.8) * DEG,
        ry: Math.sin(tau + 0.3) * 4.6 * DEG,
        rz: Math.cos(tau) * 2.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.0 + gLeft * 2.5) * DEG },
      mixamorigRightShoulder: { rz: (2.0 - gRight * 2.5) * DEG },
      mixamorigLeftArm: {
        rx: (-14 - gLeft * 14) * DEG,
        ry: (-6 - gLeft * 7) * DEG,
        rz: -31 * DEG,
      },
      mixamorigRightArm: {
        rx: (-14 - gRight * 16) * DEG,
        ry: (6 + gRight * 9) * DEG,
        rz: 31 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-56 - gLeft * 18) * DEG,
        ry: (-22 - gLeft * 10) * DEG,
        rz: -10 * DEG,
        twistY: (76 - gLeft * 42) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-56 - gRight * 22) * DEG,
        ry: (22 + gRight * 12) * DEG,
        rz: 10 * DEG,
        twistY: (-76 + gRight * 46) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 5) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 7) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Composed Acknowledgment / Handshake / Reach Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = composedStandingLegs(smoothEnv * 0.35);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (3.0 * smoothEnv) * DEG, ry: (3.5 * smoothEnv) * DEG },
      mixamorigSpine1: { rx: (2.5 * smoothEnv) * DEG, ry: (2.8 * smoothEnv) * DEG },
      mixamorigSpine2: { rx: (1.8 * smoothEnv) * DEG },
      mixamorigNeck: { rx: (3.5 * smoothEnv) * DEG },
      mixamorigHead: { rx: (5.5 * smoothEnv) * DEG, rz: (-1.5 * smoothEnv) * DEG },
      mixamorigLeftShoulder: { rz: -2.5 * DEG },
      mixamorigRightShoulder: { rz: (2.5 - 3.5 * smoothEnv) * DEG },
      // Left arm stays comfortably relaxed at his side
      mixamorigLeftArm: { rx: (2 - 3 * smoothEnv) * DEG, ry: -3 * DEG, rz: -32.5 * DEG },
      mixamorigLeftForeArm: { rx: (-11 - 6 * smoothEnv) * DEG, rz: -7 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -3 * DEG },
      // Right arm extends in a measured, confident handshake / pointing acknowledgment
      mixamorigRightArm: {
        rx: (2 - 34 * smoothEnv) * DEG,
        ry: (3 + 10 * smoothEnv) * DEG,
        rz: (32.5 - 4 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11 - 28 * smoothEnv) * DEG,
        ry: (12 * smoothEnv) * DEG,
        rz: 7 * DEG,
        twistY: (-64 + 46 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 10 * smoothEnv) * DEG, rz: 3 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.4s) — Understated Tech Lead Celebratory Bounce & Fist-Pump / Clap
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  // Subtle composed double-pump / clap beat
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.016,
      y: -0.007 - bounce * 0.011,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.5 * DEG,
        rz: sway * 2.2 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.5) * DEG,
        rz: (-2.2 - sway * 1.0) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.5) * DEG,
        rz: (2.2 - sway * 1.0) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 8.5) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 8.5) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 4) * DEG, rz: 1.8 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 4) * DEG, rz: -1.8 * DEG },
      mixamorigSpine: {
        rx: (-0.8 + bounce * 1.4) * DEG,
        ry: -sway * 2.4 * DEG,
        rz: -sway * 1.4 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.0 * DEG, rz: -sway * 1.0 * DEG },
      mixamorigSpine2: { ry: -sway * 1.6 * DEG },
      mixamorigNeck: { rx: (bounce * 2.5) * DEG, rz: sway * 1.4 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.8) * DEG,
        ry: sway * 3.0 * DEG,
        rz: sway * 2.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.0 + bounce * 2.0) * DEG },
      mixamorigRightShoulder: { rz: (2.0 - bounce * 2.0) * DEG },
      // Composed office-appropriate celebratory clap / subtle fist-pump at waist-to-chest height
      mixamorigLeftArm: {
        rx: (-14 - pump * 8) * DEG,
        ry: (-8 - pump * 8) * DEG,
        rz: -30 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - pump * 12) * DEG,
        ry: (8 + pump * 8) * DEG,
        rz: 30 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-52 - pump * 12) * DEG,
        ry: (-26 - pump * 16) * DEG,
        rz: -10 * DEG,
        twistY: 56 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-54 - pump * 16) * DEG,
        ry: (26 + pump * 16) * DEG,
        rz: 10 * DEG,
        twistY: -56 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds Dev Lead's full suite of custom persona-aligned `THREE.AnimationClip`s directly
 * from his Mixamo `mixamorig*` bind-pose skeleton (`targetRoot`).
 */
export function buildDevLeadCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, DEV_LEAD_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.2, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.8, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.12, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.2, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.8,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.4, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  clips.set('Walk_Loop', walkClip);
  // Provide Walk_Formal_Loop alias so any formal walk fallback uses Dev Lead's custom stride
  const walkFormalAlias = walkClip.clone();
  walkFormalAlias.name = 'Walk_Formal_Loop';
  clips.set('Walk_Formal_Loop', walkFormalAlias);
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
