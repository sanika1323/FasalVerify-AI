import React, { useEffect, useState } from 'react';
import {
  LuBot, LuPlay, LuShieldCheck, LuNetwork, LuSprout, LuScale, LuClipboardList, LuFileText, LuWrench, LuRoute, LuCircleCheck, LuCircleX, LuLoader,
  LuChevronDown, LuChevronRight, LuHourglass, LuMessageSquareText, LuTriangleAlert, LuDatabase, LuBrainCircuit, LuLeaf, LuFingerprint, LuMap,
} from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button, Checkbox, Field, Input, Tabs, toast, toastError } from '../../components/ui';
import { refreshProject, useActiveProject, type Project } from '../store';
import { Chip, Empty, InfoTip, JobStatus, PageTitle, Panel } from '../ui';

const AGENT_ICON: Record<string, any> = { supervisor: LuNetwork, orchestrator: LuRoute, crop_intelligence: LuSprout, dcs_reconciliation: LuScale, field_investigation: LuClipboardList, reporting: LuFileText };
const KIND_ICON: Record<string, any> = { route: LuRoute, tool: LuWrench, summary: LuMessageSquareText, approval: LuHourglass, error: LuTriangleAlert };

function Architecture({ defs, active, done }: { defs: any; active?: string | null; done: string[] }) {
  const seq: string[] = defs?.sequence || [];
  const agents: Record<string, any> = Object.fromEntries((defs?.agents || []).map((a: any) => [a.key, a]));
  const Node = ({ k }: { k: string }) => { const a = agents[k]; const I = AGENT_ICON[k]; const on = active === k; const ok = done.includes(k); if (!a) return null; return (
    <div data-tt={a.role} className={cn('relative flex items-center gap-2.5 rounded-xl border bg-surface px-3 py-2.5 transition', on ? 'border-indigo shadow-[0_0_0_4px_var(--fv-accent-soft)]' : ok ? 'border-success/40' : 'border-line')}>
      {on && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-ping rounded-full bg-indigo" />}
      <span className={cn('relative grid h-8 w-8 shrink-0 place-items-center rounded-lg', ok ? 'bg-success/12 text-success' : on ? 'bg-indigo text-white' : 'bg-[var(--fv-accent-soft)] text-indigo')}>{on ? <LuLoader className="h-4 w-4 animate-spin" /> : <I className="h-4 w-4" />}
        {ok && <span className="absolute -bottom-1 -right-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-success text-white ring-2 ring-surface"><LuCircleCheck className="h-2.5 w-2.5" /></span>}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold leading-tight text-fg">{a.label.replace(' Agent', '')}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted" data-tt={a.tools.join(' · ')}><LuWrench className="h-3 w-3" />{a.tools.length} tool{a.tools.length === 1 ? '' : 's'}</span></span>
    </div>); };
  return (
    <div className="space-y-3">
      <div className="mx-auto w-full max-w-[280px]"><Node k="supervisor" /></div>
      <div className="relative mx-auto flex items-center justify-center gap-2 rounded-lg bg-[linear-gradient(90deg,#142B4A,#203F66)] px-3 py-1.5 text-[12.5px] text-white" data-tt="Approved tools only · the user's permissions · SHA-256 evidence hashes · audit chain · human approvals"><LuShieldCheck className="h-4 w-4 text-[#8DB8EC]" /><b>FasalTrust gateway</b><span className="hidden text-[#C3D0E2] md:inline">· tools · permissions · evidence · audit · approvals</span></div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{seq.map((k, i) => <div key={k} className="relative">{i > 0 && <LuChevronRight className="absolute -left-2.5 top-1/2 hidden h-3.5 w-3.5 -translate-y-1/2 text-faint xl:block" />}<Node k={k} /></div>)}</div>
      <div className="flex flex-wrap gap-1.5">{[[LuDatabase, 'FasalDataHub', 'Sentinel-1/2, parcels, DCS, weather · provenance'], [LuBrainCircuit, 'FasalFusion', 'Crop, sown status, growth stage (approved models)'], [LuLeaf, 'FasalHealth', 'Vigour and NDMI water-stress indicators'], [LuScale, 'FasalVerify', 'Comparison with DCS → evidence-backed cases']].map(([I, t, d]: any) => (
        <span key={t} data-tt={d} className="flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12.5px] font-medium text-fg-2 ring-1 ring-line"><I className="h-3.5 w-3.5 text-indigo" />{t}</span>))}</div>
    </div>
  );
}

function Step({ s }: { s: any }) {
  const [open, setOpen] = useState(false);
  const I = KIND_ICON[s.kind] || LuWrench;
  const text = s.kind === 'summary' && (s.output?.en || s.output?.mr);
  return (
    <li className="relative pl-9">
      <span className={cn('absolute left-0 top-1 grid h-7 w-7 place-items-center rounded-full ring-4 ring-surface', s.status === 'failed' || s.status === 'refused' ? 'bg-critical/12 text-critical' : s.status === 'retrying' ? 'bg-warning/15 text-warning' : s.status === 'waiting' ? 'bg-warning/15 text-warning' : s.kind === 'route' ? 'bg-violet/12 text-violet' : s.kind === 'summary' ? 'bg-success/12 text-success' : 'bg-[var(--fv-accent-soft)] text-indigo')}><I className="h-3.5 w-3.5" /></span>
      <button onClick={() => setOpen(!open)} className="flex w-full items-start gap-2 text-left">
        <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-fg">{s.title}</span>
          <span className="block text-[12px] text-muted">{s.agent.replace(/_/g, ' ')}{s.tool ? ` · ${s.tool}` : ''}{s.duration_ms !== null ? ` · ${s.duration_ms} ms` : ''}{s.attempt > 1 ? ` · attempt ${s.attempt}` : ''} · {fmtDate(s.finished_at, true)}</span></span>
        {s.output_sha256 && <span className="hidden items-center gap-1 font-mono text-[11px] text-faint sm:flex" title="SHA-256 of the stored output"><LuFingerprint className="h-3 w-3" />{s.output_sha256.slice(0, 10)}</span>}
        {open ? <LuChevronDown className="mt-0.5 h-4 w-4 text-faint" /> : <LuChevronRight className="mt-0.5 h-4 w-4 text-faint" />}
      </button>
      {s.error && <div className="mt-1 rounded-lg bg-critical/[0.07] px-2.5 py-1.5 text-[12.5px] text-critical">{s.error}</div>}
      {text && <div className="mt-1.5 space-y-1.5 rounded-xl bg-surface-2 p-3 text-[13px] leading-relaxed text-fg-2 ring-1 ring-line">{s.output.en && <p>{s.output.en}</p>}{s.output.mr && <p lang="mr" className="text-fg">{s.output.mr}</p>}</div>}
      {!!s.evidence?.length && <div className="mt-1.5 flex flex-wrap gap-1">{s.evidence.slice(0, 8).map((e: string) => <span key={e} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-muted ring-1 ring-line">{e}</span>)}{s.evidence.length > 8 && <span className="text-[11px] text-faint">+{s.evidence.length - 8}</span>}</div>}
      {open && <div className="mt-2 grid gap-2 md:grid-cols-2"><pre className="max-h-[240px] overflow-auto rounded-lg bg-[var(--fv-code-bg)] ring-1 ring-line p-2.5 font-mono text-[11.5px] text-[#C9D6E8]"><span className="text-[#6F86A6]">// input</span>{'\n'}{JSON.stringify(s.input, null, 2)}</pre><pre className="max-h-[240px] overflow-auto rounded-lg bg-[var(--fv-code-bg)] ring-1 ring-line p-2.5 font-mono text-[11.5px] text-[#C9D6E8]"><span className="text-[#6F86A6]">// output</span>{'\n'}{JSON.stringify(s.output, null, 2)}</pre></div>}
    </li>
  );
}

function Approvals({ project }: { project: Project }) {
  const q = useQuery<{ can_decide: boolean; items: any[] }>(`plat:approvals:${project.id}`, () => api(`/projects/${project.id}/approvals`), { staleMs: 3000, refetchMs: 6000 });
  const [comment, setComment] = useState<Record<string, string>>({});
  const decide = async (id: string, decision: 'approve' | 'reject') => {
    try { await api(`/approvals/${id}`, { method: 'POST', body: { decision, comment: comment[id] || null } }); toast('success', decision === 'approve' ? 'Approved' : 'Rejected'); q.refetch(); refreshProject(project.id); }
    catch (e) { toastError(e); }
  };
  const items = q.data?.items || [];
  return (
    <Panel title="Human approvals" subtitle="District Agriculture Officer (or workspace managers) approve worklists and reports. Agents cannot approve their own drafts." icon={LuShieldCheck} bodyClass="p-2">
      {!items.length && <Empty icon={LuShieldCheck} title="No approval requests yet" />}
      {items.map((a) => (
        <div key={a.id} className={cn('rounded-xl p-3', a.status === 'pending' && 'bg-warning/[0.06] ring-1 ring-warning/25')}>
          <div className="flex items-start gap-2"><span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-fg">{a.title}</span><span className="block text-[12px] text-muted">{a.kind} · requested by {a.requested_by} · {timeAgo(a.requested_at)}</span></span>
            <Chip tone={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'critical' : 'warning'}>{a.status}</Chip></div>
          {a.subject?.criteria && <p className="mt-1 text-[12.5px] text-muted">{a.subject.criteria}</p>}
          {a.comment && <p className="mt-1 text-[12.5px] text-fg-2">“{a.comment}”</p>}
          {a.status === 'pending' && (q.data?.can_decide ? <div className="mt-2 flex gap-2"><Input value={comment[a.id] || ''} onChange={(e) => setComment({ ...comment, [a.id]: e.target.value })} placeholder="Comment (required to reject)" className="flex-1" />
            <Button size="md" onClick={() => decide(a.id, 'reject')}>Reject</Button><Button size="md" variant="primary" onClick={() => decide(a.id, 'approve')}><LuShieldCheck className="h-4 w-4" />Approve</Button></div>
            : <p className="mt-1.5 text-[12.5px] text-faint">Waiting for a District Agriculture Officer or workspace manager.</p>)}
        </div>))}
    </Panel>
  );
}

export default function AgentsPage() {
  const { project } = useActiveProject();
  const defs = useQuery<any>('plat:agentdefs', () => api('/platform/agents'), { staleMs: 600000 });
  const runs = useQuery<{ items: any[] }>(project ? `plat:runs:${project.id}` : null, () => api(`/projects/${project!.id}/agent-runs`), { staleMs: 2500, refetchMs: 4000 });
  const [sel, setSel] = useState<string | null>(null);
  const items = runs.data?.items || [];
  const current = sel || items[0]?.id || null;
  const run = useQuery<any>(current ? `plat:run:${current}` : null, () => api(`/agent-runs/${current}`), { staleMs: 1500, refetchMs: 2500 });
  const [goal, setGoal] = useState('Prepare crop intelligence, reconcile DCS records and draft the field worklist and report.');
  const [maxP, setMaxP] = useState('25'); const [fresh, setFresh] = useState(false); const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'trace' | 'worklist' | 'summary'>('trace');
  if (!project) return <Empty icon={LuBot} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  if (!project.config.modules.agents) return <><PageTitle icon={LuBot} title="Agentic AI" /><Empty icon={LuBot} title="No agent workflow configured">This project's template does not define agents. The FasalVerify template includes the Supervisor–Specialist workflow.</Empty></>;
  const r = run.data;
  const active = items.some((x) => ['queued', 'running', 'waiting_approval'].includes(x.status));
  const start = async () => {
    setBusy(true);
    try { const x = await api<any>(`/projects/${project.id}/agent-runs`, { method: 'POST', body: { goal, max_parcels: Number(maxP) || 25, refresh_predictions: fresh, refresh_verification: fresh } }); setSel(x.id); toast('success', 'Agent run started'); runs.refetch(); }
    catch (e) { toastError(e, 'Could not start'); } finally { setBusy(false); }
  };
  const wl = r?.outputs?.worklist?.items || [];
  const crop = r?.outputs?.crop?.text; const cases = r?.outputs?.cases?.text;
  return (
    <>
      <PageTitle icon={LuBot} title="Agentic AI" description="Supervisor and five specialist agents, every step audited and approved." />
      <Panel className="mb-4" title="Architecture" subtitle="From the FasalVerify Agentic AI Architecture (Phase 1 MVP). The highlighted agent is working now." icon={LuNetwork}>
        <Architecture defs={defs.data} active={r?.status === 'running' ? r.current_agent : r?.status === 'waiting_approval' ? 'field_investigation' : null} done={r?.done || []} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <Panel title="Start a supervised run" icon={LuPlay}>
            <div className="space-y-3">
              <Field label="Goal"><textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={3} className="w-full rounded-md border border-line bg-bg-2 px-2.5 py-2 text-[14px] text-fg outline-none focus:border-indigo/70" /></Field>
              <Field label="Maximum parcels in the field worklist"><Input value={maxP} onChange={(e) => setMaxP(e.target.value)} inputMode="numeric" /></Field>
              <Checkbox checked={fresh} onChange={setFresh} label="Re-run predictions and verification even if current" />
              <Button variant="primary" size="lg" className="w-full" loading={busy} disabled={active} onClick={start}><LuBot className="h-4 w-4" />{active ? 'A run is active' : 'Start agent run'}</Button>
              <p className="flex items-center gap-1.5 text-[12px] text-muted"><InfoTip text="Needs a parcel feature run, an approved crop-type model and a DCS dataset. The Orchestrator runs approved predictions and verification when they are missing or stale." />Requirements</p>
            </div>
          </Panel>
          <Approvals project={project} />
          <Panel title="Run history" icon={LuHourglass} bodyClass="p-2">
            {!items.length && <Empty icon={LuBot} title="No runs yet" />}
            {items.map((x) => <button key={x.id} onClick={() => setSel(x.id)} className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-2', current === x.id && 'bg-[var(--fv-accent-soft)]')}><span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{x.goal}</span><span className="block text-[12px] text-muted">{timeAgo(x.created_at)} · {x.done.length}/5 agents</span></span><JobStatus status={x.status} /></button>)}
          </Panel>
        </div>
        <Panel title={r ? 'Execution trace' : 'Run'} subtitle={r ? `${r.id} · started ${fmtDate(r.created_at, true)}` : 'Start a run to see each routing decision and tool call.'} icon={LuRoute}
          actions={r && <><JobStatus status={r.status} />{r.outputs?.report_id && <Button size="sm" onClick={() => navigate('/reports')}><LuFileText className="h-3.5 w-3.5" />Report</Button>}</>}>
          {!r ? <Empty icon={LuRoute} title="No run selected" /> : <>
            {r.error && <div className="mb-4 flex gap-2 rounded-xl bg-critical/[0.07] p-3 text-[13.5px] text-critical ring-1 ring-critical/20"><LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Escalated to a person:</b> {r.error}</span></div>}
            {r.status === 'waiting_approval' && <div className="mb-4 flex items-center gap-2 rounded-xl bg-warning/[0.08] p-3 text-[13.5px] ring-1 ring-warning/25"><LuHourglass className="h-4 w-4 text-warning" /><span className="flex-1">The Field Investigation Agent's worklist is waiting for District Officer approval. The run resumes automatically after the decision.</span></div>}
            <Tabs value={tab} onChange={setTab} className="mb-4" items={[{ value: 'trace', label: 'Trace', count: r.steps?.length }, { value: 'summary', label: 'Summaries' }, { value: 'worklist', label: 'Field worklist', count: wl.length }]} />
            {tab === 'trace' && <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">{(r.steps || []).map((s: any) => <Step key={s.id} s={s} />)}{(r.status === 'running' || r.status === 'queued') && <li className="relative pl-9 text-[13px] text-muted"><span className="absolute left-0 top-0 grid h-7 w-7 place-items-center rounded-full bg-cyan/12 text-cyan ring-4 ring-surface"><LuLoader className="h-3.5 w-3.5 animate-spin" /></span>Working…</li>}</ol>}
            {tab === 'summary' && <div className="space-y-4">{!crop && !cases && <Empty icon={LuMessageSquareText} title="No summaries yet" />}
              {crop && <div><h4 className="mb-1.5 flex items-center gap-1.5 text-[13.5px] font-semibold text-fg"><LuSprout className="h-4 w-4 text-success" />Crop Intelligence Agent</h4><p className="rounded-xl bg-surface-2 p-3 text-[13.5px] leading-relaxed text-fg-2 ring-1 ring-line">{crop.en}</p><p lang="mr" className="mt-2 rounded-xl bg-surface-2 p-3 text-[14px] leading-relaxed text-fg ring-1 ring-line">{crop.mr}</p></div>}
              {cases && <div><h4 className="mb-1.5 flex items-center gap-1.5 text-[13.5px] font-semibold text-fg"><LuScale className="h-4 w-4 text-cyan" />DCS Reconciliation Agent</h4><p className="rounded-xl bg-surface-2 p-3 text-[13.5px] leading-relaxed text-fg-2 ring-1 ring-line">{cases.en}</p><p lang="mr" className="mt-2 rounded-xl bg-surface-2 p-3 text-[14px] leading-relaxed text-fg ring-1 ring-line">{cases.mr}</p></div>}</div>}
            {tab === 'worklist' && (wl.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-[13px]"><thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-[.08em] text-muted"><th className="py-2 pr-2">#</th><th className="pr-2">Parcel</th><th className="pr-2">Outcome</th><th className="pr-2">Why</th><th>Inspection instructions</th></tr></thead>
              <tbody>{wl.map((it: any) => <tr key={it.case_id} className="border-b border-line/60 align-top"><td className="py-2 pr-2 font-semibold tabular-nums">{it.visit}</td><td className="pr-2"><div className="font-medium text-fg">{it.parcel_id}</div><div className="text-[12px] text-muted">survey {it.survey_no}</div></td><td className="pr-2"><Chip tone={it.outcome === 'discrepancy' ? 'critical' : 'warning'}>{it.outcome}</Chip></td><td className="pr-2 text-fg-2">{it.reasons.join(' ')}</td><td className="text-muted">{it.instructions.join(' ')}</td></tr>)}</tbody></table>
              <p className="mt-2 text-[12.5px] text-faint">Visiting order follows a nearest-neighbour route over parcel centres. Status: {r.outputs?.worklist_decision || 'awaiting approval'}.</p></div> : <Empty icon={LuClipboardList} title="No worklist yet" />)}
          </>}
        </Panel>
      </div>
    </>
  );
}
