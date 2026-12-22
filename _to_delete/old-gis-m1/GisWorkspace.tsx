// The post-login GIS workspace: compact header, widget rail and library, the live map, and floating widgets.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuLayoutGrid, LuSearch, LuX, LuChevronDown, LuCheck, LuPlus, LuFolderKanban, LuActivity, LuLoader, LuPlus as LuZoomIn, LuMinus,
  LuCompass, LuLocateFixed, LuExpand, LuShrink, LuFocus, LuGlobe, LuLayoutDashboard, LuSettings, LuUsers, LuPanelLeftOpen, LuPanelLeftClose,
  LuMapPin, LuCloud, LuCloudOff, LuTriangleAlert, LuArrowRight, LuLayers, LuSatellite, LuMap, LuMountain, LuCommand,
} from 'react-icons/lu';
import { cn, navigate, useDebounced } from '../lib/core';
import { app, useCan } from '../lib/app';
import { Kbd, MenuItem, MenuSep, Popover, Spinner, toast } from '../components/ui';
import { LogoMark, Notifications, ProfileMenu, ThemeSettings } from '../shell/AppShell';
import { CreateWorkspaceDialog } from '../pages/Workspaces';
import { earth, geoMessage, getArea, rememberPlace, searchPlaces, setActive, type PlaceHit, type Workspace } from '../earth/data';
import { addAreaLayer, focusWidget, gis, loadLayout, scheduleSave, setLayerInfo, updateWidget, type BasemapId } from './store';
import { BASEMAPS, GisMap, bboxOf, loadMaplibre, mapHandle } from './map';
import { CATEGORIES, WIDGET, WIDGETS, type Category } from './registry';
import { EDGE, STATUS_H, WidgetFrame, placed } from './WidgetFrame';
import { WidgetBody, openByType, useWorkspaces } from './widgets';

export default function GisWorkspace() {
  const activeId = earth.use((s) => s.activeId);
  const list = useWorkspaces();
  const items = list.data?.items || [];
  const ws = items.find((w) => w.id === activeId) || null;
  const wsId = list.data ? ws?.id ?? null : undefined;           // undefined = list not loaded yet

  // Restore this user's layout for the workspace (or the no-workspace layout).
  useEffect(() => { if (wsId !== undefined) loadLayout(wsId); }, [wsId]);
  // Forget a stale selection (deleted / archived workspace).
  useEffect(() => { if (list.data && activeId && !ws) setActive(null); }, [list.data, activeId, ws]);

  const rootRef = useRef<HTMLDivElement>(null);
  const [fs, setFs] = useState(false);
  useEffect(() => { const f = () => setFs(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : rootRef.current?.requestFullscreen?.())?.catch?.(() => {});

  return (
    <div ref={rootRef} className="fv-gis flex h-dvh flex-col overflow-hidden bg-bg text-fg">
      <Header ws={ws} items={items} loading={!list.data} />
      <div className="flex min-h-0 flex-1">
        <Rail />
        <Canvas ws={ws} fs={fs} toggleFs={toggleFs} />
      </div>
    </div>
  );
}

// ================================================================== header
function Header({ ws, items, loading }: { ws: Workspace | null; items: Workspace[]; loading: boolean }) {
  const [creating, setCreating] = useState(false);
  return (
    <header className="relative z-[30] flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-surface px-2.5 sm:px-3">
      <button onClick={() => navigate('/map')} className="flex shrink-0 items-center gap-2 rounded-lg px-1 py-1" aria-label="FasalVerify AI">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-white ring-1 ring-line"><LogoMark className="h-7 w-7" /></span>
        <span className="hidden leading-none lg:block"><span className="fv-wordmark block text-[15px] text-fg">FasalVerify <span className="text-indigo">AI</span></span><span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[.2em] text-muted">Agricultural Intelligence</span></span>
      </button>
      <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
      <Popover align="start" className="w-[320px] p-1.5" trigger={({ toggle, ref, open }) => (
        <button ref={ref} onClick={toggle} aria-label="Workspace selector" aria-expanded={open}
          className={cn('flex h-9 min-w-0 max-w-[300px] items-center gap-2 rounded-lg px-2.5 text-left transition hover:bg-surface-2', open && 'bg-surface-2')}>
          <span className={cn('h-2 w-2 shrink-0 rounded-full', ws ? 'bg-success' : 'bg-line-strong')} />
          <span className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase leading-none tracking-[.12em] text-muted">Workspace</span>
            <span className="block truncate text-[13px] font-semibold leading-tight text-fg">{loading ? 'Loading…' : ws?.name || 'No workspace open'}</span>
          </span>
          <LuChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>)}>
        {(close) => <>
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">Your workspaces</div>
          <div className="max-h-[300px] overflow-y-auto">
            {!items.length && <p className="px-2 py-3 text-[12.5px] text-muted">No active workspaces yet.</p>}
            {items.map((w) => (
              <button key={w.id} onClick={() => { close(); if (w.id !== ws?.id) setActive(w.id); }}
                className={cn('flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition hover:bg-surface-2', w.id === ws?.id && 'bg-indigo/[0.06]')}>
                <LuFolderKanban className={cn('h-4 w-4 shrink-0', w.id === ws?.id ? 'text-indigo' : 'text-muted')} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{w.name}</span>
                  <span className="block truncate text-[11px] text-muted">{w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.geographies.map((g) => g.name).join(', ')}</span></span>
                {w.id === ws?.id && <LuCheck className="h-4 w-4 text-indigo" />}
              </button>))}
          </div>
          <MenuSep />
          <MenuItem icon={LuPlus} onClick={() => { close(); setCreating(true); }}>Create workspace</MenuItem>
          <MenuItem icon={LuLayoutDashboard} onClick={() => { close(); navigate('/workspaces'); }}>Manage workspaces</MenuItem>
          {ws && <MenuItem icon={LuX} onClick={() => { close(); setActive(null); }}>Close workspace</MenuItem>}
        </>}
      </Popover>
      <div className="flex min-w-0 flex-1 justify-center px-2"><GlobalSearch /></div>
      <ProcessingIndicator />
      <Notifications />
      <ThemeSettings />
      <span className="mx-0.5 hidden h-6 w-px bg-line sm:block" />
      <ProfileMenu />
      <CreateWorkspaceDialog open={creating} onClose={() => setCreating(false)} />
    </header>
  );
}

function ProcessingIndicator() {
  const jobs = gis.use((s) => s.jobs);
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  return (
    <Popover className="w-80" trigger={({ toggle, ref, open }) => (
      <button ref={ref} onClick={toggle} aria-label={running.length ? `${running.length} processing jobs running` : 'Processing activity: idle'}
        className={cn('hidden h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] font-medium transition hover:border-indigo/40 md:flex', open && 'border-indigo/40', running.length ? 'text-indigo' : 'text-muted')}>
        {running.length ? <LuLoader className="h-3.5 w-3.5 animate-spin" /> : <LuActivity className="h-3.5 w-3.5" />}
        {running.length ? `${running.length} running` : 'Idle'}
      </button>)}>
      {() => (
        <div className="p-1">
          <div className="px-2 pb-1.5 pt-1 text-[13px] font-semibold text-fg">Processing activity</div>
          {!jobs.length ? (
            <div className="rounded-lg bg-surface-2 px-3 py-4 text-center ring-1 ring-line">
              <LuActivity className="mx-auto h-5 w-5 text-faint" />
              <div className="mt-1.5 text-[12.5px] font-medium text-fg">Nothing is running</div>
              <p className="mt-0.5 text-[11.5px] leading-snug text-muted">Uploads, satellite searches and analyses will show their progress here once those services are connected.</p>
            </div>
          ) : jobs.map((j) => <div key={j.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px]"><span className="flex-1 truncate">{j.label}</span><span className="text-muted">{j.status}</span></div>)}
        </div>
      )}
    </Popover>
  );
}

/** One search box for widgets and places (parcels and datasets join it when those exist). */
function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [places, setPlaces] = useState<PlaceHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const dq = useDebounced(q.trim(), 320);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !t.closest('input,textarea,select,[contenteditable]'))) { e.preventDefault(); input.current?.focus(); setOpen(true); }
    };
    window.addEventListener('keydown', f);
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', out);
    return () => { window.removeEventListener('keydown', f); document.removeEventListener('mousedown', out); };
  }, []);

  useEffect(() => {
    if (dq.length < 2) { setPlaces([]); setErr(null); return; }
    const ctl = new AbortController();
    setBusy(true); setErr(null);
    searchPlaces(dq, {}, ctl.signal).then((r) => setPlaces(r.slice(0, 6))).catch((e) => { if (e?.name !== 'AbortError') { setErr(geoMessage(e)); setPlaces([]); } }).finally(() => setBusy(false));
    return () => ctl.abort();
  }, [dq]);

  const ql = q.trim().toLowerCase();
  const widgets = ql ? WIDGETS.filter((w) => w.name.toLowerCase().includes(ql) || w.description.toLowerCase().includes(ql) || w.category.toLowerCase().includes(ql)).slice(0, 5) : [];
  const rows: ({ kind: 'widget'; id: string } | { kind: 'place'; p: PlaceHit })[] = [...widgets.map((w) => ({ kind: 'widget' as const, id: w.type })), ...places.map((p) => ({ kind: 'place' as const, p }))];
  useEffect(() => setHi(0), [q, places.length]);

  async function choose(r: (typeof rows)[number]) {
    setOpen(false); setQ(''); input.current?.blur();
    if (r.kind === 'widget') { openByType(r.id); return; }
    const p = r.p, map = mapHandle.get().map;
    rememberPlace(p);
    if (p.bbox && map) map.fitBounds(p.bbox, { maxZoom: 14 }); else if (p.center && map) map.flyTo({ lon: p.center.lon, lat: p.center.lat, zoom: 12 });
    if (p.has_boundary) { try { const a = await getArea(p.id); addAreaLayer({ id: a.id, name: a.name }); toast('success', `${a.name} added`, 'Its boundary is in the Layer Manager.'); } catch (e) { toast('error', 'Boundary not available', geoMessage(e)); } }
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && rows[hi]) { e.preventDefault(); choose(rows[hi]); }
    else if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
  };
  let idx = -1;
  return (
    <div ref={box} className="relative w-full max-w-[460px]">
      <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
      <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key}
        placeholder="Search widgets and places" aria-label="Search widgets and places" role="combobox" aria-expanded={open && !!q.trim()}
        className="h-9 w-full rounded-lg bg-surface-2 pl-9 pr-16 text-[13px] text-fg outline-none ring-1 ring-line transition placeholder:text-faint focus:bg-surface focus:ring-2 focus:ring-indigo/40" />
      <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 sm:flex">{busy ? <Spinner className="h-3.5 w-3.5 text-muted" /> : <><Kbd><LuCommand className="h-2.5 w-2.5" /></Kbd><Kbd>K</Kbd></>}</span>
      {open && q.trim() && (
        <div role="listbox" className="absolute left-0 right-0 top-[calc(100%+6px)] max-h-[420px] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-pop)]">
          {!!widgets.length && <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">Widgets</div>}
          {widgets.map((w) => { idx++; const i = idx; const I = w.icon; return (
            <button key={w.type} role="option" aria-selected={hi === i} onMouseEnter={() => setHi(i)} onClick={() => choose(rows[i])} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left', hi === i && 'bg-surface-2')}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-indigo/10 text-indigo"><I className="h-3.5 w-3.5" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{w.name}</span><span className="block truncate text-[11px] text-muted">{w.category}{w.status === 'soon' ? ' · coming soon' : ''}</span></span>
              <span className="text-[11px] text-faint">Open</span>
            </button>); })}
          <div className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">Places</div>
          {err ? <p className="px-2 py-2 text-[12px] text-critical">{err}</p>
            : q.trim().length < 2 ? <p className="px-2 py-2 text-[12px] text-muted">Type at least 2 characters.</p>
            : busy && !places.length ? <p className="px-2 py-2 text-[12px] text-muted">Searching…</p>
            : !places.length ? <p className="px-2 py-2 text-[12px] text-muted">No places found.</p>
            : places.map((p) => { idx++; const i = idx; return (
              <button key={p.id} role="option" aria-selected={hi === i} onMouseEnter={() => setHi(i)} onClick={() => choose(rows[i])} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left', hi === i && 'bg-surface-2')}>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-surface-2 text-muted ring-1 ring-line"><LuMapPin className="h-3.5 w-3.5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{p.name}</span><span className="block truncate text-[11px] text-muted">{p.level_label}{p.parents_text ? ` · ${p.parents_text}` : ''}</span></span>
              </button>); })}
          <p className="border-t border-line px-2 pb-0.5 pt-1.5 text-[10.5px] text-faint">Parcels and datasets will appear here once they can be uploaded.</p>
        </div>)}
    </div>
  );
}

// ================================================================== rail + widget library
function Rail() {
  const collapsed = gis.use((s) => s.railCollapsed);
  const library = gis.use((s) => s.library);
  const widgets = gis.use((s) => s.widgets);
  const focused = gis.use((s) => s.focused);
  const can = useCan();
  const toggleRail = () => { gis.set({ railCollapsed: !collapsed }); scheduleSave(); };
  const Item = ({ icon: I, label, onClick, active, badge, dim }: { icon: any; label: string; onClick: () => void; active?: boolean; badge?: boolean; dim?: boolean }) => (
    <button onClick={onClick} aria-label={label} title={collapsed ? label : undefined} aria-pressed={active}
      className={cn('fv-rail-item relative flex h-10 w-full items-center gap-3 rounded-lg text-[13px] font-medium transition', collapsed ? 'justify-center' : 'px-2.5',
        active ? 'bg-indigo text-white shadow-[0_6px_16px_-8px_var(--fv-primary)]' : 'text-fg-2 hover:bg-surface-2 hover:text-fg', dim && !active && 'text-faint')}>
      <I className="h-[18px] w-[18px] shrink-0" />{!collapsed && <span className="min-w-0 flex-1 truncate text-left">{label}</span>}
      {badge && <span className={cn('absolute h-1.5 w-1.5 rounded-full bg-indigo', collapsed ? 'right-1.5 top-1.5' : 'right-2.5')} />}
    </button>
  );
  return (
    <>
      <nav aria-label="Widgets" className={cn('relative z-[20] flex shrink-0 flex-col gap-1 border-r border-line bg-surface p-2 transition-[width] duration-200', collapsed ? 'w-[56px]' : 'w-[200px]')}>
        <Item icon={LuLayoutGrid} label="Widget library" active={library} onClick={() => gis.set({ library: !library })} />
        <div className="my-1 h-px bg-line" />
        {!collapsed && <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[.12em] text-muted">Open widgets</div>}
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
          {!widgets.length && !collapsed && <p className="px-2 text-[11.5px] leading-snug text-faint">None open. Use the library to add widgets.</p>}
          {[...widgets].sort((a, b) => (WIDGET[a.type]?.name || '').localeCompare(WIDGET[b.type]?.name || '')).map((w) => {
            const d = WIDGET[w.type]; if (!d) return null;
            return <Item key={w.type} icon={d.icon} label={d.name} dim={w.mode === 'minimized'} badge={focused === w.type && w.mode !== 'minimized'}
              onClick={() => { if (w.mode === 'minimized') updateWidget(w.type, { mode: 'normal' }); focusWidget(w.type); }} />;
          })}
        </div>
        <div className="my-1 h-px bg-line" />
        <Item icon={LuGlobe} label="3D Earth" onClick={() => navigate('/earth')} />
        <Item icon={LuLayoutDashboard} label="Workspace Hub" onClick={() => navigate('/workspace-hub')} />
        {can('users.view') && <Item icon={LuUsers} label="Administration" onClick={() => navigate('/admin/users')} />}
        <Item icon={LuSettings} label="Settings" onClick={() => navigate('/settings')} />
        <Item icon={collapsed ? LuPanelLeftOpen : LuPanelLeftClose} label={collapsed ? 'Expand rail' : 'Collapse rail'} onClick={toggleRail} />
      </nav>
      {library && <WidgetLibrary onClose={() => gis.set({ library: false })} left={collapsed ? 56 : 200} />}
    </>
  );
}

function WidgetLibrary({ onClose, left }: { onClose: () => void; left: number }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Category | 'All'>('All');
  const [hi, setHi] = useState(0);
  const openKey = gis.use((s) => s.widgets.map((w) => w.type).join(','));
  const open = useMemo(() => new Set(openKey.split(',')), [openKey]);
  const ql = q.trim().toLowerCase();
  const list = WIDGETS.filter((w) => (cat === 'All' || w.category === cat) && (!ql || `${w.name} ${w.description} ${w.category}`.toLowerCase().includes(ql)));
  useEffect(() => setHi(0), [q, cat]);
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
  const choose = (type: string) => { openByType(type); onClose(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); document.getElementById(`wl-${Math.min(hi + 1, list.length - 1)}`)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); document.getElementById(`wl-${Math.max(hi - 1, 0)}`)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && list[hi]) { e.preventDefault(); choose(list[hi].type); }
  };
  let i = -1;
  return (
    <>
      <div className="fixed inset-0 z-[35]" onClick={onClose} aria-hidden />
      <aside role="dialog" aria-label="Widget library" className="fv-library fixed bottom-0 top-[52px] z-[36] flex w-[360px] max-w-[calc(100vw-64px)] flex-col border-r border-line bg-surface shadow-[var(--shadow-pop)]" style={{ left }}>
        <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
          <h2 className="flex-1 text-[15px] font-semibold text-fg">Widget library</h2>
          <span className="text-[11.5px] text-muted">{WIDGETS.length} widgets</span>
          <button onClick={onClose} aria-label="Close widget library" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"><LuX className="h-4 w-4" /></button>
        </div>
        <div className="px-4">
          <div className="relative">
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="Search widgets" aria-label="Search widgets"
              className="h-9 w-full rounded-lg bg-surface-2 pl-9 pr-3 text-[13px] outline-none ring-1 ring-line focus:bg-surface focus:ring-2 focus:ring-indigo/40" />
          </div>
          <div className="-mx-1 mt-2.5 flex flex-wrap gap-1 pb-2.5" role="tablist" aria-label="Categories">
            {(['All', ...CATEGORIES] as const).map((c) => (
              <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={cn('rounded-full px-2.5 py-1 text-[11.5px] font-medium transition', cat === c ? 'bg-indigo text-white' : 'bg-surface-2 text-fg-2 ring-1 ring-line hover:ring-indigo/40')}>{c}</button>))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-2 py-2">
          {!list.length && <p className="px-3 py-8 text-center text-[12.5px] text-muted">No widgets match “{q}”.</p>}
          {CATEGORIES.filter((c) => list.some((w) => w.category === c)).map((c) => (
            <div key={c} className="mb-2">
              <div className="px-2 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">{c}</div>
              {list.filter((w) => w.category === c).map((w) => {
                i++; const n = i; const I = w.icon; const isOpen = open.has(w.type);
                return (
                  <button key={w.type} id={`wl-${n}`} onMouseEnter={() => setHi(n)} onClick={() => choose(w.type)}
                    className={cn('group flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left transition', hi === n ? 'bg-surface-2' : 'hover:bg-surface-2')}>
                    <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg transition', isOpen ? 'bg-indigo text-white' : 'bg-indigo/10 text-indigo group-hover:bg-indigo/15')}><I className="h-[18px] w-[18px]" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5"><span className="truncate text-[13px] font-semibold text-fg">{w.name}</span>
                        {isOpen && <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-1.5 py-px text-[10px] font-semibold text-success"><span className="h-1.5 w-1.5 rounded-full bg-success" />Open</span>}
                        {w.status === 'soon' && <span className="rounded-full bg-surface-2 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-muted ring-1 ring-line">Soon</span>}</span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{w.description}</span>
                    </span>
                  </button>);
              })}
            </div>))}
        </div>
        <p className="border-t border-line px-4 py-2 text-[11px] text-faint"><Kbd>↑</Kbd> <Kbd>↓</Kbd> to move · <Kbd>Enter</Kbd> to open · <Kbd>Esc</Kbd> to close</p>
      </aside>
    </>
  );
}

// ================================================================== map canvas
function Canvas({ ws, fs, toggleFs }: { ws: Workspace | null; fs: boolean; toggleFs: () => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ w: 0, h: 0 });
  const status = mapHandle.use((s) => s.status);
  const map = mapHandle.use((s) => s.map);
  const loaded = gis.use((s) => s.loaded);
  const basemap = gis.use((s) => s.basemap);
  const layers = gis.use((s) => s.layers);
  const selected = gis.use((s) => s.selectedLayer);
  const widgets = gis.use((s) => s.widgets);
  const focused = gis.use((s) => s.focused);
  const mapError = gis.use((s) => s.mapError);
  const wsInfo = gis.use((s) => s.layerInfo['workspace-boundary']);

  // Canvas size drives widget placement; the map is resized with it.
  useEffect(() => {
    const el = area.current!;
    const ro = new ResizeObserver(() => { setBounds({ w: el.clientWidth, h: el.clientHeight }); mapHandle.get().map?.resize(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Create the map once the layout (with its saved camera and basemap) is known.
  useEffect(() => {
    if (!loaded || mapHandle.get().map) return;
    let dead = false;
    loadMaplibre().then((ml) => {
      if (dead || !holder.current) return;
      const s = gis.get();
      const m = new GisMap(ml, holder.current, {
        basemap: s.basemap, camera: s.camera,
        events: {
          onMove: (c) => { gis.set({ camera: c, zoom: c.zoom }); scheduleSave(); },
          onCursor: (p) => gis.set({ cursor: p }),
          onTileError: (msg) => gis.set({ mapError: msg }),
          onClickFeature: (id) => gis.set({ selectedLayer: id }),
        },
      });
      mapHandle.set({ map: m, status: 'ready' });
      m.whenReady().then(() => { if (!dead) m.sync(gis.get().layers); });
    }).catch(() => !dead && mapHandle.set({ status: 'missing' }));
    return () => { dead = true; };
  }, [loaded]);
  useEffect(() => () => { mapHandle.get().map?.destroy(); mapHandle.set({ map: null, status: 'loading' }); }, []);

  // Keep the map in step with shared state.
  useEffect(() => { map?.setBasemap(basemap); }, [map, basemap]);
  useEffect(() => { if (map) map.whenReady().then(() => map.sync(layers)); }, [map, layers]);
  useEffect(() => { if (map) map.whenReady().then(() => map.highlight(selected)); }, [map, selected, layers]);

  // When a workspace's layout has been restored, go to its saved view — or, the first time, to the workspace extent.
  const layoutFor = gis.use((s) => (s.loaded ? s.workspaceId ?? 'none' : null));
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !layoutFor || done.current === layoutFor) return;
    const cam = gis.get().camera;
    const first = done.current === null;
    if (cam) { if (!first) map.flyTo(cam); done.current = layoutFor; }
    else if (layoutFor === 'none') done.current = layoutFor;
    else if (wsInfo?.status === 'ready' || wsInfo?.status === 'empty') {
      if (wsInfo.bbox) map.fitBounds(wsInfo.bbox, { duration: first ? 0 : 1400 });
      done.current = layoutFor;
    }
  }, [map, layoutFor, wsInfo]);

  // Load geometry for vector overlays (workspace boundary and added areas).
  useLayerData(ws, map);

  const rects = useMemo(() => widgets.filter((w) => w.mode !== 'minimized').map((w) => ({ type: w.type, r: placed(w, bounds, WIDGET[w.type]?.min || { w: 280, h: 200 }) })), [widgets, bounds]);
  const minimized = widgets.filter((w) => w.mode === 'minimized');
  const ready = bounds.w > 0 && loaded;

  return (
    <div ref={area} data-gis-canvas className="relative min-w-0 flex-1 overflow-hidden bg-[#DCDFD8]">
      {/* inline position: maplibre-gl.css sets .maplibregl-map { position: relative }, which would collapse the map to zero height */}
      <div ref={holder} className="fv-map" style={{ position: "absolute", inset: 0 }} />
      {status === 'missing' && <EngineMissing />}
      {status !== 'missing' && !map && <div className="absolute inset-0 grid place-items-center"><div className="flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-[13px] text-muted shadow-[var(--shadow-card)]"><Spinner className="h-4 w-4" />Loading map…</div></div>}
      {mapError && <div role="status" className="absolute left-1/2 top-3 z-[5] flex -translate-x-1/2 items-center gap-2 rounded-full bg-surface px-3.5 py-1.5 text-[12px] text-fg-2 shadow-[var(--shadow-pop)] ring-1 ring-line">
        <LuTriangleAlert className="h-3.5 w-3.5 text-warning" />{mapError}<button onClick={() => gis.set({ mapError: null })} aria-label="Dismiss" className="rounded p-0.5 text-muted hover:text-fg"><LuX className="h-3.5 w-3.5" /></button></div>}
      <MapControls ws={ws} fs={fs} toggleFs={toggleFs} />
      <StatusBar />
      {/* floating widgets */}
      <div className="pointer-events-none absolute inset-0 z-[10]">
        {ready && widgets.filter((w) => w.mode !== 'minimized' && WIDGET[w.type]).map((w) => (
          <WidgetFrame key={w.type} inst={w} def={WIDGET[w.type]} bounds={bounds} focused={focused === w.type}
            others={rects.filter((x) => x.type !== w.type).map((x) => x.r)}>
            <WidgetBody type={w.type} ws={ws} />
          </WidgetFrame>))}
        {!!minimized.length && (
          <div className="pointer-events-auto absolute bottom-[48px] left-3 z-[9000] flex max-w-[calc(100%-24px)] gap-1.5 overflow-x-auto rounded-xl bg-surface/95 p-1.5 shadow-[var(--shadow-pop)] ring-1 ring-line backdrop-blur" aria-label="Minimised widgets">
            {minimized.map((w) => { const d = WIDGET[w.type]; if (!d) return null; const I = d.icon; return (
              <button key={w.type} onClick={() => { updateWidget(w.type, { mode: 'normal' }); focusWidget(w.type); }} title={`Restore ${d.name}`}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-fg-2 ring-1 ring-line transition hover:bg-surface-2 hover:text-fg"><I className="h-3.5 w-3.5 text-indigo" />{d.name}</button>); })}
          </div>)}
      </div>
    </div>
  );
}

function useLayerData(ws: Workspace | null, map: GisMap | null) {
  const layers = gis.use((s) => s.layers);
  const areaKey = layers.filter((l) => l.kind === 'area').map((l) => l.areaId).join(',');
  const wsKey = ws ? `${ws.id}:${ws.geographies.map((g) => g.id).join(',')}` : '';
  useEffect(() => {
    if (!map) return;
    let dead = false;
    (async () => {
      await map.whenReady();
      if (dead) return;
      for (const l of gis.get().layers) if (l.kind === 'labels') setLayerInfo(l.id, { status: 'ready', source: 'Esri reference layer (OpenStreetMap and others)' });
      // workspace boundary
      if (!ws || !ws.geographies.length) { map.setData('workspace-boundary', null); setLayerInfo('workspace-boundary', { status: 'empty' }); }
      else {
        setLayerInfo('workspace-boundary', { status: 'loading' });
        const got = await Promise.all(ws.geographies.map((g) => getArea(g.id).catch(() => null)));
        if (dead) return;
        const feats = got.filter((a) => a?.geometry).map((a) => ({ type: 'Feature', properties: { id: a!.id, name: a!.name }, geometry: a!.geometry }));
        const fc = { type: 'FeatureCollection', features: feats };
        map.setData('workspace-boundary', fc);
        setLayerInfo('workspace-boundary', feats.length ? { status: 'ready', bbox: bboxOf(fc) || ws.bbox || null, features: feats.length, source: 'OpenStreetMap, via the FasalVerify geography service' }
          : { status: 'empty', bbox: ws.bbox || null, message: got.some((a) => !a) ? 'Some boundaries could not be loaded.' : undefined });
      }
    })();
    return () => { dead = true; };
  }, [map, wsKey]);
  useEffect(() => {
    if (!map) return;
    let dead = false;
    for (const l of gis.get().layers.filter((x) => x.kind === 'area' && x.areaId)) {
      if (gis.get().layerInfo[l.id]?.status === 'ready') continue;
      setLayerInfo(l.id, { status: 'loading' });
      getArea(l.areaId!).then(async (a) => {
        await map.whenReady(); if (dead) return;
        const fc = { type: 'FeatureCollection', features: a.geometry ? [{ type: 'Feature', properties: { id: a.id, name: a.name }, geometry: a.geometry }] : [] };
        map.setData(l.id, fc);
        setLayerInfo(l.id, a.geometry ? { status: 'ready', bbox: bboxOf(fc) || a.bbox || null, features: 1, source: a.attribution || 'OpenStreetMap' } : { status: 'empty', bbox: a.bbox || null });
      }).catch((e) => !dead && setLayerInfo(l.id, { status: 'error', message: geoMessage(e) }));
    }
    return () => { dead = true; };
  }, [map, areaKey]);
}

function MapControls({ ws, fs, toggleFs }: { ws: Workspace | null; fs: boolean; toggleFs: () => void }) {
  const map = mapHandle.use((s) => s.map);
  const bearing = gis.use((s) => s.camera?.bearing || 0);
  const basemap = gis.use((s) => s.basemap);
  const wsInfo = gis.use((s) => s.layerInfo['workspace-boundary']);
  const [locating, setLocating] = useState(false);
  const locate = () => {
    if (!navigator.geolocation) { toast('error', 'Location is not available in this browser'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => { setLocating(false); map?.flyTo({ lon: p.coords.longitude, lat: p.coords.latitude, zoom: 14 }); },
      (e) => { setLocating(false); toast('error', 'Could not get your location', e.code === 1 ? 'Location permission was denied.' : 'Your position could not be determined.'); }, { enableHighAccuracy: true, timeout: 10000 });
  };
  const Btn = ({ label, onClick, children, disabled, active }: { label: string; onClick?: () => void; children: React.ReactNode; disabled?: boolean; active?: boolean }) => (
    <button onClick={onClick} disabled={disabled || !map} aria-label={label} title={label}
      className={cn('grid h-9 w-9 place-items-center text-fg-2 transition hover:bg-surface-2 hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent', active && 'text-indigo')}>{children}</button>
  );
  const BI: Record<BasemapId, any> = { satellite: LuSatellite, streets: LuMap, terrain: LuMountain };
  return (
    <div className="absolute right-3 top-3 z-[6] flex flex-col gap-2">
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-surface shadow-[var(--shadow-pop)] ring-1 ring-line">
        <Btn label="Zoom in" onClick={() => map?.zoomBy(1)}><LuZoomIn className="h-4 w-4" /></Btn>
        <Btn label="Zoom out" onClick={() => map?.zoomBy(-1)}><LuMinus className="h-4 w-4" /></Btn>
        <Btn label="Reset north" onClick={() => map?.resetNorth()}><LuCompass className="h-4 w-4 transition-transform" style={{ transform: `rotate(${-bearing - 45}deg)` }} /></Btn>
      </div>
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-surface shadow-[var(--shadow-pop)] ring-1 ring-line">
        <Btn label="Zoom to workspace" disabled={!ws || !wsInfo?.bbox} onClick={() => wsInfo?.bbox && map?.fitBounds(wsInfo.bbox)}><LuFocus className="h-4 w-4" /></Btn>
        <Btn label="My location" onClick={locate}>{locating ? <Spinner className="h-4 w-4" /> : <LuLocateFixed className="h-4 w-4" />}</Btn>
        <Btn label={fs ? 'Exit full screen' : 'Full screen'} onClick={toggleFs}>{fs ? <LuShrink className="h-4 w-4" /> : <LuExpand className="h-4 w-4" />}</Btn>
      </div>
      <Popover className="w-56 p-1.5" trigger={({ toggle, ref, open }) => (
        <button ref={ref} onClick={toggle} aria-label="Basemap" title="Basemap" className={cn('grid h-9 w-9 place-items-center rounded-xl bg-surface text-fg-2 shadow-[var(--shadow-pop)] ring-1 ring-line transition hover:text-fg', open && 'text-indigo')}><LuLayers className="h-4 w-4" /></button>)}>
        {(close) => <>
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.12em] text-muted">Basemap</div>
          {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => { const I = BI[id]; return (
            <button key={id} onClick={() => { close(); gis.set({ basemap: id }); scheduleSave(); }} className={cn('flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-surface-2', basemap === id && 'bg-indigo/[0.06]')}>
              <I className={cn('h-4 w-4', basemap === id ? 'text-indigo' : 'text-muted')} /><span className="flex-1"><span className="block text-[12.5px] font-medium text-fg">{BASEMAPS[id].name}</span><span className="block text-[10.5px] text-muted">{BASEMAPS[id].description}</span></span>
              {basemap === id && <LuCheck className="h-3.5 w-3.5 text-indigo" />}
            </button>); })}
          <MenuSep />
          <MenuItem icon={LuLayers} onClick={() => { close(); openByType('layer-manager'); }}>Open Layer Manager</MenuItem>
        </>}
      </Popover>
    </div>
  );
}

function StatusBar() {
  const cursor = gis.use((s) => s.cursor);
  const zoom = gis.use((s) => s.camera?.zoom ?? s.zoom);
  const basemap = gis.use((s) => s.basemap);
  const saving = gis.use((s) => s.saving);
  const fmt = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? p : n}`;
  return (
    <div className="fv-statusbar pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex h-8 items-center gap-3 border-t border-line bg-surface/92 px-3 text-[11.5px] text-muted backdrop-blur">
      <span className="w-[150px] shrink-0" aria-hidden />{/* room for the scale bar */}
      <span className="flex items-center gap-1.5 font-mono tabular-nums text-fg-2" aria-label="Cursor position">
        <LuMapPin className="h-3 w-3 text-muted" />{cursor ? `${fmt(cursor.lat, 'N', 'S')}, ${fmt(cursor.lon, 'E', 'W')}` : 'Move the pointer over the map'}
      </span>
      <span className="hidden sm:inline">·</span>
      <span className="hidden tabular-nums sm:inline">Zoom {zoom.toFixed(1)}</span>
      <span className="hidden md:inline">·</span>
      <span className="hidden md:inline">{BASEMAPS[basemap].name}</span>
      <span className="flex-1" />
      <span className="flex items-center gap-1" title="Your widget layout, basemap, layers and view are saved for this workspace">
        {saving === 'saving' ? <><Spinner className="h-3 w-3" />Saving layout…</> : saving === 'error' ? <><LuCloudOff className="h-3 w-3 text-warning" />Layout saved on this device only</> : saving === 'saved' ? <><LuCloud className="h-3 w-3 text-success" />Layout saved</> : null}
      </span>
      <span className="w-[24px] shrink-0" aria-hidden />{/* room for the attribution button */}
    </div>
  );
}

function EngineMissing() {
  return (
    <div className="absolute inset-0 z-[3] grid place-items-center p-6">
      <div className="max-w-md rounded-2xl bg-surface p-6 text-center shadow-[var(--shadow-pop)] ring-1 ring-line">
        <LuMap className="mx-auto h-7 w-7 text-indigo" />
        <h2 className="mt-3 text-[16px] font-semibold text-fg">The map engine isn't installed yet</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted">MapLibre GL JS is downloaded by <code className="rounded bg-surface-2 px-1">npm install</code>. Stop the app and run <code className="rounded bg-surface-2 px-1">scripts\run-dev.ps1</code> again — it installs it and rebuilds. Widgets still work in the meantime.</p>
      </div>
    </div>
  );
}
