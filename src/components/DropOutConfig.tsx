import { Mic, MicOff, Settings2, Volume2 } from 'lucide-react';
import { SOUND_PROFILES } from '../audio/synthesizer';
import type {
  DifficultyPreset,
  DropOutConfig,
  EvaluationGrid,
  MonitoringMode,
  SoundId,
  TimingThresholds,
} from '../types';

interface DropOutConfigProps {
  dropOut: DropOutConfig;
  soundId: SoundId;
  volume: number;
  micEnabled: boolean;
  monitoringMode: MonitoringMode;
  evaluationGrid: EvaluationGrid;
  difficulty: DifficultyPreset;
  timingThresholds: TimingThresholds;
  onChangeDropOut: (dropOut: DropOutConfig) => void;
  onChangeVolume: (volume: number) => void;
  onToggleMic: (enabled: boolean) => void;
  onOpenConfig: () => void;
}

export function DropOutConfigPanel({
  dropOut,
  soundId,
  volume,
  micEnabled,
  monitoringMode,
  evaluationGrid,
  difficulty,
  timingThresholds,
  onChangeDropOut,
  onChangeVolume,
  onToggleMic,
  onOpenConfig,
}: DropOutConfigProps) {
  return (
    <section className="space-y-3.5 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
      <div>
        <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
          Practice Cycle & Drop-Out
        </span>
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5">
            <span className="block text-[11px] text-zinc-400">Count-In</span>
            <div className="mt-1.5 flex gap-1">
              {([0, 1, 2] as const).map((bars) => (
                <button
                  key={bars}
                  type="button"
                  onClick={() => onChangeDropOut({ ...dropOut, countInBars: bars })}
                  className={`flex-1 rounded-lg py-1 text-xs font-bold ${
                    dropOut.countInBars === bars
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-300'
                  }`}
                >
                  {bars}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5">
            <span className="block text-[11px] text-zinc-400">Bars ON</span>
            <div className="mt-1.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() =>
                  onChangeDropOut({ ...dropOut, barsOn: Math.max(1, dropOut.barsOn - 1) })
                }
                className="h-7 w-7 rounded-lg bg-zinc-900 text-sm font-bold text-zinc-200"
              >
                -
              </button>
              <span className="text-sm font-bold text-white tabular-nums">{dropOut.barsOn}</span>
              <button
                type="button"
                onClick={() =>
                  onChangeDropOut({ ...dropOut, barsOn: Math.min(8, dropOut.barsOn + 1) })
                }
                className="h-7 w-7 rounded-lg bg-zinc-900 text-sm font-bold text-zinc-200"
              >
                +
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5">
            <span className="block text-[11px] text-zinc-400">Bars OFF</span>
            <div className="mt-1.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() =>
                  onChangeDropOut({ ...dropOut, barsOff: Math.max(0, dropOut.barsOff - 1) })
                }
                className="h-7 w-7 rounded-lg bg-zinc-900 text-sm font-bold text-zinc-200"
              >
                -
              </button>
              <span className="text-sm font-bold text-amber-300 tabular-nums">
                {dropOut.barsOff === 0 ? 'OFF' : dropOut.barsOff}
              </span>
              <button
                type="button"
                onClick={() =>
                  onChangeDropOut({ ...dropOut, barsOff: Math.min(8, dropOut.barsOff + 1) })
                }
                className="h-7 w-7 rounded-lg bg-zinc-900 text-sm font-bold text-zinc-200"
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2.5 border-t border-zinc-800/80 pt-3">
        <div className="flex items-center gap-3">
          <Volume2 className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onChangeVolume(Number(e.target.value))}
            aria-label="Click volume"
            className="h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
          />
          <span className="w-9 text-right text-xs font-semibold text-zinc-300 tabular-nums">
            {Math.round(volume * 100)}%
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onToggleMic(!micEnabled)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
              micEnabled
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            {micEnabled ? 'Mic Scoring ON' : 'Metronome Only'}
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="capitalize">{difficulty}</span>
            <span className="text-zinc-500">·</span>
            <span className="tabular-nums text-zinc-400">
              −{timingThresholds.maxEarlyMs}/+{timingThresholds.maxLateMs} ms
            </span>
            <span className="text-zinc-500">·</span>
            <span className="text-zinc-400">
              {SOUND_PROFILES[soundId].label.split(' ')[0]} ·{' '}
              {monitoringMode === 'speaker' ? 'Speaker' : 'Headphones'} · {evaluationGrid}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
