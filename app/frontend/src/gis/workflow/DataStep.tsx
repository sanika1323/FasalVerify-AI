import React, { useEffect, useRef, useState } from 'react';
import {
  LuUpload, LuSatellite, LuShapes, LuTable, LuCamera, LuFileQuestion, LuChevronDown, LuEye, LuEyeOff, LuFocus, LuTrash2, LuDownload, LuX, LuCheck,
  LuTriangleAlert, LuArrowRight, LuLoader, LuSparkles, LuGrid3X3, LuDatabase, LuFiles, LuMapPinned, LuPlus,
} from 'react-icons/lu';
import { api, cn, invalidate, timeAgo } from '../../lib/core';
import { confirmDialog, toast } from '../../components/ui';
import type { Workspace } from '../../earth/data';
import { dsKey, fmtBytes, fmtRes, uploadFile, type Dataset, type Job } from '../api';
import { go, layerPref, setLayer, ws } from '../store';
import { mapHandle } from '../map';
import { Footer, KV, Primary, Secondary, Section, StatusDot, StepHeader, fmtBounds, useDatasets, useJobs } from './shared';

const ACCEPT = '.tif,.tiff,.geojson,.json,.gpkg,.zip,.csv,.xlsx,.jpg,.jpeg,.png,.webp';
export const CAT_ICON: Record<string, any> = { raster: LuSatellite, vector: LuShapes, table: LuTable, evidence: LuCamera, unknown: LuFileQuestion };
const CAT_ORDER = ['raster', 'vector', 'table', 'evidence', 'unknown'];

// ------------------------------------------------------------------ "Let's prepare…"
export function PrepareStep({ w }: { w: Workspace }) {
  const ds = useDatasets(w.id);
  const n = ds.data?.items.length || 0;
  const place = [w.coverage?.districts.join(', '), w.coverage?.states.join(', '), w.coverage?.countries.join(', ')].filter(Boolean).join(' · ');
  return (
    <>
      <StepHeader eyebrow="Data" icon={LuSparkles} title="Let's prepare your geospatial intelligence project.">
        Add the imagery, boundaries and field data for <span className="font-medium text-fg">{w.name}</span>. Each file is inspected on the server — its location, coordinate system and structure are read from the file itself.
      </StepHeader>
      <Section>
        <div className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
          <div className="flex items-start gap-2.5">
            <LuMapPinned className="mt-0.5 h-4 w-4 shrink-0 text-indigo" />
            <div className="min-w-0 text-[12.5px]">
              <div className="font-medium text-fg">{w.study_region || 'Study region'}</div>
              <div className="text-muted">{place || 'No administrative area'}</div>
              {w.focus && <div className="mt-0.5 font-mono text-[11px] text-faint">{w.focus.lat.toFixed(5)}, {w.focus.lon.toFixed(5)}</div>}
            </div>
          </div>
        </div>
      </Section>
      <Section title="What you can add">
        <div className="grid grid-cols-2 gap-2">
          {([[LuSatellite, 'Imagery & rasters', 'GeoTIFF / TIFF'], [LuShapes, 'Boundaries', 'GeoJSON · GPKG · SHP (.zip)'], [LuTable, 'Tables', 'CSV · XLSX'], [LuCamera, 'Field evidence', 'Photos with GPS']] as const).map(([I, t, d]) => (
            <div key={t} className="rounded-xl p-2.5 ring-1 ring-line"><I className="h-4 w-4 text-indigo" /><div className="mt-1.5 text-[12.5px] font-semibold text-fg">{t}</div><div className="text-[11px] text-muted">{d}</div></div>))}
        </div>
      </Section>
      <Footer>
        {n > 0 && <Secondary onClick={() => go('aoi')}>Skip to area of interest</Secondary>}
        <Primary onClick={() => go('data')}><LuPlus className="h-4 w-4" />Add Geospatial Data</Primary>
      </Footer>
    </>
  );
}

// ------------------------------------------------------------------ upload + collection
type Item = { key: string; file: File; sent: number; total: number; status: 'queued' | 'uploading' | 'inspecting' | 'done' | 'error'; error?: string; abort?: () => void; dataset?: Dataset };

export function useUploader(wid: string) {
  const ref = useRef<Item[]>([]);
  const active = useRef(0);
  const [, rerender] = useState(0);
  const bump = () => rerender((n) => n + 1);
  const patch = (it: Item, p: Partial<Item>) => { Object.assign(it, p); ref.current = [...ref.current]; bump(); };
  const next = () => {
    while (active.current < 2) {
      const it = ref.current.find((x) => x.status === 'queued');
      if (!it) return;
      active.current += 1;
      const h = uploadFile(wid, it.file, (s, t) => patch(it, { sent: s, total: t, status: s >= t ? 'inspecting' : 'uploading' }));
      patch(it, { status: 'uploading', abort: h.abort });
      h.promise.then((d) => {
        patch(it, { status: 'done', dataset: d, sent: it.file.size });
        invalidate(dsKey(wid)); invalidate('ws:'); invalidate('plat:');
        if (d.status === 'failed') toast('error', `${d.filename} could not be read`, d.error || undefined);
        else if (d.meta.map_ready && d.meta.bounds) mapHandle.get().map?.fitBounds(d.meta.bounds, { padding: { top: 80, bottom: 80, left: 520, right: 80 } });
      }).catch((e) => patch(it, { status: 'error', error: e?.message }))
        .finally(() => { active.current -= 1; next(); });
    }
  };
  const add = (files: FileList | File[]) => {
    const fresh: Item[] = Array.from(files).map((f) => ({ key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2)}`, file: f, sent: 0, total: f.size, status: 'queued' }));
    ref.current = [...ref.current, ...fresh]; bump(); next();
  };
  const dismiss = (key: string) => { ref.current = ref.current.filter((x) => x.key !== key); bump(); };
  const clearDone = () => { ref.current = ref.current.filter((x) => x.status !== 'done'); bump(); };
  const items = ref.current;
  return { items, add, dismiss, clearDone, busy: items.some((x) => x.status === 'queued' || x.status === 'uploading' || x.status === 'inspecting') };
}

export function DataUploadWidget({ w, uploader }: { w: Workspace; uploader: ReturnType<typeof useUploader> }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const ds = useDatasets(w.id);
  const items = ds.data?.items || [];
  const rasters = items.filter((d) => d.category === 'raster' && d.meta.map_ready);
  const canEdit = w.can_edit_map;
  return (
    <>
      <StepHeader eyebrow="Data" icon={LuDatabase} title="Add geospatial data">
        Drop several files at once. Nothing is assumed from the file name: each file's georeferencing, coordinate system, bands and extent are read and shown below.
      </StepHeader>
      <Section>
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (canEdit && e.dataTransfer.files.length) uploader.add(e.dataTransfer.files); }}
          onClick={() => canEdit && input.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          aria-label="Upload files: drop them here or press to browse"
          className={cn('fv-drop group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed px-4 py-6 text-center transition', over ? 'fv-drop-over border-indigo bg-indigo/[0.06]' : 'border-line-strong hover:border-indigo/50 hover:bg-surface-2', !canEdit && 'pointer-events-none opacity-60')}>
          <span className={cn('mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-indigo/10 text-indigo transition', over ? 'scale-110 bg-indigo text-white' : 'group-hover:scale-105')}><LuUpload className="h-5 w-5" /></span>
          <div className="mt-2.5 text-[13.5px] font-semibold text-fg">{over ? 'Release to upload' : 'Drop files here or browse'}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">GeoTIFF · GeoJSON · GeoPackage · Shapefile (.zip) · CSV · XLSX · JPG/PNG</div>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { if (e.target.files?.length) uploader.add(e.target.files); e.target.value = ''; }} />
        </div>
        {!canEdit && <p className="mt-2 text-[11.5px] text-muted">Your role in this workspace can view data but not upload.</p>}
      </Section>
      {!!uploader.items.length && (
        <Section title="Uploads" action={uploader.items.some((x) => x.status === 'done') && <button onClick={uploader.clearDone} className="text-[11px] font-medium text-indigo hover:underline">Clear finished</button>}>
          <ul className="space-y-1.5">
            {uploader.items.map((it) => {
              const pct = it.total ? Math.round((it.sent / it.total) * 100) : 0;
              return (
                <li key={it.key} className="rounded-xl bg-surface-2 px-3 py-2 ring-1 ring-line">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">{it.file.name}</span>
                    <span className="text-[11px] tabular-nums text-muted">{fmtBytes(it.file.size)}</span>
                    {(it.status === 'done' || it.status === 'error') && <button onClick={() => uploader.dismiss(it.key)} aria-label="Dismiss" className="rounded p-0.5 text-faint hover:text-fg"><LuX className="h-3.5 w-3.5" /></button>}
                    {it.status === 'uploading' && <button onClick={() => it.abort?.()} aria-label={`Cancel ${it.file.name}`} className="rounded p-0.5 text-faint hover:text-critical"><LuX className="h-3.5 w-3.5" /></button>}
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line"><div className={cn('h-full rounded-full transition-all', it.status === 'error' || it.dataset?.status === 'failed' ? 'bg-critical' : it.status === 'done' ? 'bg-success' : 'bg-indigo', it.status === 'inspecting' && 'fv-indeterminate')} style={{ width: `${it.status === 'done' || it.status === 'error' ? 100 : it.status === 'inspecting' ? 100 : pct}%` }} /></div>
                  <div className="mt-1 text-[11px] text-muted">
                    {it.status === 'queued' && 'Waiting…'}
                    {it.status === 'uploading' && `Uploading · ${pct}%`}
                    {it.status === 'inspecting' && <span className="inline-flex items-center gap-1"><LuLoader className="h-3 w-3 animate-spin" />Inspecting on the server…</span>}
                    {it.status === 'done' && it.dataset && (it.dataset.status === 'failed' ? <span className="text-critical">{it.dataset.error}</span> : <span className="text-success">Ready · {it.dataset.kind_label}</span>)}
                    {it.status === 'error' && <span className="text-critical">{it.error}</span>}
                  </div>
                </li>);
            })}
          </ul>
        </Section>
      )}
      <DatasetCollection w={w} items={items} loading={ds.loading} />
      <Footer onBack={() => go('prepare')}>
        <Primary onClick={() => go('aoi')} disabled={!rasters.length || uploader.busy}>Select area of interest<LuArrowRight className="h-4 w-4" /></Primary>
      </Footer>
      {!rasters.length && !!items.length && <p className="-mt-1 px-5 pb-3 text-right text-[11px] text-muted">Processing needs at least one georeferenced raster.</p>}
    </>
  );
}

export function DatasetCollection({ w, items, loading, compact }: { w: Workspace; items: Dataset[]; loading?: boolean; compact?: boolean }) {
  const jobs = useJobs(w.id);
  const processed = new Set((jobs.data?.items || []).filter((j) => j.status === 'succeeded').flatMap((j) => j.config.dataset_ids));
  const groups = CAT_ORDER.map((c) => ({ c, list: items.filter((d) => d.category === c) })).filter((g) => g.list.length);
  return (
    <Section title={`Dataset collection · ${items.length}`}>
      {loading ? <div className="h-16 animate-pulse rounded-xl bg-surface-2" />
        : !items.length ? <div className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-[12.5px] text-muted"><LuFiles className="mx-auto mb-1.5 h-5 w-5 text-faint" />No datasets yet.</div>
        : <div className="space-y-3">{groups.map((g) => { const I = CAT_ICON[g.c]; return (
          <div key={g.c}>
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted"><I className="h-3.5 w-3.5" />{g.list[0].category_label} · {g.list.length}</div>
            <ul className="space-y-1">{g.list.map((d) => <DatasetRow key={d.id} d={d} w={w} processed={processed.has(d.id)} compact={compact} />)}</ul>
          </div>); })}</div>}
    </Section>
  );
}

function DatasetRow({ d, w, processed, compact }: { d: Dataset; w: Workspace; processed: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const pref = ws.use((s) => s.layers[`ds:${d.id}`]) || { visible: true, opacity: 1 };
  const I = CAT_ICON[d.category] || LuFileQuestion;
  const m = d.meta;
  const onMap = !!m.map_ready;
  const del = async () => {
    if (!(await confirmDialog(`Delete “${d.name}”?`, 'The uploaded file is removed from this workspace. Results that were already produced from it are kept.', 'Delete', true))) return;
    try { await api(`/datasets/${d.id}`, { method: 'DELETE' }); invalidate(dsKey(w.id)); invalidate('ws:'); toast('success', 'Dataset deleted', d.name); }
    catch (e: any) { toast('error', 'Could not delete', e?.message); }
  };
  return (
    <li className={cn('rounded-xl ring-1 transition', open ? 'bg-surface ring-line-strong' : 'ring-line hover:ring-line-strong')}>
      <div className="flex items-center gap-2 px-2.5 py-2">
        {d.has_preview ? <img src={`/api/v1/datasets/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}`} alt="" className="fv-thumb h-9 w-9 shrink-0 rounded-md bg-surface-2 object-contain ring-1 ring-line" />
          : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-2 text-muted ring-1 ring-line"><I className="h-4 w-4" /></span>}
        <button onClick={() => setOpen(!open)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <span className="block truncate text-[12.5px] font-semibold text-fg" title={d.filename}>{d.name}</span>
          <span className="block truncate text-[11px] text-muted">{d.status === 'failed' ? <span className="text-critical">{d.error}</span> : `${d.kind_label || d.category_label} · ${fmtBytes(d.size_bytes)}`}</span>
          <span className="mt-0.5 flex items-center gap-2"><StatusDot status={d.status} />{processed && <span className="text-[11px] font-medium text-success">· Processed</span>}{!onMap && d.status === 'ready' && <span className="text-[11px] text-faint">· not on map</span>}</span>
        </button>
        {onMap && <button onClick={() => setLayer(`ds:${d.id}`, { visible: !pref.visible })} aria-label={pref.visible ? `Hide ${d.name}` : `Show ${d.name}`} aria-pressed={pref.visible} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">{pref.visible ? <LuEye className="h-4 w-4" /> : <LuEyeOff className="h-4 w-4" />}</button>}
        <button onClick={() => setOpen(!open)} aria-label="Details" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2"><LuChevronDown className={cn('h-4 w-4 transition', open && 'rotate-180')} /></button>
      </div>
      {open && (
        <div className="space-y-2.5 border-t border-line px-3 pb-3 pt-2.5">
          {m.note && <p className="flex gap-1.5 rounded-lg bg-warning/10 px-2.5 py-1.5 text-[11.5px] text-fg-2"><LuTriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />{m.note}</p>}
          <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-1 text-[11.5px]">
            <KV k="Dataset type" v={d.kind_label || d.category_label} />
            <KV k="File" v={`${d.filename} · ${fmtBytes(d.size_bytes)}`} />
            <KV k="Uploaded" v={timeAgo(d.created_at)} />
            <KV k="Processing" v={processed ? 'Used in a completed processing run' : d.category === 'raster' && onMap ? 'Not processed yet' : 'Not processed (reference data)'} />
            {m.crs ? <KV k="Spatial reference" v={`${m.crs.name} (EPSG:${m.crs.epsg})`} /> : m.crs_error ? <KV k="Spatial reference" v={<span className="text-critical">Unsupported</span>} /> : d.category === 'raster' ? <KV k="Spatial reference" v="None" /> : null}
            {m.bounds && <KV k="Coverage" v={fmtBounds(m.bounds)} mono />}
            {m.width && <KV k="Dimensions" v={`${m.width.toLocaleString()} × ${m.height?.toLocaleString()} px · ${m.bands} band${m.bands === 1 ? '' : 's'}`} />}
            {m.dtype && d.category === 'raster' && <KV k="Data type" v={`${m.dtype}${m.compression && m.compression !== 'NONE' ? ` · ${m.compression.replace('ADOBE_', '')}` : ''}`} />}
            {m.resolution_m && <KV k="Resolution" v={`${fmtRes(d)}${m.crs?.units === 'degree' && m.resolution ? ` (${m.resolution[0].toPrecision(3)}°)` : ''}`} />}
            {d.category === 'raster' && m.georeferenced && <KV k="NoData" v={m.nodata === null || m.nodata === undefined ? 'Not set' : String(m.nodata)} />}
            {!!m.band_names?.filter(Boolean).length && <KV k="Bands" v={m.band_names.join(', ')} />}
            {m.preview && <KV k="Map display" v={`${m.preview.mode === 'rgb' ? `bands ${m.preview.bands?.join('-')} as RGB` : `band ${m.preview.bands?.[0]}`}${m.preview.stretch ? `, ${m.preview.stretch} stretch` : ''}`} />}
            {m.feature_count !== undefined && <KV k="Features" v={`${m.feature_count.toLocaleString()} (${Object.entries(m.geometry_types || {}).map(([t, n]) => `${n} ${t}`).join(', ')})`} />}
            {!!m.attributes?.length && <KV k="Attributes" v={m.attributes.slice(0, 8).join(', ')} />}
            {m.row_count !== undefined && <KV k="Rows × columns" v={`${m.row_count.toLocaleString()} × ${m.column_count}`} />}
            {m.coordinate_columns && <KV k="Coordinates" v={`${m.coordinate_columns.lat} / ${m.coordinate_columns.lon} · ${m.points_with_coordinates} points`} />}
            {m.taken_at && <KV k="Taken" v={m.taken_at} />}
            {m.location && <KV k="Photo location" v={`${m.location.lat.toFixed(5)}, ${m.location.lon.toFixed(5)}`} mono />}
          </dl>
          {onMap && !compact && (
            <label className="flex items-center gap-2 text-[11.5px] text-muted"><span className="w-14">Opacity</span>
              <input type="range" min={0} max={100} value={Math.round(pref.opacity * 100)} onChange={(e) => setLayer(`ds:${d.id}`, { opacity: Number(e.target.value) / 100 })} className="fv-range flex-1" aria-label={`Opacity of ${d.name}`} />
              <span className="w-9 text-right tabular-nums">{Math.round(pref.opacity * 100)}%</span></label>)}
          <div className="flex flex-wrap gap-1.5">
            {m.bounds && <Secondary className="h-8 text-[12px]" onClick={() => mapHandle.get().map?.fitBounds(m.bounds!, { padding: { top: 80, bottom: 80, left: 520, right: 80 } })}><LuFocus className="h-3.5 w-3.5" />Zoom to</Secondary>}
            <a href={`/api/v1/datasets/${d.id}/download`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium text-fg-2 ring-1 ring-line hover:bg-surface-2"><LuDownload className="h-3.5 w-3.5" />Original</a>
            {w.can_edit_map && <button onClick={del} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-critical hover:bg-critical/10"><LuTrash2 className="h-3.5 w-3.5" />Delete</button>}
          </div>
        </div>
      )}
    </li>
  );
}
