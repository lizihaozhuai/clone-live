import {
  LIMITS,
  type LiveSession,
  type Region,
  type Resolution,
  type SceneId,
} from './contract.ts';

export function fmtCredits(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return n.toLocaleString('zh-CN');
}

export function creditsToCny(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `¥${(n * LIMITS.cnyPerCredit).toFixed(2)}`;
}

export function fmtDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${(m % 60).toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtClock(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function regionLabel(region: Region): string {
  return region === 'cn' ? '国内 · api.vidu.cn' : '海外 · api.vidu.com';
}

export function resolutionLabel(r: Resolution): string {
  return r === '1080p' ? '1080p 高清' : '720p 标准';
}

export function sceneLabel(id: SceneId): string {
  switch (id) {
    case 'character':
      return '角色替换';
    case 'outfit':
      return '虚拟换衣';
    case 'background':
      return '背景替换';
    default:
      return '风格渲染';
  }
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

export function sessionCost(s: LiveSession): { credits: number; cny: string } {
  const credits = s.creditsCost ?? Math.ceil(s.billedSeconds ?? s.durationSec ?? 0);
  return { credits, cny: creditsToCny(credits) };
}
