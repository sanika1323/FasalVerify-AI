// Project configuration: the agricultural parameters of a study, saved with the project.
import React, { useEffect, useMemo, useState } from 'react';
import { LuArrowRight, LuCheck, LuFolderOpen, LuPencil, LuPlus, LuUpload, LuX } from 'react-icons/lu';
import { api, cn, invalidate, navigate, timeAgo, useLocation, useQuery } from '../lib/core';
import { toast, toastError } from '../components/ui';
import { getChildren, type Area } from '../earth/data';
import { uploadFile } from '../gis/api';
import { refreshProject, selectProject, useActiveProject, type Project } from '../platform/store';
import { Empty, Page, cropColor } from './kit';

const SEASONS = [
  { key: 'kharif', label: 'Kharif', hint: 'Monsoon, June–October' },
  { key: 'rabi', label: 'Rabi', hint: 'Winter, November–March' },
  { key: 'zaid', label: 'Zaid', hint: 'Summer, March–June' },
];
const DEFAULT_CROPS = ['Cotton', 'Tur', 'Gram', 'Orange', 'Fallow'];
const MORE_CROPS = ['Soybean', 'Wheat', 'Jowar', 'Sugarcane', 'Onion', 'Maize'];
const LEVELS: { key: 'state' | 'district' | 'taluka' | 'village'; label: string; geo: string[] }[] = [
  { key: 'state', label: 'State', geo: ['state'] }, { key: 'district', label: 'District', geo: ['district'] },
  { key: 'taluka', label: 'Taluka', geo: ['subdistrict'] }, { key: 'village', label: 'Village', geo: ['village', 'other'] },
];
export type AgriSettings = { state?: string; district?: string; taluka?: string; village?: string; season?: string; year?: string; crops?: string[]; study_area?: string };

function agriYears() { const y = new Date().getFullYear(); return [y - 1, y, y + 1].map((a) => `${a}-${String((a + 1) % 100).padStart(2, '0')}`); }

export default function ProjectPage() {
  const { w, project, projects } = useActiveProject();
  const { query } = useLocation();
  const creating = query.get('new') === '1' || (!!w && projects.length === 0);
  const [editing, setEditing] = useState(false);
  if (!w) return <Page eyebrow="Step 2" title="Choose a workspace first" lede="Projects live inside a geographic workspace."><Empty title="No workspace yet" body="Find your district or village on the Earth and create a workspace there." action={<button className="st-btn st-btn-primary" onClick={() => navigate('/earth')}>Open the Earth<LuArrowRight className="h-4 w-4" /></button>} /></Page>;
  if (creating || editing) return <ProjectForm key={editing ? project?.id : 'new'} edit={editing ? project : null} onDone={() => setEditing(false)} />;
  const s: AgriSettings = (project?.settings as any)?.agri || {};
  return (
    <Page eyebrow={`Step 2 · ${w.name}`} title="Projects" lede="Each project is one study: a season, a set of crops and a study area." actions={<button className="st-btn st-btn-primary" onClick={() => navigate('/project?new=1')}><LuPlus className="h-4 w-4" />New project</button>}>
      <div className="grid gap-4 md:grid-cols-2">
        {projects.map((p, i) => {
          const a: AgriSettings = (p.settings as any)?.agri || {}; const on = p.id === project?.id;
          return (
            <div key={p.id} className={cn('st-panel st-in relative overflow-hidden p-5', on && 'ring-2 ring-[var(--st-accent)]')} style={{ animationDelay: `${i * 70}ms` }}>
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--st-soft)] text-[var(--st-accent)]"><LuFolderOpen className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[17px] font-semibold text-[var(--st-ink)]">{p.name}</div>
                  <div className="text-[13px] text-[var(--st-muted)]">{[a.season && SEASONS.find((x) => x.key === a.season)?.label, a.year, [a.village, a.taluka, a.district].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'Agricultural parameters not set'} · updated {timeAgo(p.updated_at)}</div>
                </div>
                {on && <span className="rounded-md bg-[var(--st-soft)] px-2 py-0.5 text-[12px] font-semibold text-[var(--st-accent)]">Active</span>}
              </div>
              {!!a.crops?.length && <div className="mt-4 flex flex-wrap gap-1.5">{a.crops.map((c) => <span key={c} className="st-chip"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: cropColor(c) }} />{c}</span>)}</div>}
              <div className="mt-5 flex flex-wrap gap-2">
                {on ? <><button className="st-btn st-btn-primary h-9" onClick={() => navigate('/upload')}>Continue to data<LuArrowRight className="h-4 w-4" /></button>
                  <button className="st-btn st-btn-ghost h-9" onClick={() => setEditing(true)}><LuPencil className="h-4 w-4" />Edit parameters</button></>
                  : <button className="st-btn st-btn-ghost h-9" onClick={() => selectProject(w.id, p.id)}>Make active</button>}
              </div>
            </div>);
        })}
      </div>
      {project && <p className="mt-6 text-[13.5px] text-[var(--st-muted)]">Active: <b className="text-[var(--st-ink)]">{project.name}</b>{s.study_area ? ` · study area: ${s.study_area === 'workspace' ? 'workspace boundary' : s.study_area === 'upload' ? 'uploaded boundary' : 'parcel layer outline'}` : ''}</p>}
    </Page>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="st-panel st-in p-6" style={{ animationDelay: `${n * 70}ms` }}>
      <div className="mb-5 flex items-center gap-3"><span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--st-ink)] text-[13px] font-bold text-white">{n}</span><h2 className="text-[17px] font-semibold text-[var(--st-ink)]">{title}</h2></div>
      {children}
    </section>);
}

function ProjectForm({ edit, onDone }: { edit: Project | null; onDone: () => void }) {
  const { w } = useActiveProject();
  const prev: AgriSettings = (edit?.settings as any)?.agri || {};
  const [name, setName] = useState(edit?.name || '');
  const [desc, setDesc] = useState(edit?.description || '');
  const [season, setSeason] = useState(prev.season || 'kharif');
  const [year, setYear] = useState(prev.year || agriYears()[1]);
  const [crops, setCrops] = useState<string[]>(prev.crops || DEFAULT_CROPS);
  const [custom, setCustom] = useState('');
  const [place, setPlace] = useState<Record<string, string>>({ state: prev.state || '', district: prev.district || '', taluka: prev.taluka || '', village: prev.village || '' });
  const [study, setStudy] = useState<'parcels' | 'workspace' | 'upload'>((prev.study_area as any) || 'parcels');
  const [boundary, setBoundary] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  // Pre-fill the administrative hierarchy from the workspace's own areas.
  const areas = w?.geographies || [];
  useEffect(() => {
    if (edit || !areas.length) return;
    const a = areas[0]; const next: Record<string, string> = { ...place };
    for (const p of [...(a.parents || []), { name: a.name, level: a.level }]) {
      const lv = LEVELS.find((l) => l.geo.includes(String(p.level)));
      if (lv && !next[lv.key]) next[lv.key] = p.name;
    }
    setPlace(next);
  }, [areas.length]);
  const villages = useQuery<{ items: Area[] }>(areas[0] ? `st:children:${areas[0].id}` : null, () => getChildren(areas[0].id).then((items) => ({ items })), { staleMs: 600000 });
  const valid = name.trim().length >= 2 && crops.length >= 2;
  const save = async () => {
    if (!w) return; setBusy(true);
    try {
      let p: Project = edit as Project;
      if (!edit) p = await api<Project>(`/workspaces/${w.id}/projects`, { method: 'POST', body: { name: name.trim(), description: desc.trim() || null, category: 'agriculture', template: 'fasalverify_crop' } });
      const agri: AgriSettings = { ...place, season, year, crops, study_area: study };
      await api(`/projects/${p.id}`, { method: 'PATCH', body: { ...(edit ? { name: name.trim(), description: desc.trim() } : {}), settings: { agri, season: `${SEASONS.find((s) => s.key === season)?.label} ${year}` } } });
      selectProject(w.id, p.id);
      // Study area: the workspace boundary or an uploaded file become a confirmed area of interest of this project.
      if (study === 'workspace' && areas.length) {
        const geom = areas.find((a) => a.geometry)?.geometry;
        if (geom) {
          const aoi = await api<any>(`/workspaces/${w.id}/aois`, { method: 'POST', body: { name: `${w.name} boundary`, geometry: geom, source: 'extent', project_id: p.id } });
          await api(`/aois/${aoi.id}`, { method: 'PATCH', body: { confirmed: true } });
        } else toast('info', 'Workspace boundary not available', 'The study area will be taken from the parcel layer when the model runs.');
      }
      if (study === 'upload' && boundary) {
        const d = await uploadFile(w.id, boundary, () => {}).promise;
        const aoi = await api<any>(`/workspaces/${w.id}/aois/from-dataset`, { method: 'POST', body: { dataset_id: d.id, project_id: p.id, name: `Study area — ${boundary.name}`.slice(0, 80) } });
        await api(`/aois/${aoi.id}`, { method: 'PATCH', body: { confirmed: true } });
      }
      refreshProject(p.id); invalidate('plat:');
      toast('success', edit ? 'Project updated' : 'Project created', `“${name.trim()}” is the active project.`);
      onDone(); navigate(edit ? '/project' : '/upload');
    } catch (e) { toastError(e, 'Could not save the project'); } finally { setBusy(false); }
  };
  const villageNames = useMemo(() => (villages.data?.items || []).map((v) => v.name).sort(), [villages.data]);
  return (
    <Page eyebrow={`Step 2 · ${w?.name}`} title={edit ? `Edit ${edit.name}` : 'Configure a project'} lede="Set the season, the crops to recognise and where the study takes place. You can change these later."
      actions={<button className="st-btn st-btn-quiet" onClick={() => { onDone(); navigate('/project'); }}><LuX className="h-4 w-4" />Cancel</button>}>
      <div className="grid gap-5">
        <Section n={1} title="Project">
          <div className="grid gap-4 md:grid-cols-2">
            <label><span className="st-label">Project name</span><input className="st-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kharif 2026 crop verification" autoFocus /></label>
            <label><span className="st-label">Workspace</span><input className="st-input bg-[#F6F8FA]" value={w?.name || ''} disabled /></label>
            <label className="md:col-span-2"><span className="st-label">Description <span className="font-normal text-[var(--st-muted)]">(optional)</span></span><textarea className="st-input h-20 py-2" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Purpose of the study, who it is for…" /></label>
          </div>
        </Section>
        <Section n={2} title="Season">
          <div className="grid gap-3 sm:grid-cols-3">{SEASONS.map((s) => (
            <button key={s.key} onClick={() => setSeason(s.key)} className={cn('rounded-xl border p-4 text-left transition', season === s.key ? 'border-[var(--st-accent)] bg-[var(--st-soft)] shadow-[0_0_0_1px_var(--st-accent)]' : 'border-[var(--st-line-2)] bg-white hover:border-[#C4D0DB]')}>
              <div className="flex items-center justify-between"><span className="text-[16px] font-semibold text-[var(--st-ink)]">{s.label}</span>{season === s.key && <LuCheck className="h-4 w-4 text-[var(--st-accent)]" />}</div>
              <div className="mt-0.5 text-[13px] text-[var(--st-muted)]">{s.hint}</div></button>))}</div>
          <label className="mt-4 block max-w-[240px]"><span className="st-label">Agricultural year</span><select className="st-input" value={year} onChange={(e) => setYear(e.target.value)}>{agriYears().map((y) => <option key={y}>{y}</option>)}</select></label>
        </Section>
        <Section n={3} title="Crop classes">
          <p className="-mt-2 mb-3 text-[13.5px] text-[var(--st-muted)]">The crops this study expects. The model can only name crops it was trained on; others appear as unmapped in verification.</p>
          <div className="flex flex-wrap gap-2">{[...new Set([...crops, ...DEFAULT_CROPS, ...MORE_CROPS])].map((c) => { const on = crops.includes(c); return (
            <button key={c} onClick={() => setCrops(on ? crops.filter((x) => x !== c) : [...crops, c])} className={cn('flex h-9 items-center gap-2 rounded-lg border px-3 text-[14px] font-medium transition', on ? 'border-transparent bg-[var(--st-ink)] text-white' : 'border-[var(--st-line-2)] bg-white text-[var(--st-ink-2)] hover:border-[#C4D0DB]')}>
              <i className="h-2.5 w-2.5 rounded-sm" style={{ background: cropColor(c) }} />{c}{on && <LuCheck className="h-3.5 w-3.5" />}</button>); })}
            <form onSubmit={(e) => { e.preventDefault(); const v = custom.trim(); if (v && !crops.includes(v)) setCrops([...crops, v]); setCustom(''); }} className="flex gap-1">
              <input className="st-input h-9 w-[150px]" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Add a crop" /></form>
          </div>
        </Section>
        <Section n={4} title="Study area">
          <div className="grid gap-4 md:grid-cols-4">{LEVELS.map((l) => (
            <label key={l.key}><span className="st-label">{l.label}</span>
              {l.key === 'village' && villageNames.length
                ? <select className="st-input" value={place.village} onChange={(e) => setPlace({ ...place, village: e.target.value })}><option value="">All villages</option>{villageNames.map((v) => <option key={v}>{v}</option>)}</select>
                : <input className="st-input" value={place[l.key]} onChange={(e) => setPlace({ ...place, [l.key]: e.target.value })} placeholder={l.key === 'village' ? 'All villages' : '—'} />}
            </label>))}</div>
          <div className="mt-5 grid gap-3 md:grid-cols-3">{([
            ['parcels', 'Outline of the parcel layer', 'Taken from the parcel boundaries you upload. Recommended.'],
            ['workspace', 'Workspace boundary', 'The administrative area chosen on the Earth.'],
            ['upload', 'Upload a boundary', 'A GeoJSON, GeoPackage or zipped Shapefile of the study area.'],
          ] as const).map(([k, t, d]) => (
            <button key={k} onClick={() => setStudy(k)} className={cn('rounded-xl border p-4 text-left transition', study === k ? 'border-[var(--st-accent)] bg-[var(--st-soft)] shadow-[0_0_0_1px_var(--st-accent)]' : 'border-[var(--st-line-2)] bg-white hover:border-[#C4D0DB]')}>
              <div className="text-[14.5px] font-semibold text-[var(--st-ink)]">{t}</div><div className="mt-0.5 text-[13px] text-[var(--st-muted)]">{d}</div></button>))}</div>
          {study === 'upload' && <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-[var(--st-line-2)] bg-[#FAFBFD] p-4 text-[14px] text-[var(--st-ink-2)] hover:border-[var(--st-accent)]">
            <LuUpload className="h-5 w-5 text-[var(--st-accent)]" />{boundary ? boundary.name : 'Choose a boundary file'}
            <input type="file" className="hidden" accept=".geojson,.json,.gpkg,.zip" onChange={(e) => setBoundary(e.target.files?.[0] || null)} /></label>}
        </Section>
        <div className="flex items-center justify-end gap-3">
          {!valid && <span className="text-[13px] text-[var(--st-muted)]">Add a name and at least two crops.</span>}
          <button className="st-btn st-btn-primary h-11 px-6" disabled={!valid || busy || (study === 'upload' && !boundary)} onClick={save}>{busy ? 'Saving…' : edit ? 'Save changes' : 'Create project'}<LuArrowRight className="h-4 w-4" /></button>
        </div>
      </div>
    </Page>
  );
}
