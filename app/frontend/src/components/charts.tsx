import React, { useMemo, useRef, useState } from 'react';
import { scaleBand, scaleLinear, scaleSqrt, scaleTime } from 'd3-scale';
import { arc, line, pie, curveMonotoneX } from 'd3-shape';
import { cn, fmtInt, fmtNum, navigate, titleCase } from '../lib/core';
import { statusColor, statusLabel, StatusShape } from './ui';

const AXIS = 'var(--fv-faint)';
const GRID = 'var(--fv-line)';
const SERIES = ['var(--fv-primary)', '#2E9AA0', '#D69A37', '#8C6FD1', '#D45B5B', '#25866A', '#8A97A8'];

type Tip = { x: number; y: number; html: React.ReactNode } | null;
function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const el = tip && (
    <div className="pointer-events-none absolute z-20 rounded-md bg-raised px-2 py-1.5 text-[11.5px] shadow-[var(--shadow-pop)] hairline" style={{ left: tip.x + 10, top: tip.y - 8, transform: tip.x > 260 ? 'translateX(calc(-100% - 20px))' : undefined }}>{tip.html}</div>
  );
  return { setTip, el };
}
const rel = (e: React.MouseEvent, ref: React.RefObject<HTMLDivElement>) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

export function Legend({ items, className }: { items: { label: string; color?: string; status?: string }[]; className?: string }) {
  return <div className={cn('flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted', className)}>
    {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1.5">{i.status ? <StatusShape status={i.status} size={8} /> : <span className="h-2 w-2 rounded-[2px]" style={{ background: i.color }} />}{i.label}</span>)}
  </div>;
}

// ------------------------------------------------------------------ horizontal grouped/stacked bars
export function HBars({ rows, width, unit, stacked = true }: { rows: { key: string; label: string; values: Record<string, number>; total?: number; link?: string }[]; width: number; unit?: string; stacked?: boolean }) {
  const series = Array.from(new Set(rows.flatMap((r) => Object.keys(r.values))));
  const max = Math.max(1, ...rows.map((r) => r.total ?? (stacked ? Object.values(r.values).reduce((a, b) => a + b, 0) : Math.max(...Object.values(r.values)))));
  const labelW = Math.min(120, width * 0.32);
  const x = scaleLinear().domain([0, max]).range([0, Math.max(10, width - labelW - 48)]);
  return (
    <div className="space-y-2.5">
      <Legend items={series.map((s, i) => ({ label: s, color: SERIES[i] }))} />
      {rows.map((r) => (
        <button key={r.key} onClick={() => r.link && navigate(r.link)} className={cn('group flex w-full items-center gap-2 text-left', r.link && 'cursor-pointer')} disabled={!r.link}>
          <div className="truncate text-[12px] text-fg-2 group-hover:text-fg" style={{ width: labelW }}>{r.label}</div>
          <div className="relative h-[18px] flex-1 rounded-[3px] bg-surface-2">
            {r.total !== undefined && <div className="absolute inset-y-0 left-0 rounded-[3px] bg-line-strong/50" style={{ width: x(r.total) }} />}
            {stacked ? (() => { let acc = 0; return series.map((s, i) => { const w = x(r.values[s] || 0); const el = <div key={s} title={`${s}: ${fmtInt(r.values[s])}`} className="absolute inset-y-[3px] rounded-[2px]" style={{ left: x(acc), width: Math.max(0, w - 1), background: SERIES[i], opacity: 0.92 - i * 0.12 }} />; acc += r.values[s] || 0; return el; }); })()
              : series.map((s, i) => <div key={s} className="absolute rounded-[2px]" style={{ left: 0, top: 3 + i * (12 / series.length), height: 12 / series.length, width: x(r.values[s] || 0), background: SERIES[i] }} />)}
          </div>
          <div className="w-12 text-right text-[11.5px] tabular text-muted">{fmtInt(r.total ?? Object.values(r.values).reduce((a, b) => a + b, 0))}</div>
        </button>
      ))}
      {unit && <div className="text-right text-[10.5px] text-faint">{unit}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ vertical bars / histogram
export function Columns({ data, width, height, color = 'var(--fv-primary)', unit, max, line: lineData, lineLabel, flags }: { data: { label: string; n: number; color?: string }[]; width: number; height: number; color?: string; unit?: string; max?: number; line?: number[]; lineLabel?: string; flags?: number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { setTip, el } = useTip();
  const m = { t: 8, r: lineData ? 30 : 6, b: 22, l: 34 };
  const iw = Math.max(10, width - m.l - m.r), ih = Math.max(10, height - m.t - m.b);
  const x = scaleBand().domain(data.map((d) => d.label)).range([0, iw]).padding(0.22);
  const y = scaleLinear().domain([0, max ?? Math.max(1, ...data.map((d) => d.n))]).nice().range([ih, 0]);
  const y2 = scaleLinear().domain([0, 100]).range([ih, 0]);
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 46)));
  return (
    <div ref={ref} className="relative">
      <svg width={width} height={height} role="img">
        <g transform={`translate(${m.l},${m.t})`}>
          {y.ticks(4).map((t) => <g key={t}><line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={GRID} /><text x={-6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS} className="tabular">{fmtInt(t)}</text></g>)}
          {data.map((d, i) => (
            <g key={d.label} onMouseMove={(e) => setTip({ ...rel(e, ref), html: <><b>{d.label}</b><div className="text-muted">{fmtNum(d.n, d.n % 1 ? 1 : 0)} {unit}{lineData ? ` · ${lineLabel}: ${fmtNum(lineData[i])}` : ''}{flags?.[i] ? ` · ${flags[i]} failed` : ''}</div></> })} onMouseLeave={() => setTip(null)}>
              <rect x={x(d.label)} y={y(d.n)} width={x.bandwidth()} height={Math.max(0, ih - y(d.n))} rx={2} fill={d.color || color} opacity={0.9} />
              {flags?.[i] ? <circle cx={(x(d.label) || 0) + x.bandwidth() / 2} cy={y(d.n) - 6} r={3} fill="#E5675B" /> : null}
              {i % every === 0 && <text x={(x(d.label) || 0) + x.bandwidth() / 2} y={ih + 14} textAnchor="middle" fontSize="10" fill={AXIS}>{d.label}</text>}
            </g>
          ))}
          {lineData && <>
            <path d={line<number>().x((_, i) => (x(data[i].label) || 0) + x.bandwidth() / 2).y((v) => y2(v)).curve(curveMonotoneX)(lineData) || ''} fill="none" stroke="#D7A94D" strokeWidth={1.8} />
            {lineData.map((v, i) => <circle key={i} cx={(x(data[i].label) || 0) + x.bandwidth() / 2} cy={y2(v)} r={2.5} fill="#D7A94D" />)}
            {y2.ticks(4).map((t) => <text key={t} x={iw + 6} y={y2(t)} dy="0.32em" fontSize="10" fill="#D7A94D" opacity={0.8}>{t}%</text>)}
          </>}
        </g>
      </svg>
      {el}
    </div>
  );
}

// ------------------------------------------------------------------ donut
export function Donut({ slices, width, height, unit, onSelect, legend = true }: { slices: { key: string; label: string; color: string; value: number }[]; width: number; height: number; unit?: string; onSelect?: (k: string) => void; legend?: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  const size = Math.max(60, Math.min(height, legend ? width * 0.5 : width));
  const r = size / 2;
  const total = slices.reduce((a, s) => a + s.value, 0);
  const arcs = pie<any>().value((d) => d.value).sort(null).padAngle(0.012)(slices);
  const a = arc<any>().innerRadius(r * 0.62).outerRadius(r - 2).cornerRadius(2);
  const active = slices.find((s) => s.key === hover);
  return (
    <div className="flex h-full items-center gap-4">
      <svg width={size} height={size} className="shrink-0">
        <g transform={`translate(${r},${r})`}>
          {arcs.map((d) => <path key={d.data.key} d={a(d) || ''} fill={d.data.color} opacity={hover && hover !== d.data.key ? 0.35 : 0.95} onMouseEnter={() => setHover(d.data.key)} onMouseLeave={() => setHover(null)} onClick={() => onSelect?.(d.data.key)} className="transition-opacity" />)}
          <text textAnchor="middle" dy="-0.1em" fontSize={Math.max(12, r * 0.28)} fontWeight={600} fill="var(--fv-fg)" className="tabular">{fmtInt(active ? active.value : total)}</text>
          <text textAnchor="middle" dy="1.3em" fontSize="10" fill={AXIS}>{active ? active.label : `total ${unit || ''}`}</text>
        </g>
      </svg>
      {legend && <div className="min-w-0 flex-1 space-y-1.5">
        {slices.map((s) => (
          <div key={s.key} onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} className={cn('flex items-center gap-2 text-[12px]', hover && hover !== s.key && 'opacity-50')}>
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: s.color }} /><span className="flex-1 truncate text-fg-2">{s.label}</span>
            <span className="tabular text-muted">{total ? `${((s.value / total) * 100).toFixed(0)}%` : '—'}</span>
          </div>
        ))}
      </div>}
    </div>
  );
}

// ------------------------------------------------------------------ stacked columns
export function StackedColumns({ rows, series, width, height, labels }: { rows: { key: string; label: string; values: Record<string, number> }[]; series: string[]; width: number; height: number; labels?: (s: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { setTip, el } = useTip();
  const m = { t: 6, r: 6, b: 22, l: 36 };
  const iw = Math.max(10, width - m.l - m.r), ih = Math.max(10, height - m.t - m.b - 18);
  const x = scaleBand().domain(rows.map((r) => r.key)).range([0, iw]).padding(0.28);
  const y = scaleLinear().domain([0, Math.max(1, ...rows.map((r) => series.reduce((a, s) => a + (r.values[s] || 0), 0)))]).nice().range([ih, 0]);
  const col = (s: string, i: number) => statusColor(s) !== '#8E95A2' || s.includes('insufficient') ? statusColor(s) : SERIES[i];
  const every = Math.ceil(rows.length / Math.max(1, Math.floor(iw / 56)));
  return (
    <div ref={ref} className="relative">
      <Legend className="mb-1.5" items={series.map((s, i) => ({ label: labels ? labels(s) : statusLabel(s), status: s }))} />
      <svg width={width} height={height - 18}>
        <g transform={`translate(${m.l},${m.t})`}>
          {y.ticks(4).map((t) => <g key={t}><line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={GRID} /><text x={-6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS}>{fmtInt(t)}</text></g>)}
          {rows.map((r, ri) => { let acc = 0; return (
            <g key={r.key} onMouseMove={(e) => setTip({ ...rel(e, ref), html: <><b>{r.label}</b>{series.map((s) => <div key={s} className="flex justify-between gap-3 text-muted"><span>{labels ? labels(s) : statusLabel(s)}</span><span className="tabular">{fmtInt(r.values[s])}</span></div>)}</> })} onMouseLeave={() => setTip(null)}>
              {series.map((s, i) => { const v = r.values[s] || 0; const y0 = y(acc), y1 = y(acc + v); acc += v; return <rect key={s} x={x(r.key)} y={y1} width={x.bandwidth()} height={Math.max(0, y0 - y1 - 1)} fill={col(s, i)} opacity={0.9} rx={1.5} />; })}
              {ri % every === 0 && <text x={(x(r.key) || 0) + x.bandwidth() / 2} y={ih + 14} textAnchor="middle" fontSize="10" fill={AXIS}>{r.label}</text>}
            </g>); })}
        </g>
      </svg>
      {el}
    </div>
  );
}

// ------------------------------------------------------------------ lines
export function Lines({ points, series, width, height, unit }: { points: Record<string, any>[]; series: string[]; width: number; height: number; unit?: string }) {
  const m = { t: 8, r: 10, b: 22, l: 34 };
  const iw = Math.max(10, width - m.l - m.r), ih = Math.max(10, height - m.t - m.b - 18);
  const x = scaleBand().domain(points.map((p) => p.label)).range([0, iw]).padding(0.5);
  const y = scaleLinear().domain([0, Math.max(1, ...points.flatMap((p) => series.map((s) => p[s] || 0)))]).nice().range([ih, 0]);
  return (
    <div>
      <Legend className="mb-1.5" items={series.map((s) => ({ label: statusLabel(s), status: s }))} />
      <svg width={width} height={height - 18}>
        <g transform={`translate(${m.l},${m.t})`}>
          {y.ticks(4).map((t) => <g key={t}><line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={GRID} /><text x={-6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS}>{t}{unit?.startsWith('%') ? '%' : ''}</text></g>)}
          {points.map((p) => <text key={p.label} x={(x(p.label) || 0) + x.bandwidth() / 2} y={ih + 14} textAnchor="middle" fontSize="10" fill={AXIS}>{p.label}</text>)}
          {series.map((s) => (
            <g key={s}>
              <path d={line<any>().x((p) => (x(p.label) || 0) + x.bandwidth() / 2).y((p) => y(p[s] || 0)).curve(curveMonotoneX)(points) || ''} fill="none" stroke={statusColor(s)} strokeWidth={2} />
              {points.map((p) => <g key={p.label}><circle cx={(x(p.label) || 0) + x.bandwidth() / 2} cy={y(p[s] || 0)} r={3.5} fill="var(--fv-surface)" stroke={statusColor(s)} strokeWidth={2} /><text x={(x(p.label) || 0) + x.bandwidth() / 2} y={y(p[s] || 0) - 8} textAnchor="middle" fontSize="10" fill="var(--fv-fg-2)" className="tabular">{fmtNum(p[s])}</text></g>)}
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ funnel
export function Funnel({ stages, link }: { stages: { label: string; n: number }[]; link?: string }) {
  const max = Math.max(1, ...stages.map((s) => s.n));
  const colors = ['#777F8C', '#D7A94D', '#37C9E8', '#6558F5', '#9B8AFB', '#3FB68B'];
  return (
    <div className="space-y-1.5">
      {stages.map((s, i) => (
        <button key={s.label} onClick={() => link && navigate(link)} className="group flex w-full items-center gap-2.5 text-left">
          <div className="w-[118px] shrink-0 text-[12px] text-fg-2 group-hover:text-fg">{s.label}</div>
          <div className="relative h-5 flex-1"><div className="absolute inset-y-0 left-0 rounded-[3px] transition-[width] duration-500" style={{ width: `${Math.max(2, (s.n / max) * 100)}%`, background: colors[i % colors.length], opacity: 0.85 }} /></div>
          <div className="w-10 text-right text-[12px] tabular text-fg">{fmtInt(s.n)}</div>
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ heatmap
export function Heatmap({ rows, columns }: { rows: { key: string; label: string; cells: Record<string, number>; total: number; link?: string }[]; columns: string[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px] text-[11.5px]">
        <thead><tr><th />{columns.map((c) => <th key={c} className="px-1 pb-1 text-left font-medium text-muted"><span className="inline-flex items-center gap-1"><StatusShape status={c} size={8} />{statusLabel(c).split(' ')[0]}</span></th>)}<th className="text-right text-muted font-medium">n</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.key} className="cursor-pointer" onClick={() => r.link && navigate(r.link)}>
            <td className="pr-2 text-fg-2 whitespace-nowrap">{r.label}</td>
            {columns.map((c) => { const v = r.cells[c] || 0; return <td key={c} title={`${statusLabel(c)}: ${v}%`} className="h-7 min-w-12 rounded-[3px] text-center tabular" style={{ background: `color-mix(in oklab, ${statusColor(c)} ${Math.min(85, 8 + v * 2.2)}%, transparent)`, color: v > 25 ? '#fff' : 'var(--fv-fg-2)' }}>{v.toFixed(0)}</td>; })}
            <td className="text-right tabular text-muted">{fmtInt(r.total)}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ satellite timeline
export function ObservationTimeline({ items, start, end, width, height }: { items: { platform: string; acquired_at: string; cloud_pct: number | null; status: string; district_code: string }[]; start: string; end: string; width: number; height: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { setTip, el } = useTip();
  const m = { l: 74, r: 10, t: 10, b: 22 };
  const iw = Math.max(20, width - m.l - m.r);
  const x = scaleTime().domain([new Date(start), new Date(end)]).range([0, iw]);
  const lanes = ['sentinel-1', 'sentinel-2'];
  const laneH = Math.max(36, (height - m.t - m.b - 34) / 2);
  const now = new Date();
  return (
    <div ref={ref} className="relative">
      <svg width={width} height={m.t + laneH * 2 + m.b + 8}>
        <g transform={`translate(${m.l},${m.t})`}>
          {x.ticks(6).map((t) => <g key={+t}><line x1={x(t)} x2={x(t)} y1={0} y2={laneH * 2} stroke={GRID} /><text x={x(t)} y={laneH * 2 + 14} textAnchor="middle" fontSize="10" fill={AXIS}>{t.toLocaleDateString('en-IN', { month: 'short' })}</text></g>)}
          {now > new Date(start) && now < new Date(end) && <line x1={x(now)} x2={x(now)} y1={-4} y2={laneH * 2} stroke="#D7A94D" strokeDasharray="3 3" />}
          {lanes.map((ln, li) => (
            <g key={ln} transform={`translate(0,${li * laneH})`}>
              <text x={-10} y={laneH / 2} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--fv-fg-2)">{ln === 'sentinel-1' ? 'S1 · Radar' : 'S2 · Optical'}</text>
              <line x1={0} x2={iw} y1={laneH / 2} y2={laneH / 2} stroke={GRID} />
              {items.filter((i) => i.platform === ln).map((i, k) => {
                const cx = x(new Date(i.acquired_at));
                const cloudy = (i.cloud_pct ?? 0) >= 60;
                const fill = i.status === 'failed' ? '#E5675B' : ln === 'sentinel-1' ? '#37C9E8' : cloudy ? 'var(--fv-faint)' : '#9B8AFB';
                const yy = laneH / 2 + (i.district_code.endsWith('NGP') ? -6 : 6);
                return <g key={k} onMouseMove={(e) => setTip({ ...rel(e, ref), html: <><b>{ln === 'sentinel-1' ? 'Sentinel-1' : 'Sentinel-2'} · {new Date(i.acquired_at).toLocaleDateString('en-IN')}</b><div className="text-muted">{i.district_code} · {i.status}{i.cloud_pct !== null ? ` · ${i.cloud_pct}% cloud` : ' · all-weather'}</div></> })} onMouseLeave={() => setTip(null)}>
                  {ln === 'sentinel-1' ? <rect x={cx - 3} y={yy - 3} width={6} height={6} fill={fill} rx={1} /> : <circle cx={cx} cy={yy} r={3.4} fill={cloudy ? 'none' : fill} stroke={fill} strokeWidth={1.4} />}
                </g>;
              })}
            </g>
          ))}
        </g>
      </svg>
      <Legend className="ml-[74px]" items={[{ label: 'Radar scene', color: '#37C9E8' }, { label: 'Optical, usable', color: '#9B8AFB' }, { label: 'Optical ≥60% cloud (hollow)', color: 'var(--fv-faint)' }, { label: 'Failed', color: '#E5675B' }, { label: 'Today', color: '#D7A94D' }]} />
      {el}
    </div>
  );
}

// ------------------------------------------------------------------ village map
export function VillageMap({ villages, talukas, metric, width, height, onVillage }: { villages: any[]; talukas: any[]; metric: string; width: number; height: number; onVillage?: (code: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { setTip, el } = useTip();
  const [zoom, setZoom] = useState({ k: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pad = 26;
  const lons = villages.map((v) => v.lon), lats = villages.map((v) => v.lat);
  const [minLon, maxLon, minLat, maxLat] = [Math.min(...lons) - 0.06, Math.max(...lons) + 0.06, Math.min(...lats) - 0.05, Math.max(...lats) + 0.05];
  const scale = Math.min((width - pad * 2) / (maxLon - minLon || 1), (height - pad * 2) / ((maxLat - minLat) * 1.07 || 1));
  const px = (lon: number) => pad + (lon - minLon) * scale + ((width - pad * 2) - (maxLon - minLon) * scale) / 2;
  const py = (lat: number) => height - pad - (lat - minLat) * scale * 1.07 - ((height - pad * 2) - (maxLat - minLat) * scale * 1.07) / 2;
  const r = scaleSqrt().domain([0, Math.max(1, ...villages.map((v) => v.parcels))]).range([2, Math.max(6, Math.min(16, width / 50))]);
  const val = (v: any) => metric === 'coverage' ? (v.parcels ? v.surveyed / v.parcels : 0) : metric === 'parcels' ? v.parcels / Math.max(...villages.map((x) => x.parcels)) : (v.assessed ? v.discrepancies / v.assessed : 0);
  const color = (t: number) => metric === 'discrepancy_rate'
    ? `color-mix(in oklab, #E3A23B ${Math.min(100, t * 600)}%, #37C9E8)`
    : `color-mix(in oklab, #6558F5 ${Math.min(100, t * 100)}%, #37C9E8)`;
  const gridLines = useMemo(() => { const out: number[] = []; for (let l = Math.ceil(minLon * 4) / 4; l < maxLon; l += 0.25) out.push(l); return out; }, [minLon, maxLon]);
  const gridLats = useMemo(() => { const out: number[] = []; for (let l = Math.ceil(minLat * 4) / 4; l < maxLat; l += 0.25) out.push(l); return out; }, [minLat, maxLat]);
  if (!villages.length) return null;
  return (
    <div ref={ref} className="relative h-full select-none overflow-hidden rounded-md bg-bg-2 dot-grid"
      onWheel={(e) => { const k = Math.min(6, Math.max(1, zoom.k * (e.deltaY < 0 ? 1.15 : 0.87))); const p = rel(e as any, ref); setZoom((z) => ({ k, x: p.x - (p.x - z.x) * (k / z.k), y: p.y - (p.y - z.y) * (k / z.k) })); }}
      onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, ox: zoom.x, oy: zoom.y }; }}
      onPointerMove={(e) => { if (drag.current && e.buttons) setZoom((z) => ({ ...z, x: drag.current!.ox + e.clientX - drag.current!.x, y: drag.current!.oy + e.clientY - drag.current!.y })); }}
      onPointerUp={() => { drag.current = null; }}>
      <svg width={width} height={height} role="img" aria-label="Village map">
        <g transform={`translate(${zoom.x},${zoom.y}) scale(${zoom.k})`}>
          {gridLines.map((l) => <g key={l}><line x1={px(l)} x2={px(l)} y1={0} y2={height} stroke={GRID} strokeDasharray="2 4" /><text x={px(l) + 3} y={height - 6} fontSize={9 / zoom.k} fill={AXIS}>{l.toFixed(2)}°E</text></g>)}
          {gridLats.map((l) => <g key={l}><line x1={0} x2={width} y1={py(l)} y2={py(l)} stroke={GRID} strokeDasharray="2 4" /><text x={4} y={py(l) - 3} fontSize={9 / zoom.k} fill={AXIS}>{l.toFixed(2)}°N</text></g>)}
          {talukas.map((t) => <text key={t.code} x={px(t.lon)} y={py(t.lat) - 22 / zoom.k} textAnchor="middle" fontSize={10.5 / zoom.k} fontWeight={600} fill="var(--fv-fg-2)" opacity={0.75} letterSpacing=".06em">{t.name.toUpperCase()}</text>)}
          {villages.map((v) => (
            <g key={v.code} className="cursor-pointer" onClick={() => onVillage?.(v.code)}
              onMouseMove={(e) => setTip({ ...rel(e, ref), html: <><b>{v.name}</b><div className="text-muted">{v.taluka} · {fmtInt(v.parcels)} parcels</div><div className="text-muted">Surveyed {fmtInt(v.surveyed)} · Potential discrepancies {fmtInt(v.discrepancies)}</div><div className="text-faint">Click to open parcels</div></> })} onMouseLeave={() => setTip(null)}>
              <circle cx={px(v.lon)} cy={py(v.lat)} r={r(v.parcels) / Math.sqrt(zoom.k)} fill={color(val(v))} fillOpacity={0.85} stroke="var(--fv-bg)" strokeWidth={1 / zoom.k} />
              {v.discrepancies > 0 && metric === 'discrepancy_rate' && val(v) > 0.12 && <path d={`M${px(v.lon)} ${py(v.lat) - r(v.parcels) / Math.sqrt(zoom.k) - 7 / zoom.k} l${4 / zoom.k} ${6 / zoom.k} h${-8 / zoom.k}z`} fill="#E3A23B" />}
            </g>
          ))}
        </g>
      </svg>
      <div className="absolute bottom-2 left-2 rounded-md bg-surface/90 px-2 py-1.5 text-[10.5px] text-muted hairline">
        <div className="mb-1 font-medium text-fg-2">{metric === 'discrepancy_rate' ? 'Potential-discrepancy rate' : metric === 'coverage' ? 'Survey coverage' : 'Parcel count'}</div>
        <div className="flex items-center gap-1.5"><span>low</span><span className="h-1.5 w-16 rounded-full" style={{ background: metric === 'discrepancy_rate' ? 'linear-gradient(90deg,#37C9E8,#E3A23B)' : 'linear-gradient(90deg,#37C9E8,#6558F5)' }} /><span>high</span>{metric === 'discrepancy_rate' && <span className="ml-1 inline-flex items-center gap-1"><svg width="8" height="7"><path d="M4 0 L8 7 L0 7z" fill="#E3A23B" /></svg>&gt;12%</span>}</div>
        <div className="mt-0.5">Circle size = parcels · scroll to zoom, drag to pan</div>
      </div>
      {zoom.k !== 1 && <button className="absolute right-2 top-2 rounded-md bg-surface/90 px-2 py-1 text-[11px] text-fg-2 hairline" onClick={() => setZoom({ k: 1, x: 0, y: 0 })}>Reset view</button>}
      {el}
    </div>
  );
}

export const seriesColor = (i: number) => SERIES[i % SERIES.length];
export { titleCase };
