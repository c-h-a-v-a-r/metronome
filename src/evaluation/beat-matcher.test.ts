import { describe, expect, it } from 'vitest';
import { BeatMatcher, classifyOffsetMs } from './beat-matcher';

describe('BeatMatcher', () => {
  it('classifies offsets across difficulty presets', () => {
    expect(classifyOffsetMs(-15, 'standard')).toBe('tight');
    expect(classifyOffsetMs(30, 'standard')).toBe('good');
    expect(classifyOffsetMs(-55, 'standard')).toBe('early');
    expect(classifyOffsetMs(55, 'standard')).toBe('late');
    expect(classifyOffsetMs(-15, 'strict')).toBe('good');
    expect(classifyOffsetMs(55, 'relaxed')).toBe('good');
  });

  it('matches onsets 1-to-1, marks missed beats, and tags extra hits', () => {
    const matcher = new BeatMatcher('standard', 0.5);
    matcher.addTarget({ id: 1, targetTime: 1.0, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible' });
    matcher.addTarget({ id: 2, targetTime: 1.5, barIndex: 0, beatIndex: 1, subIndex: 0, phase: 'audible' });
    matcher.addTarget({ id: 3, targetTime: 2.0, barIndex: 1, beatIndex: 0, subIndex: 0, phase: 'dropout' });

    // Hit 1: +10 ms tight
    const h1 = matcher.processOnset({ rawTime: 1.09, correctedTime: 1.01, peakRms: 0.1, sustainRms: 0.05 });
    expect(h1.rating).toBe('tight');
    expect(h1.offsetMs).toBeCloseTo(10, 1);

    // Stray extra hit at 1.25 s (outside +-180ms windows of 1.0 and 1.5)
    const extra = matcher.processOnset({ rawTime: 1.33, correctedTime: 1.25, peakRms: 0.1, sustainRms: 0.05 });
    expect(extra.rating).toBe('extra');

    // Skip beat 2 (1.5s) and play beat 3 (2.0s) -30ms early/good
    const h3 = matcher.processOnset({ rawTime: 2.05, correctedTime: 1.97, peakRms: 0.1, sustainRms: 0.05 });
    expect(h3.rating).toBe('good');
    expect(h3.phase).toBe('dropout');

    const hits = matcher.finalize(2.5);
    expect(hits.map((h) => h.rating)).toEqual(['tight', 'extra', 'missed', 'good']);
  });

  it('supports wider custom early/late windows so beginner hits report ms offsets instead of extra', () => {
    // 80 BPM -> 0.75 s spacing (half spacing ~360 ms)
    const matcher = new BeatMatcher(
      { tightMs: 45, goodMs: 100, maxEarlyMs: 320, maxLateMs: 280 },
      0.75
    );
    matcher.addTarget({ id: 1, targetTime: 2.0, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible' });
    matcher.addTarget({ id: 2, targetTime: 2.75, barIndex: 0, beatIndex: 1, subIndex: 0, phase: 'audible' });

    // -250 ms early (would have been 'extra' with old 180 ms cap)
    const earlyHit = matcher.processOnset({ rawTime: 1.83, correctedTime: 1.75, peakRms: 0.1, sustainRms: 0.05 });
    expect(earlyHit.rating).toBe('early');
    expect(earlyHit.offsetMs).toBeCloseTo(-250, 1);

    // +220 ms late (would have been 'extra' with old 180 ms cap)
    const lateHit = matcher.processOnset({ rawTime: 3.05, correctedTime: 2.97, peakRms: 0.1, sustainRms: 0.05 });
    expect(lateHit.rating).toBe('late');
    expect(lateHit.offsetMs).toBeCloseTo(220, 1);
  });

  it('supports asymmetric early and late windows', () => {
    const matcher = new BeatMatcher(
      { tightMs: 20, goodMs: 50, maxEarlyMs: 300, maxLateMs: 100 },
      1.0
    );
    matcher.addTarget({ id: 1, targetTime: 2.0, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible' });

    // +150 ms exceeds maxLateMs=100, so beat expires as missed and onset becomes extra
    const stray = matcher.processOnset({ rawTime: 2.23, correctedTime: 2.15, peakRms: 0.1, sustainRms: 0.05 });
    expect(stray.rating).toBe('extra');
    expect(stray.nearestOffsetMs).toBeCloseTo(150, 1);
    expect(matcher.getHits().map((h) => h.rating)).toEqual(['missed', 'extra']);
  });

  it('ignores count-in onsets before evaluationStartTime minus early window', () => {
    const matcher = new BeatMatcher(
      { tightMs: 50, goodMs: 110, maxEarlyMs: 350, maxLateMs: 350 },
      1.0
    );
    matcher.setEvaluationStartTime(3.0);
    matcher.addTarget({ id: 1, targetTime: 3.0, barIndex: 0, beatIndex: 0, subIndex: 0, phase: 'audible' });

    expect(matcher.isBeforeEvaluationWindow(1.5)).toBe(true);
    expect(matcher.isBeforeEvaluationWindow(2.7)).toBe(false);
  });
});
