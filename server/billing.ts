import type { LiveSession, Region, Resolution } from '../shared/types.ts';
import { getSession, getSessionRow, updateSession } from './db.ts';
import { getSecret } from './secrets.ts';
import { queryViduLive } from './vidu.ts';

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function unixToIso(v: unknown): string | null {
  const n = toNumber(v);
  if (n === null || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

/**
 * 从 Vidu 查询会话状态与账单，回写到本地记录。
 * 成功结束直播后调用；也可由用户在历史页手动触发。
 */
export async function syncSessionBilling(sessionId: string): Promise<LiveSession | null> {
  const session = getSession(sessionId);
  if (!session) return null;
  if (session.demo) return session;

  const row = getSessionRow(sessionId);
  const secret = row?.key_id ? getSecret(row.key_id) : null;
  if (!secret || !row) return session;

  try {
    const data = await queryViduLive(secret.region as Region, secret.key, session.liveId);
    const live = data.live ?? {};
    const billed = toNumber(live.billed_seconds);
    const credits = toNumber(live.credits_cost);
    const startIso = unixToIso(live.start_time);
    const endIso = unixToIso(live.end_time);
    const now = new Date().toISOString();
    const patch: Partial<LiveSession> = {
      status: typeof live.status === 'string' ? live.status : session.status,
      billedSeconds: billed ?? session.billedSeconds,
      creditsCost: credits !== null ? Math.round(credits) : session.creditsCost,
      closeReason: typeof live.close_reason === 'string' && live.close_reason ? live.close_reason : session.closeReason,
      traceId: typeof live.trace_id === 'string' && live.trace_id ? live.trace_id : session.traceId,
    };
    const liveDuration = toNumber(live.live_duration);
    if (liveDuration !== null) patch.liveDurationSec = liveDuration;
    if (startIso) patch.startedAt = startIso;
    if (endIso) {
      patch.endedAt = endIso;
    } else if (live.status === 'ended' && !session.endedAt) {
      patch.endedAt = now;
    }
    if (billed !== null) {
      patch.durationSec = billed;
    } else if (patch.startedAt && patch.endedAt) {
      patch.durationSec = Math.max(0, Math.round((new Date(patch.endedAt).getTime() - new Date(patch.startedAt).getTime()) / 1000));
    }
    return updateSession(sessionId, patch);
  } catch {
    // 查询失败时保留本地已有数据，不阻塞前端
    return session;
  }
}
