import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';

/**
 * Calibrated reference ground speed (m/s) for the Performance Specialist (`perf`, 疯狂性能专家)'s
 * custom `Walk_Formal_Loop` on her 1.67 m Mixamo skeleton (`LeftFoot` Y ≈ 0.051 m,
 * `mixamorigHips` Y ≈ 0.947 m).
 *
 * Calibrated from forward-kinematics foot travel on `public/models/characters/perf.glb`
 * with a moderate, graceful stride suited to her fitted beige ribbed-knit knee-length dress
 * and nude pointed high heels. Used by `GlbSkinnedRigAdapter`
 * (`timeScale = speedMps / PERF_REF_WALK_SPEED`) so foot ground velocity matches
 * `WALK_SPEED` and `BREAK_WALK_SPEED` 1:1 with zero foot sliding.
 */
export const PERF_REF_WALK_SPEED = 0.9;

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

const PERF_ANIMATED_BONES = [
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
 * Calm, poised arms-at-sides baseline for the Performance Specialist:
 * Her bind-pose upper arms sit at ~30.6° from vertical. Dropping ~22.0° lowers her arms
 * cleanly alongside her beige ribbed-knit long-sleeve dress with zero sleeve/hip clipping,
 * soft natural elbow bend, and gently pronated forearms.
 */
function analyticalStandingArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.4 + breath * 0.9) * DEG },
    mixamorigRightShoulder: { rz: (1.4 - breath * 0.9) * DEG },
    mixamorigLeftArm: {
      rx: (1.8 + breath * 0.5) * DEG,
      ry: -3.5 * DEG,
      rz: (-22.0 + breath * 0.5) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.8 + breath * 0.5) * DEG,
      ry: 3.5 * DEG,
      rz: (22.0 - breath * 0.5) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-12 - breath * 0.8) * DEG,
      rz: -7 * DEG,
      twistY: 64 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-12 - breath * 0.8) * DEG,
      rz: 7 * DEG,
      twistY: -64 * DEG,
    },
    mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
    mixamorigRightHand: { rx: 3 * DEG, rz: 3 * DEG },
  };
}

/**
 * Composed, sharp analytical standing stance in nude pointed high heels:
 * Bind-pose ankle separation is 0.124 m (`LeftFoot` Y ≈ 0.051 m). Subtle weight shift
 * keeps her silhouette poised and grounded cleanly at y = 0.
 */
function analyticalStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: -0.006 + sway * 0.004,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: -1.8 * DEG + sway * 0.9 * DEG,
        rz: (1.2 + sway * 0.5) * DEG,
      },
      // Right leg bears primary weight (straight, poised)
      mixamorigRightUpLeg: {
        rx: 0.4 * DEG,
        ry: -2.6 * DEG,
        rz: (0.7 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 1.0 * DEG },
      mixamorigRightFoot: { rx: -1.4 * DEG, rz: -0.7 * DEG },
      mixamorigRightToeBase: { rx: 0 },
      // Left leg slightly softened near centerline
      mixamorigLeftUpLeg: {
        rx: -3.6 * DEG,
        ry: 3.4 * DEG,
        rz: (-1.2 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 6.2 * DEG },
      mixamorigLeftFoot: { rx: -2.6 * DEG, rz: 0.9 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
    },
  };
}

/**
 * Graceful, knees-together performance-chair seated lower-body pose:
 * - Calibrated to `perf.glb` (`Hips` Y ≈ 0.947 m, `LeftUpLeg` Y ≈ 0.899 m, `LeftFoot` Y ≈ 0.051 m):
 *   lowering hips by `-0.365 m` places her seated hips at `~0.582 m` and thighs cleanly atop
 *   the `~0.47 m` ergonomic chair cushion with zero cushion clipping.
 * - Moderate hip flexion (-81°) + subtle thigh adduction keeps her fitted beige ribbed-knit
 *   knee-length dress smooth with knees neatly together and zero thigh/skirt clipping.
 * - Shins bent `+86°` plant her nude pointed heels cleanly on the floor (`LeftFoot` Y ≈ 0.048 m).
 */
function perfSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.365, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2 * DEG, ry: 0, rz: 0 },
      // Moderate hip flexion (-81°) + subtle adduction keeps knee-length knit dress smooth & knees together
      mixamorigLeftUpLeg: { rx: -81 * DEG, ry: 1.8 * DEG, rz: -2.0 * DEG },
      mixamorigRightUpLeg: { rx: -81 * DEG, ry: -1.8 * DEG, rz: 2.0 * DEG },
      // Shins bent 86° (graceful slight tuck under chair seat)
      mixamorigLeftLeg: { rx: 86 * DEG, rz: 1.2 * DEG },
      mixamorigRightLeg: { rx: 86 * DEG, rz: -1.2 * DEG },
      // Ankles level so nude pointed heels rest cleanly on the floor
      mixamorigLeftFoot: { rx: -5 * DEG },
      mixamorigRightFoot: { rx: -5 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.2s) — Calm, Sharp Analytical Standing Stance
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau - 0.45);
  const headScan = Math.sin(tau + 0.3);
  const headTilt = Math.cos(tau + 0.7);

  const legs = analyticalStandingLegs(slowSway);
  const arms = analyticalStandingArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (-0.8 - breath * 0.45) * DEG,
        rz: (-0.8 - slowSway * 0.35) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.6 - breath * 0.7) * DEG,
        ry: 0.8 * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.9) * DEG,
        ry: 0.6 * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + breath * 0.35) * DEG,
        ry: headScan * 2.8 * DEG,
        rz: headTilt * 1.2 * DEG,
      },
      mixamorigHead: {
        rx: (0.6 - breath * 0.45) * DEG,
        ry: headScan * 3.8 * DEG,
        rz: headTilt * 1.5 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Analytical Presentation Toward Performance Wall
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.3);
  // Crisp right-hand pointing/explaining toward performance telemetry wall; left hand steadies
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.9));
  const nod = Math.sin(tau * 2 + 0.2);

  const legs = analyticalStandingLegs(sway * 0.7);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.2 - breath * 0.4) * DEG,
        ry: (gRight * 2.6 - gLeft * 1.8) * DEG,
        rz: -0.7 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.2 - breath * 0.55) * DEG,
        ry: (gRight * 2.4 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.8 - breath * 0.65) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.4) * 3.8 * DEG,
        rz: Math.cos(tau) * 1.8 * DEG,
      },
      mixamorigHead: {
        rx: (0.6 + nod * 2.8) * DEG,
        ry: Math.sin(tau + 0.4) * 4.5 * DEG,
        rz: Math.cos(tau) * 2.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.2 + gLeft * 2.8) * DEG },
      mixamorigRightShoulder: { rz: (1.2 - gRight * 3.4) * DEG },
      mixamorigLeftArm: {
        rx: (-5 - gLeft * 14) * DEG,
        ry: (-4 - gLeft * 8) * DEG,
        rz: (-21.0 + gLeft * 2) * DEG,
      },
      mixamorigRightArm: {
        rx: (-6 - gRight * 24) * DEG,
        ry: (5 + gRight * 10) * DEG,
        rz: (21.0 - gRight * 3) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 26) * DEG,
        ry: (-14 - gLeft * 14) * DEG,
        rz: -8 * DEG,
        twistY: (56 - gLeft * 34) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-26 - gRight * 32) * DEG,
        ry: (12 + gRight * 16) * DEG,
        rz: 8 * DEG,
        twistY: (-56 + gRight * 42) * DEG,
      },
      mixamorigLeftHand: { rx: (3 - gLeft * 7) * DEG, rz: -3 * DEG },
      mixamorigRightHand: { rx: (3 - gRight * 10) * DEG, rz: 3 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Formal_Loop (1.16s) — Moderate Graceful Knit-Dress & High-Heels Stride
// ============================================================================
function evalWalkFormalLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Moderate, graceful feminine stride suited to her fitted knee-length ribbed knit dress
  // & nude pointed high heels: thigh swings between -17.5° (forward) and +13.5° (rear push-off)
  const leftHipRx = (-2.0 - 15.5 * s) * DEG;
  const rightHipRx = (-2.0 + 15.5 * s) * DEG;

  // Smooth swing-phase knee bend (peak ~31°) and composed stance (2.8°–5.5°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (2.8 + 28.5 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (2.8 + 28.5 * Math.pow(rightSwing, 1.35)) * DEG;

  // Gentle heel-to-toe roll calibrated for pointed high heels
  const leftFootRx = (-2.8 + 8.0 * Math.max(0, s) - 7.0 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-2.8 + 8.0 * Math.max(0, -s) - 7.0 * Math.max(0, s)) * DEG;
  const leftToeRx = 10 * Math.max(0, -s) * DEG;
  const rightToeRx = 10 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance heel stays grounded at y >= 0 with zero penetration
  const hipBobY = 0.004 + 0.0085 * doubleFreq;
  const hipSwayX = -0.009 * s;
  const hipYaw = 3.5 * s * DEG;
  const hipRoll = -2.0 * s * DEG;

  // Relaxed opposite arm swing at sides
  const leftArmSwing = (1.8 + 11.5 * s) * DEG;
  const rightArmSwing = (1.8 - 11.5 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.6 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.3 * DEG,
        ry: -1.7 * s * DEG,
        rz: 1.0 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.7 * DEG,
        ry: -1.9 * s * DEG,
        rz: 0.7 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.4 * DEG,
        ry: -1.6 * s * DEG,
        rz: 0.5 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.3 * DEG,
        ry: 1.0 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.8 + 0.65 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + 0.6 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 0.6 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -3.5 * DEG,
        rz: -21.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 3.5 * DEG,
        rz: 21.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12 - 6.0 * Math.max(0, -s)) * DEG,
        rz: -7 * DEG,
        twistY: 64 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 6.0 * Math.max(0, s)) * DEG,
        rz: 7 * DEG,
        twistY: -64 * DEG,
      },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
      mixamorigRightHand: { rx: 3 * DEG, rz: 3 * DEG },
      // Narrow centerline foot track suited to fitted knee-length dress
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.3 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.3 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 0.7 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -0.7 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.4s) — Seated Performance Profiling, Typing & Wall Check
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.9);
  // Periodic upward glance toward the elevated performance monitoring wall (y = 1.85 m)
  const checkWall = Math.pow(Math.max(0, Math.sin(tau - 0.75)), 2);
  const headScan = Math.sin(tau + 0.35);

  const legs = perfSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Focused upright analytical posture with subtle lean toward keyboard/laptop
      mixamorigSpine: { rx: (3.0 - breath * 0.4 - checkWall * 0.9) * DEG },
      mixamorigSpine1: { rx: (2.6 - breath * 0.5 - checkWall * 0.9) * DEG },
      mixamorigSpine2: { rx: (1.8 - breath * 0.6 - checkWall * 0.7) * DEG },
      mixamorigNeck: {
        rx: (2.8 - checkWall * 6.5 + breath * 0.35) * DEG,
        ry: headScan * 4.2 * DEG,
      },
      mixamorigHead: {
        rx: (3.2 - checkWall * 7.8 - breath * 0.45) * DEG,
        ry: headScan * 5.0 * DEG,
        rz: Math.cos(tau) * 1.3 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.2 + breath * 0.65) * DEG },
      mixamorigRightShoulder: { rz: (1.2 - breath * 0.65) * DEG },
      // Upper arms angled forward so forearms/hands hover cleanly ABOVE the 0.775 m performance desk (~0.805 m)
      mixamorigLeftArm: {
        rx: (-38 + typeL * 0.8) * DEG,
        ry: -7 * DEG,
        rz: -19.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-38 + typeR * 0.8) * DEG,
        ry: 7 * DEG,
        rz: 19.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-36 + typeL * 2.2) * DEG,
        ry: -24 * DEG,
        rz: -7 * DEG,
        twistY: 126 * DEG, // palms facing cleanly downward over mechanical keyboard
      },
      mixamorigRightForeArm: {
        rx: (-36 + typeR * 2.2) * DEG,
        ry: 24 * DEG,
        rz: 7 * DEG,
        twistY: -126 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + typeL * 2.8) * DEG },
      mixamorigRightHand: { rx: (4 + typeR * 2.8) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Telemetry Review & Analytical Discussion
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.9));
  const nod = Math.sin(tau * 2 + 0.25);

  const legs = perfSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.2 - breath * 0.4) * DEG,
        ry: (gRight * 2.4 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.8 - breath * 0.5) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.2 - breath * 0.6) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.4 + nod * 2.2) * DEG,
        ry: Math.sin(tau + 0.35) * 4.2 * DEG,
        rz: Math.cos(tau) * 1.8 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 3.0) * DEG,
        ry: Math.sin(tau + 0.35) * 5.0 * DEG,
        rz: Math.cos(tau) * 2.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.2 + gLeft * 2.4) * DEG },
      mixamorigRightShoulder: { rz: (1.2 - gRight * 3.2) * DEG },
      mixamorigLeftArm: {
        rx: (-24 - gLeft * 12) * DEG,
        ry: (-7 - gLeft * 6) * DEG,
        rz: -20.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-50 - gLeft * 14) * DEG,
        ry: (-22 - gLeft * 8) * DEG,
        rz: -8 * DEG,
        twistY: (84 - gLeft * 36) * DEG,
      },
      mixamorigLeftHand: { rx: (-2 - gLeft * 5) * DEG },
      mixamorigRightArm: {
        rx: (-24 - gRight * 20) * DEG,
        ry: (7 + gRight * 9) * DEG,
        rz: (20.5 - gRight * 5) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-50 - gRight * 22) * DEG,
        ry: (22 + gRight * 10) * DEG,
        rz: 8 * DEG,
        twistY: (-80 + gRight * 52) * DEG,
      },
      mixamorigRightHand: { rx: (-3 - gRight * 8) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.2s) — Poised Analytical Wall Inspection & Confirmation Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = analyticalStandingLegs(smoothEnv * 0.3);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (2.4 * smoothEnv) * DEG, ry: (3.0 * smoothEnv) * DEG },
      mixamorigSpine1: { rx: (2.0 * smoothEnv) * DEG, ry: (2.4 * smoothEnv) * DEG },
      mixamorigSpine2: { rx: (1.4 * smoothEnv) * DEG },
      mixamorigNeck: { rx: (-2.5 * smoothEnv) * DEG },
      mixamorigHead: { rx: (-3.5 * smoothEnv) * DEG, rz: (-2.2 * smoothEnv) * DEG },
      mixamorigLeftShoulder: { rz: -1.4 * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 4.0 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.8 - 4 * smoothEnv) * DEG, ry: -3.5 * DEG, rz: -22.0 * DEG },
      mixamorigLeftForeArm: { rx: (-12 - 8 * smoothEnv) * DEG, rz: -7 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
      mixamorigRightArm: {
        rx: (1.8 - 38 * smoothEnv) * DEG,
        ry: (3.5 + 12 * smoothEnv) * DEG,
        rz: (22.0 - 9 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 42 * smoothEnv) * DEG,
        ry: (12 * smoothEnv) * DEG,
        rz: 7 * DEG,
        twistY: (-64 + 54 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (3 - 9 * smoothEnv) * DEG, rz: 3 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.4s) — Composed Office Celebratory Sway & Light Clap
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const clap = Math.pow(Math.max(0, Math.cos(tau * 2)), 3);

  return {
    hipsOffset: {
      x: sway * 0.018,
      y: -0.006 - bounce * 0.01,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 5.0 * DEG,
        rz: sway * 2.6 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-2.5 - bounce * 4.2) * DEG,
        rz: (-1.1 - sway * 1.0) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-2.5 - bounce * 4.2) * DEG,
        rz: (1.1 - sway * 1.0) * DEG,
      },
      mixamorigLeftLeg: { rx: (4.4 + bounce * 8.0) * DEG },
      mixamorigRightLeg: { rx: (4.4 + bounce * 8.0) * DEG },
      mixamorigLeftFoot: { rx: (-1.9 - bounce * 3.8) * DEG },
      mixamorigRightFoot: { rx: (-1.9 - bounce * 3.8) * DEG },
      mixamorigSpine: {
        rx: (-0.8 + bounce * 1.2) * DEG,
        ry: -sway * 2.5 * DEG,
        rz: -sway * 1.6 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.0 * DEG, rz: -sway * 1.2 * DEG },
      mixamorigSpine2: { ry: -sway * 1.6 * DEG },
      mixamorigNeck: { rx: (bounce * 2.0) * DEG, rz: sway * 1.6 * DEG },
      mixamorigHead: {
        rx: (-0.7 + bounce * 2.8) * DEG,
        ry: sway * 3.4 * DEG,
        rz: sway * 2.6 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.1 + bounce * 1.6) * DEG },
      mixamorigRightShoulder: { rz: (1.1 - bounce * 1.6) * DEG },
      mixamorigLeftArm: {
        rx: (-15 - clap * 6) * DEG,
        ry: (-9 - clap * 8) * DEG,
        rz: -21.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-15 - clap * 6) * DEG,
        ry: (9 + clap * 8) * DEG,
        rz: 21.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-52 - clap * 10) * DEG,
        ry: (-28 - clap * 18) * DEG,
        rz: -10 * DEG,
        twistY: 56 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-52 - clap * 10) * DEG,
        ry: (28 + clap * 18) * DEG,
        rz: 10 * DEG,
        twistY: -56 * DEG,
      },
      mixamorigLeftHand: { rx: -4 * DEG },
      mixamorigRightHand: { rx: -4 * DEG },
    },
  };
}

/**
 * Builds the Performance Specialist (`perf`, 疯狂性能专家)'s full suite of custom Mixamo
 * `THREE.AnimationClip`s calibrated to her 1.67 m skeleton and the performance-zone
 * workstation desk & chair.
 */
export function buildPerfCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, PERF_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.2, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkFormalClip = sampleClip('Walk_Formal_Loop', 1.16, 24, frames, evalWalkFormalLoop);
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
