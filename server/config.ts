import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST = process.env.HOST ?? '127.0.0.1';
export const PORT = Number(process.env.PORT ?? 8787);

/** 数据目录：密钥、数据库都在这里；不放任何网页可见的资产 */
export const DATA_DIR = path.resolve(process.env.CLONE_LIVE_HOME ?? path.join(os.homedir(), '.clone-live'));
export const SECRETS_FILE = path.join(DATA_DIR, 'secrets.json');
export const DB_FILE = path.join(DATA_DIR, 'clone-live.db');

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

/** 仅用于测试/私有部署时覆盖上游地址；默认使用官方 api.vidu.cn / api.vidu.com */
export const UPSTREAM_HTTP_OVERRIDE = process.env.CLONE_LIVE_VIDU_HTTP_ORIGIN ?? '';
export const UPSTREAM_WS_OVERRIDE = process.env.CLONE_LIVE_VIDU_WS_ORIGIN ?? '';

export function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(DATA_DIR, 0o700);
    } catch {
      /* ignore */
    }
  }
}
