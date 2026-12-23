// One workspace. One map. One workflow widget.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuChevronDown, LuCheck, LuPlus, LuFolderOpen, LuGlobe, LuLayoutDashboard, LuSettings, LuUsers, LuActivity, LuLoader, LuPlus as LuZoomIn, LuMinus,
  LuCompass, LuFocus, LuExpand, LuShrink, LuLayers, LuSatellite, LuMap, LuMountain, LuEye, LuEyeOff, LuGripHorizontal, LuMinimize2, LuMaximize2,
  LuTriangleAlert, LuX, LuMapPin, LuUpload, LuCircleCheck, LuRuler, LuSpline, LuImageDown, LuInfo, LuMousePointerClick, LuBriefcase,
  LuSun, LuMoon, LuScanSearch, LuSparkles, LuShapes, LuMapPinned, LuNavigation2, LuListFilter, LuGripVertical, LuDroplet, LuArrowUp, LuArrowDown,
  LuSearch, LuSquareDashedMousePointer, LuDownload, LuCrosshair,
} from 'react-icons/lu';
import { api, cn, navigate, useQuery } from '../lib/core';
import { plat } from '../platform/store';
import { OUTCOME_COLORS, OUTCOME_LABEL, colorFor } from '../platform/ui';
import { resolvedTheme, useCan } from '../lib/app';
import { Kbd, MenuItem, MenuSep, Popover, Spinner, toast } from '../components/ui';
import { LogoMark, Notifications, ProfileMenu, ThemeSettings } from '../shell/AppShell';
import { earth, getArea, listKey, loadList, setActive, type Workspace } from '../earth/data';
import { BASEMAPS, GisMap, loadMaplibre, mapHandle, type BasemapId, type Overlay } from './map';
import { AoiDraw, Measure } from './draw';
import { STEPS, byOrder, go, loadWs, moveLayer, setLayer, ws, type Stage } from './store';
import { useAois, useDatasets, useJob, useJobs } from './workflow/shared';
import { WorkspaceStep } from './workflow/WorkspaceStep';
import { DataUploadWidget, PrepareStep, useUploader } from './workflow/DataStep';
import { AOISelectionWidget } from './workflow/AoiStep';
import { DatasetConfigurationWidget } from './workflow/ConfigureStep';
import { ProcessingResultsWidget, ProcessingWidget } from './workflow/ProcessStep';
import type { Dataset, Job } from './api';

const LEFT_PAD = { top: 90, bottom: 90, left: 520, right: 90 };

export default function GeospatialWorkspace() {
  const activeId = earth.use((s) => s.activeId);
  const pid = plat.use((s) => s.projectId);
  const list = useQuery<{ items: Workspace[] }>(listKey(), () => loadList(), { staleMs: 10000 });
  const items = list.data?.items || [];
  const w = items.find((x) => x.id === activeId) || null;
  const wid = list.data ? w?.id ?? null : undefined;
  useEffect(() => { if (wid !== undefined) loadWs(wid); }, [wid, pid]);

  const rootRef = useRef<HTMLDivElement>(null);
  const [fs, setFs] = useState(false);
  useEffect(() => { const f = () => setFs(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : rootRef.current?.requestFullscreen?.())?.catch?.(() => {});

  return (
    <div ref={rootRef} className="fv-geo flex h-full flex-col overflow-hidden bg-bg text-fg">
      <Canvas w={w} items={items} loading={!list.data} fs={fs} toggleFs={toggleFs} hasProject={!!pid} />
    </div>
  );
}

// ================================================================== top bar
function TopBar({ w, items, loading }: { w: Workspace | null; items: Workspace[]; loading: boolean }) {
  const can = useCan();
  const place = w ? [w.study_region, w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.coverage?.countries.join(', ')].filter(Boolean).join(' · ') : '';
  return (
    <header className="fv-geo-top relative z-[30] flex h-[56px] shrink-0 items-center gap-3 px-3 sm:px-4">
      <button onClick={() => (w ? go('prepare') : go('workspace'))} className="flex shrink-0 items-center gap-2.5" aria-label="FasalVerify AI">
        <span className="fv-logo-tile grid h-9 w-9 place-items-center rounded-xl bg-white"><LogoMark className="h-7 w-7" /></span>
        <span className="hidden leading-none md:block"><span className="fv-wordmark block text-[16px] text-fg">FasalVerify <span className="text-indigo">AI</span></span><span className="mt-1 block text-[8.5px] font-semibold uppercase tracking-[.26em] text-muted">Agricultural Intelligence</span></span>
      </button>
      <span className="hidden h-7 w-px bg-line sm:block" />
      <Popover align="start" className="w-[340px] p-1.5" trigger={({ toggle, ref, open }) => (
        <button ref={ref} onClick={toggle} aria-label="Workspace" aria-expanded={open} className={cn('flex h-10 min-w-0 max-w-[380px] items-center gap-2.5 rounded-xl px-2.5 text-left transition hover:bg-surface-2', open && 'bg-surface-2')}>
          <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg', w ? 'bg-indigo/10 text-indigo' : 'bg-surface-2 text-muted ring-1 ring-line')}><LuGlobe className="h-4 w-4" /></span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold leading-tight text-fg">{loading ? 'Loading…' : w?.name || 'No workspace open'}</span>
            <span className="block truncate text-[12px] leading-tight text-muted">{w ? place || 'Workspace' : 'Create or open a workspace'}</span>
          </span>
          <LuChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>)}>
        {(close) => <>
          <div className="px-2 pb-1 pt-1 text-[11.5px] font-semibold uppercase tracking-[.14em] text-muted">Switch workspace</div>
          <div className="max-h-[300px] overflow-y-auto">
            {!items.length && <p className="px-2 py-3 text-[13.5px] text-muted">No workspaces yet.</p>}
            {items.map((x) => (
              <button key={x.id} onClick={() => { close(); if (x.id !== w?.id) setActive(x.id); }} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2', x.id === w?.id && 'bg-indigo/[0.06]')}>
                <LuGlobe className={cn('h-4 w-4 shrink-0', x.id === w?.id ? 'text-indigo' : 'text-muted')} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{x.name}</span><span className="block truncate text-[12px] text-muted">{x.study_region || x.coverage?.districts.join(', ') || x.coverage?.states.join(', ')}</span></span>
                {x.id === w?.id && <LuCheck className="h-4 w-4 text-indigo" />}
              </button>))}
          </div>
          <MenuSep />
          <MenuItem icon={LuPlus} onClick={() => { close(); setActive(null); }}>New workspace</MenuItem>
          <MenuItem icon={LuLayoutDashboard} onClick={() => { close(); navigate('/workspaces'); }}>Manage workspaces</MenuItem>
        </>}
      </Popover>
      <div className="flex-1" />
      <JobIndicator w={w} />
      <Notifications />
      <ThemeSettings />
      <Popover className="w-56" trigger={({ toggle, ref }) => <button ref={ref} onClick={toggle} aria-label="More" className="hidden h-9 items-center rounded-full px-2.5 text-[13.5px] font-medium text-fg-2 ring-1 ring-line transition hover:bg-surface-2 sm:flex">More<LuChevronDown className="ml-1 h-3.5 w-3.5" /></button>}>
        {(close) => <>
          <MenuItem icon={LuGlobe} onClick={() => { close(); navigate('/earth'); }}>3D Earth view</MenuItem>
          <MenuItem icon={LuLayoutDashboard} onClick={() => { close(); navigate('/workspaces'); }}>Manage workspaces</MenuItem>
          {can('users.view') && <MenuItem icon={LuUsers} onClick={() => { close(); navigate('/admin/users'); }}>Administration</MenuItem>}
          <MenuItem icon={LuSettings} onClick={() => { close(); navigate('/settings'); }}>Settings</MenuItem>
        </>}
      </Popover>
      <ProfileMenu />
    </header>
  );
}

function JobIndicator({ w }: { w: Workspace | null }) {
  const jobs = useJobs(w?.id || null);
  const latest = jobs.data?.items[0];
  const running = latest && (latest.status === 'running' || latest.status === 'queued');
  const { job } = useJob(running ? latest!.id : null);
  const j = job || latest;
  if (!w) return null;
  return (
    <button onClick={() => { if (j) { ws.set({ jobId: j.id }); go(j.status === 'succeeded' ? 'results' : 'process'); } }} disabled={!j}
      className={cn('hidden h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 transition md:flex', running ? 'text-indigo ring-indigo/30 bg-indigo/[0.06]' : 'text-muted ring-line hover:bg-surface-2')}
      title={j ? `Latest processing: ${j.status}` : 'No processing has run in this workspace'}>
      {running ? <LuLoader className="h-3.5 w-3.5 animate-spin" /> : j?.status === 'succeeded' ? <LuCircleCheck className="h-3.5 w-3.5 text-success" /> : <LuActivity className="h-3.5 w-3.5" />}
      {running ? `Processing ${Math.round(j!.progress)}%` : j ? (j.status === 'succeeded' ? 'Last run complete' : `Last run ${j.status}`) : 'No processing yet'}
    </button>
  );
}

// ================================================================== canvas
function Canvas({ w, items, loading, fs, toggleFs, hasProject }: { w: Workspace | null; items: Workspace[]; loading: boolean; fs: boolean; toggleFs: () => void; hasProject: boolean }) {
  const holder = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [draw, setDraw] = useState<AoiDraw | null>(null);
  const [measure, setMeasure] = useState<Measure | null>(null);
  const [ident, setIdent] = useState<{ x: number; y: number; items: { layer: string; title: string; properties: any }[] } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; title: string; properties: any } | null>(null);
  const [selCount, setSelCount] = useState(0);
  const theme = resolvedTheme.use((s) => s.mode);
  const status = mapHandle.use((s) => s.status);
  const map = mapHandle.use((s) => s.map);
  const stage = ws.use((s) => s.stage);
  const basemap = ws.use((s) => s.basemap);
  const mapError = ws.use((s) => s.mapError);
  const uploader = useUploader(w?.id || '');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    let dead = false;
    loadMaplibre().then((ml) => {
      if (dead || !holder.current || mapHandle.get().map) return;
      const s = ws.get();
      const m = new GisMap(ml, holder.current, { basemap: s.basemap, camera: s.camera, events: {
        onMove: (c) => ws.set({ camera: c }), onCursor: (p) => ws.set({ cursor: p }), onTileError: (msg) => ws.set({ mapError: msg }) } });
      mapHandle.set({ map: m, status: 'ready' });
      m.whenReady().then(() => {
        if (dead) return;
        const d = new AoiDraw(m); setDraw(d); setMeasure(new Measure(m));
        m.map.on('click', (e: any) => {
          const s = ws.get();
          if (!s.identify || s.measure !== 'off' || d.state.mode !== 'idle') { setIdent(null); return; }
          const add = !!e.originalEvent?.shiftKey;
          setSelCount(m.selectAt(e.point, add));
          const found = m.identify(e.point);
          setIdent(found.length && !add ? { x: e.point.x, y: e.point.y, items: found } : null);
        });
        let raf = 0;
        m.map.on('mousemove', (e: any) => {
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => {
            const s = ws.get();
            if (!s.identify || s.measure !== 'off' || d.state.mode !== 'idle') { m.hoverAt(null); setHover(null); return; }
            const f = m.hoverAt(e.point);
            setHover(f ? { x: e.point.x, y: e.point.y, title: f.title, properties: f.properties } : null);
          });
        });
        m.map.getCanvas().addEventListener('mouseleave', () => { m.hoverAt(null); setHover(null); });
        m.map.on('movestart', () => { setIdent(null); setHover(null); });
      });
    }).catch(() => !dead && mapHandle.set({ status: 'missing' }));
    const ro = new ResizeObserver(() => mapHandle.get().map?.resize());
    if (area.current) ro.observe(area.current);
    return () => { dead = true; ro.disconnect(); };
  }, []);
  useEffect(() => () => { mapHandle.get().map?.destroy(); mapHandle.set({ map: null, status: 'loading' }); }, []);
  useEffect(() => { map?.setBasemap(basemap); }, [map, basemap]);
  // Theme-aware map: background behind tiles follows the theme; the street/light/dark maps follow it too.
  useEffect(() => {
    map?.applyTheme();
    const b = ws.get().basemap;
    if (theme === 'dark' && (b === 'streets' || b === 'light')) ws.set({ basemap: 'dark' });
    if (theme === 'light' && b === 'dark') ws.set({ basemap: 'light' });
  }, [map, theme]);

  // Go to the project when it opens: saved camera, else the extent of its data, else the workspace extent or focus.
  const done = useRef<string | null>(null);
  const dsAll = useDatasets(w?.id || null);
  useEffect(() => {
    if (!map || !w || !dsAll.data || done.current === w.id) return;
    done.current = w.id;
    const cam = ws.get().camera;
    const boxes = dsAll.data.items.filter((d) => d.status === 'ready' && d.meta.map_ready && d.meta.bounds && d.category !== 'table').map((d) => d.meta.bounds!)
      .filter((b) => (b[2] - b[0]) < 20 && (b[3] - b[1]) < 20);
    const data = boxes.length ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))] : null;
    if (cam) map.flyTo(cam);
    else if (data) map.fitBounds(data, { padding: LEFT_PAD, duration: 2200 });
    else if (w.bbox) map.fitBounds(w.bbox, { padding: LEFT_PAD, duration: 2200 });
    else if (w.focus) map.flyTo({ lon: w.focus.lon, lat: w.focus.lat, zoom: 11 });
  }, [map, w?.id, dsAll.data]);
  useEffect(() => { if (!w) done.current = null; }, [w]);

  const focus = ws.use((s) => s.focus);
  useEffect(() => { if (map && focus) { map.whenReady().then(() => map.fitBounds(focus, { padding: LEFT_PAD })); ws.set({ focus: null }); done.current = w?.id || null; } }, [map, focus]);
  const mode = ws.use((s) => s.measure);
  useEffect(() => { measure?.setMode(mode); if (mode !== 'off') { draw?.setMode('idle'); setIdent(null); } }, [measure, mode]);

  useOverlays(w, map, draw);

  const onDrop = (e: React.DragEvent) => {
    if (!w || !w.can_edit_map) return;
    e.preventDefault(); setDragOver(false);
    if (e.dataTransfer.files.length) { uploader.add(e.dataTransfer.files); if (stage !== 'aoi') go('data'); }
  };
  const acceptsDrop = !!w && w.can_edit_map && (stage === 'prepare' || stage === 'data' || stage === 'aoi');

  return (
    <div ref={area} className="relative min-w-0 flex-1 overflow-hidden bg-[var(--fv-map-bg)]"
      onDragOver={(e) => { if (acceptsDrop && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }} onDrop={onDrop}>
      {/* inline position: maplibre-gl.css sets .maplibregl-map { position: relative } */}
      <div ref={holder} className="fv-map" style={{ position: 'absolute', inset: 0 }} />
      {status === 'missing' && <EngineMissing />}
      {status === 'loading' && <div className="absolute inset-0 grid place-items-center"><div className="flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-[14px] text-muted shadow-[var(--shadow-card)]"><Spinner className="h-4 w-4" />Loading map…</div></div>}
      {mapError && <div role="status" className="absolute left-1/2 top-3 z-[6] flex -translate-x-1/2 items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-[13px] text-fg-2 shadow-[var(--shadow-pop)] ring-1 ring-line"><LuTriangleAlert className="h-3.5 w-3.5 text-warning" />{mapError}<button onClick={() => ws.set({ mapError: null })} aria-label="Dismiss" className="rounded p-0.5 text-muted hover:text-fg"><LuX className="h-3.5 w-3.5" /></button></div>}
      {dragOver && <div className="fv-dropzone pointer-events-none absolute inset-3 z-[15] grid place-items-center rounded-3xl"><div className="flex items-center gap-3 rounded-2xl bg-surface px-5 py-3 shadow-[var(--shadow-pop)]"><LuUpload className="h-5 w-5 text-indigo" /><span className="text-[14px] font-semibold text-fg">Drop to upload to {w?.name}</span></div></div>}
      {w && <WorkspaceBadge w={w} />}
      <MapToolbar w={w} fs={fs} toggleFs={toggleFs} />
      <StatusBar />
      {w && hasProject ? <WorkflowWidget w={w} items={items} loading={loading} draw={draw} uploader={uploader} />
        : !loading && <div className="absolute left-4 top-4 z-[10] w-[360px] rounded-2xl bg-surface p-5 shadow-[var(--shadow-pop)] ring-1 ring-line">
          <LuBriefcase className="h-6 w-6 text-indigo" /><h2 className="mt-2 text-[15px] font-semibold text-fg">{w ? 'Choose a project' : 'Open a workspace'}</h2>
          <p className="mt-1 text-[13.5px] text-muted">{w ? 'Map layers, areas of interest and processing belong to a project.' : 'Pick a workspace, then a project, from the top bar.'}</p>
          <button onClick={() => navigate(w ? '/projects' : '/workspaces')} className="fv-primary mt-3 h-9 w-full rounded-lg text-[14px] font-semibold text-white">{w ? 'Go to projects' : 'Go to workspaces'}</button></div>}
      {ident && <IdentifyCard at={ident} onClose={() => setIdent(null)} />}
      {hover && !ident && <HoverChip at={hover} />}
      <MapSearch />
      <LayersPanel w={w} />
      <SelectionBar count={selCount} onClear={() => { map?.clearSelection(); setSelCount(0); }} />
      <Legend w={w} />
    </div>
  );
}

function WorkspaceBadge({ w }: { w: Workspace }) {
  const place = w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.coverage?.countries.join(', ');
  return (
    <div className="pointer-events-none absolute bottom-11 right-3 z-[4] hidden max-w-[320px] rounded-xl bg-surface/85 px-3 py-2 text-right shadow-[var(--shadow-card)] ring-1 ring-line backdrop-blur lg:block">
      <div className="truncate text-[13.5px] font-semibold text-fg">{w.name}</div>
      <div className="flex items-center justify-end gap-1 truncate text-[12px] text-muted"><LuMapPin className="h-3 w-3 shrink-0" />{[w.study_region, place].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

// ------------------------------------------------------------------ overlays from workspace data
/** The latest project results that can be drawn: crop estimates and verification outcomes per parcel. */
function useResultLayers() {
  const pid = plat.use((s) => s.projectId);
  const pj = useQuery<{ items: any[] }>(pid ? `pjobs:${pid}:predict` : null, () => api(`/projects/${pid}/jobs?kind=predict`), { staleMs: 8000 });
  const vr = useQuery<{ items: any[] }>(pid ? `plat:ver:${pid}` : null, () => api(`/projects/${pid}/verification`), { staleMs: 8000 });
  const p = (pj.data?.items || []).find((j) => j.status === 'succeeded' && j.outputs.some((o: any) => o.role === 'map'));
  const v = (vr.data?.items || [])[0];
  const classes: string[] = p ? Object.keys(p.summary?.distribution?.crop_type || {}) : [];
  return {
    predict: p ? { id: `res:predict:${p.id}`, url: `/api/v1/jobs/${p.id}/files/parcels_predicted.geojson`, classes } : null,
    verify: v ? { id: `res:verify:${v.id}`, url: `/api/v1/verification/${v.id}/map.geojson`, outcomes: v.summary?.outcomes || {} } : null,
  };
}

export type LayerKind = 'analytical' | 'output' | 'raster' | 'vector' | 'points' | 'reference';
export type LayerItem = { id: string; title: string; sub?: string; kind: LayerKind; overlay: Overlay; opacity: boolean; info?: Record<string, React.ReactNode>; bounds?: number[] | null; legend?: { label: string; color: string; count?: number }[] };
export type LayerGroup = { key: string; label: string; items: LayerItem[] };

/** One description of every map layer, used both to draw the map and to build the layer panel. */
function useLayerModel(w: Workspace | null): LayerGroup[] {
  const rl = useResultLayers();
  const ds = useDatasets(w?.id || null);
  const layers = ws.use((s) => s.layers);
  const labels = ws.use((s) => s.labels);
  const stage = ws.use((s) => s.stage);
  const view = ws.use((s) => s.view);
  const order = ws.use((s) => s.order);
  const jobId = ws.use((s) => s.jobId);
  const { job } = useJob(stage === 'results' || stage === 'process' ? jobId : null);
  const [boundary, setBoundary] = useState<any>(null);
  const wsKey = w ? `${w.id}:${w.geographies.map((g) => g.id).join(',')}` : '';
  useEffect(() => {
    setBoundary(null);
    if (!w?.geographies.length) return;
    let dead = false;
    Promise.all(w.geographies.map((g) => getArea(g.id).catch(() => null))).then((got) => {
      if (dead) return;
      setBoundary({ type: 'FeatureCollection', features: got.filter((a) => a?.geometry).map((a) => ({ type: 'Feature', properties: { name: a!.name }, geometry: a!.geometry })) });
    });
    return () => { dead = true; };
  }, [wsKey]);

  return useMemo(() => {
    const pref = (id: string, d = { visible: true, opacity: 1 }) => layers[id] || d;
    const allDs = (ds.data?.items || []) as Dataset[];
    const parcelBounds = allDs.find((d) => d.role === 'parcels' && d.meta.bounds)?.meta.bounds || null;
    const analytical: LayerItem[] = [];
    if (rl.verify) {
      const p = pref(rl.verify.id);
      const legend = Object.entries(OUTCOME_LABEL).filter(([k]) => k === 'no_record' || rl.verify!.outcomes[k]).map(([k, l]) => ({ label: l, color: OUTCOME_COLORS[k], count: rl.verify!.outcomes[k] }));
      analytical.push({ id: rl.verify.id, title: 'Verification outcome', sub: 'Latest verification run · per parcel', kind: 'analytical', opacity: true, bounds: parcelBounds, legend,
        overlay: { id: rl.verify.id, kind: 'geojson', title: 'Verification outcome', data: rl.verify.url, visible: p.visible, opacity: p.opacity, color: '#8A97A8', fill: 0.38, width: 1.2, bounds: parcelBounds, colorBy: { prop: 'outcome', stops: OUTCOME_COLORS, fallback: '#B8C2CF' } } });
    }
    if (rl.predict && rl.predict.classes.length) {
      const def = { visible: !rl.verify, opacity: 1 }; const p = pref(rl.predict.id, def);
      const stops = Object.fromEntries(rl.predict.classes.map((c) => [c, colorFor(c, rl.predict!.classes)]));
      analytical.push({ id: rl.predict.id, title: 'Estimated crop', sub: 'Approved-model classification · per parcel', kind: 'analytical', opacity: true, bounds: parcelBounds,
        legend: rl.predict.classes.map((c) => ({ label: c, color: stops[c] })),
        overlay: { id: rl.predict.id, kind: 'geojson', title: 'Estimated crop', data: rl.predict.url, visible: p.visible, opacity: p.opacity, color: '#8A97A8', fill: 0.45, width: 1, bounds: parcelBounds, colorBy: { prop: 'crop_type', stops, fallback: '#B8C2CF' } } });
    }
    const outputs: LayerItem[] = [];
    const done = job?.status === 'succeeded' && stage === 'results';
    const processedIds = new Set(done ? job!.config.dataset_ids : []);
    if (done) {
      const outs = job!.outputs.filter((x) => x.preview).sort((a, b) => (a.role === 'index' ? -1 : b.role === 'index' ? 1 : 0));
      const hasIdx = outs.some((o) => o.role === 'index');
      const refId = job!.config.align_to || job!.config.dataset_ids[0];
      const refOut = outs.find((o) => o.role === 'aligned' && o.dataset_id === refId) || outs.find((o) => o.role === 'clipped' && o.dataset_id === refId) || outs[0];
      for (const o of outs) {
        const id = `out:${o.file}`; const p = pref(id, { visible: hasIdx ? o.role === 'index' : o === refOut, opacity: 1 });
        outputs.push({ id, title: o.label || o.file, sub: `${o.role || 'output'} · job output`, kind: 'output', opacity: true,
          overlay: { id, kind: 'image', title: o.label || o.file, url: `/api/v1/jobs/${job!.id}/files/${encodeURIComponent(o.preview!.file)}`, corners: o.preview!.corners, visible: view === 'processed' && p.visible, opacity: p.opacity } });
      }
    }
    const stacked = new Set(allDs.flatMap((d) => (d.origin === 'derived' ? d.derived_from || [] : [])));
    const vectors: LayerItem[] = [];
    for (const d of allDs) {
      if (d.status !== 'ready' || !d.meta.map_ready || d.category === 'raster') continue;
      const id = `ds:${d.id}`; const p = pref(id, { visible: d.category !== 'table', opacity: 1 });
      const color = d.category === 'vector' ? '#F08A3E' : d.category === 'table' ? '#4FA3D9' : '#D35BC0';
      vectors.push({ id, title: d.name, sub: `${d.category_label}${d.meta.feature_count ? ` · ${d.meta.feature_count.toLocaleString()} features` : ''}`, kind: d.category === 'table' ? 'points' : 'vector', opacity: true, bounds: d.meta.bounds || null,
        info: { Type: d.category_label, Role: d.role || '—', CRS: d.meta.crs ? `EPSG:${d.meta.crs.epsg}` : '—', Features: d.meta.feature_count ?? '—', File: d.filename },
        legend: [{ label: d.category === 'table' ? 'Points' : 'Outline', color }],
        overlay: { id, kind: 'geojson', title: d.name, data: `/api/v1/datasets/${d.id}/features.geojson`, visible: p.visible, opacity: p.opacity, color, fill: 0.06, bounds: d.meta.bounds || null, width: d.meta.feature_count && d.meta.feature_count > 200 ? 1.2 : 2 } });
    }
    const reference: LayerItem[] = [];
    if (w) reference.push({ id: 'ws-boundary', title: 'Workspace boundary', sub: 'Administrative area of the workspace', kind: 'reference', opacity: true, bounds: w.bbox || null,
      overlay: { id: 'ws-boundary', kind: 'geojson', title: 'Workspace boundary', data: boundary, visible: pref('ws-boundary').visible, opacity: pref('ws-boundary').opacity, color: '#F4C542', fill: 0.03, width: 2, dashed: true, bounds: w.bbox || null } });
    reference.push({ id: 'labels', title: 'Place names', sub: 'Reference labels', kind: 'reference', opacity: false, overlay: { id: 'labels', kind: 'labels', visible: labels, opacity: 0.95 } });
    const res = (d: Dataset) => (d.meta.resolution_m ? (d.meta.resolution_m[0] + d.meta.resolution_m[1]) / 2 : 1e9);
    const rasters: LayerItem[] = [];
    for (const d of [...allDs].sort((a, b) => res(a) - res(b))) {
      if (d.status !== 'ready' || d.category !== 'raster' || !d.meta.preview) continue;
      const id = `ds:${d.id}`; const p = pref(id, { visible: !stacked.has(d.id), opacity: 1 });
      const hideForResults = done && view === 'processed' && processedIds.has(d.id);
      const r = d.meta.resolution_m;
      rasters.push({ id, title: d.name, sub: `${d.meta.bands || 1} band${(d.meta.bands || 1) > 1 ? 's' : ''}${r ? ` · ${Math.round((r[0] + r[1]) / 2)} m` : ''}${stacked.has(d.id) ? ' · in a stack' : ''}`, kind: 'raster', opacity: true, bounds: d.meta.bounds || null,
        info: { Type: d.category_label, Role: d.role || '—', CRS: d.meta.crs ? `EPSG:${d.meta.crs.epsg}` : '—', Size: d.meta.width && d.meta.height ? `${d.meta.width} × ${d.meta.height} px` : '—', Bands: (d.meta.band_names || []).filter(Boolean).join(', ') || d.meta.bands || '—', NoData: d.meta.nodata ?? '—' },
        overlay: { id, kind: 'image', title: d.name, url: `/api/v1/datasets/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}`, corners: d.meta.preview.corners, visible: p.visible && !hideForResults, opacity: p.opacity } });
    }
    const groups: LayerGroup[] = [
      { key: 'analytical', label: 'Analytical layers', items: byOrder(analytical, order) },
      { key: 'output', label: 'Project outputs', items: byOrder(outputs, order) },
      { key: 'vector', label: 'Vector layers', items: byOrder(vectors, order) },
      { key: 'reference', label: 'Reference', items: reference },
      { key: 'raster', label: 'Raster layers', items: byOrder(rasters, order) },
    ];
    return groups;
  }, [ds.data, boundary, layers, labels, job?.id, job?.status, view, stage, rl.predict?.id, rl.verify?.id, order, w?.id]);
}

function useOverlays(w: Workspace | null, map: GisMap | null, draw: AoiDraw | null) {
  const aois = useAois(w?.id || null);
  const stage = ws.use((s) => s.stage);
  const jobId = ws.use((s) => s.jobId);
  const aoiId = ws.use((s) => s.aoiId);
  const { job } = useJob(stage === 'results' || stage === 'process' ? jobId : null);
  const groups = useLayerModel(w);

  // Outside the AOI step, show the chosen AOI (read-only).
  useEffect(() => {
    if (!draw || stage === 'aoi') return;
    const a = (aois.data?.items || []).find((x) => x.id === aoiId);
    const showAoi = stage === 'configure' || stage === 'process' || stage === 'results';
    draw.setMode('idle');
    draw.setGeometry(showAoi && a ? a.geometry : stage === 'results' || stage === 'process' ? job?.aoi.geometry || null : null, !!a?.confirmed || stage === 'results');
  }, [draw, stage, aoiId, aois.data, job?.id]);

  const overlays = useMemo(() => groups.flatMap((g) => g.items.map((i) => i.overlay)), [groups]);
  useEffect(() => { if (map) map.whenReady().then(() => map.sync(overlays)); }, [map, overlays]);
}

// ------------------------------------------------------------------ map toolbar
const BASE_ICON: Record<BasemapId, any> = { satellite: LuSatellite, streets: LuMap, terrain: LuMountain, light: LuSun, dark: LuMoon };
const KIND_ICON: Record<LayerKind, any> = { analytical: LuScanSearch, output: LuSparkles, raster: LuLayers, vector: LuShapes, points: LuMapPin, reference: LuMapPinned };

function MapToolbar({ w, fs, toggleFs }: { w: Workspace | null; fs: boolean; toggleFs: () => void }) {
  const map = mapHandle.use((s) => s.map);
  const bearing = ws.use((s) => s.camera?.bearing || 0);
  const layersOpen = ws.use((s) => s.layersOpen);
  const Btn = ({ label, onClick, children, disabled, on }: { label: string; onClick?: () => void; children: React.ReactNode; disabled?: boolean; on?: boolean }) => (
    <button onClick={onClick} disabled={disabled || !map} aria-label={label} aria-pressed={on} data-tt={label} data-tt-pos="left"
      className={cn('fv-tt grid h-9 w-9 place-items-center transition disabled:opacity-35 disabled:hover:bg-transparent', on ? 'bg-indigo text-white' : 'text-fg-2 hover:bg-surface-2 hover:text-fg')}>{children}</button>
  );
  return (
    <div className={cn('absolute top-3 z-[6] flex flex-col gap-2 transition-[right] duration-300', layersOpen ? 'right-[332px]' : 'right-3')}>
      <div className="fv-tool flex flex-col overflow-hidden rounded-xl">
        <Btn label="Layers (L)" on={layersOpen} onClick={() => ws.set({ layersOpen: !layersOpen })}><LuLayers className="h-4 w-4" /></Btn>
      </div>
      <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
        <Btn label="Zoom in" onClick={() => map?.zoomBy(1)}><LuZoomIn className="h-4 w-4" /></Btn>
        <Btn label="Zoom out" onClick={() => map?.zoomBy(-1)}><LuMinus className="h-4 w-4" /></Btn>
        <Btn label="Reset north" onClick={() => map?.resetNorth()}><LuCompass className="h-4 w-4 transition-transform" style={{ transform: `rotate(${-bearing - 45}deg)` }} /></Btn>
      </div>
      <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
        <Btn label="Zoom to workspace" disabled={!w?.bbox} onClick={() => w?.bbox && map?.fitBounds(w.bbox, { padding: LEFT_PAD })}><LuFocus className="h-4 w-4" /></Btn>
        <Btn label={fs ? 'Exit full screen' : 'Full screen'} onClick={toggleFs}>{fs ? <LuShrink className="h-4 w-4" /> : <LuExpand className="h-4 w-4" />}</Btn>
      </div>
      <MapTools />
    </div>
  );
}

function MapTools() {
  const map = mapHandle.use((s) => s.map);
  const measure = ws.use((s) => s.measure);
  const identify = ws.use((s) => s.identify);
  const exportView = () => {
    const url = map?.exportPng();
    if (!url) { toast('error', 'This basemap does not allow exporting', 'Switch basemap and try again.'); return; }
    const a = document.createElement('a'); a.href = url; a.download = `map-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`; a.click();
  };
  const B = ({ on, label, onClick, children }: { on?: boolean; label: string; onClick: () => void; children: React.ReactNode }) => (
    <button onClick={onClick} disabled={!map} aria-pressed={on} aria-label={label} data-tt={label} data-tt-pos="left" className={cn('fv-tt grid h-9 w-9 place-items-center transition disabled:opacity-35', on ? 'bg-indigo text-white' : 'text-fg-2 hover:bg-surface-2 hover:text-fg')}>{children}</button>);
  return (
    <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
      <B on={identify && measure === 'off'} label="Inspect · shift-click to multi-select" onClick={() => ws.set({ identify: !identify, measure: 'off' })}><LuMousePointerClick className="h-4 w-4" /></B>
      <B on={measure === 'distance'} label="Measure distance" onClick={() => ws.set({ measure: measure === 'distance' ? 'off' : 'distance' })}><LuRuler className="h-4 w-4" /></B>
      <B on={measure === 'area'} label="Measure area" onClick={() => ws.set({ measure: measure === 'area' ? 'off' : 'area' })}><LuSpline className="h-4 w-4" /></B>
      <B label="Export view as PNG" onClick={exportView}><LuImageDown className="h-4 w-4" /></B>
    </div>
  );
}

// ------------------------------------------------------------------ layer panel
function LayersPanel({ w }: { w: Workspace | null }) {
  const open = ws.use((s) => s.layersOpen);
  const basemap = ws.use((s) => s.basemap);
  const groups = useLayerModel(w);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  if (!open) return null;
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  return (
    <aside aria-label="Map layers" className="fv-tool absolute bottom-11 right-3 top-3 z-[7] flex w-[312px] animate-slide-in flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <LuLayers className="h-4 w-4 text-indigo" /><span className="text-[14px] font-semibold text-fg">Layers</span><span className="text-[12px] tabular-nums text-faint">{total}</span>
        <span className="flex-1" />
        <button onClick={() => ws.set({ layersOpen: false })} aria-label="Close layers" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"><LuX className="h-4 w-4" /></button>
      </div>
      <div className="border-b border-line px-3 py-2.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[.12em] text-muted"><LuGlobe className="h-3 w-3" />Base map</div>
        <div className="grid grid-cols-5 gap-1">
          {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => { const I = BASE_ICON[id]; return (
            <button key={id} onClick={() => ws.set({ basemap: id })} aria-pressed={basemap === id} title={BASEMAPS[id].description}
              className={cn('flex flex-col items-center gap-1 rounded-lg py-1.5 text-[11.5px] font-medium transition', basemap === id ? 'bg-indigo text-white' : 'text-fg-2 ring-1 ring-line hover:bg-surface-2')}><I className="h-4 w-4" />{BASEMAPS[id].name}</button>); })}
        </div>
      </div>
      {total > 6 && <div className="border-b border-line px-3 py-2"><label className="flex h-8 items-center gap-2 rounded-lg bg-surface-2 px-2.5 ring-1 ring-line focus-within:ring-indigo/50"><LuListFilter className="h-3.5 w-3.5 text-faint" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter layers" className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint" /></label></div>}
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.map((g) => {
          const items = g.items.filter((i) => !q || i.title.toLowerCase().includes(q.toLowerCase()));
          if (!items.length) return null;
          const isC = collapsed[g.key];
          const on = items.filter((i) => i.overlay.visible).length;
          return (
            <section key={g.key} className="px-1.5 pb-1">
              <button onClick={() => setCollapsed({ ...collapsed, [g.key]: !isC })} className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[11.5px] font-semibold uppercase tracking-[.12em] text-muted hover:text-fg">
                <LuChevronDown className={cn('h-3 w-3 transition-transform', isC && '-rotate-90')} />{g.label}<span className="ml-auto font-medium normal-case tracking-normal text-faint">{on}/{items.length}</span>
              </button>
              {!isC && <LayerList group={g} items={items} draggable={g.key !== 'reference' && !q} />}
            </section>);
        })}
        {total <= 2 && <p className="px-4 py-3 text-[12.5px] text-faint">Uploaded rasters, boundaries and model outputs appear here.</p>}
      </div>
    </aside>
  );
}

function LayerList({ group, items, draggable }: { group: LayerGroup; items: LayerItem[]; draggable: boolean }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ids = group.items.map((i) => i.id);
  return (
    <ul>{items.map((it, k) => (
      <LayerRow key={it.id} it={it} first={k === 0} last={k === items.length - 1}
        dnd={draggable ? {
          dragging: drag === it.id, over: over === it.id && drag !== it.id,
          onStart: () => setDrag(it.id), onEnd: () => { setDrag(null); setOver(null); },
          onOver: () => setOver(it.id), onDrop: () => { if (drag && drag !== it.id) moveLayer(drag, ids, { before: it.id }); setDrag(null); setOver(null); },
          onStep: (d: -1 | 1) => moveLayer(it.id, ids, { step: d }),
        } : undefined} />))}</ul>
  );
}

type Dnd = { dragging: boolean; over: boolean; onStart: () => void; onEnd: () => void; onOver: () => void; onDrop: () => void; onStep: (d: -1 | 1) => void };
function LayerRow({ it, first, last, dnd }: { it: LayerItem; first: boolean; last: boolean; dnd?: Dnd }) {
  const map = mapHandle.use((s) => s.map);
  const [open, setOpen] = useState(false);
  const vis = it.overlay.visible;
  const I = KIND_ICON[it.kind];
  const toggle = () => (it.id === 'labels' ? ws.set({ labels: !vis }) : setLayer(it.id, { visible: !vis }, { visible: vis, opacity: it.overlay.opacity }));
  const zoom = () => {
    const b = it.bounds || map?.boundsOf(it.id);
    if (b) map?.fitBounds(b, { padding: { top: 60, bottom: 60, left: LEFT_PAD.left, right: 360 } });
    else toast('info', 'Extent not available yet', 'Turn the layer on and try again.');
  };
  return (
    <li draggable={!!dnd} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; dnd?.onStart(); }} onDragEnd={dnd?.onEnd}
      onDragOver={(e) => { if (dnd) { e.preventDefault(); dnd.onOver(); } }} onDrop={(e) => { e.preventDefault(); dnd?.onDrop(); }}
      className={cn('group rounded-lg', dnd?.dragging && 'fv-layer-drag', dnd?.over && 'fv-layer-over', open ? 'bg-surface-2' : 'hover:bg-surface-2')}>
      <div className="flex items-center gap-1.5 px-1.5 py-1.5">
        {dnd ? <LuGripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-faint opacity-0 transition group-hover:opacity-100" aria-hidden /> : <span className="w-3.5" />}
        <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md', vis ? 'bg-[var(--fv-accent-soft)] text-indigo' : 'bg-surface-2 text-faint')}><I className="h-3.5 w-3.5" /></span>
        <button onClick={() => setOpen(!open)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className={cn('block truncate text-[13.5px] font-medium', vis ? 'text-fg' : 'text-faint')}>{it.title}</span>
          {it.sub && <span className="block truncate text-[11.5px] text-muted">{it.sub}</span>}
        </button>
        {it.id !== 'labels' && <button onClick={zoom} aria-label={`Zoom to ${it.title}`} title="Zoom to layer" className="grid h-7 w-7 place-items-center rounded-md text-muted opacity-0 transition hover:bg-surface hover:text-fg focus:opacity-100 group-hover:opacity-100"><LuFocus className="h-3.5 w-3.5" /></button>}
        <button onClick={toggle} aria-label={vis ? `Hide ${it.title}` : `Show ${it.title}`} aria-pressed={vis} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface hover:text-fg">{vis ? <LuEye className="h-4 w-4" /> : <LuEyeOff className="h-4 w-4" />}</button>
      </div>
      {open && (
        <div className="animate-fade-in space-y-2 px-3 pb-2.5 pl-[42px]">
          {it.opacity && <label className="flex items-center gap-2 text-[12px] text-muted"><LuDroplet className="h-3.5 w-3.5 shrink-0" />
            <input type="range" min={0} max={100} value={Math.round(it.overlay.opacity * 100)} onChange={(e) => setLayer(it.id, { opacity: Number(e.target.value) / 100 }, { visible: vis, opacity: it.overlay.opacity })} aria-label={`Opacity of ${it.title}`} className="fv-range min-w-0 flex-1" />
            <span className="w-8 text-right tabular-nums">{Math.round(it.overlay.opacity * 100)}%</span></label>}
          {it.legend && it.legend.length > 0 && <div className="space-y-0.5">{it.legend.map((l) => <div key={l.label} className="flex items-center gap-2 text-[12px] text-fg-2"><span className="h-2.5 w-2.5 rounded-sm ring-1 ring-black/10" style={{ background: l.color }} />{l.label}{l.count !== undefined && <span className="ml-auto tabular-nums text-faint">{l.count.toLocaleString()}</span>}</div>)}</div>}
          {it.info && <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">{Object.entries(it.info).map(([k, v]) => <React.Fragment key={k}><dt className="text-faint">{k}</dt><dd className="truncate text-fg-2" title={String(v)}>{v}</dd></React.Fragment>)}</dl>}
          {dnd && <div className="flex gap-1">
            <button disabled={first} onClick={() => dnd.onStep(-1)} className="flex h-6 items-center gap-1 rounded-md px-2 text-[12px] text-muted ring-1 ring-line hover:text-fg disabled:opacity-40"><LuArrowUp className="h-3 w-3" />Up</button>
            <button disabled={last} onClick={() => dnd.onStep(1)} className="flex h-6 items-center gap-1 rounded-md px-2 text-[12px] text-muted ring-1 ring-line hover:text-fg disabled:opacity-40"><LuArrowDown className="h-3 w-3" />Down</button>
          </div>}
        </div>)}
    </li>
  );
}

/** Compact legend of the visible analytical layers (bottom-left, above the scale). */
function Legend({ w }: { w: Workspace | null }) {
  const groups = useLayerModel(w);
  const layersOpen = ws.use((s) => s.layersOpen);
  const vis = (groups.find((g) => g.key === 'analytical')?.items || []).filter((i) => i.overlay.visible && i.legend?.length);
  if (!vis.length || layersOpen) return null;
  return (
    <div className="fv-tool absolute bottom-[62px] left-3 z-[5] hidden max-w-[220px] rounded-xl p-2.5 md:block">
      {vis.map((it, k) => (
        <div key={it.id} className={cn(k && 'mt-2 border-t border-line pt-2')}>
          <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[.1em] text-muted"><LuScanSearch className="h-3 w-3" />{it.title}</div>
          {it.legend!.map((l) => <div key={l.label} className="flex items-center gap-2 py-px text-[12px] text-fg-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />{l.label}{l.count !== undefined && <span className="ml-auto pl-2 tabular-nums text-faint">{l.count.toLocaleString()}</span>}</div>)}
        </div>))}
    </div>
  );
}

// ------------------------------------------------------------------ search, hover, selection
function MapSearch() {
  const map = mapHandle.use((s) => s.map);
  const layersOpen = ws.use((s) => s.layersOpen);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ title: string; label: string; bounds: number[] }[] | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); ref.current?.focus(); }
      if (e.key.toLowerCase() === 'l') ws.set({ layersOpen: !ws.get().layersOpen });
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const run = (text: string) => {
    setQ(text);
    const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) { const a = Number(m[1]), b = Number(m[2]); const [lat, lon] = Math.abs(a) <= 90 ? [a, b] : [b, a]; setRes([{ title: 'Coordinates', label: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, bounds: [lon - 0.002, lat - 0.002, lon + 0.002, lat + 0.002] }]); return; }
    setRes(text.trim().length >= 2 && map ? map.search(text) : null);
  };
  const pick = (r: { bounds: number[] }) => { map?.fitBounds(r.bounds, { padding: 140, maxZoom: 17 }); setRes(null); };
  return (
    <div className="absolute top-3 z-[6] w-[300px] transition-[right] duration-300 max-lg:hidden" style={{ right: layersOpen ? 380 : 60 }}>
      <label className="fv-tool flex h-9 items-center gap-2 rounded-xl px-3 focus-within:ring-2 focus-within:ring-indigo/40">
        <LuSearch className="h-4 w-4 text-muted" />
        <input ref={ref} value={q} onChange={(e) => run(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && res?.[0]) pick(res[0]); if (e.key === 'Escape') { setRes(null); (e.target as HTMLInputElement).blur(); } }}
          placeholder="Find a parcel, feature or lat, lon" aria-label="Search the map" className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-faint" />
        {q ? <button onClick={() => { setQ(''); setRes(null); }} aria-label="Clear" className="text-faint hover:text-fg"><LuX className="h-3.5 w-3.5" /></button> : <Kbd>/</Kbd>}
      </label>
      {res && (
        <div className="fv-tool mt-1.5 animate-fade-in overflow-hidden rounded-xl py-1">
          {!res.length && <p className="px-3 py-2 text-[13px] text-faint">No match in visible layers.</p>}
          {res.map((r, i) => <button key={i} onClick={() => pick(r)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-2"><LuMapPin className="h-3.5 w-3.5 shrink-0 text-indigo" /><span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{r.label}</span><span className="block truncate text-[11.5px] text-muted">{r.title}</span></span></button>)}
        </div>)}
    </div>
  );
}

const HOVER_KEYS = ['parcel_id', 'farm_id', 'name', 'id', 'village'];
const VALUE_KEYS = ['outcome', 'crop_type', 'observed_crop', 'declared_crop', 'NDVI_mean'];
function HoverChip({ at }: { at: { x: number; y: number; title: string; properties: any } }) {
  const p = at.properties || {};
  const idk = HOVER_KEYS.find((k) => p[k] !== undefined && p[k] !== null);
  const vk = VALUE_KEYS.find((k) => p[k] !== undefined && p[k] !== null);
  const v = vk === 'outcome' ? OUTCOME_LABEL[String(p[vk])] || p[vk] : vk ? (typeof p[vk] === 'number' ? p[vk].toFixed(3) : p[vk]) : null;
  return (
    <div className="pointer-events-none absolute z-[11] max-w-[240px] -translate-y-full rounded-lg bg-[#142B4A] px-2.5 py-1.5 text-[12.5px] text-white shadow-[0_10px_24px_-10px_rgba(0,0,0,.6)] ring-1 ring-white/10" style={{ left: at.x + 14, top: at.y - 10 }}>
      <div className="flex items-center gap-1.5 truncate font-semibold">{vk === 'outcome' && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: OUTCOME_COLORS[String(p.outcome)] }} />}{idk ? String(p[idk]) : at.title}{v !== null && <span className="font-normal text-[#C9D9EE]">· {String(v)}</span>}</div>
      <div className="truncate text-[11.5px] text-[#A9BDD8]">{at.title}</div>
    </div>
  );
}

function SelectionBar({ count, onClear }: { count: number; onClear: () => void }) {
  const map = mapHandle.use((s) => s.map);
  if (count < 1) return null;
  const exportSel = () => {
    const fc = map?.selection(); if (!fc) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(fc)], { type: 'application/geo+json' }));
    const a = document.createElement('a'); a.href = url; a.download = `selection-${count}-features.geojson`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <div className="fv-tool absolute bottom-12 left-1/2 z-[8] flex -translate-x-1/2 animate-rise items-center gap-1 rounded-full py-1 pl-3 pr-1">
      <LuSquareDashedMousePointer className="h-4 w-4 text-indigo" /><span className="mr-1 text-[13.5px] font-semibold tabular-nums text-fg">{count} selected</span>
      <button onClick={exportSel} className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-fg-2 hover:bg-surface-2"><LuDownload className="h-3.5 w-3.5" />GeoJSON</button>
      <button onClick={onClear} aria-label="Clear selection" className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"><LuX className="h-3.5 w-3.5" /></button>
    </div>
  );
}

function StatusBar() {
  const cursor = ws.use((s) => s.cursor);
  const zoom = ws.use((s) => s.camera?.zoom);
  const bearing = ws.use((s) => s.camera?.bearing || 0);
  const basemap = ws.use((s) => s.basemap);
  const fmt = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? p : n}`;
  const BI = BASE_ICON[basemap];
  return (
    <div className="fv-statusbar pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex h-8 items-center gap-3 border-t border-line bg-surface/90 px-3 text-[12.5px] text-muted backdrop-blur">
      <span className="w-[140px] shrink-0" aria-hidden />
      <span className="flex items-center gap-1.5 font-mono tabular-nums text-fg-2"><LuCrosshair className="h-3 w-3 text-muted" />{cursor ? `${fmt(cursor.lat, 'N', 'S')}, ${fmt(cursor.lon, 'E', 'W')}` : '—'}</span>
      {zoom !== undefined && <span className="hidden items-center gap-1 tabular-nums sm:flex"><LuZoomIn className="h-3 w-3" />{zoom.toFixed(1)}</span>}
      <span className="hidden items-center gap-1 tabular-nums sm:flex"><LuNavigation2 className="h-3 w-3" style={{ transform: `rotate(${-bearing}deg)` }} />{Math.round(((bearing % 360) + 360) % 360)}°</span>
      <span className="hidden items-center gap-1 md:flex"><BI className="h-3 w-3" />{BASEMAPS[basemap].name}</span>
      <span className="flex-1" /><span className="hidden text-faint lg:inline">Shift-click: multi-select · /: search · L: layers</span><span className="w-[24px] shrink-0" aria-hidden />
    </div>
  );
}

function IdentifyCard({ at, onClose }: { at: { x: number; y: number; items: { layer: string; title: string; properties: any }[] }; onClose: () => void }) {
  const [i, setI] = useState(0);
  const it = at.items[Math.min(i, at.items.length - 1)];
  const skip = new Set(['source', 'data_status', 'case_id']);
  const ORDER = ['outcome', 'case_status', 'parcel_id', 'village', 'farm_id', 'crop_type', 'crop_type_confidence', 'sown_status', 'growth_stage', 'vigour', 'water_stress_ndmi', 'area_ha', 'NDVI_mean', 'NDMI_mean', 'S1_VH_dB_mean', 'valid_fraction'];
  const rank = (k: string) => { const r = ORDER.indexOf(k); return r < 0 ? 99 : r; };
  const entries = Object.entries(it.properties || {}).filter(([k, v]) => v !== null && v !== '' && !skip.has(k) && !k.endsWith('_margin')).sort((a, b) => rank(a[0]) - rank(b[0])).slice(0, 16);
  const outcome = it.properties?.outcome;
  const left = Math.min(at.x + 14, (typeof window !== 'undefined' ? window.innerWidth : 1600) - 640);
  return (
    <div role="dialog" aria-label={`Feature in ${it.title}`} className="fv-tool absolute z-[12] w-[288px] animate-rise overflow-hidden rounded-2xl" style={{ left: Math.max(8, left), top: Math.max(8, at.y - 20) }}>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-[var(--fv-accent-soft)] text-indigo"><LuInfo className="h-3.5 w-3.5" /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-fg">{it.properties?.parcel_id || it.properties?.farm_id || it.properties?.name || it.title}</span><span className="block truncate text-[11.5px] text-muted">{it.title}</span></span>
        {at.items.length > 1 && <span className="flex items-center text-[11.5px] tabular-nums text-faint"><button onClick={() => setI((i - 1 + at.items.length) % at.items.length)} aria-label="Previous layer" className="rounded px-1 hover:text-fg">‹</button>{i + 1}/{at.items.length}<button onClick={() => setI((i + 1) % at.items.length)} aria-label="Next layer" className="rounded px-1 hover:text-fg">›</button></span>}
        <button onClick={onClose} aria-label="Close" className="grid h-6 w-6 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-fg"><LuX className="h-3.5 w-3.5" /></button>
      </div>
      {outcome && <div className="flex items-center gap-2 px-3 pt-2 text-[13px] font-semibold" style={{ color: OUTCOME_COLORS[String(outcome)] }}><span className="h-2 w-2 rounded-full" style={{ background: OUTCOME_COLORS[String(outcome)] }} />{OUTCOME_LABEL[String(outcome)] || String(outcome)}</div>}
      <dl className="max-h-[260px] overflow-y-auto px-3 py-1.5">{entries.filter(([k]) => k !== 'outcome').map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 py-[3px] text-[12.5px]"><dt className="shrink-0 text-muted">{k.replace(/_/g, ' ')}</dt><dd className="min-w-0 truncate text-right font-medium tabular-nums text-fg-2" title={String(v)}>{typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(3)) : String(v)}</dd></div>))}</dl>
      <div className="border-t border-line px-3 py-1.5 text-[11.5px] text-faint">Stored values · shift-click to add to selection</div>
    </div>
  );
}

function EngineMissing() {
  return (
    <div className="absolute inset-0 z-[3] grid place-items-center p-6">
      <div className="max-w-md rounded-2xl bg-surface p-6 text-center shadow-[var(--shadow-pop)] ring-1 ring-line">
        <LuMap className="mx-auto h-7 w-7 text-indigo" />
        <h2 className="mt-3 text-[16px] font-semibold text-fg">The map engine isn't installed yet</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">Stop the app and run <code className="rounded bg-surface-2 px-1">scripts\run-dev.ps1</code> again — it installs MapLibre and rebuilds.</p>
      </div>
    </div>
  );
}

// ================================================================== the workflow widget
function WorkflowProgressIndicator({ stage, w }: { stage: Stage; w: Workspace | null }) {
  const idx = STEPS.findIndex((s) => s.key.includes(stage));
  const ds = useDatasets(w?.id || null);
  const aois = useAois(w?.id || null);
  const jobs = useJobs(w?.id || null);
  const aoiId = ws.use((s) => s.aoiId);
  const jobId = ws.use((s) => s.jobId);
  const hasRaster = (ds.data?.items || []).some((d) => d.category === 'raster' && d.meta.map_ready);
  const aoiOk = (aois.data?.items || []).some((a) => a.id === aoiId && a.confirmed);
  const job = (jobs.data?.items || []).find((j) => j.id === jobId);
  // A step can be opened when what it needs already exists.
  const reach = (i: number) => !!w && (i === 0 || (i === 1 && hasRaster) || (i === 2 && aoiOk) || (i === 3 && !!job) || (i === 4 && job?.status === 'succeeded') || i <= idx);
  return (
    <ol className="flex items-center gap-1" aria-label="Workflow progress">
      {STEPS.map((s, i) => (
        <li key={s.label} className={cn('flex min-w-0 flex-col items-stretch', i === 2 ? 'flex-[1.3]' : 'flex-1')}>
          <button disabled={!reach(i) || i === idx} onClick={() => go(s.key[s.key.length - 1] === 'data' ? 'data' : s.key[0])} aria-label={`Go to ${s.label}`} title={s.label}
            className={cn('h-1.5 rounded-full transition-all', i < idx ? 'bg-indigo' : i === idx ? 'fv-step-now bg-indigo' : 'bg-line', reach(i) && i !== idx && 'hover:bg-indigo-2')} aria-current={i === idx ? 'step' : undefined}>
            <span className="sr-only">{s.label}</span>
          </button>
          <span className={cn('mt-1 hidden truncate text-[11px] font-medium tracking-tight sm:block', i === idx ? 'text-indigo' : i < idx ? 'text-fg-2' : 'text-faint')}>{s.label}</span>
        </li>))}
    </ol>
  );
}

function WorkflowWidget({ w, items, loading, draw, uploader }: { w: Workspace | null; items: Workspace[]; loading: boolean; draw: AoiDraw | null; uploader: ReturnType<typeof useUploader> }) {
  const stage0 = ws.use((s) => s.stage);
  const stage: Stage = stage0 === 'workspace' ? 'prepare' : stage0;
  const pos = ws.use((s) => s.widget);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const compact = pos.mode === 'compact';
  const width = stage === 'configure' || stage === 'results' ? 460 : 420;

  function onGrip(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button:not([data-grip])')) return;
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const parent = ref.current!.parentElement!.getBoundingClientRect(); const box = ref.current!.getBoundingClientRect();
    const ox = e.clientX - box.left, oy = e.clientY - box.top;
    let moved = false, cur = { x: box.left - parent.left, y: box.top - parent.top };
    const move = (ev: PointerEvent) => {
      moved = true;
      cur = { x: Math.max(8, Math.min(parent.width - box.width - 8, ev.clientX - parent.left - ox)), y: Math.max(8, Math.min(parent.height - 80, ev.clientY - parent.top - oy)) };
      setDrag(cur);
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setDrag(null); if (moved) ws.set({ widget: { ...ws.get().widget, x: cur.x, y: cur.y } }); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  }
  const left = drag?.x ?? pos.x ?? 16; const top = drag?.y ?? pos.y ?? 16;
  const stepIdx = STEPS.findIndex((s) => s.key.includes(stage));
  const titles: Record<Stage, string> = { workspace: 'Workspace', prepare: 'Prepare data', data: 'Add geospatial data', aoi: 'Area of interest', configure: 'Configure analysis', process: 'Processing', results: 'Results' };

  return (
    <section ref={ref} aria-label="Workflow" className={cn('fv-flow absolute z-[10] flex flex-col overflow-hidden', compact ? 'rounded-2xl' : 'rounded-[20px]', drag && 'fv-flow-drag')}
      style={{ left, top, width: compact ? 300 : `min(${width}px, calc(100% - 24px))`, maxHeight: compact ? undefined : 'calc(100% - 64px)' }}>
      <div onPointerDown={onGrip} className="fv-flow-head flex shrink-0 cursor-grab items-center gap-2 px-3 pt-2.5 active:cursor-grabbing" style={{ touchAction: 'none' }}>
        <LuGripHorizontal className="h-4 w-4 shrink-0 text-faint" aria-hidden />
        {compact ? <button data-grip onClick={() => ws.set({ widget: { ...pos, mode: 'expanded' } })} className="min-w-0 flex-1 truncate py-1 text-left text-[13.5px] font-semibold text-fg">
          <span className="text-indigo">Map tools</span> · {titles[stage]}</button>
          : <div className="min-w-0 flex-1"><WorkflowProgressIndicator stage={stage} w={w} /></div>}
        <button onClick={() => ws.set({ widget: { ...pos, mode: compact ? 'expanded' : 'compact' } })} aria-label={compact ? 'Expand the workflow panel' : 'Collapse the workflow panel'} title={compact ? 'Expand' : 'Collapse'}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">{compact ? <LuMaximize2 className="h-3.5 w-3.5" /> : <LuMinimize2 className="h-3.5 w-3.5" />}</button>
      </div>
      {!compact && (
        <div key={`${w?.id}:${stage}`} className="fv-step flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {w && stage === 'prepare' && <PrepareStep w={w} />}
          {w && stage === 'data' && <DataUploadWidget w={w} uploader={uploader} />}
          {w && stage === 'aoi' && <AOISelectionWidget w={w} draw={draw} uploader={uploader} />}
          {w && stage === 'configure' && <DatasetConfigurationWidget w={w} />}
          {w && stage === 'process' && <ProcessingWidget w={w} />}
          {w && stage === 'results' && <ProcessingResultsWidget w={w} />}
        </div>
      )}
    </section>
  );
}
