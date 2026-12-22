import { DatabaseSync } from 'node:sqlite';
import type { LiveSession, Region, Resolution, Settings } from '../shared/types.ts';
import { DEFAULT_SETTINGS } from '../shared/types.ts';
import { DB_FILE, ensureDirs } from './config.ts';

ensureDirs();

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL,
  key_id TEXT,
  region TEXT NOT NULL DEFAULT 'cn',
  scene TEXT NOT NULL,
  scene_name TEXT NOT NULL,
  prompt TEXT NOT NULL,
  resolution TEXT NOT NULL,
  rtmp_urls TEXT NOT NULL DEFAULT '[]',
  demo INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'created',
  created_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  duration_sec REAL,
  billed_seconds REAL,
  credits_cost INTEGER,
  close_reason TEXT,
  live_duration_sec REAL,
  trace_id TEXT
);
CREATE INDEX IF NOT EXISTS sessions_created_idx ON sessions(created_at DESC);

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
`);

export interface SessionRow {
  id: string;
  live_id: string;
  key_id: string | null;
  region: Region;
  scene: string;
  scene_name: string;
  prompt: string;
  resolution: Resolution;
  rtmp_urls: string;
  demo: number;
  status: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  duration_sec: number | null;
  billed_seconds: number | null;
  credits_cost: number | null;
  close_reason: string | null;
  live_duration_sec: number | null;
  trace_id: string | null;
}

function rowToSession(r: SessionRow): LiveSession {
  let rtmpUrls: string[] = [];
  try {
    const parsed = JSON.parse(r.rtmp_urls);
    if (Array.isArray(parsed)) rtmpUrls = parsed;
  } catch {
    /* ignore */
  }
  return {
    id: r.id,
    liveId: r.live_id,
    scene: r.scene as LiveSession['scene'],
    sceneName: r.scene_name,
    prompt: r.prompt,
    resolution: r.resolution,
    rtmpUrls,
    demo: !!r.demo,
    status: r.status,
    createdAt: r.created_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSec: r.duration_sec,
    billedSeconds: r.billed_seconds,
    creditsCost: r.credits_cost,
    closeReason: r.close_reason,
    liveDurationSec: r.live_duration_sec,
    traceId: r.trace_id,
  };
}

export function insertSession(s: LiveSession, keyId: string | null, region: Region): void {
  db.prepare(
    `INSERT INTO sessions (id, live_id, key_id, region, scene, scene_name, prompt, resolution, rtmp_urls, demo, status,
      created_at, started_at, ended_at, duration_sec, billed_seconds, credits_cost, close_reason, live_duration_sec, trace_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    s.id,
    s.liveId,
    keyId,
    region,
    s.scene,
    s.sceneName,
    s.prompt,
    s.resolution,
    JSON.stringify(s.rtmpUrls ?? []),
    s.demo ? 1 : 0,
    s.status,
    s.createdAt,
    s.startedAt,
    s.endedAt,
    s.durationSec,
    s.billedSeconds,
    s.creditsCost,
    s.closeReason,
    s.liveDurationSec,
    s.traceId,
  );
}

export function updateSession(id: string, patch: Partial<LiveSession>): LiveSession | null {
  const current = getSession(id);
  if (!current) return null;
  const next: LiveSession = { ...current, ...patch };
  db.prepare(
    `UPDATE sessions SET live_id=?, scene=?, scene_name=?, prompt=?, resolution=?, rtmp_urls=?, status=?,
      created_at=?, started_at=?, ended_at=?, duration_sec=?, billed_seconds=?, credits_cost=?, close_reason=?,
      live_duration_sec=?, trace_id=? WHERE id=?`,
  ).run(
    next.liveId,
    next.scene,
    next.sceneName,
    next.prompt,
    next.resolution,
    JSON.stringify(next.rtmpUrls ?? []),
    next.status,
    next.createdAt,
    next.startedAt,
    next.endedAt,
    next.durationSec,
    next.billedSeconds,
    next.creditsCost,
    next.closeReason,
    next.liveDurationSec,
    next.traceId,
    id,
  );
  return next;
}

export function getSession(id: string): LiveSession | null {
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
  return row ? rowToSession(row) : null;
}

export function getSessionRow(id: string): SessionRow | undefined {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
}

export function listSessions(limit = 100): LiveSession[] {
  const rows = db.prepare('SELECT * FROM sessions ORDER BY created_at DESC LIMIT ?').all(limit) as unknown as SessionRow[];
  return rows.map(rowToSession);
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const current = getSettings();
  const next = { ...current, ...patch };
  db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(
    'settings',
    JSON.stringify(next),
  );
  return next;
}

export function getSettings(): Settings {
  const row = db.prepare('SELECT v FROM kv WHERE k = ?').get('settings') as { v: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(row.v) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
