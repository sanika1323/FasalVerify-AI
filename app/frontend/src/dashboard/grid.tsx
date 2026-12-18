// Widget grid engine. Items are placed with CSS Grid (grid-column / grid-row), not absolute positioning.
// Drag and resize compute a candidate layout with collision resolution + vertical compaction, rendered live.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { cn, useElementWidth } from '../lib/core';

export type LayoutItem = { i: string; type: string; x: number; y: number; w: number; h: number; minimized?: boolean; hidden?: boolean; config: Record<string, any>; allowed?: boolean };
type Box = { i: string; x: number; y: number; w: number; h: number };

const effH = (it: LayoutItem) => (it.minimized ? 1 : it.h);
const toBox = (it: LayoutItem): Box => ({ i: it.i, x: it.x, y: it.y, w: it.w, h: effH(it) });
const collide = (a: Box, b: Box) => a.i !== b.i && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function compact(boxes: Box[], staticId?: string): Box[] {
  const out: Box[] = [];
  const st = boxes.find((b) => b.i === staticId);
  if (st) out.push({ ...st });
  const rest = boxes.filter((b) => b.i !== staticId).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const b0 of rest) {
    const b = { ...b0 };
    b.y = Math.max(0, b.y);
    while (b.y > 0 && !out.some((o) => collide({ ...b, y: b.y - 1 }, o))) b.y--;
    let c: Box | undefined;
    while ((c = out.find((o) => collide(b, o)))) b.y = c.y + c.h;
    out.push(b);
  }
  return out;
}

export function bottom(items: LayoutItem[]) {
  return items.filter((i) => !i.hidden).reduce((m, i) => Math.max(m, i.y + effH(i)), 0);
}

function applyBoxes(items: LayoutItem[], boxes: Box[]): LayoutItem[] {
  const m = new Map(boxes.map((b) => [b.i, b]));
  return items.map((it) => { const b = m.get(it.i); return b ? { ...it, x: b.x, y: b.y, w: b.w, h: it.minimized ? it.h : b.h } : it; });
}

export function normalise(items: LayoutItem[], cols = 12): LayoutItem[] {
  const vis = items.filter((i) => !i.hidden).map((it) => ({ ...toBox(it), w: Math.min(cols, it.w), x: Math.min(it.x, cols - Math.min(cols, it.w)) }));
  return applyBoxes(items, compact(vis));
}

type Op = { kind: 'drag' | 'resize'; id: string; startX: number; startY: number; orig: LayoutItem; colW: number; minW: number; minH: number };

export function WidgetGrid({ items, editable, onChange, renderItem, rowHeight = 62, gap = 12, minSizes }: {
  items: LayoutItem[]; editable: boolean; onChange: (items: LayoutItem[]) => void; renderItem: (it: LayoutItem, h: { dragHandleProps: any; isDragging: boolean }) => React.ReactNode;
  rowHeight?: number; gap?: number; minSizes: (type: string) => { w: number; h: number };
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const cols = width >= 1060 ? 12 : width >= 640 ? 6 : 1;
  const canEdit = editable && cols === 12;
  const [op, setOp] = useState<Op | null>(null);
  const [delta, setDelta] = useState({ dx: 0, dy: 0 });
  const [candidate, setCandidate] = useState<LayoutItem[] | null>(null);
  const opRef = useRef<Op | null>(null);

  // Responsive projection for smaller widths (display only; edits happen at 12 columns).
  const display = useMemo(() => {
    const base = candidate || items;
    if (cols === 12) return base;
    if (cols === 1) {
      let y = 0;
      return [...base].filter((i) => !i.hidden).sort((a, b) => a.y - b.y || a.x - b.x).map((it) => { const r = { ...it, x: 0, w: 1, y }; y += effH(it); return r; });
    }
    const scaled = base.map((it) => ({ ...it, w: Math.max(1, Math.min(6, Math.ceil(it.w / 2))), x: Math.min(5, Math.floor(it.x / 2)) }));
    return normalise(scaled, 6);
  }, [candidate, items, cols]);

  const start = (kind: Op['kind'], it: LayoutItem) => (e: React.PointerEvent) => {
    if (!canEdit || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    e.preventDefault();
    const colW = (width - gap * (cols - 1)) / cols;
    const ms = minSizes(it.type);
    const o: Op = { kind, id: it.i, startX: e.clientX, startY: e.clientY, orig: it, colW, minW: ms.w, minH: ms.h };
    opRef.current = o;
    setOp(o);
    setDelta({ dx: 0, dy: 0 });
    const move = (ev: PointerEvent) => {
      const cur = opRef.current!;
      const dx = ev.clientX - cur.startX, dy = ev.clientY - cur.startY;
      setDelta({ dx, dy });
      const stepX = cur.colW + gap, stepY = rowHeight + gap;
      let next: LayoutItem;
      if (cur.kind === 'drag') {
        const x = Math.max(0, Math.min(12 - cur.orig.w, Math.round(cur.orig.x + dx / stepX)));
        const y = Math.max(0, Math.round(cur.orig.y + dy / stepY));
        next = { ...cur.orig, x, y };
      } else {
        const w = Math.max(cur.minW, Math.min(12 - cur.orig.x, Math.round(cur.orig.w + dx / stepX)));
        const h = Math.max(cur.orig.minimized ? 1 : cur.minH, Math.min(20, Math.round(cur.orig.h + dy / stepY)));
        next = { ...cur.orig, w, h, minimized: cur.orig.minimized && h === cur.orig.h };
      }
      const vis = items.filter((i) => !i.hidden).map((i) => (i.i === next.i ? toBox(next) : toBox(i)));
      setCandidate(applyBoxes(items.map((i) => (i.i === next.i ? next : i)), compact(vis, next.i)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setCandidate((c) => {
        if (c) {
          const vis = c.filter((i) => !i.hidden).map(toBox);
          onChange(applyBoxes(c, compact(vis)));
        }
        return null;
      });
      opRef.current = null;
      setOp(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Keyboard move/resize for accessibility: arrows move, shift+arrows resize (in edit mode)
  const onKey = useCallback((it: LayoutItem) => (e: React.KeyboardEvent) => {
    if (!canEdit || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || (e.target as HTMLElement).closest('[data-no-drag]')) return;
    e.preventDefault();
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key as 'ArrowLeft']!;
    const ms = minSizes(it.type);
    const next = e.shiftKey
      ? { ...it, w: Math.max(ms.w, Math.min(12 - it.x, it.w + d[0])), h: Math.max(ms.h, Math.min(20, it.h + d[1])) }
      : { ...it, x: Math.max(0, Math.min(12 - it.w, it.x + d[0])), y: Math.max(0, it.y + d[1]) };
    const vis = items.filter((i) => !i.hidden).map((i) => (i.i === it.i ? toBox(next) : toBox(i)));
    onChange(applyBoxes(items.map((i) => (i.i === it.i ? next : i)), compact(vis, it.i)));
  }, [items, canEdit]);

  const dragging = op?.kind === 'drag' ? op.id : null;
  const target = candidate?.find((c) => c.i === op?.id);
  return (
    <div ref={ref} className={cn('relative grid', canEdit && 'dot-grid rounded-lg')} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: rowHeight, gap }}>
      {display.filter((i) => !i.hidden).map((it) => {
        const isDrag = dragging === it.i;
        const place = isDrag ? op!.orig : it;  // dragged item stays in its origin cell and follows the pointer by transform
        return (
          <div key={it.i} tabIndex={canEdit ? 0 : -1} onKeyDown={onKey(it)} aria-label={canEdit ? `Widget ${it.type}. Arrow keys move, Shift+arrows resize.` : undefined}
            className={cn('fv-grid-item relative min-w-0', isDrag && 'is-dragging')}
            style={{ gridColumn: `${place.x + 1} / span ${place.w}`, gridRow: `${place.y + 1} / span ${effH(place)}`, transform: isDrag ? `translate(${delta.dx}px, ${delta.dy}px)` : undefined }}>
            {renderItem(it, { dragHandleProps: canEdit ? { onPointerDown: start('drag', it), style: { cursor: isDrag ? 'grabbing' : 'grab', touchAction: 'none' } } : {}, isDragging: isDrag })}
            {canEdit && <div className="fv-resize" data-resize onPointerDown={start('resize', it)} style={{ touchAction: 'none' }} title="Drag to resize" />}
          </div>
        );
      })}
      {op?.kind === 'drag' && target && <div className="fv-placeholder pointer-events-none" style={{ gridColumn: `${target.x + 1} / span ${target.w}`, gridRow: `${target.y + 1} / span ${effH(target)}` }} />}
    </div>
  );
}
