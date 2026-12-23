// One consolidated upload screen. Files go through the existing upload, inspection and validation; each category
// assigns the dataset role the pipelines already use. Nothing is marked valid unless the server says so.
import React, { useMemo, useRef, useState } from 'react';
import { LuArrowRight, LuCamera, LuCheck, LuCircleAlert, LuCloudSun, LuDatabase, LuFileSpreadsheet, LuLayers, LuLoader, LuMountain, LuSatellite, LuShapes, LuSprout, LuTrash2, LuUpload } from 'react-icons/lu';
import { api, cn, fmtDate, invalidate, navigate, useQuery } from '../lib/core';
import { confirmDialog, toast, toastError } from '../components/ui';
import { uploadFile, type Dataset } from '../gis/api';
import { refreshProject, useActiveProject, useReadiness } from '../platform/store';
import { Empty, Page } from './kit';

type Cat = { key: string; letter: string; title: string; icon: any; formats: string; accept: string; required?: boolean; role: (d: Dataset) => string | null; note?: string; match: (d: Dataset) => boolean };
const S2 = /^(B0[1-9]|B1[0-2]|B8A|SCL|TCI)$/i;
const isS1 = (d: Dataset) => /(^|[^a-z])(vv|vh)([^a-z]|$)|sentinel-?1|\bs1\b/i.test(`${d.name} ${(d.meta.band_names || []).join(' ')}`);
const CATS: Cat[] = [
  { key: 'satellite', letter: 'A', title: 'Satellite imagery', icon: LuSatellite, required: true, formats: 'Sentinel-2 bands or a stacked scene, Sentinel-1 VV/VH · GeoTIFF', accept: '.tif,.tiff',
    match: (d) => d.category === 'raster' && (['optical', 'sar'].includes(d.role || '') || S2.test(d.name) || isS1(d)),
    role: (d) => (isS1(d) ? 'sar' : (d.meta.bands || 1) > 1 && (d.meta.band_names || []).some((b) => /B0?4|B0?8/i.test(b)) ? 'optical' : null),
    note: 'Single-band files named B02…B12 and SCL are grouped automatically when the model runs.' },
  { key: 'geo', letter: 'B', title: 'Parcel boundaries', icon: LuShapes, required: true, formats: 'GeoJSON · GeoPackage · zipped Shapefile', accept: '.geojson,.json,.gpkg,.zip',
    match: (d) => d.category === 'vector', role: (d) => (d.meta.has_polygons ? 'parcels' : null) },
  { key: 'records', letter: 'G', title: 'Crop survey records', icon: LuFileSpreadsheet, formats: 'CSV · XLSX with parcel_id and declared_crop', accept: '.csv,.xlsx',
    match: (d) => d.role === 'dcs', role: () => 'dcs', note: 'Needed to verify declarations. Without it the model still classifies crops.' },
  { key: 'labels', letter: 'G', title: 'Reference labels', icon: LuSprout, formats: 'CSV · XLSX with parcel_id and observed crop', accept: '.csv,.xlsx',
    match: (d) => d.role === 'labels', role: () => 'labels', note: 'Field observations that analysts use to train and test the model.' },
  { key: 'weather', letter: 'C', title: 'Weather', icon: LuCloudSun, formats: 'NASA POWER daily CSV, other daily weather CSV', accept: '.csv,.xlsx',
    match: (d) => d.role === 'weather', role: () => 'weather', note: 'Context for reports and drought signals. It is not a model input.' },
  { key: 'soil', letter: 'D', title: 'Soil', icon: LuLayers, formats: 'SoilGrids or other soil rasters · GeoTIFF', accept: '.tif,.tiff',
    match: (d) => d.role === 'soil', role: () => 'soil' },
  { key: 'dem', letter: 'E', title: 'Elevation', icon: LuMountain, formats: 'DEM · GeoTIFF', accept: '.tif,.tiff',
    match: (d) => d.category === 'raster' && /dem|srtm|elev|height|copernicus.?30/i.test(d.name) && !d.role, role: () => null, note: 'Kept as a reference layer; not used by the current model.' },
  { key: 'evidence', letter: 'F', title: 'Field evidence', icon: LuCamera, formats: 'Photographs (JPEG, PNG, WebP) with location', accept: '.jpg,.jpeg,.png,.webp,.heic',
    match: (d) => d.category === 'evidence', role: () => null, note: 'Documents such as PDF are not supported yet; upload photographs.' },
];

const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);
const dateOf = (d: Dataset) => d.meta.taken_at ? fmtDate(d.meta.taken_at) : (/(20\d\d)[-_]?(\d\d)[-_]?(\d\d)/.exec(d.name + d.filename) || []).slice(1).join('-') || null;
const coverage = (d: Dataset) => {
  const b = d.meta.bounds; if (!b) return d.meta.location ? `${d.meta.location.lat.toFixed(3)}, ${d.meta.location.lon.toFixed(3)}` : d.meta.row_count ? `${d.meta.row_count.toLocaleString('en-IN')} rows` : '—';
  const km = (x: number, lat = 0) => x * 111.32 * Math.cos((lat * Math.PI) / 180);
  return `${km(b[2] - b[0], (b[1] + b[3]) / 2).toFixed(1)} × ${km(b[3] - b[1]).toFixed(1)} km`;
};

export default function UploadPage() {
  const { w, project } = useActiveProject();
  const ds = useQuery<{ items: Dataset[] }>(w ? `geo:datasets:${w.id}:${project?.id}` : null, () => api(`/workspaces/${w!.id}/datasets`), { staleMs: 2000, refetchMs: 4000 });
  const rd = useReadiness(project?.id || null);
  const models = useQuery<{ items: any[] }>(project ? `plat:models:${project.id}` : null, () => api(`/projects/${project!.id}/models`), { staleMs: 8000 });
  const [busy, setBusy] = useState<Record<string, { name: string; pct: number }[]>>({});
  if (!project || !w) return <Page eyebrow="Step 3" title="Create a project first"><Empty title="No active project" action={<button className="st-btn st-btn-primary" onClick={() => navigate('/project?new=1')}>Configure a project<LuArrowRight className="h-4 w-4" /></button>} /></Page>;
  const items = (ds.data?.items || []).filter((d) => d.project_id === project.id && d.origin !== 'derived');
  const placed = new Set<string>();
  const byCat = CATS.map((c) => { const list = items.filter((d) => !placed.has(d.id) && c.match(d)); list.forEach((d) => placed.add(d.id)); return [c, list] as const; });
  const other = items.filter((d) => !placed.has(d.id));
  const role = (k: string) => rd.data?.roles.find((r) => r.key === k);
  const hasSat = byCat[0][1].some((d) => d.status === 'ready');
  const hasParcels = role('parcels')?.status === 'validated';
  const approved = (models.data?.items || []).some((m) => m.status === 'approved');
  const checks: [string, boolean, string][] = [
    ['Satellite imagery', hasSat, 'Sentinel-2 bands or a stacked scene'],
    ['Parcel boundaries', !!hasParcels, 'Polygons of the parcels to analyse'],
    ['Crop survey records', role('dcs')?.status === 'validated', 'Optional: needed for verification'],
    ['Approved AI model', approved, approved ? 'Ready to classify' : 'An analyst trains and approves one (Advanced)'],
  ];
  const ready = hasSat && hasParcels && approved;

  const onFiles = async (cat: Cat, files: FileList | File[]) => {
    const list = [...files]; if (!list.length) return;
    setBusy((b) => ({ ...b, [cat.key]: list.map((f) => ({ name: f.name, pct: 0 })) }));
    for (const [k, f] of list.entries()) {
      try {
        const d = await uploadFile(w.id, f, (s, t) => setBusy((b) => ({ ...b, [cat.key]: (b[cat.key] || []).map((x, i) => (i === k ? { ...x, pct: t ? s / t : 0 } : x)) }))).promise;
        if (d.status === 'ready') {
          const r = cat.role(d);
          if (r) await api(`/projects/${project.id}/datasets/${d.id}/role`, { method: 'PUT', body: { role: r } }).catch((e) => toast('warning', `${d.name} uploaded`, `It could not be assigned as ${r}: ${e.message}`));
        } else if (d.status === 'failed') toast('error', `${f.name} was rejected`, d.error || 'The file could not be read.');
      } catch (e) { toastError(e, `${f.name} could not be uploaded`); }
    }
    setBusy((b) => ({ ...b, [cat.key]: [] }));
    invalidate('geo:'); refreshProject(project.id); ds.refetch();
  };
  const remove = async (d: Dataset) => {
    if (!(await confirmDialog(`Remove ${d.name}?`, 'The file is deleted from this workspace. Results already computed keep their record.', 'Remove', true))) return;
    try { await api(`/datasets/${d.id}`, { method: 'DELETE' }); invalidate('geo:'); refreshProject(project.id); ds.refetch(); } catch (e) { toastError(e, 'Could not remove'); }
  };

  return (
    <Page wide eyebrow={`Step 3 · ${project.name}`} title="Add your data" lede="Drop files into the right category. Each one is checked by the server before it can be used."
      actions={<button className="st-btn st-btn-primary h-11 px-5" disabled={!ready} onClick={() => navigate('/run')}>Continue to run<LuArrowRight className="h-4 w-4" /></button>}>
      <div className="st-panel st-in mb-6 grid gap-px overflow-hidden p-0 sm:grid-cols-2 lg:grid-cols-4">{checks.map(([t, ok, d], i) => (
        <div key={t} className="flex items-start gap-3 bg-white p-4" style={{ animationDelay: `${i * 60}ms` }}>
          <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', ok ? 'bg-[var(--st-accent)] text-white' : i === 2 ? 'border border-[var(--st-line-2)] text-[var(--st-muted)]' : 'bg-[#FDECEE] text-[#C8434F]')}>{ok ? <LuCheck className="h-3.5 w-3.5" /> : i === 2 ? '·' : '!'}</span>
          <span><b className="block text-[14px] font-semibold text-[var(--st-ink)]">{t}</b><span className="text-[12.5px] text-[var(--st-muted)]">{d}</span></span>
        </div>))}</div>
      <div className="grid gap-4 xl:grid-cols-2">
        {byCat.map(([c, list], i) => <Drop key={c.key} cat={c} list={list} busy={busy[c.key] || []} onFiles={(f) => onFiles(c, f)} onRemove={remove} delay={i * 50} />)}
      </div>
      {!!other.length && <div className="st-panel mt-4 p-5"><h3 className="text-[15px] font-semibold text-[var(--st-ink)]">Other files in this project</h3>
        <div className="mt-2">{other.map((d) => <Row key={d.id} d={d} onRemove={remove} />)}</div></div>}
    </Page>
  );
}

function Drop({ cat, list, busy, onFiles, onRemove, delay }: { cat: Cat; list: Dataset[]; busy: { name: string; pct: number }[]; onFiles: (f: FileList) => void; onRemove: (d: Dataset) => void; delay: number }) {
  const [over, setOver] = useState(false); const [all, setAll] = useState(false); const input = useRef<HTMLInputElement>(null);
  const I = cat.icon; const okN = list.filter((d) => d.status === 'ready').length;
  return (
    <section className="st-panel st-in overflow-hidden" style={{ animationDelay: `${delay}ms` }}>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}
        className={cn('flex items-center gap-4 p-5 transition-colors', over && 'bg-[var(--st-soft)]')}>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#EEF3F7] text-[var(--st-ink-2)]"><I className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><span className="text-[16px] font-semibold text-[var(--st-ink)]">{cat.title}</span>
            {cat.required && <span className="rounded bg-[#EEF3F7] px-1.5 py-px text-[11px] font-semibold text-[var(--st-ink-2)]">Required</span>}
            {okN > 0 && <span className="rounded bg-[var(--st-soft)] px-1.5 py-px text-[11px] font-semibold text-[var(--st-accent)]">{okN} validated</span>}</div>
          <div className="truncate text-[13px] text-[var(--st-muted)]">{cat.formats}</div>
        </div>
        <button className="st-btn st-btn-ghost h-9" onClick={() => input.current?.click()}><LuUpload className="h-4 w-4" />Add</button>
        <input ref={input} type="file" multiple accept={cat.accept} className="hidden" onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {(list.length > 0 || busy.length > 0) && <div className="border-t border-[var(--st-line)] px-5 py-2">
        {busy.map((b) => <div key={b.name} className="flex items-center gap-3 py-2 text-[13.5px]"><LuLoader className="h-4 w-4 st-spin text-[var(--st-accent)]" /><span className="min-w-0 flex-1 truncate">{b.name}</span>
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-[#EEF2F6]"><i className="block h-full bg-[var(--st-accent)] transition-all" style={{ width: `${Math.round(b.pct * 100)}%` }} /></span><span className="st-num w-24 text-right text-[12.5px] text-[var(--st-muted)]">{b.pct >= 1 ? 'Validating…' : `${Math.round(b.pct * 100)}%`}</span></div>)}
        {(all ? list : list.slice(0, 4)).map((d) => <Row key={d.id} d={d} onRemove={onRemove} />)}
        {list.length > 4 && <button className="py-2 text-[13px] font-medium text-[var(--st-accent)]" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length} files`}</button>}
      </div>}
      {cat.note && <div className="border-t border-[var(--st-line)] bg-[#FAFBFD] px-5 py-2.5 text-[12.5px] text-[var(--st-muted)]">{cat.note}</div>}
    </section>
  );
}

function Row({ d, onRemove }: { d: Dataset; onRemove: (d: Dataset) => void }) {
  const st = d.status === 'ready' ? ['Validated', '#1F8A5B'] : d.status === 'failed' ? ['Invalid', '#C8434F'] : ['Checking…', '#C98A1B'];
  return (
    <div className="group grid grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_96px_28px] items-center gap-3 border-b border-[var(--st-line)] py-2.5 text-[13px] last:border-0">
      <span className="min-w-0"><span className="block truncate font-medium text-[var(--st-ink)]" title={d.filename}>{d.name}</span>{d.status === 'failed' && <span className="block truncate text-[12px] text-[#C8434F]" title={d.error || ''}>{d.error}</span>}{d.synthetic && <span className="text-[11.5px] font-semibold text-[#9A6A12]">Synthetic test data</span>}</span>
      <span className="min-w-0 truncate text-[12.5px] text-[var(--st-muted)]" title={`Type ${d.ext} · coverage ${coverage(d)} · date ${dateOf(d) || 'not stated'} · size ${size(d.size_bytes)}`}>{d.ext.replace('.', '').toUpperCase()} · {coverage(d)} · {dateOf(d) || 'date not stated'} · <span className="st-num">{size(d.size_bytes)}</span></span>
      <span className="flex items-center gap-1.5 font-medium" style={{ color: st[1] }}>{d.status === 'failed' ? <LuCircleAlert className="h-3.5 w-3.5" /> : d.status === 'ready' ? <LuCheck className="h-3.5 w-3.5" /> : <LuLoader className="h-3.5 w-3.5 st-spin" />}{st[0]}</span>
      <button onClick={() => onRemove(d)} aria-label={`Remove ${d.name}`} className="grid h-7 w-7 place-items-center rounded-md text-[var(--st-faint)] opacity-0 transition hover:bg-[#FDECEE] hover:text-[#C8434F] group-hover:opacity-100 focus:opacity-100"><LuTrash2 className="h-3.5 w-3.5" /></button>
    </div>
  );
}
export { LuDatabase };
