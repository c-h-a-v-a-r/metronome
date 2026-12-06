import { Activity, Gauge, Headphones, Mic, MicOff, Sliders, Volume2 } from 'lucide-react';
import { SOUND_PROFILES } from '../audio/synthesizer';
import {
  DIFFICULTY_PRESETS,
  normalizeTimingThresholds,
  type DifficultyPreset,
  type EvaluationGrid,
  type MonitoringMode,
  type PracticeSettings,
  type SoundId,
  type TimingThresholds,
} from '../types';

interface ConfigPageProps {
  settings: PracticeSettings;
  isRunning: boolean;
  targetSpacingSec: number;
  onUpdateSettings: (updater: (prev: PracticeSettings) => PracticeSettings) => void;
  onOpenCalibration: () => void;
}

const PRESET_ORDER: Exclude<DifficultyPreset, 'custom'>[] = [
  'beginner',
  'relaxed',
  'standard',
  'strict',
];

export function ConfigPage({
  settings,
  isRunning,
  targetSpacingSec,
  onUpdateSettings,
  onOpenCalibration,
}: ConfigPageProps) {
  const thresholds = settings.timingThresholds;
  const maxHalfBeatMs = Math.round(Math.max(25, targetSpacingSec * 480));
  const effectiveEarlyMs = Math.min(thresholds.maxEarlyMs, maxHalfBeatMs);
  const effectiveLateMs = Math.min(thresholds.maxLateMs, maxHalfBeatMs);
  const effectiveLatencyMs =
    settings.calibration.roundTripLatencyMs + settings.calibration.manualOffsetMs;
  const bleed = settings.calibration.bleedBySound[settings.soundId];

  const updateThresholds = (patch: Partial<TimingThresholds>) => {
    onUpdateSettings((prev) => {
      const merged = { ...prev.timingThresholds, ...patch };
      // Ensure tight <= good <= early/late limits stay consistent when dragging sliders
      if (patch.tightMs !== undefined && merged.goodMs < patch.tightMs) {
        merged.goodMs = patch.tightMs;
      }
      if (patch.goodMs !== undefined) {
        if (merged.tightMs > patch.goodMs) merged.tightMs = patch.goodMs;
        if (merged.maxEarlyMs < patch.goodMs) merged.maxEarlyMs = patch.goodMs;
        if (merged.maxLateMs < patch.goodMs) merged.maxLateMs = patch.goodMs;
      }
      if (patch.maxEarlyMs !== undefined && merged.goodMs > patch.maxEarlyMs) {
        merged.goodMs = patch.maxEarlyMs;
        if (merged.tightMs > merged.goodMs) merged.tightMs = merged.goodMs;
      }
      if (patch.maxLateMs !== undefined && merged.goodMs > patch.maxLateMs) {
        merged.goodMs = patch.maxLateMs;
        if (merged.tightMs > merged.goodMs) merged.tightMs = merged.goodMs;
      }
      return {
        ...prev,
        difficulty: 'custom',
        timingThresholds: normalizeTimingThresholds(merged, 'custom'),
      };
    });
  };

  const selectPreset = (preset: Exclude<DifficultyPreset, 'custom'>) => {
    const p = DIFFICULTY_PRESETS[preset];
    onUpdateSettings((prev) => ({
      ...prev,
      difficulty: preset,
      timingThresholds: {
        tightMs: p.tightMs,
        goodMs: p.goodMs,
        maxEarlyMs: p.maxEarlyMs,
        maxLateMs: p.maxLateMs,
      },
    }));
  };

  const totalSpan = Math.max(1, thresholds.maxEarlyMs + thresholds.maxLateMs);
  const earlyPct = ((thresholds.maxEarlyMs - thresholds.goodMs) / totalSpan) * 100;
  const goodLeftPct = ((thresholds.goodMs - thresholds.tightMs) / totalSpan) * 100;
  const tightPct = ((thresholds.tightMs * 2) / totalSpan) * 100;
  const goodRightPct = ((thresholds.goodMs - thresholds.tightMs) / totalSpan) * 100;
  const latePct = ((thresholds.maxLateMs - thresholds.goodMs) / totalSpan) * 100;

  return (
    <div className="space-y-3.5">
      {/* Timing Windows & Difficulty */}
      <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-emerald-400" />
            <h2 className="text-xs font-medium tracking-wider text-zinc-300 uppercase">
              Timing Windows (Early / Late ms)
            </h2>
          </div>
          <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400 uppercase">
            {settings.difficulty}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-zinc-400">
          Widen the Early and Late limits so off-beat strums report exact{' '}
          <span className="font-semibold text-zinc-200">ms</span> offsets instead of being tagged
          as <span className="font-semibold text-purple-300">EXTRA</span>.
        </p>

        {/* Presets */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {PRESET_ORDER.map((preset) => {
            const info = DIFFICULTY_PRESETS[preset];
            const active = settings.difficulty === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => selectPreset(preset)}
                className={`rounded-xl px-2.5 py-2 text-left transition ${
                  active
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <div className="text-xs font-bold capitalize">{preset}</div>
                <div
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-zinc-900' : 'text-zinc-500'
                  }`}
                >
                  ±{info.tightMs}/{info.goodMs} · ±{info.maxEarlyMs}ms
                </div>
              </button>
            );
          })}
        </div>

        {/* Visual Band Preview */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
          <div className="mb-1.5 flex justify-between text-[10px] font-semibold text-zinc-400 tabular-nums">
            <span>−{thresholds.maxEarlyMs} ms (Early)</span>
            <span className="text-emerald-400">0 ms</span>
            <span>+{thresholds.maxLateMs} ms (Late)</span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-zinc-900">
            <div style={{ width: `${earlyPct}%` }} className="bg-amber-500/70" title="Early" />
            <div style={{ width: `${goodLeftPct}%` }} className="bg-sky-500/70" title="Good (Early)" />
            <div style={{ width: `${tightPct}%` }} className="bg-emerald-500" title="Tight" />
            <div style={{ width: `${goodRightPct}%` }} className="bg-sky-500/70" title="Good (Late)" />
            <div style={{ width: `${latePct}%` }} className="bg-rose-500/70" title="Late" />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-zinc-400">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Tight ≤ ±{thresholds.tightMs} ms
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-500/80" /> Good ≤ ±{thresholds.goodMs} ms
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500/80" /> Early up to −{thresholds.maxEarlyMs} ms
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500/80" /> Late up to +{thresholds.maxLateMs} ms
            </span>
          </div>
        </div>

        {/* Threshold Sliders */}
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-amber-300">Max Early Window (before beat)</span>
              <span className="font-bold text-white tabular-nums">−{thresholds.maxEarlyMs} ms</span>
            </div>
            <input
              type="range"
              min={40}
              max={450}
              step={5}
              value={thresholds.maxEarlyMs}
              onChange={(e) => updateThresholds({ maxEarlyMs: Number(e.target.value) })}
              aria-label="Max early window milliseconds"
              className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-rose-300">Max Late Window (after beat)</span>
              <span className="font-bold text-white tabular-nums">+{thresholds.maxLateMs} ms</span>
            </div>
            <input
              type="range"
              min={40}
              max={450}
              step={5}
              value={thresholds.maxLateMs}
              onChange={(e) => updateThresholds({ maxLateMs: Number(e.target.value) })}
              aria-label="Max late window milliseconds"
              className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-sky-300">Good Threshold (counts as accurate)</span>
              <span className="font-bold text-white tabular-nums">±{thresholds.goodMs} ms</span>
            </div>
            <input
              type="range"
              min={10}
              max={300}
              step={5}
              value={thresholds.goodMs}
              onChange={(e) => updateThresholds({ goodMs: Number(e.target.value) })}
              aria-label="Good threshold milliseconds"
              className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-emerald-300">Tight Threshold (dead-on center)</span>
              <span className="font-bold text-white tabular-nums">±{thresholds.tightMs} ms</span>
            </div>
            <input
              type="range"
              min={5}
              max={200}
              step={1}
              value={thresholds.tightMs}
              onChange={(e) => updateThresholds({ tightMs: Number(e.target.value) })}
              aria-label="Tight threshold milliseconds"
              className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
            />
          </div>
        </div>

        {(effectiveEarlyMs < thresholds.maxEarlyMs || effectiveLateMs < thresholds.maxLateMs) && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            At {settings.bpm} BPM ({settings.evaluationGrid}), beat spacing limits the active match
            window to −{effectiveEarlyMs} / +{effectiveLateMs} ms so adjacent beats stay separate.
          </p>
        )}
      </section>

      {/* Evaluation Grid & Mic Mode */}
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
            Scoring & Monitoring
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings((prev) => ({ ...prev, micEnabled: !prev.micEnabled }))
            }
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
              settings.micEnabled
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {settings.micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            {settings.micEnabled ? 'Mic Scoring ON' : 'Metronome Only'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings((prev) => ({ ...prev, monitoringMode: 'speaker' as MonitoringMode }))
            }
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
              settings.monitoringMode === 'speaker'
                ? 'bg-zinc-100 text-zinc-950'
                : 'border border-zinc-800 bg-zinc-950/70 text-zinc-400'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            Speaker Mode (DSP)
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings((prev) => ({
                ...prev,
                monitoringMode: 'headphone' as MonitoringMode,
              }))
            }
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
              settings.monitoringMode === 'headphone'
                ? 'bg-zinc-100 text-zinc-950'
                : 'border border-zinc-800 bg-zinc-950/70 text-zinc-400'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            Headphones
          </button>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Evaluation Grid</label>
          <select
            value={settings.evaluationGrid}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                evaluationGrid: e.target.value as EvaluationGrid,
              }))
            }
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-semibold text-zinc-200"
          >
            <option value="beats">Beats (1×)</option>
            <option value="eighths">8th Notes (2×)</option>
            <option value="triplets">Triplets (3×)</option>
            <option value="sixteenths">16th Notes (4×)</option>
          </select>
        </div>
      </section>

      {/* Click Sound & Volume */}
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium tracking-wider text-zinc-400 uppercase">
            Click Sound & Volume
          </span>
          <span className="text-xs font-semibold text-zinc-300 tabular-nums">
            {Math.round(settings.volume * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {(Object.keys(SOUND_PROFILES) as SoundId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onUpdateSettings((prev) => ({ ...prev, soundId: id }))}
              className={`rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
                settings.soundId === id
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300'
              }`}
            >
              {SOUND_PROFILES[id].label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Volume2 className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={settings.volume}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, volume: Number(e.target.value) }))
            }
            aria-label="Click volume"
            className="h-2.5 w-full cursor-pointer rounded-lg bg-zinc-800"
          />
        </div>
      </section>

      {/* Mic Sensitivity & Calibration */}
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-zinc-400 uppercase">
            <Sliders className="h-3.5 w-3.5 text-emerald-400" />
            Mic Sensitivity & Latency
          </span>
          <button
            type="button"
            disabled={isRunning}
            onClick={onOpenCalibration}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
          >
            <Activity className="h-3.5 w-3.5" />
            Auto-Calibrate
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2">
            <span className="block text-[10px] text-zinc-500 uppercase">Total Latency</span>
            <span className="mt-0.5 block text-sm font-bold text-emerald-400 tabular-nums">
              {effectiveLatencyMs.toFixed(1)} ms
            </span>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2">
            <span className="block text-[10px] text-zinc-500 uppercase">Probe SNR</span>
            <span className="mt-0.5 block text-sm font-bold text-zinc-100 tabular-nums">
              {settings.calibration.snrDb > 0 ? `${settings.calibration.snrDb.toFixed(1)} dB` : '—'}
            </span>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2">
            <span className="block text-[10px] text-zinc-500 uppercase">Bleed Peak</span>
            <span className="mt-0.5 block text-sm font-bold text-zinc-100 tabular-nums">
              {bleed ? bleed.peakRms.toFixed(4) : '—'}
            </span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">Onset Sensitivity</span>
            <span className="font-bold text-emerald-400 tabular-nums">
              {settings.sensitivity.toFixed(2)}×
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.05}
            value={settings.sensitivity}
            onChange={(e) =>
              onUpdateSettings((prev) => ({ ...prev, sensitivity: Number(e.target.value) }))
            }
            aria-label="Onset sensitivity"
            className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
          />
          <div className="flex justify-between text-[10px] text-zinc-500">
            <span>Strict (loud amp)</span>
            <span>Sensitive (fingerstyle)</span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">Manual Latency Fine-Tune</span>
            <span className="font-bold text-zinc-200 tabular-nums">
              {settings.calibration.manualOffsetMs > 0 ? '+' : ''}
              {settings.calibration.manualOffsetMs} ms
            </span>
          </div>
          <input
            type="range"
            min={-40}
            max={40}
            step={1}
            value={settings.calibration.manualOffsetMs}
            onChange={(e) =>
              onUpdateSettings((prev) => ({
                ...prev,
                calibration: {
                  ...prev.calibration,
                  manualOffsetMs: Number(e.target.value),
                },
              }))
            }
            aria-label="Manual latency fine-tune"
            className="mt-1 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
          />
        </div>
      </section>
    </div>
  );
}
