// The contextual workflow navigator: independent of the sidebar, rendered from the active project's configured stages and
// their real completion checks. Compact by default; expands to show the focused stage. It never changes stored work.
import React, { useEffect, useRef, useState } from 'react';
import {
  LuMinimize2, LuMaximize2, LuArrowRight, LuCheck, LuWorkflow, LuPlus, LuSparkles, LuChevronLeft, LuChevronRight, LuTriangleAlert, LuClock,
  LuDatabase, LuMap, LuBrainCircuit, LuScanSearch, LuBot, LuChartNoAxesCombined, LuLayoutDashboard, LuPanelsTopLeft, LuGripHorizontal, LuCircleDot,
} from 'react-icons/lu';
import { cn, navigate, useLocation } from '../lib/core';
import { plat, useActiveProject, useStatus, type Stage } from './store';
import { ws } from '../gis/store';

const MODULE_PATH: Record<string, string> = { overview: '/overview', data: '/data', map: '/map', processing: '/processing', models: '/models', intelligence: '/intelligence', agents: '/agents', reports: '/reports' };
const MODULE_ICON: Record<string, any> = { overview: LuPanelsTopLeft, data: LuDatabase, map: LuMap, processing: LuWorkflow, models: LuBrainCircuit, intelligence: LuScanSearch, agents: LuBot, reports: LuChartNoAxesCombined };
const stageIcon = (s: Stage) => MODULE_ICON[s.module] || LuLayoutDashboard;

function Ring({ value, size = 30 }: { value: number; size?: number }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-accent-soft)" strokeWidth="3.5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-primary)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="text-[10.5px] font-bold tabular-nums text-fg">{Math.round(value)}</span>
    </span>
  );
}

/** Small round node of a stage: icon by module, colour and badge by status. */
function Node({ s, current, size = 28, onClick }: { s: Stage; current: boolean; size?: number; onClick?: () => void }) {
  const I = stageIcon(s);
  const tone = s.status === 'complete' ? 'bg-success/12 text-success ring-success/30' : s.status === 'available' ? 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/30'
    : s.status === 'blocked' ? 'bg-surface-2 text-faint ring-line' : 'bg-surface-2 text-faint ring-line border-dashed';
  return (
    <button onClick={onClick} aria-label={`${s.label} · ${s.status}`} aria-current={current ? 'step' : undefined} data-tt={`${s.label} · ${s.status === 'complete' ? 'done' : s.status}`} data-tt-pos="bottom"
      className={cn('fv-tt relative grid shrink-0 place-items-center rounded-full ring-1 transition hover:scale-105', tone, current && 'ring-2 ring-indigo shadow-[0_0_0_4px_var(--fv-accent-soft)]')} style={{ width: size, height: size }}>
      <I className="h-3.5 w-3.5" />
      {s.status === 'complete' && <span className="absolute -bottom-0.5 -right-0.5 grid h-3 w-3 place-items-center rounded-full bg-success text-white ring-2 ring-surface"><LuCheck className="h-2 w-2" strokeWidth={4} /></span>}
      {s.status === 'blocked' && <span className="absolute -bottom-0.5 -right-0.5 grid h-3 w-3 place-items-center rounded-full bg-warning text-white ring-2 ring-surface"><LuTriangleAlert className="h-2 w-2" strokeWidth={3} /></span>}
    </button>
  );
}

export function WorkflowWidget() {
  const { w, project } = useActiveProject();
  const st = useStatus(project?.id || null);
  const pos = plat.use((s) => s.widget);
  const { path } = useLocation();
  const layersOpen = ws.use((s) => s.layersOpen);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [why, setWhy] = useState(false);
  const status = st.data;
  const stages = status?.stages || [];
  const next = stages.find((s) => s.key === status?.next) || null;
  // The stage of the page you are on, else the next one to do.
  const here = stages.find((s) => MODULE_PATH[s.module] === path) || null;
  const current = stages.find((s) => s.key === focus) || here || next || stages[stages.length - 1] || null;
  const idx = current ? stages.indexOf(current) : -1;
  const open = pos.open;
  useEffect(() => { setFocus(null); setWhy(false); }, [path, project?.id]);

  function onGrip(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const parent = ref.current!.parentElement!.getBoundingClientRect(); const box = ref.current!.getBoundingClientRect();
    const ox = e.clientX - box.left, oy = e.clientY - box.top;
    let cur = { x: box.left - parent.left, y: box.top - parent.top }; let moved = false;
    const move = (ev: PointerEvent) => { moved = true; cur = { x: Math.max(8, Math.min(parent.width - box.width - 8, ev.clientX - parent.left - ox)), y: Math.max(60, Math.min(parent.height - 60, ev.clientY - parent.top - oy)) }; setDrag(cur); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setDrag(null); if (moved) plat.set({ widget: { ...plat.get().widget, x: cur.x, y: cur.y } }); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }
  const style: React.CSSProperties = drag ? { left: drag.x, top: drag.y } : pos.x !== null && pos.y !== null ? { left: pos.x, top: pos.y } : { right: path === '/map' && layersOpen ? 340 : path === '/map' ? 64 : 16, bottom: path === '/map' ? 44 : 16 };
  const setOpen = (v: boolean) => plat.set({ widget: { ...plat.get().widget, open: v } });
  const go = (s: Stage) => { const to = s.action?.to || s.module; navigate(MODULE_PATH[to] || '/overview'); };
  const step = (d: -1 | 1) => { const n = stages[idx + d]; if (n) { setFocus(n.key); setWhy(false); } };

  if (!w) return null;
  const unmet = current?.checks.filter((c) => !c.met) || [];
  const met = current?.checks.filter((c) => c.met) || [];
  return (
    <section ref={ref} aria-label="Project workflow" className={cn('fv-flow fv-flow-global absolute z-[60] flex flex-col overflow-hidden rounded-2xl', open ? 'w-[340px] max-w-[calc(100%-24px)]' : 'w-[300px]', drag && 'fv-flow-drag')} style={{ ...style, maxHeight: open ? 'min(560px, calc(100% - 80px))' : undefined }}>
      {/* header: progress, current stage, prev/next */}
      <div onPointerDown={onGrip} className="flex shrink-0 cursor-grab items-center gap-2.5 px-2.5 py-2 active:cursor-grabbing">
        {project && status ? <Ring value={status.percent} /> : <span className="grid h-[30px] w-[30px] place-items-center rounded-full bg-[var(--fv-accent-soft)] text-indigo"><LuWorkflow className="h-4 w-4" /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[.12em] text-muted"><LuGripHorizontal className="h-3 w-3 text-faint" />Workflow{status ? <span className="tabular-nums"> · {status.completed}/{status.total}</span> : null}</div>
          <div className="flex items-center gap-1.5 truncate text-[13.5px] font-semibold text-fg">
            {current && React.createElement(stageIcon(current), { className: 'h-3.5 w-3.5 shrink-0 text-indigo' })}
            <span className="truncate">{project ? (current ? current.label : status ? 'All stages complete' : 'Loading…') : 'No project'}</span>
            {current && current.key === status?.next && <span className="rounded-full bg-indigo px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide text-white">Next</span>}
          </div>
        </div>
        {project && stages.length > 0 && open && <>
          <button onClick={() => step(-1)} disabled={idx <= 0} aria-label="Previous stage" className="grid h-7 w-7 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-fg disabled:opacity-30"><LuChevronLeft className="h-4 w-4" /></button>
          <button onClick={() => step(1)} disabled={idx >= stages.length - 1} aria-label="Next stage" className="grid h-7 w-7 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-fg disabled:opacity-30"><LuChevronRight className="h-4 w-4" /></button>
        </>}
        <button onClick={() => setOpen(!open)} aria-label={open ? 'Collapse workflow' : 'Expand workflow'} aria-expanded={open} className="grid h-7 w-7 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-fg">{open ? <LuMinimize2 className="h-3.5 w-3.5" /> : <LuMaximize2 className="h-3.5 w-3.5" />}</button>
      </div>
      {/* the stage rail: always visible, so progress reads at a glance */}
      {project && stages.length > 0 && !open && (
        <div className="flex items-center gap-1 px-3 pb-2.5">{stages.map((s) => (
          <button key={s.key} onClick={() => { setFocus(s.key); setOpen(true); }} aria-label={s.label} data-tt={s.label} className={cn('fv-tt h-1.5 flex-1 rounded-full transition', s.status === 'complete' ? 'bg-success/70' : s.status === 'available' ? 'bg-indigo/70' : s.status === 'blocked' ? 'bg-warning/40' : 'bg-line', current?.key === s.key && 'ring-2 ring-indigo/40 ring-offset-1 ring-offset-surface')} />))}</div>)}
      {open && !project && (
        <div className="border-t border-line px-3.5 py-3 text-[13px] text-muted">
          Create a project to get a guided workflow.
          <button onClick={() => navigate('/projects?new=1')} className="fv-primary mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[13.5px] font-semibold text-white"><LuPlus className="h-4 w-4" />New project</button>
        </div>)}
      {open && project && status && current && (
        <div className="min-h-0 overflow-y-auto border-t border-line">
          <div className="flex items-center gap-1 overflow-x-auto px-3 py-3 fv-noscroll">
            {stages.map((s, i) => (
              <React.Fragment key={s.key}>
                {i > 0 && <span className={cn('h-px min-w-[6px] flex-1', stages[i - 1].status === 'complete' ? 'bg-success/50' : 'bg-line')} />}
                <Node s={s} current={current.key === s.key} onClick={() => { setFocus(s.key); setWhy(false); }} />
              </React.Fragment>))}
          </div>
          <div className="animate-fade-in space-y-2.5 px-3.5 pb-3.5" key={current.key}>
            <div className="flex items-center gap-2">
              <span className="text-[14.5px] font-semibold text-fg">{current.label}</span>
              {current.status === 'complete' ? <span className="flex items-center gap-1 text-[12px] font-semibold text-success"><LuCheck className="h-3 w-3" />Done</span>
                : current.status === 'available' ? <span className="flex items-center gap-1 text-[12px] font-semibold text-indigo"><LuCircleDot className="h-3 w-3" />Ready</span>
                : current.status === 'blocked' ? <span className="flex items-center gap-1 text-[12px] font-semibold text-warning-fg"><LuTriangleAlert className="h-3 w-3" />Blocked</span>
                : <span className="flex items-center gap-1 text-[12px] font-semibold text-faint"><LuClock className="h-3 w-3" />Planned</span>}
            </div>
            {current.status === 'blocked' && current.blocked_by?.length ? <p className="text-[12.5px] text-muted">Needs {current.blocked_by.map((b) => stages.find((x) => x.key === b)?.label).join(', ')}</p> : null}
            {unmet.length > 0 && <ul className="space-y-1">{unmet.map((c, k) => <li key={k} className="flex items-start gap-1.5 text-[12.5px] text-fg"><span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />{c.message}</li>)}</ul>}
            {met.length > 0 && <div className="flex items-center gap-1.5 text-[12px] text-muted"><LuCheck className="h-3 w-3 text-success" />{met.length} check{met.length > 1 ? 's' : ''} passed</div>}
            {(current.description || current.guidance) && (
              <div>
                <button onClick={() => setWhy(!why)} className="flex items-center gap-1 text-[12px] font-medium text-indigo hover:underline"><LuSparkles className="h-3 w-3" />{why ? 'Hide guidance' : 'Guidance'}</button>
                {why && <p className="mt-1.5 animate-fade-in rounded-lg bg-surface-2 px-2.5 py-2 text-[12.5px] leading-relaxed text-fg-2 ring-1 ring-line">{current.guidance && current.status !== 'complete' ? current.guidance : current.description}</p>}
              </div>)}
            {current.status !== 'planned' && <button onClick={() => go(current)} className={cn('flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[13.5px] font-semibold transition', current.status === 'available' ? 'fv-primary text-white' : 'bg-surface-2 text-fg-2 ring-1 ring-line hover:bg-surface')}>
              {current.status === 'complete' ? 'Review' : current.action?.label || 'Open'}<LuArrowRight className="h-3.5 w-3.5" /></button>}
          </div>
        </div>)}
    </section>
  );
}
