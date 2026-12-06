import type {
  BarPhase,
  BeatAccent,
  DropOutConfig,
  EvaluationGrid,
  EvaluationTarget,
  MeterConfig,
  ScheduledBeatEvent,
  SoundId,
} from '../types';
import { SOUND_PROFILES, scheduleClick } from './synthesizer';

export const MIN_BPM = 30;
export const MAX_BPM = 280;
export const LOOKAHEAD_MS = 25;
export const SCHEDULE_AHEAD_SEC = 0.1;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
}

/**
 * Computes BPM from an array of tap timestamps (ms).
 * Uses up to the last 8 taps and resets if the latest gap exceeds 2000 ms.
 */
export function computeTapTempoBpm(tapTimestampsMs: number[]): {
  bpm: number | null;
  activeTaps: number[];
} {
  if (tapTimestampsMs.length === 0) return { bpm: null, activeTaps: [] };

  const last = tapTimestampsMs[tapTimestampsMs.length - 1];
  const prev = tapTimestampsMs.length >= 2 ? tapTimestampsMs[tapTimestampsMs.length - 2] : null;
  if (prev !== null && last - prev > 2000) {
    return { bpm: null, activeTaps: [last] };
  }

  const recent = tapTimestampsMs.slice(-8);
  if (recent.length < 2) {
    return { bpm: null, activeTaps: recent };
  }

  let totalInterval = 0;
  for (let i = 1; i < recent.length; i++) {
    totalInterval += recent[i] - recent[i - 1];
  }
  const avgIntervalMs = totalInterval / (recent.length - 1);
  if (avgIntervalMs <= 0) return { bpm: null, activeTaps: recent };

  return {
    bpm: clampBpm(60000 / avgIntervalMs),
    activeTaps: recent,
  };
}

export function computeBarPhase(
  barIndex: number,
  dropOut: DropOutConfig
): Exclude<BarPhase, 'idle'> {
  if (barIndex < 0) return 'count_in';
  if (dropOut.barsOff <= 0) return 'audible';
  const cycleLength = Math.max(1, dropOut.barsOn) + dropOut.barsOff;
  const posInCycle = barIndex % cycleLength;
  return posInCycle < Math.max(1, dropOut.barsOn) ? 'audible' : 'dropout';
}

export function evaluationGridDivisions(grid: EvaluationGrid): 1 | 2 | 3 | 4 {
  switch (grid) {
    case 'beats':
      return 1;
    case 'eighths':
      return 2;
    case 'triplets':
      return 3;
    case 'sixteenths':
      return 4;
  }
}

export function beatDurationSeconds(bpm: number, beatUnit: MeterConfig['beatUnit']): number {
  return (60 / clampBpm(bpm)) * (4 / beatUnit);
}

export interface SchedulerCallbacks {
  onBeatScheduled: (event: ScheduledBeatEvent) => void;
  onTargetScheduled: (target: EvaluationTarget) => void;
  onContextResumed?: () => void;
}

export interface SchedulerRunConfig {
  bpm: number;
  meter: MeterConfig;
  soundId: SoundId;
  volume: number;
  dropOut: DropOutConfig;
  evaluationGrid: EvaluationGrid;
}

export class MetronomeScheduler {
  private ctx: AudioContext | null = null;
  private worker: Worker | null = null;
  private running = false;
  private config: SchedulerRunConfig | null = null;
  private callbacks: SchedulerCallbacks;

  private nextBeatTime = 0;
  private currentBarIndex = 0;
  private currentBeatIndex = 0;
  private nextEventId = 1;
  private nextTargetId = 1;

  constructor(callbacks: SchedulerCallbacks) {
    this.callbacks = callbacks;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.callbacks.onContextResumed?.();
      });
    }
    return this.ctx;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getCurrentTime(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public updateConfig(partial: Partial<SchedulerRunConfig>): void {
    if (!this.config) return;
    this.config = { ...this.config, ...partial };
  }

  public async start(config: SchedulerRunConfig): Promise<number> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    this.stop();

    this.config = { ...config };
    this.running = true;
    this.currentBarIndex = -config.dropOut.countInBars;
    this.currentBeatIndex = 0;
    this.nextEventId = 1;
    this.nextTargetId = 1;
    this.nextBeatTime = ctx.currentTime + 0.06;

    this.worker = new Worker(new URL('./scheduler-worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (e: MessageEvent<{ type: string }>) => {
      if (e.data?.type === 'tick' && this.running) {
        this.scheduleAhead();
      }
    };
    this.worker.postMessage({ type: 'start', intervalMs: LOOKAHEAD_MS });
    return this.nextBeatTime;
  }

  public stop(): void {
    this.running = false;
    if (this.worker) {
      this.worker.postMessage({ type: 'stop' });
      this.worker.terminate();
      this.worker = null;
    }
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private scheduleAhead(): void {
    if (!this.ctx || !this.config || !this.running) return;

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
      return;
    }

    while (this.nextBeatTime < this.ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      this.scheduleBeat(this.nextBeatTime, this.currentBarIndex, this.currentBeatIndex);
      this.advanceBeat();
    }
  }

  private scheduleBeat(beatTime: number, barIndex: number, beatIndex: number): void {
    if (!this.ctx || !this.config) return;

    const { bpm, meter, soundId, volume, dropOut, evaluationGrid } = this.config;
    const beatDur = beatDurationSeconds(bpm, meter.beatUnit);
    const phase = computeBarPhase(barIndex, dropOut);
    const beatAccent: BeatAccent = meter.accents[beatIndex] ?? 'normal';
    const clickDiv = meter.clickSubdivision;
    const profile = SOUND_PROFILES[soundId];

    // Schedule audible clicks and visual beat events
    for (let sub = 0; sub < clickDiv; sub++) {
      const clickTime = beatTime + (beatDur * sub) / clickDiv;
      const effectiveAccent: BeatAccent = sub === 0 ? beatAccent : 'subdivision';
      const shouldClick =
        phase !== 'dropout' &&
        beatAccent !== 'mute' &&
        (sub === 0 || effectiveAccent !== 'mute');

      if (shouldClick) {
        scheduleClick(this.ctx, this.ctx.destination, clickTime, soundId, effectiveAccent, volume);
      }

      this.callbacks.onBeatScheduled({
        id: this.nextEventId++,
        time: clickTime,
        barIndex,
        beatIndex,
        subIndex: sub,
        phase,
        accent: effectiveAccent,
        audibleClick: shouldClick,
        clickDurationSec: profile.durationSec,
      });
    }

    // Schedule evaluation targets (independent of click accent/subdivision, active only after count-in)
    if (phase !== 'count_in') {
      const evalDiv = evaluationGridDivisions(evaluationGrid);
      for (let sub = 0; sub < evalDiv; sub++) {
        const targetTime = beatTime + (beatDur * sub) / evalDiv;
        this.callbacks.onTargetScheduled({
          id: this.nextTargetId++,
          targetTime,
          barIndex,
          beatIndex,
          subIndex: sub,
          phase,
        });
      }
    }
  }

  private advanceBeat(): void {
    if (!this.config) return;
    const beatDur = beatDurationSeconds(this.config.bpm, this.config.meter.beatUnit);
    this.nextBeatTime += beatDur;
    this.currentBeatIndex += 1;
    if (this.currentBeatIndex >= this.config.meter.beatsPerBar) {
      this.currentBeatIndex = 0;
      this.currentBarIndex += 1;
    }
  }
}
