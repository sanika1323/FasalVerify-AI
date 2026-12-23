import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuPlus, LuSearch, LuFolderKanban, LuCircleCheck, LuFilePen, LuArchive, LuEllipsisVertical, LuPencil, LuCopy, LuArchiveRestore, LuTrash2,
  LuArrowRight, LuMapPin, LuCalendarDays, LuLayers, LuDatabase, LuUsers, LuClock, LuGlobe, LuSparkles, LuHistory, LuRefreshCw, LuX,
  LuArrowUpDown, LuMap, LuSatellite, LuChevronRight,
} from 'react-icons/lu';
import { api, cn, invalidate, navigate, timeAgo, useQuery } from '../lib/core';
import { app } from '../lib/app';
import { Button, Dialog, ErrorState, Field, Input, MenuItem, MenuSep, Popover, Select, Skeleton, Spinner, confirmDialog, toast, toastError } from '../components/ui';
import { getArea, setActive, refreshWorkspaces, type Area, type Workspace } from '../earth/data';

type ListRes = { items: Workspace[]; counts: { total: number; active: number; draft: number; archived: number } };
type Activity = { ts: string; action: string; workspace_id: string; workspace_name?: string; actor_name?: string; detail: any };

const LIST_KEY = 'hub:workspaces';
const loadAll = () => api<ListRes>('/workspaces?status=all');
const useWorkspaces = () => useQuery<ListRes>(LIST_KEY, loadAll, { staleMs: 5000 });
const refresh = () => { invalidate('hub:'); refreshWorkspaces().catch(() => {}); };

export const SEASON_OPTIONS = [
  { value: 'kharif', label: 'Kharif' }, { value: 'rabi', label: 'Rabi' }, { value: 'zaid', label: 'Zaid' }, { value: 'annual', label: 'All Seasons' },
] as const;
const seasonName = (w: Workspace) => (w.season_kind === 'annual' ? 'All Seasons' : w.season_label?.replace(' / Summer', '')) || null;

// ------------------------------------------------------------------ small pieces
function useCountUp(target: number | undefined, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (target === undefined) return;
    if (document.documentElement.hasAttribute('data-reduced-motion')) { setV(target); return; }
    let raf = 0; const t0 = performance.now(); const from = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

const spotlight = (e: React.MouseEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
};

const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  active: { label: 'Active', cls: 'bg-success/12 text-success ring-success/25', dot: 'bg-success' },
  draft: { label: 'Draft', cls: 'bg-warning/15 text-warning-fg ring-warning/30', dot: 'bg-warning' },
  archived: { label: 'Archived', cls: 'bg-slate/12 text-muted ring-line-strong', dot: 'bg-slate' },
};
function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] || STATUS.active;
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', s.cls)}><span className={cn('h-1.5 w-1.5 rounded-full', s.dot, status === 'active' && 'animate-pulse-soft')} />{s.label}</span>;
}

/** Draws the real boundaries of a workspace's areas (from OpenStreetMap, cached on the server). Nothing is drawn for areas without a boundary. */
function Silhouette({ areas, className }: { areas: Area[]; className?: string }) {
  const [geoms, setGeoms] = useState<any[] | null>(null);
  const key = areas.map((a) => a.id).join(',');
  useEffect(() => {
    let live = true;
    const withB = areas.filter((a) => a.has_boundary).slice(0, 6);
    if (!withB.length) { setGeoms([]); return; }
    Promise.all(withB.map((a) => getArea(a.id).then((x: any) => x.geometry).catch(() => null))).then((g) => live && setGeoms(g.filter(Boolean)));
    return () => { live = false; };
  }, [key]);
  const paths = useMemo(() => {
    if (!geoms?.length) return null;
    const rings: number[][][] = [];
    for (const g of geoms) {
      if (g.type === 'Polygon') rings.push(...g.coordinates);
      else if (g.type === 'MultiPolygon') for (const p of g.coordinates) rings.push(...p);
    }
    if (!rings.length) return null;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    const w = (x1 - x0) * k || 1e-6, h = y1 - y0 || 1e-6;
    const s = 100 / Math.max(w, h);
    const ox = (100 - w * s) / 2, oy = (100 - h * s) / 2;
    return rings.map((r) => r.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + (x - x0) * k * s).toFixed(2)},${(oy + (y1 - y) * s).toFixed(2)}`).join('') + 'Z');
  }, [geoms]);
  if (geoms === null) return <div className={cn('grid place-items-center', className)}><Spinner className="h-4 w-4 text-faint" /></div>;
  if (!paths) return <div className={cn('grid place-items-center', className)}><LuMapPin className="h-7 w-7 text-indigo/40" /></div>;
  return (
    <svg viewBox="-4 -4 108 108" className={className} aria-hidden>
      <defs><linearGradient id="fvsil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--fv-primary)" /><stop offset="1" stopColor="var(--fv-cyan)" /></linearGradient></defs>
      {paths.map((d, i) => <path key={i} d={d} fill="url(#fvsil)" fillOpacity=".14" stroke="url(#fvsil)" strokeWidth="1.3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" pathLength={1} className="fv-draw" />)}
    </svg>
  );
}

// ------------------------------------------------------------------ create / edit
type Basics = { name: string; description: string; season_kind: string; season_year: string; scope_mode: 'single' | 'multi' };
const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: 7 }, (_, i) => String(thisYear + 1 - i));

function BasicsForm({ v, set, errors, showScope = true }: { v: Basics; set: (p: Partial<Basics>) => void; errors: Record<string, string>; showScope?: boolean }) {
  return (
    <div className="space-y-4">
      <Field label={<>Workspace name <span className="text-critical">*</span></>} htmlFor="ws-name" error={errors.name} hint="For example: Kharif 2026 · Vidarbha pilot">
        <Input id="ws-name" value={v.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} invalid={!!errors.name} placeholder="Name your workspace" autoComplete="off" />
      </Field>
      <Field label="Description" htmlFor="ws-desc" error={errors.description}>
        <textarea id="ws-desc" value={v.description} maxLength={600} rows={3} onChange={(e) => set({ description: e.target.value })} placeholder="What will this workspace be used for? (optional)"
          className="w-full resize-none rounded-md bg-surface px-3 py-2 text-[13px] outline-none ring-1 ring-line transition placeholder:text-faint focus:ring-2 focus:ring-indigo/60" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Season" htmlFor="ws-season">
          <Select id="ws-season" value={v.season_kind} onChange={(e) => set({ season_kind: e.target.value })}>
            <option value="">Not set</option>{SEASON_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Year" htmlFor="ws-year">
          <Select id="ws-year" value={v.season_year} onChange={(e) => set({ season_year: e.target.value })}><option value="">Not set</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</Select>
        </Field>
      </div>
      {showScope && <div>
        <div className="mb-1.5 text-[12px] font-medium text-fg-2">Workspace type</div>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Workspace type">
          {([['single', 'Single region', 'One administrative area, such as a district', LuMapPin], ['multi', 'Multi region', 'Several areas, such as a group of districts', LuLayers]] as const).map(([val, l, d, I]) => (
            <button type="button" key={val} role="radio" aria-checked={v.scope_mode === val} onClick={() => set({ scope_mode: val })}
              className={cn('flex items-start gap-3 rounded-xl p-3 text-left transition', v.scope_mode === val ? 'bg-indigo/[0.07] ring-2 ring-indigo' : 'ring-1 ring-line hover:ring-indigo/40')}>
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', v.scope_mode === val ? 'bg-indigo text-white' : 'bg-surface-2 text-muted')}><I className="h-4 w-4" /></span>
              <span><span className="block text-[13px] font-semibold text-fg">{l}</span><span className="block text-[11.5px] text-muted">{d}</span></span>
            </button>))}
        </div>
      </div>}
    </div>
  );
}

const fieldErrors = (e: any): Record<string, string> => Object.fromEntries(((e?.details as any[]) || []).filter((d) => d?.field).map((d) => [d.field, d.message]));

export function CreateWorkspaceDialog({ open, onClose, initialAreaId }: { open: boolean; onClose: () => void; initialAreaId?: string }) {
  const blank: Basics = { name: '', description: '', season_kind: '', season_year: String(thisYear), scope_mode: 'single' };
  const [v, setV] = useState<Basics>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<null | 'draft' | 'continue'>(null);
  useEffect(() => { if (open) { setV(blank); setErrors({}); setBusy(null); } }, [open]);
  const set = (p: Partial<Basics>) => { setV((x) => ({ ...x, ...p })); if (p.name !== undefined) setErrors((e) => ({ ...e, name: '' })); };
  async function save(kind: 'draft' | 'continue') {
    if (busy) return;                                      // no duplicate submissions
    if (v.name.trim().length < 2) { setErrors({ name: 'Enter a name of at least 2 characters.' }); return; }
    setBusy(kind);
    try {
      const w = await api<Workspace>('/workspaces', { method: 'POST', body: {
        name: v.name.trim(), description: v.description.trim() || null, scope_mode: v.scope_mode, draft: true, area_ids: [],
        season_kind: v.season_kind || null, season_year: v.season_year ? Number(v.season_year) : null,
      } });
      refresh();
      onClose();
      if (kind === 'draft') toast('success', 'Saved as draft', `“${w.name}” is in My Workspaces. Choose its geography whenever you're ready.`);
      else navigate(`/earth?setup=${encodeURIComponent(w.id)}${initialAreaId ? `&area=${encodeURIComponent(initialAreaId)}` : ''}`);
    } catch (e: any) {
      const fe = fieldErrors(e);
      if (Object.keys(fe).length) setErrors(fe); else toastError(e, 'Could not create the workspace');
      setBusy(null);
    }
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} size="lg" title={<span className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-indigo to-cyan text-white"><LuSparkles className="h-4 w-4" /></span>Create workspace</span>}
      description="Step 1 of 2 · Basic information. You'll choose the geography on the globe next."
      footer={<div className="flex w-full flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onClose} disabled={!!busy}>Cancel</Button>
        <div className="flex-1" />
        <Button variant="outline" onClick={() => save('draft')} loading={busy === 'draft'} disabled={!!busy}><LuFilePen className="h-4 w-4" />Save as draft</Button>
        <button onClick={() => save('continue')} disabled={!!busy} className="fv-btn-glow inline-flex h-9 items-center gap-2 overflow-hidden rounded-md px-4 text-[13px] font-semibold text-white transition">
          {busy === 'continue' ? <Spinner className="h-4 w-4" /> : null}Continue to geography<LuArrowRight className="h-4 w-4" /></button>
      </div>}>
      <div className="mb-5 flex items-center gap-2 text-[12px]">
        <span className="flex items-center gap-1.5 font-semibold text-indigo"><span className="grid h-5 w-5 place-items-center rounded-full bg-indigo text-[10.5px] text-white">1</span>Basic information</span>
        <span className="h-px w-10 bg-line" />
        <span className="flex items-center gap-1.5 text-muted"><span className="grid h-5 w-5 place-items-center rounded-full bg-surface-2 text-[10.5px] ring-1 ring-line">2</span>Geography</span>
      </div>
      <BasicsForm v={v} set={set} errors={errors} />
    </Dialog>
  );
}

function EditWorkspaceDialog({ w, onClose }: { w: Workspace | null; onClose: () => void }) {
  const [v, setV] = useState<Basics | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (w) { setV({ name: w.name, description: w.description || '', season_kind: w.season_kind && w.season_kind !== 'custom' ? w.season_kind : '', season_year: w.season_year ? String(w.season_year) : '', scope_mode: w.scope_mode }); setErrors({}); } }, [w?.id]);
  if (!w || !v) return null;
  const custom = w.season_kind === 'custom';
  async function save() {
    if (busy || !v || !w) return;
    if (v.name.trim().length < 2) { setErrors({ name: 'Enter a name of at least 2 characters.' }); return; }
    setBusy(true);
    try {
      await api(`/workspaces/${w.id}`, { method: 'PATCH', body: { name: v.name.trim(), description: v.description.trim() || null,
        ...(custom ? {} : { season_kind: v.season_kind || null }), season_year: v.season_year ? Number(v.season_year) : null } });
      refresh(); toast('success', 'Workspace updated'); onClose();
    } catch (e: any) { const fe = fieldErrors(e); if (Object.keys(fe).length) setErrors(fe); else toastError(e, 'Could not save changes'); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={() => !busy && onClose()} title="Edit workspace" description={custom ? 'This workspace uses a custom monitoring period, which you can change in the Earth Explorer.' : undefined}
      footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} loading={busy}>Save changes</Button></>}>
      <BasicsForm v={v} set={(p) => setV((x) => x && ({ ...x, ...p }))} errors={errors} showScope={false} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ card
function WorkspaceCard({ w, onEdit }: { w: Workspace; onEdit: (w: Workspace) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const cov = w.coverage || { countries: [], states: [], districts: [], areas: [] };
  const place = [cov.states.join(', '), cov.countries.join(', ')].filter(Boolean).join(' · ');
  const districtLine = cov.districts.length ? cov.districts.join(', ') : cov.areas.filter((a) => !cov.states.includes(a) && !cov.countries.includes(a)).join(', ');
  const season = [seasonName(w), w.season_year].filter(Boolean).join(' ');
  async function act(kind: string, fn: () => Promise<any>, done: string) {
    setBusy(kind);
    try { await fn(); refresh(); toast('success', done); } catch (e) { toastError(e); } finally { setBusy(null); }
  }
  const open = () => {
    if (w.status === 'draft') navigate(`/earth?setup=${encodeURIComponent(w.id)}`);
    else { setActive(w.id); navigate('/map'); }
  };
  const canDelete = w.is_owner && (w.status === 'draft' || w.status === 'archived');
  return (
    <article onMouseMove={spotlight} className={cn('fv-spot fv-lift group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] hover:border-indigo/30', w.status === 'archived' && 'opacity-80')}>
      <div className="relative h-[116px] overflow-hidden border-b border-line bg-[linear-gradient(135deg,color-mix(in_oklab,var(--fv-primary)_6%,var(--color-surface)),color-mix(in_oklab,var(--fv-cyan)_8%,var(--color-surface)))]">
        <div className="absolute inset-0 opacity-60 [background-image:radial-gradient(var(--fv-grid-dot)_1px,transparent_1px)] [background-size:14px_14px]" />
        <Silhouette areas={w.geographies} className="absolute right-14 top-1/2 h-[88px] w-[88px] -translate-y-1/2 transition-transform duration-500 group-hover:scale-110 group-hover:rotate-[-3deg]" />
        <div className="absolute left-4 top-3.5"><StatusChip status={w.status} /></div>
        {w.status === 'draft' && <div className="absolute bottom-3 left-4 flex items-center gap-1.5 text-[11.5px] font-medium text-warning-fg"><LuMap className="h-3.5 w-3.5" />Geography not chosen yet</div>}
        {w.status !== 'draft' && <div className="absolute bottom-3 left-4 max-w-[60%] truncate text-[11.5px] font-medium text-muted"><LuGlobe className="mr-1 inline h-3.5 w-3.5 text-indigo" />{place || 'Location details unavailable'}</div>}
        <Popover className="w-52" trigger={({ toggle, ref }) => (
          <button ref={ref} onClick={toggle} aria-label={`Actions for ${w.name}`} className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full bg-surface/80 text-muted shadow-[var(--shadow-card)] backdrop-blur transition hover:text-fg">
            {busy ? <Spinner className="h-4 w-4" /> : <LuEllipsisVertical className="h-4 w-4" />}</button>)}>
          {(close) => <>
            <MenuItem icon={LuPencil} disabled={!w.can_manage} onClick={() => { close(); onEdit(w); }}>Edit details</MenuItem>
            <MenuItem icon={LuCopy} disabled={!w.can_edit_map || !!busy} onClick={() => { close(); act('dup', () => api(`/workspaces/${w.id}/duplicate`, { method: 'POST' }), `Copied “${w.name}”`); }}>Duplicate</MenuItem>
            {w.status === 'archived'
              ? <MenuItem icon={LuArchiveRestore} disabled={!w.can_manage || !!busy} onClick={() => { close(); act('restore', () => api(`/workspaces/${w.id}/restore`, { method: 'POST' }), 'Workspace restored'); }}>Restore</MenuItem>
              : <MenuItem icon={LuArchive} disabled={!w.can_manage || !!busy} onClick={async () => { close(); if (await confirmDialog(`Archive “${w.name}”?`, 'It becomes read-only and leaves your active list. You can restore it at any time.', 'Archive')) act('archive', () => api(`/workspaces/${w.id}/archive`, { method: 'POST' }), 'Workspace archived'); }}>Archive</MenuItem>}
            <MenuSep />
            <MenuItem icon={LuTrash2} danger disabled={!canDelete || !!busy} onClick={async () => { close(); if (await confirmDialog(`Delete “${w.name}” permanently?`, 'Its settings, areas and member list are removed. The audit trail keeps a record of the deletion. This cannot be undone.', 'Delete', true)) act('delete', () => api(`/workspaces/${w.id}`, { method: 'DELETE' }), 'Workspace deleted'); }}>Delete</MenuItem>
            {!canDelete && <div className="px-2 pb-1 pt-0.5 text-[10.5px] leading-snug text-faint">{w.is_owner ? 'Archive the workspace before deleting it.' : 'Only the owner can delete a workspace.'}</div>}
          </>}
        </Popover>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="truncate text-[15.5px] font-semibold tracking-[-0.01em] text-fg" title={w.name}>{w.name}</h3>
        <p className="mt-1 line-clamp-2 min-h-[36px] text-[12.5px] leading-[18px] text-muted">{w.description || 'No description.'}</p>
        <dl className="mt-3 space-y-1.5 text-[12px]">
          <div className="flex items-center gap-2"><dt className="sr-only">Coverage</dt><LuMapPin className="h-3.5 w-3.5 shrink-0 text-cyan" /><dd className="truncate text-fg-2" title={districtLine}>{districtLine || (w.status === 'draft' ? '—' : place || '—')}</dd></div>
          <div className="flex items-center gap-2"><dt className="sr-only">Season</dt><LuCalendarDays className="h-3.5 w-3.5 shrink-0 text-violet" /><dd className="text-fg-2">{season || 'Season not set'}<span className="text-faint"> · {w.scope_mode === 'multi' ? 'Multi region' : 'Single region'}</span></dd></div>
        </dl>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {([['Zones', w.zone_count ?? 0, LuLayers], ['Datasets', w.dataset_count ?? 0, LuDatabase], ['Members', w.member_count, LuUsers]] as const).map(([l, n, I]) => (
            <div key={l} className="rounded-lg bg-surface-2 px-2 py-1.5 ring-1 ring-line"><div className="flex items-center gap-1 text-[10.5px] text-muted"><I className="h-3 w-3" />{l}</div><div className="text-[14px] font-semibold tabular-nums text-fg">{n}</div></div>))}
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
          <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-[11.5px] text-faint" title={`Last updated ${new Date(w.updated_at).toLocaleString()}`}><LuClock className="h-3 w-3 shrink-0" />{timeAgo(w.updated_at)}</span>
          {w.status === 'archived'
            ? <Button size="sm" variant="outline" disabled={!w.can_manage || !!busy} onClick={() => act('restore', () => api(`/workspaces/${w.id}/restore`, { method: 'POST' }), 'Workspace restored')}><LuArchiveRestore className="h-3.5 w-3.5" />Restore</Button>
            : <button onClick={open} className="group/btn inline-flex h-8 items-center gap-1.5 rounded-full bg-indigo/10 px-3.5 text-[12.5px] font-semibold text-indigo transition hover:bg-indigo hover:text-white">
              {w.status === 'draft' ? 'Continue setup' : 'Open Workspace'}<LuArrowRight className="h-3.5 w-3.5 transition-transform group-hover/btn:translate-x-0.5" /></button>}
        </div>
      </div>
    </article>
  );
}

// ------------------------------------------------------------------ browser (search, filter, sort, grid)
function WorkspaceBrowser({ data, limit, onCreate }: { data: ListRes; limit?: number; onCreate: () => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'draft' | 'archived'>(limit ? 'all' : 'all');
  const [state, setState] = useState('');
  const [season, setSeason] = useState('');
  const [sort, setSort] = useState<'recent' | 'az'>('recent');
  const [edit, setEdit] = useState<Workspace | null>(null);
  const states = useMemo(() => Array.from(new Set(data.items.flatMap((w) => w.coverage?.states || []))).sort(), [data]);
  const items = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let r = data.items.filter((w) => (status === 'all' ? w.status !== 'archived' || !limit : w.status === status)
      && (!ql || w.name.toLowerCase().includes(ql) || (w.description || '').toLowerCase().includes(ql))
      && (!state || (w.coverage?.states || []).includes(state)) && (!season || w.season_kind === season));
    r = [...r].sort(sort === 'az' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    return r;
  }, [data, q, status, state, season, sort]);
  const shown = limit ? items.slice(0, limit) : items;
  const filtered = !!(q || state || season || status !== 'all');
  const reset = () => { setQ(''); setStatus('all'); setState(''); setSeason(''); };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search workspaces" aria-label="Search workspaces"
            className="h-9 w-full rounded-full border border-line bg-surface pl-9 pr-8 text-[13px] outline-none transition placeholder:text-faint focus:border-indigo/50 focus:ring-4 focus:ring-indigo/10" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-faint hover:text-fg"><LuX className="h-3.5 w-3.5" /></button>}
        </div>
        <div className="flex rounded-full border border-line bg-surface p-0.5" role="tablist" aria-label="Status">
          {([['all', 'All'], ['active', 'Active'], ['draft', 'Draft'], ['archived', 'Archived']] as const).map(([v, l]) => (
            <button key={v} role="tab" aria-selected={status === v} onClick={() => setStatus(v)} className={cn('rounded-full px-3 py-1 text-[12px] font-medium transition', status === v ? 'bg-indigo text-white shadow-[0_6px_14px_-8px_var(--fv-primary)]' : 'text-muted hover:text-fg')}>{l}</button>))}
        </div>
        <select value={state} onChange={(e) => setState(e.target.value)} aria-label="State" className="h-9 rounded-full border border-line bg-surface px-3 text-[12.5px] text-fg-2 outline-none focus:border-indigo/50">
          <option value="">All states</option>{states.map((s) => <option key={s}>{s}</option>)}</select>
        <select value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Season" className="h-9 rounded-full border border-line bg-surface px-3 text-[12.5px] text-fg-2 outline-none focus:border-indigo/50">
          <option value="">All seasons</option>{SEASON_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        <button onClick={() => setSort(sort === 'recent' ? 'az' : 'recent')} className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12.5px] text-fg-2 transition hover:border-indigo/40">
          <LuArrowUpDown className="h-3.5 w-3.5" />{sort === 'recent' ? 'Recently modified' : 'Name A–Z'}</button>
        {filtered && <button onClick={reset} className="text-[12px] font-medium text-indigo hover:underline">Clear filters</button>}
      </div>
      {!shown.length ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center">
          <LuSearch className="mx-auto h-6 w-6 text-faint" />
          <div className="mt-2 text-[14px] font-semibold text-fg">No workspaces match</div>
          <p className="mt-1 text-[12.5px] text-muted">Try a different search or filter.</p>
          <div className="mt-4 flex justify-center gap-2">{filtered && <Button variant="outline" size="sm" onClick={reset}>Clear filters</Button>}<Button size="sm" onClick={onCreate}><LuPlus className="h-3.5 w-3.5" />Create workspace</Button></div>
        </div>
      ) : (
        <div className="fv-stagger grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">{shown.map((w) => <WorkspaceCard key={w.id} w={w} onEdit={setEdit} />)}</div>
      )}
      {limit && items.length > limit && <div className="mt-4 text-center"><Button variant="outline" onClick={() => navigate('/workspaces')}>View all {items.length} workspaces<LuArrowRight className="h-4 w-4" /></Button></div>}
      <EditWorkspaceDialog w={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

// ------------------------------------------------------------------ activity
const ACTION: Record<string, [string, any, string]> = {
  'workspace.created': ['created', LuPlus, 'text-indigo bg-indigo/10'], 'workspace.updated': ['updated', LuPencil, 'text-violet bg-violet/10'],
  'workspace.activated': ['finished setting up', LuCircleCheck, 'text-success bg-success/10'], 'workspace.archived': ['archived', LuArchive, 'text-muted bg-surface-2'],
  'workspace.restored': ['restored', LuArchiveRestore, 'text-success bg-success/10'], 'workspace.deleted': ['deleted', LuTrash2, 'text-critical bg-critical/10'],
  'workspace.duplicated': ['duplicated', LuCopy, 'text-cyan bg-cyan/10'], 'workspace.geography_added': ['added an area to', LuMapPin, 'text-cyan bg-cyan/10'],
  'workspace.geography_removed': ['removed an area from', LuMapPin, 'text-muted bg-surface-2'], 'workspace.member_added': ['added a member to', LuUsers, 'text-indigo bg-indigo/10'],
  'workspace.member_removed': ['removed a member from', LuUsers, 'text-muted bg-surface-2'], 'workspace.member_role_changed': ['changed a role in', LuUsers, 'text-violet bg-violet/10'],
};

function RecentActivity() {
  const q = useQuery<{ items: Activity[] }>('hub:activity', () => api('/activity/workspaces?limit=12'), { staleMs: 5000 });
  const me = app.use((s) => s.user?.email);
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]" aria-labelledby="act-h">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="act-h" className="flex items-center gap-2 text-[14.5px] font-semibold text-fg"><LuHistory className="h-4 w-4 text-indigo" />Recent activity</h2>
        <button onClick={() => q.refetch()} aria-label="Refresh activity" className="rounded-full p-1.5 text-faint transition hover:bg-surface-2 hover:text-fg"><LuRefreshCw className={cn('h-3.5 w-3.5', q.fetching && 'animate-spin')} /></button>
      </div>
      {q.loading ? <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="flex gap-3"><Skeleton className="h-8 w-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-4/5" /><Skeleton className="h-2.5 w-1/3" /></div></div>)}</div>
        : q.error ? <ErrorState compact error={q.error as any} onRetry={q.refetch} />
        : !q.data?.items.length ? <div className="py-8 text-center"><LuHistory className="mx-auto h-6 w-6 text-faint" /><div className="mt-2 text-[13px] font-medium text-fg">No activity yet</div><p className="mt-0.5 text-[12px] text-muted">Changes to your workspaces will appear here.</p></div>
        : <ol className="relative space-y-0.5 before:absolute before:bottom-3 before:left-[15px] before:top-3 before:w-px before:bg-line">
          {q.data.items.map((a, i) => {
            const [verb, I, tone] = ACTION[a.action] || [a.action.replace('workspace.', '').replace(/_/g, ' '), LuClock, 'text-muted bg-surface-2'];
            const who = (a as any).actor_email?.toLowerCase() === me?.toLowerCase() ? 'You' : a.actor_name || 'Someone';
            const name = a.workspace_name || a.detail?.name || 'a workspace';
            const linkable = !!a.workspace_name && a.action !== 'workspace.deleted';
            return (
              <li key={i} className="relative flex gap-3 rounded-lg p-1.5 transition hover:bg-surface-2">
                <span className={cn('relative grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full ring-4 ring-surface', tone)}><I className="h-3.5 w-3.5" /></span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[12.5px] leading-snug text-fg-2"><span className="font-semibold text-fg">{who}</span> {verb}{' '}
                    {linkable ? <button onClick={() => navigate('/workspaces')} className="font-medium text-indigo hover:underline">{name}</button> : <span className="font-medium text-fg">{name}</span>}</p>
                  <p className="mt-0.5 text-[11px] text-faint" title={new Date(a.ts).toLocaleString()}>{timeAgo(a.ts)}</p>
                </div>
              </li>);
          })}
        </ol>}
    </section>
  );
}

// ------------------------------------------------------------------ pages
function StatTile({ label, value, icon: I, tone, hint, i }: { label: string; value?: number; icon: any; tone: string; hint: string; i: number }) {
  const n = useCountUp(value);
  return (
    <div onMouseMove={spotlight} className="fv-spot fv-lift relative overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
      <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-[0.12]" style={{ background: tone }} />
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-medium text-muted">{label}</span>
        <span className="grid h-9 w-9 place-items-center rounded-xl text-white shadow-[0_8px_18px_-10px_currentColor]" style={{ background: tone, color: tone }}><I className="h-[18px] w-[18px] text-white" /></span>
      </div>
      <div className="mt-2 text-[30px] font-bold leading-none tracking-[-0.03em] tabular-nums text-fg">{value === undefined ? <Skeleton className="h-8 w-12" /> : n}</div>
      <div className="mt-1.5 text-[11.5px] text-faint">{hint}</div>
      <div className="absolute inset-x-0 bottom-0 h-[3px] origin-left animate-[fv-bar_1s_cubic-bezier(.2,.8,.2,1)_both]" style={{ background: tone, animationDelay: `${i * 90 + 200}ms` }} />
    </div>
  );
}

function Hero({ name, onCreate }: { name: string; onCreate: () => void }) {
  return (
    <section className="fv-hero relative overflow-hidden rounded-3xl border border-line p-6 shadow-[var(--shadow-card)] sm:p-8">
      <div className="pointer-events-none absolute -right-16 top-1/2 hidden h-[300px] w-[300px] -translate-y-1/2 md:block" aria-hidden>
        <div className="fv-hero-orbit inset-0"><i /></div>
        <div className="fv-hero-orbit inset-[38px] [animation-duration:26s] [animation-direction:reverse]"><i style={{ background: 'var(--fv-violet)', boxShadow: '0 0 14px var(--fv-violet)' }} /></div>
        <div className="absolute inset-[86px] rounded-full bg-[radial-gradient(circle_at_35%_30%,#BFD3EC,#203F66_55%,#142B4A)] shadow-[0_20px_60px_-10px_rgb(31_94_59/.6),inset_-10px_-14px_30px_rgb(0_0_0/.35)]">
          <div className="absolute inset-0 rounded-full opacity-40 [background:repeating-linear-gradient(0deg,transparent_0_9px,rgb(255_255_255/.25)_9px_10px)] [mask:radial-gradient(circle,#000_60%,transparent_72%)]" />
        </div>
        <LuSatellite className="absolute right-[34px] top-[58px] h-6 w-6 text-indigo [animation:fv-float_4s_ease-in-out_infinite]" />
      </div>
      <div className="relative max-w-2xl">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo/10 px-2.5 py-1 text-[11.5px] font-semibold text-indigo"><LuSparkles className="h-3.5 w-3.5" />Workspace Hub</div>
        <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-[-0.025em] text-fg sm:text-[34px]">Welcome back{name ? <>, <span className="fv-grad-text">{name}</span></> : ''}!</h1>
        <p className="mt-2 max-w-xl text-[14.5px] leading-relaxed text-muted">Manage your agricultural intelligence projects and continue exploring your geographical workspaces.</p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <button onClick={onCreate} className="fv-btn-glow inline-flex h-10 items-center gap-2 overflow-hidden rounded-full px-5 text-[13.5px] font-semibold text-white transition"><LuPlus className="h-4 w-4" />Create Workspace</button>
          <button onClick={() => navigate('/map')} className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-surface/80 px-5 text-[13.5px] font-semibold text-fg-2 backdrop-blur transition hover:border-indigo/40 hover:text-indigo"><LuGlobe className="h-4 w-4" />Open GIS workspace</button>
        </div>
      </div>
    </section>
  );
}

function FirstWorkspace({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-dashed border-indigo/30 bg-surface/70 px-6 py-14 text-center backdrop-blur">
      <div className="relative mx-auto grid h-20 w-20 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-indigo/10 [animation-duration:2.6s]" />
        <span className="relative grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-indigo via-[#2D5A8C] to-cyan text-white shadow-[0_18px_40px_-14px_var(--fv-primary)]"><LuGlobe className="h-8 w-8" /></span>
      </div>
      <h2 className="mt-5 text-[22px] font-bold tracking-[-0.02em] text-fg">Your intelligence journey starts here.</h2>
      <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-muted">Create your first workspace to define an agricultural region, explore satellite geography and manage your datasets.</p>
      <button onClick={onCreate} className="fv-btn-glow mt-6 inline-flex h-11 items-center gap-2 overflow-hidden rounded-full px-6 text-[14px] font-semibold text-white transition"><LuPlus className="h-4 w-4" />Create Your First Workspace</button>
      <div className="mx-auto mt-8 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
        {([[LuFilePen, 'Describe it', 'Name, season and year'], [LuMapPin, 'Choose the region', 'Pick real boundaries on the globe'], [LuUsers, 'Bring your team', 'Invite people with workspace roles']] as const).map(([I, t, d], i) => (
          <div key={t} className="flex items-start gap-3 rounded-xl bg-surface p-3 ring-1 ring-line"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo/10 text-[12px] font-bold text-indigo">{i + 1}</span><div><div className="flex items-center gap-1.5 text-[13px] font-semibold text-fg"><I className="h-3.5 w-3.5 text-cyan" />{t}</div><div className="text-[11.5px] text-muted">{d}</div></div></div>))}
      </div>
    </section>
  );
}

export function WorkspaceHubPage() {
  const user = app.use((s) => s.user)!;
  const q = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const first = user.full_name.split(/\s+/)[0] || '';
  const c = q.data?.counts;
  return (
    <div className="space-y-6">
      <Hero name={first} onCreate={() => setCreating(true)} />
      <div className="fv-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile i={0} label="Total workspaces" value={c?.total} icon={LuFolderKanban} tone="linear-gradient(135deg,#203F66,#2D5A8C)" hint="All workspaces you belong to" />
        <StatTile i={1} label="Active" value={c?.active} icon={LuCircleCheck} tone="linear-gradient(135deg,#2E8A57,#43A56E)" hint="Geography chosen and in use" />
        <StatTile i={2} label="Draft" value={c?.draft} icon={LuFilePen} tone="linear-gradient(135deg,#D3962F,#E0AE55)" hint="Waiting for a geography" />
        <StatTile i={3} label="Archived" value={c?.archived} icon={LuArchive} tone="linear-gradient(135deg,#5E6FA8,#7886B4)" hint="Read-only, restorable" />
      </div>
      {q.error && !q.data ? <ErrorState error={q.error as any} onRetry={q.refetch} /> : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-labelledby="mw-h">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><h2 id="mw-h" className="text-[17px] font-bold tracking-[-0.015em] text-fg">My Workspaces</h2><p className="text-[12.5px] text-muted">Continue where you left off.</p></div>
              {!!c?.total && <button onClick={() => navigate('/workspaces')} className="flex items-center gap-1 text-[12.5px] font-semibold text-indigo hover:underline">View all<LuChevronRight className="h-3.5 w-3.5" /></button>}
            </div>
            {q.loading ? <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[330px] rounded-2xl" />)}</div>
              : !c?.total ? <FirstWorkspace onCreate={() => setCreating(true)} />
              : <WorkspaceBrowser data={q.data!} limit={6} onCreate={() => setCreating(true)} />}
          </section>
          <aside className="space-y-4"><RecentActivity /></aside>
        </div>
      )}
      <CreateWorkspaceDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

export function MyWorkspacesPage() {
  const q = useWorkspaces();
  const [creating, setCreating] = useState(() => window.location.hash.includes('new=1'));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-fg">My Workspaces</h1>
          <p className="mt-1 text-[13.5px] text-muted">{q.data ? `${q.data.counts.total} workspace${q.data.counts.total === 1 ? '' : 's'} · ${q.data.counts.active} active · ${q.data.counts.draft} draft · ${q.data.counts.archived} archived` : 'Every workspace you belong to.'}</p>
        </div>
        <button onClick={() => setCreating(true)} className="fv-btn-glow inline-flex h-10 items-center gap-2 overflow-hidden rounded-full px-5 text-[13.5px] font-semibold text-white transition"><LuPlus className="h-4 w-4" />Create Workspace</button>
      </div>
      {q.loading ? <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-[330px] rounded-2xl" />)}</div>
        : q.error && !q.data ? <ErrorState error={q.error as any} onRetry={q.refetch} />
        : !q.data!.counts.total ? <FirstWorkspace onCreate={() => setCreating(true)} />
        : <WorkspaceBrowser data={q.data!} onCreate={() => setCreating(true)} />}
      <CreateWorkspaceDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
