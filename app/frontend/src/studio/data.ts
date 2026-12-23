// Where the studio's results come from: the latest finished prediction and verification of the active project,
// and the feature run they were computed from. Nothing here is invented: every URL is an output the backend wrote.
import { useEffect, useState } from 'react';
import { api, useQuery } from '../lib/core';

export type Results = {
  predictJob: any | null; verifyRun: any | null; featuresJobId: string | null;
  predictUrl: string | null; verifyUrl: string | null; classes: string[]; loading: boolean;
};

export function useResults(pid: string | null): Results {
  const pj = useQuery<{ items: any[] }>(pid ? `pjobs:${pid}:predict` : null, () => api(`/projects/${pid}/jobs?kind=predict`), { staleMs: 5000 });
  const vr = useQuery<{ items: any[] }>(pid ? `plat:ver:${pid}` : null, () => api(`/projects/${pid}/verification`), { staleMs: 5000 });
  const p = (pj.data?.items || []).find((j) => j.status === 'succeeded' && (j.outputs || []).some((o: any) => o.role === 'map')) || null;
  const v = (vr.data?.items || []).find((r) => !p || r.summary?.predict_job_id === p.id) || null;
  return {
    predictJob: p, verifyRun: v, featuresJobId: p?.summary?.features_job_id || p?.config?.features_job_id || null,
    predictUrl: p ? `/api/v1/jobs/${p.id}/files/parcels_predicted.geojson` : null,
    verifyUrl: v ? `/api/v1/verification/${v.id}/map.geojson` : null,
    classes: p ? Object.keys(p.summary?.distribution?.crop_type || {}) : [],
    loading: !pj.data || !vr.data,
  };
}

const cache = new Map<string, Promise<any>>();
export function fetchJson(url: string | null): Promise<any> {
  if (!url) return Promise.resolve(null);
  if (!cache.has(url)) cache.set(url, fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return cache.get(url)!;
}
export function useJson<T = any>(url: string | null): T | null {
  const [d, setD] = useState<T | null>(null);
  useEffect(() => { let on = true; setD(null); fetchJson(url).then((x) => { if (on) setD(x); }); return () => { on = false; }; }, [url]);
  return d;
}

/** Project a FeatureCollection into an SVG box (equirectangular, corrected for latitude). */
export function projector(fc: any, W: number, H: number, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (c: any) => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else for (const k of c) walk(k); };
  for (const f of fc?.features || []) if (f.geometry) walk(f.geometry.coordinates);
  if (!Number.isFinite(x0)) return null;
  const k = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
  const sx = (W - 2 * pad) / ((x1 - x0) * k || 1), sy = (H - 2 * pad) / ((y1 - y0) || 1); const s = Math.min(sx, sy);
  const ox = pad + (W - 2 * pad - (x1 - x0) * k * s) / 2, oy = pad + (H - 2 * pad - (y1 - y0) * s) / 2;
  const P = (lon: number, lat: number) => [ox + (lon - x0) * k * s, oy + (y1 - lat) * s];
  const path = (g: any) => {
    const ring = (r: any[]) => r.map((c, i) => { const [x, y] = P(c[0], c[1]); return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('') + 'Z';
    if (!g) return '';
    if (g.type === 'Polygon') return g.coordinates.map(ring).join('');
    if (g.type === 'MultiPolygon') return g.coordinates.map((p: any) => p.map(ring).join('')).join('');
    return '';
  };
  const cx = (g: any) => { let a = 0, b = 0, n = 0; const w = (c: any) => { if (typeof c[0] === 'number') { a += c[0]; b += c[1]; n++; } else for (const k2 of c) w(k2); }; if (g) w(g.coordinates); return n ? P(a / n, b / n)[0] : 0; };
  return { P, path, cx, bbox: [x0, y0, x1, y1] };
}

/** A plausible field mosaic for the introduction when the project has no parcels yet. Clearly labelled as an illustration. */
export function illustrativeFields(n = 260) {
  const feats: any[] = []; let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const crops = ['Cotton', 'Tur', 'Gram', 'Orange', 'Fallow'];
  const cols = 20, rows = Math.ceil(n / cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = 77.6 + c * 0.0024 + (rnd() - 0.5) * 0.0004, y = 20.95 - r * 0.0021 + (rnd() - 0.5) * 0.0004;
    const w = 0.0019 + rnd() * 0.0004, h = 0.0016 + rnd() * 0.0004, sk = (rnd() - 0.5) * 0.0004;
    feats.push({ type: 'Feature', properties: { crop_type: crops[Math.floor(rnd() * 5)] }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y + sk], [x + w + sk, y - h], [x + sk, y - h - sk], [x, y]]] } });
  }
  return { type: 'FeatureCollection', features: feats };
}
