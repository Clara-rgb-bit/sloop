import * as THREE from 'three';
import type { HumanRoleKey } from '../../components/HumanCharacter3D';
import { OFFICE_CHAIR_SEAT_Y, type CharacterPoseType } from '../officeLayout';

/**
 * Strict physiological joint limits (radians) ensuring zero joint distortion,
 * inversion, detachment, or unnatural twisting.
 */
export const JOINT_LIMITS = {
  hipPitchMin: -1.55,
  hipPitchMax: 0.9,
  kneePitchMin: 0.0,
  kneePitchMax: 1.62,
  shoulderPitchMin: -1.45,
  shoulderPitchMax: 0.9,
  elbowPitchMin: -2.05,
  elbowPitchMax: 0.0,
  spinePitchMin: -0.22,
  spinePitchMax: 0.22,
} as const;

export function clampJoint(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Frame-rate-independent exponential damping: converges smoothly regardless of FPS (30/60/120Hz).
 */
export function expDamp(current: number, target: number, lambda: number, dt: number): number {
  const clampedDt = Math.max(0, Math.min(dt, 0.1));
  if (clampedDt === 0 || lambda <= 0) return current;
  const alpha = 1 - Math.exp(-lambda * clampedDt);
  return current + (target - current) * alpha;
}

/**
 * Hermite cubic smoothstep easing in [0, 1].
 */
export function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export interface ArticulatedHumanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  selectionRing: THREE.Mesh;
  syncPulseRing: THREE.Mesh | null;
  headWorldAnchor: THREE.Object3D;
  coffeeMug: THREE.Group;
  /** Runtime animation state */
  stridePhase: number;
  microSeed: number;
  walkWeight: number;
  sitWeight: number;
  standingPelvisY: number;
  role: HumanRoleKey;
  dispose: () => void;
}

export interface HumanPoseOptions {
  hasCoffeeCup?: boolean;
  reducedMotion?: boolean;
  /** Keep seated leg posture during seated celebration/wrap-up beats */
  isSeated?: boolean;
  /** World-space top Y (meters) of the chair or sofa cushion (default: OFFICE_CHAIR_SEAT_Y = 0.48 m) */
  seatSurfaceY?: number;
  /** Additive head yaw offset (radians) from passerby glance or speaker tracking */
  glanceYawOffset?: number;
  /** Additive head pitch offset (radians) from subtle nod micro-beats */
  nodPitchOffset?: number;
  /** Additive head roll offset (radians) from creative tilt micro-beats */
  headRollOffset?: number;
  /** Brief friendly acknowledge wave weight (0..1) */
  waveWeight?: number;
  /** Subtle idle stretch micro-motion weight (0..1) */
  stretchBoost?: number;
  /** When explicitly `false`, downgrades talking/gesturing poses to calm solo `'idle'` */
  hasConversationPartner?: boolean;
  /** True when seated on the lounge velvet sofa or lounge accent chair (no desk/keyboard) */
  isLoungeSeat?: boolean;
}

/**
 * Updates a character's hierarchical pose with frame-rate-independent exponential damping,
 * smoothstep micro-behavior transitions, and strict physiological joint clamps.
 * Walking stride frequency is synchronized directly to world-space `moveSpeed` (zero foot sliding).
 */
export function updateArticulatedHumanPose(
  rig: ArticulatedHumanRig,
  pose: CharacterPoseType,
  moveSpeed: number,
  elapsedSec: number,
  dt: number,
  isSelected: boolean,
  isSyncPulsing: boolean,
  options?: HumanPoseOptions,
): void {
  const reducedMotion = Boolean(options?.reducedMotion);
  const keepSeated = Boolean(options?.isSeated);
  const isLoungeSeat = Boolean(options?.isLoungeSeat);
  const hasPartner = options?.hasConversationPartner !== false;
  const effectivePose: CharacterPoseType =
    !hasPartner &&
    (pose === 'chat_talk' || pose === 'present_discuss' || pose === 'celebrate')
      ? 'idle'
      : pose;
  const seatSurfaceY = options?.seatSurfaceY ?? OFFICE_CHAIR_SEAT_Y;
  // Pelvis center sits +0.055 m above seat cushion top so pelvis bottom & thighs rest flush on the cushion
  // while shoes remain grounded near y = 0 without sinking underground.
  const seatedPelvisY = seatSurfaceY + 0.055;
  const seatedPelvisZ = 0.04;
  const blendRate = reducedMotion ? 18 : 9.2;
  const targetWalkWeight = moveSpeed > 0.05 ? Math.min(1, moveSpeed / 0.65) : 0;
  rig.walkWeight = expDamp(rig.walkWeight, targetWalkWeight, 11, dt);
  const isWalking = rig.walkWeight > 0.06;
  const targetSitWeight =
    !isWalking &&
    (effectivePose === 'sit_type' ||
      (keepSeated &&
        (effectivePose === 'sip_coffee' ||
          effectivePose === 'chat_talk' ||
          effectivePose === 'chat_listen' ||
          effectivePose === 'celebrate' ||
          effectivePose === 'stretch' ||
          effectivePose === 'idle')))
      ? 1
      : 0;
  rig.sitWeight = expDamp(rig.sitWeight, targetSitWeight, 8.5, dt);

  // Per-character phase-offset time so no two people animate in robotic lockstep
  const phase = rig.microSeed * Math.PI * 2;
  const t = reducedMotion ? 0 : elapsedSec;

  // Target joint angles
  let pelvisY = rig.standingPelvisY;
  let pelvisZ = 0;
  let spinePitch = 0;
  let spineRoll = 0;
  let headYaw = 0;
  let headPitch = 0;
  let headRoll = 0;
  let lHip = 0;
  let rHip = 0;
  let lKnee = 0;
  let rKnee = 0;
  let lShoulder = 0;
  let rShoulder = 0;
  let lShoulderZ = 0;
  let rShoulderZ = 0;
  let lShoulderY = 0;
  let rShoulderY = 0;
  let lElbow = -0.15;
  let rElbow = -0.15;

  if (isWalking) {
    // Synchronize stride frequency directly to world velocity (stride cycle = ~1.18m per full 2*PI cycle)
    const effectiveSpeed = Math.max(0.15, moveSpeed);
    const strideFreq = (effectiveSpeed / 1.18) * Math.PI * 2;
    rig.stridePhase += strideFreq * dt;
    const w = smoothstep(rig.walkWeight);
    const amp = Math.min(0.54, effectiveSpeed * 0.27) * w;

    const sinP = Math.sin(rig.stridePhase);
    const cosP = Math.cos(rig.stridePhase);

    lHip = -sinP * amp;
    rHip = sinP * amp;
    // Knees bend naturally during swing phase (never negative/inverted!)
    lKnee = Math.max(0.04, (cosP * amp * 1.15 + 0.1) * w);
    rKnee = Math.max(0.04, (-cosP * amp * 1.15 + 0.1) * w);

    // Opposite arm swing (Clara keeps right arm steadier holding tablet)
    lShoulder = sinP * amp * 0.72;
    rShoulder = rig.role === 'clara' ? -0.34 - sinP * amp * 0.18 : -sinP * amp * 0.72;
    lElbow = -0.28 - Math.max(0, sinP) * 0.24 * w;
    rElbow = rig.role === 'clara' ? -0.82 : -0.28 - Math.max(0, -sinP) * 0.24 * w;

    // Subtle vertical gait bob & torso counter-sway
    pelvisY = rig.standingPelvisY + Math.abs(sinP) * 0.02 * w;
    spinePitch = 0.045 * w;
    spineRoll = -sinP * 0.025 * w;
    headYaw = Math.sin(t * 0.7 + phase) * 0.06 * w;
  } else if (pose === 'sip_coffee' && !keepSeated) {
    // Natural empty-handed standing break/chat posture in corridors/aisles (feet grounded at y = 0, zero hip/knee bend)
    const breathe = Math.sin(t * 1.65 + phase) * 0.006;
    pelvisY = rig.standingPelvisY + breathe;
    spineRoll = Math.sin(t * 0.42 + phase) * 0.03;
    spinePitch = 0.015 + Math.sin(t * 0.7 + phase) * 0.012;
    lShoulder = -0.06 + Math.sin(t * 0.85 + phase) * 0.03;
    rShoulder = -0.08 - Math.sin(t * 0.85 + phase) * 0.03;
    lElbow = -0.28 + Math.sin(t * 0.7 + phase) * 0.04;
    rElbow = -0.32 - Math.sin(t * 0.7 + phase) * 0.04;
    lShoulderZ = 0.04;
    rShoulderZ = -0.04;
    lShoulderY = 0.06;
    rShoulderY = -0.06;
    headYaw = Math.sin(t * 0.55 + phase) * 0.16;
    headPitch = Math.sin(t * 0.9 + phase) * 0.03;
    headRoll = Math.sin(t * 0.48 + phase) * 0.045;
  } else if (pose === 'sit_type' || pose === 'sip_coffee') {
    // Clean seated posture resting squarely on chair/sofa cushion, feet planted near y = 0
    const breathe = Math.sin(t * 1.65 + phase) * 0.006;
    pelvisY = seatedPelvisY + breathe;
    pelvisZ = seatedPelvisZ;
    lHip = -1.52;
    rHip = -1.52;
    lKnee = 1.5;
    rKnee = 1.5;
    spineRoll = Math.sin(t * 0.42 + phase) * 0.032;

    // 20-second organic per-character workstation micro-behavior cycle
    const cyclePos = (t + rig.microSeed * 19.3) % 20;
    const isChillDesk = pose === 'sip_coffee';

    if (isLoungeSeat || (isChillDesk && cyclePos < 10)) {
      // Relaxed break seated posture: leaning back comfortably with hands resting naturally (no handheld cup, no air-typing)
      const sway = Math.sin(t * 0.6 + phase);
      spinePitch = -0.02 + sway * 0.015;
      lShoulder = -0.38;
      lElbow = -0.82;
      lShoulderZ = 0.06;
      lShoulderY = 0.12;
      rShoulder = -0.36;
      rElbow = -0.8;
      rShoulderZ = -0.06;
      rShoulderY = -0.12;
      headYaw = Math.sin(t * 0.5 + phase) * 0.16;
      headPitch = -0.02 + Math.sin(t * 0.8 + phase) * 0.025;
      headRoll = Math.sin(t * 0.45 + phase) * 0.04;
    } else if (cyclePos < 9.0) {
      // Phase 1: Organic typing bursts with natural micro-pauses (hands poised cleanly above keyboard at y ~ 0.81 m)
      const burstEnvelope = smoothstep(Math.sin((cyclePos / 9.0) * Math.PI * 3) * 0.5 + 0.5);
      const typeWave = Math.sin(t * 8.2 + phase * 3) * 0.028 * burstEnvelope;
      spinePitch = 0.075 + Math.sin(t * 0.9 + phase) * 0.015;
      lShoulder = -0.64 + typeWave;
      rShoulder = -0.64 - typeWave;
      lElbow = -1.22 - typeWave * 0.9;
      rElbow = -1.22 + typeWave * 0.9;
      lShoulderZ = 0.06;
      rShoulderZ = -0.06;
      lShoulderY = 0.16;
      rShoulderY = -0.16;
      headYaw = Math.sin(t * 0.65 + phase) * 0.09;
      headPitch = 0.05 + Math.sin(t * 1.4 + phase) * 0.025;
    } else if (cyclePos < 13.0) {
      // Phase 2: Glance toward secondary monitor + subtle thoughtful nod (hands resting cleanly above keyboard)
      const sub = (cyclePos - 9.0) / 4.0;
      const glanceWeight = smoothstep(Math.sin(sub * Math.PI));
      const glanceDir = rig.microSeed > 0.5 ? 1 : -1;
      spinePitch = 0.05;
      lShoulder = -0.62;
      rShoulder = -0.58;
      lElbow = -1.2;
      rElbow = -1.16;
      lShoulderZ = 0.05;
      rShoulderZ = -0.05;
      lShoulderY = 0.14;
      rShoulderY = -0.12;
      headYaw = glanceDir * 0.34 * glanceWeight;
      headPitch = 0.02 + Math.sin(sub * Math.PI * 4) * 0.055 * glanceWeight;
      headRoll = glanceDir * -0.05 * glanceWeight;
    } else if (cyclePos < 16.5) {
      // Phase 3: Brief relaxed pause & thoughtful scan across monitors (empty-handed)
      const sub = (cyclePos - 13.0) / 3.5;
      const pauseWeight = smoothstep(Math.sin(sub * Math.PI));
      spinePitch = 0.04 - pauseWeight * 0.05;
      lShoulder = -0.58 + pauseWeight * 0.08;
      lElbow = -1.14 + pauseWeight * 0.14;
      lShoulderZ = 0.06;
      lShoulderY = 0.14;
      rShoulder = -0.58 + pauseWeight * 0.08;
      rElbow = -1.14 + pauseWeight * 0.14;
      rShoulderZ = -0.06;
      rShoulderY = -0.14;
      headPitch = -0.04 * pauseWeight;
      headYaw = Math.sin(sub * Math.PI * 2) * 0.18 * pauseWeight;
    } else {
      // Phase 4: Lean back slightly & loosen shoulders / neck stretch
      const sub = (cyclePos - 16.5) / 3.5;
      const stretchWeight = smoothstep(Math.sin(sub * Math.PI));
      spinePitch = 0.05 - 0.14 * stretchWeight;
      lShoulder = -0.62 - 0.52 * stretchWeight;
      rShoulder = -0.62 - 0.52 * stretchWeight;
      lElbow = -1.2 + 0.48 * stretchWeight;
      rElbow = -1.2 + 0.48 * stretchWeight;
      lShoulderZ = 0.06 + 0.24 * stretchWeight;
      rShoulderZ = -0.06 - 0.24 * stretchWeight;
      headRoll = Math.sin(sub * Math.PI * 2) * 0.16 * stretchWeight;
      headPitch = -0.09 * stretchWeight;
    }
  } else if (effectivePose === 'chat_talk') {
    // Expressive conversational speaking with alternating hand gestures, head tilts & torso sway
    const breathe = Math.sin(t * 1.9 + phase) * 0.008;
    if (keepSeated) {
      pelvisY = seatedPelvisY + breathe;
      pelvisZ = seatedPelvisZ;
      lHip = -1.52;
      rHip = -1.52;
      lKnee = 1.5;
      rKnee = 1.5;
    } else {
      pelvisY = rig.standingPelvisY + breathe;
    }
    spinePitch = 0.025 + Math.sin(t * 1.1 + phase) * 0.018;
    spineRoll = Math.sin(t * 0.75 + phase) * 0.035;

    const gestureA = Math.sin(t * 2.5 + phase);
    const gestureB = Math.cos(t * 1.9 + phase * 1.3);

    rShoulder = -0.62 + gestureA * 0.22;
    rElbow = -0.86 + gestureB * 0.18;
    rShoulderZ = -0.06 - Math.max(0, gestureA) * 0.06;
    lShoulder = -0.42 - gestureB * 0.16;
    lElbow = -0.78 + gestureA * 0.14;
    lShoulderZ = 0.06;

    headYaw = Math.sin(t * 1.15 + phase) * 0.15;
    headPitch = Math.sin(t * 2.2 + phase) * 0.055;
    headRoll = Math.sin(t * 0.9 + phase) * 0.075;
  } else if (pose === 'chat_listen') {
    // Engaged listener: relaxed weight shift, periodic listening nods, natural empty-handed posture
    const breathe = Math.sin(t * 1.7 + phase) * 0.007;
    if (keepSeated) {
      pelvisY = seatedPelvisY + breathe;
      pelvisZ = seatedPelvisZ;
      lHip = -1.52;
      rHip = -1.52;
      lKnee = 1.5;
      rKnee = 1.5;
    } else {
      pelvisY = rig.standingPelvisY + breathe;
    }
    spineRoll = Math.sin(t * 0.55 + phase) * 0.03;
    spinePitch = 0.015;

    if (keepSeated) {
      lShoulder = -0.34;
      rShoulder = -0.34;
      lElbow = -0.78;
      rElbow = -0.78;
      lShoulderZ = 0.05;
      rShoulderZ = -0.05;
      lShoulderY = 0.12;
      rShoulderY = -0.12;
    } else {
      lShoulder = -0.12;
      rShoulder = -0.14;
      lElbow = -0.42;
      rElbow = -0.46;
      lShoulderY = 0.1;
      rShoulderY = -0.1;
    }

    // Periodic natural listening nods
    const nodCycle = (t + rig.microSeed * 7) % 4.5;
    const nod = nodCycle < 1.2 ? Math.sin((nodCycle / 1.2) * Math.PI * 2) * 0.095 : 0;
    headPitch = nod;
    headYaw = Math.sin(t * 0.6 + phase) * 0.11;
    headRoll = Math.sin(t * 0.45 + phase) * 0.055;
  } else if (pose === 'stretch') {
    // Full-body or seated shoulder/arm stretch & deep breath
    const cycle = (t + rig.microSeed * 8) % 6.0;
    const stretchW = cycle < 3.4 ? smoothstep(Math.sin((cycle / 3.4) * Math.PI)) : 0;
    const breathe = Math.sin(t * 1.6 + phase) * 0.008;
    if (keepSeated) {
      pelvisY = seatedPelvisY + breathe;
      pelvisZ = seatedPelvisZ;
      lHip = -1.52;
      rHip = -1.52;
      lKnee = 1.5;
      rKnee = 1.5;
    } else {
      pelvisY = rig.standingPelvisY + breathe + stretchW * 0.014;
    }
    spinePitch = -0.11 * stretchW;
    lShoulder = -0.15 - 1.15 * stretchW;
    rShoulder = -0.15 - 1.15 * stretchW;
    lElbow = -0.28 - 0.18 * stretchW;
    rElbow = -0.28 - 0.18 * stretchW;
    lShoulderZ = 0.26 * stretchW;
    rShoulderZ = -0.26 * stretchW;
    headPitch = -0.12 * stretchW;
    headRoll = Math.sin(t * 1.4 + phase) * 0.12 * stretchW;
  } else if (effectivePose === 'present_discuss') {
    // Expressive gesturing / presenting at dashboard or meeting table
    const breathe = Math.sin(t * 2.0 + phase) * 0.009;
    pelvisY = rig.standingPelvisY + breathe;
    spineRoll = Math.sin(t * 0.7 + phase) * 0.025;
    const gesture = Math.sin(t * 2.4 + phase);
    rShoulder = -0.68 + gesture * 0.18;
    rElbow = -0.78 + gesture * 0.15;
    lShoulder = -0.28 - gesture * 0.08;
    lElbow = -0.58;
    headYaw = Math.sin(t * 1.05 + phase) * 0.18;
    headPitch = Math.sin(t * 1.7 + phase) * 0.04;
    headRoll = Math.sin(t * 0.8 + phase) * 0.05;
  } else if (pose === 'patrol') {
    // Clara holding tablet: periodically glances down at tablet, then looks up to engage warmly
    const breathe = Math.sin(t * 2.1 + phase) * 0.009;
    pelvisY = rig.standingPelvisY + breathe;
    const patrolCycle = (t + rig.microSeed * 5) % 7.5;
    const tabletGlance = patrolCycle < 2.8 ? smoothstep(Math.sin((patrolCycle / 2.8) * Math.PI)) : 0;
    const engageGesture = patrolCycle >= 3.0 ? smoothstep(Math.sin(((patrolCycle - 3.0) / 4.5) * Math.PI)) : 0;

    rShoulder = -0.44 - tabletGlance * 0.18;
    rElbow = -0.94 - tabletGlance * 0.24;
    rShoulderY = -0.1 * tabletGlance;
    lShoulder = -0.18 - engageGesture * 0.28;
    lElbow = -0.35 - engageGesture * 0.42;
    spinePitch = 0.04 * tabletGlance;
    headPitch = 0.28 * tabletGlance - 0.03 * engageGesture + Math.sin(t * 2.1) * 0.03 * engageGesture;
    headYaw = (1 - tabletGlance) * Math.sin(t * 1.15) * 0.22;
    headRoll = Math.sin(t * 0.85) * 0.045 * engageGesture;
  } else if (effectivePose === 'celebrate') {
    // Subtle, lifelike Release / Live wrap-up beat: fist-pump, relieved nod, or satisfied stretch
    const breathe = Math.sin(t * 2.1 + phase) * 0.008;
    if (keepSeated) {
      pelvisY = seatedPelvisY + breathe;
      pelvisZ = seatedPelvisZ;
      lHip = -1.52;
      rHip = -1.52;
      lKnee = 1.5;
      rKnee = 1.5;
    } else {
      pelvisY = rig.standingPelvisY + breathe;
    }

    const cycle = (t + rig.microSeed * 4.5) % 4.2;
    const beat = cycle < 2.2 ? smoothstep(Math.sin((cycle / 2.2) * Math.PI)) : 0;

    if (rig.microSeed < 0.38) {
      // Variant A: Brief confident fist-pump + appreciative nod
      const pumpPulse = Math.sin(cycle * Math.PI * 2.4) * 0.12 * beat;
      spinePitch = -0.04 * beat;
      spineRoll = Math.sin(t * 1.2 + phase) * 0.03;
      rShoulder = -0.35 - 0.82 * beat + pumpPulse;
      rElbow = -0.75 - 0.65 * beat;
      rShoulderZ = -0.12 * beat;
      lShoulder = keepSeated ? -0.34 : -0.14;
      lElbow = keepSeated ? -0.92 : -0.32;
      headPitch = -0.05 * beat + Math.sin(cycle * Math.PI * 3) * 0.06 * beat;
      headYaw = Math.sin(t * 0.9 + phase) * 0.14;
    } else if (rig.microSeed < 0.72) {
      // Variant B: Relieved double nod + subtle open-hand approval gesture
      spinePitch = -0.02 * beat;
      spineRoll = Math.sin(t * 0.9 + phase) * 0.032;
      rShoulder = -0.45 - 0.28 * beat;
      rElbow = -0.82 - 0.22 * beat;
      lShoulder = -0.38 - 0.24 * beat;
      lElbow = -0.78 - 0.2 * beat;
      lShoulderZ = 0.1 * beat;
      rShoulderZ = -0.1 * beat;
      headPitch = Math.sin(cycle * Math.PI * 3.5) * 0.1 * beat;
      headYaw = Math.sin(t * 0.8 + phase) * 0.12;
      headRoll = Math.sin(t * 1.1 + phase) * 0.05 * beat;
    } else {
      // Variant C: Satisfied wrap-up stretch & deep relief breath
      spinePitch = -0.1 * beat;
      lShoulder = -0.22 - 0.96 * beat;
      rShoulder = -0.22 - 0.96 * beat;
      lElbow = -0.34 - 0.26 * beat;
      rElbow = -0.34 - 0.26 * beat;
      lShoulderZ = 0.22 * beat;
      rShoulderZ = -0.22 * beat;
      headPitch = -0.09 * beat;
      headRoll = Math.sin(t * 1.3 + phase) * 0.09 * beat;
    }
  } else {
    // Relaxed natural idle breathing + subtle weight shift (supports seated lounge idle)
    const breathe = Math.sin(t * 1.75 + phase) * 0.008;
    if (keepSeated) {
      pelvisY = seatedPelvisY + breathe;
      pelvisZ = seatedPelvisZ;
      lHip = -1.52;
      rHip = -1.52;
      lKnee = 1.5;
      rKnee = 1.5;
      lShoulder = -0.34 + Math.sin(t * 0.8 + phase) * 0.015;
      rShoulder = -0.34 - Math.sin(t * 0.8 + phase) * 0.015;
      lElbow = -0.78;
      rElbow = -0.78;
      lShoulderZ = 0.05;
      rShoulderZ = -0.05;
      lShoulderY = 0.12;
      rShoulderY = -0.12;
    } else {
      pelvisY = rig.standingPelvisY + breathe;
      lShoulder = 0.03 + Math.sin(t * 0.9 + phase) * 0.025;
      rShoulder = -0.03 - Math.sin(t * 0.9 + phase) * 0.025;
      lElbow = -0.18;
      rElbow = -0.18;
    }
    spineRoll = Math.sin(t * 0.5 + phase) * 0.026;
    headYaw = Math.sin(t * 0.65 + phase) * 0.14;
    headRoll = Math.sin(t * 0.45 + phase) * 0.04;
  }

  // Apply subtle zero-alloc social reactivity & individual micro-habit offsets
  if (!reducedMotion && options) {
    if (options.glanceYawOffset) headYaw += options.glanceYawOffset;
    if (options.nodPitchOffset) headPitch += options.nodPitchOffset;
    if (options.headRollOffset) headRoll += options.headRollOffset;
    if (options.stretchBoost && options.stretchBoost > 0.01 && !isWalking) {
      const sb = options.stretchBoost;
      spinePitch -= 0.06 * sb;
      lShoulder -= 0.12 * sb;
      rShoulder -= 0.12 * sb;
    }
    if (
      options.waveWeight &&
      options.waveWeight > 0.04 &&
      !keepSeated
    ) {
      const ww = options.waveWeight;
      const waveOsc = Math.sin(t * 9.5 + phase) * 0.12 * ww;
      rShoulder = rShoulder * (1 - ww) + (-0.92 + waveOsc) * ww;
      rElbow = rElbow * (1 - ww) + (-1.18 + waveOsc * 0.5) * ww;
      rShoulderZ = rShoulderZ * (1 - ww) + -0.22 * ww;
    }
  }

  // Handheld coffee mug prop is permanently disabled
  rig.coffeeMug.visible = false;

  // Apply strict physiological joint clamps + frame-rate-independent exponential damping
  rig.pelvis.position.y = expDamp(rig.pelvis.position.y, pelvisY, blendRate, dt);
  rig.pelvis.position.z = expDamp(rig.pelvis.position.z, pelvisZ, blendRate, dt);
  rig.spine.rotation.x = expDamp(
    rig.spine.rotation.x,
    clampJoint(spinePitch, JOINT_LIMITS.spinePitchMin, JOINT_LIMITS.spinePitchMax),
    blendRate,
    dt,
  );
  rig.spine.rotation.z = expDamp(
    rig.spine.rotation.z,
    clampJoint(spineRoll, -0.12, 0.12),
    blendRate,
    dt,
  );
  rig.head.rotation.y = expDamp(rig.head.rotation.y, clampJoint(headYaw, -0.6, 0.6), blendRate, dt);
  rig.head.rotation.x = expDamp(rig.head.rotation.x, clampJoint(headPitch, -0.28, 0.36), blendRate, dt);
  rig.head.rotation.z = expDamp(rig.head.rotation.z, clampJoint(headRoll, -0.22, 0.22), blendRate, dt);

  rig.leftHip.rotation.x = expDamp(
    rig.leftHip.rotation.x,
    clampJoint(lHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.rightHip.rotation.x = expDamp(
    rig.rightHip.rotation.x,
    clampJoint(rHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.leftKnee.rotation.x = expDamp(
    rig.leftKnee.rotation.x,
    clampJoint(lKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );
  rig.rightKnee.rotation.x = expDamp(
    rig.rightKnee.rotation.x,
    clampJoint(rKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );

  rig.leftShoulder.rotation.x = expDamp(
    rig.leftShoulder.rotation.x,
    clampJoint(lShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.x = expDamp(
    rig.rightShoulder.rotation.x,
    clampJoint(rShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.z = expDamp(
    rig.leftShoulder.rotation.z,
    clampJoint(lShoulderZ, -0.1, 0.42),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.z = expDamp(
    rig.rightShoulder.rotation.z,
    clampJoint(rShoulderZ, -0.42, 0.1),
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.y = expDamp(
    rig.leftShoulder.rotation.y,
    clampJoint(lShoulderY, -0.35, 0.35),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.y = expDamp(
    rig.rightShoulder.rotation.y,
    clampJoint(rShoulderY, -0.35, 0.35),
    blendRate,
    dt,
  );
  rig.leftElbow.rotation.x = expDamp(
    rig.leftElbow.rotation.x,
    clampJoint(lElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );
  rig.rightElbow.rotation.x = expDamp(
    rig.rightElbow.rotation.x,
    clampJoint(rElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );

  // Selection & Clara Sync Pulse rings
  rig.selectionRing.visible = isSelected;
  if (isSelected) {
    const pulse = reducedMotion ? 1.02 : 1 + Math.sin(t * 4.5) * 0.08;
    rig.selectionRing.scale.set(pulse, pulse, 1);
  }

  if (rig.syncPulseRing) {
    rig.syncPulseRing.visible = isSyncPulsing || isSelected;
    if (rig.syncPulseRing.visible) {
      const wave = reducedMotion ? 0.35 : (t * 0.9) % 1;
      const scale = 0.9 + wave * 1.15;
      rig.syncPulseRing.scale.set(scale, scale, 1);
      (rig.syncPulseRing.material as THREE.MeshBasicMaterial).opacity =
        (1 - wave) * 0.65;
    }
  }
}
