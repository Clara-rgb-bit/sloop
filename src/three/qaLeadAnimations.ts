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
 * Calibrated reference ground speed (m/s) for QA Lead's custom `Walk_Loop`
 * on his 1.77 m Mixamo skeleton (`public/models/characters/qa-lead.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/qa-lead.glb`:
 * - Cycle duration: 1.10 s (two steady, methodical male strides, 0.564 m each)
 * - Measured horizontal foot travel per full cycle: 1.128 m
 * - Natural ground speed: 1.128 m / 1.10 s = 1.026 m/s -> 1.03 m/s
 *
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / QA_LEAD_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` (1.48 m/s) and `BREAK_WALK_SPEED` (1.12 m/s) 1:1.
 */
export const QA_LEAD_REF_WALK_SPEED = 1.03;

/**
 * Relaxed, button-down shirt arms-at-sides baseline for QA Lead:
 * `qa-lead.glb` bind-pose upper arms sit at ~33.53° from vertical with a 0.334 m
 * shoulder span. Dropping ~25.5° lowers his rolled-sleeve arms cleanly alongside his
 * sky-blue shirt and khaki chinos with zero torso/pocket clipping, soft elbow bend,
 * and inward-facing palms.
 */
function relaxedQaLeadArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.8 + breath * 0.7) * DEG },
    mixamorigRightShoulder: { rz: (1.8 - breath * 0.7) * DEG },
    mixamorigLeftArm: {
      rx: (1.6 + breath * 0.5) * DEG,
      ry: -2.5 * DEG,
      rz: (-25.5 + breath * 0.6) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.6 + breath * 0.5) * DEG,
      ry: 2.5 * DEG,
      rz: (25.5 - breath * 0.6) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11 - breath * 0.8) * DEG,
      rz: -5.5 * DEG,
      twistY: 74 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11 - breath * 0.8) * DEG,
      rz: 5.5 * DEG,
      twistY: -74 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.5 * DEG },
  };
}

/**
 * Grounded, natural male standing stance for QA Lead:
 * `qa-lead.glb` bind-pose legs have a modest ~2.61° splay (ankle sep 0.239 m, toe sep 0.327 m).
 * Gently adducting thighs (-1.3° / +1.3°) brings his brown casual leather sneakers into a
 * composed ~0.19 m stance with balanced weight and zero floor penetration.
 */
function composedQaLeadStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: 0.005 + sway * 0.004,
      y: -0.002,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: 1.2 * DEG + sway * 0.8 * DEG,
        rz: (-0.8 + sway * 0.5) * DEG,
      },
      // Left leg bears slightly more weight (grounded & straight)
      mixamorigLeftUpLeg: {
        rx: 0.4 * DEG,
        ry: 1.6 * DEG,
        rz: (-1.3 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.4 * DEG },
      mixamorigLeftFoot: { rx: -1.8 * DEG, rz: 1.2 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right leg slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.6 * DEG,
        ry: -2.0 * DEG,
        rz: (1.3 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 4.4 * DEG },
      mixamorigRightFoot: { rx: -1.8 * DEG, rz: -1.2 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Ergonomic male seated lower-body pose for QA Lead:
 * Calibrated to `qa-lead.glb`'s 0.952 m bind-pose hip height (`hipsOffset.y = -0.395` -> 0.557 m)
 * so thighs rest cleanly on 0.48 m office chair / lounge sofa cushions (and adapt smoothly
 * to 0.45 m lounge accent & meeting chairs via `resolveSeatSurfaceY`) with sneakers flat at y >= 0.
 */
function relaxedQaLeadSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.395, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.5 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -88 * DEG, ry: -1.8 * DEG, rz: -0.8 * DEG },
      mixamorigRightUpLeg: { rx: -88 * DEG, ry: 1.8 * DEG, rz: 0.8 * DEG },
      mixamorigLeftLeg: { rx: 80 * DEG, rz: 0.6 * DEG },
      mixamorigRightLeg: { rx: 80 * DEG, rz: -0.6 * DEG },
      mixamorigLeftFoot: { rx: 8 * DEG },
      mixamorigRightFoot: { rx: 8 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.2s) — Attentive, Composed QA Lead Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric gaze micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = composedQaLeadStandingLegs(slowSway);
  const arms = relaxedQaLeadArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.8°) and ry (+1.2°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.6 - breath * 0.5) * DEG,
        rz: (0.8 - slowSway * 0.5) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.5 - breath * 0.7) * DEG,
        ry: (-0.6 - slowSway * 0.4) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.8) * DEG,
        ry: (-0.6 - slowSway * 0.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.0 + breath * 0.4) * DEG,
        ry: headLook * 2.2 * DEG,
        rz: headMicroTilt * 0.35 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 2.8 * DEG,
        rz: headMicroTilt * 0.45 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.8s) — Deliberate QA Checklist & Gate Verification Discussion
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.35);
  // Deliberate, methodical verification & sign-off gestures (alternating right & left)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.88));
  const nod = Math.sin(tau * 2 + 0.2);

  const legs = composedQaLeadStandingLegs(sway * 0.75);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.2 - breath * 0.4) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.8) * DEG,
        rz: 0.4 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.0 - breath * 0.6) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.7 - breath * 0.7) * DEG,
        ry: (gRight * 1.6 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.4 + nod * 2.2) * DEG,
        ry: Math.sin(tau) * 3.4 * DEG,
        rz: Math.sin(tau) * 1.0 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.8) * DEG,
        ry: Math.sin(tau) * 4.0 * DEG,
        rz: Math.sin(tau) * 1.2 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.6 + gLeft * 2.8) * DEG },
      mixamorigRightShoulder: { rz: (1.6 - gRight * 2.8) * DEG },
      // Measured, clear inspection & checklist emphasis gestures with zero torso clipping
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 18) * DEG,
        ry: (-3.5 - gLeft * 8) * DEG,
        rz: (-24.5 + gLeft * 3.0) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 20) * DEG,
        ry: (3.5 + gRight * 10) * DEG,
        rz: (24.5 - gRight * 3.0) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 30) * DEG,
        ry: (-10 - gLeft * 12) * DEG,
        rz: -6.5 * DEG,
        twistY: (54 - gLeft * 34) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 34) * DEG,
        ry: (10 + gRight * 14) * DEG,
        rz: 6.5 * DEG,
        twistY: (-54 + gRight * 38) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 8) * DEG, rz: -2.5 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 10) * DEG, rz: 2.5 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.10s) — Steady, Methodical Male QA Lead Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Steady male stride:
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
  const hipBobY = 0.015 + 0.011 * doubleFreq;
  const hipSwayX = -0.006 * s;
  const hipYaw = 4.0 * s * DEG;
  const hipRoll = -1.3 * s * DEG;

  // Relaxed opposite arm swing alongside button-down shirt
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
        rx: 1.4 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.7 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.9 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.5 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.4 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.2 * DEG,
        ry: 1.1 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.8 + 0.7 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.8 + 0.7 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.8 - 0.7 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -2.5 * DEG,
        rz: -24.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 2.5 * DEG,
        rz: 24.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12 - 9 * Math.max(0, -s)) * DEG,
        rz: -5.5 * DEG,
        twistY: 74 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 9 * Math.max(0, s)) * DEG,
        rz: 5.5 * DEG,
        twistY: -74 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.5 * DEG },
      // Natural straight foot track correcting modest bind-pose leg splay
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.3 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.3 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 1.2 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -1.2 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.2s) — Focused Seated QA Testing & Verification Posture
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.85);
  const headScan = Math.sin(tau);

  const legs = relaxedQaLeadSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Focused attentive forward lean toward test monitors & keyboard
      mixamorigSpine: { rx: (3.6 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (2.8 - breath * 0.6) * DEG },
      mixamorigSpine2: { rx: (2.0 - breath * 0.6) * DEG },
      mixamorigNeck: {
        rx: (3.0 + breath * 0.4) * DEG,
        ry: headScan * 2.6 * DEG,
        rz: headScan * 0.3 * DEG,
      },
      mixamorigHead: {
        rx: (3.4 - breath * 0.5) * DEG,
        ry: headScan * 3.4 * DEG,
        rz: headScan * 0.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.6 + breath * 0.6) * DEG },
      mixamorigRightShoulder: { rz: (1.6 - breath * 0.6) * DEG },
      // Upper arms angled forward so forearms/hands hover cleanly over workstation keyboard
      mixamorigLeftArm: {
        rx: (-34 + typeL * 0.7) * DEG,
        ry: -7 * DEG,
        rz: -22.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-34 + typeR * 0.7) * DEG,
        ry: 7 * DEG,
        rz: 22.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-40 + typeL * 2.0) * DEG,
        ry: -30 * DEG,
        rz: -6.5 * DEG,
        twistY: 122 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-40 + typeR * 2.0) * DEG,
        ry: 30 * DEG,
        rz: 6.5 * DEG,
        twistY: -122 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + typeL * 2.6) * DEG },
      mixamorigRightHand: { rx: (4 + typeR * 2.6) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.8s) — Seated QA Triage & Defect Review Discussion
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedQaLeadSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.6 - breath * 0.4) * DEG,
        ry: (gRight * 2.4 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine1: {
        rx: (2.0 - breath * 0.6) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.4 - breath * 0.6) * DEG,
        ry: (gRight * 1.6 - gLeft * 1.4) * DEG,
      },
      mixamorigNeck: {
        rx: (1.8 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.3) * 3.8 * DEG,
        rz: Math.cos(tau) * 1.4 * DEG,
      },
      mixamorigHead: {
        rx: (1.2 + nod * 2.6) * DEG,
        ry: Math.sin(tau + 0.3) * 4.4 * DEG,
        rz: Math.cos(tau) * 1.8 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.6 + gLeft * 2.4) * DEG },
      mixamorigRightShoulder: { rz: (1.6 - gRight * 2.4) * DEG },
      // Empty-handed natural seated verification & discussion gestures
      mixamorigLeftArm: {
        rx: (-14 - gLeft * 15) * DEG,
        ry: (-5.5 - gLeft * 7) * DEG,
        rz: -28.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-14 - gRight * 17) * DEG,
        ry: (5.5 + gRight * 9) * DEG,
        rz: 28.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-26 - gLeft * 36) * DEG,
        ry: (-24 - gLeft * 10) * DEG,
        rz: -10.0 * DEG,
        twistY: (80 - gLeft * 40) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-26 - gRight * 38) * DEG,
        ry: (24 + gRight * 12) * DEG,
        rz: 10.0 * DEG,
        twistY: (-80 + gRight * 44) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 7) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Methodical QA Sign-off & Verification Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = composedQaLeadStandingLegs(smoothEnv * 0.3);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: 2.6 * smoothEnv * DEG, ry: 3.2 * smoothEnv * DEG },
      mixamorigSpine1: { rx: 2.2 * smoothEnv * DEG, ry: 2.6 * smoothEnv * DEG },
      mixamorigSpine2: { rx: 1.5 * smoothEnv * DEG },
      mixamorigNeck: { rx: 3.0 * smoothEnv * DEG },
      mixamorigHead: { rx: 4.6 * smoothEnv * DEG, rz: -1.2 * smoothEnv * DEG },
      mixamorigLeftShoulder: { rz: -1.8 * DEG },
      mixamorigRightShoulder: { rz: (1.8 - 3.2 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.6 - 2.5 * smoothEnv) * DEG, ry: -2.5 * DEG, rz: -25.5 * DEG },
      mixamorigLeftForeArm: { rx: (-11 - 6 * smoothEnv) * DEG, rz: -5.5 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.5 * DEG },
      mixamorigRightArm: {
        rx: (1.6 - 34 * smoothEnv) * DEG,
        ry: (2.5 + 9 * smoothEnv) * DEG,
        rz: (25.5 - 3.5 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11 - 28 * smoothEnv) * DEG,
        ry: 11 * smoothEnv * DEG,
        rz: 5.5 * DEG,
        twistY: (-64 + 44 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 9 * smoothEnv) * DEG, rz: 2.5 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.3s) — Confident QA Green-Build Release Celebration
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.016,
      y: -0.006 - bounce * 0.011,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.4 * DEG,
        rz: sway * 2.0 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.5) * DEG,
        rz: (-1.3 - sway * 0.9) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.5) * DEG,
        rz: (1.3 - sway * 0.9) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 8.5) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 8.5) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 4.0) * DEG, rz: 1.2 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 4.0) * DEG, rz: -1.2 * DEG },
      mixamorigSpine: {
        rx: (-0.8 + bounce * 1.3) * DEG,
        ry: -sway * 2.2 * DEG,
        rz: -sway * 1.2 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 1.8 * DEG, rz: -sway * 0.9 * DEG },
      mixamorigSpine2: { ry: -sway * 1.5 * DEG },
      mixamorigNeck: { rx: bounce * 2.4 * DEG, rz: sway * 1.2 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.6) * DEG,
        ry: sway * 3.0 * DEG,
        rz: sway * 2.0 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.6 + bounce * 2.0) * DEG },
      mixamorigRightShoulder: { rz: (1.6 - bounce * 2.0) * DEG },
      mixamorigLeftArm: {
        rx: (-14 - pump * 10) * DEG,
        ry: (-7 - pump * 8) * DEG,
        rz: -23.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - pump * 11) * DEG,
        ry: (7 + pump * 8) * DEG,
        rz: 23.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-52 - pump * 14) * DEG,
        ry: (-22 - pump * 14) * DEG,
        rz: -7 * DEG,
        twistY: 54 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-54 - pump * 15) * DEG,
        ry: (22 + pump * 14) * DEG,
        rz: 7 * DEG,
        twistY: -54 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds QA Lead's full suite of custom persona-aligned `THREE.AnimationClip`s directly
 * from his Mixamo `mixamorig*` bind-pose skeleton (`targetRoot`).
 */
export function buildQaLeadCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.2, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.8, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.1, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.2, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.8,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedQaLeadSeatedLegs();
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
