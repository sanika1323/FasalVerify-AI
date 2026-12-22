import React, { useMemo, useRef, useState } from 'react';
import {
  LuEye, LuEyeOff, LuGripVertical, LuEllipsisVertical, LuFocus, LuPencil, LuTrash2, LuArrowUp, LuArrowDown, LuInfo, LuLayers, LuCheck,
  LuMapPin, LuCalendarDays, LuUsers, LuDatabase, LuSquareDashed, LuActivity, LuPlus, LuArrowRight, LuFolderKanban, LuGlobe, LuCompass,
  LuSatellite, LuMap, LuMountain, LuClock, LuTriangleAlert,
} from 'react-icons/lu';
import { cn, navigate, timeAgo, useQuery } from '../lib/core';
import { MenuItem, MenuSep, Popover, Spinner, toast } from '../components/ui';
import { geoMessage, getArea, listKey, loadList, rememberPlace, setActive, type PlaceHit, type Workspace } from '../earth/data';
import { PlaceSearch } from '../earth/parts';
import { CreateWorkspaceDialog } from '../pages/Workspaces';
import { addAreaLayer, gis, moveLayer, openWidget, removeLayer, scheduleSave, updateLayer, type BasemapId, type OverlayLayer } from './store';
import { BASEMAPS, mapHandle } from './map';
import { WIDGET, type WidgetDef } from './registry';

export function useWorkspaces() {
  return useQuery<{ items: Workspace[] }>(listKey(), () => loadList(), { staleMs: 10000 });
}

const Section = ({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <section className={cn('px-3.5 py-3', className)}>
    <div className="mb-2 flex items-center justify-between"><h3 className="text-[11px] font-semibold uppercase tracking-[.12em] text-muted">{title}</h3>{action}</div>
    {children}
  </section>
);

const Stat = ({ icon: I, label, value, hint }: { icon: any; label: string; value: React.ReactNode; hint?: string }) => (
  <div className="rounded-lg bg-surface-2 px-2.5 py-2 ring-1 ring-line" title={hint}>
    <div className="flex items-center gap-1.5 text-[11px] text-muted"><I className="h-3.5 w-3.5" />{label}</div>
    <div className="mt-0.5 text-[16px] font-semibold tabular-nums text-fg">{value}</div>
  </div>
);

const canvasSize = () => { const el = document.querySelector('[data-gis-canvas]') as HTMLElement | null; return { w: el?.clientWidth || 1200, h: el?.clientHeight || 800 }; };
export const openByType = (type: string) => { const d = WIDGET[type]; if (d) openWidget(type, d.size, canvasSize()); };

// ================================================================== Overview
export function OverviewWidget({ ws }: { ws: Workspace | null }) {
  const camera = gis.use((s) => s.camera);
  const basemap = gis.use((s) => s.basemap);
  const layers = gis.use((s) => s.layers);
  const jobs = gis.use((s) => s.jobs);
  const info = gis.use((s) => s.layerInfo['workspace-boundary']);
  const open = gis.use((s) => s.widgets.length);
  const [creating, setCreating] = useState(false);
  const map = mapHandle.use((s) => s.map);
  const cov = ws?.coverage;
  return (
    <div className="divide-y divide-line">
      {ws ? (
        <Section title="Active workspace">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo/10 text-indigo"><LuFolderKanban className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] font-semibold text-fg" title={ws.name}>{ws.name}</div>
              <div className="text-[12px] text-muted">{ws.my_role_label} · updated {timeAgo(ws.updated_at)}</div>
            </div>
          </div>
          {ws.description && <p className="mt-2 line-clamp-3 text-[12.5px] leading-[18px] text-fg-2">{ws.description}</p>}
          <dl className="mt-2.5 space-y-1.5 text-[12.5px]">
            <div className="flex gap-2"><LuMapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo" /><dd className="text-fg-2">{[cov?.districts.join(', '), cov?.states.join(', '), cov?.countries.join(', ')].filter(Boolean).join(' · ') || ws.geographies.map((g) => g.name).join(', ') || 'No geography yet'}</dd></div>
            <div className="flex gap-2"><LuCalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo" /><dd className="text-fg-2">{[ws.season_label, ws.season_year].filter(Boolean).join(' ') || 'Season not set'}{ws.period_start && ws.period_end ? <span className="text-muted"> · {ws.period_start} → {ws.period_end}</span> : null}</dd></div>
          </dl>
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            <Stat icon={LuMapPin} label="Areas" value={ws.geographies.length} />
            <Stat icon={LuUsers} label="Members" value={ws.member_count} />
            <Stat icon={LuDatabase} label="Datasets" value={ws.dataset_count ?? 0} hint="Uploads arrive in a later milestone" />
            <Stat icon={LuSquareDashed} label="AOIs" value={0} hint="Drawing AOIs arrives in a later milestone" />
          </div>
          <div className="mt-3 flex gap-1.5">
            <button disabled={!info?.bbox || !map} onClick={() => info?.bbox && map?.fitBounds(info.bbox)} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo text-[12.5px] font-semibold text-white transition hover:bg-indigo-2 disabled:opacity-50"><LuFocus className="h-3.5 w-3.5" />Zoom to workspace</button>
            <button onClick={() => navigate('/workspaces')} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium text-fg-2 ring-1 ring-line transition hover:bg-surface-2">Manage</button>
          </div>
        </Section>
      ) : (
        <Section title="Workspace">
          <div className="rounded-xl border border-dashed border-line-strong p-4 text-center">
            <LuFolderKanban className="mx-auto h-6 w-6 text-indigo" />
            <div className="mt-2 text-[13.5px] font-semibold text-fg">No workspace open</div>
            <p className="mt-1 text-[12px] leading-snug text-muted">Open a workspace from the selector at the top, or create one to define your region.</p>
            <button onClick={() => setCreating(true)} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo px-3 text-[12.5px] font-semibold text-white hover:bg-indigo-2"><LuPlus className="h-3.5 w-3.5" />Create workspace</button>
          </div>
        </Section>
      )}
      <Section title="Map view">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-muted">Basemap</dt><dd className="text-right font-medium text-fg">{BASEMAPS[basemap].name}</dd>
          <dt className="text-muted">Centre</dt><dd className="text-right font-mono text-[11.5px] text-fg">{camera ? `${camera.lat.toFixed(4)}, ${camera.lon.toFixed(4)}` : '—'}</dd>
          <dt className="text-muted">Zoom</dt><dd className="text-right tabular-nums text-fg">{camera ? camera.zoom.toFixed(1) : '—'}</dd>
          <dt className="text-muted">Visible overlays</dt><dd className="text-right tabular-nums text-fg">{layers.filter((l) => l.visible).length} of {layers.length}</dd>
        </dl>
        <button onClick={() => openByType('layer-manager')} className="mt-2.5 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-indigo transition hover:bg-indigo/5">Open Layer Manager<LuArrowRight className="h-3.5 w-3.5" /></button>
      </Section>
      <Section title="Session">
        <div className="grid grid-cols-2 gap-1.5">
          <Stat icon={LuActivity} label="Processing jobs" value={jobs.filter((j) => j.status === 'running' || j.status === 'queued').length} />
          <Stat icon={LuLayers} label="Open widgets" value={open} />
        </div>
      </Section>
      <CreateWorkspaceDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

// ================================================================== Workspaces
export function WorkspacesWidget({ ws }: { ws: Workspace | null }) {
  const q = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState('');
  const items = (q.data?.items || []).filter((w) => w.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1.5 border-b border-line p-2.5">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter workspaces" aria-label="Filter workspaces"
          className="h-8 min-w-0 flex-1 rounded-lg bg-surface-2 px-2.5 text-[12.5px] outline-none ring-1 ring-line focus:ring-2 focus:ring-indigo/40" />
        <button onClick={() => setCreating(true)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo px-2.5 text-[12px] font-semibold text-white hover:bg-indigo-2"><LuPlus className="h-3.5 w-3.5" />New</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {q.loading ? <div className="grid place-items-center py-8"><Spinner className="h-4 w-4" /></div>
          : q.error ? <p className="p-3 text-[12.5px] text-critical">Could not load workspaces. <button className="underline" onClick={() => q.refetch()}>Retry</button></p>
          : !items.length ? <p className="p-4 text-center text-[12.5px] text-muted">{filter ? 'No workspace matches.' : 'You have no active workspaces yet.'}</p>
          : items.map((w) => {
            const on = w.id === ws?.id;
            return (
              <button key={w.id} onClick={() => !on && setActive(w.id)} aria-current={on || undefined}
                className={cn('flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition', on ? 'bg-indigo/[0.07] ring-1 ring-indigo/25' : 'hover:bg-surface-2')}>
                <span className={cn('mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md', on ? 'bg-indigo text-white' : 'bg-surface-2 text-muted ring-1 ring-line')}><LuFolderKanban className="h-3.5 w-3.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-fg">{w.name}</span>
                  <span className="block truncate text-[11.5px] text-muted">{w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.geographies.map((g) => g.name).join(', ')} · {[w.season_label, w.season_year].filter(Boolean).join(' ') || 'No season'}</span>
                </span>
                {on && <LuCheck className="mt-1 h-4 w-4 text-indigo" />}
              </button>);
          })}
      </div>
      <button onClick={() => navigate('/workspaces')} className="flex items-center justify-between border-t border-line px-3.5 py-2.5 text-[12.5px] font-medium text-indigo hover:bg-surface-2">All workspaces, drafts and archive<LuArrowRight className="h-3.5 w-3.5" /></button>
      <CreateWorkspaceDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

// ================================================================== Layer Manager
const SWATCHES = ['#F4C542', '#E8833A', '#E25C5C', '#C35BB3', '#4FA3D9', '#2BB0A0', '#7BC96F', '#FFFFFF'];
const BASEMAP_ICON: Record<BasemapId, any> = { satellite: LuSatellite, streets: LuMap, terrain: LuMountain };
const kindLabel = (l: OverlayLayer) => (l.kind === 'labels' ? 'Raster tiles' : l.kind === 'workspace' ? 'Vector · workspace boundary' : 'Vector · administrative boundary');

export function LayerManagerWidget() {
  const layers = gis.use((s) => s.layers);
  const info = gis.use((s) => s.layerInfo);
  const selected = gis.use((s) => s.selectedLayer);
  const basemap = gis.use((s) => s.basemap);
  const map = mapHandle.use((s) => s.map);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const select = (id: string | null) => gis.set({ selectedLayer: id });
  const zoomTo = (l: OverlayLayer) => {
    const b = info[l.id]?.bbox;
    if (b && map) { map.fitBounds(b); select(l.id); } else toast('info', 'Nothing to zoom to', l.kind === 'labels' ? 'Place names cover the whole world.' : 'This layer has no geometry yet.');
  };

  // Pointer-based reordering by the grip handle.
  function onGrip(e: React.PointerEvent, id: string) {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-layer-row]') || [])].map((r) => r.getBoundingClientRect());
    const idx = (y: number) => { let i = rows.findIndex((r) => y < r.top + r.height / 2); return i < 0 ? rows.length : i; };
    setDrag({ id, over: idx(e.clientY) });
    const move = (ev: PointerEvent) => setDrag({ id, over: idx(ev.clientY) });
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      const from = gis.get().layers.findIndex((l) => l.id === id);
      let to = idx(ev.clientY); if (to > from) to -= 1;
      if (to !== from) moveLayer(id, to);
      setDrag(null);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }

  return (
    <div className="pb-2">
      <Section title={`Overlays · ${layers.length}`} action={<span className="text-[11px] text-faint">Top draws above</span>}>
        <ol ref={listRef} className="relative space-y-1" aria-label="Map layers, top to bottom">
          {layers.map((l, i) => (
            <React.Fragment key={l.id}>
              {drag && drag.over === i && drag.id !== l.id && <li aria-hidden className="h-0.5 rounded bg-indigo" />}
              <LayerRow l={l} i={i} n={layers.length} info={info[l.id]} selected={selected === l.id} dragging={drag?.id === l.id}
                onSelect={() => select(selected === l.id ? null : l.id)} onZoom={() => zoomTo(l)} onGrip={(e) => onGrip(e, l.id)} />
            </React.Fragment>
          ))}
          {drag && drag.over === layers.length && <li aria-hidden className="h-0.5 rounded bg-indigo" />}
        </ol>
        <button onClick={() => openByType('location-search')} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong py-2 text-[12px] font-medium text-muted transition hover:border-indigo/50 hover:text-indigo"><LuPlus className="h-3.5 w-3.5" />Add a boundary from Location Search</button>
      </Section>
      <Section title="Basemap" className="border-t border-line">
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Basemap">
          {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => {
            const I = BASEMAP_ICON[id];
            return (
              <button key={id} role="radio" aria-checked={basemap === id} onClick={() => { gis.set({ basemap: id }); scheduleSave(); }}
                className={cn('group overflow-hidden rounded-lg text-left transition', basemap === id ? 'ring-2 ring-indigo' : 'ring-1 ring-line hover:ring-indigo/40')}>
                <div className={cn('fv-basemap-thumb relative h-12', `fv-thumb-${id}`)}><I className="absolute bottom-1 right-1 h-3.5 w-3.5 text-white drop-shadow" /></div>
                <div className={cn('px-1.5 py-1 text-[11.5px] font-medium', basemap === id ? 'text-indigo' : 'text-fg-2')}>{BASEMAPS[id].name}</div>
              </button>);
          })}
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-faint">{BASEMAPS[basemap].description}</p>
      </Section>
    </div>
  );
}

function LayerRow({ l, i, n, info, selected, dragging, onSelect, onZoom, onGrip }: {
  l: OverlayLayer; i: number; n: number; info?: { status: string; bbox?: number[] | null; features?: number; message?: string; source?: string };
  selected: boolean; dragging: boolean; onSelect: () => void; onZoom: () => void; onGrip: (e: React.PointerEvent) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(l.name);
  const commit = () => { const v = name.trim(); if (v && v !== l.name) updateLayer(l.id, { name: v.slice(0, 80) }); else setName(l.name); setRenaming(false); };
  const status = info?.status || 'loading';
  return (
    <li data-layer-row className={cn('rounded-lg ring-1 transition', selected ? 'bg-indigo/[0.05] ring-indigo/35' : 'ring-line hover:ring-line-strong', dragging && 'opacity-50')}>
      <div className="flex items-center gap-1.5 py-1.5 pl-1 pr-1">
        <button onPointerDown={onGrip} onKeyDown={(e) => { if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); moveLayer(l.id, i - 1); } if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); moveLayer(l.id, i + 1); } }}
          aria-label={`Reorder ${l.name} (drag, or Alt+arrow keys)`} className="grid h-7 w-5 cursor-grab touch-none place-items-center rounded text-faint hover:text-fg active:cursor-grabbing"><LuGripVertical className="h-3.5 w-3.5" /></button>
        {l.kind === 'labels'
          ? <span className="h-4 w-4 shrink-0 rounded bg-[repeating-linear-gradient(135deg,#9AA19C_0_2px,transparent_2px_4px)] ring-1 ring-line" title="Raster" />
          : <span className="h-4 w-4 shrink-0 rounded ring-2 ring-inset" style={{ background: `${l.color}33`, boxShadow: `inset 0 0 0 2px ${l.color}` }} title="Outline colour" />}
        {renaming
          ? <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setName(l.name); setRenaming(false); } }}
            aria-label="Layer name" className="h-7 min-w-0 flex-1 rounded bg-surface px-1.5 text-[12.5px] outline-none ring-2 ring-indigo/50" />
          : <button onClick={onSelect} onDoubleClick={() => setRenaming(true)} className="min-w-0 flex-1 text-left" title="Click to select · double-click to rename">
            <span className={cn('block truncate text-[12.5px] font-medium', l.visible ? 'text-fg' : 'text-faint')}>{l.name}</span>
            <span className="flex items-center gap-1 truncate text-[10.5px] text-faint">
              {status === 'loading' && <Spinner className="h-2.5 w-2.5" />}{status === 'error' && <LuTriangleAlert className="h-2.5 w-2.5 text-critical" />}
              {status === 'empty' ? (l.kind === 'workspace' ? 'No workspace geometry' : 'No geometry') : status === 'error' ? 'Could not load' : kindLabel(l)}
            </span>
          </button>}
        <button onClick={() => updateLayer(l.id, { visible: !l.visible })} aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} aria-pressed={l.visible}
          className={cn('grid h-7 w-7 place-items-center rounded-md transition hover:bg-surface-2', l.visible ? 'text-fg-2' : 'text-faint')}>{l.visible ? <LuEye className="h-4 w-4" /> : <LuEyeOff className="h-4 w-4" />}</button>
        <Popover className="w-52" trigger={({ toggle, ref }) => <button ref={ref} onClick={toggle} aria-label={`More actions for ${l.name}`} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"><LuEllipsisVertical className="h-4 w-4" /></button>}>
          {(close) => <>
            <MenuItem icon={LuFocus} disabled={l.kind === 'labels' || !info?.bbox} onClick={() => { close(); onZoom(); }}>Zoom to layer</MenuItem>
            <MenuItem icon={LuPencil} onClick={() => { close(); setRenaming(true); }}>Rename</MenuItem>
            <MenuItem icon={LuInfo} onClick={() => { close(); if (!selected) onSelect(); }}>Layer information</MenuItem>
            <MenuItem icon={LuArrowUp} disabled={i === 0} onClick={() => { close(); moveLayer(l.id, i - 1); }}>Move up</MenuItem>
            <MenuItem icon={LuArrowDown} disabled={i === n - 1} onClick={() => { close(); moveLayer(l.id, i + 1); }}>Move down</MenuItem>
            {l.kind !== 'labels' && <><MenuSep /><div className="px-2 pb-1 pt-0.5 text-[11px] text-muted">Outline colour</div>
              <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">{SWATCHES.map((c) => <button key={c} onClick={() => updateLayer(l.id, { color: c })} aria-label={`Colour ${c}`}
                className={cn('h-5 w-5 rounded-full ring-1 ring-black/10 transition hover:scale-110', l.color === c && 'ring-2 ring-indigo ring-offset-1')} style={{ background: c }} />)}</div></>}
            <MenuSep />
            <MenuItem icon={LuTrash2} danger disabled={l.kind !== 'area'} onClick={() => { close(); removeLayer(l.id); toast('success', 'Layer removed', l.name); }}>Remove layer</MenuItem>
            {l.kind !== 'area' && <div className="px-2 pb-1 text-[10.5px] leading-snug text-faint">Built-in layers can be hidden, not removed.</div>}
          </>}
        </Popover>
      </div>
      {selected && (
        <div className="space-y-2 border-t border-line px-2.5 pb-2.5 pt-2">
          <label className="flex items-center gap-2 text-[11.5px] text-muted">
            <span className="w-12">Opacity</span>
            <input type="range" min={0} max={100} value={Math.round(l.opacity * 100)} onChange={(e) => updateLayer(l.id, { opacity: Number(e.target.value) / 100 })} aria-label={`Opacity of ${l.name}`} className="fv-range flex-1" />
            <span className="w-9 text-right tabular-nums text-fg-2">{Math.round(l.opacity * 100)}%</span>
          </label>
          <dl className="grid grid-cols-[86px_1fr] gap-x-2 gap-y-1 rounded-md bg-surface-2 p-2 text-[11px] ring-1 ring-line">
            <dt className="text-muted">Type</dt><dd className="text-fg-2">{l.kind === 'labels' ? 'Raster tiles (PNG)' : 'Vector (GeoJSON)'}</dd>
            <dt className="text-muted">CRS</dt><dd className="text-fg-2">{l.kind === 'labels' ? 'EPSG:3857 (Web Mercator)' : 'EPSG:4326 (WGS 84)'}</dd>
            {l.kind !== 'labels' && <><dt className="text-muted">Features</dt><dd className="tabular-nums text-fg-2">{info?.features ?? '—'}</dd></>}
            {info?.bbox && <><dt className="text-muted">Extent</dt><dd className="font-mono text-[10.5px] text-fg-2">{info.bbox.map((v) => v.toFixed(3)).join(', ')}</dd></>}
            <dt className="text-muted">Source</dt><dd className="text-fg-2">{l.kind === 'labels' ? 'Esri reference layer (OpenStreetMap and others)' : info?.source || 'OpenStreetMap boundaries'}</dd>
            {info?.message && <><dt className="text-muted">Status</dt><dd className="text-critical">{info.message}</dd></>}
          </dl>
        </div>
      )}
    </li>
  );
}

// ================================================================== Location Search
export function LocationSearchWidget() {
  const map = mapHandle.use((s) => s.map);
  const [last, setLast] = useState<PlaceHit | null>(null);
  const [busy, setBusy] = useState(false);
  async function pick(p: PlaceHit) {
    setLast(p); rememberPlace(p);
    if (p.bbox && map) map.fitBounds(p.bbox, { maxZoom: p.level === 'coordinate' ? 13 : 14 });
    else if (p.center && map) map.flyTo({ lon: p.center.lon, lat: p.center.lat, zoom: 12 });
    if (!p.has_boundary) return;
    setBusy(true);
    try { const a = await getArea(p.id); addAreaLayer({ id: a.id, name: a.name }); }
    catch (e) { toast('error', 'Boundary not available', geoMessage(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-3 p-3.5">
      <PlaceSearch compact onPick={pick} placeholder="Country, state, district, village or lat, lon" />
      {last ? (
        <div className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
          <div className="flex items-start gap-2">
            <LuMapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-semibold text-fg">{last.name}</div>
              <div className="truncate text-[11.5px] text-muted">{last.level_label}{last.parents_text ? ` · ${last.parents_text}` : ''}</div>
            </div>
            {busy && <Spinner className="h-4 w-4" />}
          </div>
          {last.center && <div className="mt-2 font-mono text-[11px] text-fg-2">{last.center.lat.toFixed(5)}, {last.center.lon.toFixed(5)}</div>}
          <p className="mt-2 text-[11.5px] leading-snug text-muted">{last.has_boundary ? 'Its boundary was added as a layer in the Layer Manager.' : 'This result has no boundary, so the map only moved there.'}</p>
          {last.has_boundary && <button onClick={() => openByType('layer-manager')} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-indigo hover:underline">Open Layer Manager<LuArrowRight className="h-3 w-3" /></button>}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line-strong p-4 text-center">
          <LuGlobe className="mx-auto h-6 w-6 text-indigo/70" />
          <p className="mt-2 text-[12.5px] text-muted">Search any place. Boundaries come from OpenStreetMap and are added to the map as layers you can style, hide or remove.</p>
        </div>
      )}
    </div>
  );
}

// ================================================================== Coming soon
export function SoonWidget({ def }: { def: WidgetDef }) {
  const I = def.icon;
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo/10 text-indigo"><I className="h-5 w-5" /></span>
        <div>
          <div className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted ring-1 ring-line"><LuClock className="h-3 w-3" />Planned for a later milestone</div>
          <p className="mt-1.5 text-[13px] leading-snug text-fg-2">{def.description}</p>
        </div>
      </div>
      <h3 className="mt-4 text-[11px] font-semibold uppercase tracking-[.12em] text-muted">What it will do</h3>
      <ul className="mt-2 space-y-2">{(def.plan || []).map((p, i) => <li key={i} className="flex gap-2 text-[12.5px] leading-snug text-fg-2"><span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-indigo/10 text-[9.5px] font-bold text-indigo">{i + 1}</span>{p}</li>)}</ul>
      <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2 text-[11.5px] leading-snug text-muted ring-1 ring-line">This widget is not connected to any data yet, so it shows nothing rather than sample or simulated values.</p>
    </div>
  );
}

export function WidgetBody({ type, ws }: { type: string; ws: Workspace | null }) {
  const def = WIDGET[type];
  if (!def) return <p className="p-4 text-[12.5px] text-muted">This widget is no longer available.</p>;
  switch (type) {
    case 'overview': return <OverviewWidget ws={ws} />;
    case 'workspaces': return <WorkspacesWidget ws={ws} />;
    case 'layer-manager': return <LayerManagerWidget />;
    case 'location-search': return <LocationSearchWidget />;
    default: return <SoonWidget def={def} />;
  }
}
