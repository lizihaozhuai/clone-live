import { describe, expect, it } from 'vitest';
import { SCENES } from '../shared/scenes.ts';
import { LIMITS, MODEL } from '../shared/types.ts';
import {
  base64DecodedBytes,
  buildLiveCreateBody,
  buildSwitchSignal,
  estimateCost,
  hasErrors,
  isValidApiKeyFormat,
  isValidScene,
  maskKey,
  normalizeApiKey,
  normalizeRtmpUrls,
  parseCredits,
  utf8Bytes,
  validateImageRef,
  validateLiveConfig,
  validateRtmpUrls,
  validateSwitchPayload,
} from '../shared/validate.ts';

const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('API Key 处理', () => {
  it('去掉可选的 Token 前缀与空白', () => {
    expect(normalizeApiKey('  Token vda_abcdefgh12345  ')).toBe('vda_abcdefgh12345');
    expect(normalizeApiKey('vda_abcdefgh12345')).toBe('vda_abcdefgh12345');
  });

  it('校验格式', () => {
    expect(isValidApiKeyFormat('vda_abcdefgh12345')).toBe(true);
    expect(isValidApiKeyFormat('abc')).toBe(false);
    expect(isValidApiKeyFormat('vda_123')).toBe(false);
  });

  it('脱敏保留首尾', () => {
    expect(maskKey('vda_abcdefghijklmnop')).toBe('vda_ab****nop');
    expect(maskKey('short')).toBe('vda_****');
  });
});

describe('参考图校验', () => {
  it('接受 http(s) 链接', () => {
    expect(validateImageRef('https://example.com/a.jpg')).toBeNull();
  });

  it('拒绝空值和非法协议', () => {
    expect(validateImageRef('')).toContain('请选择');
    expect(validateImageRef('ftp://example.com/a.jpg')).toContain('http(s)');
    expect(validateImageRef('/presets/character-sample.jpg')).toContain('http(s)');
  });

  it('拒绝过长的图片链接', () => {
    const long = 'https://example.com/' + 'a'.repeat(LIMITS.imageUrlChars);
    expect(validateImageRef(long)).toContain('过长');
  });

  it('接受带 MIME 前缀的 png / jpeg / webp base64', () => {
    expect(validateImageRef(ONE_PIXEL_PNG)).toBeNull();
    expect(validateImageRef('data:image/jpeg;base64,AAAA')).toBeNull();
    expect(validateImageRef('data:image/webp;base64,AAAA')).toBeNull();
  });

  it('拒绝不带 ;base64, 前缀或格式不支持的数据', () => {
    expect(validateImageRef('data:image/png,AAAA')).toContain('base64');
    expect(validateImageRef('data:image/gif;base64,AAAA')).not.toBeNull();
    expect(validateImageRef('iVBORw0KGgo=')).toContain('公网');
  });

  it('拒绝解码后超过 10 MiB 的图片', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((LIMITS.imageBytes * 4) / 3) + 100);
    expect(validateImageRef(big)).toContain('10 MiB');
  });

  it('base64 解码大小估算包含 padding', () => {
    expect(base64DecodedBytes('data:image/png;base64,AAAA')).toBe(3);
    expect(base64DecodedBytes('data:image/png;base64,AAA=')).toBe(2);
    expect(base64DecodedBytes(ONE_PIXEL_PNG)).toBeGreaterThan(50);
  });
});

describe('RTMP 推流地址', () => {
  it('规范化：去空白、去空行、按原顺序去重', () => {
    expect(normalizeRtmpUrls([' rtmp://a/live/x ', '', 'rtmp://b/live/y', 'rtmp://a/live/x'])).toEqual([
      'rtmp://a/live/x',
      'rtmp://b/live/y',
    ]);
    expect(normalizeRtmpUrls('rtmp://a/1\n\nrtmp://b/2\n')).toEqual(['rtmp://a/1', 'rtmp://b/2']);
  });

  it('校验协议前缀与数量上限', () => {
    expect(validateRtmpUrls([])).toBeNull();
    expect(validateRtmpUrls(['rtmp://a/1'])).toBeNull();
    expect(validateRtmpUrls(['http://a/1'])).toContain('rtmp://');
    expect(validateRtmpUrls(['rtmp://a/1', 'rtmp://a/2', 'rtmp://a/3', 'rtmp://a/4', 'rtmp://a/5', 'rtmp://a/6'])).toContain(
      '最多 5',
    );
  });

  it('拒绝超长推流地址', () => {
    expect(validateRtmpUrls(['rtmp://a/' + 'x'.repeat(LIMITS.rtmpUrlChars)])).toContain('过长');
  });
});

describe('直播配置校验', () => {
  const base = () => ({
    scene: 'character' as const,
    prompt: SCENES[0].prompt,
    image: 'https://example.com/ref.jpg',
    resolution: '720p' as const,
    rtmpUrls: [] as string[],
  });

  it('最小合法配置没有错误', () => {
    const issues = validateLiveConfig(base());
    expect(hasErrors(issues)).toBe(false);
  });

  it('提示词为空报错', () => {
    expect(hasErrors(validateLiveConfig({ ...base(), prompt: '   ' }))).toBe(true);
  });

  it('提示词按 UTF-8 字节限制 8192', () => {
    const max = 'a'.repeat(LIMITS.promptBytes);
    expect(utf8Bytes(max)).toBe(8192);
    expect(hasErrors(validateLiveConfig({ ...base(), prompt: max }))).toBe(false);
    expect(hasErrors(validateLiveConfig({ ...base(), prompt: max + 'a' }))).toBe(true);
    // 中文每个字 3 字节
    expect(hasErrors(validateLiveConfig({ ...base(), prompt: '好'.repeat(2731) }))).toBe(true);
  });

  it('场景必须合法', () => {
    expect(isValidScene('character')).toBe(true);
    expect(isValidScene('clone')).toBe(false);
    expect(hasErrors(validateLiveConfig({ ...base(), scene: 'clone' as never }))).toBe(true);
  });

  it('分辨率仅支持 720p / 1080p（不支持 540p / 2K）', () => {
    expect(hasErrors(validateLiveConfig({ ...base(), resolution: '1080p' as never }))).toBe(false);
    expect(hasErrors(validateLiveConfig({ ...base(), resolution: '540p' as never }))).toBe(true);
    expect(hasErrors(validateLiveConfig({ ...base(), resolution: '2K' as never }))).toBe(true);
  });

  it('参考图缺失或非法报错', () => {
    expect(hasErrors(validateLiveConfig({ ...base(), image: '' }))).toBe(true);
    expect(hasErrors(validateLiveConfig({ ...base(), image: '/local/path.png' }))).toBe(true);
  });

  it('RTMP 非法报错', () => {
    expect(hasErrors(validateLiveConfig({ ...base(), rtmpUrls: ['http://bad'] }))).toBe(true);
  });
});

describe('请求体契约', () => {
  const config = {
    scene: 'outfit' as const,
    prompt: '换装<Image1>',
    image: ONE_PIXEL_PNG,
    resolution: '1080p' as const,
    rtmpUrls: ['rtmp://a/1', 'rtmp://b/2', 'rtmp://a/1'],
  };

  it('创建请求必须显式传 vidu-s3，且不带 S2 专属字段', () => {
    const body = buildLiveCreateBody(config);
    expect(body.model).toBe(MODEL);
    expect(body.model).toBe('vidu-s3');
    expect(body).not.toHaveProperty('image_url');
    expect(body).not.toHaveProperty('editing_type');
    expect(body.images).toEqual([ONE_PIXEL_PNG]);
    expect(body.enhance).toBe(true);
    expect(body.resolution).toBe('1080p');
    expect(body.moderation).toBe('strict');
  });

  it('RTMP 地址去重后放入 rtmp_urls；为空时不传该字段', () => {
    expect(buildLiveCreateBody(config).rtmp_urls).toEqual(['rtmp://a/1', 'rtmp://b/2']);
    expect(buildLiveCreateBody({ ...config, rtmpUrls: [] })).not.toHaveProperty('rtmp_urls');
  });

  it('切换效果使用 type=19，且带完整的 prompt / images / enhance', () => {
    const signal = buildSwitchSignal('live_123', 'conn-uuid', 7, ' 换背景<Image1> ', [ONE_PIXEL_PNG]);
    expect(signal).toEqual({
      type: 19,
      live_id: 'live_123',
      conn_id: 'conn-uuid',
      seq_id: 7,
      payload: {
        editing: {
          prompt: '换背景<Image1>',
          images: [ONE_PIXEL_PNG],
          enhance: true,
        },
      },
    });
  });

  it('切换校验允许 0 张图，最多 2 张', () => {
    expect(validateSwitchPayload('加一点光效', [])).toBeNull();
    expect(validateSwitchPayload('换人', [ONE_PIXEL_PNG])).toBeNull();
    expect(validateSwitchPayload('x', [ONE_PIXEL_PNG, ONE_PIXEL_PNG, ONE_PIXEL_PNG])).toContain('最多 2');
    expect(validateSwitchPayload('   ', [])).toContain('不能为空');
    expect(validateSwitchPayload('x', ['not-a-url'])).not.toBeNull();
  });
});

describe('账户与计费', () => {
  it('汇总 remaining_credits 余额与并发信息', () => {
    const account = parseCredits({
      remaining_credits: [
        { type: 'metered', credit_remain: 1200, concurrency_limit: 5, current_concurrency: 1, queue_count: 0 },
        { type: 'test', credit_remain: 300, concurrency_limit: 2, current_concurrency: 0, queue_count: 1 },
      ],
    });
    expect(account.totalCredits).toBe(1500);
    expect(account.concurrencyLimit).toBe(5);
    expect(account.currentConcurrency).toBe(1);
    expect(account.queueCount).toBe(1);
  });

  it('兼容线上新结构：remains / exclusive_remains / queue_count（不重复累加）', () => {
    const account = parseCredits({
      packages: [
        {
          id: '100104878',
          type: 'metered',
          concurrency: 5,
          credit_amount: 10000,
          credit_remain: 8233,
        },
      ],
      remains: [
        {
          type: 'metered',
          credit_remain: 8233,
          concurrency_limit: 5,
          current_concurrency: 0,
          credit_remain_int64: '8233',
        },
      ],
      queue_count: 0,
      general_remains: [],
      exclusive_remains: [
        {
          type: 'metered',
          credit_remain: 8233,
          concurrency_limit: 5,
          current_concurrency: 0,
        },
      ],
    });
    expect(account.totalCredits).toBe(8233);
    expect(account.concurrencyLimit).toBe(5);
    expect(account.currentConcurrency).toBe(0);
    expect(account.queueCount).toBe(0);
  });

  it('只有 exclusive_remains / general_remains 时回退汇总', () => {
    const account = parseCredits({
      general_remains: [{ credit_remain: 40, concurrency_limit: 1 }],
      exclusive_remains: [{ credit_remain: 300, concurrency_limit: 3 }],
    });
    expect(account.totalCredits).toBe(340);
    expect(account.concurrencyLimit).toBe(3);
  });

  it('没有 remains 数组时用 packages 汇总余额与并发', () => {
    const account = parseCredits({
      packages: [
        { type: 'metered', concurrency: 5, credit_remain: 8233 },
        { type: 'test', concurrency: 2, credit_remain: 100 },
      ],
    });
    expect(account.totalCredits).toBe(8333);
    expect(account.concurrencyLimit).toBe(5);
  });

  it('空响应不崩溃', () => {
    expect(parseCredits(null).totalCredits).toBe(0);
    expect(parseCredits({}).concurrencyLimit).toBe(0);
  });

  it('按 1 积分/秒估算，向上取整', () => {
    expect(estimateCost(0)).toEqual({ credits: 0, cny: 0 });
    expect(estimateCost(1)).toEqual({ credits: 1, cny: 0.03 });
    expect(estimateCost(10.1).credits).toBe(11);
    expect(estimateCost(120).credits).toBe(120);
  });
});
