/**
 * Lightweight, muted-by-default Web Audio API micro-sound synthesizer for the 3D Virtual Office.
 * Zero external audio files required; degrades gracefully to a no-op when AudioContext is unavailable.
 */

export const SOUND_PREF_STORAGE_KEY = 'sloop_office_sound_enabled_v1';

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (typeof Ctor !== 'function') return null;

  try {
    if (!sharedAudioContext) {
      sharedAudioContext = new Ctor();
    }
    if (sharedAudioContext.state === 'suspended') {
      void sharedAudioContext.resume();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function loadSoundPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(SOUND_PREF_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSoundPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      SOUND_PREF_STORAGE_KEY,
      enabled ? 'true' : 'false',
    );
  } catch {
    // Ignore storage quota/private mode errors
  }
}

function playTone(params: {
  startFreq: number;
  endFreq?: number;
  durationSec: number;
  delaySec?: number;
  peakGain: number;
  type?: OscillatorType;
}): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    const now = ctx.currentTime + (params.delaySec ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = params.type ?? 'sine';
    osc.frequency.setValueAtTime(params.startFreq, now);
    if (params.endFreq && params.endFreq !== params.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        params.endFreq,
        now + params.durationSec,
      );
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(params.peakGain, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + params.durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + params.durationSec + 0.02);
    return true;
  } catch {
    return false;
  }
}

/** Soft, pleasant micro-pop when a speech bubble appears */
export function playBubblePop(enabled: boolean): boolean {
  if (!enabled) return false;
  return playTone({
    startFreq: 540,
    endFreq: 740,
    durationSec: 0.075,
    peakGain: 0.038,
    type: 'sine',
  });
}

/** Gentle two-note chime when switching workflow stage or lifecycle phase */
export function playStageSwitch(enabled: boolean): boolean {
  if (!enabled) return false;
  const a = playTone({
    startFreq: 440,
    endFreq: 493.88,
    durationSec: 0.085,
    delaySec: 0,
    peakGain: 0.04,
    type: 'triangle',
  });
  const b = playTone({
    startFreq: 587.33,
    endFreq: 659.25,
    durationSec: 0.11,
    delaySec: 0.065,
    peakGain: 0.036,
    type: 'sine',
  });
  return a || b;
}

/** Uplifting soft major arpeggio for release / 上线 celebration */
export function playReleaseCelebration(enabled: boolean): boolean {
  if (!enabled) return false;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
  let played = false;
  notes.forEach((freq, idx) => {
    const ok = playTone({
      startFreq: freq,
      durationSec: 0.14,
      delaySec: idx * 0.065,
      peakGain: 0.042,
      type: 'sine',
    });
    if (ok) played = true;
  });
  return played;
}
