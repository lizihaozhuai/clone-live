import { maskKey } from '../shared/validate.ts';

const KEY_RE = /vda_[A-Za-z0-9_-]{4,}/g;
const SENSITIVE_KEYS = new Set(['authorization', 'api_key', 'apikey', 'key', 'token', 'client_secret', 'secret']);

export function redactString(s: string): string {
  return s.replace(KEY_RE, 'vda_****');
}

/** 递归脱敏：敏感字段名打码；字符串中的 vda_ Key 替换为掩码 */
export function redact<T>(value: T, depth = 0): T {
  if (depth > 6) return value;
  if (typeof value === 'string') return redactString(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        if (typeof v === 'string' && /^vda_[A-Za-z0-9_-]{4,}$/.test(v)) out[k] = maskKey(v);
        else if (typeof v === 'string' && v.startsWith('Token ')) out[k] = `Token ${maskKey(v.slice(6))}`;
        else out[k] = '****';
      } else {
        out[k] = redact(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

export { maskKey };
