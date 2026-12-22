import {
  type AccountInfo,
  type Region,
  LIMITS,
  REGION_HOST,
} from '../shared/types.ts';
import { parseCredits } from '../shared/validate.ts';
import { UPSTREAM_HTTP_OVERRIDE, UPSTREAM_WS_OVERRIDE } from './config.ts';

export type AuthMode = 'raw' | 'token';

export class ViduError extends Error {
  constructor(
    message: string,
    readonly info: {
      status?: number;
      code?: string;
      reason?: string;
      traceId?: string;
      retryable?: boolean;
    } = {},
  ) {
    super(message);
    this.name = 'ViduError';
  }
}

export function httpOrigin(region: Region): string {
  return UPSTREAM_HTTP_OVERRIDE || REGION_HOST[region].http;
}

export function wsOrigin(region: Region): string {
  return UPSTREAM_WS_OVERRIDE || REGION_HOST[region].ws;
}

function authHeader(key: string, mode: AuthMode): string {
  return mode === 'raw' ? key : `Token ${key}`;
}

interface RawResponse {
  status: number;
  ok: boolean;
  json: unknown;
  text: string;
}

async function doFetch(url: string, init: RequestInit, timeoutMs = 60_000): Promise<RawResponse> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const msg = (err as Error).name === 'TimeoutError' ? '请求上游超时' : `网络请求失败：${(err as Error).message}`;
    throw new ViduError(msg, { retryable: true });
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: res.status, ok: res.ok, json, text };
}

function errorFrom(res: RawResponse): ViduError {
  const body = (res.json ?? {}) as Record<string, unknown>;
  const errObj = (body.error ?? {}) as Record<string, unknown>;
  const meta = (body.metadata ?? {}) as Record<string, unknown>;
  const message =
    (typeof body.message === 'string' && body.message) ||
    (typeof errObj.message === 'string' && errObj.message) ||
    (typeof body.err_msg === 'string' && body.err_msg) ||
    res.text.slice(0, 300) ||
    `HTTP ${res.status}`;
  const reason =
    (typeof body.reason === 'string' && body.reason) ||
    (typeof errObj.reason === 'string' && errObj.reason) ||
    undefined;
  const code = typeof body.code === 'string' ? body.code : undefined;
  const traceId = typeof meta.trace_id === 'string' ? meta.trace_id : undefined;
  return new ViduError(message, {
    status: res.status,
    code,
    reason,
    traceId,
    retryable: res.status === 408 || res.status === 429 || res.status >= 500,
  });
}

/**
 * 调用 Vidu API。官方文档里鉴权头存在两种写法（`vda_xxx` 与 `Token vda_xxx`），
 * 这里按接口偏好先试一种，遇到 401/403 自动用另一种重试。
 */
async function viduRequest(
  region: Region,
  key: string,
  method: 'GET' | 'POST',
  path: string,
  opts: { body?: unknown; prefer: AuthMode; headers?: Record<string, string>; timeoutMs?: number },
): Promise<{ data: unknown; authMode: AuthMode }> {
  const origin = httpOrigin(region);
  const order: AuthMode[] = opts.prefer === 'raw' ? ['raw', 'token'] : ['token', 'raw'];
  let lastError: ViduError | null = null;

  for (const mode of order) {
    const headers: Record<string, string> = {
      Authorization: authHeader(key, mode),
      Accept: 'application/json',
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers ?? {}),
    };
    const res = await doFetch(
      `${origin}${path}`,
      {
        method,
        headers,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      },
      opts.timeoutMs,
    );
    if (res.ok) return { data: res.json, authMode: mode };
    lastError = errorFrom(res);
    if (res.status !== 401 && res.status !== 403) break;
  }
  throw lastError ?? new ViduError('上游请求失败', { retryable: false });
}

export async function verifyKey(
  region: Region,
  key: string,
): Promise<{ account: AccountInfo; authMode: AuthMode }> {
  const { data } = await viduRequest(region, key, 'GET', '/ent/v2/credits?show_detail=true', {
    prefer: 'token',
  });
  const account = parseCredits(data);
  return { account, authMode: 'token' };
}

export interface ViduLiveCreateResponse {
  live?: {
    id?: string;
    model?: string;
    resolution?: string;
    live_duration?: number | string;
    status?: string;
    trace_id?: string;
    [k: string]: unknown;
  };
  client_secret?: string;
  rtc?: {
    provider?: string;
    app_id?: string;
    channel_id?: string;
    user_id?: string;
    token?: string;
    token_expire_at?: string;
  };
  render_uid?: string;
  [k: string]: unknown;
}

export async function createViduLive(
  region: Region,
  key: string,
  body: Record<string, unknown>,
): Promise<ViduLiveCreateResponse> {
  const { data } = await viduRequest(region, key, 'POST', '/live/v1/streams', {
    body,
    prefer: 'raw',
    headers: { 'X-Request-ID': crypto.randomUUID() },
    timeoutMs: 90_000,
  });
  return (data ?? {}) as ViduLiveCreateResponse;
}

export interface ViduLiveQueryResponse {
  live?: {
    id?: string;
    status?: string;
    model?: string;
    resolution?: string;
    billed_seconds?: number;
    credits_cost?: number;
    close_reason?: string;
    live_duration?: number;
    start_time?: number | string;
    end_time?: number | string;
    trace_id?: string;
    created_at?: number | string;
    [k: string]: unknown;
  };
}

export async function queryViduLive(
  region: Region,
  key: string,
  liveId: string,
): Promise<ViduLiveQueryResponse> {
  const { data } = await viduRequest(region, key, 'GET', `/live/v1/lives/${encodeURIComponent(liveId)}`, {
    prefer: 'raw',
  });
  return (data ?? {}) as ViduLiveQueryResponse;
}

/** 把上游错误转成给用户看的中文提示 */
export function describeViduError(err: unknown): { message: string; hint?: string; traceId?: string; status?: number } {
  if (!(err instanceof ViduError)) {
    return { message: err instanceof Error ? err.message : '未知错误' };
  }
  const i = err.info;
  let hint: string | undefined;
  if (i.status === 401 || i.status === 403) {
    hint = '请确认 API Key 有效，且与所选区域一致（国内 Key 只能用于 api.vidu.cn）';
  } else if (i.reason === 'CreditInsufficient') {
    hint = `余额不足：实时编辑版创建门槛为 ${LIMITS.minBalance} 积分，请充值后重试`;
  } else if (i.status === 429) {
    hint = '并发达到上限或请求过于频繁，请先结束已有直播后再试';
  } else if (i.status === 400 && /rtmp/i.test(err.message)) {
    hint = '检查 RTMP 推流地址是否以 rtmp:// 开头、不超过 5 个';
  } else if (i.status === 503) {
    hint = '平台托管 RTC 服务暂时不可用，请稍后重试';
  }
  return { message: err.message, hint, traceId: i.traceId, status: i.status };
}
