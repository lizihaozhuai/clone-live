import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Coins,
  Database,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../app/store.tsx';
import { KeyForm } from '../components/KeyForm.tsx';
import { Badge, Button, Switch } from '../components/ui.tsx';
import { clsx } from '../components/clsx.ts';
import { LIMITS, type KeyInfo } from '../lib/contract.ts';
import { creditsToCny, fmtCredits, fmtTime, regionLabel } from '../lib/format.ts';

export function KeysPage() {
  const {
    keys,
    activeKey,
    settings,
    dataDir,
    verifyKey,
    activateKey,
    deleteKey,
    setDemoMode,
    toast,
  } = useApp();
  const nav = useNavigate();
  const [verifying, setVerifying] = useState<string | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  async function handleVerify(k: KeyInfo) {
    setVerifying(k.id);
    try {
      const updated = await verifyKey(k.id);
      toast(
        'ok',
        '验证通过，余额已更新',
        `${updated.label} · ${fmtCredits(updated.account?.totalCredits ?? 0)} 积分 · 并发上限 ${updated.account?.concurrencyLimit ?? '—'}`,
      );
    } catch (err) {
      toast('danger', '验证失败', (err as Error).message);
    } finally {
      setVerifying(null);
    }
  }

  async function handleActivate(k: KeyInfo) {
    setActivating(k.id);
    try {
      await activateKey(k.id);
      toast('ok', '已切换当前账号', k.label);
    } catch (err) {
      toast('danger', '切换失败', (err as Error).message);
    } finally {
      setActivating(null);
    }
  }

  async function handleDelete(k: KeyInfo) {
    if (!window.confirm(`删除「${k.label}」？本机保存的 API Key 会一并清除，历史场记不受影响。`)) return;
    setDeleting(k.id);
    try {
      await deleteKey(k.id);
      toast('info', '已删除 Key', k.label);
    } catch (err) {
      toast('danger', '删除失败', (err as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  async function handleDemoToggle(v: boolean) {
    setDemoBusy(true);
    try {
      await setDemoMode(v);
      toast(
        'info',
        v ? '已开启演示模式' : '已关闭演示模式',
        v ? '直播台将使用窗口采集选区画布 + 滤镜模拟效果，不调用 Vidu API' : keys.length === 0 ? '请先添加 API Key' : '直播台将恢复使用当前 API Key',
      );
      if (v) nav('/');
    } catch (err) {
      toast('danger', '操作失败', (err as Error).message);
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-t1">密钥与设置</h1>
          <p className="mt-1 text-[12.5px] text-t3">
            填入你自己的 Vidu API Key，费用直接走你的账号。Key 只保存在本机，由本地服务保管并脱敏。
          </p>
        </div>
        <a
          href="https://platform.vidu.cn/api-keys"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-[12.5px] text-accent hover:underline"
        >
          去 Vidu 平台获取 API Key
          <ExternalLink className="size-3.5" />
        </a>
      </div>

      {/* 已有 Key 列表 */}
      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-accent" />
            <h2 className="text-[14px] font-semibold text-t1">已保存的 API Key</h2>
            <Badge tone="neutral">{keys.length}</Badge>
          </div>
          <span className="text-[11.5px] text-t3">点击左侧圆点设为当前账号</span>
        </div>
        {keys.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-t3">
            还没有保存的 Key。在下方表单填入你的 Vidu API Key 即可开始。
          </div>
        ) : (
          <div className="divide-y divide-line">
            {keys.map((k) => {
              const active = k.id === activeKey?.id;
              const balance = k.account?.totalCredits ?? null;
              return (
                <div
                  key={k.id}
                  className={clsx(
                    'flex flex-wrap items-center gap-4 px-5 py-4 transition-colors',
                    active ? 'bg-[rgba(139,124,255,0.055)]' : 'hover:bg-white/[0.015]',
                  )}
                >
                  <button
                    onClick={() => void handleActivate(k)}
                    disabled={active || activating === k.id}
                    title={active ? '当前使用中' : '设为当前账号'}
                    className="grid size-5 shrink-0 place-items-center rounded-full border border-line-strong transition-colors hover:border-accent"
                  >
                    {active && <span className="size-2.5 rounded-full bg-accent shadow-[0_0_10px_rgba(139,124,255,0.8)]" />}
                  </button>

                  <div className="min-w-[200px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-t1">{k.label}</span>
                      {active && <Badge tone="accent">当前使用</Badge>}
                      <Badge tone="neutral">{regionLabel(k.region)}</Badge>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-t3">
                      <span className="font-mono">{k.maskedKey}</span>
                      <span>添加于 {fmtTime(k.createdAt)}</span>
                      {k.verifiedAt && <span>最近验证 {fmtTime(k.verifiedAt)}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <div>
                      <div className="text-[10.5px] text-t3">可用余额</div>
                      <div
                        className={clsx(
                          'mt-0.5 flex items-baseline gap-1 tabular',
                          balance !== null && balance < LIMITS.minBalance ? 'text-warn' : 'text-t1',
                        )}
                      >
                        <span className="text-[19px] font-semibold leading-none">{fmtCredits(balance)}</span>
                        <span className="text-[11px] text-t3">积分</span>
                      </div>
                    </div>
                    <div className="hidden sm:block">
                      <div className="text-[10.5px] text-t3">并发上限</div>
                      <div className="mt-0.5 text-[15px] font-medium leading-tight tabular text-t1">
                        {k.account?.concurrencyLimit ?? '—'}
                        <span className="ml-1 text-[11px] font-normal text-t3">
                          已用 {k.account?.currentConcurrency ?? '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="ml-auto flex items-center gap-1.5">
                    {!active && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={activating === k.id}
                        onClick={() => void handleActivate(k)}
                      >
                        设为当前
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={verifying === k.id}
                      icon={<RefreshCw className="size-3" />}
                      onClick={() => void handleVerify(k)}
                    >
                      验证 / 刷新余额
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={deleting === k.id}
                      icon={<Trash2 className="size-3.5" />}
                      className="text-t3 hover:text-danger"
                      onClick={() => void handleDelete(k)}
                    >
                      删除
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* 添加 Key */}
        <div className="panel p-5 md:p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">
              <KeyRound className="size-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-t1">添加 Vidu API Key</h2>
              <p className="mt-0.5 text-[12px] text-t3">
                保存前会先向 Vidu 验证一次，验证失败不会保存任何内容
              </p>
            </div>
          </div>
          <KeyForm
            submitLabel="验证并保存 API Key"
            onSuccess={() => {
              toast('info', '现在可以回直播台开始真实克隆直播了');
            }}
          />
          <div className="mt-4 rounded-xl border border-line bg-bg2/50 px-3.5 py-3 text-[11.5px] leading-relaxed text-t3">
            <p className="font-medium text-t2">找不到 API Key？</p>
            <p className="mt-1">
              登录 Vidu 平台工作台 → 左侧「API Key」→ 新建 Key，复制以 <code className="font-mono text-t2">vda_</code> 开头的字符串。
              国内站账号选「国内」，海外站账号选「海外」，两者不能混用。
            </p>
          </div>
        </div>

        {/* 右侧：演示模式 + 计费 + 安全 */}
        <div className="space-y-4">
          <div className="panel p-5">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="size-4 text-mint" />
              <h2 className="text-[14px] font-semibold text-t1">演示模式</h2>
            </div>
            <Switch
              checked={settings.demoMode}
              onChange={(v) => void handleDemoToggle(v)}
              disabled={demoBusy}
              label={settings.demoMode ? '正在使用演示模式' : '演示模式已关闭'}
              desc="开启后克隆直播只使用窗口采集选区画布 + 滤镜模拟效果，不调用 Vidu API、不消耗积分，适合先体验界面与流程。"
            />
            {settings.demoMode && keys.length > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-[rgba(79,227,208,0.25)] bg-[rgba(79,227,208,0.06)] px-3 py-2 text-[11.5px] text-t2">
                <CheckCircle2 className="size-3.5 shrink-0 text-mint" />
                你已有 API Key；关闭演示模式后直播台会使用当前账号。
                <button
                  onClick={() => void handleDemoToggle(false)}
                  className="ml-auto shrink-0 text-mint hover:underline"
                >
                  关闭演示
                </button>
              </div>
            )}
            {!settings.demoMode && keys.length === 0 && (
              <div className="mt-3 text-[11.5px] text-warn">还没有 API Key：填写上方表单，或开启演示模式先体验界面。</div>
            )}
          </div>

          <div className="panel p-5">
            <div className="mb-3 flex items-center gap-2">
              <Coins className="size-4 text-accent" />
              <h2 className="text-[14px] font-semibold text-t1">计费说明</h2>
            </div>
            <ul className="space-y-2 text-[12px] leading-relaxed text-t2">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
                <span>
                  实时编辑 <b className="font-medium text-t1">1 积分/秒</b>，约{' '}
                  <b className="font-medium text-t1">{creditsToCny(60)}/分钟</b>，按实际直播秒数计费。
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
                <span>
                  1 积分 ≈ ¥0.03125；创建会话要求账户余额至少 <b className="font-medium text-t1">{LIMITS.minBalance} 积分</b>。
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
                <span>本页「本场预估消耗」按本机计时估算，最终以服务端账单为准；结束后可到场记同步。</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
                <span>RTMP 推流与托管 RTC 不额外加价；推流地址仅创建会话时提交。</span>
              </li>
            </ul>
          </div>

          <div className="panel p-5">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="size-4 text-ok" />
              <h2 className="text-[14px] font-semibold text-t1">密钥与数据安全</h2>
            </div>
            <p className="text-[12px] leading-relaxed text-t3">
              CloneLive 没有账号体系、没有云端服务器。你的 API Key 只保存在本机数据目录，由本地 Node 服务持有并用于调用 Vidu 官方接口；前端页面永远拿不到明文 Key。
            </p>
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-line bg-bg2/60 px-3 py-2.5">
              <Database className="mt-0.5 size-3.5 shrink-0 text-t3" />
              <div className="min-w-0">
                <div className="text-[11px] text-t3">本机数据目录</div>
                <code className="mt-0.5 block break-all font-mono text-[11px] leading-relaxed text-t2">{dataDir}</code>
                <div className="mt-1 text-[11px] leading-relaxed text-t3">
                  含 <span className="font-mono text-t2">secrets.json</span>（权限 0600）与{' '}
                  <span className="font-mono text-t2">clone-live.db</span>。删除该目录即可彻底清除本地数据。
                </div>
              </div>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-t3">
              请求只发往 <code className="font-mono text-t2">api.vidu.cn</code> / <code className="font-mono text-t2">api.vidu.com</code>
              以及阿里云 RTC SDK；日志中的 Key 一律脱敏。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
