import React, { createContext, forwardRef, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cva, type VariantProps } from 'class-variance-authority';
import { LuCheck, LuCircleAlert, LuCircleCheck, LuInfo, LuTriangleAlert, LuX, LuInbox, LuRefreshCw, LuLock, LuFlaskConical } from 'react-icons/lu';
import { cn, createStore, ApiError } from '../lib/core';

// ------------------------------------------------------------------ Button
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[background,color,border,box-shadow,transform] duration-150 active:translate-y-px disabled:opacity-45 disabled:active:translate-y-0 select-none',
  {
    variants: {
      variant: {
        primary: 'bg-indigo text-white hover:bg-indigo-2 shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_1px_2px_rgb(0_0_0/0.3)]',
        secondary: 'bg-surface-2 text-fg hairline hover:bg-raised',
        ghost: 'text-fg-2 hover:bg-surface-2 hover:text-fg',
        outline: 'border border-line-strong text-fg hover:bg-surface-2',
        danger: 'bg-critical/12 text-critical hover:bg-critical/20 border border-critical/30',
        link: 'text-cyan hover:underline underline-offset-4 px-0',
      },
      size: { xs: 'h-6 px-2 text-[11.5px] rounded-sm', sm: 'h-7 px-2.5 text-[12.5px] rounded-md', md: 'h-8 px-3 text-[13px] rounded-md', lg: 'h-10 px-4 text-sm rounded-md', icon: 'h-8 w-8 rounded-md', 'icon-sm': 'h-7 w-7 rounded-md', 'icon-xs': 'h-6 w-6 rounded-sm' },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Spinner className="h-3.5 w-3.5" />}
    {children}
  </button>
));

export function Spinner({ className }: { className?: string }) {
  return <svg className={cn('h-4 w-4 animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
}

// ------------------------------------------------------------------ Inputs
export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(({ className, invalid, ...p }, ref) => (
  <input ref={ref} className={cn('h-8 w-full rounded-md bg-bg-2 px-2.5 text-[13px] text-fg placeholder:text-faint border border-line outline-none transition-colors focus:border-indigo/70 focus:ring-2 focus:ring-indigo/20', invalid && 'border-critical/70 focus:border-critical focus:ring-critical/20', className)} aria-invalid={invalid || undefined} {...p} />
));

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => (
  <select ref={ref} className={cn('h-8 rounded-md bg-bg-2 pl-2.5 pr-7 text-[13px] text-fg border border-line outline-none focus:border-indigo/70 focus:ring-2 focus:ring-indigo/20 appearance-none bg-[length:10px] bg-[right_9px_center] bg-no-repeat', className)}
    style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238E95A2' stroke-width='1.5'/%3E%3C/svg%3E\")" }} {...p}>
    {children}
  </select>
));

export function Field({ label, hint, error, children, htmlFor, className }: { label: React.ReactNode; hint?: React.ReactNode; error?: string; children: React.ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-fg-2">{label}</label>
      {children}
      {error ? <p className="text-[11.5px] text-critical flex items-center gap-1"><LuCircleAlert className="h-3 w-3" />{error}</p> : hint ? <p className="text-[11.5px] text-muted">{hint}</p> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors', checked ? 'bg-indigo' : 'bg-line-strong', disabled && 'opacity-40')}>
      <span className={cn('inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[15px]' : 'translate-x-[2px]')} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode; disabled?: boolean }) {
  return (
    <label className={cn('inline-flex items-center gap-2 text-[13px] select-none', disabled ? 'opacity-50' : 'cursor-pointer')}>
      <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('grid h-4 w-4 place-items-center rounded-[4px] border transition-colors', checked ? 'bg-indigo border-indigo text-white' : 'border-line-strong bg-bg-2')}>
        {checked && <LuCheck className="h-3 w-3" strokeWidth={3} />}
      </button>
      {label}
    </label>
  );
}

// ------------------------------------------------------------------ Badges & status
const badgeVariants = cva('inline-flex items-center gap-1 rounded-[4px] px-1.5 h-5 text-[11px] font-medium whitespace-nowrap', {
  variants: {
    tone: {
      neutral: 'bg-surface-2 text-fg-2 hairline', indigo: 'bg-indigo/14 text-indigo-2', cyan: 'bg-cyan/12 text-cyan', violet: 'bg-violet/14 text-violet',
      gold: 'bg-gold/14 text-gold', success: 'bg-success/14 text-success', warning: 'bg-warning/14 text-warning', critical: 'bg-critical/14 text-critical',
    },
  },
  defaultVariants: { tone: 'neutral' },
});
export function Badge({ tone, className, children, title }: VariantProps<typeof badgeVariants> & { className?: string; children: React.ReactNode; title?: string }) {
  return <span title={title} className={cn(badgeVariants({ tone }), className)}>{children}</span>;
}

// Status never relies on colour alone: every status has a distinct shape and a text label.
const SHAPES: Record<string, { color: string; shape: 'circle' | 'triangle' | 'diamond' | 'ring' | 'cross' | 'square'; label: string }> = {
  consistent: { color: '#3FB68B', shape: 'circle', label: 'Consistent' },
  potential_discrepancy: { color: '#E3A23B', shape: 'triangle', label: 'Potential discrepancy' },
  inconclusive: { color: '#9B8AFB', shape: 'diamond', label: 'Inconclusive' },
  insufficient_evidence: { color: '#8E95A2', shape: 'ring', label: 'Insufficient evidence' },
  not_assessable: { color: '#E5675B', shape: 'cross', label: 'Not assessable' },
  generated: { color: '#8E95A2', shape: 'ring', label: 'Generated' },
  pending_approval: { color: '#D7A94D', shape: 'diamond', label: 'Awaiting approval' },
  assigned: { color: '#37C9E8', shape: 'square', label: 'Assigned' },
  in_field: { color: '#6558F5', shape: 'triangle', label: 'In field' },
  submitted: { color: '#9B8AFB', shape: 'circle', label: 'Submitted' },
  closed_confirmed: { color: '#3FB68B', shape: 'circle', label: 'Closed · DCS confirmed' },
  closed_discrepancy: { color: '#E3A23B', shape: 'triangle', label: 'Closed · discrepancy observed' },
  closed_inconclusive: { color: '#9B8AFB', shape: 'diamond', label: 'Closed · inconclusive' },
  suppressed: { color: '#5E6572', shape: 'cross', label: 'Suppressed' },
  high: { color: '#E5675B', shape: 'triangle', label: 'High' }, medium: { color: '#E3A23B', shape: 'diamond', label: 'Medium' }, low: { color: '#37C9E8', shape: 'circle', label: 'Low' },
};
export function StatusShape({ status, size = 9 }: { status: string; size?: number }) {
  const s = SHAPES[status] || { color: '#8E95A2', shape: 'circle' };
  const c = s.color, h = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {s.shape === 'circle' && <circle cx={h} cy={h} r={h - 0.5} fill={c} />}
      {s.shape === 'ring' && <circle cx={h} cy={h} r={h - 1.2} fill="none" stroke={c} strokeWidth="1.6" />}
      {s.shape === 'square' && <rect x="0.5" y="0.5" width={size - 1} height={size - 1} rx="1.5" fill={c} />}
      {s.shape === 'triangle' && <path d={`M${h} 0.3 L${size - 0.3} ${size - 0.6} L0.3 ${size - 0.6} Z`} fill={c} />}
      {s.shape === 'diamond' && <path d={`M${h} 0 L${size} ${h} L${h} ${size} L0 ${h} Z`} fill={c} />}
      {s.shape === 'cross' && <path d={`M1 1 L${size - 1} ${size - 1} M${size - 1} 1 L1 ${size - 1}`} stroke={c} strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}
export const statusLabel = (s: string) => SHAPES[s]?.label || s.replace(/_/g, ' ');
export const statusColor = (s: string) => SHAPES[s]?.color || '#8E95A2';
export function StatusPill({ status, className }: { status: string; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1.5 text-[12px] text-fg-2 whitespace-nowrap', className)}><StatusShape status={status} />{statusLabel(status)}</span>;
}

export function DemoBadge({ className, label = 'Sample data' }: { className?: string; label?: string }) {
  return <span title="Generated sample records for evaluation. Live satellite and government sources are not connected yet." className={cn('inline-flex items-center gap-1 rounded-[4px] border border-gold/40 bg-gold/10 px-1.5 h-5 text-[10.5px] font-semibold uppercase tracking-[.06em] text-gold', className)}><LuFlaskConical className="h-3 w-3" />{label}</span>;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line-strong bg-surface-2 px-1 font-mono text-[10.5px] text-muted">{children}</kbd>;
}

// ------------------------------------------------------------------ Surfaces
export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg bg-surface hairline shadow-[var(--shadow-card)]', className)} {...p}>{children}</div>;
}

export function PageHeader({ eyebrow, title, description, actions, className }: { eyebrow?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-3', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-muted">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('rounded-md bg-surface-2 animate-pulse-soft', className)} />;
}

export function EmptyState({ icon: Icon = LuInbox, title, description, action, compact }: { icon?: any; title: string; description?: React.ReactNode; action?: React.ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex h-full flex-col items-center justify-center text-center', compact ? 'gap-1.5 p-3' : 'gap-2.5 p-8')}>
      <div className={cn('grid place-items-center rounded-full bg-surface-2 hairline text-muted', compact ? 'h-8 w-8' : 'h-11 w-11')}><Icon className={compact ? 'h-4 w-4' : 'h-5 w-5'} /></div>
      <div className={cn('font-medium text-fg', compact ? 'text-[12.5px]' : 'text-[14px]')}>{title}</div>
      {description && <div className={cn('max-w-sm text-muted', compact ? 'text-[11.5px]' : 'text-[12.5px]')}>{description}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact }: { error?: ApiError | Error; onRetry?: () => void; compact?: boolean }) {
  const e = error as ApiError;
  if (e?.status === 403) return <EmptyState icon={LuLock} compact={compact} title="Permission required" description={e.message} />;
  return <EmptyState icon={LuTriangleAlert} compact={compact} title="Could not load" description={e?.message || 'Unexpected error.'}
    action={onRetry && <Button size="sm" onClick={onRetry}><LuRefreshCw className="h-3.5 w-3.5" />Retry</Button>} />;
}

// ------------------------------------------------------------------ Overlays
function usePortal() { return document.body; }

export function Dialog({ open, onClose, title, description, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | 'full' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', f, true);
    setTimeout(() => (ref.current?.querySelector('input,select,textarea,button:not([data-close])') as HTMLElement | null)?.focus(), 30);
    return () => { window.removeEventListener('keydown', f, true); prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  const w = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-[min(1400px,96vw)] h-[92vh]' }[size];
  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div ref={ref} role="dialog" aria-modal="true" className={cn('relative flex w-full flex-col rounded-xl bg-surface shadow-[var(--shadow-pop)] hairline animate-rise', w)}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div><h2 className="text-[15px] font-semibold">{title}</h2>{description && <p className="mt-0.5 text-[12.5px] text-muted">{description}</p>}</div>
          <Button data-close variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close"><LuX className="h-4 w-4" /></Button>
        </div>
        <div className={cn('px-5 py-4', size === 'full' && 'min-h-0 flex-1 overflow-auto')}>{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>, usePortal());
}

export function Drawer({ open, onClose, title, subtitle, children, width = 520, footer }: { open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode; width?: number; footer?: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
      <aside role="dialog" aria-modal="true" className="absolute right-0 top-0 flex h-full max-w-[100vw] flex-col bg-surface shadow-[var(--shadow-pop)] border-l border-line animate-slide-in" style={{ width }}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0"><h2 className="truncate text-[15px] font-semibold">{title}</h2>{subtitle && <div className="mt-0.5 text-[12px] text-muted">{subtitle}</div>}</div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close"><LuX className="h-4 w-4" /></Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </aside>
    </div>, usePortal());
}

// Anchored popover menu
export function Popover({ trigger, children, align = 'end', className, open: openProp, onOpenChange }: { trigger: (p: { open: boolean; toggle: () => void; ref: React.Ref<any> }) => React.ReactNode; children: (close: () => void) => React.ReactNode; align?: 'start' | 'end'; className?: string; open?: boolean; onOpenChange?: (v: boolean) => void }) {
  const [inner, setInner] = useState(false);
  const open = openProp ?? inner;
  const setOpen = (v: boolean) => { onOpenChange ? onOpenChange(v) : setInner(v); };
  const anchor = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const r = anchor.current.getBoundingClientRect();
    const pw = panel.current?.offsetWidth || 240;
    const left = align === 'end' ? Math.max(8, r.right - pw) : Math.min(r.left, window.innerWidth - pw - 8);
    setPos({ top: r.bottom + 6, left });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', f);
    window.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); window.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <>
      {trigger({ open, toggle: () => setOpen(!open), ref: anchor })}
      {open && createPortal(
        <div ref={panel} style={{ top: pos.top, left: pos.left }} className={cn('fixed z-[90] min-w-[200px] rounded-lg bg-raised p-1 shadow-[var(--shadow-pop)] hairline animate-rise', className)}>
          {children(() => setOpen(false))}
        </div>, document.body)}
    </>
  );
}

export function MenuItem({ icon: Icon, children, onClick, danger, disabled, shortcut, active }: { icon?: any; children: React.ReactNode; onClick?: () => void; danger?: boolean; disabled?: boolean; shortcut?: string; active?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors disabled:opacity-40', danger ? 'text-critical hover:bg-critical/10' : 'text-fg-2 hover:bg-surface-2 hover:text-fg', active && 'bg-surface-2 text-fg')}>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />}<span className="flex-1">{children}</span>
      {active && <LuCheck className="h-3.5 w-3.5 text-indigo-2" />}
      {shortcut && <span className="text-[11px] text-faint">{shortcut}</span>}
    </button>
  );
}
export const MenuSep = () => <div className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => <div className="px-2 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[.1em] text-faint">{children}</div>;

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: React.ReactNode; count?: number }[]; className?: string }) {
  return (
    <div role="tablist" className={cn('inline-flex items-center gap-0.5 rounded-md bg-bg-2 p-0.5 hairline', className)}>
      {items.map((it) => (
        <button key={it.value} role="tab" aria-selected={value === it.value} onClick={() => onChange(it.value)}
          className={cn('h-7 rounded-[5px] px-2.5 text-[12.5px] font-medium transition-colors', value === it.value ? 'bg-surface text-fg shadow-[var(--shadow-card)] hairline' : 'text-muted hover:text-fg')}>
          {it.label}{it.count !== undefined && <span className="ml-1.5 text-[11px] text-faint tabular">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Toasts
type Toast = { id: number; tone: 'success' | 'error' | 'info' | 'warning'; title: string; body?: string };
const toasts = createStore<{ items: Toast[] }>({ items: [] });
let tid = 0;
export function toast(tone: Toast['tone'], title: string, body?: string) {
  const id = ++tid;
  toasts.set((s) => ({ items: [...s.items, { id, tone, title, body }] }));
  setTimeout(() => toasts.set((s) => ({ items: s.items.filter((t) => t.id !== id) })), tone === 'error' ? 7000 : 4200);
}
export const toastError = (e: any, title = 'Action failed') => toast('error', title, e?.message || String(e));
export function Toaster() {
  const items = toasts.use((s) => s.items);
  const icon = { success: LuCircleCheck, error: LuCircleAlert, info: LuInfo, warning: LuTriangleAlert };
  const color = { success: 'text-success', error: 'text-critical', info: 'text-cyan', warning: 'text-warning' };
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {items.map((t) => { const I = icon[t.tone]; return (
        <div key={t.id} className="pointer-events-auto flex gap-2.5 rounded-lg bg-raised p-3 shadow-[var(--shadow-pop)] hairline animate-rise">
          <I className={cn('mt-0.5 h-4 w-4 shrink-0', color[t.tone])} />
          <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{t.title}</div>{t.body && <div className="mt-0.5 text-[12px] text-muted">{t.body}</div>}</div>
          <button className="text-faint hover:text-fg" aria-label="Dismiss" onClick={() => toasts.set((s) => ({ items: s.items.filter((x) => x.id !== t.id) }))}><LuX className="h-3.5 w-3.5" /></button>
        </div>); })}
    </div>, document.body);
}

// ------------------------------------------------------------------ Confirm
const confirmStore = createStore<{ req: null | { title: string; body?: string; confirm: string; danger?: boolean; resolve: (v: boolean) => void } }>({ req: null });
export function confirmDialog(title: string, body?: string, confirm = 'Confirm', danger = false) {
  return new Promise<boolean>((resolve) => confirmStore.set({ req: { title, body, confirm, danger, resolve } }));
}
export function ConfirmHost() {
  const req = confirmStore.use((s) => s.req);
  const done = (v: boolean) => { req?.resolve(v); confirmStore.set({ req: null }); };
  return <Dialog open={!!req} onClose={() => done(false)} title={req?.title} size="sm"
    footer={<><Button variant="ghost" onClick={() => done(false)}>Cancel</Button><Button variant={req?.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{req?.confirm}</Button></>}>
    <p className="text-[13px] text-fg-2">{req?.body}</p>
  </Dialog>;
}

export function useId2() { return useId(); }
export const Ctx = createContext<any>(null);
export const useCtx = () => useContext(Ctx);
