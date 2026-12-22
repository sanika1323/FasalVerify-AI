import React, { useEffect, useState } from 'react';
import { LuPlus, LuBriefcase, LuArchive, LuArchiveRestore, LuTrash2, LuArrowRight, LuDatabase, LuBrainCircuit, LuBot, LuFileText, LuCheck, LuPencil } from 'react-icons/lu';
import { api, cn, fmtDate, navigate, useLocation, useQuery } from '../../lib/core';
import { Button, Dialog, Field, Input, confirmDialog, toast, toastError } from '../../components/ui';
import { refreshProject, selectProject, useActiveProject, useStatus, type Project } from '../store';
import { CAT_ICONS, Chip, Empty, PageTitle, Progress } from '../ui';

type Templates = { categories: { key: string; label: string }[]; templates: { key: string; label: string; category: string; summary: string; stages: string[]; roles: string[] }[] };

export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { w } = useActiveProject();
  const t = useQuery<Templates>('plat:templates', () => api('/platform/templates'), { staleMs: 600000 });
  const [name, setName] = useState(''); const [desc, setDesc] = useState(''); const [cat, setCat] = useState('agriculture'); const [tpl, setTpl] = useState('');
  const [busy, setBusy] = useState(false);
  const tpls = t.data?.templates || [];
  const forCat = tpls.filter((x) => x.category === cat);
  const chosen = tpls.find((x) => x.key === (tpl || forCat[0]?.key || 'generic_geospatial')) || tpls.find((x) => x.key === 'generic_geospatial');
  useEffect(() => { setTpl(''); }, [cat]);
  const submit = async () => {
    if (!w) return;
    setBusy(true);
    try {
      const p = await api<Project>(`/workspaces/${w.id}/projects`, { method: 'POST', body: { name: name.trim(), description: desc.trim() || null, category: cat, template: chosen?.key } });
      toast('success', 'Project created', `${p.name} uses the “${p.config.label}” workflow.`);
      refreshProject(); selectProject(w.id, p.id); onClose(); setName(''); setDesc(''); navigate('/overview');
    } catch (e) { toastError(e, 'Could not create the project'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="New project" description={w ? `Projects in ${w.name} keep their own datasets, pipelines, models, agent runs and reports.` : 'Open a workspace first.'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!w || name.trim().length < 2 || !chosen} onClick={submit}>Create project</Button></>}>
      <div className="space-y-4">
        <Field label="Project name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. FasalVerify — Rabi 2026-27, Amravati" maxLength={100} /></Field>
        <Field label="Description" hint="Optional"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What this analysis is for" maxLength={1000} /></Field>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-fg-2">Category</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(t.data?.categories || []).map((c) => { const I = CAT_ICONS[c.key] || LuBriefcase; return (
              <button key={c.key} onClick={() => setCat(c.key)} aria-pressed={cat === c.key} className={cn('flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium transition', cat === c.key ? 'bg-indigo text-white shadow-[0_8px_20px_-10px_var(--fv-primary)]' : 'text-fg-2 ring-1 ring-line hover:bg-surface-2')}>
                <I className="h-4 w-4 shrink-0" /><span className="leading-tight">{c.label}</span></button>); })}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-fg-2">Workflow template</div>
          <div className="grid gap-2">
            {(forCat.length ? forCat : tpls.filter((x) => x.key === 'generic_geospatial')).map((x) => (
              <button key={x.key} onClick={() => setTpl(x.key)} className={cn('rounded-xl p-3 text-left transition', chosen?.key === x.key ? 'bg-[var(--fv-accent-soft)] ring-2 ring-indigo' : 'ring-1 ring-line hover:bg-surface-2')}>
                <div className="flex items-center gap-2 text-[13px] font-semibold text-fg">{chosen?.key === x.key && <LuCheck className="h-4 w-4 text-indigo" />}{x.label}</div>
                <p className="mt-0.5 text-[12px] text-muted">{x.summary}</p>
                <div className="mt-2 flex flex-wrap gap-1">{x.stages.map((s, i) => <span key={s} className="rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] text-fg-2 ring-1 ring-line">{i + 1}. {s}</span>)}</div>
              </button>))}
          </div>
          {!forCat.length && <p className="mt-1.5 text-[11.5px] text-faint">No specialised template for this category yet — it starts from the generic geospatial workflow, which you can extend.</p>}
        </div>
      </div>
    </Dialog>
  );
}

function ProjectCard({ p, active }: { p: Project; active: boolean }) {
  const st = useStatus(p.status === 'active' ? p.id : null);
  const I = CAT_ICONS[p.category] || LuBriefcase;
  const [edit, setEdit] = useState(false); const [name, setName] = useState(p.name);
  const act = async (body: any, msg: string) => { try { await api(`/projects/${p.id}`, { method: 'PATCH', body }); toast('success', msg); refreshProject(); } catch (e) { toastError(e); } };
  const del = async () => {
    if (!(await confirmDialog(`Delete “${p.name}”?`, 'All of its datasets, processing outputs, models, agent runs and reports are removed. This cannot be undone.', 'Delete project', true))) return;
    try { await api(`/projects/${p.id}`, { method: 'DELETE' }); toast('success', 'Project deleted'); refreshProject(); } catch (e) { toastError(e); }
  };
  return (
    <article className={cn('fv-card-hover group relative flex flex-col rounded-2xl border bg-surface p-5 transition', active ? 'border-indigo/40 shadow-[0_0_0_3px_var(--fv-accent-soft)]' : 'border-line', p.status === 'archived' && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[linear-gradient(135deg,#142B4A,#4779B8)] text-white shadow-[0_10px_24px_-12px_#203F66]"><I className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          {edit ? <form onSubmit={(e) => { e.preventDefault(); setEdit(false); if (name.trim() !== p.name) act({ name: name.trim() }, 'Project renamed'); }}><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setEdit(false)} /></form>
            : <h3 className="truncate text-[15px] font-semibold text-fg">{p.name}</h3>}
          <div className="mt-1 flex flex-wrap items-center gap-1.5"><Chip tone="navy">{p.category_label}</Chip>{active && <Chip tone="success" icon={LuCheck}>Active</Chip>}{p.status === 'archived' && <Chip>Archived</Chip>}</div>
        </div>
      </div>
      <p className="mt-3 line-clamp-2 min-h-[34px] text-[12.5px] text-muted">{p.description || p.config.summary}</p>
      {st.data && <div className="mt-3"><div className="mb-1 flex justify-between text-[11.5px] text-muted"><span>{p.config.label}</span><span className="font-semibold text-fg-2">{st.data.completed}/{st.data.total} stages</span></div><Progress value={st.data.percent} /></div>}
      <div className="mt-4 grid grid-cols-4 gap-2 text-center">
        {[[LuDatabase, p.counts?.datasets, 'Datasets'], [LuBrainCircuit, p.counts?.models, 'Models'], [LuBot, p.counts?.agent_runs, 'Agent runs'], [LuFileText, p.counts?.reports, 'Reports']].map(([Ic, v, l]: any) => (
          <div key={l} className="rounded-lg bg-surface-2 px-1 py-2"><Ic className="mx-auto h-3.5 w-3.5 text-faint" /><div className="mt-0.5 text-[14px] font-semibold tabular-nums text-fg">{v ?? 0}</div><div className="text-[10px] text-muted">{l}</div></div>))}
      </div>
      <div className="mt-4 flex items-center gap-1.5 border-t border-line pt-3">
        <span className="flex-1 text-[11px] text-faint">Created {fmtDate(p.created_at)}</span>
        <Button size="icon-sm" variant="ghost" title="Rename" aria-label="Rename" onClick={() => setEdit(true)}><LuPencil className="h-3.5 w-3.5" /></Button>
        {p.status === 'active' ? <Button size="icon-sm" variant="ghost" title="Archive" aria-label="Archive" onClick={() => act({ status: 'archived' }, 'Project archived')}><LuArchive className="h-3.5 w-3.5" /></Button>
          : <Button size="icon-sm" variant="ghost" title="Restore" aria-label="Restore" onClick={() => act({ status: 'active' }, 'Project restored')}><LuArchiveRestore className="h-3.5 w-3.5" /></Button>}
        <Button size="icon-sm" variant="ghost" title="Delete" aria-label="Delete" onClick={del}><LuTrash2 className="h-3.5 w-3.5 text-critical" /></Button>
        <Button size="sm" variant={active ? 'secondary' : 'primary'} onClick={() => { selectProject(p.workspace_id, p.id); navigate('/overview'); }}>{active ? 'Open' : 'Switch to'}<LuArrowRight className="h-3.5 w-3.5" /></Button>
      </div>
    </article>
  );
}

export default function ProjectsPage() {
  const { w, project, projects, loading } = useActiveProject();
  const { query } = useLocation();
  const [open, setOpen] = useState(query.get('new') === '1');
  useEffect(() => { if (query.get('new') === '1') setOpen(true); }, [query]);
  if (!w) return <Empty icon={LuBriefcase} title="Open a workspace first" action={<Button variant="primary" onClick={() => navigate('/workspaces')}>Go to workspaces</Button>}>Projects live inside workspaces.</Empty>;
  return (
    <>
      <PageTitle eyebrow={w.name} title="Projects" description="Each project is an independent analytical initiative with its own workflow, datasets, processing, models, agents and reports. Switching projects never mixes their data."
        actions={<Button variant="primary" size="lg" onClick={() => setOpen(true)}><LuPlus className="h-4 w-4" />New project</Button>} />
      {!loading && !projects.length && <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuBriefcase} title="No projects yet" action={<Button variant="primary" onClick={() => setOpen(true)}><LuPlus className="h-4 w-4" />Create the first project</Button>}>Start with the FasalVerify crop-verification template, or a generic geospatial or land-cover workflow.</Empty></div>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{projects.map((p) => <ProjectCard key={p.id} p={p} active={p.id === project?.id} />)}</div>
      <NewProjectDialog open={open} onClose={() => { setOpen(false); if (query.get('new')) navigate('/projects', { replace: true }); }} />
    </>
  );
}
