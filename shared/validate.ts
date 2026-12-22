import { SCENES, type SceneId } from './scenes.ts';
import {
  LIMITS,
  MODEL,
  RESOLUTIONS,
  type AccountInfo,
  type LiveConfig,
  type Resolution,
} from './types.ts';

export interface Issue {
  path: string;
  level: 'error' | 'warn';
  message: string;
}

const encoder = new TextEncoder();

export function utf8Bytes(s: string): number {
  return encoder.encode(s).length;
}

/** 去掉可选的 "Token " 前缀与首尾空白 */
export function normalizeApiKey(input: string): string {
  return input
    .trim()
    .replace(/^Token\s+/i, '')
    .trim();
}

export function isValidApiKeyFormat(key: string): boolean {
  return /^vda_[A-Za-z0-9_-]{8,}$/.test(key);
}

export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 12) return 'vda_****';
  return `${key.slice(0, 6)}****${key.slice(-3)}`;
}

export function isHttpUrl(s: string): boolean {
  return /^https?:\/\/\S+$/i.test(s.trim());
}

/** 估算 base64 解码后的字节数（不真正解码，浏览器 / Node 通用） */
export function base64DecodedBytes(dataUri: string): number {
  const idx = dataUri.indexOf(';base64,');
  if (idx < 0) return 0;
  const b64 = dataUri.slice(idx + 8).replace(/\s+/g, '');
  if (!b64) return 0;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/** 校验单张参考图，返回错误信息或 null */
export function validateImageRef(image: string): string | null {
  const v = (image ?? '').trim();
  if (!v) return '请选择或上传一张参考图';
  if (isHttpUrl(v)) {
    if (v.length > LIMITS.imageUrlChars) return `图片链接过长（最多 ${LIMITS.imageUrlChars} 字符）`;
    return null;
  }
  const dataMatch = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.exec(v);
  if (dataMatch) {
    const bytes = base64DecodedBytes(v);
    if (bytes > LIMITS.imageBytes) {
      return `参考图解码后超过 10 MiB（当前 ${(bytes / 1024 / 1024).toFixed(1)} MiB）`;
    }
    return null;
  }
  if (/^data:image\//i.test(v)) {
    return /;base64,/i.test(v) ? '参考图格式仅支持 PNG / JPEG / WebP' : 'Base64 图片必须带 ;base64, 前缀';
  }
  return '参考图需为公网 http(s) 链接或带 MIME 前缀的 Base64 图片';
}

export function normalizeRtmpUrls(input: string[] | string | undefined | null): string[] {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/\r?\n/)
      : [];
  const out: string[] = [];
  for (const raw of list) {
    const url = String(raw ?? '').trim();
    if (!url) continue;
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

export function validateRtmpUrls(urls: string[]): string | null {
  if (urls.length > LIMITS.maxRtmpUrls) return `RTMP 推流地址最多 ${LIMITS.maxRtmpUrls} 个（当前 ${urls.length} 个）`;
  for (const u of urls) {
    if (!/^rtmp:\/\/\S+$/i.test(u)) return `推流地址必须以 rtmp:// 开头：${u.slice(0, 40)}`;
    if (u.length > LIMITS.rtmpUrlChars) return `推流地址过长（最多 ${LIMITS.rtmpUrlChars} 字符）`;
  }
  return null;
}

export function isValidScene(scene: string): scene is SceneId {
  return SCENES.some((s) => s.id === scene);
}

/** 校验创建直播的完整配置（前后端共用；后端最终以服务端校验为准） */
export function validateLiveConfig(config: Partial<LiveConfig>): Issue[] {
  const issues: Issue[] = [];
  if (!config.scene || !isValidScene(config.scene)) {
    issues.push({ path: 'scene', level: 'error', message: '请选择直播场景' });
  }

  const prompt = (config.prompt ?? '').trim();
  if (!prompt) {
    issues.push({ path: 'prompt', level: 'error', message: '提示词不能为空' });
  } else {
    const bytes = utf8Bytes(prompt);
    if (bytes > LIMITS.promptBytes) {
      issues.push({
        path: 'prompt',
        level: 'error',
        message: `提示词最多 ${LIMITS.promptBytes} 字节（当前 ${bytes} 字节）`,
      });
    }
  }

  const imageErr = validateImageRef(config.image ?? '');
  if (imageErr) issues.push({ path: 'image', level: 'error', message: imageErr });

  if (!config.resolution || !RESOLUTIONS.includes(config.resolution)) {
    issues.push({ path: 'resolution', level: 'error', message: '实时版仅支持 720p / 1080p' });
  }

  const rtmpErr = validateRtmpUrls(normalizeRtmpUrls(config.rtmpUrls));
  if (rtmpErr) issues.push({ path: 'rtmpUrls', level: 'error', message: rtmpErr });

  return issues;
}

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

/** 直播中切换效果时的校验（images 0–2 张） */
export function validateSwitchPayload(prompt: string, images: string[]): string | null {
  const p = (prompt ?? '').trim();
  if (!p) return '提示词不能为空';
  if (utf8Bytes(p) > LIMITS.promptBytes) return `提示词最多 ${LIMITS.promptBytes} 字节`;
  if (!Array.isArray(images)) return 'images 必须是数组';
  if (images.length > LIMITS.maxImages) return `参考图最多 ${LIMITS.maxImages} 张`;
  for (const img of images) {
    const err = validateImageRef(img);
    if (err) return err;
  }
  return null;
}

/** 构建创建直播的请求体（S3 与 S2 字段严格互斥：不发送 image_url / editing_type） */
export function buildLiveCreateBody(config: LiveConfig): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: MODEL,
    prompt: config.prompt.trim(),
    images: config.image ? [config.image] : [],
    enhance: true,
    resolution: config.resolution,
    moderation: 'strict',
  };
  const rtmp = normalizeRtmpUrls(config.rtmpUrls);
  if (rtmp.length > 0) body.rtmp_urls = rtmp;
  return body;
}

/** 构建直播中切换效果的 type=19 信令；每次都要带全量 prompt 与 images */
export function buildSwitchSignal(
  liveId: string,
  connId: string,
  seqId: number,
  prompt: string,
  images: string[],
  enhance = true,
): Record<string, unknown> {
  return {
    type: 19,
    live_id: liveId,
    conn_id: connId,
    seq_id: seqId,
    payload: {
      editing: {
        prompt: prompt.trim(),
        images,
        enhance,
      },
    },
  };
}

/** 解析账户余额接口返回 */
export function parseCredits(json: unknown): AccountInfo {
  const data = (json ?? {}) as Record<string, unknown>;
  const asArray = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
  const num = (v: unknown): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  // 线上返回结构：remains / exclusive_remains / general_remains / queue_count / packages
  // 旧文档/旧响应结构：remaining_credits（数组）。做兼容解析，且不重复累加 remains 与 exclusive_remains。
  const remains = asArray(data.remains);
  const legacy = asArray(data.remaining_credits);
  const general = asArray(data.general_remains);
  const exclusive = asArray(data.exclusive_remains);
  const packages = asArray(data.packages);

  let bucketsRaw: Record<string, unknown>[] = [];
  if (remains.length > 0) bucketsRaw = remains;
  else if (legacy.length > 0) bucketsRaw = legacy;
  else if (general.length > 0 || exclusive.length > 0) bucketsRaw = [...general, ...exclusive];

  let totalCredits = 0;
  let concurrencyLimit = 0;
  let currentConcurrency = 0;
  let queueCount = 0;
  for (const b of bucketsRaw) {
    totalCredits += num(b.credit_remain ?? b.credit_remain_int64);
    concurrencyLimit = Math.max(concurrencyLimit, num(b.concurrency_limit ?? b.concurrency));
    currentConcurrency = Math.max(currentConcurrency, num(b.current_concurrency));
    queueCount = Math.max(queueCount, num(b.queue_count));
  }

  // 极少数情况下没有 remains 只有 packages：从资源包里汇总余额与并发
  if (bucketsRaw.length === 0 && packages.length > 0) {
    for (const p of packages) {
      totalCredits += num(p.credit_remain ?? p.credit_remain_int64);
      concurrencyLimit = Math.max(concurrencyLimit, num(p.concurrency ?? p.concurrency_limit));
    }
  }
  if (typeof data.queue_count === 'number' || typeof data.queue_count === 'string') {
    const topQueue = num(data.queue_count);
    if (Number.isFinite(topQueue) && (bucketsRaw.length === 0 || topQueue > 0)) queueCount = topQueue;
  }
  return {
    totalCredits,
    concurrencyLimit,
    currentConcurrency,
    queueCount,
    demo: false,
    fetchedAt: new Date().toISOString(),
  };
}

export function estimateCost(seconds: number): { credits: number; cny: number } {
  const s = Math.max(0, seconds);
  const credits = Math.ceil(s * LIMITS.creditsPerSecond);
  return { credits, cny: Math.round(credits * LIMITS.cnyPerCredit * 100) / 100 };
}

export function formatResolutionLabel(r: Resolution): string {
  return r === '1080p' ? '1080p 高清' : '720p 标准';
}
