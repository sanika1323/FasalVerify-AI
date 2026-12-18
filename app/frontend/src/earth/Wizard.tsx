import React, { useEffect, useMemo, useState } from 'react';
import { LuSprout, LuWheat, LuSatellite, LuMap, LuGlobe, LuDroplets, LuMountain, LuLeaf, LuX, LuCheck, LuChevronRight, LuArrowUp, LuPlus, LuTrash2, LuMapPinned, LuInfo } from 'react-icons/lu';
import { api, cn, useQuery } from '../lib/core';
import { Spinner } from '../components/ui';
import { Area, GeoConfig, geoMessage, getArea, getChildren, PlaceHit, Workspace } from './data';
import { Btn, Glass, inputCls, Label, LevelTag, PlaceSearch } from './parts';

export const ICONS: Record<string, React.ComponentType<{ className?: string }>> = { sprout: LuSprout, wheat: LuWheat, satellite: LuSatellite, map: LuMap, globe: LuGlobe, water: LuDroplets, terrain: LuMountain, leaf: LuLeaf };
const STEPS = ['Basics', 'Geography', 'Role & team', 'Season', 'Review'];

export function seasonPeriod(kind: string, year: number): [string, string] {
  const y = String(year), y1 = String(year + 1);
  return ({ kharif: [`${y}-06-01`, `${y}-10-31`], rabi: [`${y}-11-01`, `${y1}-03-31`], zaid: [`${y}-03-01`, `${y}-06-15`], annual: [`${y}-01-01`, `${y}-12-31`] } as any)[kind] || ['', ''];
}

/** Drill down through the administrative hierarchy (or search) and pick areas for the workspace. */
export function GeoPicker({ mode, areas, setAreas, onPreview }: { mode: 'single' | 'multi'; areas: Area[]; setAreas: (a: Area[]) => void; onPreview: (a: Area) => void }) {
  const [stack, setStack] = useState<Area[]>([]);
  const [kids, setKids] = useState<Area[] | null>(null);
  const [kidsErr, setKidsErr] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const cur = stack[stack.length - 1];

  useEffect(() => {
    setKids(null); setKidsErr(null); setFilter('');
    if (!cur || cur.level === 'village' || cur.level === 'coordinate') return;
    let live = true;
    getChildren(cur.id).then((k) => live && setKids(k)).catch((e) => live && setKidsErr(geoMessage(e)));
    return () => { live = false; };
  }, [cur?.id]);

  async function open(id: string, replace = false) {
    setLoading(id); setErr(null);
    try {
      const a = await getArea(id);
      setStack((s) => (replace ? [a] : [...s, a]));
      onPreview(a);
    } catch (e) { setErr(geoMessage(e)); } finally { setLoading(null); }
  }
  const chosen = (id: string) => areas.some((a) => a.id === id);
  const add = (a: Area) => setAreas(mode === 'single' ? [a] : chosen(a.id) ? areas : [...areas, a]);
  const shown = (kids || []).filter((k) => k.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      <div>
        <Label hint={mode === 'single' ? 'Pick the one area this workspace covers.' : 'Add as many countries, states, districts or other areas as you need.'}>Selected {mode === 'single' ? 'area' : 'areas'}</Label>
        {areas.length ? (
          <div className="flex flex-wrap gap-2">{areas.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-2 rounded-xl border border-[#8B7CFF]/40 bg-[#6558F5]/18 py-1.5 pl-3 pr-1.5 text-[14px] text-white">
              <LuMapPinned className="h-4 w-4 text-[#B3A6FF]" />{a.name}<span className="text-white/55">· {a.level_label}</span>
              <button onClick={() => setAreas(areas.filter((x) => x.id !== a.id))} aria-label={`Remove ${a.name}`} className="rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white"><LuX className="h-3.5 w-3.5" /></button>
            </span>))}</div>
        ) : <p className="rounded-xl border border-dashed border-white/18 px-3.5 py-3 text-[14px] text-white/60">Nothing selected yet. Search for a place or start with a country below.</p>}
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
        {!cur ? (
          <>
            <Label hint="Start with a country, then go down to states, districts, talukas and villages. Or search any place directly.">Find an area</Label>
            <PlaceSearch compact onPick={(p: PlaceHit) => (p.level === 'coordinate' ? setErr('Coordinates have no boundary. Choose an administrative area.') : open(p.id, true))} />
          </>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-1 text-[13px] text-white/60">
              <button className="hover:text-white" onClick={() => setStack([])}>All places</button>
              {cur.parents.map((p, i) => <React.Fragment key={i}><LuChevronRight className="h-3.5 w-3.5" /><span>{p.name}</span></React.Fragment>)}
              <LuChevronRight className="h-3.5 w-3.5" /><span className="text-white">{cur.name}</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-3">
              <div className="min-w-0 flex-1"><div className="truncate text-[17px] font-semibold text-white">{cur.name}</div><div className="mt-0.5 flex items-center gap-2 text-[13px] text-white/60"><LevelTag>{cur.level_label}</LevelTag>{cur.has_boundary ? 'Boundary available' : 'No boundary — shown as a point'}</div></div>
              {chosen(cur.id) ? <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#86EFC0]"><LuCheck className="h-4 w-4" />Added</span>
                : <Btn tone="primary" className="h-9 px-3" onClick={() => add(cur)} disabled={!cur.has_boundary}><LuPlus className="h-4 w-4" />{mode === 'single' ? 'Choose' : 'Add'}</Btn>}
            </div>
            <div className="mt-2 flex gap-2">
              {cur.parent_id && <Btn tone="ghost" className="h-9 px-2.5 text-[13.5px]" onClick={() => { setStack((s) => s.slice(0, -1)); if (stack.length < 2) open(cur.parent_id!, true); else onPreview(stack[stack.length - 2]); }}><LuArrowUp className="h-4 w-4" />Up one level</Btn>}
              <Btn tone="ghost" className="h-9 px-2.5 text-[13.5px]" onClick={() => setStack([])}>Search elsewhere</Btn>
            </div>
            {cur.level !== 'village' && (
              <div className="mt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-white/90">Inside {cur.name}{kids ? <span className="font-normal text-white/55"> · {kids.length}</span> : null}</span>
                  {kids && kids.length > 8 && <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" aria-label="Filter areas" className={cn(inputCls, 'h-9 w-40 text-[14px]')} />}
                </div>
                {kidsErr ? <p className="text-[14px] text-[#FFB4AA]">{kidsErr}</p>
                  : !kids ? <p className="flex items-center gap-2 py-2 text-[14px] text-white/65"><Spinner className="h-4 w-4" />Loading areas from OpenStreetMap — large regions can take a little while…</p>
                  : !kids.length ? <p className="text-[14px] text-white/60">No smaller administrative areas are mapped inside {cur.name}.</p>
                  : <div className="max-h-[240px] space-y-1 overflow-y-auto pr-1">{shown.map((k) => (
                      <button key={k.id} onClick={() => open(k.id)} disabled={!!loading}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/8 disabled:opacity-60">
                        <span className="min-w-0 flex-1 truncate text-[15px] text-white">{k.name}{chosen(k.id) && <LuCheck className="ml-1.5 inline h-4 w-4 text-[#86EFC0]" />}</span>
                        <LevelTag>{k.level_label}</LevelTag>
                        {loading === k.id ? <Spinner className="h-4 w-4 text-white/60" /> : <LuChevronRight className="h-4 w-4 text-white/45" />}
                      </button>))}</div>}
              </div>)}
          </>)}
        {err && <p className="mt-2 text-[14px] text-[#FFB4AA]">{err}</p>}
        {loading && !cur && <p className="mt-2 flex items-center gap-2 text-[14px] text-white/65"><Spinner className="h-4 w-4" />Loading boundary…</p>}
      </div>
    </div>
  );
}

type Draft = { name: string; description: string; purpose: string; icon: string; mode: 'single' | 'multi'; areas: Area[]; fn: string;
  members: { email: string; role: string }[]; season: string; year: number; start: string; end: string };

export function Wizard({ initialArea, onClose, onCreated, onPreview }: { initialArea?: Area | null; onClose: () => void; onCreated: (w: Workspace) => void; onPreview: (a: Area) => void }) {
  const cfg = useQuery<GeoConfig>('geo:config', () => api('/geo/config'), { staleMs: 3600_000 });
  const thisYear = new Date().getFullYear();
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>({ name: '', description: '', purpose: '', icon: 'sprout', mode: 'single', areas: initialArea ? [initialArea] : [], fn: '',
    members: [], season: '', year: thisYear, start: '', end: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [mEmail, setMEmail] = useState('');
  const [mRole, setMRole] = useState('gis_analyst');
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const roles = (cfg.data?.roles || []).filter((r) => r.id !== 'owner');

  const stepError = useMemo(() => {
    if (step === 0 && d.name.trim().length < 2) return 'Give the workspace a name (at least 2 characters).';
    if (step === 1 && !d.areas.length) return 'Choose at least one area.';
    if (step === 1 && d.mode === 'single' && d.areas.length > 1) return 'A single-region workspace covers exactly one area.';
    if (step === 3 && d.season === 'custom' && !(d.start && d.end)) return 'Choose the start and end of the monitoring period.';
    if (step === 3 && d.start && d.end && d.end < d.start) return 'The period must end after it starts.';
    return null;
  }, [step, d]);

  function pickSeason(kind: string, year = d.year) {
    const [s, e] = seasonPeriod(kind, year);
    set({ season: kind, year, ...(kind === 'custom' ? {} : { start: s, end: e }) });
  }

  async function create() {
    setBusy(true); setErrs({});
    try {
      const w = await api<Workspace>('/workspaces', { method: 'POST', body: {
        name: d.name.trim(), description: d.description.trim() || undefined, purpose: d.purpose.trim() || undefined, icon: d.icon, scope_mode: d.mode,
        area_ids: d.areas.map((a) => a.id), function: d.fn || undefined, season_kind: d.season || undefined, season_year: d.season ? d.year : undefined,
        period_start: d.start || undefined, period_end: d.end || undefined, members: d.members } });
      onCreated(w);
    } catch (e: any) {
      const map: Record<string, string> = {};
      (Array.isArray(e?.details) ? e.details : []).forEach((x: any) => { map[x.field] = x.message; });
      map._ = e?.message || 'Could not create the workspace.';
      setErrs(map);
      if (map.name) setStep(0); else if (map.area_ids) setStep(1); else if (map.members) setStep(2); else if (map.period_start || map.period_end) setStep(3);
    } finally { setBusy(false); }
  }

  const Icon = ICONS[d.icon] || LuSprout;
  return (
    <Glass className="fv-panel-in flex h-full flex-col">
      <div className="border-b border-white/10 px-6 pb-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div><div className="text-[13px] font-semibold uppercase tracking-[.14em] text-[#A495FF]">New workspace</div><h2 className="mt-1 text-[24px] font-bold tracking-[-0.02em] text-white">{STEPS[step]}</h2></div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><LuX className="h-5 w-5" /></button>
        </div>
        <ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}><button onClick={() => i < step && setStep(i)} disabled={i > step} className="w-full text-left" aria-current={i === step ? 'step' : undefined}>
              <span className={cn('block h-1.5 rounded-full transition-colors', i < step ? 'bg-[#8B7CFF]' : i === step ? 'bg-gradient-to-r from-[#8B7CFF] to-[#5EE7FF]' : 'bg-white/12')} />
              <span className={cn('mt-1.5 block truncate text-[12.5px]', i === step ? 'font-semibold text-white' : 'text-white/55')}>{i + 1}. {s}</span>
            </button></li>))}
        </ol>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
        {step === 0 && <>
          <div><Label htmlFor="wn" error={errs.name}>Workspace name</Label><input id="wn" autoFocus value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} placeholder="e.g. Nagpur Kharif Monitoring 2026" className={inputCls} /></div>
          <div><Label htmlFor="wd" hint="Optional">Description</Label><textarea id="wd" value={d.description} onChange={(e) => set({ description: e.target.value })} maxLength={600} rows={3} placeholder="What is this workspace for?" className={cn(inputCls, 'h-auto py-2.5')} /></div>
          <div><Label htmlFor="wp" hint="Optional — e.g. crop verification, monitoring, research">Project purpose</Label><input id="wp" value={d.purpose} onChange={(e) => set({ purpose: e.target.value })} maxLength={200} className={inputCls} /></div>
          <div><Label hint="Optional">Icon</Label>
            <div className="flex flex-wrap gap-2">{Object.entries(ICONS).map(([k, I]) => (
              <button key={k} onClick={() => set({ icon: k })} aria-label={k} aria-pressed={d.icon === k}
                className={cn('grid h-11 w-11 place-items-center rounded-xl border transition', d.icon === k ? 'border-[#8B7CFF] bg-[#6558F5]/25 text-white' : 'border-white/12 text-white/65 hover:bg-white/8')}><I className="h-5 w-5" /></button>))}</div>
          </div>
        </>}

        {step === 1 && <>
          <div><Label>Coverage</Label>
            <div className="grid grid-cols-2 gap-2">{([['single', 'Single region', 'One country, state, district…'], ['multi', 'Multi-region', 'Several areas together']] as const).map(([k, t, s]) => (
              <button key={k} onClick={() => set({ mode: k, areas: k === 'single' ? d.areas.slice(0, 1) : d.areas })} aria-pressed={d.mode === k}
                className={cn('rounded-xl border p-3 text-left transition', d.mode === k ? 'border-[#8B7CFF] bg-[#6558F5]/18' : 'border-white/12 hover:bg-white/6')}>
                <div className="text-[15px] font-semibold text-white">{t}</div><div className="text-[13px] text-white/60">{s}</div></button>))}</div>
          </div>
          <GeoPicker mode={d.mode} areas={d.areas} setAreas={(areas) => set({ areas })} onPreview={onPreview} />
          {errs.area_ids && <p className="text-[14px] text-[#FFB4AA]">{errs.area_ids}</p>}
        </>}

        {step === 2 && <>
          <div className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3.5 text-[14px] text-white/80"><LuInfo className="mt-0.5 h-5 w-5 shrink-0 text-[#5EE7FF]" />
            <p>You will be the <b className="text-white">Workspace Owner</b> because you are creating it. What each person may do is decided and checked by the server, not by this form.</p></div>
          <div><Label htmlFor="fn" hint="Optional — tailors the workspace to how you work.">Your main function</Label>
            <select id="fn" value={d.fn} onChange={(e) => set({ fn: e.target.value })} className={inputCls}>
              <option value="" className="bg-[#0B1029]">Choose…</option>{roles.map((r) => <option key={r.id} value={r.id} className="bg-[#0B1029]">{r.name}</option>)}</select></div>
          <div>
            <Label hint="Optional. People must already have a FasalVerify AI account." error={errs.members}>Team members</Label>
            <div className="flex gap-2">
              <input value={mEmail} onChange={(e) => setMEmail(e.target.value)} type="email" placeholder="colleague@example.com" aria-label="Member email" className={cn(inputCls, 'flex-1')} />
              <select value={mRole} onChange={(e) => setMRole(e.target.value)} aria-label="Member role" className={cn(inputCls, 'w-48')}>{roles.map((r) => <option key={r.id} value={r.id} className="bg-[#0B1029]">{r.name}</option>)}</select>
              <Btn tone="outline" className="h-11" disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mEmail.trim()) || d.members.some((m) => m.email === mEmail.trim().toLowerCase())}
                onClick={() => { set({ members: [...d.members, { email: mEmail.trim().toLowerCase(), role: mRole }] }); setMEmail(''); }}><LuPlus className="h-4 w-4" />Add</Btn>
            </div>
            <div className="mt-2 space-y-1.5">{d.members.map((m) => (
              <div key={m.email} className="flex items-center gap-3 rounded-lg bg-white/[0.05] px-3 py-2 text-[14.5px]">
                <span className="min-w-0 flex-1 truncate text-white">{m.email}</span><span className="text-white/65">{roles.find((r) => r.id === m.role)?.name}</span>
                <button onClick={() => set({ members: d.members.filter((x) => x.email !== m.email) })} aria-label={`Remove ${m.email}`} className="rounded p-1 text-white/55 hover:text-white"><LuTrash2 className="h-4 w-4" /></button>
              </div>))}</div>
          </div>
        </>}

        {step === 3 && <>
          <div><Label hint="Optional, but needed later for season-based analysis.">Agricultural season</Label>
            <div className="grid grid-cols-2 gap-2">{(cfg.data?.seasons || []).map((s) => (
              <button key={s.id} onClick={() => pickSeason(s.id)} aria-pressed={d.season === s.id}
                className={cn('rounded-xl border px-3.5 py-3 text-left text-[15px] font-semibold transition', d.season === s.id ? 'border-[#8B7CFF] bg-[#6558F5]/20 text-white' : 'border-white/12 text-white/85 hover:bg-white/6')}>{s.name}</button>))}</div>
          </div>
          {d.season && <>
            <div><Label htmlFor="yr">Year</Label>
              <select id="yr" value={d.year} onChange={(e) => pickSeason(d.season, Number(e.target.value))} className={inputCls}>
                {Array.from({ length: 7 }, (_, i) => thisYear - 3 + i).map((y) => <option key={y} value={y} className="bg-[#0B1029]">{y}{d.season === 'rabi' ? `–${String(y + 1).slice(2)}` : ''}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="ps" error={errs.period_start}>Monitoring starts</Label><input id="ps" type="date" value={d.start} onChange={(e) => set({ start: e.target.value })} className={cn(inputCls, '[color-scheme:dark]')} /></div>
              <div><Label htmlFor="pe" error={errs.period_end}>Monitoring ends</Label><input id="pe" type="date" value={d.end} onChange={(e) => set({ end: e.target.value })} className={cn(inputCls, '[color-scheme:dark]')} /></div>
            </div>
            {d.season !== 'custom' && <p className="text-[13px] text-white/55">Typical dates are suggested. Adjust them to match your monitoring plan.</p>}
          </>}
        </>}

        {step === 4 && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.05] p-4">
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-[#6558F5] to-[#37C9E8] text-white"><Icon className="h-6 w-6" /></div>
              <div className="min-w-0"><div className="truncate text-[18px] font-bold text-white">{d.name}</div>{d.purpose && <div className="text-[14px] text-white/65">{d.purpose}</div>}</div>
            </div>
            {[
              ['Coverage', `${d.mode === 'single' ? 'Single region' : 'Multi-region'} · ${d.areas.map((a) => `${a.name} (${a.level_label})`).join(', ')}`],
              ['Your role', `Workspace Owner${d.fn ? ` · ${roles.find((r) => r.id === d.fn)?.name}` : ''}`],
              ['Team', d.members.length ? d.members.map((m) => `${m.email} — ${roles.find((r) => r.id === m.role)?.name}`).join('; ') : 'Just you for now'],
              ['Season', d.season ? `${cfg.data?.seasons.find((s) => s.id === d.season)?.name} ${d.year}${d.start ? ` · ${d.start} → ${d.end}` : ''}` : 'Not set'],
              ['Description', d.description || '—'],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[120px_1fr] gap-3 border-b border-white/8 pb-2.5 text-[14.5px]"><span className="text-white/55">{k}</span><span className="text-white">{v}</span></div>))}
          </div>)}
        {errs._ && <p className="rounded-xl border border-[#FF8A7A]/30 bg-[#FF8A7A]/10 px-3.5 py-2.5 text-[14px] text-[#FFC2B8]">{errs._}</p>}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-white/10 px-6 py-4">
        <Btn tone="ghost" onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? 'Back' : 'Cancel'}</Btn>
        <div className="flex items-center gap-3">
          {stepError && <span className="hidden max-w-[220px] text-right text-[13px] text-white/60 sm:block">{stepError}</span>}
          {step < 4 ? <Btn tone="primary" disabled={!!stepError} onClick={() => setStep(step + 1)}>Continue<LuChevronRight className="h-4 w-4" /></Btn>
            : <Btn tone="primary" loading={busy} onClick={create}><LuCheck className="h-4 w-4" />Create workspace</Btn>}
        </div>
      </div>
    </Glass>
  );
}
