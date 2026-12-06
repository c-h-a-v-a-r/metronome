import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PracticeSession } from '../types';
import {
  clearAllSessions,
  deleteSession,
  exportSessionHitsCsv,
  exportSessionsCsv,
  exportSessionsJson,
  importSessionsJson,
  listSessions,
  resetDbCacheForTests,
  saveSession,
} from './db';

const sampleSession: PracticeSession = {
  id: 'sess-1',
  createdAt: 1733300000000,
  durationSec: 24.5,
  bpm: 110,
  meterLabel: '4/4',
  soundId: 'woodblock',
  evaluationGrid: 'beats',
  difficulty: 'standard',
  monitoringMode: 'speaker',
  barsOn: 2,
  barsOff: 2,
  calibratedLatencyMs: 72.4,
  summary: {
    overall: {
      expectedCount: 8,
      matchedCount: 8,
      tightCount: 6,
      goodCount: 2,
      earlyCount: 0,
      lateCount: 0,
      missedCount: 0,
      extraCount: 0,
      accuracyPct: 100,
      tightPct: 75,
      meanOffsetMs: 4.5,
      stdDevMs: 12.1,
      driftSlopeMsPerBar: 1.2,
    },
    audible: {
      expectedCount: 4,
      matchedCount: 4,
      tightCount: 4,
      goodCount: 0,
      earlyCount: 0,
      lateCount: 0,
      missedCount: 0,
      extraCount: 0,
      accuracyPct: 100,
      tightPct: 100,
      meanOffsetMs: 2.0,
      stdDevMs: 8.0,
      driftSlopeMsPerBar: 0.5,
    },
    dropout: {
      expectedCount: 4,
      matchedCount: 4,
      tightCount: 2,
      goodCount: 2,
      earlyCount: 0,
      lateCount: 0,
      missedCount: 0,
      extraCount: 0,
      accuracyPct: 100,
      tightPct: 50,
      meanOffsetMs: 7.0,
      stdDevMs: 15.2,
      driftSlopeMsPerBar: 2.0,
    },
  },
  hits: [
    {
      id: 1,
      targetId: 1,
      barIndex: 0,
      beatIndex: 0,
      subIndex: 0,
      phase: 'audible',
      targetTime: 1.0,
      onsetTime: 1.005,
      offsetMs: 5,
      rating: 'tight',
    },
  ],
};

describe('storage/db', () => {
  beforeEach(async () => {
    resetDbCacheForTests();
    await clearAllSessions();
  });

  it('saves, lists, exports JSON/CSV, and imports backups', async () => {
    await saveSession(sampleSession);
    const loaded = await listSessions();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('sess-1');

    const json = exportSessionsJson(loaded);
    await clearAllSessions();
    expect(await listSessions()).toHaveLength(0);

    const importedCount = await importSessionsJson(json);
    expect(importedCount).toBe(1);
    expect(await listSessions()).toHaveLength(1);

    const summaryCsv = exportSessionsCsv(loaded);
    expect(summaryCsv).toContain('session_id,date_iso,bpm');
    expect(summaryCsv).toContain('sess-1');
    expect(summaryCsv).toContain('woodblock');

    const hitsCsv = exportSessionHitsCsv(sampleSession);
    expect(hitsCsv).toContain('hit_id,bar_index,beat_index');
    expect(hitsCsv).toContain('1,1,1,1,audible,5,tight');

    await saveSession({ ...sampleSession, id: 'sess-2', createdAt: 1733300010000 });
    expect(await listSessions()).toHaveLength(2);
    await deleteSession('sess-1');
    const remaining = await listSessions();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('sess-2');
  });
});
