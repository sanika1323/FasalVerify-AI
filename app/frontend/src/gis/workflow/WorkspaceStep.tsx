import React, { useEffect, useMemo, useState } from 'react';
import { LuSparkles, LuFolderOpen, LuMapPin, LuLayers, LuCheck, LuX, LuSearch, LuCrosshair, LuArrowRight, LuGlobe } from 'react-icons/lu';
import { api, cn, navigate, timeAgo, useDebounced } from '../../lib/core';
import { Spinner, toast } from '../../components/ui';
import { geoMessage, getChildren, refreshWorkspaces, searchPlaces, setActive, type Area, type PlaceHit, type Workspace } from '../../earth/data';
import { go } from '../store';
import { mapHandle } from '../map';
import { Footer, Primary, Section, StepHeader } from './shared';

const inputCls = 'h-9 w-full rounded-lg bg-surface px-3 text-[13px] text-fg outline-none ring-1 ring-line transition placeholder:text-faint focus:ring-2 focus:ring-indigo/50';
const Label = ({ children, htmlFor, hint }: { children: React.ReactNode; htmlFor?: string; hint?: string }) => (
  <label htmlFor={htmlFor} className="mb-1 flex items-baseline justify-between text-[12px] font-medium text-fg-2">{children}{hint && <span className="font-normal text-faint">{hint}</span>}</label>
);

/** The workspace step: create a new workspace, or open an existing one. */
export function WorkspaceStep({ items, loading, hasActive }: { items: Workspace[]; loading: boolean; hasActive: boolean }) {
  const [tab, setTab] = useState<'create' | 'open'>(items.length && !hasActive ? 'open' : 'create');
  useEffect(() => { if (!loading && items.length && !hasActive) setTab('open'); }, [loading]);
  return (
    <>
      <StepHeader eyebrow="Workspace" icon={LuSparkles} title="Create Your Intelligence Workspace">
        A workspace holds one study region with its datasets, areas of interest and processing results.
      </StepHeader>
      <div className="px-5 pb-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 ring-1 ring-line" role="tablist">
          {([['create', 'Create new workspace', LuSparkles], ['open', `Open existing${items.length ? ` (${items.length})` : ''}`, LuFolderOpen]] as const).map(([v, l, I]) => (
            <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
              className={cn('flex h-8 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium transition', tab === v ? 'bg-surface text-fg shadow-[var(--shadow-card)]' : 'text-muted hover:text-fg')}><I className="h-3.5 w-3.5" />{l}</button>))}
        </div>
      </div>
      {tab === 'create' ? <WorkspaceCreationForm /> : <WorkspaceSelector items={items} loading={loading} onCreate={() => setTab('create')} />}
    </>
  );
}

// ------------------------------------------------------------------ selector
export function WorkspaceSelector({ items, loading, onCreate }: { items: Workspace[]; loading: boolean; onCreate: () => void }) {
  const [q, setQ] = useState('');
  const list = items.filter((w) => `${w.name} ${w.study_region || ''} ${w.coverage?.districts.join(' ')} ${w.coverage?.states.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));
  const open = (w: Workspace) => { setActive(w.id); };
  return (
    <div className="pb-3">
      <Section>
        <div className="relative"><LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a workspace" aria-label="Find a workspace" className={cn(inputCls, 'pl-9')} /></div>
      </Section>
      <div className="space-y-1.5 px-3">
        {loading ? <div className="grid place-items-center py-8"><Spinner className="h-5 w-5" /></div>
          : !items.length ? (
            <div className="mx-2 rounded-xl border border-dashed border-line-strong p-5 text-center">
              <LuFolderOpen className="mx-auto h-6 w-6 text-indigo/70" />
              <p className="mt-2 text-[13px] font-medium text-fg">No workspaces yet</p>
              <button onClick={onCreate} className="mt-2 text-[12.5px] font-semibold text-indigo hover:underline">Create your first workspace</button>
            </div>)
          : !list.length ? <p className="px-2 py-4 text-center text-[12.5px] text-muted">No workspace matches “{q}”.</p>
          : list.map((w) => (
            <button key={w.id} onClick={() => open(w)} className="fv-ws-row group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-surface-2">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo/10 text-indigo transition group-hover:bg-indigo group-hover:text-white"><LuGlobe className="h-[18px] w-[18px]" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-fg">{w.name}</span>
                <span className="block truncate text-[11.5px] text-muted">{[w.study_region, w.coverage?.districts.join(', ') || w.coverage?.states.join(', ') || w.coverage?.countries.join(', ')].filter(Boolean).join(' · ')}</span>
                <span className="mt-0.5 block text-[11px] text-faint">{w.dataset_count ?? 0} datasets · {w.aoi_count ?? 0} areas · updated {timeAgo(w.updated_at)}</span>
              </span>
              <LuArrowRight className="h-4 w-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-indigo" />
            </button>))}
      </div>
      <div className="px-5 pt-2 text-[11.5px] text-muted">Drafts and archived workspaces are in <button onClick={() => navigate('/workspaces')} className="font-medium text-indigo hover:underline">Manage workspaces</button>.</div>
    </div>
  );
}

// ------------------------------------------------------------------ creation form
function AreaSelect({ label, id, options, loading, value, onChange, disabled, placeholder }: {
  label: string; id: string; options: Area[] | PlaceHit[]; loading?: boolean; value: string; onChange: (v: string) => void; disabled?: boolean; placeholder: string;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled || loading}
          className={cn(inputCls, 'appearance-none pr-8 disabled:bg-surface-2 disabled:text-faint')}>
          <option value="">{loading ? 'Loading…' : placeholder}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {loading && <Spinner className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />}
      </div>
    </div>
  );
}

function WorkspaceCreationForm() {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [region, setRegion] = useState('');
  const [mode, setMode] = useState<'single' | 'multi'>('single');
  const [countryQ, setCountryQ] = useState('');
  const [countries, setCountries] = useState<PlaceHit[]>([]);
  const [country, setCountry] = useState<PlaceHit | null>(null);
  const [states, setStates] = useState<Area[]>([]);
  const [stateId, setStateId] = useState('');
  const [districts, setDistricts] = useState<Area[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [lat, setLat] = useState(''); const [lon, setLon] = useState('');
  const [loadingStates, setLoadingStates] = useState(false); const [loadingDistricts, setLoadingDistricts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const dq = useDebounced(countryQ.trim(), 300);

  useEffect(() => {
    if (country && countryQ === country.name) return;
    if (dq.length < 2) { setCountries([]); return; }
    const ctl = new AbortController();
    searchPlaces(dq, { level: 'country' }, ctl.signal).then((r) => setCountries(r.filter((x) => x.level === 'country'))).catch((e) => e?.name !== 'AbortError' && setGeoErr(geoMessage(e)));
    return () => ctl.abort();
  }, [dq]);
  useEffect(() => {
    setStates([]); setStateId(''); setDistricts([]); setPicked([]);
    if (!country) return;
    setLoadingStates(true); setGeoErr(null);
    getChildren(country.id).then((r) => setStates(r.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => setGeoErr(geoMessage(e))).finally(() => setLoadingStates(false));
    if (country.bbox) mapHandle.get().map?.fitBounds(country.bbox, { padding: { top: 60, bottom: 60, left: 480, right: 60 } });
  }, [country?.id]);
  useEffect(() => {
    setDistricts([]); setPicked([]);
    if (!stateId) return;
    setLoadingDistricts(true); setGeoErr(null);
    getChildren(stateId).then((r) => setDistricts(r.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => setGeoErr(geoMessage(e))).finally(() => setLoadingDistricts(false));
    const st = states.find((s) => s.id === stateId);
    if (st?.bbox) mapHandle.get().map?.fitBounds(st.bbox, { padding: { top: 60, bottom: 60, left: 480, right: 60 } });
  }, [stateId]);
  useEffect(() => { if (mode === 'single' && picked.length > 1) setPicked(picked.slice(0, 1)); }, [mode]);

  const togglePick = (id: string) => setPicked((p) => (mode === 'single' ? (p[0] === id ? [] : [id]) : p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const areaIds = picked.length ? picked : stateId ? [stateId] : country ? [country.id] : [];
  const scopeText = picked.length ? `${picked.length} district${picked.length > 1 ? 's' : ''}` : stateId ? 'the whole state' : country ? 'the whole country' : '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Enter a name of at least 2 characters.';
    if (!areaIds.length) errs.geo = 'Choose the country, and preferably the state and district(s).';
    const la = lat.trim() ? Number(lat) : null, lo = lon.trim() ? Number(lon) : null;
    if ((la === null) !== (lo === null)) errs.coords = 'Enter both latitude and longitude, or neither.';
    else if (la !== null && (!Number.isFinite(la) || la < -85 || la > 85)) errs.coords = 'Latitude must be between −85 and 85.';
    else if (lo !== null && (!Number.isFinite(lo) || lo < -180 || lo > 180)) errs.coords = 'Longitude must be between −180 and 180.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const w = await api<Workspace>('/workspaces', { method: 'POST', body: {
        name: name.trim(), description: description.trim() || null, study_region: region.trim() || null, scope_mode: mode, area_ids: areaIds,
        focus_lat: la, focus_lon: lo,
      } });
      await refreshWorkspaces();
      toast('success', 'Workspace created', `“${w.name}” is ready. Next, add your geospatial data.`);
      setActive(w.id);
      go('prepare');
    } catch (err: any) {
      const fe = Object.fromEntries(((err?.details as any[]) || []).filter((d) => d?.field).map((d) => [d.field === 'area_ids' ? 'geo' : d.field, d.message]));
      setErrors(Object.keys(fe).length ? fe : { form: err?.message || 'Could not create the workspace.' });
      setBusy(false);
    }
  }

  const useMapCentre = () => { const m = mapHandle.get().map?.map; if (!m) return; const c = m.getCenter(); setLat(c.lat.toFixed(5)); setLon(c.lng.toFixed(5)); };

  return (
    <form onSubmit={submit} className="flex flex-col">
      <Section className="space-y-3">
        <div>
          <Label htmlFor="ws-name">Workspace name <span className="text-critical">*</span></Label>
          <input id="ws-name" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: '' })); }} placeholder="e.g. Kharif 2026 · Nagpur verification" className={cn(inputCls, errors.name && 'ring-critical/60')} autoComplete="off" />
          {errors.name && <p className="mt-1 text-[11.5px] text-critical">{errors.name}</p>}
        </div>
        <div>
          <Label htmlFor="ws-desc" hint="optional">Description</Label>
          <textarea id="ws-desc" value={description} maxLength={600} rows={2} onChange={(e) => setDescription(e.target.value)} placeholder="What is this workspace for?"
            className="w-full resize-none rounded-lg bg-surface px-3 py-2 text-[13px] outline-none ring-1 ring-line placeholder:text-faint focus:ring-2 focus:ring-indigo/50" />
        </div>
        <div>
          <Label htmlFor="ws-region" hint="optional">Study region</Label>
          <input id="ws-region" value={region} maxLength={120} onChange={(e) => setRegion(e.target.value)} placeholder="e.g. Vidarbha cotton belt" className={inputCls} />
        </div>
      </Section>
      <Section title="Geography" className="space-y-3 border-t border-line pt-3">
        <div>
          <Label>Workspace type</Label>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Workspace type">
            {([['single', 'Single region', 'One district or state', LuMapPin], ['multi', 'Multi-region', 'Several districts', LuLayers]] as const).map(([v, l, d, I]) => (
              <button type="button" key={v} role="radio" aria-checked={mode === v} onClick={() => setMode(v)}
                className={cn('flex items-start gap-2.5 rounded-xl p-2.5 text-left transition', mode === v ? 'bg-indigo/[0.06] ring-2 ring-indigo' : 'ring-1 ring-line hover:ring-indigo/40')}>
                <I className={cn('mt-0.5 h-4 w-4 shrink-0', mode === v ? 'text-indigo' : 'text-muted')} />
                <span><span className="block text-[12.5px] font-semibold text-fg">{l}</span><span className="block text-[11px] text-muted">{d}</span></span>
              </button>))}
          </div>
        </div>
        <div className="relative">
          <Label htmlFor="ws-country">Country</Label>
          {country ? (
            <div className="flex h-9 items-center gap-2 rounded-lg bg-indigo/[0.06] px-3 ring-1 ring-indigo/30">
              <LuGlobe className="h-4 w-4 text-indigo" /><span className="flex-1 text-[13px] font-medium text-fg">{country.name}</span>
              <button type="button" onClick={() => { setCountry(null); setCountryQ(''); }} aria-label="Change country" className="rounded p-0.5 text-muted hover:text-fg"><LuX className="h-3.5 w-3.5" /></button>
            </div>
          ) : (
            <>
              <input id="ws-country" value={countryQ} onChange={(e) => setCountryQ(e.target.value)} placeholder="Type a country, e.g. India" className={inputCls} autoComplete="off" />
              {!!countries.length && (
                <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-lg bg-surface p-1 shadow-[var(--shadow-pop)] ring-1 ring-line">
                  {countries.map((c) => <button type="button" key={c.id} onClick={() => { setCountry(c); setCountryQ(c.name); setCountries([]); setErrors((x) => ({ ...x, geo: '' })); }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2"><LuGlobe className="h-3.5 w-3.5 text-muted" />{c.name}</button>)}
                </div>)}
            </>
          )}
        </div>
        <AreaSelect label="State" id="ws-state" options={states} loading={loadingStates} value={stateId} onChange={setStateId} disabled={!country} placeholder={country ? 'Choose a state' : 'Choose a country first'} />
        <div>
          <Label hint={mode === 'multi' ? 'choose one or more' : 'choose one'}>District{mode === 'multi' ? 's' : ''}</Label>
          {!stateId ? <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-faint ring-1 ring-line">Choose a state first.</p>
            : loadingDistricts ? <div className="flex items-center gap-2 px-1 py-2 text-[12px] text-muted"><Spinner className="h-3.5 w-3.5" />Loading districts…</div>
            : !districts.length ? <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12px] text-muted ring-1 ring-line">No districts were found for this state; the whole state will be used.</p>
            : <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg bg-surface-2 p-2 ring-1 ring-line">
              {districts.map((d) => { const on = picked.includes(d.id); return (
                <button type="button" key={d.id} onClick={() => togglePick(d.id)} aria-pressed={on}
                  className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium transition', on ? 'bg-indigo text-white' : 'bg-surface text-fg-2 ring-1 ring-line hover:ring-indigo/40')}>
                  {on && <LuCheck className="h-3 w-3" />}{d.name}</button>); })}
            </div>}
        </div>
        {geoErr && <p className="text-[11.5px] text-critical">{geoErr}</p>}
        {errors.geo && <p className="text-[11.5px] text-critical">{errors.geo}</p>}
        <div>
          <Label hint="optional">Coordinates of interest</Label>
          <div className="flex gap-2">
            <input value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitude" inputMode="decimal" aria-label="Latitude" className={inputCls} />
            <input value={lon} onChange={(e) => setLon(e.target.value)} placeholder="Longitude" inputMode="decimal" aria-label="Longitude" className={inputCls} />
            <button type="button" onClick={useMapCentre} title="Use the centre of the map" aria-label="Use the centre of the map" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted ring-1 ring-line hover:bg-surface-2 hover:text-indigo"><LuCrosshair className="h-4 w-4" /></button>
          </div>
          {errors.coords && <p className="mt-1 text-[11.5px] text-critical">{errors.coords}</p>}
        </div>
      </Section>
      {errors.form && <p className="mx-5 mb-2 rounded-lg bg-critical/10 px-3 py-2 text-[12.5px] text-critical">{errors.form}</p>}
      <Footer>
        {scopeText && <span className="mr-auto pl-1 text-[11.5px] text-muted">Covers {scopeText}</span>}
        <Primary type="submit" busy={busy}>Create workspace<LuArrowRight className="h-4 w-4" /></Primary>
      </Footer>
    </form>
  );
}
