import type { BleedProfile, MonitoringMode } from '../types';
import { GuitarOnsetDetector, computeFrameRms } from './dsp-math';

type WorkletMode = 'idle' | 'calibration_noise' | 'calibration_probe' | 'calibration_bleed' | 'practice';

interface WorkletCommand {
  type: 'set_mode' | 'update_config' | 'schedule_bleed' | 'probe_window' | 'bleed_window' | 'reset';
  mode?: WorkletMode;
  calibratedLatencySec?: number;
  noiseFloorRms?: number;
  sensitivity?: number;
  monitoringMode?: MonitoringMode;
  bleedProfile?: BleedProfile;
  arrivalTimeSec?: number;
  durationSec?: number;
  probeStartTimeSec?: number;
  bleedExpectedArrivalSec?: number;
}

class GuitarOnsetProcessor extends AudioWorkletProcessor {
  private mode: WorkletMode = 'idle';
  private detector: GuitarOnsetDetector;

  // Calibration accumulators
  private noiseSamples: number[] = [];
  private probeActive = false;
  private probeStartTime = 0;
  private probePeak = 0;
  private probeBestTime = 0;
  private probeTriggered = false;
  private noiseThresholdForProbe = 0.01;

  private bleedWindowArrival = 0;
  private bleedWindowActive = false;
  private bleedPeak = 0;
  private bleedSustainSumSq = 0;
  private bleedSustainCount = 0;

  private lastMeterPostTime = 0;

  constructor() {
    super();
    this.detector = new GuitarOnsetDetector({
      calibratedLatencySec: 0.08,
      noiseFloorRms: 0.002,
      sensitivity: 1.0,
      monitoringMode: 'speaker',
      bleedProfile: { peakRms: 0, sustain40msRms: 0 },
    });

    this.port.onmessage = (event: MessageEvent<WorkletCommand>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'set_mode':
          this.mode = msg.mode ?? 'idle';
          this.probeActive = false;
          this.bleedWindowActive = false;
          if (this.mode === 'calibration_noise') {
            this.noiseSamples = [];
          } else if (this.mode === 'practice') {
            this.detector.reset();
          }
          break;
        case 'update_config':
          this.detector.updateConfig({
            ...(msg.calibratedLatencySec !== undefined && {
              calibratedLatencySec: msg.calibratedLatencySec,
            }),
            ...(msg.noiseFloorRms !== undefined && { noiseFloorRms: msg.noiseFloorRms }),
            ...(msg.sensitivity !== undefined && { sensitivity: msg.sensitivity }),
            ...(msg.monitoringMode !== undefined && { monitoringMode: msg.monitoringMode }),
            ...(msg.bleedProfile !== undefined && { bleedProfile: msg.bleedProfile }),
          });
          if (msg.noiseFloorRms !== undefined) {
            this.noiseThresholdForProbe = Math.max(0.008, msg.noiseFloorRms * 4.5);
          }
          break;
        case 'schedule_bleed':
          if (msg.arrivalTimeSec !== undefined && msg.durationSec !== undefined) {
            this.detector.addBleedWindow(msg.arrivalTimeSec, msg.durationSec);
          }
          break;
        case 'probe_window':
          this.probeActive = true;
          this.probeStartTime = msg.probeStartTimeSec ?? currentTime;
          this.probePeak = 0;
          this.probeBestTime = 0;
          this.probeTriggered = false;
          break;
        case 'bleed_window':
          this.bleedWindowActive = true;
          this.bleedWindowArrival = msg.bleedExpectedArrivalSec ?? currentTime;
          this.bleedPeak = 0;
          this.bleedSustainSumSq = 0;
          this.bleedSustainCount = 0;
          break;
        case 'reset':
          this.detector.reset();
          this.probeActive = false;
          this.bleedWindowActive = false;
          break;
      }
    };
  }

  public process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;

    const frameTime = currentTime;
    const rms = computeFrameRms(input);

    // Periodic mic input level updates (~20 Hz) for UI meter
    if (frameTime - this.lastMeterPostTime >= 0.05) {
      this.lastMeterPostTime = frameTime;
      this.port.postMessage({ type: 'level', rms });
    }

    if (this.mode === 'calibration_noise') {
      this.noiseSamples.push(rms);
      if (this.noiseSamples.length >= 300) {
        // ~0.8 s at 48 kHz
        this.port.postMessage({ type: 'noise_samples', samples: this.noiseSamples });
        this.noiseSamples = [];
      }
      return true;
    }

    if (this.mode === 'calibration_probe' && this.probeActive) {
      const dt = frameTime - this.probeStartTime;
      if (dt >= 0.005 && dt <= 0.45) {
        if (!this.probeTriggered && rms > this.noiseThresholdForProbe) {
          this.probeTriggered = true;
          this.probeBestTime = frameTime;
          this.probePeak = rms;
        } else if (this.probeTriggered && rms > this.probePeak && dt - (this.probeBestTime - this.probeStartTime) < 0.012) {
          this.probePeak = rms;
        }
      } else if (dt > 0.45) {
        this.probeActive = false;
        this.port.postMessage({
          type: 'probe_result',
          detected: this.probeTriggered,
          arrivalTime: this.probeBestTime,
          peakRms: this.probePeak,
        });
      }
      return true;
    }

    if (this.mode === 'calibration_bleed' && this.bleedWindowActive) {
      const dt = frameTime - this.bleedWindowArrival;
      if (dt >= -0.012 && dt <= 0.024) {
        if (rms > this.bleedPeak) this.bleedPeak = rms;
      } else if (dt >= 0.025 && dt <= 0.055) {
        this.bleedSustainSumSq += rms * rms;
        this.bleedSustainCount += 1;
      } else if (dt > 0.055) {
        this.bleedWindowActive = false;
        const sustain40msRms =
          this.bleedSustainCount > 0
            ? Math.sqrt(this.bleedSustainSumSq / this.bleedSustainCount)
            : 0;
        this.port.postMessage({
          type: 'bleed_result',
          peakRms: this.bleedPeak,
          sustain40msRms,
        });
      }
      return true;
    }

    if (this.mode === 'practice') {
      const onset = this.detector.processFrame(input, frameTime);
      if (onset) {
        this.port.postMessage({ type: 'onset', onset });
      }
    }

    return true;
  }
}

registerProcessor('guitar-onset-processor', GuitarOnsetProcessor);
