import React, { useEffect, useState } from 'react';
import {
  LuRadar, LuPlay, LuMap, LuSprout, LuScale, LuTriangleAlert, LuCloudRain, LuSearch, LuFlaskConical, LuCircleCheck, LuDroplets, LuLeaf,
  LuClipboardCheck, LuSave, LuMapPinned, LuDownload, LuClock,
LuScanSearch, } from 'react-icons/lu';
import { api, cn, fmtDate, navigate, setQuery, useDebounced, useLocation, useQuery } from '../../lib/core';
import { Button, Drawer, Field, Input, Select, Tabs, toast, toastError } from '../../components/ui';
import { Columns, Donut } from '../../components/charts';
import { useDatasets } from '../../gis/workflow/shared';
import { ws } from '../../gis/store';
import { MiniMap } from '../MiniMap';
import { refreshProject, useActiveProject, type Project } from '../store';
import { INTEL_MODULES } from '../nav';
import { Chip, Empty, KV, OUTCOME_COLORS, OUTCOME_LABEL, PageTitle, Panel, Stat, colorFor, num, pct } from '../ui';
import { JobDetail, useProjectJobs } from './Processing';

function useModels(pid: string) { return useQuery<{ items: any[] }>(`plat:models:${pid}`, () => api(`/projects/${pid}/models`), { staleMs: 5000 }); }

function PagedTable({ jobId, role, columns, render }: { jobId: string; role: string; columns: { key: string; label: string; num?: boolean }[]; render?: (k: string, v: any, row: any) => React.ReactNode }) {
  const [q, setQ] = useState(''); const [off, setOff] = useState(0);
  const dq = useDebounced(q, 250);
  useEffect(() => setOff(0), [dq]);
  const t = useQuery<{ total: number; rows: any[] }>(`plat:table:${jobId}:${role}:${dq}:${off}`, () => api(`/jobs/${jobId}/table?role=${role}&offset=${off}&limit=50&q=${encodeURIComponent(dq)}`), { staleMs: 30000 });
  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line p-3"><div className="relative flex-1"><LuSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parcels" className="pl-8" /></div>
        <span className="text-[12.5px] text-muted">{t.data ? `${Math.min(off + 1, t.data.total)}–${Math.min(off + 50, t.data.total)} of ${t.data.total}` : ''}</span>
        <Button size="sm" disabled={off === 0} onClick={() => setOff(Math.max(0, off - 50))}>Previous</Button><Button size="sm" disabled={!t.data || off + 50 >= t.data.total} onClick={() => setOff(off + 50)}>Next</Button></div>
      <div className="max-h-[440px] overflow-auto"><table className="w-full text-[13px]"><thead className="sticky top-0 bg-surface"><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-[.08em] text-muted">{columns.map((c) => <th key={c.key} className={cn('px-3 py-2 font-semibold first:pl-5', c.num && 'text-right')}>{c.label}</th>)}</tr></thead>
        <tbody>{(t.data?.rows || []).map((r, i) => <tr key={i} className="border-b border-line/60 hover:bg-surface-2">{columns.map((c) => <td key={c.key} className={cn('px-3 py-1.5 first:pl-5', c.num && 'text-right tabular-nums')}>{render ? render(c.key, r[c.key], r) : r[c.key] || '—'}</td>)}</tr>)}</tbody></table></div>
    </div>
  );
}

function CropTab({ project }: { project: Project }) {
  const preds = useProjectJobs(project.id, 'predict');
  const feats = useProjectJobs(project.id, 'parcel_features');
  const models = useModels(project.id);
  const last = (preds.data?.items || []).find((j) => j.status === 'succeeded');
  const running = (preds.data?.items || []).find((j) => j.status === 'running' || j.status === 'queued');
  const sum = useQuery<any>(last ? `plat:psum:${last.id}` : null, () => api(`/jobs/${last!.id}/prediction-summary`), { staleMs: 60000 });
  const approved = (models.data?.items || []).filter((m) => m.status === 'approved');
  const fj = (feats.data?.items || []).find((j) => j.status === 'succeeded');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/pipelines/predict`, { method: 'POST', body: { features_job_id: fj!.id, model_ids: Object.fromEntries(approved.map((m) => [m.task, m.id])) } }); toast('success', 'Predictions started'); refreshProject(project.id); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const s = sum.data;
  const classes = (s?.crops || []).map((c: any) => c.crop);
  const runBtn = <Button variant="primary" loading={busy || !!running} disabled={!fj || !approved.some((m) => m.task === 'crop_type')} onClick={run}><LuPlay className="h-4 w-4" />{last ? 'Re-run with approved models' : 'Run predictions'}</Button>;
  if (!last) return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuSprout} title="No estimates yet" action={runBtn}>
        {!fj ? 'Run parcel feature engineering first.' : !approved.some((m) => m.task === 'crop_type') ? 'Approve a crop-type model in AI Model Studio first.' : 'Run the approved models over every parcel in the feature table.'}</Empty></div>
      {running && <Panel bodyClass="p-0" title="Running"><JobDetail id={running.id} /></Panel>}
    </div>);
  const w = s?.weather || {}; const ind = w.indicators || {};
  const monthly = Object.entries(w.monthly_rain_mm || {}).map(([k, v]) => ({ label: k.slice(5), n: v as number }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 text-[13.5px] text-muted">Latest run {fmtDate(last.finished_at, true)} · models {(s?.models || []).map((m: any) => `${m.name}`).join(', ')}</div>
        <Button onClick={() => { const v = last.id; ws.set({ layers: { ...ws.get().layers, [`res:predict:${v}`]: { visible: true, opacity: 1 } } }); navigate('/map'); }}><LuMap className="h-4 w-4" />View on map</Button>
        {runBtn}
      </div>
      {running && <Panel bodyClass="p-0" title="Running"><JobDetail id={running.id} /></Panel>}
      {s && <>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <Stat icon={LuSprout} label="Parcels estimated" value={s.assessed} hint={`${s.not_assessable} not assessable (insufficient valid pixels)`} />
          <Stat icon={LuScale} tone="blue" label="Estimated area" value={`${s.crops.reduce((a: number, c: any) => a + c.area_ha, 0).toFixed(1)} ha`} hint={`${s.crops.length} classes`} />
          <Stat icon={LuTriangleAlert} tone={s.low_confidence ? 'warning' : 'success'} label="Low-confidence estimates" value={s.low_confidence} hint="Confidence below 0.60" />
          <Stat icon={LuDroplets} tone="muted" label="Water-stress signal (NDMI)" value={s.health?.water_stress?.['possible water stress'] ?? 0} hint={`${Object.entries(s.health?.water_stress || {}).filter(([k]) => k.startsWith('unavailable')).reduce((a, [, v]) => a + (v as number), 0)} unavailable (cloud/data)`} />
        </div>
 <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr_1fr]">
          <Panel title="Crop map" icon={LuMap} bodyClass="p-3" subtitle="Estimated crop per parcel, drawn from the stored prediction file. Hover a parcel; open the map for full analysis.">
            <MiniMap url={`/api/v1/jobs/${last.id}/files/parcels_predicted.geojson`} height={250} colorOf={(p) => (p.crop_type ? colorFor(p.crop_type, classes) : '#8A97A8')} />
          </Panel>
          <Panel title="Estimated crop area" subtitle="From the approved model; area from parcel geometry." icon={LuSprout}>
            <div className="flex flex-wrap items-center gap-6">
              <Donut legend={false} width={170} height={170} unit="ha" slices={s.crops.map((c: any) => ({ key: c.crop, label: c.crop, color: colorFor(c.crop, classes), value: Math.round(c.area_ha) }))} />
              <div className="min-w-[220px] flex-1 space-y-2">{s.crops.map((c: any) => (
                <div key={c.crop}><div className="flex items-center gap-2 text-[13.5px]"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(c.crop, classes) }} /><span className="flex-1 font-medium text-fg">{c.crop}</span><span className="tabular-nums text-fg-2">{c.area_ha.toFixed(1)} ha</span></div>
                  <div className="ml-[18px] text-[12px] text-muted">{c.parcels} parcels · mean confidence {c.mean_confidence.toFixed(2)}</div></div>))}</div>
            </div>
          </Panel>
          <Panel title="Confidence distribution" subtitle="Share of parcels by the model's top-class probability." icon={LuScale}>
            <Columns width={360} height={200} color="var(--fv-primary)" data={(s.confidence_histogram || []).map((n: number, i: number) => ({ label: `${(i / 10).toFixed(1)}`, n, color: i < 6 ? "#D69A37" : "var(--fv-primary)" }))} />
            <p className="mt-2 text-[12.5px] text-muted">Estimates below 0.60 become “Inconclusive” in verification rather than being compared.</p>
          </Panel>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
          <Panel title="Crop health (FasalHealth)" subtitle="Relative to parcels with the same estimated crop; unavailable where cloud or data limits apply — never guessed." icon={LuLeaf}>
            <div className="grid grid-cols-2 gap-4 text-[13.5px]">
              <div><div className="mb-1 font-semibold text-fg">Vigour (NDVI)</div>{Object.entries(s.health?.vigour || {}).map(([k, v]) => <div key={k} className="flex justify-between py-0.5"><span className="text-fg-2">{k}</span><span className="tabular-nums">{v as number}</span></div>)}</div>
              <div><div className="mb-1 font-semibold text-fg">Water stress (NDMI)</div>{Object.entries(s.health?.water_stress || {}).map(([k, v]) => <div key={k} className="flex justify-between py-0.5"><span className="text-fg-2">{k}</span><span className="tabular-nums">{v as number}</span></div>)}</div>
            </div>
            {s.health?.drought && <div className="mt-3 rounded-xl bg-surface-2 p-3 text-[13px] text-fg-2 ring-1 ring-line"><b>Drought:</b> {s.health.drought.reason}</div>}
          </Panel>
          <Panel title="Weather context" subtitle={w.period ? `${w.source} · ${w.period}` : 'No weather data in the feature run'} icon={LuCloudRain}>
            {w.period ? <>
              <div className="grid grid-cols-3 gap-2">{[['Total rain', `${ind.rain_total_mm} mm`], ['Last 30 days', `${ind.rain_last30_mm} mm`], ['Longest dry spell (60 d)', `${ind.longest_dry_spell_last60_days} days`], ['Mean temp.', `${ind.temp_mean_c} °C`], ['Root-zone wetness (30 d)', ind.root_zone_wetness_last30], ['Surface wetness (30 d)', ind.surface_wetness_last30]].map(([l, v]) => <div key={l as string} className="rounded-lg bg-surface-2 p-2 ring-1 ring-line"><div className="text-[11.5px] text-muted">{l}</div><div className="text-[14px] font-semibold tabular-nums text-fg">{v ?? '—'}</div></div>)}</div>
              {!!monthly.length && <div className="mt-3"><Columns width={460} height={140} color="var(--fv-primary)" unit="mm" data={monthly} /></div>}
            </> : <p className="text-[13.5px] text-muted">Add a weather table to the feature run to see rainfall and soil-wetness indicators.</p>}
          </Panel>
        </div>
      </>}
      <Panel title="Parcel estimates" subtitle="Every parcel in the latest run. Values come from the stored prediction file." icon={LuMapPinned} bodyClass="p-0"
        actions={<a href={`/api/v1/jobs/${last.id}/files/predictions.csv`} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13.5px] font-medium text-fg-2 ring-1 ring-line hover:bg-surface-2"><LuDownload className="h-3.5 w-3.5" />CSV</a>}>
        <PagedTable jobId={last.id} role="predictions" columns={[{ key: 'parcel_id', label: 'Parcel' }, { key: 'crop_type', label: 'Estimated crop' }, { key: 'crop_type_confidence', label: 'Confidence', num: true }, { key: 'sown_status', label: 'Sown status' }, { key: 'vigour', label: 'Vigour' }, { key: 'water_stress_ndmi', label: 'Water stress' }]}
          render={(k, v) => k === 'crop_type' ? (v ? <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: colorFor(v, classes) }} />{v}</span> : <span className="text-faint">not assessable</span>) : k === 'crop_type_confidence' ? (v ? <span className={Number(v) < 0.6 ? 'text-warning' : ''}>{Number(v).toFixed(2)}</span> : '—') : v || '—'} />
      </Panel>
    </div>
  );
}

function CaseDrawer({ c, project, onClose, onChanged }: { c: any; project: Project; onClose: () => void; onChanged: () => void }) {
  const [obs, setObs] = useState(''); const [note, setNote] = useState(''); const [out, setOut] = useState(''); const [busy, setBusy] = useState(false);
  if (!c) return null;
  const e = c.evidence || {};
  const role = project.my_role || '';
  const act = async (body: any) => { setBusy(true); try { await api(`/cases/${c.id}`, { method: 'POST', body }); toast('success', 'Saved'); onChanged(); onClose(); } catch (er) { toastError(er); } finally { setBusy(false); } };
  return (
    <Drawer open onClose={onClose} width={540} title={`Parcel ${c.parcel_id}`} subtitle={`${e.village || ''} · survey ${e.survey_no || '—'} · ${c.dcs_id || 'no DCS record'}`}>
      <div className="space-y-5 p-5">
        <div className="flex flex-wrap gap-1.5"><span className="rounded-full px-2.5 py-1 text-[12.5px] font-bold text-white" style={{ background: OUTCOME_COLORS[c.outcome] }}>{OUTCOME_LABEL[c.outcome]}</span><Chip>{c.status.replace('_', ' ')}</Chip>{e.synthetic_source && <Chip tone="warning" icon={LuFlaskConical}>Synthetic DCS record</Chip>}</div>
        <div className="space-y-1.5">{c.reasons.map((r: string, i: number) => <div key={i} className="rounded-lg bg-surface-2 px-3 py-2 text-[13.5px] text-fg ring-1 ring-line">{r}</div>)}</div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl p-3 ring-1 ring-line"><div className="text-[12px] font-semibold uppercase tracking-[.1em] text-muted">Declared (DCS)</div><div className="mt-1 text-[15px] font-semibold text-fg">{e.declared_crop || 'No crop declared'}</div><div className="text-[13px] text-muted">Sown: {e.declared_sown || '—'} · {e.season || ''}</div></div>
          <div className="rounded-xl p-3 ring-1 ring-line"><div className="text-[12px] font-semibold uppercase tracking-[.1em] text-muted">Estimated (satellite)</div><div className="mt-1 text-[15px] font-semibold text-fg">{e.estimated_crop || '—'}</div><div className="text-[13px] text-muted">Confidence {num(e.confidence, 2)} · margin {num(e.margin, 2)}</div></div>
        </div>
        <div><h4 className="mb-1 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">Evidence</h4>
          <div className="divide-y divide-line rounded-xl px-3 ring-1 ring-line"><KV k="Valid pixels" v={pct(e.valid_fraction)} /><KV k="Parcel area" v={e.parcel_area_ha ? `${e.parcel_area_ha} ha` : '—'} /><KV k="NDVI (mean)" v={num(e.ndvi, 3)} /><KV k="NDMI (mean)" v={num(e.ndmi, 3)} /><KV k="VH backscatter" v={e.vh_db ? `${num(e.vh_db, 1)} dB` : '—'} /><KV k="Vigour" v={e.vigour} /><KV k="Water stress" v={e.water_stress} /><KV k="Model" v={e.model} /></div></div>
        {e.field_observation && <div className="rounded-xl bg-success/[0.07] p-3 text-[13.5px] ring-1 ring-success/20"><b>Field observation:</b> {e.field_observation.crop || '—'} — {e.field_observation.note || ''} <span className="text-muted">({fmtDate(e.field_observation.at, true)})</span></div>}
        {c.officer_outcome && <div className="rounded-xl bg-surface-2 p-3 text-[13.5px] ring-1 ring-line"><b>Officer outcome:</b> {c.officer_outcome.replace(/_/g, ' ')} — {c.officer_note || ''}</div>}
        {['field_assigned', 'observed'].includes(c.status) && ['owner', 'admin', 'agri_officer', 'field_officer'].includes(role) && (
          <div className="space-y-2 rounded-xl p-3 ring-1 ring-line"><div className="text-[13.5px] font-semibold text-fg">Record field observation (Talathi)</div>
            <Input value={obs} onChange={(ev) => setObs(ev.target.value)} placeholder="Crop observed in the field" /><Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Notes (intercropping, partial sowing, access…)" />
            <Button variant="primary" loading={busy} disabled={!obs.trim()} onClick={() => act({ action: 'observe', observed_crop: obs, note })}><LuClipboardCheck className="h-4 w-4" />Save observation</Button></div>)}
        {c.status !== 'closed' && ['owner', 'admin', 'agri_officer'].includes(role) && (
          <div className="space-y-2 rounded-xl p-3 ring-1 ring-line"><div className="text-[13.5px] font-semibold text-fg">Record case outcome (District Officer)</div>
            <Select className="w-full min-w-0" value={out} onChange={(ev) => setOut(ev.target.value)}><option value="">Choose outcome…</option><option value="declaration_consistent">Declaration consistent with the field</option><option value="declaration_differs">Declaration differs from the field</option><option value="inconclusive_in_field">Inconclusive in the field</option><option value="not_accessible">Parcel not accessible</option></Select>
            <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Reason" />
            <Button loading={busy} disabled={!out} onClick={() => act({ action: 'decide', officer_outcome: out, note })}><LuCircleCheck className="h-4 w-4" />Close case</Button>
            <p className="text-[12px] text-faint">Recording an outcome never edits the DCS record.</p></div>)}
      </div>
    </Drawer>
  );
}

function VerificationTab({ project }: { project: Project }) {
  const { w } = useActiveProject();
  const vr = useQuery<{ items: any[] }>(`plat:ver:${project.id}`, () => api(`/projects/${project.id}/verification`), { staleMs: 5000 });
  const preds = useProjectJobs(project.id, 'predict');
  const vjobs = useProjectJobs(project.id, 'verify');
  const ds = useDatasets(w?.id || null);
  const dcsSets = (ds.data?.items || []).filter((d) => d.category === 'table' && d.status === 'ready');
  const last = vr.data?.items[0];
  const running = (vjobs.data?.items || []).find((j) => j.status === 'running' || j.status === 'queued');
  const pj = (preds.data?.items || []).find((j) => j.status === 'succeeded');
  const th0 = project.settings.thresholds || {};
  const [th, setTh] = useState<Record<string, string>>({});
  const [map, setMap] = useState<Record<string, string>>({});
  const [dcs, setDcs] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('discrepancy'); const [status, setStatus] = useState(''); const [q, setQ] = useState(''); const [off, setOff] = useState(0);
  const [open, setOpen] = useState<any>(null);
  const dq = useDebounced(q, 250);
  useEffect(() => { setDcs((dcsSets.find((d) => d.role === 'dcs') || dcsSets[0])?.id || ''); }, [ds.data]);
  useEffect(() => { if (last) setMap({ ...(last.summary.mapping || {}) }); }, [last?.id]);
  useEffect(() => setOff(0), [filter, status, dq]);
  const cases = useQuery<{ total: number; items: any[] }>(last ? `plat:cases:${last.id}:${filter}:${status}:${dq}:${off}` : null, () => api(`/verification/${last.id}/cases?limit=40&offset=${off}${filter ? `&outcome=${filter}` : ''}${status ? `&status=${status}` : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`), { staleMs: 5000 });
  const classes: string[] = pj ? Object.keys(pj.summary?.distribution?.crop_type || {}) : [];
  const run = async () => {
    setBusy(true);
    try {
      const thresholds = Object.fromEntries(Object.entries(th).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
      await api(`/projects/${project.id}`, { method: 'PATCH', body: { settings: { crop_mapping: map, thresholds: { ...th0, ...thresholds } } } });
      await api(`/projects/${project.id}/pipelines/verify`, { method: 'POST', body: { predict_job_id: pj!.id, dcs_dataset_id: dcs, crop_mapping: map, thresholds } });
      toast('success', 'Verification started'); refreshProject(project.id);
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const oc = last?.summary.outcomes || {};
  const total = last?.summary.total || 0;
  return (
    <div className="space-y-4">
      <Panel title="FasalVerify comparison" subtitle="Compares the approved model's estimates with DCS declarations using an explicit crop mapping and thresholds. Outcomes are Match, Discrepancy, Inconclusive or Not assessable — never a finding about a person." icon={LuScale}
        actions={<Button variant="primary" loading={busy || !!running} disabled={!pj || !dcs} onClick={run}><LuPlay className="h-4 w-4" />{last ? 'Run again' : 'Run verification'}</Button>}>
        <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
          <div className="space-y-3">
            <Field label="DCS declarations"><Select className="w-full min-w-0" value={dcs} onChange={(e) => setDcs(e.target.value)}>{dcsSets.map((d) => <option key={d.id} value={d.id}>{d.name}{d.synthetic ? ' (synthetic)' : ''}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2">{([['min_confidence', 'Minimum confidence'], ['min_valid_fraction', 'Minimum valid pixels'], ['area_tolerance', 'Area tolerance'], ['min_area_ha', 'Minimum parcel area (ha)']] as const).map(([k, l]) => <Field key={k} label={l}><Input value={th[k] ?? ''} placeholder={String(th0[k] ?? '')} onChange={(e) => setTh({ ...th, [k]: e.target.value })} inputMode="decimal" /></Field>)}</div>
            {!pj && <p className="text-[13px] text-warning">Run predictions with an approved model first.</p>}
          </div>
          <div><div className="mb-1.5 text-[13px] font-medium text-fg-2">Crop mapping (DCS name → model class)</div>
            {last ? <div className="max-h-[220px] space-y-1 overflow-y-auto rounded-xl p-2 ring-1 ring-line">{[...Object.keys(map), ...(last.summary.unmapped || []).filter((u: string) => !(u in map))].map((k) => (
              <div key={k} className="flex items-center gap-2 text-[13px]"><span className="w-[46%] truncate font-medium text-fg">{k}</span><span className="text-faint">→</span>
                <Select value={map[k] || ''} onChange={(e) => setMap({ ...map, [k]: e.target.value })} className="h-7 flex-1 text-[13px]"><option value="">Not mapped (Inconclusive)</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</Select></div>))}</div>
              : <p className="rounded-xl bg-surface-2 p-3 text-[13px] text-muted ring-1 ring-line">Exact name matches are mapped automatically on the first run; you can then review and change the mapping here.</p>}
          </div>
        </div>
        {running && <div className="mt-4 overflow-hidden rounded-xl ring-1 ring-line"><JobDetail id={running.id} /></div>}
      </Panel>
      {last && <>
        {last.summary.synthetic && <div className="flex items-center gap-2 rounded-xl bg-warning/[0.08] p-3 text-[13.5px] ring-1 ring-warning/25"><LuFlaskConical className="h-4 w-4 text-warning" />The DCS records in this run are SYNTHETIC test data. The cases demonstrate the workflow only.</div>}
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <Panel title="Outcomes" subtitle={`${total} declarations · run ${fmtDate(last.created_at, true)}`} icon={LuScale}>
            <div className="mb-3"><MiniMap url={`/api/v1/verification/${last.id}/map.geojson`} height={220} colorOf={(p) => OUTCOME_COLORS[p.outcome] || '#B8C2CF'} /></div>
            <div className="flex flex-wrap items-center gap-5">
              <Donut legend={false} width={170} height={170} slices={Object.entries(oc).map(([k, v]) => ({ key: k, label: OUTCOME_LABEL[k], color: OUTCOME_COLORS[k], value: v as number }))} onSelect={(k) => setFilter(k)} />
              <div className="flex-1 space-y-1.5">{Object.entries(OUTCOME_LABEL).filter(([k]) => k in oc).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-surface-2', filter === k && 'bg-surface-2 ring-1 ring-line')}><span className="h-2.5 w-2.5 rounded-sm" style={{ background: OUTCOME_COLORS[k] }} /><span className="flex-1 font-medium text-fg">{l}</span><span className="tabular-nums text-fg-2">{oc[k]}</span><span className="w-12 text-right tabular-nums text-faint">{pct(oc[k] / total)}</span></button>))}</div>
            </div>
            <Button className="mt-4 w-full" onClick={() => { ws.set({ layers: { ...ws.get().layers, [`res:verify:${last.id}`]: { visible: true, opacity: 1 } } }); navigate('/map'); }}><LuMap className="h-4 w-4" />See outcomes on the map</Button>
          </Panel>
          <Panel title="Cases" subtitle="Ordered by priority (severity × confidence × area). Open one to see the evidence." icon={LuClipboardCheck} bodyClass="p-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-[160px]"><option value="">All outcomes</option>{Object.entries(OUTCOME_LABEL).filter(([k]) => k !== 'no_record').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-[150px]"><option value="">Any status</option><option value="open">Open</option><option value="in_worklist">In draft worklist</option><option value="field_assigned">Field assigned</option><option value="observed">Observed</option><option value="closed">Closed</option></Select>
              <div className="relative min-w-[160px] flex-1"><LuSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Parcel or DCS id" className="pl-8" /></div>
            </div>
            <div className="max-h-[420px] overflow-y-auto">{(cases.data?.items || []).map((c) => (
              <button key={c.id} onClick={() => setOpen(c)} className="flex w-full items-center gap-3 border-b border-line/60 px-4 py-2.5 text-left hover:bg-surface-2">
                <span className="h-8 w-1 rounded-full" style={{ background: OUTCOME_COLORS[c.outcome] }} />
                <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-fg">{c.parcel_id} <span className="font-normal text-muted">· {c.evidence.declared_crop || 'no crop declared'} → {c.evidence.estimated_crop || '—'}</span></span><span className="block truncate text-[12.5px] text-muted">{c.reasons[0]}</span></span>
                <span className="text-[12px] tabular-nums text-faint">{c.confidence ? c.confidence.toFixed(2) : ''}</span><Chip>{c.status.replace('_', ' ')}</Chip>
              </button>))}
              {cases.data && !cases.data.items.length && <Empty icon={LuCircleCheck} title="No cases match" />}</div>
            {cases.data && cases.data.total > 40 && <div className="flex items-center justify-end gap-2 p-2.5"><span className="text-[12.5px] text-muted">{off + 1}–{Math.min(off + 40, cases.data.total)} of {cases.data.total}</span><Button size="sm" disabled={!off} onClick={() => setOff(off - 40)}>Previous</Button><Button size="sm" disabled={off + 40 >= cases.data.total} onClick={() => setOff(off + 40)}>Next</Button></div>}
          </Panel>
        </div>
      </>}
      {open && <CaseDrawer c={open} project={project} onClose={() => setOpen(null)} onChanged={() => cases.refetch()} />}
    </div>
  );
}

function OutputsTab({ project }: { project: Project }) {
  const jobs = useProjectJobs(project.id, 'aoi_processing');
  const done = (jobs.data?.items || []).filter((j) => j.status === 'succeeded');
  if (!done.length) return <Empty icon={LuRadar} title="No processing results yet" action={<Button variant="primary" onClick={() => navigate('/map')}>Open map tools</Button>}>Confirm an area and process rasters on the map; clipped, aligned and index outputs appear here.</Empty>;
  return <div className="space-y-3">{done.map((j) => <Panel key={j.id} title={`${j.aoi?.name} · ${fmtDate(j.finished_at, true)}`} bodyClass="p-0"><JobDetail id={j.id} /></Panel>)}</div>;
}

export default function IntelligencePage() {
  const { project } = useActiveProject();
  const { query } = useLocation();
  if (!project) return <Empty icon={LuRadar} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>} />;
  const tabs = project.config.modules.intelligence.map((m) => INTEL_MODULES[m]).filter((m, i, a) => m && a.findIndex((x) => x?.tab === m.tab) === i);
  const yieldPlanned = project.config.stages.some((s) => s.key === 'yield' && s.planned);
  const tab = query.get('tab') || tabs[0]?.tab || 'outputs';
  return (
    <>
      <PageTitle icon={LuScanSearch} title="Intelligence" description="Crop estimates, health signals and DCS verification." />
      <Tabs value={tab} onChange={(v) => setQuery({ tab: v })} className="mb-5" items={[...tabs.map((t) => ({ value: t.tab, label: t.label })), ...(yieldPlanned ? [{ value: 'yield', label: 'Yield estimation' }] : [])]} />
      {tab === 'crop' && <CropTab project={project} />}
      {tab === 'verification' && <VerificationTab project={project} />}
      {tab === 'outputs' && <OutputsTab project={project} />}
      {tab === 'yield' && <div className="rounded-2xl border border-dashed border-line-strong bg-surface"><Empty icon={LuClock} title="Yield estimation is planned for Phase 2">The FasalVerify architecture scopes YES-TECH yield intelligence out of this MVP. Nothing is estimated or shown until that module and its data exist.</Empty></div>}
    </>
  );
}
