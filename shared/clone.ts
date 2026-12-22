import type { Resolution } from './types.ts';

/** 归一化选区：x/y/w/h 均为 0–1 的相对值（相对于采集画面的像素尺寸） */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 输出画幅 */
export type OutputAspect = '16:9' | '9:16' | '1:1';

const ASPECT_VALUE: Record<OutputAspect, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
};

export const OUTPUT_ASPECT_LABEL: Record<OutputAspect, string> = {
  '16:9': '横屏 16:9',
  '9:16': '竖屏 9:16',
  '1:1': '方屏 1:1',
};

export const MIN_CROP_SIZE = 0.06;

/** 默认选区：居中 50% 宽、全高（窗口采集默认取画面中间一块） */
export const DEFAULT_CROP_RECT: CropRect = { x: 0.25, y: 0, w: 0.5, h: 1 };

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** 把任意来源（本地存储 / 拖拽 / 接口）的选区规整到合法范围 */
export function normalizeCropRect(input: unknown): CropRect {
  const o = (input ?? {}) as Partial<CropRect>;
  const w = clamp(finiteOr(o.w, DEFAULT_CROP_RECT.w), MIN_CROP_SIZE, 1);
  const h = clamp(finiteOr(o.h, DEFAULT_CROP_RECT.h), MIN_CROP_SIZE, 1);
  const x = clamp(finiteOr(o.x, DEFAULT_CROP_RECT.x), 0, 1 - w);
  const y = clamp(finiteOr(o.y, DEFAULT_CROP_RECT.y), 0, 1 - h);
  return { x, y, w, h };
}

/** 拖动选区位置（保持大小，不越界） */
export function moveCropRect(rect: CropRect, dx: number, dy: number): CropRect {
  return {
    x: clamp(rect.x + dx, 0, 1 - rect.w),
    y: clamp(rect.y + dy, 0, 1 - rect.h),
    w: rect.w,
    h: rect.h,
  };
}

/** 拖拽右下角缩放选区（保持左上角不动，最小尺寸 MIN_CROP_SIZE） */
export function resizeCropRect(rect: CropRect, dx: number, dy: number): CropRect {
  const w = clamp(rect.w + dx, MIN_CROP_SIZE, 1 - rect.x);
  const h = clamp(rect.h + dy, MIN_CROP_SIZE, 1 - rect.y);
  return { x: rect.x, y: rect.y, w, h };
}

/**
 * 根据采集画面尺寸、选区和目标清晰度，计算送入 Vidu 的画布尺寸。
 * - aspectMode 为固定画幅（16:9 / 9:16 / 1:1）时，画布短边对齐 720/1080，长边按输出画幅放大；
 * - aspectMode 为 'auto'（默认）时，画布比例跟随选区。
 * 长边取偶数，最大长边 1920。
 */
export function outputCanvasSize(
  videoWidth: number,
  videoHeight: number,
  rect: CropRect,
  resolution: Resolution,
  aspectMode: OutputAspect | 'auto' = 'auto',
): { width: number; height: number } {
  const vw = Math.max(1, videoWidth);
  const vh = Math.max(1, videoHeight);
  const r = normalizeCropRect(rect);
  const cropAspect = (vw * r.w) / (vh * r.h);
  const aspect = aspectMode === 'auto' ? cropAspect : ASPECT_VALUE[aspectMode];
  const shortSide = resolution === '1080p' ? 1080 : 720;

  let w: number;
  let h: number;
  if (aspect >= 1) {
    h = shortSide;
    w = shortSide * aspect;
  } else {
    w = shortSide;
    h = shortSide / aspect;
  }

  const maxLong = 1920;
  const long = Math.max(w, h);
  if (long > maxLong) {
    const s = maxLong / long;
    w *= s;
    h *= s;
  }

  const even = (n: number) => Math.max(160, Math.round(n / 2) * 2);
  return { width: even(w), height: even(h) };
}
