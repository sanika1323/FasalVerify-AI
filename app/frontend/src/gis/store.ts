// Shared state of the geospatial workspace: one store read by the map, the toolbar and the workflow widget.
import { createStore } from '../lib/core';
import type { BasemapId, Camera } from './map';
import type { JobConfig } from './api';

export type Stage = 'workspace' | 'prepare' | 'data' | 'aoi' | 'configure' | 'process' | 'results';
export const STEPS: { key: Stage[]; label: string }[] = [
  { key: ['prepare', 'data'], label: 'Data' },
  { key: ['aoi'], label: 'Area' },
  { key: ['configure'], label: 'Configure' },
  { key: ['process'], label: 'Process' },
  { key: ['results'], label: 'Results' },
];

export type LayerPref = { visible: boolean; opacity: number };

export type WsState = {
  stage: Stage;
  widget: { mode: 'expanded' | 'compact'; x: number | null; y: number | null };
  basemap: BasemapId;
  labels: boolean;
  layers: Record<string, LayerPref>;          // by overlay id
  aoiId: string | null;                       // AOI shown / being processed
  jobId: string | null;                       // job shown in Process / Results
  view: 'original' | 'processed';             // which layers to show for processed datasets
  config: Partial<JobConfig> | null;
  camera: Camera | null;
  cursor: { lon: number; lat: number } | null;
  mapError: string | null;
  measure: 'off' | 'distance' | 'area';
  identify: boolean;
  focus: number[] | null;                     // bounds to fit when the map is next shown
  order: string[];                            // user drawing order of overlays, top first
  layersOpen: boolean;                        // layer panel docked open
};

const initial: WsState = {
  stage: 'workspace', widget: { mode: 'expanded', x: null, y: null }, basemap: 'satellite', labels: true, layers: {}, aoiId: null, jobId: null,
  view: 'processed', config: null, camera: null, cursor: null, mapError: null, measure: 'off', identify: true, focus: null, order: [], layersOpen: false,
};

export const ws = createStore<WsState>({ ...initial });

import { getProjectScope } from '../lib/core';
const key = (wid: string | null) => `fv.geows.${wid || 'none'}.${getProjectScope() || 'none'}`;
const PERSIST: (keyof WsState)[] = ['stage', 'widget', 'basemap', 'labels', 'layers', 'aoiId', 'jobId', 'view', 'config', 'camera', 'order', 'layersOpen'];
let current: string | null | undefined;

/** Restore the per-workspace UI state saved on this device (stage, widget, layers, camera). */
export function loadWs(wid: string | null) {
  current = wid;
  let saved: Partial<WsState> = {};
  try { saved = JSON.parse(localStorage.getItem(key(wid)) || '{}'); } catch { saved = {}; }
  const focus = ws.get().focus;
  ws.set({ ...initial, ...saved, cursor: null, mapError: null, measure: 'off', focus, stage: wid ? (saved.stage && saved.stage !== 'workspace' ? saved.stage : 'prepare') : 'workspace' });
}

let t: number | undefined;
ws.subscribe(() => {
  if (current === undefined) return;
  window.clearTimeout(t);
  t = window.setTimeout(() => {
    const s = ws.get();
    const out: any = {};
    for (const k of PERSIST) out[k] = s[k];
    try { localStorage.setItem(key(current ?? null), JSON.stringify(out)); } catch { /* storage unavailable */ }
  }, 400);
});

export const go = (stage: Stage) => ws.set({ stage, widget: { ...ws.get().widget, mode: 'expanded' } });
export const layerPref = (id: string, def: LayerPref = { visible: true, opacity: 1 }) => ws.get().layers[id] || def;
export const setLayer = (id: string, p: Partial<LayerPref>, def: LayerPref = { visible: true, opacity: 1 }) =>
  ws.set((s) => ({ layers: { ...s.layers, [id]: { ...(s.layers[id] || def), ...p } } }));

/** Move an overlay before another one (drag-and-drop) or one step up / down within its group. */
export function moveLayer(id: string, groupIds: string[], to: { before?: string; step?: -1 | 1 }) {
  const cur = [...groupIds];
  const i = cur.indexOf(id); if (i < 0) return;
  cur.splice(i, 1);
  let j = to.before ? cur.indexOf(to.before) : i + (to.step || 0);
  if (j < 0) j = to.before ? cur.length : 0;
  cur.splice(Math.min(j, cur.length), 0, id);
  const rest = ws.get().order.filter((x) => !groupIds.includes(x));
  ws.set({ order: [...cur, ...rest] });
}
export const byOrder = <T extends { id: string }>(list: T[], order: string[]) => {
  const pos = (id: string) => { const i = order.indexOf(id); return i < 0 ? 1e6 : i; };
  return list.map((x, k) => ({ x, k })).sort((a, b) => pos(a.x.id) - pos(b.x.id) || a.k - b.k).map((e) => e.x);
};
