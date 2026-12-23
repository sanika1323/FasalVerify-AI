// Run AI model: a clean summary, one action, and the real execution as it happens.
import React, { useEffect, useState } from 'react';
import { LuArrowRight, LuBrainCircuit, LuCheck, LuCircleAlert, LuLoader, LuPlay, LuRotateCcw, LuSquare } from 'react-icons/lu';
import { api, cn, fmtDate, invalidate, navigate, timeAgo, useQuery } from '../lib/core';
import { toastError } from '../components/ui';
import { refreshProject, useActiveProject, useReadiness } from '../platform/store';
import { Count, Empty, Page, cropColor, useLatestRun, type RunJob } from './kit';
import type { AgriSettings } from './Project';

const SEASON: Record<string, string> = { kharif: 'Kharif', rabi: 'Rabi', zaid: 'Zaid' };

export default function RunPage() {
  const { w, project } = useActiveProject();
  const run = useLatestRun(project?.id || null, true);
  const rd = useReadiness(project?.id || null);
  const models = useQuery<{ items: any[] }>(project ? `plat:models:${project.id}` : null, () => api(`/projects/${project!.id}/models`), { staleMs: 8000 });
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useState(false);
  const job = run.data?.job || null;
  const live = !!job && ['queued', 'running'].includes(job.status);
  useEffect(() => { if (live) setWatch(true); }, [live]);
  useEffect(() => { if (job?.status === 'succeeded') { invalidate('pjobs:'); invalidate('plat:'); } }, [job?.status]);
  if (!project || !w) return <Page eyebrow="Step 4" title="Create a project first"><Empty title="No active project" action={<button className="st-btn st-btn-primary" onClick={() => navigate('/project?new=1')}>Configure a project</button>} /></Page>;
  const a: AgriSettings = (project.settings as any)?.agri || {};
  const approved = (models.data?.items || []).filter((m) => m.status === 'approved');
  const crop = approved.find((m) => m.task === 'crop_type');
  const roles = rd.data?.roles || [];
  const n = (k: string) => roles.find((r) => r.key === k)?.datasets.length || 0;
  const start = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/run-model`, { method: 'POST' }); setWatch(true); run.refetch(); refreshProject(project.id); }
    catch (e) { toastError(e, 'The model could not start'); } finally { setBusy(false); }
  };
  if (watch && job) return <Execution job={job} onBack={() => setWatch(false)} onAgain={start} />;
  const summary: [string, React.ReactNode][] = [
    ['Project', project.name], ['Study region', [a.village, a.taluka, a.district, a.state].filter(Boolean).join(', ') || w.name],
    ['Crop season', a.season ? `${SEASON[a.season]} ${a.year || ''}` : 'Not set'], ['Agricultural year', a.year || 'Not set'],
    ['Datasets', `${rd.data?.stats.ready ?? '…'} validated · ${n('parcels')} parcel layer · ${n('dcs')} survey record(s)`],
    ['Model', crop ? `${crop.name} · ${crop.algorithm_label.split(' (')[0]}` : 'No approved crop model'],
  ];
  return (
    <Page eyebrow={`Step 4 · ${project.name}`} title="Run the AI model" lede="Features are extracted for every parcel, crops are classified, and declarations are verified. You can leave this page while it runs.">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section className="st-panel st-in p-6">
          <dl className="divide-y divide-[var(--st-line)]">{summary.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[170px_minmax(0,1fr)] gap-4 py-3 text-[14.5px]"><dt className="text-[var(--st-muted)]">{k}</dt><dd className="font-medium text-[var(--st-ink)]">{v}</dd></div>))}
            <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-4 py-3 text-[14.5px]"><dt className="text-[var(--st-muted)]">Crop classes</dt>
              <dd className="flex flex-wrap gap-1.5">{(crop?.classes || a.crops || []).map((c: string) => <span key={c} className="st-chip"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: cropColor(c) }} />{c}</span>)}</dd></div>
          </dl>
          {crop && <p className="mt-3 text-[12.5px] text-[var(--st-muted)]">The model recognises the classes it was trained on{a.crops?.length ? '; crops you listed that it does not know are reported as unmapped' : ''}.</p>}
        </section>
        <section className="st-in relative overflow-hidden rounded-[18px] bg-[var(--st-ink)] p-8 text-white" style={{ animationDelay: '120ms' }}>
          <div aria-hidden className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(22,125,120,.55),transparent_65%)]" />
          <LuBrainCircuit className="relative h-9 w-9 text-[#7FD8D2]" />
          <h2 className="relative mt-5 text-[26px] font-semibold leading-tight tracking-[-0.02em]">One run, every parcel.</h2>
          <p className="relative mt-2 text-[14.5px] leading-relaxed text-white/70">Seven real processing stages, with progress from the server. If something is missing, the run stops and tells you why.</p>
          {!crop && <div className="relative mt-5 rounded-xl bg-white/10 p-3 text-[13.5px]">No approved crop model yet. An analyst trains one and an officer approves it in <button className="underline" onClick={() => navigate('/models')}>AI Model Studio</button>.</div>}
          <button className="st-btn relative mt-7 h-14 w-full bg-white text-[16px] font-semibold tracking-[.08em] text-[var(--st-ink)] hover:bg-[#E9F4F3] disabled:opacity-50" disabled={busy || !crop} onClick={start}>
            {busy ? <LuLoader className="h-5 w-5 st-spin" /> : <LuPlay className="h-5 w-5" />}RUN AI MODEL</button>
          {job && <button className="relative mt-3 w-full text-center text-[13px] text-white/60 hover:text-white" onClick={() => setWatch(true)}>Last run {job.status === 'succeeded' ? 'finished' : job.status} {timeAgo(job.finished_at || job.created_at)} · view</button>}
        </section>
      </div>
    </Page>
  );
}

function Execution({ job, onBack, onAgain }: { job: RunJob; onBack: () => void; onAgain: () => void }) {
  const done = job.status === 'succeeded'; const failed = job.status === 'failed' || job.status === 'cancelled';
  const running = !done && !failed;
  const cancel = () => api(`/jobs/${job.id}/cancel`, { method: 'POST' }).catch((e) => toastError(e, 'Could not cancel'));
  const logs = (job.logs || []).slice(-4);
  return (
    <div className="relative min-h-full overflow-hidden bg-[#0B1A22] text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60" style={{ background: 'radial-gradient(60% 60% at 75% 20%, rgba(22,125,120,.35), transparent 70%), radial-gradient(50% 50% at 10% 90%, rgba(59,130,160,.25), transparent 70%)' }} />
      <div className="relative mx-auto grid max-w-[1180px] gap-12 px-8 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <div className="text-[12.5px] font-semibold tracking-[.2em] text-[#7FD8D2]">{done ? 'COMPLETE' : failed ? (job.status === 'cancelled' ? 'CANCELLED' : 'STOPPED') : 'RUNNING'}</div>
          <h1 className="mt-3 text-[40px] font-semibold leading-[1.05] tracking-[-0.03em]">{done ? 'Your area is analysed.' : failed ? 'The run stopped.' : 'Analysing every parcel…'}</h1>
          <div className="mt-8 flex items-end gap-3"><span className="text-[84px] font-semibold leading-none tracking-[-0.05em]"><Count to={Math.round(job.progress)} ms={400} /></span><span className="mb-3 text-[24px] text-white/50">%</span></div>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><i className="block h-full rounded-full bg-[linear-gradient(90deg,#167D78,#7FD8D2)] transition-[width] duration-700" style={{ width: `${job.progress}%` }} /></div>
          {failed && job.error && <div className="mt-6 flex gap-3 rounded-xl bg-[#C8434F]/15 p-4 text-[14px] ring-1 ring-[#C8434F]/40"><LuCircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#FF8F98]" /><span>{job.error}</span></div>}
          {!!job.warnings?.length && <ul className="mt-4 space-y-1 text-[12.5px] text-[#F3CF7A]/90">{job.warnings.slice(0, 3).map((w, i) => <li key={i}>• {w}</li>)}</ul>}
          <div className="mt-8 flex flex-wrap gap-2">
            {done && <button className="st-btn h-12 bg-white px-6 text-[15px] text-[var(--st-ink)] hover:bg-[#E9F4F3]" onClick={() => navigate('/results?reveal=1')}>Reveal the results<LuArrowRight className="h-4 w-4" /></button>}
            {failed && <button className="st-btn h-11 bg-white px-5 text-[var(--st-ink)]" onClick={onAgain}><LuRotateCcw className="h-4 w-4" />Run again</button>}
            {running && <button className="st-btn h-11 px-4 text-white/80 ring-1 ring-white/25 hover:bg-white/10" onClick={cancel}><LuSquare className="h-4 w-4" />Cancel</button>}
            <button className="st-btn h-11 px-4 text-white/70 hover:text-white" onClick={onBack}>Back to summary</button>
          </div>
          <p className="mt-6 text-[12.5px] text-white/40">Started {fmtDate(job.created_at, true)}{running ? ' · you can leave this page; the run continues on the server.' : ''}</p>
        </div>
        <ol className="relative space-y-1">
          {job.stages.map((s, i) => {
            const st = s.status;
            return (
              <li key={s.key} className={cn('st-right relative flex gap-4 rounded-2xl px-5 py-4 transition-colors', st === 'running' && 'bg-white/[.07] ring-1 ring-white/15')} style={{ animationDelay: `${i * 70}ms` }}>
                <span className={cn('relative grid h-9 w-9 shrink-0 place-items-center rounded-full border text-[13px] font-semibold',
                  st === 'done' ? 'border-transparent bg-[#167D78]' : st === 'skipped' ? 'border-white/25 text-white/60' : st === 'running' ? 'border-[#7FD8D2] text-[#7FD8D2]' : st === 'failed' ? 'border-transparent bg-[#C8434F]' : 'border-white/15 text-white/35')}>
                  {st === 'done' ? <LuCheck className="h-4 w-4" /> : st === 'running' ? <LuLoader className="h-4 w-4 st-spin" /> : st === 'failed' ? '!' : i + 1}
                  {st === 'running' && <span className="absolute inset-0 rounded-full ring-4 ring-[#7FD8D2]/25 st-breathe" />}
                </span>
                <span className="min-w-0 pt-1">
                  <span className={cn('block text-[15.5px] font-medium', st === 'pending' ? 'text-white/40' : 'text-white')}>{s.label}</span>
                  {s.detail && <span className={cn('mt-0.5 block text-[13px]', st === 'failed' ? 'text-[#FF8F98]' : 'text-white/55')}>{st === 'skipped' ? 'Skipped · ' : ''}{s.detail}</span>}
                  {st === 'running' && logs.length > 0 && <span className="mt-1 block truncate font-mono text-[11.5px] text-white/40">{logs[logs.length - 1]?.msg}</span>}
                </span>
              </li>);
          })}
        </ol>
      </div>
    </div>
  );
}
