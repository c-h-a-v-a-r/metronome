import { useRef } from 'react';
import { CalendarClock, Download, History, Trash2, Upload } from 'lucide-react';
import { exportSessionsCsv, exportSessionsJson } from '../storage/db';
import type { PracticeSession } from '../types';

interface SessionHistoryProps {
  sessions: PracticeSession[];
  onSelectSession: (session: PracticeSession) => void;
  onDeleteSession: (id: string) => Promise<void>;
  onImportJson: (rawJson: string) => Promise<void>;
  onClearAll: () => Promise<void>;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatSessionDateTime(createdAt: number): string {
  const date = new Date(createdAt);
  const datePart = date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const timePart = date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} · ${timePart}`;
}

export function SessionHistory({
  sessions,
  onSelectSession,
  onDeleteSession,
  onImportJson,
  onClearAll,
}: SessionHistoryProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
            Practice History ({sessions.length})
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={sessions.length === 0}
            onClick={() =>
              triggerDownload(
                `pulsecheck-backup-${new Date().toISOString().slice(0, 10)}.json`,
                exportSessionsJson(sessions),
                'application/json'
              )
            }
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-300 disabled:opacity-40"
          >
            <Download className="h-3 w-3" />
            JSON
          </button>
          <button
            type="button"
            disabled={sessions.length === 0}
            onClick={() =>
              triggerDownload(
                `pulsecheck-sessions-${new Date().toISOString().slice(0, 10)}.csv`,
                exportSessionsCsv(sessions),
                'text/csv'
              )
            }
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-300 disabled:opacity-40"
          >
            <Download className="h-3 w-3" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-300"
          >
            <Upload className="h-3 w-3" />
            Import
          </button>
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearAll()}
              className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
              Clear All
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((txt) => onImportJson(txt));
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {sessions.length === 0 ? (
        <p className="mt-3 text-xs text-zinc-500">
          Complete a practice session with Mic Scoring ON (≥ 4 beats) to save your first
          timing scorecard.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {sessions.map((s) => {
            const timestampLabel = formatSessionDateTime(s.createdAt);
            return (
              <div
                key={s.id}
                className="flex items-center gap-2 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950/70 transition hover:border-zinc-700"
              >
                <button
                  type="button"
                  onClick={() => onSelectSession(s)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2.5 text-left"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-white">
                      {s.bpm} BPM · {s.meterLabel}{' '}
                      <span className="text-xs font-normal text-zinc-400">
                        ({s.barsOn} ON / {s.barsOff} OFF)
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs text-zinc-300 tabular-nums">
                      <CalendarClock className="h-3 w-3 shrink-0 text-zinc-400" />
                      <span>{timestampLabel}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-extrabold text-emerald-400 tabular-nums">
                      {s.summary.overall.accuracyPct.toFixed(0)}%
                    </div>
                    <div className="text-[11px] text-cyan-300 tabular-nums">
                      SD ±{s.summary.overall.stdDevMs.toFixed(1)} ms
                    </div>
                    <div className="text-[10px] text-zinc-400 tabular-nums">
                      bias {s.summary.overall.meanOffsetMs > 0 ? '+' : ''}
                      {s.summary.overall.meanOffsetMs.toFixed(1)} ms
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteSession(s.id)}
                  aria-label={`Delete session from ${timestampLabel}`}
                  title="Delete record"
                  className="mr-2 shrink-0 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2 text-rose-300 transition hover:border-rose-500/50 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
