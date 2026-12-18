// CesiumJS 3D Earth for the Earth Explorer.
// Cesium is loaded at runtime from /cesium (copied there by build.mjs from the `cesium` npm package),
// so it never weighs on the rest of the app. Everything Cesium-specific lives in this file.
import { renderSatellite } from '../pages/CinematicScene';

export type Cam = { lon: number; lat: number; height: number; heading: number; pitch: number; roll: number };
export type HighlightArea = { id: string; name: string; geometry?: any; center?: { lat: number; lon: number } | null; bbox?: number[] | null; kind: 'selected' | 'workspace' };

// Realistic imagery. The offline base layer ships inside CesiumJS; the online layers need internet access.
export const IMAGERY = {
  sentinel2: {
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
    credit: 'Sentinel-2 cloudless 2020 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020), CC BY-NC-SA 4.0',
    maximumLevel: 13,
  },
  nightLights: {
    url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
    credit: 'Night lights: NASA Black Marble (VIIRS), NASA GIBS',
    maximumLevel: 8,
  },
};

let loading: Promise<any> | null = null;
export function loadCesium(): Promise<any> {
  const w = window as any;
  if (w.Cesium) return Promise.resolve(w.Cesium);
  if (loading) return loading;
  w.CESIUM_BASE_URL = '/cesium/';
  loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/cesium/Widgets/widgets.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = '/cesium/Cesium.js'; s.async = true;
    s.onload = () => (w.Cesium ? resolve(w.Cesium) : reject(new Error('engine_missing')));
    s.onerror = () => { loading = null; s.remove(); css.remove(); reject(new Error('engine_missing')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** A neutral starting view centred on the viewer's own longitude (from the browser's time zone). */
export function defaultHome(): Cam {
  const lon = Math.max(-170, Math.min(170, -new Date().getTimezoneOffset() / 4));
  return { lon, lat: 18, height: 1.42e7, heading: 0, pitch: -Math.PI / 2, roll: 0 };
}

type Orbit = { alt: number; inc: number; raan: number; phase: number; period: number; color: string };
const ORBITS: Orbit[] = [
  { alt: 786e3, inc: 98.6, raan: 35, phase: 0.6, period: 78, color: '#7DD3FC' },     // optical-class, sun-synchronous
  { alt: 693e3, inc: 98.2, raan: 128, phase: 2.9, period: 72, color: '#C4B5FD' },    // radar-class, sun-synchronous
];

export class Globe {
  C: any;
  viewer: any;
  spin = true;
  lighting = false;
  private lastInput = 0;
  private flying = false;
  private last = performance.now();
  private areaSource: any;
  private disposers: (() => void)[] = [];
  onCamera?: (c: Cam) => void;
  onImageryIssue?: (name: string) => void;

  private constructor(C: any) { this.C = C; }

  static async create(container: HTMLElement, credits: HTMLElement): Promise<Globe> {
    const C = await loadCesium();
    const g = new Globe(C);
    g.init(container, credits);
    return g;
  }

  private init(container: HTMLElement, credits: HTMLElement) {
    const C = this.C;
    const base = C.ImageryLayer.fromProviderAsync(C.TileMapServiceImageryProvider.fromUrl(C.buildModuleUrl('Assets/Textures/NaturalEarthII')));
    const v = new C.Viewer(container, {
      baseLayer: base, animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false,
      sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      vrButton: false, projectionPicker: false, creditContainer: credits, scene3DOnly: true, msaaSamples: 4, shouldAnimate: true,
    });
    this.viewer = v;
    const sc = v.scene;
    sc.globe.enableLighting = false;           // full daylight by default; real day/night is a toggle
    sc.globe.showGroundAtmosphere = true;
    sc.skyAtmosphere.show = true;
    sc.fog.enabled = true;
    sc.globe.baseColor = C.Color.fromCssColorString('#0A1A30');
    sc.screenSpaceCameraController.minimumZoomDistance = 1500;
    sc.screenSpaceCameraController.maximumZoomDistance = 8e7;
    v.clock.currentTime = C.JulianDate.now();
    v.clock.multiplier = 1;
    v.cesiumWidget.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

    this.addImagery('Sentinel-2', IMAGERY.sentinel2, {});
    this.addImagery('Night lights', IMAGERY.nightLights, { dayAlpha: 0, nightAlpha: 0.95, brightness: 1.4 });

    this.areaSource = new C.CustomDataSource('areas');
    v.dataSources.add(this.areaSource);
    this.addSatellites();

    // pause the slow rotation while someone is exploring
    const h = new C.ScreenSpaceEventHandler(sc.canvas);
    const touch = () => { this.lastInput = performance.now(); };
    for (const t of ['LEFT_DOWN', 'RIGHT_DOWN', 'MIDDLE_DOWN', 'WHEEL', 'PINCH_START']) h.setInputAction(touch, C.ScreenSpaceEventType[t]);
    this.disposers.push(() => h.destroy());
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.spin && !this.flying && now - this.lastInput > 12000 && this.height() > 6e6) v.camera.rotate(C.Cartesian3.UNIT_Z, -dt * 0.03);
    };
    v.clock.onTick.addEventListener(tick);
    this.disposers.push(() => v.clock.onTick.removeEventListener(tick));
    const moved = () => { if (!this.flying) this.onCamera?.(this.camera()); };
    v.camera.moveEnd.addEventListener(moved);
    this.disposers.push(() => v.camera.moveEnd.removeEventListener(moved));
  }

  private addImagery(name: string, spec: { url: string; credit: string; maximumLevel: number }, props: Record<string, number>) {
    const C = this.C;
    const provider = new C.UrlTemplateImageryProvider({ url: spec.url, maximumLevel: spec.maximumLevel, credit: new C.Credit(spec.credit, false) });
    const layer = this.viewer.imageryLayers.addImageryProvider(provider);
    Object.assign(layer, props);
    let errors = 0;
    provider.errorEvent.addEventListener((e: any) => {
      if (e) e.retry = false;
      if (++errors === 10 && this.viewer && !this.viewer.isDestroyed() && this.viewer.imageryLayers.contains(layer)) {
        this.viewer.imageryLayers.remove(layer, true);
        this.onImageryIssue?.(name);
      }
    });
  }

  // ------------------------------------------------------------------ satellites
  private satPosition(o: Orbit, t: number, result?: any) {
    const C = this.C;
    const u = o.phase + (t * 2 * Math.PI) / o.period;
    const r = 6378137 + o.alt, i = (o.inc * Math.PI) / 180, O = (o.raan * Math.PI) / 180;
    const cu = Math.cos(u), su = Math.sin(u), ci = Math.cos(i), si = Math.sin(i), cO = Math.cos(O), sO = Math.sin(O);
    return C.Cartesian3.fromElements(r * (cO * cu - sO * su * ci), r * (sO * cu + cO * su * ci), r * (su * si), result);
  }

  private addSatellites() {
    const C = this.C, v = this.viewer;
    const sprite = renderSatellite(1);
    const t = () => performance.now() / 1000;
    const far = new C.CallbackProperty(() => this.height() > 2.2e6, false);
    for (const o of ORBITS) {
      const color = C.Color.fromCssColorString(o.color);
      const ring = Array.from({ length: 241 }, (_, k) => this.satPosition({ ...o, phase: 0 }, (k / 240) * o.period));
      v.entities.add({ polyline: { positions: ring, width: 1.5, arcType: C.ArcType.NONE, material: color.withAlpha(0.28), show: far } });
      v.entities.add({ polyline: {
        positions: new C.CallbackProperty(() => Array.from({ length: 28 }, (_, k) => this.satPosition(o, t() - (27 - k) * (o.period / 120))), false),
        width: 5, arcType: C.ArcType.NONE, material: new C.PolylineGlowMaterialProperty({ glowPower: 0.3, color: color.withAlpha(0.85) }), show: far } });
      const pos = new C.CallbackProperty((_: any, res: any) => this.satPosition(o, t(), res), false);
      const ground = new C.CallbackProperty((_: any, res: any) => C.Ellipsoid.WGS84.scaleToGeodeticSurface(this.satPosition(o, t()), res), false);
      v.entities.add({ polyline: { positions: new C.CallbackProperty(() => [this.satPosition(o, t()), C.Ellipsoid.WGS84.scaleToGeodeticSurface(this.satPosition(o, t()))], false),
        width: 7, arcType: C.ArcType.NONE, material: new C.PolylineGlowMaterialProperty({ glowPower: 0.45, color: color.withAlpha(0.55) }), show: far } });
      v.entities.add({ position: ground, ellipse: { semiMajorAxis: 160000, semiMinorAxis: 160000, height: 0, material: color.withAlpha(0.22),
        outline: true, outlineColor: color.withAlpha(0.9), show: far } });
      v.entities.add({ position: pos, billboard: { image: sprite.c, width: 104, height: (104 * sprite.h) / sprite.w, show: far,
        scaleByDistance: new C.NearFarScalar(3e6, 1.15, 4.5e7, 0.5) } });
    }
  }

  // ------------------------------------------------------------------ camera
  height() { return this.viewer.camera.positionCartographic.height; }

  camera(): Cam {
    const c = this.viewer.camera, p = c.positionCartographic, M = this.C.Math;
    return { lon: M.toDegrees(p.longitude), lat: M.toDegrees(p.latitude), height: p.height, heading: c.heading, pitch: c.pitch, roll: c.roll };
  }

  setView(c: Cam) {
    this.viewer.camera.setView({ destination: this.C.Cartesian3.fromDegrees(c.lon, c.lat, c.height), orientation: { heading: c.heading, pitch: c.pitch, roll: c.roll } });
  }

  private fly(opts: any): Promise<void> {
    return new Promise((done) => {
      this.flying = true;
      this.lastInput = performance.now();
      this.viewer.camera.flyTo({ ...opts, easingFunction: this.C.EasingFunction.QUADRATIC_IN_OUT,
        complete: () => { this.flying = false; this.onCamera?.(this.camera()); done(); }, cancel: () => { this.flying = false; done(); } });
    });
  }

  flyToCam(c: Cam, duration = 3) {
    return this.fly({ destination: this.C.Cartesian3.fromDegrees(c.lon, c.lat, c.height), orientation: { heading: c.heading, pitch: c.pitch, roll: c.roll }, duration });
  }

  flyToBBox(bbox: number[], duration = 3) {
    let [w, s, e, n] = bbox;
    const span = Math.max(e - w, n - s, 0.06);
    const cx = (w + e) / 2, cy = (s + n) / 2, pad = span * 0.65;
    w = cx - pad; e = cx + pad; s = Math.max(-89, cy - pad); n = Math.min(89, cy + pad);
    return this.fly({ destination: this.C.Rectangle.fromDegrees(w, s, e, n), duration });
  }

  /** Opening shot: from deep space down to the starting view. */
  async intro(target: Cam | { bbox: number[] }) {
    const start = 'bbox' in target ? { lon: (target.bbox[0] + target.bbox[2]) / 2, lat: (target.bbox[1] + target.bbox[3]) / 2 } : target;
    this.setView({ lon: start.lon + 70, lat: start.lat - 10, height: 7.2e7, heading: 0, pitch: -Math.PI / 2, roll: 0 });
    await new Promise((r) => setTimeout(r, 500));
    if ('bbox' in target) await this.flyToBBox(target.bbox, 5);
    else await this.flyToCam(target, 5);
  }

  zoom(dir: 1 | -1) {
    const h = this.height();
    this.lastInput = performance.now();
    if (dir > 0) this.viewer.camera.zoomIn(h * 0.45); else this.viewer.camera.zoomOut(h * 0.8);
  }

  setLighting(on: boolean) {
    this.lighting = on;
    this.viewer.scene.globe.enableLighting = on;
  }

  // ------------------------------------------------------------------ highlighted regions
  setHighlights(areas: HighlightArea[]) {
    const C = this.C, src = this.areaSource;
    src.entities.removeAll();
    const born = performance.now();
    for (const a of areas) {
      const sel = a.kind === 'selected';
      const col = C.Color.fromCssColorString(sel ? '#5EE7FF' : '#F2C76E');
      const fill = C.Color.fromCssColorString(sel ? '#6558F5' : '#D7A94D').withAlpha(sel ? 0.16 : 0.1);
      const g = a.geometry;
      const polys = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of polys) {
        const outer = C.Cartesian3.fromDegreesArray(poly[0].flat());
        const holes = poly.slice(1).map((r: number[][]) => new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray(r.flat())));
        src.entities.add({ polygon: { hierarchy: new C.PolygonHierarchy(outer, holes), material: fill, height: 0 } });
        src.entities.add({ polyline: { positions: outer, width: sel ? 3 : 2, clampToGround: true, material: col } });
      }
      const c = a.center;
      if (c) {
        if (!polys.length) src.entities.add({ position: C.Cartesian3.fromDegrees(c.lon, c.lat), point: { pixelSize: 11, color: col, outlineColor: C.Color.WHITE, outlineWidth: 2 } });
        const alpha = new C.CallbackProperty(() => C.Color.WHITE.withAlpha(Math.min(1, (performance.now() - born) / 900)), false);
        src.entities.add({ position: C.Cartesian3.fromDegrees(c.lon, c.lat), label: {
          text: a.name, font: '600 15px Inter, "Segoe UI", sans-serif', fillColor: alpha, outlineColor: C.Color.fromCssColorString('#020414'),
          outlineWidth: 4, style: C.LabelStyle.FILL_AND_OUTLINE, verticalOrigin: C.VerticalOrigin.BOTTOM, pixelOffset: new C.Cartesian2(0, -14),
          disableDepthTestDistance: Number.POSITIVE_INFINITY } });
      }
    }
  }

  fullscreen(el: HTMLElement) {
    if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.();
  }

  destroy() {
    this.disposers.forEach((d) => d());
    if (this.viewer && !this.viewer.isDestroyed()) this.viewer.destroy();
  }
}
