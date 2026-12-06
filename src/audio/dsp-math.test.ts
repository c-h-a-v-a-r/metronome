import { describe, expect, it } from 'vitest';
import { GuitarOnsetDetector } from './dsp-math';

const SAMPLE_RATE = 48000;
const FRAME_SIZE = 128;

function simulateAudio(
  durationSec: number,
  sampleGenerator: (tSec: number) => number,
  detector: GuitarOnsetDetector
) {
  const totalFrames = Math.floor((durationSec * SAMPLE_RATE) / FRAME_SIZE);
  const onsets = [];
  const buf = new Float32Array(FRAME_SIZE);

  for (let f = 0; f < totalFrames; f++) {
    const frameTime = (f * FRAME_SIZE) / SAMPLE_RATE;
    for (let i = 0; i < FRAME_SIZE; i++) {
      const t = frameTime + i / SAMPLE_RATE;
      buf[i] = sampleGenerator(t);
    }
    const res = detector.processFrame(buf, frameTime);
    if (res) onsets.push(res);
  }
  return onsets;
}

describe('GuitarOnsetDetector', () => {
  it('rejects short (<20ms) speaker click bleed while detecting simultaneous sustained guitar pluck', () => {
    const latencySec = 0.08;
    const clickSched1 = 0.5;
    const clickSched2 = 1.0;

    const detector = new GuitarOnsetDetector({
      calibratedLatencySec: latencySec,
      noiseFloorRms: 0.002,
      sensitivity: 1.0,
      monitoringMode: 'speaker',
      bleedProfile: { peakRms: 0.04, sustain40msRms: 0.0025 },
    });

    detector.addBleedWindow(clickSched1 + latencySec, 0.015);
    detector.addBleedWindow(clickSched2 + latencySec, 0.015);

    const onsets = simulateAudio(
      1.5,
      (t) => {
        // Low ambient noise
        let val = 0.002 * Math.sin(2 * Math.PI * 120 * t);

        // Click 1 bleed ONLY at 0.58s (15ms decay) -> should be rejected
        const dt1 = t - (clickSched1 + latencySec);
        if (dt1 >= 0 && dt1 <= 0.016) {
          val += 0.055 * Math.exp(-dt1 / 0.005) * Math.sin(2 * Math.PI * 950 * t);
        }

        // Click 2 bleed + simultaneous guitar pluck at 1.08s (>200ms sustain) -> should be detected!
        const dt2 = t - (clickSched2 + latencySec);
        if (dt2 >= 0 && dt2 <= 0.016) {
          val += 0.055 * Math.exp(-dt2 / 0.005) * Math.sin(2 * Math.PI * 950 * t);
        }
        if (dt2 >= 0) {
          val += 0.14 * Math.exp(-dt2 / 0.22) * Math.sin(2 * Math.PI * 220 * t);
        }
        return val;
      },
      detector
    );

    expect(onsets).toHaveLength(1);
    expect(onsets[0].correctedTime).toBeCloseTo(clickSched2, 2);
  });

  it('detects guitar pluck in silent drop-out bar and enforces 70ms refractory window', () => {
    const detector = new GuitarOnsetDetector({
      calibratedLatencySec: 0.06,
      noiseFloorRms: 0.002,
      sensitivity: 1.0,
      monitoringMode: 'speaker',
      bleedProfile: { peakRms: 0.03, sustain40msRms: 0.002 },
    });

    const onsets = simulateAudio(
      1.0,
      (t) => {
        let val = 0.0015 * Math.sin(2 * Math.PI * 90 * t);
        // Guitar pluck at 0.36s (raw), plus a small string bounce 30ms later at 0.39s
        const dt = t - 0.36;
        if (dt >= 0) {
          val += 0.12 * Math.exp(-dt / 0.18) * Math.sin(2 * Math.PI * 196 * t);
        }
        const dtBounce = t - 0.39;
        if (dtBounce >= 0 && dtBounce < 0.05) {
          val += 0.08 * Math.exp(-dtBounce / 0.03) * Math.sin(2 * Math.PI * 330 * t);
        }
        return val;
      },
      detector
    );

    expect(onsets).toHaveLength(1);
    expect(onsets[0].correctedTime).toBeCloseTo(0.3, 2);
  });

  it('detects consecutive eighth-note plucks 250ms apart while prior note rings', () => {
    const detector = new GuitarOnsetDetector({
      calibratedLatencySec: 0.05,
      noiseFloorRms: 0.002,
      sensitivity: 1.0,
      monitoringMode: 'speaker',
      bleedProfile: { peakRms: 0, sustain40msRms: 0 },
    });

    const onsets = simulateAudio(
      1.0,
      (t) => {
        let val = 0.0015 * Math.sin(2 * Math.PI * 100 * t);
        if (t >= 0.25) {
          const dt1 = t - 0.25;
          val += 0.1 * Math.exp(-dt1 / 0.16) * Math.sin(2 * Math.PI * 220 * t);
        }
        if (t >= 0.5) {
          const dt2 = t - 0.5;
          val += 0.1 * Math.exp(-dt2 / 0.16) * Math.sin(2 * Math.PI * 293.66 * t);
        }
        return val;
      },
      detector
    );

    expect(onsets).toHaveLength(2);
    expect(onsets[0].correctedTime).toBeCloseTo(0.2, 2);
    expect(onsets[1].correctedTime).toBeCloseTo(0.45, 2);
  });
});
