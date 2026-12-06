export type BeatAccent = 'high' | 'normal' | 'subdivision' | 'mute';

export type SoundId = 'ping' | 'bell' | 'woodblock' | 'rimshot';

export type EvaluationGrid = 'beats' | 'eighths' | 'triplets' | 'sixteenths';

export type DifficultyPreset = 'beginner' | 'relaxed' | 'standard' | 'strict' | 'custom';

export type MonitoringMode = 'speaker' | 'headphone';

export type BarPhase = 'idle' | 'count_in' | 'audible' | 'dropout';

export type HitRating = 'tight' | 'good' | 'early' | 'late' | 'missed' | 'extra';

export interface MeterConfig {
  beatsPerBar: number;
  beatUnit: 2 | 4 | 8 | 16;
  accents: BeatAccent[];
  /** Click subdivision per beat: 1 = none, 2 = eighths, 3 = triplets, 4 = sixteenths */
  clickSubdivision: 1 | 2 | 3 | 4;
}

export interface DropOutConfig {
  countInBars: 0 | 1 | 2;
  barsOn: number;
  barsOff: number;
}

export interface TimingThresholds {
  tightMs: number;
  goodMs: number;
  maxEarlyMs: number;
  maxLateMs: number;
}

export interface DifficultyThresholds extends TimingThresholds {
  label: string;
}

export const DIFFICULTY_PRESETS: Record<DifficultyPreset, DifficultyThresholds> = {
  beginner: {
    label: 'Beginner (±50 / ±110 ms, 350 ms)',
    tightMs: 50,
    goodMs: 110,
    maxEarlyMs: 350,
    maxLateMs: 350,
  },
  relaxed: {
    label: 'Relaxed (±30 / ±60 ms, 250 ms)',
    tightMs: 30,
    goodMs: 60,
    maxEarlyMs: 250,
    maxLateMs: 250,
  },
  standard: {
    label: 'Standard (±20 / ±45 ms, 180 ms)',
    tightMs: 20,
    goodMs: 45,
    maxEarlyMs: 180,
    maxLateMs: 180,
  },
  strict: {
    label: 'Strict (±12 / ±25 ms, 120 ms)',
    tightMs: 12,
    goodMs: 25,
    maxEarlyMs: 120,
    maxLateMs: 120,
  },
  custom: {
    label: 'Custom',
    tightMs: 30,
    goodMs: 75,
    maxEarlyMs: 250,
    maxLateMs: 250,
  },
};

export function normalizeTimingThresholds(
  thresholds?: Partial<TimingThresholds>,
  fallbackPreset: DifficultyPreset = 'standard'
): TimingThresholds {
  const base = DIFFICULTY_PRESETS[fallbackPreset] ?? DIFFICULTY_PRESETS.standard;
  const tightMs = Math.min(200, Math.max(5, Math.round(thresholds?.tightMs ?? base.tightMs)));
  const goodMs = Math.min(300, Math.max(tightMs, Math.round(thresholds?.goodMs ?? base.goodMs)));
  const maxEarlyMs = Math.min(450, Math.max(goodMs, Math.round(thresholds?.maxEarlyMs ?? base.maxEarlyMs)));
  const maxLateMs = Math.min(450, Math.max(goodMs, Math.round(thresholds?.maxLateMs ?? base.maxLateMs)));
  return { tightMs, goodMs, maxEarlyMs, maxLateMs };
}

export interface BleedProfile {
  /** Residual RMS peak after filter graph during calibration click */
  peakRms: number;
  /** Residual RMS 40 ms after click onset */
  sustain40msRms: number;
}

export interface CalibrationProfile {
  roundTripLatencyMs: number;
  manualOffsetMs: number;
  noiseFloorRms: number;
  snrDb: number;
  bleedBySound: Partial<Record<SoundId, BleedProfile>>;
  calibratedAt: number;
}

export interface PracticeSettings {
  bpm: number;
  meter: MeterConfig;
  soundId: SoundId;
  volume: number;
  dropOut: DropOutConfig;
  evaluationGrid: EvaluationGrid;
  difficulty: DifficultyPreset;
  timingThresholds: TimingThresholds;
  monitoringMode: MonitoringMode;
  micEnabled: boolean;
  sensitivity: number; // 0.5 .. 2.5 multiplier (1.0 default)
  calibration: CalibrationProfile;
}

export interface ScheduledBeatEvent {
  id: number;
  time: number; // AudioContext.currentTime
  barIndex: number; // 0-based across session (count-in uses negative indices)
  beatIndex: number; // 0-based within bar
  subIndex: number; // 0-based within beat
  phase: Exclude<BarPhase, 'idle'>;
  accent: BeatAccent;
  audibleClick: boolean;
  clickDurationSec: number;
}

export interface EvaluationTarget {
  id: number;
  targetTime: number; // AudioContext.currentTime
  barIndex: number;
  beatIndex: number;
  subIndex: number;
  phase: 'audible' | 'dropout';
}

export interface DetectedOnset {
  rawTime: number;
  correctedTime: number;
  peakRms: number;
  sustainRms: number;
}

export interface MatchedHit {
  id: number;
  targetId: number | null;
  barIndex: number;
  beatIndex: number;
  subIndex: number;
  phase: 'audible' | 'dropout';
  targetTime: number | null;
  onsetTime: number | null;
  offsetMs: number | null; // negative = early (rushing), positive = late (dragging)
  nearestOffsetMs?: number | null;
  rating: HitRating;
}

export interface ModeStats {
  expectedCount: number;
  matchedCount: number;
  tightCount: number;
  goodCount: number;
  earlyCount: number;
  lateCount: number;
  missedCount: number;
  extraCount: number;
  accuracyPct: number;
  tightPct: number;
  meanOffsetMs: number;
  stdDevMs: number;
  madFromMeanMs?: number;
  clusterWithinGoodPct?: number;
  driftSlopeMsPerBar: number;
}

export interface SessionSummary {
  overall: ModeStats;
  audible: ModeStats;
  dropout: ModeStats;
}

export interface PracticeSession {
  id: string;
  createdAt: number;
  durationSec: number;
  bpm: number;
  meterLabel: string;
  soundId: SoundId;
  evaluationGrid: EvaluationGrid;
  difficulty: DifficultyPreset;
  timingThresholds?: TimingThresholds;
  monitoringMode: MonitoringMode;
  barsOn: number;
  barsOff: number;
  calibratedLatencyMs: number;
  summary: SessionSummary;
  hits: MatchedHit[];
}
