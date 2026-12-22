import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CROP_RECT,
  MIN_CROP_SIZE,
  moveCropRect,
  normalizeCropRect,
  outputCanvasSize,
  resizeCropRect,
} from '../shared/clone.ts';

describe('归一化选区', () => {
  it('非法输入回退或收紧到合法范围', () => {
    expect(normalizeCropRect(null)).toEqual(DEFAULT_CROP_RECT);
    expect(normalizeCropRect({ x: 'a', y: 2, w: -5, h: NaN })).toEqual({
      x: DEFAULT_CROP_RECT.x,
      y: 0,
      w: MIN_CROP_SIZE,
      h: DEFAULT_CROP_RECT.h,
    });
  });

  it('越界坐标被限制在画面内', () => {
    expect(normalizeCropRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 })).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.5,
      h: 0.5,
    });
  });

  it('拖动位置保持大小且不越界', () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    expect(moveCropRect(r, 0.5, -0.5)).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 });
    expect(moveCropRect(r, -1, 1)).toEqual({ x: 0, y: 0.6, w: 0.4, h: 0.4 });
  });

  it('缩放不越过最小尺寸与右下边界', () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    expect(resizeCropRect(r, -1, -1)).toEqual({ x: 0.2, y: 0.2, w: MIN_CROP_SIZE, h: MIN_CROP_SIZE });
    expect(resizeCropRect(r, 1, 1)).toEqual({ x: 0.2, y: 0.2, w: 0.8, h: 0.8 });
  });
});

describe('输出画布尺寸', () => {
  it('16:9 选区对应横屏 1280×720 / 1920×1080', () => {
    expect(outputCanvasSize(1280, 720, { x: 0, y: 0, w: 1, h: 1 }, '720p')).toEqual({ width: 1280, height: 720 });
    expect(outputCanvasSize(1920, 1080, { x: 0, y: 0, w: 1, h: 1 }, '1080p')).toEqual({ width: 1920, height: 1080 });
  });

  it('竖屏 9:16 选区对应 720×1280 / 1080×1920', () => {
    // 在 1280×720 的窗口里居中竖切一块 405×720（9:16）
    const w = 720 * (9 / 16) / 1280;
    const rect = { x: 0.5 - w / 2, y: 0, w, h: 1 };
    expect(outputCanvasSize(1280, 720, rect, '720p')).toEqual({ width: 720, height: 1280 });
    expect(outputCanvasSize(1280, 720, rect, '1080p')).toEqual({ width: 1080, height: 1920 });
  });

  it('1:1 选区输出正方形', () => {
    const rect = { x: 0, y: 0, w: 720 / 1280, h: 1 };
    expect(outputCanvasSize(1280, 720, rect, '720p')).toEqual({ width: 720, height: 720 });
  });

  it('极端长条选区限制最大长边 1920 且保持偶数', () => {
    const out = outputCanvasSize(4000, 1000, { x: 0, y: 0, w: 1, h: 1 }, '1080p');
    expect(out.width).toBe(1920);
    expect(out.height).toBe(480);
    expect(out.width % 2).toBe(0);
    expect(out.height % 2).toBe(0);
  });

  it('固定画幅 16:9 / 9:16 / 1:1 忽略选区比例，输出标准尺寸', () => {
    const rect = { x: 0.2, y: 0.1, w: 0.3, h: 0.8 };
    expect(outputCanvasSize(1280, 720, rect, '720p', '16:9')).toEqual({ width: 1280, height: 720 });
    expect(outputCanvasSize(1280, 720, rect, '1080p', '16:9')).toEqual({ width: 1920, height: 1080 });
    expect(outputCanvasSize(1280, 720, rect, '720p', '9:16')).toEqual({ width: 720, height: 1280 });
    expect(outputCanvasSize(1280, 720, rect, '1080p', '9:16')).toEqual({ width: 1080, height: 1920 });
    expect(outputCanvasSize(1280, 720, rect, '720p', '1:1')).toEqual({ width: 720, height: 720 });
    expect(outputCanvasSize(1280, 720, rect, '1080p', '1:1')).toEqual({ width: 1080, height: 1080 });
  });

  it('auto 画幅跟随选区比例', () => {
    const rect = { x: 0, y: 0, w: 1, h: 1 };
    expect(outputCanvasSize(1280, 720, rect, '720p', 'auto')).toEqual({ width: 1280, height: 720 });
  });
});
