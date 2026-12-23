import React, { useMemo, useRef, useState } from 'react';
import {
  LuUpload, LuSearch, LuSatellite, LuShapes, LuTable, LuCamera, LuFileQuestion, LuDownload, LuTrash2, LuMap, LuLayers, LuCircleCheck, LuCircleX,
  LuClock, LuTriangleAlert, LuInfo, LuSquareStack, LuGitBranch, LuDatabase, LuListChecks, LuLoader, LuX, LuArrowUpDown, LuCloudSun, LuMountain, LuCloudUpload,
} from 'react-icons/lu';
import { api, cn, fmtDate, invalidate, navigate, timeAgo, useLocation, setQuery } from '../../lib/core';
import { Button, Dialog, Drawer, Field, Input, Select, Tabs, confirmDialog, toast, toastError } from '../../components/ui';
import { dsKey, fmtBytes, fmtRes, type Dataset } from '../../gis/api';
import { useDatasets } from '../../gis/workflow/shared';
import { useUploader } from '../../gis/workflow/DataStep';
import { refreshProject, useActiveProject, useReadiness, type Project } from '../store';
import { Chip, Empty, InfoTip, KV, OriginChip, PageTitle, Panel, Progress, Stat } from '../ui';
import { focusOnMap } from './MapPage';

const ACCEPT = '.tif,.tiff,.geojson,.json,.gpkg,.zip,.csv,.xlsx,.jpg,.jpeg,.png,.webp';
const CAT_ICON: Record<string, any> = { raster: LuLayers, vector: LuShapes, table: LuTable, evidence: LuCamera, unknown: LuFileQuestion };
/** Icon by what a dataset is (its role first, then its category). */
export const dsIcon = (d: { category: string; role?: string | null }) =>
  d.role === 'optical' || d.role === 'sar' ? LuSatellite : d.role === 'weather' ? LuCloudSun : d.role === 'soil' ? LuMountain : d.role === 'parcels' ? LuShapes : CAT_ICON[d.category] || LuFileQuestion;

export function coverage(d: Dataset) {
  const b = d.meta.bounds;
  if (!b) return '—';
  if (b[0] === b[2] && b[1] === b[3]) return `Point ${b[1].toFixed(4)}, ${b[0].toFixed(4)}`;
  const kmx = (b[2] - b[0]) * 111.32 * Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), kmy = (b[3] - b[1]) * 110.54;
  return kmx > 2000 ? 'Global extent' : `${kmx.toFixed(1)} × ${kmy.toFixed(1)} km`;
}
const sizeOf = (d: Dataset) => d.category === 'raster' ? (d.meta.width ? `${d.meta.width}×${d.meta.height} · ${d.meta.bands} band${d.meta.bands === 1 ? '' : 's'}` : '—')
  : d.category === 'vector' ? `${(d.meta.feature_count ?? 0).toLocaleString()} features` : d.category === 'table' ? `${(d.meta.row_count ?? 0).toLocaleString()} rows` : d.meta.width ? `${d.meta.width}×${d.meta.height}` : '—';

function RoleSelect({ d, project, onDone }: { d: Dataset; project: Project; onDone?: () => void }) {
  const roles = project.config.dataset_roles.filter((r) => r.category === d.category);
  const [busy, setBusy] = useState(false);
  if (d.status !== 'ready') return <span className="text-[12.5px] text-faint">—</span>;
  const set = async (role: string) => {
    setBusy(true);
    try { await api(`/projects/${project.id}/datasets/${d.id}/role`, { method: 'PUT', body: { role: role || null } }); refreshProject(project.id); onDone?.(); }
    catch (e) { toastError(e, 'Could not assign the role'); } finally { setBusy(false); }
  };
  return (
    <Select value={d.role || ''} disabled={busy || !roles.length} onChange={(e) => set(e.target.value)} onClick={(e) => e.stopPropagation()} className={cn('h-7 max-w-[190px] text-[13px]', d.role ? 'font-medium text-indigo' : 'text-muted')} aria-label={`Role of ${d.name}`}>
      <option value="">{roles.length ? 'Unassigned' : 'No matching role'}</option>
      {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
    </Select>
  );
}

function DatasetDrawer({ d, project, all, onClose }: { d: Dataset | null; project: Project; all: Dataset[]; onClose: () => void }) {
  if (!d) return null;
  const m = d.meta;
  const parents = (d.derived_from || []).map((id) => all.find((x) => x.id === id)?.name || id);
  const children = all.filter((x) => (x.derived_from || []).includes(d.id));
  const del = async () => {
    if (!(await confirmDialog(`Delete ${d.name}?`, 'The stored file and its previews are removed. Outputs derived from it stay, with their lineage recorded.', 'Delete', true))) return;
    try { await api(`/datasets/${d.id}`, { method: 'DELETE' }); toast('success', 'Dataset deleted'); invalidate('geo:'); refreshProject(project.id); onClose(); } catch (e) { toastError(e); }
  };
  return (
    <Drawer open={!!d} onClose={onClose} width={560} title={d.name} subtitle={d.kind_label || d.category_label}
      footer={<><Button variant="ghost" onClick={del} disabled={d.origin === 'derived' && false}><LuTrash2 className="h-4 w-4 text-critical" />Delete</Button><div className="flex-1" />
        {d.meta.map_ready && <Button onClick={() => { focusOnMap(d); onClose(); }}><LuMap className="h-4 w-4" />Show on map</Button>}
        <a href={`/api/v1/datasets/${d.id}/download`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-indigo px-3 text-[14px] font-medium text-white hover:bg-indigo-2"><LuDownload className="h-4 w-4" />Download original</a></>}>
      <div className="space-y-5 p-5">
        <div className="flex flex-wrap gap-1.5"><OriginChip d={d} />{d.status === 'ready' ? <Chip tone="success" icon={LuCircleCheck}>Validated</Chip> : d.status === 'failed' ? <Chip tone="critical" icon={LuCircleX}>Invalid</Chip> : <Chip icon={LuLoader}>{d.status}</Chip>}{d.role && <Chip tone="navy">{project.config.dataset_roles.find((r) => r.key === d.role)?.label}</Chip>}</div>
        {d.error && <div className="rounded-xl bg-critical/[0.07] p-3 text-[13.5px] text-critical ring-1 ring-critical/20">{d.error}</div>}
        {m.provenance_note && <div className="flex gap-2 rounded-xl bg-warning/[0.08] p-3 text-[13.5px] text-fg-2 ring-1 ring-warning/25"><LuInfo className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{m.provenance_note}</div>}
        {d.has_preview && <img src={`/api/v1/datasets/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}`} alt={`Preview of ${d.name}`} className="max-h-[260px] w-full rounded-xl bg-[repeating-conic-gradient(#EEF2F7_0%_25%,#FFFFFF_0%_50%)] bg-[length:16px_16px] object-contain ring-1 ring-line" />}
        <div>
          <h4 className="mb-1 text-[12px] font-semibold uppercase tracking-[.14em] text-muted">Metadata</h4>
          <div className="divide-y divide-line rounded-xl px-3 ring-1 ring-line">
            <KV k="File" v={`${d.filename} · ${fmtBytes(d.size_bytes)}`} />
            <KV k="Type" v={d.category_label} />
            {m.crs && <KV k="Coordinate system" v={`${m.crs.name}${m.crs.epsg ? ` (EPSG:${m.crs.epsg})` : ''}`} />}
            {m.bounds && <KV k="Spatial coverage" v={`${coverage(d)} · ${m.bounds.map((x) => x.toFixed(4)).join(', ')}`} mono />}
            {d.category === 'raster' && <><KV k="Dimensions" v={sizeOf(d)} /><KV k="Resolution" v={fmtRes(d)} /><KV k="Data type" v={m.dtype} /><KV k="NoData" v={m.nodata ?? 'not set'} /><KV k="Compression" v={m.compression} />
              {m.band_names?.some(Boolean) && <KV k="Bands" v={m.band_names.join(', ')} />}{m.scales && <KV k="Scale factor" v={m.scales.filter((x) => x !== null).slice(0, 1).join('') + ' (from file metadata)'} />}{m.citation && <KV k="Citation" v={m.citation} />}</>}
            {d.category === 'vector' && <><KV k="Features" v={m.feature_count} /><KV k="Geometry" v={Object.entries(m.geometry_types || {}).map(([k, v]) => `${v} ${k}`).join(', ')} /><KV k="Attributes" v={(m.attributes || []).join(', ')} /></>}
            {d.category === 'table' && <><KV k="Rows × columns" v={`${m.row_count} × ${m.column_count}`} /><KV k="Columns" v={(m.columns || []).join(', ')} />{m.coordinate_columns && <KV k="Coordinates" v={`${m.coordinate_columns.lat} / ${m.coordinate_columns.lon}`} />}{m.location && <KV k="Location" v={`${m.location.lat}, ${m.location.lon}`} />}</>}
            <KV k="Uploaded" v={fmtDate(d.created_at, true)} />
            {d.sha256 && <KV k="SHA-256" v={d.sha256} mono />}
          </div>
        </div>
        {m.preamble && <div><h4 className="mb-1 text-[12px] font-semibold uppercase tracking-[.14em] text-muted">Source header</h4><pre className="max-h-40 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[12px] text-fg-2 ring-1 ring-line">{m.preamble.join('\n')}</pre></div>}
        <div>
          <h4 className="mb-1 text-[12px] font-semibold uppercase tracking-[.14em] text-muted">Lineage</h4>
          <div className="rounded-xl p-3 text-[13.5px] ring-1 ring-line">
            {parents.length ? <div className="flex items-start gap-2"><LuGitBranch className="mt-0.5 h-4 w-4 text-violet" /><span>Derived by job <code className="text-[12px]">{d.job_id}</code> from {parents.join(', ')}. The sources are unchanged.</span></div>
              : <div className="text-muted">Original upload — kept unchanged.</div>}
            {children.length > 0 && <div className="mt-2 text-muted">Used to derive: {children.map((c) => c.name).join(', ')}</div>}
          </div>
        </div>
      </div>
    </Drawer>
  );
}

function StackDialog({ project, group, names, onClose }: { project: Project; group: { dataset_ids: string[] } | null; names: Record<string, string>; onClose: () => void }) {
  const [name, setName] = useState('Stacked scene');
  const [bands, setBands] = useState<string[]>([]);
  const [role, setRole] = useState('');
  const [keep, setKeep] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  React.useEffect(() => {
    if (!group) return;
    const nm = group.dataset_ids.map((id) => names[id] || id);
    const s2 = nm.map((n) => /^(B0?\d{1,2}A?|SCL)$/i.test(n)); const s1 = nm.map((n) => /^(vv|vh)$/i.test(n));
    const mixed = s2.some(Boolean) && s1.some(Boolean);
    const sel = mixed ? s2 : nm.map(() => true);
    const isS1 = !mixed && s1.every(Boolean); const isS2 = s2.filter((x, i) => sel[i]).length >= 3;
    setBands(nm); setKeep(sel); setName(isS1 ? 'Sentinel-1 VV/VH' : isS2 ? 'Sentinel-2 L2A scene' : 'Multiband scene'); setRole(isS1 ? 'sar' : isS2 ? 'optical' : '');
  }, [group]);
  if (!group) return null;
  const roles = project.config.dataset_roles.filter((r) => r.category === 'raster');
  const go = async () => {
    setBusy(true);
    try { await api(`/projects/${project.id}/pipelines/stack`, { method: 'POST', body: { dataset_ids: group.dataset_ids.filter((_, i) => keep[i]), name, band_names: bands.filter((_, i) => keep[i]), role: role || null } }); toast('success', 'Stacking started', 'The new scene appears in the inventory when the job finishes.'); refreshProject(project.id); onClose(); }
    catch (e) { toastError(e, 'Could not start stacking'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title="Stack bands into one scene" description="Writes a new multiband GeoTIFF (DEFLATE, tiled) with these band names and the scale factors read from the files. The single-band files are not changed."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={keep.filter(Boolean).length < 2} onClick={go}><LuSquareStack className="h-4 w-4" />Stack {keep.filter(Boolean).length} bands</Button></>}>
      <div className="space-y-3">
        <Field label="Scene name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Assign to role" hint="Optional"><Select className="w-full min-w-0" value={role} onChange={(e) => setRole(e.target.value)}><option value="">None</option>{roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></Field>
        <div><div className="mb-1 text-[13px] font-medium text-fg-2">Band order and names</div>
          <div className="grid grid-cols-3 gap-1.5">{bands.map((b, i) => <div key={i} className={cn('flex items-center gap-1.5 rounded-lg px-2 py-1 ring-1 ring-line', keep[i] ? 'bg-surface-2' : 'opacity-50')}><input type="checkbox" checked={!!keep[i]} onChange={(e) => setKeep(keep.map((x, k) => (k === i ? e.target.checked : x)))} aria-label={`Include ${b}`} className="accent-[#203F66]" /><input value={b} onChange={(e) => setBands(bands.map((x, k) => (k === i ? e.target.value : x)))} className="w-full bg-transparent text-[13px] font-medium text-fg outline-none" /></div>)}</div>
          <p className="mt-1.5 text-[12.5px] text-faint">Files on the same grid from different sensors are pre-separated: stack the optical bands first, then the radar pair.</p></div>
      </div>
    </Dialog>
  );
}

function Readiness({ project, items, onOpen }: { project: Project; items: Dataset[]; onOpen: (d: Dataset) => void }) {
  const rd = useReadiness(project.id);
  const r = rd.data;
  const [stack, setStack] = useState<{ dataset_ids: string[] } | null>(null);
  if (!r) return null;
  const assign = async (did: string, role: string) => { try { await api(`/projects/${project.id}/datasets/${did}/role`, { method: 'PUT', body: { role } }); refreshProject(project.id); } catch (e) { toastError(e); } };
  const pending = r.roles.filter((x) => !x.datasets.length).map((x) => [x.key, (r.suggestions[x.key] || [])[0]] as const).filter(([, s]) => s);
  const applyAll = async () => { for (const [k, s] of pending) { try { await api(`/projects/${project.id}/datasets/${s!.dataset_id}/role`, { method: 'PUT', body: { role: k } }); } catch (e) { toastError(e); } } refreshProject(project.id); toast('success', 'Suggested roles assigned', 'Review them below; you can change any of them.'); };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={LuListChecks} tone={r.stats.required_met === r.stats.required_total ? 'success' : 'warning'} label="Required roles validated" value={`${r.stats.required_met}/${r.stats.required_total}`} />
        <Stat icon={LuCircleCheck} tone="success" label="Validated datasets" value={r.stats.ready} hint={`${r.stats.failed} invalid`} />
        <Stat icon={LuGitBranch} tone="blue" label="Derived datasets" value={r.stats.derived} hint="Produced by jobs, with lineage" />
        <Stat icon={LuTriangleAlert} tone={r.stats.synthetic ? 'warning' : 'muted'} label="Synthetic datasets" value={r.stats.synthetic} hint="Labelled wherever they are used" />
      </div>
      {r.scene_groups.map((g, i) => (
        <div key={i} className="flex flex-wrap items-center gap-4 rounded-2xl border border-cyan/25 bg-[linear-gradient(100deg,var(--fv-accent-soft),transparent)] p-4">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan/15 text-cyan"><LuSquareStack className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><div className="text-[14.5px] font-semibold text-fg">{g.dataset_ids.length} single-band rasters share one {g.width}×{g.height} grid</div><div className="truncate text-[13px] text-muted">{g.names.join(' · ')}</div></div>
          <Button variant="primary" onClick={() => setStack(g)}>Stack into one scene</Button>
        </div>))}
      <Panel title="Dataset roles" subtitle="What this project's workflow needs. Readiness is computed by the server from validated datasets. Suggestions come from band names, columns and attributes read from the files." icon={LuListChecks} bodyClass="p-0"
        actions={pending.length > 0 && <Button variant="primary" size="sm" onClick={applyAll}>Apply {pending.length} suggestion{pending.length > 1 ? 's' : ''}</Button>}>
        <table className="w-full text-[13.5px]">
          <thead><tr className="border-b border-line text-left text-[12px] uppercase tracking-[.08em] text-muted"><th className="px-5 py-2.5 font-semibold">Role</th><th className="px-3 font-semibold">Status</th><th className="px-3 font-semibold">Assigned</th><th className="px-5 font-semibold">Suggestion</th></tr></thead>
          <tbody>{r.roles.map((x) => {
            const sug = (r.suggestions[x.key] || []).find((s) => !x.datasets.includes(s.dataset_id));
            return (
              <tr key={x.key} className="border-b border-line/70 last:border-0">
                <td className="px-5 py-3"><div className="font-medium text-fg">{x.label}</div><div className="text-[12.5px] text-muted">{x.hint}</div></td>
                <td className="px-3"><div className="flex flex-wrap gap-1">{x.status === 'validated' ? <Chip tone="success" icon={LuCircleCheck}>Validated</Chip> : x.status === 'invalid' ? <Chip tone="critical" icon={LuCircleX}>Invalid</Chip> : <Chip tone={x.required ? 'warning' : 'muted'} icon={LuClock}>Missing</Chip>}{x.required ? <Chip tone="navy">Required</Chip> : <Chip>Optional</Chip>}{x.synthetic && <Chip tone="warning">Synthetic</Chip>}</div></td>
                <td className="px-3">{x.datasets.length ? x.datasets.map((id) => <button key={id} onClick={() => { const d = items.find((y) => y.id === id); d && onOpen(d); }} className="block text-left font-medium text-indigo hover:underline">{r.names[id]}</button>) : <span className="text-faint">—</span>}</td>
                <td className="px-5">{sug ? <Button size="sm" onClick={() => assign(sug.dataset_id, x.key)}>Assign {r.names[sug.dataset_id]}</Button> : <span className="text-[12.5px] text-faint">—</span>}</td>
              </tr>);
          })}</tbody>
        </table>
      </Panel>
      {!!r.warnings.length && <Panel title="Validation notes" icon={LuTriangleAlert} bodyClass="p-2">{r.warnings.map((w, i) => (
        <div key={i} className="flex items-start gap-2 rounded-lg px-3 py-2 text-[13.5px]">{w.level === 'error' ? <LuCircleX className="mt-0.5 h-4 w-4 shrink-0 text-critical" /> : w.level === 'warning' ? <LuTriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> : <LuInfo className="mt-0.5 h-4 w-4 shrink-0 text-cyan" />}<span className="text-fg-2">{w.msg}</span></div>))}</Panel>}
      <StackDialog project={project} group={stack} names={r.names} onClose={() => setStack(null)} />
    </div>
  );
}

export default function DataPage() {
  const { w, project } = useActiveProject();
  const { query } = useLocation();
  const tab = (query.get('tab') as 'inventory' | 'readiness') || 'inventory';
  const ds = useDatasets(w?.id || null);
  const up = useUploader(w?.id || '');
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [stat, setStat] = useState(''); const [sort, setSort] = useState<'new' | 'name' | 'size'>('new');
  const [open, setOpen] = useState<Dataset | null>(null);
  const [showUp, setShowUp] = useState(false);
  const items = ds.data?.items || [];
  const rows = useMemo(() => {
    let r = items.filter((d) => (!cat || d.category === cat) && (!stat || (stat === 'synthetic' ? d.synthetic : stat === 'derived' ? d.origin === 'derived' : d.status === stat)) && (!q || `${d.name} ${d.filename} ${d.kind_label} ${d.role}`.toLowerCase().includes(q.toLowerCase())));
    r = [...r].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size_bytes - a.size_bytes : b.created_at.localeCompare(a.created_at));
    return r;
  }, [items, q, cat, stat, sort]);
  if (!w || !project) return <Empty icon={LuDatabase} title="Select a project" action={<Button variant="primary" onClick={() => navigate('/projects')}>Choose a project</Button>}>Data is managed per project.</Empty>;
  const canEdit = w.can_edit_map;
  const live = items.find((d) => d.id === open?.id) || open;
  return (
    <>
      <PageTitle icon={LuDatabase} title="Data" description="Upload, inspect and assign every dataset of this project." />
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (canEdit && e.dataTransfer.files.length) up.add(e.dataTransfer.files); }}
        className={cn('fv-drop mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition', over ? 'fv-drop-over border-indigo bg-[var(--fv-accent-soft)]' : 'border-line-strong bg-surface')}>
        <span className={cn('grid h-9 w-9 place-items-center rounded-lg bg-[var(--fv-accent-soft)] text-indigo transition', over && 'scale-110 bg-indigo text-white')}><LuCloudUpload className="h-5 w-5" /></span>
        <div className="flex min-w-0 flex-1 items-center gap-2"><span className="text-[14px] font-semibold text-fg">{over ? 'Release to upload' : 'Drop files or scene folders'}</span>
          <span className="hidden items-center gap-1 text-faint sm:flex">{[LuLayers, LuShapes, LuTable, LuCamera].map((I, i) => <I key={i} className="h-3.5 w-3.5" />)}</span>
          <InfoTip text="GeoTIFF / COG · GeoJSON · GeoPackage · Shapefile (.zip) · CSV · XLSX · geotagged photos. Several files upload in parallel; each is inspected on the server." /></div>
        <Button variant="primary" disabled={!canEdit} onClick={() => input.current?.click()}><LuUpload className="h-4 w-4" />Browse</Button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { if (e.target.files?.length) up.add(e.target.files); e.target.value = ''; }} />
        {!!up.items.length && !up.busy && !showUp && <div className="flex w-full items-center gap-3 rounded-xl bg-surface-2 px-3 py-2 text-[13.5px] ring-1 ring-line"><LuCircleCheck className="h-4 w-4 text-success" /><span className="flex-1 text-fg-2">{up.items.filter((x) => x.dataset?.status === 'ready').length} file(s) uploaded and validated{up.items.some((x) => x.status === 'error' || x.dataset?.status === 'failed') ? ` · ${up.items.filter((x) => x.status === 'error' || x.dataset?.status === 'failed').length} could not be read` : ''}</span><button onClick={() => setShowUp(true)} className="font-medium text-indigo hover:underline">Details</button><button onClick={up.clearDone} className="font-medium text-muted hover:underline">Clear</button></div>}
        {!!up.items.length && (up.busy || showUp) && <div className="grid w-full gap-1.5 sm:grid-cols-2 xl:grid-cols-3">{up.items.map((it) => {
          const pct = it.total ? Math.round((it.sent / it.total) * 100) : 0;
          const failed = it.status === 'error' || it.dataset?.status === 'failed';
          return (<div key={it.key} className="rounded-xl bg-surface-2 px-3 py-2 ring-1 ring-line">
            <div className="flex items-center gap-2 text-[13px]"><span className="min-w-0 flex-1 truncate font-medium text-fg">{it.file.name}</span>{(it.status === 'done' || it.status === 'error') && <button onClick={() => up.dismiss(it.key)} aria-label="Dismiss"><LuX className="h-3.5 w-3.5 text-faint" /></button>}</div>
            <Progress className="mt-1.5" value={it.status === 'done' || it.status === 'error' || it.status === 'inspecting' ? 100 : pct} tone={failed ? 'critical' : it.status === 'done' ? 'success' : 'navy'} live={it.status === 'inspecting'} />
            <div className={cn('mt-1 truncate text-[12px]', failed ? 'text-critical' : 'text-muted')}>{it.status === 'uploading' ? `Uploading ${pct}%` : it.status === 'inspecting' ? 'Inspecting on the server…' : it.status === 'queued' ? 'Waiting…' : failed ? (it.error || it.dataset?.error) : it.dataset?.kind_label}</div>
          </div>); })}</div>}
      </div>
      <Tabs value={tab} onChange={(v) => setQuery({ tab: v === 'inventory' ? null : v })} className="mb-4" items={[{ value: 'inventory', label: 'Inventory', count: items.length }, { value: 'readiness', label: 'Readiness & quality' }]} />
      {tab === 'readiness' ? <Readiness project={project} items={items} onOpen={setOpen} /> : (
        <Panel bodyClass="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
            <div className="relative min-w-[220px] flex-1"><LuSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, type or role" className="pl-8" /></div>
            <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-[140px]"><option value="">All types</option><option value="raster">Raster</option><option value="vector">Vector</option><option value="table">Tabular</option><option value="evidence">Images</option></Select>
            <Select value={stat} onChange={(e) => setStat(e.target.value)} className="w-[150px]"><option value="">Any status</option><option value="ready">Validated</option><option value="failed">Invalid</option><option value="derived">Derived</option><option value="synthetic">Synthetic</option></Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as any)} className="w-[140px]" aria-label="Sort"><option value="new">Newest first</option><option value="name">Name</option><option value="size">Largest first</option></Select>
          </div>
          {!rows.length ? <Empty icon={LuDatabase} title={items.length ? 'No dataset matches' : 'No data yet'}>{items.length ? 'Change the filters.' : 'Upload Sentinel-2 bands, Sentinel-1 VV/VH, parcels, DCS records, field observations and weather data.'}</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-[13.5px]">
                <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-[.08em] text-muted">
                  {['', 'Dataset', 'Role', 'Source', 'Coverage', 'Size', 'Added'].map((h, i) => <th key={i} className={cn('px-3 py-2 font-semibold', i === 0 && 'w-8 pl-4 pr-0')}>{h}</th>)}</tr></thead>
                <tbody>{rows.map((d) => { const I = dsIcon(d) || LuFileQuestion; return (
                  <tr key={d.id} onClick={() => setOpen(d)} className="cursor-pointer border-b border-line/70 transition last:border-0 hover:bg-surface-2">
                    <td className="w-8 pl-4 pr-0">{d.status === 'ready' ? <span data-tt="Validated on the server"><LuCircleCheck className="h-4 w-4 text-success" /></span> : d.status === 'failed' ? <span data-tt={d.error || 'Invalid'}><LuCircleX className="h-4 w-4 text-critical" /></span> : <LuLoader className="h-4 w-4 animate-spin text-muted" />}</td>
                    <td className="py-2 pl-3 pr-3"><div className="flex items-center gap-2.5">
                      {d.has_preview ? <img src={`/api/v1/datasets/${d.id}/preview.png?v=${encodeURIComponent(d.updated_at)}`} alt="" className="h-8 w-8 shrink-0 rounded-md bg-surface-2 object-cover ring-1 ring-line" /> : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--fv-accent-soft)] text-indigo"><I className="h-4 w-4" /></span>}
                      <div className="min-w-0"><div className="max-w-[280px] truncate font-semibold text-fg">{d.name}</div><div className="max-w-[280px] truncate text-[12px] text-muted">{d.kind_label || d.category_label}</div></div></div></td>
                    <td className="px-3" onClick={(e) => e.stopPropagation()}><RoleSelect d={d} project={project} /></td>
                    <td className="px-3"><OriginChip d={d} /></td>
                    <td className="px-3 text-fg-2"><div className="whitespace-nowrap">{coverage(d)}</div><div className="text-[12px] text-faint">{d.meta.crs ? `EPSG:${d.meta.crs.epsg || '—'}` : d.category === 'table' && d.meta.coordinate_columns ? 'WGS 84 points' : '—'}</div></td>
                    <td className="px-3 text-fg-2"><div className="whitespace-nowrap">{sizeOf(d)}</div><div className="text-[12px] text-faint">{d.category === 'raster' ? fmtRes(d) : fmtBytes(d.size_bytes)}</div></td>
                    <td className="whitespace-nowrap px-3 text-muted">{timeAgo(d.created_at)}</td>
                  </tr>); })}</tbody>
              </table>
            </div>)}
        </Panel>)}
      <DatasetDrawer d={live} project={project} all={items} onClose={() => setOpen(null)} />
    </>
  );
}
