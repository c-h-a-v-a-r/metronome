import type { BeatAccent, SoundId } from '../types';

export interface SoundProfile {
  id: SoundId;
  label: string;
  normalFreqHz: number;
  accentFreqHz: number;
  subdivisionFreqHz: number;
  durationSec: number;
  /** Whether a dynamic notch filter should attenuate this sound in speaker mode */
  needsNotch: boolean;
}

export const SOUND_PROFILES: Record<SoundId, SoundProfile> = {
  ping: {
    id: 'ping',
    label: 'Digital Ping',
    normalFreqHz: 2500,
    accentFreqHz: 3500,
    subdivisionFreqHz: 2000,
    durationSec: 0.015,
    needsNotch: false, // Attenuated by 1500 Hz 24 dB/oct LPF
  },
  bell: {
    id: 'bell',
    label: 'Triangle / Bell',
    normalFreqHz: 3200,
    accentFreqHz: 4400,
    subdivisionFreqHz: 2600,
    durationSec: 0.02,
    needsNotch: false, // Attenuated by 1500 Hz 24 dB/oct LPF
  },
  woodblock: {
    id: 'woodblock',
    label: 'Woodblock',
    normalFreqHz: 950,
    accentFreqHz: 1300,
    subdivisionFreqHz: 820,
    durationSec: 0.015,
    needsNotch: true,
  },
  rimshot: {
    id: 'rimshot',
    label: 'Rimshot',
    normalFreqHz: 1600,
    accentFreqHz: 1600,
    subdivisionFreqHz: 1400,
    durationSec: 0.012,
    needsNotch: true,
  },
};

const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;

  const length = Math.ceil(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function accentGainScale(accent: BeatAccent): number {
  switch (accent) {
    case 'high':
      return 1.0;
    case 'normal':
      return 0.7;
    case 'subdivision':
      return 0.42;
    case 'mute':
      return 0;
  }
}

export function getFrequencyForAccent(soundId: SoundId, accent: BeatAccent): number {
  const profile = SOUND_PROFILES[soundId];
  if (accent === 'high') return profile.accentFreqHz;
  if (accent === 'subdivision') return profile.subdivisionFreqHz;
  return profile.normalFreqHz;
}

export function scheduleClick(
  ctx: AudioContext,
  destination: AudioNode,
  time: number,
  soundId: SoundId,
  accent: BeatAccent,
  masterVolume: number
): void {
  if (accent === 'mute' || masterVolume <= 0) return;

  const profile = SOUND_PROFILES[soundId];
  const peakGain = Math.min(1, Math.max(0.001, masterVolume * accentGainScale(accent)));
  const duration = profile.durationSec;
  const freq = getFrequencyForAccent(soundId, accent);

  if (soundId === 'ping') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peakGain, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(gain);
    gain.connect(destination);
    osc.start(time);
    osc.stop(time + duration + 0.002);
    return;
  }

  if (soundId === 'bell') {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 1.52, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peakGain * 0.75, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(destination);
    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + duration + 0.002);
    osc2.stop(time + duration + 0.002);
    return;
  }

  if (soundId === 'woodblock') {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.88, time + duration);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, time);
    filter.Q.setValueAtTime(6, time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peakGain * 1.15, time + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    osc.start(time);
    osc.stop(time + duration + 0.002);
    return;
  }

  // rimshot: 1.6 kHz filtered noise burst + sharp transient body
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(freq, time);
  bandpass.Q.setValueAtTime(3.2, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(peakGain * 1.25, time + 0.0008);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  noiseSrc.connect(bandpass);
  bandpass.connect(gain);
  gain.connect(destination);
  noiseSrc.start(time);
  noiseSrc.stop(time + duration + 0.002);
}

/**
 * Emits a clean 700 Hz, 12 ms calibration probe pulse inside the 80–1500 Hz passband.
 * Using a mid-band probe ensures sound-specific notch filters do not attenuate latency probing.
 */
export function scheduleCalibrationProbe(
  ctx: AudioContext,
  destination: AudioNode,
  time: number,
  volume = 0.85
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(700, time);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(Math.max(0.2, volume), time + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.012);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(time);
  osc.stop(time + 0.015);
}
