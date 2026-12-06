import {
  DIFFICULTY_PRESETS,
  normalizeTimingThresholds,
  type DetectedOnset,
  type DifficultyPreset,
  type EvaluationTarget,
  type HitRating,
  type MatchedHit,
  type TimingThresholds,
} from '../types';

export function classifyOffsetMs(
  offsetMs: number,
  difficultyOrThresholds: DifficultyPreset | Pick<TimingThresholds, 'tightMs' | 'goodMs'>
): HitRating {
  const { tightMs, goodMs } =
    typeof difficultyOrThresholds === 'string'
      ? DIFFICULTY_PRESETS[difficultyOrThresholds]
      : difficultyOrThresholds;
  const abs = Math.abs(offsetMs);
  if (abs <= tightMs) return 'tight';
  if (abs <= goodMs) return 'good';
  return offsetMs < 0 ? 'early' : 'late';
}

export function computeMaxMatchWindowSec(targetSpacingSec: number, maxWindowMs = 180): number {
  return Math.min(Math.max(0.025, targetSpacingSec * 0.48), Math.max(0.025, maxWindowMs / 1000));
}

export function computeEffectiveMatchWindowsSec(
  targetSpacingSec: number,
  thresholds: Pick<TimingThresholds, 'maxEarlyMs' | 'maxLateMs'>
): { earlySec: number; lateSec: number } {
  const halfSpacingCapSec = Math.max(0.025, targetSpacingSec * 0.48);
  return {
    earlySec: Math.min(Math.max(0.025, thresholds.maxEarlyMs / 1000), halfSpacingCapSec),
    lateSec: Math.min(Math.max(0.025, thresholds.maxLateMs / 1000), halfSpacingCapSec),
  };
}

export class BeatMatcher {
  private thresholds: TimingThresholds;
  private targetSpacingSec: number;
  private pendingTargets: EvaluationTarget[] = [];
  private hits: MatchedHit[] = [];
  private nextHitId = 1;
  private lastKnownPhase: 'audible' | 'dropout' = 'audible';
  private lastKnownBar = 0;
  private evaluationStartTimeSec: number | null = null;
  private lastTarget: EvaluationTarget | null = null;

  constructor(
    difficultyOrThresholds: DifficultyPreset | TimingThresholds = 'standard',
    targetSpacingSec = 0.5
  ) {
    this.thresholds =
      typeof difficultyOrThresholds === 'string'
        ? normalizeTimingThresholds(DIFFICULTY_PRESETS[difficultyOrThresholds], difficultyOrThresholds)
        : normalizeTimingThresholds(difficultyOrThresholds);
    this.targetSpacingSec = targetSpacingSec;
  }

  public setDifficulty(difficulty: DifficultyPreset): void {
    this.thresholds = normalizeTimingThresholds(DIFFICULTY_PRESETS[difficulty], difficulty);
  }

  public setTimingThresholds(thresholds: TimingThresholds): void {
    this.thresholds = normalizeTimingThresholds(thresholds);
  }

  public setTargetSpacingSec(spacingSec: number): void {
    this.targetSpacingSec = Math.max(0.05, spacingSec);
  }

  public setEvaluationStartTime(timeSec: number | null): void {
    this.evaluationStartTimeSec = timeSec;
  }

  public isBeforeEvaluationWindow(correctedTimeSec: number): boolean {
    if (this.evaluationStartTimeSec === null) return false;
    const { earlySec } = computeEffectiveMatchWindowsSec(
      this.targetSpacingSec,
      this.thresholds
    );
    return correctedTimeSec < this.evaluationStartTimeSec - earlySec;
  }

  public reset(): void {
    this.pendingTargets = [];
    this.hits = [];
    this.nextHitId = 1;
    this.lastKnownPhase = 'audible';
    this.lastKnownBar = 0;
    this.evaluationStartTimeSec = null;
    this.lastTarget = null;
  }

  public addTarget(target: EvaluationTarget): void {
    this.pendingTargets.push(target);
    this.lastKnownPhase = target.phase;
    this.lastKnownBar = target.barIndex;
  }

  public processOnset(onset: DetectedOnset): MatchedHit {
    const { earlySec, lateSec } = computeEffectiveMatchWindowsSec(
      this.targetSpacingSec,
      this.thresholds
    );
    this.sweepExpiredTargets(onset.correctedTime);

    let bestIdx = -1;
    let bestAbsDiff = Infinity;

    for (let i = 0; i < this.pendingTargets.length; i++) {
      const t = this.pendingTargets[i];
      const diffSec = onset.correctedTime - t.targetTime;
      const withinWindow = diffSec < 0 ? -diffSec <= earlySec : diffSec <= lateSec;
      const absDiff = Math.abs(diffSec);
      if (withinWindow && absDiff < bestAbsDiff) {
        bestAbsDiff = absDiff;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const target = this.pendingTargets.splice(bestIdx, 1)[0];
      this.lastTarget = target;
      const offsetMs = Math.round((onset.correctedTime - target.targetTime) * 10000) / 10;
      const hit: MatchedHit = {
        id: this.nextHitId++,
        targetId: target.id,
        barIndex: target.barIndex,
        beatIndex: target.beatIndex,
        subIndex: target.subIndex,
        phase: target.phase,
        targetTime: target.targetTime,
        onsetTime: onset.correctedTime,
        offsetMs,
        rating: classifyOffsetMs(offsetMs, this.thresholds),
      };
      this.hits.push(hit);
      return hit;
    }

    // Stray / extra hit outside any expected beat window; compute nearest beat offset for UI feedback
    let nearestOffsetMs: number | null = null;
    let nearestAbsDiff = Infinity;
    const candidates = this.lastTarget ? [this.lastTarget, ...this.pendingTargets] : this.pendingTargets;
    for (const candidate of candidates) {
      const diffSec = onset.correctedTime - candidate.targetTime;
      const absDiff = Math.abs(diffSec);
      if (absDiff < nearestAbsDiff) {
        nearestAbsDiff = absDiff;
        nearestOffsetMs = Math.round(diffSec * 10000) / 10;
      }
    }

    const extra: MatchedHit = {
      id: this.nextHitId++,
      targetId: null,
      barIndex: this.lastKnownBar,
      beatIndex: 0,
      subIndex: 0,
      phase: this.lastKnownPhase,
      targetTime: null,
      onsetTime: onset.correctedTime,
      offsetMs: null,
      nearestOffsetMs,
      rating: 'extra',
    };
    this.hits.push(extra);
    return extra;
  }

  public sweepExpiredTargets(currentCorrectedTimeSec: number): MatchedHit[] {
    const { lateSec } = computeEffectiveMatchWindowsSec(this.targetSpacingSec, this.thresholds);
    const newlyMissed: MatchedHit[] = [];

    while (
      this.pendingTargets.length > 0 &&
      this.pendingTargets[0].targetTime + lateSec < currentCorrectedTimeSec
    ) {
      const target = this.pendingTargets.shift()!;
      this.lastTarget = target;
      const missed: MatchedHit = {
        id: this.nextHitId++,
        targetId: target.id,
        barIndex: target.barIndex,
        beatIndex: target.beatIndex,
        subIndex: target.subIndex,
        phase: target.phase,
        targetTime: target.targetTime,
        onsetTime: null,
        offsetMs: null,
        rating: 'missed',
      };
      this.hits.push(missed);
      newlyMissed.push(missed);
    }

    return newlyMissed;
  }

  /**
   * Finalizes evaluation when the user stops the session.
   * Targets scheduled in the lookahead buffer past cutoffTimeSec are discarded rather than marked missed.
   */
  public finalize(cutoffTimeSec: number): MatchedHit[] {
    this.pendingTargets = this.pendingTargets.filter((t) => t.targetTime <= cutoffTimeSec);
    this.sweepExpiredTargets(cutoffTimeSec + 1);
    return this.getHits();
  }

  public getHits(): MatchedHit[] {
    return [...this.hits];
  }
}
