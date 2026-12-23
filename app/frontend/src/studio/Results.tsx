// Agricultural intelligence: the map is the interface. Real outputs only — predictions, verification, satellite layers
// rendered from the run's own rasters, and the approved model's training evaluation, each labelled for what it is.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuArrowRight, LuChevronRight, LuCrosshair, LuEye, LuEyeOff, LuInfo, LuLayers, LuMaximize2, LuMinus, LuPlus, LuScanLine, LuSearch, LuX } from 'react-icons/lu';
import { api, cn, fmtDate, navigate, useLocation, useQuery } from '../lib/core';
import { GisMap, loadMaplibre, type Overlay } from '../gis/map';
import { useActiveProject } from '../platform/store';
import { Count, Empty, Page, VERDICT, cropColor, reducedMotion } from './kit';
import { useJson, useResults } from './data';

type LayerMeta = { name: string; label: string; png: string; corners: number[][]; legend: { min: number; max: number; stops: [number, string][]; unit: string } | null; date: string | null; masked: boolean };
type Tab = 'summary' | 'verification' | 'model' | 'parcel';
const IDX: [string, string, string][] = [
  ['NDVI_mean', 'NDVI', 'Greenness'], ['NDWI_mean', 'NDWI', 'Surface water'], ['NDRE_mean', 'NDRE', 'Chlorophyll'], ['NDMI_mean', 'NDMI', 'Leaf water'],
  ['BSI_mean', 'BSI', 'Bare soil'], ['S1_VV_dB_mean', 'Sentinel-1 VV', 'dB'], ['S1_VH_dB_mean', 'Sentinel-1 VH', 'dB'],
];

export default function ResultsPage() {
  const { project } = useActiveProject();
  const r = useResults(project?.id || null);
  if (!project) return <Page eyebrow="Results" title="No active project"><Empty title="Choose or create a project" action={<button className="st-btn st-btn-primary" onClick={() => navigate('/project')}>Projects</button>} /></Page>;
  if (r.loading) return <div className="grid h-full place-items-center"><span className="h-6 w-6 rounded-full border-2 border-[var(--st-line-2)] border-t-[var(--st-accent)] st-spin" /></div>;
  if (!r.predictJob) return <Page eyebrow={`Results · ${project.name}`} title="No results yet"><Empty title="Run the AI model to see your area" body="Results appear here as an interactive map once the first run has finished." action={<button className="st-btn st-btn-primary" onClick={() => navigate('/run')}>Run AI model<LuArrowRight className="h-4 w-4" /></button>} /></Page>;
  return <Intelligence key={r.predictJob.id} r={r} projectId={project.id} />;
}

function Intelligence({ r, projectId }: { r: ReturnType<typeof useResults>; projectId: string }) {
  const { query } = useLocation();
  const holder = useRef<HTMLDivElement>(null);
  const [gm, setGm] = useState<GisMap | null>(null);
  const [mode, setMode] = useState<'crop' | 'verify' | 'none'>('crop');
  const [scene, setScene] = useState<string>('true_colour');
  const [sceneOp, setSceneOp] = useState(1);
  const [parcelOp, setParcelOp] = useState(0.62);
  const [tab, setTab] = useState<Tab>('summary');
  const [sel, setSel] = useState<any | null>(null);
  const [stage, setStage] = useState(0);            // reveal: 0 nothing, 1 imagery, 2 parcels, 3 stats
  const [layersOpen, setLayersOpen] = useState(true);
  const pj = r.predictJob;
  const summary = useQuery<any>(`st:psum:${pj.id}`, () => api(`/jobs/${pj.id}/prediction-summary`), { staleMs: 60000 });
  const layers = useQuery<{ items: { name: string; label: string; url: string }[] }>(r.featuresJobId ? `st:layers:${r.featuresJobId}` : null, () => api(`/jobs/${r.featuresJobId}/layers`), { staleMs: 600000 });
  const meta = useQuery<LayerMeta>(r.featuresJobId && scene ? `st:layer:${r.featuresJobId}:${scene}` : null, () => api(`/jobs/${r.featuresJobId}/layers/${scene}`), { staleMs: 600000 });
  const pred = useJson<any>(r.predictUrl);
  const ver = useJson<any>(r.verifyUrl);
  const classes = r.classes;
  const reveal = query.get('reveal') === '1' || (() => { try { return localStorage.getItem(`fv.revealed.${pj.id}`) !== '1'; } catch { return false; } })();

  // map
  useEffect(() => {
    let dead = false; let m: GisMap | null = null;
    loadMaplibre().then((ml) => {
      if (dead || !holder.current) return;
      m = new GisMap(ml, holder.current, { basemap: 'satellite', camera: null, events: {} });
      m.whenReady().then(() => { if (!dead) setGm(m); });
    }).catch(() => {});
    return () => { dead = true; m?.destroy(); };
  }, []);
  // reveal sequence: fly in → imagery → parcels sweep in → numbers
  const bounds = useMemo(() => { const c = meta.data?.corners; if (c) return [c[0][0], c[2][1], c[1][0], c[0][1]]; return null; }, [meta.data?.corners?.[0]?.[0]]);
  const started = useRef(false);
  useEffect(() => {
    if (!gm || !pred || started.current) return;
    let b = bounds; if (!b) { const xs: number[] = [], ys: number[] = []; for (const f of pred.features.slice(0, 400)) { const walk = (c: any) => { if (typeof c[0] === 'number') { xs.push(c[0]); ys.push(c[1]); } else c.forEach(walk); }; walk(f.geometry.coordinates); } b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
    started.current = true;
    const fast = !reveal || reducedMotion();
    const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    if (!fast) gm.map.jumpTo({ center: c, zoom: 6.2, pitch: 0 });
    gm.fitBounds(b, { padding: { top: 70, bottom: 70, left: 70, right: 70 }, duration: fast ? 0 : 2600, maxZoom: 15.5 });
    const T = fast ? [0, 0, 0] : [1500, 3300, 5200];
    setTimeout(() => setStage(1), T[0]); setTimeout(() => setStage(2), T[1]); setTimeout(() => setStage(3), T[2]);
    try { localStorage.setItem(`fv.revealed.${pj.id}`, '1'); } catch { /* ignore */ }
  }, [gm, !!pred, bounds?.[0]]);
  // overlays
  useEffect(() => {
    if (!gm) return;
    const list: Overlay[] = [];
    const parcelVisible = stage >= 2;
    if (r.verifyUrl) list.push({ id: `st:verify:${r.verifyRun?.id}`, kind: 'geojson', title: 'Verification', data: r.verifyUrl, visible: parcelVisible && mode === 'verify', opacity: parcelOp, color: '#7B8794', fill: 0.95, width: 0.8,
      colorBy: { prop: 'outcome', stops: Object.fromEntries(Object.entries(VERDICT).map(([k, v]) => [k, v.color])), fallback: '#B4BCC6' }, fx: { reveal: true, pulse: { prop: 'outcome', value: 'discrepancy', color: VERDICT.discrepancy.color } } });
    if (r.predictUrl) list.push({ id: `st:crop:${pj.id}`, kind: 'geojson', title: 'Crop classification', data: r.predictUrl, visible: parcelVisible && mode !== 'none', opacity: mode === 'verify' ? 0 : parcelOp, color: '#ffffff', fill: 0.95, width: 0.7,
      colorBy: { prop: 'crop_type', stops: Object.fromEntries(classes.map((c) => [c, cropColor(c, classes)])), fallback: '#9AA3AD' }, fx: { reveal: true } });
    if (meta.data) list.push({ id: `st:scene:${scene}`, kind: 'image', title: meta.data.label, url: meta.data.png, corners: meta.data.corners, visible: stage >= 1, opacity: sceneOp });
    gm.sync(list);
  }, [gm, stage, mode, scene, sceneOp, parcelOp, meta.data?.png, r.predictUrl, r.verifyUrl, classes.join()]);
  // imagery fade-in
  useEffect(() => {
    if (!gm || stage !== 1 || !meta.data || reducedMotion()) return;
    const id = `st:scene:${scene}::img`; const t0 = performance.now();
    const tick = (t: number) => { if (gm.dead) return; const u = Math.min(1, (t - t0) / 1200); if (gm.map.getLayer(id)) gm.map.setPaintProperty(id, 'raster-opacity', u * sceneOp); if (u < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, [gm, stage]);
  // clicks and hover
  useEffect(() => {
    if (!gm) return;
    const click = (e: any) => {
      const hit = gm.identify(e.point).find((x) => x.properties?.parcel_id !== undefined);
      gm.selectAt(e.point, false);
      if (hit) { const pid = String(hit.properties.parcel_id); const p = pred?.features.find((f: any) => String(f.properties.parcel_id) === pid)?.properties || hit.properties; const v = ver?.features.find((f: any) => String(f.properties.parcel_id) === pid)?.properties; setSel({ ...p, ...(v ? { outcome: v.outcome, village: v.village, case_id: v.case_id } : {}) }); setTab('parcel'); }
    };
    const move = (e: any) => { gm.hoverAt(e.point); gm.map.getCanvas().style.cursor = gm.identify(e.point).length ? 'pointer' : ''; };
    gm.map.on('click', click); gm.map.on('mousemove', move);
    return () => { gm.map.off('click', click); gm.map.off('mousemove', move); };
  }, [gm, pred, ver]);
  const focus = (pid: string) => {
    if (!gm || !pred) return;
    const f = pred.features.find((x: any) => String(x.properties.parcel_id) === pid); if (!f) return;
    const xs: number[] = [], ys: number[] = []; const walk = (c: any) => { if (typeof c[0] === 'number') { xs.push(c[0]); ys.push(c[1]); } else c.forEach(walk); }; walk(f.geometry.coordinates);
    gm.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { maxZoom: 16.5, padding: 160, duration: 1100 });
    const v = ver?.features.find((x: any) => String(x.properties.parcel_id) === pid)?.properties;
    setSel({ ...f.properties, ...(v ? { outcome: v.outcome, village: v.village, case_id: v.case_id } : {}) }); setTab('parcel');
  };
  const noRecord = useMemo(() => (ver?.features || []).filter((f: any) => f.properties.outcome === 'no_record').length, [ver]);

  return (
    <div className="flex h-full">
      {/* map ~68% */}
      <div className="relative min-w-0" style={{ flex: "2.15 1 0%" }}>
        <div className="absolute inset-0"><div ref={holder} className="h-full w-full bg-[#0E1E26]" /></div>
        <MapSearch gm={gm} onPick={focus} />
        <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
          {[[LuPlus, 'Zoom in', () => gm?.zoomBy(1)], [LuMinus, 'Zoom out', () => gm?.zoomBy(-1)], [LuMaximize2, 'Fit the study area', () => bounds && gm?.fitBounds(bounds, { padding: 70 })], [LuScanLine, 'Replay the satellite scan', () => gm?.replayReveal()]].map(([I, l, f]: any) => (
            <button key={l} onClick={f} aria-label={l} title={l} className="st-glass grid h-9 w-9 place-items-center rounded-[10px] text-[var(--st-ink-2)] hover:text-[var(--st-ink)]"><I className="h-4 w-4" /></button>))}
        </div>
        <LayerPanel open={layersOpen} setOpen={setLayersOpen} layers={layers.data?.items || []} scene={scene} setScene={setScene} sceneOp={sceneOp} setSceneOp={setSceneOp}
          mode={mode} setMode={setMode} parcelOp={parcelOp} setParcelOp={setParcelOp} hasVerify={!!r.verifyUrl} meta={meta.data || null} />
        <Legend mode={mode} classes={classes} summary={summary.data} outcomes={{ ...(r.verifyRun?.summary?.outcomes || {}), ...(noRecord ? { no_record: noRecord } : {}) }} />
        {stage < 2 && <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 text-center"><span className="st-glass st-fade inline-block px-4 py-2 text-[13.5px] font-medium text-[var(--st-ink-2)]">{stage === 0 ? 'Flying to the study area…' : 'Revealing satellite imagery…'}</span></div>}
      </div>
      {/* intelligence panel ~32% */}
      <aside className="flex w-[min(470px,36vw)] min-w-[360px] flex-col border-l border-[var(--st-line)] bg-white">
        <div className="flex gap-1 border-b border-[var(--st-line)] px-3 pt-3">
          {([['summary', 'Summary'], ['verification', 'Verification'], ['model', 'Model'], ['parcel', 'Parcel']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={cn('relative h-10 px-3 text-[14px] font-medium transition-colors', tab === k ? 'text-[var(--st-ink)]' : 'text-[var(--st-muted)] hover:text-[var(--st-ink)]')}>
              {l}{tab === k && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[var(--st-accent)]" />}</button>))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {tab === 'summary' && <SummaryTab show={stage >= 3} s={summary.data} pj={pj} classes={classes} />}
          {tab === 'verification' && <VerificationTab run={r.verifyRun} noRecord={noRecord} onPick={focus} onShow={() => setMode('verify')} />}
          {tab === 'model' && <ModelTab s={summary.data} />}
          {tab === 'parcel' && <ParcelTab p={sel} fjId={r.featuresJobId} runId={r.verifyRun?.id} meta={meta.data || null} classes={classes} />}
        </div>
        <div className="border-t border-[var(--st-line)] p-4"><button className="st-btn st-btn-primary h-11 w-full" onClick={() => navigate('/report')}>Generate report<LuArrowRight className="h-4 w-4" /></button></div>
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ map furniture
function MapSearch({ gm, onPick }: { gm: GisMap | null; onPick: (pid: string) => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<{ title: string; label: string; bounds: number[] }[]>([]);
  useEffect(() => { if (!gm || q.trim().length < 2) { setHits([]); return; } setHits(gm.search(q, 6)); }, [q, gm]);
  return (
    <div className="absolute left-1/2 top-3 z-10 w-[min(420px,60%)] -translate-x-1/2">
      <div className="st-glass flex h-11 items-center gap-2 px-3"><LuSearch className="h-4 w-4 text-[var(--st-muted)]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parcel ID or village" className="h-full min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--st-ink)] outline-none placeholder:text-[var(--st-faint)]" />
        {q && <button onClick={() => setQ('')} aria-label="Clear"><LuX className="h-4 w-4 text-[var(--st-muted)]" /></button>}</div>
      {!!hits.length && <div className="st-glass mt-1.5 overflow-hidden p-1">{hits.map((h, i) => (
        <button key={i} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-black/[.04]" onClick={() => { const m = /parcel id: (.*)$/i.exec(h.label); if (m) onPick(m[1]); else gm?.fitBounds(h.bounds, { maxZoom: 16 }); setQ(''); }}>
          <LuCrosshair className="h-3.5 w-3.5 text-[var(--st-accent)]" /><span className="truncate text-[var(--st-ink)]">{h.label}</span><span className="ml-auto text-[12px] text-[var(--st-muted)]">{h.title}</span></button>))}</div>}
    </div>
  );
}

function LayerPanel(p: { open: boolean; setOpen: (v: boolean) => void; layers: { name: string; label: string }[]; scene: string; setScene: (s: string) => void; sceneOp: number; setSceneOp: (v: number) => void;
  mode: 'crop' | 'verify' | 'none'; setMode: (m: any) => void; parcelOp: number; setParcelOp: (v: number) => void; hasVerify: boolean; meta: LayerMeta | null }) {
  if (!p.open) return <button onClick={() => p.setOpen(true)} className="st-glass absolute left-3 top-3 z-10 flex h-11 items-center gap-2 px-3 text-[13.5px] font-medium text-[var(--st-ink)]"><LuLayers className="h-4 w-4" />Layers</button>;
  return (
    <div className="st-glass st-left absolute left-3 top-3 z-10 w-[268px] p-3">
      <div className="mb-2 flex items-center justify-between"><span className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--st-ink)]"><LuLayers className="h-4 w-4" />Layers</span><button onClick={() => p.setOpen(false)} aria-label="Close layers"><LuX className="h-4 w-4 text-[var(--st-muted)]" /></button></div>
      <div className="text-[11.5px] font-semibold uppercase tracking-[.1em] text-[var(--st-muted)]">Parcels</div>
      <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#EEF2F6] p-0.5">{([['crop', 'Crop'], ['verify', 'Verification'], ['none', 'Off']] as const).map(([k, l]) => (
        <button key={k} disabled={k === 'verify' && !p.hasVerify} onClick={() => p.setMode(k)} className={cn('h-8 rounded-md text-[12.5px] font-medium transition disabled:opacity-40', p.mode === k ? 'bg-white text-[var(--st-ink)] shadow-sm' : 'text-[var(--st-muted)]')}>{l}</button>))}</div>
      <Slider label="Parcel opacity" v={p.parcelOp} set={p.setParcelOp} />
      <div className="mt-3 text-[11.5px] font-semibold uppercase tracking-[.1em] text-[var(--st-muted)]">Satellite</div>
      <div className="mt-1.5 grid grid-cols-2 gap-1">{p.layers.map((l) => (
        <button key={l.name} onClick={() => p.setScene(l.name)} className={cn('h-8 truncate rounded-md px-2 text-left text-[12.5px] font-medium transition', p.scene === l.name ? 'bg-[var(--st-ink)] text-white' : 'bg-white/70 text-[var(--st-ink-2)] hover:bg-white')}>{l.label}</button>))}
        {!p.layers.length && <span className="col-span-2 text-[12px] text-[var(--st-muted)]">No satellite layers for this run.</span>}</div>
      <Slider label="Imagery opacity" v={p.sceneOp} set={p.setSceneOp} />
      {p.meta?.legend && <div className="mt-2"><div className="h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${p.meta.legend.stops.map((s) => s[1]).join(',')})` }} />
        <div className="mt-0.5 flex justify-between text-[11px] text-[var(--st-muted)]"><span>{p.meta.legend.min}{p.meta.legend.unit}</span><span>{p.meta.legend.max}{p.meta.legend.unit}</span></div></div>}
      <div className="mt-3 rounded-lg bg-white/70 px-2.5 py-2 text-[11.5px] leading-snug text-[var(--st-muted)]">
        <b className="text-[var(--st-ink-2)]">Observation date:</b> {p.meta?.date ? fmtDate(p.meta.date) : 'not recorded in the file names'}. One date in this run, so there is no time slider; add images from more dates to compare the season.{p.meta?.masked ? ' Cloud and shadow removed with SCL.' : ''}</div>
    </div>
  );
}
function Slider({ label, v, set }: { label: string; v: number; set: (v: number) => void }) {
  return <label className="mt-2 flex items-center gap-2 text-[12px] text-[var(--st-muted)]"><span className="w-[92px]">{label}</span><input type="range" min={0} max={1} step={0.05} value={v} onChange={(e) => set(Number(e.target.value))} className="h-1 flex-1 accent-[#167D78]" /></label>;
}
function Legend({ mode, classes, summary, outcomes }: { mode: string; classes: string[]; summary: any; outcomes: Record<string, number> }) {
  if (mode === 'none') return null;
  const items = mode === 'verify' ? Object.entries(VERDICT).filter(([k]) => outcomes[k]).map(([k, v]) => [v.label, v.color, outcomes[k]] as const)
    : (summary?.crops || classes.map((c: string) => ({ crop: c }))).map((c: any) => [c.crop, cropColor(c.crop, classes), c.parcels] as const);
  return (
    <div className="st-glass absolute bottom-8 left-3 z-10 max-w-[60%] px-3 py-2.5">
      <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-[.1em] text-[var(--st-muted)]">{mode === 'verify' ? 'Verification' : 'Predicted crop'}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">{items.map(([l, c, n]) => <span key={l} className="flex items-center gap-1.5 text-[12.5px] text-[var(--st-ink-2)]"><i className="h-3 w-3 rounded-[3px]" style={{ background: c }} />{l}{n !== undefined && <b className="st-num font-semibold text-[var(--st-ink)]">{n}</b>}</span>)}</div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ panel tabs
const H = ({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) => <div className="mb-3"><h3 className="text-[13px] font-semibold uppercase tracking-[.1em] text-[var(--st-muted)]">{children}</h3>{note && <p className="mt-0.5 text-[12px] text-[var(--st-faint)]">{note}</p>}</div>;

function SummaryTab({ show, s, pj, classes }: { show: boolean; s: any; pj: any; classes: string[] }) {
  if (!s) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-[#F1F4F7]" />)}</div>;
  const area = (s.crops || []).reduce((a: number, c: any) => a + c.area_ha, 0);
  const w = s.weather?.indicators;
  return (
    <div className={cn(!show && 'opacity-0')} style={{ transition: 'opacity .6s' }}>
      <H note={`Inference statistics from the run of ${fmtDate(pj.finished_at, true)}.`}>This run</H>
      <div className="grid grid-cols-2 gap-3">
        {[['Parcels analysed', s.parcels, 0, ''], ['Classified area', area, 0, ' ha'], ['Classified parcels', s.assessed, 0, ''], ['Not classified', s.not_assessable, 0, '']].map(([l, v, d, u]: any, i) => (
          <div key={l} className="st-in rounded-xl border border-[var(--st-line)] p-3.5" style={{ animationDelay: `${i * 90}ms` }}>
            <div className="text-[12.5px] text-[var(--st-muted)]">{l}</div>
            <div className="mt-1 text-[26px] font-semibold tracking-[-0.03em] text-[var(--st-ink)]">{show ? <Count to={v} decimals={d} suffix={u} /> : '—'}</div></div>))}
      </div>
      <div className="mt-6"><H>Crop distribution by area</H>
        <div className="flex h-3 overflow-hidden rounded-full">{(s.crops || []).map((c: any, i: number) => <i key={c.crop} className="block h-full" style={{ width: `${(c.area_ha / (area || 1)) * 100}%`, background: cropColor(c.crop, classes), transformOrigin: 'left', animation: show ? `st-bar .9s cubic-bezier(.16,1,.3,1) ${i * 120}ms both` : undefined }} />)}</div>
        <table className="mt-3 w-full text-[13.5px]"><thead><tr className="text-left text-[12px] text-[var(--st-muted)]"><th className="py-1 font-medium">Crop</th><th className="font-medium text-right">Parcels</th><th className="font-medium text-right">Area</th><th className="font-medium text-right">Share</th></tr></thead>
          <tbody>{(s.crops || []).map((c: any) => <tr key={c.crop} className="border-t border-[var(--st-line)]"><td className="py-2"><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: cropColor(c.crop, classes) }} />{c.crop}</span></td>
            <td className="st-num text-right">{c.parcels}</td><td className="st-num text-right">{c.area_ha.toFixed(1)} ha</td><td className="st-num text-right text-[var(--st-muted)]">{((c.area_ha / (area || 1)) * 100).toFixed(0)}%</td></tr>)}</tbody></table>
        <p className="mt-2 text-[12px] text-[var(--st-muted)]">{s.low_confidence} parcels have a vote share below 0.60 and are treated as inconclusive in verification.</p>
      </div>
      {w && <div className="mt-6 rounded-xl bg-[#F6F8FA] p-3.5 text-[12.5px] leading-relaxed text-[var(--st-ink-2)]"><b>Environmental context</b> ({s.weather.period}): {w.rain_total_mm} mm rain, {w.rain_last30_mm} mm in the last 30 days, longest dry spell {w.longest_dry_spell_last60_days} days. Context only — weather is not a model input.</div>}
    </div>
  );
}

function VerificationTab({ run, noRecord, onPick, onShow }: { run: any; noRecord: number; onPick: (pid: string) => void; onShow: () => void }) {
  const cases = useQuery<any>(run ? `st:disc:${run.id}` : null, () => api(`/verification/${run.id}/cases?outcome=discrepancy&limit=12`), { staleMs: 30000 });
  useEffect(() => { onShow(); }, []);
  if (!run) return <Empty title="No verification yet" body="Upload crop survey records and run the model again to compare declarations with the estimates." />;
  const oc: Record<string, number> = { ...(run.summary?.outcomes || {}), ...(noRecord ? { no_record: noRecord } : {}) };
  const tot = Object.values(oc).reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <H note="Estimates compared with crop survey declarations. These are model estimates, not official ground truth.">Verification</H>
      <div className="space-y-2.5">{Object.entries(VERDICT).filter(([k]) => oc[k] !== undefined).map(([k, v], i) => (
        <div key={k} className="st-in" style={{ animationDelay: `${i * 80}ms` }} title={v.hint}>
          <div className="flex items-baseline justify-between text-[13.5px]"><span className="flex items-center gap-2 font-medium text-[var(--st-ink)]"><i className="h-2.5 w-2.5 rounded-full" style={{ background: v.color }} />{v.label}</span><span className="st-num text-[var(--st-ink)]"><b>{oc[k]}</b> <span className="text-[var(--st-muted)]">· {((oc[k] / tot) * 100).toFixed(0)}%</span></span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#EEF2F6]"><i className="block h-full rounded-full" style={{ width: `${(oc[k] / tot) * 100}%`, background: v.color, transformOrigin: 'left', animation: `st-bar .9s cubic-bezier(.16,1,.3,1) ${200 + i * 100}ms both` }} /></div>
          <div className="mt-0.5 text-[12px] text-[var(--st-muted)]">{v.hint}</div>
        </div>))}</div>
      {run.summary?.synthetic && <p className="mt-4 rounded-lg bg-[#FFF4E0] px-3 py-2 text-[12.5px] text-[#9A6A12]">The declarations in this run are synthetic test data, so these counts test the workflow only.</p>}
      <div className="mt-6"><H>Highest-priority discrepancies</H>
        <div className="divide-y divide-[var(--st-line)]">{(cases.data?.items || []).map((c: any) => (
          <button key={c.id} onClick={() => onPick(c.parcel_id)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-[#FAFBFD]">
            <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium text-[var(--st-ink)]">{c.parcel_id} <span className="font-normal text-[var(--st-muted)]">· {c.evidence?.village || '—'}</span></span>
              <span className="block truncate text-[12.5px] text-[var(--st-muted)]">{(c.reasons || [])[0]}</span></span>
            <LuChevronRight className="h-4 w-4 text-[var(--st-faint)]" /></button>))}</div>
      </div>
    </div>
  );
}

function ModelTab({ s }: { s: any }) {
  const card = s?.models?.find((m: any) => m.name?.toLowerCase().includes('crop')) || s?.models?.[0];
  const m = useQuery<any>(card ? `plat:model:${card.id}` : null, () => api(`/models/${card.id}`), { staleMs: 60000 });
  if (!card) return <Empty title="No model information" />;
  const mt = m.data?.metrics || {}; const tr = m.data?.training || {};
  const M = [['Accuracy', mt.accuracy, 'Share of test parcels whose crop was right.'], ['Macro-F1', mt.macro_f1, 'Average F1 over crops: every crop counts equally, rare ones included.'], ["Cohen's kappa", mt.kappa, 'Agreement beyond chance: 0 is guessing, 1 is perfect.']];
  return (
    <div>
      <H note={`Training evaluation of ${card.name}: spatial cross-validation on ${tr.used ?? '…'} labelled parcels, holding out whole 1 km blocks. Not computed from this run.`}>Model evaluation</H>
      {tr.synthetic_labels && <p className="mb-3 rounded-lg bg-[#FFF4E0] px-3 py-2 text-[12.5px] text-[#9A6A12]">Trained on synthetic labels: these scores test the pipeline, not real-world accuracy.</p>}
      <div className="space-y-3">{M.map(([l, v, d]: any, i) => (
        <div key={l} className="st-in rounded-xl border border-[var(--st-line)] p-3.5" style={{ animationDelay: `${i * 90}ms` }}>
          <div className="flex items-baseline justify-between"><span className="text-[14px] font-medium text-[var(--st-ink)]">{l}</span><span className="text-[24px] font-semibold tracking-[-0.03em] text-[var(--st-ink)]">{v === undefined ? '—' : <Count to={v} decimals={2} />}</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#EEF2F6]"><i className="block h-full rounded-full bg-[var(--st-accent)]" style={{ width: `${(v || 0) * 100}%`, transformOrigin: 'left', animation: 'st-bar 1s cubic-bezier(.16,1,.3,1) both' }} /></div>
          <p className="mt-1.5 text-[12px] text-[var(--st-muted)]">{d}</p></div>))}</div>
      {!!mt.per_class?.length && <div className="mt-6"><H note="F1 balances precision (when the model says this crop, how often it is right) and recall (how many of this crop it finds).">Per crop</H>
        {mt.per_class.map((c: any) => <div key={c.class} className="mb-2.5"><div className="flex justify-between text-[13px]"><span className="flex items-center gap-2 text-[var(--st-ink)]"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: cropColor(c.class) }} />{c.class}</span>
          <span className="st-num text-[var(--st-muted)]">P {c.precision.toFixed(2)} · R {c.recall.toFixed(2)} · <b className="text-[var(--st-ink)]">F1 {c.f1.toFixed(2)}</b></span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#EEF2F6]"><i className="block h-full rounded-full" style={{ width: `${c.f1 * 100}%`, background: cropColor(c.class) }} /></div></div>)}</div>}
      {mt.confusion && <div className="mt-6"><H note="Rows: crop observed in the field. Columns: crop the model said. The diagonal is correct.">Confusion matrix</H>
        <div className="overflow-x-auto"><table className="text-[12px]"><thead><tr><th />{mt.confusion.labels.map((l: string) => <th key={l} className="px-1 pb-1 font-medium text-[var(--st-muted)]" title={l}>{l.split(' ')[0]}</th>)}</tr></thead>
          <tbody>{mt.confusion.matrix.map((row: number[], i: number) => { const mx = Math.max(1, ...mt.confusion.matrix.flat()); return (
            <tr key={i}><th className="pr-2 text-left font-medium text-[var(--st-ink-2)]">{mt.confusion.labels[i].split(' ')[0]}</th>{row.map((v, j) => (
              <td key={j} className="p-0.5"><div className="st-num grid h-8 min-w-[40px] place-items-center rounded-md font-semibold" style={{ background: i === j ? `rgba(22,125,120,${0.15 + 0.85 * v / mx})` : v ? `rgba(200,67,79,${0.08 + 0.5 * v / mx})` : '#F4F6F9', color: i === j && v / mx > 0.45 ? '#fff' : i === j ? '#172B3A' : v ? '#9B2C36' : '#B4BCC6' }}>{v}</div></td>))}</tr>); })}</tbody></table></div></div>}
    </div>
  );
}

function ParcelTab({ p, fjId, runId, meta, classes }: { p: any; fjId: string | null; runId?: string; meta: LayerMeta | null; classes: string[] }) {
  const row = useQuery<any>(p && fjId ? `st:frow:${fjId}:${p.parcel_id}` : null, () => api(`/jobs/${fjId}/table?role=features&q=${encodeURIComponent(p.parcel_id)}&limit=20`), { staleMs: 600000 });
  const cs = useQuery<any>(p && runId ? `st:case:${runId}:${p.parcel_id}` : null, () => api(`/verification/${runId}/cases?q=${encodeURIComponent(p.parcel_id)}&limit=5`), { staleMs: 60000 });
  if (!p) return <div className="grid h-full place-items-center text-center"><div><LuInfo className="mx-auto h-6 w-6 text-[var(--st-faint)]" /><p className="mt-2 text-[14px] text-[var(--st-muted)]">Click a parcel on the map, or pick a discrepancy in Verification.</p></div></div>;
  const f = (row.data?.rows || []).find((x: any) => String(x.parcel_id) === String(p.parcel_id)) || {};
  const c = (cs.data?.items || []).find((x: any) => String(x.parcel_id) === String(p.parcel_id));
  const e = c?.evidence || {};
  const v = VERDICT[p.outcome] || null;
  const conf = Number(p.crop_type_confidence);
  const num = (x: any) => (x === '' || x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x));
  return (
    <div key={p.parcel_id} className="st-in">
      <div className="flex items-start justify-between gap-3">
        <div><div className="text-[12.5px] text-[var(--st-muted)]">Parcel{p.village || e.village ? ` · ${p.village || e.village}` : ''}</div><div className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--st-ink)]">{p.parcel_id}</div></div>
        {v && <span className="mt-1 rounded-lg px-2.5 py-1 text-[12.5px] font-semibold text-white" style={{ background: v.color }}>{v.label}</span>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-[var(--st-line)] p-3"><div className="text-[12px] text-[var(--st-muted)]">Predicted crop</div><div className="mt-0.5 flex items-center gap-2 text-[16px] font-semibold text-[var(--st-ink)]"><i className="h-3 w-3 rounded-sm" style={{ background: cropColor(p.crop_type, classes) }} />{p.crop_type || 'Not classified'}</div>
          {Number.isFinite(conf) && <><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EEF2F6]"><i className="block h-full rounded-full bg-[var(--st-accent)]" style={{ width: `${conf * 100}%` }} /></div><div className="mt-1 text-[12px] text-[var(--st-muted)]">Vote share {(conf * 100).toFixed(0)}% of trees</div></>}</div>
        <div className="rounded-xl border border-[var(--st-line)] p-3"><div className="text-[12px] text-[var(--st-muted)]">Declared crop</div><div className="mt-0.5 text-[16px] font-semibold text-[var(--st-ink)]">{e.declared_crop || (c ? 'None declared' : runId ? 'No declaration' : '—')}</div>
          <div className="mt-2 text-[12px] text-[var(--st-muted)]">{num(p.area_ha) !== null ? `${num(p.area_ha)!.toFixed(2)} ha mapped` : ''}{num(e.declared_area_ha) !== null ? ` · ${e.declared_area_ha} ha declared` : ''}</div></div>
      </div>
      {c && !!c.reasons?.length && <div className="mt-3 rounded-xl bg-[#F6F8FA] p-3 text-[13px] leading-relaxed text-[var(--st-ink-2)]"><b className="text-[var(--st-ink)]">Why:</b> {c.reasons.join(' ')}</div>}
      <div className="mt-5"><H note={`Parcel averages from the run's imagery${meta?.date ? ` of ${fmtDate(meta.date)}` : ''}.`}>Satellite evidence</H>
        <div className="divide-y divide-[var(--st-line)]">{IDX.map(([k, l, d]) => { const x = num(f[k] ?? p[k]); if (x === null) return null; return (
          <div key={k} className="flex items-center justify-between py-2 text-[13.5px]"><span className="text-[var(--st-ink-2)]">{l} <span className="text-[12px] text-[var(--st-faint)]">{d !== 'dB' ? d : ''}</span></span><span className="st-num font-semibold text-[var(--st-ink)]">{x.toFixed(k.startsWith('S1') ? 1 : 3)}{k.startsWith('S1') ? ' dB' : ''}</span></div>); })}
          {[['Valid pixels', num(f.valid_fraction ?? p.valid_fraction), (x: number) => `${(x * 100).toFixed(0)}%`], ['Cloud masked', num(f.cloud_fraction), (x: number) => `${(x * 100).toFixed(0)}%`]].map(([l, x, fmt]: any) => x === null ? null : <div key={l} className="flex justify-between py-2 text-[13.5px]"><span className="text-[var(--st-ink-2)]">{l}</span><span className="st-num font-semibold text-[var(--st-ink)]">{fmt(x)}</span></div>)}
          {p.vigour && <div className="flex justify-between py-2 text-[13.5px]"><span className="text-[var(--st-ink-2)]">Vigour vs same crop</span><span className="font-semibold text-[var(--st-ink)]">{p.vigour}</span></div>}
          {p.water_stress_ndmi && <div className="flex justify-between py-2 text-[13.5px]"><span className="text-[var(--st-ink-2)]">Water-stress signal</span><span className="font-semibold text-[var(--st-ink)]">{p.water_stress_ndmi}</span></div>}
        </div>
        {row.loading && <div className="mt-2 h-24 animate-pulse rounded-xl bg-[#F1F4F7]" />}
      </div>
      <div className="mt-5 rounded-xl border border-dashed border-[var(--st-line-2)] p-3 text-[12.5px] text-[var(--st-muted)]">Supporting evidence: {c?.evidence?.field_observation ? `field observation recorded (${c.evidence.field_observation.crop || 'no crop'})` : 'no field photo or observation linked to this parcel yet'}. Officers record visits on approved worklists.</div>
      <button className="st-btn st-btn-ghost mt-4 h-9 w-full" onClick={() => navigate('/map')}><LuEye className="h-4 w-4" />Open in the full GIS workspace</button>
    </div>
  );
}
export { LuEyeOff };
