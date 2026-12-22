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
      hemiSkyHex: 0x9ed8f5,
      hemiGroundHex: 0x101724,
      hemiIntensity: 0.38,
      keyColorHex: 0xfff8ee,
      keyIntensity: 2.02,
      rimColorHex: 0x56ccf2,
      rimIntensity: 0.72,
      warmLampScale: 0.86,
      cyanLampScale: 0.96,
    };
  }

  if (normalizedHour >= 18 && normalizedHour < 21) {
    return {
      period: 'evening',
      label: '黄昏暖调',
      backgroundHex: 0x06060d,
      fogHex: 0x06060d,
      hemiSkyHex: 0x94b8de,
      hemiGroundHex: 0x131118,
      hemiIntensity: 0.34,
      keyColorHex: 0xffe4c4,
      keyIntensity: 1.88,
      rimColorHex: 0x45b8ec,
      rimIntensity: 0.66,
      warmLampScale: 1.08,
      cyanLampScale: 0.98,
    };
  }

  return {
    period: 'night',
    label: '深夜黑曜石',
    backgroundHex: 0x04060c,
    fogHex: 0x04060c,
    hemiSkyHex: 0x88c9e8,
    hemiGroundHex: 0x0b101a,
    hemiIntensity: 0.32,
    keyColorHex: 0xfff1dc,
    keyIntensity: 1.9,
    rimColorHex: 0x38bdf8,
    rimIntensity: 0.68,
    warmLampScale: 1.04,
    cyanLampScale: 1.04,
  };
}
