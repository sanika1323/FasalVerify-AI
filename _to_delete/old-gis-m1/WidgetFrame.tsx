// A floating, draggable, resizable, dockable panel. Pointer capture keeps drags reliable even when the
// pointer leaves the panel or passes over the map canvas.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { LuMinus, LuMaximize2, LuMinimize2, LuX, LuPanelLeft, LuPanelRight, LuGripVertical } from 'react-icons/lu';
import { cn } from '../lib/core';
import { closeWidget, focusWidget, gis, updateWidget, type WidgetInstance } from './store';
import type { WidgetDef } from './registry';

export type Rect = { x: number; y: number; w: number; h: number };
export const EDGE = 10;              // gap between panels and the canvas edge
export const STATUS_H = 40;          // reserved for the status bar at the bottom of the map
const SNAP = 12;                     // magnet distance in px
const DOCK_ZONE = 28;                // pointer this close to the left/right edge → dock

type Bounds = { w: number; h: number };
type Dir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Where a widget is actually drawn, given its mode, dock and the canvas size. */
export function placed(i: WidgetInstance, b: Bounds, min: { w: number; h: number }): Rect {
  const maxH = b.h - EDGE * 2 - STATUS_H;
  if (i.mode === 'maximized') return { x: EDGE, y: EDGE, w: b.w - EDGE * 2, h: maxH };
  if (i.dock) {
    const w = clamp(i.w, min.w, Math.max(min.w, b.w * 0.6));
    return { x: i.dock === 'left' ? EDGE : b.w - EDGE - w, y: EDGE, w, h: maxH };
  }
  const w = Math.min(Math.max(i.w, min.w), Math.max(160, b.w - EDGE * 2));
  const h = Math.min(Math.max(i.h, min.h), Math.max(120, maxH));
  const x0 = i.x < 0 ? b.w + i.x : i.x;              // negative x = measured from the right edge
  // Always keep the whole panel inside the canvas so nothing ends up out of reach.
  return { x: clamp(x0, EDGE, Math.max(EDGE, b.w - EDGE - w)), y: clamp(i.y, EDGE, Math.max(EDGE, b.h - STATUS_H - EDGE - h)), w, h };
}

export function WidgetFrame({ inst, def, bounds, others, focused, children }: {
  inst: WidgetInstance; def: WidgetDef; bounds: Bounds; others: Rect[]; focused: boolean; children: React.ReactNode;
}) {
  const min = def.min || { w: 280, h: 200 };
  const [live, setLive] = useState<Rect | null>(null);
  const [preview, setPreview] = useState<'left' | 'right' | null>(null);
  const [entering, setEntering] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const t = window.setTimeout(() => setEntering(false), 260); return () => window.clearTimeout(t); }, []);

  const base = placed(inst, bounds, min);
  const r = live || base;
  const Icon = def.icon;

  function snap(x: number, y: number, w: number, h: number) {
    const xs = [EDGE, bounds.w - EDGE - w], ys = [EDGE, bounds.h - STATUS_H - EDGE - h];
    for (const o of others) { xs.push(o.x + o.w + EDGE, o.x - w - EDGE, o.x); ys.push(o.y + o.h + EDGE, o.y - h - EDGE, o.y); }
    const best = (v: number, list: number[]) => list.reduce((b, c) => (Math.abs(c - v) < Math.abs(b - v) ? c : b), v);
    const sx = best(x, xs), sy = best(y, ys);
    return { x: Math.abs(sx - x) <= SNAP ? sx : x, y: Math.abs(sy - y) <= SNAP ? sy : y };
  }

  // ---------------------------------------------------------------- drag (title bar)
  function onTitleDown(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button,input,select,textarea,a')) return;
    e.preventDefault();
    focusWidget(inst.type);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const canvas = ref.current!.parentElement!.getBoundingClientRect();
    let start = { ...base };
    // Dragging a maximised or docked panel releases it at its normal size, under the pointer.
    if (inst.mode === 'maximized' || inst.dock) {
      const w = clamp(inst.w, min.w, bounds.w - EDGE * 2), h = clamp(inst.h, min.h, bounds.h - STATUS_H - EDGE * 2);
      const rel = (e.clientX - canvas.left - base.x) / base.w;
      start = { x: e.clientX - canvas.left - w * rel, y: base.y, w, h };
    }
    const ox = e.clientX, oy = e.clientY;
    let moved = false, cur = start, dock: 'left' | 'right' | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - ox, dy = ev.clientY - oy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      const px = ev.clientX - canvas.left;
      dock = px < DOCK_ZONE ? 'left' : px > bounds.w - DOCK_ZONE ? 'right' : null;
      const x = clamp(start.x + dx, EDGE, Math.max(EDGE, bounds.w - EDGE - start.w));
      const y = clamp(start.y + dy, EDGE, Math.max(EDGE, bounds.h - STATUS_H - EDGE - start.h));
      cur = { ...start, ...snap(x, y, start.w, start.h) };
      setLive(cur); setPreview(dock);
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      setLive(null); setPreview(null);
      if (!moved) return;
      if (dock) updateWidget(inst.type, { dock, mode: 'normal', w: Math.min(cur.w, 460) });
      else updateWidget(inst.type, { x: cur.x, y: cur.y, w: cur.w, h: cur.h, dock: null, mode: 'normal' });
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ---------------------------------------------------------------- resize (edges and corners)
  function onResizeDown(dir: Dir) {
    return (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      focusWidget(inst.type);
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      const s = { ...base }, ox = e.clientX, oy = e.clientY;
      const maxB = bounds.h - STATUS_H - EDGE;
      let cur = s;
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - ox, dy = ev.clientY - oy;
        let { x, y, w, h } = s;
        if (dir.includes('e')) w = clamp(s.w + dx, min.w, bounds.w - EDGE - s.x);
        if (dir.includes('w')) { w = clamp(s.w - dx, min.w, s.x + s.w - EDGE); x = s.x + s.w - w; }
        if (!inst.dock) {
          if (dir.includes('s')) h = clamp(s.h + dy, min.h, maxB - s.y);
          if (dir.includes('n')) { h = clamp(s.h - dy, min.h, s.y + s.h - EDGE); y = s.y + s.h - h; }
        }
        cur = { x, y, w, h }; setLive(cur);
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        setLive(null);
        updateWidget(inst.type, inst.dock ? { w: cur.w } : { ...cur, mode: 'normal' });
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
  }

  // ---------------------------------------------------------------- keyboard: arrows move, Shift+arrows resize
  function onTitleKey(e: React.KeyboardEvent) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || inst.mode === 'maximized') return;
    e.preventDefault();
    const step = 20;
    if (e.shiftKey) updateWidget(inst.type, { w: Math.max(min.w, base.w + d[0] * step), h: Math.max(min.h, base.h + d[1] * step) });
    else updateWidget(inst.type, { x: base.x + d[0] * step, y: base.y + d[1] * step, dock: null });
  }

  const maximized = inst.mode === 'maximized';
  const toggleMax = () => updateWidget(inst.type, { mode: maximized ? 'normal' : 'maximized' });
  const handles: Dir[] = maximized ? [] : inst.dock === 'left' ? ['e'] : inst.dock === 'right' ? ['w'] : ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  const resizing = !!live && !preview;

  return (
    <>
      {preview && <div className="fv-dock-preview pointer-events-none absolute z-[900] rounded-2xl" style={{ left: preview === 'left' ? EDGE : bounds.w - EDGE - Math.min(r.w, 460), top: EDGE, width: Math.min(r.w, 460), height: bounds.h - EDGE * 2 - STATUS_H }} />}
      <section ref={ref} role="dialog" aria-modal="false" aria-label={def.name} data-widget={inst.type}
        onPointerDownCapture={() => gis.get().focused !== inst.type && focusWidget(inst.type)}
        className={cn('fv-widget pointer-events-auto absolute rounded-[14px] border bg-surface',
          focused ? 'fv-widget-focused border-line-strong' : 'border-line', entering && 'fv-widget-in', live && 'fv-widget-live select-none', resizing && 'transition-none')}
        style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: inst.z }}>
        <div className="flex h-full flex-col overflow-hidden rounded-[13px]">
        <header onPointerDown={onTitleDown} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && toggleMax()} onKeyDown={onTitleKey} tabIndex={0}
          aria-label={`${def.name} — drag to move, double-click to maximise, arrow keys move, Shift+arrows resize`}
          className={cn('fv-widget-head flex h-10 shrink-0 cursor-grab items-center gap-2 border-b border-line pl-2.5 pr-1.5 outline-none active:cursor-grabbing', live && !resizing && 'cursor-grabbing')}>
          <LuGripVertical className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
          <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md', focused ? 'bg-indigo text-white' : 'bg-indigo/10 text-indigo')}><Icon className="h-3.5 w-3.5" /></span>
          <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{def.name}</h2>
          {def.status === 'soon' && <span className="rounded-full bg-surface-2 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-muted ring-1 ring-line">Soon</span>}
          <div className="flex items-center">
            {!maximized && <HeadBtn label={inst.dock === 'left' ? 'Undock' : 'Dock left'} active={inst.dock === 'left'} onClick={() => updateWidget(inst.type, { dock: inst.dock === 'left' ? null : 'left', mode: 'normal' })}><LuPanelLeft className="h-3.5 w-3.5" /></HeadBtn>}
            {!maximized && <HeadBtn label={inst.dock === 'right' ? 'Undock' : 'Dock right'} active={inst.dock === 'right'} onClick={() => updateWidget(inst.type, { dock: inst.dock === 'right' ? null : 'right', mode: 'normal' })}><LuPanelRight className="h-3.5 w-3.5" /></HeadBtn>}
            <HeadBtn label="Minimise" onClick={() => updateWidget(inst.type, { mode: 'minimized' })}><LuMinus className="h-3.5 w-3.5" /></HeadBtn>
            <HeadBtn label={maximized ? 'Restore' : 'Maximise'} onClick={toggleMax}>{maximized ? <LuMinimize2 className="h-3.5 w-3.5" /> : <LuMaximize2 className="h-3.5 w-3.5" />}</HeadBtn>
            <HeadBtn label="Close" danger onClick={() => closeWidget(inst.type)}><LuX className="h-3.5 w-3.5" /></HeadBtn>
          </div>
        </header>
        <div className="fv-widget-body min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </div>
        {handles.map((d) => <span key={d} onPointerDown={onResizeDown(d)} className={`fv-rz fv-rz-${d}`} aria-hidden />)}
      </section>
    </>
  );
}

function HeadBtn({ children, label, onClick, danger, active }: { children: React.ReactNode; label: string; onClick: () => void; danger?: boolean; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={active}
      className={cn('grid h-7 w-7 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo/50',
        danger && 'hover:bg-critical/10 hover:text-critical', active && 'bg-indigo/10 text-indigo')}>{children}</button>
  );
}
