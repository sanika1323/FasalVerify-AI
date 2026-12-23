// A light, theme-aware SVG preview of a project's parcels, coloured by a property. Drawn from stored GeoJSON only.
import React, { useMemo, useState } from 'react';
import { useQuery } from '../lib/core';

type FC = { type: 'FeatureCollection'; features: { properties: any; geometry: any }[] };

function rings(g: any): number[][][] {
  if (!g) return [];
  if (g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return g.coordinates.flat();
  return [];
}

export function MiniMap({ url, colorOf, height = 260, onPick, emptyText = 'No parcel layer yet' }: {
  url: string | null; colorOf: (p: any) => string; height?: number; onPick?: (p: any) => void; emptyText?: string;
}) {
  const q = useQuery<FC>(url ? `geo:mini:${url}` : null, async () => { const r = await fetch(url!, { credentials: 'same-origin' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); }, { staleMs: 60000 });
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const shapes = useMemo(() => {
    const fs = q.data?.features || [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const f of fs) for (const r of rings(f.geometry)) for (const [x, y] of r) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (!Number.isFinite(minX)) return null;
    const k = Math.cos(((minY + maxY) / 2) * Math.PI / 180);
    const w = (maxX - minX) * k, h = maxY - minY; const W = 1000, H = Math.max(200, Math.round(W * h / (w || 1)));
    const sx = W / (w || 1), sy = H / (h || 1);
    const d = fs.map((f) => rings(f.geometry).map((r) => 'M' + r.map(([x, y]) => `${((x - minX) * k * sx).toFixed(1)},${((maxY - y) * sy).toFixed(1)}`).join('L') + 'Z').join(''));
    return { W, H, d, props: fs.map((f) => f.properties || {}) };
  }, [q.data]);
  if (!url || q.error || (q.data && !shapes)) return <div className="grid place-items-center rounded-lg bg-surface-2 text-[13px] text-faint ring-1 ring-line" style={{ height }}>{emptyText}</div>;
  if (!shapes) return <div className="fv-skel" style={{ height }} />;
  const hp = hover ? shapes.props[hover.i] : null;
  return (
    <div className="relative overflow-hidden rounded-lg bg-[var(--fv-map-bg)] ring-1 ring-line" style={{ height }}>
      <svg viewBox={`-10 -10 ${shapes.W + 20} ${shapes.H + 20}`} preserveAspectRatio="xMidYMid meet" className="h-full w-full" role="img" aria-label="Parcel map preview"
        onMouseLeave={() => setHover(null)}>
        {shapes.d.map((d, i) => (
          <path key={i} d={d} fill={colorOf(shapes.props[i])} fillOpacity={hover?.i === i ? 0.95 : 0.7} stroke={hover?.i === i ? '#FFC94D' : 'var(--fv-surface)'} strokeWidth={hover?.i === i ? 3 : 0.8}
            vectorEffect="non-scaling-stroke" className="cursor-pointer transition-[fill-opacity]"
            onMouseMove={(e) => { const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setHover({ i, x: e.clientX - b.left, y: e.clientY - b.top }); }}
            onClick={() => onPick?.(shapes.props[i])} />))}
      </svg>
      {hp && hover && <div className="pointer-events-none absolute z-10 -translate-y-full rounded-md bg-[#142B4A] px-2 py-1 text-[12px] text-white shadow-lg" style={{ left: Math.min(hover.x + 10, 9999), top: hover.y - 6 }}>
        <b>{hp.parcel_id || hp.farm_id || hp.name || 'Parcel'}</b>{hp.outcome ? ` · ${String(hp.outcome).replace('_', ' ')}` : hp.crop_type ? ` · ${hp.crop_type}` : ''}</div>}
    </div>
  );
}
