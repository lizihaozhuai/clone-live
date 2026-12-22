import { describe, expect, it } from 'vitest';
import { maskKey, redact, redactString } from '../server/redact.ts';

describe('日志脱敏', () => {
  it('maskKey 保留首尾', () => {
    expect(maskKey('vda_abcdefghijklmnop')).toBe('vda_ab****nop');
  });

  it('字符串中的 vda_ Key 被打码', () => {
    expect(redactString('Authorization: vda_secretvalue123')).toBe('Authorization: vda_****');
  });

  it('敏感字段整体打码（非 vda_ 值）', () => {
    const out = redact({
      authorization: 'Token vda_xxx',
      client_secret: 'abc',
      token: 'xyz',
      normal: 'keep',
    });
    expect(out.authorization).not.toContain('vda_xxx');
    expect(out.client_secret).toBe('****');
    expect(out.token).toBe('****');
    expect(out.normal).toBe('keep');
  });

  it('敏感字段里形如 vda_ 的值用 maskKey', () => {
    const out = redact({ api_key: 'vda_abcdefghijklmnop' });
    expect(out.api_key).toBe('vda_ab****nop');
  });

  it('嵌套对象递归脱敏', () => {
    const out = redact({ nested: [{ token: 'vda_abcdefghijkl' }] });
    expect(JSON.stringify(out)).not.toContain('abcdefghijkl');
  });
});
