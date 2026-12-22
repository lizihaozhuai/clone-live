import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { VERSION } from '../shared/types.ts';
import { api } from './api.ts';
import { DIST_DIR, HOST, PORT, ensureDirs } from './config.ts';
import { attachBrowserSocket, shutdownAllLives } from './liveProxy.ts';
import { redactString } from './redact.ts';

ensureDirs();

const app = new Hono();
app.route('/api', api);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * 首次返回页面时清一次旧缓存，并给 HTML 设置 no-store。
 * 端口 8787 之前可能被其他本地工具或旧版页面用过，浏览器缓存了旧页面时会显示过期的界面，
 * 这里通过 Cache-Control + Clear-Site-Data 避免新服务仍加载到旧 HTML / 旧 JS。
 */
let clearedOriginCache = false;
function htmlHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': MIME['.html'],
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    Expires: '0',
  };
  if (!clearedOriginCache) {
    headers['Clear-Site-Data'] = '"cache"';
    clearedOriginCache = true;
  }
  return headers;
}

function serveFrontend(c: any): Response {
  const reqPath = decodeURIComponent(new URL(c.req.url).pathname);
  const rel = reqPath === '/' ? 'index.html' : path.normalize(reqPath).replace(/^([/\\])+/, '');
  const target = path.join(DIST_DIR, rel);
  if (!target.startsWith(DIST_DIR)) return c.text('Forbidden', 403);
  if (reqPath !== '/' && fs.existsSync(target) && fs.statSync(target).isFile()) {
    const ext = path.extname(target).toLowerCase();
    const isHtml = ext === '.html';
    const headers: Record<string, string> = isHtml
      ? htmlHeaders()
      : {
          'Content-Type': MIME[ext] ?? 'application/octet-stream',
          'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
        };
    return new Response(fs.readFileSync(target), {
      headers,
    });
  }
  const index = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(index)) {
    return new Response(fs.readFileSync(index), { headers: htmlHeaders() });
  }
  return c.text(
    `CloneLive v${VERSION} API 已启动。\n` +
      `前端开发模式请另开终端执行 npm run dev；或以 npm run build 生成界面后刷新本页。\n`,
  );
}

app.get('*', (c) => serveFrontend(c));

const server = serve({ fetch: app.fetch, hostname: HOST, port: PORT }, (info) => {
  console.log(`[clone-live] v${VERSION} 已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${info.port}`);
  console.log(`[clone-live] 界面: ${fs.existsSync(DIST_DIR) ? '已构建 (dist/)' : '未构建，请执行 npm run dev 或 npm run build'}`);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });

server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws/live') {
      socket.destroy();
      return;
    }
    const sessionId = url.searchParams.get('session') ?? '';
    if (!sessionId) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      attachBrowserSocket(ws, sessionId);
    });
  } catch (err) {
    console.warn('[clone-live] upgrade failed:', redactString((err as Error).message));
    socket.destroy();
  }
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[clone-live] 收到 ${signal}，正在结束进行中的直播并退出…`);
  try {
    shutdownAllLives();
  } catch {
    /* ignore */
  }
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
