import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBrainCircuit, LuPlay, LuCircleCheck, LuCircleX, LuShieldCheck, LuTriangleAlert, LuGitCompare, LuInfo, LuChevronDown, LuTrees, LuGauge, LuScale,
  LuLayers, LuFlaskConical, LuArchive,
} from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button, Checkbox, Dialog, Drawer, Field, Input, Select, toast, toastError } from '../../components/ui';
import { useDatasets } from '../../gis/workflow/shared';
import { refreshProject, useActiveProject, type Project } from '../store';
import { Chip, Empty, KV, KpiRow, PageTitle, Panel, Skel, Stat, num, pct } from '../ui';
import { JobMonitor, useProjectJobs } from './Processing';

type ModelRow = {
  id: string; name: string; version: number; task: string; algorithm: string; algorithm_label: string; status: 'trained' | 'approved' | 'rejected' | 'retired';
  label_column: string; classes: string[]; metrics: any; training: any; features: any; params: any; sha256: string; job_id: string; created_at: string;
  created_by_name?: string; decided_by_name?: string; decided_at?: string; decision_note?: string;
};
const STATUS_TONE: Record<string, any> = { trained: 'blue', approved: 'success', rejected: 'critical', retired: 'muted' };
const STATUS_LABEL: Record<string, string> = { trained: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected', retired: 'Retired' };

function groupOf(f: string) {
  if (f.startsWith('S1_')) return 'Radar (Sentinel-1)';
  if (/^(NDVI|NDRE|NDMI|NDWI|BSI|EVI)_/.test(f)) return 'Spectral indices';
  if (f.startsWith('S2_')) return 'Optical bands (Sentinel-2)';
  if (f.startsWith('SOIL_')) return 'Soil';
  return 'Other';
}

function Method() {
  const [open, setOpen] = useState(false);
  return (
    <Panel className="mb-4" icon={LuInfo} title="How the crop models are built (FasalFusion)" subtitle="The method the Agentic AI architecture specifies, as implemented here."
      actions={<Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} details<LuChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} /></Button>} bodyClass={open ? 'p-5' : 'hidden'}>
      <div className="grid gap-5 text-[13.5px] leading-relaxed text-fg-2 lg:grid-cols-3">
        <div><h4 className="mb-1 flex items-center gap-1.5 font-semibold text-fg"><LuTrees className="h-4 w-4 text-indigo" />Model</h4>
          <p><b>Random Forest</b> (scikit-learn, 300 trees, √features per split, min 2 samples per leaf, balanced class weights). It handles mixed optical/radar features, needs no scaling, is robust to noisy labels and gives feature importances that officers can read. <b>Histogram gradient boosting</b> is offered as the XGBoost-style alternative for comparison.</p>
          <p className="mt-2">Separate models per task: <b>crop type</b>, <b>sown status</b> and <b>growth stage</b>. Agents never train or score; they only read approved outputs.</p></div>
        <div><h4 className="mb-1 flex items-center gap-1.5 font-semibold text-fg"><LuLayers className="h-4 w-4 text-indigo" />Features and labels</h4>
          <p>Per parcel: mean Sentinel-2 L2A reflectance (B02–B12, scale from file metadata) with SCL cloud/shadow masking; NDVI, NDRE, NDMI, NDWI, BSI and EVI (mean, std, median); Sentinel-1 VV/VH backscatter in dB, VH−VV ratio and RVI. Weather is a single point here, so it is context, not a model feature.</p>
          <p className="mt-2">Labels: geotagged <b>field observations</b> joined by parcel ID. DCS declarations are <b>not</b> used as training labels — they are what the model is compared against. Parcels with &lt;60 % valid pixels are excluded.</p></div>
        <div><h4 className="mb-1 flex items-center gap-1.5 font-semibold text-fg"><LuGauge className="h-4 w-4 text-indigo" />Validation and release</h4>
          <p><b>Spatial block cross-validation</b>: parcels are grouped into ~1 km blocks and whole blocks are held out, because neighbouring fields look alike and random splits overstate accuracy. Reported: accuracy, balanced accuracy, macro-F1, Cohen's κ, per-class precision/recall, confusion matrix and accuracy by confidence band.</p>
          <p className="mt-2">Every version is stored with its checksum, features, parameters and lineage. Only a version <b>approved by a person</b> can produce estimates; approving retires the previous version.</p>
          <p className="mt-2 text-muted">For production: use a season time series (monthly S2/S1 composites from sowing to harvest), at least 50–100 field observations per crop spread across villages, and re-train each season.</p></div>
      </div>
    </Panel>
  );
}

function TrainPanel({ project, models }: { project: Project; models: ModelRow[] }) {
  const { w } = useActiveProject();
  const tasks = project.config.modules.models;
  const fjobs = useProjectJobs(project.id, 'parcel_features');
  const feats = (fjobs.data?.items || []).filter((j) => j.status === 'succeeded');
  const ds = useDatasets(w?.id || null);
  const tables = (ds.data?.items || []).filter((d) => d.category === 'table' && d.status === 'ready' && d.origin !== 'derived');
  const [task, setTask] = useState(tasks[0]?.task || 'custom');
  const [fj, setFj] = useState(''); const [lab, setLab] = useState(''); const [col, setCol] = useState('');
  const [algo, setAlgo] = useState<'random_forest' | 'gradient_boosting'>('random_forest');
  const [params, setParams] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const cfg = tasks.find((t) => t.task === task);
  const fjob = feats.find((j) => j.id === fj);
  const allFeats: string[] = fjob?.summary?.features || [];
  const labelDs = tables.find((d) => d.id === lab);
  // Follow the newest feature run unless the person picked one: a run that finishes while this page is open is used next.
  const picked = useRef(false);
  useEffect(() => { if (feats[0] && (!fj || !picked.current || !feats.some((j) => j.id === fj))) setFj(feats[0].id); }, [feats[0]?.id]);
  useEffect(() => { const d = tables.find((x) => x.role === (cfg?.label_role || 'labels')) || tables[0]; if (d && !lab) setLab(d.id); }, [tables.length, task]);
  useEffect(() => { const cols = labelDs?.meta.columns || []; const pick = (cfg?.label_columns || []).find((c) => cols.includes(c)); setCol(pick || ''); }, [lab, task]);
  useEffect(() => { setSel(null); }, [fj]);
  const chosen = sel ?? allFeats;
  const groups = useMemo(() => { const g: Record<string, string[]> = {}; allFeats.forEach((f) => (g[groupOf(f)] ||= []).push(f)); return g; }, [allFeats.join()]);
  const P = algo === 'random_forest' ? [['n_estimators', 'Trees', '300'], ['max_depth', 'Max depth', 'none'], ['min_samples_leaf', 'Min samples per leaf', '2']] : [['max_iter', 'Boosting rounds', '300'], ['learning_rate', 'Learning rate', '0.08'], ['max_depth', 'Max depth', 'none']];
  const train = async () => {
    setBusy(true);
    try {
      const p: Record<string, number> = {}; for (const [k] of P) if (params[k] !== undefined && params[k] !== '') p[k] = Number(params[k]);
      await api(`/projects/${project.id}/pipelines/train`, { method: 'POST', body: { task, features_job_id: fj, labels_dataset_id: lab, label_column: col, algorithm: algo, params: p, features: sel ? chosen : null } });
      toast('success', 'Training started', 'Spatial cross-validation runs first; the new version appears in the registry for review.'); refreshProject(project.id);
    } catch (e) { toastError(e, 'Could not start training'); } finally { setBusy(false); }
  };
  return (
    <Panel title="Train a model version" subtitle="Dataset preparation, feature selection and training configuration." icon={LuPlay}>
      {!feats.length ? <Empty icon={LuLayers} title="No feature table yet" action={<Button variant="primary" onClick={() => navigate('/processing')}>Run feature engineering</Button>}>Models train on the parcel feature table produced by the processing pipeline.</Empty> : (
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Task"><Select className="w-full min-w-0" value={task} onChange={(e) => setTask(e.target.value)}>{tasks.map((t) => <option key={t.task} value={t.task}>{t.label}</option>)}</Select></Field>
            <Field label="Feature table"><Select className="w-full min-w-0" value={fj} onChange={(e) => { picked.current = true; setFj(e.target.value); }}>{feats.map((j, i) => <option key={j.id} value={j.id}>{j.summary?.feature_count ?? '?'} features · {j.summary?.parcels} parcels · {fmtDate(j.finished_at, true)}{i === 0 ? ' · newest' : ''}</option>)}</Select></Field>
            <Field label="Labels (field observations)"><Select className="w-full min-w-0" value={lab} onChange={(e) => setLab(e.target.value)}>{tables.map((d) => <option key={d.id} value={d.id}>{d.name}{d.synthetic ? ' (synthetic)' : ''}</option>)}</Select></Field>
            <Field label="Label column"><Select className="w-full min-w-0" value={col} onChange={(e) => setCol(e.target.value)}><option value="">Choose…</option>{(labelDs?.meta.columns || []).map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
          </div>
          {labelDs?.synthetic && <div className="flex items-start gap-2 rounded-xl bg-warning/[0.08] p-2.5 text-[13px] text-fg-2 ring-1 ring-warning/25"><LuFlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-warning" />These labels are synthetic: metrics will show the pipeline works, not real-world accuracy.</div>}
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-fg-2">Algorithm</div>
            <div className="grid grid-cols-2 gap-2">{([['random_forest', 'Random Forest', 'Recommended · robust, interpretable'], ['gradient_boosting', 'Gradient boosting', 'XGBoost-style · for comparison']] as const).map(([k, l, d]) => (
              <button key={k} onClick={() => { setAlgo(k); setParams({}); }} className={cn('rounded-xl p-2.5 text-left transition', algo === k ? 'bg-[var(--fv-accent-soft)] ring-2 ring-indigo' : 'ring-1 ring-line hover:bg-surface-2')}><div className="text-[13.5px] font-semibold text-fg">{l}</div><div className="text-[12px] text-muted">{d}</div></button>))}</div>
          </div>
          <div className="grid grid-cols-3 gap-2">{P.map(([k, l, ph]) => <Field key={k} label={l}><Input value={params[k] ?? ''} placeholder={ph} onChange={(e) => setParams({ ...params, [k]: e.target.value })} inputMode="decimal" /></Field>)}</div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-fg-2"><span>Features · {chosen.length} of {allFeats.length}</span>{sel && <button onClick={() => setSel(null)} className="text-[12.5px] text-indigo hover:underline">Use all</button>}</div>
            <div className="max-h-[180px] space-y-2 overflow-y-auto rounded-xl p-2.5 ring-1 ring-line">{Object.entries(groups).map(([g, fs]) => (
              <div key={g}><label className="flex items-center gap-2 text-[12.5px] font-semibold text-fg"><Checkbox checked={fs.every((f) => chosen.includes(f))} onChange={(v) => setSel(v ? [...new Set([...chosen, ...fs])] : chosen.filter((f) => !fs.includes(f)))} />{g}<span className="font-normal text-faint">({fs.length})</span></label>
                <div className="ml-6 mt-1 flex flex-wrap gap-1">{fs.map((f) => <button key={f} onClick={() => setSel(chosen.includes(f) ? chosen.filter((x) => x !== f) : [...chosen, f])} className={cn('rounded-md px-1.5 py-0.5 font-mono text-[11.5px] ring-1 transition', chosen.includes(f) ? 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/20' : 'text-faint ring-line')}>{f}</button>)}</div></div>))}</div>
          </div>
          <Button variant="primary" size="lg" className="w-full" loading={busy} disabled={!fj || !lab || !col || chosen.length === 0} onClick={train}><LuPlay className="h-4 w-4" />Train with spatial cross-validation</Button>
        </div>)}
    </Panel>
  );
}

function Confusion({ cm }: { cm: { labels: string[]; matrix: number[][] } }) {
  const max = Math.max(1, ...cm.matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="text-[12px]">
        <thead><tr><th className="p-1 text-left text-faint">Observed ↓ / Estimated →</th>{cm.labels.map((l) => <th key={l} className="max-w-[80px] p-1 text-center font-medium text-muted" title={l}><span className="block truncate">{l}</span></th>)}</tr></thead>
        <tbody>{cm.matrix.map((row, i) => <tr key={i}><th className="max-w-[140px] truncate p-1 text-left font-medium text-fg-2" title={cm.labels[i]}>{cm.labels[i]}</th>
          {row.map((v, j) => <td key={j} className="p-0.5"><div className={cn('grid h-9 min-w-[48px] place-items-center rounded-md font-semibold tabular-nums', i === j ? (v / max > 0.35 ? 'text-white' : 'text-fg') : v ? 'text-critical' : 'text-faint')}
            style={{ background: i === j ? `color-mix(in oklab, var(--fv-solid) ${Math.round(20 + 80 * v / max)}%, transparent)` : v ? `color-mix(in oklab, var(--fv-critical) ${Math.round(8 + 45 * v / max)}%, transparent)` : 'var(--fv-surface-2)' }}>{v}</div></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Inline evaluation of one version: per-class F1, confusion matrix and the most useful features, plus all versions side by side. */
function Evaluation({ items, onOpen }: { items: ModelRow[]; onOpen: (id: string) => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const id = sel || items[0]?.id || null;
  const q = useQuery<ModelRow>(id ? `plat:model:${id}` : null, () => api(`/models/${id}`), { staleMs: 5000 });
  const m = q.data; const mt = m?.metrics || {}; const tr = m?.training || {};
  if (!items.length) return null;
  const best = Math.max(...items.map((x) => x.metrics.macro_f1 || 0));
  return (
    <Panel title="Evaluation" icon={LuGauge} subtitle="Spatial block cross-validation results of the selected version. Click a version bar to switch."
      actions={<><Select value={id || ''} onChange={(e) => setSel(e.target.value)} className="h-8 w-[220px] text-[13px]">{items.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.algorithm_label.split(' (')[0]}</option>)}</Select>
        {m && <Button size="sm" onClick={() => onOpen(m.id)}>Model card</Button>}</>}>
      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-4 min-w-0">
          <div>
            <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[.1em] text-muted"><LuGitCompare className="h-3.5 w-3.5" />Versions · macro-F1 and accuracy</h4>
            <div className="space-y-1.5">{items.slice(0, 8).map((x) => (
              <button key={x.id} onClick={() => setSel(x.id)} className={cn('grid w-full grid-cols-[120px_1fr_44px] items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12.5px] transition', x.id === id ? 'bg-[var(--fv-accent-soft)]' : 'hover:bg-surface-2')}>
                <span className="truncate font-medium text-fg">{x.name}</span>
                <span className="relative h-4 overflow-hidden rounded bg-surface-2 ring-1 ring-line">
                  <span className="absolute inset-y-0 left-0 rounded bg-indigo/25" style={{ width: `${(x.metrics.accuracy || 0) * 100}%` }} />
                  <span className="absolute inset-y-[4px] left-0 rounded bg-indigo" style={{ width: `${(x.metrics.macro_f1 || 0) * 100}%` }} />
                </span>
                <span className={cn('text-right font-semibold tabular-nums', x.metrics.macro_f1 === best ? 'text-success' : 'text-fg-2')}>{num(x.metrics.macro_f1, 3)}</span>
              </button>))}</div>
            <div className="mt-1.5 flex gap-3 pl-1.5 text-[11.5px] text-muted"><span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-indigo" />Macro-F1</span><span className="flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-indigo/25" />Accuracy</span></div>
          </div>
          {m && <div>
            <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.1em] text-muted">Per class · F1</h4>
            <div className="space-y-1">{(mt.per_class || []).map((c: any) => (
              <div key={c.class} className="grid grid-cols-[120px_1fr_44px] items-center gap-2 text-[12.5px]" data-tt={`Precision ${pct(c.precision)} · recall ${pct(c.recall)} · ${c.support} labels`}>
                <span className="truncate text-fg-2">{c.class}</span>
                <span className="h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full" style={{ width: `${c.f1 * 100}%`, background: c.f1 >= 0.7 ? 'var(--fv-success)' : c.f1 >= 0.5 ? 'var(--fv-warning)' : 'var(--fv-critical)' }} /></span>
                <span className="text-right tabular-nums text-fg">{pct(c.f1)}</span>
              </div>))}</div>
          </div>}
        </div>
        {m ? <div className="space-y-4 min-w-0">
          <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.1em] text-muted">Confusion matrix</h4>{mt.confusion ? <Confusion cm={mt.confusion} /> : <p className="text-[13px] text-faint">Not recorded.</p>}</div>
          <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.1em] text-muted">Top features</h4>
            {(tr.importance?.items || []).slice(0, 6).map((f: any, i: number, a: any[]) => <div key={f.feature} className="flex items-center gap-2 py-0.5 text-[12px]"><span className="w-[140px] truncate font-mono text-fg-2">{f.feature}</span><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-indigo" style={{ width: `${(f.importance / a[0].importance) * 100}%` }} /></div><span className="w-11 text-right tabular-nums text-muted">{(f.importance * 100).toFixed(1)}%</span></div>)}</div>
        </div> : <Skel className="h-[260px]" />}
      </div>
    </Panel>
  );
}

function ModelCard({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery<ModelRow>(id ? `plat:model:${id}` : null, () => api(`/models/${id}`), { staleMs: 2000 });
  const m = q.data;
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const { project } = useActiveProject();
  const decide = async (decision: 'approve' | 'reject' | 'retire') => {
    setBusy(true);
    try { await api(`/models/${id}/decision`, { method: 'POST', body: { decision, note } }); toast('success', decision === 'approve' ? 'Model approved' : decision === 'reject' ? 'Model rejected' : 'Model retired'); setNote(''); q.refetch(); refreshProject(project?.id); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  if (!id) return null;
  const mt = m?.metrics || {}; const tr = m?.training || {};
  const canDecide = ['owner', 'admin', 'agri_officer'].includes(project?.my_role || '');
  return (
    <Drawer open={!!id} onClose={onClose} width={720} title={m ? `${m.name}` : 'Model'} subtitle={m ? `${m.algorithm_label} · ${m.task.replace('_', ' ')} · v${m.version}` : ''}
      footer={m && <div className="flex w-full flex-wrap items-center gap-2">
        {m.status === 'trained' && canDecide && <><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Decision note (required to approve)" className="min-w-[220px] flex-1" />
          <Button variant="danger" loading={busy} onClick={() => decide('reject')}><LuCircleX className="h-4 w-4" />Reject</Button>
          <Button variant="primary" loading={busy} disabled={!note.trim()} onClick={() => decide('approve')}><LuShieldCheck className="h-4 w-4" />Approve for use</Button></>}
        {m.status === 'approved' && canDecide && <Button loading={busy} onClick={() => decide('retire')}><LuArchive className="h-4 w-4" />Retire</Button>}
        {!canDecide && m.status === 'trained' && <span className="text-[13px] text-muted">A District Agriculture Officer or workspace manager approves model versions.</span>}
      </div>}>
      {!m ? null : <div className="space-y-5 p-5">
        <div className="flex flex-wrap gap-1.5"><Chip tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Chip>{tr.synthetic_labels && <Chip tone="warning" icon={LuFlaskConical}>Synthetic labels</Chip>}<Chip>{m.classes.length} classes</Chip><Chip>{tr.used} labelled parcels</Chip><Chip>{tr.spatial_blocks} spatial blocks</Chip></div>
        {m.decision_note && <div className="rounded-xl bg-surface-2 p-3 text-[13.5px] ring-1 ring-line"><b>{STATUS_LABEL[m.status]}</b> by {m.decided_by_name} · {fmtDate(m.decided_at, true)} — “{m.decision_note}”</div>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['Accuracy', mt.accuracy], ['Balanced accuracy', mt.balanced_accuracy], ['Macro F1', mt.macro_f1], ["Cohen's κ", mt.kappa]].map(([l, v]: any) => <div key={l} className="rounded-xl bg-surface-2 p-3 ring-1 ring-line"><div className="text-[12px] text-muted">{l}</div><div className="text-[20px] font-semibold tabular-nums text-fg">{num(v, 3)}</div></div>)}
        </div>
        <p className="text-[13px] text-muted">{mt.cv} · fold accuracy {(mt.fold_accuracy || []).map((x: number) => x.toFixed(2)).join(', ')}</p>
        {(tr.warnings || []).map((w: string, i: number) => <div key={i} className="flex gap-2 rounded-lg bg-warning/[0.08] p-2.5 text-[13px] ring-1 ring-warning/25"><LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{w}</div>)}
        <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Confusion matrix (cross-validated)</h4>{mt.confusion && <Confusion cm={mt.confusion} />}</div>
        <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Per class</h4>
          <table className="w-full text-[13px]"><thead><tr className="text-left text-muted"><th className="py-1 font-medium">Class</th><th className="text-right font-medium">Precision</th><th className="text-right font-medium">Recall</th><th className="text-right font-medium">F1</th><th className="text-right font-medium">Support</th></tr></thead>
            <tbody>{(mt.per_class || []).map((c: any) => <tr key={c.class} className="border-t border-line"><td className="py-1.5 font-medium text-fg">{c.class}</td><td className="text-right tabular-nums">{pct(c.precision)}</td><td className="text-right tabular-nums">{pct(c.recall)}</td><td className="text-right tabular-nums">{pct(c.f1)}</td><td className="text-right tabular-nums text-muted">{c.support}</td></tr>)}</tbody></table></div>
        <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Feature importance · {tr.importance?.kind}</h4>
          {(tr.importance?.items || []).slice(0, 14).map((f: any, i: number, a: any[]) => <div key={f.feature} className="flex items-center gap-2 py-0.5 text-[12.5px]"><span className="w-[150px] truncate font-mono text-fg-2">{f.feature}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-[linear-gradient(90deg,#203F66,#4779B8)]" style={{ width: `${(f.importance / a[0].importance) * 100}%` }} /></div><span className="w-12 text-right tabular-nums text-muted">{(f.importance * 100).toFixed(1)}%</span></div>)}</div>
        {!!mt.confidence_bands?.length && <div><h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Accuracy by confidence (does confidence mean something?)</h4>
          <div className="flex items-end gap-1.5">{mt.confidence_bands.map((b: any) => <div key={b.range[0]} className="flex-1 text-center"><div className="mx-auto flex h-[90px] w-full items-end rounded-md bg-surface-2"><div className="w-full rounded-md bg-[linear-gradient(180deg,#4779B8,#203F66)]" style={{ height: `${b.accuracy * 100}%` }} /></div><div className="mt-1 text-[11.5px] tabular-nums text-fg-2">{pct(b.accuracy)}</div><div className="text-[11px] text-faint">{b.range[0].toFixed(1)}–{b.range[1].toFixed(1)} · n={b.count}</div></div>)}</div></div>}
        <div><h4 className="mb-1 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Lineage and registry</h4>
          <div className="divide-y divide-line rounded-xl px-3 ring-1 ring-line"><KV k="Labels" v={`${tr.labels_name} · column ${m.label_column}`} /><KV k="Joined" v={`${tr.joined} joined · ${tr.used} used · ${tr.unmatched} outside run · ${tr.dropped_low_valid} low valid`} /><KV k="Feature run" v={tr.features_job_id} mono /><KV k="Training job" v={m.job_id} mono />
            <KV k="Parameters" v={JSON.stringify(m.params)} mono /><KV k="Features" v={`${(m.features as string[]).length}`} /><KV k="Trained by" v={`${m.created_by_name || '—'} · ${fmtDate(m.created_at, true)}`} /><KV k="SHA-256" v={m.sha256} mono /></div></div>
      </div>}
    </Drawer>
  );
}

function Compare({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const a = useQuery<ModelRow>(ids[0] ? `plat:model:${ids[0]}` : null, () => api(`/models/${ids[0]}`));
  const b = useQuery<ModelRow>(ids[1] ? `plat:model:${ids[1]}` : null, () => api(`/models/${ids[1]}`));
  if (ids.length < 2) return null;
  const rows: [string, (m: ModelRow) => any][] = [['Algorithm', (m) => m.algorithm_label], ['Task', (m) => m.task], ['Status', (m) => STATUS_LABEL[m.status]], ['Accuracy', (m) => num(m.metrics.accuracy, 3)], ['Balanced accuracy', (m) => num(m.metrics.balanced_accuracy, 3)], ['Macro F1', (m) => num(m.metrics.macro_f1, 3)], ["Cohen's κ", (m) => num(m.metrics.kappa, 3)], ['Labelled parcels', (m) => m.training.used], ['Features', (m) => (m.features as any[]).length], ['Top feature', (m) => m.training.importance?.items?.[0]?.feature]];
  return (
    <Dialog open onClose={onClose} size="lg" title="Compare model versions">
      {a.data && b.data && <table className="w-full text-[13.5px]"><thead><tr className="text-left"><th className="py-2 text-muted"></th><th>{a.data.name}</th><th>{b.data.name}</th></tr></thead>
        <tbody>{rows.map(([l, f]) => <tr key={l} className="border-t border-line"><td className="py-2 text-muted">{l}</td><td className="font-medium text-fg">{f(a.data!)}</td><td className="font-medium text-fg">{f(b.data!)}</td></tr>)}</tbody></table>}
    </Dialog>
  );
}

export default function ModelsPage() {
  const { project } = useActiveProject();
  const q = useQuery<{ items: ModelRow[] }>(project ? `plat:models:${project.id}` : null, () => api(`/projects/${project!.id}/models`), { staleMs: 3000, refetchMs: 6000 });
  const [open, setOpen] = useState<string | null>(null);
  const [cmp, setCmp] = useState<string[]>([]); const [showCmp, setShowCmp] = useState(false);
  if (!project) return <Empty icon={LuBrainCircuit} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  const items = q.data?.items || [];
  const approved = items.filter((m) => m.status === 'approved');
  if (!project.config.modules.models.length) return <><PageTitle icon={LuBrainCircuit} title="AI Model Studio" /><Empty icon={LuBrainCircuit} title="This workflow has no model tasks">Projects using the generic template process data without training models. Create a project from a template with model tasks (e.g. land cover or crop verification).</Empty></>;
  return (
    <>
      <PageTitle icon={LuBrainCircuit} title="AI Model Studio" description="Train, compare and approve the crop models."
        actions={cmp.length === 2 && <Button onClick={() => setShowCmp(true)}><LuGitCompare className="h-4 w-4" />Compare selected</Button>} />
      <KpiRow>
        <Stat icon={LuBrainCircuit} label="Model versions" value={items.length} hint={`${new Set(items.map((m) => m.task)).size} task(s)`} />
        <Stat icon={LuShieldCheck} tone="success" label="Approved" value={approved.length} hint={approved.map((m) => `${m.task.replace('_', ' ')} v${m.version}`).join(' · ') || 'None'} />
        <Stat icon={LuScale} tone="blue" label="Best CV macro-F1" value={items.length ? Math.max(...items.map((m) => m.metrics.macro_f1 || 0)).toFixed(3) : '—'} hint="Spatial block cross-validation" />
        <Stat icon={LuTriangleAlert} tone={items.some((m) => m.status === 'trained') ? 'warning' : 'muted'} label="Awaiting review" value={items.filter((m) => m.status === 'trained').length} />
      </KpiRow>
      <Method />
      <div className="grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
        <TrainPanel project={project} models={items} />
        <div className="space-y-4 min-w-0">
          <Panel title="Model registry" subtitle="Every version with its metrics, approval state and checksum." icon={LuLayers} bodyClass="p-0">
            {!items.length ? <Empty icon={LuBrainCircuit} title="No models yet">Train the first version on the left.</Empty> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[860px] whitespace-nowrap text-[13.5px]">
                <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-[.08em] text-muted"><th className="w-8 pl-4"></th>{['Model', 'Algorithm', 'Accuracy', 'Macro F1', 'κ', 'Labels', 'Status', 'Trained'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
                <tbody>{items.map((m) => (
                  <tr key={m.id} onClick={() => setOpen(m.id)} className="cursor-pointer border-b border-line/70 last:border-0 hover:bg-surface-2">
                    <td className="pl-4" onClick={(e) => e.stopPropagation()}><Checkbox checked={cmp.includes(m.id)} onChange={(v) => setCmp(v ? [...cmp, m.id].slice(-2) : cmp.filter((x) => x !== m.id))} /></td>
                    <td className="px-3 py-2.5"><div className="font-semibold text-fg">{m.name}</div><div className="text-[12px] text-muted">v{m.version} · {m.classes.length} classes{Array.isArray(m.features) && m.features.length ? ` · ${m.features.length} features` : ''}</div></td>
                    <td className="px-3 text-fg-2">{m.algorithm_label.split(' (')[0]}</td>
                    <td className="px-3 font-semibold tabular-nums text-fg">{num(m.metrics.accuracy, 3)}</td><td className="px-3 tabular-nums">{num(m.metrics.macro_f1, 3)}</td><td className="px-3 tabular-nums">{num(m.metrics.kappa, 3)}</td>
                    <td className="px-3">{m.training.used}{m.training.synthetic_labels && <Chip tone="warning" className="ml-1.5">synthetic</Chip>}</td>
                    <td className="px-3"><Chip tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Chip></td>
                    <td className="px-3 text-muted">{timeAgo(m.created_at)}</td>
                  </tr>))}</tbody></table></div>)}
          </Panel>
          <Evaluation items={items} onOpen={setOpen} />
          <JobMonitor project={project} kind="train" title="Experiment history" compact />
        </div>
      </div>
      <ModelCard id={open} onClose={() => setOpen(null)} />
      {showCmp && <Compare ids={cmp} onClose={() => setShowCmp(false)} />}
    </>
  );
}
