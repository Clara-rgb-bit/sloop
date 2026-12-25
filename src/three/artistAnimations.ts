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

/**
 * Shared baseline relaxed arm-at-sides pose for Artist (drops her 34.9° Mixamo A-pose arms
 * ~26° cleanly alongside her knit sweater & pleated mini skirt with zero clipping, soft
 * natural elbow bend, and pronated forearms so palms face gently inward).
 * Supports subtle expressive thinking/resting forearm lift (`rightThink`, `leftDrift`) so she
 * never looks stiffly frozen when standing idle or listening.
 */
function relaxedArtistArms(
  breath: number,
  rightThink = 0,
  leftDrift = 0,
): PoseMap {
  return {
    mixamorigLeftShoulder: { rz: (-1.5 + breath * 1.6 + leftDrift * 1.0) * DEG },
    mixamorigRightShoulder: { rz: (1.5 - breath * 1.6 - rightThink * 1.8) * DEG },
    mixamorigLeftArm: {
      rx: (2.0 + breath * 1.2 - leftDrift * 4.5) * DEG,
      ry: (-4 - leftDrift * 4.0) * DEG,
      rz: (-25.5 + breath * 1.1 + leftDrift * 1.5) * DEG,
    },
    mixamorigRightArm: {
      rx: (2.0 + breath * 1.2 - rightThink * 11.0) * DEG,
      ry: (4 + rightThink * 7.5) * DEG,
      rz: (25.5 - breath * 1.1 - rightThink * 2.0) * DEG,
    },
    mixamorigLeftForeArm: {
      rx: (-16 - breath * 1.8 - leftDrift * 9.0) * DEG,
      ry: (-4 - leftDrift * 6.0) * DEG,
      rz: -9 * DEG,
      twistY: (64 - leftDrift * 14) * DEG,
    },
    mixamorigRightForeArm: {
      rx: (-17 - breath * 1.8 - rightThink * 21.0) * DEG,
      ry: (5 + rightThink * 12.0) * DEG,
      rz: 9 * DEG,
      twistY: (-64 + rightThink * 26) * DEG,
    },
    mixamorigLeftHand: {
      rx: (3 - leftDrift * 5) * DEG,
      rz: (-3 - leftDrift * 3) * DEG,
    },
    mixamorigRightHand: {
      rx: (3 - rightThink * 8) * DEG,
      ry: (rightThink * 6) * DEG,
      rz: (3 + rightThink * 4) * DEG,
    },
  };
}

/**
 * Shared light, graceful feminine standing lower-body stance for Artist:
 * narrow stance in Mary Jane shoes, expressive asymmetric hip/knee weight shift,
 * grounded cleanly at y = 0.
 */
function gracefulStandingLegs(sway: number, breath = 0): {
  hipsOffset: { x: number; y: number; z: number };
  bones: PoseMap;
} {
  // Smooth weight transfer between left and right leg while keeping feet planted
  const rightBias = 0.5 + 0.5 * sway;
  const leftKneeDeg = 1.5 + rightBias * 4.2;
  const rightKneeDeg = 6.2 - rightBias * 4.2;

  return {
    hipsOffset: {
      x: 0.008 + sway * 0.016,
      y: -0.004 + breath * 0.004,
      z: 0,
    },
    bones: {
      mixamorigHips: {
        ry: (2.0 + sway * 3.6) * DEG,
        rz: (-1.5 + sway * 2.1) * DEG,
      },
      // Left leg shifts smoothly between primary support and relaxed poise
      mixamorigLeftUpLeg: {
        rx: (0.5 - rightBias * 2.8) * DEG,
        ry: 3.0 * DEG,
        rz: (-1.2 - sway * 1.1) * DEG,
      },
      mixamorigLeftLeg: { rx: leftKneeDeg * DEG },
      mixamorigLeftFoot: { rx: (-leftKneeDeg * 0.5 - 0.8) * DEG, rz: 0.8 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      // Right leg counter-shifts cleanly
      mixamorigRightUpLeg: {
        rx: (-4.0 + rightBias * 2.8) * DEG,
        ry: -4.0 * DEG,
        rz: (1.6 - sway * 1.1) * DEG,
      },
      mixamorigRightLeg: { rx: rightKneeDeg * DEG },
      mixamorigRightFoot: { rx: (-rightKneeDeg * 0.45 - 0.5) * DEG, rz: -1.0 * DEG },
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
    hipsOffset: { x: 0, y: -0.39, z: 0.05 },
    bones: {
      mixamorigHips: { rx: -2 * DEG, ry: 0, rz: 0 },
      // Thighs forward (-86°) and neatly adducted together for pleated mini skirt
      mixamorigLeftUpLeg: { rx: -86 * DEG, ry: 2 * DEG, rz: -2.2 * DEG },
      mixamorigRightUpLeg: { rx: -86 * DEG, ry: -2 * DEG, rz: 2.2 * DEG },
      // Shins bent 90° so Mary Jane shoes plant cleanly on floor at y = 0
      mixamorigLeftLeg: { rx: 90 * DEG, rz: 1.2 * DEG },
      mixamorigRightLeg: { rx: 90 * DEG, rz: -1.2 * DEG },
      mixamorigLeftFoot: { rx: -4 * DEG },
      mixamorigRightFoot: { rx: -4 * DEG },
      mixamorigLeftToeBase: { rx: 0 },
      mixamorigRightToeBase: { rx: 0 },
    },
  };
}

// ============================================================================
// 1. Idle_Loop (4.8s) — Lively, Expressive Feminine Standing Idle & Listening
// ============================================================================
function evalIdleLoop(phase: number): PoseSample {
  const tau = phase * Math.PI * 2;
  // Multi-harmonic periodic signals so breathing, weight shift, gaze, and hand gestures
  // feel organic and clearly readable without ever looking stiff or frozen.
  const breath = Math.sin(tau * 2);
  const weightShift = Math.sin(tau);
  const headYaw = Math.sin(tau) * 0.68 + Math.sin(tau * 2 + 0.65) * 0.32;
  const headNod = Math.sin(tau * 2 - 0.45);
  const headTilt = Math.sin(tau + 0.35);
  // Periodic relaxed thinking/listening forearm micro-gesture (zero skirt/torso clipping)
  const rightThink = Math.pow(Math.max(0, Math.sin(tau - 0.35)), 1.6);
  const leftDrift = Math.pow(Math.max(0, Math.sin(tau - Math.PI * 0.95)), 1.5);

  const legs = gracefulStandingLegs(weightShift, breath);
  const arms = relaxedArtistArms(breath, rightThink, leftDrift);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Counter-balance hips sway cleanly so torso & head feel fluid and poised
      mixamorigSpine: {
        rx: (-0.8 - breath * 1.1) * DEG,
        ry: (-weightShift * 1.5 + rightThink * 1.6) * DEG,
        rz: (1.5 - weightShift * 1.5) * DEG,
      },
      mixamorigSpine1: {
        rx: (-0.6 - breath * 1.3) * DEG,
        ry: (-1.1 - weightShift * 1.2 + rightThink * 1.4) * DEG,
      },
      mixamorigSpine2: {
        rx: (-0.4 - breath * 1.5) * DEG,
        ry: (-0.9 - weightShift * 1.0 + rightThink * 1.2) * DEG,
      },
      mixamorigNeck: {
        rx: (1.2 + headNod * 2.2 + breath * 0.6) * DEG,
        ry: headYaw * 5.2 * DEG,
        rz: headTilt * 1.8 * DEG,
      },
      mixamorigHead: {
        rx: (0.8 + headNod * 3.0 - breath * 0.5) * DEG,
        ry: headYaw * 7.8 * DEG,
        rz: headTilt * 2.4 * DEG,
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
  const breath = Math.sin(tau * 2);
  const sway = Math.sin(tau - 0.35);
  const gRight = Math.max(0, Math.sin(tau));
  const gLeft = Math.max(0, Math.sin(tau - Math.PI * 0.78));
  const nod = Math.sin(tau * 2 + 0.25);

  const legs = gracefulStandingLegs(sway * 0.9, breath * 0.6);

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      mixamorigSpine: {
        rx: (1.8 - breath * 0.9) * DEG,
        ry: (gRight * 3.4 - gLeft * 3.0) * DEG,
        rz: (0.8 - sway * 1.1) * DEG,
      },
      mixamorigSpine1: {
        rx: (1.4 - breath * 1.0) * DEG,
        ry: (gRight * 3.2 - gLeft * 2.8) * DEG,
      },
      mixamorigSpine2: {
        rx: (1.1 - breath * 1.1) * DEG,
        ry: (gRight * 2.6 - gLeft * 2.2) * DEG,
      },
      mixamorigNeck: {
        rx: (2.0 + nod * 3.2) * DEG,
        ry: Math.sin(tau) * 5.2 * DEG,
        rz: Math.sin(tau + 0.2) * 2.0 * DEG,
      },
      mixamorigHead: {
        rx: (1.2 + nod * 4.2) * DEG,
        ry: Math.sin(tau) * 6.4 * DEG,
        rz: Math.sin(tau + 0.2) * 2.4 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + gLeft * 4.2) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - gRight * 4.2) * DEG },
      mixamorigLeftArm: {
        rx: (-6 - gLeft * 22) * DEG,
        ry: (-6 - gLeft * 12) * DEG,
        rz: (-24 + gLeft * 3.5) * DEG,
      },
      mixamorigRightArm: {
        rx: (-7 - gRight * 24) * DEG,
        ry: (6 + gRight * 14) * DEG,
        rz: (24 - gRight * 3.5) * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-26 - gLeft * 34) * DEG,
        ry: (-14 - gLeft * 18) * DEG,
        rz: -10 * DEG,
        twistY: (54 - gLeft * 42) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-28 - gRight * 38) * DEG,
        ry: (14 + gRight * 20) * DEG,
        rz: 10 * DEG,
        twistY: (-54 + gRight * 46) * DEG,
      },
      mixamorigLeftHand: { rx: (4 - gLeft * 11) * DEG, rz: (-4 - gLeft * 4) * DEG },
      mixamorigRightHand: { rx: (4 - gRight * 13) * DEG, rz: (4 + gRight * 4) * DEG },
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
  const breath = Math.sin(tau * 2);
  // Expressive, organic pen-tablet drawing motion (right hand sketching strokes, left hand tapping shortcut dial)
  const sketchX = Math.sin(tau * 3);
  const sketchZ = Math.cos(tau * 2 + 0.4);
  const dialTap = Math.sin(tau * 2 - 0.6);
  // Clear gaze switching between dual monitors and pen tablet
  const headScan = Math.sin(tau) * 0.72 + Math.sin(tau * 2 + 0.5) * 0.28;
  const headLookDown = Math.sin(tau * 2) * 0.5 + 0.5;

  const legs = neatArtistSeatedLegs();

  return {
    hipsOffset: legs.hipsOffset,
    bones: {
      ...legs.bones,
      // Attentive slight forward lean with organic breathing & sketching follow-through
      mixamorigSpine: {
        rx: (3.5 - breath * 0.8 + headLookDown * 0.9) * DEG,
        ry: sketchX * 1.4 * DEG,
      },
      mixamorigSpine1: {
        rx: (3.0 - breath * 1.0 + headLookDown * 0.8) * DEG,
        ry: sketchX * 1.2 * DEG,
      },
      mixamorigSpine2: {
        rx: (2.2 - breath * 1.1) * DEG,
        ry: headScan * 1.4 * DEG,
      },
      mixamorigNeck: {
        rx: (3.8 + headLookDown * 3.8 + breath * 0.5) * DEG,
        ry: headScan * 5.2 * DEG,
        rz: headScan * 1.4 * DEG,
      },
      mixamorigHead: {
        rx: (4.2 + headLookDown * 4.6 - breath * 0.5) * DEG,
        ry: headScan * 7.4 * DEG,
        rz: headScan * 1.8 * DEG,
      },
      mixamorigLeftShoulder: { rz: (-1.5 + breath * 1.2 + dialTap * 0.8) * DEG },
      mixamorigRightShoulder: { rz: (1.5 - breath * 1.2 - sketchX * 1.1) * DEG },
      // Left arm rests lightly near the pen-tablet express key / shortcut area (y ≈ 0.80 m, dz ≈ 0.44 m)
      mixamorigLeftArm: {
        rx: (-35 + dialTap * 2.2) * DEG,
        ry: (-8 + dialTap * 1.6) * DEG,
        rz: -22 * DEG,
      },
      // Right arm positioned for creative stylus sketching over pen tablet (y ≈ 0.80 m, dz ≈ 0.46 m)
      mixamorigRightArm: {
        rx: (-37 + sketchZ * 3.8) * DEG,
        ry: (10 + sketchX * 4.5) * DEG,
        rz: 22 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-57 + dialTap * 4.2) * DEG,
        ry: (-20 + dialTap * 2.2) * DEG,
        rz: -8 * DEG,
        twistY: 126 * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-55 + sketchZ * 6.5) * DEG,
        ry: (22 + sketchX * 7.2) * DEG,
        rz: 8 * DEG,
        twistY: (-120 + sketchX * 8) * DEG,
      },
      mixamorigLeftHand: { rx: (5 + dialTap * 4.5) * DEG },
      mixamorigRightHand: {
        rx: (7 + sketchZ * 7.5) * DEG,
        ry: sketchX * 8.5 * DEG,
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
        rx: (-15 - gLeft * 18) * DEG,
        ry: (-6 - gLeft * 8) * DEG,
        rz: -29.0 * DEG,
      },
      mixamorigRightArm: {
        rx: (-15 - gRight * 20) * DEG,
        ry: (6 + gRight * 10) * DEG,
        rz: 29.0 * DEG,
      },
      mixamorigLeftForeArm: {
        rx: (-28 - gLeft * 36) * DEG,
        ry: (-24 - gLeft * 10) * DEG,
        rz: -12 * DEG,
        twistY: (82 - gLeft * 46) * DEG,
      },
      mixamorigRightForeArm: {
        rx: (-28 - gRight * 38) * DEG,
        ry: (24 + gRight * 12) * DEG,
        rz: 12 * DEG,
        twistY: (-82 + gRight * 48) * DEG,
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
  const frames = captureRestFrames(targetRoot, MIXAMO_CORE_ANIMATED_BONES);
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();

  const idleClip = sampleClip('Idle_Loop', 4.8, 28, frames, evalIdleLoop);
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
  const seatedLegs = neatArtistSeatedLegs();
  const sittingRelaxedClip = buildSittingRelaxedLoopClip(frames, seatedLegs);
  const sittingStretchClip = buildSittingStretchLoopClip(frames, seatedLegs);
  const interactClip = sampleClip('Interact', 2.0, 20, frames, evalInteract);
  const danceClip = sampleClip('Dance_Loop', 2.4, 24, frames, evalDanceLoop);

  clips.set('Idle_Loop', idleClip);
  clips.set('Idle_Talking_Loop', idleTalkingClip);
  // Provide Walk_Loop alias so any fallback walk request uses Artist's graceful stride
  setClipWithAlias(clips, 'Walk_Formal_Loop', walkFormalClip, 'Walk_Loop');
  clips.set('Sitting_Idle_Loop', sittingIdleClip);
  clips.set('Sitting_Talking_Loop', sittingTalkingClip);
  clips.set('Sitting_Relaxed_Loop', sittingRelaxedClip);
  clips.set('Sitting_Stretch_Loop', sittingStretchClip);
  clips.set('Interact', interactClip);
  clips.set('Dance_Loop', danceClip);

  return clips;
}
