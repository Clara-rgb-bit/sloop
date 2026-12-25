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
 * Calibrated reference ground speed (m/s) for Dev Engineer (`dev-eng` / `temp-dev-engineer`)
 * custom `Walk_Loop` on his 1.76 m Mixamo skeleton (`public/models/characters/dev-eng.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/dev-eng.glb`:
 * - Cycle duration: 1.08 s (two relaxed, grounded leather derby strides)
 * - Calibrated so foot ground velocity matches `WALK_SPEED` (1.48 m/s) and
 *   `BREAK_WALK_SPEED` (1.12 m/s) 1:1 via `GlbSkinnedRigAdapter`.
 */
export const DEV_ENG_REF_WALK_SPEED = 0.94;

/**
 * Relaxed crewneck-sweater arms-at-sides baseline for Dev Engineer (`dev-eng`):
 * `dev-eng.glb` bind-pose upper arms sit at ~33.9° from vertical with a 0.331 m
 * shoulder span (ribbed knit sweater silhouette). Dropping ~25.5° lowers his arms
 * cleanly alongside his forest-green sweater and beige chinos with zero torso/hip
 * clipping, soft elbow bend, and natural inward-facing palms.
 */
function relaxedDevEngArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.4 + breath * 0.6) * DEG },
    mixamorigRightShoulder: { rz: (1.4 - breath * 0.6) * DEG },
    mixamorigLeftArm: {
      rx: (1.5 + breath * 0.5) * DEG,
      ry: -2.2 * DEG,
      rz: (-25.5 + breath * 0.55) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.5 + breath * 0.5) * DEG,
      ry: 2.2 * DEG,
      rz: (25.5 - breath * 0.55) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11.0 - breath * 0.8) * DEG,
      rz: -4.8 * DEG,
      twistY: 70 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11.0 - breath * 0.8) * DEG,
      rz: 4.8 * DEG,
      twistY: -70 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
  };
}

/**
 * Grounded, relaxed standing stance for Dev Engineer (`dev-eng`):
 * `dev-eng.glb` bind-pose legs have ~6.15° thigh splay (ankle sep 0.238 m, toe sep 0.325 m).
 * Gently adducting thighs (-2.6° / +2.6°) brings his brown leather derby shoes into a
 * natural ~0.18 m stance with balanced weight and zero floor penetration.
 */
function groundedDevEngStandingLegs(sway: number): {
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
        rz: (-0.65 + sway * 0.45) * DEG,
      },
      // Left derby shoe bears slightly more weight (grounded & relaxed)
      mixamorigLeftUpLeg: {
        rx: 0.4 * DEG,
        ry: 1.2 * DEG,
        rz: (-2.6 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.4 * DEG },
      mixamorigLeftFoot: { rx: -1.8 * DEG, rz: 2.2 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right derby shoe slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.2 * DEG,
        ry: -1.6 * DEG,
        rz: (2.6 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 4.0 * DEG },
      mixamorigRightFoot: { rx: -1.8 * DEG, rz: -2.2 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Ergonomic seated lower-body pose for Dev Engineer (`dev-eng`):
 * Calibrated to `dev-eng.glb`'s 0.891 m bind-pose hip height (`hipsOffset.y = -0.382` -> 0.509 m)
 * so thighs rest cleanly on 0.48 m workstation / lounge sofa cushions (and adapt smoothly
 * to 0.45 m meeting & lounge accent chairs via `resolveSeatSurfaceY`) with brown leather
 * derby shoes planted flat at y >= 0.
 */
function relaxedDevEngSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.382, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.4 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -88 * DEG, ry: -1.5 * DEG, rz: -1.8 * DEG },
      mixamorigRightUpLeg: { rx: -88 * DEG, ry: 1.5 * DEG, rz: 1.8 * DEG },
      mixamorigLeftLeg: { rx: 80 * DEG, rz: 1.0 * DEG },
      mixamorigRightLeg: { rx: 80 * DEG, rz: -1.0 * DEG },
      mixamorigLeftFoot: { rx: 8 * DEG },
      mixamorigRightFoot: { rx: 8 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.3s) — Relaxed, Thoughtful Developer Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric observant micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = groundedDevEngStandingLegs(slowSway);
  const arms = relaxedDevEngArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.65°) and ry (+1.0°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.4 - breath * 0.5) * DEG,
        rz: (0.65 - slowSway * 0.45) * DEG,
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
        ry: headLook * 2.0 * DEG,
        rz: headMicroTilt * 0.35 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.5) * DEG,
        ry: headLook * 2.5 * DEG,
        rz: headMicroTilt * 0.45 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.8s) — Natural Empty-Handed Technical Code Walkthrough
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.3);
  // Natural, understated open-palm engineering discussion gestures (empty-handed)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.9));
  const nod = Math.sin(tau * 2 + 0.15);

  const legs = groundedDevEngStandingLegs(sway * 0.7);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.0 - breath * 0.4) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
        rz: 0.35 * DEG,
      },
      mixamorigSpine1: {
        rx: (0.8 - breath * 0.6) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.6 - breath * 0.7) * DEG,
        ry: (gRight * 1.4 - gLeft * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + nod * 2.0) * DEG,
        ry: Math.sin(tau) * 3.0 * DEG,
        rz: Math.sin(tau) * 0.9 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.5) * DEG,
        ry: Math.sin(tau) * 3.6 * DEG,
        rz: Math.sin(tau) * 1.1 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.4) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.4) * DEG },
      // Empty-handed natural PR/architecture discussion gestures clearing knit sweater
      mixamorigLeftArm: {
        rx: (-4 - gLeft * 16) * DEG,
        ry: (-3.2 - gLeft * 7.0) * DEG,
        rz: (-24.5 + gLeft * 2.6) * DEG,
      },
      mixamorigRightArm: {
        rx: (-5 - gRight * 18) * DEG,
        ry: (3.2 + gRight * 9.0) * DEG,
        rz: (24.5 - gRight * 2.6) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-21 - gLeft * 28) * DEG,
        ry: (-9 - gLeft * 10) * DEG,
        rz: -5.5 * DEG,
        twistY: (52 - gLeft * 30) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-23 - gRight * 31) * DEG,
        ry: (9 + gRight * 12) * DEG,
        rz: 5.5 * DEG,
        twistY: (-52 + gRight * 34) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 7.5) * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 8.5) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.08s) — Relaxed, Grounded Developer Derby-Shoe Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Relaxed developer stride:
  // Thigh swings between -21.5° (forward heel-strike) and +16.5° (rear push-off) -> ~38° arc
  const leftHipRx = (-2.5 - 19.0 * s) * DEG;
  const rightHipRx = (-2.5 + 19.0 * s) * DEG;

  // Clean swing-phase knee flexion (peak ~38.5°) and grounded stance (3.5°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.5 + 35.0 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 35.0 * Math.pow(rightSwing, 1.35)) * DEG;

  // Grounded heel-to-toe derby roll
  const leftFootRx = (-2.6 + 9.2 * Math.max(0, s) - 8.2 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-2.6 + 9.2 * Math.max(0, -s) - 8.2 * Math.max(0, s)) * DEG;
  const leftToeRx = 11.5 * Math.max(0, -s) * DEG;
  const rightToeRx = 11.5 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance derby shoe & toe stay grounded at y >= 0
  const hipBobY = 0.014 + 0.01 * doubleFreq;
  const hipSwayX = -0.0055 * s;
  const hipYaw = 3.6 * s * DEG;
  const hipRoll = -1.1 * s * DEG;

  // Balanced opposite arm swing clearing sweater and pleated chinos
  const leftArmSwing = (1.5 + 15.0 * s) * DEG;
  const rightArmSwing = (1.5 - 15.0 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.6 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.2 * DEG,
        ry: -1.8 * s * DEG,
        rz: 0.6 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.8 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.45 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -1.8 * s * DEG,
        rz: 0.35 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.0 * DEG,
        ry: 0.9 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.7 + 0.6 * doubleFreq) * DEG,
        ry: 0.7 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + 0.6 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 0.6 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -2.2 * DEG,
        rz: -24.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 2.2 * DEG,
        rz: 24.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-11.5 - 8.0 * Math.max(0, -s)) * DEG,
        rz: -4.8 * DEG,
        twistY: 70 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11.5 - 8.0 * Math.max(0, s)) * DEG,
        rz: 4.8 * DEG,
        twistY: -70 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
      // Straight derby-shoe track correcting bind-pose leg splay
      mixamorigLeftUpLeg: { rx: leftHipRx, rz: -2.6 * DEG },
      mixamorigRightUpLeg: { rx: rightHipRx, rz: 2.6 * DEG },
      mixamorigLeftLeg: { rx: leftKneeRx },
      mixamorigRightLeg: { rx: rightKneeRx },
      mixamorigLeftFoot: { rx: leftFootRx, rz: 2.2 * DEG },
      mixamorigRightFoot: { rx: rightFootRx, rz: -2.2 * DEG },
      mixamorigLeftToeBase: { rx: leftToeRx },
      mixamorigRightToeBase: { rx: rightToeRx },
    },
  };
}

// ============================================================================
// 4. Sitting_Idle_Loop (3.9s) — Focused Keyboard-Typing Posture at Front-Left Desk A
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Crisp, natural mechanical-keyboard coding cadence
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 1.85);
  // Subtle dual-monitor code-review scan centered cleanly at ry = 0, rz = 0 at phase = 0
  const headScan = Math.sin(tau);

  const legs = relaxedDevEngSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Focused ergonomic forward coding posture toward Front-Left Desk A dual monitors
      mixamorigSpine: { rx: (3.6 - breath * 0.4) * DEG },
      mixamorigSpine1: { rx: (2.8 - breath * 0.55) * DEG },
      mixamorigSpine2: { rx: (2.0 - breath * 0.55) * DEG },
      mixamorigNeck: {
        rx: (2.8 + breath * 0.4) * DEG,
        ry: headScan * 2.5 * DEG,
        rz: headScan * 0.3 * DEG,
      },
      mixamorigHead: {
        rx: (3.4 - breath * 0.5) * DEG,
        ry: headScan * 3.2 * DEG,
        rz: headScan * 0.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + breath * 0.5) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - breath * 0.5) * DEG },
      // Upper arms angled forward so hands rest naturally over mechanical keyboard home row
      mixamorigLeftArm: {
        rx: (-34 + typeL * 0.85) * DEG,
        ry: -6.0 * DEG,
        rz: -23.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-34 + typeR * 0.85) * DEG,
        ry: 6.0 * DEG,
        rz: 23.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-42 + typeL * 2.4) * DEG,
        ry: -27 * DEG,
        rz: -5.5 * DEG,
        twistY: 118 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-42 + typeR * 2.4) * DEG,
        ry: 27 * DEG,
        rz: 5.5 * DEG,
        twistY: -118 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + typeL * 3.0) * DEG },
      mixamorigRightHand: { rx: (4 + typeR * 3.0) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.7s) — Seated PR Review & Lounge Chat (Empty-Handed)
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.85));
  const nod = Math.sin(tau * 2);

  const legs = relaxedDevEngSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.4 - breath * 0.4) * DEG,
        ry: (gRight * 2.1 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.8 - breath * 0.55) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.2 - breath * 0.55) * DEG,
        ry: (gRight * 1.4 - gLeft * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.6 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.25) * 3.5 * DEG,
        rz: Math.cos(tau) * 1.2 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 2.4) * DEG,
        ry: Math.sin(tau + 0.25) * 4.0 * DEG,
        rz: Math.cos(tau) * 1.5 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.1) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.1) * DEG },
      // Empty-handed natural seated discussion gestures (no handheld mugs)
      mixamorigLeftArm: {
        rx: (-14 - gLeft * 14) * DEG,
        ry: (-5.5 - gLeft * 6.0) * DEG,
        rz: -28.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-14 - gRight * 15) * DEG,
        ry: (5.5 + gRight * 8.0) * DEG,
        rz: 28.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-26 - gLeft * 34) * DEG,
        ry: (-24 - gLeft * 9.5) * DEG,
        rz: -13.0 * DEG,
        twistY: (80 - gLeft * 38) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-26 - gRight * 36) * DEG,
        ry: (24 + gRight * 10.5) * DEG,
        rz: 13.0 * DEG,
        twistY: (-80 + gRight * 42) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 6) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 7) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (2.0s) — Developer Smartwatch Check / PR Sign-Off Gesture
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = groundedDevEngStandingLegs(smoothEnv * 0.25);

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
      mixamorigLeftArm: { rx: (1.5 - 2.4 * smoothEnv) * DEG, ry: -2.2 * DEG, rz: -25.5 * DEG },
      mixamorigLeftForeArm: { rx: (-11.0 - 5.5 * smoothEnv) * DEG, rz: -4.8 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightArm: {
        rx: (1.5 - 31 * smoothEnv) * DEG,
        ry: (2.2 + 8.0 * smoothEnv) * DEG,
        rz: (25.5 - 3.0 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11.0 - 26 * smoothEnv) * DEG,
        ry: 10.0 * smoothEnv * DEG,
        rz: 4.8 * DEG,
        twistY: (-64 + 40 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 8.0 * smoothEnv) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.2s) — Grounded PR-Merged & Release Celebration
// ============================================================================
function evalDanceLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const sway = Math.sin(tau);
  const bounce = Math.abs(Math.sin(tau * 2));
  const pump = Math.pow(Math.max(0, Math.cos(tau * 2)), 2.5);

  return {
    hipsOffset: {
      x: sway * 0.014,
      y: -0.006 - bounce * 0.01,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: sway * 4.0 * DEG,
        rz: sway * 1.8 * DEG,
      },
      mixamorigLeftUpLeg: {
        rx: (-3 - bounce * 4.0) * DEG,
        rz: (-2.6 - sway * 0.8) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.0) * DEG,
        rz: (2.6 - sway * 0.8) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 7.8) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 7.8) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 3.6) * DEG, rz: 2.2 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 3.6) * DEG, rz: -2.2 * DEG },
      mixamorigSpine: {
        rx: (-0.7 + bounce * 1.2) * DEG,
        ry: -sway * 2.0 * DEG,
        rz: -sway * 1.0 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 1.6 * DEG, rz: -sway * 0.8 * DEG },
      mixamorigSpine2: { ry: -sway * 1.3 * DEG },
      mixamorigNeck: { rx: bounce * 2.1 * DEG, rz: sway * 1.0 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.2) * DEG,
        ry: sway * 2.6 * DEG,
        rz: sway * 1.7 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + bounce * 1.8) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - bounce * 1.8) * DEG },
      mixamorigLeftArm: {
        rx: (-14 - pump * 9.0) * DEG,
        ry: (-6.0 - pump * 7.0) * DEG,
        rz: -23.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-16 - pump * 10.0) * DEG,
        ry: (6.0 + pump * 7.0) * DEG,
        rz: 23.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-49 - pump * 12.5) * DEG,
        ry: (-19 - pump * 12.5) * DEG,
        rz: -6.0 * DEG,
        twistY: 50 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-51 - pump * 13.5) * DEG,
        ry: (19 + pump * 12.5) * DEG,
        rz: 6.0 * DEG,
        twistY: -50 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds Dev Engineer (`dev-eng` / `temp-dev-engineer`)'s full suite of custom
 * persona-aligned `THREE.AnimationClip`s directly from his Mixamo `mixamorig*` bind-pose
 * skeleton (`targetRoot`).
 */
export function buildDevEngCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.3, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.8, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.08, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 3.9, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.7,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedDevEngSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.2, 24, frames, evalDanceLoop);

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
