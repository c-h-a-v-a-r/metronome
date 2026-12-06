import { describe, expect, it } from 'vitest';
import {
  beatDurationSeconds,
  clampBpm,
  computeBarPhase,
  computeTapTempoBpm,
} from './scheduler';

describe('scheduler math', () => {
  it('clamps BPM to [30, 280]', () => {
    expect(clampBpm(10)).toBe(30);
    expect(clampBpm(400)).toBe(280);
    expect(clampBpm(124.6)).toBe(125);
    expect(clampBpm(Number.NaN)).toBe(120);
  });

  it('computes tap tempo rolling average and resets after >2s gap', () => {
    // 120 BPM = 500 ms interval
    const res1 = computeTapTempoBpm([1000, 1500, 2000, 2500]);
    expect(res1.bpm).toBe(120);
    expect(res1.activeTaps).toHaveLength(4);

    // Gap > 2000 ms resets tap buffer
    const res2 = computeTapTempoBpm([1000, 1500, 4200]);
    expect(res2.bpm).toBeNull();
    expect(res2.activeTaps).toEqual([4200]);
  });

  it('computes count-in, audible, and silent drop-out bar phases', () => {
    const cfg = { countInBars: 2 as const, barsOn: 2, barsOff: 2 };
    expect(computeBarPhase(-2, cfg)).toBe('count_in');
    expect(computeBarPhase(-1, cfg)).toBe('count_in');
    expect(computeBarPhase(0, cfg)).toBe('audible');
    expect(computeBarPhase(1, cfg)).toBe('audible');
    expect(computeBarPhase(2, cfg)).toBe('dropout');
    expect(computeBarPhase(3, cfg)).toBe('dropout');
    expect(computeBarPhase(4, cfg)).toBe('audible');

    // Continuous mode when barsOff = 0
    expect(computeBarPhase(5, { countInBars: 0, barsOn: 2, barsOff: 0 })).toBe('audible');
  });

  it('computes beat duration for quarter and eighth beat units', () => {
    expect(beatDurationSeconds(120, 4)).toBeCloseTo(0.5, 5);
    expect(beatDurationSeconds(120, 8)).toBeCloseTo(0.25, 5);
  });
});
