import type { BleedProfile, DetectedOnset, MonitoringMode } from '../types';

export interface ScheduledBleedWindow {
  arrivalTimeSec: number;
  durationSec: number;
}

export interface OnsetDetectorConfig {
  calibratedLatencySec: number;
  noiseFloorRms: number;
  sensitivity: number; // 0.5 .. 2.5
  monitoringMode: MonitoringMode;
  bleedProfile: BleedProfile;
}

interface PendingOnset {
  onsetTime: number;
  peakRms: number;
  inBleedWindow: boolean;
  sustainSumSq: number;
  sustainFrameCount: number;
}

export function computeFrameRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

export function computePeakAbs(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export class GuitarOnsetDetector {
  private config: OnsetDetectorConfig;
  private adaptiveNoiseRms: number;
  private fastEnvRms = 0;
  private slowEnvRms = 0;
  private prevFastEnvRms = 0;
  private refractoryUntilSec = -Infinity;
  private pending: PendingOnset | null = null;
  private bleedWindows: ScheduledBleedWindow[] = [];

  constructor(config: OnsetDetectorConfig) {
    this.config = { ...config };
    this.adaptiveNoiseRms = Math.max(0.0012, config.noiseFloorRms);
    this.fastEnvRms = this.adaptiveNoiseRms;
    this.slowEnvRms = this.adaptiveNoiseRms;
    this.prevFastEnvRms = this.adaptiveNoiseRms;
  }

  public updateConfig(partial: Partial<OnsetDetectorConfig>): void {
    this.config = { ...this.config, ...partial };
    if (partial.noiseFloorRms !== undefined) {
      this.adaptiveNoiseRms = Math.max(0.0012, partial.noiseFloorRms);
    }
  }

  public addBleedWindow(arrivalTimeSec: number, durationSec: number): void {
    this.bleedWindows.push({ arrivalTimeSec, durationSec });
    if (this.bleedWindows.length > 64) {
      this.bleedWindows.shift();
    }
  }

  public clearBleedWindows(): void {
    this.bleedWindows = [];
  }

  public reset(): void {
    const floor = Math.max(0.0012, this.config.noiseFloorRms);
    this.adaptiveNoiseRms = floor;
    this.fastEnvRms = floor;
    this.slowEnvRms = floor;
    this.prevFastEnvRms = floor;
    this.refractoryUntilSec = -Infinity;
    this.pending = null;
    this.bleedWindows = [];
  }

  public processFrame(samples: Float32Array, frameTimeSec: number): DetectedOnset | null {
    const rawRms = computeFrameRms(samples);
    const sensitivity = Math.min(2.5, Math.max(0.5, this.config.sensitivity));

    // Prune expired bleed windows
    while (
      this.bleedWindows.length > 0 &&
      this.bleedWindows[0].arrivalTimeSec + 0.08 < frameTimeSec
    ) {
      this.bleedWindows.shift();
    }

    // Check if current frame overlaps an expected speaker-mode click bleed window
    let expectedBleedRms = 0;
    let inBleedWindow = false;
    if (this.config.monitoringMode === 'speaker') {
      for (let i = 0; i < this.bleedWindows.length; i++) {
        const w = this.bleedWindows[i];
        const dt = frameTimeSec - w.arrivalTimeSec;
        if (dt >= -0.015 && dt <= 0.032) {
          inBleedWindow = true;
          const decayFactor =
            dt <= w.durationSec
              ? 1.0
              : Math.max(0.15, 1.0 - (dt - w.durationSec) / 0.025);
          expectedBleedRms = Math.max(
            expectedBleedRms,
            this.config.bleedProfile.peakRms * decayFactor
          );
        }
      }
    }

    // Power-domain bleed subtraction preserves on-beat guitar energy
    const effectiveRms =
      expectedBleedRms > 0
        ? Math.sqrt(Math.max(0, rawRms * rawRms - Math.pow(expectedBleedRms * 1.15, 2)))
        : rawRms;

    // Track ambient floor only outside active candidate windows and bleed windows
    if (!this.pending && !inBleedWindow && effectiveRms < this.adaptiveNoiseRms * 2.5) {
      const alpha = effectiveRms < this.adaptiveNoiseRms ? 0.08 : 0.02;
      this.adaptiveNoiseRms = this.adaptiveNoiseRms * (1 - alpha) + effectiveRms * alpha;
    }

    // Fast envelope (~7 ms attack) vs. slow decaying envelope (~45 ms) prevents
    // low-frequency string cycle ripples from re-triggering during sustain.
    const fastAlpha = effectiveRms > this.fastEnvRms ? 0.45 : 0.22;
    this.fastEnvRms = this.fastEnvRms * (1 - fastAlpha) + effectiveRms * fastAlpha;

    const slowAlpha = effectiveRms > this.slowEnvRms ? 0.08 : 0.055;
    const prevSlowEnv = this.slowEnvRms;
    this.slowEnvRms = this.slowEnvRms * (1 - slowAlpha) + effectiveRms * slowAlpha;

    const baseFloor = Math.max(0.0012, this.config.noiseFloorRms, this.adaptiveNoiseRms);
    const flux = Math.max(0, this.fastEnvRms - this.prevFastEnvRms);
    this.prevFastEnvRms = this.fastEnvRms;

    let confirmed: DetectedOnset | null = null;

    // Accumulate or finalize pending candidate's 40 ms post-onset sustain window
    if (this.pending) {
      const elapsed = frameTimeSec - this.pending.onsetTime;
      if (elapsed <= 0.015 && effectiveRms > this.pending.peakRms) {
        this.pending.peakRms = effectiveRms;
      }
      if (elapsed >= 0.025 && elapsed <= 0.055) {
        // Use rawRms in sustain window because click bleed (<20 ms) has decayed by +25 ms
        this.pending.sustainSumSq += rawRms * rawRms;
        this.pending.sustainFrameCount += 1;
      }
      if (elapsed > 0.055) {
        const sustainRms =
          this.pending.sustainFrameCount > 0
            ? Math.sqrt(this.pending.sustainSumSq / this.pending.sustainFrameCount)
            : 0;

        const minSustainThreshold = baseFloor * (1.75 / Math.sqrt(sensitivity));
        const bleedSustainGuard = this.pending.inBleedWindow
          ? this.config.bleedProfile.sustain40msRms * 1.6
          : 0;

        if (sustainRms >= Math.max(minSustainThreshold, bleedSustainGuard)) {
          confirmed = {
            rawTime: this.pending.onsetTime,
            correctedTime: this.pending.onsetTime - this.config.calibratedLatencySec,
            peakRms: this.pending.peakRms,
            sustainRms,
          };
          this.refractoryUntilSec = this.pending.onsetTime + 0.095; // 95 ms refractory window prevents chord-rake double triggers
        }
        this.pending = null;
      }
    }

    // Check for new transient candidate if idle and outside refractory window
    if (!this.pending && frameTimeSec >= this.refractoryUntilSec) {
      const rmsThreshold = Math.max((baseFloor * 3.0) / sensitivity, prevSlowEnv * 1.35);
      const fluxThreshold = Math.max((baseFloor * 1.2) / sensitivity, prevSlowEnv * 0.12);
      if (this.fastEnvRms > rmsThreshold && flux > fluxThreshold) {
        this.pending = {
          onsetTime: frameTimeSec,
          peakRms: effectiveRms,
          inBleedWindow,
          sustainSumSq: 0,
          sustainFrameCount: 0,
        };
      }
    }

    return confirmed;
  }
}
