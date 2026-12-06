import type { BarPhase, MatchedHit, TimingThresholds } from '../types';

interface LiveTimingMeterProps {
  isRunning: boolean;
  micEnabled: boolean;
  phase: BarPhase;
  barNumber: number;
  lastHit: MatchedHit | null;
  micLevelRms: number;
  accuracyPct: number;
  matchedCount: number;
  playedCount: number;
  meanOffsetMs: number;
  stdDevMs: number;
  timingThresholds: TimingThresholds;
}

function ratingColor(rating: MatchedHit['rating'] | undefined): string {
  switch (rating) {
    case 'tight':
      return 'text-emerald-400 bg-emerald-500/15 border-emerald-500/40';
    case 'good':
      return 'text-sky-400 bg-sky-500/15 border-sky-500/40';
    case 'early':
      return 'text-amber-400 bg-amber-500/15 border-amber-500/40';
    case 'late':
      return 'text-rose-400 bg-rose-500/15 border-rose-500/40';
    case 'missed':
      return 'text-zinc-400 bg-zinc-800 border-zinc-700';
    case 'extra':
      return 'text-purple-300 bg-purple-500/15 border-purple-500/40';
    default:
      return 'text-zinc-400 bg-zinc-900 border-zinc-800';
  }
}

export function LiveTimingMeter({
  isRunning,
  micEnabled,
  phase,
  barNumber,
  lastHit,
  micLevelRms,
  accuracyPct,
  matchedCount,
  playedCount,
  meanOffsetMs,
  stdDevMs,
  timingThresholds,
}: LiveTimingMeterProps) {
  const phaseBadge =
    phase === 'count_in'
      ? { label: 'COUNT-IN', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' }
      : phase === 'dropout'
        ? { label: 'SILENT DROP-OUT', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
        : phase === 'audible'
          ? { label: 'CLICKS ON', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' }
          : { label: 'READY', cls: 'bg-zinc-800 text-zinc-400 border-zinc-700' };

  const scaleMs = Math.max(
    60,
    timingThresholds.goodMs + 20,
    timingThresholds.maxEarlyMs,
    timingThresholds.maxLateMs
  );
  const displayOffsetMs =
    lastHit?.offsetMs !== null && lastHit?.offsetMs !== undefined
      ? lastHit.offsetMs
      : lastHit?.rating === 'extra' &&
          lastHit.nearestOffsetMs !== null &&
          lastHit.nearestOffsetMs !== undefined
        ? lastHit.nearestOffsetMs
        : null;
  const clampedOffset =
    displayOffsetMs !== null ? Math.max(-scaleMs, Math.min(scaleMs, displayOffsetMs)) : 0;
  // Map [-scaleMs, +scaleMs] ms to [5%, 95%]
  const dotPct = 50 + (clampedOffset / scaleMs) * 45;
  const tightHalfPct = Math.min(45, (timingThresholds.tightMs / scaleMs) * 45);
  const goodHalfPct = Math.min(45, (timingThresholds.goodMs / scaleMs) * 45);

  const micPct = Math.min(100, Math.round(micLevelRms * 600));

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${phaseBadge.cls}`}
          >
            {phaseBadge.label}
          </span>
          {isRunning && (
            <span className="whitespace-nowrap text-xs font-semibold text-zinc-400 tabular-nums">
              {phase === 'count_in' ? `Lead ${barNumber}` : `Bar ${barNumber}`}
            </span>
          )}
        </div>

        {micEnabled && (
          <div className="flex shrink-0 items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-500">Mic</span>
              <div className="h-2 w-14 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${micPct}%` }}
                />
              </div>
            </div>
            <span className="w-9 text-right font-bold text-zinc-200 tabular-nums">
              {matchedCount > 0 ? `${accuracyPct.toFixed(0)}%` : '—'}
            </span>
          </div>
        )}
      </div>

      {micEnabled && (
        <div className="mt-3">
          <div className="flex h-7 items-center justify-center">
            <span
              className={`inline-flex h-6 min-w-36 items-center justify-center whitespace-nowrap rounded-md border px-2.5 text-xs font-bold uppercase tabular-nums ${ratingColor(
                lastHit?.rating
              )}`}
            >
              {lastHit
                ? lastHit.offsetMs !== null
                  ? `${lastHit.rating} ${lastHit.offsetMs > 0 ? '+' : ''}${lastHit.offsetMs.toFixed(1)} ms`
                  : lastHit.rating === 'extra' &&
                      lastHit.nearestOffsetMs !== null &&
                      lastHit.nearestOffsetMs !== undefined
                    ? `extra ${lastHit.nearestOffsetMs > 0 ? '+' : ''}${lastHit.nearestOffsetMs.toFixed(1)} ms`
                    : lastHit.rating
                : 'Listening...'}
            </span>
          </div>

          <div className="relative mt-2 h-4 w-full rounded-full bg-zinc-950 ring-1 ring-zinc-800">
            {/* Good zone */}
            <div
              className="absolute inset-y-0 rounded-full bg-sky-500/15"
              style={{
                left: `${50 - goodHalfPct}%`,
                right: `${50 - goodHalfPct}%`,
              }}
            />
            {/* Tight center zone */}
            <div
              className="absolute inset-y-0 rounded-full bg-emerald-500/25"
              style={{
                left: `${50 - tightHalfPct}%`,
                right: `${50 - tightHalfPct}%`,
              }}
            />
            {/* Center tick */}
            <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-zinc-600" />
            {/* Hit marker */}
            {displayOffsetMs !== null && (
              <div
                className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow ring-2 transition-all duration-75 ${
                  lastHit?.rating === 'extra'
                    ? 'bg-purple-300 ring-purple-400'
                    : 'bg-white ring-emerald-400'
                }`}
                style={{ left: `${dotPct}%` }}
              />
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-500 tabular-nums">
            <span className="whitespace-nowrap">EARLY (−{timingThresholds.maxEarlyMs}ms)</span>
            <span className="text-zinc-600">0</span>
            <span className="whitespace-nowrap">LATE (+{timingThresholds.maxLateMs}ms)</span>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400 tabular-nums">
            <span>
              Mean Bias:{' '}
              <strong className="text-zinc-200">
                {playedCount >= 2
                  ? `${meanOffsetMs > 0 ? '+' : ''}${meanOffsetMs.toFixed(1)} ms`
                  : '—'}
              </strong>
            </span>
            <span>
              Cluster SD:{' '}
              <strong className="text-cyan-300">
                {playedCount >= 2 ? `±${stdDevMs.toFixed(1)} ms` : '—'}
              </strong>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
