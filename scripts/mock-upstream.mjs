// 本地模拟 Vidu 上游，用于验证 CloneLive 后端协议（不产生任何真实调用/扣费）
// 用法：node scripts/mock-upstream.mjs [端口，默认 9900]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.MOCK_PORT ?? process.argv[2] ?? 9900);
const MOCK_LOG = process.env.CLONE_LIVE_MOCK_LOG ?? path.join(os.tmpdir(), 'clone-live-mock-log.json');
const log = { createBodies: [], switches: [], hangups: [], upgrades: [] };
function save() {
  fs.writeFileSync(MOCK_LOG, JSON.stringify(log, null, 2));
}
save();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  let body = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const json = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };
  const auth = req.headers.authorization ?? '';

  if (req.method === 'GET' && url.pathname === '/ent/v2/credits') {
    if (!auth.includes('vda_mockkey123456')) {
      return json(401, { code: 'Unauthorized', reason: 'Unauthorized', message: 'invalid api key (mock)' });
    }
    return json(200, {
      remaining_credits: [
        { type: 'metered', credit_remain: 1200, concurrency_limit: 3, current_concurrency: 0, queue_count: 0 },
      ],
      packages: [],
    });
  }

  if (req.method === 'POST' && url.pathname === '/live/v1/streams') {
    // 每场新会话清空上一场的信令记录，测试断言才能按场次独立成立
    log.switches = [];
    log.hangups = [];
    log.upgrades = [];
    log.createBodies.push({
      authStyle: auth.startsWith('Token ') ? 'token' : 'raw',
      model: body?.model,
      prompt: body?.prompt,
      promptBytes: Buffer.byteLength(String(body?.prompt ?? '')),
      imagesCount: Array.isArray(body?.images) ? body.images.length : -1,
      firstImagePrefix: typeof body?.images?.[0] === 'string' ? body.images[0].slice(0, 22) : null,
      hasImageUrlField: !!body && 'image_url' in body,
      hasEditingTypeField: !!body && 'editing_type' in body,
      resolution: body?.resolution,
      rtmp_urls: body?.rtmp_urls,
      enhance: body?.enhance,
      moderation: body?.moderation,
      xRequestId: req.headers['x-request-id'] ?? null,
    });
    save();
    if (!body || body.model !== 'vidu-s3') {
      return json(400, { code: 400, reason: 'FieldInvalid', message: 'model must be vidu-s3' });
    }
    if (auth !== 'vda_mockkey123456' && auth !== 'Token vda_mockkey123456') {
      return json(403, { code: 403, reason: 'Forbidden', message: 'bad key' });
    }
    const t = Math.floor(Date.now() / 1000);
    return json(200, {
      live: {
        id: 'live_mock_1',
        model: 'vidu-s3',
        resolution: body.resolution ?? '720p',
        live_duration: 600,
        status: 'waiting',
        created_at: String(t),
        trace_id: 'trace-mock-1',
      },
      client_secret: 'secret_should_not_reach_browser',
      rtc: {
        provider: 'artc',
        app_id: 'mock-app',
        channel_id: 'mock-channel',
        user_id: 'mock-user',
        token: 'mock-rtc-token',
        token_expire_at: String(t + 3600),
      },
      render_uid: 'renderer-mock',
    });
  }

  if (req.method === 'GET' && /^\/live\/v1\/lives\/[^/]+$/.test(url.pathname)) {
    const id = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    if (id !== 'live_mock_1') return json(404, { code: 404, reason: 'TaskNotFound', message: 'live not found' });
    const t = Math.floor(Date.now() / 1000);
    return json(200, {
      live: {
        id,
        status: 'ended',
        billed_seconds: 12,
        credits_cost: 12,
        close_reason: 'user_end',
        live_duration: 600,
        trace_id: 'trace-mock-1',
        start_time: t - 12,
        end_time: t,
      },
    });
  }

  return json(404, { error: 'not found' });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  log.upgrades.push({
    path: url.pathname,
    conn_id: url.searchParams.get('conn_id'),
    hasSecret: url.searchParams.get('client_secret') === 'secret_should_not_reach_browser',
  });
  save();
  const m = /^\/live\/s_editing\/realtime\/([^/]+)\/stream$/.exec(url.pathname);
  if (!m) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const liveId = decodeURIComponent(m[1]);
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg.type === 1) {
        ws.send(
          JSON.stringify({
            type: 2,
            live_id: liveId,
            conn_id: msg.conn_id,
            seq_id: msg.seq_id + 1,
            payload: {
              conn_init_ack: {
                success: true,
                error_code: '',
                error_msg: '',
                server_timestamp: String(Math.floor(Date.now() / 1000)),
              },
            },
          }),
        );
      } else if (msg.type === 19) {
        log.switches.push({
          seq_id: msg.seq_id,
          prompt: msg.payload?.editing?.prompt,
          imagesCount: msg.payload?.editing?.images?.length,
          enhance: msg.payload?.editing?.enhance,
        });
        save();
        ws.send(
          JSON.stringify({
            type: 104,
            live_id: liveId,
            conn_id: msg.conn_id,
            seq_id: msg.seq_id,
            payload: { msg: { source: 'editing', success: true } },
          }),
        );
      } else if (msg.type === 5) {
        log.hangups.push({ seq_id: msg.seq_id, reason: msg.payload?.hangup?.hangup_reason });
        save();
        ws.send(
          JSON.stringify({
            type: 6,
            live_id: liveId,
            conn_id: msg.conn_id,
            payload: { hangup: { hangup_reason: msg.payload?.hangup?.hangup_reason ?? 'user_hangup' } },
          }),
        );
        setTimeout(() => ws.close(1000, 'mock ended'), 60);
      }
    });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-vidu] listening on http://127.0.0.1:${PORT}  (log: ${MOCK_LOG})`);
});
