/**
 * Lightweight anti-repetition dialogue selection utilities.
 *
 * 1. `pickFromShuffleBag`: pure, deterministic Fisher-Yates shuffle-bag selector
 *    with a cross-cycle boundary guard so consecutive steps never repeat the same
 *    item back-to-back, even when wrapping into a new cycle.
 * 2. `createRecentHistoryPicker`: stateful recent-history window selector for
 *    event-driven triggers (handoffs, department summons, alerts) so repeated
 *    triggers rotate cleanly without back-to-back duplicates.
 */

export type DialogueTopic = 'gossip' | 'ai' | 'life' | 'work';

/** FNV-1a 32-bit string hash for deterministic per-cycle seeding. */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG producing deterministic floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a deterministic permutation of `[0, 1, ..., length - 1]` for a given seed. */
function buildPermutation(length: number, seed: number): number[] {
  const indices = Array.from({ length }, (_, idx) => idx);
  const rand = mulberry32(seed);
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return indices;
}

/**
 * Pure, deterministic shuffle-bag index picker.
 * - Visits every index `0..length-1` exactly once per cycle before repeating.
 * - Guards the boundary between cycle `c - 1` and cycle `c` so `index(step) !== index(step - 1)`
 *   whenever `length > 1`.
 */
export function pickShuffleBagIndex(
  length: number,
  step: number,
  salt: string,
): number {
  if (length <= 1) return 0;
  const safeStep = Math.max(0, Math.floor(step));
  const cycle = Math.floor(safeStep / length);
  const offset = safeStep % length;

  const perm = buildPermutation(length, hashString(`${salt}:cycle:${cycle}`));

  if (cycle > 0) {
    const prevPerm = buildPermutation(
      length,
      hashString(`${salt}:cycle:${cycle - 1}`),
    );
    const prevLast = prevPerm[length - 1];
    if (perm[0] === prevLast) {
      // Swap index 0 with index 1 to guarantee zero back-to-back repeat across cycle boundary
      const tmp = perm[0];
      perm[0] = perm[1];
      perm[1] = tmp;
    }
  }

  return perm[offset];
}

/**
 * Pure, deterministic shuffle-bag element picker.
 */
export function pickFromShuffleBag<T>(
  pool: readonly T[],
  step: number,
  salt: string,
): T {
  if (pool.length === 0) {
    throw new Error(`Cannot pick from empty dialogue pool (${salt})`);
  }
  return pool[pickShuffleBagIndex(pool.length, step, salt)];
}

export interface RecentHistoryPicker {
  /**
   * Picks the next item for `bucketKey`, avoiding recently returned indices
   * and guaranteeing no back-to-back repeats whenever `pool.length > 1`.
   * If `explicitStep` is provided, uses pure deterministic shuffle-bag selection
   * without mutating internal state.
   */
  pick<T>(bucketKey: string, pool: readonly T[], explicitStep?: number): T;
  /** Clears recorded history (useful in unit tests). */
  reset(): void;
}

/**
 * Creates a stateful anti-repetition picker backed by per-bucket shuffle-bag
 * counters + a recent-history guard window.
 */
export function createRecentHistoryPicker(
  historyWindowSize = 3,
): RecentHistoryPicker {
  const stepByBucket = new Map<string, number>();
  const recentByBucket = new Map<string, number[]>();

  return {
    pick<T>(bucketKey: string, pool: readonly T[], explicitStep?: number): T {
      if (pool.length === 0) {
        throw new Error(`Cannot pick from empty dialogue pool (${bucketKey})`);
      }
      if (pool.length === 1) {
        return pool[0];
      }

      if (typeof explicitStep === 'number' && Number.isFinite(explicitStep)) {
        return pickFromShuffleBag(pool, explicitStep, bucketKey);
      }

      const currentStep = stepByBucket.get(bucketKey) ?? 0;
      const recent = recentByBucket.get(bucketKey) ?? [];
      const effectiveWindow = Math.min(historyWindowSize, pool.length - 1);

      let chosenIdx = pickShuffleBagIndex(pool.length, currentStep, bucketKey);
      if (effectiveWindow > 0 && recent.includes(chosenIdx)) {
        // Fallback: pick first candidate outside recent history window
        for (let probe = 1; probe < pool.length; probe++) {
          const altIdx = pickShuffleBagIndex(
            pool.length,
            currentStep + probe,
            bucketKey,
          );
          if (!recent.includes(altIdx)) {
            chosenIdx = altIdx;
            break;
          }
        }
      }

      stepByBucket.set(bucketKey, currentStep + 1);
      const nextRecent = [...recent, chosenIdx].slice(-effectiveWindow);
      recentByBucket.set(bucketKey, nextRecent);

      return pool[chosenIdx];
    },

    reset(): void {
      stepByBucket.clear();
      recentByBucket.clear();
    },
  };
}
