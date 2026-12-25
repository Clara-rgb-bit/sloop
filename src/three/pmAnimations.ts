import type * as THREE from 'three';
import type { OfficeAnimClipName } from './rigAdapter';
import {
  DEG,
  MIXAMO_CORE_ANIMATED_BONES,
  buildSittingRelaxedLoopClip,
  buildSittingStretchLoopClip,
  captureRestFrames,
  sampleClip,
  setClipWithAlias,
  type PoseMap,
  type PoseSample,
} from './mixamoAnimationFactory';

/**
 * Calibrated reference ground speed (m/s) for Product Manager's custom `Walk_Loop`
 * on his 1.76 m Mixamo skeleton (`public/models/characters/pm.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/pm.glb`:
 * - Cycle duration: 1.08 s (two brisk male strides, 0.493 m each)
 * - Measured horizontal foot travel per full cycle: 0.986 m
 * - Natural ground speed: 0.986 m / 1.08 s = 0.913 m/s -> 0.91 m/s
 *
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / PM_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` (1.48 m/s) and `BREAK_WALK_SPEED` (1.12 m/s) 1:1.
 */
export const PM_REF_WALK_SPEED = 0.91;

/**
 * Relaxed, hoodie-friendly arms-at-sides baseline for Product Manager:
 * `pm.glb` bind-pose upper arms sit at ~38.2° from vertical with a 0.381 m pullover-hoodie
 * shoulder span. Dropping ~29.5° lowers his arms cleanly alongside his charcoal hoodie and
 * slim trousers with zero torso/hoodie clipping, soft elbow bend, and inward-facing palms.
 */
function relaxedPmArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-2.2 + breath * 0.8) * DEG },
    mixamorigRightShoulder: { rz: (2.2 - breath * 0.8) * DEG },
    mixamorigLeftArm: {
      rx: (1.8 + breath * 0.5) * DEG,
      ry: -3 * DEG,
      rz: (-29.5 + breath * 0.6) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.8 + breath * 0.5) * DEG,
      ry: 3 * DEG,
      rz: (29.5 - breath * 0.6) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-12 - breath * 0.8) * DEG,
      rz: -6.5 * DEG,
      twistY: 74 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-12 - breath * 0.8) * DEG,
      rz: 6.5 * DEG,
      twistY: -74 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.5 * DEG },
  };
}

/**
 * Grounded, natural male standing stance for Product Manager:
 * `pm.glb` bind-pose legs splay slightly outward (~5.22°, ankle sep 0.263 m, toe sep 0.359 m).
 * Gently adducting thighs (-2.4° / +2.4°) brings his white sneakers into a relaxed ~0.20 m
 * stance with balanced weight and zero floor penetration.
 */
function composedPmStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: 0.005 + sway * 0.005,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: 1.4 * DEG + sway * 0.9 * DEG,
        rz: (-0.9 + sway * 0.5) * DEG,
      },
      // Left leg bears slightly more weight (grounded & straight)
      mixamorigLeftUpLeg: {
        rx: 0.5 * DEG,
        ry: 2.0 * DEG,
        rz: (-2.4 - sway * 0.4) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.5 * DEG },
      mixamorigLeftFoot: { rx: -2.0 * DEG, rz: 2.0 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right leg slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.8 * DEG,
        ry: -2.4 * DEG,
        rz: (2.4 - sway * 0.4) * DEG,
      },
      mixamorigRightLeg: { rx: 4.8 * DEG },
      mixamorigRightFoot: { rx: -2.0 * DEG, rz: -2.0 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Comfortable male seated lower-body pose for Product Manager:
 * Calibrated to `pm.glb`'s 0.880 m bind-pose hip height (`hipsOffset.y = -0.385` -> 0.495 m)
 * so thighs rest cleanly on 0.48 m lounge sofa / office chair cushions (and adapt smoothly
 * to 0.45 m lounge accent & meeting chairs via `resolveSeatSurfaceY`) with sneakers flat at y = 0.
 */
function relaxedPmSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.385, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.5 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -87 * DEG, ry: -2 * DEG, rz: -1.2 * DEG },
      mixamorigRightUpLeg: { rx: -87 * DEG, ry: 2 * DEG, rz: 1.2 * DEG },
      mixamorigLeftLeg: { rx: 88 * DEG, rz: 0.8 * DEG },
      mixamorigRightLeg: { rx: 88 * DEG, rz: -0.8 * DEG },
      mixamorigLeftFoot: { rx: -1 * DEG },
      mixamorigRightFoot: { rx: -1 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.0s) — Approachable, Relaxed PM Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric gaze micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = composedPmStandingLegs(slowSway);
  const arms = relaxedPmArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.9°) and ry (+1.4°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.7 - breath * 0.5) * DEG,
        rz: (0.9 - slowSway * 0.5) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.5 - breath * 0.7) * DEG,
        ry: (-0.7 - slowSway * 0.45) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.8) * DEG,
        ry: (-0.7 - slowSway * 0.45) * DEG,
      },
      mixamorigNeck: {
        rx: (1.0 + breath * 0.4) * DEG,
        ry: headLook * 2.4 * DEG,
        rz: headMicroTilt * 0.35 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 3.0 * DEG,
        rz: headMicroTilt * 0.45 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Expressive Product-Review & Roadmap Presentation
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.35);
  // Alternating open-palm presentation gestures (slightly more expressive than Dev Lead)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2 + 0.2);

  const legs = composedPmStandingLegs(sway * 0.8);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.4 - breath * 0.4) * DEG,
        ry: (gRight * 2.6 - gLeft * 2.2) * DEG,
        rz: 0.5 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.2 - breath * 0.6) * DEG,
        ry: (gRight * 2.4 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.8 - breath * 0.7) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.6) * DEG,
      },
      mixamorigNeck: {
        rx: (1.6 + nod * 2.4) * DEG,
        ry: Math.sin(tau) * 3.8 * DEG,
        rz: Math.sin(tau) * 1.1 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 3.0) * DEG,
        ry: Math.sin(tau) * 4.4 * DEG,
        rz: Math.sin(tau) * 1.3 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + gLeft * 3.2) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - gRight * 3.2) * DEG },
      // Hoodie-safe upper arm angles lifting cleanly forward during product-wall emphasis
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 20) * DEG,
        ry: (-4 - gLeft * 9) * DEG,
        rz: (-28.5 + gLeft * 3.5) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 22) * DEG,
        ry: (4 + gRight * 11) * DEG,
        rz: (28.5 - gRight * 3.5) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 32) * DEG,
        ry: (-10 - gLeft * 14) * DEG,
        rz: -7.5 * DEG,
        twistY: (54 - gLeft * 38) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 36) * DEG,
        ry: (10 + gRight * 16) * DEG,
        rz: 7.5 * DEG,
        twistY: (-54 + gRight * 42) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 9) * DEG, rz: -2.5 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 11) * DEG, rz: 2.5 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.08s) — Brisk, Nimble Male PM Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Brisk male PM stride:
  // Thigh swings between -22° (forward heel-strike) and +17° (rear push-off) -> ~39° arc
  const leftHipRx = (-2.5 - 19.5 * s) * DEG;
  const rightHipRx = (-2.5 + 19.5 * s) * DEG;

  // Clean swing-phase knee flexion (peak ~40°) and steady stance (3.5°–6°)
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
  const hipBobY = 0.014 + 0.011 * doubleFreq;
  const hipSwayX = -0.007 * s;
  const hipYaw = 4.2 * s * DEG;
  const hipRoll = -1.4 * s * DEG;

  // Relaxed opposite arm swing alongside pullover hoodie
  const leftArmSwing = (1.5 + 17.0 * s) * DEG;
  const rightArmSwing = (1.5 - 17.0 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 2.0 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.5 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.8 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.9 * DEG,
        ry: -2.4 * s * DEG,
        rz: 0.6 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.4 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.3 * DEG,
        ry: 1.2 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.9 + 0.8 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2.2 + 0.8 * c) * DEG },
      mixamorigRightShoulder: { rz: (2.2 - 0.8 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -3 * DEG,
        rz: -28.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 3 * DEG,
        rz: 28.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-13 - 9 * Math.max(0, -s)) * DEG,
        rz: -6.5 * DEG,
        twistY: 74 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-13 - 9 * Math.max(0, s)) * DEG,
        rz: 6.5 * DEG,
        twistY: -74 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.5 * DEG },
      // Natural straight foot track correcting bind-pose leg splay
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -2.4 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 2.4 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 2.0 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -2.0 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.0s) — Comfortable Seated PM Lounge / Desk Posture
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const headScan = Math.sin(tau);

  const legs = relaxedPmSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (3.0 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (2.4 - breath * 0.6) * DEG },
      mixamorigSpine2: { rx: (1.8 - breath * 0.6) * DEG },
      mixamorigNeck: {
        rx: (2.6 + breath * 0.4) * DEG,
        ry: headScan * 2.8 * DEG,
        rz: headScan * 0.3 * DEG,
      },
      mixamorigHead: {
        rx: (3.0 - breath * 0.5) * DEG,
        ry: headScan * 3.6 * DEG,
        rz: headScan * 0.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + breath * 0.7) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - breath * 0.7) * DEG },
      // Empty-handed relaxed arms resting comfortably above thighs / armrests
      mixamorigLeftArm: {
        rx: (-20 + breath * 0.6) * DEG,
        ry: -6 * DEG,
        rz: -26.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-20 + breath * 0.6) * DEG,
        ry: 6 * DEG,
        rz: 26.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-46 - breath * 1.0) * DEG,
        ry: -20 * DEG,
        rz: -7 * DEG,
        twistY: 96 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-46 - breath * 1.0) * DEG,
        ry: 20 * DEG,
        rz: 7 * DEG,
        twistY: -96 * DEG,
      },
      mixamorigLeftHand: { rx: (3 + breath * 0.8) * DEG },
      mixamorigRightHand: { rx: (3 + breath * 0.8) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Lounge / Meeting Product Chat
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedPmSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.6 - breath * 0.4) * DEG,
        ry: (gRight * 2.6 - gLeft * 2.2) * DEG,
      },
      mixamorigSpine1: {
        rx: (2.0 - breath * 0.6) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.4 - breath * 0.6) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.8 + nod * 2.2) * DEG,
        ry: Math.sin(tau + 0.3) * 4.2 * DEG,
        rz: Math.cos(tau) * 1.6 * DEG,
      },
      mixamorigHead: {
        rx: (1.2 + nod * 2.8) * DEG,
        ry: Math.sin(tau + 0.3) * 4.8 * DEG,
        rz: Math.cos(tau) * 2.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + gLeft * 2.6) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - gRight * 2.6) * DEG },
      // Empty-handed natural seated gestures
      mixamorigLeftArm: {
        rx: (-13 - gLeft * 16) * DEG,
        ry: (-6 - gLeft * 8) * DEG,
        rz: -32.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-13 - gRight * 18) * DEG,
        ry: (6 + gRight * 10) * DEG,
        rz: 32.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-24 - gLeft * 38) * DEG,
        ry: (-24 - gLeft * 10) * DEG,
        rz: -14 * DEG,
        twistY: (82 - gLeft * 44) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 42) * DEG,
        ry: (24 + gRight * 12) * DEG,
        rz: 14 * DEG,
        twistY: (-82 + gRight * 48) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 8) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Friendly PM Handoff / Whiteboard Pointing Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = composedPmStandingLegs(smoothEnv * 0.35);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: 2.8 * smoothEnv * DEG, ry: 3.6 * smoothEnv * DEG },
      mixamorigSpine1: { rx: 2.4 * smoothEnv * DEG, ry: 2.8 * smoothEnv * DEG },
      mixamorigSpine2: { rx: 1.6 * smoothEnv * DEG },
      mixamorigNeck: { rx: 3.2 * smoothEnv * DEG },
      mixamorigHead: { rx: 5.0 * smoothEnv * DEG, rz: -1.4 * smoothEnv * DEG },
      mixamorigLeftShoulder: { rz: -2.2 * DEG },
      mixamorigRightShoulder: { rz: (2.2 - 3.6 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.8 - 3 * smoothEnv) * DEG, ry: -3 * DEG, rz: -29.5 * DEG },
      mixamorigLeftForeArm: { rx: (-12 - 6 * smoothEnv) * DEG, rz: -6.5 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
      mixamorigRightArm: {
        rx: (1.8 - 36 * smoothEnv) * DEG,
        ry: (3 + 10 * smoothEnv) * DEG,
        rz: (29.5 - 4 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 28 * smoothEnv) * DEG,
        ry: 12 * smoothEnv * DEG,
        rz: 6.5 * DEG,
        twistY: (-64 + 46 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 10 * smoothEnv) * DEG, rz: 2.5 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.3s) — Upbeat PM Release Celebration Bounce & Clap
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.017,
      y: -0.006 - bounce * 0.012,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.8 * DEG,
        rz: sway * 2.2 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.8) * DEG,
        rz: (-2.4 - sway * 1.0) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.8) * DEG,
        rz: (2.4 - sway * 1.0) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 9.0) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 9.0) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 4.2) * DEG, rz: 2.0 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 4.2) * DEG, rz: -2.0 * DEG },
      mixamorigSpine: {
        rx: (-0.8 + bounce * 1.4) * DEG,
        ry: -sway * 2.4 * DEG,
        rz: -sway * 1.4 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.0 * DEG, rz: -sway * 1.0 * DEG },
      mixamorigSpine2: { ry: -sway * 1.6 * DEG },
      mixamorigNeck: { rx: bounce * 2.6 * DEG, rz: sway * 1.4 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 4.0) * DEG,
        ry: sway * 3.2 * DEG,
        rz: sway * 2.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + bounce * 2.2) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - bounce * 2.2) * DEG },
      mixamorigLeftArm: {
        rx: (-15 - pump * 10) * DEG,
        ry: (-8 - pump * 8) * DEG,
        rz: -27.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-17 - pump * 12) * DEG,
        ry: (8 + pump * 8) * DEG,
        rz: 27.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-54 - pump * 14) * DEG,
        ry: (-24 - pump * 16) * DEG,
        rz: -8 * DEG,
        twistY: 54 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-56 - pump * 16) * DEG,
        ry: (24 + pump * 16) * DEG,
        rz: 8 * DEG,
        twistY: -54 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds Product Manager's full suite of custom persona-aligned `THREE.AnimationClip`s directly
 * from his Mixamo `mixamorig*` bind-pose skeleton (`targetRoot`).
 */
export function buildPmCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.0, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.08, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.0, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.6,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedPmSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.3, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  setClipWithAlias(clips, 'Walk_Loop', walkClip, 'Walk_Formal_Loop');
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Sitting_Relaxed_Loop', sittingRelaxedClip);
  clips.set('Sitting_Stretch_Loop', sittingStretchClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
