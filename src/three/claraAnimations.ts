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
 * Calibrated reference ground speed (m/s) for Clara's custom `Walk_Formal_Loop`
 * on her 1.68 m Mixamo skeleton.
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/clara.glb`:
 * - Cycle duration: 1.16 s (two compact pencil-skirt steps, 0.547 m each)
 * - Measured horizontal foot travel per full cycle: 1.094 m
 * - Natural ground speed: 1.094 m / 1.16 s = 0.943 m/s -> 0.94 m/s
 *
 * Used by `GlbSkinnedRigAdapter` (`timeScale = speedMps / CLARA_REF_WALK_SPEED`) so foot
 * ground velocity matches `WALK_SPEED` (1.48 m/s) and `BREAK_WALK_SPEED` (1.12 m/s) 1:1.
 */
export const CLARA_REF_WALK_SPEED = 0.94;

/**
 * Shared baseline relaxed arm-at-sides pose for Clara (drops Mixamo A-pose arms ~25°
 * cleanly alongside her ivory blazer/hips with zero clipping, soft natural elbow bend,
 * and pronated forearms so palms face inward toward thighs).
 */
function relaxedArmsAtSides(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-2 + breath * 1.1) * DEG },
    mixamorigRightShoulder: { rz: (2 - breath * 1.1) * DEG },
    mixamorigLeftArm: {
      rx: (2.5 + breath * 0.6) * DEG,
      ry: -4 * DEG,
      rz: (-25.5 + breath * 0.7) * DEG,
    },
    mixamorigRightArm: {
      rx: (2.5 + breath * 0.6) * DEG,
      ry: 4 * DEG,
      rz: (25.5 - breath * 0.7) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-14 - breath * 1.0) * DEG,
      rz: -11 * DEG,
      twistY: 68 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-14 - breath * 1.0) * DEG,
      rz: 11 * DEG,
      twistY: -68 * DEG,
    },
    mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
    mixamorigRightHand: { rx: 3 * DEG, rz: 4 * DEG },
  };
}

/**
 * Shared poised narrow standing lower-body stance for Clara:
 * feet close together, subtle asymmetric weight resting on the right hip,
 * grounded cleanly at y = 0 with zero floor penetration.
 */
function poisedStandingLegs(sway: number): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: {
      x: -0.008 + sway * 0.005,
      y: -0.003,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: -2.2 * DEG + sway * 1.2 * DEG,
        rz: (1.8 + sway * 0.7) * DEG,
      },
      // Right leg bears primary weight (straight, slightly adducted)
      mixamorigRightUpLeg: {
        rx: 0.5 * DEG,
        ry: -3.5 * DEG,
        rz: (1.2 - sway * 0.5) * DEG,
      },
      mixamorigRightLeg: { rx: 1.5 * DEG },
      mixamorigRightFoot: { rx: -2.0 * DEG, rz: -1.0 * DEG },
      mixamorigRightToeBase: { rx: 0 },
      // Left leg slightly softened & poised near centerline
      mixamorigLeftUpLeg: {
        rx: -4.5 * DEG,
        ry: 4.5 * DEG,
        rz: (-1.8 - sway * 0.5) * DEG,
      },
      mixamorigLeftLeg: { rx: 7.5 * DEG },
      mixamorigLeftFoot: { rx: -3.0 * DEG, rz: 1.4 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
    },
  };
}

/**
 * Shared neat seated lower-body pose for Clara (pencil-skirt appropriate):
 * knees & thighs neatly together, shins slightly tucked, feet planted at y = 0,
 * hips lowered to align cleanly with the 0.48 m office chair seat height.
 */
function neatSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.39, z: 0.045 },
    bones: {
      mixamorigHips: { rx: -2 * DEG, ry: 0, rz: 0 },
      // Thighs forward (-86°) and neatly adducted together for pencil skirt
      mixamorigLeftUpLeg: { rx: -86 * DEG, ry: 2 * DEG, rz: -2.5 * DEG },
      mixamorigRightUpLeg: { rx: -86 * DEG, ry: -2 * DEG, rz: 2.5 * DEG },
      // Shins bent 90° (slight graceful tuck under chair)
      mixamorigLeftLeg: { rx: 90 * DEG, rz: 1.5 * DEG },
      mixamorigRightLeg: { rx: 90 * DEG, rz: -1.5 * DEG },
      // Ankles level so pointed heels sit naturally on the floor
      mixamorigLeftFoot: { rx: -4 * DEG },
      mixamorigRightFoot: { rx: -4 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.0s) — Poised Personal Secretary Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric gaze micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = poisedStandingLegs(slowSway);
  const arms = relaxedArmsAtSides(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (+1.8°) and ry (-2.2°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-1.2 - breath * 0.6) * DEG,
        rz: (-1.8 - slowSway * 0.7) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.8 - breath * 0.9) * DEG,
        ry: (1.2 - slowSway * 0.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.6 - breath * 1.1) * DEG,
        ry: (1.0 - slowSway * 0.6) * DEG,
      },
      mixamorigNeck: {
        rx: (1.5 + breath * 0.5) * DEG,
        ry: headLook * 2.4 * DEG,
        rz: headMicroTilt * 0.45 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 - breath * 0.6) * DEG,
        ry: headLook * 3.0 * DEG,
        rz: headMicroTilt * 0.55 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.6s) — Understated Secretary Conversational Gestures
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.4);
  // Smooth gesture envelopes for right-hand emphasis then left-hand follow-through
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2 + 0.3);

  const legs = poisedStandingLegs(sway * 0.8);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.5 - breath * 0.5) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.0) * DEG,
        rz: -1.0 * DEG,
      },
      mixamorigSpine1: {
        rx: (1.5 - breath * 0.7) * DEG,
        ry: (gRight * 2.5 - gLeft * 2.0) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.0 - breath * 0.8) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.5) * DEG,
      },
      mixamorigNeck: {
        rx: (2.0 + nod * 2.4) * DEG,
        ry: Math.sin(tau) * 3.8 * DEG,
        rz: Math.sin(tau) * 1.2 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 3.2) * DEG,
        ry: Math.sin(tau) * 4.2 * DEG,
        rz: Math.sin(tau) * 1.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 3.5) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 3.5) * DEG },
      // Arms stay poised around waist/lower-chest height, never tense/high
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 16) * DEG,
        ry: (-6 - gLeft * 10) * DEG,
        rz: (-25 + gLeft * 2) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 18) * DEG,
        ry: (6 + gRight * 12) * DEG,
        rz: (25 - gRight * 2) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 28) * DEG,
        ry: (-14 - gLeft * 16) * DEG,
        rz: -12 * DEG,
        twistY: (58 - gLeft * 36) * DEG, // opens palm gently during gesture
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 32) * DEG,
        ry: (14 + gRight * 18) * DEG,
        rz: 12 * DEG,
        twistY: (-58 + gRight * 40) * DEG,
      },
      mixamorigLeftHand: { rx: (4 - gLeft * 8) * DEG, rz: -4 * DEG },
      mixamorigRightHand: { rx: (4 - gRight * 10) * DEG, rz: 4 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Formal_Loop (1.16s) — Graceful Compact Pencil-Skirt Stride in Heels
// ============================================================================
function evalWalkFormalLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Compact, graceful pencil-skirt stride:
  // Thigh swings between -19° (forward heel-strike) and +14° (rear push-off)
  // -> modest hip flexion/extension arc (~33°) suited to a fitted black pencil skirt
  const leftHipRx = (-2.5 - 16.5 * s) * DEG;
  const rightHipRx = (-2.5 + 16.5 * s) * DEG;

  // Knee bends cleanly during swing phase (peak ~34°) and stays nearly straight (3°–6°) in stance
  const leftSwing = Math.max(0, Math.cos(tau)); // peaks at phase 0 (mid-swing -> forward)
  const rightSwing = Math.max(0, -Math.cos(tau)); // peaks at phase 0.5
  const leftKneeRx = (3.5 + 31 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 31 * Math.pow(rightSwing, 1.35)) * DEG;

  // Smooth heel-to-toe ankle roll
  const leftFootRx = (-3.5 + 9 * Math.max(0, s) - 8 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-3.5 + 9 * Math.max(0, -s) - 8 * Math.max(0, s)) * DEG;
  const leftToeRx = 12 * Math.max(0, -s) * DEG;
  const rightToeRx = 12 * Math.max(0, s) * DEG;

  // Vertical hip bob: lowest at double-support (phase 0.25, 0.75), highest at passing (0, 0.5)
  // Calibrated so stance foot stays grounded at y >= 0 with zero floor penetration
  const hipBobY = 0.002 + 0.01 * doubleFreq;
  // Subtle feminine pelvic sway & counter-rotation
  const hipSwayX = -0.011 * s;
  const hipYaw = 4.2 * s * DEG;
  const hipRoll = -2.4 * s * DEG;

  // Relaxed opposite arm swing at sides
  const leftArmSwing = (2 + 13.5 * s) * DEG; // forward (-rx) when right leg is forward (s < 0)
  const rightArmSwing = (2 - 13.5 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 2.0 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      // Counter-rotate upper torso smoothly to stay balanced & poised
      mixamorigSpine: {
        rx: 1.5 * DEG,
        ry: -2.0 * s * DEG,
        rz: 1.2 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.8 * DEG,
        ry: -2.2 * s * DEG,
        rz: 0.9 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.4 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.6 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.5 * DEG,
        ry: 1.2 * s * DEG,
      },
      mixamorigHead: {
        rx: (-1.0 + 0.8 * doubleFreq) * DEG,
        ry: 0.8 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-2 + 0.8 * c) * DEG },
      mixamorigRightShoulder: { rz: (2 - 0.8 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -4 * DEG,
        rz: -24.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 4 * DEG,
        rz: 24.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-14 - 7 * Math.max(0, -s)) * DEG,
        rz: -10 * DEG,
        twistY: 66 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-14 - 7 * Math.max(0, s)) * DEG,
        rz: 10 * DEG,
        twistY: -66 * DEG,
      },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
      mixamorigRightHand: { rx: 3 * DEG, rz: 4 * DEG },
      // Narrow foot track near centerline (slight adduction)
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -1.8 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 1.8 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 1.0 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -1.0 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (4.0s) — Poised Desk Sitting & Subtle Typing
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.8);
  const headScan = Math.sin(tau);

  const legs = neatSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Poised upright torso with gentle attentive forward lean toward desk
      mixamorigSpine: { rx: (3.0 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (2.5 - breath * 0.6) * DEG },
      mixamorigSpine2: { rx: (2.0 - breath * 0.7) * DEG },
      mixamorigNeck: {
        rx: (3.5 + breath * 0.4) * DEG,
        ry: headScan * 2.6 * DEG,
        rz: headScan * 0.35 * DEG,
      },
      mixamorigHead: {
        rx: (4.0 - breath * 0.5) * DEG,
        ry: headScan * 3.6 * DEG,
        rz: headScan * 0.45 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + breath * 0.8) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - breath * 0.8) * DEG },
      // Upper arms angled forward so forearms/hands hover cleanly over the keyboard (~0.81 m, ~0.49 m forward)
      mixamorigLeftArm: {
        rx: (-26 + typeL * 0.8) * DEG,
        ry: -8 * DEG,
        rz: -24 * DEG,
      },
      mixamorigRightArm: {
        rx: (-26 + typeR * 0.8) * DEG,
        ry: 8 * DEG,
        rz: 24 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-43 + typeL * 2.0) * DEG,
        ry: -26 * DEG,
        rz: -10 * DEG,
        twistY: 130 * DEG, // palms facing cleanly downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-43 + typeR * 2.0) * DEG,
        ry: 26 * DEG,
        rz: 10 * DEG,
        twistY: -130 * DEG,
      },
      mixamorigLeftHand: { rx: (6 + typeL * 3.0) * DEG },
      mixamorigRightHand: { rx: (6 + typeR * 3.0) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Conversational Gestures
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.8));
  const nod = Math.sin(tau * 2);

  const legs = neatSeatedLegs();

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
        ry: Math.sin(tau + 0.3) * 5.0 * DEG,
        rz: Math.cos(tau) * 2.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 3.0) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 3.0) * DEG },
      mixamorigLeftArm: {
        rx: (-14 - gLeft * 15) * DEG,
        ry: (-6 - gLeft * 8) * DEG,
        rz: -28.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-14 - gRight * 18) * DEG,
        ry: (6 + gRight * 10) * DEG,
        rz: 28.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-28 - gLeft * 36) * DEG,
        ry: (-24 - gLeft * 10) * DEG,
        rz: -14 * DEG,
        twistY: (82 - gLeft * 48) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-28 - gRight * 40) * DEG,
        ry: (24 + gRight * 12) * DEG,
        rz: 14 * DEG,
        twistY: (-82 + gRight * 52) * DEG,
      },
      mixamorigLeftHand: { rx: (-4 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-4 - gRight * 8) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Polite Office Presenting / Hand-off Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  // Smooth bell curve peaking at phase = 0.45
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = poisedStandingLegs(smoothEnv * 0.4);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: (3.5 * smoothEnv) * DEG, ry: (4 * smoothEnv) * DEG },
      mixamorigSpine1: { rx: (3.0 * smoothEnv) * DEG, ry: (3 * smoothEnv) * DEG },
      mixamorigSpine2: { rx: (2.0 * smoothEnv) * DEG },
      mixamorigNeck: { rx: (3.5 * smoothEnv) * DEG },
      mixamorigHead: { rx: (5.0 * smoothEnv) * DEG, rz: (-2.5 * smoothEnv) * DEG },
      mixamorigLeftShoulder: { rz: -2 * DEG },
      mixamorigRightShoulder: { rz: (2 - 4 * smoothEnv) * DEG },
      // Left arm stays gracefully relaxed at her side
      mixamorigLeftArm: { rx: (2 - 4 * smoothEnv) * DEG, ry: -4 * DEG, rz: -25.5 * DEG },
      mixamorigLeftForeArm: { rx: (-15 - 8 * smoothEnv) * DEG, rz: -11 * DEG, twistY: 68 * DEG },
      mixamorigLeftHand: { rx: 3 * DEG, rz: -4 * DEG },
      // Right arm offers a polite forward open-palm presenting gesture
      mixamorigRightArm: {
        rx: (2 - 36 * smoothEnv) * DEG,
        ry: (4 + 14 * smoothEnv) * DEG,
        rz: (25.5 - 4 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-15 - 32 * smoothEnv) * DEG,
        ry: (18 * smoothEnv) * DEG,
        rz: 11 * DEG,
        twistY: (-68 + 62 * smoothEnv) * DEG, // open palm upward/forward
      },
      mixamorigRightHand: { rx: (3 - 12 * smoothEnv) * DEG, rz: 4 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.4s) — Classy Office-Appropriate Celebratory Sway & Clap
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  // Subtle poised clap twice per cycle
  const clap = Math.pow(Math.max(0, Math.cos(tau * 2)), 3);

  return {
    hipsOffset: {
      x: sway * 0.022,
      y: -0.008 - bounce * 0.012,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 6 * DEG,
        rz: sway * 3.5 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 5) * DEG,
        rz: (-1.5 - sway * 1.5) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 5) * DEG,
        rz: (1.5 - sway * 1.5) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 9) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 9) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 4) * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 4) * DEG },
      mixamorigSpine: {
        rx: (-1 + bounce * 1.5) * DEG,
        ry: -sway * 3 * DEG,
        rz: -sway * 2 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 2.5 * DEG, rz: -sway * 1.5 * DEG },
      mixamorigSpine2: { ry: -sway * 2 * DEG },
      mixamorigNeck: { rx: (bounce * 2.5) * DEG, rz: sway * 2 * DEG },
      mixamorigHead: {
        rx: (-1 + bounce * 3.5) * DEG,
        ry: sway * 4 * DEG,
        rz: sway * 3.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1 + bounce * 2) * DEG },
      mixamorigRightShoulder: { rz: (1 - bounce * 2) * DEG },
      // Graceful waist/lower-chest clap (never wild overhead flailing)
      mixamorigLeftArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (-10 - clap * 10) * DEG,
        rz: -25 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - clap * 6) * DEG,
        ry: (10 + clap * 10) * DEG,
        rz: 25 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-56 - clap * 10) * DEG,
        ry: (-32 - clap * 22) * DEG,
        rz: -14 * DEG,
        twistY: 58 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-56 - clap * 10) * DEG,
        ry: (32 + clap * 22) * DEG,
        rz: 14 * DEG,
        twistY: -58 * DEG,
      },
      mixamorigLeftHand: { rx: -4 * DEG },
      mixamorigRightHand: { rx: -4 * DEG },
    },
  };
}

/**
 * Builds Clara's full suite of custom persona-aligned `THREE.AnimationClip`s directly
 * from her Mixamo `mixamorig*` bind-pose skeleton (`targetRoot`).
 */
export function buildClaraCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.0, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.6, 24, frames, evalIdleTalkingLoop);
  const walkFormalClip = sampleClip('Walk_Formal_Loop', 1.16, 24, frames, evalWalkFormalLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.0, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.6,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = neatSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.4, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  // Provide Walk_Loop alias so any fallback walk request uses Clara's formal stride
  setClipWithAlias(clips, 'Walk_Formal_Loop', walkFormalClip, 'Walk_Loop');
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Sitting_Relaxed_Loop', sittingRelaxedClip);
  clips.set('Sitting_Stretch_Loop', sittingStretchClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
