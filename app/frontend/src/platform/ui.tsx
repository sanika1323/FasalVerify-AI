// Small building blocks shared by the platform modules.
import React from 'react';
import {
  LuSprout, LuTrees, LuBuilding2, LuSiren, LuLayers, LuMap, LuCompass, LuCircleCheck, LuCircleDot, LuLock, LuClock, LuTriangleAlert, LuCircleX,
  LuLoader, LuFlaskConical, LuGitBranch, LuUpload, LuInfo,
} from 'react-icons/lu';
import { cn } from '../lib/core';

export const CAT_ICONS: Record<string, any> = { agriculture: LuSprout, environment: LuTrees, infrastructure: LuBuilding2, disaster: LuSiren, lulc: LuLayers, urban: LuMap, custom: LuCompass };

export function Panel({ title, subtitle, actions, children, className, bodyClass, icon: I }: { title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string; icon?: any }) {
  return (
    <section className={cn('fv-panel fv-card rounded-2xl border border-line bg-surface', className)}>
      {(title || actions) && (
        <header className="flex min-h-[56px] items-center gap-3 border-b border-line/70 px-5 py-3">
          {I && <span className="fv-icon-tile grid h-9 w-9 shrink-0 place-items-center rounded-xl"><I className="h-[18px] w-[18px]" /></span>}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {title && <h2 className="truncate text-[15.5px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>}
            {typeof subtitle === 'string' ? <InfoTip text={subtitle} /> : subtitle ? <span className="truncate text-[13px] text-muted">{subtitle}</span> : null}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('p-5', bodyClass)}>{children}</div>
    </section>
  );
}

const STAT_TONE: Record<string, { fg: string; soft: string; bar: string }> = {
  navy: { fg: 'var(--fv-primary)', soft: 'var(--fv-accent-soft)', bar: 'linear-gradient(90deg,#2B5FBF,#3C9BE0)' },
  blue: { fg: '#2E9BD6', soft: 'rgb(46 155 214 / .12)', bar: 'linear-gradient(90deg,#2E9BD6,#5CC8E8)' },
  success: { fg: 'var(--fv-success)', soft: 'rgb(37 134 106 / .12)', bar: 'linear-gradient(90deg,#25866A,#4CC39A)' },
  warning: { fg: 'var(--fv-warning)', soft: 'rgb(214 154 55 / .14)', bar: 'linear-gradient(90deg,#D69A37,#F0C36A)' },
  critical: { fg: 'var(--fv-critical)', soft: 'rgb(212 91 91 / .12)', bar: 'linear-gradient(90deg,#D45B5B,#EE8A7A)' },
  muted: { fg: 'var(--fv-muted)', soft: 'var(--fv-surface-2)', bar: 'linear-gradient(90deg,#8A97A8,#B9C3D0)' },
};
export function Stat({ label, value, hint, icon: I, tone = 'navy', onClick, spark }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: any; tone?: 'navy' | 'blue' | 'success' | 'warning' | 'critical' | 'muted'; onClick?: () => void; spark?: React.ReactNode }) {
  const t = STAT_TONE[tone] || STAT_TONE.navy;
  const C: any = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={cn('fv-stat fv-card group relative flex min-h-[118px] flex-col overflow-hidden rounded-2xl border border-line bg-surface px-5 pb-4 pt-4 text-left', onClick && 'cursor-pointer')}>
      <span aria-hidden className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full transition-transform duration-500 group-hover:scale-110" style={{ background: t.soft }} />
      {I && <span className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-xl text-white shadow-[0_10px_22px_-10px_rgba(20,43,74,.55)] transition-transform duration-300 group-hover:-translate-y-0.5" style={{ background: t.bar }}><I className="h-5 w-5" /></span>}
      <span className="relative block max-w-[calc(100%-56px)] truncate text-[13.5px] font-medium text-muted">{label}</span>
      <span className="relative mt-2 flex items-end gap-3"><span className="text-[28px] font-bold leading-none tracking-[-0.03em] text-fg tabular-nums">{value}</span>{spark && <span className="mb-0.5">{spark}</span>}</span>
      {hint && <span className="relative mt-2 block truncate text-[12.5px] text-faint" title={typeof hint === 'string' ? hint : undefined}>{hint}</span>}
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] opacity-80" style={{ background: t.bar }} />
    </C>
  );
}

export function Chip({ children, tone = 'muted', className, icon: I, title }: { children: React.ReactNode; tone?: 'navy' | 'blue' | 'success' | 'warning' | 'critical' | 'muted' | 'violet'; className?: string; icon?: any; title?: string }) {
  const t: Record<string, string> = {
    navy: 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/15', blue: 'bg-cyan/10 text-cyan ring-cyan/20', success: 'bg-success/10 text-success ring-success/20',
    warning: 'bg-warning/12 text-warning-fg ring-warning/25', critical: 'bg-critical/10 text-critical ring-critical/20', muted: 'bg-surface-2 text-muted ring-line', violet: 'bg-violet/10 text-violet ring-violet/20',
  };
  return <span title={title} className={cn('inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2 text-[12px] font-semibold ring-1', t[tone], className)}>{I && <I className="h-3 w-3" />}{children}</span>;
}

export function Progress({ value, tone = 'navy', className, live }: { value: number; tone?: 'navy' | 'success' | 'warning' | 'critical'; className?: string; live?: boolean }) {
  const c: Record<string, string> = { navy: 'bg-[linear-gradient(90deg,#203F66,#4779B8)]', success: 'bg-success', warning: 'bg-warning', critical: 'bg-critical' };
  return <div className={cn('h-1.5 overflow-hidden rounded-full bg-[var(--fv-accent-soft)]', className)}><div className={cn('h-full rounded-full transition-[width] duration-500', c[tone], live && 'fv-progress-live')} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function KV({ k, v, mono }: { k: React.ReactNode; v: React.ReactNode; mono?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13.5px]"><span className="shrink-0 text-muted">{k}</span><span className={cn('min-w-0 truncate text-right text-fg-2', mono && 'font-mono text-[12.5px]')}>{v ?? '—'}</span></div>;
}

export function StageIcon({ status, className }: { status: string; className?: string }) {
  if (status === 'complete') return <LuCircleCheck className={cn('text-success', className)} />;
  if (status === 'available') return <LuCircleDot className={cn('text-cyan', className)} />;
  if (status === 'planned') return <LuClock className={cn('text-faint', className)} />;
  return <LuLock className={cn('text-faint', className)} />;
}

export function JobStatus({ status }: { status: string }) {
  const m: Record<string, [string, any, any]> = {
    queued: ['Queued', 'muted', LuClock], running: ['Running', 'blue', LuLoader], succeeded: ['Completed', 'success', LuCircleCheck],
    failed: ['Failed', 'critical', LuCircleX], cancelled: ['Cancelled', 'muted', LuCircleX], waiting_approval: ['Waiting for approval', 'warning', LuTriangleAlert],
  };
  const [l, t, I] = m[status] || [status, 'muted', LuCircleDot];
  return <Chip tone={t} icon={I} className={status === 'running' ? '[&>svg]:animate-spin' : ''}>{l}</Chip>;
}

export function OriginChip({ d }: { d: { origin?: string; synthetic?: boolean; meta?: any } }) {
  if (d.synthetic) return <Chip tone="warning" icon={LuFlaskConical} title="The file declares itself synthetic test data">Synthetic</Chip>;
  if (d.origin === 'derived') return <Chip tone="violet" icon={LuGitBranch} title="Produced by a processing job in this project">Derived</Chip>;
  if (d.meta?.derived_hint) return <Chip tone="violet" icon={LuGitBranch} title={d.meta.provenance_note}>Derived (declared)</Chip>;
  return <Chip tone="muted" icon={LuUpload}>Uploaded</Chip>;
}

export function Empty({ icon: I, title, children, action }: { icon?: any; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-8 text-center">
      {I && <span className="fv-empty-icon grid h-12 w-12 place-items-center rounded-xl bg-[var(--fv-accent-soft)] text-indigo ring-1 ring-indigo/10"><I className="h-6 w-6" /></span>}
      <h3 className="mt-3 text-[14px] font-semibold text-fg">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageTitle({ eyebrow, title, description, actions, icon: I }: { eyebrow?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; icon?: any }) {
  return (
    <div className="fv-hero-lite relative mb-6 flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl border border-line px-6 py-5">
      <span aria-hidden className="fv-hero-orbit" />
      {I && <span className="fv-icon-solid relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white"><I className="h-6 w-6" /></span>}
      <div className="relative min-w-0 flex-1">
        {eyebrow && <div className="mb-0.5 text-[12px] font-semibold uppercase tracking-[.14em] text-indigo">{eyebrow}</div>}
        <h1 className="truncate text-[24px] font-bold leading-tight tracking-[-0.025em] text-fg">{title}</h1>
        {description && <p className="mt-1 line-clamp-1 max-w-3xl text-[14px] text-muted" title={typeof description === 'string' ? description : undefined}>{description}</p>}
      </div>
      {actions && <div className="relative flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Compact KPI strip: equal tiles in one row. */
export function KpiRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-6 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]', className)}>{children}</div>;
}

export function Skel({ className }: { className?: string }) { return <div className={cn('fv-skel', className)} aria-hidden />; }

export const pct = (v?: number | null, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`);
export const num = (v?: number | null, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: d }));

export const CROP_COLORS: string[] = ['#2F7D5B', '#C08A2E', '#4779B8', '#B5523F', '#7A5BA8', '#2E9AA0', '#8C7A3E', '#D16E9A', '#5E6FA8', '#6B8E23'];
export const OUTCOME_COLORS: Record<string, string> = { match: '#25866A', discrepancy: '#D45B5B', inconclusive: '#D69A37', not_assessable: '#8A97A8', no_record: '#B8C2CF' };
export const OUTCOME_LABEL: Record<string, string> = { match: 'Match', discrepancy: 'Discrepancy', inconclusive: 'Inconclusive', not_assessable: 'Not assessable', no_record: 'No DCS record' };
export function colorFor(name: string, all: string[]) {
  if (/fallow|not sown|harvest/i.test(name)) return '#B79D7A';
  const i = all.filter((x) => !/fallow|not sown|harvest/i.test(x)).indexOf(name);
  return CROP_COLORS[(i < 0 ? 0 : i) % CROP_COLORS.length];
}

/** One floating tooltip for the whole app: any element with data-tt="text" (and optional data-tt-pos) gets it on hover / focus.
 *  Rendered fixed-position so it is never clipped by scrolling or overflow-hidden containers. */
export function GlobalTooltip() {
  const [tip, setTip] = React.useState<{ text: string; x: number; y: number; pos: string } | null>(null);
  React.useEffect(() => {
    let timer = 0; let cur: Element | null = null;
    const show = (el: HTMLElement) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect(); const pos = el.dataset.ttPos || 'top';
        const x = pos === 'left' ? r.left - 8 : pos === 'right' ? r.right + 8 : r.left + r.width / 2;
        const y = pos === 'bottom' ? r.bottom + 8 : pos === 'left' || pos === 'right' ? r.top + r.height / 2 : r.top - 8;
        setTip({ text: el.dataset.tt || '', x, y, pos });
      }, 220);
    };
    const over = (e: Event) => {
      const el = (e.target as HTMLElement)?.closest?.('[data-tt]') as HTMLElement | null;
      if (el === cur) return; cur = el;
      if (el && el.dataset.tt) show(el); else { window.clearTimeout(timer); setTip(null); }
    };
    const hide = () => { cur = null; window.clearTimeout(timer); setTip(null); };
    document.addEventListener('mouseover', over); document.addEventListener('focusin', over);
    document.addEventListener('mousedown', hide, true); window.addEventListener('scroll', hide, true); window.addEventListener('blur', hide);
    return () => { document.removeEventListener('mouseover', over); document.removeEventListener('focusin', over); document.removeEventListener('mousedown', hide, true); window.removeEventListener('scroll', hide, true); window.removeEventListener('blur', hide); window.clearTimeout(timer); };
  }, []);
  if (!tip) return null;
  const tf = tip.pos === 'left' ? 'translate(-100%, -50%)' : tip.pos === 'right' ? 'translate(0, -50%)' : tip.pos === 'bottom' ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';
  return <div role="tooltip" className="fv-gtip" style={{ left: Math.max(8, Math.min(window.innerWidth - 8, tip.x)), top: tip.y, transform: tf }}>{tip.text}</div>;
}

/** Small (i) button whose explanation appears as a tooltip; keeps secondary text out of the layout. */
export function InfoTip({ text, className }: { text?: React.ReactNode; className?: string }) {
  if (!text) return null;
  const t = typeof text === 'string' ? text : '';
  return <span tabIndex={0} data-tt={t} aria-label={t} className={cn('inline-grid h-4 w-4 shrink-0 cursor-help place-items-center rounded-full text-faint outline-none transition hover:text-indigo focus-visible:ring-2 focus-visible:ring-indigo/40', className)}><LuInfo className="h-3.5 w-3.5" /></span>;
}
