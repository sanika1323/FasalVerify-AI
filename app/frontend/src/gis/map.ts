// MapLibre GL JS wrapper for the geospatial workspace. MapLibre is loaded at runtime from /maplibre/ (copied in by the build).
import { createStore } from '../lib/core';

declare global { interface Window { maplibregl?: any } }

export type BasemapId = 'satellite' | 'streets' | 'terrain';
export type Camera = { lon: number; lat: number; zoom: number; bearing: number; pitch: number };

/** The one live map, shared by the canvas, the toolbar and the workflow widget. */
export const mapHandle = createStore<{ map: GisMap | null; status: 'loading' | 'ready' | 'missing' }>({ map: null, status: 'loading' });

let loading: Promise<any> | null = null;
export function loadMaplibre(): Promise<any> {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-maplibre]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = '/maplibre/maplibre-gl.css'; css.dataset.maplibre = '1';
      document.head.appendChild(css);
    }
    const s = document.createElement('script');
    s.src = '/maplibre/maplibre-gl.js'; s.async = true;
    s.onload = () => (window.maplibregl ? resolve(window.maplibregl) : reject(new Error('missing')));
    s.onerror = () => { loading = null; reject(new Error('missing')); };
    document.head.appendChild(s);
  });
  return loading;
}

export const BASEMAPS: Record<BasemapId, { name: string; description: string; tiles: string[]; maxzoom: number; attribution: string }> = {
  satellite: {
    name: 'Satellite', description: 'Sentinel-2 cloudless 2020 (10 m)',
    tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'], maxzoom: 17,
    attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)',
  },
  streets: {
    name: 'Streets', description: 'OpenStreetMap standard map',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], maxzoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  },
  terrain: {
    name: 'Terrain', description: 'Topographic map with relief (OpenTopoMap)',
    tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), maxzoom: 17,
    attribution: 'Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, SRTM · Style © <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)',
  },
};
const LABELS = {
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
  attribution: 'Labels © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, HERE, Garmin, © OpenStreetMap contributors',
};

/** Something drawn above the basemap. The list order is the drawing order: first = top. */
export type Overlay =
  | { id: string; kind: 'image'; url: string; corners: number[][]; visible: boolean; opacity: number }
  | { id: string; kind: 'geojson'; data: any; visible: boolean; opacity: number; color: string; dashed?: boolean; fill?: number; width?: number;
      /** Colour features by a property value (categorical). */
      colorBy?: { prop: string; stops: Record<string, string>; fallback?: string }; title?: string }
  | { id: string; kind: 'labels'; visible: boolean; opacity: number };

const EMPTY = { type: 'FeatureCollection', features: [] as any[] };
const parts = (o: Overlay) => (o.kind === 'image' ? [`${o.id}::img`] : o.kind === 'labels' ? [`${o.id}::lbl`] : [`${o.id}::fill`, `${o.id}::line`, `${o.id}::pt`]);

export type MapEvents = { onMove?: (c: Camera) => void; onCursor?: (p: { lon: number; lat: number } | null) => void; onTileError?: (m: string) => void };

export class GisMap {
  map: any;
  ml: any;
  private overlays = new Map<string, Overlay>();
  private ready: Promise<void>;
  private tileErrors = 0;
  /** Layers drawn above all overlays (AOI drawing). Kept on top after every sync. */
  topLayers: string[] = [];

  constructor(ml: any, container: HTMLElement, opts: { basemap: BasemapId; camera: Camera | null; events: MapEvents }) {
    this.ml = ml;
    const sources: Record<string, any> = {};
    const layers: any[] = [{ id: 'background', type: 'background', paint: { 'background-color': '#E7E6DF' } }];
    for (const [id, b] of Object.entries(BASEMAPS)) {
      sources[`basemap-${id}`] = { type: 'raster', tiles: b.tiles, tileSize: 256, maxzoom: b.maxzoom, attribution: b.attribution };
      layers.push({ id: `basemap-${id}`, type: 'raster', source: `basemap-${id}`, layout: { visibility: id === opts.basemap ? 'visible' : 'none' }, paint: { 'raster-fade-duration': 200 } });
    }
    const cam = opts.camera;
    this.map = new ml.Map({
      container, style: { version: 8, sources, layers },
      center: cam ? [cam.lon, cam.lat] : [defaultLon(), 20], zoom: cam ? cam.zoom : 2.4, bearing: cam?.bearing || 0, pitch: cam?.pitch || 0,
      attributionControl: false, maxPitch: 60, fadeDuration: 150, preserveDrawingBuffer: true,
    });
    this.map.addControl(new ml.AttributionControl({ compact: true }), 'bottom-right');
    this.map.addControl(new ml.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
    this.ready = new Promise((r) => this.map.once('load', () => r()));
    this.ready.then(() => container.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    const ev = opts.events;
    const emit = () => { const c = this.map.getCenter(); ev.onMove?.({ lon: c.lng, lat: c.lat, zoom: this.map.getZoom(), bearing: this.map.getBearing(), pitch: this.map.getPitch() }); };
    this.map.on('moveend', emit); this.map.on('rotate', emit);
    this.map.on('mousemove', (e: any) => ev.onCursor?.({ lon: e.lngLat.lng, lat: e.lngLat.lat }));
    this.map.on('mouseout', () => ev.onCursor?.(null));
    this.map.on('error', (e: any) => {
      const msg = String(e?.error?.message || e?.error || '');
      if (e?.tile || /tile|Failed to fetch|AJAXError/i.test(msg)) { this.tileErrors += 1; if (this.tileErrors === 4) ev.onTileError?.('Some map tiles could not be loaded. Check your internet connection.'); }
    });
  }

  whenReady() { return this.ready; }

  setBasemap(id: BasemapId) {
    for (const k of Object.keys(BASEMAPS)) if (this.map.getLayer(`basemap-${k}`)) this.map.setLayoutProperty(`basemap-${k}`, 'visibility', k === id ? 'visible' : 'none');
    this.tileErrors = 0;
  }

  sync(list: Overlay[]) {
    const keep = new Set(list.map((o) => o.id));
    for (const id of [...this.overlays.keys()]) if (!keep.has(id)) this.remove(id);
    for (const o of list) this.upsert(o);
    for (const o of [...list].reverse()) for (const p of parts(o)) if (this.map.getLayer(p)) this.map.moveLayer(p);
    for (const l of this.topLayers) if (this.map.getLayer(l)) this.map.moveLayer(l);
  }

  fitBounds(b: number[] | null | undefined, opts: { padding?: any; duration?: number; maxZoom?: number } = {}) {
    if (!b || b.length < 4 || !b.every(Number.isFinite)) return;
    this.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: opts.padding ?? 80, duration: opts.duration ?? 1200, maxZoom: opts.maxZoom ?? 16, essential: true });
  }
  flyTo(c: Partial<Camera>) { this.map.flyTo({ center: c.lon !== undefined ? [c.lon, c.lat] : undefined, zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, essential: true }); }
  /** Features of visible vector overlays under a screen point, top first. */
  identify(point: { x: number; y: number }) {
    const ids = [...this.overlays.values()].filter((o) => o.kind === 'geojson' && o.visible).flatMap((o) => parts(o)).filter((l) => this.map.getLayer(l));
    if (!ids.length) return [];
    const box = [[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]];
    const seen = new Set<string>(); const out: { layer: string; title: string; properties: any }[] = [];
    for (const f of this.map.queryRenderedFeatures(box, { layers: ids })) {
      const id = String(f.layer.id).split('::')[0]; const k = id + JSON.stringify(f.properties);
      if (seen.has(k)) continue; seen.add(k);
      out.push({ layer: id, title: (this.overlays.get(id) as any)?.title || id, properties: f.properties });
    }
    return out.slice(0, 6);
  }
  /** PNG of the current view (basemap tiles must allow cross-origin use; most providers do). */
  exportPng(): string | null {
    try { return this.map.getCanvas().toDataURL('image/png'); } catch { return null; }
  }
  zoomBy(d: number) { d > 0 ? this.map.zoomIn() : this.map.zoomOut(); }
  resetNorth() { this.map.easeTo({ bearing: 0, pitch: 0, duration: 500 }); }
  resize() { this.map.resize(); }
  destroy() { try { this.map.remove(); } catch { /* already gone */ } }

  private upsert(o: Overlay) {
    const prev = this.overlays.get(o.id) as any;
    this.overlays.set(o.id, o);
    const vis = o.visible ? 'visible' : 'none';
    if (o.kind === 'labels') {
      if (!this.map.getSource(o.id)) this.map.addSource(o.id, { type: 'raster', tiles: LABELS.tiles, tileSize: 256, maxzoom: 19, attribution: LABELS.attribution });
      const l = `${o.id}::lbl`;
      if (!this.map.getLayer(l)) this.map.addLayer({ id: l, type: 'raster', source: o.id });
      this.map.setLayoutProperty(l, 'visibility', vis); this.map.setPaintProperty(l, 'raster-opacity', o.opacity);
      return;
    }
    if (o.kind === 'image') {
      const src = this.map.getSource(o.id);
      if (!src) this.map.addSource(o.id, { type: 'image', url: o.url, coordinates: o.corners });
      else if (prev && (prev.url !== o.url || JSON.stringify(prev.corners) !== JSON.stringify(o.corners))) src.updateImage({ url: o.url, coordinates: o.corners });
      const l = `${o.id}::img`;
      if (!this.map.getLayer(l)) this.map.addLayer({ id: l, type: 'raster', source: o.id, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } });
      this.map.setLayoutProperty(l, 'visibility', vis); this.map.setPaintProperty(l, 'raster-opacity', o.opacity);
      return;
    }
    const src = this.map.getSource(o.id);
    if (!src) this.map.addSource(o.id, { type: 'geojson', data: o.data || EMPTY });
    else if (prev && prev.data !== o.data) src.setData(o.data || EMPTY);
    const [fill, line, pt] = parts(o);
    const polys = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
    if (!this.map.getLayer(fill)) this.map.addLayer({ id: fill, type: 'fill', source: o.id, filter: polys, paint: { 'fill-color': o.color, 'fill-opacity': 0 } });
    if (!this.map.getLayer(line)) this.map.addLayer({ id: line, type: 'line', source: o.id, filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': o.color } });
    if (!this.map.getLayer(pt)) this.map.addLayer({ id: pt, type: 'circle', source: o.id, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 15, 6], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 15, 2], 'circle-stroke-color': '#ffffff' } });
    for (const p of [fill, line, pt]) this.map.setLayoutProperty(p, 'visibility', vis);
    const col = o.colorBy ? ['match', ['to-string', ['get', o.colorBy.prop]], ...Object.entries(o.colorBy.stops).flat(), o.colorBy.fallback || o.color] : o.color;
    this.map.setPaintProperty(fill, 'fill-color', col);
    this.map.setPaintProperty(fill, 'fill-opacity', (o.fill ?? 0.12) * o.opacity);
    this.map.setPaintProperty(line, 'line-color', col);
    this.map.setPaintProperty(line, 'line-opacity', o.opacity);
    this.map.setPaintProperty(line, 'line-width', o.width ?? 2);
    if (o.dashed) this.map.setPaintProperty(line, 'line-dasharray', [2, 1.5]);
    this.map.setPaintProperty(pt, 'circle-color', col);
    this.map.setPaintProperty(pt, 'circle-opacity', o.opacity);
    this.map.setPaintProperty(pt, 'circle-stroke-opacity', o.opacity);
  }

  private remove(id: string) {
    const o = this.overlays.get(id);
    if (o) for (const p of parts(o)) if (this.map.getLayer(p)) this.map.removeLayer(p);
    if (this.map.getSource(id)) this.map.removeSource(id);
    this.overlays.delete(id);
  }
}

/** A neutral starting longitude from the browser's time zone, so nobody's region is hard-coded. */
export function defaultLon() {
  const off = -new Date().getTimezoneOffset() / 60;
  return Math.max(-170, Math.min(170, off * 15));
}
