import type { BarPhase, BeatAccent, MeterConfig } from '../types';

interface AccentGridProps {
  meter: MeterConfig;
  activeBeatIndex: number | null;
  activePhase: BarPhase;
  onChangeMeter: (meter: MeterConfig) => void;
}

const METER_PRESETS: Array<{ label: string; beatsPerBar: number; beatUnit: 2 | 4 | 8 | 16 }> = [
  { label: '4/4', beatsPerBar: 4, beatUnit: 4 },
  { label: '3/4', beatsPerBar: 3, beatUnit: 4 },
  { label: '6/8', beatsPerBar: 6, beatUnit: 8 },
  { label: '5/4', beatsPerBar: 5, beatUnit: 4 },
  { label: '7/8', beatsPerBar: 7, beatUnit: 8 },
  { label: '12/8', beatsPerBar: 12, beatUnit: 8 },
];

const ACCENT_ORDER: BeatAccent[] = ['high', 'normal', 'subdivision', 'mute'];

function nextAccent(current: BeatAccent): BeatAccent {
  const idx = ACCENT_ORDER.indexOf(current);
  return ACCENT_ORDER[(idx + 1) % ACCENT_ORDER.length];
}

export function buildDefaultAccents(beatsPerBar: number, beatUnit: 2 | 4 | 8 | 16): BeatAccent[] {
  return Array.from({ length: beatsPerBar }, (_, i) => {
    if (i === 0) return 'high';
    if (beatUnit === 8 && beatsPerBar % 3 === 0 && i % 3 === 0) return 'normal';
    if (beatUnit === 8 && beatsPerBar % 3 === 0) return 'subdivision';
    return 'normal';
  });
}

function accentBadgeStyle(accent: BeatAccent, isActive: boolean, isDropout: boolean): string {
  const activeRing = isActive
    ? isDropout
      ? 'ring-2 ring-amber-400 scale-[1.03]'
      : 'ring-2 ring-emerald-400 scale-[1.03]'
    : '';

  switch (accent) {
    case 'high':
      return `border-emerald-500/70 bg-emerald-500/25 text-emerald-200 ${activeRing}`;
    case 'normal':
      return `border-zinc-700 bg-zinc-800/90 text-zinc-100 ${activeRing}`;
    case 'subdivision':
      return `border-zinc-800 bg-zinc-900/90 text-zinc-400 ${activeRing}`;
    case 'mute':
      return `border-zinc-800/60 bg-zinc-950/60 text-zinc-600 line-through ${activeRing}`;
  }
}

export function AccentGrid({
  meter,
  activeBeatIndex,
  activePhase,
  onChangeMeter,
}: AccentGridProps) {
  const selectPreset = (beatsPerBar: number, beatUnit: 2 | 4 | 8 | 16) => {
    onChangeMeter({
      ...meter,
      beatsPerBar,
      beatUnit,
      accents: buildDefaultAccents(beatsPerBar, beatUnit),
    });
  };

  const adjustBeats = (delta: number) => {
    const nextBeats = Math.min(16, Math.max(1, meter.beatsPerBar + delta));
    const nextAccents = Array.from(
      { length: nextBeats },
      (_, i) => meter.accents[i] ?? (i === 0 ? 'high' : 'normal')
    );
    onChangeMeter({
      ...meter,
      beatsPerBar: nextBeats,
      accents: nextAccents,
    });
  };

  const cycleBeat = (idx: number) => {
    const next = [...meter.accents];
    next[idx] = nextAccent(next[idx] ?? 'normal');
    onChangeMeter({ ...meter, accents: next });
  };

  const isDropout = activePhase === 'dropout';

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
          Time Signature & Accents
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => adjustBeats(-1)}
            className="h-7 w-7 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-300"
          >
            -
          </button>
          <span className="min-w-11 text-center text-sm font-bold text-white tabular-nums">
            {meter.beatsPerBar}/{meter.beatUnit}
          </span>
          <button
            type="button"
            onClick={() => adjustBeats(1)}
            className="h-7 w-7 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold text-zinc-300"
          >
            +
          </button>
          <select
            aria-label="Beat unit"
            value={meter.beatUnit}
            onChange={(e) =>
              onChangeMeter({
                ...meter,
                beatUnit: Number(e.target.value) as 2 | 4 | 8 | 16,
              })
            }
            className="h-7 rounded-lg border border-zinc-800 bg-zinc-950 px-1.5 text-xs text-zinc-300"
          >
            <option value={2}>/2</option>
            <option value={4}>/4</option>
            <option value={8}>/8</option>
            <option value={16}>/16</option>
          </select>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {METER_PRESETS.map((p) => {
          const selected = p.beatsPerBar === meter.beatsPerBar && p.beatUnit === meter.beatUnit;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => selectPreset(p.beatsPerBar, p.beatUnit)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                selected
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
        {meter.accents.map((accent, idx) => {
          const isActive = activeBeatIndex === idx;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => cycleBeat(idx)}
              className={`flex min-h-14 flex-col items-center justify-center rounded-xl border p-1.5 transition ${accentBadgeStyle(
                accent,
                isActive,
                isDropout
              )}`}
            >
              <span className="text-sm font-bold tabular-nums">{idx + 1}</span>
              <span className="text-[10px] uppercase opacity-80">
                {accent === 'high'
                  ? 'Accent'
                  : accent === 'normal'
                    ? 'Normal'
                    : accent === 'subdivision'
                      ? 'Sub'
                      : 'Mute'}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-3">
        <span className="text-xs text-zinc-400">Click Subdivision</span>
        <div className="flex gap-1.5">
          {([1, 2, 3, 4] as const).map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => onChangeMeter({ ...meter, clickSubdivision: sub })}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                meter.clickSubdivision === sub
                  ? 'bg-zinc-200 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-950 text-zinc-400'
              }`}
            >
              {sub}×
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
