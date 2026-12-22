import { api, createStore, fetchQuery, invalidate } from '../lib/core';

export type Level = 'country' | 'state' | 'district' | 'subdistrict' | 'village' | 'coordinate' | 'other';
export type PlaceHit = { id: string; name: string; level: Level; level_label: string; country_code?: string | null; parents_text?: string; bbox?: number[] | null; center?: { lat: number; lon: number } | null; has_boundary: boolean };
export type Area = PlaceHit & { local_name?: string | null; parent_id?: string | null; parents: { id?: string; name: string; level: string }[]; geometry?: any; attribution?: string | null };
export type Member = { user_id: string; full_name: string; email: string; role: string; role_label: string; function?: string | null; added_at: string };
export type Workspace = {
  id: string; name: string; description?: string | null; purpose?: string | null; icon?: string | null; scope_mode: 'single' | 'multi';
  season_kind?: string | null; season_label?: string | null; season_year?: number | null; period_start?: string | null; period_end?: string | null;
  status: 'active' | 'draft' | 'archived'; created_at: string; updated_at: string; archived_at?: string | null; my_role: string; my_role_label: string;
  my_function?: string | null; geographies: Area[]; bbox?: number[] | null; map_state: { camera?: any; selected_area_id?: string | null };
  coverage?: { countries: string[]; states: string[]; districts: string[]; areas: string[] }; zone_count?: number; dataset_count?: number; aoi_count?: number;
  study_region?: string | null; focus?: { lon: number; lat: number } | null;
  member_count: number; can_manage: boolean; can_edit_map: boolean; is_owner: boolean; members?: Member[]; last_opened_at?: string | null;
};
export type GeoConfig = { roles: { id: string; name: string }[]; seasons: { id: string; name: string }[]; attribution: string; provider: string };

export const earth = createStore<{ activeId: string | null }>({ activeId: (() => { try { return localStorage.getItem('fv.activeWorkspace'); } catch { return null; } })() });
export function setActive(id: string | null) {
  earth.set({ activeId: id });
  try { id ? localStorage.setItem('fv.activeWorkspace', id) : localStorage.removeItem('fv.activeWorkspace'); } catch { /* storage unavailable */ }
  if (id) api(`/workspaces/${id}/open`, { method: 'POST' }).catch(() => {});
}

export const listKey = (status = 'active') => `ws:list:${status}`;
export const loadList = (status = 'active') => api<{ items: Workspace[] }>(`/workspaces?status=${status}`);
export const refreshWorkspaces = async () => { invalidate('ws:'); invalidate('hub:'); await fetchQuery(listKey(), () => loadList()); };

const areaCache = new Map<string, Promise<Area>>();
export function getArea(id: string): Promise<Area> {
  if (!areaCache.has(id)) areaCache.set(id, api<Area>(`/geo/areas/${encodeURIComponent(id)}`).catch((e) => { areaCache.delete(id); throw e; }));
  return areaCache.get(id)!;
}
export const getChildren = (id: string) => api<{ items: Area[] }>(`/geo/areas/${encodeURIComponent(id)}/children`).then((r) => r.items);
export const searchPlaces = (q: string, opts: { level?: string; within?: string } = {}, signal?: AbortSignal) => {
  const p = new URLSearchParams({ q, limit: '8', ...(opts.level ? { level: opts.level } : {}), ...(opts.within ? { within: opts.within } : {}) });
  return api<{ items: PlaceHit[] }>(`/geo/search?${p}`, { signal }).then((r) => r.items);
};

const RECENT = 'fv.recentPlaces';
export function recentPlaces(): PlaceHit[] { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
export function rememberPlace(p: PlaceHit) {
  try { localStorage.setItem(RECENT, JSON.stringify([p, ...recentPlaces().filter((x) => x.id !== p.id)].slice(0, 6))); } catch { /* ignore */ }
}

export const geoMessage = (e: any) => e?.code === 'geo_unavailable'
  ? 'Place search needs internet access to OpenStreetMap services. Check your connection and try again.'
  : e?.message || 'Something went wrong.';

export const fmtCoord = (lat: number, lon: number) => `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
export const fmtAlt = (m: number) => (m >= 1e5 ? `${Math.round(m / 1000).toLocaleString('en-IN')} km` : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
