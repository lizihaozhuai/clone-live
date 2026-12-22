import React from 'react';
import { Loader2 } from 'lucide-react';
import { clsx } from './clsx.ts';

/* ------------------------------- Button ------------------------------ */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium select-none whitespace-nowrap transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none active:scale-[0.985]';
  const sizes = {
    sm: 'h-7 px-2.5 text-[12px] rounded-lg',
    md: 'h-9 px-3.5 text-[13px]',
    lg: 'h-11 px-5 text-[14px]',
  }[size];
  const variants = {
    primary: 'btn-gradient text-white',
    secondary: 'bg-bg2 text-t1 border border-line hover:bg-bg3 hover:border-line-strong',
    outline: 'bg-transparent text-t1 border border-line-strong hover:bg-bg2',
    ghost: 'text-t2 hover:text-t1 hover:bg-bg2',
    danger:
      'bg-[rgba(255,92,122,0.12)] text-live border border-[rgba(255,92,122,0.35)] hover:bg-[rgba(255,92,122,0.2)]',
  }[variant];

  return (
    <button type="button" className={clsx(base, sizes, variants, className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

/* -------------------------------- Input ------------------------------ */

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={clsx(
          'h-9 w-full rounded-xl border border-line bg-bg2 px-3 text-[13px] text-t1 placeholder:text-t3',
          'transition-colors hover:border-line-strong focus:border-accent focus:outline-none',
          className,
        )}
        {...rest}
      />
    );
  },
);

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={clsx(
        'w-full rounded-xl border border-line bg-bg2 px-3 py-2 text-[13px] leading-relaxed text-t1 placeholder:text-t3',
        'transition-colors hover:border-line-strong focus:border-accent focus:outline-none',
        className,
      )}
      {...rest}
    />
  );
});

/* -------------------------------- Badge ------------------------------ */

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'live' | 'mint';

const TONE: Record<Tone, string> = {
  neutral: 'bg-bg3 text-t2 border-line',
  accent: 'bg-accent-soft text-accent border-transparent',
  ok: 'bg-[rgba(61,220,151,0.12)] text-ok border-transparent',
  warn: 'bg-[rgba(245,185,74,0.14)] text-warn border-transparent',
  danger: 'bg-[rgba(255,107,125,0.14)] text-danger border-transparent',
  live: 'bg-[rgba(255,92,122,0.16)] text-live border-transparent',
  mint: 'bg-[rgba(79,227,208,0.12)] text-mint border-transparent',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
  dot,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-5',
        TONE[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/* ------------------------------ Segmented ---------------------------- */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; icon?: React.ReactNode }[];
  className?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
}) {
  return (
    <div
      role="tablist"
      className={clsx(
        'inline-flex items-center gap-0.5 rounded-xl border border-line bg-bg2 p-0.5',
        disabled && 'opacity-50',
        className,
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={clsx(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-[9px] font-medium transition-all',
              size === 'sm' ? 'h-6 px-2 text-[12px]' : 'h-8 px-3 text-[12.5px]',
              active
                ? 'bg-bg0 text-t1 shadow-[0_1px_2px_rgba(0,0,0,0.4)] ring-1 ring-line-strong'
                : 'text-t3 hover:text-t2',
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------- Switch ------------------------------ */

export function Switch({
  checked,
  onChange,
  label,
  desc,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: React.ReactNode;
  desc?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx('flex w-full items-center gap-3 text-left', disabled && 'opacity-50')}
    >
      <span
        className={clsx(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors',
          checked ? 'bg-accent' : 'border border-line bg-bg3',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0.5',
          )}
        />
      </span>
      {(label || desc) && (
        <span className="min-w-0">
          {label && <span className="block text-[13px] text-t1">{label}</span>}
          {desc && <span className="mt-0.5 block text-[11.5px] leading-relaxed text-t3">{desc}</span>}
        </span>
      )}
    </button>
  );
}

/* -------------------------------- Callout ---------------------------- */

export function Callout({
  tone = 'info',
  icon,
  title,
  children,
  className,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'ok';
  icon?: React.ReactNode;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-relaxed',
        tone === 'info' && 'border-line bg-bg2 text-t2',
        tone === 'warn' &&
          'border-[rgba(245,185,74,0.32)] bg-[rgba(245,185,74,0.07)] text-t2',
        tone === 'danger' &&
          'border-[rgba(255,107,125,0.34)] bg-[rgba(255,107,125,0.07)] text-t2',
        tone === 'ok' && 'border-[rgba(61,220,151,0.28)] bg-[rgba(61,220,151,0.06)] text-t2',
        className,
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">
        {title && <p className="font-medium text-t1">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('size-4 animate-spin', className)} />;
}

export function FieldLabel({
  children,
  right,
}: {
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <span className="text-[12px] font-medium tracking-wide text-t2">{children}</span>
      {right && <span className="text-[11px] text-t3">{right}</span>}
    </div>
  );
}
