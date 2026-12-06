import { useState } from 'react';
import { Activity, Sliders, X } from 'lucide-react';
import { runAutoCalibration, type CalibrationProgress } from '../audio/calibration';
import type { MicPipeline } from '../audio/mic-pipeline';
import type { CalibrationProfile, MonitoringMode, SoundId } from '../types';

interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
  ensureAudioContext: () => AudioContext;
  micPipeline: MicPipeline;
  soundId: SoundId;
  volume: number;
  monitoringMode: MonitoringMode;
  calibration: CalibrationProfile;
  sensitivity: number;
  onUpdateCalibration: (profile: CalibrationProfile) => void;
  onUpdateSensitivity: (sensitivity: number) => void;
}

export function CalibrationModal({
  open,
  onClose,
  ensureAudioContext,
  micPipeline,
  soundId,
  volume,
  monitoringMode,
  calibration,
  sensitivity,
  onUpdateCalibration,
  onUpdateSensitivity,
}: CalibrationModalProps) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<CalibrationProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleRunCalibration = async () => {
    setRunning(true);
    setError(null);
    try {
      const ctx = ensureAudioContext();
      const updated = await runAutoCalibration({
        ctx,
        mic: micPipeline,
        soundId,
        volume,
        monitoringMode,
        existingProfile: calibration,
        onProgress: setProgress,
      });
      onUpdateCalibration(updated);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access failed. Ensure HTTPS and mic permission are granted.'
      );
    } finally {
      setRunning(false);
    }
  };

  const bleed = calibration.bleedBySound[soundId];
  const effectiveLatency = calibration.roundTripLatencyMs + calibration.manualOffsetMs;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-xs sm:items-center">
      <div className="w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">Latency & Bleed Calibration</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          Place your phone where you practice and keep the room quiet. The wizard measures room
          noise, hardware round-trip delay, and speaker click bleed for{' '}
          <span className="font-semibold text-zinc-200">{soundId}</span>.
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
            <span className="block text-[10px] text-zinc-500 uppercase">Total Latency</span>
            <span className="mt-0.5 block text-lg font-bold text-emerald-400 tabular-nums">
              {effectiveLatency.toFixed(1)} ms
            </span>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
            <span className="block text-[10px] text-zinc-500 uppercase">Probe SNR</span>
            <span className="mt-0.5 block text-lg font-bold text-zinc-100 tabular-nums">
              {calibration.snrDb > 0 ? `${calibration.snrDb.toFixed(1)} dB` : '—'}
            </span>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
            <span className="block text-[10px] text-zinc-500 uppercase">Bleed Peak</span>
            <span className="mt-0.5 block text-lg font-bold text-zinc-100 tabular-nums">
              {bleed ? bleed.peakRms.toFixed(4) : '—'}
            </span>
          </div>
        </div>

        {progress && (
          <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-200">{progress.message}</span>
              <span className="font-bold text-emerald-400 tabular-nums">
                {progress.progressPct}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${progress.progressPct}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-4 space-y-3 border-t border-zinc-800 pt-4">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-zinc-300">
                <Sliders className="h-3.5 w-3.5 text-zinc-400" />
                Onset Sensitivity
              </span>
              <span className="font-bold text-emerald-400 tabular-nums">
                {sensitivity.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.05}
              value={sensitivity}
              onChange={(e) => onUpdateSensitivity(Number(e.target.value))}
              className="mt-1.5 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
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
                {calibration.manualOffsetMs > 0 ? '+' : ''}
                {calibration.manualOffsetMs} ms
              </span>
            </div>
            <input
              type="range"
              min={-40}
              max={40}
              step={1}
              value={calibration.manualOffsetMs}
              onChange={(e) =>
                onUpdateCalibration({
                  ...calibration,
                  manualOffsetMs: Number(e.target.value),
                })
              }
              className="mt-1.5 h-2 w-full cursor-pointer rounded-lg bg-zinc-800"
            />
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={handleRunCalibration}
            disabled={running}
            className="flex-1 rounded-2xl bg-emerald-500 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {running ? 'Calibrating...' : 'Run 5s Auto-Calibration'}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded-2xl border border-zinc-700 px-4 py-3 text-sm font-semibold text-zinc-200"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
