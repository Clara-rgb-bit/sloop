/**
 * Local time-of-day subtle ambient mood lighting profile for the 3D Virtual Office.
 * Keeps lighting rock-steady (evaluated on init and on a slow 60s cadence, never per-frame)
 * so orbit dragging stays 100% flicker-free and Z-fighting-free.
 */

export type OfficeTimeOfDayPeriod = 'daylight' | 'evening' | 'night';

export interface OfficeAmbientMood {
  period: OfficeTimeOfDayPeriod;
  label: string;
  backgroundHex: number;
  fogHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyColorHex: number;
  keyIntensity: number;
  rimColorHex: number;
  rimIntensity: number;
  warmLampScale: number;
  cyanLampScale: number;
}

/**
 * Pure deterministic time-of-day lighting tint profile based on local hour [0..23].
 * - Daylight (07:00–17:59): slightly crisper sky-cool fill + clear daylight key
 * - Evening  (18:00–20:59): warm golden-amber twilight glow
 * - Night    (21:00–06:59): cozy cyber-obsidian studio contrast
 */
export function computeTimeOfDayMood(hour: number): OfficeAmbientMood {
  const normalizedHour = ((Math.floor(hour) % 24) + 24) % 24;

  if (normalizedHour >= 7 && normalizedHour < 18) {
    return {
      period: 'daylight',
      label: '白昼清透',
      backgroundHex: 0x060a12,
      fogHex: 0x060a12,
      hemiSkyHex: 0xa4dcf7,
      hemiGroundHex: 0x162032,
      hemiIntensity: 0.44,
      keyColorHex: 0xfff8ee,
      keyIntensity: 2.04,
      rimColorHex: 0x56ccf2,
      rimIntensity: 0.74,
      warmLampScale: 0.9,
      cyanLampScale: 0.98,
    };
  }

  if (normalizedHour >= 18 && normalizedHour < 21) {
    return {
      period: 'evening',
      label: '黄昏暖调',
      backgroundHex: 0x06060d,
      fogHex: 0x06060d,
      hemiSkyHex: 0x99bde2,
      hemiGroundHex: 0x1b1824,
      hemiIntensity: 0.4,
      keyColorHex: 0xffe4c4,
      keyIntensity: 1.92,
      rimColorHex: 0x45b8ec,
      rimIntensity: 0.68,
      warmLampScale: 1.1,
      cyanLampScale: 1.0,
    };
  }

  return {
    period: 'night',
    label: '深夜黑曜石',
    backgroundHex: 0x04060c,
    fogHex: 0x04060c,
    hemiSkyHex: 0x8ecfeb,
    hemiGroundHex: 0x131b2b,
    hemiIntensity: 0.38,
    keyColorHex: 0xfff1dc,
    keyIntensity: 1.94,
    rimColorHex: 0x38bdf8,
    rimIntensity: 0.7,
    warmLampScale: 1.06,
    cyanLampScale: 1.04,
  };
}
