import type { MatchedHit, ModeStats, SessionSummary } from '../types';

export function computeModeStats(hits: MatchedHit[], goodMs = 45): ModeStats {
  let tightCount = 0;
  let goodCount = 0;
  let earlyCount = 0;
  let lateCount = 0;
  let missedCount = 0;
  let extraCount = 0;

  const matchedOffsets: number[] = [];
  const barOffsetPairs: Array<{ bar: number; offset: number }> = [];

  for (const hit of hits) {
    switch (hit.rating) {
      case 'tight':
        tightCount += 1;
        break;
      case 'good':
        goodCount += 1;
        break;
      case 'early':
        earlyCount += 1;
        break;
      case 'late':
        lateCount += 1;
        break;
      case 'missed':
        missedCount += 1;
        break;
      case 'extra':
        extraCount += 1;
        break;
    }

    if (hit.offsetMs !== null && hit.rating !== 'extra' && hit.rating !== 'missed') {
      matchedOffsets.push(hit.offsetMs);
      barOffsetPairs.push({ bar: hit.barIndex, offset: hit.offsetMs });
    }
  }

  const matchedCount = tightCount + goodCount + earlyCount + lateCount;
  const expectedCount = matchedCount + missedCount;
  const accuracyPct =
    expectedCount > 0 ? Math.round(((tightCount + goodCount) / expectedCount) * 1000) / 10 : 0;
  const tightPct = expectedCount > 0 ? Math.round((tightCount / expectedCount) * 1000) / 10 : 0;

  let meanOffsetMs = 0;
  let stdDevMs = 0;
  let madFromMeanMs = 0;
  let clusterWithinGoodPct = 0;
  if (matchedOffsets.length > 0) {
    const sum = matchedOffsets.reduce((acc, v) => acc + v, 0);
    meanOffsetMs = sum / matchedOffsets.length;
    const variance =
      matchedOffsets.reduce((acc, v) => acc + Math.pow(v - meanOffsetMs, 2), 0) /
      matchedOffsets.length;
    stdDevMs = Math.sqrt(variance);

    const absDevSum = matchedOffsets.reduce((acc, v) => acc + Math.abs(v - meanOffsetMs), 0);
    madFromMeanMs = absDevSum / matchedOffsets.length;

    const effectiveGoodMs = Math.max(1, goodMs);
    const clusteredCount = matchedOffsets.filter(
      (v) => Math.abs(v - meanOffsetMs) <= effectiveGoodMs
    ).length;
    clusterWithinGoodPct = Math.round((clusteredCount / matchedOffsets.length) * 1000) / 10;
  }

  // Linear regression slope of offsetMs vs barIndex
  let driftSlopeMsPerBar = 0;
  if (barOffsetPairs.length >= 2) {
    const n = barOffsetPairs.length;
    const meanBar = barOffsetPairs.reduce((acc, p) => acc + p.bar, 0) / n;
    let num = 0;
    let den = 0;
    for (const p of barOffsetPairs) {
      const db = p.bar - meanBar;
      num += db * (p.offset - meanOffsetMs);
      den += db * db;
    }
    if (den > 0) {
      driftSlopeMsPerBar = num / den;
    }
  }

  return {
    expectedCount,
    matchedCount,
    tightCount,
    goodCount,
    earlyCount,
    lateCount,
    missedCount,
    extraCount,
    accuracyPct,
    tightPct,
    meanOffsetMs: Math.round(meanOffsetMs * 10) / 10,
    stdDevMs: Math.round(stdDevMs * 10) / 10,
    madFromMeanMs: Math.round(madFromMeanMs * 10) / 10,
    clusterWithinGoodPct,
    driftSlopeMsPerBar: Math.round(driftSlopeMsPerBar * 100) / 100,
  };
}

export function computeSessionSummary(hits: MatchedHit[], goodMs = 45): SessionSummary {
  const audibleHits = hits.filter((h) => h.phase === 'audible');
  const dropoutHits = hits.filter((h) => h.phase === 'dropout');

  return {
    overall: computeModeStats(hits, goodMs),
    audible: computeModeStats(audibleHits, goodMs),
    dropout: computeModeStats(dropoutHits, goodMs),
  };
}
