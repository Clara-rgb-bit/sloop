/**
 * Persisted user preference for pausing continuous Virtual Office animations
 * (WCAG 2.2 SC 2.2.2 Pause, Stop, Hide — Techniques G4 & G186).
 * Returns `null` when no explicit user choice is saved so callers can fall back
 * to the OS `prefers-reduced-motion: reduce` media query.
 */

export const MOTION_PAUSE_STORAGE_KEY = 'sloop_office_motion_paused_v1';

export function loadMotionPausePreference(): boolean | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(MOTION_PAUSE_STORAGE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function saveMotionPausePreference(paused: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      MOTION_PAUSE_STORAGE_KEY,
      paused ? 'true' : 'false',
    );
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}
