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
 * Calibrated reference ground speed (m/s) for Accessibility Specialist (`a11y`)
 * custom `Walk_Loop` on his 1.77 m Mixamo skeleton (`public/models/characters/a11y.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/a11y.glb`:
 * - Cycle duration: 1.12 s (two steady, grounded lace-up boots strides)
 * - Calibrated so foot ground velocity matches `WALK_SPEED` (1.48 m/s) and
 *   `BREAK_WALK_SPEED` (1.12 m/s) 1:1 via `GlbSkinnedRigAdapter`.
 */
export const A11Y_REF_WALK_SPEED = 0.99;

/**
 * Relaxed utility-vest arms-at-sides baseline for Accessibility Specialist (`a11y`):
 * `a11y.glb` bind-pose upper arms sit at ~30.39° from vertical with a 0.387 m
 * shoulder span (utility vest silhouette). Dropping ~22.5° lowers his arms cleanly
 * alongside his navy utility vest and cargo pockets with zero vest/pocket clipping,
 * soft elbow bend, and natural inward-facing palms.
 */
function relaxedA11yArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.6 + breath * 0.65) * DEG },
    mixamorigRightShoulder: { rz: (1.6 - breath * 0.65) * DEG },
    mixamorigLeftArm: {
      rx: (1.5 + breath * 0.5) * DEG,
      ry: -2.5 * DEG,
      rz: (-22.5 + breath * 0.55) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.5 + breath * 0.5) * DEG,
      ry: 2.5 * DEG,
      rz: (22.5 - breath * 0.55) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11.5 - breath * 0.8) * DEG,
      rz: -5.0 * DEG,
      twistY: 72 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11.5 - breath * 0.8) * DEG,
      rz: 5.0 * DEG,
      twistY: -72 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.2 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.2 * DEG },
  };
}

/**
 * Grounded, steady boots standing stance for Accessibility Specialist (`a11y`):
 * `a11y.glb` bind-pose legs have ~3.70° splay (ankle sep 0.279 m, toe sep 0.351 m).
 * Gently adducting thighs (-1.8° / +1.8°) brings his lace-up boots into a
 * composed ~0.21 m stance with balanced weight and zero floor penetration.
 */
function groundedA11yStandingLegs(sway: number): {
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
        rz: (-0.7 + sway * 0.45) * DEG,
      },
      // Left boot bears slightly more weight (grounded & steady)
      mixamorigLeftUpLeg: {
        rx: 0.4 * DEG,
        ry: 1.4 * DEG,
        rz: (-1.8 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.4 * DEG },
      mixamorigLeftFoot: { rx: -1.8 * DEG, rz: 1.6 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right boot slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.4 * DEG,
        ry: -1.8 * DEG,
        rz: (1.8 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 4.2 * DEG },
      mixamorigRightFoot: { rx: -1.8 * DEG, rz: -1.6 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Ergonomic seated lower-body pose for Accessibility Specialist (`a11y`):
 * Calibrated to `a11y.glb`'s 0.922 m bind-pose hip height (`hipsOffset.y = -0.385` -> 0.537 m)
 * so thighs rest cleanly on 0.48 m workstation / lounge sofa cushions (and adapt smoothly
 * to 0.45 m meeting & lounge accent chairs via `resolveSeatSurfaceY`) with lace-up boots
 * planted flat at y >= 0.
 */
function relaxedA11ySeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.385, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.4 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -88 * DEG, ry: -1.6 * DEG, rz: -1.2 * DEG },
      mixamorigRightUpLeg: { rx: -88 * DEG, ry: 1.6 * DEG, rz: 1.2 * DEG },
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
// 1. Idle_Loop (4.4s) — Attentive Accessibility Specialist Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric listening/scanning micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = groundedA11yStandingLegs(slowSway);
  const arms = relaxedA11yArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.7°) and ry (+1.0°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.5 - breath * 0.5) * DEG,
        rz: (0.7 - slowSway * 0.45) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.5 - breath * 0.7) * DEG,
        ry: (-0.5 - slowSway * 0.35) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.8) * DEG,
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
// 2. Idle_Talking_Loop (3.9s) — Attentive WCAG 2.2 & Screen-Reader Walkthrough
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.3);
  // Measured, clear open-palm accessibility walkthrough gestures (empty-handed)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.9));
  const nod = Math.sin(tau * 2 + 0.15);

  const legs = groundedA11yStandingLegs(sway * 0.7);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.1 - breath * 0.4) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
        rz: 0.35 * DEG,
      },
      mixamorigSpine1: {
        rx: (0.9 - breath * 0.6) * DEG,
        ry: (gRight * 1.9 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.7 - breath * 0.7) * DEG,
        ry: (gRight * 1.5 - gLeft * 1.3) * DEG,
      },
      mixamorigNeck: {
        rx: (1.3 + nod * 2.1) * DEG,
        ry: Math.sin(tau) * 3.2 * DEG,
        rz: Math.sin(tau) * 0.95 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.6) * DEG,
        ry: Math.sin(tau) * 3.8 * DEG,
        rz: Math.sin(tau) * 1.15 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + gLeft * 2.6) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - gRight * 2.6) * DEG },
      // Empty-handed natural WCAG review gestures with clear vest clearance
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 17) * DEG,
        ry: (-3.5 - gLeft * 7.5) * DEG,
        rz: (-21.5 + gLeft * 2.8) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 19) * DEG,
        ry: (3.5 + gRight * 9.5) * DEG,
        rz: (21.5 - gRight * 2.8) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-22 - gLeft * 29) * DEG,
        ry: (-10 - gLeft * 11) * DEG,
        rz: -6.0 * DEG,
        twistY: (52 - gLeft * 32) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 33) * DEG,
        ry: (10 + gRight * 13) * DEG,
        rz: 6.0 * DEG,
        twistY: (-52 + gRight * 36) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 8) * DEG, rz: -2.2 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 9) * DEG, rz: 2.2 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.12s) — Steady, Grounded Lace-Up Boots Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Steady grounded boots stride:
  // Thigh swings between -21.5° (forward heel-strike) and +16.5° (rear push-off) -> ~38° arc
  const leftHipRx = (-2.5 - 19.0 * s) * DEG;
  const rightHipRx = (-2.5 + 19.0 * s) * DEG;

  // Clean swing-phase knee flexion (peak ~39°) and solid boots stance (3.5°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.5 + 35.5 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 35.5 * Math.pow(rightSwing, 1.35)) * DEG;

  // Grounded heel-to-toe boot roll
  const leftFootRx = (-2.8 + 9.5 * Math.max(0, s) - 8.5 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-2.8 + 9.5 * Math.max(0, -s) - 8.5 * Math.max(0, s)) * DEG;
  const leftToeRx = 12 * Math.max(0, -s) * DEG;
  const rightToeRx = 12 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance boot & toe stay grounded at y >= 0
  const hipBobY = 0.015 + 0.011 * doubleFreq;
  const hipSwayX = -0.006 * s;
  const hipYaw = 3.8 * s * DEG;
  const hipRoll = -1.2 * s * DEG;

  // Balanced opposite arm swing clearing utility vest and cargo pockets
  const leftArmSwing = (1.5 + 15.5 * s) * DEG;
  const rightArmSwing = (1.5 - 15.5 * s) * DEG;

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
        rz: 0.65 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.9 * DEG,
        ry: -2.1 * s * DEG,
        rz: 0.5 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -1.9 * s * DEG,
        rz: 0.35 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.1 * DEG,
        ry: 1.0 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.8 + 0.65 * doubleFreq) * DEG,
        ry: 0.75 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.6 + 0.65 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.6 - 0.65 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -2.5 * DEG,
        rz: -21.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 2.5 * DEG,
        rz: 21.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12 - 8.5 * Math.max(0, -s)) * DEG,
        rz: -5.0 * DEG,
        twistY: 72 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12 - 8.5 * Math.max(0, s)) * DEG,
        rz: 5.0 * DEG,
        twistY: -72 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.2 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.2 * DEG },
      // Straight boots track correcting bind-pose leg splay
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
// 4. Sitting_Idle_Loop (4.0s) — Attentive Keyboard-Navigation & Screen-Reader Audit
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Rhythmic Tab / arrow-key / shortcut keyboard navigation cadence
  const tabL = Math.sin(tau * 5);
  const arrowR = Math.sin(tau * 5 + 1.6);
  // Subtle attentive screen-reader listening & focus-ring scanning (0 at phase = 0)
  const headScan = Math.sin(tau);

  const legs = relaxedA11ySeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Attentive upright-forward auditing posture toward WCAG monitor & keyboard
      mixamorigSpine: { rx: (3.4 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (2.6 - breath * 0.55) * DEG },
      mixamorigSpine2: { rx: (1.9 - breath * 0.55) * DEG },
      mixamorigNeck: {
        rx: (2.8 + breath * 0.4) * DEG,
        ry: headScan * 2.4 * DEG,
        rz: headScan * 0.3 * DEG,
      },
      mixamorigHead: {
        rx: (3.2 - breath * 0.5) * DEG,
        ry: headScan * 3.1 * DEG,
        rz: headScan * 0.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + breath * 0.55) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - breath * 0.55) * DEG },
      // Upper arms angled cleanly forward so hands hover over keyboard Tab / arrow clusters
      mixamorigLeftArm: {
        rx: (-33 + tabL * 0.8) * DEG,
        ry: -6.5 * DEG,
        rz: -20.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-33 + arrowR * 0.8) * DEG,
        ry: 6.5 * DEG,
        rz: 20.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-41 + tabL * 2.2) * DEG,
        ry: -28 * DEG,
        rz: -6.0 * DEG,
        twistY: 120 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-41 + arrowR * 2.2) * DEG,
        ry: 28 * DEG,
        rz: 6.0 * DEG,
        twistY: -120 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + tabL * 2.8) * DEG },
      mixamorigRightHand: { rx: (4 + arrowR * 2.8) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.8s) — Seated Accessibility Audit & Triage Chat
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedA11ySeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.5 - breath * 0.4) * DEG,
        ry: (gRight * 2.2 - gLeft * 1.9) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.9 - breath * 0.55) * DEG,
        ry: (gRight * 1.9 - gLeft * 1.7) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.3 - breath * 0.55) * DEG,
        ry: (gRight * 1.5 - gLeft * 1.3) * DEG,
      },
      mixamorigNeck: {
        rx: (1.7 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.25) * 3.6 * DEG,
        rz: Math.cos(tau) * 1.3 * DEG,
      },
      mixamorigHead: {
        rx: (1.1 + nod * 2.5) * DEG,
        ry: Math.sin(tau + 0.25) * 4.2 * DEG,
        rz: Math.cos(tau) * 1.6 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + gLeft * 2.2) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - gRight * 2.2) * DEG },
      // Empty-handed natural seated discussion gestures (no handheld mugs)
      mixamorigLeftArm: {
        rx: (-13 - gLeft * 14) * DEG,
        ry: (-5.5 - gLeft * 6.5) * DEG,
        rz: -24.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-13 - gRight * 16) * DEG,
        ry: (5.5 + gRight * 8.5) * DEG,
        rz: 24.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-24 - gLeft * 36) * DEG,
        ry: (-22 - gLeft * 10) * DEG,
        rz: -11.0 * DEG,
        twistY: (80 - gLeft * 38) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-24 - gRight * 38) * DEG,
        ry: (22 + gRight * 11) * DEG,
        rz: 11.0 * DEG,
        twistY: (-80 + gRight * 42) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 7) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Attentive WCAG Verification & Sign-Off Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = groundedA11yStandingLegs(smoothEnv * 0.25);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: 2.4 * smoothEnv * DEG, ry: 3.0 * smoothEnv * DEG },
      mixamorigSpine1: { rx: 2.0 * smoothEnv * DEG, ry: 2.4 * smoothEnv * DEG },
      mixamorigSpine2: { rx: 1.4 * smoothEnv * DEG },
      mixamorigNeck: { rx: 2.8 * smoothEnv * DEG },
      mixamorigHead: { rx: 4.2 * smoothEnv * DEG, rz: -1.1 * smoothEnv * DEG },
      mixamorigLeftShoulder: { rz: -1.6 * DEG },
      mixamorigRightShoulder: { rz: (1.6 - 3.0 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.5 - 2.4 * smoothEnv) * DEG, ry: -2.5 * DEG, rz: -22.5 * DEG },
      mixamorigLeftForeArm: { rx: (-11.5 - 5.5 * smoothEnv) * DEG, rz: -5.0 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.2 * DEG },
      mixamorigRightArm: {
        rx: (1.5 - 32 * smoothEnv) * DEG,
        ry: (2.5 + 8.5 * smoothEnv) * DEG,
        rz: (22.5 - 3.2 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11.5 - 27 * smoothEnv) * DEG,
        ry: 10.5 * smoothEnv * DEG,
        rz: 5.0 * DEG,
        twistY: (-64 + 42 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 8.5 * smoothEnv) * DEG, rz: 2.2 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.3s) — Grounded WCAG 2.2 Zero-Violation Release Celebration
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.015,
      y: -0.006 - bounce * 0.01,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.2 * DEG,
        rz: sway * 1.9 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.2) * DEG,
        rz: (-1.8 - sway * 0.85) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.2) * DEG,
        rz: (1.8 - sway * 0.85) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 8.0) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 8.0) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 3.8) * DEG, rz: 1.6 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 3.8) * DEG, rz: -1.6 * DEG },
      mixamorigSpine: {
        rx: (-0.7 + bounce * 1.2) * DEG,
        ry: -sway * 2.1 * DEG,
        rz: -sway * 1.1 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 1.7 * DEG, rz: -sway * 0.85 * DEG },
      mixamorigSpine2: { ry: -sway * 1.4 * DEG },
      mixamorigNeck: { rx: bounce * 2.2 * DEG, rz: sway * 1.1 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.4) * DEG,
        ry: sway * 2.8 * DEG,
        rz: sway * 1.8 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + bounce * 1.9) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - bounce * 1.9) * DEG },
      mixamorigLeftArm: {
        rx: (-14 - pump * 9.5) * DEG,
        ry: (-6.5 - pump * 7.5) * DEG,
        rz: -20.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - pump * 10.5) * DEG,
        ry: (6.5 + pump * 7.5) * DEG,
        rz: 20.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-50 - pump * 13) * DEG,
        ry: (-20 - pump * 13) * DEG,
        rz: -6.5 * DEG,
        twistY: 52 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-52 - pump * 14) * DEG,
        ry: (20 + pump * 13) * DEG,
        rz: 6.5 * DEG,
        twistY: -52 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds Accessibility Specialist (`a11y`, Loop `Up1trh_F8Hw`)'s full suite of custom
 * persona-aligned `THREE.AnimationClip`s directly from his Mixamo `mixamorig*` bind-pose
 * skeleton (`targetRoot`).
 */
export function buildA11yCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.4, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.9, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.12, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 4.0, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.8,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedA11ySeatedLegs();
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
