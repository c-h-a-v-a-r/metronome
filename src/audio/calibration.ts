import type { BleedProfile, CalibrationProfile, MonitoringMode, SoundId } from '../types';
import { median } from './dsp-math';
import type { MicPipeline } from './mic-pipeline';
import { scheduleCalibrationProbe, scheduleClick } from './synthesizer';

export type CalibrationStage = 'noise' | 'latency' | 'bleed' | 'done';

export interface CalibrationProgress {
  stage: CalibrationStage;
  message: string;
  progressPct: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitWithTimeout<T>(
  timeoutMs: number,
  fallbackValue: T,
  register: (resolve: (value: T) => void) => void,
  clear: (resolve: (value: T) => void) => void
): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clear(finish);
      resolve(value);
    };
    const timer = setTimeout(() => {
      finish(fallbackValue);
    }, timeoutMs);
    register(finish);
  });
}

export async function runAutoCalibration(params: {
  ctx: AudioContext;
  mic: MicPipeline;
  soundId: SoundId;
  volume: number;
  monitoringMode: MonitoringMode;
  existingProfile: CalibrationProfile;
  onProgress: (progress: CalibrationProgress) => void;
}): Promise<CalibrationProfile> {
  const { ctx, mic, soundId, volume, monitoringMode, existingProfile, onProgress } = params;

  await mic.init(ctx, monitoringMode, soundId);

  let resolveNoise: ((samples: number[]) => void) | null = null;
  let resolveProbe: ((res: { detected: boolean; arrivalTime: number; peakRms: number }) => void) | null =
    null;
  let resolveBleed: ((res: { peakRms: number; sustain40msRms: number }) => void) | null = null;

  mic.setCallbacks({
    onWorkletMessage: (data) => {
      if (data.type === 'noise_samples' && resolveNoise) {
        const fn = resolveNoise;
        resolveNoise = null;
        fn(data.samples as number[]);
      } else if (data.type === 'probe_result' && resolveProbe) {
        const fn = resolveProbe;
        resolveProbe = null;
        fn({
          detected: Boolean(data.detected),
          arrivalTime: Number(data.arrivalTime ?? 0),
          peakRms: Number(data.peakRms ?? 0),
        });
      } else if (data.type === 'bleed_result' && resolveBleed) {
        const fn = resolveBleed;
        resolveBleed = null;
        fn({
          peakRms: Number(data.peakRms ?? 0),
          sustain40msRms: Number(data.sustain40msRms ?? 0),
        });
      }
    },
  });

  try {
    // Stage 1: Ambient room noise floor (~1.0 s)
    onProgress({
      stage: 'noise',
      message: 'Measuring ambient room noise (keep quiet)...',
      progressPct: 15,
    });
    mic.configureFilters(monitoringMode, soundId, true);
    mic.setMode('calibration_noise');

    const noiseSamples = await waitWithTimeout<number[]>(
      1500,
      [0.002],
      (fn) => {
        resolveNoise = fn;
      },
      (fn) => {
        if (resolveNoise === fn) resolveNoise = null;
      }
    );

    const noiseFloorRms = Math.max(0.0012, median(noiseSamples));
    mic.postWorkletMessage({ type: 'update_config', noiseFloorRms });

    // Stage 2: Mid-band round-trip latency probe (4 pulses, notch bypassed)
    const latencySamplesMs: number[] = [];
    const probePeaks: number[] = [];

    mic.setMode('calibration_probe');
    for (let i = 0; i < 4; i++) {
      onProgress({
        stage: 'latency',
        message: `Measuring hardware latency (${i + 1}/4)...`,
        progressPct: 30 + i * 10,
      });

      const schedTime = ctx.currentTime + 0.06;
      scheduleCalibrationProbe(ctx, ctx.destination, schedTime, Math.max(0.7, volume));
      mic.postWorkletMessage({ type: 'probe_window', probeStartTimeSec: schedTime });

      const res = await waitWithTimeout<{ detected: boolean; arrivalTime: number; peakRms: number }>(
        650,
        { detected: false, arrivalTime: 0, peakRms: 0 },
        (fn) => {
          resolveProbe = fn;
        },
        (fn) => {
          if (resolveProbe === fn) resolveProbe = null;
        }
      );

      if (res.detected && res.arrivalTime > schedTime) {
        const latencyMs = (res.arrivalTime - schedTime) * 1000;
        if (latencyMs >= 5 && latencyMs <= 450) {
          latencySamplesMs.push(latencyMs);
          probePeaks.push(res.peakRms);
        }
      }
      await sleep(120);
    }

    const roundTripLatencyMs =
      latencySamplesMs.length > 0
        ? Math.round(median(latencySamplesMs) * 10) / 10
        : existingProfile.roundTripLatencyMs;

    const avgPeak = probePeaks.length > 0 ? median(probePeaks) : noiseFloorRms;
    const snrDb =
      avgPeak > noiseFloorRms
        ? Math.round(20 * Math.log10(avgPeak / noiseFloorRms) * 10) / 10
        : 0;

    // Stage 3: Active sound bleed profile (filters engaged)
    mic.configureFilters(monitoringMode, soundId, false);
    mic.setMode('calibration_bleed');

    const bleedPeaks: number[] = [];
    const bleedSustains: number[] = [];

    if (monitoringMode === 'speaker') {
      const bleedTimeoutMs = Math.max(450, Math.ceil(roundTripLatencyMs) + 200);
      for (let i = 0; i < 4; i++) {
        onProgress({
          stage: 'bleed',
          message: `Profiling speaker click bleed (${i + 1}/4)...`,
          progressPct: 70 + i * 7,
        });

        const schedTime = ctx.currentTime + 0.06;
        const expectedArrival = schedTime + roundTripLatencyMs / 1000;
        scheduleClick(ctx, ctx.destination, schedTime, soundId, 'high', volume);
        mic.postWorkletMessage({
          type: 'bleed_window',
          bleedExpectedArrivalSec: expectedArrival,
        });

        const bleedRes = await waitWithTimeout<{ peakRms: number; sustain40msRms: number }>(
          bleedTimeoutMs,
          { peakRms: 0, sustain40msRms: 0 },
          (fn) => {
            resolveBleed = fn;
          },
          (fn) => {
            if (resolveBleed === fn) resolveBleed = null;
          }
        );

        bleedPeaks.push(bleedRes.peakRms);
        bleedSustains.push(bleedRes.sustain40msRms);
        await sleep(100);
      }
    }

    const bleedProfile: BleedProfile =
      monitoringMode === 'speaker'
        ? {
            peakRms: median(bleedPeaks),
            sustain40msRms: median(bleedSustains),
          }
        : { peakRms: 0, sustain40msRms: 0 };

    onProgress({
      stage: 'done',
      message:
        latencySamplesMs.length >= 2
          ? `Calibrated: ${roundTripLatencyMs.toFixed(1)} ms latency (SNR ${snrDb.toFixed(1)} dB)`
          : 'Low probe signal detected — keeping previous latency. Adjust volume or manual offset.',
      progressPct: 100,
    });

    return {
      roundTripLatencyMs,
      manualOffsetMs: existingProfile.manualOffsetMs,
      noiseFloorRms,
      snrDb,
      bleedBySound: {
        ...existingProfile.bleedBySound,
        [soundId]: bleedProfile,
      },
      calibratedAt: Date.now(),
    };
  } finally {
    resolveNoise = null;
    resolveProbe = null;
    resolveBleed = null;
    mic.setMode('idle');
  }
}
