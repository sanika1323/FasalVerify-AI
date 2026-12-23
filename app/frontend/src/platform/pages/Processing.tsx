import React, { useEffect, useMemo, useState } from 'react';
import {
  LuWorkflow, LuSquareStack, LuGrid3X3, LuScanLine, LuBrainCircuit, LuRadar, LuChevronDown, LuChevronRight, LuDownload, LuRotateCw, LuCircleStop,
  LuPlay, LuCircleCheck, LuCircleX, LuLoader, LuClock, LuArrowRight, LuTriangleAlert, LuFileText,
} from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button, Checkbox, Dialog, Field, Select, Tabs, toast, toastError } from '../../components/ui';
import { useAois, useDatasets, useJob } from '../../gis/workflow/shared';
import { go as goMapStage } from '../../gis/store';
import type { Job } from '../../gis/api';
import { refreshProject, useActiveProject, type Project } from '../store';
import { Chip, Empty, JobStatus, PageTitle, Panel, Progress } from '../ui';

export const KIND_LABEL: Record<string, string> = { aoi_processing: 'AOI raster processing', stack: 'Scene stacking', parcel_features: 'Parcel feature engineering', train: 'Model training', predict: 'Predictions', verify: 'DCS verification', greenness: 'Leaf area and chlorophyll' };
const KIND_ICON: Record<string, any> = { aoi_processing: LuScanLine, stack: LuSquareStack, parcel_features: LuGrid3X3, train: LuBrainCircuit, predict: LuRadar, verify: LuRadar, greenness: LuGrid3X3 };

export const useProjectJobs = (pid: string | null, kind?: string) =>
  useQuery<{ items: Job[] }>(pid ? `pjobs:${pid}:${kind || 'all'}` : null, () => api(`/projects/${pid}/jobs${kind ? `?kind=${kind}` : ''}`), { staleMs: 3000, refetchMs: 4000 });

const dur = (j: Job) => { if (!j.started_at) return '—'; const s = ((j.finished_at ? new Date(j.finished_at) : new Date()).getTime() - new Date(j.started_at).getTime()) / 1000; return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`; };

export function JobDetail({ id }: { id: string }) {
  const { job } = useJob(id);
  if (!job) return <div className="p-4 text-[13px] text-muted"><LuLoader className="mr-1 inline h-3.5 w-3.5 animate-spin" />Loading…</div>;
  const cancel = async () => { try { await api(`/jobs/${job.id}/cancel`, { method: 'POST' }); } catch (e) { toastError(e); } };
  const retry = async () => { try { await api(`/jobs/${job.id}/retry`, { method: 'POST' }); toast('success', 'Job started again'); refreshProject(job.project_id); } catch (e) { toastError(e); } };
  return (
    <div className="grid gap-4 border-t border-line bg-surface-2/60 p-4 lg:grid-cols-[1fr_1.2fr]">
      <div>
        <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Stages</h4>
        <ol className="space-y-1">{job.stages.map((s) => (
          <li key={s.key} className={cn('flex items-start gap-2 rounded-lg px-2 py-1.5 text-[13.5px]', s.status === 'running' && 'bg-[var(--fv-accent-soft)]')}>
            {s.status === 'done' ? <LuCircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : s.status === 'running' ? <LuLoader className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-cyan" /> : s.status === 'failed' ? <LuCircleX className="mt-0.5 h-4 w-4 shrink-0 text-critical" /> : <LuClock className="mt-0.5 h-4 w-4 shrink-0 text-faint" />}
            <span className="min-w-0 flex-1"><span className={cn('font-medium', s.status === 'pending' || s.status === 'skipped' ? 'text-faint' : 'text-fg')}>{s.label}</span>{s.detail && <span className="block text-[12.5px] text-muted">{s.detail}</span>}</span>
          </li>))}</ol>
        {job.error && <div className="mt-3 rounded-lg bg-critical/[0.07] p-2.5 text-[13px] text-critical ring-1 ring-critical/20">{job.error}</div>}
        <div className="mt-3 flex flex-wrap gap-2">
          {(job.status === 'running' || job.status === 'queued') && <Button size="sm" onClick={cancel}><LuCircleStop className="h-3.5 w-3.5" />Cancel</Button>}
          {(job.status === 'failed' || job.status === 'cancelled') && job.kind !== 'aoi_processing' && <Button size="sm" variant="primary" onClick={retry}><LuRotateCw className="h-3.5 w-3.5" />Retry</Button>}
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        {!!job.outputs.length && <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Outputs</h4>
          <div className="space-y-1">{job.outputs.map((o) => (
            <div key={o.file} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 ring-1 ring-line"><LuFileText className="h-4 w-4 shrink-0 text-indigo" /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-fg">{o.label}</span><span className="block truncate font-mono text-[11.5px] text-faint">{o.file}{o.sha256 ? ` · sha256 ${o.sha256.slice(0, 12)}…` : ''}</span></span>
              <a href={`/api/v1/jobs/${job.id}/files/${encodeURIComponent(o.file)}`} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-indigo" aria-label={`Download ${o.file}`}><LuDownload className="h-3.5 w-3.5" /></a></div>))}</div></div>}
        <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Execution log</h4>
          <pre className="max-h-[260px] overflow-auto rounded-lg bg-[var(--fv-code-bg)] ring-1 ring-line p-3 font-mono text-[12px] leading-relaxed text-[#C9D6E8]">{(job.logs || []).map((l, i) => <div key={i} className={l.level === 'error' ? 'text-[#FF9C9C]' : l.level === 'warning' ? 'text-[#F2C879]' : ''}><span className="text-[#6F86A6]">{l.t.slice(11, 19)}</span> {l.msg}</div>)}</pre></div>
      </div>
    </div>
  );
}

export function JobMonitor({ project, kind, title = 'Job monitor', compact }: { project: Project; kind?: string; title?: string; compact?: boolean }) {
  const q = useProjectJobs(project.id, kind);
  const [filter, setFilter] = useState<'all' | 'running' | 'succeeded' | 'failed' | 'queued'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const items = (q.data?.items || []).filter((j) => filter === 'all' || (filter === 'failed' ? j.status === 'failed' || j.status === 'cancelled' : j.status === filter));
  const count = (s: string) => (q.data?.items || []).filter((j) => (s === 'failed' ? j.status === 'failed' || j.status === 'cancelled' : j.status === s)).length;
  return (
    <Panel title={title} subtitle="Every job reports its real stages, progress, logs, outputs and errors." icon={LuWorkflow} bodyClass="p-0"
      actions={!compact && <Tabs value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All' }, { value: 'running', label: 'Running', count: count('running') }, { value: 'queued', label: 'Queued', count: count('queued') }, { value: 'succeeded', label: 'Completed', count: count('succeeded') }, { value: 'failed', label: 'Failed', count: count('failed') }]} />}>
      {!items.length ? <Empty icon={LuWorkflow} title="No jobs here">Jobs you start appear with live progress.</Empty> : (
        <ul>{items.map((j) => { const I = KIND_ICON[j.kind || ''] || LuWorkflow; const isOpen = open === j.id; return (
          <li key={j.id} className="border-b border-line/70 last:border-0">
            <button onClick={() => setOpen(isOpen ? null : j.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface-2">
              {isOpen ? <LuChevronDown className="h-4 w-4 text-faint" /> : <LuChevronRight className="h-4 w-4 text-faint" />}
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--fv-accent-soft)] text-indigo"><I className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold text-fg">{j.label || KIND_LABEL[j.kind || ''] || j.kind}</span><span className="block truncate text-[12.5px] text-muted">{KIND_LABEL[j.kind || '']} · started {timeAgo(j.created_at)} · {dur(j)}{j.warnings?.length ? ` · ${j.warnings.length} warning${j.warnings.length > 1 ? 's' : ''}` : ''}</span></span>
              <span className="hidden w-[160px] sm:block">{(j.status === 'running' || j.status === 'queued') && <><Progress value={j.progress} live /><span className="mt-0.5 block text-right text-[11.5px] tabular-nums text-muted">{Math.round(j.progress)}% · {j.stages.find((s) => s.status === 'running')?.label || 'Queued'}</span></>}</span>
              <JobStatus status={j.status} />
            </button>
            {isOpen && <JobDetail id={j.id} />}
          </li>); })}</ul>)}
    </Panel>
  );
}

const S2_RE = /^(B0[1-9]|B1[0-2]|B8A|SCL)$/;
const stem = (f?: string) => (f || '').replace(/\.[^.]+$/, '');
/** Sentinel-2 band name of a single-band file (stored band name, else its name, else its file name). */
const s2Single = (d: any): string => {
  if ((d.meta.bands || 0) !== 1) return '';
  for (const c of [(d.meta.band_names || [])[0], d.name, stem(d.filename)]) { const u = String(c || '').trim().toUpperCase(); if (S2_RE.test(u)) return u; }
  return '';
};
const bandNames = (d: any): string[] => { const one = s2Single(d); if (one) return [one]; return (d.meta.band_names || []).map((b: any) => String(b || '').toUpperCase()); };
const sarPols = (d: any): string[] => {
  const n = (d.meta.band_names?.some(Boolean) ? d.meta.band_names : [d.name]).map((b: any) => String(b || '').toUpperCase());
  return ['VV', 'VH'].filter((p) => n.some((b: string) => b === p || b.endsWith(p)));
};
type RKind = 's2stack' | 's2band' | 'sar' | 'other';
const rKind = (d: any): RKind => {
  if (s2Single(d)) return 's2band';
  const b = bandNames(d);
  if ((d.meta.bands || 0) > 1 && b.some((x) => ['B02', 'B03', 'B04', 'B08'].includes(x))) return 's2stack';
  if (sarPols(d).length) return 'sar';
  return 'other';
};
const KIND_TXT: Record<RKind, string> = { s2stack: 'Sentinel-2 scene', s2band: 'Sentinel-2 band', sar: 'Sentinel-1', other: 'Not used for features' };

function recommended(rasters: any[]): string[] {
  const stacks = rasters.filter((d) => rKind(d) === 's2stack');
  const opt = stacks.length ? [stacks[0]] : rasters.filter((d) => rKind(d) === 's2band' && !['B01', 'B09'].includes(s2Single(d)));
  const sar = rasters.filter((d) => rKind(d) === 'sar');
  const both = sar.find((d) => sarPols(d).length === 2);
  const sarSel = both ? [both] : (['VV', 'VH'].map((p) => sar.find((d) => sarPols(d).includes(p))).filter(Boolean) as any[]);
  return [...opt, ...sarSel].map((d) => d.id);
}

function FeaturesDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const { w } = useActiveProject();
  const ds = useDatasets(w?.id || null); const aois = useAois(w?.id || null);
  const items = (ds.data?.items || []).filter((d) => d.status === 'ready');
  const conf = (aois.data?.items || []).filter((a) => a.confirmed);
  const polys = items.filter((d) => d.category === 'vector' && d.meta.has_polygons);
  const rasters = items.filter((d) => d.category === 'raster' && d.meta.map_ready && !['soil'].includes(d.role || ''));
  const weather = items.filter((d) => d.category === 'table');
  const [aoi, setAoi] = useState(''); const [parcels, setParcels] = useState(''); const [rs, setRs] = useState<string[]>([]); const [wx, setWx] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAoi(conf[conf.length - 1]?.id || ''); setParcels((polys.find((d) => d.role === 'parcels') || polys[0])?.id || '');
    setRs(recommended(rasters)); setWx(weather.find((d) => d.role === 'weather')?.id || '');
  }, [open, ds.data, aois.data]);
  const submit = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/pipelines/parcel-features`, { method: 'POST', body: { aoi_id: aoi, parcels_dataset_id: parcels, raster_ids: rs, weather_dataset_id: wx || null } }); toast('success', 'Feature extraction started'); refreshProject(project.id); onClose(); }
    catch (e) { toastError(e, 'Could not start'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="Parcel feature engineering" description="Zonal statistics per parcel inside the confirmed area: reflectance bands and indices (NDVI, NDRE, NDMI, NDWI, BSI, EVI) with SCL cloud masking, Sentinel-1 VV/VH backscatter in dB, VH/VV ratio and RVI, and weather context."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!aoi || !parcels || !rs.length} onClick={submit}><LuPlay className="h-4 w-4" />Run feature extraction</Button></>}>
      <div className="space-y-4">
        {!conf.length && <div className="flex items-start gap-2 rounded-xl bg-warning/[0.08] p-3 text-[13.5px] ring-1 ring-warning/25"><LuTriangleAlert className="mt-0.5 h-4 w-4 text-warning" /><span>Confirm an area of interest on the map first (draw it, upload a boundary, or use the whole raster extent).</span><Button size="sm" className="ml-auto" onClick={() => { goMapStage('aoi'); navigate('/map'); }}>Open map</Button></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Area of interest (confirmed)"><Select className="w-full min-w-0" value={aoi} onChange={(e) => setAoi(e.target.value)}><option value="">Choose…</option>{conf.map((a) => <option key={a.id} value={a.id}>{a.name} · {(a.area_m2 / 1e4).toFixed(1)} ha</option>)}</Select></Field>
          <Field label="Parcel boundaries"><Select className="w-full min-w-0" value={parcels} onChange={(e) => setParcels(e.target.value)}><option value="">Choose…</option>{polys.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.meta.feature_count} polygons</option>)}</Select></Field>
        </div>
        <RasterPicker rasters={rasters} rs={rs} setRs={setRs} />
        <Field label="Weather table" hint="Optional — summarised as context, not used as model features (single point)"><Select className="w-full min-w-0" value={wx} onChange={(e) => setWx(e.target.value)}><option value="">None</option>{weather.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
      </div>
    </Dialog>
  );
}

function RasterPicker({ rasters, rs, setRs }: { rasters: any[]; rs: string[]; setRs: (v: string[]) => void }) {
  const order: RKind[] = ['s2stack', 's2band', 'sar', 'other'];
  const sorted = [...rasters].sort((a, b) => order.indexOf(rKind(a)) - order.indexOf(rKind(b)) || bandNames(a).join().localeCompare(bandNames(b).join()) || a.name.localeCompare(b.name));
  const sel = rasters.filter((d) => rs.includes(d.id));
  const optBands = new Set(sel.filter((d) => rKind(d) === 's2stack' || rKind(d) === 's2band').flatMap(bandNames).filter((b) => /^B/.test(b)));
  const hasScl = sel.some((d) => bandNames(d).includes('SCL'));
  const pols = new Set(sel.flatMap(sarPols));
  const indicesOk = optBands.has('B04') && optBands.has('B08');
  const allOn = rasters.length > 0 && rs.length === rasters.length;
  const toggle = (id: string, v: boolean) => setRs(v ? [...rs, id] : rs.filter((x) => x !== id));
  const group = (k: RKind) => rasters.filter((d) => rKind(d) === k).map((d) => d.id);
  const setGroup = (k: RKind) => { const ids = group(k); const on = ids.every((i) => rs.includes(i)); setRs(on ? rs.filter((i) => !ids.includes(i)) : Array.from(new Set([...rs, ...ids]))); };
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-fg-2">Rasters to sample</span>
        <span className="text-[12px] text-faint">{rs.length} of {rasters.length} selected</span>
        <span className="ml-auto flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => setRs(recommended(rasters))}>Recommended</Button>
          {group('s2band').length > 0 && <Button size="sm" variant="ghost" onClick={() => setGroup('s2band')}>S2 bands</Button>}
          <Button size="sm" variant="ghost" onClick={() => setRs(allOn ? [] : rasters.map((d) => d.id))}>{allOn ? 'Clear all' : 'Select all'}</Button>
        </span>
      </div>
      <div className="max-h-[300px] overflow-y-auto rounded-xl p-1.5 ring-1 ring-line [scrollbar-gutter:stable]">
        <div className="grid gap-1.5 sm:grid-cols-2">{sorted.map((d) => { const k = rKind(d); const names = bandNames(d).filter(Boolean); return (
          <label key={d.id} className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 ring-1 ring-line transition hover:bg-surface-2', rs.includes(d.id) && 'bg-[var(--fv-accent-soft)] ring-indigo/30', k === 'other' && 'opacity-75')}>
            <Checkbox checked={rs.includes(d.id)} onChange={(v) => toggle(d.id, v)} />
            <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{d.name}</span>
              <span className="block truncate text-[12px] text-muted">{KIND_TXT[k]} · {d.meta.bands} band(s){names.length ? ` · ${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''}` : ''}</span></span>
            {d.role && <Chip tone="navy">{d.role}</Chip>}
          </label>); })}</div>
      </div>
      <div className="mt-2 grid gap-1 rounded-xl bg-surface-2 p-2.5 text-[12.5px] text-fg-2 ring-1 ring-line">
        <span><b className="text-fg">Optical:</b> {optBands.size ? `${optBands.size} band(s) — ${Array.from(optBands).sort().join(', ')}` : 'none'}{optBands.size ? (indicesOk ? ' · indices NDVI, NDRE, NDMI, NDWI, BSI, EVI' : ' · indices need B04 and B08') : ''}{optBands.size ? (hasScl ? ' · SCL cloud mask' : ' · no SCL, clouds not masked') : ''}</span>
        <span><b className="text-fg">Radar:</b> {pols.size ? `${Array.from(pols).join(' + ')}${pols.size === 2 ? ' · VH/VV ratio and RVI' : ''}` : 'none'}</span>
      </div>
      {rs.length > 0 && !indicesOk &&
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-warning/[0.08] p-2.5 text-[13px] text-fg-2 ring-1 ring-warning/25"><LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />No Sentinel-2 red (B04) and near-infrared (B08) bands are selected, so NDVI, NDMI and the other indices can't be computed. TCI is a colour picture, not bands: select the B02–B12 and SCL files, or a stacked Sentinel-2 scene.</div>}
      <p className="mt-1.5 text-[12.5px] text-faint">Single-band files named B02…B12, B8A and SCL are combined automatically when they share a grid; a band in a selected stack is not read twice. B01 and B09 (atmospheric bands) are skipped.</p>
    </div>
  );
}

function PipelineStrip({ cards, jobs }: { cards: { kind: string; icon: any; title: string; text: string; action: string; go: () => void; primary?: boolean }[]; jobs: Job[] }) {
  return (
    <div className="mb-4 flex items-stretch gap-0 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 fv-noscroll">
      {cards.map((c, i) => {
        const kinds = c.kind.split(',');
        const mine = jobs.filter((j) => kinds.includes(j.kind || ''));
        const last = mine[0];
        const running = mine.some((j) => j.status === 'running' || j.status === 'queued');
        return (
          <React.Fragment key={c.title}>
            {i > 0 && <span className="flex shrink-0 items-center px-0.5 text-faint"><LuChevronRight className="h-4 w-4" /></span>}
            <button onClick={c.go} data-tt={c.text}
              className={cn('group flex min-w-[190px] flex-1 items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-surface-2', c.primary && 'bg-[var(--fv-accent-soft)] hover:bg-[var(--fv-accent-soft)] ring-1 ring-indigo/20')}>
              <span className={cn('relative grid h-9 w-9 shrink-0 place-items-center rounded-lg', last?.status === 'succeeded' ? 'bg-success/10 text-success' : last?.status === 'failed' ? 'bg-critical/10 text-critical' : 'bg-[var(--fv-accent-soft)] text-indigo')}>
                {running ? <LuLoader className="h-[18px] w-[18px] animate-spin" /> : <c.icon className="h-[18px] w-[18px]" />}
                <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-surface px-1 text-[10.5px] font-bold tabular-nums text-fg-2 ring-1 ring-line">{mine.length}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-fg">{c.title}</span>
                <span className="flex items-center gap-1 truncate text-[12px] text-muted">{last ? <>{last.status === 'succeeded' ? <LuCircleCheck className="h-3 w-3 text-success" /> : last.status === 'failed' ? <LuCircleX className="h-3 w-3 text-critical" /> : <LuClock className="h-3 w-3" />}{timeAgo(last.created_at)}</> : 'No runs yet'}</span>
              </span>
              <LuArrowRight className={cn('h-4 w-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-indigo', c.primary && 'text-indigo')} />
            </button>
          </React.Fragment>);
      })}
    </div>
  );
}

export default function ProcessingPage() {
  const { project } = useActiveProject();
  const [feat, setFeat] = useState(false);
  const jobs = useProjectJobs(project?.id || null);
  if (!project) return <Empty icon={LuWorkflow} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  const has = (k: string) => project.config.stages.some((s) => s.checks.some((c: any) => c.kind === k)) || true;
  const cards = [
    { kind: 'stack', icon: LuSquareStack, title: 'Scene stacking', text: 'Combine single-band rasters on one grid (e.g. Sentinel-2 B02–B12, Sentinel-1 VV/VH) into one multiband scene with band names and scale factors.', action: 'Open data readiness', go: () => navigate('/data?tab=readiness') },
    { kind: 'aoi_processing', icon: LuScanLine, title: 'AOI raster processing', text: 'Clip and mask rasters to the confirmed area, align grids (CRS, resolution, resampling), run quality checks and optional normalised-difference indices.', action: 'Open map tools', go: () => { goMapStage('configure'); navigate('/map'); } },
    { kind: 'parcel_features', icon: LuGrid3X3, title: 'Parcel features', text: 'Zonal statistics per parcel: bands, NDVI/NDRE/NDMI/NDWI/BSI/EVI, cloud masking, VV/VH dB, ratios and weather context. Output: a feature table with lineage.', action: 'Configure and run', go: () => setFeat(true), primary: true },
    { kind: 'train', icon: LuBrainCircuit, title: 'Model training', text: 'Train Random Forest or gradient-boosting models on labelled parcels with spatial cross-validation.', action: 'Open AI Model Studio', go: () => navigate('/models') },
    { kind: 'predict,verify', icon: LuRadar, title: 'Predict & verify', text: 'Run approved models over all parcels, compute health indicators and compare with declarations.', action: 'Open Intelligence', go: () => navigate('/intelligence') },
  ];
  void has;
  return (
    <>
      <PageTitle icon={LuWorkflow} title="Processing" description="Every processing step, its jobs, logs and outputs." />
      <PipelineStrip cards={cards} jobs={jobs.data?.items || []} />
      <JobMonitor project={project} />
      <FeaturesDialog project={project} open={feat} onClose={() => setFeat(false)} />
    </>
  );
}
