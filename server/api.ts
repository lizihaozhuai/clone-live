import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { SCENES, sceneById, type SceneId } from '../shared/scenes.ts';
import {
  DEFAULT_SETTINGS,
  LIMITS,
  MODEL,
  RESOLUTIONS,
  VERSION,
  type CreateLiveResponse,
  type KeyInfo,
  type LiveConfig,
  type LiveSession,
  type Region,
  type Resolution,
  type Settings,
} from '../shared/types.ts';
import {
  buildLiveCreateBody,
  isValidApiKeyFormat,
  normalizeApiKey,
  normalizeRtmpUrls,
  validateLiveConfig,
} from '../shared/validate.ts';
import { syncSessionBilling } from './billing.ts';
import { DATA_DIR } from './config.ts';
import { getSession, getSettings, insertSession, listSessions, saveSettings } from './db.ts';
import { registerLive } from './liveProxy.ts';
import { addSecret, getSecret, listSecrets, removeSecret, toKeyInfo, updateSecret } from './secrets.ts';
import { createViduLive, describeViduError, verifyKey, wsOrigin } from './vidu.ts';

export const api = new Hono();

function bad(c: any, error: string, extra: Record<string, unknown> = {}, status = 400) {
  return c.json({ error, ...extra }, status);
}

function allKeyInfos(): KeyInfo[] {
  return listSecrets().map(toKeyInfo);
}

function activeKeyInfo(settings: Settings): KeyInfo | null {
  const keys = listSecrets();
  if (keys.length === 0) return null;
  const hit = settings.activeKeyId ? keys.find((k) => k.id === settings.activeKeyId) : null;
  return toKeyInfo(hit ?? keys[0]);
}

function normalizeRegion(v: unknown): Region {
  return v === 'global' ? 'global' : 'cn';
}

/* ------------------------------ health ------------------------------ */

api.get('/health', (c) => c.json({ ok: true, version: VERSION }));

/* ----------------------------- bootstrap ---------------------------- */

api.get('/bootstrap', (c) => {
  const settings = getSettings();
  return c.json({
    version: VERSION,
    keys: allKeyInfos(),
    activeKey: activeKeyInfo(settings),
    settings,
    dataDir: DATA_DIR,
    hasAliRtcSdkUrl: true,
    limits: {
      promptBytes: LIMITS.promptBytes,
      minBalance: LIMITS.minBalance,
      creditsPerSecond: LIMITS.creditsPerSecond,
      cnyPerCredit: LIMITS.cnyPerCredit,
      maxRtmpUrls: LIMITS.maxRtmpUrls,
    },
    scenes: SCENES,
  });
});

/* -------------------------------- keys ------------------------------ */

api.post('/keys', async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { key?: string; region?: string; label?: string }
    | null;
  if (!body) return bad(c, '请求体不是合法 JSON');
  const key = normalizeApiKey(body.key ?? '');
  if (!isValidApiKeyFormat(key)) return bad(c, 'API Key 格式不正确：应以 vda_ 开头');
  const region = normalizeRegion(body.region);
  try {
    const { account } = await verifyKey(region, key);
    const secret = addSecret({ label: body.label ?? '', region, key, account });
    const settings = getSettings();
    if (!settings.activeKeyId) saveSettings({ activeKeyId: secret.id, demoMode: false });
    else saveSettings({ demoMode: false });
    return c.json({ key: toKeyInfo(secret) });
  } catch (err) {
    const d = describeViduError(err);
    return bad(c, `验证失败：${d.message}`, { hint: d.hint, traceId: d.traceId, upstreamStatus: d.status }, 400);
  }
});

api.post('/keys/:id/verify', async (c) => {
  const secret = getSecret(c.req.param('id'));
  if (!secret) return bad(c, 'Key 不存在', {}, 404);
  try {
    const { account } = await verifyKey(secret.region, secret.key);
    const updated = updateSecret(secret.id, { account, verifiedAt: new Date().toISOString() })!;
    return c.json({ key: toKeyInfo(updated) });
  } catch (err) {
    const d = describeViduError(err);
    return bad(c, `验证失败：${d.message}`, { hint: d.hint, traceId: d.traceId, upstreamStatus: d.status }, 400);
  }
});

api.post('/keys/:id/activate', (c) => {
  const secret = getSecret(c.req.param('id'));
  if (!secret) return bad(c, 'Key 不存在', {}, 404);
  const settings = saveSettings({ activeKeyId: secret.id, demoMode: false });
  return c.json({ settings, activeKey: activeKeyInfo(settings) });
});

api.delete('/keys/:id', (c) => {
  const id = c.req.param('id');
  if (!removeSecret(id)) return bad(c, 'Key 不存在', {}, 404);
  const settings = getSettings();
  if (settings.activeKeyId === id) {
    const next = listSecrets()[0]?.id ?? null;
    saveSettings({ activeKeyId: next });
  }
  return c.json({ ok: true });
});

/* ------------------------------ settings ---------------------------- */

api.put('/settings', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Partial<Settings> | null;
  if (!body) return bad(c, '请求体不是合法 JSON');
  const patch: Partial<Settings> = {};
  if (typeof body.demoMode === 'boolean') patch.demoMode = body.demoMode;
  if (body.activeKeyId === null || typeof body.activeKeyId === 'string') patch.activeKeyId = body.activeKeyId;
  const settings = saveSettings(patch);
  return c.json({ settings, defaultSettings: DEFAULT_SETTINGS });
});

/* ------------------------------- live ------------------------------- */

function parseLiveConfig(body: Record<string, unknown>): { config: LiveConfig; errors: string[] } {
  const scene = String(body.scene ?? '');
  const resolution = String(body.resolution ?? '720p') as Resolution;
  const config: LiveConfig = {
    scene: scene as SceneId,
    prompt: typeof body.prompt === 'string' ? body.prompt : '',
    image: typeof body.image === 'string' ? body.image : '',
    resolution: RESOLUTIONS.includes(resolution) ? resolution : ('720p' as Resolution),
    rtmpUrls: normalizeRtmpUrls(body.rtmpUrls as string[] | string | undefined),
  };
  const issues = validateLiveConfig(config);
  return { config, errors: issues.filter((i) => i.level === 'error').map((i) => i.message) };
}

/** 创建真实直播会话：服务端持有 API Key，向 Vidu 创建 S3 实时编辑流 */
api.post('/live/sessions', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad(c, '请求体不是合法 JSON');

  const settings = getSettings();
  const active = activeKeyInfo(settings);
  if (!active) return bad(c, '还没有可用的 API Key，请先填写 Vidu API Key');

  const { config, errors } = parseLiveConfig(body);
  if (errors.length > 0) return bad(c, errors[0], { errors });
  if (!RESOLUTIONS.includes(config.resolution)) return bad(c, '实时版仅支持 720p / 1080p');

  const secret = getSecret(active.id)!;
  const payload = buildLiveCreateBody(config);

  try {
    const data = await createViduLive(secret.region, secret.key, payload);
    const live = data.live;
    if (!live || typeof live.id !== 'string' || !live.id) {
      return bad(c, 'Vidu 创建响应缺少 live.id，请稍后重试', { upstreamStatus: 502 }, 502);
    }
    if (live.model && live.model !== MODEL) {
      return bad(c, `Vidu 返回的模型为 ${String(live.model)}，不是 ${MODEL}`, {}, 502);
    }
    if (typeof data.client_secret !== 'string' || !data.client_secret) {
      return bad(c, 'Vidu 创建响应缺少控制凭证 client_secret', {}, 502);
    }
    const rtc = data.rtc ?? {};
    if (!rtc.token || !rtc.user_id) {
      return bad(c, 'Vidu 创建响应缺少 RTC 入会凭证，请稍后重试', {}, 502);
    }
    if (typeof data.render_uid !== 'string' || !data.render_uid) {
      return bad(c, 'Vidu 创建响应缺少 render_uid（编辑后画面的发布者 ID）', {}, 502);
    }

    const now = new Date().toISOString();
    const localId = crypto.randomUUID();
    const scenePreset = sceneById(config.scene);
    const liveDurationSec = Number(live.live_duration) > 0 ? Number(live.live_duration) : LIMITS.defaultLiveDurationSec;
    const session: LiveSession = {
      id: localId,
      liveId: live.id,
      scene: config.scene,
      sceneName: scenePreset.name,
      prompt: config.prompt,
      resolution: config.resolution,
      rtmpUrls: config.rtmpUrls,
      demo: false,
      status: typeof live.status === 'string' ? live.status : 'created',
      createdAt: now,
      startedAt: null,
      endedAt: null,
      durationSec: null,
      billedSeconds: null,
      creditsCost: null,
      closeReason: null,
      liveDurationSec,
      traceId: typeof live.trace_id === 'string' ? live.trace_id : null,
    };
    insertSession(session, secret.id, secret.region);
    registerLive({
      sessionId: localId,
      liveId: live.id,
      region: secret.region,
      clientSecret: data.client_secret,
      wsOrigin: wsOrigin(secret.region),
    });

    const response: CreateLiveResponse = {
      session,
      rtc: {
        provider: rtc.provider,
        app_id: rtc.app_id,
        channel_id: rtc.channel_id,
        user_id: rtc.user_id,
        token: rtc.token,
        token_expire_at: rtc.token_expire_at !== undefined ? String(rtc.token_expire_at) : undefined,
      },
      renderUid: data.render_uid,
      liveDurationSec,
    };
    return c.json(response);
  } catch (err) {
    const d = describeViduError(err);
    const status = d.status && d.status >= 400 && d.status < 500 && d.status !== 401 && d.status !== 403 ? d.status : 502;
    return bad(c, d.message, { hint: d.hint, traceId: d.traceId, upstreamStatus: d.status }, status);
  }
});

api.get('/live/sessions', (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 100) || 100, 500);
  return c.json({ sessions: listSessions(limit) });
});

/** 历史记录导出 CSV（放在 /:id 之前，避免被动态路由吞掉） */
api.get('/live/sessions/export.csv', (c) => {
  const rows = listSessions(500);
  const head = ['时间', '类型', '场景', '分辨率', '直播ID', '状态', '时长(秒)', '计费秒数', '积分', '结束原因', '演示'];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.join(',')];
  for (const s of rows) {
    lines.push(
      [
        esc(s.createdAt),
        esc(s.demo ? '演示' : '真实'),
        esc(s.sceneName),
        esc(s.resolution),
        esc(s.liveId),
        esc(s.status),
        esc(s.durationSec ?? ''),
        esc(s.billedSeconds ?? ''),
        esc(s.creditsCost ?? ''),
        esc(s.closeReason ?? ''),
        esc(s.demo ? '是' : '否'),
      ].join(','),
    );
  }
  return new Response('\uFEFF' + lines.join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="clone-live-sessions.csv"',
    },
  });
});

api.get('/live/sessions/:id', (c) => {
  const session = getSession(c.req.param('id'));
  if (!session) return bad(c, '会话不存在', {}, 404);
  return c.json({ session });
});

api.post('/live/sessions/:id/sync', async (c) => {
  const session = await syncSessionBilling(c.req.param('id'));
  if (!session) return bad(c, '会话不存在', {}, 404);
  return c.json({ session });
});

/** 演示模式结束后的记录（demo=true，仅本地历史，不涉及真实计费） */
api.post('/live/sessions/demo', async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { scene?: string; prompt?: string; resolution?: string; startedAt?: string; endedAt?: string; durationSec?: number }
    | null;
  if (!body) return bad(c, '请求体不是合法 JSON');
  const scene = SCENES.find((s) => s.id === body.scene) ?? SCENES[0];
  const startedAt = typeof body.startedAt === 'string' && body.startedAt ? body.startedAt : new Date().toISOString();
  const endedAt = typeof body.endedAt === 'string' && body.endedAt ? body.endedAt : new Date().toISOString();
  const durationSec = Math.max(0, Math.round(Number(body.durationSec ?? 0) || 0));
  const credits = Math.max(0, Math.ceil(durationSec));
  const session: LiveSession = {
    id: crypto.randomUUID(),
    liveId: `demo-${Date.now().toString(36)}`,
    scene: scene.id,
    sceneName: scene.name,
    prompt: typeof body.prompt === 'string' ? body.prompt : scene.prompt,
    resolution: body.resolution === '1080p' ? '1080p' : '720p',
    rtmpUrls: [],
    demo: true,
    status: 'ended',
    createdAt: startedAt,
    startedAt,
    endedAt,
    durationSec,
    billedSeconds: credits,
    creditsCost: credits,
    closeReason: 'user_end',
    liveDurationSec: null,
    traceId: null,
  };
  insertSession(session, null, 'cn');
  return c.json({ session });
});
