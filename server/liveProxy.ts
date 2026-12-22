import crypto from 'node:crypto';
import type { WebSocket as NodeWebSocket } from 'ws';
import { WebSocket } from 'ws';
import type { Region, ServerWsEvent } from '../shared/types.ts';
import { INIT_ERROR_LABEL } from '../shared/types.ts';
import { buildSwitchSignal, validateSwitchPayload } from '../shared/validate.ts';
import { syncSessionBilling } from './billing.ts';
import { updateSession } from './db.ts';

export interface ActiveLiveInfo {
  sessionId: string;
  liveId: string;
  region: Region;
  clientSecret: string;
  wsOrigin: string;
  proxy: LiveControlProxy | null;
  ended: boolean;
  /** 创建后若浏览器迟迟不连控制通道，自动回收，避免留下悬空会话 */
  expiryTimer?: NodeJS.Timeout;
}

const activeLives = new Map<string, ActiveLiveInfo>();

export function registerLive(info: Omit<ActiveLiveInfo, 'proxy' | 'ended'>): void {
  const entry: ActiveLiveInfo = { ...info, proxy: null, ended: false };
  entry.expiryTimer = setTimeout(() => {
    const current = activeLives.get(entry.sessionId);
    if (!current || current.proxy) return;
    current.ended = true;
    activeLives.delete(entry.sessionId);
    updateSession(entry.sessionId, {
      status: 'ended',
      endedAt: new Date().toISOString(),
      closeReason: 'client_connect_timeout',
    });
  }, 120_000);
  entry.expiryTimer.unref?.();
  activeLives.set(info.sessionId, entry);
}

export function getActiveLive(sessionId: string): ActiveLiveInfo | undefined {
  return activeLives.get(sessionId);
}

/** 浏览器 WS 连入：为这个本地会话建立到 Vidu 的上游控制连接 */
export function attachBrowserSocket(ws: WebSocket, sessionId: string): void {
  const active = activeLives.get(sessionId);
  if (!active || active.ended) {
    safeSend(ws, { type: 'error', message: '直播会话不存在或已结束，请重新开始直播' });
    ws.close(1008, 'session not active');
    return;
  }
  if (active.proxy && !active.proxy.isClosed()) {
    safeSend(ws, { type: 'error', message: '该直播会话已在另一个窗口中连接，请关闭旧窗口后重试' });
    ws.close(1008, 'already connected');
    return;
  }
  if (active.expiryTimer) {
    clearTimeout(active.expiryTimer);
    active.expiryTimer = undefined;
  }
  const proxy = new LiveControlProxy(ws, active);
  active.proxy = proxy;
  proxy.start();
}

export function shutdownAllLives(): void {
  for (const active of activeLives.values()) {
    if (active.expiryTimer) clearTimeout(active.expiryTimer);
    active.proxy?.gracefulHangup('user_hangup');
  }
}

class LiveControlProxy {
  private upstream: NodeWebSocket | null = null;
  private connId = crypto.randomUUID();
  private seqId = 0;
  private ready = false;
  private closed = false;
  private ending = false;
  private hangupSent = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private initTimer: NodeJS.Timeout | null = null;
  private endTimer: NodeJS.Timeout | null = null;
  private retryCount = 0;

  constructor(
    private readonly browser: WebSocket,
    private readonly active: ActiveLiveInfo,
  ) {}

  isClosed(): boolean {
    return this.closed;
  }

  private toBrowser(ev: ServerWsEvent): void {
    safeSend(this.browser, ev);
  }

  private toUpstream(message: unknown): boolean {
    if (this.upstream && this.upstream.readyState === WebSocket.OPEN) {
      this.upstream.send(JSON.stringify(message));
      return true;
    }
    return false;
  }

  start(): void {
    this.browser.on('message', (data) => this.onBrowserMessage(data));
    this.browser.on('close', () => {
      if (this.closed) return;
      // 浏览器断开（关页/刷新）时主动结束上游会话，避免无人看管仍持续计费
      this.gracefulHangup('user_hangup');
    });
    this.browser.on('error', () => {
      if (this.closed) return;
      this.gracefulHangup('user_hangup');
    });

    this.toBrowser({ type: 'status', state: 'connecting' });

    const url =
      `${this.active.wsOrigin}/live/s_editing/realtime/${encodeURIComponent(this.active.liveId)}/stream` +
      `?conn_id=${encodeURIComponent(this.connId)}&client_secret=${encodeURIComponent(this.active.clientSecret)}`;

    const upstream = new WebSocket(url, {
      handshakeTimeout: 15_000,
      maxPayload: 64 * 1024 * 1024,
    });
    this.upstream = upstream;

    this.initTimer = setTimeout(() => {
      if (!this.closed && !this.ready) this.fail('控制通道初始化超时，请重新开始直播');
    }, 130_000);

    upstream.on('open', () => {
      if (this.closed) return;
      this.toBrowser({ type: 'status', state: 'initializing' });
      this.sendInit();
    });

    upstream.on('message', (data) => this.onUpstreamMessage(data));

    upstream.on('error', () => {
      if (!this.closed) this.fail('无法连接 Vidu 控制通道，请检查 Key、区域和网络');
    });

    upstream.on('close', (code) => {
      if (this.closed) return;
      // 已主动挂断时，上游可能先于定时器关闭连接：按正常结束处理，不报错误
      if (this.ending) {
        this.finish('user_end', { notify: true });
        return;
      }
      this.toBrowser({ type: 'error', message: `控制通道已断开（code ${code}）` });
      this.finish('upstream_closed', { notify: true });
    });
  }

  private sendInit(): void {
    const seq = ++this.seqId;
    const ok = this.toUpstream({
      type: 1,
      live_id: this.active.liveId,
      conn_id: this.connId,
      seq_id: seq,
      payload: { conn_init: { version: 1 } },
    });
    if (!ok) this.fail('控制通道尚未打开，请稍后重试');
  }

  private onUpstreamMessage(data: unknown): void {
    if (this.closed) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(data)) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = Number(message.type);
    const payload = (message.payload ?? {}) as Record<string, unknown>;

    if (type === 2) {
      const ack = payload.conn_init_ack as Record<string, unknown> | undefined;
      if (!ack) return;
      if (ack.success === true) {
        this.clearInitTimers();
        this.ready = true;
        this.toBrowser({ type: 'status', state: 'ready' });
        return;
      }
      const code = typeof ack.error_code === 'string' ? ack.error_code : '';
      if (code === 'NOT_READY') {
        this.toBrowser({ type: 'status', state: 'warming', message: INIT_ERROR_LABEL.NOT_READY });
        if (this.retryCount < 8) {
          this.retryCount++;
          this.retryTimer = setTimeout(() => {
            if (!this.closed && !this.ready) this.sendInit();
          }, 2500);
        } else {
          this.fail('编辑服务长时间未就绪，请稍后重新开始直播');
        }
        return;
      }
      const msg = typeof ack.error_msg === 'string' && ack.error_msg ? ack.error_msg : code || '初始化失败';
      this.fail(INIT_ERROR_LABEL[code] ?? msg);
      return;
    }

    if (type === 6) {
      const hangup = (payload.hangup ?? {}) as Record<string, unknown>;
      const reason = typeof hangup.hangup_reason === 'string' ? hangup.hangup_reason : 'server_hangup';
      this.toBrowser({ type: 'hangup', reason });
      this.finish(reason, { notify: false });
      return;
    }

    if (type === 104) {
      const msg = (payload.msg ?? {}) as Record<string, unknown>;
      if (msg.source !== 'editing') return;
      const seqId = Number(message.seq_id ?? 0);
      this.toBrowser({
        type: 'switch_result',
        seqId,
        success: msg.success === true,
        code: typeof msg.code === 'string' ? msg.code : undefined,
        message: typeof msg.message === 'string' ? msg.message : undefined,
      });
    }
  }

  private onBrowserMessage(data: unknown): void {
    if (this.closed) return;
    let cmd: Record<string, unknown>;
    try {
      cmd = JSON.parse(String(data)) as Record<string, unknown>;
    } catch {
      this.toBrowser({ type: 'error', message: '无法解析控制指令' });
      return;
    }

    if (cmd.action === 'hangup') {
      this.gracefulHangup('user_hangup');
      return;
    }

    if (cmd.action === 'switch') {
      if (!this.ready) {
        this.toBrowser({ type: 'error', message: '控制通道尚未就绪，请稍候再切换效果' });
        return;
      }
      const prompt = typeof cmd.prompt === 'string' ? cmd.prompt : '';
      const images = Array.isArray(cmd.images) ? cmd.images.filter((x): x is string => typeof x === 'string') : [];
      const err = validateSwitchPayload(prompt, images);
      if (err) {
        this.toBrowser({ type: 'error', message: err });
        return;
      }
      const seq = ++this.seqId;
      const sent = this.toUpstream(buildSwitchSignal(this.active.liveId, this.connId, seq, prompt, images, true));
      if (!sent) {
        this.toBrowser({ type: 'error', message: '控制通道已断开，无法切换效果' });
        return;
      }
      this.toBrowser({ type: 'switch_sent', seqId: seq });
      return;
    }

    this.toBrowser({ type: 'error', message: '不支持的控制指令' });
  }

  /** 主动结束（用户点击挂断、关页或退出程序） */
  gracefulHangup(reason: 'user_hangup' | string): void {
    if (this.closed || this.ending) return;
    this.ending = true;
    this.toBrowser({ type: 'status', state: 'ending' });
    if (!this.hangupSent) {
      this.hangupSent = true;
      this.toUpstream({
        type: 5,
        live_id: this.active.liveId,
        conn_id: this.connId,
        seq_id: ++this.seqId,
        payload: { hangup: { hangup_reason: reason === 'user_hangup' ? 'user_hangup' : reason } },
      });
    }
    this.endTimer = setTimeout(() => {
      this.finish('user_end', { notify: true });
    }, 500);
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.toBrowser({ type: 'error', message });
    this.finish('client_init_failed', { notify: false });
  }

  private clearInitTimers(): void {
    if (this.initTimer) clearTimeout(this.initTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.initTimer = null;
    this.retryTimer = null;
  }

  private finish(closeReason: string, opts: { notify: boolean }): void {
    if (this.closed) return;
    this.closed = true;
    this.clearInitTimers();
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;

    if (this.upstream && this.upstream.readyState <= WebSocket.OPEN) {
      try {
        this.upstream.close(1000, 'session ended');
      } catch {
        /* ignore */
      }
    }
    this.upstream = null;

    if (opts.notify) this.toBrowser({ type: 'hangup', reason: closeReason });
    try {
      if (this.browser.readyState <= WebSocket.OPEN) this.browser.close(1000, closeReason);
    } catch {
      /* ignore */
    }

    this.active.ended = true;
    if (this.active.proxy === this) this.active.proxy = null;
    activeLives.delete(this.active.sessionId);

    const now = new Date().toISOString();
    updateSession(this.active.sessionId, {
      status: 'ended',
      endedAt: now,
      closeReason,
    });

    // 结束约 1.5 秒后同步一次账单（只更新仍存在的记录）
    const sid = this.active.sessionId;
    const timer = setTimeout(() => {
      void syncSessionBilling(sid);
    }, 1500);
    timer.unref?.();
  }
}

function safeSend(ws: WebSocket, ev: ServerWsEvent): void {
  try {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(ev));
  } catch {
    /* ignore */
  }
}
