import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Maximize2, Minimize2, MonitorPlay, RotateCcw } from 'lucide-react';
import {
  moveCropRect,
  outputCanvasSize,
  resizeCropRect,
  type CropRect,
  type OutputAspect,
} from '../../shared/clone.ts';
import type { Resolution } from '../lib/contract.ts';
import { Button } from './ui.tsx';
import { clsx } from './clsx.ts';

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  active: boolean;
  rect: CropRect;
  onRectChange: (rect: CropRect) => void;
  onReset: () => void;
  meta: { width: number; height: number } | null;
  onMeta: (meta: { width: number; height: number } | null) => void;
  zoom: boolean;
  onToggleZoom: () => void;
  resolution: Resolution;
  aspect: OutputAspect;
}

/**
 * 「采集画面 + 自由选区」卡片。
 * 把窗口采集流放进一个等比缩放的 video，覆盖一个归一化坐标的选区框；
 * 拖动选区框移动，拖右下角手柄缩放；放大后可在全屏遮罩内精确定位。
 */
export function CropCaptureCard({
  videoRef,
  active,
  rect,
  onRectChange,
  onReset,
  meta,
  onMeta,
  zoom,
  onToggleZoom,
  resolution,
  aspect,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  /** 视频在可用区域内按比例适配后的实际像素尺寸，供选区框精确对齐 */
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    sx: number;
    sy: number;
    rect: CropRect;
    boxW: number;
    boxH: number;
  } | null>(null);
  const outSize = active && meta ? outputCanvasSize(meta.width, meta.height, rect, resolution, aspect) : null;

  useEffect(() => {
    if (!active || !meta) {
      setFit(null);
      return;
    }
    const area = mediaRef.current;
    if (!area) return;
    const update = () => {
      const aw = area.clientWidth;
      const ah = area.clientHeight;
      if (!aw || !ah) return;
      const ar = meta.width / meta.height;
      let w = aw;
      let h = aw / ar;
      if (h > ah) {
        h = ah;
        w = ah * ar;
      }
      const nw = Math.max(1, Math.round(w));
      const nh = Math.max(1, Math.round(h));
      setFit((prev) => (prev && prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(area);
    return () => ro.disconnect();
  }, [active, meta]);

  function handleMeta() {
    const v = videoRef.current;
    if (v && v.videoWidth && v.videoHeight) {
      onMeta({ width: v.videoWidth, height: v.videoHeight });
    }
  }

  function startDrag(e: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    const box = boxRef.current;
    if (!box) return;
    const br = box.getBoundingClientRect();
    if (!br.width || !br.height) return;
    dragRef.current = {
      mode,
      sx: e.clientX,
      sy: e.clientY,
      rect: { ...rect },
      boxW: br.width,
      boxH: br.height,
    };
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    if (!active) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.sx) / d.boxW;
      const dy = (e.clientY - d.sy) / d.boxH;
      onRectChange(d.mode === 'move' ? moveCropRect(d.rect, dx, dy) : resizeCropRect(d.rect, dx, dy));
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [active, onRectChange]);

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleZoom();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom, onToggleZoom]);

  return (
    <div className={clsx('panel flex h-full min-h-0 flex-col overflow-hidden', zoom && active && 'crop-zoom')}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <MonitorPlay className="size-3.5 shrink-0 text-mint" />
          <span className="truncate text-[12.5px] font-medium text-t2">采集画面 · 自由选区</span>
          {active && meta && (
            <>
              <span className="rounded-full border border-line bg-bg2 px-2 py-0.5 text-[10.5px] tabular text-t3">
                采集 {meta.width}×{meta.height}
              </span>
              {outSize && (
                <span className="rounded-full border border-[rgba(139,124,255,0.32)] bg-accent-soft px-2 py-0.5 text-[10.5px] tabular text-accent">
                  输出 {outSize.width}×{outSize.height}
                </span>
              )}
            </>
          )}
        </div>
        {active && (
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3" />} onClick={onReset}>
              重置选区
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={zoom ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
              onClick={onToggleZoom}
            >
              {zoom ? '退出放大' : '放大选区'}
            </Button>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col p-3">
        {/* video 始终挂载，保证 ref 可用；未采集时仅隐藏 */}
        <div className={clsx('flex min-h-0 flex-1 flex-col', !active && 'hidden')}>
          <div
            ref={mediaRef}
            className={clsx(
              'relative w-full overflow-hidden rounded-xl bg-black',
              zoom && active
                ? 'min-h-0 flex-1'
                : 'aspect-video max-h-[420px] 2xl:aspect-auto 2xl:max-h-none 2xl:min-h-0 2xl:flex-1',
            )}
          >
            <div className="absolute inset-0 flex items-center justify-center">
              <div
                ref={boxRef}
                className="relative inline-block max-w-full select-none"
                style={fit ? { width: fit.w, height: fit.h } : { width: '100%', height: '100%' }}
                onDoubleClick={() => {
                  if (zoom) onToggleZoom();
                }}
              >
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  onLoadedMetadata={handleMeta}
                  className="block h-full w-full bg-black object-contain"
                />
                {active && (
                  <div
                    onPointerDown={(e) => startDrag(e, 'move')}
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${rect.w * 100}%`,
                      height: `${rect.h * 100}%`,
                    }}
                    className="absolute z-10 cursor-move touch-none border-[3px] border-[#00ff9d] bg-white/[0.02] shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_0_16px_rgba(0,255,157,0.7),0_0_0_9999px_rgba(0,0,0,0.52)]"
                    title="拖动移动选区"
                  >
                    <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#00ff9d] px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-black shadow-[0_0_10px_rgba(0,255,157,0.65)]">
                      选区
                    </span>
                    <span
                      onPointerDown={(e) => startDrag(e, 'resize')}
                      className="absolute -bottom-1.5 -right-1.5 z-20 size-[18px] cursor-nwse-resize touch-none rounded-[4px] border-2 border-black/70 bg-[#00ff9d] shadow-[0_0_12px_rgba(0,255,157,0.9),0_2px_8px_rgba(0,0,0,0.6)]"
                      title="拖拽缩放选区"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="mt-2 flex w-full shrink-0 flex-wrap items-center justify-between gap-2 text-[11px] text-t3">
            <span>拖动蓝框移动选区，拖右下角手柄缩放；按顶部所选画幅输出（比例不同时等比适配并加黑边）</span>
            <span className="shrink-0 tabular text-t2">
              选区 {Math.round(rect.w * 100)}% × {Math.round(rect.h * 100)}%
            </span>
          </div>
        </div>

        {!active && (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-9 text-center">
            <div className="mb-3 grid size-12 place-items-center rounded-2xl border border-line bg-bg2 text-t3">
              <MonitorPlay className="size-5" />
            </div>
            <p className="text-[13px] font-medium text-t1">还没有采集窗口</p>
            <p className="mt-1 max-w-md text-[12px] leading-relaxed text-t3">
              点上方「选择要采集的窗口」，在浏览器弹出的选择器里选一个应用窗口（如直播画面、游戏、演示窗口）。
              采集后在这里拖动蓝框，框出要克隆的区域。
            </p>
          </div>
        )}
      </div>

      {zoom && active && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
          <span className="rounded-full border border-white/15 bg-black/65 px-4 py-1.5 text-[11.5px] text-white/80 backdrop-blur">
            放大选区中 · 按 Esc 或双击画面退出
          </span>
        </div>
      )}
    </div>
  );
}
