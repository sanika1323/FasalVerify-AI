import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuHouse, LuPlus, LuMinus, LuLocateFixed, LuRotateCw, LuPause, LuSun, LuMaximize, LuChevronRight, LuChevronDown, LuX, LuMapPinned,
  LuFolderPlus, LuSettings, LuShield, LuLogOut, LuLayers, LuArrowUp, LuArchiveRestore, LuSparkles, LuCrosshair, LuInfo,
} from 'react-icons/lu';
import { api, cn, navigate, useLocation, useQuery } from '../lib/core';
import { app } from '../lib/app';
import { MenuItem, MenuSep, Popover, Spinner, toast, toastError } from '../components/ui';
import { CreateWorkspaceDialog } from '../pages/Workspaces';
import { Area, earth, fmtAlt, fmtCoord, geoMessage, getArea, getChildren, listKey, loadList, PlaceHit, rememberPlace, refreshWorkspaces, setActive, Workspace } from './data';
import { Cam, defaultHome, Globe, HighlightArea } from './globe';
import { Btn, Glass, LevelTag, PlaceSearch } from './parts';
import { ICONS } from './Wizard';
import { SetupPanel } from './Setup';
import { Manager } from './Manager';

type Panel = { kind: 'none' } | { kind: 'manage'; id: string } | { kind: 'place' };
type Engine = 'loading' | 'ready' | 'missing';

export default function EarthExplorer() {
  const user = app.use((s) => s.user)!;
  const { query } = useLocation();
  const setupId = query.get('setup');
  const [creating, setCreating] = useState<Area | null | false>(false);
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
  const saveTimer = useRef<any>(null);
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
      setSelected(a); if (!setupId) setPanel({ kind: 'place' }); flyArea(a);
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
  const wsIcon = (w: Workspace) => (w.icon && ICONS[w.icon]) || ICONS.sprout;

  return (
    <div ref={rootRef} className="fv-earth relative h-full w-full overflow-hidden bg-[#01030A] text-[15px] text-hud">
      <div ref={holder} className="fv-globe absolute inset-0" />
      {engine !== 'ready' && <div className="fv-space absolute inset-0" aria-hidden />}
      <div className="fv-earth-shade-top pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#01030A]/70 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#01030A]/70 to-transparent" />

      {/* top bar */}
      <div className="absolute inset-x-0 top-0 z-20 flex items-center gap-3 px-4 py-4 sm:px-5">
        <PlaceSearch className="w-full max-w-[540px]" onPick={pickPlace} />
        <div className="flex-1" />
        <WorkspaceSwitcher items={items} active={active} loading={!list.data}
          onOpen={openWorkspace} onNew={() => setCreating(null)}
          onManage={(id) => setPanel({ kind: 'manage', id })} iconFor={wsIcon} />
      </div>

      {/* side panel */}
      <div className="absolute bottom-24 left-4 top-[84px] z-10 w-[min(500px,calc(100%-96px))] sm:left-5">
        {setupId ? (
          <SetupPanel id={setupId} initialAreaId={query.get('area')} onPreview={(a) => { setSelected(a); flyArea(a); }}
            onDone={(w) => { setSelected(null); if (w) { setActive(w.id); toast('success', 'Workspace is ready', `“${w.name}” is now active.`); navigate('/map', { replace: true }); } else navigate('/earth', { replace: true }); }} />
        ) : panel.kind === 'manage' ? (
          <Manager id={panel.id} onClose={() => setPanel({ kind: 'none' })} onFly={(a) => flyArea(a)} onChanged={() => {}}
            onDeleted={() => { setPanel({ kind: 'none' }); if (activeId === panel.id) setActive(null); }}
            onOpen={(w) => { setPanel({ kind: 'manage', id: w.id }); openWorkspace(w); }} />
        ) : panel.kind === 'place' && selected ? (
          <PlacePanel area={selected} active={active} onClose={() => { setSelected(null); setPanel({ kind: 'none' }); }} onPick={(a) => { setSelected(a); flyArea(a); }}
            onCreate={() => setCreating(selected.has_boundary ? selected : null)}
            onAdded={async () => { await refreshWorkspaces(); }} />
        ) : list.data && !items.length ? (
          <Welcome name={user.full_name.split(' ')[0]} onCreate={() => setCreating(null)} />
        ) : null}
      </div>
      <CreateWorkspaceDialog open={creating !== false} onClose={() => setCreating(false)} initialAreaId={creating ? creating.id : undefined} />

      {/* globe controls */}
      <nav className="absolute right-5 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-hud/12 bg-panel/[0.9] p-1.5 backdrop-blur-xl" aria-label="Globe controls">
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
            className={cn('grid h-11 w-11 place-items-center rounded-xl text-hud/80 transition hover:bg-hud/12 hover:text-hud disabled:opacity-35', on && 'text-cyan')}><I className="h-5 w-5" /></button>))}
      </nav>

      {/* breadcrumb, readout and credits */}
      <footer className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-4 px-5 pb-4">
        <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-hud/12 bg-panel/[0.9] px-3.5 py-2 text-[14px] backdrop-blur-xl" aria-label="Geographic context">
          <button onClick={goHome} className="font-semibold text-hud/85 hover:text-hud">Earth</button>
          {crumbs.map((c, i) => <React.Fragment key={i}><LuChevronRight className="h-4 w-4 shrink-0 text-hud/40" /><span className={cn('truncate', i === crumbs.length - 1 ? 'font-semibold text-hud' : 'text-hud/70')}>{c}</span></React.Fragment>)}
          {active && !selected && <span className="ml-2 hidden truncate text-[13px] text-hud/50 lg:inline">· {active.name}</span>}
        </div>
        {cam && <div className="hidden rounded-xl border border-hud/12 bg-panel/[0.9] px-3.5 py-2 text-[13px] tabular-nums text-hud/75 backdrop-blur-xl md:block">{fmtCoord(cam.lat, cam.lon)} · Altitude {fmtAlt(cam.height)}</div>}
        <div ref={creditsRef} className="fv-credits max-w-[38vw] text-right" />
      </footer>

      {engine === 'loading' && <div className="absolute inset-0 z-[5] grid place-items-center"><div className="flex items-center gap-3 rounded-full bg-black/40 px-4 py-2 text-[15px] text-white/80 backdrop-blur"><Spinner className="h-5 w-5" />Starting the 3D Earth…</div></div>}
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
    <Popover className="w-[380px]" trigger={({ toggle, ref, open }) => (
      <button ref={ref} onClick={toggle} aria-expanded={open} className="fv-earth-glass flex h-12 min-w-0 max-w-[300px] shrink-0 items-center gap-3 rounded-xl border border-hud/12 px-3.5 text-left backdrop-blur-xl transition">
        <AI className="h-5 w-5 shrink-0 text-violet" />
        <span className="min-w-0"><span className="block truncate text-[14.5px] font-semibold text-hud">{loading ? 'Loading…' : active ? active.name : 'No workspace'}</span>
          <span className="block truncate text-[12.5px] text-hud/60">{active ? [active.season_label && `${active.season_label} ${active.season_year ?? ''}`, active.my_role_label].filter(Boolean).join(' · ') : 'Create one to begin'}</span></span>
        <LuChevronDown className="h-4 w-4 shrink-0 text-hud/60" />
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
      <div className="flex items-start gap-3 border-b border-hud/10 px-6 pb-4 pt-5">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2"><LevelTag>{area.level_label}</LevelTag>{inActive && <span className="text-[12.5px] font-semibold text-gold">In this workspace</span>}</div>
          <h2 className="truncate text-[24px] font-bold tracking-[-0.02em] text-hud">{area.name}</h2>
          {area.local_name && <p className="text-[14px] text-hud/60">{area.local_name}</p>}
          {!!area.parents.length && <p className="mt-1 truncate text-[14px] text-hud/65">{[...area.parents].reverse().map((p) => p.name).join(' · ')}</p>}
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-hud/60 hover:bg-hud/10 hover:text-hud"><LuX className="h-5 w-5" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        <dl className="grid grid-cols-2 gap-3 text-[14px]">
          {area.center && <div><dt className="text-hud/55">Centre</dt><dd className="tabular-nums text-hud">{fmtCoord(area.center.lat, area.center.lon)}</dd></div>}
          {area.bbox && !isCoord && <div><dt className="text-hud/55">Extent (W, S, E, N)</dt><dd className="tabular-nums text-hud">{area.bbox.map((v) => v.toFixed(2)).join(', ')}</dd></div>}
          {!isCoord && <div><dt className="text-hud/55">Boundary</dt><dd className="text-hud">{area.has_boundary ? 'Available' : 'Point location only'}</dd></div>}
          {area.attribution && <div><dt className="text-hud/55">Source</dt><dd className="text-hud">{area.attribution}</dd></div>}
        </dl>
        <div className="flex flex-wrap gap-2">
          {area.parent_id && <Btn tone="outline" className="h-9" loading={busy === area.parent_id} onClick={() => open(area.parent_id!)}><LuArrowUp className="h-4 w-4" />Up to {area.parents[area.parents.length - 1]?.name || 'parent'}</Btn>}
          {!isCoord && area.level !== 'village' && !kids && <Btn tone="outline" className="h-9" loading={kidsBusy} onClick={async () => { setKidsBusy(true); try { setKids(await getChildren(area.id)); } catch (e) { toastError({ message: geoMessage(e) }); } finally { setKidsBusy(false); } }}><LuLayers className="h-4 w-4" />Show areas inside</Btn>}
        </div>
        {kids && (
          <div><div className="mb-2 text-[14px] font-semibold text-hud/90">Inside {area.name} <span className="font-normal text-hud/55">· {kids.length}</span></div>
            {!kids.length ? <p className="text-[14px] text-hud/60">No smaller administrative areas are mapped here.</p>
              : <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1">{kids.map((k) => (
                  <button key={k.id} onClick={() => open(k.id)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-hud/8">
                    <span className="min-w-0 flex-1 truncate text-[15px] text-hud">{k.name}</span><LevelTag>{k.level_label}</LevelTag>
                    {busy === k.id ? <Spinner className="h-4 w-4" /> : <LuChevronRight className="h-4 w-4 text-hud/45" />}</button>))}</div>}
          </div>)}
      </div>
      {!isCoord && (
        <div className="flex flex-wrap gap-2 border-t border-hud/10 px-6 py-4">
          {area.has_boundary && <Btn tone="primary" onClick={onCreate}><LuFolderPlus className="h-4 w-4" />Create workspace here</Btn>}
          {canAdd && <Btn tone="outline" loading={busy === 'add'} onClick={async () => { setBusy('add'); try { await api(`/workspaces/${active!.id}/geographies`, { method: 'POST', body: { area_id: area.id } }); toast('success', `Added to ${active!.name}`); onAdded(); } catch (e) { toastError(e); } finally { setBusy(null); } }}><LuPlus className="h-4 w-4" />Add to {active!.name}</Btn>}
        </div>)}
    </Glass>
  );
}

function Welcome({ name, onCreate }: { name: string; onCreate: () => void }) {
  return (
    <Glass className="fv-panel-in p-7">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-indigo to-cyan"><LuSparkles className="h-6 w-6 text-white" /></div>
      <h2 className="mt-5 text-[28px] font-bold leading-tight tracking-[-0.02em] text-hud">Welcome, {name}.</h2>
      <p className="mt-2 text-[16px] leading-relaxed text-hud/75">Create your first workspace to choose the region you monitor, the season and your team. Everything is set by you — nothing is pre-filled.</p>
      <ul className="mt-5 space-y-2.5 text-[15px] text-hud/80">
        {[[LuMapPinned, 'Pick one or several regions — country, state, district or village'], [LuCrosshair, 'The globe flies to your region and remembers your view'], [LuInfo, 'Invite colleagues with their own roles']].map(([I, t]: any) => (
          <li key={t} className="flex items-start gap-3"><I className="mt-0.5 h-5 w-5 shrink-0 text-cyan" />{t}</li>))}
      </ul>
      <Btn tone="primary" className="mt-6 h-12 w-full text-[16px]" onClick={onCreate}><LuFolderPlus className="h-5 w-5" />Create workspace</Btn>
      <p className="mt-3 text-center text-[13.5px] text-hud/55">Or explore first — search any place above.</p>
    </Glass>
  );
}

function EngineMissing() {
  return (
    <div className="absolute left-1/2 top-[30%] z-[5] w-[min(560px,calc(100vw-40px))] -translate-x-1/2">
      <Glass className="p-6 text-center">
        <div className="text-[19px] font-bold text-hud">The 3D Earth engine isn't installed yet</div>
        <p className="mt-2 text-[15px] leading-relaxed text-hud/70">CesiumJS is downloaded the first time the app is set up with an internet connection. Stop the app and run <code className="rounded bg-hud/10 px-1.5 py-0.5 text-[14px]">scripts\run-dev.ps1</code> again. Workspaces and place search keep working meanwhile.</p>
      </Glass>
    </div>
  );
}
