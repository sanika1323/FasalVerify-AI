// The contextual workflow widget: independent of the sidebar, rendered from the active project's configured stages and
// their real completion checks. It never changes stored work; going back to a stage just opens its module.
import React, { useRef, useState } from 'react';
import { LuGripHorizontal, LuMinimize2, LuMaximize2, LuArrowRight, LuCheck, LuX, LuWorkflow, LuPlus, LuSparkles } from 'react-icons/lu';
import { cn, navigate, useLocation } from '../lib/core';
import { plat, useActiveProject, useStatus, type Stage } from './store';
import { StageIcon } from './ui';

const MODULE_PATH: Record<string, string> = { overview: '/overview', data: '/data', map: '/map', processing: '/processing', models: '/models', intelligence: '/intelligence', agents: '/agents', reports: '/reports' };

function Ring({ value, size = 34 }: { value: number; size?: number }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="shrink-0 -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-accent-soft)" strokeWidth="4" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#fvring)" strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className="transition-[stroke-dashoffset] duration-700" />
      <defs><linearGradient id="fvring" x1="0" x2="1"><stop offset="0" stopColor="#203F66" /><stop offset="1" stopColor="#4779B8" /></linearGradient></defs>
    </svg>
  );
}

export function WorkflowWidget() {
  const { w, project } = useActiveProject();
  const st = useStatus(project?.id || null);
  const pos = plat.use((s) => s.widget);
  const { path } = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const status = st.data;
  const stages = status?.stages || [];
  const next = stages.find((s) => s.key === status?.next) || null;
  const current = stages.find((s) => s.key === focus) || next || stages[stages.length - 1] || null;
  const open = pos.open;

  function onGrip(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const parent = ref.current!.parentElement!.getBoundingClientRect(); const box = ref.current!.getBoundingClientRect();
    const ox = e.clientX - box.left, oy = e.clientY - box.top;
    let cur = { x: box.left - parent.left, y: box.top - parent.top }; let moved = false;
    const move = (ev: PointerEvent) => { moved = true; cur = { x: Math.max(8, Math.min(parent.width - box.width - 8, ev.clientX - parent.left - ox)), y: Math.max(66, Math.min(parent.height - 60, ev.clientY - parent.top - oy)) }; setDrag(cur); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setDrag(null); if (moved) plat.set({ widget: { ...plat.get().widget, x: cur.x, y: cur.y } }); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }
  const style: React.CSSProperties = drag ? { left: drag.x, top: drag.y } : pos.x !== null && pos.y !== null ? { left: pos.x, top: pos.y } : { right: 16, bottom: path === '/map' ? 44 : 16 };
  const setOpen = (v: boolean) => plat.set({ widget: { ...plat.get().widget, open: v } });
  const go = (s: Stage) => { const to = s.action?.to || s.module; navigate(MODULE_PATH[to] || '/overview'); };

  if (!w) return null;
  return (
    <section ref={ref} aria-label="Project workflow" className={cn('fv-flow fv-flow-global absolute z-[60] flex flex-col overflow-hidden', open ? 'w-[360px] max-w-[calc(100%-24px)] rounded-[18px]' : 'w-[300px] rounded-2xl', drag && 'fv-flow-drag')} style={{ ...style, maxHeight: open ? 'min(620px, calc(100% - 90px))' : undefined }}>
      <div onPointerDown={onGrip} className="flex shrink-0 cursor-grab items-center gap-2.5 px-3 py-2.5 active:cursor-grabbing">
        {project && status ? <Ring value={status.percent} /> : <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-[var(--fv-accent-soft)] text-indigo"><LuWorkflow className="h-4 w-4" /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-cyan"><LuGripHorizontal className="h-3 w-3 text-faint" />Workflow{status ? ` · ${status.completed}/${status.total}` : ''}</div>
          <div className="truncate text-[13px] font-semibold text-fg">{project ? (next ? next.label : status ? 'All stages complete' : 'Loading…') : 'No project selected'}</div>
        </div>
        <button onClick={() => setOpen(!open)} aria-label={open ? 'Collapse workflow' : 'Expand workflow'} className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg">{open ? <LuMinimize2 className="h-4 w-4" /> : <LuMaximize2 className="h-4 w-4" />}</button>
      </div>
      {open && !project && (
        <div className="border-t border-line px-4 py-4 text-[12.5px] text-muted">
          Projects hold the datasets, pipelines, models and results of one analysis. Create one to get a guided workflow.
          <button onClick={() => navigate('/projects?new=1')} className="fv-primary mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold text-white"><LuPlus className="h-4 w-4" />Create a project</button>
        </div>)}
      {open && project && status && (
        <div className="min-h-0 overflow-y-auto border-t border-line">
          <div className="px-4 pb-1 pt-3 text-[11.5px] text-muted">{project.config.label}</div>
          <ol className="relative px-3 pb-2">
            {stages.map((s, i) => {
              const isCur = current?.key === s.key;
              return (
                <li key={s.key} className="relative">
                  {i < stages.length - 1 && <span className={cn('absolute left-[19px] top-[30px] h-[calc(100%-18px)] w-px', s.status === 'complete' ? 'bg-success/40' : 'bg-line')} aria-hidden />}
                  <button onClick={() => setFocus(isCur && focus ? null : s.key)} className={cn('relative flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition', isCur ? 'bg-[var(--fv-accent-soft)]' : 'hover:bg-surface-2')}>
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface"><StageIcon status={s.status} className="h-[18px] w-[18px]" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[12.5px] font-medium', s.status === 'blocked' || s.status === 'planned' ? 'text-faint' : 'text-fg')}>{s.label}</span>
                    </span>
                    {s.key === status.next && <span className="rounded-full bg-indigo px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-white">Next</span>}
                    {s.status === 'planned' && <span className="text-[10px] font-medium text-faint">Planned</span>}
                  </button>
                  {isCur && (
                    <div className="mb-2 ml-[38px] mr-1 mt-1 animate-rise space-y-2">
                      <p className="text-[12px] leading-relaxed text-muted">{s.description}</p>
                      {s.checks.length > 0 && <ul className="space-y-1">{s.checks.map((c, k) => (
                        <li key={k} className="flex items-start gap-1.5 text-[11.5px]">{c.met ? <LuCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : <LuX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />}<span className={c.met ? 'text-fg-2' : 'text-fg'}>{c.message}</span></li>))}</ul>}
                      {s.status === 'blocked' && s.blocked_by?.length ? <p className="text-[11.5px] text-faint">Waiting for: {s.blocked_by.map((b) => stages.find((x) => x.key === b)?.label).join(', ')}</p> : null}
                      {s.guidance && s.status !== 'complete' && <p className="flex items-start gap-1.5 rounded-lg bg-surface px-2 py-1.5 text-[11.5px] leading-relaxed text-fg-2 ring-1 ring-line"><LuSparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan" />{s.guidance}</p>}
                      {s.status !== 'planned' && <button onClick={() => go(s)} className={cn('flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold transition', s.status === 'available' ? 'fv-primary text-white' : 'bg-surface text-fg-2 ring-1 ring-line hover:bg-surface-2')}>
                        {s.status === 'complete' ? 'Review' : s.action?.label || 'Open'}<LuArrowRight className="h-3.5 w-3.5" /></button>}
                    </div>)}
                </li>);
            })}
          </ol>
        </div>)}
    </section>
  );
}
