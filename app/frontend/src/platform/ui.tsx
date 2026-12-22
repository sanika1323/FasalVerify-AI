// Small building blocks shared by the platform modules.
import React from 'react';
import {
  LuSprout, LuTrees, LuBuilding2, LuSiren, LuLayers, LuMap, LuCompass, LuCircleCheck, LuCircleDot, LuLock, LuClock, LuTriangleAlert, LuCircleX,
  LuLoader, LuFlaskConical, LuGitBranch, LuUpload,
} from 'react-icons/lu';
import { cn } from '../lib/core';

export const CAT_ICONS: Record<string, any> = { agriculture: LuSprout, environment: LuTrees, infrastructure: LuBuilding2, disaster: LuSiren, lulc: LuLayers, urban: LuMap, custom: LuCompass };

export function Panel({ title, subtitle, actions, children, className, bodyClass, icon: I }: { title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string; icon?: any }) {
  return (
    <section className={cn('fv-panel rounded-2xl border border-line bg-surface', className)}>
      {(title || actions) && (
        <header className="flex items-start gap-3 border-b border-line/70 px-5 py-3.5">
          {I && <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--fv-accent-soft)] text-indigo"><I className="h-4 w-4" /></span>}
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('p-5', bodyClass)}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, icon: I, tone = 'navy', onClick }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: any; tone?: 'navy' | 'blue' | 'success' | 'warning' | 'critical' | 'muted'; onClick?: () => void }) {
  const tones: Record<string, string> = { navy: 'text-indigo bg-[var(--fv-accent-soft)]', blue: 'text-cyan bg-cyan/10', success: 'text-success bg-success/10', warning: 'text-warning bg-warning/12', critical: 'text-critical bg-critical/10', muted: 'text-muted bg-surface-2' };
  const C: any = onClick ? 'button' : 'div';
  return (
    <C onClick={onClick} className={cn('fv-stat group flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-left', onClick && 'transition hover:border-indigo/30 hover:shadow-[var(--shadow-lift)]')}>
      {I && <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', tones[tone])}><I className="h-[18px] w-[18px]" /></span>}
      <span className="min-w-0">
        <span className="block text-[11.5px] font-medium text-muted">{label}</span>
        <span className="mt-0.5 block text-[22px] font-semibold leading-tight tracking-[-0.02em] text-fg tabular-nums">{value}</span>
        {hint && <span className="mt-0.5 block truncate text-[11.5px] text-faint">{hint}</span>}
      </span>
    </C>
  );
}

export function Chip({ children, tone = 'muted', className, icon: I, title }: { children: React.ReactNode; tone?: 'navy' | 'blue' | 'success' | 'warning' | 'critical' | 'muted' | 'violet'; className?: string; icon?: any; title?: string }) {
  const t: Record<string, string> = {
    navy: 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/15', blue: 'bg-cyan/10 text-cyan ring-cyan/20', success: 'bg-success/10 text-success ring-success/20',
    warning: 'bg-warning/12 text-[#9A6A16] ring-warning/25', critical: 'bg-critical/10 text-critical ring-critical/20', muted: 'bg-surface-2 text-muted ring-line', violet: 'bg-violet/10 text-violet ring-violet/20',
  };
  return <span title={title} className={cn('inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold ring-1', t[tone], className)}>{I && <I className="h-3 w-3" />}{children}</span>;
}

export function Progress({ value, tone = 'navy', className, live }: { value: number; tone?: 'navy' | 'success' | 'warning' | 'critical'; className?: string; live?: boolean }) {
  const c: Record<string, string> = { navy: 'bg-[linear-gradient(90deg,#203F66,#4779B8)]', success: 'bg-success', warning: 'bg-warning', critical: 'bg-critical' };
  return <div className={cn('h-1.5 overflow-hidden rounded-full bg-[var(--fv-accent-soft)]', className)}><div className={cn('h-full rounded-full transition-[width] duration-500', c[tone], live && 'fv-progress-live')} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function KV({ k, v, mono }: { k: React.ReactNode; v: React.ReactNode; mono?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 py-1.5 text-[12.5px]"><span className="shrink-0 text-muted">{k}</span><span className={cn('min-w-0 truncate text-right text-fg-2', mono && 'font-mono text-[11.5px]')}>{v ?? '—'}</span></div>;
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
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {I && <span className="fv-empty-icon grid h-14 w-14 place-items-center rounded-2xl bg-[var(--fv-accent-soft)] text-indigo"><I className="h-6 w-6" /></span>}
      <h3 className="mt-3 text-[14.5px] font-semibold text-fg">{title}</h3>
      {children && <p className="mt-1 max-w-md text-[12.5px] leading-relaxed text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageTitle({ eyebrow, title, description, actions, icon: I }: { eyebrow?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; icon?: any }) {
  return (
    <div className="mb-6 flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.16em] text-cyan">{I && <I className="h-3.5 w-3.5" />}{eyebrow}</div>}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-fg">{title}</h1>
        {description && <p className="mt-1.5 max-w-3xl text-[13.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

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
