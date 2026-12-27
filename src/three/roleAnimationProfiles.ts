import type { FlagshipAnimRole, RoleAnimationProfile } from './mixamoAnimationFactory';

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

function mergeProfile(
  base: RoleAnimationProfile,
  role: FlagshipAnimRole,
  ov: DeepPartial<Omit<RoleAnimationProfile, 'role'>>,
): RoleAnimationProfile {
  return {
    ...base,
    ...ov,
    role,
    durations: { ...base.durations, ...ov.durations },
    arms: { ...base.arms, ...ov.arms },
    standingLegs: { ...base.standingLegs, ...ov.standingLegs },
    seatedLegs: { ...base.seatedLegs, ...ov.seatedLegs },
    walk: { ...base.walk, ...ov.walk },
    sittingIdle: { ...base.sittingIdle, ...ov.sittingIdle },
    expressive: { ...base.expressive, ...ov.expressive },
  };
}

/** Female archetype baseline (Clara — poised pencil-skirt / blazer calibration). */
const BASE_FEMALE: RoleAnimationProfile = {
  role: 'clara',
  archetype: 'female',
  refWalkSpeed: 0.94,
  primaryWalkClip: 'Walk_Formal_Loop',
  durations: { idle: 5.6, idleTalking: 3.6, walk: 1.16, sittingIdle: 4.0, sittingTalking: 3.6, interact: 2.0, dance: 2.4 },
  arms: { shoulderRz: -2.0, armRx: 2.5, armRy: -4.0, armRz: -21.0, foreArmRx: -14.0, foreArmRz: -5.5, foreArmTwistY: 68, handRx: 3, handRz: -4 },
  standingLegs: { hipsOffsetX: -0.008, hipsRy: -2.2, hipsRz: 1.8, weightLeg: 'right', primaryUpLegRz: 1.2, primaryLegRx: 4.0, primaryFootRz: -1.0, softUpLegRz: -1.8, softLegRx: 7.5, softFootRz: 1.4 },
  seatedLegs: { hipsOffsetY: -0.39, hipsOffsetZ: 0.045, hipsRx: -2, upLegRx: -87.5, upLegRy: -0.6, upLegRz: -2.2, legRx: 90, legRz: 1.4, footRx: -2.5 },
  walk: { hipRxBase: -2.5, hipRxAmp: 16.5, kneeRxBase: 4.0, kneeRxAmp: 31, hipBobBase: 0.017, hipBobAmp: 0.01, armSwingAmp: 13.5, foreArmRxBase: -14 },
  sittingIdle: { mode: 'typing', typingFreq: 6, typeRPhase: 1.8, armRx: -26, armRy: -8, armRz: -24, foreArmRx: -43, foreArmRy: -26, foreArmRz: -10, foreArmTwistY: 102, handRx: 6 },
  expressive: { gestureScale: 1.0, danceEnergy: 1.0 },
};

/** Male archetype baseline (QA Lead — balanced grounded office calibration). */
const BASE_MALE: RoleAnimationProfile = mergeProfile(BASE_FEMALE, 'qa-lead', {
  archetype: 'male',
  refWalkSpeed: 1.03,
  primaryWalkClip: 'Walk_Loop',
  durations: { idle: 5.8, idleTalking: 3.8, walk: 1.1, sittingIdle: 4.2, sittingTalking: 3.8, dance: 2.3 },
  arms: { shoulderRz: -1.6, armRx: 1.5, armRy: -2.4, foreArmRx: -11.2, foreArmRz: -5.0, foreArmTwistY: 72, handRx: 2, handRz: -2.2 },
  standingLegs: { hipsOffsetX: 0.004, hipsRy: 1.1, hipsRz: -0.7, weightLeg: 'left', primaryUpLegRz: -1.8, primaryLegRx: 3.5, primaryFootRz: 1.6, softUpLegRz: 1.8, softLegRx: 4.8, softFootRz: -1.6 },
  seatedLegs: { hipsOffsetY: -0.395, hipsOffsetZ: 0.055, hipsRx: -2.4, upLegRx: -90.5, upLegRy: -1.5, upLegRz: -1.2, legRx: 82, legRz: 0.8, footRx: 8.5 },
  walk: { hipRxAmp: 19.5, kneeRxAmp: 36.0, hipBobBase: 0.028, hipBobAmp: 0.011, armSwingAmp: 16.0, foreArmRxBase: -12.0 },
  sittingIdle: { typeRPhase: 1.85, armRx: -34, armRy: -6.5, armRz: -22.5, foreArmRx: -41, foreArmRy: -28, foreArmRz: -5.8, foreArmTwistY: 100, handRx: 4 },
  expressive: { gestureScale: 0.92, danceEnergy: 0.94 },
});

/**
 * Compact declarative animation calibration profiles for all 11 flagship Mixamo GLB roles.
 * Preserves per-role walk speeds, garment/stance clearances (Artist's pleated-skirt stride,
 * A11y's utility-vest arm clearance), seat-height hip offsets, and PR #135's 11-GLB seated-hand
 * calibration without duplicating procedural clip-builder logic.
 */
export const ROLE_ANIMATION_PROFILES: Record<FlagshipAnimRole, RoleAnimationProfile> = {
  clara: BASE_FEMALE,

  artist: mergeProfile(BASE_FEMALE, 'artist', {
    refWalkSpeed: 0.85,
    durations: { idle: 6.2, idleSamples: 28, walk: 1.14 },
    arms: { shoulderRz: -1.5, armRx: 2.0, foreArmRx: -16.0, foreArmRz: -5.0, foreArmTwistY: 64, handRz: -3 },
    // Calibrated knee flexion (>= 9.5°) neutralizes artist.glb's -8.8° bind-pose knee hyperextension
    // and widened UpLeg roll keeps standing feet cleanly separated (>= 0.09 m)
    standingLegs: { hipsOffsetX: 0.006, hipsRy: 1.6, hipsRz: -1.2, weightLeg: 'left', primaryUpLegRz: 1.2, primaryLegRx: 9.8, primaryFootRz: -0.8, softUpLegRz: -1.2, softLegRx: 10.8, softFootRz: 0.8 },
    seatedLegs: { hipsOffsetY: -0.376, hipsOffsetZ: 0.05, upLegRx: -84.5, upLegRy: -1.6, upLegRz: -2.0, legRx: 88, legRz: 2.6, footRx: -3.5 },
    // Pleated mini-skirt safe stride with calibrated knee flexion to prevent backward knee hyperextension
    walk: { hipRxBase: -4.5, hipRxAmp: 16.0, kneeRxBase: 9.8, kneeRxAmp: 26, hipBobBase: 0.028, hipBobAmp: 0.009, foreArmRxBase: -15, upLegRz: -1.0, footRz: 0.6 },
    sittingIdle: { mode: 'sketch', armRx: -35, armRz: -22, foreArmRx: -57, foreArmRy: -20, foreArmRz: -8, foreArmTwistY: 100, handRx: 5 },
    expressive: { gestureScale: 1.35, danceEnergy: 0.96, expressiveIdle: true, sitTalkArmRx: -15, sitTalkForeArmRz: -12 },
  }),

  perf: mergeProfile(BASE_FEMALE, 'perf', {
    refWalkSpeed: 0.9,
    durations: { idle: 5.8, sittingIdle: 4.4, interact: 2.2, interactSamples: 22 },
    arms: { shoulderRz: -1.4, armRx: 1.8, armRy: -3.5, armRz: -19.5, foreArmRx: -12.0, foreArmRz: -4.0, foreArmTwistY: 64, handRz: -3 },
    standingLegs: { hipsOffsetX: -0.006, hipsRy: -1.8, hipsRz: 1.2, primaryUpLegRz: 0.7, primaryLegRx: 3.5, softUpLegRz: -1.2, softLegRx: 6.2 },
    seatedLegs: { hipsOffsetY: -0.385, upLegRx: -87.5, upLegRy: -1.6, upLegRz: -1.8, legRx: 90, legRz: 1.4, footRx: -2.5 },
    walk: { hipRxBase: -2.0, hipRxAmp: 15.5, kneeRxBase: 3.5, kneeRxAmp: 28.5, hipBobBase: 0.012, hipBobAmp: 0.0085, armSwingAmp: 11.5, foreArmRxBase: -12, upLegRz: -1.3, footRz: 0.7 },
    sittingIdle: { lookUpMode: 'wall', armRx: -38, armRy: -7, armRz: -19.5, foreArmRx: -36, foreArmRy: -24, foreArmRz: -7, foreArmTwistY: 100, handRx: 4 },
    expressive: { gestureScale: 0.95, danceEnergy: 0.9, talkRightArmAmp: 24, sitTalkRightArmAmp: 22, sitTalkRightArmRzLift: 5, sitTalkForeArmRx: -26, sitTalkForeArmRy: -22, sitTalkForeArmRz: -12, interactNeckRx: -2.5, interactHeadRx: -3.5, interactArmRxAmp: 38, interactArmRzLift: 9, interactForeArmRxAmp: 42, danceForeArmRx: -52, danceForeArmRz: -10 },
  }),

  sec: mergeProfile(BASE_FEMALE, 'sec', {
    refWalkSpeed: 0.92,
    durations: { walk: 1.18, sittingIdle: 4.4, interact: 2.2, interactSamples: 22 },
    arms: { shoulderRz: -1.8, armRx: 2.0, armRz: -23.5, foreArmRx: -13.0, foreArmRz: -5.0, foreArmTwistY: 66 },
    seatedLegs: { hipsOffsetY: -0.425, upLegRx: -88, upLegRy: -0.6, upLegRz: -1.8, legRx: 90, legRz: 1.4, footRx: -2 },
    walk: { hipRxBase: -2.25, hipRxAmp: 15.75, kneeRxBase: 3.5, kneeRxAmp: 29.5, hipBobBase: 0.018, hipBobAmp: 0.009, armSwingAmp: 12.5, foreArmRxBase: -13, upLegRz: -1.4, footRz: 0.8 },
    sittingIdle: { lookUpMode: 'visitor', armRx: -40, armRz: -24, foreArmRx: -34, foreArmRy: -28, foreArmRz: -8, foreArmTwistY: 100, handRx: 5 },
    expressive: { danceEnergy: 0.95, waveOsc: true, sitTalkRightArmAmp: 26, sitTalkRightArmRzLift: 8, sitTalkForeArmRx: -32, sitTalkForeArmRz: -13, interactNeckRx: 4.0, interactHeadRx: 5.5, interactArmRxAmp: 42, interactArmRzLift: 12, interactForeArmRxAmp: 46, danceForeArmRx: -54 },
  }),

  'qa-lead': mergeProfile(BASE_MALE, 'qa-lead', {
    standingLegs: { primaryUpLegRz: -1.3, primaryFootRz: 1.2, softUpLegRz: 1.3, softFootRz: -1.2 },
    seatedLegs: { upLegRz: -0.8, legRz: 0.6 },
    sittingIdle: { foreArmRx: -40, foreArmRy: -30, foreArmRz: -6.5, foreArmTwistY: 100 },
    expressive: { sitTalkForeArmRz: -10.0 },
  }),

  'dev-lead': mergeProfile(BASE_MALE, 'dev-lead', {
    refWalkSpeed: 1.05,
    durations: { walk: 1.12, dance: 2.4 },
    arms: { shoulderRz: -2.5, armRx: 2.0, armRy: -3.0, armRz: -29.5, foreArmRz: -5.5, foreArmTwistY: 76, handRz: -3 },
    standingLegs: { hipsOffsetX: 0.006, hipsRy: 1.5, hipsRz: -1.0, primaryUpLegRz: -2.2, primaryFootRz: 2.0, softUpLegRz: 2.2, softLegRx: 5.0, softFootRz: -2.0 },
    seatedLegs: { hipsOffsetY: -0.435, hipsOffsetZ: 0.06, hipsRx: -3, upLegRx: -88.5, upLegRy: -2, upLegRz: -1.0, legRx: 88, footRx: 0.5 },
    walk: { hipBobBase: 0.036, hipBobAmp: 0.012, footRz: 1.8 },
    sittingIdle: { armRx: -30, armRy: -8, armRz: -28, foreArmRx: -43, foreArmRy: -32, foreArmRz: -8, foreArmTwistY: 102, handRx: 5 },
    expressive: { danceEnergy: 1.0, sitTalkForeArmRx: -28, sitTalkForeArmRz: -11, danceForeArmRx: -52, danceForeArmRy: -26, danceForeArmRz: -10 },
  }),

  'dev-eng': mergeProfile(BASE_MALE, 'dev-eng', {
    refWalkSpeed: 0.94,
    durations: { idle: 5.9, walk: 1.08, sittingIdle: 3.9, sittingTalking: 3.7, dance: 2.2 },
    arms: { armRz: -25.5, foreArmRz: -4.8, foreArmTwistY: 70 },
    standingLegs: { primaryUpLegRz: -2.6, primaryLegRx: 4.8, primaryFootRz: 2.2, softUpLegRz: 2.6, softLegRx: 5.5, softFootRz: -2.2 },
    seatedLegs: { hipsOffsetY: -0.329, upLegRx: -84, upLegRz: -1.8, legRx: 86, legRz: 1.0, footRx: -2 },
    walk: { hipRxAmp: 19.0, kneeRxBase: 4.8, kneeRxAmp: 35.0, hipBobBase: 0.034, armSwingAmp: 15.0 },
    sittingIdle: { armRz: -23.0, foreArmRx: -42, foreArmRy: -27, foreArmRz: -5.5, foreArmTwistY: 100 },
    expressive: { danceEnergy: 0.9, sitTalkForeArmRz: -13.0 },
  }),

  pm: mergeProfile(BASE_MALE, 'pm', {
    refWalkSpeed: 0.91,
    durations: { idle: 5.6, idleTalking: 3.6, walk: 1.08, sittingIdle: 4.0, sittingTalking: 3.6 },
    arms: { shoulderRz: -2.2, armRx: 1.8, armRy: -3.0, armRz: -25.5, foreArmRx: -12.0, foreArmRz: -4.5, foreArmTwistY: 74 },
    standingLegs: { primaryUpLegRz: -2.4, primaryFootRz: 2.0, softUpLegRz: 2.4, softFootRz: -2.0 },
    seatedLegs: { hipsOffsetY: -0.318, upLegRx: -85.5, upLegRy: -2, legRx: 88, footRx: -2.5 },
    walk: { hipBobBase: 0.031, armSwingAmp: 17.0 },
    sittingIdle: { mode: 'relaxed', armRx: -20, armRy: -6, armRz: -26.5, foreArmRx: -46, foreArmRy: -20, foreArmRz: -7, foreArmTwistY: 96, handRx: 3 },
    expressive: { gestureScale: 1.05, danceEnergy: 1.05, sitTalkArmRx: -13, sitTalkForeArmRx: -24, sitTalkForeArmRz: -14, danceForeArmRx: -54, danceForeArmRy: -24, danceForeArmRz: -8 },
  }),

  'qa-eng': mergeProfile(BASE_MALE, 'qa-eng', {
    refWalkSpeed: 1.06,
    durations: { idle: 5.7, idleTalking: 3.6, walk: 1.02, sittingIdle: 3.7, sittingTalking: 3.5, interact: 1.9, dance: 2.1 },
    arms: { armRz: -25.5, foreArmRz: -4.5, foreArmTwistY: 68 },
    seatedLegs: { hipsOffsetY: -0.377, upLegRx: -88, upLegRz: -1.4, legRx: 80, footRx: 8 },
    walk: { hipRxAmp: 20.0, kneeRxAmp: 37.0, armSwingAmp: 16.5 },
    sittingIdle: { armRz: -25.0, foreArmRx: -42, foreArmRy: -27, foreArmRz: -5.2, foreArmTwistY: 100 },
    expressive: { danceEnergy: 0.95, sitTalkForeArmRx: -28 },
  }),

  ops: mergeProfile(BASE_MALE, 'ops', {
    refWalkSpeed: 0.99,
    durations: { idleTalking: 3.7, walk: 1.06, sittingIdle: 3.8, sittingTalking: 3.6, interact: 1.9, dance: 2.15 },
    arms: { armRz: -24.0, foreArmRz: -4.6, foreArmTwistY: 68 },
    standingLegs: { primaryUpLegRz: -2.4, primaryFootRz: 2.0, softUpLegRz: 2.4, softFootRz: -2.0 },
    seatedLegs: { hipsOffsetY: -0.362, upLegRx: -88, upLegRz: -1.8, legRx: 80, legRz: 1.0, footRx: 8 },
    walk: { hipRxBase: -2.0 },
    sittingIdle: { typeRPhase: 2.0, armRz: -24.5, foreArmRx: -42, foreArmRy: -27, foreArmRz: -5.2, foreArmTwistY: 100 },
    expressive: { danceEnergy: 0.9, sitTalkForeArmRx: -24, sitTalkForeArmRz: -14.5 },
  }),

  a11y: mergeProfile(BASE_MALE, 'a11y', {
    refWalkSpeed: 0.99,
    durations: { idle: 6.0, idleTalking: 3.9, walk: 1.12, sittingIdle: 4.0 },
    // Utility-vest arm clearance (-22.5° drop avoids navy utility vest & cargo pocket clipping)
    arms: { armRz: -22.5 },
    seatedLegs: { hipsOffsetY: -0.360, upLegRx: -88, upLegRz: -1.2, legRx: 80, footRx: 8 },
    walk: { hipRxAmp: 19.0, kneeRxAmp: 35.5, armSwingAmp: 15.5 },
    sittingIdle: { typingFreq: 5, typeRPhase: 1.6, armRx: -33, armRz: -20.0, foreArmTwistY: 100 },
    expressive: { danceEnergy: 0.92, sitTalkArmRx: -13, sitTalkArmRz: -24.5, sitTalkForeArmRx: -24, sitTalkForeArmRy: -22, sitTalkForeArmRz: -11.0 },
  }),
};
