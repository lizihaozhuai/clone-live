import type { SceneId } from './scenes.ts';

export const MODEL = 'vidu-s3' as const;
export const VERSION = '0.1.0';

export type Region = 'cn' | 'global';
export type Resolution = '720p' | '1080p';
export type LiveState = 'idle' | 'creating' | 'connecting' | 'warming' | 'joining' | 'live' | 'ending' | 'ended' | 'error';

export const RESOLUTIONS: Resolution[] = ['720p', '1080p'];
export const REGION_HOST: Record<Region, { http: string; ws: string; label: string }> = {
  cn: { http: 'https://api.vidu.cn', ws: 'wss://api.vidu.cn', label: '国内 · api.vidu.cn' },
  global: { http: 'https://api.vidu.com', ws: 'wss://api.vidu.com', label: '海外 · api.vidu.com' },
};

export const LIMITS = {
  /** 实时编辑指令上限：8192 字节（UTF-8） */
  promptBytes: 8192,
  /** 参考图数量 */
  maxImages: 2,
  /** 单张图片解码后最大 10 MiB */
  imageBytes: 10 * 1024 * 1024,
  /** 图片 URL 最大长度 */
  imageUrlChars: 8192,
  /** RTMP 推流地址数量与长度 */
  maxRtmpUrls: 5,
  rtmpUrlChars: 2048,
  /** 积分：1 积分/秒，1 积分 = ¥0.03125；创建余额门槛 30 积分 */
  creditsPerSecond: 1,
  cnyPerCredit: 0.03125,
  minBalance: 30,
  defaultLiveDurationSec: 7200,
} as const;

export interface KeyInfo {
  id: string;
  label: string;
  region: Region;
  maskedKey: string;
  createdAt: string;
  verifiedAt: string | null;
  account: AccountInfo | null;
}

export interface AccountInfo {
  totalCredits: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
  demo: boolean;
  fetchedAt: string;
}

export interface Settings {
  activeKeyId: string | null;
  demoMode: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  activeKeyId: null,
  demoMode: false,
};

export interface LiveConfig {
  scene: SceneId;
  prompt: string;
  /** 参考图：http(s) URL 或 data:image/...;base64,... */
  image: string;
  resolution: Resolution;
  rtmpUrls: string[];
}

export interface LiveSession {
  id: string;
  liveId: string;
  scene: SceneId;
  sceneName: string;
  prompt: string;
  resolution: Resolution;
  rtmpUrls: string[];
  demo: boolean;
  status: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationSec: number | null;
  billedSeconds: number | null;
  creditsCost: number | null;
  closeReason: string | null;
  liveDurationSec: number | null;
  traceId: string | null;
}

export interface BootstrapState {
  version: string;
  keys: KeyInfo[];
  activeKey: KeyInfo | null;
  settings: Settings;
  dataDir: string;
  hasAliRtcSdkUrl: true;
}

export interface CreateLiveResponse {
  session: LiveSession;
  rtc: {
    provider?: string;
    app_id?: string;
    channel_id?: string;
    user_id?: string;
    token?: string;
    token_expire_at?: string;
  };
  renderUid: string;
  liveDurationSec: number;
}

/** 后端 → 浏览器 的 WS 事件 */
export type ServerWsEvent =
  | { type: 'status'; state: 'connecting' | 'initializing' | 'warming' | 'ready' | 'upstream_closed' | 'ending'; message?: string }
  | { type: 'switch_sent'; seqId: number }
  | { type: 'switch_result'; seqId: number; success: boolean; code?: string; message?: string }
  | { type: 'hangup'; reason: string }
  | { type: 'error'; code?: string; message: string }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string };

/** 浏览器 → 后端 的 WS 指令 */
export type ClientWsCommand =
  | { action: 'switch'; prompt: string; images: string[]; enhance?: boolean }
  | { action: 'hangup' };

export const CLOSE_REASON_LABEL: Record<string, string> = {
  user_end: '用户结束',
  timeout: '会话超时',
  audit_violation: '内容审核未通过',
  credit_insufficient: '积分不足',
  client_reconnect_timeout: '客户端重连超时',
  client_disconnect_before_ready: '就绪前连接断开',
  render_ready_timeout: '编辑服务就绪超时',
  render_reconnect_timeout: '编辑服务重连超时',
  render_internal_error: '编辑服务内部错误',
};

export const HANGUP_REASON_LABEL: Record<string, string> = {
  user_hangup: '已主动结束直播',
  user_end: '已主动结束直播',
  audit_violation: '内容审核未通过，直播已结束',
  timeout: '直播会话超时',
  credit_insufficient: '积分不足，直播已结束',
  server_hangup: '平台已结束直播',
};

export const INIT_ERROR_LABEL: Record<string, string> = {
  NOT_READY: '编辑服务还在预热，请稍候',
  SIP_READY_TIMEOUT: '编辑服务就绪超时，请重新开始',
  LIVE_ENDED: '直播会话已结束，请重新开始',
  LIVE_CONN_INIT_FAILED: '控制通道初始化失败，请重新开始',
  CONN_VERSION_STALE: '连接版本过期，请刷新页面后重试',
  CONN_REPLACED: '连接被新会话接管',
};

export const EDITING_ERROR_LABEL: Record<string, string> = {
  EDITING_NOT_SUPPORTED: '当前会话不支持实时编辑指令',
  EDITING_PARAM_INVALID: '编辑参数不符合要求，请检查文字与图片',
  EDITING_EXPIRED: '本次编辑请求已过期，请重新选择效果',
  EDITING_INTERNAL_ERROR: '平台内部处理失败，请稍后重试',
  LIVE_NOT_ACTIVE: '直播尚未开始或已经结束',
  internal_render_error: '编辑服务执行失败，请稍后重试',
};

export const ALI_RTC_SDK_URL = 'https://g.alicdn.com/apsara-media-box/imp-web-rtc/7.1.9/aliyun-rtc-sdk.js';
