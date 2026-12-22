import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Coins,
  Copy,
  Film,
  ImagePlus,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Mountain,
  Palette,
  Play,
  Radio,
  RotateCcw,
  Shirt,
  Sparkles,
  Square,
  TriangleAlert,
  Upload,
  UserRound,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../app/store.tsx';
import { ApiError, api } from '../lib/api.ts';
import {
  EDITING_ERROR_LABEL,
  HANGUP_REASON_LABEL,
  INIT_ERROR_LABEL,
  LIMITS,
  MODEL,
  SCENES,
  type LiveConfig,
  type LiveSession,
  type LiveState,
  type Resolution,
  type SceneId,
  type ServerWsEvent,
  type CreateLiveResponse,
  type CropRect,
  type OutputAspect,
  DEFAULT_CROP_RECT,
  OUTPUT_ASPECT_LABEL,
  normalizeCropRect,
  normalizeRtmpUrls,
  sceneById,
  utf8Bytes,
  validateImageRef,
  validateLiveConfig,
  validateRtmpUrls,
  validateSwitchPayload,
  estimateCost,
  base64DecodedBytes,
} from '../lib/contract.ts';
import { compressImageFile, resolveImage, type ImageSel } from '../lib/image.ts';
import { RtcController, type RtcCredentials } from '../lib/rtc.ts';
import {
  createClonePipeline,
  installGetUserMediaHook,
  type ClonePipeline,
} from '../lib/canvasCamera.ts';
import {
  copyText,
  creditsToCny,
  fmtClock,
  fmtCredits,
  fmtDuration,
} from '../lib/format.ts';
import { Badge, Button, Callout, FieldLabel, Input, Segmented, Textarea } from '../components/ui.tsx';
import { CropCaptureCard } from '../components/CropCaptureCard.tsx';
import { clsx } from '../components/clsx.ts';

/* ------------------------------------------------------------------ */
/* 常量与小工具                                                         */
/* ------------------------------------------------------------------ */

const SCENE_ICONS = {
  character: UserRound,
  outfit: Shirt,
  background: Mountain,
  style: Palette,
} as const;

const PHASE_LABEL: Record<LiveState, string> = {
  idle: '待机',
  creating: '创建会话',
  connecting: '连接控制通道',
  warming: '编辑服务预热',
  joining: '接入 RTC',
  live: '直播中',
  ending: '正在结束',
  ended: '已结束',
  error: '出错',
};

const DEMO_FILTERS: Record<SceneId, string> = {
  character: 'hue-rotate(195deg) saturate(1.25) contrast(1.05)',
  outfit: 'sepia(0.55) hue-rotate(300deg) saturate(1.7) contrast(1.05)',
  background: 'saturate(1.35) contrast(1.12) brightness(0.96) hue-rotate(18deg)',
  style: 'sepia(0.35) saturate(0.7) contrast(1.12) brightness(1.04)',
};

interface LogEntry {
  t: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

interface AppliedConfig {
  scene: SceneId;
  prompt: string;
  imageSrc: string;
}

interface PendingSwitch extends AppliedConfig {
  seqId?: number;
}

interface SessionInfo {
  localId?: string;
  liveId: string;
  demo: boolean;
  startedAtIso: string;
  liveDurationSec?: number;
}

interface ErrorState {
  message: string;
  hint?: string;
  traceId?: string;
}

const STEPS = ['创建会话', '控制通道', '接入 RTC', '克隆画面'];

function filterFor(scene: SceneId): string {
  return DEMO_FILTERS[scene];
}

/* ------------------------------------------------------------------ */
/* 页面主体                                                             */
/* ------------------------------------------------------------------ */

export function StudioPage() {
  const { activeKey, settings, refreshSessions, syncSession, upsertSession, toast, refreshBootstrap } = useApp();
  const demoMode = settings.demoMode || !activeKey;

  /* ---- 配置草稿 ---- */
  const [sceneId, setSceneId] = useState<SceneId>('character');
  const [prompt, setPrompt] = useState(SCENES[0].prompt);
  const [image, setImage] = useState<ImageSel | null>({
    type: 'preset',
    src: SCENES[0].sampleImage,
    label: SCENES[0].sampleName,
  });
  const [resolution, setResolution] = useState<Resolution>('720p');
  const [aspectMode, setAspectMode] = useState<OutputAspect>('16:9');
  const [rtmpText, setRtmpText] = useState('');
  const [rtmpOpen, setRtmpOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect>(() => {
    try {
      return normalizeCropRect(JSON.parse(localStorage.getItem('clone-live:crop') || 'null'));
    } catch {
      return { ...DEFAULT_CROP_RECT };
    }
  });
  const [cropZoom, setCropZoom] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captureLabel, setCaptureLabel] = useState('');
  const [captureMeta, setCaptureMeta] = useState<{ width: number; height: number } | null>(null);

  /* ---- 直播状态 ---- */
  const [phase, setPhase] = useState<LiveState>('idle');
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState<ErrorState | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([
    { t: new Date().toISOString(), level: 'info', message: '准备就绪：先在上方选择要采集的窗口并框选克隆区域' },
  ]);
  const [sessionMeta, setSessionMeta] = useState<{
    liveId: string;
    localId: string | null;
    liveDurationSec: number | null;
    demo: boolean;
  } | null>(null);
  const [applied, setApplied] = useState<AppliedConfig | null>(null);
  const [remoteReady, setRemoteReady] = useState(false);
  const [localReady, setLocalReady] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [lastSummary, setLastSummary] = useState<LiveSession | null>(null);
  const [cinema, setCinema] = useState(false);
  const [cinemaHint, setCinemaHint] = useState(true);
  const [copiedId, setCopiedId] = useState(false);

  /* ---- refs ---- */
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const captureVideoRef = useRef<HTMLVideoElement>(null);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const cloneCanvasRef = useRef<HTMLCanvasElement>(null);
  const pipelineRef = useRef<ClonePipeline | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const rtcRef = useRef<RtcController | null>(null);
  const sessionRef = useRef<SessionInfo | null>(null);
  const rtcDataRef = useRef<{ rtc: RtcCredentials; renderUid: string } | null>(null);
  const phaseRef = useRef<LiveState>('idle');
  const liveStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const switchTimerRef = useRef<number | null>(null);
  const initNoticeTimerRef = useRef<number | null>(null);
  const cinemaTimerRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const submittedRef = useRef<AppliedConfig | null>(null);
  const pendingSwitchRef = useRef<PendingSwitch | null>(null);
  const cropRef = useRef<CropRect>(cropRect);
  const logBoxRef = useRef<HTMLDivElement>(null);
  cropRef.current = cropRect;

  const scene = sceneById(sceneId);
  const SceneIcon = SCENE_ICONS[sceneId];
  const appliedScene = sceneById(applied?.scene ?? sceneId);
  const AppliedIcon = SCENE_ICONS[appliedScene.id];
  const promptBytes = utf8Bytes(prompt);
  const rtmpList = normalizeRtmpUrls(rtmpText);
  const rtmpError = validateRtmpUrls(rtmpList);

  const isLive = phase === 'live';
  const isStarting = phase === 'creating' || phase === 'connecting' || phase === 'warming' || phase === 'joining';
  const isEnding = phase === 'ending';
  const locked = phase !== 'idle' && phase !== 'live';
  const dirty = !!(
    isLive &&
    applied &&
    (applied.scene !== sceneId ||
      applied.prompt.trim() !== prompt.trim() ||
      applied.imageSrc !== (image?.src ?? ''))
  );

  const elapsedCost = useMemo(() => estimateCost(isLive || isEnding ? elapsed : 0), [elapsed, isLive, isEnding]);
  const stageAspectRatio = aspectMode === '16:9' ? 16 / 9 : aspectMode === '9:16' ? 9 / 16 : 1;
  const stageAspectCss = aspectMode === '16:9' ? '16 / 9' : aspectMode === '9:16' ? '9 / 16' : '1 / 1';

  const activeStep = (() => {
    if (phase === 'creating') return 0;
    if (phase === 'connecting' || phase === 'warming') return 1;
    if (phase === 'joining') return 2;
    if (phase === 'live') return remoteReady ? 3 : 3;
    return -1;
  })();

  /* ---- 基础状态同步 ---- */
  function setPhaseBoth(p: LiveState) {
    phaseRef.current = p;
    setPhase(p);
  }

  function addLog(level: LogEntry['level'], message: string) {
    setLogs((prev) => [...prev.slice(-79), { t: new Date().toISOString(), level, message }]);
  }

  function startTimer() {
    liveStartRef.current = Date.now();
    setElapsed(0);
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - liveStartRef.current) / 1000)));
    }, 500);
  }

  function stopTimer() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function clearSwitchTimer() {
    if (switchTimerRef.current) {
      window.clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
  }

  function clearInitNotice() {
    if (initNoticeTimerRef.current) {
      window.clearTimeout(initNoticeTimerRef.current);
      initNoticeTimerRef.current = null;
    }
  }

  useEffect(() => {
    const box = logBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [logs.length]);

  // 安装 getUserMedia 钩子：克隆直播期间让 AliRTC SDK 拿到画布流（窗口选区）而不是摄像头
  useEffect(() => installGetUserMediaHook(), []);

  // 进入克隆直播页时自动向 Vidu 刷新一次余额/并发，避免充值后仍显示旧的缓存值
  useEffect(() => {
    if (!activeKey?.id || settings.demoMode) return;
    let cancelled = false;
    (async () => {
      try {
        await api.verifyKey(activeKey.id);
        if (!cancelled) await refreshBootstrap();
      } catch {
        /* 静默失败：保留上次缓存的余额信息 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeKey?.id, settings.demoMode, refreshBootstrap]);

  // 记住自由选区
  useEffect(() => {
    try {
      localStorage.setItem('clone-live:crop', JSON.stringify(cropRect));
    } catch {
      /* ignore */
    }
  }, [cropRect]);

  // 纯净画面提示自动隐藏
  useEffect(() => {
    if (!cinema) return;
    setCinemaHint(true);
    if (cinemaTimerRef.current) window.clearTimeout(cinemaTimerRef.current);
    cinemaTimerRef.current = window.setTimeout(() => setCinemaHint(false), 3200);
    return () => {
      if (cinemaTimerRef.current) window.clearTimeout(cinemaTimerRef.current);
    };
  }, [cinema]);

  // Esc 退出纯净画面
  useEffect(() => {
    if (!cinema) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCinema(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cinema]);

  // 离开页面时：关闭 WS（后端会自动向上游挂断），释放 RTC、画布管线与窗口采集
  useEffect(() => {
    return () => {
      stopTimer();
      clearSwitchTimer();
      clearInitNotice();
      try {
        wsRef.current?.close();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
      void rtcRef.current?.dispose();
      rtcRef.current = null;
      const pipeline = pipelineRef.current;
      pipelineRef.current = null;
      if (pipeline) {
        if (window.__cloneLiveCameraProvider === pipeline.provider) delete window.__cloneLiveCameraProvider;
        pipeline.stop();
      }
      const captureStream = captureStreamRef.current;
      captureStreamRef.current = null;
      captureStream?.getTracks().forEach((t) => t.stop());
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (captureVideoRef.current) captureVideoRef.current.srcObject = null;
    };
  }, []);

  function stopClonePipeline() {
    const pipeline = pipelineRef.current;
    pipelineRef.current = null;
    if (!pipeline) return;
    if (window.__cloneLiveCameraProvider === pipeline.provider) delete window.__cloneLiveCameraProvider;
    pipeline.stop();
  }

  /* ---- 清理媒体 / WS / RTC ---- */
  async function cleanupMedia() {
    clearSwitchTimer();
    clearInitNotice();
    pendingSwitchRef.current = null;
    setSwitching(false);
    stopTimer();
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    const rtc = rtcRef.current;
    rtcRef.current = null;
    if (rtc) await rtc.dispose();
    stopClonePipeline();
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    rtcDataRef.current = null;
    setRemoteReady(false);
    setLocalReady(false);
  }

  /* ---- 结束真实直播（由 WS 事件、失败、挂断或兜底触发） ---- */
  function finishReal(reason: string) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const info = sessionRef.current;
    stopTimer();
    clearSwitchTimer();
    clearInitNotice();
    setSwitching(false);
    setCinema(false);
    setPhaseBoth('ending');
    const label = HANGUP_REASON_LABEL[reason] ?? reason;
    addLog(['user_end', 'user_hangup', 'server_hangup', 'timeout'].includes(reason) ? 'info' : 'warn', `直播已结束：${label}`);

    void cleanupMedia().finally(async () => {
      sessionRef.current = null;
      setElapsed(0);
      setApplied(null);
      setPhaseBoth('idle');
      if (reason === 'audit_violation') {
        toast('danger', '内容审核未通过，直播已结束', '请调整提示词或参考图后再重新开始');
      } else if (reason === 'credit_insufficient') {
        toast('danger', '积分不足，直播已结束', '请充值后重新开始');
      } else if (!['user_end', 'user_hangup', 'server_hangup', 'timeout'].includes(reason)) {
        toast('warn', '直播会话已结束', label);
      }
      if (info?.localId) {
        refreshSessions().catch(() => {});
        window.setTimeout(async () => {
          const updated = await syncSession(info.localId!);
          if (updated) {
            setLastSummary(updated);
            upsertSession(updated);
          }
        }, 1200);
      }
    });
  }

  /* ---- 直播中切换结果 ---- */
  function handleSwitchResult(ev: { seqId: number; success: boolean; code?: string; message?: string }) {
    const pending = pendingSwitchRef.current;
    if (pending?.seqId !== undefined && ev.seqId !== pending.seqId) {
      // 旧请求的迟到结果，忽略
      return;
    }
    clearSwitchTimer();
    setSwitching(false);
    pendingSwitchRef.current = null;
    if (ev.success) {
      if (pending) {
        setApplied({ scene: pending.scene, prompt: pending.prompt, imageSrc: pending.imageSrc });
      }
      addLog('info', `效果切换成功：${pending ? sceneById(pending.scene).name : ''}`);
      toast('ok', '效果已切换', pending ? `当前效果：${sceneById(pending.scene).name}` : undefined);
    } else {
      const codeLabel = ev.code ? (EDITING_ERROR_LABEL[ev.code] ?? ev.code) : '';
      const detail = [codeLabel, ev.message].filter(Boolean).join(' · ') || '平台未返回原因，请调整后重试';
      addLog('error', `效果切换失败：${detail}`);
      toast('danger', '效果切换失败', detail);
    }
  }

  /* ---- WS 事件分发 ---- */
  function handleWsEvent(ev: ServerWsEvent) {
    switch (ev.type) {
      case 'status':
        if (ev.state === 'connecting') {
          setPhaseBoth('connecting');
          setStatusText('正在连接 Vidu 控制通道…');
          addLog('info', '正在连接 Vidu 控制通道…');
        } else if (ev.state === 'initializing') {
          setPhaseBoth('connecting');
          setStatusText('控制通道已连接，正在初始化编辑会话…');
          addLog('info', '控制通道已连接，正在初始化编辑会话…');
        } else if (ev.state === 'warming') {
          setPhaseBoth('warming');
          setStatusText(ev.message ?? INIT_ERROR_LABEL.NOT_READY);
          addLog('info', ev.message ?? '编辑服务预热中，请稍候…');
        } else if (ev.state === 'ready') {
          if (finishedRef.current || phaseRef.current === 'ending') return;
          clearInitNotice();
          setPhaseBoth('joining');
          setStatusText('控制通道就绪，正在加入 RTC 房间…');
          addLog('info', '控制通道初始化成功，开始接入 RTC…');
          void joinRtcAndPublish();
        } else if (ev.state === 'ending') {
          if (phaseRef.current !== 'idle') setPhaseBoth('ending');
        }
        break;
      case 'switch_sent':
        if (pendingSwitchRef.current) pendingSwitchRef.current.seqId = ev.seqId;
        break;
      case 'switch_result':
        handleSwitchResult(ev);
        break;
      case 'hangup':
        addLog('warn', `收到结束事件：${HANGUP_REASON_LABEL[ev.reason] ?? ev.reason}`);
        finishReal(ev.reason);
        break;
      case 'error':
        clearInitNotice();
        addLog('error', ev.message);
        if (phaseRef.current === 'live') {
          toast('danger', '操作失败', ev.message);
        } else {
          setError({ message: ev.message });
          finishReal('client_error');
        }
        break;
      case 'log':
        addLog(ev.level, ev.message);
        break;
    }
  }

  /* ---- 窗口采集与自由选区 ---- */
  async function pickWindow() {
    if (locked) return;
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('当前浏览器不支持窗口采集，请使用新版 Chrome / Edge');
      }
      const opts = {
        video: { frameRate: { ideal: 30 } },
        audio: false,
        preferCurrentTab: false,
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
      } as unknown as DisplayMediaStreamOptions;
      const stream: MediaStream = await navigator.mediaDevices.getDisplayMedia(opts);
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error('没有拿到窗口视频轨道');
      }
      const prev = captureStreamRef.current;
      captureStreamRef.current = stream;
      track.addEventListener('ended', () => {
        if (captureStreamRef.current === stream) {
          addLog('warn', '窗口采集被结束（窗口关闭或点击了浏览器的停止共享）');
          stopCapture();
        }
      });
      if (prev) prev.getTracks().forEach((t) => t.stop());
      const v = captureVideoRef.current;
      if (v) {
        v.srcObject = stream;
        v.muted = true;
        await v.play().catch(() => {});
      }
      setCapturing(true);
      setCaptureLabel(track.label || '已选择的窗口');
      setCaptureMeta(null);
      setCropZoom(false);
      setError(null);
      addLog('info', `已开始采集窗口：${track.label || '未命名窗口'}`);
      toast('ok', '窗口采集已开始', '在「采集画面 · 自由选区」里拖动蓝框，框出要克隆的区域');
    } catch (err) {
      const e = err as Error;
      if (e.name === 'NotAllowedError' || e.name === 'AbortError') {
        addLog('info', '已取消选择窗口');
      } else {
        addLog('error', `窗口采集失败：${e.message}`);
        toast('danger', '窗口采集失败', e.message);
      }
    }
  }

  function stopCapture() {
    const stream = captureStreamRef.current;
    if (!stream) return;
    captureStreamRef.current = null;
    stream.getTracks().forEach((t) => t.stop());
    if (captureVideoRef.current) captureVideoRef.current.srcObject = null;
    setCapturing(false);
    setCaptureLabel('');
    setCaptureMeta(null);
    setCropZoom(false);
    addLog('info', '窗口采集已停止');
    if (phaseRef.current === 'live') {
      void handleStop();
    } else if (phaseRef.current !== 'idle' && phaseRef.current !== 'ending' && sessionRef.current) {
      finishReal('capture_ended');
    }
  }

  /* ---- 加入 RTC 并推送画布中的选区画面 ---- */
  async function joinRtcAndPublish() {
    const info = sessionRef.current;
    const rtcData = rtcDataRef.current;
    const localVideo = localVideoRef.current;
    const remoteVideo = remoteVideoRef.current;
    if (!info || !rtcData || !localVideo || !remoteVideo) return;

    const captureVideo = captureVideoRef.current;
    const cloneCanvas = cloneCanvasRef.current;
    if (!captureStreamRef.current || !captureVideo || !captureVideo.videoWidth || !cloneCanvas) {
      addLog('error', '窗口采集已停止，无法继续直播');
      setError({
        message: '窗口采集已停止，无法继续直播',
        hint: '请重新选择要采集的窗口，等待画面出现后再开始克隆直播',
      });
      finishReal('capture_missing');
      return;
    }

    let pipeline: ClonePipeline;
    try {
      pipeline = createClonePipeline({
        video: captureVideo,
        canvas: cloneCanvas,
        getRect: () => cropRef.current,
        resolution,
        aspect: aspectMode,
      });
    } catch (err) {
      const message = (err as Error).message || '创建克隆画布失败';
      addLog('error', `创建克隆画布失败：${message}`);
      setError({ message: `创建克隆画布失败：${message}` });
      finishReal('canvas_failed');
      return;
    }
    pipelineRef.current = pipeline;
    window.__cloneLiveCameraProvider = pipeline.provider;
    addLog('info', `克隆画布已就绪：${pipeline.width}×${pipeline.height}（按当前选区比例）`);
    addLog('info', '已将画布流注入 RTC 摄像头采集（getUserMedia 钩子）');

    try {
      const controller = new RtcController(
        rtcData.rtc,
        rtcData.renderUid,
        {
          localVideo,
          remoteVideo,
          captureConfig: { width: pipeline.width, height: pipeline.height, frameRate: 25 },
        },
        {
        onLog: (level, message) => addLog(level, message),
        onRemoteReady: () => {
          if (finishedRef.current) return;
          setRemoteReady(true);
          addLog('info', '克隆画面已到达并开始播放');
        },
        onRemoteOffline: () => {
          setRemoteReady(false);
          addLog('warn', '克隆画面发布者已下线');
        },
        onBye: () => {
          finishReal('rtc_bye');
        },
        onAuthExpired: () => {
          addLog('error', 'RTC 凭证已过期，直播结束');
          finishReal('auth_expired');
        },
        },
      );
      rtcRef.current = controller;
      await controller.join();
      if (finishedRef.current) {
        await controller.dispose();
        return;
      }
      setLocalReady(true);
      startTimer();
      if (submittedRef.current) setApplied(submittedRef.current);
      setPhaseBoth('live');
      setStatusText('');
      setError(null);
      addLog('info', '克隆直播已开始：选区画面正在推送到 Vidu，克隆画面到达后自动显示');
      toast('ok', '克隆直播已开始', '选区画面正在送入 Vidu，等待克隆画面到达');
    } catch (err) {
      const message = (err as Error).message;
      addLog('error', `RTC 接入失败：${message}`);
      setError({
        message: `RTC 接入失败：${message}`,
        hint: '请确认网络能访问阿里云 RTC，并使用新版 Chrome / Edge',
      });
      try {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ action: 'hangup' }));
      } catch {
        /* ignore */
      }
      finishReal('rtc_failed');
    }
  }

  /* ---- 开始直播 ---- */
  async function handleStart() {
    if (phaseRef.current !== 'idle') return;
    setError(null);
    setLastSummary(null);

    if (!image) {
      setError({ message: '请先选择一张参考图' });
      return;
    }
    if (!prompt.trim()) {
      setError({ message: '提示词不能为空' });
      return;
    }
    if (promptBytes > LIMITS.promptBytes) {
      setError({ message: `提示词超过上限：最多 ${LIMITS.promptBytes} 字节（当前 ${promptBytes} 字节）` });
      return;
    }
    if (!capturing || !captureStreamRef.current || !captureVideoRef.current || !captureVideoRef.current.videoWidth) {
      setError({
        message: '请先选择要采集的窗口并点击「开始采集」',
        hint: '在页面上方的「采集窗口」里选择一个窗口，再框选要克隆的区域',
      });
      return;
    }

    if (demoMode) {
      await startDemo();
      return;
    }
    if (!activeKey) {
      setError({ message: '还没有可用的 API Key', hint: '请到「密钥与设置」添加 Vidu API Key 后再开始' });
      return;
    }

    finishedRef.current = false;
    setPhaseBoth('creating');
    setStatusText('正在解析参考图…');

    let created = false;
    try {
      const apiImage = await resolveImage(image);
      const config: LiveConfig = {
        scene: sceneId,
        prompt: prompt.trim(),
        image: apiImage,
        resolution,
        rtmpUrls: rtmpList,
      };
      const issues = validateLiveConfig(config).filter((i) => i.level === 'error');
      if (issues.length > 0) {
        setError({ message: issues[0].message });
        setPhaseBoth('idle');
        return;
      }
      submittedRef.current = { scene: sceneId, prompt: prompt.trim(), imageSrc: image.src };

      setStatusText('正在创建直播会话…');
      addLog(
        'info',
        `请求创建 ${MODEL} 实时编辑会话（${scene.name} · ${resolution}${rtmpList.length ? ` · RTMP × ${rtmpList.length}` : ''}）`,
      );
      const res: CreateLiveResponse = await api.createLive(config);
      created = true;
      sessionRef.current = {
        localId: res.session.id,
        liveId: res.session.liveId,
        demo: false,
        startedAtIso: res.session.createdAt,
        liveDurationSec: res.liveDurationSec,
      };
      rtcDataRef.current = { rtc: res.rtc, renderUid: res.renderUid };
      setSessionMeta({
        liveId: res.session.liveId,
        localId: res.session.id,
        liveDurationSec: res.liveDurationSec,
        demo: false,
      });
      addLog('info', `会话已创建：live_id=${res.session.liveId}，最长 ${res.liveDurationSec} 秒`);
      addLog('info', `RTC 渲染用户：${res.renderUid}${res.rtc.provider ? ` · 供应商 ${res.rtc.provider}` : ''}`);

      if (!captureStreamRef.current) {
        addLog('warn', '窗口采集已停止，取消本次直播');
        finishReal('capture_ended');
        return;
      }

      setPhaseBoth('connecting');
      setStatusText('正在连接控制通道…');
      const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${wsProto}://${location.host}/ws/live?session=${encodeURIComponent(res.session.id)}`);
      wsRef.current = ws;
      ws.onopen = () => addLog('info', '浏览器控制通道已连接');
      ws.onmessage = (e) => {
        try {
          handleWsEvent(JSON.parse(String(e.data)) as ServerWsEvent);
        } catch {
          /* ignore malformed frame */
        }
      };
      ws.onerror = () => addLog('warn', '浏览器控制通道出现网络错误');
      ws.onclose = () => {
        if (finishedRef.current) return;
        const p = phaseRef.current;
        if (p === 'idle' || p === 'ending') return;
        addLog('error', '控制通道已断开');
        setError({ message: '控制通道已断开，请重新开始直播' });
        finishReal('connection_closed');
      };
      clearInitNotice();
      initNoticeTimerRef.current = window.setTimeout(() => {
        initNoticeTimerRef.current = null;
        if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
          addLog('info', '等待 Vidu 返回控制通道初始化结果（编辑服务预热可能需要一些时间）…');
        }
      }, 3000);
    } catch (err) {
      const e = err as ApiError;
      const message = e.message || '创建直播会话失败';
      addLog('error', message);
      setError({ message, hint: e.hint, traceId: e.traceId });
      toast('danger', '创建直播会话失败', [message, e.hint].filter(Boolean).join(' · '));
      if (created) finishReal('start_failed');
      else setPhaseBoth('idle');
    }
  }

  /* ---- 演示模式：窗口选区画布 + CSS 滤镜 ---- */
  async function startDemo() {
    setError(null);
    finishedRef.current = false;
    setPhaseBoth('creating');
    setStatusText('正在准备克隆画布…');
    const submitted: AppliedConfig = { scene: sceneId, prompt: prompt.trim(), imageSrc: image?.src ?? '' };
    submittedRef.current = submitted;
    try {
      const captureVideo = captureVideoRef.current;
      const cloneCanvas = cloneCanvasRef.current;
      if (!captureStreamRef.current || !captureVideo || !captureVideo.videoWidth || !cloneCanvas) {
        throw new Error('请先选择要采集的窗口并点击「开始采集」');
      }
      const pipeline = createClonePipeline({
        video: captureVideo,
        canvas: cloneCanvas,
        getRect: () => cropRef.current,
        resolution,
        aspect: aspectMode,
      });
      pipelineRef.current = pipeline;
      addLog('info', `克隆画布已就绪：${pipeline.width}×${pipeline.height}（按当前选区比例）`);
      const lv = localVideoRef.current;
      const rv = remoteVideoRef.current;
      if (lv) {
        lv.srcObject = pipeline.baseStream;
        lv.muted = true;
        await lv.play().catch(() => {});
      }
      if (rv) {
        rv.srcObject = pipeline.baseStream;
        rv.muted = true;
        await rv.play().catch(() => {});
      }
      const info: SessionInfo = {
        liveId: `demo-${Date.now().toString(36)}`,
        demo: true,
        startedAtIso: new Date().toISOString(),
      };
      sessionRef.current = info;
      setSessionMeta({ liveId: info.liveId, localId: null, liveDurationSec: null, demo: true });
      setLocalReady(true);
      setRemoteReady(true);
      setApplied(submitted);
      startTimer();
      setPhaseBoth('live');
      setStatusText('');
      addLog('info', '演示模式已开始：采集窗口选区 → 画布 → 滤镜模拟克隆画面');
      addLog('info', '演示模式不调用 Vidu API、不消耗积分；在「密钥与设置」填入 Key 可体验真实克隆');
      toast('info', '演示模式已开始', '选区画面由本机画布 + 滤镜模拟，非 Vidu 真实生成');
    } catch (err) {
      addLog('error', `演示模式启动失败：${(err as Error).message}`);
      setError({
        message: (err as Error).message || '演示模式启动失败',
        hint: '请先在上方选择要采集的窗口并点击「开始采集」',
      });
      setPhaseBoth('idle');
      await cleanupMedia();
    }
  }

  /* ---- 直播中应用切换 ---- */
  async function handleApplySwitch() {
    if (!isLive || switching) return;
    if (!image) {
      toast('danger', '请先选择一张参考图');
      return;
    }
    if (!prompt.trim()) {
      toast('danger', '提示词不能为空');
      return;
    }
    if (promptBytes > LIMITS.promptBytes) {
      toast('danger', '提示词过长', `最多 ${LIMITS.promptBytes} 字节（当前 ${promptBytes} 字节）`);
      return;
    }
    const pending: PendingSwitch = { scene: sceneId, prompt: prompt.trim(), imageSrc: image.src };

    if (demoMode) {
      setSwitching(true);
      pendingSwitchRef.current = pending;
      addLog('info', `演示模式：正在切换到「${scene.name}」…`);
      clearSwitchTimer();
      switchTimerRef.current = window.setTimeout(() => {
        switchTimerRef.current = null;
        pendingSwitchRef.current = null;
        setSwitching(false);
        setApplied(pending);
        addLog('info', `演示模式：已切换为「${sceneById(pending.scene).name}」（滤镜模拟）`);
        toast('ok', '效果已切换', `当前效果：${sceneById(pending.scene).name}（演示滤镜）`);
      }, 750);
      return;
    }

    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      toast('danger', '控制通道未连接', '请等待直播稳定后再切换效果');
      return;
    }

    setSwitching(true);
    pendingSwitchRef.current = pending;
    try {
      const apiImage = await resolveImage(image);
      const err = validateSwitchPayload(prompt, [apiImage]);
      if (err) throw new Error(err);
      ws.send(JSON.stringify({ action: 'switch', prompt: prompt.trim(), images: [apiImage], enhance: true }));
      addLog('info', `已发送切换指令：${sceneById(pending.scene).name}（等待平台确认）`);
      clearSwitchTimer();
      switchTimerRef.current = window.setTimeout(() => {
        switchTimerRef.current = null;
        setSwitching(false);
        addLog('warn', '暂未收到执行结果，画面可能仍在处理中');
        toast('warn', '暂未收到执行结果', '平台可能仍在处理，请观察克隆画面；可稍后再试');
      }, 12_000);
    } catch (e) {
      setSwitching(false);
      pendingSwitchRef.current = null;
      toast('danger', '切换效果失败', (e as Error).message);
    }
  }

  /* ---- 结束直播 ---- */
  async function handleStop() {
    const info = sessionRef.current;
    if (!info) return;

    if (info.demo) {
      if (phaseRef.current !== 'live') return;
      const endedMs = Date.now();
      const startedMs = liveStartRef.current || endedMs;
      const durationSec = Math.max(0, Math.round((endedMs - startedMs) / 1000));
      const activeConfig =
        applied ?? submittedRef.current ?? { scene: sceneId, prompt, imageSrc: image?.src ?? '' };
      setPhaseBoth('ending');
      addLog('info', '正在结束演示直播…');
      setCinema(false);
      await cleanupMedia();
      sessionRef.current = null;
      setApplied(null);
      setElapsed(0);
      setPhaseBoth('idle');
      try {
        const res = await api.recordDemo({
          scene: activeConfig.scene,
          prompt: activeConfig.prompt,
          resolution,
          startedAt: new Date(startedMs).toISOString(),
          endedAt: new Date(endedMs).toISOString(),
          durationSec,
        });
        upsertSession(res.session);
        setLastSummary(res.session);
        addLog('info', `演示场次已记录：${durationSec} 秒 ≈ ${res.session.creditsCost} 积分（演示不扣费）`);
      } catch {
        /* 忽略记录失败 */
      }
      return;
    }

    setPhaseBoth('ending');
    addLog('info', '正在结束直播并挂断…');
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ action: 'hangup' }));
      window.setTimeout(() => {
        if (phaseRef.current !== 'idle') finishReal('user_end');
      }, 3000);
    } else {
      finishReal('user_end');
    }
  }

  /* ---- 场景 / 参考图 / 提示词 交互 ---- */
  function selectScene(id: SceneId) {
    if (locked) return;
    const next = sceneById(id);
    setSceneId(id);
    setPrompt(next.prompt);
    setError(null);
    setImage((prev) =>
      !prev || prev.type === 'preset'
        ? { type: 'preset', src: next.sampleImage, label: next.sampleName }
        : prev,
    );
  }

  function useSample() {
    if (locked) return;
    setImage({ type: 'preset', src: scene.sampleImage, label: scene.sampleName });
    setUrlOpen(false);
    setError(null);
  }

  function applyUrl() {
    if (locked) return;
    const v = urlInput.trim();
    const err = validateImageRef(v);
    if (err) {
      toast('danger', '图片链接不可用', err);
      return;
    }
    setImage({ type: 'url', src: v, label: '图片链接' });
    setUrlOpen(false);
    setError(null);
  }

  async function handleFile(file: File | undefined) {
    if (!file || locked) return;
    setUploading(true);
    try {
      const { dataUri } = await compressImageFile(file);
      setImage({ type: 'data', src: dataUri, label: file.name });
      setUrlOpen(false);
      setError(null);
      addLog('info', `已处理参考图：${file.name}`);
      toast('ok', '参考图已就绪', file.name);
    } catch (err) {
      toast('danger', '参考图处理失败', (err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function copyLiveId() {
    if (!sessionMeta?.liveId) return;
    try {
      await copyText(sessionMeta.liveId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      /* ignore */
    }
  }

  const imageTypeLabel = image ? (image.type === 'preset' ? '示例' : image.type === 'data' ? '本地上传' : '图片链接') : '未选择';
  const currentBalance = activeKey?.account?.totalCredits ?? null;
  const totalSecondsNow = isLive || isEnding ? elapsed : 0;

  /* ------------------------------------------------------------------ */
  return (
    <div className="space-y-5">
      {/* 顶栏标题 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-tight text-t1">克隆直播</h1>
            {demoMode ? (
              <Badge tone="mint" dot>
                演示模式 · 不调用 API
              </Badge>
            ) : (
              <Badge tone="accent" dot>
                {MODEL} 实时编辑
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[12.5px] text-t3">
            {demoMode
              ? '采集任意窗口 → 自由框选要克隆的区域 → 用本机滤镜模拟克隆效果；填入 Vidu API Key 后可体验真实的实时角色 / 穿搭 / 场景替换。'
              : '采集任意窗口并框选区域，实时送进 Vidu S3-Editing，克隆后的画面回到这里预览，可推流到直播平台或交给 OBS 虚拟摄像头。'}
          </p>
        </div>
        {sessionMeta && (
          <div className="flex items-center gap-2 rounded-xl border border-line bg-bg1/70 px-3 py-2 text-[11.5px] text-t3">
            <span>live_id</span>
            <span className="max-w-[220px] truncate font-mono text-t2">{sessionMeta.liveId}</span>
            <button onClick={() => void copyLiveId()} className="text-t2 hover:text-accent" title="复制 live_id">
              {copiedId ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* 采集窗口工具条 */}
      <div className="panel flex flex-wrap items-center gap-2.5 px-4 py-3">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-t2">
          <MonitorPlay className="size-4 text-mint" />
          采集窗口
        </div>
        <button
          type="button"
          disabled={locked}
          onClick={() => void pickWindow()}
          className="flex h-9 min-w-[220px] max-w-[420px] flex-1 items-center justify-between gap-2 rounded-xl border border-line bg-bg2 px-3 text-left text-[12.5px] text-t1 transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50 sm:w-[320px] sm:flex-none"
          title={capturing ? '点击重新选择窗口' : '打开浏览器的窗口选择器'}
        >
          <span className={clsx('truncate', !capturing && 'text-t3')}>
            {capturing ? captureLabel || '正在采集窗口…' : '选择要采集的窗口…'}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-t3" />
        </button>
        {!capturing ? (
          <Button
            variant="primary"
            size="sm"
            icon={<Play className="size-3.5" />}
            disabled={locked}
            onClick={() => void pickWindow()}
          >
            开始采集
          </Button>
        ) : (
          <Button
            variant="danger"
            size="sm"
            icon={<Square className="size-3.5" />}
            disabled={locked}
            onClick={stopCapture}
          >
            停止采集
          </Button>
        )}
        <div className="flex items-center gap-2 border-l border-line pl-2.5">
          <span className="whitespace-nowrap text-[12px] text-t3">输出分辨率</span>
          <Segmented
            value={resolution}
            onChange={setResolution}
            disabled={phase !== 'idle'}
            size="sm"
            className="w-[158px] shrink-0"
            options={[
              { value: '720p', label: '720p' },
              { value: '1080p', label: '1080p' },
            ]}
          />
          <span className="ml-1.5 whitespace-nowrap text-[12px] text-t3">输出画幅</span>
          <select
            value={aspectMode}
            onChange={(e) => setAspectMode(e.target.value as OutputAspect)}
            disabled={phase !== 'idle'}
            className="h-7 cursor-pointer rounded-lg border border-line bg-bg2 px-2 text-[12px] text-t1 outline-none transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
            title="输出画幅：横屏 16:9 / 竖屏 9:16 / 方屏 1:1"
          >
            {(['16:9', '9:16', '1:1'] as OutputAspect[]).map((a) => (
              <option key={a} value={a}>
                {OUTPUT_ASPECT_LABEL[a]}
              </option>
            ))}
          </select>
        </div>
        <span className="ml-auto text-[11.5px] text-t3">
          {capturing
            ? `正在采集：${captureLabel || '已选窗口'}${captureMeta ? ` · ${captureMeta.width}×${captureMeta.height}` : ''}`
            : '未开始采集 · 点击后在浏览器弹窗里选择一个应用窗口（实时编辑仅支持 720p / 1080p，均为 1 积分/秒）'}
        </span>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[392px_minmax(0,1fr)]">
        {/* ==================== 左列：直播配置 + 小贴士 ==================== */}
        <aside className="min-w-0 space-y-4">
          <div className="panel p-4.5 md:p-5">
            {/* 标题 */}
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wand2 className="size-4 text-accent" />
                <h2 className="text-[14.5px] font-semibold text-t1">直播配置</h2>
              </div>
              {isLive ? (
                dirty ? (
                  <Badge tone="warn" dot>
                    有未应用的修改
                  </Badge>
                ) : (
                  <Badge tone="ok" dot>
                    效果已生效
                  </Badge>
                )
              ) : (
                <span className="text-[11.5px] text-t3">开始前可随意调整</span>
              )}
            </div>

            {error && (
              <div className="relative mb-4">
                <Callout
                  tone="danger"
                  icon={<CircleAlert className="size-4 text-danger" />}
                  title={error.message}
                >
                  {error.hint && <p className="mt-0.5">{error.hint}</p>}
                  {error.traceId && (
                    <p className="mt-1 font-mono text-[11px] text-t3">trace_id: {error.traceId}</p>
                  )}
                </Callout>
                <button
                  onClick={() => setError(null)}
                  className="absolute right-2 top-2 text-t3 hover:text-t2"
                  title="关闭"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            {/* 场景选择 */}
            <FieldLabel right={isLive ? '直播中切换需点下方「应用切换」' : '4 种实时克隆效果'}>
              直播场景
            </FieldLabel>
            <div className="grid grid-cols-4 gap-2">
              {SCENES.map((s) => {
                const Icon = SCENE_ICONS[s.id];
                const active = s.id === sceneId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={locked}
                    onClick={() => selectScene(s.id)}
                    className={clsx(
                      'group relative flex flex-col items-center gap-1.5 overflow-hidden rounded-xl border px-1 py-2.5 text-center transition-all',
                      active
                        ? 'border-transparent bg-bg2 ring-1 ring-accent/70'
                        : 'border-line bg-bg2/50 hover:border-line-strong hover:bg-bg2',
                      locked && 'cursor-not-allowed opacity-55',
                    )}
                    title={`${s.name} · ${s.desc}`}
                  >
                    {active && (
                      <span
                        className="pointer-events-none absolute -right-6 -top-6 size-16 rounded-full opacity-25 blur-xl"
                        style={{ background: s.accent }}
                      />
                    )}
                    <span
                      className="relative grid size-8 place-items-center rounded-lg"
                      style={{ background: `${s.accent}1f`, color: s.accent }}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="relative text-[11.5px] font-medium text-t1">{s.name}</span>
                    {active && (
                      <span className="absolute right-1.5 top-1.5 grid size-3.5 place-items-center rounded-full bg-accent text-white">
                        <Check className="size-2" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-t3">{scene.desc}</p>

            {/* 参考图 */}
            <div className="mt-3.5">
              <FieldLabel
                right={
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={clsx(
                        'size-1.5 rounded-full',
                        imageTypeLabel === '示例'
                          ? 'bg-accent'
                          : imageTypeLabel === '本地上传'
                            ? 'bg-mint'
                            : 'bg-warn',
                      )}
                    />
                    {imageTypeLabel}
                  </span>
                }
              >
                参考图 <span className="text-danger">*</span>
              </FieldLabel>
              <div className="flex gap-3 rounded-xl border border-line bg-bg2/50 p-2.5">
                <div className="relative size-[68px] shrink-0 overflow-hidden rounded-lg border border-line bg-bg3">
                  {image ? (
                    <img src={image.src} alt="参考图预览" className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-t3">
                      <ImagePlus className="size-5" />
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-t2" title={image?.label ?? ''}>
                      {image?.label ?? '尚未选择参考图'}
                    </p>
                    <p className="mt-0.5 truncate text-[10.5px] text-t3">
                      {image?.type === 'preset'
                        ? '内置示例图（已自动转为 Base64 发送）'
                        : image?.type === 'data'
                          ? `本地图片 · 解码后约 ${(base64DecodedBytes(image.src) / 1024 / 1024).toFixed(2)} MiB`
                          : image?.type === 'url'
                            ? '公网图片链接'
                            : '上传图片或填入链接'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handleFile(f);
                      }}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={locked || uploading}
                      loading={uploading}
                      icon={<Upload className="size-3" />}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploading ? '处理中…' : '上传'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={locked}
                      icon={<Link2 className="size-3" />}
                      onClick={() => {
                        setUrlOpen((v) => !v);
                        if (image?.type === 'url') setUrlInput(image.src);
                      }}
                    >
                      链接
                    </Button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={useSample}
                      className="ml-auto flex items-center gap-1.5 rounded-lg border border-line/80 px-1.5 py-1 text-[11px] text-t3 transition-colors hover:border-line-strong hover:text-t2 disabled:opacity-40"
                      title="使用当前场景的内置示例图"
                    >
                      <img src={scene.sampleImage} alt="" className="size-5 rounded object-cover" />
                      示例：{scene.sampleName}
                    </button>
                  </div>
                </div>
              </div>

              {urlOpen && (
                <div className="animate-in mt-2 flex gap-2">
                  <Input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://example.com/reference.jpg"
                    className="h-8 text-[12px]"
                    disabled={locked}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyUrl();
                    }}
                  />
                  <Button size="sm" variant="primary" disabled={!urlInput.trim() || locked} onClick={applyUrl}>
                    使用
                  </Button>
                </div>
              )}
              {urlOpen && (
                <p className="mt-1.5 text-[11px] leading-relaxed text-t3">
                  图片链接必须是公网可访问的 http(s) 地址，服务端（Vidu）需要能下载到它。
                </p>
              )}
            </div>

            {/* 提示词 */}
            <div className="mt-3.5">
              <FieldLabel
                right={
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => setPrompt(scene.prompt)}
                    className="inline-flex items-center gap-1 text-t3 transition-colors hover:text-accent disabled:opacity-40"
                  >
                    <RotateCcw className="size-3" />
                    恢复默认
                  </button>
                }
              >
                编辑提示词
              </FieldLabel>
              <Textarea
                rows={3}
                value={prompt}
                disabled={locked}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="描述你希望画面变成什么样……"
                className={clsx(
                  'resize-y text-[12.5px] leading-relaxed',
                  promptBytes > LIMITS.promptBytes && 'border-danger/60',
                )}
              />
              <div className="mt-1.5 flex items-start justify-between gap-2 text-[11px] text-t3">
                <span className="leading-relaxed">
                  用 <code className="rounded bg-bg3 px-1 font-mono text-t2">&lt;Image1&gt;</code> 引用参考图
                </span>
                <span
                  className={clsx(
                    'shrink-0 pt-0.5 tabular',
                    promptBytes > LIMITS.promptBytes && 'font-medium text-danger',
                  )}
                >
                  {promptBytes} / {LIMITS.promptBytes} 字节
                </span>
              </div>
              {promptBytes > LIMITS.promptBytes && (
                <p className="mt-1 text-[11px] text-danger">超出上限，请精简提示词后再开始或切换</p>
              )}
            </div>

            {/* RTMP */}
            <div className="mt-3.5">
              <button
                type="button"
                onClick={() => setRtmpOpen((v) => !v)}
                disabled={phase !== 'idle' || demoMode}
                className="flex w-full items-center justify-between rounded-xl border border-line bg-bg2/40 px-3 py-2.5 text-left transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-55"
              >
                <span className="flex items-center gap-2 text-[12.5px] text-t2">
                  <Radio className="size-3.5 text-t3" />
                  RTMP 同步推流
                  <span className="text-[11px] text-t3">可选</span>
                  {rtmpList.length > 0 && <Badge tone="mint">{rtmpList.length} 个地址</Badge>}
                </span>
                {rtmpOpen ? <ChevronUp className="size-3.5 text-t3" /> : <ChevronDown className="size-3.5 text-t3" />}
              </button>
              {rtmpOpen && (
                <div className="animate-in mt-2">
                  <Textarea
                    rows={3}
                    value={rtmpText}
                    disabled={phase !== 'idle' || demoMode}
                    onChange={(e) => setRtmpText(e.target.value)}
                    placeholder={'rtmp://live-push.example.com/live/streamkey\n每行一个地址，最多 5 个'}
                    className="font-mono text-[11.5px]"
                    spellCheck={false}
                  />
                  {rtmpError ? (
                    <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-danger">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                      {rtmpError}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-t3">
                      填入直播平台提供的 RTMP 推流地址（不是观众看的播放地址），Vidu 会把克隆后的画面直接推过去；
                      最多 5 个，仅在创建会话时生效。演示模式不会实际推流。
                    </p>
                  )}
                </div>
              )}
              {!rtmpOpen && rtmpList.length > 0 && (
                <p className="mt-1.5 truncate text-[11px] text-t3">
                  已填写 {rtmpList.length} 个推流地址：{rtmpList[0]}
                </p>
              )}
            </div>

            {/* 操作按钮 */}
            <div className="mt-4 space-y-2.5 border-t border-line pt-3.5">
              {phase === 'idle' && (
                <>
                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    icon={demoMode ? <Sparkles className="size-4" /> : <Play className="size-4" />}
                    disabled={uploading || !capturing}
                    onClick={() => void handleStart()}
                  >
                    {demoMode ? '开始演示直播' : '开始克隆直播'}
                  </Button>
                  <p className="text-center text-[11px] leading-relaxed text-t3">
                    {!capturing ? (
                      <span className="text-warn">① 先在上方「采集窗口」选择窗口并点击开始采集；② 在采集画面里框选区域</span>
                    ) : demoMode ? (
                      '演示模式使用选区画布 + 滤镜，不调用 Vidu API、不消耗积分'
                    ) : (
                      `实时编辑 1 积分/秒 ≈ ¥${(LIMITS.creditsPerSecond * LIMITS.cnyPerCredit * 60).toFixed(2)}/分钟 · 创建门槛余额 ${LIMITS.minBalance} 积分`
                    )}
                  </p>
                </>
              )}

              {(isStarting || isEnding) && (
                <>
                  <Button variant="primary" size="lg" className="w-full" loading>
                    {phase === 'creating'
                      ? '正在创建会话…'
                      : phase === 'connecting'
                        ? '正在连接控制通道…'
                        : phase === 'warming'
                          ? '编辑服务预热中…'
                          : phase === 'joining'
                            ? '正在接入 RTC…'
                            : '正在结束直播…'}
                  </Button>
                  <p className="text-center text-[11px] text-t3">
                    {phase === 'ending' ? '正在发送挂断并释放 RTC 与克隆画布' : '请稍候，完成后会自动继续'}
                  </p>
                </>
              )}

              {isLive && (
                <>
                  <Button
                    variant={dirty || switching ? 'primary' : 'secondary'}
                    size="lg"
                    className="w-full"
                    loading={switching}
                    disabled={!dirty && !switching}
                    icon={
                      switching ? undefined : dirty ? <Wand2 className="size-4" /> : <CheckCircle2 className="size-4 text-ok" />
                    }
                    onClick={() => void handleApplySwitch()}
                  >
                    {switching
                      ? '正在切换效果…'
                      : dirty
                        ? `应用切换 · ${scene.name}`
                        : '当前效果已生效'}
                  </Button>
                  <Button
                    variant="danger"
                    size="lg"
                    className="w-full"
                    icon={<Square className="size-4" />}
                    onClick={() => void handleStop()}
                  >
                    结束直播
                  </Button>
                  <p className="text-center text-[11px] leading-relaxed text-t3">
                    {switching
                      ? '平台处理中，通常几秒内生效'
                      : dirty
                        ? '直播中修改场景 / 参考图 / 提示词后，点击「应用切换」生效，不会中断直播'
                       : '修改左侧「直播配置」后会出现「应用切换」按钮'}
                  </p>
                </>
              )}
            </div>
          </div>

          {/* 小贴士 */}
          <div className="panel-soft px-4 py-3 text-[11.5px] leading-relaxed text-t3">
            <p className="mb-1.5 flex items-center gap-1.5 font-medium text-t2">
              <Sparkles className="size-3.5 text-mint" />
              小贴士
            </p>
            <ul className="space-y-1">
              <li>· 点「选择要采集的窗口」后，请在浏览器弹窗里选一个应用窗口；被采集的窗口不要最小化。</li>
              <li>· 在「采集画面 · 自由选区」里拖动蓝框选出要克隆的区域，画布会按选区比例生成输入画面。</li>
              <li>· 克隆直播不采集麦克风（画面经 RTC 送云端）；声音请在直播伴侣 / OBS 等推流端单独混入。</li>
              <li>· 直播中可随时切换效果；每次切换都会提交完整的提示词与参考图。</li>
              <li>· 结束直播会立即挂断并释放资源；停止窗口采集或关闭页面也会自动结束会话。</li>
              <li>· 虚拟摄像头输出：直播中点舞台右下角「纯净画面」，在 OBS 里窗口捕获 CloneLive，再启动 OBS 虚拟摄像头；或填 RTMP 直接推流。</li>
              <li>· 为了稳定帧率，使用期间请保持 CloneLive 页面可见（不要最小化浏览器窗口）。</li>
            </ul>
          </div>
        </aside>

        {/* ==================== 右列：采集画面 + 角色替换 + 数据 + 日志 ==================== */}
        <div className="min-w-0 space-y-4">
          <div className="grid gap-4 2xl:grid-cols-2">
          {/* 采集画面与自由选区 */}
          <CropCaptureCard
            videoRef={captureVideoRef}
            active={capturing}
            rect={cropRect}
            onRectChange={setCropRect}
            onReset={() => {
              setCropRect({ ...DEFAULT_CROP_RECT });
              addLog('info', '已重置克隆选区为居中 50% 宽');
            }}
            meta={captureMeta}
            onMeta={setCaptureMeta}
            zoom={cropZoom}
            onToggleZoom={() => setCropZoom((z) => !z)}
            resolution={resolution}
            aspect={aspectMode}
          />

          {/* 舞台 */}
          <div
            className={clsx('stage-frame', (isLive || isStarting) && 'is-live', cinema && 'is-cinema', cinema && !cinemaHint && 'cursor-none')}
            onMouseMove={() => {
              if (!cinema) return;
              setCinemaHint(true);
              if (cinemaTimerRef.current) window.clearTimeout(cinemaTimerRef.current);
              cinemaTimerRef.current = window.setTimeout(() => setCinemaHint(false), 2600);
            }}
            onDoubleClick={() => {
              if (cinema) setCinema(false);
            }}
          >
            <div
              className={clsx('relative overflow-hidden bg-black', cinema ? 'h-full w-full' : 'mx-auto')}
              style={
                cinema
                  ? undefined
                  : {
                      width: `min(100%, calc(min(68vh, 620px) * ${stageAspectRatio}))`,
                      aspectRatio: stageAspectCss,
                    }
              }
            >
              {/* 克隆结果视频（始终挂载，RTC SDK 绑定到它） */}
              <video
                ref={remoteVideoRef}
                muted
                playsInline
                autoPlay
                className={clsx(
                  'absolute inset-0 h-full w-full bg-black transition-[filter] duration-700',
                  'object-contain',
                  !isLive && !isStarting && 'opacity-0',
                )}
                style={demoMode && applied ? { filter: filterFor(applied.scene) } : undefined}
              />

              {/* 待机占位 */}
              {phase === 'idle' && (
                <div className="stage-grid absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center">
                  <div
                    className="relative mb-4 grid size-16 place-items-center rounded-2xl border border-white/10"
                    style={{
                      background: `radial-gradient(circle at 30% 20%, ${scene.accent}55, rgba(255,255,255,0.02))`,
                      boxShadow: `0 24px 60px -24px ${scene.accent}88`,
                    }}
                  >
                    <SceneIcon className="size-7 text-white/90" />
                    <span className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full border border-white/15 bg-bg1">
                      <Sparkles className="size-3 text-mint" />
                    </span>
                  </div>
                  <p className="text-[17px] font-semibold tracking-tight text-t1">克隆画面将在这里出现</p>
                  <p className="mt-1.5 max-w-sm text-[12px] leading-relaxed text-t3">
                    {demoMode
                      ? '先在上方选择并采集窗口、在采集画面里框选区域，再在左侧「直播配置」里点击「开始演示直播」查看选区裁剪与滤镜效果。'
                      : '先在上方选择要采集的窗口并框选区域，再在左侧「直播配置」里选择场景与参考图，点击「开始克隆直播」。窗口里选中的区域会实时变成参考图里的角色、服装或场景。'}
                  </p>
                  <div className="mt-3.5 flex items-center gap-2 text-[11px] text-t3">
                    {['采集窗口', '自由框选', 'Vidu 实时克隆'].map((t, i) => (
                      <div key={t} className="flex items-center gap-2">
                        {i > 0 && <span className="text-t3/50">→</span>}
                        <span className="rounded-full border border-line bg-white/[0.03] px-2.5 py-1">{t}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 启动中 / 等待克隆画面 */}
              {(isStarting || (isLive && !remoteReady)) && !demoMode && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[rgba(5,6,10,0.86)] px-6 text-center backdrop-blur-sm">
                  <div className="relative mb-5 grid size-14 place-items-center">
                    <div className="absolute inset-0 rounded-full border-2 border-accent/25" />
                    <div className="spin-slow absolute inset-0 rounded-full border-2 border-transparent border-t-accent" />
                    <Radio className="size-5 text-accent" />
                  </div>
                  <p className="text-[15px] font-medium text-t1">
                    {isLive ? '正在等待克隆画面…' : statusText || '正在准备直播…'}
                  </p>
                  <p className="mt-1 text-[12px] text-t3">
                    {isLive
                      ? '选区画面已推送，Vidu 生成后会自动显示在这里（通常需要几秒）'
                      : phase === 'warming'
                        ? INIT_ERROR_LABEL.NOT_READY
                        : '创建会话 → 初始化控制通道 → 加入 RTC 房间'}
                  </p>
                  <Stepper phase={phase} remoteReady={remoteReady} />
                </div>
              )}

              {/* 顶部叠加：场景 + ON AIR */}
              {!cinema && (
                <>
                  <div className="pointer-events-none absolute left-3.5 top-3.5 z-20 flex items-center gap-2">
                    <div className="flex items-center gap-2 rounded-full border border-white/12 bg-black/55 px-3 py-1.5 backdrop-blur-md">
                      <AppliedIcon className="size-3.5" style={{ color: appliedScene.accent }} />
                      <span className="text-[12px] font-medium text-white/95">
                        {isLive ? appliedScene.name : scene.name}
                      </span>
                      <span className="text-[11px] text-white/45">·</span>
                      <span className="text-[11px] text-white/65">{resolution}</span>
                      {rtmpList.length > 0 && !demoMode && (
                        <>
                          <span className="text-[11px] text-white/45">·</span>
                          <span className="text-[11px] text-mint">RTMP × {rtmpList.length}</span>
                        </>
                      )}
                    </div>
                    {demoMode && (
                      <span className="rounded-full border border-[rgba(79,227,208,0.3)] bg-[rgba(6,16,16,0.65)] px-2.5 py-1.5 text-[11px] text-mint backdrop-blur-md">
                        演示滤镜
                      </span>
                    )}
                  </div>

                  <div className="absolute right-3.5 top-3.5 z-20">
                    {isLive ? (
                      <div className="flex items-center gap-2 rounded-full border border-[rgba(255,92,122,0.35)] bg-[rgba(24,7,12,0.72)] px-3 py-1.5 backdrop-blur-md">
                        <span className="live-dot size-2 rounded-full bg-live" />
                        <span className="text-[11.5px] font-semibold tracking-[0.12em] text-live">ON AIR</span>
                        <span className="font-mono text-[12px] tabular text-white/90">{fmtDuration(elapsed)}</span>
                      </div>
                    ) : isStarting || isEnding ? (
                      <div className="flex items-center gap-2 rounded-full border border-white/12 bg-black/55 px-3 py-1.5 text-[11.5px] text-white/80 backdrop-blur-md">
                        <Loader2 className="size-3.5 animate-spin text-accent" />
                        {PHASE_LABEL[phase]}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[11px] tracking-wider text-white/55 backdrop-blur-md">
                        <span className="size-1.5 rounded-full bg-white/40" />
                        STANDBY
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* 克隆输入小窗（画布注入的选区画面） */}
              {!cinema && (
                <div
                  className={clsx(
                    'absolute bottom-3.5 left-3.5 z-20 w-[156px] overflow-hidden rounded-xl border border-white/15 bg-black/80 shadow-2xl backdrop-blur-md',
                    !(localReady || isLive || isStarting || isEnding) && 'hidden',
                  )}
                >
                  <div className="relative aspect-video bg-[#080a10]">
                    <video
                      ref={localVideoRef}
                      muted
                      playsInline
                      autoPlay
                      className={clsx('h-full w-full object-cover', !localReady && 'opacity-0')}
                    />
                    {!localReady && (
                      <div className="absolute inset-0 grid place-items-center gap-1 text-center">
                        <MonitorPlay className="mx-auto size-4 text-t3" />
                        <span className="text-[10.5px] text-t3">克隆输入</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between px-2 py-1 text-[10.5px]">
                    <span className="text-white/75">克隆输入</span>
                    <span className="text-white/40">选区画面</span>
                  </div>
                </div>
              )}

              {/* 纯净画面按钮 */}
              {!cinema && isLive && (
                <button
                  onClick={() => setCinema(true)}
                  className="absolute bottom-3.5 right-3.5 z-20 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[12px] text-white/85 backdrop-blur-md transition-colors hover:border-white/30 hover:bg-black/80"
                  title="隐藏所有界面，只保留克隆画面（供 OBS 窗口捕获）"
                >
                  <Maximize2 className="size-3.5" />
                  纯净画面
                </button>
              )}

              {/* 纯净画面提示 */}
              {cinema && (
                <div
                  className={clsx(
                    'absolute inset-x-0 top-0 z-30 flex justify-center pt-4 transition-opacity duration-300',
                    cinemaHint ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  <div className="flex items-center gap-3 rounded-full border border-white/15 bg-black/70 px-4 py-2 text-[12px] text-white/85 backdrop-blur-md">
                    <span>纯净画面（OBS 窗口捕获用）</span>
                    <span className="text-white/35">·</span>
                    <button onClick={() => setCinema(false)} className="inline-flex items-center gap-1 text-white hover:text-mint">
                      <Minimize2 className="size-3.5" />
                      退出（Esc / 双击画面）
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>

          {/* 隐藏的克隆画布：按选区绘制窗口画面，并通过 captureStream 注入 RTC */}
          <canvas
            ref={cloneCanvasRef}
            aria-hidden
            className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
          />

          {/* 数据条 */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniStat
              icon={<Film className="size-4" />}
              label="本场时长"
              value={fmtDuration(totalSecondsNow)}
              sub={isLive ? '直播中，计时来自本机' : isStarting ? PHASE_LABEL[phase] : '未开播'}
              tone={isLive ? 'live' : 'neutral'}
            />
            <MiniStat
              icon={<Coins className="size-4" />}
              label="本场预估消耗"
              value={`${elapsedCost.credits} 积分`}
              sub={isLive || isEnding ? `≈ ${creditsToCny(elapsedCost.credits)} · 以服务端账单为准` : '1 积分/秒'}
              tone={isLive ? 'accent' : 'neutral'}
            />
            <MiniStat
              icon={<Zap className="size-4" />}
              label="当前余额"
              value={demoMode ? '演示' : fmtCredits(currentBalance)}
              sub={
                demoMode
                  ? '不消耗积分'
                  : activeKey
                    ? `${activeKey.label} · 并发上限 ${activeKey.account?.concurrencyLimit ?? '—'}`
                    : '未连接账号'
              }
              tone={!demoMode && currentBalance !== null && currentBalance < LIMITS.minBalance ? 'warn' : 'neutral'}
            />
            <MiniStat
              icon={<MonitorPlay className="size-4" />}
              label="输出规格"
              value={resolution === '1080p' ? '1080p' : '720p'}
              sub={`${MODEL} · 实时编辑 1 积分/秒`}
            />
          </div>

          {/* 上一场结算 */}
          {lastSummary && (
            <div className="animate-in flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-2xl border border-line bg-bg1/70 px-4 py-3 text-[12.5px] text-t2">
              <span className="inline-flex items-center gap-1.5 font-medium text-t1">
                <CheckCircle2 className="size-4 text-ok" />
                上一场已结束
                {lastSummary.demo && <Badge tone="mint">演示</Badge>}
              </span>
              <span>
                时长 <b className="font-medium tabular text-t1">{fmtDuration(lastSummary.durationSec ?? lastSummary.billedSeconds ?? 0)}</b>
              </span>
              <span>
                计费 <b className="font-medium tabular text-t1">{lastSummary.billedSeconds ?? lastSummary.durationSec ?? 0} 秒</b>
              </span>
              <span>
                消耗 <b className="font-medium tabular text-t1">{lastSummary.creditsCost ?? 0} 积分</b>
                <span className="ml-1 text-t3">≈ {creditsToCny(lastSummary.creditsCost ?? 0)}</span>
              </span>
              {lastSummary.closeReason && (
                <span className="text-t3">{HANGUP_REASON_LABEL[lastSummary.closeReason] ?? lastSummary.closeReason}</span>
              )}
              <button onClick={() => setLastSummary(null)} className="ml-auto text-t3 hover:text-t2" title="关闭">
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {/* 运行日志 */}
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-t2">
                <span className="size-1.5 rounded-full bg-mint" />
                运行日志
                <span className="text-[11px] font-normal text-t3">仅本地显示，不包含 API Key</span>
              </div>
              <button
                onClick={() => setLogs([])}
                className="text-[11.5px] text-t3 transition-colors hover:text-t2"
              >
                清空
              </button>
            </div>
            <div
              ref={logBoxRef}
              className="log-scroll max-h-[150px] min-h-[96px] overflow-y-auto px-4 py-2.5 font-mono text-[11.5px] leading-[1.75]"
            >
              {logs.length === 0 ? (
                <p className="text-t3">暂无日志</p>
              ) : (
                logs.map((l, i) => (
                  <div key={i} className="flex gap-2.5">
                    <span className="shrink-0 text-t3/80">{fmtClock(l.t)}</span>
                    <span
                      className={clsx(
                        'shrink-0 uppercase',
                        l.level === 'info' && 'text-accent/90',
                        l.level === 'warn' && 'text-warn',
                        l.level === 'error' && 'text-danger',
                      )}
                    >
                      {l.level === 'info' ? 'INFO' : l.level === 'warn' ? 'WARN' : 'ERR '}
                    </span>
                    <span className="min-w-0 break-words text-t2">{l.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
  );
}

/* ------------------------------------------------------------------ */
/* 子组件                                                               */
/* ------------------------------------------------------------------ */

function MiniStat({
  icon,
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'neutral' | 'live' | 'accent' | 'warn';
}) {
  const toneClass =
    tone === 'live'
      ? 'text-live'
      : tone === 'accent'
        ? 'text-accent'
        : tone === 'warn'
          ? 'text-warn'
          : 'text-t1';
  return (
    <div className="rounded-2xl border border-line bg-bg1/70 px-3.5 py-3">
      <div className="flex items-center justify-between text-t3">
        <span className="text-[11.5px]">{label}</span>
        <span className="text-t3/90">{icon}</span>
      </div>
      <div className={clsx('mt-1.5 truncate text-[20px] font-semibold leading-tight tracking-tight tabular', toneClass)}>
        {value}
      </div>
      {sub && <div className="mt-1 truncate text-[11px] text-t3">{sub}</div>}
    </div>
  );
}

function Stepper({ phase, remoteReady }: { phase: LiveState; remoteReady: boolean }) {
  let active = 0;
  if (phase === 'connecting' || phase === 'warming') active = 1;
  else if (phase === 'joining') active = 2;
  else if (phase === 'live') active = 3;
  return (
    <div className="mt-6 flex items-center gap-2">
      {STEPS.map((label, i) => {
        const done = i < active || (i === 3 && phase === 'live' && remoteReady);
        const current = i === active && !done;
        return (
          <div key={label} className="flex items-center gap-2">
            {i > 0 && <span className={clsx('h-px w-6 sm:w-10', done || i <= active ? 'bg-accent/60' : 'bg-white/10')} />}
            <div className="flex items-center gap-1.5">
              <span
                className={clsx(
                  'grid size-4 place-items-center rounded-full text-[9px] font-semibold',
                  done
                    ? 'bg-ok text-black'
                    : current
                      ? 'bg-accent text-white'
                      : 'border border-white/15 text-t3',
                )}
              >
                {done ? <Check className="size-2.5" /> : i + 1}
              </span>
              <span className={clsx('text-[11px]', done || current ? 'text-t1' : 'text-t3')}>{label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
