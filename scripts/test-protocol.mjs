// 验证 CloneLive 后端 ↔ 模拟 Vidu 上游 的完整协议链路（不消耗任何真实积分）
//
// 步骤：
//   终端 1：npm run mock:upstream                      # 起模拟上游 :9900
//   终端 2：CLONE_LIVE_HOME=/tmp/clone-live-test PORT=8792 \
//           CLONE_LIVE_VIDU_HTTP_ORIGIN=http://127.0.0.1:9900 \
//           CLONE_LIVE_VIDU_WS_ORIGIN=ws://127.0.0.1:9900 npm start
//   终端 3：npm run test:protocol
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const WebSocket = require('ws');

const BASE = process.env.BASE ?? 'http://127.0.0.1:8792';
const WS_BASE = BASE.replace(/^http/, 'ws');
const MOCK_LOG = process.env.CLONE_LIVE_MOCK_LOG ?? path.join(os.tmpdir(), 'clone-live-mock-log.json');
const ONE_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const results = [];
function ok(name, cond, extra = '') {
  results.push({ name, pass: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}
async function j(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

// 1. 非法 Key 格式
{
  const r = await j('POST', '/api/keys', { key: 'not-a-key', region: 'cn' });
  ok('非法 Key 格式被拒（400）', r.status === 400 && /vda_/.test(r.data.error ?? ''));
}

// 2. 模拟上游返回 401 的 Key
{
  const r = await j('POST', '/api/keys', { key: 'vda_wrongkey123456', region: 'cn' });
  ok('上游 401 的 Key 验证失败且不保存', r.status === 400 && !!r.data.hint);
  const b = await j('GET', '/api/bootstrap');
  ok('验证失败不落盘', b.data.keys.length === 0);
}

// 3. 正确 Key
{
  const r = await j('POST', '/api/keys', { key: 'Token vda_mockkey123456', region: 'cn', label: '演示账号' });
  ok(
    '正确 Key 验证通过并返回余额',
    r.status === 200 && r.data.key?.account?.totalCredits === 1200 && r.data.key?.maskedKey === 'vda_mo****456',
  );
}

// 4. 创建直播：非法参数
{
  const r = await j('POST', '/api/live/sessions', {
    scene: 'character',
    prompt: '',
    image: ONE_PIXEL,
    resolution: '720p',
    rtmpUrls: [],
  });
  ok('空提示词被拒（400）', r.status === 400);
  const r2 = await j('POST', '/api/live/sessions', {
    scene: 'character',
    prompt: '换成<Image1>',
    image: ONE_PIXEL,
    resolution: '720p',
    rtmpUrls: ['http://not-rtmp'],
  });
  ok('非 rtmp:// 推流地址被拒（400）', r2.status === 400);
}

// 5. 创建直播：成功
let sessionId;
{
  const r = await j('POST', '/api/live/sessions', {
    scene: 'character',
    prompt: '将画面中的主角替换为<Image1>中的人物，保留动作。',
    image: ONE_PIXEL,
    resolution: '1080p',
    rtmpUrls: ['rtmp://a.example/live/key', 'rtmp://b.example/live/key', 'rtmp://a.example/live/key'],
  });
  ok('创建直播成功', r.status === 200 && !!r.data.session?.id, JSON.stringify({ status: r.status, error: r.data.error }).slice(0, 140));
  if (r.status !== 200) process.exit(1);
  sessionId = r.data.session.id;
  const blob = JSON.stringify(r.data);
  ok('响应不泄露 client_secret 与 API Key', !blob.includes('secret_should_not_reach_browser') && !blob.includes('vda_mockkey123456'));
  ok(
    '返回 model=vidu-s3 对应的会话、分辨率、render_uid 与 RTC 凭证',
    r.data.rtc?.token === 'mock-rtc-token' && r.data.renderUid === 'renderer-mock' && r.data.liveDurationSec === 600,
  );
}

// 6. 校验模拟上游收到的创建请求体
{
  const log = JSON.parse(fs.readFileSync(MOCK_LOG, 'utf8'));
  const b = log.createBodies[log.createBodies.length - 1];
  ok('上游收到 model=vidu-s3', b.model === 'vidu-s3');
  ok('上游收到 1 张参考图（带 MIME 前缀的 Base64）', b.imagesCount === 1 && b.firstImagePrefix === 'data:image/png;base64,');
  ok('S3 请求不含 image_url / editing_type', b.hasImageUrlField === false && b.hasEditingTypeField === false);
  ok('RTMP 去重后传给 rtmp_urls（2 个）', Array.isArray(b.rtmp_urls) && b.rtmp_urls.length === 2);
  ok('创建请求带 X-Request-ID', typeof b.xRequestId === 'string' && b.xRequestId.length >= 16);
}

// 7. WebSocket 控制通道
{
  const ws = new WebSocket(`${WS_BASE}/ws/live?session=${encodeURIComponent(sessionId)}`);
  const seen = [];
  const waiters = [];
  ws.on('message', (data) => {
    const m = JSON.parse(String(data));
    seen.push(m);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].test(m)) {
        waiters[i].resolve(m);
        waiters.splice(i, 1);
      }
    }
  });
  const waitFor = (test, ms = 8000) =>
    new Promise((resolve, reject) => {
      const hit = seen.find(test);
      if (hit) return resolve(hit);
      const w = { test, resolve: (m) => { clearTimeout(t); resolve(m); } };
      waiters.push(w);
      const t = setTimeout(() => reject(new Error('timeout waiting for WS event')), ms);
    });

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  await waitFor((m) => m.type === 'status' && m.state === 'ready');
  ok('控制通道初始化成功（status ready）', true);

  ws.send(JSON.stringify({ action: 'switch', prompt: '   ', images: [] }));
  const badSwitch = await waitFor((m) => m.type === 'error');
  ok('空提示词的切换被拦截', badSwitch.type === 'error');

  ws.send(JSON.stringify({ action: 'switch', prompt: '换成背景<Image1>', images: [ONE_PIXEL], enhance: true }));
  const sent = await waitFor((m) => m.type === 'switch_sent');
  const res = await waitFor((m) => m.type === 'switch_result');
  ok('切换返回 switch_sent 与 switch_result 成功', res.success === true && res.seqId === sent.seqId);

  const closedP = new Promise((resolve) => ws.once('close', (code) => resolve(code)));
  ws.send(JSON.stringify({ action: 'hangup' }));
  const hang = await waitFor((m) => m.type === 'hangup');
  const code = await closedP;
  ok('挂断收到 hangup 事件并关闭 WS', ['user_end', 'user_hangup'].includes(hang.reason) && code === 1000);
}

// 8. 上游日志：切换与挂断信令
{
  const log = JSON.parse(fs.readFileSync(MOCK_LOG, 'utf8'));
  ok('平台收到 type=19 切换信令', log.switches.length === 1 && log.switches[0].prompt === '换成背景<Image1>');
  ok('平台收到 type=5 挂断信令', log.hangups.length >= 1 && log.hangups[0].reason === 'user_hangup');
  ok('上游 WS 连接使用 conn_id 与 client_secret', log.upgrades.length >= 1 && log.upgrades[0].hasSecret === true);
}

// 9. 同步账单与导出
{
  await new Promise((r) => setTimeout(r, 1900));
  const r = await j('POST', `/api/live/sessions/${sessionId}/sync`);
  ok(
    '同步账单回写计费秒数与积分',
    r.status === 200 && r.data.session?.billedSeconds === 12 && r.data.session?.creditsCost === 12 && r.data.session?.closeReason === 'user_end',
  );
  const csv = await fetch(BASE + '/api/live/sessions/export.csv').then((x) => x.text());
  ok('CSV 导出含记录与表头', csv.includes('计费秒数') && csv.includes('live_mock_1'));
}

// 10. 无密钥的会话不存在错误
{
  const r = await j('POST', '/api/live/sessions/not-a-session/sync');
  ok('同步不存在的会话返回 404', r.status === 404);
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
