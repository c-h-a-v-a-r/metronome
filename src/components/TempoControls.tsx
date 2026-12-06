import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { clampBpm, computeTapTempoBpm, MAX_BPM, MIN_BPM } from '../audio/scheduler';

interface TempoControlsProps {
  bpm: number;
  onChangeBpm: (bpm: number) => void;
  beatUnit: 2 | 4 | 8 | 16;
}

export function TempoControls({ bpm, onChangeBpm, beatUnit }: TempoControlsProps) {
  const [tapTimestamps, setTapTimestamps] = useState<number[]>([]);
  const [editing, setEditing] = useState(false);
  const [draftBpm, setDraftBpm] = useState(String(bpm));

  const handleTap = () => {
    const now = performance.now();
    const next = [...tapTimestamps, now];
    const { bpm: tappedBpm, activeTaps } = computeTapTempoBpm(next);
    setTapTimestamps(activeTaps);
    if (tappedBpm !== null) {
      onChangeBpm(tappedBpm);
    }
  };

  const commitDraft = () => {
    const parsed = Number.parseInt(draftBpm, 10);
    if (!Number.isNaN(parsed)) {
      onChangeBpm(clampBpm(parsed));
    }
    setEditing(false);
  };

  const unitLabel =
    beatUnit === 4 ? '♩' : beatUnit === 8 ? '♪ (♩ ref)' : beatUnit === 2 ? '𝅗𝅥' : '♬';

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
            Tempo · {unitLabel}
          </span>
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitDraft();
              }}
              className="mt-1 flex items-center gap-2"
            >
              <input
                type="number"
                min={MIN_BPM}
                max={MAX_BPM}
                value={draftBpm}
                onChange={(e) => setDraftBpm(e.target.value)}
                onBlur={commitDraft}
                autoFocus
                className="w-28 rounded-xl border border-emerald-500 bg-zinc-950 px-3 py-1.5 text-3xl font-bold text-white outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftBpm(String(bpm));
                setEditing(true);
              }}
              className="mt-0.5 flex items-baseline gap-1.5 text-left"
              title="Tap to enter BPM directly"
            >
              <span className="text-5xl font-extrabold tracking-tight text-white tabular-nums">
                {bpm}
              </span>
              <span className="text-sm font-semibold text-zinc-400">BPM</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleTap}
          className="flex min-h-14 min-w-28 flex-col items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 font-semibold text-emerald-300 transition active:scale-95 active:bg-emerald-500/30"
        >
          <span className="text-sm font-bold tracking-wide uppercase">Tap Tempo</span>
          <span className="text-[11px] text-emerald-400/80">
            {tapTimestamps.length >= 2
              ? `${tapTimestamps.length} taps avg`
              : 'Tap 2–8×'}
          </span>
        </button>
      </div>

      <div className="mt-4">
        <input
          type="range"
          min={MIN_BPM}
          max={MAX_BPM}
          value={bpm}
          onChange={(e) => onChangeBpm(Number(e.target.value))}
          aria-label="BPM Slider"
          className="h-3 w-full cursor-pointer rounded-lg bg-zinc-800"
        />
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {[-5, -1, 1, 5].map((delta) => (
          <button
            key={delta}
            type="button"
            onClick={() => onChangeBpm(clampBpm(bpm + delta))}
            className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/70 text-sm font-semibold text-zinc-200 transition active:scale-95 active:bg-zinc-800"
          >
            {delta < 0 ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {Math.abs(delta)}
          </button>
        ))}
      </div>
    </section>
  );
}
