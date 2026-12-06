import { Download, Trash2, X } from 'lucide-react';
import { computeSessionSummary } from '../evaluation/stats';
import { exportSessionHitsCsv } from '../storage/db';
import {
  DIFFICULTY_PRESETS,
  normalizeTimingThresholds,
  type ModeStats,
  type PracticeSession,
} from '../types';

interface SessionScorecardProps {
  session: PracticeSession | null;
  onClose: () => void;
  onDeleteSession: (id: string) => void;
}

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ModeCard({
  title,
  stats,
  accentClass,
}: {
  title: string;
  stats: ModeStats;
  accentClass: string;
}) {
  const biasLabel =
    stats.matchedCount === 0
      ? '—'
      : stats.meanOffsetMs < -2
        ? `${stats.meanOffsetMs.toFixed(1)} ms (Rushing)`
        : stats.meanOffsetMs > 2
          ? `+${stats.meanOffsetMs.toFixed(1)} ms (Dragging)`
          : `${stats.meanOffsetMs > 0 ? '+' : ''}${stats.meanOffsetMs.toFixed(1)} ms (Centered)`;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3">
      <div className="flex items-center justify-between">
        <span className={`text-xs font-bold uppercase ${accentClass}`}>{title}</span>
        <span className="text-lg font-extrabold text-white tabular-nums">
          {stats.expectedCount > 0 ? `${stats.accuracyPct.toFixed(1)}%` : '—'}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs text-zinc-400">
        <div className="flex justify-between">
          <span>Tight Hits</span>
          <span className="font-semibold text-zinc-200 tabular-nums">
            {stats.tightCount}/{stats.expectedCount} ({stats.tightPct.toFixed(0)}%)
          </span>
        </div>
        <div className="flex justify-between">
          <span>Bias-Free Cluster</span>
          <span className="font-semibold text-cyan-300 tabular-nums">
            {stats.matchedCount >= 2 ? `${(stats.clusterWithinGoodPct ?? 0).toFixed(0)}%` : '—'}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Mean Bias</span>
          <span className="font-semibold text-zinc-200 tabular-nums">{biasLabel}</span>
        </div>
        <div className="flex justify-between">
          <span>Cluster SD</span>
          <span className="font-semibold text-cyan-300 tabular-nums">
            {stats.matchedCount >= 2 ? `±${stats.stdDevMs.toFixed(1)} ms` : '—'}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Drift / Bar</span>
          <span className="font-semibold text-zinc-200 tabular-nums">
            {stats.matchedCount >= 2
              ? `${stats.driftSlopeMsPerBar > 0 ? '+' : ''}${stats.driftSlopeMsPerBar} ms`
              : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SessionScorecard({ session, onClose, onDeleteSession }: SessionScorecardProps) {
  if (!session) return null;

  const thresholds = normalizeTimingThresholds(session.timingThresholds, session.difficulty);
  const summary =
    session.summary.overall.clusterWithinGoodPct === undefined
      ? computeSessionSummary(session.hits, thresholds.goodMs)
      : session.summary;
  const { overall, audible, dropout } = summary;
  const difficultyLabel =
    session.difficulty === 'custom'
      ? `Custom (±${thresholds.tightMs} / ±${thresholds.goodMs} ms)`
      : (DIFFICULTY_PRESETS[session.difficulty]?.label ?? 'Standard');
  const scoredHits = session.hits.filter((h) => h.offsetMs !== null && h.rating !== 'missed');

  const chartWidth = 360;
  const chartHeight = 140;
  const midY = chartHeight / 2;
  const maxRangeMs = Math.max(80, thresholds.goodMs + 25, thresholds.maxEarlyMs, thresholds.maxLateMs);
  const toY = (ms: number) =>
    midY - (Math.max(-maxRangeMs, Math.min(maxRangeMs, ms)) / maxRangeMs) * (chartHeight / 2 - 12);
  const clusterTopY = toY(overall.meanOffsetMs + overall.stdDevMs);
  const clusterBottomY = toY(overall.meanOffsetMs - overall.stdDevMs);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-xs sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold tracking-wider text-emerald-400 uppercase">
              Session Scorecard
            </span>
            <h2 className="text-xl font-extrabold text-white">
              {session.bpm} BPM · {session.meterLabel} ({session.barsOn} ON / {session.barsOff} OFF)
            </h2>
            <p className="text-xs text-zinc-400">
              {new Date(session.createdAt).toLocaleString()} · {Math.round(session.durationSec)}s ·{' '}
              {difficultyLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3">
            <span className="block text-[10px] font-bold text-emerald-300 uppercase">
              Tick Accuracy
            </span>
            <span className="mt-0.5 block text-xl font-extrabold text-white tabular-nums">
              {overall.accuracyPct.toFixed(1)}%
            </span>
          </div>
          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-3">
            <span className="block text-[10px] font-bold text-cyan-300 uppercase">
              Bias-Free Cluster
            </span>
            <span className="mt-0.5 block text-xl font-extrabold text-white tabular-nums">
              {overall.matchedCount >= 2
                ? `${(overall.clusterWithinGoodPct ?? 0).toFixed(1)}%`
                : '—'}
            </span>
            <span className="block text-[10px] text-cyan-200/70">
              ±{thresholds.goodMs} ms of mean
            </span>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
            <span className="block text-[10px] font-bold text-zinc-400 uppercase">Mean Bias</span>
            <span className="mt-0.5 block text-xl font-extrabold text-white tabular-nums">
              {overall.meanOffsetMs > 0 ? '+' : ''}
              {overall.meanOffsetMs.toFixed(1)}
              <span className="text-xs font-normal text-zinc-400"> ms</span>
            </span>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
            <span className="block text-[10px] font-bold text-cyan-300 uppercase">Cluster SD</span>
            <span className="mt-0.5 block text-xl font-extrabold text-white tabular-nums">
              {overall.matchedCount >= 2 ? `±${overall.stdDevMs.toFixed(1)}` : '—'}
              {overall.matchedCount >= 2 && (
                <span className="text-xs font-normal text-zinc-400"> ms</span>
              )}
            </span>
            {overall.matchedCount >= 2 && (
              <span className="block text-[10px] text-zinc-400 tabular-nums">
                MAD ±{(overall.madFromMeanMs ?? 0).toFixed(1)} ms
              </span>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <ModeCard title="Audible Bars" stats={audible} accentClass="text-emerald-400" />
          <ModeCard title="Silent Drop-Out" stats={dropout} accentClass="text-amber-400" />
        </div>

        {/* SVG Timing Offset Scatter Plot */}
        <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-zinc-400">
            <span>Timing Drift (− Early / + Late)</span>
            <div className="flex items-center gap-2">
              <span className="text-cyan-300">Cyan = Mean ± SD</span>
              <span className="text-amber-400">Amber = Drop-Out</span>
            </div>
          </div>
          {scoredHits.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              No matched guitar hits recorded in this session.
            </div>
          ) : (
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="w-full overflow-visible">
              {/* Tight band */}
              <rect
                x={0}
                y={toY(thresholds.tightMs)}
                width={chartWidth}
                height={toY(-thresholds.tightMs) - toY(thresholds.tightMs)}
                fill="#10b981"
                opacity={0.12}
              />
              {/* Mean bias +-1 SD cluster band */}
              {overall.matchedCount >= 2 && (
                <>
                  <rect
                    x={0}
                    y={clusterTopY}
                    width={chartWidth}
                    height={Math.max(2, clusterBottomY - clusterTopY)}
                    fill="#22d3ee"
                    opacity={0.12}
                  />
                  <line
                    x1={0}
                    y1={toY(overall.meanOffsetMs)}
                    x2={chartWidth}
                    y2={toY(overall.meanOffsetMs)}
                    stroke="#22d3ee"
                    strokeDasharray="4 2"
                    strokeWidth={1.2}
                  />
                </>
              )}
              {/* Center zero line */}
              <line
                x1={0}
                y1={midY}
                x2={chartWidth}
                y2={midY}
                stroke="#52525b"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              {/* Drop-out columns & hit dots */}
              {scoredHits.map((hit, i) => {
                const x =
                  scoredHits.length === 1
                    ? chartWidth / 2
                    : 12 + (i / (scoredHits.length - 1)) * (chartWidth - 24);
                const y = toY(hit.offsetMs ?? 0);
                const color =
                  hit.rating === 'tight'
                    ? '#34d399'
                    : hit.rating === 'good'
                      ? '#38bdf8'
                      : hit.rating === 'early'
                        ? '#fbbf24'
                        : '#fb7185';
                return (
                  <g key={hit.id}>
                    {hit.phase === 'dropout' && (
                      <rect
                        x={x - 4}
                        y={4}
                        width={8}
                        height={chartHeight - 8}
                        fill="#f59e0b"
                        opacity={0.12}
                      />
                    )}
                    <circle cx={x} cy={y} r={3.5} fill={color} />
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="rounded-lg bg-emerald-500/15 px-2 py-1 text-emerald-300">
            Tight: {overall.tightCount}
          </span>
          <span className="rounded-lg bg-sky-500/15 px-2 py-1 text-sky-300">
            Good: {overall.goodCount}
          </span>
          <span className="rounded-lg bg-amber-500/15 px-2 py-1 text-amber-300">
            Early: {overall.earlyCount}
          </span>
          <span className="rounded-lg bg-rose-500/15 px-2 py-1 text-rose-300">
            Late: {overall.lateCount}
          </span>
          <span className="rounded-lg bg-zinc-800 px-2 py-1 text-zinc-300">
            Missed: {overall.missedCount}
          </span>
          <span className="rounded-lg bg-purple-500/15 px-2 py-1 text-purple-300">
            Extra: {overall.extraCount}
          </span>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() =>
              downloadText(
                `pulsecheck-hits-${session.id}.csv`,
                exportSessionHitsCsv(session),
                'text/csv'
              )
            }
            className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-200"
          >
            <Download className="h-4 w-4" />
            Export Hits CSV
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteSession(session.id);
              onClose();
            }}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-300"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
