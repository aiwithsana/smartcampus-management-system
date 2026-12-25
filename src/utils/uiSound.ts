export type SoundThemeId = 'tick' | 'pop' | 'chime' | 'mech' | 'drop' | 'pulse';

export interface SoundThemeOption {
  id: SoundThemeId;
  label: string;
  description: string;
}

export const SOUND_THEMES: SoundThemeOption[] = [
  { id: 'tick', label: 'Crisp Tick', description: 'Clean executive micro-tick' },
  { id: 'pop', label: 'Soft Pop', description: 'Warm rounded bubble tap' },
  { id: 'chime', label: 'Glass Chime', description: 'Bright subtle crystal tone' },
  { id: 'mech', label: 'Mechanical', description: 'Tactile desktop keyswitch' },
  { id: 'drop', label: 'Water Drop', description: 'Smooth gentle droplet' },
  { id: 'pulse', label: 'Studio Pulse', description: 'Modern low-frequency click' },
];

const ENABLED_STORAGE_KEY = 'bfa_click_sound_enabled';
const THEME_STORAGE_KEY = 'bfa_click_sound_theme';

let sharedAudioCtx: AudioContext | null = null;
let cachedEnabled: boolean | null = null;
let cachedTheme: SoundThemeId | null = null;

function isValidTheme(value: string | null): value is SoundThemeId {
  return SOUND_THEMES.some((t) => t.id === value);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function isClickSoundEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(ENABLED_STORAGE_KEY);
    cachedEnabled = raw === null ? false : raw === '1' || raw === 'true';
    return cachedEnabled;
  } catch {
    return false;
  }
}

export function setClickSoundEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function getSoundTheme(): SoundThemeId {
  if (cachedTheme !== null) return cachedTheme;
  if (typeof window === 'undefined') return 'tick';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    cachedTheme = isValidTheme(raw) ? raw : 'tick';
    return cachedTheme;
  } catch {
    return 'tick';
  }
}

export function setSoundTheme(theme: SoundThemeId): void {
  cachedTheme = theme;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures
  }
}

function playTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    peakGain: number;
    attackSec?: number;
    durationSec: number;
    delaySec?: number;
  }
): void {
  const start = ctx.currentTime + (opts.delaySec || 0);
  const attack = opts.attackSec ?? 0.004;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.startFreq, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + opts.durationSec);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(opts.peakGain, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + opts.durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + opts.durationSec + 0.01);
}

/**
 * Plays the selected crisp synthesized UI sound via Web Audio API (zero external audio files).
 * Caches preferences in memory so rapid clicks never touch localStorage.
 */
export function playClickSound(force = false, overrideTheme?: SoundThemeId): void {
  if (!force && !isClickSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const theme = overrideTheme || getSoundTheme();
    switch (theme) {
      case 'pop':
        playTone(ctx, { type: 'sine', startFreq: 310, endFreq: 560, peakGain: 0.08, attackSec: 0.005, durationSec: 0.065 });
        break;
      case 'chime':
        playTone(ctx, { type: 'sine', startFreq: 1320, endFreq: 1318, peakGain: 0.055, attackSec: 0.003, durationSec: 0.11 });
        playTone(ctx, { type: 'triangle', startFreq: 1760, endFreq: 1756, peakGain: 0.032, attackSec: 0.004, durationSec: 0.095, delaySec: 0.02 });
        break;
      case 'mech':
        playTone(ctx, { type: 'square', startFreq: 520, endFreq: 140, peakGain: 0.045, attackSec: 0.002, durationSec: 0.032 });
        playTone(ctx, { type: 'triangle', startFreq: 1200, endFreq: 680, peakGain: 0.035, attackSec: 0.001, durationSec: 0.02, delaySec: 0.012 });
        break;
      case 'drop':
        playTone(ctx, { type: 'sine', startFreq: 480, endFreq: 980, peakGain: 0.07, attackSec: 0.006, durationSec: 0.085 });
        break;
      case 'pulse':
        playTone(ctx, { type: 'sine', startFreq: 210, endFreq: 95, peakGain: 0.095, attackSec: 0.003, durationSec: 0.058 });
        break;
      case 'tick':
      default:
        playTone(ctx, { type: 'triangle', startFreq: 920, endFreq: 420, peakGain: 0.065, attackSec: 0.004, durationSec: 0.052 });
        break;
    }
  } catch {
    // Ignore transient audio playback errors
  }
}
