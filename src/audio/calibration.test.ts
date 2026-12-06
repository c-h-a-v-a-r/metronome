import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalibrationProfile } from '../types';
import { runAutoCalibration, type CalibrationProgress } from './calibration';
import type { MicPipeline, MicPipelineCallbacks } from './mic-pipeline';

function createMockAudioContext(initialTime = 1.0): AudioContext {
  let time = initialTime;
  const noopParam = () => ({
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });

  return {
    get currentTime() {
      return time;
    },
    set currentTime(val: number) {
      time = val;
    },
    sampleRate: 48000,
    destination: {} as AudioDestinationNode,
    createOscillator: () => ({
      type: 'sine',
      frequency: noopParam(),
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }),
    createGain: () => ({
      gain: noopParam(),
      connect: vi.fn(),
    }),
  } as unknown as AudioContext;
}

function createMockMic(
  ctx: AudioContext,
  options?: { omitProbeResults?: boolean; probeLatencySec?: number; probePostDelayMs?: number }
) {
  let callbacks: MicPipelineCallbacks = {};
  const modes: string[] = [];
  const probeLatencySec = options?.probeLatencySec ?? 0.082;
  const probePostDelayMs = options?.probePostDelayMs ?? 510;

  const mic = {
    init: vi.fn(async () => {}),
    setCallbacks: vi.fn((cb: MicPipelineCallbacks) => {
      callbacks = cb;
    }),
    configureFilters: vi.fn(),
    setMode: vi.fn((mode: string) => {
      modes.push(mode);
      if (mode === 'calibration_noise') {
        setTimeout(() => {
          callbacks.onWorkletMessage?.({
            type: 'noise_samples',
            samples: [0.002, 0.0025, 0.0018],
          });
        }, 800);
      }
    }),
    postWorkletMessage: vi.fn((msg: Record<string, unknown>) => {
      if (msg.type === 'probe_window' && !options?.omitProbeResults) {
        const startTime = Number(msg.probeStartTimeSec);
        // Simulate worklet posting probe_result after 510 ms (60 ms lead + 450 ms window),
        // which completes before the 650 ms timeout and starts iteration 2 before timer 1 fires.
        setTimeout(() => {
          callbacks.onWorkletMessage?.({
            type: 'probe_result',
            detected: true,
            arrivalTime: startTime + probeLatencySec,
            peakRms: 0.12,
          });
        }, probePostDelayMs);
      } else if (msg.type === 'bleed_window') {
        // Simulate worklet posting bleed_result after 200 ms (completes before 400 ms timeout)
        setTimeout(() => {
          callbacks.onWorkletMessage?.({
            type: 'bleed_result',
            peakRms: 0.035,
            sustain40msRms: 0.0024,
          });
        }, 200);
      }
    }),
  } as unknown as MicPipeline;

  // Keep ctx.currentTime advancing in sync with fake timers
  const advanceTime = (ms: number) => {
    (ctx as unknown as { currentTime: number }).currentTime += ms / 1000;
  };

  return { mic, modes, advanceTime };
}

const BASE_PROFILE: CalibrationProfile = {
  roundTripLatencyMs: 80,
  manualOffsetMs: 0,
  noiseFloorRms: 0.002,
  snrDb: 0,
  bleedBySound: {},
  calibratedAt: 0,
};

describe('runAutoCalibration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('completes all 4 latency probes and all 4 bleed probes without stalling on stale timers', async () => {
    const ctx = createMockAudioContext(1.0);
    const { mic, modes } = createMockMic(ctx);
    const progressUpdates: CalibrationProgress[] = [];

    const promise = runAutoCalibration({
      ctx,
      mic,
      soundId: 'ping',
      volume: 0.85,
      monitoringMode: 'speaker',
      existingProfile: BASE_PROFILE,
      onProgress: (p) => progressUpdates.push(p),
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.roundTripLatencyMs).toBeCloseTo(82.0, 1);
    expect(result.noiseFloorRms).toBeCloseTo(0.002, 4);
    expect(result.snrDb).toBeGreaterThan(30);
    expect(result.bleedBySound.ping).toEqual({
      peakRms: 0.035,
      sustain40msRms: 0.0024,
    });

    expect(progressUpdates.map((p) => `${p.stage}:${p.progressPct}`)).toEqual([
      'noise:15',
      'latency:30',
      'latency:40',
      'latency:50',
      'latency:60',
      'bleed:70',
      'bleed:77',
      'bleed:84',
      'bleed:91',
      'done:100',
    ]);
    expect(modes[modes.length - 1]).toBe('idle');
  });

  it('falls back cleanly when probe results time out', async () => {
    const ctx = createMockAudioContext(1.0);
    const { mic } = createMockMic(ctx, { omitProbeResults: true });
    const progressUpdates: CalibrationProgress[] = [];

    const promise = runAutoCalibration({
      ctx,
      mic,
      soundId: 'ping',
      volume: 0.85,
      monitoringMode: 'headphone',
      existingProfile: BASE_PROFILE,
      onProgress: (p) => progressUpdates.push(p),
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.roundTripLatencyMs).toBe(BASE_PROFILE.roundTripLatencyMs);
    expect(result.snrDb).toBe(0);
    expect(progressUpdates.at(-1)?.stage).toBe('done');
    expect(progressUpdates.at(-1)?.progressPct).toBe(100);
  });

  it('accepts higher hardware latencies up to 450 ms without truncation', async () => {
    const ctx = createMockAudioContext(1.0);
    const { mic } = createMockMic(ctx, { probeLatencySec: 0.365, probePostDelayMs: 510 });
    const progressUpdates: CalibrationProgress[] = [];

    const promise = runAutoCalibration({
      ctx,
      mic,
      soundId: 'ping',
      volume: 0.85,
      monitoringMode: 'speaker',
      existingProfile: BASE_PROFILE,
      onProgress: (p) => progressUpdates.push(p),
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.roundTripLatencyMs).toBeCloseTo(365.0, 1);
    expect(progressUpdates.at(-1)?.stage).toBe('done');
  });
});
