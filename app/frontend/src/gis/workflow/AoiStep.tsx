import React, { useEffect, useState } from 'react';
import { LuCircle, LuPenLine, LuScan, LuPentagon, LuSquare, LuUpload, LuPencil, LuRotateCcw, LuTrash2, LuCheck, LuArrowRight, LuFocus, LuMousePointerClick, LuShapes, LuCircleCheck, LuMapPinned } from 'react-icons/lu';
import { api, cn, invalidate } from '../../lib/core';
import { confirmDialog, Spinner, toast } from '../../components/ui';
import type { Workspace } from '../../earth/data';
import { aoiKey, bboxOf, extentCover, fmtArea, geodesicArea, type Aoi } from '../api';
import type { AoiDraw, DrawState } from '../draw';
import { go, ws } from '../store';
import { mapHandle } from '../map';
import { Footer, Primary, Secondary, Section, StepHeader, useAois, useDatasets } from './shared';

const PAD = { top: 90, bottom: 90, left: 520, right: 90 };

export function AOISelectionWidget({ w, draw, uploader }: { w: Workspace; draw: AoiDraw | null; uploader: { add: (f: FileList | File[]) => void } }) {
  const aois = useAois(w.id);
  const ds = useDatasets(w.id);
  const aoiId = ws.use((s) => s.aoiId);
  const [st, setSt] = useState<DrawState | null>(draw?.state || null);
  const [name, setName] = useState('Area of interest');
  const [busy, setBusy] = useState<string | null>(null);
  const [method, setMethod] = useState<'polygon' | 'rectangle' | 'circle' | 'freehand' | 'extent' | 'upload' | null>(null);
  const list = aois.data?.items || [];
  const current = list.find((a) => a.id === aoiId) || null;
  const vectors = (ds.data?.items || []).filter((d) => d.category === 'vector' && d.status === 'ready' && d.meta.has_polygons);
  const rasters = (ds.data?.items || []).filter((d) => d.category === 'raster' && d.meta.map_ready);

  useEffect(() => { if (!draw) return; const off = draw.subscribe((s) => setSt({ ...s, ring: s.ring ? [...s.ring] : null })); return () => { off(); }; }, [draw]);
  // Show the selected AOI on the map; editing starts from it.
  useEffect(() => {
    if (!draw) return;
    draw.setGeometry(current?.geometry || null, !!current?.confirmed);
    if (current) setName(current.name);
  }, [draw, current?.id, current?.updated_at]);
  useEffect(() => () => draw?.setMode('idle'), [draw]);

  const geom = draw?.geometry() || null;
  const dirty = !!geom && (!current || JSON.stringify(geom) !== JSON.stringify(current.geometry));
  const area = geom ? geodesicArea(geom) : 0;
  const box = geom ? bboxOf(geom) : null;
  const drawing = st?.mode === 'polygon' || st?.mode === 'rectangle' || st?.mode === 'circle' || st?.mode === 'freehand';
  const vertices = st?.ring?.length || (geom?.type === 'MultiPolygon' ? geom.coordinates.reduce((n: number, p: any) => n + p[0].length - 1, 0) : 0);

  const start = (m: 'polygon' | 'rectangle' | 'circle' | 'freehand') => { setMethod(m); ws.set({ aoiId: null }); draw?.setMode(m); };
  const useExtent = (d: (typeof rasters)[number]) => {
    const b = d.meta.bounds!;
    const g = d.footprint || { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] };
    ws.set({ aoiId: null }); setMethod('extent'); draw?.setMode('idle'); draw?.setGeometry(g, false); setName(`Full extent — ${d.name}`.slice(0, 80));
    mapHandle.get().map?.fitBounds(b, { padding: PAD });
  };
  const reset = () => { if (current) draw?.setGeometry(current.geometry, current.confirmed); else { draw?.clear(); setMethod(null); } };

  async function save(confirm: boolean) {
    if (!geom || busy) return;
    setBusy(confirm ? 'confirm' : 'save');
    try {
      let a: Aoi;
      if (current && !dirty) a = await api<Aoi>(`/aois/${current.id}`, { method: 'PATCH', body: { name: name.trim() || current.name, confirmed: confirm || current.confirmed } });
      else if (current && current.source !== 'upload') a = await api<Aoi>(`/aois/${current.id}`, { method: 'PATCH', body: { name: name.trim() || current.name, geometry: geom } });
      else a = await api<Aoi>(`/workspaces/${w.id}/aois`, { method: 'POST', body: { name: name.trim() || 'Area of interest', geometry: geom, source: method && method !== 'upload' ? method : 'polygon' } });
      if (confirm && !a.confirmed) a = await api<Aoi>(`/aois/${a.id}`, { method: 'PATCH', body: { confirmed: true } });
      invalidate(aoiKey(w.id)); invalidate('ws:'); invalidate('plat:');
      ws.set({ aoiId: a.id });
      draw?.setMode('idle');
      draw?.setGeometry(a.geometry, a.confirmed);
      if (confirm) { toast('success', 'Area of interest confirmed', `${a.name} · ${fmtArea(a.area_m2)}. Processing will use only this area.`); go('configure'); }
      else toast('success', 'Area saved', a.name);
    } catch (e: any) { toast('error', 'Could not save the area', e?.message); }
    finally { setBusy(null); }
  }

  async function fromBoundary(datasetId: string) {
    setBusy('upload');
    try {
      let a = await api<Aoi>(`/workspaces/${w.id}/aois/from-dataset`, { method: 'POST', body: { dataset_id: datasetId } });
      invalidate(aoiKey(w.id)); ws.set({ aoiId: a.id }); setMethod(null);
      mapHandle.get().map?.fitBounds(a.bbox, { padding: PAD });
      toast('success', 'Boundary loaded', `${a.name} · ${fmtArea(a.area_m2)}. Check it on the map, then confirm.`);
    } catch (e: any) { toast('error', 'Could not use this boundary', e?.message); }
    finally { setBusy(null); }
  }

  async function remove(a: Aoi) {
    if (!(await confirmDialog(`Delete “${a.name}”?`, 'Processing results that used it are kept.', 'Delete', true))) return;
    try { await api(`/aois/${a.id}`, { method: 'DELETE' }); invalidate(aoiKey(w.id)); if (aoiId === a.id) { ws.set({ aoiId: null }); draw?.clear(); } }
    catch (e: any) { toast('error', 'Could not delete', e?.message); }
  }

  return (
    <>
      <StepHeader eyebrow="Area of interest" icon={LuMapPinned} title="Define the area to process">
        Processing runs only inside the area you confirm — never on the whole file. Draw it over the raster, or use an uploaded boundary.
      </StepHeader>
      <Section title="Selection method">
        <div className="grid grid-cols-3 gap-2">
          {([['polygon', 'Polygon', LuPentagon], ['rectangle', 'Rectangle', LuSquare], ['circle', 'Circle', LuCircle], ['freehand', 'Freehand', LuPenLine], ['extent', 'Whole raster', LuScan], ['upload', 'Upload boundary', LuUpload]] as const).map(([m, l, I]) => {
            const on = method === m || (m !== 'upload' && m !== 'extent' && st?.mode === m);
            return (
              <button key={m} onClick={() => (m === 'upload' || m === 'extent' ? (setMethod(m), draw?.setMode('idle'), m === 'extent' && rasters.length === 1 && useExtent(rasters[0])) : start(m))} aria-pressed={on} disabled={!w.can_edit_map || (m === 'extent' && !rasters.length)}
                title={m === 'extent' ? 'Use the full extent of an uploaded raster' : undefined}
                className={cn('flex flex-col items-center gap-1.5 rounded-xl px-2 py-2.5 text-center transition disabled:opacity-50', on ? 'bg-indigo text-white shadow-[0_10px_24px_-14px_var(--fv-primary)]' : 'text-fg-2 ring-1 ring-line hover:bg-surface-2 hover:ring-indigo/40')}>
                <I className="h-[18px] w-[18px]" /><span className="text-[12.5px] font-semibold leading-tight">{l}</span>
              </button>);
          })}
        </div>
        {method === 'extent' && rasters.length > 1 && (
          <div className="mt-2.5 space-y-1.5 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            <p className="text-[13px] text-muted">Process the whole of which raster?</p>
            {rasters.map((d) => <button key={d.id} onClick={() => useExtent(d)} className="flex w-full items-center gap-2 rounded-lg bg-surface px-2.5 py-2 text-left text-[13.5px] font-medium text-fg ring-1 ring-line hover:ring-indigo/40"><LuScan className="h-4 w-4 text-indigo" /><span className="min-w-0 flex-1 truncate">{d.name}</span><LuArrowRight className="h-3.5 w-3.5 text-faint" /></button>)}
          </div>)}
        {drawing && (
          <div className="fv-hint mt-2.5 flex items-start gap-2 rounded-xl bg-indigo/[0.07] px-3 py-2 text-[13px] text-fg-2 ring-1 ring-indigo/20">
            <LuMousePointerClick className="mt-0.5 h-4 w-4 shrink-0 text-indigo" />
            {st?.mode === 'polygon'
              ? <span>Click on the map to add points. <b>Double-click</b>, click the first point or press <b>Enter</b> to finish. <b>Backspace</b> removes the last point, <b>Esc</b> cancels.{st.drafting.length ? ` · ${st.drafting.length} point${st.drafting.length > 1 ? 's' : ''}` : ''}</span>
              : st?.mode === 'circle' ? <span>Press at the centre and drag outwards to set the radius. <b>Esc</b> cancels.</span>
              : st?.mode === 'freehand' ? <span>Press and draw the outline in one stroke; release to close it. <b>Esc</b> cancels.</span>
              : <span>Press and drag on the map to draw a rectangle. <b>Esc</b> cancels.</span>}
          </div>)}
        {method === 'upload' && (
          <div className="mt-2.5 space-y-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            <p className="text-[13px] text-muted">Use a polygon boundary you uploaded (GeoJSON, GeoPackage or zipped Shapefile), or add one now.</p>
            {vectors.length ? vectors.map((d) => (
              <button key={d.id} onClick={() => fromBoundary(d.id)} disabled={!!busy} className="flex w-full items-center gap-2 rounded-lg bg-surface px-2.5 py-2 text-left ring-1 ring-line transition hover:ring-indigo/40 disabled:opacity-60">
                <LuShapes className="h-4 w-4 text-indigo" /><span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{d.name}</span><span className="block text-[12px] text-muted">{d.meta.feature_count} feature(s) · {d.meta.crs?.name}</span></span>
                {busy === 'upload' ? <Spinner className="h-3.5 w-3.5" /> : <LuArrowRight className="h-3.5 w-3.5 text-faint" />}
              </button>)) : <p className="text-[13px] text-faint">No polygon boundaries uploaded yet.</p>}
            <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong py-2 text-[13px] font-medium text-indigo hover:bg-surface">
              <LuUpload className="h-3.5 w-3.5" />Upload a boundary file
              <input type="file" accept=".geojson,.json,.gpkg,.zip" className="hidden" onChange={(e) => { if (e.target.files?.length) uploader.add(e.target.files); e.target.value = ''; }} />
            </label>
          </div>)}
      </Section>

      {geom && !drawing && (
        <Section title={current?.confirmed && !dirty ? 'Confirmed area' : 'Selected area'} className="border-t border-line">
          <div className={cn('rounded-xl p-3 ring-1', current?.confirmed && !dirty ? 'bg-success/[0.07] ring-success/30' : 'bg-warning/[0.08] ring-warning/30')}>
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Area name" className="w-full bg-transparent text-[14px] font-semibold text-fg outline-none" />
            <div className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
              <div><div className="text-muted">Area</div><div className="text-[14px] font-semibold tabular-nums text-fg">{fmtArea(area)}</div></div>
              <div><div className="text-muted">Vertices</div><div className="text-[14px] font-semibold tabular-nums text-fg">{vertices}</div></div>
              <div><div className="text-muted">Status</div><div className={cn('text-[13.5px] font-semibold', current?.confirmed && !dirty ? 'text-success' : 'text-warning-fg')}>{current?.confirmed && !dirty ? 'Confirmed' : dirty && current ? 'Edited' : 'Not confirmed'}</div></div>
            </div>
            {box && <div className="mt-2 font-mono text-[11.5px] leading-relaxed text-fg-2">N {box[3].toFixed(5)}° · S {box[1].toFixed(5)}°<br />W {box[0].toFixed(5)}° · E {box[2].toFixed(5)}°</div>}
            <CoverageNote box={box} rasters={rasters} />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {geom.type === 'Polygon' && <Secondary className="h-8 text-[13px]" onClick={() => draw?.setMode(st?.mode === 'edit' ? 'idle' : 'edit')}><LuPencil className="h-3.5 w-3.5" />{st?.mode === 'edit' ? 'Done editing' : 'Edit shape'}</Secondary>}
            <Secondary className="h-8 text-[13px]" onClick={() => box && mapHandle.get().map?.fitBounds(box, { padding: PAD })}><LuFocus className="h-3.5 w-3.5" />Zoom to</Secondary>
            {(dirty || !current) && <Secondary className="h-8 text-[13px]" onClick={reset}><LuRotateCcw className="h-3.5 w-3.5" />Reset</Secondary>}
            {current && <button onClick={() => remove(current)} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-critical hover:bg-critical/10"><LuTrash2 className="h-3.5 w-3.5" />Delete</button>}
          </div>
          {st?.mode === 'edit' && <p className="mt-2 text-[12.5px] text-muted">Drag the white points to move them, drag a small dot to add a point, Alt-click a point to remove it.</p>}
        </Section>
      )}

      {!!list.length && (
        <Section title={`Saved areas · ${list.length}`} className="border-t border-line">
          <ul className="space-y-1">
            {list.map((a) => (
              <li key={a.id}>
                <button onClick={() => { ws.set({ aoiId: a.id }); setMethod(null); draw?.setMode('idle'); mapHandle.get().map?.fitBounds(a.bbox, { padding: PAD }); }}
                  className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition', a.id === aoiId ? 'bg-indigo/[0.07] ring-1 ring-indigo/30' : 'hover:bg-surface-2')}>
                  <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-md', a.confirmed ? 'bg-success/12 text-success' : 'bg-surface-2 text-muted ring-1 ring-line')}>{a.confirmed ? <LuCircleCheck className="h-4 w-4" /> : <LuPentagon className="h-3.5 w-3.5" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium text-fg">{a.name}</span><span className="block text-[12px] text-muted">{fmtArea(a.area_m2)} · {a.source === 'upload' ? 'from boundary file' : a.source}{a.confirmed ? ' · confirmed' : ''}</span></span>
                </button>
              </li>))}
          </ul>
        </Section>
      )}

      <Footer onBack={() => go('data')}>
        {geom && !drawing && dirty && <Secondary onClick={() => save(false)} disabled={!!busy}>Save</Secondary>}
        <Primary onClick={() => (current?.confirmed && !dirty ? go('configure') : save(true))} disabled={!geom || drawing || !w.can_edit_map} busy={busy === 'confirm'}>
          {current?.confirmed && !dirty ? <>Configure analysis<LuArrowRight className="h-4 w-4" /></> : <><LuCheck className="h-4 w-4" />Confirm area</>}
        </Primary>
      </Footer>
    </>
  );
}

function CoverageNote({ box, rasters }: { box: number[] | null; rasters: { id: string; name: string; meta: { bounds?: number[] } }[] }) {
  if (!box || !rasters.length) return null;
  const rows = rasters.map((r) => ({ r, c: extentCover(box, r.meta.bounds) ?? 0 }));
  const none = rows.every((x) => x.c === 0);
  return (
    <div className="mt-2 space-y-0.5 border-t border-black/5 pt-2 text-[12px]">
      {rows.slice(0, 4).map(({ r, c }) => (
        <div key={r.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-muted">{r.name}</span>
          <span className={cn('font-medium', c >= 0.999 ? 'text-success' : c > 0 ? 'text-warning-fg' : 'text-critical')}>{c >= 0.999 ? 'covers the area' : c > 0 ? `covers ~${Math.round(c * 100)} % of its extent` : 'outside the area'}</span></div>))}
      {none && <div className="text-critical">The area is outside every raster — processing would have nothing to clip.</div>}
    </div>
  );
}
