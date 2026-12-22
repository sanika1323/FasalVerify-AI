// Types and calls for workspace datasets, areas of interest and processing jobs.
import { api, ApiError, getCsrf, getProjectScope, invalidate } from '../lib/core';

export type Dataset = {
  id: string; workspace_id: string; project_id?: string | null; role?: string | null; origin?: 'upload' | 'derived'; derived_from?: string[]; job_id?: string | null;
  synthetic?: boolean; sha256?: string | null; name: string; filename: string; ext: string; size_bytes: number;
  category: 'raster' | 'vector' | 'table' | 'evidence' | 'unknown'; category_label: string; kind_label: string | null;
  status: 'uploaded' | 'inspecting' | 'ready' | 'failed'; error: string | null; created_at: string; updated_at: string;
  has_preview: boolean; has_features: boolean; footprint?: any;
  meta: {
    crs?: { epsg: number; name: string; units: string }; crs_error?: string; bounds?: number[]; width?: number; height?: number; bands?: number; dtype?: string;
    nodata?: number | null; resolution?: number[]; resolution_m?: number[]; georeferenced?: boolean; map_ready?: boolean; note?: string; band_names?: string[];
    compression?: string; raster_kind?: string; preview?: { corners: number[][]; mode: string; bands?: number[]; stretch?: string; legend?: any };
    feature_count?: number; geometry_types?: Record<string, number>; attributes?: string[]; has_polygons?: boolean; polygon_area_m2?: number | null;
    row_count?: number; column_count?: number; columns?: string[]; coordinate_columns?: { lat: string; lon: string }; points_with_coordinates?: number;
    location?: { lat: number; lon: number }; taken_at?: string; camera?: string; sha256?: string; synthetic?: boolean; derived_hint?: boolean;
    provenance_note?: string; scales?: (number | null)[]; citation?: string; empty?: boolean; preamble?: string[];
  };
};

export type Aoi = {
  id: string; workspace_id: string; project_id?: string | null; name: string; geometry: any; source: 'polygon' | 'rectangle' | 'upload' | 'circle' | 'freehand' | 'extent'; source_dataset_id: string | null;
  area_m2: number; area_ha: number; perimeter_m: number | null; bbox: number[]; confirmed: boolean; created_at: string; updated_at: string;
};

export type JobStage = { key: string; label: string; status: 'pending' | 'running' | 'done' | 'skipped' | 'failed' | 'cancelled'; detail?: string | null; started_at?: string | null; finished_at?: string | null };
export type JobOutput = {
  file: string; role: 'clipped' | 'aligned' | 'index' | 'aoi' | 'manifest' | 'stack' | 'features' | 'parcels' | 'predictions' | 'map' | 'cases'; label: string; dataset_id?: string; crs?: { epsg: number; name: string };
  size?: number[]; bands?: number; resolution?: number[]; size_bytes?: number; sha256?: string;
  preview?: { file: string; corners: number[][]; mode: string; legend?: any };
};
export type Job = {
  id: string; workspace_id: string; project_id?: string | null; kind?: string; label?: string | null; aoi_id: string; aoi: { id: string; name: string; geometry: any; area_m2: number; bbox: number[] };
  config: JobConfig; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'; stage: string | null; progress: number; stages: JobStage[];
  logs?: { t: string; level: 'info' | 'warning' | 'error'; msg: string }[]; outputs: JobOutput[]; summary: any; warnings: string[]; error: string | null;
  created_at: string; started_at: string | null; finished_at: string | null;
};
export type JobConfig = {
  aoi_id: string; dataset_ids: string[]; align_to?: string | null; resolution: 'reference' | 'finest' | 'coarsest'; resampling: 'nearest' | 'bilinear';
  index?: { dataset_id: string; band_a: number; band_b: number; label?: string } | null;
};

export const dsKey = (wid: string) => `geo:datasets:${wid}:${getProjectScope()}`;
export const aoiKey = (wid: string) => `geo:aois:${wid}:${getProjectScope()}`;
export const jobsKey = (wid: string) => `geo:jobs:${wid}:${getProjectScope()}`;
export const loadDatasets = (wid: string) => api<{ items: Dataset[] }>(`/workspaces/${wid}/datasets`);
export const loadAois = (wid: string) => api<{ items: Aoi[] }>(`/workspaces/${wid}/aois`);
export const loadJobs = (wid: string) => api<{ items: Job[] }>(`/workspaces/${wid}/jobs?kind=aoi_processing`);
export const refreshData = (wid: string) => { invalidate(dsKey(wid)); invalidate(`ws:`); };

export type UploadHandle = { abort: () => void; promise: Promise<Dataset> };

/** Upload one file as the raw request body, reporting progress. The server inspects it before replying. */
export function uploadFile(wid: string, file: File, onProgress: (sent: number, total: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<Dataset>((resolve, reject) => {
    xhr.open('POST', `/api/v1/workspaces/${wid}/datasets`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-CSRF-Token', getCsrf());
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    if (getProjectScope()) xhr.setRequestHeader('X-Project-Id', getProjectScope());
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : file.size);
    xhr.onload = () => {
      let data: any = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(xhr.status, data?.error?.code || 'upload_failed', data?.error?.message || `Upload failed (${xhr.status})`, data?.error?.details));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'The upload was interrupted. Check your connection and try again.'));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', 'Upload cancelled.'));
    xhr.send(file);
  });
  return { abort: () => xhr.abort(), promise };
}

export const fmtBytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
export const fmtArea = (m2: number) => (m2 >= 1e8 ? `${(m2 / 1e6).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km²` : `${(m2 / 1e4).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ha`);
export const fmtRes = (d: Dataset) => {
  const r = d.meta.resolution_m;
  if (!r) return '—';
  const v = (r[0] + r[1]) / 2;
  return v >= 1000 ? `${(v / 1000).toFixed(1)} km` : v >= 1 ? `${v.toFixed(v < 10 ? 1 : 0)} m` : `${(v * 100).toFixed(0)} cm`;
};

/** Spherical-excess area of a lon/lat polygon or multipolygon, in m² (matches the server). */
export function geodesicArea(g: any): number {
  const R = 6371008.8;
  const ring = (r: number[][]) => {
    let s = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const [l1, p1] = [r[i][0] * Math.PI / 180, r[i][1] * Math.PI / 180];
      const [l2, p2] = [r[i + 1][0] * Math.PI / 180, r[i + 1][1] * Math.PI / 180];
      let dl = l2 - l1; dl = ((dl + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      s += dl * (2 + Math.sin(p1) + Math.sin(p2));
    }
    return Math.abs(s * R * R / 2);
  };
  if (!g) return 0;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.reduce((t: number, p: number[][][]) => t + ring(p[0]) - p.slice(1).reduce((a: number, h: number[][]) => a + ring(h), 0), 0);
}

export function bboxOf(g: any): number[] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (c: any) => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
  const geoms = g?.type === 'FeatureCollection' ? g.features.map((f: any) => f.geometry).filter(Boolean) : g?.type === 'Feature' ? [g.geometry] : g ? [g] : [];
  geoms.forEach((x: any) => x?.coordinates && walk(x.coordinates));
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** Share of the AOI's extent that a dataset's extent covers (0–1); an approximation by bounding boxes. */
export function extentCover(aoiBox: number[] | null | undefined, b: number[] | null | undefined): number | null {
  if (!aoiBox || !b) return null;
  const ix = Math.max(0, Math.min(aoiBox[2], b[2]) - Math.max(aoiBox[0], b[0]));
  const iy = Math.max(0, Math.min(aoiBox[3], b[3]) - Math.max(aoiBox[1], b[1]));
  const a = (aoiBox[2] - aoiBox[0]) * (aoiBox[3] - aoiBox[1]);
  return a > 0 ? Math.min(1, (ix * iy) / a) : null;
}
