import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  isLineOfSightBlockedByPartition,
  type CharacterPoseType,
} from './officeLayout';

/**
 * Zero-allocation social reactivity & desynchronized human micro-habits engine.
 *
 * 1. Passerby Social Awareness (`PasserbyReactivityTracker`):
 *    Detects when two non-seated characters pass within ~1.6m in corridors or open floor
 *    and triggers a subtle, brief head-turn glance + friendly acknowledge wave/nod with
 *    per-pair cooldowns so it never spams or interrupts pathfinding.
 * 2. Staggered Individual Idle Quirks (`computeIndividualMicroHabitInto`):
 *    Desynchronized per-character phase/interval micro-beats (nod, look-around, subtle
 *    stretch, glance-toward-speaker) with role personality flavor so no two characters
 *    ever animate in synchronized lockstep.
 */

export const PASSERBY_PROXIMITY_M = 1.6;
export const PASSERBY_PAIR_COOLDOWN_SEC = 12.0;
export const PASSERBY_REACTION_DURATION_SEC = 1.35;
export const PASSERBY_MIN_WALK_SPEED_MPS = 0.15;
export const MAX_GLANCE_YAW_RAD = 0.52;
/** Half-angle (radians, ~99°) of a character's forward field of view for passerby wave/glance triggers. */
export const PASSERBY_FORWARD_FOV_HALF_RAD = Math.PI * 0.55;

/** Subtle secret-romance CP (`perf` × `a11y`) passerby constants (active ONLY in break mode). */
export const CP_PASSERBY_PROXIMITY_M = 2.35;
export const CP_PASSERBY_REACTION_DURATION_SEC = 2.25;
export const CP_PASSERBY_WAVE_AMP = 0.38;

/** Subtle one-sided crush (`ops` → `sec`) passerby constants (active ONLY in break mode, ops-side glance only). */
export const CRUSH_PASSERBY_PROXIMITY_M = 2.25;
export const CRUSH_PASSERBY_REACTION_DURATION_SEC = 2.1;
export const CRUSH_PASSERBY_WAVE_AMP = 0;

/**
 * Maximum world-space distance (meters) for a stationary/seated colleague to count as a real
 * nearby conversation partner (covers 2–3 person lounge sofa-to-chair at 2.90m, meeting room
 * pairs up to 3.16m, whiteboard & pantry clusters, and reception visits).
 */
export const CONVERSATION_PARTNER_MAX_DIST_M = 3.25;
/** Maximum distance for a walking passerby to count as an in-range encounter partner. */
export const CONVERSATION_WALKING_PARTNER_MAX_DIST_M = 2.35;
const CONVERSATION_WALKING_SPEED_THRESHOLD_MPS = 0.35;

export interface ConversationPartnerSnapshot {
  id: string;
  x: number;
  z: number;
  currentSpeed: number;
  pose: CharacterPoseType;
}

/**
 * Checks whether `agents[selfIndex]` has at least one real conversation partner physically
 * nearby in world space (co-located in a multi-person social cluster, face-to-face pass-by
 * encounter, or multi-person meeting/handoff).
 *
 * Strictly ignores:
 * - distant characters beyond conversation range
 * - seated desk workers silently typing (`sit_type`) at their own monitors
 * - fast-walking characters outside close encounter range
 *
 * Performs ZERO heap allocations so it is safe in the 60fps simulation loop.
 */
export function hasNearbyConversationPartner(
  agents: readonly ConversationPartnerSnapshot[],
  selfIndex: number,
): boolean {
  const self = agents[selfIndex];
  if (!self) return false;

  const stationaryLimitSq =
    CONVERSATION_PARTNER_MAX_DIST_M * CONVERSATION_PARTNER_MAX_DIST_M;
  const walkingLimitSq =
    CONVERSATION_WALKING_PARTNER_MAX_DIST_M * CONVERSATION_WALKING_PARTNER_MAX_DIST_M;

  for (let j = 0; j < agents.length; j++) {
    if (j === selfIndex) continue;
    const other = agents[j];
    if (other.id === self.id) continue;
    // A colleague seated and typing solo at their own monitor is not an active conversation partner
    if (other.pose === 'sit_type') continue;

    const dx = other.x - self.x;
    const dz = other.z - self.z;
    const dSq = dx * dx + dz * dz;
    const limitSq =
      other.currentSpeed > CONVERSATION_WALKING_SPEED_THRESHOLD_MPS
        ? walkingLimitSq
        : stationaryLimitSq;

    if (dSq <= limitSq && !isLineOfSightBlockedByPartition(self.x, self.z, other.x, other.z)) {
      return true;
    }
  }
  return false;
}

const CP_PERF_ID = '6q03Q_Kh-H4';
const CP_A11Y_ID = 'Up1trh_F8Hw';
const CRUSH_OPS_ID = 'temp-ops-engineer';
const CRUSH_SEC_ID = 'Z5RnqIOqgY4';

function isRomanceCpPair(idA: string, idB: string): boolean {
  return (
    (idA === CP_PERF_ID && idB === CP_A11Y_ID) ||
    (idA === CP_A11Y_ID && idB === CP_PERF_ID)
  );
}

function isOneSidedCrushPair(idA: string, idB: string): boolean {
  return (
    (idA === CRUSH_OPS_ID && idB === CRUSH_SEC_ID) ||
    (idA === CRUSH_SEC_ID && idB === CRUSH_OPS_ID)
  );
}

const MAX_TRACKED_AGENTS = 16;

export interface PasserbyAgentSnapshot {
  id: string;
  x: number;
  z: number;
  facingY: number;
  currentSpeed: number;
  isSeated: boolean;
}

export interface MicroHabitScratch {
  glanceYawOffset: number;
  nodPitchOffset: number;
  headRollOffset: number;
  waveWeight: number;
  stretchBoost: number;
}

export function createMicroHabitScratch(): MicroHabitScratch {
  return {
    glanceYawOffset: 0,
    nodPitchOffset: 0,
    headRollOffset: 0,
    waveWeight: 0,
    stretchBoost: 0,
  };
}

/** Shortest signed angular difference `target - current` wrapped into `[-PI, PI]`. */
export function shortestAngleDelta(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothBell(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  const s = Math.sin(u * Math.PI);
  return s * s;
}

/** Deterministic FNV-1a 32-bit hash mapped to `[0, 1)`. */
function hashToUnit(str: string, salt = 0): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Zero-allocation passerby proximity & reaction tracker.
 * Uses flat pre-allocated TypedArrays indexed by stable slot IDs (no per-frame Maps,
 * strings, or object allocations in the 60fps loop).
 */
export class PasserbyReactivityTracker {
  private readonly idToSlot = new Map<string, number>();
  private nextSlot = 0;

  /** Pair cooldown expiration timestamps (in `elapsedSec`), indexed by `a * MAX + b` */
  private readonly pairCooldownUntil = new Float32Array(
    MAX_TRACKED_AGENTS * MAX_TRACKED_AGENTS,
  );
  /** Per-slot active reaction remaining time (seconds) */
  private readonly reactionRemaining = new Float32Array(MAX_TRACKED_AGENTS);
  /** Per-slot total reaction duration (seconds) */
  private readonly reactionDuration = new Float32Array(MAX_TRACKED_AGENTS);
  /** Per-slot target glance yaw (radians, relative to character heading) */
  private readonly reactionGlanceYaw = new Float32Array(MAX_TRACKED_AGENTS);
  /** Per-slot wave amplitude (0 = nod only, 0.55–0.9 = friendly quick wave) */
  private readonly reactionWaveAmp = new Float32Array(MAX_TRACKED_AGENTS);
  /** Per-slot active passerby partner slot (-1 = none) for range/wall decay checks */
  private readonly reactionPartnerSlot = new Int8Array(MAX_TRACKED_AGENTS).fill(-1);
  /** Scratch mapping from slot -> current index in `agents` array (zero per-frame allocations) */
  private readonly slotToAgentIdx = new Int8Array(MAX_TRACKED_AGENTS).fill(-1);

  private getOrAssignSlot(id: string): number {
    const existing = this.idToSlot.get(id);
    if (existing !== undefined) return existing;
    if (this.nextSlot >= MAX_TRACKED_AGENTS) return -1;
    const slot = this.nextSlot++;
    this.idToSlot.set(id, slot);
    return slot;
  }

  /**
   * Advances active passerby reactions and detects new close-proximity encounters.
   * Performs ZERO heap allocations in steady state.
   * When `isBreakMode` is true:
   * - `perf` × `a11y` get a subtle mutual lingering eye-contact & understated light-wave
   *   even when one walks past the other while seated.
   * - `ops` → `sec` gets a subtle one-sided lingering glance from `ops` only (no wave spam),
   *   strictly in line-of-sight and forward FOV, while `sec` stays on normal passerby rules.
   */
  step(
    agents: readonly PasserbyAgentSnapshot[],
    elapsedSec: number,
    dt: number,
    reducedMotion = false,
    isBreakMode = true,
  ): void {
    const clampedDt = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;

    const proxSq = PASSERBY_PROXIMITY_M * PASSERBY_PROXIMITY_M;
    const cpProxSq = CP_PASSERBY_PROXIMITY_M * CP_PASSERBY_PROXIMITY_M;
    const crushProxSq = CRUSH_PASSERBY_PROXIMITY_M * CRUSH_PASSERBY_PROXIMITY_M;

    // 0. Map active slots to their current index in `agents` (zero allocations)
    this.slotToAgentIdx.fill(-1);
    for (let i = 0; i < agents.length; i++) {
      const slot = this.idToSlot.get(agents[i].id);
      if (slot !== undefined && slot >= 0) {
        this.slotToAgentIdx[slot] = i;
      }
    }

    // 1. Decay active reaction timers, clearing promptly if the partner left range or went behind a wall
    for (let s = 0; s < this.nextSlot; s++) {
      if (this.reactionRemaining[s] > 0) {
        const partnerSlot = this.reactionPartnerSlot[s];
        let clearImmediately = false;
        let fastDecay = false;

        if (partnerSlot >= 0) {
          const selfIdx = this.slotToAgentIdx[s];
          const partnerIdx = this.slotToAgentIdx[partnerSlot];
          if (selfIdx < 0 || partnerIdx < 0) {
            clearImmediately = true;
          } else {
            const selfAgent = agents[selfIdx];
            const partnerAgent = agents[partnerIdx];
            if (
              isLineOfSightBlockedByPartition(
                selfAgent.x,
                selfAgent.z,
                partnerAgent.x,
                partnerAgent.z,
              )
            ) {
              clearImmediately = true;
            } else {
              const dx = partnerAgent.x - selfAgent.x;
              const dz = partnerAgent.z - selfAgent.z;
              const dSq = dx * dx + dz * dz;
              const isCpPair =
                isBreakMode && isRomanceCpPair(selfAgent.id, partnerAgent.id);
              const isCrushSelf =
                isBreakMode &&
                selfAgent.id === CRUSH_OPS_ID &&
                partnerAgent.id === CRUSH_SEC_ID;
              const limitSq = isCpPair ? cpProxSq : isCrushSelf ? crushProxSq : proxSq;
              if (dSq > limitSq * 1.44) {
                clearImmediately = true;
              } else if (dSq > limitSq) {
                fastDecay = true;
              }
            }
          }
        }

        if (clearImmediately) {
          this.reactionRemaining[s] = 0;
          this.reactionWaveAmp[s] = 0;
          this.reactionPartnerSlot[s] = -1;
        } else {
          const decayStep = fastDecay ? clampedDt * 6 : clampedDt;
          const next = this.reactionRemaining[s] - decayStep;
          if (next > 0) {
            this.reactionRemaining[s] = next;
          } else {
            this.reactionRemaining[s] = 0;
            this.reactionWaveAmp[s] = 0;
            this.reactionPartnerSlot[s] = -1;
          }
        }
      }
    }

    if (reducedMotion || agents.length < 2) return;

    // 2. O(N^2) proximity pass (N <= 11 => at most 55 comparisons, 0 allocations)
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const slotA = this.getOrAssignSlot(a.id);
      if (slotA < 0) continue;

      for (let j = i + 1; j < agents.length; j++) {
        const b = agents[j];
        const isCpBreakEncounter = isBreakMode && isRomanceCpPair(a.id, b.id);
        const isCrushBreakEncounter =
          isBreakMode && !isCpBreakEncounter && isOneSidedCrushPair(a.id, b.id);

        // Normal passerby requires both agents non-seated; CP & one-sided crush break encounters
        // also trigger when one walks past while the other is seated (e.g. lounge or reception).
        if (!isCpBreakEncounter && !isCrushBreakEncounter && (a.isSeated || b.isSeated)) continue;
        if ((isCpBreakEncounter || isCrushBreakEncounter) && a.isSeated && b.isSeated) continue;

        // Require at least one character to be walking so stationary chat clusters don't spam waves
        if (
          a.currentSpeed < PASSERBY_MIN_WALK_SPEED_MPS &&
          b.currentSpeed < PASSERBY_MIN_WALK_SPEED_MPS
        ) {
          continue;
        }

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        const limitSq = isCpBreakEncounter
          ? cpProxSq
          : isCrushBreakEncounter
            ? crushProxSq
            : proxSq;
        if (dSq > limitSq || dSq < 1e-4) continue;

        // Never wave or glance through interior walls or glass partitions
        if (isLineOfSightBlockedByPartition(a.x, a.z, b.x, b.z)) continue;

        const slotB = this.getOrAssignSlot(b.id);
        if (slotB < 0) continue;

        const pairIdx =
          slotA < slotB
            ? slotA * MAX_TRACKED_AGENTS + slotB
            : slotB * MAX_TRACKED_AGENTS + slotA;

        if (elapsedSec < this.pairCooldownUntil[pairIdx]) {
          continue;
        }

        // Compute relative yaw for A looking at B and B looking at A, requiring forward FOV
        const angleAtoB = Math.atan2(dx, dz);
        const angleBtoA = Math.atan2(-dx, -dz);
        const rawRelYawA = shortestAngleDelta(a.facingY, angleAtoB);
        const rawRelYawB = shortestAngleDelta(b.facingY, angleBtoA);
        const aCanSeeB = Math.abs(rawRelYawA) <= PASSERBY_FORWARD_FOV_HALF_RAD;
        const bCanSeeA = Math.abs(rawRelYawB) <= PASSERBY_FORWARD_FOV_HALF_RAD;

        if (!aCanSeeB && !bCanSeeA) continue;

        const relYawA = clamp(rawRelYawA, -MAX_GLANCE_YAW_RAD, MAX_GLANCE_YAW_RAD);
        const relYawB = clamp(rawRelYawB, -MAX_GLANCE_YAW_RAD, MAX_GLANCE_YAW_RAD);

        const reactionDur = isCpBreakEncounter
          ? CP_PASSERBY_REACTION_DURATION_SEC
          : PASSERBY_REACTION_DURATION_SEC;

        const isCrushOpsA = isCrushBreakEncounter && a.id === CRUSH_OPS_ID;
        const isCrushOpsB = isCrushBreakEncounter && b.id === CRUSH_OPS_ID;
        const normalPairEligible = !a.isSeated && !b.isSeated && dSq <= proxSq;

        let triggeredAny = false;

        // Trigger reaction on A if B is within A's forward FOV and A is not already reacting.
        // For one-sided crush (`ops` → `sec`), `sec` only reacts under normal passerby criteria.
        const allowTriggerA = isCrushBreakEncounter
          ? isCrushOpsA || normalPairEligible
          : true;
        if (allowTriggerA && aCanSeeB && this.reactionRemaining[slotA] <= 0.05) {
          const durA = isCrushOpsA ? CRUSH_PASSERBY_REACTION_DURATION_SEC : reactionDur;
          this.reactionDuration[slotA] = durA;
          this.reactionRemaining[slotA] = durA;
          this.reactionGlanceYaw[slotA] = relYawA;
          this.reactionWaveAmp[slotA] = isCpBreakEncounter
            ? CP_PASSERBY_WAVE_AMP
            : isCrushOpsA
              ? CRUSH_PASSERBY_WAVE_AMP
              : a.currentSpeed > 0.15
                ? 0.72
                : 0.85;
          this.reactionPartnerSlot[slotA] = slotB;
          triggeredAny = true;
        }

        // Trigger reaction on B if A is within B's forward FOV and B is not already reacting.
        const allowTriggerB = isCrushBreakEncounter
          ? isCrushOpsB || normalPairEligible
          : true;
        if (allowTriggerB && bCanSeeA && this.reactionRemaining[slotB] <= 0.05) {
          const durB = isCrushOpsB ? CRUSH_PASSERBY_REACTION_DURATION_SEC : reactionDur;
          this.reactionDuration[slotB] = durB;
          this.reactionRemaining[slotB] = durB;
          this.reactionGlanceYaw[slotB] = relYawB;
          this.reactionWaveAmp[slotB] = isCpBreakEncounter
            ? CP_PASSERBY_WAVE_AMP
            : isCrushOpsB
              ? CRUSH_PASSERBY_WAVE_AMP
              : b.currentSpeed > 0.15
                ? 0.65
                : 0.8;
          this.reactionPartnerSlot[slotB] = slotA;
          triggeredAny = true;
        }

        if (triggeredAny) {
          // Record per-pair cooldown only when a reaction actually fired
          this.pairCooldownUntil[pairIdx] =
            elapsedSec + PASSERBY_PAIR_COOLDOWN_SEC;
        }
      }
    }
  }

  /**
   * Reads the current passerby reaction contribution for `characterId` into `out` (zero allocations).
   */
  readReactionInto(characterId: string, out: MicroHabitScratch): boolean {
    const slot = this.idToSlot.get(characterId);
    if (slot === undefined) return false;
    const rem = this.reactionRemaining[slot];
    if (rem <= 0) return false;
    const dur = this.reactionDuration[slot] || PASSERBY_REACTION_DURATION_SEC;
    const u = 1 - rem / dur;
    const bell = smoothBell(u);

    out.glanceYawOffset += this.reactionGlanceYaw[slot] * bell;
    out.nodPitchOffset += Math.sin(u * Math.PI * 2) * 0.055 * bell;
    out.waveWeight = Math.max(out.waveWeight, this.reactionWaveAmp[slot] * bell);
    return true;
  }

  reset(): void {
    this.pairCooldownUntil.fill(0);
    this.reactionRemaining.fill(0);
    this.reactionDuration.fill(0);
    this.reactionGlanceYaw.fill(0);
    this.reactionWaveAmp.fill(0);
    this.reactionPartnerSlot.fill(-1);
    this.slotToAgentIdx.fill(-1);
  }
}

interface RoleQuirkProfile {
  /** Prime-ratio cycle period in seconds so roles never sync up */
  periodSec: number;
  lookAroundAmp: number;
  nodAmp: number;
  headRollAmp: number;
  stretchAmp: number;
  waveHintAmp: number;
}

const ROLE_QUIRK_PROFILES: Record<HumanRoleKey, RoleQuirkProfile> = {
  clara: {
    periodSec: 6.7,
    lookAroundAmp: 0.16,
    nodAmp: 0.075,
    headRollAmp: 0.045,
    stretchAmp: 0.08,
    waveHintAmp: 0.18,
  },
  artist: {
    periodSec: 7.3,
    lookAroundAmp: 0.2,
    nodAmp: 0.05,
    headRollAmp: 0.095,
    stretchAmp: 0.14,
    waveHintAmp: 0.1,
  },
  'dev-lead': {
    periodSec: 8.3,
    lookAroundAmp: 0.13,
    nodAmp: 0.085,
    headRollAmp: 0.04,
    stretchAmp: 0.18,
    waveHintAmp: 0,
  },
  perf: {
    periodSec: 5.9,
    lookAroundAmp: 0.22,
    nodAmp: 0.07,
    headRollAmp: 0.05,
    stretchAmp: 0.12,
    waveHintAmp: 0,
  },
  sec: {
    periodSec: 7.9,
    lookAroundAmp: 0.18,
    nodAmp: 0.065,
    headRollAmp: 0.055,
    stretchAmp: 0.08,
    waveHintAmp: 0.22,
  },
  pm: {
    periodSec: 8.9,
    lookAroundAmp: 0.17,
    nodAmp: 0.08,
    headRollAmp: 0.06,
    stretchAmp: 0.1,
    waveHintAmp: 0.08,
  },
  'qa-lead': {
    periodSec: 9.7,
    lookAroundAmp: 0.15,
    nodAmp: 0.085,
    headRollAmp: 0.045,
    stretchAmp: 0.15,
    waveHintAmp: 0,
  },
  a11y: {
    periodSec: 10.3,
    lookAroundAmp: 0.16,
    nodAmp: 0.065,
    headRollAmp: 0.07,
    stretchAmp: 0.14,
    waveHintAmp: 0.06,
  },
  'dev-eng': {
    periodSec: 11.3,
    lookAroundAmp: 0.14,
    nodAmp: 0.06,
    headRollAmp: 0.04,
    stretchAmp: 0.2,
    waveHintAmp: 0,
  },
  'qa-eng': {
    periodSec: 7.1,
    lookAroundAmp: 0.16,
    nodAmp: 0.075,
    headRollAmp: 0.05,
    stretchAmp: 0.16,
    waveHintAmp: 0,
  },
  ops: {
    periodSec: 10.7,
    lookAroundAmp: 0.19,
    nodAmp: 0.06,
    headRollAmp: 0.04,
    stretchAmp: 0.15,
    waveHintAmp: 0,
  },
};

interface CharacterHabitSeeds {
  phaseUnit: number;
  dirSeed: 1 | -1;
}

const MAX_HABIT_SEED_CACHE_SIZE = 256;
const characterHabitSeedCache = new Map<string, CharacterHabitSeeds>();

function getCharacterHabitSeeds(charId: string): CharacterHabitSeeds {
  let seeds = characterHabitSeedCache.get(charId);
  if (!seeds) {
    if (characterHabitSeedCache.size >= MAX_HABIT_SEED_CACHE_SIZE) {
      characterHabitSeedCache.clear();
    }
    seeds = {
      phaseUnit: hashToUnit(charId, 0x517cc1b7),
      dirSeed: hashToUnit(charId, 0x27d4eb2d) > 0.5 ? 1 : -1,
    };
    characterHabitSeedCache.set(charId, seeds);
  }
  return seeds;
}

/**
 * Computes desynchronized per-character idle micro-habits (look-around, nod, subtle head tilt,
 * stretch micro-motion, and cluster speaker glance) into `out` with ZERO heap allocations.
 */
export function computeIndividualMicroHabitInto(
  charId: string,
  roleKey: HumanRoleKey,
  elapsedSec: number,
  pose: CharacterPoseType,
  isSpeaking: boolean,
  speakerLookYaw: number,
  reducedMotion: boolean,
  out: MicroHabitScratch,
  hasConversationPartner = true,
): void {
  out.glanceYawOffset = 0;
  out.nodPitchOffset = 0;
  out.headRollOffset = 0;
  out.waveWeight = 0;
  out.stretchBoost = 0;

  if (reducedMotion || pose === 'walk') {
    return;
  }

  const profile = ROLE_QUIRK_PROFILES[roleKey] ?? ROLE_QUIRK_PROFILES.clara;
  const { phaseUnit, dirSeed } = getCharacterHabitSeeds(charId);
  const phaseOffset = phaseUnit * profile.periodSec;

  const localT = (elapsedSec + phaseOffset) % profile.periodSec;
  const u = localT / profile.periodSec;

  // Beat window A (0.14..0.38): gentle look-around / creative head tilt
  if (u >= 0.14 && u <= 0.38) {
    const w = smoothBell((u - 0.14) / 0.24);
    out.glanceYawOffset += dirSeed * profile.lookAroundAmp * w;
    out.headRollOffset += -dirSeed * profile.headRollAmp * w;
  }

  // Beat window B (0.52..0.72): subtle thoughtful nod
  if (u >= 0.52 && u <= 0.72) {
    const sub = (u - 0.52) / 0.2;
    const w = smoothBell(sub);
    out.nodPitchOffset += Math.sin(sub * Math.PI * 2) * profile.nodAmp * w;
  }

  // Beat window C (0.80..0.95): subtle micro-stretch or friendly micro-wave
  if (u >= 0.8 && u <= 0.95) {
    const w = smoothBell((u - 0.8) / 0.15);
    if (pose === 'idle' || pose === 'sit_type' || pose === 'sip_coffee') {
      out.stretchBoost = profile.stretchAmp * w;
    }
    if (
      hasConversationPartner &&
      profile.waveHintAmp > 0 &&
      (pose === 'idle' || pose === 'patrol')
    ) {
      out.waveWeight = profile.waveHintAmp * w;
    }
  }

  // Cluster speaker tracking: listeners gently turn head toward the active speaker
  if (!isSpeaking && (pose === 'chat_listen' || pose === 'idle') && Math.abs(speakerLookYaw) > 0.01) {
    out.glanceYawOffset = clamp(
      out.glanceYawOffset * 0.35 + clamp(speakerLookYaw, -MAX_GLANCE_YAW_RAD, MAX_GLANCE_YAW_RAD) * 0.72,
      -MAX_GLANCE_YAW_RAD,
      MAX_GLANCE_YAW_RAD,
    );
  }

  // Clamp outputs to natural physiological bounds
  out.glanceYawOffset = clamp(out.glanceYawOffset, -MAX_GLANCE_YAW_RAD, MAX_GLANCE_YAW_RAD);
  out.nodPitchOffset = clamp(out.nodPitchOffset, -0.18, 0.2);
  out.headRollOffset = clamp(out.headRollOffset, -0.14, 0.14);
}
