import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Play, Settings2, Sliders, Square } from 'lucide-react';
import { MicPipeline } from './audio/mic-pipeline';
import {
  beatDurationSeconds,
  evaluationGridDivisions,
  MetronomeScheduler,
} from './audio/scheduler';
import { ScreenWakeLock } from './audio/wake-lock';
import { AccentGrid, buildDefaultAccents } from './components/AccentGrid';
import { CalibrationModal } from './components/CalibrationModal';
import { ConfigPage } from './components/ConfigPage';
import { DropOutConfigPanel } from './components/DropOutConfig';
import { LiveTimingMeter } from './components/LiveTimingMeter';
import { SessionHistory } from './components/SessionHistory';
import { SessionScorecard } from './components/SessionScorecard';
import { TempoControls } from './components/TempoControls';
import { BeatMatcher } from './evaluation/beat-matcher';
import { computeSessionSummary } from './evaluation/stats';
import {
  clearAllSessions,
  deleteSession,
  importSessionsJson,
  listSessions,
  loadSettings,
  saveSession,
  saveSettings,
} from './storage/db';
import {
  DIFFICULTY_PRESETS,
  normalizeTimingThresholds,
  type BarPhase,
  type MatchedHit,
  type PracticeSession,
  type PracticeSettings,
  type ScheduledBeatEvent,
} from './types';

const DEFAULT_SETTINGS: PracticeSettings = {
  bpm: 100,
  meter: {
    beatsPerBar: 4,
    beatUnit: 4,
    accents: buildDefaultAccents(4, 4),
    clickSubdivision: 1,
  },
  soundId: 'ping',
  volume: 0.85,
  dropOut: {
    countInBars: 1,
    barsOn: 2,
    barsOff: 2,
  },
  evaluationGrid: 'beats',
  difficulty: 'standard',
  timingThresholds: {
    tightMs: DIFFICULTY_PRESETS.standard.tightMs,
    goodMs: DIFFICULTY_PRESETS.standard.goodMs,
    maxEarlyMs: DIFFICULTY_PRESETS.standard.maxEarlyMs,
    maxLateMs: DIFFICULTY_PRESETS.standard.maxLateMs,
  },
  monitoringMode: 'speaker',
  micEnabled: true,
  sensitivity: 1.0,
  calibration: {
    roundTripLatencyMs: 80,
    manualOffsetMs: 0,
    noiseFloorRms: 0.002,
    snrDb: 0,
    bleedBySound: {},
    calibratedAt: 0,
  },
};

export function App() {
  const [settings, setSettings] = useState<PracticeSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [activeBeatIndex, setActiveBeatIndex] = useState<number | null>(null);
  const [activePhase, setActivePhase] = useState<BarPhase>('idle');
  const [activeBarNumber, setActiveBarNumber] = useState(1);
  const [lastHit, setLastHit] = useState<MatchedHit | null>(null);
  const [micLevelRms, setMicLevelRms] = useState(0);
  const [liveStats, setLiveStats] = useState({
    pct: 0,
    count: 0,
    matchedCount: 0,
    meanOffsetMs: 0,
    stdDevMs: 0,
  });
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'practice' | 'config'>('practice');
  const [selectedScorecard, setSelectedScorecard] = useState<PracticeSession | null>(null);
  const [micError, setMicError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const schedulerRef = useRef<MetronomeScheduler | null>(null);
  const micPipelineRef = useRef<MicPipeline | null>(null);
  const wakeLockRef = useRef<ScreenWakeLock | null>(null);
  const matcherRef = useRef<BeatMatcher>(
    new BeatMatcher(DEFAULT_SETTINGS.timingThresholds, 0.5)
  );
  const visualQueueRef = useRef<ScheduledBeatEvent[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const sessionStartTimeRef = useRef<number>(0);

  // Load persisted settings & session history on mount
  useEffect(() => {
    void Promise.all([loadSettings(), listSessions()]).then(([saved, history]) => {
      if (saved) {
        const difficulty = saved.difficulty ?? 'standard';
        setSettings({
          ...DEFAULT_SETTINGS,
          ...saved,
          difficulty,
          timingThresholds: normalizeTimingThresholds(saved.timingThresholds, difficulty),
        });
      }
      setSessions(history);
      setSettingsLoaded(true);
    });
  }, []);

  // Persist settings on change after initial load
  useEffect(() => {
    if (!settingsLoaded) return;
    void saveSettings(settings);
  }, [settings, settingsLoaded]);

  // Sync live parameters to running scheduler / mic pipeline / matcher
  useEffect(() => {
    const s = settings;
    schedulerRef.current?.updateConfig({
      bpm: s.bpm,
      meter: s.meter,
      soundId: s.soundId,
      volume: s.volume,
      dropOut: s.dropOut,
      evaluationGrid: s.evaluationGrid,
    });
    const beatDur = beatDurationSeconds(s.bpm, s.meter.beatUnit);
    const evalDiv = evaluationGridDivisions(s.evaluationGrid);
    matcherRef.current.setTimingThresholds(s.timingThresholds);
    matcherRef.current.setTargetSpacingSec(beatDur / evalDiv);

    if (micPipelineRef.current?.isActive()) {
      micPipelineRef.current.applyPracticeConfig({
        calibration: s.calibration,
        sensitivity: s.sensitivity,
        monitoringMode: s.monitoringMode,
        soundId: s.soundId,
      });
    }
  }, [settings]);

  const ensureAudioContext = useCallback(() => {
    if (!schedulerRef.current) {
      schedulerRef.current = new MetronomeScheduler({
        onBeatScheduled: (ev) => {
          visualQueueRef.current.push(ev);
          if (ev.audibleClick && micPipelineRef.current?.isActive()) {
            const totalLatencySec =
              (settingsRef.current.calibration.roundTripLatencyMs +
                settingsRef.current.calibration.manualOffsetMs) /
              1000;
            micPipelineRef.current.scheduleClickBleed(
              ev.time,
              ev.clickDurationSec,
              Math.max(0, totalLatencySec)
            );
          }
        },
        onTargetScheduled: (target) => {
          matcherRef.current.addTarget(target);
        },
      });
    }
    return schedulerRef.current.ensureContext();
  }, []);

  if (!micPipelineRef.current) {
    micPipelineRef.current = new MicPipeline();
  }
  if (!wakeLockRef.current) {
    wakeLockRef.current = new ScreenWakeLock();
  }

  const refreshLiveAccuracy = useCallback(() => {
    const hits = matcherRef.current.getHits();
    const summary = computeSessionSummary(hits, settingsRef.current.timingThresholds.goodMs);
    setLiveStats({
      pct: summary.overall.accuracyPct,
      count: summary.overall.expectedCount,
      matchedCount: summary.overall.matchedCount,
      meanOffsetMs: summary.overall.meanOffsetMs,
      stdDevMs: summary.overall.stdDevMs,
    });
  }, []);

  const stopPractice = useCallback(async () => {
    const scheduler = schedulerRef.current;
    const stopAudioTime = scheduler?.getCurrentTime() ?? 0;
    const wasMicActive = micPipelineRef.current?.isActive() ?? false;

    scheduler?.stop();
    micPipelineRef.current?.setMode('idle');
    void wakeLockRef.current?.release();

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    setIsRunning(false);
    setActiveBeatIndex(null);
    setActivePhase('idle');
    visualQueueRef.current = [];

    if (wasMicActive && settingsRef.current.micEnabled) {
      const totalLatencySec =
        (settingsRef.current.calibration.roundTripLatencyMs +
          settingsRef.current.calibration.manualOffsetMs) /
        1000;
      const hits = matcherRef.current.finalize(stopAudioTime - Math.max(0, totalLatencySec));
      const summary = computeSessionSummary(hits, settingsRef.current.timingThresholds.goodMs);

      if (summary.overall.expectedCount >= 4) {
        const s = settingsRef.current;
        const session: PracticeSession = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: Date.now(),
          durationSec: Math.max(1, stopAudioTime - sessionStartTimeRef.current),
          bpm: s.bpm,
          meterLabel: `${s.meter.beatsPerBar}/${s.meter.beatUnit}`,
          soundId: s.soundId,
          evaluationGrid: s.evaluationGrid,
          difficulty: s.difficulty,
          timingThresholds: s.timingThresholds,
          monitoringMode: s.monitoringMode,
          barsOn: s.dropOut.barsOn,
          barsOff: s.dropOut.barsOff,
          calibratedLatencyMs: s.calibration.roundTripLatencyMs + s.calibration.manualOffsetMs,
          summary,
          hits,
        };
        await saveSession(session);
        const updated = await listSessions();
        setSessions(updated);
        setSelectedScorecard(session);
      }
    }
  }, []);

  const startPractice = useCallback(async () => {
    setMicError(null);
    const s = settingsRef.current;
    const ctx = ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const beatDur = beatDurationSeconds(s.bpm, s.meter.beatUnit);
    const evalDiv = evaluationGridDivisions(s.evaluationGrid);
    matcherRef.current = new BeatMatcher(s.timingThresholds, beatDur / evalDiv);
    visualQueueRef.current = [];
    setLastHit(null);
    setLiveStats({ pct: 0, count: 0, matchedCount: 0, meanOffsetMs: 0, stdDevMs: 0 });

    if (s.micEnabled) {
      try {
        const mic = micPipelineRef.current!;
        mic.setCallbacks({
          onLevel: (rms) => setMicLevelRms(rms),
          onOnset: (onset) => {
            if (matcherRef.current.isBeforeEvaluationWindow(onset.correctedTime)) {
              return;
            }
            const hit = matcherRef.current.processOnset(onset);
            setLastHit(hit);
            refreshLiveAccuracy();
          },
        });
        await mic.init(ctx, s.monitoringMode, s.soundId);
        mic.applyPracticeConfig({
          calibration: s.calibration,
          sensitivity: s.sensitivity,
          monitoringMode: s.monitoringMode,
          soundId: s.soundId,
        });
        mic.setMode('practice');
      } catch (err) {
        setMicError(
          err instanceof Error
            ? `Mic disabled: ${err.message}`
            : 'Mic permission denied — running metronome only.'
        );
      }
    }

    const startTime = await schedulerRef.current!.start({
      bpm: s.bpm,
      meter: s.meter,
      soundId: s.soundId,
      volume: s.volume,
      dropOut: s.dropOut,
      evaluationGrid: s.evaluationGrid,
    });
    sessionStartTimeRef.current = startTime;
    matcherRef.current.setEvaluationStartTime(
      startTime + s.dropOut.countInBars * s.meter.beatsPerBar * beatDur
    );
    setIsRunning(true);
    void wakeLockRef.current?.acquire();

    const loop = () => {
      const sched = schedulerRef.current;
      if (!sched || !sched.isRunning()) return;
      const now = sched.getCurrentTime();

      // Advance visual beat indicator synced to AudioContext.currentTime
      const q = visualQueueRef.current;
      let latestBeat: ScheduledBeatEvent | null = null;
      while (q.length > 0 && q[0].time <= now) {
        const ev = q.shift()!;
        if (ev.subIndex === 0) {
          latestBeat = ev;
        }
      }
      if (latestBeat) {
        setActiveBeatIndex(latestBeat.beatIndex);
        setActivePhase(latestBeat.phase);
        setActiveBarNumber(
          latestBeat.barIndex < 0
            ? Math.abs(latestBeat.barIndex)
            : latestBeat.barIndex + 1
        );
      }

      // Sweep missed beats in real time (allow 80 ms for the detector's 55 ms sustain window + worklet latency)
      if (settingsRef.current.micEnabled) {
        const totalLatencySec =
          (settingsRef.current.calibration.roundTripLatencyMs +
            settingsRef.current.calibration.manualOffsetMs) /
          1000;
        const missed = matcherRef.current.sweepExpiredTargets(
          now - Math.max(0, totalLatencySec) - 0.08
        );
        if (missed.length > 0) {
          refreshLiveAccuracy();
        }
      }

      rafIdRef.current = requestAnimationFrame(loop);
    };

    rafIdRef.current = requestAnimationFrame(loop);
  }, [ensureAudioContext, refreshLiveAccuracy]);

  useEffect(() => {
    return () => {
      schedulerRef.current?.dispose();
      micPipelineRef.current?.stop();
      void wakeLockRef.current?.release();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const handleDeleteSession = async (id: string) => {
    await deleteSession(id);
    setSelectedScorecard((prev) => (prev?.id === id ? null : prev));
    setSessions(await listSessions());
  };

  const handleImportJson = async (rawJson: string) => {
    await importSessionsJson(rawJson);
    setSessions(await listSessions());
  };

  const handleClearAll = async () => {
    await clearAllSessions();
    setSessions([]);
  };

  const totalLatencyMs =
    settings.calibration.roundTripLatencyMs + settings.calibration.manualOffsetMs;
  const targetSpacingSec =
    beatDurationSeconds(settings.bpm, settings.meter.beatUnit) /
    evaluationGridDivisions(settings.evaluationGrid);

  return (
    <div className="min-h-screen bg-zinc-950 pb-28 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-lg px-4 pt-3 pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white">
                PulseCheck <span className="text-emerald-400">Guitar</span>
              </h1>
              <p className="text-[11px] text-zinc-400">
                Latency: {totalLatencyMs.toFixed(1)} ms{' '}
                {settings.calibration.calibratedAt === 0 ? '(Default — Run Calibrate)' : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setCalibrationOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-emerald-500/50 disabled:opacity-40"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Calibrate
            </button>
          </div>

          <nav
            aria-label="Main sections"
            className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1"
          >
            <button
              type="button"
              onClick={() => setActiveTab('practice')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                activeTab === 'practice'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              Practice
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('config')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                activeTab === 'config'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Config
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-3.5 px-4 pt-4">
        {micError && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {micError}
          </div>
        )}

        {activeTab === 'config' ? (
          <ConfigPage
            settings={settings}
            isRunning={isRunning}
            targetSpacingSec={targetSpacingSec}
            onUpdateSettings={setSettings}
            onOpenCalibration={() => setCalibrationOpen(true)}
          />
        ) : (
          <>
            <LiveTimingMeter
              isRunning={isRunning}
              micEnabled={settings.micEnabled}
              phase={activePhase}
              barNumber={activeBarNumber}
              lastHit={lastHit}
              micLevelRms={micLevelRms}
              accuracyPct={liveStats.pct}
              matchedCount={liveStats.count}
              playedCount={liveStats.matchedCount}
              meanOffsetMs={liveStats.meanOffsetMs}
              stdDevMs={liveStats.stdDevMs}
              timingThresholds={settings.timingThresholds}
            />

            <AccentGrid
              meter={settings.meter}
              activeBeatIndex={activeBeatIndex}
              activePhase={activePhase}
              onChangeMeter={(meter) => setSettings((prev) => ({ ...prev, meter }))}
            />

            <TempoControls
              bpm={settings.bpm}
              beatUnit={settings.meter.beatUnit}
              onChangeBpm={(bpm) => setSettings((prev) => ({ ...prev, bpm }))}
            />

            <DropOutConfigPanel
              dropOut={settings.dropOut}
              soundId={settings.soundId}
              volume={settings.volume}
              micEnabled={settings.micEnabled}
              monitoringMode={settings.monitoringMode}
              evaluationGrid={settings.evaluationGrid}
              difficulty={settings.difficulty}
              timingThresholds={settings.timingThresholds}
              onChangeDropOut={(dropOut) => setSettings((prev) => ({ ...prev, dropOut }))}
              onChangeVolume={(volume) => setSettings((prev) => ({ ...prev, volume }))}
              onToggleMic={(micEnabled) => setSettings((prev) => ({ ...prev, micEnabled }))}
              onOpenConfig={() => setActiveTab('config')}
            />

            <SessionHistory
              sessions={sessions}
              onSelectSession={setSelectedScorecard}
              onDeleteSession={handleDeleteSession}
              onImportJson={handleImportJson}
              onClearAll={handleClearAll}
            />
          </>
        )}
      </main>

      {/* Sticky mobile transport footer */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800/80 bg-zinc-950/95 p-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (isRunning) {
                void stopPractice();
              } else {
                void startPractice();
              }
            }}
            className={`flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-extrabold tracking-wide transition active:scale-[0.99] ${
              isRunning
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
            }`}
          >
            {isRunning ? (
              <>
                <Square className="h-5 w-5 fill-current" />
                STOP SESSION
              </>
            ) : (
              <>
                <Play className="h-5 w-5 fill-current" />
                START PRACTICE
              </>
            )}
          </button>
        </div>
      </div>

      <CalibrationModal
        open={calibrationOpen}
        onClose={() => setCalibrationOpen(false)}
        ensureAudioContext={ensureAudioContext}
        micPipeline={micPipelineRef.current}
        soundId={settings.soundId}
        volume={settings.volume}
        monitoringMode={settings.monitoringMode}
        calibration={settings.calibration}
        sensitivity={settings.sensitivity}
        onUpdateCalibration={(calibration) =>
          setSettings((prev) => ({ ...prev, calibration }))
        }
        onUpdateSensitivity={(sensitivity) =>
          setSettings((prev) => ({ ...prev, sensitivity }))
        }
      />

      <SessionScorecard
        session={selectedScorecard}
        onClose={() => setSelectedScorecard(null)}
        onDeleteSession={(id) => void handleDeleteSession(id)}
      />
    </div>
  );
}

export default App;
