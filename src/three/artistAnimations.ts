import * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';

/**
 * Calibrated reference ground speed (m/s) for Artist (美工妹子)'s custom `Walk_Formal_Loop`
 * on her 1.66 m Mixamo skeleton.
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/artist.glb`:
 * - Cycle duration: 1.14 s (two light, pleated-mini-skirt-safe feminine steps, 0.483 m each)
 * - Measured horizontal foot travel per full cycle: 0.966 m
 * - Natural ground speed: 0.966 m / 1.14 s = 0.847 m/s -> 0.85 m/s
 *
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / ARTIST_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` (1.48 m/s) and `BREAK_WALK_SPEED` (1.12 m/s) 1:1.
 */
export const ARTIST_REF_WALK_SPEED = 0.85;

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

const ARTIST_ANIMATED_BONES = [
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
 * Shared baseline relaxed arm-at-sides pose for Artist (drops her 34.9° Mixamo A-pose arms
 * ~26° cleanly alongside her knit sweater & pleated mini skirt with zero clipping, soft
 * natural elbow bend, and pronated forearms so palms face gently inward).
 */
function relaxedArtistArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.5 + breath * 1.0) * DEG },
    mixamorigRightShoulder: { rz: (1.5 - breath * 1.0) * DEG },
    mixamorigLeftArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: -4 * DEG,
      rz: (-26.0 + breath * 0.6) * DEG,
    },
    mixamorigRightArm: {
      rx: (2.0 + breath * 0.5) * DEG,
      ry: 4 * DEG,
      rz: (26.0 - breath * 0.6) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-15 - breath * 0.9) * DEG,
      rz: -9 * DEG,
      twistY: 66 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-15 - breath * 0.9) * DEG,
      rz: 9 * DEG,
      twistY: -66 * DEG,
    },
    mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
    mixamorigRightHand: { rx: 3 * DEG, rz: 3 * DEG },
  };
}

/**
 * Shared light, graceful feminine standing lower-body stance for Artist:
 * narrow stance in Mary Jane shoes, gentle asymmetric weight shift, grounded cleanly at y = 0.
 */
function gracefulStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: 0.007 + sway * 0.005,
      y: -0.003,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: 2.0 * DEG + sway * 1.1 * DEG,
        rz: (-1.5 + sway * 0.6) * DEG,
      },
      // Left leg bears primary weight (straight, lightly adducted)
      mixamorigLeftUpLeg: {
        rx: 0.5 * DEG,
        ry: 3.0 * DEG,
        rz: (-1.2 - sway * 0.4) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.5 * DEG },
      mixamorigLeftFoot: { rx: -2.0 * DEG, rz: 0.8 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right leg slightly softened & poised
      mixamorigRightUpLeg: {
        rx: -4.0 * DEG,
        ry: -4.0 * DEG,
        rz: (1.6 - sway * 0.4) * DEG,
      },
      mixamorigRightLeg: { rx: 6.5 * DEG },
      mixamorigRightFoot: { rx: -2.5 * DEG, rz: -1.0 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Shared neat seated lower-body pose for Artist at Zone 5C `artist-creative-desk`:
 * knees & thighs neatly together (pleated mini-skirt safe), shins vertical/slightly tucked,
 * Mary Jane shoes planted flush at y = 0, and hips lowered cleanly onto the 0.48 m chair seat.
 */
function neatArtistSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.365, z: 0.065 },
    bones: {
      mixamorigHips: { rx: -2 * DEG, ry: 0, rz: 0 },
      // Thighs forward (-84°) and neatly adducted together for pleated mini skirt
      mixamorigLeftUpLeg: { rx: -84 * DEG, ry: 2 * DEG, rz: -2.2 * DEG },
      mixamorigRightUpLeg: { rx: -84 * DEG, ry: -2 * DEG, rz: 2.2 * DEG },
      // Shins bent 90° so Mary Jane shoes plant cleanly on floor at y = 0
      mixamorigLeftLeg: { rx: 90 * DEG, rz: 1.2 * DEG },
      mixamorigRightLeg: { rx: 90 * DEG, rz: -1.2 * DEG },
      mixamorigLeftFoot: { rx: -6 * DEG },
      mixamorigRightFoot: { rx: -6 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.0s) — Light, Graceful Feminine Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau - 0.5);
  const headLook = Math.sin(tau + 0.35);
  const headTilt = Math.cos(tau + 0.7);

  const legs = gracefulStandingLegs(slowSway);
  const arms = relaxedArtistArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (-1.0 - breath * 0.5) * DEG,
        rz: (1.0 - slowSway * 0.4) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.8 - breath * 0.8) * DEG,
        ry: -1.0 * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.5 - breath * 1.0) * DEG,
        ry: -0.8 * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + breath * 0.5) * DEG,
        ry: headLook * 3.2 * DEG,
        rz: headTilt * 1.6 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 4.2 * DEG,
        rz: headTilt * 2.2 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Expressive Visual Designer Conversational Gestures
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.4);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.8));
  const nod = Math.sin(tau * 2 + 0.25);

  const legs = gracefulStandingLegs(sway * 0.8);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.5 - breath * 0.5) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.2) * DEG,
        rz: 0.8 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.2 - breath * 0.7) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.2) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.0 - breath * 0.8) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
      },
      mixamorigNeck: {
        rx: (1.8 + nod * 2.4) * DEG,
        ry: Math.sin(tau + 0.4) * 4.5 * DEG,
        rz: Math.cos(tau) * 2.5 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 3.2) * DEG,
        ry: Math.sin(tau + 0.4) * 5.2 * DEG,
        rz: Math.cos(tau) * 3.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 3.5) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 3.5) * DEG },
      mixamorigLeftArm: {
        rx: (-5 - gLeft * 17) * DEG,
        ry: (-6 - gLeft * 10) * DEG,
        rz: (-25 + gLeft * 2.5) * DEG,
      },
      mixamorigRightArm: {
        rx: (-6 - gRight * 19) * DEG,
        ry: (6 + gRight * 12) * DEG,
        rz: (25 - gRight * 2.5) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-24 - gLeft * 28) * DEG,
        ry: (-14 - gLeft * 16) * DEG,
        rz: -10 * DEG,
        twistY: (56 - gLeft * 36) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-26 - gRight * 32) * DEG,
        ry: (14 + gRight * 18) * DEG,
        rz: 10 * DEG,
        twistY: (-56 + gRight * 40) * DEG,
      },
      mixamorigLeftHand: { rx: (4 - gLeft * 8) * DEG, rz: -4 * DEG },
      mixamorigRightHand: { rx: (4 - gRight * 10) * DEG, rz: 4 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Formal_Loop (1.14s) — Light Graceful Stride (Pleated Mini-Skirt Safe)
// ============================================================================
function evalWalkFormalLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Moderate thigh swing (-18° forward heel-strike to +14° rear push-off)
  // keeps hip flexion graceful and avoids pleated mini skirt clipping
  const leftHipRx = (-2.0 - 16.0 * s) * DEG;
  const rightHipRx = (-2.0 + 16.0 * s) * DEG;

  // Clean swing-phase knee flexion (peak ~32°) and near-straight stance
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.0 + 29 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.0 + 29 * Math.pow(rightSwing, 1.35)) * DEG;

  // Smooth heel-to-toe ankle roll in Mary Jane shoes
  const leftFootRx = (-3.0 + 8.5 * Math.max(0, s) - 7.5 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-3.0 + 8.5 * Math.max(0, -s) - 7.5 * Math.max(0, s)) * DEG;
  const leftToeRx = 11 * Math.max(0, -s) * DEG;
  const rightToeRx = 11 * Math.max(0, s) * DEG;

  // Gentle vertical hip bob keeping stance foot grounded at y >= 0
  const hipBobY = 0.011 + 0.009 * doubleFreq;
  const hipSwayX = -0.01 * s;
  const hipYaw = 4.0 * s * DEG;
  const hipRoll = -2.2 * s * DEG;

  // Light opposite arm swing at sides
  const leftArmSwing = (2 + 13.0 * s) * DEG;
  const rightArmSwing = (2 - 13.0 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.8 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.2 * DEG,
        ry: -1.9 * s * DEG,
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
        rx: -1.2 * DEG,
        ry: 1.1 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.8 + 0.7 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + 0.7 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - 0.7 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -4 * DEG,
        rz: -25.0 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 4 * DEG,
        rz: 25.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-15 - 6.5 * Math.max(0, -s)) * DEG,
        rz: -9 * DEG,
        twistY: 64 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-15 - 6.5 * Math.max(0, s)) * DEG,
        rz: 9 * DEG,
        twistY: -64 * DEG,
      },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
      mixamorigRightHand: { rx: 3 * DEG, rz: 3 * DEG },
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.6 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.6 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 0.9 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -0.9 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.0s) — Zone 5C Creative Pen-Tablet Sketching & Drawing
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Smooth, organic pen-tablet drawing micro-motion (right hand sketching strokes, left hand resting near shortcut dial)
  const sketchX = Math.sin(tau * 3);
  const sketchZ = Math.cos(tau * 2 + 0.4);
  const dialTap = Math.sin(tau * 2 - 0.6);
  // Gentle gaze switching between dual monitors and pen tablet
  const headScan = Math.sin(tau + 0.4);
  const headLookDown = Math.sin(tau * 2) * 0.5 + 0.5;

  const legs = neatArtistSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Attentive slight forward lean toward the pen tablet & dual creative monitors
      mixamorigSpine: { rx: (3.5 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (3.0 - breath * 0.5) * DEG },
      mixamorigSpine2: { rx: (2.2 - breath * 0.6) * DEG },
      mixamorigNeck: {
        rx: (4.0 + headLookDown * 2.0 + breath * 0.4) * DEG,
        ry: headScan * 4.0 * DEG,
      },
      mixamorigHead: {
        rx: (4.5 + headLookDown * 2.5 - breath * 0.4) * DEG,
        ry: headScan * 5.5 * DEG,
        rz: Math.cos(tau) * 1.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + breath * 0.7) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - breath * 0.7) * DEG },
      // Left arm rests lightly near the pen-tablet express key / shortcut area (y ≈ 0.80 m, dz ≈ 0.44 m)
      mixamorigLeftArm: {
        rx: (-35 + dialTap * 0.7) * DEG,
        ry: -8 * DEG,
        rz: -22 * DEG,
      },
      // Right arm positioned for creative stylus sketching over pen tablet (y ≈ 0.80 m, dz ≈ 0.46 m)
      mixamorigRightArm: {
        rx: (-37 + sketchZ * 1.4) * DEG,
        ry: (10 + sketchX * 1.6) * DEG,
        rz: 22 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-57 + dialTap * 1.6) * DEG,
        ry: -20 * DEG,
        rz: -8 * DEG,
        twistY: 126 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-55 + sketchZ * 2.6) * DEG,
        ry: (22 + sketchX * 3.2) * DEG,
        rz: 8 * DEG,
        twistY: -120 * DEG,
      },
      mixamorigLeftHand: { rx: (5 + dialTap * 2.0) * DEG },
      mixamorigRightHand: {
        rx: (7 + sketchZ * 3.5) * DEG,
        ry: sketchX * 4.5 * DEG,
      },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Creative Review & Discussion
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.8));
  const nod = Math.sin(tau * 2);

  const legs = neatArtistSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.5 - breath * 0.5) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine1: {
        rx: (2.0 - breath * 0.6) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.5 - breath * 0.7) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.5) * DEG,
      },
      mixamorigNeck: {
        rx: (2.0 + nod * 2.2) * DEG,
        ry: Math.sin(tau + 0.3) * 4.5 * DEG,
        rz: Math.cos(tau) * 2.0 * DEG,
      },
      mixamorigHead: {
        rx: (1.5 + nod * 3.0) * DEG,
        ry: Math.sin(tau + 0.3) * 5.2 * DEG,
        rz: Math.cos(tau) * 2.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 3.0) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 3.0) * DEG },
      // Arms raised cleanly above the 0.775 m desk surface while conversing
      mixamorigLeftArm: {
        rx: (-32 - gLeft * 14) * DEG,
        ry: (-8 - gLeft * 8) * DEG,
        rz: -22 * DEG,
      },
      mixamorigRightArm: {
        rx: (-32 - gRight * 18) * DEG,
        ry: (8 + gRight * 10) * DEG,
        rz: 22 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-72 - gLeft * 16) * DEG,
        ry: (-24 - gLeft * 10) * DEG,
        rz: -10 * DEG,
        twistY: (72 - gLeft * 44) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-72 - gRight * 18) * DEG,
        ry: (24 + gRight * 12) * DEG,
        rz: 10 * DEG,
        twistY: (-72 + gRight * 46) * DEG,
      },
      mixamorigLeftHand: { rx: (-4 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-4 - gRight * 8) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Graceful Presenting / Design Showcase Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = gracefulStandingLegs(smoothEnv * 0.4);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (3.2 * smoothEnv) * DEG, ry: (3.8 * smoothEnv) * DEG },
      mixamorigSpine1: { rx: (2.8 * smoothEnv) * DEG, ry: (2.8 * smoothEnv) * DEG },
      mixamorigSpine2: { rx: (1.8 * smoothEnv) * DEG },
      mixamorigNeck: { rx: (3.2 * smoothEnv) * DEG },
      mixamorigHead: { rx: (4.5 * smoothEnv) * DEG, rz: (-2.5 * smoothEnv) * DEG },
      mixamorigLeftShoulder: { rz: -1.5 * DEG },
      mixamorigRightShoulder: { rz: (1.5 - 3.8 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (2 - 4 * smoothEnv) * DEG, ry: -4 * DEG, rz: -26.0 * DEG },
      mixamorigLeftForeArm: { rx: (-15 - 8 * smoothEnv) * DEG, rz: -9 * DEG, twistY: 66 * DEG },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -3 * DEG },
      mixamorigRightArm: {
        rx: (2 - 36 * smoothEnv) * DEG,
        ry: (4 + 14 * smoothEnv) * DEG,
        rz: (26.0 - 4 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-15 - 32 * smoothEnv) * DEG,
        ry: (18 * smoothEnv) * DEG,
        rz: 9 * DEG,
        twistY: (-66 + 60 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (3 - 12 * smoothEnv) * DEG, rz: 3 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.4s) — Light Cheerful Studio Celebratory Sway & Clap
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
        rz: sway * 3.2 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-2.5 - bounce * 4.5) * DEG,
        rz: (-1.5 - sway * 1.4) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-2.5 - bounce * 4.5) * DEG,
        rz: (1.5 - sway * 1.4) * DEG,
      },
      mixamorigLeftLeg: { rx: (4.5 + bounce * 8.5) * DEG },
      mixamorigRightLeg: { rx: (4.5 + bounce * 8.5) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 4) * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 4) * DEG },
      mixamorigSpine: {
        rx: (-1 + bounce * 1.4) * DEG,
        ry: -sway * 2.8 * DEG,
        rz: -sway * 1.8 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.4 * DEG, rz: -sway * 1.4 * DEG },
      mixamorigSpine2: { ry: -sway * 1.8 * DEG },
      mixamorigNeck: { rx: (bounce * 2.2) * DEG, rz: sway * 2 * DEG },
      mixamorigHead: {
        rx: (-1 + bounce * 3.2) * DEG,
        ry: sway * 4.2 * DEG,
        rz: sway * 3.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1 + bounce * 2) * DEG },
      mixamorigRightShoulder: { rz: (1 - bounce * 2) * DEG },
      mixamorigLeftArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (-10 - clap * 10) * DEG,
        rz: -24 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (10 + clap * 10) * DEG,
        rz: 24 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-56 - clap * 10) * DEG,
        ry: (-32 - clap * 20) * DEG,
        rz: -12 * DEG,
        twistY: 56 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-56 - clap * 10) * DEG,
        ry: (32 + clap * 20) * DEG,
        rz: 12 * DEG,
        twistY: -56 * DEG,
      },
      mixamorigLeftHand: { rx: -4 * DEG },
      mixamorigRightHand: { rx: -4 * DEG },
    },
  };
}

/**
 * Builds Artist (美工妹子)'s full suite of custom persona-aligned `THREE.AnimationClip`s
 * directly from her Mixamo `mixamorig*` bind-pose skeleton (`targetRoot`).
 */
export function buildArtistCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, ARTIST_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.0, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkFormalClip = sampleClip('Walk_Formal_Loop', 1.14, 24, frames, evalWalkFormalLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.0, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.6,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.4, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  clips.set('Walk_Formal_Loop', walkFormalClip);
  // Provide Walk_Loop alias so any fallback walk request uses Artist's graceful stride
  clips.set('Walk_Loop', walkFormalClip.clone());
  clips.get('Walk_Loop')!.name = 'Walk_Loop';
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
