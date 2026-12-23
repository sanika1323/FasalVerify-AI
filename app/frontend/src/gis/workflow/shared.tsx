import React, { useEffect, useRef, useState } from 'react';
import { LuArrowLeft, LuLoader } from 'react-icons/lu';
import { api, cn, useQuery } from '../../lib/core';
import { aoiKey, dsKey, loadAois, loadDatasets, loadJobs, jobsKey, type Aoi, type Dataset, type Job } from '../api';

export const useDatasets = (wid: string | null) => useQuery<{ items: Dataset[] }>(wid ? dsKey(wid) : 'geo:none', () => (wid ? loadDatasets(wid) : Promise.resolve({ items: [] })), { staleMs: 15000 });
export const useAois = (wid: string | null) => useQuery<{ items: Aoi[] }>(wid ? aoiKey(wid) : 'geo:none:aoi', () => (wid ? loadAois(wid) : Promise.resolve({ items: [] })), { staleMs: 15000 });
export const useJobs = (wid: string | null) => useQuery<{ items: Job[] }>(wid ? jobsKey(wid) : 'geo:none:jobs', () => (wid ? loadJobs(wid) : Promise.resolve({ items: [] })), { staleMs: 5000 });

/** Live job: polls while it runs, stops when it finishes. */
export function useJob(jid: string | null) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!jid) { setJob(null); return; }
    let dead = false; let timer: number | undefined;
    const tick = async () => {
      try {
        const j = await api<Job>(`/jobs/${jid}`);
        if (dead) return;
        setJob(j); setError(null);
        if (j.status === 'queued' || j.status === 'running') timer = window.setTimeout(tick, 900);
      } catch (e: any) { if (!dead) { setError(e?.message || 'Could not read the job.'); timer = window.setTimeout(tick, 3000); } }
    };
    tick();
    return () => { dead = true; window.clearTimeout(timer); };
  }, [jid]);
  return { job, error, setJob };
}

export function StepHeader({ eyebrow, title, children, icon: I }: { eyebrow?: string; title: string; children?: React.ReactNode; icon?: any }) {
  return (
    <div className="flex items-start gap-2.5 px-4 pb-2.5 pt-3.5">
      {I && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--fv-accent-soft)] text-indigo"><I className="h-4 w-4" /></span>}
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="text-[11px] font-semibold uppercase tracking-[.14em] text-muted">{eyebrow}</div>}
        <h2 className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-fg">{title}</h2>
        {children && <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{children}</p>}
      </div>
    </div>
  );
}

export function Footer({ children, onBack, backLabel = 'Back' }: { children?: React.ReactNode; onBack?: () => void; backLabel?: string }) {
  return (
    <div className="sticky bottom-0 z-[2] mt-auto flex items-center gap-2 border-t border-line bg-surface px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.18)]">
      {onBack && <button onClick={onBack} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[14px] font-medium text-fg-2 transition hover:bg-surface-2"><LuArrowLeft className="h-4 w-4" />{backLabel}</button>}
      <div className="flex-1" />
      {children}
    </div>
  );
}

export function Primary({ children, onClick, disabled, busy, className, type = 'button' }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; busy?: boolean; className?: string; type?: 'button' | 'submit' }) {
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy}
      className={cn('fv-primary inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-[14px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50', className)}>
      {busy && <LuLoader className="h-4 w-4 animate-spin" />}{children}
    </button>
  );
}

export function Secondary({ children, onClick, disabled, className, title }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; className?: string; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className={cn('inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[14px] font-medium text-fg-2 ring-1 ring-line transition hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50', className)}>{children}</button>
  );
}

export const Section = ({ title, children, action, className }: { title?: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) => (
  <div className={cn('px-5 py-3', className)}>
    {title && <div className="mb-2 flex items-center justify-between"><h3 className="text-[11.5px] font-semibold uppercase tracking-[.14em] text-muted">{title}</h3>{action}</div>}
    {children}
  </div>
);

export function StatusDot({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    ready: ['bg-success', 'Ready'], failed: ['bg-critical', 'Failed'], inspecting: ['bg-warning animate-pulse', 'Inspecting'], uploading: ['bg-indigo animate-pulse', 'Uploading'],
    uploaded: ['bg-warning', 'Uploaded'], running: ['bg-indigo animate-pulse', 'Running'], queued: ['bg-warning', 'Queued'], succeeded: ['bg-success', 'Complete'], cancelled: ['bg-slate', 'Cancelled'],
  };
  const [c, l] = map[status] || ['bg-slate', status];
  return <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-fg-2"><span className={cn('h-1.5 w-1.5 rounded-full', c)} />{l}</span>;
}

export const KV = ({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) => (
  <><dt className="text-muted">{k}</dt><dd className={cn('min-w-0 truncate text-right text-fg-2', mono && 'font-mono text-[12px]')}>{v}</dd></>
);

export function fmtBounds(b?: number[] | null) {
  if (!b) return '—';
  const f = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(4)}°${v >= 0 ? p : n}`;
  return `${f(b[1], 'N', 'S')} – ${f(b[3], 'N', 'S')}, ${f(b[0], 'E', 'W')} – ${f(b[2], 'E', 'W')}`;
}

/** Fades content in when the step changes. */
export function StepBody({ k, children }: { k: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ top: 0 }); }, [k]);
  return <div ref={ref} key={k} className="fv-step min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>;
}
