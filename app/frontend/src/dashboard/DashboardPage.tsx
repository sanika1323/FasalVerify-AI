import React, { useEffect, useMemo, useState } from 'react';
import {
  LuPlus, LuSave, LuUndo2, LuSlidersHorizontal, LuChevronDown, LuCopy, LuPencil, LuStar, LuHistory, LuRotateCcw, LuLayoutGrid, LuTrash2, LuEye,
  LuSearch, LuCheck, LuRefreshCw, LuMapPin, LuX, LuLayers, LuDatabase,
} from 'react-icons/lu';
import { api, ApiError, cn, fetchQuery, invalidate, navigate, setQuery, timeAgo, useLocation, useQuery } from '../lib/core';
import { app, can } from '../lib/app';
import { Badge, Button, confirmDialog, DemoBadge, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MenuItem, MenuLabel, MenuSep, Popover, Select, Skeleton, toast, toastError } from '../components/ui';
import { bottom, LayoutItem, normalise, WidgetGrid } from './grid';
import { CatalogueItem, Filters, WidgetFrame } from './widgets';
import { WidgetPreview } from './widgets';

type Workspace = { id: string; name: string; position: number; is_default: number; updated_at: string; version: number };
const uid = () => 'w_' + Math.random().toString(36).slice(2, 12);

export function useGeography() {
  return useQuery('geography', () => api('/geography'), { staleMs: 300000 });
}

export function GeoFilter({ value, onChange, compact }: { value: { district?: string; taluka?: string; village?: string }; onChange: (v: { district?: string; taluka?: string; village?: string }) => void; compact?: boolean }) {
  const g = useGeography();
  const d = g.data;
  if (!d) return <Skeleton className="h-8 w-72" />;
  const talukas = d.talukas.filter((t: any) => !value.district || t.district_code === value.district);
  const villages = d.villages.filter((v: any) => (!value.taluka || v.taluka_code === value.taluka) && (!value.district || v.taluka_code.startsWith(value.district)));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <LuMapPin className="h-3.5 w-3.5 text-muted" />
      <Select aria-label="District" value={value.district || ''} onChange={(e) => onChange({ district: e.target.value || undefined })} className={compact ? 'w-32' : 'w-36'}>
        <option value="">{d.restricted ? 'All my districts' : 'All districts'}</option>
        {d.districts.map((x: any) => <option key={x.code} value={x.code}>{x.name}</option>)}
      </Select>
      <Select aria-label="Taluka" value={value.taluka || ''} onChange={(e) => onChange({ district: value.district || (e.target.value ? e.target.value.slice(0, 6) : undefined), taluka: e.target.value || undefined })} className="w-36">
        <option value="">All talukas</option>
        {talukas.map((x: any) => <option key={x.code} value={x.code}>{x.name}</option>)}
      </Select>
      <Select aria-label="Village" value={value.village || ''} onChange={(e) => { const v = d.villages.find((x: any) => x.code === e.target.value); onChange({ district: v ? v.taluka_code.slice(0, 6) : value.district, taluka: v ? v.taluka_code : value.taluka, village: e.target.value || undefined }); }} className="w-44">
        <option value="">All villages</option>
        {villages.map((x: any) => <option key={x.code} value={x.code}>{x.name}</option>)}
      </Select>
      {(value.district || value.taluka || value.village) && <Button variant="ghost" size="sm" onClick={() => onChange({})}><LuX className="h-3.5 w-3.5" />Clear</Button>}
    </div>
  );
}

export default function DashboardPage() {
  const { query } = useLocation();
  const season = app.use((s) => s.season);
  const ws = useQuery<{ items: Workspace[] }>('workspaces', () => api('/dashboards'), { staleMs: 5000 });
  const cat = useQuery<{ items: CatalogueItem[] }>('widget-catalogue', () => api('/widgets/catalogue'), { staleMs: 600000 });
  const activeId = query.get('ws') || ws.data?.items.find((w) => w.is_default)?.id || ws.data?.items[0]?.id;
  const layoutQ = useQuery(activeId ? `layout:${activeId}` : null, () => api(`/dashboards/${activeId}/layout`), { staleMs: 0 });
  const [draft, setDraft] = useState<LayoutItem[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [library, setLibrary] = useState(false);
  const [configure, setConfigure] = useState<LayoutItem | null>(null);
  const [full, setFull] = useState<LayoutItem | null>(null);
  const [nameDlg, setNameDlg] = useState<null | { mode: 'create' | 'rename' | 'template'; value: string; template?: string; role?: string; roleDefault?: boolean }>(null);

  const filters: Filters = { season, district: query.get('district') || undefined, taluka: query.get('taluka') || undefined, village: query.get('village') || undefined };
  const metaByType = useMemo(() => Object.fromEntries((cat.data?.items || []).map((c) => [c.type, c])), [cat.data]);
  const saved: LayoutItem[] = layoutQ.data?.layout || [];
  const items = draft ?? saved;
  const dirty = draft !== null;
  const workspace = ws.data?.items.find((w) => w.id === activeId);

  useEffect(() => { setDraft(null); setEditing(false); }, [activeId]);
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [dirty]);

  const update = (fn: (l: LayoutItem[]) => LayoutItem[]) => setDraft(normalise(fn(items)));

  async function save() {
    if (!activeId) return;
    setSaving(true);
    try {
      await api(`/dashboards/${activeId}/layout`, { method: 'PUT', body: { layout: items.map(({ allowed, ...rest }) => rest), version: layoutQ.data?.version } });
      await fetchQuery(`layout:${activeId}`, () => api(`/dashboards/${activeId}/layout`));
      setDraft(null);
      setEditing(false);
      toast('success', 'Layout saved', 'Your previous layout can be restored from the workspace menu.');
    } catch (e: any) {
      if (e instanceof ApiError && e.code === 'version_conflict') toast('warning', 'Layout changed elsewhere', 'Reload the workspace to get the latest version, then re-apply your changes.');
      else toastError(e, 'Could not save layout');
    } finally { setSaving(false); }
  }

  async function discard() {
    if (dirty && !(await confirmDialog('Discard unsaved changes?', 'Your layout will return to the last saved version.', 'Discard', true))) return;
    setDraft(null);
    setEditing(false);
  }

  async function wsAction(fn: () => Promise<any>, msg?: string, refreshLayout = true) {
    try {
      const r = await fn();
      await fetchQuery('workspaces', () => api('/dashboards'));
      if (refreshLayout && activeId) await fetchQuery(`layout:${activeId}`, () => api(`/dashboards/${activeId}/layout`));
      if (msg) toast('success', msg);
      return r;
    } catch (e) { toastError(e); }
  }

  function addWidget(c: CatalogueItem) {
    const it: LayoutItem = { i: uid(), type: c.type, x: 0, y: bottom(items), w: c.w, h: c.h, minimized: false, hidden: false, config: {}, allowed: c.allowed };
    setDraft(normalise([...items, it]));
    setEditing(true);
    toast('info', `Added “${c.title}”`, 'Drag it into place, then save your layout.');
  }

  function onAction(it: LayoutItem, a: string) {
    if (a === 'configure') return setConfigure(it);
    if (a === 'fullscreen') return setFull(it);
    if (a === 'minimize') { update((l) => l.map((x) => (x.i === it.i ? { ...x, minimized: !x.minimized } : x))); return; }
    if (a === 'duplicate') { update((l) => [...l, { ...it, i: uid(), y: bottom(l) }]); setEditing(true); return; }
    if (a === 'hide') { update((l) => l.map((x) => (x.i === it.i ? { ...x, hidden: true } : x))); toast('info', 'Widget hidden', 'Restore it from “Hidden widgets”, then save.'); return; }
    if (a === 'remove') { confirmDialog('Remove widget?', `“${it.config.title || metaByType[it.type]?.title}” will be removed from this workspace when you save.`, 'Remove', true).then((ok) => ok && update((l) => l.filter((x) => x.i !== it.i))); }
  }

  const hidden = items.filter((i) => i.hidden);
  const geoEmpty = useQuery('geography', () => api('/geography')).data?.districts?.length === 0;

  if (ws.error) return <ErrorState error={ws.error} onRetry={ws.refetch} />;
  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.12em] text-muted">Overview <span className="text-faint">/</span> Intelligence Dashboard</div>
          <Popover align="start" trigger={({ toggle, ref }) => (
            <button ref={ref} onClick={toggle} className="group flex items-center gap-2 rounded-md text-[22px] font-semibold tracking-[-0.015em] hover:text-fg-2">
              {workspace?.name || <Skeleton className="h-7 w-56" />}<LuChevronDown className="h-4 w-4 text-muted transition-transform group-hover:translate-y-0.5" />
            </button>)}>
            {(close) => <div className="w-72">
              <MenuLabel>Workspaces</MenuLabel>
              {ws.data?.items.map((w) => <MenuItem key={w.id} icon={w.is_default ? LuStar : LuLayoutGrid} active={w.id === activeId} onClick={async () => { close(); if (dirty && !(await confirmDialog('Leave with unsaved changes?', 'Unsaved layout changes will be lost.', 'Leave', true))) return; setQuery({ ws: w.id }); }}>{w.name}</MenuItem>)}
              <MenuSep />
              <MenuItem icon={LuPlus} onClick={() => { close(); setNameDlg({ mode: 'create', value: '' }); }}>New workspace…</MenuItem>
              <MenuItem icon={LuCopy} onClick={() => { close(); wsAction(async () => { const r = await api(`/dashboards/${activeId}/duplicate`, { method: 'POST' }); setQuery({ ws: r.id }); }, 'Workspace duplicated', false); }}>Duplicate this workspace</MenuItem>
              <MenuItem icon={LuPencil} onClick={() => { close(); setNameDlg({ mode: 'rename', value: workspace?.name || '' }); }}>Rename…</MenuItem>
              <MenuItem icon={LuStar} disabled={!!workspace?.is_default} onClick={() => { close(); wsAction(() => api(`/dashboards/${activeId}`, { method: 'PATCH', body: { is_default: true } }), 'Set as your default workspace', false); }}>Set as default</MenuItem>
              <MenuSep />
              <MenuItem icon={LuHistory} disabled={!layoutQ.data?.has_previous} onClick={async () => { close(); if (await confirmDialog('Restore previous layout?', 'The layout saved before the current one will be restored. You can switch back the same way.', 'Restore')) wsAction(() => api(`/dashboards/${activeId}/restore-previous`, { method: 'POST' }), 'Previous layout restored'); }}>Restore previous layout</MenuItem>
              <MenuItem icon={LuRotateCcw} onClick={async () => { close(); if (await confirmDialog('Reset to your role default?', 'Widgets will be replaced with the default dashboard for your role. The current layout becomes the “previous” version.', 'Reset')) wsAction(() => api(`/dashboards/${activeId}/reset`, { method: 'POST' }), 'Layout reset to role default'); }}>Reset to role default</MenuItem>
              {can('dashboard.templates') && <MenuItem icon={LuLayers} onClick={() => { close(); setNameDlg({ mode: 'template', value: (workspace?.name || '') + ' template' }); }}>Publish as template…</MenuItem>}
              <MenuSep />
              <MenuItem icon={LuTrash2} danger disabled={(ws.data?.items.length || 0) <= 1} onClick={async () => { close(); if (await confirmDialog(`Delete “${workspace?.name}”?`, 'This workspace and its layout will be deleted.', 'Delete', true)) wsAction(async () => { await api(`/dashboards/${activeId}`, { method: 'DELETE' }); setQuery({ ws: null }); }, 'Workspace deleted', false); }}>Delete workspace</MenuItem>
            </div>}
          </Popover>
          <div className="mt-1 text-[12px] text-muted">{layoutQ.data ? <>Saved {timeAgo(layoutQ.data.updated_at)} · version {layoutQ.data.version}</> : '\u00a0'}{dirty && <span className="ml-2 font-medium text-gold">● Unsaved changes</span>}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editing ? <>
            <Button variant="secondary" onClick={() => setLibrary(true)}><LuPlus className="h-4 w-4" />Add widget</Button>
            <Button variant="ghost" onClick={discard}><LuUndo2 className="h-4 w-4" />{dirty ? 'Discard' : 'Done'}</Button>
            <Button variant="primary" disabled={!dirty} loading={saving} onClick={save}><LuSave className="h-4 w-4" />Save layout</Button>
          </> : <>
            <Button variant="ghost" onClick={() => { invalidate('widget:'); toast('info', 'Refreshing all widgets'); }}><LuRefreshCw className="h-4 w-4" />Refresh</Button>
            <Button variant="secondary" onClick={() => setEditing(true)}><LuSlidersHorizontal className="h-4 w-4" />Customise</Button>
          </>}
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 hairline">
        <GeoFilter value={filters} onChange={(v) => setQuery({ district: v.district || null, taluka: v.taluka || null, village: v.village || null })} />
        <div className="flex items-center gap-2 text-[12px] text-muted">
          {hidden.length > 0 && <Popover trigger={({ toggle, ref }) => <Button ref={ref} variant="ghost" size="sm" onClick={toggle}><LuEye className="h-3.5 w-3.5" />Hidden widgets ({hidden.length})</Button>}>
            {(close) => <>{hidden.map((h) => <MenuItem key={h.i} icon={LuEye} onClick={() => { close(); update((l) => l.map((x) => (x.i === h.i ? { ...x, hidden: false, y: bottom(l) } : x))); setEditing(true); }}>Show “{h.config.title || metaByType[h.type]?.title}”</MenuItem>)}</>}
          </Popover>}
          {editing && <span className="hidden items-center gap-1.5 text-indigo-2 md:inline-flex"><span className="h-1.5 w-1.5 rounded-full bg-indigo animate-pulse-soft" />Customising — drag headers to move, drag corners to resize</span>}
        </div>
      </div>

      {geoEmpty && <EmptyState icon={LuDatabase} title="No geography or parcels available yet" description="Import authorised parcel boundaries and DCS records, or ask an administrator to assign your jurisdiction." action={can('system.view') && <Button size="sm" onClick={() => navigate('/admin/data-sources')}>Open data sources</Button>} />}

      {layoutQ.loading && !layoutQ.data ? (
        <div className="grid grid-cols-12 gap-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="col-span-2 h-[136px]" />)}<Skeleton className="col-span-7 h-[420px]" /><Skeleton className="col-span-5 h-[420px]" /></div>
      ) : layoutQ.error ? <ErrorState error={layoutQ.error} onRetry={layoutQ.refetch} /> : items.filter((i) => !i.hidden).length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong py-16">
          <EmptyState icon={LuLayoutGrid} title="This workspace has no widgets yet" description="Add widgets from the library, or reset to the default dashboard for your role."
            action={<div className="flex gap-2"><Button variant="primary" onClick={() => { setEditing(true); setLibrary(true); }}><LuPlus className="h-4 w-4" />Add widget</Button><Button onClick={() => wsAction(() => api(`/dashboards/${activeId}/reset`, { method: 'POST' }), 'Default layout applied')}>Use role default</Button></div>} />
        </div>
      ) : (
        <WidgetGrid items={items} editable={editing} onChange={(l) => setDraft(l)} minSizes={(t) => ({ w: metaByType[t]?.min_w || 2, h: metaByType[t]?.min_h || 2 })}
          renderItem={(it, h) => <WidgetFrame item={it} meta={metaByType[it.type]} filters={filters} editing={editing} dragHandleProps={h.dragHandleProps} onAction={(a) => onAction(it, a)} />} />
      )}

      <WidgetLibrary open={library} onClose={() => setLibrary(false)} items={cat.data?.items || []} onAdd={(c) => addWidget(c)} inUse={new Set(items.map((i) => i.type))} />
      {configure && <ConfigureDialog item={configure} meta={metaByType[configure.type]} onClose={() => setConfigure(null)} onSave={(cfg) => { update((l) => l.map((x) => (x.i === configure.i ? { ...x, config: cfg } : x))); setEditing(true); setConfigure(null); toast('info', 'Widget configured', 'Save the layout to keep this configuration.'); }} />}
      <Dialog open={!!full} onClose={() => setFull(null)} title={full ? full.config.title || metaByType[full.type]?.title : ''} description={full && metaByType[full.type]?.description} size="full">
        {full && <div className="h-full min-h-[70vh]"><WidgetFrame item={{ ...full, minimized: false }} meta={metaByType[full.type]} filters={filters} editing={false} fullscreen onAction={() => {}} /></div>}
      </Dialog>
      <NameDialog state={nameDlg} onClose={() => setNameDlg(null)} onSubmit={async (s) => {
        if (s.mode === 'create') await wsAction(async () => { const r = await api('/dashboards', { method: 'POST', body: { name: s.value, template_id: s.template || undefined, blank: s.template === 'blank' } }); setQuery({ ws: r.id }); }, 'Workspace created', false);
        if (s.mode === 'rename') await wsAction(() => api(`/dashboards/${activeId}`, { method: 'PATCH', body: { name: s.value } }), 'Workspace renamed', false);
        if (s.mode === 'template') { try { await api(`/dashboards/${activeId}/save-as-template`, { method: 'POST', body: { name: s.value, role_id: s.role || undefined, is_role_default: !!s.roleDefault } }); invalidate('templates'); toast('success', 'Template published', s.roleDefault ? 'New users with this role will start with this layout.' : undefined); } catch (e) { toastError(e); } }
        setNameDlg(null);
      }} />
    </div>
  );
}

function NameDialog({ state, onClose, onSubmit }: { state: any; onClose: () => void; onSubmit: (s: any) => Promise<void> }) {
  const [v, setV] = useState<any>(state);
  const [busy, setBusy] = useState(false);
  const tpl = useQuery(state ? 'templates' : null, () => api('/dashboard-templates'));
  const roles = useQuery(state?.mode === 'template' ? 'roles' : null, () => api('/roles'));
  useEffect(() => setV(state), [state]);
  if (!state || !v) return null;
  const title = { create: 'New workspace', rename: 'Rename workspace', template: 'Publish as template' }[state.mode as string];
  return (
    <Dialog open onClose={onClose} title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!v.value.trim()} onClick={async () => { setBusy(true); await onSubmit(v); setBusy(false); }}>{state.mode === 'create' ? 'Create' : state.mode === 'rename' ? 'Rename' : 'Publish'}</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input autoFocus maxLength={60} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} placeholder="e.g. Monsoon review" /></Field>
        {state.mode === 'create' && <Field label="Start from">
          <div className="grid grid-cols-2 gap-2">
            {[{ id: '', name: 'My role default', widgets: undefined, preview: [] }, { id: 'blank', name: 'Blank workspace', widgets: 0, preview: [] }, ...(tpl.data?.items || [])].map((t: any) => (
              <button key={t.id} onClick={() => setV({ ...v, template: t.id })} className={cn('rounded-md p-2 text-left hairline transition-colors', (v.template || '') === t.id ? 'bg-indigo/10 ring-1 ring-indigo/60' : 'hover:bg-surface-2')}>
                <TemplateThumb preview={t.preview} /><div className="mt-1.5 text-[12px] font-medium">{t.name}</div><div className="text-[11px] text-muted">{t.role_name || (t.id === 'blank' ? 'No widgets' : t.id ? 'Custom' : 'Recommended')}</div>
              </button>))}
          </div>
        </Field>}
        {state.mode === 'template' && <>
          <Field label="Role (optional)"><Select className="w-full" value={v.role || ''} onChange={(e) => setV({ ...v, role: e.target.value })}><option value="">Any role</option>{roles.data?.roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" disabled={!v.role} checked={!!v.roleDefault} onChange={(e) => setV({ ...v, roleDefault: e.target.checked })} />Make it the default dashboard for this role</label>
        </>}
      </div>
    </Dialog>
  );
}

function TemplateThumb({ preview }: { preview: { x: number; y: number; w: number; h: number }[] }) {
  const maxY = Math.max(8, ...preview.map((p) => p.y + p.h));
  return <svg viewBox={`0 0 12 ${maxY}`} preserveAspectRatio="none" className="h-14 w-full rounded bg-bg-2 hairline">{preview.map((p, i) => <rect key={i} x={p.x + 0.12} y={p.y + 0.12} width={p.w - 0.24} height={p.h - 0.24} rx="0.2" fill={i % 3 === 0 ? '#6558F5' : i % 3 === 1 ? '#37C9E8' : '#9B8AFB'} opacity=".45" />)}</svg>;
}

function WidgetLibrary({ open, onClose, items, onAdd, inUse }: { open: boolean; onClose: () => void; items: CatalogueItem[]; onAdd: (c: CatalogueItem) => void; inUse: Set<string> }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const cats = ['All', ...Array.from(new Set(items.map((i) => i.category)))];
  const list = items.filter((i) => (cat === 'All' || i.category === cat) && (!q || (i.title + i.description).toLowerCase().includes(q.toLowerCase())));
  return (
    <Drawer open={open} onClose={onClose} title="Widget library" subtitle={`${items.length} widgets · added widgets appear at the bottom`} width={560}>
      <div className="sticky top-0 z-10 space-y-2.5 border-b border-line bg-surface px-5 py-3">
        <div className="relative"><LuSearch className="absolute left-2.5 top-2 h-4 w-4 text-faint" /><Input className="pl-8" placeholder="Search widgets" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="flex flex-wrap gap-1">{cats.map((c) => <button key={c} onClick={() => setCat(c)} className={cn('h-6 rounded-full px-2.5 text-[11.5px] transition-colors', cat === c ? 'bg-indigo text-white' : 'bg-surface-2 text-muted hover:text-fg hairline')}>{c}</button>)}</div>
      </div>
      <div className="grid grid-cols-2 gap-3 p-5">
        {list.map((c) => (
          <div key={c.type} className={cn('flex flex-col rounded-lg p-2.5 hairline', !c.allowed && 'opacity-55')}>
            <WidgetPreview type={c.type} />
            <div className="mt-2 flex items-start justify-between gap-2"><div className="text-[12.5px] font-semibold">{c.title}</div>{inUse.has(c.type) && <Badge tone="indigo"><LuCheck className="h-3 w-3" />In use</Badge>}</div>
            <div className="mt-0.5 flex-1 text-[11.5px] text-muted">{c.description}</div>
            <div className="mt-2 flex items-center justify-between"><span className="text-[10.5px] text-faint">{c.category} · {c.w}×{c.h}</span>
              <Button size="xs" variant={c.allowed ? 'secondary' : 'ghost'} disabled={!c.allowed || (inUse.has(c.type) && !c.duplicable)} onClick={() => onAdd(c)} title={!c.allowed ? `Requires ${c.permission}` : undefined}>{c.allowed ? <><LuPlus className="h-3 w-3" />Add</> : 'No access'}</Button></div>
          </div>))}
        {!list.length && <div className="col-span-2"><EmptyState compact title="No widgets match" /></div>}
      </div>
    </Drawer>
  );
}

function ConfigureDialog({ item, meta, onClose, onSave }: { item: LayoutItem; meta?: CatalogueItem; onClose: () => void; onSave: (cfg: Record<string, any>) => void }) {
  const [cfg, setCfg] = useState<Record<string, any>>({ ...item.config });
  const schema = meta?.config || {};
  const errors: Record<string, string> = {};
  for (const [k, f] of Object.entries<any>(schema)) {
    if (f.type === 'number' && cfg[k] !== undefined && cfg[k] !== '') { const n = Number(cfg[k]); if (isNaN(n) || n < f.min || n > f.max) errors[k] = `Enter a number from ${f.min} to ${f.max}.`; }
  }
  if ((cfg.title || '').length > 60) errors.title = 'Keep the title under 60 characters.';
  const ok = !Object.keys(errors).length;
  return (
    <Dialog open onClose={onClose} title={`Configure “${meta?.title || item.type}”`} description={meta?.description}
      footer={<><Button variant="ghost" onClick={() => setCfg({})}>Reset to defaults</Button><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ok} onClick={() => { const c: any = {}; for (const [k, v] of Object.entries(cfg)) if (v !== '' && v !== undefined) c[k] = schema[k]?.type === 'number' ? Number(v) : v; onSave(c); }}>Apply</Button></>}>
      <div className="space-y-4">
        <Field label="Title" hint={`Leave empty to use “${meta?.title}”.`} error={errors.title}><Input value={cfg.title || ''} placeholder={meta?.title} onChange={(e) => setCfg({ ...cfg, title: e.target.value })} /></Field>
        {Object.entries<any>(schema).map(([k, f]) => (
          <Field key={k} label={f.label} error={errors[k]}>
            {f.type === 'select' ? <Select className="w-full" value={cfg[k] ?? f.default} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })}>{f.options.map((o: string) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}</Select>
              : <Input type="number" min={f.min} max={f.max} value={cfg[k] ?? ''} placeholder={String(f.default)} invalid={!!errors[k]} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value })} />}
          </Field>))}
        {!Object.keys(schema).length && <p className="text-[12.5px] text-muted">This widget follows the dashboard's geography and season filters. Only its title can be changed.</p>}
      </div>
    </Dialog>
  );
}
