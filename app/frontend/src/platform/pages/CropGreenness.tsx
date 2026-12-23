// The greenness map: leaf area, chlorophyll and NDVI per field. GreennessRun.tsx feeds it the project's own results.
// ExampleVillages shows two villages with their June to December season, made outside the app and stored in public/crop-greenness.json.
// All values are model estimates that have not been checked in the field.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuMaximize2, LuMinus, LuPlus, LuSearch } from 'react-icons/lu';
import { cn, useQuery } from '../../lib/core';
import { ErrorState, Input, Tabs } from '../../components/ui';
import { Skel } from '../ui';

export type Field = {
  farm_id: string; area_ha: number | null; quality: string; pixels: number; path: string; season: (number | null)[];
  lai: number | null; lai_sd: number | null; chlorophyll: number | null; chlorophyll_sd: number | null; ndvi: number | null;
};
type Village = { name: string; picture: string | null; pictureBox?: [number, number, number, number]; size: [number, number]; dates: string[]; fields: Field[] };
export type Results = { villages: Village[]; limits: Record<'lai' | 'chlorophyll' | 'ndvi', number> };
type Layer = 'chlorophyll' | 'lai' | 'ndvi' | 'season' | 'photo';
type View = { x: number; y: number; w: number; h: number };

const MAIN_DATE = '2026-12-16', SEASON_LIMIT = 0.9, GAP_DAYS = 25, DAY = 864e5;
const RAMP = [[247, 246, 205], [196, 221, 142], [122, 186, 103], [54, 137, 74], [12, 75, 45]];
const LAYERS: Record<Layer, { label: string; unit: string }> = {
  chlorophyll: { label: 'Chlorophyll', unit: 'g per m² of ground' }, lai: { label: 'Leaf area', unit: 'm² of leaf per m² of ground' },
  ndvi: { label: 'Greenness', unit: 'NDVI score' }, season: { label: 'Season', unit: 'Greenness (NDVI) on the chosen date' }, photo: { label: 'Photo', unit: 'Satellite photo with estimated field outlines' },
};
const QUALITY: Record<string, string> = {
  ok: 'Enough clean pixels for an estimate.', bare_or_sparse: 'Mostly bare soil or very few plants. It could be harvested, newly sown or unused.',
  few_pixels: 'Very few clean pixels in this field, so treat the numbers with caution.', unusual: 'This field looks unlike the simulated crops, so the estimate may be wrong.',
  no_data: 'No clean pixels away from the field edge, so there is no estimate.',
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const colour = (share: number) => {
  const at = clamp(share) * (RAMP.length - 1), i = Math.min(Math.floor(at), RAMP.length - 2);
  return `rgb(${RAMP[i].map((low, c) => Math.round(low + (RAMP[i + 1][c] - low) * (at - i))).join()})`;
};
const limitOf = (r: Results, layer: Layer) => (layer === 'season' ? SEASON_LIMIT : layer === 'photo' ? 1 : r.limits[layer]);
const valueOf = (f: Field, layer: Layer, date: number) => (layer === 'season' ? f.season[date] ?? null : layer === 'photo' ? null : f[layer]);
const wholeView = ({ size: [w, h] }: Village): View => ({ x: -w * 0.03, y: -h * 0.03, w: w * 1.06, h: h * 1.06 });
const readable = (date: string) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const mainDate = (v: Village) => Math.max(0, v.dates.indexOf(MAIN_DATE));

const Fields = React.memo(function Fields({ village, results, layer, date, picked }: { village: Village; results: Results; layer: Layer; date: number; picked: number | null }) {
  const limit = limitOf(results, layer), [px, py, pw, ph] = village.pictureBox || [0, 0, ...village.size];
  return (
    <>
      {village.picture && <image href={village.picture} x={px} y={py} width={pw} height={ph} preserveAspectRatio="none" />}
      {village.fields.map((f, i) => {
        const v = valueOf(f, layer, date);
        return <path key={f.farm_id} data-i={i} d={f.path} fill={layer === 'photo' ? 'transparent' : v === null ? '#A9B0AC' : colour(v / limit)} stroke="#fff" strokeWidth={1} vectorEffect="non-scaling-stroke" className="cursor-pointer"><title>{f.farm_id}</title></path>;
      })}
      {picked !== null && <path d={village.fields[picked].path} fill="none" stroke="#FF5A1F" strokeWidth={3.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
    </>);
});

/** Leaf area and chlorophyll cannot be negative, so the range stops at zero. */
function Measure({ label, unit, value, sd, limit, note }: { label: string; unit: string; value: number | null; sd?: number | null; limit: number; note: string }) {
  if (value === null) return <div className="border-b border-line py-3"><div className="text-[13.5px] text-muted">{label}</div><div className="text-[20px] font-semibold text-fg">No estimate</div></div>;
  const low = sd ? value - sd : value, high = sd ? value + sd : value;
  const at = (v: number) => clamp(v / limit) * 100;
  const range = !sd ? '' : low <= 0 ? `Best estimate ${value.toFixed(2)}, likely below ${high.toFixed(2)}. ` : `Likely between ${low.toFixed(2)} and ${high.toFixed(2)}. `;
  return (
    <div className="border-b border-line py-3">
      <div className="text-[13.5px] text-muted">{label}</div>
      <div className="text-[22px] font-semibold tabular-nums text-fg">{sd && low <= 0 ? 'Close to zero' : value.toFixed(2)}</div>
      <div className="relative my-2 h-2 rounded-full bg-surface-2 ring-1 ring-line"><span className="absolute h-2 rounded-full bg-success/40" style={{ left: `${at(low)}%`, width: `${at(high) - at(low)}%` }} /><span className="absolute -top-1 h-4 w-[3px] rounded bg-success" style={{ left: `calc(${at(value)}% - 1px)` }} /></div>
      <p className="text-[13px] text-muted">{range}{note} Unit: {unit}.</p>
    </div>);
}

function SeasonChart({ field, dates, date }: { field: Field; dates: string[]; date: number }) {
  const points = dates.map((d, i) => ({ i, time: Date.parse(d), value: field.season[i] })).filter((p): p is { i: number; time: number; value: number } => p.value !== null && p.value !== undefined);
  if (!points.length) return null;
  const start = Date.parse('2026-06-01'), end = Date.parse('2026-12-31');
  const x = (t: number) => 24 + (276 * (t - start)) / (end - start), y = (v: number) => 100 - 90 * Math.max(v, 0);
  const pairs = points.slice(1).map((p, i) => [points[i], p] as const);
  const gap = ([a, b]: readonly [{ time: number }, { time: number }]) => b.time - a.time > GAP_DAYS * DAY;
  const best = points.reduce((a, b) => (b.value > a.value ? b : a)), chosen = points.find((p) => p.i === date);
  return (
    <div className="border-b border-line py-3">
      <div className="text-[13.5px] text-muted">Greenness through the season</div>
      <svg viewBox="0 0 304 120" className="mt-1 block w-full text-[11px]" role="img" aria-label={`Greenest on ${readable(dates[best.i])} at ${best.value}`}>
        {pairs.filter(gap).map(([a, b]) => <g key={a.i}><rect x={x(a.time)} y={10} width={x(b.time) - x(a.time)} height={90} fill="var(--fv-surface-2)" />{x(b.time) - x(a.time) > 44 && <text x={(x(a.time) + x(b.time)) / 2} y={58} textAnchor="middle" fill="var(--fv-muted)">Cloudy</text>}</g>)}
        {[0, 0.5, 1].map((v) => <g key={v}><path d={`M24 ${y(v)}H300`} stroke="var(--fv-line)" /><text x={18} y={y(v) + 4} textAnchor="end" fill="var(--fv-muted)">{v}</text></g>)}
        {[5, 6, 7, 8, 9, 10, 11].map((m) => <text key={m} x={x(Date.UTC(2026, m, 15))} y={116} textAnchor="middle" fill="var(--fv-muted)">{'JFMAMJJASOND'[m]}</text>)}
        {pairs.filter((p) => !gap(p)).map(([a, b]) => <path key={a.i} d={`M${x(a.time)} ${y(a.value)}L${x(b.time)} ${y(b.value)}`} stroke="var(--fv-success)" strokeWidth={2} />)}
        {points.map((p) => <circle key={p.i} cx={x(p.time)} cy={y(p.value)} r={2.2} fill="var(--fv-success)" />)}
        {chosen && <circle cx={x(chosen.time)} cy={y(chosen.value)} r={5} fill="#FF5A1F" stroke="#fff" strokeWidth={1.5} />}
      </svg>
      <p className="mt-1 text-[13px] text-muted">Greenest clear date: {best.value.toFixed(2)} on {readable(dates[best.i])}.</p>
    </div>);
}

export function ExampleVillages() {
  const q = useQuery<Results>('crop-greenness', async () => { const r = await fetch('/assets/crop-greenness.json'); if (!r.ok) throw new Error('The crop greenness results could not be loaded.'); return r.json(); }, { staleMs: 3600000 });
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!q.data) return <Skel className="h-[560px]" />;
  return (
    <>
      <p className="mb-3 text-[14px] text-fg-2">Two example villages on 16 December 2026, and how they changed from June. These are not your project's data.</p>
      <Explorer results={q.data} about="Outlines are estimated from satellite images and are not legal boundaries." />
    </>);
}

export function Explorer({ results, about }: { results: Results; about: string }) {
  const [vi, setVi] = useState(0);
  const village = results.villages[vi];
  const [layer, setLayer] = useState<Layer>('chlorophyll');
  const [date, setDate] = useState(() => mainDate(village));
  const [picked, setPicked] = useState<number | null>(null);
  const [view, setView] = useState<View>(() => wholeView(village));
  const [playing, setPlaying] = useState(false);
  const [find, setFind] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; view: View; scale: number; target: EventTarget; moved: boolean } | null>(null);
  const layers = (Object.keys(LAYERS) as Layer[]).filter((k) => (k === 'season' ? village.dates.length > 1 : k !== 'photo' || !!village.picture));
  const field = picked === null ? null : village.fields[picked];
  const limit = limitOf(results, layer);
  const good = useMemo(() => village.fields.filter((f) => f.quality === 'ok').length, [village]);
  const open = (i: number) => { const v = results.villages[i]; setVi(i); setDate(mainDate(v)); setView(wholeView(v)); setPicked(null); setPlaying(false); };
  const zoom = (factor: number, at?: { x: number; y: number }) => setView((v) => {
    const full = wholeView(village), p = at || { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const next = { x: p.x - (p.x - v.x) * factor, y: p.y - (p.y - v.y) * factor, w: v.w * factor, h: v.h * factor };
    return next.w >= full.w ? full : next.w < full.w / 25 ? v : next;
  });
  const search = (text: string) => {
    setFind(text);
    const id = text.trim().toUpperCase(), i = results.villages.findIndex((v) => v.fields.some((f) => f.farm_id.toUpperCase() === id));
    if (i < 0) return;
    if (i !== vi) open(i);
    setPicked(results.villages[i].fields.findIndex((f) => f.farm_id.toUpperCase() === id));
  };
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => setDate((d) => { if (d >= village.dates.length - 1) { setPlaying(false); return d; } return d + 1; }), 450);
    return () => window.clearInterval(t);
  }, [playing, village]);
  useEffect(() => { // React's own wheel listener cannot stop the page from scrolling
    const el = svg.current; if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.18 : 0.85, new DOMPoint(e.clientX, e.clientY).matrixTransform(el.getScreenCTM()!.inverse())); };
    el.addEventListener('wheel', onWheel, { passive: false }); return () => el.removeEventListener('wheel', onWheel);
  }, [village]);
  const zoomButton = 'grid h-9 w-9 place-items-center text-fg-2 hover:bg-surface-2 hover:text-fg';
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {results.villages.length > 1 && <Tabs value={String(vi)} onChange={(v) => open(Number(v))} items={results.villages.map((v, i) => ({ value: String(i), label: v.name }))} />}
        <Tabs value={layer} onChange={(v) => { setLayer(v); setPlaying(false); }} items={layers.map((k) => ({ value: k, label: LAYERS[k].label }))} />
        <label className="relative w-[190px]"><span className="sr-only">Find a field ID</span><LuSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" /><Input value={find} onChange={(e) => search(e.target.value)} placeholder={`Field ID, e.g. ${village.fields[0]?.farm_id}`} className="pl-8" /></label>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative h-[62vh] min-h-[380px] overflow-hidden rounded-xl border border-line bg-[var(--fv-map-bg)]">
          <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="h-full w-full cursor-grab touch-none" role="img" aria-label="Map of estimated field outlines. Use the field ID box to choose a field by keyboard."
            onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, view, scale: svg.current!.getScreenCTM()!.a, target: e.target, moved: false }; svg.current!.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.hypot(dx, dy) > 4) d.moved = true; if (d.moved) setView({ ...d.view, x: d.view.x - dx / d.scale, y: d.view.y - dy / d.scale }); }}
            onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) { const i = (d.target as SVGElement).dataset?.i; setPicked(i === undefined ? null : Number(i)); } }} onPointerCancel={() => { drag.current = null; }}>
            <Fields village={village} results={results} layer={layer} date={date} picked={picked} />
          </svg>
          <div className="fv-tool absolute right-3 top-3 divide-y divide-line overflow-hidden rounded-xl">
            <button className={zoomButton} onClick={() => zoom(0.7)} aria-label="Zoom in"><LuPlus className="h-4 w-4" /></button><button className={zoomButton} onClick={() => zoom(1.43)} aria-label="Zoom out"><LuMinus className="h-4 w-4" /></button>
            <button className={zoomButton} onClick={() => setView(wholeView(village))} aria-label="Show the whole village"><LuMaximize2 className="h-4 w-4" /></button>
          </div>
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-end gap-2">
            <div className="fv-tool w-[230px] rounded-xl px-3 py-2 text-[12.5px] text-fg-2">
              <b className="text-fg">{LAYERS[layer].label}</b><div>{LAYERS[layer].unit}</div>
              {layer !== 'photo' && <><div className="my-1.5 h-2.5 rounded-sm" style={{ background: `linear-gradient(90deg,${[0, 0.25, 0.5, 0.75, 1].map(colour).join()})` }} /><div className="flex justify-between tabular-nums"><span>0</span><span>{limit} or more</span></div><div className="mt-0.5">Grey: {layer === 'season' ? 'hidden by cloud or too small' : 'no estimate'}</div></>}
            </div>
            {layer === 'season' && <div className="fv-tool flex min-w-[220px] flex-1 items-center gap-3 rounded-xl px-3 py-2">
              <button onClick={() => { if (!playing && village.dates[date] >= MAIN_DATE) setDate(0); setPlaying(!playing); }} className="h-8 rounded-lg px-3 text-[13px] font-semibold text-fg ring-1 ring-line hover:bg-surface-2">{playing ? 'Stop' : 'Play'}</button>
              <input type="range" min={0} max={village.dates.length - 1} value={date} onChange={(e) => { setPlaying(false); setDate(Number(e.target.value)); }} aria-label="Image date" className="fv-range min-w-0 flex-1" />
              <span className="w-14 text-right text-[13px] font-semibold tabular-nums text-fg">{readable(village.dates[date])}</span></div>}
          </div>
        </div>
        <aside aria-live={playing ? 'off' : 'polite'} className="overflow-y-auto rounded-xl border border-line bg-surface p-4 lg:max-h-[62vh]">
          {!field ? <>
            <h2 className="text-[18px] font-semibold text-fg">{village.name}</h2><p className="text-[13.5px] text-muted">{village.fields.length} fields, {good} with a good estimate</p>
            <p className="mt-3 text-[14px] text-fg-2">Click a field to see its chlorophyll, leaf area and greenness.</p>
          </> : <>
            <h2 className="text-[18px] font-semibold text-fg">{field.farm_id}</h2><p className="text-[13.5px] text-muted">{village.name}{field.area_ha !== null && `, ${field.area_ha.toFixed(2)} ha`}</p>
            <p className={cn('mt-3 rounded-lg px-3 py-2 text-[13.5px]', field.quality === 'ok' ? 'bg-success/10 text-fg' : 'bg-warning/12 text-warning-fg')}>{QUALITY[field.quality] || field.quality}</p>
            <Measure label="Chlorophyll" unit={LAYERS.chlorophyll.unit} value={field.chlorophyll} sd={field.chlorophyll_sd} limit={results.limits.chlorophyll} note="Green pigment in all the leaves together." />
            <Measure label="Leaf area" unit={LAYERS.lai.unit} value={field.lai} sd={field.lai_sd} limit={results.limits.lai} note="" />
            <Measure label="Greenness" unit={LAYERS.ndvi.unit} value={field.ndvi} limit={results.limits.ndvi} note="Calculated from red and near-infrared light." />
            {village.dates.length > 1 && <SeasonChart field={field} dates={village.dates} date={date} />}
          </>}
          <p className="mt-3 text-[12.5px] leading-relaxed text-muted">Chlorophyll and leaf area are model estimates, not checked in the field. The likely range is the model's own uncertainty. {about}</p>
        </aside>
      </div>
    </>
  );
}
