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
 * Calibrated reference ground speed (m/s) for Ops Engineer (`ops` / `temp-ops-engineer`)
 * custom `Walk_Loop` on his 1.77 m Mixamo skeleton (`public/models/characters/ops.glb`).
 *
 * Computed from exact forward-kinematics foot travel on `public/models/characters/ops.glb`:
 * - Cycle duration: 1.06 s (two steady, grounded rugged trail-sneaker strides)
 * - Calibrated so foot ground velocity matches `WALK_SPEED` (1.48 m/s) and
 *   `BREAK_WALK_SPEED` (1.12 m/s) 1:1 via `GlbSkinnedRigAdapter`.
 */
export const OPS_REF_WALK_SPEED = 0.99;

/**
 * Relaxed technical-shell arms-at-sides baseline for Ops Engineer (`ops`):
 * `ops.glb` bind-pose upper arms sit at ~36.15° from vertical with a 0.369 m
 * shoulder span (dark navy hooded technical shell jacket with white `OPS` chest badge,
 * black tee, black cargo pants). Dropping ~27.5° lowers his arms cleanly alongside
 * his shell jacket and cargo pockets with zero torso/hip clipping, soft elbow bend,
 * and natural inward-facing palms.
 */
function relaxedOpsArms(breath: number): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.4 + breath * 0.55) * DEG },
    mixamorigRightShoulder: { rz: (1.4 - breath * 0.55) * DEG },
    mixamorigLeftArm: {
      rx: (1.4 + breath * 0.45) * DEG,
      ry: -2.2 * DEG,
      rz: (-27.5 + breath * 0.5) * DEG,
    },
    mixamorigRightArm: {
      rx: (1.4 + breath * 0.45) * DEG,
      ry: 2.2 * DEG,
      rz: (27.5 - breath * 0.5) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-11.0 - breath * 0.75) * DEG,
      rz: -4.6 * DEG,
      twistY: 68 * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-11.0 - breath * 0.75) * DEG,
      rz: 4.6 * DEG,
      twistY: -68 * DEG,
    },
    mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
    mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
  };
}

/**
 * Grounded, composed standing stance for Ops Engineer (`ops`):
 * `ops.glb` bind-pose legs have ~5.56° thigh splay (ankle sep 0.279 m, toe sep 0.361 m).
 * Gently adducting thighs (-2.4° / +2.4°) brings his rugged trail sneakers into a
 * steady, planted ~0.21 m stance with calm readiness and zero floor penetration.
 */
function groundedOpsStandingLegs(sway: number): {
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
        ry: 1.0 * DEG + sway * 0.65 * DEG,
        rz: (-0.6 + sway * 0.4) * DEG,
      },
      // Left trail sneaker planted firmly
      mixamorigLeftUpLeg: {
        rx: 0.4 * DEG,
        ry: 1.0 * DEG,
        rz: (-2.4 - sway * 0.35) * DEG,
      },
      mixamorigLeftLeg: { rx: 1.4 * DEG },
      mixamorigLeftFoot: { rx: -1.8 * DEG, rz: 2.0 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right trail sneaker slightly relaxed for natural, non-robotic standing posture
      mixamorigRightUpLeg: {
        rx: -2.0 * DEG,
        ry: -1.4 * DEG,
        rz: (2.4 - sway * 0.35) * DEG,
      },
      mixamorigRightLeg: { rx: 3.8 * DEG },
      mixamorigRightFoot: { rx: -1.8 * DEG, rz: -2.0 * DEG },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

/**
 * Ergonomic seated lower-body pose for Ops Engineer (`ops`):
 * Calibrated to `ops.glb`'s 0.924 m bind-pose hip height (`hipsOffset.y = -0.388` -> 0.536 m hips,
 * 0.479 m thigh centerline) so thighs rest cleanly on 0.48 m workstation / lounge sofa cushions
 * (and adapt smoothly to 0.45 m meeting & lounge accent chairs via `resolveSeatSurfaceY`) with
 * rugged trail sneakers planted flat at y >= 0.
 */
function relaxedOpsSeatedLegs(): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  return {
    hipsOffset: { x: 0, y: -0.388, z: 0.055 },
    bones: {
      mixamorigHips: { rx: -2.2 * DEG, ry: 0, rz: 0 },
      mixamorigLeftUpLeg: { rx: -88 * DEG, ry: -1.4 * DEG, rz: -1.8 * DEG },
      mixamorigRightUpLeg: { rx: -88 * DEG, ry: 1.4 * DEG, rz: 1.8 * DEG },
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
// 1. Idle_Loop (4.2s) — Steady, Grounded Ops Engineer Standing Idle
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const slowSway = Math.sin(tau);
  // Symmetric telemetry/rack-scan micro-motion centered cleanly at ry = 0, rz = 0 at phase = 0
  const headLook = Math.sin(tau);
  const headMicroTilt = Math.sin(tau);

  const legs = groundedOpsStandingLegs(slowSway);
  const arms = relaxedOpsArms(breath);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips static rz (-0.6°) and ry (+1.0°) cleanly so neck/head sits level
      mixamorigSpine: {
        rx: (-0.4 - breath * 0.45) * DEG,
        rz: (0.6 - slowSway * 0.4) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.5 - breath * 0.6) * DEG,
        ry: (-0.5 - slowSway * 0.32) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 0.7) * DEG,
        ry: (-0.5 - slowSway * 0.32) * DEG,
      },
      mixamorigNeck: {
        rx: (1.0 + breath * 0.38) * DEG,
        ry: headLook * 2.0 * DEG,
        rz: headMicroTilt * 0.32 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 - breath * 0.45) * DEG,
        ry: headLook * 2.5 * DEG,
        rz: headMicroTilt * 0.42 * DEG,
      },
      ...arms,
    },
  };
}

// ============================================================================
// 2. Idle_Talking_Loop (3.7s) — Natural Empty-Handed Incident & Infra Walkthrough
// ============================================================================
function evalIdleTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const sway = Math.sin(tau - 0.3);
  // Measured, reassuring open-palm SRE/deployment briefing gestures (empty-handed)
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.88));
  const nod = Math.sin(tau * 2 + 0.15);

  const legs = groundedOpsStandingLegs(sway * 0.68);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.0 - breath * 0.38) * DEG,
        ry: (gRight * 2.0 - gLeft * 1.8) * DEG,
        rz: 0.35 * DEG,
      },
      mixamorigSpine1: {
        rx: (0.8 - breath * 0.55) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.6) * DEG,
      },
      mixamorigSpine2: {
        rx: (0.6 - breath * 0.65) * DEG,
        ry: (gRight * 1.4 - gLeft * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + nod * 2.0) * DEG,
        ry: Math.sin(tau) * 3.0 * DEG,
        rz: Math.sin(tau) * 0.85 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + nod * 2.4) * DEG,
        ry: Math.sin(tau) * 3.5 * DEG,
        rz: Math.sin(tau) * 1.05 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.4) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.4) * DEG },
      // Empty-handed natural ops briefing gestures clearing hooded technical shell jacket
      mixamorigLeftArm: {
        rx: (-5 - gLeft * 16.5) * DEG,
        ry: (-3.2 - gLeft * 7.0) * DEG,
        rz: (-26.5 + gLeft * 2.6) * DEG,
      },
      mixamorigRightArm: {
        rx: (-6 - gRight * 18.5) * DEG,
        ry: (3.2 + gRight * 9.0) * DEG,
        rz: (26.5 - gRight * 2.6) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-21 - gLeft * 28) * DEG,
        ry: (-9 - gLeft * 10) * DEG,
        rz: -5.2 * DEG,
        twistY: (52 - gLeft * 30) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-23 - gRight * 31) * DEG,
        ry: (9 + gRight * 12) * DEG,
        rz: 5.2 * DEG,
        twistY: (-52 + gRight * 34) * DEG,
      },
      mixamorigLeftHand: { rx: (2 - gLeft * 7.0) * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: (2 - gRight * 8.0) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 3. Walk_Loop (1.06s) — Steady, Grounded Trail-Sneaker Patrol Stride
// ============================================================================
function evalWalkLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const s = Math.sin(tau);
  const c = Math.cos(tau);
  const doubleFreq = Math.cos(tau * 2);

  // Steady trail-sneaker stride:
  // Thigh swings between -21.5° (forward heel-strike) and +17.5° (rear push-off) -> ~39° arc
  const leftHipRx = (-2.0 - 19.5 * s) * DEG;
  const rightHipRx = (-2.0 + 19.5 * s) * DEG;

  // Confident swing-phase knee flexion (peak ~39.5°) and grounded stance (3.5°–6°)
  const leftSwing = Math.max(0, Math.cos(tau));
  const rightSwing = Math.max(0, -Math.cos(tau));
  const leftKneeRx = (3.5 + 36.0 * Math.pow(leftSwing, 1.35)) * DEG;
  const rightKneeRx = (3.5 + 36.0 * Math.pow(rightSwing, 1.35)) * DEG;

  // Steady heel-to-toe trail-sneaker roll
  const leftFootRx = (-2.5 + 9.0 * Math.max(0, s) - 8.2 * Math.max(0, -s)) * DEG;
  const rightFootRx = (-2.5 + 9.0 * Math.max(0, -s) - 8.2 * Math.max(0, s)) * DEG;
  const leftToeRx = 11.5 * Math.max(0, -s) * DEG;
  const rightToeRx = 11.5 * Math.max(0, s) * DEG;

  // Vertical hip bob calibrated so stance trail sneaker & toe stay grounded at y >= 0
  const hipBobY = 0.015 + 0.0105 * doubleFreq;
  const hipSwayX = -0.0052 * s;
  const hipYaw = 3.6 * s * DEG;
  const hipRoll = -1.05 * s * DEG;

  // Steady opposite arm swing clearing dark navy shell jacket & black cargo pants
  const leftArmSwing = (1.5 + 15.8 * s) * DEG;
  const rightArmSwing = (1.5 - 15.8 * s) * DEG;

  return {
    hipsOffset: { x: hipSwayX, y: hipBobY, z: 0 },
    bones: {
      mixamorigHips: {
        rx: 1.7 * DEG,
        ry: hipYaw,
        rz: hipRoll,
      },
      mixamorigSpine: {
        rx: 1.2 * DEG,
        ry: -1.8 * s * DEG,
        rz: 0.55 * s * DEG,
      },
      mixamorigSpine1: {
        rx: 0.85 * DEG,
        ry: -2.0 * s * DEG,
        rz: 0.42 * s * DEG,
      },
      mixamorigSpine2: {
        rx: 0.5 * DEG,
        ry: -1.8 * s * DEG,
        rz: 0.32 * s * DEG,
      },
      mixamorigNeck: {
        rx: -1.0 * DEG,
        ry: 0.85 * s * DEG,
      },
      mixamorigHead: {
        rx: (-0.75 + 0.55 * doubleFreq) * DEG,
        ry: 0.65 * s * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.4 + 0.6 * c) * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 0.6 * c) * DEG },
      mixamorigLeftArm: {
        rx: leftArmSwing,
        ry: -2.2 * DEG,
        rz: -26.5 * DEG,
      },
      mixamorigRightArm: {
        rx: rightArmSwing,
        ry: 2.2 * DEG,
        rz: 26.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-12.0 - 8.2 * Math.max(0, -s)) * DEG,
        rz: -4.6 * DEG,
        twistY: 68 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-12.0 - 8.2 * Math.max(0, s)) * DEG,
        rz: 4.6 * DEG,
        twistY: -68 * DEG,
      },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightHand: { rx: 2 * DEG, rz: 2.0 * DEG },
      // Straight trail-sneaker track correcting bind-pose leg splay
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
// 4. Sitting_Idle_Loop (3.8s) — Focused Incident & Terminal Console Typing
// ============================================================================
function evalSittingIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  // Focused terminal CLI / deployment runbook typing cadence
  const typeL = Math.sin(tau * 6);
  const typeR = Math.sin(tau * 6 + 2.0);
  // Steady multi-monitor telemetry & log scan centered cleanly at ry = 0, rz = 0 at phase = 0
  const headScan = Math.sin(tau);

  const legs = relaxedOpsSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Focused forward ergonomic posture toward terminal & observability monitors
      mixamorigSpine: { rx: (3.9 - breath * 0.38) * DEG },
      mixamorigSpine1: { rx: (3.1 - breath * 0.52) * DEG },
      mixamorigSpine2: { rx: (2.3 - breath * 0.52) * DEG },
      mixamorigNeck: {
        rx: (2.9 + breath * 0.38) * DEG,
        ry: headScan * 2.7 * DEG,
        rz: headScan * 0.28 * DEG,
      },
      mixamorigHead: {
        rx: (3.5 - breath * 0.45) * DEG,
        ry: headScan * 3.4 * DEG,
        rz: headScan * 0.38 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + breath * 0.45) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - breath * 0.45) * DEG },
      // Upper arms angled forward so hands rest cleanly over keyboard home row
      mixamorigLeftArm: {
        rx: (-34 + typeL * 0.85) * DEG,
        ry: -6.2 * DEG,
        rz: -24.5 * DEG,
      },
      mixamorigRightArm: {
        rx: (-34 + typeR * 0.85) * DEG,
        ry: 6.2 * DEG,
        rz: 24.5 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-42 + typeL * 2.4) * DEG,
        ry: -27 * DEG,
        rz: -5.2 * DEG,
        twistY: 118 * DEG, // palms downward over keyboard
      },
      mixamorigRightForeArm: {
        rx: (-42 + typeR * 2.4) * DEG,
        ry: 27 * DEG,
        rz: 5.2 * DEG,
        twistY: -118 * DEG,
      },
      mixamorigLeftHand: { rx: (4 + typeL * 3.0) * DEG },
      mixamorigRightHand: { rx: (4 + typeR * 3.0) * DEG },
    },
  };
}

// ============================================================================
// 5. Sitting_Talking_Loop (3.6s) — Seated Ops Sync & Lounge Chat (Empty-Handed)
// ============================================================================
function evalSittingTalkingLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  const breath = Math.sin(tau);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.86));
  const nod = Math.sin(tau * 2);

  const legs = relaxedOpsSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (2.3 - breath * 0.38) * DEG,
        ry: (gRight * 2.1 - gLeft * 1.8) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.7 - breath * 0.52) * DEG,
        ry: (gRight * 1.8 - gLeft * 1.5) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.2 - breath * 0.52) * DEG,
        ry: (gRight * 1.4 - gLeft * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.6 + nod * 2.0) * DEG,
        ry: Math.sin(tau + 0.25) * 3.4 * DEG,
        rz: Math.cos(tau) * 1.15 * DEG,
      },
      mixamorigHead: {
        rx: (1.0 + nod * 2.4) * DEG,
        ry: Math.sin(tau + 0.25) * 3.9 * DEG,
        rz: Math.cos(tau) * 1.45 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + gLeft * 2.1) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - gRight * 2.1) * DEG },
      // Empty-handed natural seated ops discussion gestures (no handheld mugs)
      mixamorigLeftArm: {
        rx: (-15 - gLeft * 13.5) * DEG,
        ry: (-5.0 - gLeft * 5.8) * DEG,
        rz: -25.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-15 - gRight * 14.5) * DEG,
        ry: (5.0 + gRight * 7.8) * DEG,
        rz: 25.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-48 - gLeft * 17.5) * DEG,
        ry: (-16 - gLeft * 9.0) * DEG,
        rz: -5.8 * DEG,
        twistY: (68 - gLeft * 34) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-48 - gRight * 19.5) * DEG,
        ry: (16 + gRight * 10.0) * DEG,
        rz: 5.8 * DEG,
        twistY: (-68 + gRight * 38) * DEG,
      },
      mixamorigLeftHand: { rx: (-3 - gLeft * 5.8) * DEG },
      mixamorigRightHand: { rx: (-3 - gRight * 6.8) * DEG },
    },
  };
}

// ============================================================================
// 6. Interact (1.9s) — Server Rack Telemetry Check / Deployment Sign-Off
// ============================================================================
function evalInteract(phase: number): PoseSample {
  const env = Math.sin(phase * Math.PI);
  const smoothEnv = env * env;
  const legs = groundedOpsStandingLegs(smoothEnv * 0.22);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: { rx: 2.1 * smoothEnv * DEG, ry: 2.6 * smoothEnv * DEG },
      mixamorigSpine1: { rx: 1.7 * smoothEnv * DEG, ry: 2.1 * smoothEnv * DEG },
      mixamorigSpine2: { rx: 1.2 * smoothEnv * DEG },
      mixamorigNeck: { rx: 2.5 * smoothEnv * DEG },
      mixamorigHead: { rx: 3.8 * smoothEnv * DEG, rz: -0.9 * smoothEnv * DEG },
      mixamorigLeftShoulder: { rz: -1.4 * DEG },
      mixamorigRightShoulder: { rz: (1.4 - 2.7 * smoothEnv) * DEG },
      mixamorigLeftArm: { rx: (1.4 - 2.2 * smoothEnv) * DEG, ry: -2.2 * DEG, rz: -27.5 * DEG },
      mixamorigLeftForeArm: { rx: (-11.0 - 5.2 * smoothEnv) * DEG, rz: -4.6 * DEG, twistY: 64 * DEG },
      mixamorigLeftHand: { rx: 2 * DEG, rz: -2.0 * DEG },
      mixamorigRightArm: {
        rx: (1.4 - 32 * smoothEnv) * DEG,
        ry: (2.2 + 8.0 * smoothEnv) * DEG,
        rz: (27.5 - 3.0 * smoothEnv) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-11.0 - 26 * smoothEnv) * DEG,
        ry: 9.5 * smoothEnv * DEG,
        rz: 4.6 * DEG,
        twistY: (-64 + 40 * smoothEnv) * DEG,
      },
      mixamorigRightHand: { rx: (2 - 7.5 * smoothEnv) * DEG, rz: 2.0 * DEG },
    },
  };
}

// ============================================================================
// 7. Dance_Loop (2.15s) — Grounded Zero-Downtime Release Celebration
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
        rz: (-2.4 - sway * 0.75) * DEG,
      },
      mixamorigRightUpLeg: {
        rx: (-3 - bounce * 4.0) * DEG,
        rz: (2.4 - sway * 0.75) * DEG,
      },
      mixamorigLeftLeg: { rx: (5 + bounce * 7.8) * DEG },
      mixamorigRightLeg: { rx: (5 + bounce * 7.8) * DEG },
      mixamorigLeftFoot: { rx: (-2 - bounce * 3.6) * DEG, rz: 2.0 * DEG },
      mixamorigRightFoot: { rx: (-2 - bounce * 3.6) * DEG, rz: -2.0 * DEG },
      mixamorigSpine: {
        rx: (-0.7 + bounce * 1.1) * DEG,
        ry: -sway * 2.0 * DEG,
        rz: -sway * 0.95 * DEG,
      },
      mixamorigSpine1: { ry: -sway * 1.6 * DEG, rz: -sway * 0.75 * DEG },
      mixamorigSpine2: { ry: -sway * 1.3 * DEG },
      mixamorigNeck: { rx: bounce * 2.0 * DEG, rz: sway * 0.95 * DEG },
      mixamorigHead: {
        rx: (-0.5 + bounce * 3.2) * DEG,
        ry: sway * 2.6 * DEG,
        rz: sway * 1.7 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.3 + bounce * 1.8) * DEG },
      mixamorigRightShoulder: { rz: (1.3 - bounce * 1.8) * DEG },
      mixamorigLeftArm: {
        rx: (-15 - pump * 9.0) * DEG,
        ry: (-6.0 - pump * 7.0) * DEG,
        rz: -25.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-17 - pump * 10.0) * DEG,
        ry: (6.0 + pump * 7.0) * DEG,
        rz: 25.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-49 - pump * 12.5) * DEG,
        ry: (-19 - pump * 12.0) * DEG,
        rz: -5.8 * DEG,
        twistY: 50 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-51 - pump * 13.5) * DEG,
        ry: (19 + pump * 12.0) * DEG,
        rz: 5.8 * DEG,
        twistY: -50 * DEG,
      },
      mixamorigLeftHand: { rx: -3 * DEG },
      mixamorigRightHand: { rx: -3 * DEG },
    },
  };
}

/**
 * Builds Ops Engineer (`ops` / `temp-ops-engineer`)'s full suite of custom
 * persona-aligned `THREE.AnimationClip`s directly from his Mixamo `mixamorig*` bind-pose
 * skeleton (`targetRoot`).
 */
export function buildOpsCustomClips(
  targetRoot: THREE.Object3D,
): Map<OfficeAnimClipName, THREE.AnimationClip> {
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.2, 24, frames, evalIdleLoop);
  const idleTalkingClip = sampleClip('Idle_Talking_Loop', 3.7, 24, frames, evalIdleTalkingLoop);
  const walkClip = sampleClip('Walk_Loop', 1.06, 24, frames, evalWalkLoop);
  const sittingIdleClip = sampleClip('Sitting_Idle_Loop', 3.8, 24, frames, evalSittingIdleLoop);
  const sittingTalkingClip = sampleClip(
    'Sitting_Talking_Loop',
    3.6,
    24,
    frames,
    evalSittingTalkingLoop,
  );
  const seatedLegs = relaxedOpsSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 1.9, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.15, 24, frames, evalDanceLoop);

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
