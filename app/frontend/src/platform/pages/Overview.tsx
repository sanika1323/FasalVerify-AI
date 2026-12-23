import React, { useState } from 'react';
import {
  LuArrowRight, LuDatabase, LuListChecks, LuBrainCircuit, LuScale, LuBot, LuFileText, LuPlus, LuBriefcase, LuFolderKanban, LuWorkflow,
  LuShieldCheck, LuCircleCheck, LuCircleX, LuLoader, LuClock, LuSparkles, LuMap, LuUser, LuCalendar, LuActivity, LuHistory, LuMaximize2, LuFlaskConical,
} from 'react-icons/lu';
import { api, cn, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button } from '../../components/ui';
import { useActiveProject, useReadiness, useStatus } from '../store';
import { CAT_ICONS, Chip, Empty, InfoTip, JobStatus, KpiRow, OUTCOME_COLORS, OUTCOME_LABEL, Panel, Stat, StageIcon } from '../ui';
import { MiniMap } from '../MiniMap';

function ProgressRing({ value, size = 40 }: { value: number; size?: number }) {
  const r = size / 2 - 4, c = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-accent-soft)" strokeWidth="4" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-primary)" strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className="transition-[stroke-dashoffset] duration-700" /></svg>
      <span className="text-[11.5px] font-bold tabular-nums text-fg">{value}</span>
    </span>);
}

/** Tiny bar sparkline of real counts. */
export function Spark({ values, w = 48, h = 24 }: { values: number[]; w?: number; h?: number }) {
  const m = Math.max(1, ...values); const bw = w / values.length;
  return <svg width={w} height={h} aria-hidden>{values.map((v, i) => <rect key={i} x={i * bw + 1} y={h - (v / m) * (h - 2) - 1} width={Math.max(1, bw - 2)} height={(v / m) * (h - 2) + 1} rx={1} fill={v ? 'var(--fv-primary)' : 'var(--fv-line)'} opacity={v ? 0.85 : 1} />)}</svg>;
}
import { NewProjectDialog } from './Projects';

const MODULE_PATH: Record<string, string> = { overview: '/overview', data: '/data', map: '/map', processing: '/processing', models: '/models', intelligence: '/intelligence', agents: '/agents', reports: '/reports' };

export default function OverviewPage() {
  const { w, project, loading } = useActiveProject();
  const [newOpen, setNewOpen] = useState(false);
  const st = useStatus(project?.id || null);
  const rd = useReadiness(project?.id || null);
  const pid = project?.id;
  const jobs = useQuery<{ items: any[] }>(pid ? `pjobs:${pid}:ov` : null, () => api(`/projects/${pid}/jobs`), { staleMs: 5000, refetchMs: 10000 });
  const models = useQuery<{ items: any[] }>(pid ? `plat:models:${pid}` : null, () => api(`/projects/${pid}/models`), { staleMs: 8000 });
  const ver = useQuery<{ items: any[] }>(pid ? `plat:ver:${pid}` : null, () => api(`/projects/${pid}/verification`), { staleMs: 8000 });
  const runs = useQuery<{ items: any[] }>(pid ? `plat:runs:${pid}` : null, () => api(`/projects/${pid}/agent-runs`), { staleMs: 5000 });
  const appr = useQuery<{ items: any[] }>(pid ? `plat:approvals:${pid}` : null, () => api(`/projects/${pid}/approvals`), { staleMs: 5000 });

  if (!w) return (
    <div className="fv-hero relative overflow-hidden rounded-3xl p-10 text-white">
      <div className="relative max-w-xl"><div className="text-[12px] font-semibold uppercase tracking-[.2em] text-[#9DB9DE]">Welcome</div>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.025em]">Set up your first workspace</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[#C8D6EA]">A workspace is a logical environment for related projects — a district programme, a research team or a client. Inside it, each project gets its own guided workflow, data, models and agents.</p>
        <Button size="lg" className="mt-5 bg-white text-[#142B4A] hover:bg-[#EAF1FA]" onClick={() => navigate('/workspaces?new=1')}><LuFolderKanban className="h-4 w-4" />Create a workspace</Button></div>
    </div>);
  if (!project) return loading ? null : (
    <>
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuBriefcase} title={`No project in ${w.name} yet`} action={<Button variant="primary" onClick={() => setNewOpen(true)}><LuPlus className="h-4 w-4" />Create a project</Button>}>Choose a category and workflow template. FasalVerify AI's crop-verification workflow is available as a ready template.</Empty></div>
      <NewProjectDialog open={newOpen} onClose={() => setNewOpen(false)} />
    </>);

  const s = st.data; const r = rd.data;
  const I = CAT_ICONS[project.category] || LuBriefcase;
  const next = s?.stages.find((x) => x.key === s.next);
  const approved = (models.data?.items || []).filter((m) => m.status === 'approved');
  const lastVer = ver.data?.items[0];
  const pending = (appr.data?.items || []).filter((a) => a.status === 'pending');
  const activity = [
    ...(jobs.data?.items || []).map((j) => ({ t: j.finished_at || j.started_at || j.created_at, kind: 'job', title: j.label || j.kind, status: j.status, to: '/processing' })),
    ...(runs.data?.items || []).map((x) => ({ t: x.finished_at || x.created_at, kind: 'agent', title: 'Agent run — ' + x.goal.slice(0, 60), status: x.status, to: '/agents' })),
  ].sort((a, b) => (b.t || '').localeCompare(a.t || '')).slice(0, 8);
  const lastPred = (jobs.data?.items || []).find((j) => j.kind === 'predict' && j.status === 'succeeded');
  const parcelsDs = r?.roles.find((x) => x.key === 'parcels')?.datasets[0];
  const mapUrl = lastVer ? `/api/v1/verification/${lastVer.id}/map.geojson` : lastPred ? `/api/v1/jobs/${lastPred.id}/files/parcels_predicted.geojson` : parcelsDs ? `/api/v1/datasets/${parcelsDs}/features.geojson` : null;
  const outcomes: Record<string, number> = lastVer?.summary?.outcomes || {};
  // Jobs per day over the last 14 days (real job records).
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (13 - i)); return d; });
  const perDay = days.map((d) => (jobs.data?.items || []).filter((j) => { const t = new Date(j.created_at); return t >= d && t < new Date(d.getTime() + 864e5); }).length);
  const failed = (jobs.data?.items || []).filter((j) => j.status === 'failed').length;
  return (
    <>
      <div className="fv-hero-lite relative mb-6 flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl border border-line px-6 py-6">
        <span aria-hidden className="fv-hero-orbit" />
        <span className="fv-icon-solid relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white"><I className="h-7 w-7" /></span>
        <div className="relative min-w-0 flex-1">
          <div className="text-[12px] font-semibold uppercase tracking-[.14em] text-indigo">Project overview</div>
          <div className="flex items-center gap-2"><h1 className="truncate text-[26px] font-bold tracking-[-0.025em] text-fg"><span className="fv-grad-text">{project.name}</span></h1><InfoTip text={project.description || project.config.summary} /></div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip icon={LuWorkflow}>{project.config.label}</Chip>
            {project.my_role_label && <Chip icon={LuUser}>{project.my_role_label}</Chip>}
            {project.settings.season && <Chip icon={LuCalendar}>{project.settings.season}</Chip>}
          </div>
        </div>
        {s && <div className="relative flex items-center gap-3 rounded-2xl border border-line bg-surface/80 py-2.5 pl-2.5 pr-3 backdrop-blur">
          <ProgressRing value={s.percent} />
          <div className="min-w-0"><div className="text-[12px] font-medium uppercase tracking-[.06em] text-muted">Workflow</div><div className="text-[14px] font-semibold tabular-nums text-fg">{s.completed}/{s.total} stages</div></div>
          {next ? <Button variant="primary" size="sm" onClick={() => navigate(MODULE_PATH[next.action?.to || next.module])}><LuSparkles className="h-3.5 w-3.5" />{next.action?.label || next.label}</Button>
            : <Chip tone="success" icon={LuCircleCheck}>Complete</Chip>}
        </div>}
      </div>

      <KpiRow className="xl:[grid-template-columns:repeat(5,minmax(0,1fr))]">
        <Stat icon={LuDatabase} label="Datasets" value={r ? `${r.stats.ready}/${r.stats.total}` : '—'} hint={r ? `${r.stats.required_met}/${r.stats.required_total} required inputs` : undefined} onClick={() => navigate('/data')} />
        <Stat icon={LuActivity} tone={failed ? 'warning' : 'navy'} label="Jobs · 14 days" value={perDay.reduce((a, b) => a + b, 0)} hint={failed ? `${failed} failed in total` : 'All recent jobs OK'} spark={<Spark values={perDay} />} onClick={() => navigate('/processing')} />
        <Stat icon={LuBrainCircuit} tone="blue" label="Approved models" value={approved.length} hint={approved.map((m) => `${m.task.replace('_', ' ')} v${m.version}`).join(' · ') || 'None yet'} onClick={() => navigate('/models')} />
        <Stat icon={LuScale} tone={outcomes.discrepancy ? 'critical' : 'muted'} label="Discrepancies" value={lastVer ? outcomes.discrepancy ?? 0 : '—'} hint={lastVer ? `of ${lastVer.summary.total} declarations` : 'No verification yet'} onClick={() => navigate('/intelligence?tab=verification')} />
        <Stat icon={LuShieldCheck} tone={pending.length ? 'warning' : 'muted'} label="Approvals" value={pending.length} hint={pending[0]?.title || 'Nothing waiting'} onClick={() => navigate('/agents')} />
      </KpiRow>

      <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
        <Panel title={lastVer ? 'Verification map' : lastPred ? 'Estimated crop map' : 'Parcels'} icon={LuMap} bodyClass="p-3"
          subtitle="Preview drawn from the stored parcel layer of the latest run. Hover a parcel for its id; open the map for full analysis."
          actions={<Button size="sm" onClick={() => navigate('/map')}><LuMaximize2 className="h-3.5 w-3.5" />Open map</Button>}>
          <MiniMap url={mapUrl} height={420} colorOf={(p) => (p.outcome ? OUTCOME_COLORS[p.outcome] || '#8A97A8' : '#4779B8')} onPick={() => navigate('/map')} />
          {lastVer && <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">{Object.entries(OUTCOME_LABEL).filter(([k]) => outcomes[k]).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1.5 text-[12.5px] text-fg-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: OUTCOME_COLORS[k] }} />{l}<b className="tabular-nums text-fg">{outcomes[k]}</b></span>))}</div>}
        </Panel>
        <div className="flex flex-col gap-4">
          {s && <Panel title="Workflow" icon={LuWorkflow} bodyClass="p-2" subtitle="Stages come from this project's configuration; completion is checked against stored data.">
            <ol className="grid grid-cols-2 gap-1">{s.stages.map((x, i) => (
              <li key={x.key}><button onClick={() => x.status !== 'planned' && navigate(MODULE_PATH[x.action?.to || x.module])} data-tt={x.checks.map((c) => c.message).join(' · ') || x.label}
                className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition', x.key === s.next ? 'bg-[var(--fv-accent-soft)] ring-1 ring-indigo/25' : 'hover:bg-surface-2')}>
                <StageIcon status={x.status} className="h-4 w-4 shrink-0" />
                <span className={cn('min-w-0 flex-1 truncate text-[13px] font-medium', x.status === 'blocked' || x.status === 'planned' ? 'text-faint' : 'text-fg')}>{x.label}</span>
                <span className="text-[11px] tabular-nums text-faint">{String(i + 1).padStart(2, '0')}</span>
              </button></li>))}</ol>
          </Panel>}
          <Panel title="Recent activity" icon={LuHistory} bodyClass="p-1.5" className="flex-1">
            {!activity.length && <Empty icon={LuHistory} title="Nothing has run yet">Jobs and agent runs appear here.</Empty>}
            {activity.slice(0, 6).map((a, i) => (
              <button key={i} onClick={() => navigate(a.to)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2">
                <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg', a.kind === 'agent' ? 'bg-violet/10 text-violet' : 'bg-[var(--fv-accent-soft)] text-indigo')}>{a.kind === 'agent' ? <LuBot className="h-3.5 w-3.5" /> : <LuWorkflow className="h-3.5 w-3.5" />}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{a.title}</span><span className="block text-[11.5px] text-muted">{timeAgo(a.t)}</span></span>
                <JobStatus status={a.status} />
              </button>))}
          </Panel>
        </div>
      </div>

      <Panel className="mt-4" title="Dataset readiness" icon={LuListChecks} bodyClass="p-2" subtitle="Required and optional inputs for this project's workflow."
        actions={<Button size="sm" onClick={() => navigate('/data?tab=readiness')}>Manage<LuArrowRight className="h-3.5 w-3.5" /></Button>}>
        <div className="grid gap-1 md:grid-cols-2 xl:grid-cols-3">{(r?.roles || []).map((x) => (
          <div key={x.key} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-surface-2">
            {x.status === 'validated' ? <LuCircleCheck className="h-4 w-4 shrink-0 text-success" /> : x.status === 'invalid' ? <LuCircleX className="h-4 w-4 shrink-0 text-critical" /> : <LuClock className={cn('h-4 w-4 shrink-0', x.required ? 'text-warning' : 'text-faint')} />}
            <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-medium text-fg">{x.label}</div><div className="truncate text-[12px] text-muted">{x.datasets.length ? x.datasets.map((d) => r!.names[d]).join(', ') : x.hint}</div></div>
            {x.synthetic && <Chip tone="warning" icon={LuFlaskConical}>Synthetic</Chip>}
            {x.required && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo" data-tt="Required" />}
          </div>))}</div>
      </Panel>
    </>
  );
}
