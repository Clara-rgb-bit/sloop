/**
 * Persisted user preference for global single-character keyboard shortcuts
 * (WCAG 2.2 SC 2.1.4 Character Key Shortcuts, Sufficient Technique G217).
 * Defaults to `true` to preserve power-user ergonomics while letting speech-input
 * users disable bare character keys (`0`-`9`, `[`, `]`, `R`, `M`, `?`, `/`).
 */

export const SINGLE_KEY_SHORTCUTS_STORAGE_KEY =
  'sloop_single_key_shortcuts_enabled_v1';

export function loadSingleKeyShortcutsPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return true;
    const raw = window.localStorage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveSingleKeyShortcutsPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      SINGLE_KEY_SHORTCUTS_STORAGE_KEY,
      enabled ? 'true' : 'false',
    );
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}
