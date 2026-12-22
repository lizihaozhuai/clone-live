import { useApp } from '../app/store.tsx';
import { clsx } from './clsx.ts';
import { CircleAlert, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[70] flex w-[360px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismissToast(t.id)}
          className={clsx(
            'pointer-events-auto animate-in rounded-2xl border px-4 py-3 text-left backdrop-blur-xl transition-transform hover:scale-[1.01]',
            'bg-[rgba(15,17,27,0.92)]',
            t.tone === 'ok' && 'border-[rgba(61,220,151,0.36)]',
            t.tone === 'danger' && 'border-[rgba(255,107,125,0.42)]',
            t.tone === 'warn' && 'border-[rgba(245,185,74,0.4)]',
            t.tone === 'info' && 'border-line-strong',
          )}
          style={{ boxShadow: 'var(--shadow-2)' }}
        >
          <div className="flex items-start gap-2.5">
            {t.tone === 'ok' && <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" />}
            {t.tone === 'danger' && <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" />}
            {t.tone === 'warn' && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />}
            {t.tone === 'info' && <Info className="mt-0.5 size-4 shrink-0 text-accent" />}
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-t1">{t.text}</p>
              {t.detail && <p className="mt-0.5 break-words text-[12px] leading-relaxed text-t3">{t.detail}</p>}
            </div>
            <X className="size-3.5 shrink-0 text-t3" />
          </div>
        </button>
      ))}
    </div>
  );
}
