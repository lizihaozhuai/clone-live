import { NavLink, Outlet } from 'react-router-dom';
import {
  Clapperboard,
  Coins,
  History,
  KeyRound,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useApp } from './store.tsx';
import { fmtCredits } from '../lib/format.ts';
import { clsx } from '../components/clsx.ts';
import { Badge } from '../components/ui.tsx';

const NAV = [
  { to: '/', label: '克隆直播', icon: Radio, end: true },
  { to: '/history', label: '场记', icon: History },
  { to: '/keys', label: '密钥与设置', icon: KeyRound },
];

export function Layout() {
  const { activeKey, settings, version } = useApp();
  const demo = settings.demoMode || !activeKey;

  return (
    <div className="flex h-full">
      {/* 桌面侧栏 */}
      <aside className="hidden w-[236px] shrink-0 flex-col border-r border-line bg-[rgba(10,12,19,0.7)] backdrop-blur-xl md:flex">
        <div className="flex h-[68px] items-center gap-3 px-5">
          <div className="relative grid size-9 place-items-center rounded-xl bg-[linear-gradient(135deg,#8b7cff,#d26bff)] shadow-[0_10px_26px_-10px_rgba(160,110,255,0.9)]">
            <Clapperboard className="size-[18px] text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold tracking-tight text-t1">CloneLive</div>
            <div className="text-[11px] text-t3">克隆直播台</div>
          </div>
        </div>

        <nav className="mt-2 flex-1 space-y-1 px-3">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  clsx(
                    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-all',
                    isActive
                      ? 'bg-[linear-gradient(90deg,rgba(139,124,255,0.18),rgba(139,124,255,0.04))] font-medium text-t1 ring-1 ring-[rgba(139,124,255,0.25)]'
                      : 'text-t2 hover:bg-bg2 hover:text-t1',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[linear-gradient(180deg,#8b7cff,#d26bff)]" />
                    )}
                    <Icon className={clsx('size-[17px] shrink-0', isActive ? 'text-accent' : 'text-t3 group-hover:text-t2')} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* 当前账号卡片 */}
        <div className="space-y-2 p-3">
          <div className="rounded-2xl border border-line bg-bg1/80 p-3.5">
            {demo ? (
              <>
                <div className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-mint" />
                  <span className="text-[12.5px] font-medium text-t1">演示模式</span>
                  <Badge tone="mint" className="ml-auto">
                    不扣积分
                  </Badge>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-t3">
                  采集任意窗口并框选区域，用本机画布 + 滤镜模拟克隆效果，不调用 Vidu API。
                </p>
                <NavLink
                  to="/keys"
                  className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
                >
                  <KeyRound className="size-3.5" />
                  填入 API Key 开启真实克隆
                </NavLink>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <span className="size-2 rounded-full bg-ok shadow-[0_0_10px_rgba(61,220,151,0.8)]" />
                  <span className="min-w-0 truncate text-[12.5px] font-medium text-t1">{activeKey!.label}</span>
                  <span className="ml-auto text-[10.5px] uppercase tracking-wider text-t3">
                    {activeKey!.region === 'cn' ? 'CN' : 'GLOBAL'}
                  </span>
                </div>
                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <div className="text-[10.5px] text-t3">可用余额</div>
                    <div className="mt-0.5 flex items-baseline gap-1">
                      <span className="text-[20px] font-semibold leading-none tracking-tight text-t1 tabular">
                        {fmtCredits(activeKey!.account?.totalCredits ?? null)}
                      </span>
                      <span className="text-[11px] text-t3">积分</span>
                    </div>
                  </div>
                  <Coins className="size-4 text-t3" />
                </div>
                <div className="mt-2 truncate font-mono text-[10.5px] text-t3">{activeKey!.maskedKey}</div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between px-1.5 text-[10.5px] text-t3">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="size-3 text-ok" />
              本地服务 · v{version}
            </span>
            <span>非官方社区项目</span>
          </div>
        </div>
      </aside>

      {/* 主区 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 移动端顶栏 */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-[rgba(10,12,19,0.7)] px-4 backdrop-blur-xl md:hidden">
          <div className="grid size-7 place-items-center rounded-lg bg-[linear-gradient(135deg,#8b7cff,#d26bff)]">
            <Clapperboard className="size-3.5 text-white" />
          </div>
          <span className="text-[14px] font-semibold text-t1">CloneLive</span>
          <nav className="ml-auto flex items-center gap-1">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  clsx(
                    'rounded-lg px-2.5 py-1.5 text-[12px]',
                    isActive ? 'bg-accent-soft text-accent' : 'text-t3',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1320px] px-4 py-5 md:px-7 md:py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
