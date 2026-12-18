import React, { useEffect, useRef } from 'react';

/* Cinematic sign-in backdrop: sunrise seen from orbit — deep space, Earth's glowing atmosphere
   and a satellite pass over farmland drawn in the brand illustration's style (gold and green crop bands with dark outlines). Purely illustrative;
   nothing here is real imagery. Static layers are pre-rendered once per resize; each frame only
   composites them with the moving elements, so it stays smooth on ordinary laptops. */

type Layer = { yb: number; A: number; f: number; ph: number; A2: number; f2: number; ph2: number; depth: number; haze: number; spacing: number; line: number; lineA: number };
const LAYERS: Layer[] = [
  { yb: 0.600, A: 0.012, f: 2.2, ph: 0.4, A2: 0.006, f2: 5.1, ph2: 1.0, depth: 0.14, haze: 0.62, spacing: 0.010, line: 0.6, lineA: 0.22 },
  { yb: 0.640, A: 0.026, f: 1.5, ph: 2.1, A2: 0.008, f2: 4.2, ph2: 0.2, depth: 0.30, haze: 0.40, spacing: 0.017, line: 1.0, lineA: 0.40 },
  { yb: 0.725, A: 0.036, f: 1.1, ph: 4.0, A2: 0.010, f2: 3.1, ph2: 2.4, depth: 0.55, haze: 0.16, spacing: 0.030, line: 1.6, lineA: 0.66 },
  { yb: 0.865, A: 0.045, f: 0.85, ph: 0.9, A2: 0.012, f2: 2.3, ph2: 1.7, depth: 0.95, haze: 0.0, spacing: 0.050, line: 2.4, lineA: 0.85 },
];
const BANDS = ['#F5B81C', '#7CA23B', '#F0A818', '#8DB346', '#E9B42A', '#6E9532'];
const OUTLINE = '#0F3A2B';
const HORIZON_HAZE = [150, 168, 230];
const MARGIN = 48;

const top = (L: Layer, u: number, H: number) => H * (L.yb + L.A * Math.sin(u * Math.PI * L.f + L.ph) + L.A2 * Math.sin(u * Math.PI * L.f2 + L.ph2));
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function mix(c1: number[], c2: number[], t: number) { return c1.map((v, i) => Math.round(lerp(v, c2[i], t))); }
const rgb = (c: number[], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function makeCanvas(w: number, h: number, dpr: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  const g = c.getContext('2d')!; g.scale(dpr, dpr);
  return { c, g };
}

function drawHouse(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineWidth = Math.max(1, s * 0.07); g.strokeStyle = OUTLINE;
  // trees
  for (const [tx, r] of [[-1.35, 0.42], [1.45, 0.5]] as const) {
    g.fillStyle = '#5E3B1F'; g.fillRect(tx * s - s * 0.04, -s * 0.55, s * 0.08, s * 0.55);
    g.beginPath(); g.arc(tx * s, -s * 0.75, r * s, 0, Math.PI * 2); g.fillStyle = '#3F7D3A'; g.fill(); g.stroke();
  }
  g.beginPath(); g.rect(-s * 0.6, -s * 0.62, s * 1.2, s * 0.62); g.fillStyle = '#F8E7A6'; g.fill(); g.stroke();
  g.beginPath(); g.moveTo(-s * 0.78, -s * 0.6); g.lineTo(0, -s * 1.15); g.lineTo(s * 0.78, -s * 0.6); g.closePath(); g.fillStyle = '#3E7B3A'; g.fill(); g.stroke();
  g.fillStyle = OUTLINE; g.fillRect(-s * 0.12, -s * 0.36, s * 0.24, s * 0.36);
  g.fillStyle = '#2B4A2E'; g.fillRect(s * 0.22, -s * 0.42, s * 0.22, s * 0.16);
  g.restore();
}

function renderLayer(i: number, W: number, H: number, dpr: number, sun: { x: number; y: number }) {
  const L = LAYERS[i];
  const w = W + MARGIN * 2;
  const { c, g } = makeCanvas(w, H, dpr);
  const X = (u: number) => u * W + MARGIN;
  const N = 120;
  const us = Array.from({ length: N + 1 }, (_, k) => -MARGIN / W + (k / N) * (w / W));
  // hill shape
  g.save();
  g.beginPath(); g.moveTo(0, H + 10);
  us.forEach((u) => g.lineTo(X(u), top(L, u, H)));
  g.lineTo(w, H + 10); g.closePath(); g.clip();
  // crop bands: curved, fanning outward with perspective (brand illustration style)
  const curve = (k: number, u: number) => top(L, u, H) + H * L.spacing * k * (1 + 0.16 * k) * (0.7 + 0.6 * (0.5 + 0.5 * Math.sin(u * Math.PI * 1.25 + L.ph + k * 0.22))) + H * 0.018 * k * (u - 0.45) * (i % 2 ? 1 : -1);
  let k = 0;
  for (; k < 80; k++) {
    g.beginPath();
    us.forEach((u, j) => (j ? g.lineTo(X(u), curve(k, u)) : g.moveTo(X(u), curve(k, u))));
    for (let j = us.length - 1; j >= 0; j--) g.lineTo(X(us[j]), curve(k + 1, us[j]));
    g.closePath(); g.fillStyle = BANDS[(k + i * 2) % BANDS.length]; g.fill();
    if (Math.min(...us.map((u) => curve(k, u))) > H + 20) break;
  }
  g.strokeStyle = OUTLINE; g.globalAlpha = L.lineA; g.lineWidth = L.line;
  for (let j = 1; j <= k; j++) { g.beginPath(); us.forEach((u, q) => (q ? g.lineTo(X(u), curve(j, u)) : g.moveTo(X(u), curve(j, u)))); g.stroke(); }
  g.globalAlpha = 1;
  // a road crossing the middle field, as in the logo
  if (i === 2) {
    const rc = (u: number) => H * (0.70 + 0.30 * u * u) + H * 0.02 * Math.sin(u * Math.PI * 2.2);
    const rw = (u: number) => H * (0.006 + 0.03 * u);
    g.beginPath(); us.forEach((u, q) => (q ? g.lineTo(X(u), rc(u) - rw(u)) : g.moveTo(X(u), rc(u) - rw(u))));
    for (let j = us.length - 1; j >= 0; j--) g.lineTo(X(us[j]), rc(us[j]) + rw(us[j]));
    g.closePath(); g.fillStyle = '#46524B'; g.fill(); g.strokeStyle = OUTLINE; g.lineWidth = 1.6; g.globalAlpha = 0.8; g.stroke(); g.globalAlpha = 1;
  }
  // lighting: warm key light from the sun, atmospheric haze with depth, shadow toward the viewer
  g.globalCompositeOperation = 'source-atop';
  const warm = g.createRadialGradient(sun.x + MARGIN, sun.y, 0, sun.x + MARGIN, sun.y, W * 0.75);
  warm.addColorStop(0, 'rgba(255,196,120,0.42)'); warm.addColorStop(0.5, 'rgba(255,150,90,0.14)'); warm.addColorStop(1, 'rgba(255,150,90,0)');
  g.fillStyle = warm; g.fillRect(0, 0, w, H);
  if (L.haze) { g.fillStyle = rgb(HORIZON_HAZE, L.haze); g.fillRect(0, 0, w, H); }
  const shade = g.createLinearGradient(0, H * L.yb, 0, H);
  shade.addColorStop(0, 'rgba(40,16,60,0)'); shade.addColorStop(1, `rgba(40,16,60,${0.18 + L.depth * 0.32})`);
  g.fillStyle = shade; g.fillRect(0, 0, w, H);
  g.globalCompositeOperation = 'source-over';
  g.restore();
  // rim light along the crest + outline
  g.beginPath(); us.forEach((u, q) => (q ? g.lineTo(X(u), top(L, u, H)) : g.moveTo(X(u), top(L, u, H))));
  g.strokeStyle = OUTLINE; g.globalAlpha = Math.min(1, L.lineA + 0.15); g.lineWidth = L.line * 1.6; g.stroke();
  g.strokeStyle = 'rgba(255,224,170,0.85)'; g.globalAlpha = 0.55 - L.haze * 0.4; g.lineWidth = 1.2; g.stroke(); g.globalAlpha = 1;
  if (i === 1) { const u = 0.555; drawHouse(g, X(u), top(L, u, H) + 2, H * 0.038); }
  return c;
}

function renderMountains(W: number, H: number, dpr: number, far: boolean) {
  const w = W + MARGIN * 2;
  const { c, g } = makeCanvas(w, H, dpr);
  const r = rng(far ? 7 : 19);
  const ph = Array.from({ length: 6 }, () => r() * 6);
  const base = H * (far ? 0.535 : 0.575);
  const amp = H * (far ? 0.07 : 0.05);
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= w; x += 6) {
    const u = x / W;
    const y = base - amp * (0.55 * Math.abs(Math.sin(u * 3.1 + ph[0])) + 0.3 * Math.abs(Math.sin(u * 7.3 + ph[1])) + 0.15 * Math.sin(u * 17 + ph[2]));
    g.lineTo(x, y);
  }
  g.lineTo(w, H); g.closePath();
  const grd = g.createLinearGradient(0, base - amp, 0, base + H * 0.1);
  if (far) { grd.addColorStop(0, '#4E66B0'); grd.addColorStop(1, '#8FA6E0'); } else { grd.addColorStop(0, '#2C3B78'); grd.addColorStop(1, '#6B78B8'); }
  g.fillStyle = grd; g.fill();
  return c;
}

function renderNebula(seed: number, dpr: number, hue: 'violet' | 'cyan') {
  const r = rng(seed), w = 640, h = 360;
  const { c, g } = makeCanvas(w, h, dpr);
  const cols = hue === 'violet' ? ['155,110,255', '200,120,255', '110,90,230'] : ['80,170,255', '60,210,240', '120,140,255'];
  for (let i = 0; i < 22; i++) {
    const x = 80 + r() * 480, y = 70 + r() * 220, rad = 40 + r() * 110, col = cols[Math.floor(r() * cols.length)];
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${col},0.16)`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad * 1.6, rad, r() * 3, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function renderMilkyWay(W: number, H: number, dpr: number) {
  const { c, g } = makeCanvas(W, H, dpr);
  const r = rng(404);
  g.save(); g.translate(W * 0.5, H * 0.28); g.rotate(-0.38);
  const band = g.createLinearGradient(0, -H * 0.12, 0, H * 0.12);
  band.addColorStop(0, 'rgba(150,140,255,0)'); band.addColorStop(0.5, 'rgba(170,170,255,0.10)'); band.addColorStop(1, 'rgba(150,140,255,0)');
  g.fillStyle = band; g.fillRect(-W, -H * 0.12, W * 2, H * 0.24);
  for (let i = 0; i < 1400; i++) {
    const x = (r() - 0.5) * W * 1.6, y = (r() + r() + r() - 1.5) * H * 0.07;
    g.fillStyle = `rgba(230,235,255,${0.15 + r() * 0.5})`; g.fillRect(x, y, r() < 0.1 ? 1.4 : 0.8, r() < 0.1 ? 1.4 : 0.8);
  }
  g.restore();
  return c;
}

function renderLimb(W: number, H: number, dpr: number, horizon: number) {
  const { c, g } = makeCanvas(W + MARGIN * 2, H, dpr);
  const R = Math.max(W, H) * 2.2, cx = W * 0.5 + MARGIN, cy = horizon + R;
  const glow = g.createRadialGradient(cx, cy, R - 6, cx, cy, R + H * 0.11);
  glow.addColorStop(0, 'rgba(190,235,255,1)'); glow.addColorStop(0.07, 'rgba(110,185,255,0.75)'); glow.addColorStop(0.35, 'rgba(80,110,240,0.25)'); glow.addColorStop(1, 'rgba(60,80,220,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W + MARGIN * 2, H);
  const body = g.createLinearGradient(0, horizon, 0, horizon + H * 0.2);
  body.addColorStop(0, '#5D86D6'); body.addColorStop(1, '#1C2C66');
  g.fillStyle = body; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(cx, cy, R, Math.PI * 1.25, Math.PI * 1.75); g.strokeStyle = 'rgba(215,240,255,0.9)'; g.lineWidth = 1.4; g.stroke();
  return c;
}

export function renderSatellite(dpr: number) {
  const S = 2;                                       // sprite supersampling
  const w = 560, h = 240;
  const { c, g } = makeCanvas(w * S, h * S, dpr); g.scale(S, S);
  const cx = w / 2, cy = h / 2;
  g.lineJoin = 'round';
  // trusses
  g.strokeStyle = '#AEB7C5'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx - 40, cy); g.lineTo(cx - 70, cy); g.moveTo(cx + 40, cy); g.lineTo(cx + 70, cy); g.stroke();
  // solar wings: three panels each side
  for (const dir of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const x0 = dir < 0 ? cx - 70 - (k + 1) * 66 : cx + 70 + k * 66, pw = 62, ph = 88;
      const y0 = cy - ph / 2 - (dir * (k + 1) * 3);
      const grd = g.createLinearGradient(x0, y0, x0 + pw, y0 + ph);
      grd.addColorStop(0, '#173A8C'); grd.addColorStop(0.5, '#2C64C8'); grd.addColorStop(1, '#122E6E');
      g.fillStyle = grd; g.fillRect(x0, y0, pw, ph);
      g.strokeStyle = 'rgba(160,200,255,0.35)'; g.lineWidth = 0.8;
      for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x0 + (pw * i) / 4, y0); g.lineTo(x0 + (pw * i) / 4, y0 + ph); g.stroke(); }
      for (let i = 1; i < 7; i++) { g.beginPath(); g.moveTo(x0, y0 + (ph * i) / 7); g.lineTo(x0 + pw, y0 + (ph * i) / 7); g.stroke(); }
      g.strokeStyle = '#C9D3E4'; g.lineWidth = 1.6; g.strokeRect(x0, y0, pw, ph);
      const sheen = g.createLinearGradient(x0, y0, x0 + pw, y0 + ph);
      sheen.addColorStop(0.35, 'rgba(255,255,255,0)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0.22)'); sheen.addColorStop(0.65, 'rgba(255,255,255,0)');
      g.fillStyle = sheen; g.fillRect(x0, y0, pw, ph);
    }
  }
  // gold-foil bus
  const foil = g.createLinearGradient(cx - 40, cy - 46, cx + 40, cy + 46);
  foil.addColorStop(0, '#8A5A12'); foil.addColorStop(0.3, '#E8B94E'); foil.addColorStop(0.55, '#FBE3A0'); foil.addColorStop(0.8, '#C38A2A'); foil.addColorStop(1, '#7A4E10');
  g.fillStyle = foil; g.fillRect(cx - 40, cy - 46, 80, 92);
  g.strokeStyle = 'rgba(90,55,10,0.5)'; g.lineWidth = 0.8;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(cx - 40, cy - 40 + i * 10 + Math.sin(i) * 3); g.lineTo(cx + 40, cy - 44 + i * 10 + Math.cos(i) * 3); g.stroke(); }
  g.strokeStyle = '#5E3B08'; g.lineWidth = 1.5; g.strokeRect(cx - 40, cy - 46, 80, 92);
  // antenna dish and mast
  g.strokeStyle = '#D9DEE6'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + 10, cy - 46); g.lineTo(cx + 18, cy - 70); g.stroke();
  g.fillStyle = '#E9EDF3'; g.beginPath(); g.ellipse(cx + 20, cy - 74, 18, 7, -0.3, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#9AA3B2'; g.stroke();
  // sensor
  g.fillStyle = '#2A3140'; g.fillRect(cx - 16, cy + 46, 32, 12);
  g.fillStyle = '#0C1220'; g.beginPath(); g.arc(cx, cy + 62, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(120,230,255,0.9)'; g.beginPath(); g.arc(cx - 2, cy + 60, 3, 0, Math.PI * 2); g.fill();
  return { c, w, h, lensY: cy + 64 };
}

function drawSatellite(g: CanvasRenderingContext2D, sat: ReturnType<typeof renderSatellite>, x: number, y: number, ang: number, span: number) {
  const k = span / sat.w;
  g.save(); g.translate(x, y); g.rotate(ang);
  g.drawImage(sat.c, (-sat.w / 2) * k, (-sat.h / 2) * k, sat.w * k, sat.h * k);
  g.restore();
  return (sat.lensY - sat.h / 2) * k;               // lens offset below the centre
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export default function CinematicScene({ instant = false }: { instant?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d')!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === '1';
    let W = 0, H = 0, dpr = 1, raf = 0, alive = true;
    let layers: HTMLCanvasElement[] = [], back: HTMLCanvasElement, glowC: HTMLCanvasElement, backdrop: HTMLCanvasElement, sat: ReturnType<typeof renderSatellite>;
        const r = rng(99);
    const stars = Array.from({ length: 320 }, () => ({ u: r(), v: r() * 0.56, s: r() < 0.05 ? 1.5 + r() : 0.3 + r() * 1.0, p: r() * 6, blue: r() < 0.25 }));
    const motes = Array.from({ length: 80 }, () => ({ u: r(), v: 0.2 + r() * 0.8, s: 0.5 + r() * 1.8, sp: 0.004 + r() * 0.012, p: r() * 6 }));
    const targets = [
      [0.08, 3, 0.06, 'ok'], [0.19, 3, 0.03, 'ok'], [0.30, 3, 0.07, 'flag'], [0.42, 3, 0.04, 'ok'], [0.53, 2, 0.08, 'ok'],
      [0.64, 2, 0.05, 'flag'], [0.75, 3, 0.06, 'ok'], [0.87, 2, 0.04, 'ok'], [0.95, 3, 0.05, 'ok'],
    ].map(([u, li, d, st]) => ({ u: u as number, li: li as number, d: d as number, st: st as 'ok' | 'flag', hit: -1 }));
    const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    const t0 = performance.now() - (instant ? 7000 : 0);
    const SUN_U = 0.565, SUN_FINAL = 0.51, PASS = 17, PASS_START = 2.2, HORIZON = 0.535;

    function build() {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(320, rect.width); H = Math.max(480, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, W * H > 2_000_000 ? 1.25 : 1.5);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const sun = { x: W * SUN_U, y: H * SUN_FINAL };
      layers = LAYERS.map((_, i) => renderLayer(i, W, H, dpr, sun));
      // mountains + the farthest field share one pre-composited canvas (one draw per frame)
      const b = makeCanvas(W + MARGIN * 2, H, dpr);
      for (const c of [renderMountains(W, H, dpr, true), renderMountains(W, H, dpr, false), layers[0]]) b.g.drawImage(c, 0, 0, W + MARGIN * 2, H);
      back = b.c; layers = layers.slice(1);
      // light rays and sun glow are rendered once at low resolution (they are soft anyway)
      const low = 0.4;
      const GR = W * 0.6, gc = makeCanvas(GR * 2, GR * 2, low), R0 = Math.min(W, H) * 0.05;
      const gl = gc.g.createRadialGradient(GR, GR, R0 * 0.6, GR, GR, GR);
      gl.addColorStop(0, 'rgba(255,236,205,0.95)'); gl.addColorStop(0.08, 'rgba(255,190,120,0.55)'); gl.addColorStop(0.3, 'rgba(120,170,255,0.22)'); gl.addColorStop(1, 'rgba(90,120,255,0)');
      gc.g.fillStyle = gl; gc.g.fillRect(0, 0, GR * 2, GR * 2); glowC = gc.c;
      sat = renderSatellite(dpr);
      // static backdrop: space, Milky Way, nebulae and Earth's limb, composited once
      const bd = makeCanvas(W + MARGIN * 2, H, dpr), bg = bd.g;
      const sky = bg.createLinearGradient(0, 0, 0, H * HORIZON);
      sky.addColorStop(0, '#01020A'); sky.addColorStop(0.5, '#060C2A'); sky.addColorStop(0.82, '#162468'); sky.addColorStop(1, '#3C64C8');
      bg.fillStyle = sky; bg.fillRect(0, 0, W + MARGIN * 2, H);
      bg.globalAlpha = 0.9; bg.drawImage(renderMilkyWay(W, H, 1), MARGIN, 0, W, H);
      bg.globalAlpha = 0.8;
      bg.drawImage(renderNebula(3, 1, 'violet'), MARGIN + W * 0.02, H * 0.06, W * 0.5, W * 0.28);
      bg.drawImage(renderNebula(11, 1, 'cyan'), MARGIN + W * 0.6, H * 0.0, W * 0.5, W * 0.28);
      bg.globalAlpha = 1; bg.drawImage(renderLimb(W, H, dpr, H * HORIZON), 0, 0, W + MARGIN * 2, H);
      backdrop = bd.c;
    }

    function frame(now: number) {
      const t = reduced ? 30 : (now - t0) / 1000;
      const p = reduced ? 1 : ease(t / 5.5);                         // sunrise progress
      mouse.sx += (mouse.x - mouse.sx) * 0.05; mouse.sy += (mouse.y - mouse.sy) * 0.05;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // camera: slow dolly-in during the opening, then a gentle breathing drift
      const zoom = 1 + 0.14 * (1 - (reduced ? 1 : ease(t / 4.5))) + (reduced ? 0 : 0.006 * Math.sin(t * 0.25));
      g.translate(W / 2, H * 0.55); g.scale(zoom, zoom); g.translate(-W / 2, -H * 0.55);

      // deep space above Earth's atmosphere (pre-rendered), darker before sunrise
      const night = 1 - p;
      g.fillStyle = '#01020A'; g.fillRect(-W * 0.2, -H * 0.2, W * 1.4, H * 1.4);
      g.drawImage(backdrop, -MARGIN + mouse.sx * -3, mouse.sy * -2, W + MARGIN * 2, H);
      if (night > 0.01) { g.fillStyle = `rgba(1,2,10,${night * 0.6})`; g.fillRect(-W * 0.2, -H * 0.2, W * 1.4, H * 1.4); }
      // stars stay bright: there is no daytime sky in orbit
      for (const s of stars) {
        const a = (0.45 + 0.55 * Math.abs(Math.sin(t * 1.1 + s.p))) * Math.min(1, (HORIZON - s.v) * 4);
        if (a <= 0.03) continue;
        const x = s.u * W + mouse.sx * -4, y = s.v * H + mouse.sy * -3;
        g.fillStyle = s.blue ? `rgba(190,210,255,${a})` : `rgba(255,255,255,${a})`;
        g.beginPath(); g.arc(x, y, s.s, 0, Math.PI * 2); g.fill();
        if (s.s > 1.5) { g.fillStyle = `rgba(255,255,255,${a * 0.35})`; g.fillRect(x - 7, y - 0.4, 14, 0.8); g.fillRect(x - 0.4, y - 7, 0.8, 14); }
      }
      // shooting star
      const sc = (t % 8) / 8;
      if (!reduced && sc < 0.1 && t > 3) {
        const k = sc / 0.1, x0 = W * (0.1 + 0.5 * ((Math.floor(t / 8) * 0.37) % 1)), y0 = H * 0.05;
        const x = x0 + k * W * 0.22, y = y0 + k * H * 0.09;
        const tail = g.createLinearGradient(x - W * 0.09, y - H * 0.037, x, y);
        tail.addColorStop(0, 'rgba(255,255,255,0)'); tail.addColorStop(1, `rgba(255,255,255,${0.85 * (1 - k)})`);
        g.strokeStyle = tail; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - W * 0.09, y - H * 0.037); g.lineTo(x, y); g.stroke();
      }
      const sx = W * SUN_U + mouse.sx * -10, sy = lerp(H * 0.6, H * SUN_FINAL, p);
      // god rays + glow (pre-rendered)
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = p;
      const fl = Math.min(W, H) * 0.09 * (0.9 + 0.1 * Math.sin(t * 2));
      g.globalAlpha = p * 0.8; g.fillStyle = 'rgba(255,245,230,0.55)'; g.fillRect(sx - 0.8, sy - fl, 1.6, fl * 2); g.fillRect(sx - fl * 1.6, sy - 0.8, fl * 3.2, 1.6);
      const GR = W * 0.55; g.globalAlpha = 0.15 + 0.85 * p; g.drawImage(glowC, sx - GR, sy - GR, GR * 2, GR * 2);
      g.restore();
      const R = Math.min(W, H) * 0.022;
      const disc = g.createRadialGradient(sx, sy - R * 0.2, 0, sx, sy, R);
      disc.addColorStop(0, '#FFFFFF'); disc.addColorStop(0.6, '#FFF4DC'); disc.addColorStop(1, '#FFD9A0');
      g.fillStyle = disc; g.beginPath(); g.arc(sx, sy, R, 0, Math.PI * 2); g.fill();

      // mountains and fields with parallax
      const par = (d: number) => -MARGIN + mouse.sx * -24 * d;
      g.drawImage(back, par(0.08), mouse.sy * -4, W + MARGIN * 2, H);
      layers.forEach((c, i) => g.drawImage(c, par(LAYERS[i + 1].depth), mouse.sy * -12 * LAYERS[i + 1].depth, W + MARGIN * 2, H));
      // pre-dawn darkness over the land, lifting with the sunrise
      if (night > 0.01) { g.fillStyle = `rgba(6,8,30,${night * 0.7})`; g.fillRect(-W * 0.1, H * 0.45, W * 1.2, H * 0.7); }

      // satellite pass and scanning beam
      const local = reduced ? PASS * 0.62 : t - PASS_START;
      const cyc = local < 0 ? -1 : local % PASS;
      if (!reduced && local >= 0 && cyc < 0.05) targets.forEach((tg) => (tg.hit = -1));
      if (cyc >= 0) {
        const f = cyc / (PASS - 3);
        if (f <= 1) {
          const satX = lerp(-0.12, 1.12, f) * W, satY = H * (0.21 - 0.08 * Math.sin(f * Math.PI)) + mouse.sy * -4;
          const ang = Math.atan2(H * -0.08 * Math.PI * Math.cos(f * Math.PI) / (W * 1.24), 1) * 0.6 - 0.12;
          // orbit trace
          g.save(); g.setLineDash([2, 7]); g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.beginPath();
          for (let k = 0; k <= 40; k++) { const ff = k / 40; const xx = lerp(-0.12, 1.12, ff) * W, yy = H * (0.21 - 0.08 * Math.sin(ff * Math.PI)); k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
          g.stroke(); g.restore();
          const span = Math.min(W, H) * 0.22, off = ((sat.lensY - sat.h / 2) * span) / sat.w;
          const lx = satX - Math.sin(ang) * off, ly = satY + Math.cos(ang) * off;
          const gx = satX + W * 0.02, gy = H * 0.83, fw = W * 0.075;
          g.save(); g.globalCompositeOperation = 'lighter';
          const beam = g.createLinearGradient(0, ly, 0, gy);
          beam.addColorStop(0, 'rgba(120,230,255,0.38)'); beam.addColorStop(1, 'rgba(120,230,255,0.07)');
          g.fillStyle = beam; g.beginPath(); g.moveTo(lx - 3, ly); g.lineTo(lx + 3, ly); g.lineTo(gx + fw, gy); g.lineTo(gx - fw, gy); g.closePath(); g.fill();
          const foot = g.createRadialGradient(gx, gy, 0, gx, gy, fw * 1.2);
          foot.addColorStop(0, 'rgba(140,240,255,0.45)'); foot.addColorStop(1, 'rgba(140,240,255,0)');
          g.fillStyle = foot; g.beginPath(); g.ellipse(gx, gy, fw * 1.2, fw * 0.32, 0, 0, Math.PI * 2); g.fill();
          // sweeping scan line inside the footprint
          const sl = Math.sin(t * 3) * fw;
          g.strokeStyle = 'rgba(200,250,255,0.7)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(gx + sl, gy - fw * 0.3); g.lineTo(gx + sl * 0.9, gy + fw * 0.3); g.stroke();
          g.restore();
          drawSatellite(g, sat, satX, satY, ang, span);
          targets.forEach((tg) => { if (tg.hit < 0 && Math.abs(tg.u * W - gx) < fw * 0.6) tg.hit = reduced ? t - 1.5 : t; });
        }
      }
      if (reduced) targets.forEach((tg, i) => (tg.hit = i < 6 ? t - 1.5 : -1));

      // verification pings
      for (const tg of targets) {
        if (tg.hit < 0) continue;
        const age = t - tg.hit; if (age > 9) continue;
        const L = LAYERS[tg.li];
        const x = tg.u * W + mouse.sx * -24 * L.depth, y = top(L, tg.u, H) + H * tg.d + mouse.sy * -12 * L.depth;
        const fade = age < 7 ? 1 : 1 - (age - 7) / 2;
        const col = tg.st === 'ok' ? [63, 210, 160] : [245, 185, 50];
        for (let k = 0; k < 2; k++) {
          const a = ((age + k * 0.6) % 2.2) / 2.2;
          g.strokeStyle = rgb(col, (1 - a) * 0.8 * fade); g.lineWidth = 2;
          g.beginPath(); g.ellipse(x, y, 8 + a * 34, (8 + a * 34) * 0.38, 0, 0, Math.PI * 2); g.stroke();
        }
        const rise = ease(age / 0.6);
        g.globalAlpha = fade * rise;
        g.fillStyle = rgb(col); g.strokeStyle = '#FFFFFF'; g.lineWidth = 2;
        g.beginPath(); g.arc(x, y - 18 * rise, 6, 0, Math.PI * 2); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(x, y - 12 * rise); g.lineTo(x, y); g.strokeStyle = rgb(col, 0.9); g.lineWidth = 1.5; g.stroke();
        if (W > 700 && age > 0.4) {
          const label = tg.st === 'ok' ? 'Matches survey' : 'Field check';
          g.font = '600 11px Inter, "Segoe UI", sans-serif';
          const tw = g.measureText(label).width + 18;
          const lx = x + 10, ly = y - 42 * rise;
          g.globalAlpha = fade * ease((age - 0.4) / 0.5);
          roundRect(g, lx, ly, tw, 20, 10); g.fillStyle = 'rgba(255,255,255,0.92)'; g.fill();
          g.beginPath(); g.arc(lx + 9, ly + 10, 3, 0, Math.PI * 2); g.fillStyle = rgb(col); g.fill();
          g.fillStyle = '#17191F'; g.fillText(label, lx + 15, ly + 14);
        }
        g.globalAlpha = 1;
      }

      // floating dust caught in the light
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const m of motes) {
        const x = ((m.u + t * m.sp * 0.6) % 1.05) * W + Math.sin(t * 0.5 + m.p) * 14 + mouse.sx * -30;
        const y = ((m.v - t * m.sp * 0.25) % 1 + 1) % 1 * H;
        const near = Math.max(0, 1 - Math.hypot(x - sx, y - sy) / (W * 0.6));
        const a = (0.12 + near * 0.55) * (0.5 + 0.5 * Math.sin(t * 2 + m.p)) * p;
        g.fillStyle = `rgba(255,232,190,${a})`; g.beginPath(); g.arc(x, y, m.s, 0, Math.PI * 2); g.fill();
      }
      // anamorphic streak and lens ghosts
      const streak = g.createLinearGradient(sx - W * 0.6, 0, sx + W * 0.6, 0);
      streak.addColorStop(0, 'rgba(140,170,255,0)'); streak.addColorStop(0.5, `rgba(190,210,255,${0.55 * p})`); streak.addColorStop(1, 'rgba(140,170,255,0)');
      g.fillStyle = streak; g.fillRect(sx - W * 0.6, sy - 1.2, W * 1.2, 2.4);
      const cx = W / 2 + mouse.sx * 60, cy = H / 2 + mouse.sy * 40;
      [[0.45, 26, [255, 200, 140], 0.10], [0.8, 12, [150, 200, 255], 0.16], [1.25, 44, [190, 150, 255], 0.07], [1.6, 18, [255, 170, 120], 0.12]].forEach(([k, rad, c, a]: any) => {
        const x = sx + (cx - sx) * k * 2, y = sy + (cy - sy) * k * 2;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, rgb(c, a * p)); gr.addColorStop(1, rgb(c, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
      });
      g.restore();

      if (alive && !reduced) raf = requestAnimationFrame(frame);
    }

    build();
    let rt: any;
    const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { build(); if (reduced) frame(performance.now()); }, 150); };
    const onMove = (e: PointerEvent) => { mouse.x = e.clientX / window.innerWidth - 0.5; mouse.y = e.clientY / window.innerHeight - 0.5; };
    const onVis = () => { if (document.hidden) cancelAnimationFrame(raf); else if (!reduced) raf = requestAnimationFrame(frame); };
    window.addEventListener('resize', onResize); window.addEventListener('pointermove', onMove); document.addEventListener('visibilitychange', onVis);
    raf = requestAnimationFrame(frame);
    return () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); window.removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return (
    <div className="fv-cine" aria-hidden>
      <canvas ref={ref} />
      <div className="fv-vignette" />
      <div className="fv-grain" />
    </div>
  );
}
