import React, { useEffect, useRef, useState } from 'react';
import {
  LuActivity, LuCheck, LuX, LuLoader, LuCircleDashed, LuSkipForward, LuChevronDown, LuTriangleAlert, LuDownload, LuEye, LuLayers, LuFocus, LuSave,
  LuArrowRight, LuRefreshCw, LuFileText, LuCircleCheck, LuClock, LuSprout,
} from 'react-icons/lu';
import { api, cn, invalidate } from '../../lib/core';
import { Spinner, toast } from '../../components/ui';
import type { Workspace } from '../../earth/data';
import { fmtArea, fmtBytes, jobsKey, type Job, type JobStage } from '../api';
import { go, setLayer, ws } from '../store';
import { mapHandle } from '../map';
import { Footer, Primary, Secondary, Section, StepHeader, useDatasets, useJob } from './shared';

const PAD = { top: 90, bottom: 90, left: 520, right: 90 };

function StageIcon({ s }: { s: JobStage['status'] }) {
  if (s === 'done') return <span className="grid h-6 w-6 place-items-center rounded-full bg-success text-white"><LuCheck className="h-3.5 w-3.5" /></span>;
  if (s === 'running') return <span className="fv-stage-run grid h-6 w-6 place-items-center rounded-full bg-indigo text-white"><LuLoader className="h-3.5 w-3.5 animate-spin" /></span>;
  if (s === 'skipped') return <span className="grid h-6 w-6 place-items-center rounded-full bg-surface-2 text-muted ring-1 ring-line"><LuSkipForward className="h-3 w-3" /></span>;
  if (s === 'failed' || s === 'cancelled') return <span className="grid h-6 w-6 place-items-center rounded-full bg-critical text-white"><LuX className="h-3.5 w-3.5" /></span>;
  return <span className="grid h-6 w-6 place-items-center rounded-full text-faint ring-1 ring-line"><LuCircleDashed className="h-3.5 w-3.5" /></span>;
}

const dur = (a?: string | null, b?: string | null) => { if (!a) return ''; const s = ((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 1000; return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`; };

export function ProcessingWidget({ w }: { w: Workspace }) {
  const jobId = ws.use((s) => s.jobId);
  const { job, error } = useJob(jobId);
  const [showLogs, setShowLogs] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (job?.status === 'succeeded') { invalidate(jobsKey(w.id)); go('results'); } }, [job?.status]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [job?.logs?.length, showLogs]);
  useEffect(() => { if (job?.aoi?.bbox) mapHandle.get().map?.fitBounds(job.aoi.bbox, { padding: PAD }); }, [job?.id]);
  if (!jobId) return <><StepHeader eyebrow="Processing" title="No processing running" /><Footer><Primary onClick={() => go('configure')}>Configure processing</Primary></Footer></>;
  if (!job) return <div className="grid place-items-center py-16">{error ? <p className="px-6 text-center text-[14px] text-critical">{error}</p> : <Spinner className="h-5 w-5" />}</div>;
  const running = job.status === 'queued' || job.status === 'running';
  const cancel = async () => { setCancelling(true); try { await api(`/jobs/${job.id}/cancel`, { method: 'POST' }); } catch (e: any) { toast('error', 'Could not cancel', e?.message); } finally { setCancelling(false); } };
  const cur = job.stages.find((s) => s.status === 'running');
  return (
    <>
      <StepHeader eyebrow="Processing" icon={LuActivity} title={running ? 'Processing your area' : job.status === 'failed' ? 'Processing failed' : job.status === 'cancelled' ? 'Processing cancelled' : 'Processing finished'}>
        {job.aoi.name} · {fmtArea(job.aoi.area_m2)} · {job.config.dataset_ids.length} dataset{job.config.dataset_ids.length > 1 ? 's' : ''}. Progress is reported by the server as each step completes.
      </StepHeader>
      <Section>
        <div className="flex items-end justify-between">
          <div className="text-[30px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-fg">{Math.round(job.progress)}<span className="text-[16px] text-muted">%</span></div>
          <div className="text-right text-[12.5px] text-muted">{job.status === 'queued' ? 'Waiting for a worker…' : running ? cur?.label : job.status}<br /><span className="tabular-nums">{dur(job.started_at || job.created_at, running ? null : job.finished_at)}</span></div>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className={cn('fv-progress h-full rounded-full transition-[width] duration-500', job.status === 'failed' || job.status === 'cancelled' ? 'bg-critical' : 'bg-indigo', running && 'fv-progress-live')} style={{ width: `${Math.max(2, job.progress)}%` }} /></div>
      </Section>
      <Section title="Stages">
        <ol className="relative space-y-0.5 before:absolute before:bottom-4 before:left-[11px] before:top-4 before:w-px before:bg-line">
          {job.stages.map((s, i) => (
            <li key={s.key} className={cn('relative flex gap-3 rounded-lg py-1.5 pr-2', s.status === 'running' && 'fv-stage-active')}>
              <StageIcon s={s.status} />
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-center gap-2"><span className={cn('text-[13.5px] font-medium', s.status === 'pending' ? 'text-faint' : 'text-fg')}>{i + 1}. {s.label}</span>
                  {s.started_at && s.status !== 'pending' && <span className="ml-auto text-[11.5px] tabular-nums text-faint">{dur(s.started_at, s.finished_at)}</span>}</div>
                {s.detail && <div className={cn('mt-0.5 text-[12px] leading-snug', s.status === 'failed' ? 'text-critical' : 'text-muted')}>{s.detail}</div>}
              </div>
            </li>))}
        </ol>
      </Section>
      {job.error && <Section><p className="flex gap-2 rounded-xl bg-critical/10 px-3 py-2 text-[13.5px] text-critical"><LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{job.error}</p></Section>}
      <Section>
        <button onClick={() => setShowLogs(!showLogs)} className="flex w-full items-center gap-2 text-left text-[13px] font-medium text-fg-2"><LuFileText className="h-3.5 w-3.5" />Processing details · {job.logs?.length || 0} log entries<LuChevronDown className={cn('ml-auto h-4 w-4 transition', showLogs && 'rotate-180')} /></button>
        {showLogs && <div ref={logRef} className="mt-2 max-h-56 overflow-y-auto rounded-lg bg-[#121A15] p-2.5 font-mono text-[11.5px] leading-relaxed text-[#CFE3D6]">
          {(job.logs || []).map((l, i) => <div key={i} className={cn(l.level === 'error' && 'text-[#FF9B8E]', l.level === 'warning' && 'text-[#F3CF7A]')}><span className="text-[#6E8A78]">{new Date(l.t).toLocaleTimeString()}</span> {l.msg}</div>)}
          {!job.logs?.length && <div className="text-[#6E8A78]">No log entries yet.</div>}
        </div>}
      </Section>
      <Footer onBack={running ? undefined : () => go('configure')} backLabel="Change configuration">
        {running ? <Secondary onClick={cancel} disabled={cancelling}><LuX className="h-4 w-4" />Cancel</Secondary> : <Primary onClick={() => go('configure')}><LuRefreshCw className="h-4 w-4" />Try again</Primary>}
      </Footer>
    </>
  );
}

// ================================================================== results
export function ProcessingResultsWidget({ w }: { w: Workspace }) {
  const jobId = ws.use((s) => s.jobId);
  const view = ws.use((s) => s.view);
  const { job } = useJob(jobId);
  const ds = useDatasets(w.id);
  const [next, setNext] = useState(false);
  if (!job) return <div className="grid place-items-center py-16"><Spinner className="h-5 w-5" /></div>;
  if (job.status !== 'succeeded') return <ProcessingWidget w={w} />;
  const s = job.summary || {};
  const files = job.outputs.filter((o) => o.role === 'clipped' || o.role === 'aligned' || o.role === 'index');
  const other = job.outputs.filter((o) => o.role === 'aoi' || o.role === 'manifest');
  const names = Object.fromEntries((ds.data?.items || []).map((d) => [d.id, d.name]));
  const idx = (s.features || []).find((f: any) => f.index)?.band_stats?.[0];
  const savePreset = async () => {
    try { await api(`/workspaces/${w.id}/presets`, { method: 'POST', body: { name: `${job.aoi.name} · ${new Date(job.created_at).toLocaleDateString()}`, config: job.config } }); ws.set({ config: job.config }); toast('success', 'Configuration saved'); }
    catch (e: any) { toast('error', 'Could not save', e?.message); }
  };
  return (
    <>
      <StepHeader eyebrow="Results" icon={LuCircleCheck} title="Processing complete">
        {job.aoi.name} ({fmtArea(job.aoi.area_m2)}) processed in {s.duration_s?.toFixed?.(1) ?? '—'} s. Your source files are unchanged; every result below is a new file.
      </StepHeader>
      <Section>
        <div className="grid grid-cols-3 gap-2 text-center">
          {([['Datasets', (s.inputs || []).length], ['Outputs', job.outputs.length], ['Warnings', job.warnings.length]] as const).map(([l, v]) => (
            <div key={l} className="rounded-xl bg-surface-2 py-2 ring-1 ring-line"><div className="text-[18px] font-semibold tabular-nums text-fg">{v}</div><div className="text-[12px] text-muted">{l}</div></div>))}
        </div>
      </Section>
      <Section title="On the map">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 ring-1 ring-line" role="radiogroup" aria-label="Layers to show">
          {([['original', 'Original data'], ['processed', 'Processed result']] as const).map(([v, l]) => (
            <button key={v} role="radio" aria-checked={view === v} onClick={() => ws.set({ view: v })} className={cn('h-8 rounded-lg text-[13.5px] font-medium transition', view === v ? 'bg-surface text-fg shadow-[var(--shadow-card)]' : 'text-muted hover:text-fg')}>{l}</button>))}
        </div>
        <button onClick={() => mapHandle.get().map?.fitBounds(job.aoi.bbox, { padding: PAD })} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-indigo hover:underline"><LuFocus className="h-3.5 w-3.5" />Zoom to the area</button>
      </Section>
      {!!job.warnings.length && <Section title="Warnings"><ul className="space-y-1">{job.warnings.map((x, i) => <li key={i} className="flex gap-1.5 text-[12.5px] text-warning-fg"><LuTriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{x}</li>)}</ul></Section>}
      <Section title="Data quality">
        <ul className="space-y-2">{(s.quality || []).map((q: any) => (
          <li key={q.dataset_id} className="text-[13px]">
            <div className="flex justify-between"><span className="truncate text-fg-2">{q.name}</span><span className="tabular-nums font-medium text-fg">{q.valid_percent.toFixed(1)} % valid</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line"><div className={cn('h-full rounded-full', q.valid_percent >= 90 ? 'bg-success' : q.valid_percent >= 50 ? 'bg-warning' : 'bg-critical')} style={{ width: `${q.valid_percent}%` }} /></div>
            <div className="mt-0.5 text-[11.5px] text-faint">{q.valid_pixels.toLocaleString()} of {q.pixels_in_aoi.toLocaleString()} pixels inside the area have data{q.constant_bands?.length ? ` · constant band(s) ${q.constant_bands.join(', ')}` : ''}</div>
          </li>))}</ul>
      </Section>
      {idx && (
        <Section title={idx.name}>
          <div className="grid grid-cols-3 gap-2 text-[12px]">
            {([['Mean', idx.mean], ['Median', idx.median], ['Range', null]] as const).map(([l, v]) => (
              <div key={l}><div className="text-muted">{l}</div><div className="text-[14px] font-semibold tabular-nums text-fg">{l === 'Range' ? `${idx.min.toFixed(2)} – ${idx.max.toFixed(2)}` : (v as number).toFixed(3)}</div></div>))}
          </div>
          <div className="mt-2 space-y-1">{(idx.classes || []).map((c: any) => (
            <div key={c.label} className="flex items-center gap-2 text-[12px]"><span className="w-16 tabular-nums text-muted">{c.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-[linear-gradient(90deg,#7A4A28,#D6C48C,#A6CE5A,#1F5E3B)]" style={{ width: `${c.percent}%` }} /></div>
              <span className="w-12 text-right tabular-nums text-fg-2">{c.percent.toFixed(1)} %</span></div>))}</div>
          <p className="mt-1.5 text-[11.5px] text-faint">Share of valid pixels in each value range. These are measurements, not crop or health classifications.</p>
        </Section>)}
      <Section title="Output files">
        <ul className="space-y-1">{[...files, ...other].map((o) => (
          <li key={o.file} className="flex items-center gap-2 rounded-lg px-2 py-1.5 ring-1 ring-line">
            <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium text-fg">{o.label}</span>
              <span className="block truncate text-[11.5px] text-muted">{o.file}{o.size ? ` · ${o.size[0]}×${o.size[1]} px · ${o.bands} band${o.bands === 1 ? '' : 's'}` : ''}{o.crs ? ` · EPSG:${o.crs.epsg}` : ''}{o.size_bytes ? ` · ${fmtBytes(o.size_bytes)}` : ''}</span></span>
            {o.preview && <button onClick={() => { ws.set({ view: 'processed' }); for (const x of job.outputs) if (x.preview) setLayer(`out:${x.file}`, { visible: x.file === o.file }); }} aria-label={`Show only ${o.label} on the map`} title="Show only this result on the map" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-indigo"><LuEye className="h-3.5 w-3.5" /></button>}
            <a href={`/api/v1/jobs/${job.id}/files/${encodeURIComponent(o.file)}`} aria-label={`Download ${o.file}`} title="Download" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-indigo"><LuDownload className="h-3.5 w-3.5" /></a>
          </li>))}</ul>
      </Section>
      {next && (
        <Section>
          <div className="rounded-xl bg-indigo/[0.06] p-3 ring-1 ring-indigo/20">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-fg"><LuSprout className="h-4 w-4 text-indigo" />Agricultural analysis</div>
            <p className="mt-1 text-[13px] leading-relaxed text-fg-2">Crop classification, yield estimation and DCS comparison are the next modules to be built. They will start from these processed outputs, so nothing here needs to be repeated. No analysis results are shown until those modules exist.</p>
          </div>
        </Section>)}
      <Footer onBack={() => go('configure')} backLabel="New processing">
        <Secondary onClick={savePreset} title="Save this processing configuration"><LuSave className="h-4 w-4" /></Secondary>
        <Primary onClick={() => setNext(true)}>Continue to analysis<LuArrowRight className="h-4 w-4" /></Primary>
      </Footer>
    </>
  );
}
