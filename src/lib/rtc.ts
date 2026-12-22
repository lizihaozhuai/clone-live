import { ALI_RTC_SDK_URL } from './contract.ts';

interface AliRtcEngineStatic {
  getInstance: () => AliRtcEngine;
  isSupported: () => Promise<{ support: boolean }>;
  [k: string]: unknown;
}

type AliRtcEngine = Record<string, any> & {
  on: (name: string, cb: (...args: any[]) => void) => void;
  off?: (name: string, cb?: (...args: any[]) => void) => void;
};

declare global {
  interface Window {
    AliRtcEngine?: AliRtcEngineStatic;
  }
}

let sdkPromise: Promise<AliRtcEngineStatic> | null = null;

/** 按需加载阿里云 RTC Web SDK 7.1.9（官方 quickstart 同款版本） */
export function loadAliRtcSdk(): Promise<AliRtcEngineStatic> {
  if (window.AliRtcEngine) return Promise.resolve(window.AliRtcEngine);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ALI_RTC_SDK_URL;
    script.async = true;
    const timer = window.setTimeout(() => {
      sdkPromise = null;
      script.remove();
      reject(new Error('加载阿里云 RTC SDK 超时，请检查网络后重试'));
    }, 20_000);
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.AliRtcEngine) resolve(window.AliRtcEngine);
      else {
        sdkPromise = null;
        reject(new Error('RTC SDK 加载完成但未找到 AliRtcEngine'));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      sdkPromise = null;
      script.remove();
      reject(new Error('无法加载阿里云 RTC SDK（g.alicdn.com），请检查网络或代理设置'));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export interface RtcCredentials {
  provider?: string;
  app_id?: string;
  channel_id?: string;
  user_id?: string;
  token?: string;
  token_expire_at?: string;
}

export interface RtcElements {
  localVideo: HTMLVideoElement;
  remoteVideo: HTMLVideoElement;
  /** 克隆直播：把画布输出尺寸同步给 RTC SDK，避免 SDK 默认采集规格与画布比例不一致 */
  captureConfig?: { width: number; height: number; frameRate?: number };
}

export interface RtcCallbacks {
  onLog: (level: 'info' | 'warn' | 'error', message: string) => void;
  onRemoteReady: () => void;
  onRemoteOffline: () => void;
  onBye: (code?: string) => void;
  onAuthExpired: () => void;
}

/**
 * 浏览器端 RTC 封装：只负责加入平台提供的 RTC 房间、发布 SDK 获取到的本机画面（克隆模式下是画布流）、订阅 render_uid 的编辑结果。
 * 关键约束（官方文档）：Editing 结果流必须订阅 render_uid 的 camera stream（type 1），不能显示自己的画面。
 */
export class RtcController {
  private engine: AliRtcEngine | null = null;
  private disposed = false;

  constructor(
    private readonly rtc: RtcCredentials,
    private readonly renderUid: string,
    private readonly els: RtcElements,
    private readonly callbacks: RtcCallbacks,
  ) {}

  async join(): Promise<void> {
    const Engine = await loadAliRtcSdk();
    if (this.disposed) return;
    if (!Engine?.getInstance) throw new Error('RTC SDK 不可用');

    const support = await Engine.isSupported();
    if (!support?.support) {
      throw new Error('当前浏览器不支持阿里云 RTC Web SDK，请使用新版 Chrome / Edge');
    }
    if (this.disposed) return;

    const engine = Engine.getInstance() as AliRtcEngine;
    this.engine = engine;

    engine.on('remoteUserOnLineNotify', (uid: string) => {
      this.callbacks.onLog('info', `远端用户上线：${uid}`);
    });
    engine.on('remoteUserOffLineNotify', (uid: string) => {
      if (uid === this.renderUid) this.callbacks.onRemoteOffline();
      this.callbacks.onLog('info', `远端用户下线：${uid}`);
    });

    const handleSubscribe = (uid: string, oldState: number, newState: number, streamType: number) => {
      if (uid !== this.renderUid || streamType !== 1) return;
      if (newState === 3) {
        try {
          engine.setRemoteViewConfig(this.els.remoteVideo, uid, streamType);
          this.els.remoteVideo.play().catch(() => {});
          this.callbacks.onRemoteReady();
        } catch (err) {
          this.callbacks.onLog('error', `绑定克隆画面失败：${(err as Error).message}`);
        }
      }
    };
    engine.on('videoSubscribeStateChanged', (uid: string, oldState: number, newState: number) => {
      handleSubscribe(uid, oldState, newState, 1);
    });
    engine.on('bye', (code?: string) => {
      this.callbacks.onLog('warn', `RTC 已断开${code ? `（bye ${code}）` : ''}`);
      this.callbacks.onBye(code);
    });
    engine.on('authInfoWillExpire', () => {
      this.callbacks.onLog('warn', 'RTC 入会凭证即将过期，请尽快结束并重新开始直播');
    });
    engine.on('authInfoExpired', () => {
      this.callbacks.onLog('error', 'RTC 入会凭证已过期');
      this.callbacks.onAuthExpired();
    });

    this.callbacks.onLog('info', '正在加入 RTC 房间…');
    await engine.setChannelProfile('communication');
    await engine.setAudioOnlyMode(false);
    await engine.setDefaultSubscribeAllRemoteAudioStreams(true);
    await engine.setDefaultSubscribeAllRemoteVideoStreams(true);
    await engine.joinChannel(this.rtc.token, this.rtc.user_id);
    if (this.disposed) return;

    const captureConfig = this.els.captureConfig;
    if (captureConfig && typeof engine.setCameraCapturerConfiguration === 'function') {
      try {
        const fps = captureConfig.frameRate ?? 25;
        await engine.setCameraCapturerConfiguration({
          width: captureConfig.width,
          height: captureConfig.height,
          frameRate: fps,
          maxSendFrameRate: fps,
        });
        this.callbacks.onLog('info', `RTC 采集配置：${captureConfig.width}×${captureConfig.height} @${fps}fps`);
      } catch (err) {
        this.callbacks.onLog('warn', `设置 RTC 采集分辨率失败：${(err as Error).message}`);
      }
    }

    await engine.setLocalViewConfig(this.els.localVideo, 1);
    await engine.startPreview(1);
    this.els.localVideo.play().catch(() => {});
    await engine.publishLocalVideoStream(true);
    await engine.publishLocalAudioStream(true);
    this.callbacks.onLog('info', `已加入 RTC 房间并发布输入画面（渲染用户 ${this.renderUid}）`);
  }

  isReady(): boolean {
    return !!this.engine;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const engine = this.engine;
    this.engine = null;
    if (!engine) return;
    for (const method of ['stopPreview', 'leaveChannel', 'destroy']) {
      try {
        const fn = engine[method];
        if (typeof fn === 'function') await fn.call(engine);
      } catch {
        /* ignore */
      }
    }
  }
}
