import { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useApp } from '../app/store.tsx';
import { ApiError } from '../lib/api.ts';
import {
  type KeyInfo,
  type Region,
  isValidApiKeyFormat,
  normalizeApiKey,
} from '../lib/contract.ts';
import { regionLabel } from '../lib/format.ts';
import { Button, Callout, FieldLabel, Input, Segmented } from './ui.tsx';

export function KeyForm({
  onSuccess,
  submitLabel = '验证并保存',
}: {
  onSuccess?: (key: KeyInfo) => void;
  submitLabel?: string;
}) {
  const { addKey, toast } = useApp();
  const [region, setRegion] = useState<Region>('cn');
  const [key, setKey] = useState('');
  const [label, setLabel] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  const keyUrl = region === 'cn' ? 'https://platform.vidu.cn/api-keys' : 'https://platform.vidu.com/api-keys';

  async function submit() {
    setError(null);
    const normalized = normalizeApiKey(key);
    if (!isValidApiKeyFormat(normalized)) {
      setError({ message: 'API Key 格式不正确：应以 vda_ 开头，长度不少于 12 位' });
      return;
    }
    setBusy(true);
    try {
      const saved = await addKey({ key: normalized, region, label: label.trim() || undefined });
      toast('ok', 'API Key 验证通过', `${saved.label} · 余额 ${(saved.account?.totalCredits ?? 0).toLocaleString('zh-CN')} 积分`);
      setKey('');
      setLabel('');
      onSuccess?.(saved);
    } catch (err) {
      const e = err as ApiError;
      setError({ message: e.message, hint: e.hint });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel right="Key 与区域必须一致">接入区域</FieldLabel>
        <Segmented
          value={region}
          onChange={setRegion}
          className="w-full"
          options={[
            { value: 'cn', label: '国内 · api.vidu.cn' },
            { value: 'global', label: '海外 · api.vidu.com' },
          ]}
        />
      </div>

      <div>
        <FieldLabel
          right={
            <a href={keyUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              去 Vidu 平台获取 ↗
            </a>
          }
        >
          Vidu API Key <span className="text-danger">*</span>
        </FieldLabel>
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-t3" />
          <Input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            type={show ? 'text' : 'password'}
            placeholder="vda_..."
            autoComplete="off"
            spellCheck={false}
            className="pl-9 pr-10 font-mono"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void submit();
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow((s) => !s)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-t3 hover:text-t2"
            title={show ? '隐藏 Key' : '显示 Key'}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>

      <div>
        <FieldLabel right="可选，便于区分多个账号">备注名</FieldLabel>
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="例如：主账号 / 小号"
          maxLength={24}
        />
      </div>

      {error && (
        <Callout tone="danger" icon={<TriangleAlert className="size-4 text-danger" />} title={error.message}>
          {error.hint ?? '请确认 Key 未过期、未被禁用，且与所选区域一致。'}
        </Callout>
      )}

      <Button
        variant="primary"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={!key.trim()}
        onClick={() => void submit()}
        icon={<KeyRound className="size-4" />}
      >
        {busy ? '正在验证 Key…' : submitLabel}
      </Button>

      <div className="flex items-start gap-2 rounded-xl border border-line bg-bg2/60 px-3.5 py-3 text-[11.5px] leading-relaxed text-t3">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
        <span>
          Key 只保存在本机数据目录的 <code className="font-mono text-t2">secrets.json</code>（权限 0600），只由本地服务发往{' '}
          <code className="font-mono text-t2">{region === 'cn' ? 'api.vidu.cn' : 'api.vidu.com'}</code>，不会写进前端页面，也不会发往任何第三方。
          {regionLabel(region)} 与 Key 必须匹配。
        </span>
      </div>
    </div>
  );
}
