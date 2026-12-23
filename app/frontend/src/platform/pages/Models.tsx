import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBrainCircuit, LuPlay, LuCircleX, LuShieldCheck, LuTriangleAlert, LuGitCompare, LuInfo, LuTrees, LuGauge,
  LuLayers, LuFlaskConical, LuArchive, LuSparkles, LuTrophy, LuHistory, LuGrid3X3, LuChartBar, LuSlidersHorizontal, LuWheat, LuFileText, LuCheck,
} from 'react-icons/lu';
import { api, cn, fmtDate, navigate, timeAgo, useQuery } from '../../lib/core';
import { Button, Checkbox, Dialog, Drawer, Field, Input, Select, toast, toastError } from '../../components/ui';
import { useDatasets } from '../../gis/workflow/shared';
import { refreshProject, useActiveProject, type Project } from '../store';
import { Chip, Empty, KV, Panel, Skel, num, pct } from '../ui';
import { JobMonitor, useProjectJobs } from './Processing';

type ModelRow = {
  id: string; name: string; version: number; task: string; algorithm: string; algorithm_label: string; status: 'trained' | 'approved' | 'rejected' | 'retired';
  label_column: string; classes: string[]; metrics: any; training: any; features: any; params: any; sha256: string; job_id: string; created_at: string;
  created_by_name?: string; decided_by_name?: string; decided_at?: string; decision_note?: string;
};
const STATUS_TONE: Record<string, any> = { trained: 'blue', approved: 'success', rejected: 'critical', retired: 'muted' };
const STATUS_LABEL: Record<string, string> = { trained: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected', retired: 'Retired' };
const featCount = (m: ModelRow) => (Array.isArray(m.features) ? m.features.length : typeof m.features === 'number' ? m.features : '?');
const algoShort = (m: ModelRow) => m.algorithm_label.split(' (')[0];
const f1Color = (v: number) => (v >= 0.7 ? 'var(--fv-success)' : v >= 0.5 ? 'var(--fv-warning)' : 'var(--fv-critical)');

function groupOf(f: string) {
  if (f.startsWith('S1_')) return 'Radar (Sentinel-1)';
  if (/^(NDVI|NDRE|NDMI|NDWI|BSI|EVI)_/.test(f)) return 'Spectral indices';
  if (f.startsWith('S2_')) return 'Optical bands (Sentinel-2)';
  if (f.startsWith('SOIL_')) return 'Soil';
  return 'Other';
}

/** Circular gauge for a 0–1 score. */
function Ring({ value, label, hint, size = 108 }: { value?: number | null; label: string; hint?: string; size?: number }) {
  const v = Number.isFinite(value as number) ? Math.max(0, Math.min(1, value as number)) : 0;
  const r = size / 2 - 9; const c = 2 * Math.PI * r;
  const gid = `ring-${label.replace(/\W/g, '')}`;
  return (
    <div className="flex flex-col items-center gap-1.5" data-tt={hint}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#2B5FBF" /><stop offset="100%" stopColor="#3CC3E0" /></linearGradient></defs>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fv-surface-2)" strokeWidth="9" />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${gid})`} strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)' }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center"><span className="text-[22px] font-bold tabular-nums tracking-[-0.03em] text-fg">{value === null || value === undefined ? '—' : Math.round(v * 100)}<span className="text-[13px] font-semibold text-muted">{value === null || value === undefined ? '' : '%'}</span></span></div>
      </div>
      <span className="text-[13px] font-medium text-fg-2">{label}</span>
    </div>
  );
}

function HowItWorks({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows: [any, string, string][] = [
    [LuLayers, 'Input', 'One row per farm: Sentinel-2 bands and indices (NDVI, NDRE, NDMI…) and Sentinel-1 radar, joined with field-observed crop labels.'],
    [LuTrees, 'Model', 'Random Forest: many decision trees vote on the crop. Gradient boosting is available for comparison.'],
    [LuGrid3X3, 'Honest testing', 'Spatial cross-validation: whole 1 km blocks are held out, so neighbouring farms never leak into the test.'],
    [LuShieldCheck, 'Release', 'Every version is stored with its checksum. Only a version a person approves can make estimates.'],
  ];
  return (
    <Dialog open={open} onClose={onClose} title="How the crop models work">
      <div className="space-y-3">{rows.map(([I, t, d]) => (
        <div key={t} className="flex gap-3"><span className="fv-icon-tile grid h-9 w-9 shrink-0 place-items-center rounded-xl"><I className="h-[18px] w-[18px]" /></span>
          <div><div className="text-[14px] font-semibold text-fg">{t}</div><p className="text-[13.5px] leading-relaxed text-muted">{d}</p></div></div>))}</div>
    </Dialog>
  );
}

/** The approved (or newest) version of a task, front and centre. */
function Hero({ m, taskLabel, onCard, onTrain, onHow }: { m?: ModelRow; taskLabel: string; onCard: () => void; onTrain: () => void; onHow: () => void }) {
  const mt = m?.metrics || {}; const tr = m?.training || {};
  return (
    <section className="fv-model-hero relative mb-5 overflow-hidden rounded-[22px] border border-line">
      <span aria-hidden className="fv-hero-orbit" />
      <div className="relative grid items-center gap-6 px-7 py-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[.14em] text-indigo">
            {m?.status === 'approved' ? <LuTrophy className="h-4 w-4" /> : <LuSparkles className="h-4 w-4" />}{m?.status === 'approved' ? 'Model in use' : 'Latest version'} · {taskLabel}
          </div>
          {m ? <>
            <h1 className="text-[30px] font-bold leading-tight tracking-[-0.03em] text-fg">{m.name}</h1>
            <p className="mt-1 text-[14.5px] text-muted">{algoShort(m)} · trained {timeAgo(m.created_at)}{m.decided_by_name && m.status === 'approved' ? ` · approved by ${m.decided_by_name}` : ''}</p>
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              <Chip tone={STATUS_TONE[m.status]} icon={m.status === 'approved' ? LuCheck : undefined}>{STATUS_LABEL[m.status]}</Chip>
              <Chip icon={LuWheat}>{m.classes.length} classes</Chip>
              <Chip icon={LuLayers}>{featCount(m)} features</Chip>
              <Chip icon={LuGrid3X3}>{tr.used} labelled farms</Chip>
              {tr.synthetic_labels && <Chip tone="warning" icon={LuFlaskConical}>Synthetic labels</Chip>}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="primary" onClick={onTrain}><LuPlay className="h-4 w-4" />Train new version</Button>
              <Button onClick={onCard}><LuFileText className="h-4 w-4" />Model card</Button>
              <Button variant="ghost" onClick={onHow}><LuInfo className="h-4 w-4" />How it works</Button>
            </div>
          </> : <>
            <h1 className="text-[30px] font-bold leading-tight tracking-[-0.03em] text-fg">No model yet</h1>
            <p className="mt-1 text-[14.5px] text-muted">Train the first version from the parcel feature table.</p>
            <div className="mt-5 flex gap-2"><Button variant="primary" onClick={onTrain}><LuPlay className="h-4 w-4" />Train a model</Button><Button variant="ghost" onClick={onHow}><LuInfo className="h-4 w-4" />How it works</Button></div>
          </>}
        </div>
        {m && <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Ring value={mt.accuracy} label="Accuracy" hint="Share of test farms whose crop was right" />
          <Ring value={mt.macro_f1} label="Macro-F1" hint="Average F1 across crops: every crop counts equally" />
          <Ring value={mt.balanced_accuracy} label="Balanced acc." hint="Average recall across crops" />
          <Ring value={mt.kappa} label="Kappa" hint="Agreement beyond chance (0 = guessing, 1 = perfect)" />
        </div>}
      </div>
    </section>
  );
}

function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; icon: any; count?: number }[] }) {
  return (
    <div role="tablist" className="inline-flex items-center gap-1 rounded-2xl border border-line bg-surface p-1 shadow-[var(--shadow-card)]">
      {items.map(({ value: v, label, icon: I, count }) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={cn('relative flex h-9 items-center gap-2 overflow-hidden rounded-xl px-4 text-[14px] font-medium transition', value === v ? 'fv-nav-active text-white' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
          <I className="h-4 w-4" />{label}{count !== undefined && <span className={cn('rounded-full px-1.5 text-[11.5px] tabular-nums', value === v ? 'bg-white/20' : 'bg-surface-2')}>{count}</span>}
        </button>))}
    </div>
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


/** Per-crop scores, confusion matrix, features and confidence for one version. */
function Performance({ versions, id, setId }: { versions: ModelRow[]; id: string | null; setId: (id: string) => void }) {
  const q = useQuery<ModelRow>(id ? `plat:model:${id}` : null, () => api(`/models/${id}`), { staleMs: 5000 });
  const m = q.data; const mt = m?.metrics || {}; const tr = m?.training || {};
  if (!versions.length) return <Empty icon={LuChartBar} title="No versions to evaluate">Train a model first.</Empty>;
  const imp = (tr.importance?.items || []).slice(0, 8);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[13px] font-medium text-muted">Version</span>
        {versions.map((x) => (
          <button key={x.id} onClick={() => setId(x.id)} className={cn('flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 transition', x.id === id ? 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/40' : 'text-fg-2 ring-line hover:bg-surface-2')}>
            {x.status === 'approved' && <LuShieldCheck className="h-3.5 w-3.5 text-success" />}v{x.version}<span className="tabular-nums text-muted">· {num(x.metrics.macro_f1, 2)}</span>
          </button>))}
      </div>
      {!m ? <Skel className="h-[320px]" /> : <>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
          {(mt.per_class || []).map((c: any) => (
            <div key={c.class} className="fv-card group relative overflow-hidden rounded-2xl border border-line bg-surface p-4" data-tt={`${c.support} labelled farms`}>
              <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ background: f1Color(c.f1) }} />
              <div className="truncate text-[13.5px] font-semibold text-fg" title={c.class}>{c.class}</div>
              <div className="mt-1.5 flex items-baseline gap-1"><span className="text-[28px] font-bold tabular-nums tracking-[-0.03em]" style={{ color: f1Color(c.f1) }}>{Math.round(c.f1 * 100)}</span><span className="text-[12.5px] font-medium text-muted">F1</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${c.f1 * 100}%`, background: f1Color(c.f1) }} /></div>
              <div className="mt-2 flex justify-between text-[12px] text-muted"><span>Precision <b className="tabular-nums text-fg-2">{pct(c.precision)}</b></span><span>Recall <b className="tabular-nums text-fg-2">{pct(c.recall)}</b></span></div>
            </div>))}
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Panel title="Confusion matrix" icon={LuGrid3X3} subtitle="Rows: crop seen in the field. Columns: crop the model said. The diagonal is correct; red cells are mix-ups.">
            {mt.confusion ? <Confusion cm={mt.confusion} /> : <p className="text-[13px] text-faint">Not recorded.</p>}
          </Panel>
          <div className="space-y-5 min-w-0">
            <Panel title="What the model looks at" icon={LuChartBar} subtitle="Feature importance: how much each measurement helped the trees decide.">
              <div className="space-y-2">{imp.map((f: any, i: number) => (
                <div key={f.feature} className="flex items-center gap-3 text-[13px]">
                  <span className="w-5 text-right text-[12px] font-semibold tabular-nums text-faint">{i + 1}</span>
                  <span className="w-[130px] truncate font-mono text-[12.5px] text-fg-2" title={f.feature}>{f.feature}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${(f.importance / imp[0].importance) * 100}%`, background: 'linear-gradient(90deg,#2B5FBF,#3CC3E0)' }} /></div>
                  <span className="w-12 text-right tabular-nums text-muted">{(f.importance * 100).toFixed(1)}%</span>
                </div>))}</div>
            </Panel>
            {!!mt.confidence_bands?.length && <Panel title="Is high confidence right more often?" icon={LuGauge} subtitle="Accuracy of test farms grouped by the model's confidence.">
              <div className="flex h-[120px] items-end gap-2">{mt.confidence_bands.map((b: any) => (
                <div key={b.range[0]} className="flex h-full flex-1 flex-col items-center justify-end gap-1" data-tt={`Confidence ${b.range[0].toFixed(1)}–${b.range[1].toFixed(1)} · ${b.count} farms`}>
                  <span className="text-[11.5px] font-semibold tabular-nums text-fg-2">{pct(b.accuracy)}</span>
                  <div className="w-full rounded-t-lg" style={{ height: `${Math.max(4, b.accuracy * 80)}%`, background: 'linear-gradient(180deg,#3CC3E0,#2B5FBF)' }} />
                  <span className="text-[11px] tabular-nums text-faint">{b.range[0].toFixed(1)}+</span>
                </div>))}</div>
            </Panel>}
          </div>
        </div>
      </>}
    </div>
  );
}

/** All versions as cards, with compare. */
function Versions({ items, onOpen }: { items: ModelRow[]; onOpen: (id: string) => void }) {
  const [cmp, setCmp] = useState<string[]>([]); const [show, setShow] = useState(false);
  if (!items.length) return <Empty icon={LuBrainCircuit} title="No models yet">Train the first version.</Empty>;
  const best = Math.max(...items.map((x) => x.metrics.macro_f1 || 0));
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">Tick two versions to compare them.</p>
        <Button disabled={cmp.length !== 2} onClick={() => setShow(true)}><LuGitCompare className="h-4 w-4" />Compare{cmp.length ? ` (${cmp.length}/2)` : ''}</Button>
      </div>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
        {items.map((m) => (
          <div key={m.id} onClick={() => onOpen(m.id)} className={cn('fv-card group relative cursor-pointer overflow-hidden rounded-2xl border bg-surface p-4 transition hover:-translate-y-0.5', m.status === 'approved' ? 'border-success/40' : 'border-line')}>
            {m.status === 'approved' && <span aria-hidden className="absolute inset-x-0 top-0 h-[3px]" style={{ background: 'linear-gradient(90deg,#25866A,#4CC39A)' }} />}
            <div className="flex items-start gap-3">
              <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', m.status === 'approved' ? 'fv-icon-solid text-white' : 'fv-icon-tile')}>{m.algorithm === 'random_forest' ? <LuTrees className="h-5 w-5" /> : <LuSparkles className="h-5 w-5" />}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5"><span className="truncate text-[15px] font-semibold text-fg">{m.name}</span>{(m.metrics.macro_f1 || 0) === best && <LuTrophy className="h-4 w-4 shrink-0 text-warning" data-tt="Best macro-F1" />}</div>
                <div className="truncate text-[12.5px] text-muted">{algoShort(m)} · {featCount(m)} features · {timeAgo(m.created_at)}</div>
              </div>
              <span onClick={(e) => e.stopPropagation()}><Checkbox checked={cmp.includes(m.id)} onChange={(v) => setCmp(v ? [...cmp, m.id].slice(-2) : cmp.filter((x) => x !== m.id))} /></span>
            </div>
            <div className="mt-3.5 grid grid-cols-3 gap-2">
              {([['Accuracy', m.metrics.accuracy], ['Macro-F1', m.metrics.macro_f1], ['Kappa', m.metrics.kappa]] as const).map(([l, v]) => (
                <div key={l} className="rounded-xl bg-surface-2 px-2.5 py-2"><div className="text-[11.5px] text-muted">{l}</div><div className="text-[17px] font-bold tabular-nums text-fg">{num(v, 3)}</div></div>))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5"><Chip tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Chip><Chip>{m.training.used} labels</Chip>{m.training.synthetic_labels && <Chip tone="warning">synthetic</Chip>}</div>
          </div>))}
      </div>
      {show && <Compare ids={cmp} onClose={() => setShow(false)} />}
    </>
  );
}

function TrainPanel({ project, task: task0 }: { project: Project; task: string }) {
  const { w } = useActiveProject();
  const tasks = project.config.modules.models;
  const fjobs = useProjectJobs(project.id, 'parcel_features');
  const feats = (fjobs.data?.items || []).filter((j) => j.status === 'succeeded');
  const ds = useDatasets(w?.id || null);
  const tables = (ds.data?.items || []).filter((d) => d.category === 'table' && d.status === 'ready' && d.origin !== 'derived');
  const [task, setTask] = useState(task0 || tasks[0]?.task || 'custom');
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
  const P = algo === 'random_forest' ? [['n_estimators', 'Trees', '300'], ['max_depth', 'Max depth', 'none'], ['min_samples_leaf', 'Min per leaf', '2']] : [['max_iter', 'Rounds', '300'], ['learning_rate', 'Learning rate', '0.08'], ['max_depth', 'Max depth', 'none']];
  const train = async () => {
    setBusy(true);
    try {
      const p: Record<string, number> = {}; for (const [k] of P) if (params[k] !== undefined && params[k] !== '') p[k] = Number(params[k]);
      await api(`/projects/${project.id}/pipelines/train`, { method: 'POST', body: { task, features_job_id: fj, labels_dataset_id: lab, label_column: col, algorithm: algo, params: p, features: sel ? chosen : null } });
      toast('success', 'Training started', 'The new version appears under Versions when it finishes.'); refreshProject(project.id);
    } catch (e) { toastError(e, 'Could not start training'); } finally { setBusy(false); }
  };
  if (!feats.length) return <Empty icon={LuLayers} title="No feature table yet" action={<Button variant="primary" onClick={() => navigate('/processing')}>Run feature engineering</Button>}>Models learn from the parcel feature table.</Empty>;
  const step = (n: number, t: string) => <div className="mb-3 flex items-center gap-2.5"><span className="fv-icon-solid grid h-7 w-7 place-items-center rounded-lg text-[13px] font-bold text-white">{n}</span><h3 className="text-[15px] font-semibold text-fg">{t}</h3></div>;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel>
        {step(1, 'Data')}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Task"><Select className="w-full min-w-0" value={task} onChange={(e) => setTask(e.target.value)}>{tasks.map((t) => <option key={t.task} value={t.task}>{t.label}</option>)}</Select></Field>
          <Field label="Feature table"><Select className="w-full min-w-0" value={fj} onChange={(e) => { picked.current = true; setFj(e.target.value); }}>{feats.map((j, i) => <option key={j.id} value={j.id}>{j.summary?.feature_count ?? '?'} features · {j.summary?.parcels} parcels · {fmtDate(j.finished_at, true)}{i === 0 ? ' · newest' : ''}</option>)}</Select></Field>
          <Field label="Labels"><Select className="w-full min-w-0" value={lab} onChange={(e) => setLab(e.target.value)}>{tables.map((d) => <option key={d.id} value={d.id}>{d.name}{d.synthetic ? ' (synthetic)' : ''}</option>)}</Select></Field>
          <Field label="Label column"><Select className="w-full min-w-0" value={col} onChange={(e) => setCol(e.target.value)}><option value="">Choose…</option>{(labelDs?.meta.columns || []).map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        </div>
        {labelDs?.synthetic && <div className="mt-3 flex items-center gap-2 rounded-xl bg-warning/[0.08] px-3 py-2 text-[13px] text-fg-2 ring-1 ring-warning/25"><LuFlaskConical className="h-4 w-4 shrink-0 text-warning" />Synthetic labels: tests the pipeline, not real accuracy.</div>}
        <div className="mt-6">{step(2, 'Algorithm')}</div>
        <div className="grid grid-cols-2 gap-2">{([['random_forest', 'Random Forest', 'Recommended', LuTrees], ['gradient_boosting', 'Gradient boosting', 'For comparison', LuSparkles]] as const).map(([k, l, d, I]) => (
          <button key={k} onClick={() => { setAlgo(k); setParams({}); }} className={cn('flex items-center gap-3 rounded-xl p-3 text-left transition', algo === k ? 'bg-[var(--fv-accent-soft)] ring-2 ring-indigo' : 'ring-1 ring-line hover:bg-surface-2')}>
            <span className={cn('grid h-9 w-9 place-items-center rounded-lg', algo === k ? 'fv-icon-solid text-white' : 'fv-icon-tile')}><I className="h-[18px] w-[18px]" /></span>
            <span><span className="block text-[14px] font-semibold text-fg">{l}</span><span className="block text-[12px] text-muted">{d}</span></span></button>))}</div>
        <div className="mt-3 grid grid-cols-3 gap-2">{P.map(([k, l, ph]) => <Field key={k} label={l}><Input value={params[k] ?? ''} placeholder={ph} onChange={(e) => setParams({ ...params, [k]: e.target.value })} inputMode="decimal" /></Field>)}</div>
      </Panel>
      <Panel>
        <div className="flex items-center justify-between">{step(3, `Features · ${chosen.length} of ${allFeats.length}`)}{sel && <button onClick={() => setSel(null)} className="mb-3 text-[13px] font-medium text-indigo hover:underline">Use all</button>}</div>
        <div className="max-h-[300px] space-y-3 overflow-y-auto pr-1">{Object.entries(groups).map(([g, fs]) => (
          <div key={g}><label className="flex items-center gap-2 text-[13px] font-semibold text-fg"><Checkbox checked={fs.every((f) => chosen.includes(f))} onChange={(v) => setSel(v ? [...new Set([...chosen, ...fs])] : chosen.filter((f) => !fs.includes(f)))} />{g}<span className="font-normal text-faint">{fs.filter((f) => chosen.includes(f)).length}/{fs.length}</span></label>
            <div className="ml-6 mt-1.5 flex flex-wrap gap-1">{fs.map((f) => <button key={f} onClick={() => setSel(chosen.includes(f) ? chosen.filter((x) => x !== f) : [...chosen, f])} className={cn('rounded-md px-1.5 py-0.5 font-mono text-[11.5px] ring-1 transition', chosen.includes(f) ? 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/20' : 'text-faint ring-line')}>{f}</button>)}</div></div>))}</div>
        <Button variant="primary" size="lg" className="mt-5 w-full" loading={busy} disabled={!fj || !lab || !col || chosen.length === 0} onClick={train}><LuPlay className="h-4 w-4" />Train with spatial cross-validation</Button>
      </Panel>
    </div>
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

type Tab = 'performance' | 'versions' | 'train' | 'history';
export default function ModelsPage() {
  const { project } = useActiveProject();
  const q = useQuery<{ items: ModelRow[] }>(project ? `plat:models:${project.id}` : null, () => api(`/projects/${project!.id}/models`), { staleMs: 3000, refetchMs: 6000 });
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('performance');
  const [how, setHow] = useState(false);
  const tasks = project?.config.modules.models || [];
  const [task, setTask] = useState<string>('');
  const items = q.data?.items || [];
  const curTask = task || tasks[0]?.task || '';
  const versions = items.filter((m) => m.task === curTask);
  const hero = versions.find((m) => m.status === 'approved') || versions[0];
  const [evalId, setEvalId] = useState<string | null>(null);
  useEffect(() => { setEvalId(null); }, [curTask]);
  if (!project) return <Empty icon={LuBrainCircuit} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  if (!tasks.length) return <Empty icon={LuBrainCircuit} title="This workflow has no model tasks">Create a project from a template with model tasks, such as crop verification.</Empty>;
  const waiting = items.filter((m) => m.status === 'trained').length;
  return (
    <>
      {tasks.length > 1 && <div className="mb-3 flex flex-wrap gap-1.5">{tasks.map((t) => (
        <button key={t.task} onClick={() => setTask(t.task)} className={cn('h-8 rounded-full px-3.5 text-[13px] font-medium ring-1 transition', t.task === curTask ? 'bg-fg text-bg ring-fg' : 'text-fg-2 ring-line hover:bg-surface-2')}>
          {t.label.split(' (')[0]}<span className="ml-1.5 tabular-nums opacity-60">{items.filter((m) => m.task === t.task).length}</span></button>))}</div>}
      <Hero m={hero} taskLabel={(tasks.find((t) => t.task === curTask)?.label || curTask).split(' (')[0]} onCard={() => hero && setOpen(hero.id)} onTrain={() => setTab('train')} onHow={() => setHow(true)} />
      {waiting > 0 && <button onClick={() => setTab('versions')} className="mb-5 flex w-full items-center gap-2.5 rounded-2xl bg-cyan/[0.08] px-4 py-2.5 text-left text-[13.5px] text-fg-2 ring-1 ring-cyan/25 hover:bg-cyan/[0.12]">
        <LuTriangleAlert className="h-4 w-4 text-cyan" /><b className="text-fg">{waiting} version{waiting > 1 ? 's' : ''} awaiting approval.</b> Open one under Versions to approve or reject it.</button>}
      <div className="mb-5"><Seg value={tab} onChange={setTab} items={[
        { value: 'performance', label: 'Performance', icon: LuChartBar },
        { value: 'versions', label: 'Versions', icon: LuLayers, count: versions.length },
        { value: 'train', label: 'Train', icon: LuSlidersHorizontal },
        { value: 'history', label: 'History', icon: LuHistory },
      ]} /></div>
      <div key={tab} className="fv-page">
        {tab === 'performance' && <Performance versions={versions} id={evalId || hero?.id || null} setId={setEvalId} />}
        {tab === 'versions' && <Versions items={versions} onOpen={setOpen} />}
        {tab === 'train' && <TrainPanel project={project} task={curTask} />}
        {tab === 'history' && <JobMonitor project={project} kind="train" title="Training runs" compact />}
      </div>
      <ModelCard id={open} onClose={() => setOpen(null)} />
      <HowItWorks open={how} onClose={() => setHow(false)} />
    </>
  );
}
