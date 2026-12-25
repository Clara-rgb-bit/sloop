/**
 * Lightweight zero-dependency scalar math helpers shared between
 * Office3DCanvas, navigation, and procedural character pose solvers.
 */

/**
 * Frame-rate-independent exponential damping: converges smoothly regardless of FPS (30/60/120Hz).
 */
export function expDamp(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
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
