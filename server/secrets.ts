import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AccountInfo, KeyInfo, Region } from '../shared/types.ts';
import { maskKey } from '../shared/validate.ts';
import { SECRETS_FILE } from './config.ts';

export interface SecretKey {
  id: string;
  label: string;
  region: Region;
  key: string;
  createdAt: string;
  verifiedAt: string | null;
  account: AccountInfo | null;
}

interface SecretsFile {
  keys: SecretKey[];
}

function read(): SecretsFile {
  try {
    const raw = fs.readFileSync(SECRETS_FILE, 'utf8');
    const data = JSON.parse(raw) as SecretsFile;
    return { keys: Array.isArray(data.keys) ? data.keys : [] };
  } catch {
    return { keys: [] };
  }
}

function write(data: SecretsFile): void {
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(SECRETS_FILE, 0o600);
    } catch {
      /* ignore */
    }
  }
}

export function listSecrets(): SecretKey[] {
  return read().keys;
}

export function getSecret(id: string): SecretKey | null {
  return read().keys.find((k) => k.id === id) ?? null;
}

export function addSecret(input: { label: string; region: Region; key: string; account: AccountInfo }): SecretKey {
  const data = read();
  const item: SecretKey = {
    id: crypto.randomUUID(),
    label: input.label.trim() || '我的 Vidu 账号',
    region: input.region,
    key: input.key,
    createdAt: new Date().toISOString(),
    verifiedAt: new Date().toISOString(),
    account: input.account,
  };
  data.keys.push(item);
  write(data);
  return item;
}

export function updateSecret(id: string, patch: Partial<SecretKey>): SecretKey | null {
  const data = read();
  const item = data.keys.find((k) => k.id === id);
  if (!item) return null;
  Object.assign(item, patch);
  write(data);
  return item;
}

export function removeSecret(id: string): boolean {
  const data = read();
  const before = data.keys.length;
  data.keys = data.keys.filter((k) => k.id !== id);
  if (data.keys.length === before) return false;
  write(data);
  return true;
}

export function toKeyInfo(s: SecretKey): KeyInfo {
  return {
    id: s.id,
    label: s.label,
    region: s.region,
    maskedKey: maskKey(s.key),
    createdAt: s.createdAt,
    verifiedAt: s.verifiedAt,
    account: s.account,
  };
}
