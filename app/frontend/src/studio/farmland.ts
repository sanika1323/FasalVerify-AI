// Procedural farmland for the cinematic introduction. This is artwork, not satellite evidence: every scene that uses it
// is labelled "Illustrative". It draws irregular parcels with crop rows, tree lines and village roads on a canvas.
export type Parcel = { pts: [number, number][]; cx: number; cy: number; color: string };
export type Farm = { url: string; parcels: Parcel[]; size: number };
export type FarmMode = 'natural' | 'blue' | 'heat' | 'lush' | 'soil' | 'records' | 'weather' | 'evidence';

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const PALETTES: Record<string, string[]> = {
  natural: ['#3E7A2C', '#4C8C33', '#5E9C3A', '#73A843', '#8DB453', '#A7B85F', '#C6B46B', '#B99559', '#6E9440', '#3F6E2A', '#97A84F', '#D3C27F'],
  lush: ['#2F7A2A', '#3D8C31', '#4FA03A', '#62AE42', '#3A8530', '#78B848'],
  blue: ['#1E4F9C', '#2A6CC4', '#3B86DE', '#5BA0EA', '#1A3D7A', '#86BDF2', '#2F5FB0'],
  heat: ['#C8341F', '#E2622A', '#F0A030', '#F4D44A', '#A9CF48', '#5FB548', '#2E9443'],
};

const cache = new Map<string, Farm>();

/** Draws (and caches) a farmland texture. */
export function farmland(mode: FarmMode = 'natural', size = 1400, seed = 7, cells = 13): Farm {
  const key = `${mode}:${size}:${seed}:${cells}`;
  const hit = cache.get(key); if (hit) return hit;
  const R = rng(seed);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  // jittered lattice
  const n = cells, step = size / n;
  const P: [number, number][][] = [];
  for (let j = 0; j <= n; j++) { P[j] = []; for (let i = 0; i <= n; i++) {
    const edge = i === 0 || j === 0 || i === n || j === n;
    P[j][i] = [i * step + (edge ? 0 : (R() - 0.5) * step * 0.5), j * step + (edge ? 0 : (R() - 0.5) * step * 0.5)];
  } }
  const parcels: Parcel[] = [];
  const pal = PALETTES[mode] || PALETTES.natural;
  // soil underlay
  g.fillStyle = mode === 'soil' ? '#7A4E2C' : mode === 'records' ? '#0B2232' : mode === 'weather' ? '#0E3A66' : '#5B5B34';
  g.fillRect(0, 0, size, size);
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i + 1], d = P[j + 1][i];
    // split the cell into 1–3 strips, the way Indian holdings are long and narrow
    const k = R() < 0.35 ? 1 : R() < 0.6 ? 2 : 3;
    const vertical = R() < 0.5;
    for (let s = 0; s < k; s++) {
      const t0 = s / k, t1 = (s + 1) / k;
      const pts: [number, number][] = vertical
        ? [lerp(a, b, t0), lerp(a, b, t1), lerp(d, c, t1), lerp(d, c, t0)]
        : [lerp(a, d, t0), lerp(b, c, t0), lerp(b, c, t1), lerp(a, d, t1)];
      const cx = pts.reduce((x, p) => x + p[0], 0) / 4, cy = pts.reduce((y, p) => y + p[1], 0) / 4;
      let color = pal[Math.floor(R() * pal.length)];
      if (mode === 'heat') { const v = Math.min(pal.length - 1, Math.max(0, Math.floor((Math.sin(cx / size * 5 + seed) + Math.cos(cy / size * 4) + 2) / 4 * pal.length + (R() - 0.5) * 2))); color = pal[v]; }
      if (mode === 'soil') color = ['#8A5A32', '#9C6B3C', '#7A4E2C', '#B07A45', '#6B4426'][Math.floor(R() * 5)];
      if (mode === 'records') color = 'rgba(30,120,160,.25)';
      if (mode === 'weather') color = `rgba(${60 + R() * 40},${150 + R() * 60},${220},.35)`;
      if (mode === 'evidence') color = pal[Math.floor(R() * 4)];
      parcels.push({ pts, cx, cy, color });
      g.save(); g.beginPath(); pts.forEach((p, q) => (q ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.clip();
      g.fillStyle = color; g.fillRect(cx - step, cy - step, step * 2, step * 2);
      if (mode !== 'records' && mode !== 'weather') {
        // crop rows along the strip
        const ang = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) + (vertical ? Math.PI / 2 : 0) + (R() < 0.3 ? Math.PI / 2 : 0);
        g.translate(cx, cy); g.rotate(ang);
        const gap = 3 + R() * 4; g.globalAlpha = 0.16 + R() * 0.12;
        g.strokeStyle = R() < 0.5 ? '#1E3A14' : '#F2E7B0'; g.lineWidth = 1.2;
        for (let y = -step * 1.5; y < step * 1.5; y += gap) { g.beginPath(); g.moveTo(-step * 1.5, y); g.lineTo(step * 1.5, y); g.stroke(); }
        g.globalAlpha = 1;
        // texture speckle
        for (let q = 0; q < 70; q++) { g.fillStyle = `rgba(${R() < 0.5 ? '20,40,10' : '240,230,180'},${0.05 + R() * 0.08})`; g.fillRect((R() - 0.5) * step * 2, (R() - 0.5) * step * 2, 2 + R() * 3, 2 + R() * 3); }
      }
      g.restore();
      g.beginPath(); pts.forEach((p, q) => (q ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
      g.strokeStyle = mode === 'records' ? 'rgba(110,230,255,.85)' : mode === 'blue' ? 'rgba(220,240,255,.7)' : 'rgba(48,52,26,.55)';
      g.lineWidth = mode === 'records' ? 2 : 1.6; g.stroke();
    }
  }
  if (mode === 'natural' || mode === 'lush' || mode === 'evidence') {
    // village roads along a few lattice lines
    g.strokeStyle = '#CDBB8E'; g.lineWidth = size / 260; g.lineCap = 'round';
    for (const j of [Math.floor(n * 0.38), Math.floor(n * 0.72)]) { g.beginPath(); P[j].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); }
    const ci = Math.floor(n * 0.55); g.beginPath(); for (let j = 0; j <= n; j++) { const p = P[j][ci]; j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke();
    // tree lines on some boundaries
    for (let q = 0; q < n * 5; q++) {
      const j = Math.floor(R() * n), i = Math.floor(R() * n), a = P[j][i], b = R() < 0.5 ? P[j][i + 1] : P[j + 1][i];
      for (let t = 0; t <= 1; t += 0.08 + R() * 0.05) {
        const [x, y] = lerp(a, b, t), r = size / 230 + R() * size / 300;
        g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.arc(x + r * 0.5, y + r * 0.5, r, 0, 7); g.fill();
        g.fillStyle = ['#1F4A1A', '#2B5A22', '#355F26'][Math.floor(R() * 3)]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
    }
    // a small river
    g.strokeStyle = 'rgba(60,110,120,.8)'; g.lineWidth = size / 220; g.beginPath();
    for (let x = -20; x <= size + 20; x += 20) { const y = size * 0.86 + Math.sin(x / size * 9) * size * 0.04 + Math.sin(x / 37) * 4; x < 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
  }
  if (mode === 'weather') { // swirl
    for (let q = 0; q < 26; q++) { const gr = g.createRadialGradient(R() * size, R() * size, 0, R() * size, R() * size, size * 0.3); gr.addColorStop(0, 'rgba(120,200,255,.25)'); gr.addColorStop(1, 'rgba(120,200,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, size, size); }
  }
  // gentle vignette / haze
  const hz = g.createLinearGradient(0, 0, 0, size); hz.addColorStop(0, 'rgba(255,245,220,.10)'); hz.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = hz; g.fillRect(0, 0, size, size);
  const farm = { url: cv.toDataURL('image/jpeg', 0.86), parcels, size };
  cache.set(key, farm); return farm;
}

export const ptsPath = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('') + 'Z';

let cloudUrl: string | null = null;
/** A soft, tileable band of monsoon cumulus (artwork). */
export function clouds(): string {
  if (cloudUrl) return cloudUrl;
  const W = 1800, H = 900, R = rng(99);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  const puff = (x: number, y: number, r: number, c: string, a: number) => {
    for (const dx of [-W, 0, W]) { const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, r); gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(0.6, `rgba(${c},${a * 0.6})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x + dx, y, r, 0, 7); g.fill(); }
  };
  for (let k = 0; k < 16; k++) {
    const cx = R() * W, cy = H * (0.2 + R() * 0.6), w = 180 + R() * 260;
    for (let q = 0; q < 26; q++) puff(cx + (R() - 0.5) * w * 1.6, cy + 30 + R() * 40, 50 + R() * 70, '120,130,142', 0.35);  // grey bases
    for (let q = 0; q < 40; q++) puff(cx + (R() - 0.5) * w * 1.5, cy - R() * 70, 40 + R() * 80, '255,255,255', 0.55);    // white tops
  }
  cloudUrl = cv.toDataURL('image/png'); return cloudUrl;
}
