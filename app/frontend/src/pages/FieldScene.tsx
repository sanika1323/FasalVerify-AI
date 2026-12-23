import React, { useEffect, useRef } from 'react';
import { satelliteSprite, type Sprite } from './satelliteSprite';
import { FIELD_ASPECT, FIELD_SHAPES } from './fieldShapes';

/* Sign-in backdrop: real field outlines at sunrise. A radar satellite sends pulses that spread over the ground;
   each field rises and glows as a pulse reaches it, then settles into a result colour.
   The outlines are real; the results are illustrative. The ground is drawn once per resize, and each frame only adds
   the fields a pulse has reached. The satellite stays to the right of the headline, so it never crosses the text. */

type Point = { x: number; y: number };
type Shape = { green: number; points: number[][] };
type Status = 'match' | 'check' | 'none';
type Field = { points: Point[]; path: Path2D; gx: number; gy: number; x: number; y: number; z: number; strength: number; status: Status };
type Pulse = { at: number; gx: number; gy: number };
type View = { W: number; H: number; horizon: number };

const HORIZON = 0.5;         // where the ground would vanish; the visible skyline is a little lower, where the last fields end
const NEAR_WIDTH = 0.5;      // map widths visible along the bottom edge
const DEPTH = 0.38;          // map widths of ground for each unit of distance
const ROWS = 2, COLUMNS = 7; // mirrored copies of the map that fill the ground out to the horizon
const LIT_DEPTH = 4.4;       // fields farther than this are too small to light up
const CYCLE = 28, FLIGHT = 24, STILL = 9.2; // seconds: whole loop, satellite flight, and the moment shown when motion is reduced
const PULSE_EVERY = 5.5, FIRST_PULSE = 0.5, PULSES = 4;
const PULSE_SPEED = 0.2;     // map widths per second
const RISE = 0.25, FALL = 0.95, RESULT_FOR = 6.5; // seconds
const LIFT = 0.062;          // height of a raised field at the front, as a share of the screen height
const PULSE_DISTANCE = 1.9;  // pulses start on the ground at this distance, below the satellite
const TEXT_EDGE = 720;       // the headline block ends before this, in pixels
const CARD_START = 0.54;     // fields beyond this are calmer, as are all fields on phones, so the text over them is readable
const LABEL_LIMIT = 0.54;    // labels stay left of the sign-in card
const GLOW: Record<Status, string> = { match: '134,232,184', check: '255,200,112', none: '186,218,232' };
const WALL: Record<Status, string> = { match: '34,116,92', check: '168,108,40', none: '66,112,132' };

const SHAPES: Shape[] = FIELD_SHAPES.split('|').map((text) => {
  const [green, ring] = text.split(':');
  return { green: Number(green) / 100, points: ring.split(' ').map((p) => p.split(',').map((v) => Number(v) / 999)) };
});

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const satelliteSpan = ({ W, H }: View) => Math.max(150, Math.min(W, H) * 0.23);

/** Ground position (map widths) to screen position. */
function project(view: View, gx: number, gy: number) {
  const z = 1 + gy / DEPTH;
  return { x: view.W / 2 + (gx / NEAR_WIDTH) * view.W / z, y: view.horizon + (view.H - view.horizon) / z, z };
}

function tracePath(points: Point[], raise = 0) {
  const path = new Path2D();
  points.forEach((p, i) => (i ? path.lineTo(p.x, p.y - raise) : path.moveTo(p.x, p.y - raise)));
  path.closePath();
  return path;
}

/** The sides of a raised field, as one path. */
function traceWalls(points: Point[], raise: number) {
  const path = new Path2D();
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    path.moveTo(p.x, p.y); path.lineTo(q.x, q.y); path.lineTo(q.x, q.y - raise); path.lineTo(p.x, p.y - raise); path.closePath();
  });
  return path;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

function layOut(view: View) {
  const all: { path: Path2D; z: number; green: number }[] = [], lit: Field[] = [];
  for (let row = ROWS - 1; row >= 0; row--) for (let column = 0; column < COLUMNS; column++) {
    const offset = column - COLUMNS / 2;
    SHAPES.forEach((shape, index) => {
      const ground = shape.points.map(([x, y]) => [offset + (column % 2 ? 1 - x : x), row * FIELD_ASPECT + (row % 2 ? FIELD_ASPECT - y : y)]);
      const points = ground.map(([x, y]) => project(view, x, y));
      if (points.every((p) => p.x < -20) || points.every((p) => p.x > view.W + 20)) return;
      const z = mean(points.map((p) => p.z)), x = mean(points.map((p) => p.x)), path = tracePath(points);
      all.push({ path, z, green: shape.green });
      if (z > LIT_DEPTH) return;
      const pick = (index * 37 + column * 11) % 100;
      const calm = view.W < 1024 ? 0.6 : x > view.W * CARD_START ? 0.7 : 1;
      lit.push({
        points, path, z, x, y: mean(points.map((p) => p.y)), gx: mean(ground.map((p) => p[0])), gy: mean(ground.map((p) => p[1])),
        strength: smooth((LIT_DEPTH - z) / 1.6) * calm, status: pick < 64 ? 'match' : pick < 77 ? 'check' : 'none',
      });
    });
  }
  return { all, lit: lit.sort((a, b) => b.z - a.z) }; // far to near, so raised fields overlap correctly
}

/** Soft glow of the sun just behind the skyline. */
function drawSunrise(g: CanvasRenderingContext2D, view: View, skyline: number) {
  const x = view.W * 0.5, glowReach = view.H * 0.36;
  g.save();
  g.beginPath(); g.rect(0, 0, view.W, skyline); g.clip();
  g.globalCompositeOperation = 'lighter';
  const glow = g.createRadialGradient(x, skyline, 0, x, skyline, glowReach);
  glow.addColorStop(0, 'rgba(255,222,170,.9)'); glow.addColorStop(0.1, 'rgba(255,192,124,.45)'); glow.addColorStop(0.45, 'rgba(255,164,110,.13)'); glow.addColorStop(1, 'rgba(255,150,100,0)');
  g.fillStyle = glow; g.fillRect(x - glowReach, skyline - glowReach, glowReach * 2, glowReach);
  g.restore();
}

/** Low, hazy hills along the skyline, so the land meets the sky softly. */
function drawHills(g: CanvasRenderingContext2D, view: View, skyline: number) {
  const ridges: [number, number, string][] = [[0.03, 0.9, 'rgba(150,132,128,.55)'], [0.018, 2.6, 'rgba(92,116,108,.85)']];
  for (const [height, phase, colour] of ridges) {
    g.fillStyle = colour; g.beginPath(); g.moveTo(0, skyline + 1);
    for (let x = 0; x <= view.W; x += 8) {
      const u = (x / view.W) * Math.PI * 2;
      g.lineTo(x, skyline - view.H * height * (0.5 + 0.28 * Math.sin(u * 1.3 + phase) + 0.16 * Math.sin(u * 3.1 + phase * 2) + 0.06 * Math.sin(u * 7.3 + phase)));
    }
    g.lineTo(view.W, skyline + 1); g.closePath(); g.fill();
  }
}

function drawGround(view: View, fields: ReturnType<typeof layOut>['all'], dpr: number) {
  const { W, H } = view, skyline = project(view, 0, ROWS * FIELD_ASPECT).y;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  const sky = g.createLinearGradient(0, 0, 0, skyline);
  sky.addColorStop(0, '#163A63'); sky.addColorStop(0.5, '#28608F'); sky.addColorStop(0.82, '#477FA5'); sky.addColorStop(0.93, '#C9AD9C'); sky.addColorStop(1, '#FFD3A0');
  g.fillStyle = sky; g.fillRect(0, 0, W, skyline + 1);
  drawSunrise(g, view, skyline);
  drawHills(g, view, skyline);
  g.fillStyle = '#1D4650'; g.fillRect(0, skyline, W, H - skyline);
  g.lineJoin = 'round';
  for (const { path, z, green } of fields) {
    g.fillStyle = `rgb(${mix([48, 92, 88], [62, 124, 92], clamp((green - 0.25) / 0.4)).join()})`;
    g.fill(path);
    g.strokeStyle = `rgba(206,236,222,${0.42 / z})`; g.lineWidth = Math.max(0.35, 1.1 / z);
    g.stroke(path);
  }
  const haze = g.createLinearGradient(0, skyline, 0, H);
  haze.addColorStop(0, 'rgba(150,146,122,.62)'); haze.addColorStop(0.1, 'rgba(112,132,108,.3)'); haze.addColorStop(0.35, 'rgba(60,104,92,.04)'); haze.addColorStop(1, 'rgba(12,40,56,.3)');
  g.fillStyle = haze; g.fillRect(0, skyline, W, H - skyline);
  // sunlight spilling over the nearest hills onto the land
  g.save();
  g.beginPath(); g.rect(0, skyline, W, H - skyline); g.clip();
  g.globalCompositeOperation = 'lighter';
  g.translate(W * 0.5, skyline); g.scale(1, 0.34);
  const spill = g.createRadialGradient(0, 0, 0, 0, 0, W * 0.4);
  spill.addColorStop(0, 'rgba(255,190,110,.5)'); spill.addColorStop(0.35, 'rgba(255,170,100,.16)'); spill.addColorStop(1, 'rgba(255,160,100,0)');
  g.fillStyle = spill; g.fillRect(-W * 0.4, 0, W * 0.8, W * 0.4);
  g.restore();
  return canvas;
}

/** A few well-spaced fields that get a text label. */
function chooseLabels(view: View, fields: Field[]) {
  if (view.W < 1024) return [];
  const spots: [number, number, Status][] = [[0.09, 0.8, 'match'], [0.25, 0.91, 'check'], [0.37, 0.76, 'match']];
  return spots.map(([u, v, status]) => fields.filter((f) => f.status === status)
    .reduce((best, f) => (Math.hypot(f.x - u * view.W, f.y - v * view.H) < Math.hypot(best.x - u * view.W, best.y - v * view.H) ? f : best)));
}

function drawLabel(g: CanvasRenderingContext2D, view: View, field: Field, alpha: number, raise: number) {
  const text = field.status === 'match' ? 'Matches survey' : 'Field check';
  g.font = '600 12px Inter, "Segoe UI", sans-serif';
  const width = g.measureText(text).width + 34, x = field.x + 18, y = field.y - raise - 44;
  if (alpha <= 0 || x + width > view.W * LABEL_LIMIT) return;
  g.globalAlpha = alpha;
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(field.x, field.y - raise); g.lineTo(x, y + 13); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.97)'; g.beginPath(); g.roundRect(x, y, width, 26, 6); g.fill();
  g.fillStyle = field.status === 'match' ? '#17936A' : '#E08E1B'; g.beginPath(); g.arc(x + 12, y + 13, 3.5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(field.x, field.y - raise, 4.5, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#FFFFFF'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#16344A'; g.fillText(text, x + 22, y + 17);
  g.globalAlpha = 1;
}

/** Seconds since the most recent pulse reached a field, or -1 if none has. */
function sinceReached(field: Field, pulses: Pulse[], time: number) {
  let age = -1;
  for (const pulse of pulses) {
    const since = time - pulse.at - Math.hypot(field.gx - pulse.gx, field.gy - pulse.gy) / PULSE_SPEED;
    if (since >= 0) age = age < 0 ? since : Math.min(age, since);
  }
  return age;
}

const liftAt = (age: number) => (age < 0 || age > FALL ? 0 : smooth(age / RISE) * (1 - smooth((age - RISE) / (FALL - RISE))));

export default function FieldScene() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, g = canvas.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === '1';
    const began = performance.now();
    let view: View, ground: HTMLCanvasElement, fields: Field[], labels: Field[], satellite: Sprite, pulses: Pulse[], flight: (t: number) => number;
    let dpr = 1, raf = 0;

    const build = () => {
      const box = canvas.getBoundingClientRect(), W = Math.max(320, box.width), H = Math.max(480, box.height);
      view = { W, H, horizon: H * HORIZON };
      dpr = Math.min(window.devicePixelRatio || 1, W * H > 1_500_000 ? 1 : 1.5);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const laid = layOut(view), span = satelliteSpan(view);
      fields = laid.lit; labels = chooseLabels(view, fields);
      ground = drawGround(view, laid.all, dpr);
      satellite = satelliteSprite((span / 720) * dpr * 2);
      const from = W < 1024 ? W / 2 : Math.min(TEXT_EDGE, W * 0.55) + span / 2, to = W < 1024 ? W / 2 : W + span;
      flight = (t) => from + (to - from) * (t / FLIGHT);
      pulses = Array.from({ length: PULSES }, (_, i) => {
        const at = FIRST_PULSE + i * PULSE_EVERY;
        return { at, gx: (flight(at) / W - 0.5) * NEAR_WIDTH * PULSE_DISTANCE, gy: (PULSE_DISTANCE - 1) * DEPTH };
      });
    };

    const drawField = (field: Field, age: number, clearing: number) => {
      const lift = liftAt(age), raise = (lift * LIFT * view.H * field.strength) / Math.sqrt(field.z);
      const result = field.status === 'none' ? 0 : 0.46 * smooth(age / 0.5) * (1 - smooth((age - 3) / (RESULT_FOR - 3)));
      const alpha = field.strength * clearing;
      const top = raise > 0.6 ? tracePath(field.points, raise) : field.path;
      if (raise > 0.6) {
        g.fillStyle = `rgba(${WALL[field.status]},${0.92 * clearing})`; g.fill(traceWalls(field.points, raise));
        g.fillStyle = `rgba(${mix([58, 112, 94], GLOW[field.status].split(',').map(Number), 0.2 + 0.55 * lift).join()},${clearing})`; g.fill(top);
      } else if (result > 0.01) { g.fillStyle = `rgba(${GLOW[field.status]},${result * alpha})`; g.fill(top); }
      if (lift > 0.02) { // light spilling around the raised field
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = `rgba(${GLOW[field.status]},${0.13 * lift * alpha})`; g.lineWidth = 11 / Math.sqrt(field.z); g.stroke(top);
        g.strokeStyle = `rgba(${GLOW[field.status]},${0.7 * lift * alpha})`; g.lineWidth = 1.6; g.stroke(top);
        g.globalCompositeOperation = 'source-over';
      }
      return raise;
    };

    const drawSatellite = (time: number) => {
      const { W, H } = view, span = satelliteSpan(view), x = flight(time), y = H * 0.1, height = (span * satellite.height) / satellite.width;
      const lens = y + ((satellite.lens - satellite.height / 2) * span) / satellite.width;
      const sincePulse = (time - FIRST_PULSE) % PULSE_EVERY, sending = time >= FIRST_PULSE && time < FIRST_PULSE + PULSES * PULSE_EVERY ? 1 - smooth(sincePulse / 1.2) : 0;
      const gx = (x / W - 0.5) * NEAR_WIDTH * PULSE_DISTANCE, base = project(view, gx, (PULSE_DISTANCE - 1) * DEPTH), half = W * 0.035;
      g.globalAlpha = clamp(time / 1.2) * (0.25 + 0.75 * sending);
      const beam = g.createLinearGradient(0, lens, 0, base.y);
      beam.addColorStop(0, 'rgba(214,246,255,.6)'); beam.addColorStop(1, 'rgba(214,246,255,.04)');
      g.fillStyle = beam; g.fill(tracePath([{ x: x - 3, y: lens }, { x: x + 3, y: lens }, { x: base.x + half, y: base.y }, { x: base.x - half, y: base.y }]));
      g.globalAlpha = clamp(time / 1.2);
      g.drawImage(satellite.image, x - span / 2, y - height / 2, span, height);
      g.globalAlpha = 1;
    };

    const draw = (now: number) => {
      const time = still ? STILL : ((now - began) / 1000) % CYCLE;
      const clearing = clamp((CYCLE - time) / 1.5);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.drawImage(ground, 0, 0, view.W, view.H);
      g.lineJoin = 'round';
      const raised = new Map<Field, number>();
      for (const field of fields) {
        const age = sinceReached(field, pulses, time);
        if (age >= 0 && age < RESULT_FOR) raised.set(field, drawField(field, age, clearing));
      }
      if (view.W >= 1024 && time < FLIGHT) drawSatellite(time);
      for (const field of labels) {
        const reached = time - pulses[0].at - Math.hypot(field.gx - pulses[0].gx, field.gy - pulses[0].gy) / PULSE_SPEED;
        drawLabel(g, view, field, smooth((reached - 0.2) / 0.5) * clearing, raised.get(field) ?? 0);
      }
      if (!still) raf = requestAnimationFrame(draw);
    };

    build();
    let timer = 0;
    const onResize = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { build(); if (still) draw(0); }, 150); };
    const onVisible = () => { cancelAnimationFrame(raf); if (!document.hidden && !still) raf = requestAnimationFrame(draw); };
    window.addEventListener('resize', onResize); document.addEventListener('visibilitychange', onVisible);
    draw(performance.now());
    return () => { cancelAnimationFrame(raf); window.clearTimeout(timer); window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return <div className="fv-cine" aria-hidden><canvas ref={ref} /></div>;
}
