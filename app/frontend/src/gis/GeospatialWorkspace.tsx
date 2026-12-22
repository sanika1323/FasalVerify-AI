// One workspace. One map. One workflow widget.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuChevronDown, LuCheck, LuPlus, LuFolderOpen, LuGlobe, LuLayoutDashboard, LuSettings, LuUsers, LuActivity, LuLoader, LuPlus as LuZoomIn, LuMinus,
  LuCompass, LuFocus, LuExpand, LuShrink, LuLayers, LuSatellite, LuMap, LuMountain, LuEye, LuEyeOff, LuGripHorizontal, LuMinimize2, LuMaximize2,
  LuTriangleAlert, LuX, LuMapPin, LuUpload, LuCircleCheck, LuRuler, LuSpline, LuImageDown, LuInfo, LuMousePointerClick, LuBriefcase,
} from 'react-icons/lu';
import { api, cn, navigate, useQuery } from '../lib/core';
import { plat } from '../platform/store';
import { OUTCOME_COLORS, OUTCOME_LABEL, colorFor } from '../platform/ui';
import { useCan } from '../lib/app';
import { MenuItem, MenuSep, Popover, Spinner } from '../components/ui';
import { LogoMark, Notifications, ProfileMenu, ThemeSettings } from '../shell/AppShell';
import { earth, getArea, listKey, loadList, setActive, type Workspace } from '../earth/data';
import { BASEMAPS, GisMap, loadMaplibre, mapHandle, type BasemapId, type Overlay } from './map';
import { AoiDraw, Measure } from './draw';
import { STEPS, go, loadWs, setLayer, ws, type Stage } from './store';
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
            <span className="block truncate text-[13px] font-semibold leading-tight text-fg">{loading ? 'Loading…' : w?.name || 'No workspace open'}</span>
            <span className="block truncate text-[11px] leading-tight text-muted">{w ? place || 'Workspace' : 'Create or open a workspace'}</span>
          </span>
          <LuChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>)}>
        {(close) => <>
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.14em] text-muted">Switch workspace</div>
          <div className="max-h-[300px] overflow-y-auto">
            {!items.length && <p className="px-2 py-3 text-[12.5px] text-muted">No workspaces yet.</p>}
            {items.map((x) => (
              <button key={x.id} onClick={() => { close(); if (x.id !== w?.id) setActive(x.id); }} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2', x.id === w?.id && 'bg-indigo/[0.06]')}>
                <LuGlobe className={cn('h-4 w-4 shrink-0', x.id === w?.id ? 'text-indigo' : 'text-muted')} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{x.name}</span><span className="block truncate text-[11px] text-muted">{x.study_region || x.coverage?.districts.join(', ') || x.coverage?.states.join(', ')}</span></span>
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
      <Popover className="w-56" trigger={({ toggle, ref }) => <button ref={ref} onClick={toggle} aria-label="More" className="hidden h-9 items-center rounded-full px-2.5 text-[12.5px] font-medium text-fg-2 ring-1 ring-line transition hover:bg-surface-2 sm:flex">More<LuChevronDown className="ml-1 h-3.5 w-3.5" /></button>}>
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
      className={cn('hidden h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ring-1 transition md:flex', running ? 'text-indigo ring-indigo/30 bg-indigo/[0.06]' : 'text-muted ring-line hover:bg-surface-2')}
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
          const found = m.identify(e.point);
          setIdent(found.length ? { x: e.point.x, y: e.point.y, items: found } : null);
        });
        m.map.on('movestart', () => setIdent(null));
      });
    }).catch(() => !dead && mapHandle.set({ status: 'missing' }));
    const ro = new ResizeObserver(() => mapHandle.get().map?.resize());
    if (area.current) ro.observe(area.current);
    return () => { dead = true; ro.disconnect(); };
  }, []);
  useEffect(() => () => { mapHandle.get().map?.destroy(); mapHandle.set({ map: null, status: 'loading' }); }, []);
  useEffect(() => { map?.setBasemap(basemap); }, [map, basemap]);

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
    <div ref={area} className="relative min-w-0 flex-1 overflow-hidden bg-[#E7E6DF]"
      onDragOver={(e) => { if (acceptsDrop && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }} onDrop={onDrop}>
      {/* inline position: maplibre-gl.css sets .maplibregl-map { position: relative } */}
      <div ref={holder} className="fv-map" style={{ position: 'absolute', inset: 0 }} />
      {status === 'missing' && <EngineMissing />}
      {status === 'loading' && <div className="absolute inset-0 grid place-items-center"><div className="flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-[13px] text-muted shadow-[var(--shadow-card)]"><Spinner className="h-4 w-4" />Loading map…</div></div>}
      {mapError && <div role="status" className="absolute left-1/2 top-3 z-[6] flex -translate-x-1/2 items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-[12px] text-fg-2 shadow-[var(--shadow-pop)] ring-1 ring-line"><LuTriangleAlert className="h-3.5 w-3.5 text-warning" />{mapError}<button onClick={() => ws.set({ mapError: null })} aria-label="Dismiss" className="rounded p-0.5 text-muted hover:text-fg"><LuX className="h-3.5 w-3.5" /></button></div>}
      {dragOver && <div className="fv-dropzone pointer-events-none absolute inset-3 z-[15] grid place-items-center rounded-3xl"><div className="flex items-center gap-3 rounded-2xl bg-surface px-5 py-3 shadow-[var(--shadow-pop)]"><LuUpload className="h-5 w-5 text-indigo" /><span className="text-[14px] font-semibold text-fg">Drop to upload to {w?.name}</span></div></div>}
      {w && <WorkspaceBadge w={w} />}
      <MapToolbar w={w} fs={fs} toggleFs={toggleFs} />
      <StatusBar />
      {w && hasProject ? <WorkflowWidget w={w} items={items} loading={loading} draw={draw} uploader={uploader} />
        : !loading && <div className="absolute left-4 top-4 z-[10] w-[360px] rounded-2xl bg-surface p-5 shadow-[var(--shadow-pop)] ring-1 ring-line">
          <LuBriefcase className="h-6 w-6 text-indigo" /><h2 className="mt-2 text-[15px] font-semibold text-fg">{w ? 'Choose a project' : 'Open a workspace'}</h2>
          <p className="mt-1 text-[12.5px] text-muted">{w ? 'Map layers, areas of interest and processing belong to a project.' : 'Pick a workspace, then a project, from the top bar.'}</p>
          <button onClick={() => navigate(w ? '/projects' : '/workspaces')} className="fv-primary mt-3 h-9 w-full rounded-lg text-[13px] font-semibold text-white">{w ? 'Go to projects' : 'Go to workspaces'}</button></div>}
      {ident && <IdentifyCard at={ident} onClose={() => setIdent(null)} />}
      <Legend w={w} />
    </div>
  );
}

function WorkspaceBadge({ w }: { w: Workspace }) {
  const place = w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.coverage?.countries.join(', ');
  return (
    <div className="pointer-events-none absolute bottom-11 right-3 z-[4] hidden max-w-[320px] rounded-xl bg-surface/85 px-3 py-2 text-right shadow-[var(--shadow-card)] ring-1 ring-line backdrop-blur lg:block">
      <div className="truncate text-[12.5px] font-semibold text-fg">{w.name}</div>
      <div className="flex items-center justify-end gap-1 truncate text-[11px] text-muted"><LuMapPin className="h-3 w-3 shrink-0" />{[w.study_region, place].filter(Boolean).join(' · ')}</div>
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

function useOverlays(w: Workspace | null, map: GisMap | null, draw: AoiDraw | null) {
  const rl = useResultLayers();
  const ds = useDatasets(w?.id || null);
  const aois = useAois(w?.id || null);
  const layers = ws.use((s) => s.layers);
  const labels = ws.use((s) => s.labels);
  const stage = ws.use((s) => s.stage);
  const view = ws.use((s) => s.view);
  const jobId = ws.use((s) => s.jobId);
  const aoiId = ws.use((s) => s.aoiId);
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

  // Outside the AOI step, show the chosen AOI (read-only).
  useEffect(() => {
    if (!draw || stage === 'aoi') return;
    const a = (aois.data?.items || []).find((x) => x.id === aoiId);
    const showAoi = stage === 'configure' || stage === 'process' || stage === 'results';
    draw.setMode('idle');
    draw.setGeometry(showAoi && a ? a.geometry : stage === 'results' || stage === 'process' ? job?.aoi.geometry || null : null, !!a?.confirmed || stage === 'results');
  }, [draw, stage, aoiId, aois.data, job?.id]);

  const overlays = useMemo(() => {
    const out: Overlay[] = [];
    const pref = (id: string, d = { visible: true, opacity: 1 }) => layers[id] || d;
    const done = job?.status === 'succeeded' && stage === 'results';
    const processedIds = new Set(done ? job!.config.dataset_ids : []);
    if (rl.verify) {
      const p = pref(rl.verify.id);
      out.push({ id: rl.verify.id, kind: 'geojson', title: 'Verification outcome', data: rl.verify.url, visible: p.visible, opacity: p.opacity, color: '#8A97A8', fill: 0.38, width: 1.2,
        colorBy: { prop: 'outcome', stops: OUTCOME_COLORS, fallback: '#B8C2CF' } });
    }
    if (rl.predict && rl.predict.classes.length) {
      const p = pref(rl.predict.id, { visible: !rl.verify, opacity: 1 });
      out.push({ id: rl.predict.id, kind: 'geojson', title: 'Estimated crop', data: rl.predict.url, visible: p.visible, opacity: p.opacity, color: '#8A97A8', fill: 0.45, width: 1,
        colorBy: { prop: 'crop_type', stops: Object.fromEntries(rl.predict.classes.map((c) => [c, colorFor(c, rl.predict!.classes)])), fallback: '#B8C2CF' } });
    }
    // processed outputs (top)
    if (done) {
      // By default show one result: the index if there is one, else the reference raster's aligned (or clipped) output.
      const outs = job!.outputs.filter((x) => x.preview).sort((a, b) => (a.role === 'index' ? -1 : b.role === 'index' ? 1 : 0));
      const hasIdx = outs.some((o) => o.role === 'index');
      const refId = job!.config.align_to || job!.config.dataset_ids[0];
      const refOut = outs.find((o) => o.role === 'aligned' && o.dataset_id === refId) || outs.find((o) => o.role === 'clipped' && o.dataset_id === refId) || outs[0];
      for (const o of outs) {
      const p = pref(`out:${o.file}`, { visible: hasIdx ? o.role === 'index' : o === refOut, opacity: 1 });
      out.push({ id: `out:${o.file}`, kind: 'image', url: `/api/v1/jobs/${job!.id}/files/${encodeURIComponent(o.preview!.file)}`, corners: o.preview!.corners, visible: view === 'processed' && p.visible, opacity: p.opacity });
      }
    }
    const allDs = (ds.data?.items || []) as Dataset[];
    const stacked = new Set(allDs.flatMap((d) => (d.origin === 'derived' ? d.derived_from || [] : [])));
    for (const d of allDs) {
      if (d.status !== 'ready' || !d.meta.map_ready || d.category === 'raster') continue;
      const p = pref(`ds:${d.id}`, { visible: d.category !== 'table', opacity: 1 });   // point tables start hidden
      const color = d.category === 'vector' ? '#F08A3E' : d.category === 'table' ? '#4FA3D9' : '#D35BC0';
      out.push({ id: `ds:${d.id}`, kind: 'geojson', title: d.name, data: `/api/v1/datasets/${d.id}/features.geojson`, visible: p.visible, opacity: p.opacity, color, fill: 0.06, width: d.meta.feature_count && d.meta.feature_count > 200 ? 1.2 : 2 });
    }
    out.push({ id: 'ws-boundary', kind: 'geojson', data: boundary, visible: pref('ws-boundary').visible, opacity: pref('ws-boundary').opacity, color: '#F4C542', fill: 0.03, width: 2, dashed: true });
    out.push({ id: 'labels', kind: 'labels', visible: labels, opacity: 0.95 });
    // Rasters: finer resolution drawn above coarser.
    const res = (d: Dataset) => (d.meta.resolution_m ? (d.meta.resolution_m[0] + d.meta.resolution_m[1]) / 2 : 1e9);
    for (const d of ([...(ds.data?.items || [])] as Dataset[]).sort((a, b) => res(a) - res(b))) {
      if (d.status !== 'ready' || d.category !== 'raster' || !d.meta.preview) continue;
      const p = pref(`ds:${d.id}`, { visible: !stacked.has(d.id), opacity: 1 });         // band files already stacked start hidden
      const hideForResults = done && view === 'processed' && processedIds.has(d.id);
      out.push({ id: `ds:${d.id}`, kind: 'image', url: `/api/v1/datasets/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}`, corners: d.meta.preview.corners, visible: p.visible && !hideForResults, opacity: p.opacity });
    }
    return out;
  }, [ds.data, boundary, layers, labels, job?.id, job?.status, view, stage, rl.predict?.id, rl.verify?.id]);

  useEffect(() => { if (map) map.whenReady().then(() => map.sync(overlays)); }, [map, overlays]);
}

// ------------------------------------------------------------------ map toolbar
function MapToolbar({ w, fs, toggleFs }: { w: Workspace | null; fs: boolean; toggleFs: () => void }) {
  const map = mapHandle.use((s) => s.map);
  const bearing = ws.use((s) => s.camera?.bearing || 0);
  const basemap = ws.use((s) => s.basemap);
  const labels = ws.use((s) => s.labels);
  const layers = ws.use((s) => s.layers);
  const ds = useDatasets(w?.id || null);
  const Btn = ({ label, onClick, children, disabled }: { label: string; onClick?: () => void; children: React.ReactNode; disabled?: boolean }) => (
    <button onClick={onClick} disabled={disabled || !map} aria-label={label} title={label} className="grid h-9 w-9 place-items-center text-fg-2 transition hover:bg-surface-2 hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent">{children}</button>
  );
  const BI: Record<BasemapId, any> = { satellite: LuSatellite, streets: LuMap, terrain: LuMountain };
  const dsLayers = (ds.data?.items || []).filter((d) => d.status === 'ready' && d.meta.map_ready).sort((a, b) => (a.origin === 'derived' ? -1 : 0) - (b.origin === 'derived' ? -1 : 0));
  const stackedIds = new Set((ds.data?.items || []).flatMap((d) => (d.origin === 'derived' ? d.derived_from || [] : [])));
  return (
    <div className="absolute right-3 top-3 z-[6] flex flex-col gap-2">
      <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
        <Btn label="Zoom in" onClick={() => map?.zoomBy(1)}><LuZoomIn className="h-4 w-4" /></Btn>
        <Btn label="Zoom out" onClick={() => map?.zoomBy(-1)}><LuMinus className="h-4 w-4" /></Btn>
        <Btn label="Reset north" onClick={() => map?.resetNorth()}><LuCompass className="h-4 w-4 transition-transform" style={{ transform: `rotate(${-bearing - 45}deg)` }} /></Btn>
      </div>
      <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
        <Btn label="Reset to workspace extent" disabled={!w?.bbox} onClick={() => w?.bbox && map?.fitBounds(w.bbox, { padding: LEFT_PAD })}><LuFocus className="h-4 w-4" /></Btn>
        <Btn label={fs ? 'Exit full screen' : 'Full-screen map'} onClick={toggleFs}>{fs ? <LuShrink className="h-4 w-4" /> : <LuExpand className="h-4 w-4" />}</Btn>
      </div>
      <MapTools />
      <Popover className="w-[290px] p-1.5" trigger={({ toggle, ref, open }) => (
        <button ref={ref} onClick={toggle} aria-label="Map layers" title="Map layers" className={cn('fv-tool grid h-9 w-9 place-items-center rounded-xl text-fg-2 transition hover:text-fg', open && 'text-indigo')}><LuLayers className="h-4 w-4" /></button>)}>
        {() => <>
          <div className="px-2 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[.14em] text-muted">Basemap</div>
          <div className="grid grid-cols-3 gap-1 px-1">
            {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => { const I = BI[id]; return (
              <button key={id} onClick={() => ws.set({ basemap: id })} aria-pressed={basemap === id} className={cn('flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium transition', basemap === id ? 'bg-indigo text-white' : 'text-fg-2 ring-1 ring-line hover:bg-surface-2')}><I className="h-4 w-4" />{BASEMAPS[id].name}</button>); })}
          </div>
          <MenuSep />
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.14em] text-muted">Layers</div>
          <LayerRow label="Place names" visible={labels} onToggle={() => ws.set({ labels: !labels })} />
          <ResultLayerRows layers={layers} />
          {w && <LayerRow label="Workspace boundary" visible={(layers['ws-boundary'] || { visible: true }).visible} onToggle={() => setLayer('ws-boundary', { visible: !(layers['ws-boundary'] || { visible: true }).visible })} />}
          {dsLayers.map((d) => { const def = { visible: d.category !== 'table' && !stackedIds.has(d.id), opacity: 1 }; const p = layers[`ds:${d.id}`] || def; return (
            <LayerRow key={d.id} label={d.name} sub={`${d.category_label}${stackedIds.has(d.id) ? ' · in a stacked scene' : ''}`} visible={p.visible} opacity={p.opacity} onToggle={() => setLayer(`ds:${d.id}`, { visible: !p.visible }, def)} onOpacity={(v) => setLayer(`ds:${d.id}`, { opacity: v }, def)} />); })}
          {!dsLayers.length && <p className="px-2 py-1.5 text-[11.5px] text-faint">Uploaded data appears here.</p>}
        </>}
      </Popover>
    </div>
  );
}

function ResultLayerRows({ layers }: { layers: Record<string, { visible: boolean; opacity: number }> }) {
  const res = useResultLayers();
  return <>
    {res.verify && (() => { const p = layers[res.verify.id] || { visible: true, opacity: 1 }; return <LayerRow label="Verification outcome" sub="Latest FasalVerify run, per parcel" visible={p.visible} opacity={p.opacity} onToggle={() => setLayer(res.verify!.id, { visible: !p.visible })} onOpacity={(v) => setLayer(res.verify!.id, { opacity: v })} />; })()}
    {res.predict && (() => { const p = layers[res.predict.id] || { visible: !res.verify, opacity: 1 }; return <LayerRow label="Estimated crop" sub="Latest approved-model predictions" visible={p.visible} opacity={p.opacity} onToggle={() => setLayer(res.predict!.id, { visible: !p.visible }, { visible: !res.verify, opacity: 1 })} onOpacity={(v) => setLayer(res.predict!.id, { opacity: v }, { visible: !res.verify, opacity: 1 })} />; })()}
  </>;
}

function MapTools() {
  const map = mapHandle.use((s) => s.map);
  const measure = ws.use((s) => s.measure);
  const identify = ws.use((s) => s.identify);
  const exportView = () => {
    const url = map?.exportPng();
    if (!url) { alert('This basemap does not allow exporting. Switch basemap and try again.'); return; }
    const a = document.createElement('a'); a.href = url; a.download = `map-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`; a.click();
  };
  const B = ({ on, label, onClick, children }: { on?: boolean; label: string; onClick: () => void; children: React.ReactNode }) => (
    <button onClick={onClick} disabled={!map} aria-pressed={on} aria-label={label} title={label} className={cn('grid h-9 w-9 place-items-center transition disabled:opacity-35', on ? 'bg-indigo text-white' : 'text-fg-2 hover:bg-surface-2 hover:text-fg')}>{children}</button>);
  return (
    <div className="fv-tool flex flex-col divide-y divide-line overflow-hidden rounded-xl">
      <B on={identify && measure === 'off'} label="Identify features (click the map)" onClick={() => ws.set({ identify: !identify, measure: 'off' })}><LuMousePointerClick className="h-4 w-4" /></B>
      <B on={measure === 'distance'} label="Measure distance" onClick={() => ws.set({ measure: measure === 'distance' ? 'off' : 'distance' })}><LuRuler className="h-4 w-4" /></B>
      <B on={measure === 'area'} label="Measure area" onClick={() => ws.set({ measure: measure === 'area' ? 'off' : 'area' })}><LuSpline className="h-4 w-4" /></B>
      <B label="Export map view as PNG" onClick={exportView}><LuImageDown className="h-4 w-4" /></B>
    </div>
  );
}

function IdentifyCard({ at, onClose }: { at: { x: number; y: number; items: { layer: string; title: string; properties: any }[] }; onClose: () => void }) {
  const it = at.items[0];
  const skip = new Set(['source', 'data_status']);
  const ORDER = ['outcome', 'case_status', 'parcel_id', 'crop_type', 'crop_type_confidence', 'sown_status', 'growth_stage', 'vigour', 'water_stress_ndmi', 'area_ha', 'NDVI_mean', 'NDMI_mean', 'S1_VH_dB_mean', 'valid_fraction'];
  const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const entries = Object.entries(it.properties || {}).filter(([k, v]) => v !== null && v !== '' && !skip.has(k) && k !== 'case_id' && !k.endsWith('_margin')).sort((a, b) => rank(a[0]) - rank(b[0])).slice(0, 16);
  return (
    <div className="absolute z-[12] w-[300px] animate-rise rounded-2xl bg-surface shadow-[var(--shadow-pop)] ring-1 ring-line" style={{ left: Math.min(at.x + 14, window.innerWidth), top: Math.max(8, at.y - 20) }}>
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5"><LuInfo className="h-4 w-4 text-cyan" /><span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-fg">{it.title}</span>{at.items.length > 1 && <span className="text-[10.5px] text-faint">+{at.items.length - 1} more layer{at.items.length > 2 ? 's' : ''}</span>}<button onClick={onClose} aria-label="Close" className="rounded p-0.5 text-faint hover:text-fg"><LuX className="h-3.5 w-3.5" /></button></div>
      <dl className="max-h-[280px] overflow-y-auto px-3.5 py-2">{entries.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 py-1 text-[12px]"><dt className="shrink-0 text-muted">{k.replace(/_/g, ' ')}</dt><dd className={cn('min-w-0 truncate text-right font-medium text-fg-2', k === 'outcome' && 'font-semibold')} style={k === 'outcome' ? { color: OUTCOME_COLORS[String(v)] } : undefined}>{k === 'outcome' ? OUTCOME_LABEL[String(v)] || String(v) : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(3)) : String(v)}</dd></div>))}</dl>
      {it.properties?.parcel_id && <div className="border-t border-line px-3.5 py-2 text-[11px] text-faint">Parcel-level values come from stored job outputs.</div>}
    </div>
  );
}

function Legend({ w }: { w: Workspace | null }) {
  const res = useResultLayers();
  const layers = ws.use((s) => s.layers);
  const vOn = res.verify && (layers[res.verify.id] || { visible: true }).visible;
  const pOn = res.predict && (layers[res.predict.id] || { visible: !res.verify }).visible;
  if (!w || (!vOn && !pOn)) return null;
  return (
    <div className="absolute right-[60px] top-3 z-[5] max-w-[240px] rounded-xl bg-surface/95 p-3 shadow-[var(--shadow-card)] ring-1 ring-line backdrop-blur">
      {vOn && <><div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">Verification outcome</div>
        {Object.entries(OUTCOME_LABEL).filter(([k]) => k === 'no_record' || res.verify!.outcomes[k]).map(([k, l]) => <div key={k} className="flex items-center gap-2 py-0.5 text-[11.5px] text-fg-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: OUTCOME_COLORS[k] }} />{l}{res.verify!.outcomes[k] !== undefined && <span className="ml-auto tabular-nums text-faint">{res.verify!.outcomes[k]}</span>}</div>)}</>}
      {pOn && <><div className={cn('mb-1 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted', vOn && 'mt-2')}>Estimated crop</div>
        {res.predict!.classes.map((c) => <div key={c} className="flex items-center gap-2 py-0.5 text-[11.5px] text-fg-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(c, res.predict!.classes) }} />{c}</div>)}</>}
    </div>
  );
}

function LayerRow({ label, sub, visible, opacity, onToggle, onOpacity }: { label: string; sub?: string; visible: boolean; opacity?: number; onToggle: () => void; onOpacity?: (v: number) => void }) {
  return (
    <div className="rounded-lg px-2 py-1.5 hover:bg-surface-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1"><span className={cn('block truncate text-[12.5px] font-medium', visible ? 'text-fg' : 'text-faint')}>{label}</span>{sub && <span className="block text-[10.5px] text-muted">{sub}</span>}</span>
        <button onClick={onToggle} aria-label={visible ? `Hide ${label}` : `Show ${label}`} aria-pressed={visible} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:text-fg">{visible ? <LuEye className="h-4 w-4" /> : <LuEyeOff className="h-4 w-4" />}</button>
      </div>
      {onOpacity && visible && <input type="range" min={0} max={100} value={Math.round((opacity ?? 1) * 100)} onChange={(e) => onOpacity(Number(e.target.value) / 100)} aria-label={`Opacity of ${label}`} className="fv-range mt-1 w-full" />}
    </div>
  );
}

function StatusBar() {
  const cursor = ws.use((s) => s.cursor);
  const zoom = ws.use((s) => s.camera?.zoom);
  const basemap = ws.use((s) => s.basemap);
  const fmt = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? p : n}`;
  return (
    <div className="fv-statusbar pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex h-8 items-center gap-3 border-t border-line bg-surface/90 px-3 text-[11.5px] text-muted backdrop-blur">
      <span className="w-[140px] shrink-0" aria-hidden />
      <span className="flex items-center gap-1.5 font-mono tabular-nums text-fg-2"><LuMapPin className="h-3 w-3 text-muted" />{cursor ? `${fmt(cursor.lat, 'N', 'S')}, ${fmt(cursor.lon, 'E', 'W')}` : 'Move the pointer over the map'}</span>
      {zoom !== undefined && <><span className="hidden sm:inline">·</span><span className="hidden tabular-nums sm:inline">Zoom {zoom.toFixed(1)}</span></>}
      <span className="hidden md:inline">·</span><span className="hidden md:inline">{BASEMAPS[basemap].name}</span>
      <span className="flex-1" /><span className="w-[24px] shrink-0" aria-hidden />
    </div>
  );
}

function EngineMissing() {
  return (
    <div className="absolute inset-0 z-[3] grid place-items-center p-6">
      <div className="max-w-md rounded-2xl bg-surface p-6 text-center shadow-[var(--shadow-pop)] ring-1 ring-line">
        <LuMap className="mx-auto h-7 w-7 text-indigo" />
        <h2 className="mt-3 text-[16px] font-semibold text-fg">The map engine isn't installed yet</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted">Stop the app and run <code className="rounded bg-surface-2 px-1">scripts\run-dev.ps1</code> again — it installs MapLibre and rebuilds.</p>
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
          <span className={cn('mt-1 hidden truncate text-[10px] font-medium tracking-tight sm:block', i === idx ? 'text-indigo' : i < idx ? 'text-fg-2' : 'text-faint')}>{s.label}</span>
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
  const width = stage === 'configure' || stage === 'results' ? 460 : stage === 'workspace' ? 440 : 420;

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
        {compact ? <button data-grip onClick={() => ws.set({ widget: { ...pos, mode: 'expanded' } })} className="min-w-0 flex-1 truncate py-1 text-left text-[12.5px] font-semibold text-fg">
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
