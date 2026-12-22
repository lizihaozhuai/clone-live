import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Coins,
  Copy,
  Download,
  History,
  Loader2,
  Mountain,
  Palette,
  Radio,
  RefreshCw,
  Shirt,
  Sparkles,
  UserRound,
  Wallet,
  Clock3,
} from 'lucide-react';
import { useApp } from '../app/store.tsx';
import {
  CLOSE_REASON_LABEL,
  type LiveSession,
  type SceneId,
} from '../lib/contract.ts';
import { Badge, Button, Segmented } from '../components/ui.tsx';
import { clsx } from '../components/clsx.ts';
import { copyText, creditsToCny, fmtCredits, fmtDuration, fmtTime } from '../lib/format.ts';

const SCENE_ICONS = {
  character: UserRound,
  outfit: Shirt,
  background: Mountain,
  style: Palette,
} as const;

const SCENE_ACCENT: Record<SceneId, string> = {
  character: '#8b7cff',
  outfit: '#ff7ab6',
  background: '#4fe3d0',
  style: '#f5b94a',
};

export function HistoryPage() {
  const { sessions, syncSession, refreshSessions, toast } = useApp();
  const nav = useNavigate();
  const [filter, setFilter] = useState<'all' | 'real' | 'demo'>('all');
  const [syncing, setSyncing] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const list = useMemo(() => {
    return sessions.filter((s) => (filter === 'all' ? true : filter === 'demo' ? s.demo : !s.demo));
  }, [sessions, filter]);

  const stats = useMemo(() => {
    const totalSeconds = list.reduce((sum, s) => sum + (s.durationSec ?? s.billedSeconds ?? 0), 0);
    const totalCredits = list.reduce((sum, s) => sum + (s.creditsCost ?? 0), 0);
    const realCount = list.filter((s) => !s.demo).length;
    const demoCount = list.filter((s) => s.demo).length;
    return { totalSeconds, totalCredits, realCount, demoCount, count: list.length };
  }, [list]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await refreshSessions();
    } catch (err) {
      toast('danger', '刷新失败', (err as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSync(s: LiveSession) {
    if (s.demo) return;
    setSyncing(s.id);
    try {
      const updated = await syncSession(s.id);
      if (updated) {
        toast('ok', '账单已同步', `本场 ${updated.billedSeconds ?? 0} 秒 · ${updated.creditsCost ?? 0} 积分`);
      }
    } finally {
      setSyncing(null);
    }
  }

  async function handleCopy(s: LiveSession) {
    try {
      await copyText(s.liveId);
      setCopied(s.id);
      window.setTimeout(() => setCopied((cur) => (cur === s.id ? null : cur)), 1500);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-tight text-t1">场记</h1>
            <Badge tone="neutral">{sessions.length} 场记录</Badge>
          </div>
          <p className="mt-1 text-[12.5px] text-t3">
            每一场克隆直播的时长、积分消耗与结束原因。真实场次可在结束后「同步账单」核对服务端计费。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/api/live/sessions/export.csv" download>
            <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />}>
              导出 CSV
            </Button>
          </a>
          <Button
            variant="secondary"
            size="sm"
            loading={refreshing}
            icon={<RefreshCw className="size-3.5" />}
            onClick={() => void handleRefresh()}
          >
            刷新
          </Button>
        </div>
      </div>

      {/* 汇总 */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={<Radio className="size-4" />}
          label="场次"
          value={String(stats.count)}
          sub={`真实 ${stats.realCount} 场 · 演示 ${stats.demoCount} 场`}
        />
        <SummaryCard
          icon={<Clock3 className="size-4" />}
          label="累计直播时长"
          value={fmtDuration(stats.totalSeconds)}
          sub="按计费秒数 / 实际时长汇总"
        />
        <SummaryCard
          icon={<Coins className="size-4" />}
          label="累计消耗积分"
          value={fmtCredits(stats.totalCredits)}
          sub={stats.demoCount > 0 ? '演示场次按 1 积分/秒模拟计入' : '以服务端账单为准'}
          tone="accent"
        />
        <SummaryCard
          icon={<Wallet className="size-4" />}
          label="折合金额"
          value={creditsToCny(stats.totalCredits)}
          sub="1 积分 = ¥0.03125"
          tone="mint"
        />
      </div>

      {/* 筛选 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          size="sm"
          options={[
            { value: 'all', label: `全部 ${sessions.length}` },
            { value: 'real', label: `真实 ${sessions.filter((s) => !s.demo).length}` },
            { value: 'demo', label: `演示 ${sessions.filter((s) => s.demo).length}` },
          ]}
          className="w-auto"
        />
        <span className="text-[11.5px] text-t3">演示场次不产生真实扣费，仅用于界面体验</span>
      </div>

      {list.length === 0 ? (
        <div className="panel flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 grid size-14 place-items-center rounded-2xl border border-line bg-bg2 text-t3">
            <History className="size-6" />
          </div>
          <p className="text-[15px] font-medium text-t1">{sessions.length === 0 ? '还没有直播记录' : '没有符合条件的记录'}</p>
          <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-t3">
            {sessions.length === 0
              ? '去直播台开始第一场克隆直播，结束后会自动记在这里，并同步服务端账单。'
              : '换一个筛选条件试试。'}
          </p>
          {sessions.length === 0 && (
            <Button
              variant="primary"
              className="mt-5"
              icon={<Radio className="size-4" />}
              onClick={() => nav('/')}
            >
              去直播台
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {list.map((s) => {
            const Icon = SCENE_ICONS[s.scene as SceneId] ?? Sparkles;
            const accent = SCENE_ACCENT[s.scene as SceneId] ?? '#8b7cff';
            const closeLabel = s.closeReason ? (CLOSE_REASON_LABEL[s.closeReason] ?? s.closeReason) : null;
            return (
              <div
                key={s.id}
                className="group flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-bg1/70 px-4 py-3.5 transition-colors hover:border-line-strong hover:bg-bg1"
              >
                <div
                  className="grid size-11 shrink-0 place-items-center rounded-xl"
                  style={{ background: `${accent}1c`, color: accent }}
                >
                  <Icon className="size-5" />
                </div>

                <div className="min-w-[180px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-medium text-t1">{s.sceneName}</span>
                    {s.demo && <Badge tone="mint">演示</Badge>}
                    <Badge tone="neutral">{(s.resolution ?? '720p').toUpperCase()}</Badge>
                    {s.status === 'ended' ? (
                      <Badge tone="ok" dot>
                        已结束
                      </Badge>
                    ) : (
                      <Badge tone="accent" dot>
                        {s.status}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-t3">
                    <span>{fmtTime(s.startedAt ?? s.createdAt)}</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                      {s.liveId}
                      <button
                        onClick={() => void handleCopy(s)}
                        className="text-t3 transition-colors hover:text-accent"
                        title="复制 live_id"
                      >
                        {copied === s.id ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
                      </button>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-6 text-right">
                  <div>
                    <div className="text-[10.5px] text-t3">时长</div>
                    <div className="mt-0.5 text-[13px] font-medium tabular text-t1">
                      {fmtDuration(s.durationSec ?? s.billedSeconds ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-t3">计费秒数</div>
                    <div className="mt-0.5 text-[13px] font-medium tabular text-t1">
                      {s.billedSeconds ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-t3">消耗积分</div>
                    <div className="mt-0.5 text-[13px] font-medium tabular text-t1">
                      {s.creditsCost ?? '—'}
                      <span className="ml-1 text-[11px] font-normal text-t3">
                        {s.creditsCost !== null ? creditsToCny(s.creditsCost) : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex w-[150px] shrink-0 items-center justify-end gap-2">
                  {closeLabel && <span className="truncate text-[11px] text-t3">{closeLabel}</span>}
                  {!s.demo && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={syncing === s.id}
                      icon={syncing === s.id ? undefined : <RefreshCw className="size-3" />}
                      onClick={() => void handleSync(s)}
                      title="查询 Vidu 服务端账单并更新本地记录"
                    >
                      同步账单
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  tone?: 'neutral' | 'accent' | 'mint';
}) {
  const valueTone = tone === 'accent' ? 'text-accent' : tone === 'mint' ? 'text-mint' : 'text-t1';
  return (
    <div className="panel px-4 py-3.5">
      <div className="flex items-center justify-between text-t3">
        <span className="text-[11.5px]">{label}</span>
        <span>{icon}</span>
      </div>
      <div className={clsx('mt-1.5 text-[24px] font-semibold leading-tight tracking-tight tabular', valueTone)}>
        {value}
      </div>
      {sub && <div className="mt-1 text-[11px] text-t3">{sub}</div>}
    </div>
  );
}
