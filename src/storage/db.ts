import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PracticeSession, PracticeSettings } from '../types';

const DB_NAME = 'pulsecheck-metronome-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'default-settings';

interface MetronomeDBSchema extends DBSchema {
  sessions: {
    key: string;
    value: PracticeSession;
    indexes: { 'by-createdAt': number };
  };
  settings: {
    key: string;
    value: PracticeSettings;
  };
}

let dbPromise: Promise<IDBPDatabase<MetronomeDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<MetronomeDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<MetronomeDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('sessions')) {
          const store = db.createObjectStore('sessions', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }
  return dbPromise;
}

export function resetDbCacheForTests(): void {
  dbPromise = null;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const alreadyPersisted = await navigator.storage.persisted();
    if (alreadyPersisted) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function loadSettings(): Promise<PracticeSettings | null> {
  const db = await getDb();
  return (await db.get('settings', SETTINGS_KEY)) ?? null;
}

export async function saveSettings(settings: PracticeSettings): Promise<void> {
  const db = await getDb();
  await db.put('settings', settings, SETTINGS_KEY);
}

export async function saveSession(session: PracticeSession): Promise<void> {
  const db = await getDb();
  await db.put('sessions', session);
  void requestPersistentStorage();
}

export async function listSessions(): Promise<PracticeSession[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('sessions', 'by-createdAt');
  return all.reverse();
}

export async function deleteSession(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('sessions', id);
}

export async function clearAllSessions(): Promise<void> {
  const db = await getDb();
  await db.clear('sessions');
}

export function exportSessionsJson(sessions: PracticeSession[]): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      sessions,
    },
    null,
    2
  );
}

export function parseImportedSessionsJson(rawJson: string): PracticeSession[] {
  const parsed: unknown = JSON.parse(rawJson);
  const candidateList: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as { sessions?: unknown }).sessions)
      ? (parsed as { sessions: unknown[] }).sessions
      : [];

  const valid: PracticeSession[] = [];
  for (const item of candidateList) {
    if (
      typeof item === 'object' &&
      item !== null &&
      typeof (item as PracticeSession).id === 'string' &&
      typeof (item as PracticeSession).createdAt === 'number' &&
      typeof (item as PracticeSession).bpm === 'number' &&
      typeof (item as PracticeSession).summary === 'object' &&
      Array.isArray((item as PracticeSession).hits)
    ) {
      valid.push(item as PracticeSession);
    }
  }
  return valid;
}

export async function importSessionsJson(rawJson: string): Promise<number> {
  const sessions = parseImportedSessionsJson(rawJson);
  const db = await getDb();
  const tx = db.transaction('sessions', 'readwrite');
  for (const session of sessions) {
    await tx.store.put(session);
  }
  await tx.done;
  return sessions.length;
}

function escapeCsvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSessionsCsv(sessions: PracticeSession[]): string {
  const headers = [
    'session_id',
    'date_iso',
    'bpm',
    'meter',
    'sound',
    'eval_grid',
    'difficulty',
    'mode',
    'bars_on',
    'bars_off',
    'duration_sec',
    'overall_accuracy_pct',
    'overall_tight_pct',
    'overall_mean_offset_ms',
    'overall_jitter_sd_ms',
    'audible_accuracy_pct',
    'audible_mean_offset_ms',
    'dropout_accuracy_pct',
    'dropout_mean_offset_ms',
    'dropout_jitter_sd_ms',
  ];

  const rows = sessions.map((s) => [
    s.id,
    new Date(s.createdAt).toISOString(),
    s.bpm,
    s.meterLabel,
    s.soundId,
    s.evaluationGrid,
    s.difficulty,
    s.monitoringMode,
    s.barsOn,
    s.barsOff,
    Math.round(s.durationSec * 10) / 10,
    s.summary.overall.accuracyPct,
    s.summary.overall.tightPct,
    s.summary.overall.meanOffsetMs,
    s.summary.overall.stdDevMs,
    s.summary.audible.accuracyPct,
    s.summary.audible.meanOffsetMs,
    s.summary.dropout.accuracyPct,
    s.summary.dropout.meanOffsetMs,
    s.summary.dropout.stdDevMs,
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\n');
}

export function exportSessionHitsCsv(session: PracticeSession): string {
  const headers = ['hit_id', 'bar_index', 'beat_index', 'sub_index', 'phase', 'offset_ms', 'rating'];
  const rows = session.hits.map((h) => [
    h.id,
    h.barIndex + 1,
    h.beatIndex + 1,
    h.subIndex + 1,
    h.phase,
    h.offsetMs,
    h.rating,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\n');
}
