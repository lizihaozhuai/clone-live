import { useState } from 'react';
import {
  ArrowRight,
  Clapperboard,
  KeyRound,
  MonitorPlay,
  Mountain,
  Palette,
  RadioTower,
  ShieldCheck,
  Shirt,
  Sparkles,
  UserRound,
  Zap,
} from 'lucide-react';
import { useApp } from '../app/store.tsx';
import { KeyForm } from '../components/KeyForm.tsx';
import { Button } from '../components/ui.tsx';
import { SCENES } from '../lib/contract.ts';

const SCENE_ICONS = {
  character: UserRound,
  outfit: Shirt,
  background: Mountain,
  style: Palette,
} as const;

export function WelcomePage() {
  const { setDemoMode, toast } = useApp();
  const [demoBusy, setDemoBusy] = useState(false);

  async function enterDemo() {
    setDemoBusy(true);
    try {
      await setDemoMode(true);
      toast('info', '已进入演示模式', '用窗口采集 + 自由选区 + 滤镜模拟克隆效果，不调用 Vidu API、不消耗积分');
    } catch (err) {
      toast('danger', '进入演示模式失败', (err as Error).message);
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="relative mx-auto flex min-h-full max-w-[1180px] items-center px-5 py-10 md:px-8">
        <div className="grid w-full items-center gap-10 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14">
          {/* 左侧：品牌与价值 */}
          <div className="animate-in">
            <div className="flex items-center gap-3">
              <div className="relative grid size-10 place-items-center rounded-2xl bg-[linear-gradient(135deg,#8b7cff,#d26bff)] shadow-[0_12px_30px_-10px_rgba(160,110,255,0.9)]">
                <Clapperboard className="size-5 text-white" />
              </div>
              <div>
                <div className="text-[17px] font-semibold tracking-tight text-t1">CloneLive</div>
                <div className="text-[11.5px] text-t3">克隆直播台 · 开源社区项目</div>
              </div>
              <span className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-line bg-bg2/70 px-2.5 py-1 text-[11px] text-t2">
                <ShieldCheck className="size-3 text-ok" />
                本地优先 · 自带 API Key
              </span>
            </div>

            <h1 className="mt-7 text-[38px] font-semibold leading-[1.16] tracking-tight text-t1 md:text-[46px]">
              把任意窗口画面，
              <br />
              <span className="bg-[linear-gradient(100deg,#a99bff_0%,#e08bff_55%,#7ff0e2_100%)] bg-clip-text text-transparent">
                实时克隆成任何角色
              </span>
            </h1>
            <p className="mt-4 max-w-[540px] text-[14.5px] leading-relaxed text-t2">
              填入你自己的 Vidu API Key，选择任意窗口、自由框选要克隆的区域，画面实时变成参考图里的角色、服装或场景。
              直播中随时切换效果，可切到纯净画面交给 OBS 虚拟摄像头，或填 RTMP 地址直接同步到直播平台。
            </p>

            {/* 四个场景胶囊 */}
            <div className="mt-6 flex flex-wrap gap-2">
              {SCENES.map((s) => {
                const Icon = SCENE_ICONS[s.id];
                return (
                  <div
                    key={s.id}
                    className="flex items-center gap-2 rounded-xl border border-line bg-bg1/70 px-3 py-2 backdrop-blur"
                  >
                    <span
                      className="grid size-6 place-items-center rounded-lg"
                      style={{ background: `${s.accent}22`, color: s.accent }}
                    >
                      <Icon className="size-3.5" />
                    </span>
                    <span className="text-[12.5px] font-medium text-t1">{s.name}</span>
                  </div>
                );
              })}
            </div>

            {/* 特性列表 */}
            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              {[
                {
                  icon: MonitorPlay,
                  title: '窗口采集 + 自由选区',
                  desc: '采集任意应用窗口，拖动蓝框框出人物区域，选区记忆、可放大精调。',
                },
                {
                  icon: Zap,
                  title: '直播中无缝切换',
                  desc: '换人 / 换装 / 换景不需要停播，一条编辑指令，几秒内生效。',
                },
                {
                  icon: RadioTower,
                  title: '虚拟摄像头 / RTMP 输出',
                  desc: '纯净画面交由 OBS 窗口捕获 + OBS 虚拟摄像头，或直接填 RTMP 推流地址。',
                },
                {
                  icon: ShieldCheck,
                  title: '密钥只留在本机',
                  desc: 'Key 由本地服务保管并脱敏，不经任何中转服务器。',
                },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <div key={f.title} className="flex gap-3 rounded-2xl border border-line bg-bg1/55 p-3.5">
                    <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                      <Icon className="size-3.5" />
                    </div>
                    <div>
                      <p className="text-[13px] font-medium text-t1">{f.title}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-t3">{f.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-t3">
              <span>实时编辑 1 积分/秒 ≈ ¥1.88/分钟</span>
              <span className="text-t3/50">·</span>
              <span>创建门槛余额 30 积分</span>
              <span className="text-t3/50">·</span>
              <span>社区项目，与生数科技（Vidu）无隶属关系</span>
            </p>
          </div>

          {/* 右侧：Key 表单 */}
          <div className="animate-in">
            <div className="relative">
              <div className="absolute -inset-3 -z-10 rounded-[28px] bg-[linear-gradient(135deg,rgba(139,124,255,0.22),rgba(210,107,255,0.08)_45%,rgba(79,227,208,0.14))] blur-2xl" />
              <div className="panel p-6 md:p-7">
                <div className="mb-5 flex items-center gap-3">
                  <div className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">
                    <KeyRound className="size-4" />
                  </div>
                  <div>
                    <h2 className="text-[16px] font-semibold text-t1">连接你的 Vidu 账号</h2>
                    <p className="text-[12px] text-t3">费用直接走你自己的账号，CloneLive 不代收任何费用</p>
                  </div>
                </div>

                <KeyForm />

                <div className="my-5 flex items-center gap-3 text-[11.5px] text-t3">
                  <span className="h-px flex-1 bg-line" />
                  还没有 Key？
                  <span className="h-px flex-1 bg-line" />
                </div>

                <Button
                  variant="secondary"
                  size="lg"
                  className="w-full border-dashed"
                  loading={demoBusy}
                  icon={<Sparkles className="size-4 text-mint" />}
                  onClick={() => void enterDemo()}
                >
                  先用演示模式体验界面
                  <ArrowRight className="size-3.5 text-t3" />
                </Button>
                <p className="mt-2.5 text-center text-[11.5px] leading-relaxed text-t3">
                  演示模式用窗口采集 + 自由选区 + 滤镜模拟克隆效果，不调用 Vidu API、不消耗积分
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
