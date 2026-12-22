import {
  normalizeCropRect,
  outputCanvasSize,
  type CropRect,
  type OutputAspect,
} from '../../shared/clone.ts';
import type { Resolution } from './contract.ts';

export interface CanvasCameraProvider {
  active: boolean;
  getStream: () => MediaStream;
}

declare global {
  interface Window {
    /** 克隆直播：用画布（窗口采集 + 自由选区）替代摄像头，供 AliRTC SDK 的 getUserMedia 调用 */
    __cloneLiveCameraProvider?: CanvasCameraProvider;
  }
}

/**
 * 在 Studio 挂载时替换 navigator.mediaDevices.getUserMedia：
 * - 未开播时原样透传给真实摄像头；
 * - 克隆直播开始时，返回画布采集流（默认静音），阿里云 RTC SDK 拿到的“摄像头”就是我们裁剪后的窗口画面。
 * 需要在 SDK 首次调用 getUserMedia 之前安装，并尽量早于 SDK 加载。
 */
export function installGetUserMediaHook(): () => void {
  const md = navigator.mediaDevices as (MediaDevices & { getUserMedia?: typeof navigator.mediaDevices.getUserMedia }) | undefined;
  if (!md || typeof md.getUserMedia !== 'function') return () => {};
  const target = md as MediaDevices & { getUserMedia: typeof navigator.mediaDevices.getUserMedia };
  const original = target.getUserMedia.bind(md);
  const patched = ((constraints?: MediaStreamConstraints) => {
    const provider = window.__cloneLiveCameraProvider;
    if (provider && provider.active) {
      try {
        return Promise.resolve(provider.getStream());
      } catch (err) {
        return Promise.reject(err);
      }
    }
    return original(constraints);
  }) as typeof navigator.mediaDevices.getUserMedia;
  target.getUserMedia = patched;
  return () => {
    if (target.getUserMedia === patched) target.getUserMedia = original;
  };
}

export interface ClonePipeline {
  baseStream: MediaStream;
  provider: CanvasCameraProvider;
  width: number;
  height: number;
  stop: () => void;
}

/**
 * 把窗口采集流按选区绘制到隐藏画布，并产出 25fps 的视频轨。
 * - 画布尺寸在创建时按“选区比例 + 目标清晰度”确定；直播中再改选区，会以当前画布尺寸做居中适配（与原来固定画布的思路一致）。
 * - 额外合成一条 0 增益的静音音轨：RTC SDK 会同时发布会话音频，不采集麦克风，克隆直播只处理画面。
 */
export function createClonePipeline(opts: {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  getRect: () => CropRect;
  resolution: Resolution;
  aspect?: OutputAspect | 'auto';
  fps?: number;
}): ClonePipeline {
  const { video, canvas, getRect, resolution } = opts;
  const aspect = opts.aspect ?? 'auto';
  const fps = opts.fps ?? 25;
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('采集画面尚未就绪，请稍候再试');
  }
  const firstRect = normalizeCropRect(getRect());
  const dims = outputCanvasSize(video.videoWidth, video.videoHeight, firstRect, resolution, aspect);
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas 2D');

  let stopped = false;
  const draw = () => {
    if (stopped) return;
    if (!video.videoWidth || !video.videoHeight) return;
    const r = normalizeCropRect(getRect());
    const sx = Math.round(video.videoWidth * r.x);
    const sy = Math.round(video.videoHeight * r.y);
    const sw = Math.max(2, Math.round(video.videoWidth * r.w));
    const sh = Math.max(2, Math.round(video.videoHeight * r.h));
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);
    const srcAspect = sw / sh;
    const dstAspect = cw / ch;
    let dw = cw;
    let dh = ch;
    let dx = 0;
    let dy = 0;
    if (srcAspect > dstAspect) {
      dh = Math.round(cw / srcAspect);
      dy = Math.round((ch - dh) / 2);
    } else if (srcAspect < dstAspect) {
      dw = Math.round(ch * srcAspect);
      dx = Math.round((cw - dw) / 2);
    }
    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
  };

  draw();
  const timer = window.setInterval(draw, Math.round(1000 / fps));
  const baseStream = canvas.captureStream(fps);
  const baseVideoTrack = baseStream.getVideoTracks()[0] ?? null;

  // 静音音轨（不触碰麦克风）
  let audioCtx: AudioContext | null = null;
  let audioTrack: MediaStreamTrack | null = null;
  let osc: OscillatorNode | null = null;
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      const dest = audioCtx.createMediaStreamDestination();
      osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      audioTrack = dest.stream.getAudioTracks()[0] ?? null;
      void audioCtx.resume().catch(() => {});
    }
  } catch {
    /* 没有音频输出设备时跳过静音音轨 */
  }

  const provider: CanvasCameraProvider = {
    active: true,
    getStream: () => {
      const tracks: MediaStreamTrack[] = [];
      if (baseVideoTrack) tracks.push(baseVideoTrack.clone());
      if (audioTrack) {
        try {
          tracks.push(audioTrack.clone());
        } catch {
          /* ignore */
        }
      }
      return new MediaStream(tracks);
    },
  };

  return {
    baseStream,
    provider,
    width: dims.width,
    height: dims.height,
    stop: () => {
      if (stopped) return;
      stopped = true;
      provider.active = false;
      window.clearInterval(timer);
      try {
        baseStream.getTracks().forEach((t) => t.stop());
      } catch {
        /* ignore */
      }
      try {
        osc?.stop();
        void audioCtx?.close();
      } catch {
        /* ignore */
      }
    },
  };
}
