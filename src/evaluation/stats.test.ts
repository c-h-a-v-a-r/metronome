import { describe, expect, it } from 'vitest';
import type { MatchedHit } from '../types';
import { computeSessionSummary } from './stats';

describe('computeSessionSummary', () => {
  it('separates audible and drop-out statistics accurately', () => {
    const hits: MatchedHit[] = [
      { id: 1, targetId: 1, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible', targetTime: 1, onsetTime: 1.01, offsetMs: 10, rating: 'tight' },
      { id: 2, targetId: 2, barIndex: 0, beatIndex: 1, subIndex: 0, phase: 'audible', targetTime: 1.5, onsetTime: 1.49, offsetMs: -10, rating: 'tight' },
      { id: 3, targetId: 3, barIndex: 1, beatIndex: 0, subIndex: 0, phase: 'dropout', targetTime: 2, onsetTime: 2.03, offsetMs: 30, rating: 'good' },
      { id: 4, targetId: 4, barIndex: 2, beatIndex: 0, subIndex: 0, phase: 'dropout', targetTime: 3, onsetTime: 3.06, offsetMs: 60, rating: 'late' },
      { id: 5, targetId: 5, barIndex: 2, beatIndex: 1, subIndex: 0, phase: 'dropout', targetTime: 3.5, onsetTime: null, offsetMs: null, rating: 'missed' },
    ];

    const summary = computeSessionSummary(hits);

    expect(summary.audible.expectedCount).toBe(2);
    expect(summary.audible.accuracyPct).toBe(100);
    expect(summary.audible.meanOffsetMs).toBe(0);
    expect(summary.audible.stdDevMs).toBe(10);

    expect(summary.dropout.expectedCount).toBe(3);
    expect(summary.dropout.matchedCount).toBe(2);
    expect(summary.dropout.missedCount).toBe(1);
    expect(summary.dropout.accuracyPct).toBeCloseTo(33.3, 1);
    expect(summary.dropout.meanOffsetMs).toBe(45);
    expect(summary.dropout.driftSlopeMsPerBar).toBe(30);

    expect(summary.overall.expectedCount).toBe(5);
    expect(summary.overall.accuracyPct).toBe(60);
    expect(summary.dropout.madFromMeanMs).toBe(15);
    expect(summary.dropout.clusterWithinGoodPct).toBe(100);
  });

  it('captures tight clustering even when playing has a large constant mean bias', () => {
    const hits: MatchedHit[] = [
      { id: 1, targetId: 1, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible', targetTime: 1.0, onsetTime: 1.078, offsetMs: 78, rating: 'late' },
      { id: 2, targetId: 2, barIndex: 0, beatIndex: 1, subIndex: 0, phase: 'audible', targetTime: 1.5, onsetTime: 1.582, offsetMs: 82, rating: 'late' },
      { id: 3, targetId: 3, barIndex: 0, beatIndex: 2, subIndex: 0, phase: 'audible', targetTime: 2.0, onsetTime: 2.08, offsetMs: 80, rating: 'late' },
      { id: 4, targetId: 4, barIndex: 0, beatIndex: 3, subIndex: 0, phase: 'audible', targetTime: 2.5, onsetTime: 2.58, offsetMs: 80, rating: 'late' },
    ];

    const summary = computeSessionSummary(hits, 45);
    expect(summary.overall.accuracyPct).toBe(0);
    expect(summary.overall.meanOffsetMs).toBe(80);
    expect(summary.overall.stdDevMs).toBeCloseTo(1.4, 1);
    expect(summary.overall.madFromMeanMs).toBe(1);
    expect(summary.overall.clusterWithinGoodPct).toBe(100);
  });
});
