// Report generation: the supervised agents assemble the report from the project's real outputs; a person approves
// the field-visit list and the report. Export as PDF (the browser's print of the report page) or CSV.
import React, { useState } from 'react';
import { LuArrowRight, LuCheck, LuDownload, LuFileText, LuHourglass, LuLoader, LuPrinter, LuX } from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../lib/core';
import { toast, toastError } from '../components/ui';
import { refreshProject, useActiveProject } from '../platform/store';
import { Empty, Page } from './kit';

const SECTIONS = ['Project information', 'Geographical coverage', 'Dataset provenance and checksums', 'Model information', 'Evaluation results', 'Crop distribution',
  'Parcel-level predictions (CSV)', 'Verification results', 'Environmental context', 'Field-visit list', 'Limitations', 'Recommended human review actions'];

export default function ReportPage() {
  const { project } = useActiveProject();
  const pid = project?.id || null;
  const runs = useQuery<{ items: any[] }>(pid ? `plat:aruns:${pid}` : null, () => api(`/projects/${pid}/agent-runs`), { staleMs: 2000, refetchMs: 3000 });
  const appr = useQuery<any>(pid ? `plat:approvals:${pid}` : null, () => api(`/projects/${pid}/approvals`), { staleMs: 2000, refetchMs: 4000 });
  const reps = useQuery<{ items: any[] }>(pid ? `plat:reports:${pid}` : null, () => api(`/projects/${pid}/reports`), { staleMs: 3000, refetchMs: 5000 });
  const [busy, setBusy] = useState(false);
  if (!project) return <Page eyebrow="Report" title="No active project"><Empty title="Choose a project first" action={<button className="st-btn st-btn-primary" onClick={() => navigate('/project')}>Projects</button>} /></Page>;
  const run = runs.data?.items?.[0];
  const active = run && ['queued', 'running', 'waiting_approval'].includes(run.status);
  const pending = (appr.data?.items || []).filter((a: any) => a.status === 'pending');
  const start = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/agent-runs`, { method: 'POST', body: { max_parcels: 25 } }); toast('success', 'Report preparation started', 'The agents gather the evidence; you will be asked to approve the visit list and the report.'); runs.refetch(); }
    catch (e) { toastError(e, 'Could not start'); } finally { setBusy(false); }
  };
  const decide = async (a: any, decision: 'approve' | 'reject') => {
    const comment = decision === 'reject' ? prompt('Reason for rejecting') || '' : undefined;
    if (decision === 'reject' && !comment) return;
    try { await api(`/approvals/${a.id}`, { method: 'POST', body: { decision, comment } }); appr.refetch(); runs.refetch(); reps.refetch(); refreshProject(project.id); }
    catch (e) { toastError(e, 'Could not record the decision'); }
  };
  const steps: [string, string][] = [
    ['Agents assemble evidence', run ? (run.status === 'running' && !run.done?.includes('dcs_reconciliation') ? 'running' : 'done') : 'todo'],
    ['Officer approves the field-visit list', !run ? 'todo' : pending.some((a: any) => a.kind === 'worklist') ? 'waiting' : run.done?.includes('field_investigation') || run.status === 'completed' ? 'done' : run.status === 'running' ? 'todo' : 'todo'],
    ['Report drafted', run?.outputs?.report_id ? 'done' : run?.current_agent === 'reporting' ? 'running' : 'todo'],
    ['Officer approves the report', pending.some((a: any) => a.kind === 'report') ? 'waiting' : (reps.data?.items || []).some((r) => r.status === 'approved' && r.run_id === run?.id) ? 'done' : 'todo'],
  ];
  return (
    <Page wide eyebrow={`Step 6 · ${project.name}`} title="Generate a report" lede="Built only from this project's data and results. Officers approve before anything is released.">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-5">
          <section className="st-panel st-in p-6">
            <h2 className="text-[16px] font-semibold text-[var(--st-ink)]">What the report contains</h2>
            <ul className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-2">{SECTIONS.map((s, i) => <li key={s} className="st-in flex items-center gap-2 text-[13.5px] text-[var(--st-ink-2)]" style={{ animationDelay: `${i * 35}ms` }}><LuCheck className="h-3.5 w-3.5 text-[var(--st-accent)]" />{s}</li>)}</ul>
            <button className="st-btn st-btn-primary mt-6 h-11 w-full" disabled={busy || !!active} onClick={start}>{busy || active ? <LuLoader className="h-4 w-4 st-spin" /> : <LuFileText className="h-4 w-4" />}{active ? 'Preparing…' : 'Prepare a new report'}</button>
            {run?.error && <p className="mt-3 rounded-lg bg-[#FDECEE] px-3 py-2 text-[13px] text-[#9B2C36]">The last preparation stopped: {run.error}</p>}
          </section>
          {run && <section className="st-panel st-in p-6" style={{ animationDelay: '100ms' }}>
            <h2 className="text-[16px] font-semibold text-[var(--st-ink)]">Progress <span className="text-[13px] font-normal text-[var(--st-muted)]">· started {timeAgo(run.created_at)}</span></h2>
            <ol className="mt-4 space-y-3">{steps.map(([l, s], i) => (
              <li key={l} className="flex items-center gap-3">
                <span className={cn('grid h-7 w-7 place-items-center rounded-full text-[12px] font-bold', s === 'done' ? 'bg-[var(--st-accent)] text-white' : s === 'waiting' ? 'bg-[#FFF4E0] text-[#9A6A12] st-breathe' : s === 'running' ? 'border-2 border-[var(--st-accent)] text-[var(--st-accent)]' : 'border border-[var(--st-line-2)] text-[var(--st-muted)]')}>
                  {s === 'done' ? <LuCheck className="h-3.5 w-3.5" /> : s === 'waiting' ? <LuHourglass className="h-3.5 w-3.5" /> : s === 'running' ? <LuLoader className="h-3.5 w-3.5 st-spin" /> : i + 1}</span>
                <span className={cn('text-[14px]', s === 'todo' ? 'text-[var(--st-muted)]' : 'font-medium text-[var(--st-ink)]')}>{l}{s === 'waiting' && <span className="ml-2 text-[12.5px] font-normal text-[#9A6A12]">waiting for a person</span>}</span>
              </li>))}</ol>
            {pending.map((a: any) => (
              <div key={a.id} className="mt-4 rounded-xl border border-[#F0D9A8] bg-[#FFFBF2] p-4">
                <div className="text-[14px] font-semibold text-[var(--st-ink)]">{a.title}</div>
                <div className="mt-0.5 text-[12.5px] text-[var(--st-muted)]">Requested {timeAgo(a.requested_at)}{a.kind === 'worklist' && a.subject?.parcels ? ` · ${a.subject.parcels} parcels to visit` : ''}</div>
                {appr.data?.can_decide ? <div className="mt-3 flex gap-2"><button className="st-btn st-btn-primary h-9" onClick={() => decide(a, 'approve')}><LuCheck className="h-4 w-4" />Approve</button><button className="st-btn st-btn-ghost h-9" onClick={() => decide(a, 'reject')}><LuX className="h-4 w-4" />Reject</button>
                  {a.kind === 'worklist' && <button className="st-btn st-btn-quiet h-9" onClick={() => navigate('/agents')}>Review list</button>}</div>
                  : <p className="mt-2 text-[12.5px] text-[var(--st-muted)]">Waiting for an Agriculture Officer or workspace manager.</p>}
              </div>))}
          </section>}
        </div>
        <section className="st-panel st-in p-6" style={{ animationDelay: '80ms' }}>
          <h2 className="text-[16px] font-semibold text-[var(--st-ink)]">Reports</h2>
          {!(reps.data?.items || []).length ? <p className="mt-3 text-[14px] text-[var(--st-muted)]">No report yet. Prepare one to start.</p> :
            <div className="mt-3 divide-y divide-[var(--st-line)]">{reps.data!.items.map((r, i) => {
              const html = r.files.find((f: any) => f.file.endsWith('.html')); const csvs = r.files.filter((f: any) => f.file.endsWith('.csv'));
              const url = (f: string, inline = false) => `/api/v1/reports/${r.id}/files/${encodeURIComponent(f)}${inline ? '?inline=1' : ''}`;
              return (
                <div key={r.id} className="st-in py-4" style={{ animationDelay: `${i * 60}ms` }}>
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EEF3F7] text-[var(--st-ink-2)]"><LuFileText className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1"><div className="truncate text-[15px] font-semibold text-[var(--st-ink)]">{r.title}</div>
                      <div className="text-[12.5px] text-[var(--st-muted)]">{fmtDate(r.created_at, true)} · {r.status === 'approved' ? `approved ${timeAgo(r.approved_at)}` : r.status === 'draft' ? 'draft, waiting for approval' : r.status}</div></div>
                    <span className={cn('rounded-md px-2 py-0.5 text-[12px] font-semibold', r.status === 'approved' ? 'bg-[var(--st-soft)] text-[var(--st-accent)]' : r.status === 'rejected' ? 'bg-[#FDECEE] text-[#9B2C36]' : 'bg-[#FFF4E0] text-[#9A6A12]')}>{r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Rejected' : 'Draft'}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 pl-[52px]">
                    {html && <a className="st-btn st-btn-ghost h-9" href={url(html.file, true)} target="_blank" rel="noopener">Open<LuArrowRight className="h-3.5 w-3.5" /></a>}
                    {html && <button className="st-btn st-btn-ghost h-9" onClick={() => printPdf(url(html.file, true))}><LuPrinter className="h-4 w-4" />Save as PDF</button>}
                    {csvs.map((f: any) => <a key={f.file} className="st-btn st-btn-quiet h-9" href={url(f.file)} download><LuDownload className="h-4 w-4" />{f.file.replace('.csv', '').replace(/_/g, ' ')}</a>)}
                  </div>
                  {r.status !== 'approved' && <p className="mt-2 pl-[52px] text-[12px] text-[var(--st-muted)]">Drafts are marked as such inside the file until an officer approves them.</p>}
                </div>);
            })}</div>}
        </section>
      </div>
    </Page>
  );
}

/** Print the report page to PDF through the browser's own print dialog. */
function printPdf(url: string) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.src = url;
  f.onload = () => { try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { window.open(url, '_blank'); } setTimeout(() => f.remove(), 60000); };
  document.body.appendChild(f);
}
