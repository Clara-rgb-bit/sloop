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
 * Calibrated reference ground speed (m/s) for QA Engineer (`qa-eng` / `temp-test-engineer`)
 * custom `Walk_Loop` on his 1.75 m Mixamo skeleton (`public/models/characters/qa-eng.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/qa-eng.glb`:
 * - Cycle duration: 1.02 s (two brisk, grounded athletic-sneaker strides)
 * - Calibrated so foot ground velocity matches `WALK_SPEED` (1.48 m/s) and
 *   `BREAK_WALK_SPEED` (1.12 m/s) 1:1 via `GlbSkinnedRigAdapter`.
 */
export const QA_ENG_REF_WALK_SPEED = 1.06;

/**
 * Relaxed utility-shirt arms-at-sides baseline for QA Engineer (`qa-eng`):
 * `qa-eng.glb` bind-pose upper arms sit at ~36.4° from vertical with a 0.334 m
 * shoulder span (rolled-sleeve safety-orange utility shirt silhouette). Dropping
 * ~28.0° lowers his arms cleanly alongside his utility shirt and black cargo pants
 * with zero torso/hip clipping, soft elbow bend, and natural inward-facing palms.
 */
function relaxedQaEngArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.4 + breath * 0.6) * DEG },
    mixamorigRightShoulder: { rz: (1.4 - breath * 0.6) * DEG },
    mixamorigLeftArm: {
      rx: (1.4 + breath * 0.5) * DEG,
      ry: -2.0 * DEG,
      rz: (-28.0 + breath * 0.55) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.4 + breath * 0.5) * DEG,
      ry: 2.0 * DEG,
      rz: (28.0 - breath * 0.55) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11.5 - breath * 0.8) * DEG,
      rz: -4.5 * DEG,
      twistY: 68 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11.5 - breath * 0.8) * DEG,
      rz: 4.5 * DEG,
      twistY: -68 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
  };
}

/**
 * Grounded, alert standing stance for QA Engineer (`qa-eng`):
 * `qa-eng.glb` bind-pose legs have ~3.23° thigh splay (ankle sep 0.258 m, toe sep 0.345 m).
 * Gently adducting thighs (-1.8° / +1.8°) brings his athletic sneakers into a
 * balanced ~0.20 m stance with crisp readiness and zero floor penetration.
 */
function groundedQaEngStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: 0.004 + sway * 0.004,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: 1.0 * DEG + sway * 0.7 * DEG,
        rz: (-0.6 + sway * 0.45) * DEG,
      },
      // Left sneaker planted firmly
      mixamorigLeftUpLeg: {
        rx: 0.4 * DEG,
        ry: 1.0 * DEG,
        rz: (-1.8 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.4 * DEG },
      mixamorigLeftFoot: { rx: -1.8 * DEG, rz: 1.6 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right sneaker slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.0 * DEG,
        ry: -1.4 * DEG,
        rz: (1.8 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 3.8 * DEG },
      mixamorigRightFoot: { rx: -1.8 * DEG, rz: -1.6 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Ergonomic seated lower-body pose for QA Engineer (`qa-eng`):
 * Calibrated to `qa-eng.glb`'s 0.939 m bind-pose hip height (`hipsOffset.y = -0.392` -> 0.547 m hips,
 * 0.496 m thigh centerline) so thighs rest cleanly on 0.48 m workstation / lounge sofa cushions
 * (and adapt smoothly to 0.45 m meeting & lounge accent chairs via `resolveSeatSurfaceY`) with
 * athletic sneakers planted flat at floor level.
 */
function relaxedQaEngSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.392, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.2 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -88 * DEG, ry: -1.2 * DEG, rz: -1.4 * DEG },
      mixamorigRightUpLeg: { rx: -88 * DEG, ry: 1.2 * DEG, rz: 1.4 * DEG },
      mixamorigLeftLeg: { rx: 80 * DEG, rz: 0.8 * DEG },
      mixamorigRightLeg: { rx: 80 * DEG, rz: -0.8 * DEG },
      mixamorigLeftFoot: { rx: 8 * DEG },
      mixamorigRightFoot: { rx: 8 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.1s) — Alert, Grounded QA Tester Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric observant micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = groundedQaEngStandingLegs(slowSway);
  const arms = relaxedQaEngArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.6°) and ry (+1.0°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.4 - breath * 0.5) * DEG,
        rz: (0.6 - slowSway * 0.45) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.5 - breath * 0.65) * DEG,
        ry: (-0.5 - slowSway * 0.35) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.75) * DEG,
        ry: (-0.5 - slowSway * 0.35) * DEG,
      },
      mixamorigNeck: {
        rx: (1.0 + breath * 0.4) * DEG,
        ry: headLook * 2.1 * DEG,
        rz: headMicroTilt * 0.35 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 2.6 * DEG,
        rz: headMicroTilt * 0.45 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Natural Empty-Handed Bug-Triage Walkthrough
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.3);
  // Crisp, natural open-palm repro-step & QA triage gestures (empty-handed)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.88));
  const nod = Math.sin(tau * 2 + 0.15);

  const legs = groundedQaEngStandingLegs(sway * 0.7);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.1 - breath * 0.4) * DEG,
        ry: (gRight * 2.1 - gLeft * 1.9) * DEG,
        rz: 0.35 * DEG,
      },
      mixamorigSpine1: {
        rx: (0.9 - breath * 0.6) * DEG,
        ry: (gRight * 1.9 - gLeft * 1.7) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.6 - breath * 0.7) * DEG,
        ry: (gRight * 1.5 - gLeft * 1.3) * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + nod * 2.1) * DEG,
        ry: Math.sin(tau) * 3.1 * DEG,
        rz: Math.sin(tau) * 0.9 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.6) * DEG,
        ry: Math.sin(tau) * 3.7 * DEG,
        rz: Math.sin(tau) * 1.1 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.5) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.5) * DEG },
      // Empty-handed natural QA triage gestures clearing rolled-sleeve shirt
      mixamorigLeftArm: {
        rx: (-5 - gLeft * 17) * DEG,
        ry: (-3.0 - gLeft * 7.2) * DEG,
        rz: (-27.0 + gLeft * 2.8) * DEG,
      },
      mixamorigRightArm: {
        rx: (-6 - gRight * 19) * DEG,
        ry: (3.0 + gRight * 9.2) * DEG,
        rz: (27.0 - gRight * 2.8) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 29) * DEG,
        ry: (-9 - gLeft * 10) * DEG,
        rz: -5.2 * DEG,
        twistY: (52 - gLeft * 30) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 32) * DEG,
        ry: (9 + gRight * 12) * DEG,
        rz: 5.2 * DEG,
        twistY: (-52 + gRight * 34) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 7.5) * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 8.5) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.02s) — Brisk, Grounded QA Tester Athletic-Sneaker Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Brisk athletic sneaker stride:
  // Thigh swings between -22.5° (forward heel-strike) and +17.5° (rear push-off) -> ~40° arc
  const leftHipRx = (-2.5 - 20.0 * s) * DEG;
  const rightHipRx = (-2.5 + 20.0 * s) * DEG;

  // Crisp swing-phase knee flexion (peak ~40.5°) and grounded stance (3.5°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.5 + 37.0 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 37.0 * Math.pow(rightSwing, 1.35)) * DEG;

  // Responsive heel-to-toe sneaker roll
  const leftFootRx = (-2.6 + 9.5 * Math.max(0, s) - 8.5 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-2.6 + 9.5 * Math.max(0, -s) - 8.5 * Math.max(0, s)) * DEG;
  const leftToeRx = 12.0 * Math.max(0, -s) * DEG;
  const rightToeRx = 12.0 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance sneaker & toe stay grounded at y >= 0
  const hipBobY = 0.015 + 0.011 * doubleFreq;
  const hipSwayX = -0.0055 * s;
  const hipYaw = 3.8 * s * DEG;
  const hipRoll = -1.1 * s * DEG;

  // Brisk opposite arm swing clearing safety-orange shirt & black cargo pants
  const leftArmSwing = (1.5 + 16.5 * s) * DEG;
  const rightArmSwing = (1.5 - 16.5 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.8 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.3 * DEG,
        ry: -1.9 * s * DEG,
        rz: 0.6 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.9 * DEG,
        ry: -2.1 * s * DEG,
        rz: 0.45 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -1.9 * s * DEG,
        rz: 0.35 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.1 * DEG,
        ry: 0.9 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.8 + 0.6 * doubleFreq) * DEG,
        ry: 0.7 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + 0.65 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 0.65 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -2.0 * DEG,
        rz: -27.0 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 2.0 * DEG,
        rz: 27.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12.5 - 8.5 * Math.max(0, -s)) * DEG,
        rz: -4.5 * DEG,
        twistY: 68 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12.5 - 8.5 * Math.max(0, s)) * DEG,
        rz: 4.5 * DEG,
        twistY: -68 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
      // Straight athletic-sneaker track correcting bind-pose leg splay
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.8 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.8 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 1.6 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -1.6 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (3.7s) — Attentive Bug-Triage & Test-Runner Typing Posture
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Crisp, attentive automated-test & bug-triage typing cadence
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.9);
  // Attentive dual-monitor test-log scan centered cleanly at ry = 0, rz = 0 at phase = 0
  const headScan = Math.sin(tau);

  const legs = relaxedQaEngSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Attentive ergonomic forward bug-triage posture toward QA inspection dual monitors
      mixamorigSpine: { rx: (3.8 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (3.0 - breath * 0.55) * DEG },
      mixamorigSpine2: { rx: (2.2 - breath * 0.55) * DEG },
      mixamorigNeck: {
        rx: (2.8 + breath * 0.4) * DEG,
        ry: headScan * 2.8 * DEG,
        rz: headScan * 0.3 * DEG,
      },
      mixamorigHead: {
        rx: (3.4 - breath * 0.5) * DEG,
        ry: headScan * 3.5 * DEG,
        rz: headScan * 0.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + breath * 0.5) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - breath * 0.5) * DEG },
      // Upper arms angled forward so hands rest cleanly over keyboard home row
      mixamorigLeftArm: {
        rx: (-34 + typeL * 0.9) * DEG,
        ry: -6.0 * DEG,
        rz: -25.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-34 + typeR * 0.9) * DEG,
        ry: 6.0 * DEG,
        rz: 25.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-42 + typeL * 2.5) * DEG,
        ry: -27 * DEG,
        rz: -5.2 * DEG,
        twistY: 118 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-42 + typeR * 2.5) * DEG,
        ry: 27 * DEG,
        rz: 5.2 * DEG,
        twistY: -118 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + typeL * 3.2) * DEG },
      mixamorigRightHand: { rx: (4 + typeR * 3.2) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.5s) — Seated QA Sync & Lounge Chat (Empty-Handed)
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedQaEngSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.4 - breath * 0.4) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.9) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.8 - breath * 0.55) * DEG,
        ry: (gRight * 1.9 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.2 - breath * 0.55) * DEG,
        ry: (gRight * 1.5 - gLeft * 1.3) * DEG,
      },
      mixamorigNeck: {
        rx: (1.6 + nod * 2.1) * DEG,
        ry: Math.sin(tau + 0.25) * 3.6 * DEG,
        rz: Math.cos(tau) * 1.2 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 2.5) * DEG,
        ry: Math.sin(tau + 0.25) * 4.1 * DEG,
        rz: Math.cos(tau) * 1.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.2) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.2) * DEG },
      // Empty-handed natural seated QA discussion gestures (no handheld mugs)
      mixamorigLeftArm: {
        rx: (-14 - gLeft * 14) * DEG,
        ry: (-5.5 - gLeft * 6.0) * DEG,
        rz: -30.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-14 - gRight * 15) * DEG,
        ry: (5.5 + gRight * 8.0) * DEG,
        rz: 30.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-28 - gLeft * 34) * DEG,
        ry: (-24 - gLeft * 9.5) * DEG,
        rz: -11.5 * DEG,
        twistY: (80 - gLeft * 38) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-28 - gRight * 36) * DEG,
        ry: (24 + gRight * 10.5) * DEG,
        rz: 11.5 * DEG,
        twistY: (-80 + gRight * 42) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 7) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (1.9s) — QA Checklist Verification / Green-Pass Sign-Off Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = groundedQaEngStandingLegs(smoothEnv * 0.25);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: 2.2 * smoothEnv * DEG, ry: 2.8 * smoothEnv * DEG },
      mixamorigSpine1: { rx: 1.8 * smoothEnv * DEG, ry: 2.2 * smoothEnv * DEG },
      mixamorigSpine2: { rx: 1.3 * smoothEnv * DEG },
      mixamorigNeck: { rx: 2.6 * smoothEnv * DEG },
      mixamorigHead: { rx: 4.0 * smoothEnv * DEG, rz: -1.0 * smoothEnv * DEG },
      mixamorigLeftShoulder: { rz: -1.4 * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 2.8 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.4 - 2.4 * smoothEnv) * DEG, ry: -2.0 * DEG, rz: -28.0 * DEG },
      mixamorigLeftForeArm: { rx: (-11.5 - 5.5 * smoothEnv) * DEG, rz: -4.5 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightArm: {
        rx: (1.4 - 31 * smoothEnv) * DEG,
        ry: (2.0 + 8.0 * smoothEnv) * DEG,
        rz: (28.0 - 3.0 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11.5 - 27 * smoothEnv) * DEG,
        ry: 10.0 * smoothEnv * DEG,
        rz: 4.5 * DEG,
        twistY: (-64 + 40 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 8.0 * smoothEnv) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.1s) — Energetic Green-CI & Zero-Regression Celebration
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.015,
      y: -0.006 - bounce * 0.011,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.2 * DEG,
        rz: sway * 1.9 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.2) * DEG,
        rz: (-1.8 - sway * 0.8) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.2) * DEG,
        rz: (1.8 - sway * 0.8) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 8.2) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 8.2) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 3.8) * DEG, rz: 1.6 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 3.8) * DEG, rz: -1.6 * DEG },
      mixamorigSpine: {
        rx: (-0.7 + bounce * 1.2) * DEG,
        ry: -sway * 2.1 * DEG,
        rz: -sway * 1.0 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 1.7 * DEG, rz: -sway * 0.8 * DEG },
      mixamorigSpine2: { ry: -sway * 1.4 * DEG },
      mixamorigNeck: { rx: bounce * 2.2 * DEG, rz: sway * 1.0 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.4) * DEG,
        ry: sway * 2.8 * DEG,
        rz: sway * 1.8 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + bounce * 1.9) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - bounce * 1.9) * DEG },
      mixamorigLeftArm: {
        rx: (-15 - pump * 9.5) * DEG,
        ry: (-6.0 - pump * 7.2) * DEG,
        rz: -25.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-17 - pump * 10.5) * DEG,
        ry: (6.0 + pump * 7.2) * DEG,
        rz: 25.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-50 - pump * 13.0) * DEG,
        ry: (-19 - pump * 12.5) * DEG,
        rz: -5.8 * DEG,
        twistY: 50 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-52 - pump * 14.0) * DEG,
        ry: (19 + pump * 12.5) * DEG,
        rz: 5.8 * DEG,
        twistY: -50 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds QA Engineer (`qa-eng` / `temp-test-engineer`)'s full suite of custom
 * persona-aligned `THREE.AnimationClip`s directly from his Mixamo `mixamorig*` bind-pose
 * skeleton (`targetRoot`).
 */
export function buildQaEngCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.1, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.02, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 3.7, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.5,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedQaEngSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 1.9, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.1, 24, frames, evalDanceLoop);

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
