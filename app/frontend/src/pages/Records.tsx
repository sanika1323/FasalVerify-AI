import React, { useEffect, useMemo, useState } from 'react';
import { LuSearch, LuMapPin, LuX, LuArrowUpDown, LuFolderSearch, LuInfo, LuClipboardCheck, LuSlidersHorizontal, LuChevronRight } from 'react-icons/lu';
import { api, cn, fmtDate, fmtInt, fmtNum, navigate, setQuery, timeAgo, titleCase, useDebounced, useLocation, useQuery } from '../lib/core';
import { app, cropMeta, cropName } from '../lib/app';
import { Badge, Button, Card, DemoBadge, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, StatusPill, StatusShape, Tabs } from '../components/ui';
import { GeoFilter } from '../dashboard/DashboardPage';
import { Pager } from './Admin';

const OUTCOMES = ['consistent', 'potential_discrepancy', 'inconclusive', 'insufficient_evidence', 'not_assessable'];
const OPEN = ['generated', 'pending_approval', 'assigned', 'in_field', 'submitted'];
const CLOSED = ['closed_confirmed', 'closed_discrepancy', 'closed_inconclusive'];

function qsFrom(query: URLSearchParams, keys: string[], extra: Record<string, string> = {}) {
  const q = new URLSearchParams();
  keys.forEach((k) => { const v = query.get(k); if (v) q.set(k, v); });
  Object.entries(extra).forEach(([k, v]) => v && q.set(k, v));
  return q.toString();
}

// ------------------------------------------------------------------ cases
export function CasesPage() {
  const { query } = useLocation();
  const season = query.get('season') || app.use((s) => s.season);
  const crops = app.use((s) => s.crops);
  const [search, setSearch] = useState(query.get('q') || '');
  const ds = useDebounced(search, 300);
  useEffect(() => { if ((query.get('q') || '') !== ds) setQuery({ q: ds || null, page: null }); }, [ds]);
  const qs = qsFrom(query, ['status', 'priority', 'district', 'taluka', 'village', 'crop', 'assignee', 'min_conf', 'max_conf', 'date_from', 'date_to', 'q', 'sort', 'page'], { season, page_size: '25' });
  const q = useQuery(`cases:${qs}`, () => api(`/cases?${qs}`), { staleMs: 10000 });
  const status = query.get('status') || '';
  const counts = q.data?.status_counts || {};
  const sum = (arr: string[]) => arr.reduce((a, s) => a + (counts[s] || 0), 0);
  const [selected, setSelected] = useState<any>(null);
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Verification Operations" title="Verification Cases" description="Each case is a potential discrepancy between a DCS declaration and the model's estimate — a reason to check in the field, never a finding of wrongdoing."
         />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={status === 'open' || OPEN.includes(status) ? 'open' : status === 'closed' || CLOSED.includes(status) ? 'closed' : 'all'} onChange={(v) => setQuery({ status: v === 'all' ? null : v, page: null })}
          items={[{ value: 'all', label: 'All', count: sum([...OPEN, ...CLOSED, 'suppressed']) }, { value: 'open', label: 'Open', count: sum(OPEN) }, { value: 'closed', label: 'Closed', count: sum(CLOSED) }]} />
        <div className="flex flex-wrap gap-1">{(status === 'closed' || CLOSED.includes(status) ? CLOSED : OPEN).map((s) => (
          <button key={s} onClick={() => setQuery({ status: status === s ? (CLOSED.includes(s) ? 'closed' : 'open') : s, page: null })} className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] hairline', status === s ? 'bg-indigo/12 text-fg ring-1 ring-indigo/50' : 'text-muted hover:text-fg')}>
            <StatusShape status={s} size={8} />{titleCase(s.replace('closed_', ''))}<span className="tabular text-faint">{counts[s] || 0}</span></button>))}</div>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative w-56"><LuSearch className="absolute left-2.5 top-2 h-4 w-4 text-faint" /><Input className="pl-8" placeholder="Case ref or parcel" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <GeoFilter compact value={{ district: query.get('district') || undefined, taluka: query.get('taluka') || undefined, village: query.get('village') || undefined }} onChange={(v) => setQuery({ district: v.district || null, taluka: v.taluka || null, village: v.village || null, page: null })} />
          <Select value={query.get('priority') || ''} onChange={(e) => setQuery({ priority: e.target.value || null, page: null })} aria-label="Priority"><option value="">Any priority</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select>
          <Select value={query.get('crop') || ''} onChange={(e) => setQuery({ crop: e.target.value || null, page: null })} aria-label="Crop"><option value="">Any crop</option>{crops.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>
          <Select value={query.get('assignee') || ''} onChange={(e) => setQuery({ assignee: e.target.value || null, page: null })} aria-label="Assigned officer"><option value="">Any officer</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>{q.data?.officers.map((o: any) => <option key={o.id} value={o.id}>{o.full_name}</option>)}</Select>
          <Select value={query.get('min_conf') || ''} onChange={(e) => setQuery({ min_conf: e.target.value || null, page: null })} aria-label="Minimum confidence"><option value="">Any confidence</option><option value="0.9">≥ 90%</option><option value="0.8">≥ 80%</option><option value="0.7">≥ 70%</option></Select>
          <Input type="date" className="w-36" value={query.get('date_from') || ''} onChange={(e) => setQuery({ date_from: e.target.value || null, page: null })} aria-label="Created from" />
          <Input type="date" className="w-36" value={query.get('date_to') || ''} onChange={(e) => setQuery({ date_to: e.target.value || null, page: null })} aria-label="Created to" />
        </div>
        {q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data ? <div className="space-y-1.5 p-3">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-9" />)}</div> : !q.data.items.length ? <EmptyState icon={LuFolderSearch} title="No cases match these filters" description="Try another season, status or geography." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-[12.5px]">
              <thead><tr className="text-left text-[11.5px] text-muted">
                {[['Case', 'priority'], ['Parcel', ''], ['Geography', ''], ['DCS crop', ''], ['AI estimate', ''], ['Confidence', 'confidence'], ['Status', ''], ['Assigned', ''], ['Created', 'created'], ['Updated', 'updated']].map(([h, s]) => (
                  <th key={h} className="px-3 py-2 font-medium">{s ? <button onClick={() => setQuery({ sort: s })} className={cn('inline-flex items-center gap-1 hover:text-fg', (query.get('sort') || 'priority') === s && 'text-fg')}>{h}<LuArrowUpDown className="h-3 w-3" /></button> : h}</th>))}
              </tr></thead>
              <tbody>{q.data.items.map((c: any) => (
                <tr key={c.id} onClick={() => setSelected(c)} className="cursor-pointer border-t border-line hover:bg-surface-2">
                  <td className="whitespace-nowrap px-3 py-2"><span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-fg"><StatusShape status={c.priority} />{c.case_ref}</span><div className="text-[11px] capitalize text-muted">{c.priority} priority</div></td>
                  <td className="whitespace-nowrap px-3 font-mono text-[11.5px] text-fg-2">{c.parcel_code}</td>
                  <td className="px-3"><div className="text-fg-2">{c.village}</div><div className="text-[11px] text-muted">{c.taluka}, {c.district}</div></td>
                  <td className="px-3"><CropChip code={c.declared_crop} /></td>
                  <td className="px-3"><CropChip code={c.predicted_crop} estimate /></td>
                  <td className="px-3"><ConfBar v={c.confidence} /></td>
                  <td className="px-3"><StatusPill status={c.status} /></td>
                  <td className="px-3 text-fg-2">{c.assignee || <span className="text-faint">Unassigned</span>}</td>
                  <td className="whitespace-nowrap px-3 text-muted">{fmtDate(c.created_at)}</td>
                  <td className="px-3 text-muted">{timeAgo(c.updated_at)}</td>
                </tr>))}</tbody>
            </table>
            <div className="border-t border-line px-2"><Pager page={q.data.page} pages={q.data.pages} total={q.data.total} onPage={(p) => setQuery({ page: String(p) })} /></div>
          </div>)}
      </Card>
      {selected && <Drawer open onClose={() => setSelected(null)} title={selected.case_ref} subtitle={<span className="flex items-center gap-2"><StatusPill status={selected.status} />· {selected.priority} priority</span>}
        footer={<Button variant="primary" onClick={() => navigate(`/geo/parcels?parcel=${selected.parcel_id}`)}>Open parcel evidence<LuChevronRight className="h-4 w-4" /></Button>}>
        <div className="space-y-4 p-5 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-bg-2 p-3 hairline"><div className="text-[11px] uppercase tracking-[.1em] text-muted">DCS declaration</div><div className="mt-1 text-[15px] font-semibold">{cropName(selected.declared_crop)}</div></div>
            <div className="rounded-lg bg-bg-2 p-3 hairline"><div className="text-[11px] uppercase tracking-[.1em] text-muted">Model estimate</div><div className="mt-1 text-[15px] font-semibold text-gold">{cropName(selected.predicted_crop)}</div><div className="text-[11.5px] text-muted">{selected.confidence ? `${Math.round(selected.confidence * 100)}% model confidence` : ''}</div></div>
          </div>
          <div className="flex gap-2 rounded-md bg-gold/8 p-3 text-[12px] text-fg-2 ring-1 ring-gold/25"><LuInfo className="mt-0.5 h-4 w-4 shrink-0 text-gold" /><span>This is a <b>potential discrepancy</b>. The estimate comes from a <b>model that has not yet been validated</b>; model confidence is not accuracy. Only an authorised officer's field verification establishes what is growing on the parcel.</span></div>
          <dl className="grid grid-cols-2 gap-3 text-[12.5px]">{[['Parcel', selected.parcel_code], ['Village', `${selected.village}, ${selected.taluka}`], ['Risk score', fmtNum(selected.risk_score, 2)], ['Assigned to', selected.assignee || 'Unassigned'], ['Created', fmtDate(selected.created_at, true)], ['Updated', fmtDate(selected.updated_at, true)]].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="mt-0.5 text-fg">{v}</dd></div>)}</dl>
          <p className="text-[12px] text-muted">Case decisions (approve inspection, request evidence, mark inconclusive, close) are performed in the Case Investigation Workspace, arriving in Phase 4.</p>
        </div>
      </Drawer>}
    </div>
  );
}

function CropChip({ code, estimate }: { code?: string | null; estimate?: boolean }) {
  if (!code) return <span className="text-faint">—</span>;
  const m = cropMeta(code);
  return <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: m?.color }} /><span className={estimate ? 'text-fg' : 'text-fg-2'}>{m?.name || code}</span></span>;
}

function ConfBar({ v }: { v?: number | null }) {
  if (v === null || v === undefined) return <span className="text-faint">—</span>;
  return <div className="flex items-center gap-2"><div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-violet" style={{ width: `${v * 100}%` }} /></div><span className="tabular text-fg-2">{Math.round(v * 100)}%</span></div>;
}

// ------------------------------------------------------------------ parcels
export function ParcelsPage() {
  const { query } = useLocation();
  const season = app.use((s) => s.season);
  const crops = app.use((s) => s.crops);
  const [search, setSearch] = useState(query.get('q') || '');
  const ds = useDebounced(search, 300);
  useEffect(() => { if ((query.get('q') || '') !== ds) setQuery({ q: ds || null, page: null }); }, [ds]);
  const qs = qsFrom(query, ['district', 'taluka', 'village', 'outcome', 'crop', 'has_dcs', 'q', 'sort', 'page'], { season, page_size: '30' });
  const list = useQuery(`parcels:${qs}`, () => api(`/parcels?${qs}`));
  const pid = query.get('parcel');
  const detail = useQuery(pid ? `parcel:${pid}` : null, () => api(`/parcels/${pid}`));
  const [filtersOpen, setFiltersOpen] = useState(true);
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Geospatial Intelligence" title="Parcel Explorer" description="Find any parcel in your jurisdiction and review its declarations, model assessments and verification history."  />
      <div className="grid gap-4 xl:grid-cols-[420px_1fr]">
        <Card className="flex max-h-[calc(100vh-180px)] min-h-[480px] flex-col">
          <div className="space-y-2 border-b border-line p-3">
            <div className="flex gap-2"><div className="relative flex-1"><LuSearch className="absolute left-2.5 top-2 h-4 w-4 text-faint" /><Input className="pl-8" placeholder="Parcel / survey number" value={search} onChange={(e) => setSearch(e.target.value)} /></div><Button variant={filtersOpen ? 'secondary' : 'ghost'} size="icon" onClick={() => setFiltersOpen(!filtersOpen)} aria-label="Toggle filters"><LuSlidersHorizontal className="h-4 w-4" /></Button></div>
            {filtersOpen && <div className="space-y-2">
              <GeoFilter compact value={{ district: query.get('district') || undefined, taluka: query.get('taluka') || undefined, village: query.get('village') || undefined }} onChange={(v) => setQuery({ district: v.district || null, taluka: v.taluka || null, village: v.village || null, page: null })} />
              <div className="flex flex-wrap gap-1.5">
                <Select value={query.get('outcome') || ''} onChange={(e) => setQuery({ outcome: e.target.value || null, page: null })} aria-label="Assessment outcome"><option value="">Any outcome</option>{OUTCOMES.map((o) => <option key={o} value={o}>{titleCase(o)}</option>)}</Select>
                <Select value={query.get('crop') || ''} onChange={(e) => setQuery({ crop: e.target.value || null, page: null })} aria-label="Declared crop"><option value="">Any declared crop</option>{crops.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>
                <Select value={query.get('has_dcs') || ''} onChange={(e) => setQuery({ has_dcs: e.target.value || null, page: null })} aria-label="Survey status"><option value="">Surveyed or not</option><option value="1">Has DCS declaration</option><option value="0">No declaration</option></Select>
              </div>
            </div>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : !list.data ? <div className="space-y-1.5 p-3">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div> : !list.data.items.length ? <EmptyState icon={LuMapPin} title="No parcels match" description="Change the filters or season." /> :
              list.data.items.map((p: any) => (
                <button key={p.id} onClick={() => setQuery({ parcel: p.id })} className={cn('flex w-full items-center gap-3 border-b border-line px-3 py-2.5 text-left hover:bg-surface-2', pid === p.id && 'bg-indigo/[0.07]')}>
                  <StatusShape status={p.outcome || 'insufficient_evidence'} size={10} />
                  <div className="min-w-0 flex-1"><div className="font-mono text-[12.5px] text-fg">{p.parcel_code}</div><div className="truncate text-[11.5px] text-muted">{p.village} · {p.taluka} · {fmtNum(p.area_ha, 2)} ha</div></div>
                  <div className="text-right text-[11.5px]"><div className="text-fg-2">{cropName(p.declared_crop)}</div><div className="text-muted">{p.outcome ? titleCase(p.outcome) : 'Not assessed'}</div></div>
                </button>))}
          </div>
          {list.data && <div className="border-t border-line px-2"><Pager page={list.data.page} pages={list.data.pages} total={list.data.total} onPage={(p) => setQuery({ page: String(p) })} /></div>}
        </Card>
        <div>{!pid ? <Card className="grid h-full min-h-[480px] place-items-center"><EmptyState icon={LuMapPin} title="Select a parcel" description="Choose a parcel from the list to review its evidence." /></Card>
          : detail.error ? <Card><ErrorState error={detail.error} onRetry={detail.refetch} /></Card> : !detail.data ? <Skeleton className="h-[600px]" /> : <ParcelDetail p={detail.data} />}</div>
      </div>
    </div>
  );
}

function Boundary({ geometry }: { geometry: any }) {
  const ring: number[][] = geometry?.coordinates?.[0] || [];
  if (!ring.length) return null;
  const xs = ring.map((c) => c[0]), ys = ring.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = 160 / Math.max(x1 - x0, y1 - y0);
  const pts = ring.map(([x, y]) => `${20 + (x - x0) * s},${180 - (y - y0) * s}`).join(' ');
  const metres = ((x1 - x0) * 111000 * Math.cos((y0 * Math.PI) / 180)).toFixed(0);
  return (
    <svg viewBox="0 0 200 200" className="h-48 w-48 rounded-md bg-bg-2 dot-grid hairline" role="img" aria-label="Parcel boundary">
      <polygon points={pts} fill="#6558F5" fillOpacity=".18" stroke="#7D72F7" strokeWidth="1.6" />
      <line x1="20" y1="192" x2={20 + (x1 - x0) * s} y2="192" stroke="var(--fv-muted)" /><text x="20" y="188" fontSize="8" fill="var(--fv-muted)">≈ {metres} m</text>
      <text x="186" y="18" fontSize="9" fill="var(--fv-muted)" textAnchor="end">N ↑</text>
    </svg>
  );
}

function ParcelDetail({ p }: { p: any }) {
  const season = app.use((s) => s.season);
  const current = p.assessments.find((a: any) => a.season_code === season) || p.assessments[0];
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="text-[11px] uppercase tracking-[.12em] text-muted">Parcel</div><h2 className="mt-0.5 font-mono text-[20px] font-semibold">{p.parcel_code}</h2><div className="mt-1 text-[12.5px] text-muted">{p.village}, {p.taluka}, {p.district}</div></div>
          <div className="flex gap-1.5"><Badge tone={p.eligibility === 'eligible' ? 'success' : 'critical'}>{p.eligibility === 'eligible' ? 'Eligible for assessment' : 'Too small to assess'}</Badge></div>
        </div>
        <div className="mt-5 grid gap-5 md:grid-cols-[auto_1fr]">
          <div><Boundary geometry={p.boundary?.geometry} /><div className="mt-1.5 text-[11px] text-muted">Boundary source: {p.boundary?.source}</div></div>
          <dl className="grid grid-cols-2 content-start gap-x-6 gap-y-3 text-[12.5px] lg:grid-cols-3">
            {[['Area', `${fmtNum(p.area_ha, 2)} ha`], ['Centroid', `${p.centroid_lat.toFixed(5)}, ${p.centroid_lon.toFixed(5)}`], ['Village code', p.village_code], ['Source', p.source], ['Boundary valid from', p.boundary?.valid_from], ['Seasons declared', p.dcs_records.length]].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="mt-0.5 font-medium text-fg">{v}</dd></div>)}
          </dl>
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-3 text-[13px] font-semibold">Model assessment{current ? ` · ${current.season_code}` : ''}</h3>
          {!current ? <EmptyState compact title="Not assessed" /> : <>
            <div className="flex items-center justify-between"><StatusPill status={current.outcome} /><span className="text-[11.5px] text-muted">{current.model_name} v{current.model_version}</span></div>
            {Object.keys(current.class_probs).length > 0 && <div className="mt-3 space-y-1.5">{Object.entries<number>(current.class_probs).sort((a, b) => b[1] - a[1]).map(([c, v]) => <div key={c} className="flex items-center gap-2 text-[12px]"><span className="w-28 truncate text-fg-2">{cropName(c)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${v * 100}%`, background: cropMeta(c)?.color }} /></div><span className="w-10 text-right tabular text-muted">{Math.round(v * 100)}%</span></div>)}</div>}
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]"><div><dt className="text-muted">Data-quality factor</dt><dd className="tabular">{current.quality_factor ?? '—'}</dd></div><div><dt className="text-muted">Model validation</dt><dd><Badge tone={current.validation_status === 'validated' ? 'success' : 'warning'}>{titleCase(current.validation_status)}</Badge></dd></div></dl>
            <p className="mt-3 flex gap-1.5 text-[11.5px] text-muted"><LuInfo className="mt-0.5 h-3.5 w-3.5 shrink-0" />Class probabilities are model confidence for this parcel, not measured accuracy. </p>
          </>}
        </Card>
        <Card className="p-4">
          <h3 className="mb-3 text-[13px] font-semibold">DCS declarations <span className="font-normal text-muted">(original records, never modified)</span></h3>
          <div className="space-y-1.5">{p.dcs_records.map((r: any) => <div key={r.id} className="flex items-center justify-between rounded-md bg-bg-2 px-3 py-2 text-[12.5px] hairline"><div><div className="text-fg">{cropName(r.declared_crop)} <span className="text-muted">· declared as “{r.declared_crop_raw}”</span></div><div className="text-[11px] text-muted">{r.season_name} · recorded {fmtDate(r.recorded_on)}</div></div><code className="text-[10.5px] text-faint">{r.source_ref}</code></div>)}{!p.dcs_records.length && <EmptyState compact title="No declarations" />}</div>
        </Card>
        <Card className="p-4">
          <h3 className="mb-3 text-[13px] font-semibold">Verification cases</h3>
          {p.cases.length ? <div className="space-y-1.5">{p.cases.map((c: any) => <button key={c.id} onClick={() => navigate(`/verification/cases?q=${c.case_ref}&season=${c.season_code}`)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-surface-2"><span className="font-mono">{c.case_ref}</span><StatusPill status={c.status} /></button>)}</div> : <EmptyState compact icon={LuFolderSearch} title="No cases for this parcel" />}
        </Card>
        <Card className="p-4">
          <h3 className="mb-3 text-[13px] font-semibold">Field inspection history</h3>
          {p.field_assignments.length ? <div className="space-y-1.5">{p.field_assignments.map((f: any, i: number) => <div key={i} className="flex items-center justify-between text-[12.5px]"><span className="flex items-center gap-1.5"><LuClipboardCheck className="h-3.5 w-3.5 text-cyan" />{f.assignee}{f.is_qa_sample ? <Badge tone="violet">QA sample</Badge> : null}</span><span className="text-muted">{titleCase(f.status)} · due {fmtDate(f.due_at)}</span></div>)}</div> : <EmptyState compact title="No field inspections" />}
        </Card>
      </div>
    </div>
  );
}
