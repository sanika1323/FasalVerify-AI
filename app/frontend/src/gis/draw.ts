// Drawing and editing an area of interest directly on the MapLibre map: polygon, rectangle, circle, freehand and vertex editing.
// Geometry is plain GeoJSON in lon/lat (EPSG:4326).
import type { GisMap } from './map';

export type DrawMode = 'idle' | 'polygon' | 'rectangle' | 'circle' | 'freehand' | 'edit';
const DRAG_MODES = ['rectangle', 'circle', 'freehand'];
type Pt = [number, number];
export type DrawState = { mode: DrawMode; ring: Pt[] | null; drafting: Pt[]; confirmed: boolean };

const SRC = 'aoi-draw';
const MASK = 'aoi-mask';
const VERT = 'aoi-vertices';
export const DRAW_LAYERS = ['aoi-mask::fill', 'aoi::glow', 'aoi::fill', 'aoi::line-under', 'aoi::line', 'aoi::draft', 'aoi::vertices', 'aoi::mid'];
const WORLD: Pt[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];

const close = (r: Pt[]): Pt[] => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);

export class AoiDraw {
  private g: GisMap;
  private m: any;
  state: DrawState = { mode: 'idle', ring: null, drafting: [], confirmed: false };
  private hover: Pt | null = null;
  private dragStart: Pt | null = null;
  private dragIdx: number | null = null;
  private listeners = new Set<(s: DrawState) => void>();
  private handlers: [string, any, string?][] = [];
  private multi: Pt[][][] | null = null;          // uploaded MultiPolygon shown read-only

  constructor(g: GisMap) {
    this.g = g; this.m = g.map;
    const m = this.m;
    m.addSource(SRC, { type: 'geojson', data: this.fc() });
    m.addSource(MASK, { type: 'geojson', data: this.maskFc() });
    m.addSource(VERT, { type: 'geojson', data: this.vertFc() });
    m.addLayer({ id: 'aoi-mask::fill', type: 'fill', source: MASK, paint: { 'fill-color': '#0F1A14', 'fill-opacity': 0.38 } });
    m.addLayer({ id: 'aoi::glow', type: 'line', source: SRC, filter: ['==', ['get', 'role'], 'shape'], paint: { 'line-color': '#7BE0A2', 'line-width': 10, 'line-opacity': 0.28, 'line-blur': 4 } });
    m.addLayer({ id: 'aoi::fill', type: 'fill', source: SRC, filter: ['==', ['get', 'role'], 'shape'], paint: { 'fill-color': '#7BE0A2', 'fill-opacity': 0.08 } });
    m.addLayer({ id: 'aoi::line-under', type: 'line', source: SRC, filter: ['==', ['get', 'role'], 'shape'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#0E3B25', 'line-width': 4 } });
    m.addLayer({ id: 'aoi::line', type: 'line', source: SRC, filter: ['==', ['get', 'role'], 'shape'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 2 } });
    m.addLayer({ id: 'aoi::draft', type: 'line', source: SRC, filter: ['==', ['get', 'role'], 'draft'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 2, 'line-dasharray': [2, 1.5] } });
    m.addLayer({ id: 'aoi::vertices', type: 'circle', source: VERT, filter: ['==', ['get', 'role'], 'v'], paint: { 'circle-radius': ['case', ['==', ['get', 'first'], true], 7, 5], 'circle-color': '#FFFFFF', 'circle-stroke-color': '#203F66', 'circle-stroke-width': 2.5 } });
    m.addLayer({ id: 'aoi::mid', type: 'circle', source: VERT, filter: ['==', ['get', 'role'], 'mid'], paint: { 'circle-radius': 3.5, 'circle-color': '#203F66', 'circle-opacity': 0.85, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } });
    g.topLayers = DRAW_LAYERS;
    this.bind();
  }

  subscribe(f: (s: DrawState) => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private emit() { for (const f of this.listeners) f(this.state); }

  /** Show a geometry (Polygon/MultiPolygon). Editing works on single polygons' outer ring. */
  setGeometry(g: any | null, confirmed = false) {
    this.multi = null;
    if (!g) this.state = { ...this.state, ring: null, drafting: [], confirmed: false };
    else if (g.type === 'Polygon') this.state = { ...this.state, ring: g.coordinates[0].slice(0, -1) as Pt[], confirmed };
    else { this.multi = g.coordinates; this.state = { ...this.state, ring: null, confirmed }; }
    if (this.state.mode === 'edit' && !this.state.ring) this.state.mode = 'idle';
    this.render(); this.emit();
  }

  geometry(): any | null {
    if (this.multi) return { type: 'MultiPolygon', coordinates: this.multi };
    if (!this.state.ring || this.state.ring.length < 3) return null;
    return { type: 'Polygon', coordinates: [close(this.state.ring)] };
  }

  setMode(mode: DrawMode) {
    if (mode === 'edit' && !this.state.ring) return;
    if (mode === 'polygon' || DRAG_MODES.includes(mode)) { this.state.ring = null; this.multi = null; this.state.confirmed = false; }
    this.state = { ...this.state, mode, drafting: [] };
    this.dragStart = null; this.dragIdx = null;
    const m = this.m;
    if (mode === 'polygon' || DRAG_MODES.includes(mode)) { m.doubleClickZoom.disable(); m.getCanvas().style.cursor = 'crosshair'; }
    else { m.doubleClickZoom.enable(); m.getCanvas().style.cursor = ''; }
    if (!DRAG_MODES.includes(mode)) m.dragPan.enable();
    this.render(); this.emit();
  }

  clear() { this.multi = null; this.state = { mode: 'idle', ring: null, drafting: [], confirmed: false }; this.setMode('idle'); }

  destroy() {
    for (const [ev, fn, layer] of this.handlers) layer ? this.m.off(ev, layer, fn) : this.m.off(ev, fn);
    window.removeEventListener('keydown', this.onKey);
    for (const l of DRAW_LAYERS) if (this.m.getLayer(l)) this.m.removeLayer(l);
    for (const s of [SRC, MASK, VERT]) if (this.m.getSource(s)) this.m.removeSource(s);
    this.g.topLayers = [];
  }

  // ------------------------------------------------------------------ events
  private on(ev: string, fn: any, layer?: string) { layer ? this.m.on(ev, layer, fn) : this.m.on(ev, fn); this.handlers.push([ev, fn, layer]); }

  private onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'Escape' && (this.state.mode === 'polygon' || DRAG_MODES.includes(this.state.mode))) { this.state.drafting = []; this.dragStart = null; this.setMode('idle'); }
    if (e.key === 'Escape' && this.state.mode === 'edit') this.setMode('idle');
    if ((e.key === 'Backspace' || e.key === 'Delete') && this.state.mode === 'polygon' && this.state.drafting.length) { e.preventDefault(); this.state.drafting.pop(); this.render(); this.emit(); }
    if (e.key === 'Enter' && this.state.mode === 'polygon') this.finishPolygon();
  };

  private bind() {
    window.addEventListener('keydown', this.onKey);
    this.on('click', (e: any) => {
      if (this.state.mode !== 'polygon') return;
      const p: Pt = [e.lngLat.lng, e.lngLat.lat];
      const d = this.state.drafting;
      if (d.length >= 3) {
        const first = this.m.project(d[0]);
        if (Math.hypot(first.x - e.point.x, first.y - e.point.y) < 10) { this.finishPolygon(); return; }
      }
      d.push(p); this.render(); this.emit();
    });
    this.on('dblclick', (e: any) => {
      if (this.state.mode !== 'polygon') return;
      e.preventDefault();
      // the two clicks of a double-click each added a point; drop the duplicate
      const d = this.state.drafting;
      if (d.length >= 2) { const a = d[d.length - 1], b = d[d.length - 2]; if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) d.pop(); }
      this.finishPolygon();
    });
    this.on('mousemove', (e: any) => {
      const p: Pt = [e.lngLat.lng, e.lngLat.lat];
      if (this.state.mode === 'polygon') { this.hover = p; this.render(); }
      else if (this.state.mode === 'rectangle' && this.dragStart) { this.state.ring = rect(this.dragStart, p); this.render(); this.emit(); }
      else if (this.state.mode === 'circle' && this.dragStart) { this.state.ring = circle(this.dragStart, p); this.render(); this.emit(); }
      else if (this.state.mode === 'freehand' && this.dragStart) {
        const d = this.state.drafting; const last = d[d.length - 1];
        const a = last ? this.m.project(last) : null;
        if (!a || Math.hypot(a.x - e.point.x, a.y - e.point.y) > 4) { d.push(p); this.render(); }
      }
      else if (this.state.mode === 'edit' && this.dragIdx !== null && this.state.ring) { this.state.ring[this.dragIdx] = p; this.state.confirmed = false; this.render(); this.emit(); }
    });
    this.on('mousedown', (e: any) => {
      if (!DRAG_MODES.includes(this.state.mode) || e.originalEvent.button !== 0) return;
      e.preventDefault(); this.m.dragPan.disable();
      this.dragStart = [e.lngLat.lng, e.lngLat.lat];
      if (this.state.mode === 'freehand') this.state.drafting = [this.dragStart];
    });
    this.on('mouseup', (e: any) => {
      if (this.state.mode === 'rectangle' && this.dragStart) {
        const a = this.m.project(this.dragStart);
        this.state.ring = Math.hypot(a.x - e.point.x, a.y - e.point.y) > 6 ? rect(this.dragStart, [e.lngLat.lng, e.lngLat.lat]) : null;
        this.dragStart = null; this.m.dragPan.enable();
        this.setMode(this.state.ring ? 'idle' : 'rectangle');
      }
      if (this.state.mode === 'circle' && this.dragStart) {
        const a = this.m.project(this.dragStart);
        this.state.ring = Math.hypot(a.x - e.point.x, a.y - e.point.y) > 6 ? circle(this.dragStart, [e.lngLat.lng, e.lngLat.lat]) : null;
        this.dragStart = null; this.m.dragPan.enable();
        this.setMode(this.state.ring ? 'idle' : 'circle');
      }
      if (this.state.mode === 'freehand' && this.dragStart) {
        const d = this.state.drafting;
        this.dragStart = null; this.m.dragPan.enable();
        this.state.ring = d.length >= 3 ? d.slice() : null; this.state.drafting = [];
        this.setMode(this.state.ring ? 'idle' : 'freehand');
      }
      if (this.dragIdx !== null) { this.dragIdx = null; this.m.dragPan.enable(); this.m.getCanvas().style.cursor = ''; this.emit(); }
    });
    this.on('mousedown', (e: any) => {
      if (this.state.mode !== 'edit' || !this.state.ring) return;
      e.preventDefault();
      const idx = e.features?.[0]?.properties?.i;
      if (idx === undefined) return;
      if (e.originalEvent.altKey || e.originalEvent.button === 2) {
        if (this.state.ring.length > 3) { this.state.ring.splice(idx, 1); this.state.confirmed = false; this.render(); this.emit(); }
        return;
      }
      this.dragIdx = idx; this.m.dragPan.disable(); this.m.getCanvas().style.cursor = 'grabbing';
    }, 'aoi::vertices');
    this.on('mousedown', (e: any) => {
      if (this.state.mode !== 'edit' || !this.state.ring) return;
      e.preventDefault();
      const idx = e.features?.[0]?.properties?.i;
      if (idx === undefined) return;
      this.state.ring.splice(idx + 1, 0, [e.lngLat.lng, e.lngLat.lat]);
      this.dragIdx = idx + 1; this.state.confirmed = false; this.m.dragPan.disable(); this.render(); this.emit();
    }, 'aoi::mid');
    this.on('contextmenu', (e: any) => { if (this.state.mode === 'edit') e.preventDefault(); }, 'aoi::vertices');
    for (const l of ['aoi::vertices', 'aoi::mid']) {
      this.on('mouseenter', () => { if (this.state.mode === 'edit' && this.dragIdx === null) this.m.getCanvas().style.cursor = 'grab'; }, l);
      this.on('mouseleave', () => { if (this.state.mode === 'edit' && this.dragIdx === null) this.m.getCanvas().style.cursor = ''; }, l);
    }
  }

  private finishPolygon() {
    const d = this.state.drafting;
    if (d.length < 3) return;
    this.state.ring = d.slice(); this.state.drafting = []; this.hover = null;
    this.setMode('idle');
  }

  // ------------------------------------------------------------------ rendering
  private rings(): Pt[][][] {
    if (this.multi) return this.multi as any;
    return this.state.ring && this.state.ring.length >= 3 ? [[close(this.state.ring)]] : [];
  }

  private fc() {
    const feats: any[] = this.rings().map((p) => ({ type: 'Feature', properties: { role: 'shape' }, geometry: { type: 'Polygon', coordinates: p } }));
    const d = this.state.drafting;
    if (this.state.mode === 'freehand' && d.length >= 2) feats.push({ type: 'Feature', properties: { role: 'draft' }, geometry: { type: 'LineString', coordinates: [...d, d[0]] } });
    if (this.state.mode === 'polygon' && d.length) {
      const line = this.hover ? [...d, this.hover] : d;
      if (line.length >= 2) feats.push({ type: 'Feature', properties: { role: 'draft' }, geometry: { type: 'LineString', coordinates: line.length >= 3 ? [...line, d[0]] : line } });
    }
    return { type: 'FeatureCollection', features: feats };
  }

  private maskFc() {
    const holes = this.rings().map((p) => p[0]);
    if (!holes.length) return { type: 'FeatureCollection', features: [] };
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [WORLD, ...holes] } }] };
  }

  private vertFc() {
    const feats: any[] = [];
    if (this.state.mode === 'polygon') this.state.drafting.forEach((p, i) => feats.push({ type: 'Feature', properties: { role: 'v', i, first: i === 0 }, geometry: { type: 'Point', coordinates: p } }));
    if (this.state.mode === 'edit' && this.state.ring) {
      const r = this.state.ring;
      r.forEach((p, i) => {
        feats.push({ type: 'Feature', properties: { role: 'v', i, first: false }, geometry: { type: 'Point', coordinates: p } });
        const q = r[(i + 1) % r.length];
        feats.push({ type: 'Feature', properties: { role: 'mid', i }, geometry: { type: 'Point', coordinates: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] } });
      });
    }
    return { type: 'FeatureCollection', features: feats };
  }

  render() {
    this.m.getSource(SRC)?.setData(this.fc());
    this.m.getSource(VERT)?.setData(this.vertFc());
    this.m.getSource(MASK)?.setData(this.state.mode === 'polygon' || (DRAG_MODES.includes(this.state.mode) && this.dragStart) ? { type: 'FeatureCollection', features: [] } : this.maskFc());
    const c = this.state.confirmed;
    if (this.m.getLayer('aoi::glow')) {
      this.m.setPaintProperty('aoi::glow', 'line-color', c ? '#7BE0A2' : '#F4C542');
      this.m.setPaintProperty('aoi::fill', 'fill-color', c ? '#7BE0A2' : '#F4C542');
    }
  }
}

function rect(a: Pt, b: Pt): Pt[] {
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return [[x0, y1], [x1, y1], [x1, y0], [x0, y0]];
}

/** 64-point circle around a centre, radius taken from a second point (equirectangular metres, fine for field-scale areas). */
function circle(c: Pt, edge: Pt): Pt[] {
  const k = Math.cos(c[1] * Math.PI / 180);
  const dx = (edge[0] - c[0]) * 111320 * k, dy = (edge[1] - c[1]) * 110540;
  const r = Math.hypot(dx, dy);
  const out: Pt[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    out.push([c[0] + (r * Math.cos(a)) / (111320 * k), c[1] + (r * Math.sin(a)) / 110540]);
  }
  return out;
}

/** Distance / area measurement, independent of the AOI. Click to add points, double-click or Enter to finish, Esc to clear. */
export class Measure {
  private m: any; private ml: any;
  mode: 'off' | 'distance' | 'area' = 'off';
  pts: Pt[] = []; done = false; hover: Pt | null = null;
  private popup: any = null;
  private listeners = new Set<() => void>();
  private handlers: [string, any][] = [];
  constructor(g: GisMap) {
    this.m = g.map; this.ml = g.ml;
    const m = this.m;
    m.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'measure::fill', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#4779B8', 'fill-opacity': 0.15 } });
    m.addLayer({ id: 'measure::line', type: 'line', source: 'measure', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#FFFFFF', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
    m.addLayer({ id: 'measure::pt', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#142B4A', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } });
    g.topLayers = [...g.topLayers, 'measure::fill', 'measure::line', 'measure::pt'];
    const on = (ev: string, fn: any) => { m.on(ev, fn); this.handlers.push([ev, fn]); };
    on('click', (e: any) => { if (this.mode === 'off') return; if (this.done) { this.pts = []; this.done = false; } this.pts.push([e.lngLat.lng, e.lngLat.lat]); this.render(); });
    on('dblclick', (e: any) => { if (this.mode === 'off') return; e.preventDefault(); this.pts.pop(); this.done = true; this.render(); });
    on('mousemove', (e: any) => { if (this.mode === 'off' || this.done) return; this.hover = [e.lngLat.lng, e.lngLat.lat]; this.render(); });
    window.addEventListener('keydown', this.onKey);
  }
  private onKey = (e: KeyboardEvent) => {
    if (this.mode === 'off' || (e.target as HTMLElement)?.closest?.('input,textarea')) return;
    if (e.key === 'Escape') { this.pts = []; this.done = false; this.render(); }
    if (e.key === 'Enter') { this.done = true; this.render(); }
  };
  subscribe(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  setMode(mode: 'off' | 'distance' | 'area') {
    this.mode = mode; this.pts = []; this.done = false; this.hover = null;
    this.m.getCanvas().style.cursor = mode === 'off' ? '' : 'crosshair';
    if (mode === 'off') this.m.doubleClickZoom.enable(); else this.m.doubleClickZoom.disable();
    this.render();
  }
  value(): string {
    const p = this.done || !this.hover ? this.pts : [...this.pts, this.hover];
    if (this.mode === 'distance') {
      let d = 0;
      for (let i = 1; i < p.length; i++) d += hav(p[i - 1], p[i]);
      return d >= 1000 ? `${(d / 1000).toFixed(2)} km` : `${d.toFixed(0)} m`;
    }
    if (p.length < 3) return '—';
    const { geodesicAreaRing } = { geodesicAreaRing: ringArea };
    const a = geodesicAreaRing([...p, p[0]]);
    return a >= 1e6 ? `${(a / 1e6).toFixed(2)} km² · ${(a / 1e4).toFixed(1)} ha` : `${(a / 1e4).toFixed(2)} ha · ${a.toFixed(0)} m²`;
  }
  private render() {
    const p = this.done || !this.hover ? this.pts : [...this.pts, this.hover];
    const feats: any[] = p.map((x) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: x } }));
    if (p.length >= 2) feats.push({ type: 'Feature', properties: {}, geometry: this.mode === 'area' && p.length >= 3 ? { type: 'Polygon', coordinates: [[...p, p[0]]] } : { type: 'LineString', coordinates: p } });
    this.m.getSource('measure')?.setData({ type: 'FeatureCollection', features: this.mode === 'off' ? [] : feats });
    this.popup?.remove(); this.popup = null;
    if (this.mode !== 'off' && p.length >= 2) {
      this.popup = new this.ml.Popup({ closeButton: false, closeOnClick: false, className: 'fv-measure-pop', offset: 12 }).setLngLat(p[p.length - 1]).setText(this.value()).addTo(this.m);
    }
    this.listeners.forEach((f) => f());
  }
  destroy() { for (const [ev, fn] of this.handlers) this.m.off(ev, fn); window.removeEventListener('keydown', this.onKey); this.popup?.remove(); }
}

function hav(a: Pt, b: Pt) {
  const R = 6371008.8, r = Math.PI / 180;
  const dl = (b[1] - a[1]) * r, dn = (b[0] - a[0]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function ringArea(r: Pt[]) {
  const R = 6371008.8; let s = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const l1 = r[i][0] * Math.PI / 180, p1 = r[i][1] * Math.PI / 180, l2 = r[i + 1][0] * Math.PI / 180, p2 = r[i + 1][1] * Math.PI / 180;
    s += (l2 - l1) * (2 + Math.sin(p1) + Math.sin(p2));
  }
  return Math.abs(s * R * R / 2);
}
