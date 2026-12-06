import type {
  BleedProfile,
  CalibrationProfile,
  DetectedOnset,
  MonitoringMode,
  SoundId,
} from '../types';
import { getFrequencyForAccent, SOUND_PROFILES } from './synthesizer';
import workletUrl from './onset-worklet.ts?worker&url';

export interface MicPipelineCallbacks {
  onOnset?: (onset: DetectedOnset) => void;
  onLevel?: (rms: number) => void;
  onWorkletMessage?: (data: Record<string, unknown>) => void;
}

export class MicPipeline {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private hpf: BiquadFilterNode | null = null;
  private lpf1: BiquadFilterNode | null = null;
  private lpf2: BiquadFilterNode | null = null;
  private notch1: BiquadFilterNode | null = null;
  private notch2: BiquadFilterNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentSink: GainNode | null = null;
  private loadedContexts = new WeakSet<AudioContext>();
  private callbacks: MicPipelineCallbacks;

  constructor(callbacks: MicPipelineCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: MicPipelineCallbacks): void {
    this.callbacks = callbacks;
  }

  public isActive(): boolean {
    return this.stream !== null && this.workletNode !== null;
  }

  public async init(ctx: AudioContext, monitoringMode: MonitoringMode, soundId: SoundId): Promise<void> {
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (!this.loadedContexts.has(ctx)) {
      await ctx.audioWorklet.addModule(workletUrl);
      this.loadedContexts.add(ctx);
    }

    if (!this.stream) {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
    }

    if (this.workletNode) {
      this.configureFilters(monitoringMode, soundId, false);
      return;
    }

    this.sourceNode = ctx.createMediaStreamSource(this.stream);

    // 80 Hz High-Pass removes room rumble & handling noise
    this.hpf = ctx.createBiquadFilter();
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = 80;
    this.hpf.Q.value = 0.707;

    // Cascaded 1500 Hz Low-Pass (24 dB/oct) attenuates Ping/Bell clicks in speaker mode
    this.lpf1 = ctx.createBiquadFilter();
    this.lpf1.type = 'lowpass';
    this.lpf1.frequency.value = 1500;
    this.lpf1.Q.value = 0.707;

    this.lpf2 = ctx.createBiquadFilter();
    this.lpf2.type = 'lowpass';
    this.lpf2.frequency.value = 1500;
    this.lpf2.Q.value = 0.707;

    // Dual dynamic notch filters for normal + accent frequencies (Woodblock / Rimshot)
    this.notch1 = ctx.createBiquadFilter();
    this.notch1.type = 'notch';
    this.notch1.Q.value = 5;

    this.notch2 = ctx.createBiquadFilter();
    this.notch2.type = 'notch';
    this.notch2.Q.value = 5;

    this.workletNode = new AudioWorkletNode(ctx, 'guitar-onset-processor');
    this.workletNode.port.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
      const data = event.data;
      if (data.type === 'onset' && data.onset) {
        this.callbacks.onOnset?.(data.onset as DetectedOnset);
      } else if (data.type === 'level' && typeof data.rms === 'number') {
        this.callbacks.onLevel?.(data.rms);
      } else {
        this.callbacks.onWorkletMessage?.(data);
      }
    };

    // Keep graph pulled without outputting mic audio to speaker (prevents feedback!)
    this.silentSink = ctx.createGain();
    this.silentSink.gain.value = 0;

    this.sourceNode.connect(this.hpf);
    this.hpf.connect(this.lpf1);
    this.lpf1.connect(this.lpf2);
    this.lpf2.connect(this.notch1);
    this.notch1.connect(this.notch2);
    this.notch2.connect(this.workletNode);
    this.workletNode.connect(this.silentSink);
    this.silentSink.connect(ctx.destination);

    this.configureFilters(monitoringMode, soundId, false);
  }

  public configureFilters(
    monitoringMode: MonitoringMode,
    soundId: SoundId,
    bypassNotchForProbe = false
  ): void {
    if (!this.ctx || !this.lpf1 || !this.lpf2 || !this.notch1 || !this.notch2) return;
    const now = this.ctx.currentTime;

    if (monitoringMode === 'headphone') {
      // Preserve full guitar pick spectrum when headphones eliminate speaker bleed
      this.lpf1.frequency.setTargetAtTime(18000, now, 0.01);
      this.lpf2.frequency.setTargetAtTime(18000, now, 0.01);
      this.notch1.type = 'allpass';
      this.notch2.type = 'allpass';
      return;
    }

    this.lpf1.frequency.setTargetAtTime(1500, now, 0.01);
    this.lpf2.frequency.setTargetAtTime(1500, now, 0.01);

    const profile = SOUND_PROFILES[soundId];
    if (bypassNotchForProbe || !profile.needsNotch) {
      this.notch1.type = 'allpass';
      this.notch2.type = 'allpass';
      return;
    }

    const fNormal = getFrequencyForAccent(soundId, 'normal');
    const fAccent = getFrequencyForAccent(soundId, 'high');
    this.notch1.type = 'notch';
    this.notch1.frequency.setTargetAtTime(fNormal, now, 0.01);
    this.notch1.Q.setTargetAtTime(5, now, 0.01);

    if (Math.abs(fAccent - fNormal) > 50) {
      this.notch2.type = 'notch';
      this.notch2.frequency.setTargetAtTime(fAccent, now, 0.01);
      this.notch2.Q.setTargetAtTime(5, now, 0.01);
    } else {
      this.notch2.type = 'allpass';
    }
  }

  public postWorkletMessage(msg: Record<string, unknown>): void {
    this.workletNode?.port.postMessage(msg);
  }

  public applyPracticeConfig(params: {
    calibration: CalibrationProfile;
    sensitivity: number;
    monitoringMode: MonitoringMode;
    soundId: SoundId;
  }): void {
    this.configureFilters(params.monitoringMode, params.soundId, false);
    const totalLatencySec =
      (params.calibration.roundTripLatencyMs + params.calibration.manualOffsetMs) / 1000;
    const bleedProfile: BleedProfile = params.calibration.bleedBySound[params.soundId] ?? {
      peakRms: 0,
      sustain40msRms: 0,
    };

    this.postWorkletMessage({
      type: 'update_config',
      calibratedLatencySec: Math.max(0, totalLatencySec),
      noiseFloorRms: params.calibration.noiseFloorRms,
      sensitivity: params.sensitivity,
      monitoringMode: params.monitoringMode,
      bleedProfile,
    });
  }

  public setMode(
    mode: 'idle' | 'calibration_noise' | 'calibration_probe' | 'calibration_bleed' | 'practice'
  ): void {
    this.postWorkletMessage({ type: 'set_mode', mode });
  }

  public scheduleClickBleed(scheduledTimeSec: number, durationSec: number, totalLatencySec: number): void {
    this.postWorkletMessage({
      type: 'schedule_bleed',
      arrivalTimeSec: scheduledTimeSec + totalLatencySec,
      durationSec,
    });
  }

  public stop(): void {
    this.setMode('idle');
    this.workletNode?.disconnect();
    this.sourceNode?.disconnect();
    this.hpf?.disconnect();
    this.lpf1?.disconnect();
    this.lpf2?.disconnect();
    this.notch1?.disconnect();
    this.notch2?.disconnect();
    this.silentSink?.disconnect();

    this.workletNode = null;
    this.sourceNode = null;
    this.hpf = null;
    this.lpf1 = null;
    this.lpf2 = null;
    this.notch1 = null;
    this.notch2 = null;
    this.silentSink = null;

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }
}
