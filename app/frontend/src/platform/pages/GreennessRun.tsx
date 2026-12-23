// The Crop greenness tab: runs the leaf area and chlorophyll job on the active project's own image and parcels, then maps the result.
// Kelwad and Talegaon stay available as an example with a full season; they are never mixed with the project's data.
import React, { useEffect, useMemo, useState } from 'react';
import { LuDownload, LuLeaf, LuPlay, LuSprout, LuTriangleAlert, LuWheat } from 'react-icons/lu';
import { api, fmtDate, useQuery } from '../../lib/core';
import { Button, ErrorState, Input, Tabs, toast, toastError } from '../../components/ui';
import type { Job } from '../../gis/api';
import { refreshProject, type Project } from '../store';
import { Empty, Panel, Skel, Stat } from '../ui';
import { ExampleVillages, Explorer, type Field, type Results } from './CropGreenness';
import { JobDetail, useProjectJobs } from './Processing';

type Preview = { dataset_id: string; corners: number[][] };
type Options = { ready: boolean; reason: string | null; features_job_id: string | null; scene: string | null; image_date: string | null; preview: Preview | null };
type Ring = [number, number][];
type Shape = { properties: Omit<Field, 'farm_id' | 'path' | 'season'> & { parcel_id: string }; geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] } };

const WIDTH = 1000;
const mercator = ([lon, lat]: number[]): [number, number] => [(lon * Math.PI) / 180, -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
const ringsOf = ({ geometry: g }: Shape): Ring[] => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat());

/** The job's parcels in the shape the map draws: lon/lat become picture coordinates, 1000 units wide. */
function toResults(shapes: Shape[], name: string, limits: Results['limits'], preview: Preview | null): Results {
  const box = shapes.flatMap(ringsOf).flat().map(mercator).reduce(([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const scale = WIDTH / (box[2] - box[0] || 1);
  const place = (p: number[]) => { const [x, y] = mercator(p); return [(x - box[0]) * scale, (y - box[1]) * scale]; };
  const path = (s: Shape) => ringsOf(s).map((r) => `M${r.map((p) => place(p).map((v) => v.toFixed(2)).join(' ')).join('L')}Z`).join('');
  const fields = shapes.map((s) => ({ ...s.properties, farm_id: s.properties.parcel_id, path: path(s), season: [] }));
  const [left, top] = preview ? place(preview.corners[0]) : [0, 0], [right, bottom] = preview ? place(preview.corners[2]) : [0, 0];
  return { limits, villages: [{ name, dates: [], fields, size: [WIDTH, (box[3] - box[1]) * scale],
    picture: preview ? `/api/v1/datasets/${preview.dataset_id}/preview.png` : null, pictureBox: [left, top, right - left, bottom - top] }] };
}

function ProjectMap({ project, job }: { project: Project; job: Job }) {
  // The photo must be the image this run used, so it is dropped when a newer feature run has replaced it.
  const options = useOptions(project.id);
  const preview = options.data?.features_job_id === job.summary.features_job_id ? options.data?.preview ?? null : null;
  const shapes = useQuery<{ features: Shape[] }>(`plat:greenness-map:${job.id}`, () => api(`/jobs/${job.id}/files/parcels_greenness.geojson`), { staleMs: 3600000 });
  const results = useMemo(() => shapes.data && toResults(shapes.data.features, project.name, job.summary.limits, preview), [shapes.data, job.id, project.name, preview?.dataset_id]);
  if (shapes.error) return <ErrorState error={shapes.error} onRetry={shapes.refetch} />;
  if (!results || !options.data) return <Skel className="h-[560px]" />;
  return <Explorer key={job.id} results={results} about="Outlines are the parcels you uploaded." />;
}

const useOptions = (pid: string) => useQuery<Options>(`plat:greenness:${pid}`, () => api(`/projects/${pid}/greenness/options`), { staleMs: 5000 });

function ProjectGreenness({ project }: { project: Project }) {
  const options = useOptions(project.id), jobs = useProjectJobs(project.id, 'greenness');
  const [date, setDate] = useState(''), [busy, setBusy] = useState(false);
  const items = jobs.data?.items || [], last = items.find((j) => j.status === 'succeeded');
  const running = items.find((j) => j.status === 'running' || j.status === 'queued');
  const failed = items[0]?.status === 'failed' ? items[0] : undefined;
  const o = options.data;
  useEffect(() => { // the date in the image's name, else the one typed for the last run of the same image
    if (o && jobs.data) setDate((d) => d || o.image_date || (last?.summary.features_job_id === o.features_job_id ? last?.summary.image_date : '') || '');
  }, [o, jobs.data]);
  const run = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/pipelines/greenness`, { method: 'POST', body: { features_job_id: o!.features_job_id, image_date: date } }); toast('success', 'Greenness run started'); refreshProject(project.id); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  if (options.error || jobs.error) return <ErrorState error={(options.error || jobs.error)!} onRetry={() => { options.refetch(); jobs.refetch(); }} />;
  if (!o || !jobs.data) return <Skel className="h-[560px]" />;
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {o.ready && <label className="flex items-center gap-2 text-[13.5px] text-muted">Image date<Input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} className="w-[150px]" /></label>}
      <Button variant="primary" loading={busy || !!running} disabled={!o.ready || !date} onClick={run}><LuPlay className="h-4 w-4" />{last ? 'Re-run on current data' : 'Run on my data'}</Button>
    </div>);
  const progress = (running || failed) && <Panel bodyClass="p-0" title={running ? 'Running, about a minute' : 'The last run failed'}><JobDetail id={(running || failed)!.id} /></Panel>;
  if (!last) return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuLeaf} title="No greenness results yet" action={controls}>
        {!o.ready ? o.reason : date ? `Estimate leaf area and chlorophyll for every parcel, using ${o.scene}.` : `Enter the day ${o.scene} was taken. The model needs it to work out the sun's angle.`}</Empty></div>
      {progress}
    </div>);
  const s = last.summary, few = s.parcels - s.good;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 text-[13.5px] text-muted">Latest run {fmtDate(last.finished_at, true)} · image of {fmtDate(s.image_date)}</div>
        <a href={`/api/v1/jobs/${last.id}/files/greenness.csv`} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium text-fg-2 ring-1 ring-line hover:bg-surface-2"><LuDownload className="h-4 w-4" />CSV</a>
        {controls}
      </div>
      {!o.ready ? <p className="rounded-lg bg-warning/12 px-3 py-2 text-[13.5px] text-warning-fg">{o.reason} The results below are from the earlier run.</p>
        : o.features_job_id !== s.features_job_id && <p className="rounded-lg bg-warning/12 px-3 py-2 text-[13.5px] text-warning-fg">Your project data changed after this run. Run it again to update the results.</p>}
      {last.warnings.map((w) => <p key={w} className="rounded-lg bg-warning/12 px-3 py-2 text-[13.5px] text-warning-fg">{w}</p>)}
      {progress}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={LuSprout} label="Estimated" value={s.estimated} hint={`${s.parcels - s.estimated} had no clean pixels`} />
        <Stat icon={LuLeaf} tone="success" label="Leaf area" value={s.median.lai?.toFixed(2) ?? '—'} hint="Typical, m² per m²" />
        <Stat icon={LuWheat} tone="blue" label="Chlorophyll" value={s.median.chlorophyll?.toFixed(2) ?? '—'} hint="Typical, g per m²" />
        <Stat icon={LuTriangleAlert} tone={few ? 'warning' : 'success'} label="Caution" value={few} hint="Bare, tiny, cloudy, odd" />
      </div>
      <ProjectMap project={project} job={last} />
    </div>);
}

export function CropGreennessTab({ project }: { project: Project }) {
  const [source, setSource] = useState<'project' | 'example'>('project');
  return (
    <>
      <div className="mb-4"><Tabs value={source} onChange={setSource} items={[{ value: 'project', label: 'This project' }, { value: 'example', label: 'Example villages' }]} /></div>
      {source === 'project' ? <ProjectGreenness key={project.id} project={project} /> : <ExampleVillages />}
    </>);
}
