import React, { useState } from 'react';
import {
  LuArrowRight, LuDatabase, LuListChecks, LuBrainCircuit, LuScale, LuBot, LuFileText, LuPlus, LuBriefcase, LuFolderKanban, LuWorkflow,
  LuShieldCheck, LuCircleCheck, LuCircleX, LuLoader, LuClock, LuSparkles, LuMap,
} from 'react-icons/lu';
import { api, cn, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button } from '../../components/ui';
import { useActiveProject, useReadiness, useStatus } from '../store';
import { CAT_ICONS, Chip, Empty, Panel, Progress, Stat, StageIcon } from '../ui';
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
      <div className="relative max-w-xl"><div className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#9DB9DE]">Welcome</div>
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
  return (
    <>
      <section className="fv-hero relative mb-6 overflow-hidden rounded-3xl p-7 text-white sm:p-8">
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-white/12 ring-1 ring-white/20"><I className="h-4 w-4" /></span>
              <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#9DB9DE]">{project.category_label} · {w.name}</span></div>
            <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-[-0.025em]">{project.name}</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-[#C8D6EA]">{project.description || project.config.summary}</p>
            <div className="mt-4 flex flex-wrap gap-2 text-[11.5px]">
              <span className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">Workflow: {project.config.label}</span>
              {project.my_role_label && <span className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">Your role: {project.my_role_label}</span>}
              {project.settings.season && <span className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">Season: {project.settings.season}</span>}
            </div>
          </div>
          {s && <div className="w-full shrink-0 rounded-2xl bg-white/[0.07] p-5 ring-1 ring-white/15 backdrop-blur lg:w-[340px]">
            <div className="flex items-end justify-between"><div><div className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#9DB9DE]">Workflow completion</div><div className="mt-1 text-[34px] font-semibold leading-none tabular-nums">{s.percent}%</div></div><div className="text-right text-[12px] text-[#C8D6EA]">{s.completed} of {s.total} stages</div></div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[linear-gradient(90deg,#8DB8EC,#FFFFFF)] transition-[width] duration-700" style={{ width: `${s.percent}%` }} /></div>
            {next ? <button onClick={() => navigate(MODULE_PATH[next.action?.to || next.module])} className="mt-4 flex w-full items-center gap-3 rounded-xl bg-white px-3.5 py-2.5 text-left text-[#142B4A] transition hover:bg-[#EAF1FA]">
              <LuSparkles className="h-4 w-4 shrink-0 text-[#4779B8]" /><span className="min-w-0 flex-1"><span className="block text-[10.5px] font-semibold uppercase tracking-[.12em] text-[#4779B8]">Next recommended action</span><span className="block truncate text-[13px] font-semibold">{next.action?.label || next.label}</span></span><LuArrowRight className="h-4 w-4" /></button>
              : <div className="mt-4 flex items-center gap-2 text-[13px] font-medium"><LuCircleCheck className="h-4 w-4 text-[#8EE0C0]" />Every configured stage is complete.</div>}
          </div>}
        </div>
      </section>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat icon={LuDatabase} label="Validated datasets" value={r ? `${r.stats.ready}/${r.stats.total}` : '—'} hint={r ? `${r.stats.derived} derived · ${r.stats.synthetic} synthetic` : undefined} onClick={() => navigate('/data')} />
        <Stat icon={LuListChecks} tone={r && r.stats.required_met === r.stats.required_total ? 'success' : 'warning'} label="Required roles met" value={r ? `${r.stats.required_met}/${r.stats.required_total}` : '—'} hint="Dataset readiness" onClick={() => navigate('/data?tab=readiness')} />
        <Stat icon={LuBrainCircuit} tone="blue" label="Approved models" value={approved.length} hint={approved.map((m) => `${m.task.replace('_', ' ')} v${m.version}`).join(' · ') || 'None yet'} onClick={() => navigate('/models')} />
        <Stat icon={LuScale} tone={lastVer?.summary?.outcomes?.discrepancy ? 'critical' : 'muted'} label="Need field verification" value={lastVer ? lastVer.summary.outcomes?.discrepancy ?? 0 : '—'} hint={lastVer ? `of ${lastVer.summary.total} declarations` : 'No verification yet'} onClick={() => navigate('/intelligence?tab=verification')} />
        <Stat icon={LuShieldCheck} tone={pending.length ? 'warning' : 'muted'} label="Pending approvals" value={pending.length} hint={pending[0]?.title || 'Nothing waiting'} onClick={() => navigate('/agents')} />
      </div>

      {s && <Panel className="mb-6" title="Workflow" subtitle="Stages come from this project's configuration. Completion is checked against stored data, never estimated." icon={LuWorkflow} bodyClass="p-3">
        <div className="fv-stepper flex gap-1 overflow-x-auto pb-1">
          {s.stages.map((x, i) => (
            <button key={x.key} onClick={() => x.status !== 'planned' && navigate(MODULE_PATH[x.action?.to || x.module])} className={cn('group relative min-w-[132px] flex-1 rounded-xl p-3 text-left transition', x.key === s.next ? 'bg-[var(--fv-accent-soft)] ring-1 ring-indigo/25' : 'hover:bg-surface-2')}>
              <div className="flex items-center gap-2"><StageIcon status={x.status} className="h-4 w-4" /><span className="text-[10.5px] font-semibold tabular-nums text-faint">{String(i + 1).padStart(2, '0')}</span>{x.key === s.next && <span className="ml-auto rounded-full bg-indigo px-1.5 text-[9px] font-bold uppercase text-white">Next</span>}</div>
              <div className={cn('mt-1.5 text-[12.5px] font-semibold leading-tight', x.status === 'blocked' || x.status === 'planned' ? 'text-faint' : 'text-fg')}>{x.label}</div>
              <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted">{x.status === 'planned' ? 'Planned' : x.checks.map((c) => c.message).join(' · ')}</div>
            </button>))}
        </div>
      </Panel>}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel title="Dataset readiness" subtitle="Required and optional inputs for this project's workflow." icon={LuListChecks} actions={<Button size="sm" onClick={() => navigate('/data?tab=readiness')}>Manage<LuArrowRight className="h-3.5 w-3.5" /></Button>} bodyClass="p-2">
          {(r?.roles || []).map((x) => (
            <div key={x.key} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-2">
              {x.status === 'validated' ? <LuCircleCheck className="h-4.5 w-4.5 shrink-0 text-success" /> : x.status === 'invalid' ? <LuCircleX className="h-4.5 w-4.5 shrink-0 text-critical" /> : <LuClock className={cn('h-4.5 w-4.5 shrink-0', x.required ? 'text-warning' : 'text-faint')} />}
              <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium text-fg">{x.label}</div><div className="truncate text-[11.5px] text-muted">{x.datasets.length ? x.datasets.map((d) => r!.names[d]).join(', ') : x.hint}</div></div>
              {x.synthetic && <Chip tone="warning">Synthetic</Chip>}
              <Chip tone={x.required ? 'navy' : 'muted'}>{x.required ? 'Required' : 'Optional'}</Chip>
            </div>))}
        </Panel>
        <Panel title="Recent activity" subtitle="Processing jobs and agent runs in this project." icon={LuClock} bodyClass="p-2">
          {!activity.length && <Empty icon={LuMap} title="Nothing has run yet">Upload data and run a pipeline; jobs and agent runs appear here.</Empty>}
          {activity.map((a, i) => (
            <button key={i} onClick={() => navigate(a.to)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-surface-2">
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', a.kind === 'agent' ? 'bg-violet/10 text-violet' : 'bg-[var(--fv-accent-soft)] text-indigo')}>{a.kind === 'agent' ? <LuBot className="h-4 w-4" /> : <LuWorkflow className="h-4 w-4" />}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{a.title}</span><span className="block text-[11px] text-muted">{timeAgo(a.t)}</span></span>
              <span className={cn('text-[11px] font-semibold', a.status === 'succeeded' ? 'text-success' : a.status === 'failed' ? 'text-critical' : a.status === 'waiting_approval' ? 'text-warning' : 'text-cyan')}>{a.status === 'running' ? <LuLoader className="h-3.5 w-3.5 animate-spin" /> : a.status.replace('_', ' ')}</span>
            </button>))}
        </Panel>
      </div>
    </>
  );
}
