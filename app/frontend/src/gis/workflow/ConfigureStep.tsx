import React, { useEffect, useMemo, useState } from 'react';
import { LuSlidersHorizontal, LuPlay, LuCheck, LuTriangleAlert, LuInfo, LuSave, LuLeaf } from 'react-icons/lu';
import { api, cn, invalidate } from '../../lib/core';
import { Switch, toast } from '../../components/ui';
import type { Workspace } from '../../earth/data';
import { extentCover, fmtArea, fmtRes, jobsKey, type Dataset, type Job, type JobConfig } from '../api';
import { go, ws } from '../store';
import { CAT_ICON } from './DataStep';
import { Footer, Primary, Secondary, Section, StepHeader, useAois, useDatasets } from './shared';

const sel = 'h-8 w-full rounded-lg bg-surface px-2 text-[12.5px] text-fg outline-none ring-1 ring-line focus:ring-2 focus:ring-indigo/50';

function readiness(d: Dataset, cover: number | null): { ok: boolean; label: string; tone: 'ok' | 'warn' | 'bad' | 'ref' } {
  if (d.status !== 'ready') return { ok: false, label: d.status === 'failed' ? 'Could not be read' : 'Not ready', tone: 'bad' };
  if (d.category !== 'raster') return { ok: true, label: 'Reference layer only', tone: 'ref' };
  if (!d.meta.map_ready) return { ok: false, label: d.meta.note || 'Not georeferenced', tone: 'bad' };
  if (!cover) return { ok: false, label: 'Outside the area', tone: 'bad' };
  if (cover < 0.999) return { ok: true, label: 'Partly covers the area', tone: 'warn' };
  return { ok: true, label: 'Ready', tone: 'ok' };
}

/** Guess red / near-infrared bands from band names, only when the names say so. */
function guessBands(d?: Dataset): { a?: number; b?: number; label?: string } {
  const n = (d?.meta.band_names || []).map((x) => (x || '').toLowerCase());
  const nir = n.findIndex((x) => /^(b8|b08|nir|near.?infrared|b5_nir)$|nir/.test(x));
  const red = n.findIndex((x) => /^(b4|b04|red)$/.test(x));
  return nir >= 0 && red >= 0 ? { a: nir + 1, b: red + 1, label: 'NDVI' } : {};
}

export function DatasetConfigurationWidget({ w }: { w: Workspace }) {
  const ds = useDatasets(w.id);
  const aois = useAois(w.id);
  const aoiId = ws.use((s) => s.aoiId);
  const saved = ws.use((s) => s.config);
  const aoi = (aois.data?.items || []).find((a) => a.id === aoiId && a.confirmed) || null;
  const items = ds.data?.items || [];
  const rows = items.map((d) => { const cover = extentCover(aoi?.bbox, d.meta.bounds); return { d, cover, r: readiness(d, cover) }; });
  const rasterRows = rows.filter((x) => x.d.category === 'raster' && x.r.ok);
  // Band files already combined into a stacked scene are not pre-selected (the stack is).
  const stacked = new Set(items.flatMap((d) => (d.origin === 'derived' ? d.derived_from || [] : [])));
  const defaults = () => { const r = rasterRows.filter((x) => !stacked.has(x.d.id)).map((x) => x.d.id); return r.length ? r : rasterRows.map((x) => x.d.id); };
  const [picked, setPicked] = useState<string[]>(() => (saved?.dataset_ids || defaults()).filter((id) => rows.some((x) => x.d.id === id && x.r.ok)));
  useEffect(() => { if (!picked.length && rasterRows.length) setPicked(defaults()); }, [ds.data]);
  const chosenRasters = rasterRows.filter((x) => picked.includes(x.d.id)).map((x) => x.d);
  const [alignTo, setAlignTo] = useState<string>(saved?.align_to || '');
  const [resolution, setResolution] = useState<JobConfig['resolution']>(saved?.resolution || 'reference');
  const [resampling, setResampling] = useState<JobConfig['resampling']>(saved?.resampling || 'nearest');
  const multi = chosenRasters.filter((d) => (d.meta.bands || 0) >= 2);
  const [idxOn, setIdxOn] = useState(!!saved?.index);
  const [idxDs, setIdxDs] = useState(saved?.index?.dataset_id || '');
  const [bandA, setBandA] = useState(saved?.index?.band_a || 0);
  const [bandB, setBandB] = useState(saved?.index?.band_b || 0);
  const [idxLabel, setIdxLabel] = useState(saved?.index?.label || '');
  const [busy, setBusy] = useState(false);
  const finest = [...chosenRasters].sort((a, b) => (a.meta.resolution_m?.[0] ?? 1e9) - (b.meta.resolution_m?.[0] ?? 1e9))[0];
  const ref = chosenRasters.find((d) => d.id === alignTo) || finest;
  const idxDataset = multi.find((d) => d.id === idxDs) || multi[0];
  useEffect(() => {
    if (!idxDataset) return;
    if (!bandA || !bandB || bandA > (idxDataset.meta.bands || 0) || bandB > (idxDataset.meta.bands || 0)) {
      const g = guessBands(idxDataset);
      setBandA(g.a || Math.min(4, idxDataset.meta.bands || 2)); setBandB(g.b || Math.min(3, (idxDataset.meta.bands || 2) - 1) || 1);
      if (!idxLabel && g.label) setIdxLabel(g.label);
    }
  }, [idxDataset?.id]);

  const crsSet = new Set(chosenRasters.map((d) => d.meta.crs?.epsg));
  const resSet = new Set(chosenRasters.map((d) => fmtRes(d)));
  const notes: string[] = [];
  if (chosenRasters.length > 1) {
    notes.push(`The rasters will be put on one common grid: ${ref?.meta.crs?.name}, ${resolution === 'reference' ? `${fmtRes(ref!)} pixels of “${ref?.name}”` : resolution === 'finest' ? 'the finest resolution' : 'the coarsest resolution'}.`);
    if (crsSet.size > 1) notes.push('They use different coordinate systems; they will be reprojected.');
    if (resSet.size > 1) notes.push(`Their resolutions differ (${[...resSet].join(', ')}); they will be resampled with ${resampling} resampling.`);
  }
  if (chosenRasters.some((d) => d.meta.nodata === null || d.meta.nodata === undefined)) notes.push('Some rasters have no NoData value: pixels outside the area will be set to 0 (or NaN for floating-point data) in the outputs.');
  const warnPartial = rows.some((x) => picked.includes(x.d.id) && x.r.tone === 'warn');

  const config = (): JobConfig => ({
    aoi_id: aoi!.id, dataset_ids: picked, align_to: chosenRasters.length > 1 ? (ref?.id || null) : null, resolution, resampling,
    index: idxOn && idxDataset ? { dataset_id: idxDataset.id, band_a: bandA, band_b: bandB, label: idxLabel.trim() || undefined } : null,
  });

  async function start() {
    if (busy || !aoi) return;
    setBusy(true);
    try {
      const cfg = config();
      ws.set({ config: cfg });
      const j = await api<Job>(`/workspaces/${w.id}/jobs`, { method: 'POST', body: cfg }); invalidate('plat:'); invalidate('pjobs:');
      invalidate(jobsKey(w.id));
      ws.set({ jobId: j.id });
      go('process');
    } catch (e: any) { toast('error', 'Processing could not start', e?.message); setBusy(false); }
  }
  async function savePreset() {
    if (!aoi) return;
    try { await api(`/workspaces/${w.id}/presets`, { method: 'POST', body: { name: `${aoi.name} · ${new Date().toLocaleDateString()}`, config: config() } }); ws.set({ config: config() }); toast('success', 'Configuration saved', 'It is reused next time you configure this workspace.'); }
    catch (e: any) { toast('error', 'Could not save', e?.message); }
  }

  if (!aoi) return (
    <>
      <StepHeader eyebrow="Configure" icon={LuSlidersHorizontal} title="Configure Your Analysis">Confirm an area of interest first: processing only ever runs inside it.</StepHeader>
      <Footer onBack={() => go('aoi')}><Primary onClick={() => go('aoi')}>Choose the area</Primary></Footer>
    </>
  );

  return (
    <>
      <StepHeader eyebrow="Configure" icon={LuSlidersHorizontal} title="Configure Your Analysis">
        Choose the datasets to process inside <span className="font-medium text-fg">{aoi.name}</span> ({fmtArea(aoi.area_m2)}). Compatibility is checked against the area automatically.
      </StepHeader>
      <Section title="Datasets">
        <ul className="space-y-1.5">
          {rows.map(({ d, cover, r }) => {
            const I = CAT_ICON[d.category]; const on = picked.includes(d.id);
            return (
              <li key={d.id}>
                <label className={cn('flex cursor-pointer gap-2.5 rounded-xl px-2.5 py-2 ring-1 transition', !r.ok && 'cursor-not-allowed opacity-60', on ? 'bg-indigo/[0.05] ring-indigo/30' : 'ring-line hover:ring-line-strong')}>
                  <input type="checkbox" checked={on} disabled={!r.ok} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== d.id) : [...p, d.id]))} className="mt-1 h-4 w-4 accent-[var(--fv-primary)]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><I className="h-3.5 w-3.5 shrink-0 text-muted" /><span className="truncate text-[12.5px] font-semibold text-fg">{d.name}</span></span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted">{d.kind_label}</span>
                    <span className="mt-1 grid grid-cols-3 gap-1 text-[10.5px]">
                      <span><span className="block text-faint">CRS</span><span className="block truncate text-fg-2">{d.meta.crs ? `EPSG:${d.meta.crs.epsg}` : '—'}</span></span>
                      <span><span className="block text-faint">Resolution</span><span className="block truncate text-fg-2">{d.category === 'raster' ? fmtRes(d) : '—'}</span></span>
                      <span><span className="block text-faint">In area</span><span className="block truncate text-fg-2">{cover === null ? '—' : cover >= 0.999 ? 'Full' : cover > 0 ? `~${Math.round(cover * 100)} %` : 'None'}</span></span>
                    </span>
                  </span>
                  <span className={cn('h-fit shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold', r.tone === 'ok' ? 'bg-success/12 text-success' : r.tone === 'warn' ? 'bg-warning/15 text-[#8F6413]' : r.tone === 'ref' ? 'bg-surface-2 text-muted ring-1 ring-line' : 'bg-critical/10 text-critical')} title={r.label}>{r.tone === 'bad' ? 'Unavailable' : r.label}</span>
                </label>
              </li>);
          })}
        </ul>
        {warnPartial && <p className="mt-2 flex gap-1.5 text-[11.5px] text-[#8F6413]"><LuTriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />Part of the area lies outside some rasters; those pixels will be NoData.</p>}
      </Section>

      {chosenRasters.length > 1 && (
        <Section title="Spatial alignment" className="border-t border-line">
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 text-[11.5px] text-muted">Reference grid (CRS and pixel grid)
              <select value={ref?.id} onChange={(e) => setAlignTo(e.target.value)} className={cn(sel, 'mt-1')}>{chosenRasters.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.meta.crs?.name} · {fmtRes(d)}</option>)}</select></label>
            <label className="text-[11.5px] text-muted">Resolution
              <select value={resolution} onChange={(e) => setResolution(e.target.value as any)} className={cn(sel, 'mt-1')}><option value="reference">Reference raster</option><option value="finest">Finest</option><option value="coarsest">Coarsest</option></select></label>
            <label className="text-[11.5px] text-muted">Resampling
              <select value={resampling} onChange={(e) => setResampling(e.target.value as any)} className={cn(sel, 'mt-1')}><option value="nearest">Nearest (classes, masks)</option><option value="bilinear">Bilinear (continuous)</option></select></label>
          </div>
        </Section>
      )}

      <Section title="Optional index" className="border-t border-line">
        {!multi.length ? <p className="text-[12px] text-muted">An index needs a selected raster with at least two bands.</p> : (
          <>
            <label className="flex items-center gap-2.5">
              <LuLeaf className="h-4 w-4 text-indigo" /><span className="flex-1"><span className="block text-[12.5px] font-medium text-fg">Normalised difference index</span><span className="block text-[11px] text-muted">(A − B) / (A + B), e.g. NDVI = (NIR − Red) / (NIR + Red)</span></span>
              <Switch checked={idxOn} onChange={setIdxOn} label="Compute an index" />
            </label>
            {idxOn && idxDataset && (
              <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-2.5 ring-1 ring-line">
                <label className="col-span-2 text-[11.5px] text-muted">Raster
                  <select value={idxDataset.id} onChange={(e) => { setIdxDs(e.target.value); setBandA(0); setBandB(0); }} className={cn(sel, 'mt-1')}>{multi.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.meta.bands} bands)</option>)}</select></label>
                {([['Band A', bandA, setBandA], ['Band B', bandB, setBandB]] as const).map(([l, v, set]) => (
                  <label key={l} className="text-[11.5px] text-muted">{l}
                    <select value={v} onChange={(e) => (set as any)(Number(e.target.value))} className={cn(sel, 'mt-1')}>
                      {Array.from({ length: idxDataset.meta.bands || 0 }, (_, i) => <option key={i} value={i + 1}>Band {i + 1}{idxDataset.meta.band_names?.[i] ? ` · ${idxDataset.meta.band_names[i]}` : ''}</option>)}
                    </select></label>))}
                <label className="col-span-2 text-[11.5px] text-muted">Name
                  <input value={idxLabel} onChange={(e) => setIdxLabel(e.target.value)} maxLength={60} placeholder="e.g. NDVI" className={cn(sel, 'mt-1 px-2.5')} /></label>
                {bandA === bandB && <p className="col-span-2 text-[11px] text-critical">Choose two different bands.</p>}
                <p className="col-span-2 flex gap-1.5 text-[11px] text-muted"><LuInfo className="mt-0.5 h-3 w-3 shrink-0" />Band meanings are not assumed: pick the bands that hold the wavelengths you need.</p>
              </div>)}
          </>)}
      </Section>

      {!!notes.length && (
        <Section title="Compatibility" className="border-t border-line">
          <ul className="space-y-1">{notes.map((n, i) => <li key={i} className="flex gap-1.5 text-[11.5px] leading-snug text-fg-2"><LuCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />{n}</li>)}</ul>
        </Section>)}

      <Footer onBack={() => go('aoi')}>
        <Secondary onClick={savePreset} disabled={!chosenRasters.length} title="Save this configuration"><LuSave className="h-4 w-4" /></Secondary>
        <Primary onClick={start} busy={busy} disabled={!chosenRasters.length || (idxOn && bandA === bandB)}><LuPlay className="h-4 w-4" />Start Processing</Primary>
      </Footer>
    </>
  );
}
