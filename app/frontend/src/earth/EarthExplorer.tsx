import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuHouse, LuPlus, LuMinus, LuLocateFixed, LuRotateCw, LuPause, LuSun, LuMaximize, LuChevronRight, LuChevronDown, LuX, LuMapPinned,
  LuFolderPlus, LuSettings, LuShield, LuLogOut, LuLayers, LuArrowUp, LuArchiveRestore, LuSparkles, LuCrosshair, LuInfo,
} from 'react-icons/lu';
import { api, cn, navigate, useQuery } from '../lib/core';
import { app, signOut, useCan } from '../lib/app';
import { MenuItem, MenuSep, Popover, Spinner, toast, toastError } from '../components/ui';
import { LogoMark } from '../shell/AppShell';
import { Area, earth, fmtAlt, fmtCoord, geoMessage, getArea, getChildren, listKey, loadList, PlaceHit, rememberPlace, refreshWorkspaces, setActive, Workspace } from './data';
import { Cam, defaultHome, Globe, HighlightArea } from './globe';
import { Btn, Glass, LevelTag, PlaceSearch } from './parts';
import { ICONS, Wizard } from './Wizard';
import { Manager } from './Manager';

type Panel = { kind: 'none' } | { kind: 'wizard'; area?: Area | null } | { kind: 'manage'; id: string } | { kind: 'place' };
type Engine = 'loading' | 'ready' | 'missing';

export default function EarthExplorer() {
  const user = app.use((s) => s.user)!;
  const can = useCan();
  const holder = useRef<HTMLDivElement>(null);
  const creditsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const globe = useRef<Globe | null>(null);
  const [engine, setEngine] = useState<Engine>('loading');
  const [cam, setCam] = useState<Cam | null>(null);
  const [spin, setSpin] = useState(true);
  const [sun, setSun] = useState(false);
  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [selected, setSelected] = useState<Area | null>(null);
  const [wsGeoms, setWsGeoms] = useState<Area[]>([]);
  const [introOn] = useState(() => { try { return !sessionStorage.getItem('fv.earthIntro'); } catch { return true; } });
  const list = useQuery<{ items: Workspace[] }>(listKey(), () => loadList(), { staleMs: 30000 });
  const activeId = earth.use((s) => s.activeId);
  const items = list.data?.items || [];
  const active = items.find((w) => w.id === activeId) || null;
  const activeRef = useRef<Workspace | null>(null); activeRef.current = active;
  const selectedRef = useRef<Area | null>(null); selectedRef.current = selected;
  const ready = useRef(false);

  // choose the most recently opened workspace if none is remembered (or it is gone)
  useEffect(() => {
    if (!list.data) return;
    if (!items.length) { if (activeId) setActive(null); return; }
    if (!active) setActive(items[0].id);
  }, [list.data]);

  // ---------------------------------------------------------------- globe lifecycle
  useEffect(() => {
    let g: Globe | null = null, dead = false;
    Globe.create(holder.current!, creditsRef.current!).then(async (gl) => {
      if (dead) { gl.destroy(); return; }
      g = gl; globe.current = gl; setEngine('ready');
      gl.onImageryIssue = (n) => toast('warning', `${n} imagery could not be loaded`, 'The built-in base imagery is shown instead. Check your internet connection.');
      gl.onCamera = (c) => { setCam(c); if (ready.current) scheduleSave(c); };
      const w = activeRef.current;
      const target: Cam | { bbox: number[] } = w?.map_state?.camera?.height ? { ...defaultHome(), ...w.map_state.camera } : w?.bbox ? { bbox: w.bbox } : defaultHome();
      if (introOn) { await gl.intro(target); try { sessionStorage.setItem('fv.earthIntro', '1'); } catch { /* ignore */ } }
      else if ('bbox' in target) await gl.flyToBBox(target.bbox, 1.6); else gl.setView(target);
      ready.current = true;
      setCam(gl.camera());
    }).catch(() => { if (!dead) setEngine('missing'); });
    return () => { dead = true; g?.destroy(); globe.current = null; };
  }, []);

  // ---------------------------------------------------------------- saving the view per workspace
  const saveTimer = useRef<any>();
  const scheduleSave = useCallback((c: Cam) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const w = activeRef.current;
      if (!w || !w.can_edit_map) return;
      api(`/workspaces/${w.id}/map-state`, { method: 'PUT', body: { camera: c, selected_area_id: selectedRef.current?.id || null } })
        .then((r: any) => { w.map_state = r.map_state; }).catch(() => {});
    }, 1800);
  }, []);

  // ---------------------------------------------------------------- highlights
  useEffect(() => {
    let live = true;
    if (!active) { setWsGeoms([]); return; }
    Promise.all(active.geographies.map((a) => getArea(a.id).catch(() => a))).then((r) => live && setWsGeoms(r));
    return () => { live = false; };
  }, [active?.id, active?.updated_at, active?.geographies.length]);

  useEffect(() => {
    if (engine !== 'ready' || !globe.current) return;
    const hl: HighlightArea[] = wsGeoms.filter((a) => a.id !== selected?.id).map((a) => ({ ...a, kind: 'workspace' }));
    if (selected) hl.push({ ...selected, kind: 'selected' });
    globe.current.setHighlights(hl);
  }, [engine, wsGeoms, selected]);

  // ---------------------------------------------------------------- actions
  const flyArea = (a: { bbox?: number[] | null; center?: { lat: number; lon: number } | null }) => {
    const g = globe.current;
    if (!g) return;
    if (a.bbox) g.flyToBBox(a.bbox, 2.8);
    else if (a.center) g.flyToCam({ ...defaultHome(), lon: a.center.lon, lat: a.center.lat, height: 60000 }, 2.8);
  };

  async function pickPlace(hit: PlaceHit) {
    rememberPlace(hit);
    if (hit.level === 'coordinate') {
      const a: Area = { ...hit, parents: [], geometry: null };
      setSelected(a); setPanel({ kind: 'place' }); flyArea(a);
      return;
    }
    try {
      const a = await getArea(hit.id);
      setSelected(a); setPanel((p) => (p.kind === 'wizard' ? p : { kind: 'place' })); flyArea(a);
    } catch (e) { toastError({ message: geoMessage(e) }, 'Could not open this place'); }
  }

  async function openWorkspace(w: Workspace) {
    setActive(w.id);
    setSelected(null);
    await refreshWorkspaces();
    const g = globe.current;
    if (!g) return;
    if (w.map_state?.camera?.height) g.flyToCam({ ...defaultHome(), ...w.map_state.camera }, 3);
    else if (w.bbox) g.flyToBBox(w.bbox, 3);
  }

  function goHome() {
    setSelected(null);
    if (panel.kind === 'place') setPanel({ kind: 'none' });
    globe.current?.flyToCam(defaultHome(), 2.6);
  }

  function locateMe() {
    if (!navigator.geolocation) { toast('warning', 'Location is not available in this browser'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { globe.current?.flyToCam({ ...defaultHome(), lon: p.coords.longitude, lat: p.coords.latitude, height: 250000 }, 3); },
      () => toast('warning', 'Location permission was not granted'),
      { timeout: 10000 },
    );
  }

  const crumbs = selected ? [...selected.parents.map((p) => p.name), selected.name] : active ? active.geographies.map((g) => g.name) : [];
  const initials = user.full_name.split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase();
  const wsIcon = (w: Workspace) => (w.icon && ICONS[w.icon]) || ICONS.sprout;

  return (
    <div ref={rootRef} data-theme="dark" className="fixed inset-0 overflow-hidden bg-[#01030A] text-[15px] text-white">
      <div ref={holder} className="fv-globe absolute inset-0" />
      {engine !== 'ready' && <div className="fv-space absolute inset-0" aria-hidden />}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#01030A]/85 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#01030A]/80 to-transparent" />

      {/* top bar */}
      <header className="absolute inset-x-0 top-0 z-20 flex items-center gap-4 px-5 py-4">
        <button onClick={goHome} className="flex shrink-0 items-center gap-3" aria-label="Back to the whole Earth">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-white shadow-[0_6px_20px_-6px_rgba(0,0,0,.6)]"><LogoMark className="h-9 w-9" /></span>
          <span className="hidden text-left leading-none md:block"><span className="fv-wordmark block text-[19px] text-white">FasalVerify <span className="fv-ai">AI</span></span><span className="mt-1 block text-[12.5px] font-medium text-white/65">Earth Explorer</span></span>
        </button>
        <PlaceSearch className="mx-auto w-full max-w-[560px]" onPick={pickPlace} />
        <WorkspaceSwitcher items={items} active={active} loading={!list.data}
          onOpen={openWorkspace} onNew={() => setPanel({ kind: 'wizard', area: null })}
          onManage={(id) => setPanel({ kind: 'manage', id })} iconFor={wsIcon} />
        <Popover trigger={({ toggle, ref }) => (
          <button ref={ref} onClick={toggle} aria-label="Account menu" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#6558F5] to-[#37C9E8] text-[14px] font-bold text-white ring-2 ring-white/20">{initials}</button>)} className="w-64">
          {(close) => <>
            <div className="px-3 py-2.5"><div className="text-[14px] font-semibold text-fg">{user.full_name}</div><div className="truncate text-[13px] text-muted">{user.email}</div></div>
            <MenuSep />
            <MenuItem icon={LuSettings} onClick={() => { close(); navigate('/settings'); }}>Settings</MenuItem>
            {can('users.view') && <MenuItem icon={LuShield} onClick={() => { close(); navigate('/admin/users'); }}>Administration</MenuItem>}
            <MenuSep />
            <MenuItem icon={LuLogOut} onClick={() => { close(); signOut(); }}>Sign out</MenuItem>
          </>}
        </Popover>
      </header>

      {/* side panel */}
      <div className="absolute bottom-24 left-5 top-[92px] z-10 w-[min(520px,calc(100vw-40px))]">
        {panel.kind === 'wizard' ? (
          <Wizard initialArea={panel.area} onClose={() => setPanel({ kind: 'none' })} onPreview={(a) => { setSelected(a); flyArea(a); }}
            onCreated={async (w) => { toast('success', 'Workspace created', w.name); setPanel({ kind: 'none' }); setSelected(null); await openWorkspace(w); }} />
        ) : panel.kind === 'manage' ? (
          <Manager id={panel.id} onClose={() => setPanel({ kind: 'none' })} onFly={(a) => flyArea(a)} onChanged={() => {}}
            onDeleted={() => { setPanel({ kind: 'none' }); if (activeId === panel.id) setActive(null); }}
            onOpen={(w) => { setPanel({ kind: 'manage', id: w.id }); openWorkspace(w); }} />
        ) : panel.kind === 'place' && selected ? (
          <PlacePanel area={selected} active={active} onClose={() => { setSelected(null); setPanel({ kind: 'none' }); }} onPick={(a) => { setSelected(a); flyArea(a); }}
            onCreate={() => setPanel({ kind: 'wizard', area: selected.has_boundary ? selected : null })}
            onAdded={async () => { await refreshWorkspaces(); }} />
        ) : list.data && !items.length ? (
          <Welcome name={user.full_name.split(' ')[0]} onCreate={() => setPanel({ kind: 'wizard', area: null })} />
        ) : null}
      </div>

      {/* globe controls */}
      <nav className="absolute right-5 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-white/12 bg-[#0A0F24]/70 p-1.5 backdrop-blur-xl" aria-label="Globe controls">
        {[
          [LuHouse, 'Whole Earth', goHome, false],
          [LuPlus, 'Zoom in', () => globe.current?.zoom(1), false],
          [LuMinus, 'Zoom out', () => globe.current?.zoom(-1), false],
          [LuLocateFixed, 'My location', locateMe, false],
          [spin ? LuPause : LuRotateCw, spin ? 'Stop rotation' : 'Rotate Earth', () => { const v = !spin; setSpin(v); if (globe.current) globe.current.spin = v; }, spin],
          [LuSun, sun ? 'Turn off day/night lighting' : 'Show day and night', () => { const v = !sun; setSun(v); globe.current?.setLighting(v); }, sun],
          [LuMaximize, 'Full screen', () => rootRef.current && (document.fullscreenElement ? document.exitFullscreen() : rootRef.current.requestFullscreen?.()), false],
        ].map(([I, label, fn, on]: any) => (
          <button key={label} onClick={fn} disabled={engine !== 'ready'} title={label} aria-label={label}
            className={cn('grid h-11 w-11 place-items-center rounded-xl text-white/80 transition hover:bg-white/12 hover:text-white disabled:opacity-35', on && 'text-[#9BE7FF]')}><I className="h-5 w-5" /></button>))}
      </nav>

      {/* breadcrumb, readout and credits */}
      <footer className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-4 px-5 pb-4">
        <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-white/12 bg-[#0A0F24]/70 px-3.5 py-2 text-[14px] backdrop-blur-xl" aria-label="Geographic context">
          <button onClick={goHome} className="font-semibold text-white/85 hover:text-white">Earth</button>
          {crumbs.map((c, i) => <React.Fragment key={i}><LuChevronRight className="h-4 w-4 shrink-0 text-white/40" /><span className={cn('truncate', i === crumbs.length - 1 ? 'font-semibold text-white' : 'text-white/70')}>{c}</span></React.Fragment>)}
          {active && !selected && <span className="ml-2 hidden truncate text-[13px] text-white/50 lg:inline">· {active.name}</span>}
        </div>
        {cam && <div className="hidden rounded-xl border border-white/12 bg-[#0A0F24]/70 px-3.5 py-2 text-[13px] tabular-nums text-white/75 backdrop-blur-xl md:block">{fmtCoord(cam.lat, cam.lon)} · Altitude {fmtAlt(cam.height)}</div>}
        <div ref={creditsRef} className="fv-credits max-w-[38vw] text-right" />
      </footer>

      {engine === 'loading' && <div className="absolute inset-0 z-[5] grid place-items-center"><div className="flex items-center gap-3 text-[15px] text-white/70"><Spinner className="h-5 w-5" />Starting the 3D Earth…</div></div>}
      {engine === 'missing' && <EngineMissing />}

      {introOn && <div className="pointer-events-none fixed inset-0 z-[60]" aria-hidden>
        <div className="fv-fade-black" /><div className="fv-letterbox top" /><div className="fv-letterbox bottom" />
        <div className="fv-earth-title absolute inset-0 grid place-items-center text-center">
          <div><div className="fv-wordmark text-[clamp(40px,5vw,72px)] text-white">FasalVerify <span className="fv-ai">AI</span></div>
            <div className="mt-2 text-[15px] font-semibold uppercase tracking-[.4em] text-white/70">Earth Explorer</div></div>
        </div>
      </div>}
    </div>
  );
}

function WorkspaceSwitcher({ items, active, loading, onOpen, onNew, onManage, iconFor }: {
  items: Workspace[]; active: Workspace | null; loading: boolean; onOpen: (w: Workspace) => void; onNew: () => void; onManage: (id: string) => void; iconFor: (w: Workspace) => any;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const archived = useQuery<{ items: Workspace[] }>(showArchived ? listKey('archived') : null, () => loadList('archived'), { staleMs: 0 });
  const AI = active ? iconFor(active) : LuLayers;
  return (
    <Popover className="w-[380px]" trigger={({ toggle, ref }) => (
      <button ref={ref} onClick={toggle} className="flex h-12 min-w-0 max-w-[300px] shrink-0 items-center gap-3 rounded-xl border border-white/12 bg-[#0A0F24]/75 px-3.5 text-left backdrop-blur-xl hover:bg-white/10">
        <AI className="h-5 w-5 shrink-0 text-[#A495FF]" />
        <span className="min-w-0"><span className="block truncate text-[14.5px] font-semibold text-white">{loading ? 'Loading…' : active ? active.name : 'No workspace'}</span>
          <span className="block truncate text-[12.5px] text-white/60">{active ? [active.season_label && `${active.season_label} ${active.season_year ?? ''}`, active.my_role_label].filter(Boolean).join(' · ') : 'Create one to begin'}</span></span>
        <LuChevronDown className="h-4 w-4 shrink-0 text-white/60" />
      </button>)}>
      {(close) => (
        <div className="p-1.5">
          <div className="px-2.5 pb-1.5 pt-1 text-[12px] font-semibold uppercase tracking-[.12em] text-muted">{showArchived ? 'Archived workspaces' : 'Your workspaces'}</div>
          <div className="max-h-[340px] overflow-y-auto">
            {(showArchived ? archived.data?.items || [] : items).map((w) => {
              const I = iconFor(w);
              return (
                <div key={w.id} className={cn('group flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-surface-2', active?.id === w.id && 'bg-indigo/12')}>
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => { close(); showArchived ? onManage(w.id) : onOpen(w); }}>
                    <I className="h-5 w-5 shrink-0 text-indigo-2" />
                    <span className="min-w-0"><span className="block truncate text-[14.5px] font-semibold text-fg">{w.name}</span>
                      <span className="block truncate text-[12.5px] text-muted">{w.geographies.map((g) => g.name).join(', ') || '—'} · {w.my_role_label}</span></span>
                  </button>
                  {!showArchived && <button onClick={() => { close(); onManage(w.id); }} className="rounded-md px-2 py-1 text-[12.5px] font-semibold text-muted opacity-0 hover:text-fg group-hover:opacity-100 focus:opacity-100">Manage</button>}
                  {showArchived && <LuArchiveRestore className="h-4 w-4 text-muted" />}
                </div>);
            })}
            {showArchived && archived.data && !archived.data.items.length && <p className="px-2.5 py-2 text-[14px] text-muted">No archived workspaces.</p>}
            {!showArchived && !items.length && !loading && <p className="px-2.5 py-2 text-[14px] text-muted">You have no workspaces yet.</p>}
          </div>
          <MenuSep />
          <MenuItem icon={LuFolderPlus} onClick={() => { close(); onNew(); }}>New workspace</MenuItem>
          <MenuItem icon={LuArchiveRestore} onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Show active workspaces' : 'Show archived'}</MenuItem>
        </div>)}
    </Popover>
  );
}

function PlacePanel({ area, active, onClose, onPick, onCreate, onAdded }: { area: Area; active: Workspace | null; onClose: () => void; onPick: (a: Area) => void; onCreate: () => void; onAdded: () => void }) {
  const [kids, setKids] = useState<Area[] | null>(null);
  const [kidsBusy, setKidsBusy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setKids(null); }, [area.id]);
  const isCoord = area.level === 'coordinate';
  const inActive = !!active?.geographies.some((g) => g.id === area.id);
  const canAdd = !!active && active.can_manage && area.has_boundary && !inActive && (active.scope_mode === 'multi' || active.geographies.length === 0);
  const open = async (id: string) => { setBusy(id); try { onPick(await getArea(id)); } catch (e) { toastError({ message: geoMessage(e) }); } finally { setBusy(null); } };
  return (
    <Glass className="fv-panel-in flex max-h-full flex-col">
      <div className="flex items-start gap-3 border-b border-white/10 px-6 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2"><LevelTag>{area.level_label}</LevelTag>{inActive && <span className="text-[12.5px] font-semibold text-[#F2C76E]">In this workspace</span>}</div>
          <h2 className="truncate text-[24px] font-bold tracking-[-0.02em] text-white">{area.name}</h2>
          {area.local_name && <p className="text-[14px] text-white/60">{area.local_name}</p>}
          {!!area.parents.length && <p className="mt-1 truncate text-[14px] text-white/65">{[...area.parents].reverse().map((p) => p.name).join(' · ')}</p>}
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><LuX className="h-5 w-5" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        <dl className="grid grid-cols-2 gap-3 text-[14px]">
          {area.center && <div><dt className="text-white/55">Centre</dt><dd className="tabular-nums text-white">{fmtCoord(area.center.lat, area.center.lon)}</dd></div>}
          {area.bbox && !isCoord && <div><dt className="text-white/55">Extent (W, S, E, N)</dt><dd className="tabular-nums text-white">{area.bbox.map((v) => v.toFixed(2)).join(', ')}</dd></div>}
          {!isCoord && <div><dt className="text-white/55">Boundary</dt><dd className="text-white">{area.has_boundary ? 'Available' : 'Point location only'}</dd></div>}
          {area.attribution && <div><dt className="text-white/55">Source</dt><dd className="text-white">{area.attribution}</dd></div>}
        </dl>
        <div className="flex flex-wrap gap-2">
          {area.parent_id && <Btn tone="outline" className="h-9" loading={busy === area.parent_id} onClick={() => open(area.parent_id!)}><LuArrowUp className="h-4 w-4" />Up to {area.parents[area.parents.length - 1]?.name || 'parent'}</Btn>}
          {!isCoord && area.level !== 'village' && !kids && <Btn tone="outline" className="h-9" loading={kidsBusy} onClick={async () => { setKidsBusy(true); try { setKids(await getChildren(area.id)); } catch (e) { toastError({ message: geoMessage(e) }); } finally { setKidsBusy(false); } }}><LuLayers className="h-4 w-4" />Show areas inside</Btn>}
        </div>
        {kids && (
          <div><div className="mb-2 text-[14px] font-semibold text-white/90">Inside {area.name} <span className="font-normal text-white/55">· {kids.length}</span></div>
            {!kids.length ? <p className="text-[14px] text-white/60">No smaller administrative areas are mapped here.</p>
              : <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1">{kids.map((k) => (
                  <button key={k.id} onClick={() => open(k.id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/8">
                    <span className="min-w-0 flex-1 truncate text-[15px] text-white">{k.name}</span><LevelTag>{k.level_label}</LevelTag>
                    {busy === k.id ? <Spinner className="h-4 w-4" /> : <LuChevronRight className="h-4 w-4 text-white/45" />}</button>))}</div>}
          </div>)}
      </div>
      {!isCoord && (
        <div className="flex flex-wrap gap-2 border-t border-white/10 px-6 py-4">
          {area.has_boundary && <Btn tone="primary" onClick={onCreate}><LuFolderPlus className="h-4 w-4" />Create workspace here</Btn>}
          {canAdd && <Btn tone="outline" loading={busy === 'add'} onClick={async () => { setBusy('add'); try { await api(`/workspaces/${active!.id}/geographies`, { method: 'POST', body: { area_id: area.id } }); toast('success', `Added to ${active!.name}`); onAdded(); } catch (e) { toastError(e); } finally { setBusy(null); } }}><LuPlus className="h-4 w-4" />Add to {active!.name}</Btn>}
        </div>)}
    </Glass>
  );
}

function Welcome({ name, onCreate }: { name: string; onCreate: () => void }) {
  return (
    <Glass className="fv-panel-in p-7">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#6558F5] to-[#37C9E8]"><LuSparkles className="h-6 w-6 text-white" /></div>
      <h2 className="mt-5 text-[28px] font-bold leading-tight tracking-[-0.02em] text-white">Welcome, {name}.</h2>
      <p className="mt-2 text-[16px] leading-relaxed text-white/75">Create your first workspace to choose the region you monitor, the season and your team. Everything is set by you — nothing is pre-filled.</p>
      <ul className="mt-5 space-y-2.5 text-[15px] text-white/80">
        {[[LuMapPinned, 'Pick one or several regions — country, state, district or village'], [LuCrosshair, 'The globe flies to your region and remembers your view'], [LuInfo, 'Invite colleagues with their own roles']].map(([I, t]: any) => (
          <li key={t} className="flex items-start gap-3"><I className="mt-0.5 h-5 w-5 shrink-0 text-[#9BE7FF]" />{t}</li>))}
      </ul>
      <Btn tone="primary" className="mt-6 h-12 w-full text-[16px]" onClick={onCreate}><LuFolderPlus className="h-5 w-5" />Create workspace</Btn>
      <p className="mt-3 text-center text-[13.5px] text-white/55">Or explore first — search any place above.</p>
    </Glass>
  );
}

function EngineMissing() {
  return (
    <div className="absolute left-1/2 top-[30%] z-[5] w-[min(560px,calc(100vw-40px))] -translate-x-1/2">
      <Glass className="p-6 text-center">
        <div className="text-[19px] font-bold text-white">The 3D Earth engine isn't installed yet</div>
        <p className="mt-2 text-[15px] leading-relaxed text-white/70">CesiumJS is downloaded the first time the app is set up with an internet connection. Stop the app and run <code className="rounded bg-white/10 px-1.5 py-0.5 text-[14px]">scripts\run-dev.ps1</code> again. Workspaces and place search keep working meanwhile.</p>
      </Glass>
    </div>
  );
}
