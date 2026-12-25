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
      backgroundHex: 0x050911,
      fogHex: 0x050911,
      hemiSkyHex: 0xaae0fa,
      hemiGroundHex: 0x172235,
      hemiIntensity: 0.46,
      keyColorHex: 0xfff8ee,
      keyIntensity: 2.14,
      rimColorHex: 0x5cd2f7,
      rimIntensity: 0.8,
      warmLampScale: 0.94,
      cyanLampScale: 1.02,
    };
  }

  if (normalizedHour >= 18 && normalizedHour < 21) {
    return {
      period: 'evening',
      label: '黄昏暖调',
      backgroundHex: 0x06060e,
      fogHex: 0x06060e,
      hemiSkyHex: 0x9ec2e8,
      hemiGroundHex: 0x1c1926,
      hemiIntensity: 0.42,
      keyColorHex: 0xffe4c4,
      keyIntensity: 2.02,
      rimColorHex: 0x4bc0f0,
      rimIntensity: 0.74,
      warmLampScale: 1.14,
      cyanLampScale: 1.04,
    };
  }

  return {
    period: 'night',
    label: '深夜黑曜石',
    backgroundHex: 0x04060c,
    fogHex: 0x04060c,
    hemiSkyHex: 0x94d4f0,
    hemiGroundHex: 0x141d2e,
    hemiIntensity: 0.41,
    keyColorHex: 0xfff1dc,
    keyIntensity: 2.04,
    rimColorHex: 0x3ec5fc,
    rimIntensity: 0.76,
    warmLampScale: 1.1,
    cyanLampScale: 1.08,
  };
}
