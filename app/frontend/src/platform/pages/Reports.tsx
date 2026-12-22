import React, { useState } from 'react';
import { LuFileText, LuDownload, LuShieldCheck, LuDatabase, LuBrainCircuit, LuMap, LuWorkflow, LuScrollText, LuExternalLink, LuPrinter } from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button } from '../../components/ui';
import { useCan } from '../../lib/app';
import { useDatasets } from '../../gis/workflow/shared';
import { useActiveProject, useStatus } from '../store';
import { Chip, Empty, PageTitle, Panel } from '../ui';
import { fmtBytes } from '../../gis/api';

function download(name: string, text: string, type = 'text/csv') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const csv = (rows: any[][]) => rows.map((r) => r.map((v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');

export default function ReportsPage() {
  const { w, project } = useActiveProject();
  const can = useCan();
  const reps = useQuery<{ items: any[] }>(project ? `plat:reports:${project.id}` : null, () => api(`/projects/${project!.id}/reports`), { staleMs: 4000, refetchMs: 8000 });
  const models = useQuery<{ items: any[] }>(project ? `plat:models:${project.id}` : null, () => api(`/projects/${project!.id}/models`), { staleMs: 8000 });
  const ds = useDatasets(w?.id || null);
  const st = useStatus(project?.id || null);
  const [sel, setSel] = useState<string | null>(null);
  if (!project) return <Empty icon={LuFileText} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  const items = reps.data?.items || [];
  const cur = items.find((r) => r.id === sel) || items[0];
  const exportDatasets = () => download(`${project.name} - dataset report.csv`, csv([['name', 'type', 'role', 'provenance', 'status', 'crs', 'bounds', 'size_bytes', 'uploaded', 'sha256', 'derived_from', 'error'],
    ...(ds.data?.items || []).map((d) => [d.name, d.category, d.role, d.synthetic ? 'synthetic' : d.origin, d.status, d.meta.crs?.epsg ? `EPSG:${d.meta.crs.epsg}` : '', (d.meta.bounds || []).join(' '), d.size_bytes, d.created_at, d.sha256, (d.derived_from || []).join(' '), d.error])]));
  const exportModels = async () => {
    const full = await Promise.all((models.data?.items || []).map((m) => api(`/models/${m.id}`)));
    download(`${project.name} - model evaluation.json`, JSON.stringify(full, null, 2), 'application/json');
  };
  const exportWorkflow = () => download(`${project.name} - workflow status.csv`, csv([['stage', 'status', 'checks'], ...(st.data?.stages || []).map((s) => [s.label, s.status, s.checks.map((c) => `${c.met ? '✓' : '✗'} ${c.message}`).join(' | ')])]));
  return (
    <>
      <PageTitle eyebrow={project.name} icon={LuFileText} title="Reports and exports" description="Report drafts prepared by the Reporting Agent from approved data, with their approval status, plus exports of datasets, models, workflow and map views." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[[LuDatabase, 'Dataset report', 'Inventory with provenance, roles, CRS, checksums (CSV)', exportDatasets], [LuBrainCircuit, 'Model evaluation', 'Every model card with metrics and lineage (JSON)', exportModels], [LuWorkflow, 'Workflow execution', 'Stages and completion checks (CSV)', exportWorkflow], [LuMap, 'Map export', 'Export the current map view as PNG from the map toolbar', () => navigate('/map')], [LuScrollText, 'Audit report', 'Hash-chained record of actions', () => navigate('/admin/audit')]].map(([I, t, d, f]: any) => (
          <button key={t} onClick={f} disabled={t === 'Audit report' && !can('audit.view')} className="group flex flex-col rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-indigo/30 hover:shadow-[var(--shadow-lift)] disabled:opacity-50">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--fv-accent-soft)] text-indigo"><I className="h-4 w-4" /></span><span className="mt-2.5 text-[13px] font-semibold text-fg">{t}</span><span className="mt-0.5 text-[11.5px] text-muted">{d}</span>
          </button>))}
      </div>
      {!items.length ? <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuFileText} title="No report drafts yet" action={<Button variant="primary" onClick={() => navigate('/agents')}>Open Agentic AI</Button>}>The Reporting Agent prepares detailed verification reports at the end of a supervised agent run.</Empty></div> : (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <Panel title="Report drafts" icon={LuFileText} bodyClass="p-2">
            {items.map((r) => <button key={r.id} onClick={() => setSel(r.id)} className={cn('w-full rounded-xl p-3 text-left hover:bg-surface-2', cur?.id === r.id && 'bg-[var(--fv-accent-soft)]')}>
              <div className="text-[12.5px] font-semibold text-fg">{r.title}</div><div className="mt-1 flex items-center gap-2"><Chip tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'critical' : 'warning'}>{r.status === 'draft' ? 'Draft · awaiting approval' : r.status}</Chip><span className="text-[11px] text-muted">{timeAgo(r.created_at)}</span></div></button>)}
          </Panel>
          {cur && <Panel title={cur.title} subtitle={`${cur.status === 'approved' ? `Approved ${fmtDate(cur.approved_at, true)}` : 'Draft — approve it on the Agentic AI page'} · prepared by ${cur.created_by}`} icon={LuShieldCheck} bodyClass="p-0"
            actions={<><a href={`/api/v1/reports/${cur.id}/files/report.html?inline=1`} target="_blank" rel="noopener" className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium text-fg-2 ring-1 ring-line hover:bg-surface-2"><LuPrinter className="h-4 w-4" />Open / print to PDF</a></>}>
            <div className="flex flex-wrap gap-2 border-b border-line p-3">{cur.files.map((f: any) => <a key={f.file} href={`/api/v1/reports/${cur.id}/files/${f.file}`} className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[12px] font-medium text-fg-2 ring-1 ring-line hover:text-indigo"><LuDownload className="h-3.5 w-3.5" />{f.label}<span className="text-faint">{fmtBytes(f.size_bytes)}</span></a>)}</div>
            <iframe title="Report preview" src={`/api/v1/reports/${cur.id}/files/report.html?inline=1`} className="h-[760px] w-full rounded-b-2xl bg-[#F5F7FA]" sandbox="" />
          </Panel>}
        </div>)}
    </>
  );
}
