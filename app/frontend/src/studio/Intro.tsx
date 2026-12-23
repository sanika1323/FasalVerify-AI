// The cinematic introduction (route /welcome). It follows the reference storyboard step by step:
//   1 Earth and satellite → 2 The challenge → 3 Declared vs actual → 4 Monsoon clouds and radar → 5 Multiple data sources
//   → 6 The solution → 7 Our six use cases (one animated scene each) → 8 Welcome.
// Everything on screen is artwork: the globe is CesiumJS (with a drawn fallback) and the farmland is procedural
// (studio/farmland.ts). No project data or project images are used, and every scene says it is illustrative.
// Three.js / React Three Fiber / Framer Motion are not installed in this project, so depth comes from CSS 3D and motion
// from CSS animations and a requestAnimationFrame timeline.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuArrowLeft, LuArrowRight, LuChevronsRight, LuCircleCheck, LuCloudSun, LuFileText, LuLayers, LuPause, LuPlay, LuRotateCcw, LuSatellite, LuShieldCheck, LuSprout, LuTriangleAlert, LuChartColumn, LuScanSearch, LuMountain, LuClipboardList, LuRadar } from 'react-icons/lu';
import { cn, navigate } from '../lib/core';
import { Globe } from '../earth/globe';
import { app } from '../lib/app';

/** Shown once per user; replay from /welcome. */
export const introSeen = () => { try { return localStorage.getItem(`fv.intro.v2.${app.get().user?.id}`) === '1'; } catch { return true; } };
const markIntroSeen = () => { try { localStorage.setItem(`fv.intro.v2.${app.get().user?.id}`, '1'); } catch { /* ignore */ } };
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
import { clouds, farmland, ptsPath, type Farm } from './farmland';

// ================================================================================================ timeline
const SCENES = [
  { key: 'world', label: 'Every parcel has a story', ms: 15000 },
  { key: 'challenge', label: 'The challenge', ms: 10000 },
  { key: 'declared', label: 'Declared vs actual', ms: 9500 },
  { key: 'monsoon', label: 'Monsoon challenge', ms: 10500 },
  { key: 'sources', label: 'Multiple data sources', ms: 10000 },
  { key: 'solution', label: 'The solution', ms: 10000 },
  { key: 'uc0', label: 'Crop classification', ms: 9500 },
  { key: 'uc1', label: 'Crop verification', ms: 8000 },
  { key: 'uc2', label: 'Crop health monitoring', ms: 8000 },
  { key: 'uc3', label: 'Insurance evidence', ms: 8500 },
  { key: 'uc4', label: 'Yield estimation', ms: 8000 },
  { key: 'uc5', label: 'Agricultural intelligence', ms: 8500 },
  { key: 'welcome', label: 'Welcome', ms: 0 },
];

export default function Welcome() {
  const [k, setK] = useState(0);
  const [t, setT] = useState(0);
  const [play, setPlay] = useState(true);
  const rm = useMemo(reducedMotion, []);
  const start = useRef(performance.now()); const tRef = useRef(0);
  const scene = SCENES[k];
  const go = useCallback((n: number) => { const x = Math.max(0, Math.min(SCENES.length - 1, n)); setK(x); start.current = performance.now(); tRef.current = 0; setT(0); }, []);
  useEffect(() => {
    if (!play) return;
    start.current = performance.now() - tRef.current;
    let raf = 0;
    const tick = () => {
      const v = performance.now() - start.current; tRef.current = v; setT(v);
      if (scene.ms && v >= scene.ms * (rm ? 1.4 : 1)) { go(k + 1); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [k, play]);
  const finish = () => { markIntroSeen(); navigate('/earth'); };
  useEffect(() => {
    const kd = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(k + 1); if (e.key === 'ArrowLeft') go(k - 1); if (e.key === ' ') { e.preventDefault(); setPlay((p) => !p); } if (e.key === 'Escape') finish(); };
    addEventListener('keydown', kd); return () => removeEventListener('keydown', kd);
  }, [k]);
  // with reduced motion every beat of a scene shows at once
  const at = (ms: number) => rm || t >= ms;
  const farm = useMemo(() => farmland('natural', 1400, 7, 13), []);
  const uc = scene.key.startsWith('uc') ? Number(scene.key.slice(2)) : -1;
  return (
    <div className={cn('st-intro st-story', rm && 'st-rm')} role="dialog" aria-label="FasalVerify AI introduction">
      <div key={uc >= 0 ? 'uc' : scene.key} className="st-scene">
        {scene.key === 'world' && <WorldScene t={t} at={at} onNext={() => go(1)} />}
        {scene.key === 'challenge' && <ChallengeScene farm={farm} t={t} at={at} />}
        {scene.key === 'declared' && <DeclaredScene farm={farm} at={at} />}
        {scene.key === 'monsoon' && <MonsoonScene farm={farm} at={at} />}
        {scene.key === 'sources' && <SourcesScene at={at} />}
        {scene.key === 'solution' && <SolutionScene farm={farm} at={at} />}
        {uc >= 0 && <UseCasesScene active={uc} t={t} at={at} onPick={(i) => go(6 + i)} />}
        {scene.key === 'welcome' && <WelcomeScene farm={farm} at={at} onEnter={finish} />}
      </div>

      {/* chrome */}
      <div className="absolute inset-x-0 top-0 z-30 flex items-center gap-3 px-[3vw] pt-[2.4vh]">
        <Logo />
        <span className="flex-1" />
        {k > 0 && k < SCENES.length - 1 && <span className="hidden rounded-full px-2.5 py-1 text-[11px] text-white/55 ring-1 ring-white/10 md:inline" style={{ background: 'rgba(255,255,255,.06)' }}>Illustrative scene · not real field data</span>}
        <button onClick={() => go(0)} className="st-chrome" aria-label="Replay the experience"><LuRotateCcw className="h-3.5 w-3.5" />Replay</button>
        <button onClick={finish} className="st-chrome">Skip<LuChevronsRight className="h-4 w-4" /></button>
      </div>
      <div className="absolute inset-x-[3vw] bottom-[2.2vh] z-30 flex items-center gap-3">
        <button onClick={() => go(k - 1)} disabled={k === 0} className="st-chrome h-9 w-9 justify-center p-0 disabled:opacity-30" aria-label="Previous scene"><LuArrowLeft className="h-4 w-4" /></button>
        <button onClick={() => setPlay(!play)} className="st-chrome h-9 w-9 justify-center p-0" aria-label={play ? 'Pause' : 'Play'}>{play ? <LuPause className="h-4 w-4" /> : <LuPlay className="h-4 w-4" />}</button>
        <button onClick={() => go(k + 1)} disabled={k === SCENES.length - 1} className="st-chrome h-9 w-9 justify-center p-0 disabled:opacity-30" aria-label="Next scene"><LuArrowRight className="h-4 w-4" /></button>
        <div className="ml-2 flex flex-1 items-center gap-1.5">
          {SCENES.slice(0, -1).map((s, i) => (
            <button key={s.key} onClick={() => go(i)} title={s.label} className="relative h-6" style={{ flex: i >= 6 ? 0.55 : 1 }} aria-label={`Go to ${s.label}`}>
              <span className="st-progress absolute inset-x-0 top-1/2 -translate-y-1/2"><i style={{ transform: `scaleX(${i < k ? 1 : i > k ? 0 : Math.min(1, t / (s.ms || 1))})`, background: i >= 6 ? '#5FD3A6' : undefined }} /></span>
            </button>))}
        </div>
        <span className="hidden w-40 text-right text-[12px] text-white/55 lg:block">{uc >= 0 ? `Use case ${uc + 1} of 6` : scene.label}</span>
      </div>
    </div>
  );
}

// ================================================================================================ shared pieces
const Logo = ({ big }: { big?: boolean }) => (
  <span className={cn('flex items-center gap-2 font-semibold tracking-[.01em] text-white', big ? 'text-[clamp(34px,4.4vw,64px)]' : 'text-[15px]')}>
    <Leaf className={big ? 'h-[1.1em] w-[1.1em]' : 'h-6 w-6'} />FASALVERIFY <span className="text-[#5FD3A6]">AI</span>
  </span>
);
const Leaf = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden><defs><linearGradient id="lf" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#1FA36B" /><stop offset="1" stopColor="#7BE495" /></linearGradient></defs>
    <path d="M5 27C5 13 14 5 28 4c0 14-8 23-22 23z" fill="url(#lf)" /><path d="M7 25C12 18 17 13 24 8" stroke="#0B3D2A" strokeWidth="1.6" fill="none" strokeLinecap="round" /></svg>
);
function Badge({ n, title }: { n: number; title: string }) {
  return <div className="st-rise flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-[#5FD3A6] text-[16px] font-bold text-[#06231A] shadow-[0_0_24px_rgba(95,211,166,.45)]">{n}</span><span className="text-[clamp(18px,1.6vw,24px)] font-semibold text-white">{title}</span></div>;
}
const Rise = ({ show, delay = 0, children, className }: { show: boolean; delay?: number; children: React.ReactNode; className?: string }) =>
  show ? <div className={cn('st-rise', className)} style={{ animationDelay: `${delay}ms` }}>{children}</div> : null;

/** Satellite drawing with an optional scanning beam pointing down-left. */
function Satellite({ className, beam, radar }: { className?: string; beam?: boolean; radar?: boolean }) {
  return (
    <div className={cn('pointer-events-none absolute', className)} aria-hidden>
      {beam && <div className={cn('st-beam', radar && 'st-beam-radar')} />}
      <svg viewBox="0 0 240 120" className="st-sat relative h-full w-full drop-shadow-[0_10px_20px_rgba(0,0,0,.5)]">
        <defs>
          <linearGradient id="pnl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3D6FD6" /><stop offset="1" stopColor="#173A8C" /></linearGradient>
          <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F2D27A" /><stop offset=".5" stopColor="#C2932F" /><stop offset="1" stopColor="#8A6418" /></linearGradient>
        </defs>
        <g transform="rotate(-18 120 60)">
          {[0, 1].map((s) => { const x = s ? 150 : 8; return (
            <g key={s}><rect x={x} y={42} width={82} height={36} rx={2} fill="url(#pnl)" stroke="#C9D6F0" strokeWidth={1.2} />
              {[1, 2, 3, 4, 5].map((i) => <line key={i} x1={x + i * 13.6} y1={42} x2={x + i * 13.6} y2={78} stroke="#9FB8EA" strokeOpacity={0.5} />)}
              <line x1={x} y1={60} x2={x + 82} y2={60} stroke="#9FB8EA" strokeOpacity={0.5} /></g>); })}
          <rect x={90} y={52} width={60} height={16} fill="#A9B3C2" />
          <rect x={100} y={38} width={40} height={44} rx={4} fill="url(#gold)" stroke="#6E520F" />
          <ellipse cx={120} cy={92} rx={14} ry={6} fill="#E6EBF2" stroke="#8C96A6" /><line x1={120} y1={82} x2={120} y2={92} stroke="#8C96A6" strokeWidth={2} />
        </g>
      </svg>
    </div>
  );
}

type CamT = { rx: number; rz: number; s: number; x?: number; y?: number };
/** A tilted farmland plane with a sky behind it. The camera is a CSS transform. */
function Land({ farm, cam, sky = 'day', children, ms = 2600, over, top = 58 }: { farm: Farm; cam: CamT; sky?: 'day' | 'storm' | 'dawn'; children?: React.ReactNode; ms?: number; over?: React.ReactNode; top?: number }) {
  const S = farm.size;
  return (
    <div className={cn('absolute inset-0 overflow-hidden', `st-sky-${sky}`)}>
      <div className="absolute inset-0" style={{ perspective: '1100px', perspectiveOrigin: '50% 18%' }}>
        <div className="absolute left-1/2" style={{ top: `${top}%`, width: S, height: S, marginLeft: -S / 2, marginTop: -S / 2, transformStyle: 'preserve-3d',
          transform: `rotateX(${cam.rx}deg) rotateZ(${cam.rz}deg) scale(${cam.s}) translate3d(${cam.x || 0}px,${cam.y || 0}px,0)`, transition: `transform ${ms}ms cubic-bezier(.45,.05,.25,1)` }}>
          {/* surrounding land so the horizon never shows an edge */}
          <div className="absolute" style={{ inset: -S, backgroundImage: `url(${farm.url})`, backgroundSize: `${S}px ${S}px`, backgroundPosition: `${S}px ${S}px`, filter: 'saturate(.9) brightness(.92)' }} />
          <img src={farm.url} alt="" className="absolute inset-0 h-full w-full" />
          {children}
        </div>
      </div>
      <div className="st-haze absolute inset-0" />
      {over}
    </div>
  );
}
/** Puts a flat (screen-facing) element on a point of the land. */
function Upright({ x, y, cam, children, z = 2, k = 1 }: { x: number; y: number; cam: CamT; children: React.ReactNode; z?: number; k?: number }) {
  return (
    <div className="absolute" style={{ left: x, top: y, transformStyle: 'preserve-3d', transform: `translateZ(${z}px)` }}>
      <div style={{ transform: `rotateZ(${-cam.rz}deg) rotateX(${-cam.rx}deg) scale(${k / cam.s}) translate(-50%,-100%)`, transformOrigin: '0 0', transition: 'transform 2.6s cubic-bezier(.45,.05,.25,1)' }}>{children}</div>
    </div>
  );
}
const Pin = ({ big, color = '#4FD1F0', delay = 0 }: { big?: boolean; color?: string; delay?: number }) => (
  <div className="st-pin relative" style={{ animationDelay: `${delay}ms` }}>
    <svg viewBox="0 0 24 32" className={big ? 'h-16 w-12' : 'h-6 w-[18px]'} style={{ filter: `drop-shadow(0 0 ${big ? 14 : 5}px ${color})` }}><path d="M12 31C12 31 2 18 2 11a10 10 0 0120 0c0 7-10 20-10 20z" fill={color} stroke="#fff" strokeWidth="1.5" /><circle cx="12" cy="11" r="4" fill="#fff" /></svg>
    {big && <span className="st-ring absolute left-1/2 top-full h-10 w-24 -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2" style={{ borderColor: color }} />}
  </div>
);
/** Parcel nearest a point (fraction of the texture). */
const LuDrone = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><rect x="9" y="10" width="6" height="4" rx="1" /><path d="M9 11 5 7M15 11l4-4M9 13l-4 4M15 13l4 4" /><circle cx="5" cy="7" r="2.2" /><circle cx="19" cy="7" r="2.2" /><circle cx="5" cy="17" r="2.2" /><circle cx="19" cy="17" r="2.2" /></svg>
);
const near = (farm: Farm, fx: number, fy: number) => farm.parcels.reduce((b, p) => (Math.hypot(p.cx - fx * farm.size, p.cy - fy * farm.size) < Math.hypot(b.cx - fx * farm.size, b.cy - fy * farm.size) ? p : b), farm.parcels[0]);

// ================================================================================================ 1 · world
function WorldScene({ t, at, onNext }: { t: number; at: (ms: number) => boolean; onNext: () => void }) {
  const el = useRef<HTMLDivElement>(null); const credits = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'cesium' | 'drawn'>('cesium');
  useEffect(() => {
    let g: Globe | null = null; let dead = false; const timers: any[] = [];
    const fail = setTimeout(() => { if (!g) setMode('drawn'); }, 5000);
    Globe.create(el.current!, credits.current!).then((x) => {
      if (dead) { x.viewer.destroy(); return; }
      g = x; (g as any).spin = false; clearTimeout(fail);
      const C = g.C, cam = g.viewer.camera, sc = g.viewer.scene;
      sc.globe.enableLighting = true;
      try { g.viewer.clock.currentTime = C.JulianDate.fromIso8601('2026-12-23T11:30:00Z'); g.viewer.clock.shouldAnimate = false; } catch { /* ignore */ }
      cam.setView({ destination: C.Cartesian3.fromDegrees(35, 10, 2.6e7) });
      const fly = (lon: number, lat: number, h: number, s: number, pitch = -90) => cam.flyTo({ destination: C.Cartesian3.fromDegrees(lon, lat, h), orientation: { heading: 0, pitch: C.Math.toRadians(pitch), roll: 0 }, duration: s, easingFunction: C.EasingFunction.QUADRATIC_IN_OUT });
      timers.push(setTimeout(() => fly(62, 14, 2.3e7, 3.2), 200));          // the Earth turns
      timers.push(setTimeout(() => fly(79, 20, 8.0e6, 3.0), 3600));         // India
      timers.push(setTimeout(() => fly(76.5, 19.2, 1.6e6, 3.0, -82), 7000)); // Maharashtra
      timers.push(setTimeout(() => fly(77.6, 20.3, 9.0e4, 3.0, -55), 10200)); // farmland, oblique
    }).catch(() => { clearTimeout(fail); setMode('drawn'); });
    return () => { dead = true; clearTimeout(fail); timers.forEach(clearTimeout); try { g?.viewer.destroy(); } catch { /* gone */ } };
  }, []);
  const toLand = t > 12600;
  const farm = useMemo(() => farmland('natural', 1400, 7, 13), []);
  return (
    <>
      <div className="absolute inset-0 bg-[#02060C]" />
      <div className="st-stars absolute inset-0" />
      <div ref={el} className="absolute inset-0" style={{ display: mode === 'cesium' ? undefined : 'none', opacity: toLand ? 0 : 1, transition: 'opacity 1.6s' }} />
      <div ref={credits} className="hidden" />
      {mode === 'drawn' && <DrawnGlobe t={t} hide={toLand} />}
      {/* farmland emerges from the satellite view */}
      <div className="absolute inset-0" style={{ opacity: toLand ? 1 : 0, transition: 'opacity 1.8s' }}>
        {t > 11500 && <Land farm={farm} cam={toLand ? { rx: 52, rz: -18, s: 0.85 } : { rx: 0, rz: 0, s: 0.4 }} ms={2600}>
          <svg viewBox={`0 0 ${farm.size} ${farm.size}`} className="absolute inset-0 h-full w-full">{farm.parcels.map((p, i) => <path key={i} d={ptsPath(p.pts)} fill="none" stroke="#B7F5E6" strokeOpacity={0.75} strokeWidth={1.6} className="st-draw" style={{ animationDelay: `${(p.cx / farm.size) * 900}ms` }} />)}</svg>
        </Land>}
      </div>
      <Satellite className="right-[6vw] top-[10vh] h-[16vh] w-[16vh] min-h-[100px] min-w-[100px]" beam={t > 1200 && !toLand} />
      <div className="st-shade-left absolute inset-0" />
      <div className="absolute left-[5vw] top-[22vh] z-10 max-w-[min(640px,80vw)]">
        <Rise show={at(700)}><h1 className="text-[clamp(36px,4.6vw,70px)] text-white">Every parcel<br />has a story.</h1></Rise>
        <Rise show={at(3200)}><h1 className="mt-1 text-[clamp(32px,4.1vw,62px)] text-[#5FD3A6]">But can we verify<br />what's actually growing?</h1></Rise>
        <Rise show={at(6000)}><p className="mt-6 max-w-[520px] text-[clamp(15px,1.2vw,18px)] leading-relaxed text-white/80">Millions of agricultural parcels. Thousands of crop declarations. But verifying ground reality across large agricultural regions remains a major challenge.</p></Rise>
        <Rise show={at(7600)}><button onClick={onNext} className="st-btn mt-7 h-11 rounded-full bg-[#5FD3A6] px-6 text-[14px] font-semibold text-[#06231A] hover:bg-[#7FE3C3]">Explore the Solution<LuArrowRight className="h-4 w-4" /></button></Rise>
      </div>
    </>
  );
}
/** A drawn globe for machines where CesiumJS can't start: NaturalEarth tiles shipped with Cesium, scrolled inside a sphere. */
function DrawnGlobe({ t, hide }: { t: number; hide: boolean }) {
  const [map, setMap] = useState<string | null>(null);
  useEffect(() => {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d')!; let left = 8;
    const done = () => { if (--left === 0) setMap(cv.toDataURL('image/jpeg', 0.9)); };
    for (let x = 0; x < 4; x++) for (let y = 0; y < 2; y++) { const im = new Image(); im.onload = () => { g.drawImage(im, x * 256, (1 - y) * 256, 256, 256); done(); }; im.onerror = done; im.src = `/cesium/Assets/Textures/NaturalEarthII/1/${x}/${y}.jpg`; }
  }, []);
  // longitude under the centre: turn towards India (≈78°E), then zoom in
  const p = Math.min(1, t / 6000), lon = -20 + p * 98, zoom = t < 6000 ? 1 : 1 + Math.min(1, (t - 6000) / 6000) * 5;
  return (
    <div className="absolute inset-0 grid place-items-center" style={{ opacity: hide ? 0 : 1, transition: 'opacity 1.6s' }}>
      <div className="st-globe" style={{ transform: `scale(${zoom})`, transformOrigin: '50% 39%', transition: 'transform .3s linear' }}>
        {map && <div className="absolute inset-0 rounded-full" style={{ backgroundImage: `url(${map})`, backgroundSize: '200% 100%', backgroundPositionX: `${((lon + 180) / 180 - 0.5) * 100}%`, backgroundPositionY: '50%' }} />}
        <div className="st-globe-shade absolute inset-0 rounded-full" />
      </div>
    </div>
  );
}

// ================================================================================================ 2 · the challenge
function ChallengeScene({ farm, t, at }: { farm: Farm; t: number; at: (ms: number) => boolean }) {
  const focus = useMemo(() => near(farm, 0.55, 0.5), [farm]);
  const fx = -(focus.cx - farm.size / 2), fy = -(focus.cy - farm.size / 2);
  const cam = t < 400 ? { rx: 30, rz: -8, s: 4.2, x: fx, y: fy } : t < 3800 ? { rx: 45, rz: -14, s: 2.2, x: fx * 0.6, y: fy * 0.6 } : { rx: 57, rz: -22, s: 0.72, x: 0, y: 0 };
  const pins = useMemo(() => farm.parcels.filter((_, i) => i % 5 === 2), [farm]);
  const n = Math.round(Math.min(1, Math.max(0, (t - 4000) / 3200)) * 1200);
  return (
    <>
      <Land farm={farm} cam={cam} ms={t < 400 ? 10 : 3200}>
        <svg viewBox={`0 0 ${farm.size} ${farm.size}`} className="absolute inset-0 h-full w-full">
          {farm.parcels.map((p, i) => <path key={i} d={ptsPath(p.pts)} fill={p === focus ? 'rgba(79,209,240,.18)' : 'none'} stroke={p === focus ? '#7FE8FF' : '#D9FFF4'} strokeOpacity={p === focus ? 1 : at(2200) ? 0.45 : 0} strokeWidth={p === focus ? 4 : 1.4} style={{ transition: `stroke-opacity .8s ease ${(i % 17) * 40}ms` }} />)}
        </svg>
        <Upright x={focus.cx} y={focus.cy} cam={cam} z={4}><Pin big /></Upright>
        {at(4200) && pins.map((p, i) => <Upright key={i} x={p.cx} y={p.cy} cam={cam}><Pin delay={i * 22} /></Upright>)}
      </Land>
      <div className="st-shade-left absolute inset-0" />
      <div className="absolute left-[5vw] top-[16vh] z-10 max-w-[min(460px,80vw)]">
        <Badge n={1} title="The Challenge" />
        <Rise show={at(600)} className="mt-6"><p className="text-[clamp(22px,2.3vw,34px)] font-medium leading-snug text-white">Verifying thousands of <span className="text-[#5FD3A6]">agricultural parcels</span> manually is time-consuming and difficult to scale.</p></Rise>
        <Rise show={at(5200)} className="mt-6"><p className="text-[15px] text-white/65">One parcel is easy to visit. A whole region is not: every marker is a field an officer would need to inspect.</p></Rise>
      </div>
      {at(4000) && <div className="st-pop st-glass-dark absolute right-[4vw] top-[12vh] z-10 flex items-center gap-3 rounded-2xl px-5 py-4">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#5FD3A6]/20 text-[#7FE3C3]"><LuClipboardList className="h-6 w-6" /></span>
        <div><div className="text-[30px] font-semibold leading-none tracking-[-0.03em] text-white">{n.toLocaleString('en-IN')}{n >= 1200 ? '+' : ''}</div><div className="mt-1 text-[12.5px] text-white/65">Parcels <span className="text-white/40">· illustrative</span></div></div>
      </div>}
    </>
  );
}

// ================================================================================================ 3 · declared vs actual
function DeclaredScene({ farm, at }: { farm: Farm; at: (ms: number) => boolean }) {
  const p = useMemo(() => { const area = (q: any) => Math.abs(q.pts.reduce((a: number, c: number[], i: number) => { const d = q.pts[(i + 1) % q.pts.length]; return a + c[0] * d[1] - d[0] * c[1]; }, 0)) / 2;
    return farm.parcels.filter((q) => Math.hypot(q.cx - farm.size / 2, q.cy - farm.size / 2) < farm.size * 0.2).sort((a, b) => area(b) - area(a))[0] || near(farm, 0.5, 0.5); }, [farm]);
  const cam = { rx: 54, rz: -20, s: 2.1, x: -(p.cx - farm.size / 2), y: -(p.cy - farm.size / 2) };
  const swap = at(3800);
  const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return (
    <>
      <Land farm={farm} cam={cam}>
        <svg viewBox={`0 0 ${farm.size} ${farm.size}`} className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <pattern id="cotton" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="9" height="9" fill="#4E8F36" /><line x1="0" y1="4" x2="9" y2="4" stroke="#2F6A22" strokeWidth="2" /><circle cx="4" cy="2" r="1.2" fill="#F4F1E6" /></pattern>
            <pattern id="gram" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="8" height="8" fill="#7B5BB5" /><line x1="0" y1="4" x2="8" y2="4" stroke="#5A3F8E" strokeWidth="2" /><circle cx="2" cy="2" r="1.3" fill="#C9A8F2" /><circle cx="6" cy="6" r="1" fill="#E3CCFF" /></pattern>
            <clipPath id="pc"><path d={ptsPath(p.pts)} /></clipPath>
          </defs>
          <g clipPath="url(#pc)">
            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="url(#cotton)" />
            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="url(#gram)" style={{ clipPath: swap ? 'inset(0 0 0 0)' : 'inset(0 0 0 100%)', transition: 'clip-path 2.4s cubic-bezier(.45,.05,.25,1)' }} />
          </g>
          <path d={ptsPath(p.pts)} fill="none" stroke="#FFB547" strokeWidth={4} className={cn(at(1200) && 'st-warnglow')} style={{ opacity: at(1200) ? 1 : 0, transition: 'opacity .8s' }} />
        </svg>
        {at(1600) && <Upright x={p.cx} y={p.cy} cam={cam} z={6} k={1.8}>
          <div className="flex flex-col items-center">
            <div className="st-pop st-glass-dark flex items-center gap-3 rounded-xl px-4 py-3 ring-1 ring-[#FFB547]/50">
              <LuTriangleAlert className="h-7 w-7 shrink-0 text-[#FFB547]" />
              <div className="whitespace-nowrap text-[15px] leading-tight text-white"><div>Declared: <b>Cotton</b></div><div className={cn('transition-opacity duration-700', swap ? 'opacity-100' : 'opacity-0')}>Actual: <b className="text-[#D2B6FF]">Gram ?</b></div></div>
            </div>
            <div className="h-16 w-px bg-white/70" /><div className="h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_10px_#fff]" />
          </div>
        </Upright>}
      </Land>
      <div className="st-shade-left absolute inset-0" />
      <div className="absolute left-[5vw] top-[16vh] z-10 max-w-[min(440px,80vw)]">
        <Badge n={2} title="Declared vs Actual" />
        <Rise show={at(500)} className="mt-6"><p className="text-[clamp(22px,2.3vw,34px)] font-medium leading-snug text-white">Is the crop declared in the records actually growing in the field?</p></Rise>
        <Rise show={at(4600)} className="mt-6"><div className="flex flex-wrap gap-3 text-[13px]"><span className="flex items-center gap-2 rounded-full px-3 py-1.5 text-white ring-1 ring-white/20"><i className="h-3 w-3 rounded-sm bg-[#4E8F36]" />Declared in the crop survey</span><span className="flex items-center gap-2 rounded-full px-3 py-1.5 text-white ring-1 ring-white/20"><i className="h-3 w-3 rounded-sm bg-[#7B5BB5]" />Observed by satellite</span></div></Rise>
      </div>
    </>
  );
}

// ================================================================================================ 4 · monsoon
function MonsoonScene({ farm, at }: { farm: Farm; at: (ms: number) => boolean }) {
  const radar = at(4600);
  const cam = radar ? { rx: 56, rz: -16, s: 0.95 } : { rx: 48, rz: -10, s: 1.05 };
  return (
    <>
      <Land farm={farm} cam={cam} sky="storm" over={<>
        <div className="absolute inset-0" style={{ opacity: at(500) ? (radar ? 0.72 : 1) : 0, transition: 'opacity 2.4s' }}>
          <div className="st-cloudlayer absolute inset-x-0 top-[18%] h-[70%]" style={{ backgroundImage: `url(${clouds()})` }} />
          <div className="st-cloudlayer st-cloudlayer-2 absolute inset-x-0 top-[34%] h-[70%]" style={{ backgroundImage: `url(${clouds()})` }} />
        </div>
        <Satellite className="right-[5vw] top-[7vh] h-[17vh] w-[17vh] min-h-[100px] min-w-[100px]" beam={radar} radar />
      </>}>
        {radar && <div className="st-radar-grid absolute inset-0" />}
        <svg viewBox={`0 0 ${farm.size} ${farm.size}`} className="absolute inset-0 h-full w-full">
          {farm.parcels.map((p, i) => <path key={i} d={ptsPath(p.pts)} fill={radar ? 'rgba(60,220,255,.10)' : 'none'} stroke="#62E6FF" strokeWidth={1.8} strokeOpacity={radar ? 0.9 : 0} style={{ transition: `stroke-opacity .5s ease ${(1 - p.cy / farm.size) * 1800}ms, fill .5s ease ${(1 - p.cy / farm.size) * 1800}ms` }} />)}
        </svg>
      </Land>
      <div className="st-shade-left absolute inset-0" />
      <div className="absolute left-[5vw] top-[16vh] z-10 max-w-[min(440px,80vw)]">
        <Badge n={3} title="Monsoon Challenge" />
        <Rise show={at(500)} className="mt-6"><p className="text-[clamp(22px,2.3vw,34px)] font-medium leading-snug text-white">Cloud cover can limit optical satellite observations during critical agricultural periods.</p></Rise>
      </div>
      {at(5600) && <div className="st-pop st-glass-dark absolute right-[5vw] top-[34vh] z-10 rounded-2xl px-5 py-4">
        <div className="flex items-center gap-2 text-[16px] font-semibold text-white"><LuRadar className="h-5 w-5 text-[#62E6FF]" />Sentinel-1 (Radar)</div>
        <div className="mt-2 flex items-center gap-2 text-[14px] text-[#A8F0D2]"><LuCircleCheck className="h-5 w-5 text-[#5FD3A6]" />Works through clouds</div>
      </div>}
    </>
  );
}

// ================================================================================================ 5 · multiple data sources
const SOURCES = [
  { label: 'Satellite Imagery', icon: LuSatellite, mode: 'lush' as const },
  { label: 'Weather Data', icon: LuCloudSun, mode: 'weather' as const },
  { label: 'Soil Information', icon: LuMountain, mode: 'soil' as const },
  { label: 'Parcel Records', icon: LuFileText, mode: 'records' as const },
  { label: 'Field Evidence', icon: LuScanSearch, mode: 'evidence' as const },
];
function SourcesScene({ at }: { at: (ms: number) => boolean }) {
  const tex = useMemo(() => SOURCES.map((s, i) => farmland(s.mode, 700, 11 + i, 9)), []);
  const merged = at(6200);
  return (
    <>
      <div className="st-sky-night absolute inset-0" />
      <div className="absolute inset-0" style={{ perspective: '1400px' }}>
        <div className="absolute left-[54%] top-[54%] h-[min(44vh,40vw)] w-[min(44vh,40vw)]" style={{ transformStyle: 'preserve-3d', transform: 'translate(-50%,-50%) rotateX(60deg) rotateZ(-38deg)' }}>
          {merged && <div className="st-unify absolute -inset-[8%] rounded-xl" />}
          {SOURCES.map((s, i) => {
            const shown = at(600 + i * 900);
            const z = merged ? i * 16 : i * 72;
            return <div key={s.label} className="st-plane absolute inset-0 rounded-md" style={{ backgroundImage: `url(${tex[i].url})`, transform: `translateZ(${shown ? z : z + 260}px)`, opacity: shown ? (i === 0 ? 1 : merged ? 0.62 : 0.84) : 0, transition: 'transform 1.4s cubic-bezier(.45,.05,.25,1), opacity 1s' }} />;
          })}
        </div>
      </div>
      <div className="st-shade-left absolute inset-0" />
      <div className="absolute left-[5vw] top-[16vh] z-10 max-w-[min(420px,80vw)]">
        <Badge n={4} title="Multiple Data Sources" />
        <Rise show={at(400)} className="mt-6"><p className="text-[clamp(22px,2.3vw,34px)] font-medium leading-snug text-white">Agricultural decisions require multiple sources of information, but those sources are often disconnected.</p></Rise>
        <Rise show={at(6600)} className="mt-6"><span className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[14px] text-[#A8F0D2] ring-1 ring-[#5FD3A6]/40" style={{ background: 'rgba(95,211,166,.12)' }}><LuLayers className="h-4 w-4" />Brought together, parcel by parcel</span></Rise>
      </div>
      <div className="st-glass-dark absolute right-[4vw] top-1/2 z-10 -translate-y-1/2 space-y-1 rounded-2xl p-3">
        {SOURCES.map((s, i) => (
          <div key={s.label} className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all duration-700', at(600 + i * 900) ? 'opacity-100' : 'translate-x-4 opacity-0')} style={{ background: at(600 + i * 900) && !at(1500 + i * 900) ? 'rgba(95,211,166,.16)' : undefined }}>
            <s.icon className="h-5 w-5 text-[#7FE3C3]" /><span className="text-[14px] text-white">{s.label}</span>
          </div>))}
      </div>
    </>
  );
}

// ================================================================================================ 6 · the solution
function SolutionScene({ farm, at }: { farm: Farm; at: (ms: number) => boolean }) {
  const checks = ['Classify', 'Verify', 'Estimate', 'Analyse'];
  return (
    <>
      <div className="st-sky-night absolute inset-0" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {[...Array(9)].map((_, i) => <line key={i} x1={`${(i * 12) % 100}%`} y1={i % 2 ? '0%' : '100%'} x2="66%" y2="62%" stroke="#5FD3A6" strokeOpacity={0.3} strokeWidth={1.2} strokeDasharray="5 9" className="st-stream" style={{ animationDelay: `${i * 120}ms` }} />)}
      </svg>
      <div className="absolute left-[5vw] top-[16vh] z-10 max-w-[min(760px,56vw)]">
        <Badge n={5} title="The Solution" />
        <Rise show={at(800)} className="mt-[6vh]"><Logo big /></Rise>
        <Rise show={at(1800)} className="mt-4"><p className="text-[clamp(14px,1.25vw,18px)] font-medium text-white/90">Satellite Intelligence · Crop Verification · Yield Estimation · Trustworthy AI</p></Rise>
        <Rise show={at(2800)} className="mt-3"><p className="text-[clamp(16px,1.4vw,20px)] italic text-white/75">Where Satellite Intelligence Meets Ground Reality.</p></Rise>
      </div>
      {/* hologram screen on its pedestal */}
      <div className="absolute right-[17vw] top-[52%] z-10 hidden -translate-y-1/2 lg:block" style={{ perspective: '1000px' }}>
        <div className={cn('st-holo relative flex gap-3 rounded-2xl p-3 transition-all duration-1000', at(1400) ? 'opacity-100' : 'translate-y-6 opacity-0')} style={{ transform: 'rotateY(-14deg)' }}>
          <div className="relative h-[24vh] w-[12vw] min-w-[130px] overflow-hidden rounded-lg bg-[#16351F]"><Plant /></div>
          <div className="relative h-[24vh] w-[10vw] min-w-[110px] overflow-hidden rounded-lg">
            <img src={farm.url} alt="" className="h-full w-full object-cover" style={{ transform: 'scale(2.2)' }} />
            <div className="st-scan absolute inset-x-0 h-1/4" />
          </div>
        </div>
        <div className="mx-auto -mt-1 h-12 w-[118%] -translate-x-[8%]"><div className="st-pedestal h-full w-full rounded-[50%]" /></div>
      </div>
      <div className="st-glass-dark absolute right-[4vw] top-1/2 z-10 -translate-y-1/2 space-y-3 rounded-2xl px-5 py-5">
        {checks.map((c, i) => (
          <div key={c} className={cn('flex items-center gap-3 transition-all duration-500', at(3600 + i * 700) ? 'opacity-100' : 'opacity-25')}>
            <LuCircleCheck className={cn('h-6 w-6', at(3600 + i * 700) ? 'st-pop text-[#5FD3A6]' : 'text-white/40')} /><span className="text-[16px] font-medium text-white">{c}</span>
          </div>))}
      </div>
    </>
  );
}
const Plant = () => (
  <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden>
    <defs><radialGradient id="bk" cx=".5" cy=".3" r=".8"><stop offset="0" stopColor="#3C7A3A" /><stop offset="1" stopColor="#0E2A14" /></radialGradient><linearGradient id="lv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9BE36B" /><stop offset="1" stopColor="#2F8A2E" /></linearGradient></defs>
    <rect width="120" height="160" fill="url(#bk)" />
    <path d="M60 160 C60 120 58 90 62 60" stroke="#3E7A2A" strokeWidth="4" fill="none" />
    {[[62, 60, -40], [60, 85, 35], [59, 108, -30], [61, 72, 60], [60, 125, 40]].map(([x, y, a], i) => (
      <path key={i} d="M0 0 C10 -18 34 -22 46 -4 C30 4 12 6 0 0z" fill="url(#lv)" stroke="#226B22" strokeWidth=".8" transform={`translate(${x} ${y}) rotate(${a}) scale(${i % 2 ? -0.9 : 1} 1)`} />))}
  </svg>
);

// ================================================================================================ 7 · use cases
type UC = { title: string; sub: string; icon: any; mode: 'blue' | 'natural' | 'heat' | 'lush'; status: 'In the app' | 'Partly in the app' | 'Planned'; problem: string; does: string; outcome: string };
const UCS: UC[] = [
  { title: 'Crop Classification', sub: 'Identify what is growing across parcels.', icon: LuSprout, mode: 'blue', status: 'In the app',
    problem: 'Nobody knows what is growing on every parcel of a district.', does: 'Identify what is growing across agricultural parcels using satellite intelligence and machine learning.', outcome: 'Crop classification with model prediction and confidence-related information.' },
  { title: 'Crop Verification', sub: 'Match declared crop with satellite data.', icon: LuCircleCheck, mode: 'natural', status: 'In the app',
    problem: 'Crop survey declarations cannot all be checked in the field.', does: 'Compare declared crop information with satellite-based crop predictions to identify potential discrepancies.', outcome: 'Evidence-backed verification support for agricultural officers.' },
  { title: 'Crop Health Monitoring', sub: 'Detect stress and monitor vegetation.', icon: LuSprout, mode: 'heat', status: 'In the app',
    problem: 'Weak or stressed fields are found too late.', does: 'Monitor vegetation conditions and identify parcels that may require further investigation.', outcome: 'Crop health indicators and potential stress alerts. Comparison over time needs more than one date.' },
  { title: 'Insurance Evidence', sub: 'Support claim assessment with satellite evidence.', icon: LuShieldCheck, mode: 'lush', status: 'Partly in the app',
    problem: 'Claim assessment needs evidence from before and after an event.', does: 'Bring satellite observations and geospatial evidence together to support agricultural insurance assessment.', outcome: 'Supporting evidence for human review. It never approves or rejects a claim, or proves the cause of damage.' },
  { title: 'Yield Estimation', sub: 'Estimate production with confidence.', icon: LuChartColumn, mode: 'heat', status: 'Planned',
    problem: 'Regional yield is known only after crop-cutting experiments.', does: 'Combine agricultural information and validated yield models to support regional yield assessment.', outcome: 'Yield estimates with uncertainty and validation information, once a yield model has been validated.' },
  { title: 'Agricultural Intelligence', sub: 'Get unified insights for smarter decisions.', icon: LuDrone, mode: 'natural', status: 'In the app',
    problem: 'Information is scattered across departments and files.', does: 'Transform fragmented agricultural information into a unified geospatial intelligence environment.', outcome: 'Centralized agricultural insights and decision-support reports.' },
];
function UseCasesScene({ active, t, at, onPick }: { active: number; t: number; at: (ms: number) => boolean; onPick: (i: number) => void }) {
  const u = UCS[active];
  const tex = useMemo(() => ({ blue: farmland('blue', 600, 21, 8), natural: farmland('natural', 600, 22, 8), heat: farmland('heat', 600, 23, 8), lush: farmland('lush', 600, 24, 8) }), []);
  return (
    <>
      <div className="st-sky-night absolute inset-0" />
      <div className="absolute inset-x-[4vw] top-[9vh] z-10 flex items-center gap-3"><Badge n={6} title="Our Use Cases" /></div>
      {/* the active use case, large */}
      <div key={active} className="absolute inset-x-[4vw] bottom-[31vh] top-[17vh] z-10 grid grid-cols-1 items-center gap-[3vw] md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="max-w-[560px]">
          <Rise show><div className="flex items-center gap-2 text-[12.5px] font-semibold tracking-[.2em] text-[#5FD3A6]">USE CASE {active + 1} / 6
            <span className={cn('rounded px-1.5 py-px text-[11px] tracking-normal', u.status === 'Planned' ? 'bg-[#FFB547] text-[#2A1C00]' : u.status === 'Partly in the app' ? 'bg-white/15 text-white' : 'text-[#A8F0D2] ring-1 ring-[#5FD3A6]/50')}>{u.status}</span></div></Rise>
          <Rise show delay={120}><h2 className="mt-2 text-[clamp(28px,3vw,44px)] text-white">{u.title}</h2></Rise>
          <div className="mt-4 space-y-2.5">
            {[['The problem', u.problem], ['What FasalVerify AI does', u.does], ['What you receive', u.outcome]].map(([h, b], i) => (
              <Rise key={h} show={at(500 + i * 900)}><div className="rounded-xl px-4 py-2.5 ring-1" style={{ background: i === 2 ? 'rgba(95,211,166,.1)' : 'rgba(255,255,255,.04)', ['--tw-ring-color' as any]: i === 2 ? 'rgba(95,211,166,.35)' : 'rgba(255,255,255,.1)' }}>
                <div className={cn('text-[11px] font-semibold uppercase tracking-[.14em]', i === 2 ? 'text-[#5FD3A6]' : 'text-white/50')}>{h}</div>
                <div className="mt-0.5 text-[clamp(13.5px,1.1vw,16px)] leading-snug text-white">{b}</div></div></Rise>))}
          </div>
        </div>
        <div className="relative hidden h-full md:block"><BigBlock i={active} tex={tex} t={t} at={at} /></div>
      </div>
      {/* the six tiles */}
      <div className="absolute inset-x-[4vw] bottom-[9vh] z-10 grid grid-cols-3 gap-3 lg:grid-cols-6">
        {UCS.map((x, i) => (
          <button key={x.title} onClick={() => onPick(i)} className={cn('st-tile relative overflow-hidden rounded-2xl px-3 pb-2 pt-3 text-center transition-all duration-500', i === active && 'st-tile-on')}>
            <x.icon className="mx-auto h-5 w-5 text-[#5FD3A6]" />
            <div className="mt-1 text-[13px] font-semibold text-white">{x.title}</div>
            <div className="mx-auto mt-0.5 hidden max-w-[170px] text-[11px] leading-snug text-white/60 xl:block">{x.sub}</div>
            <div className="mx-auto mt-1 h-[8vh] max-h-[70px] w-full"><MiniBlock tex={tex[x.mode].url} badge={i} /></div>
          </button>))}
      </div>
    </>
  );
}
/** A small isometric block of farmland, like the storyboard tiles. */
function MiniBlock({ tex, badge }: { tex: string; badge: number }) {
  const B = [null, <LuCircleCheck key="c" className="h-6 w-6 rounded-full bg-[#1FA36B] text-white" />, null, <LuShieldCheck key="s" className="h-7 w-7 text-[#6FC3FF]" />, <LuChartColumn key="b" className="h-7 w-7 text-[#6FC3FF]" />, <LuDrone key="d" className="h-6 w-6 text-[#BFEFFF]" />][badge];
  return (
    <div className="relative h-full w-full" style={{ perspective: '400px' }}>
      <div className="absolute left-1/2 top-1/2 h-[64px] w-[64px]" style={{ transformStyle: 'preserve-3d', transform: 'translate(-50%,-58%) rotateX(58deg) rotateZ(-42deg)' }}>
        <Cube tex={tex} depth={12} />
      </div>
      {B && <span className="absolute right-[18%] top-[2px]">{B}</span>}
    </div>
  );
}
function Cube({ tex, depth, children }: { tex: string; depth: number; children?: React.ReactNode }) {
  return (<>
    <div className="absolute inset-0" style={{ transform: `translateZ(${-depth}px)`, background: '#2A1B0E', boxShadow: '0 30px 40px rgba(0,0,0,.5)' }} />
    <div className="absolute inset-x-0 bottom-0" style={{ height: depth, transformOrigin: 'bottom', transform: 'rotateX(90deg)', background: 'linear-gradient(#6B4A2B,#3B2716)' }} />
    <div className="absolute inset-y-0 right-0" style={{ width: depth, transformOrigin: 'right', transform: 'rotateY(-90deg)', background: 'linear-gradient(90deg,#2E1E10,#5A3D22)' }} />
    <div className="absolute inset-0 rounded-[2px]" style={{ backgroundImage: `url(${tex})`, backgroundSize: 'cover', transformStyle: 'preserve-3d', boxShadow: '0 0 0 1px rgba(255,255,255,.25)' }}>{children}</div>
  </>);
}
/** The active use case as a large animated block. */
function BigBlock({ i, tex, t, at }: { i: number; tex: Record<string, Farm>; t: number; at: (ms: number) => boolean }) {
  const D = 'min(40vh, 28vw)';
  const lay = ['NDVI', 'NDWI', 'NDRE', 'NDMI', 'BSI', 'VV', 'VH'];
  const base = i === 0 ? (at(5200) ? tex.blue.url : tex.natural.url) : i === 2 ? (at(1800) ? tex.heat.url : tex.lush.url) : i === 4 ? tex.lush.url : tex.natural.url;
  const p = (i === 2 ? tex.heat : tex.natural).parcels;
  const pick = (k: number) => p[Math.floor((k * 0.37 + 0.31) * p.length) % p.length];
  const weak = (c: string) => c === '#C8341F' || c === '#E2622A';
  return (
    <div className="absolute inset-0" style={{ perspective: '1100px' }}>
      <div className="absolute left-1/2 top-1/2" style={{ width: D, height: D, transformStyle: 'preserve-3d', transform: `translate(-50%,-46%) rotateX(58deg) rotateZ(${-40 + Math.sin(t / 2600) * 3}deg)` }}>
        <Cube tex={base} depth={26}>
          <svg viewBox="0 0 600 600" className="absolute inset-0 h-full w-full">
            {p.map((q, k) => {
              let fill = 'none', stroke = 'rgba(255,255,255,.55)', sw = 1.4, cls = '';
              if (i === 0 && !at(1000 + k * 6)) stroke = 'transparent';
              if (i === 1 && k === 13) { fill = at(2600) ? 'rgba(31,163,107,.75)' : 'rgba(255,255,255,.15)'; stroke = '#7BE4B0'; sw = 7; cls = 'st-glowpath'; }
              if (i === 1 && k === 31) { fill = at(4200) ? 'rgba(200,67,79,.8)' : at(3400) ? 'rgba(255,255,255,.15)' : 'none'; stroke = at(3400) ? '#FF8A8A' : stroke; sw = at(3400) ? 7 : sw; cls = at(3400) ? 'st-glowpath' : ''; }
              if (i === 2 && at(3000) && weak(q.color)) { stroke = '#FFE08A'; sw = 3.5; cls = 'st-pulse-stroke'; }
              if (i === 3 && at(3600) && q.cy > 300 && q.cx < 320) fill = 'rgba(60,140,230,.6)';
              if (i === 5 && at(1600)) fill = ['rgba(47,111,208,.45)', 'rgba(232,131,58,.45)', 'rgba(142,92,199,.45)', 'rgba(63,165,91,.45)'][k % 4];
              return <path key={k} d={ptsPath(q.pts)} fill={fill} stroke={stroke} strokeWidth={sw} className={cls} style={{ transition: 'fill .8s, stroke .4s' }} />;
            })}
          </svg>
          {/* use case 1: index layers float up over the block */}
          {i === 0 && lay.map((n, k) => { const on = at(1800 + k * 420) && !at(5200); return (
            <div key={n} className="absolute inset-0 rounded-[3px] p-2" style={{ transform: `translateZ(${on ? 40 + k * 22 : 0}px)`, opacity: on ? 0.55 : 0, transition: 'all .7s', background: ['#2E8B57', '#2A6CC4', '#7AA83A', '#3BA3B5', '#B9874B', '#6C7A8C', '#8090A8'][k] }}>
              <span className="rounded bg-black/40 px-1.5 text-[11px] font-semibold text-white">{n}</span></div>); })}
          {/* use case 5: estimate bars rise from parcels */}
          {i === 4 && [0, 1, 2, 3, 4, 5].map((k) => { const q = pick(k); const h = 40 + ((k * 47) % 80); return (
            <div key={k} className="absolute" style={{ left: `${(q.cx / 600) * 100}%`, top: `${(q.cy / 600) * 100}%`, transformStyle: 'preserve-3d' }}>
              <div className="absolute left-0 top-0 w-3.5" style={{ height: h, transformOrigin: 'top', transform: `rotateX(90deg) scaleY(${at(1200 + k * 250) ? 1 : 0.01})`, background: 'linear-gradient(0deg,#2A6CC4,#9FE6FF)', transition: 'transform .9s cubic-bezier(.2,.8,.2,1)', boxShadow: '0 0 12px rgba(111,195,255,.6)' }} />
            </div>); })}
        </Cube>
      </div>
      {/* screen-space callouts */}
      {i === 0 && at(5600) && <div className="absolute inset-0">{['Cotton', 'Tur', 'Soybean', 'Gram'].map((c, k) => <span key={c} className="st-pop st-glass-dark absolute rounded-lg px-2.5 py-1 text-[12.5px] text-white" style={{ left: `${26 + k * 15}%`, top: `${28 + ((k * 23) % 34)}%`, animationDelay: `${k * 180}ms` }}>{c}<span className="ml-1.5 text-white/55">{[0.86, 0.74, 0.69, 0.81][k].toFixed(2)}</span></span>)}<span className="absolute bottom-[2%] left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] text-white/50">Labels and vote shares are illustrative</span></div>}
      {i === 1 && at(1200) && <div className="absolute right-0 top-[4%] space-y-2">
        <div className="st-pop st-glass-dark rounded-xl px-3.5 py-2.5 text-[13px] text-white"><div className="text-white/55">Declared · Predicted</div><div className="font-semibold">Cotton · Cotton</div>{at(2600) && <div className="st-pop mt-1 flex items-center gap-1.5 text-[#7BE4B0]"><LuCircleCheck className="h-4 w-4" />Consistent</div>}</div>
        {at(3400) && <div className="st-pop st-glass-dark rounded-xl px-3.5 py-2.5 text-[13px] text-white"><div className="text-white/55">Declared · Predicted</div><div className="font-semibold">Soybean · Tur</div>{at(4200) && <div className="st-pop mt-1 flex items-center gap-1.5 text-[#FF9A9A]"><LuTriangleAlert className="h-4 w-4" />Potential discrepancy · officer review</div>}</div>}
      </div>}
      {i === 2 && at(1800) && <div className="st-pop st-glass-dark absolute right-0 top-[4%] rounded-xl px-3.5 py-2.5 text-[12.5px] text-white"><div className="font-semibold">NDVI</div><div className="mt-1 h-2 w-36 rounded" style={{ background: 'linear-gradient(90deg,#C8341F,#F0A030,#F4D44A,#A9CF48,#2E9443)' }} /><div className="mt-1 flex justify-between text-white/55"><span>weak</span><span>vigorous</span></div>{at(3000) && <div className="st-pop mt-2 text-[#FFE08A]">Weaker parcels highlighted</div>}</div>}
      {i === 3 && <div className="absolute inset-x-[6%] bottom-0"><div className="st-glass-dark rounded-xl px-4 py-3 text-[12.5px] text-white">
        <div className="flex items-center gap-2"><span className={cn('rounded-full px-2 py-0.5', at(800) ? 'bg-[#5FD3A6] text-[#06231A]' : 'ring-1 ring-white/30')}>Before · date 1</span><span className="h-px flex-1 bg-white/30" /><span className={cn('rounded-full px-2 py-0.5', at(3600) ? 'bg-[#6FC3FF] text-[#06231A]' : 'ring-1 ring-white/30')}>After · date 2</span></div>
        <div className="mt-2 text-white/60">{at(3600) ? 'Possible inundation shown in blue (illustrative). A reviewer decides.' : 'Observation timeline'}</div></div></div>}
      {i === 3 && at(4600) && <LuShieldCheck className="st-pop absolute right-[8%] top-[6%] h-14 w-14 text-[#6FC3FF] drop-shadow-[0_0_14px_rgba(111,195,255,.6)]" />}
      {i === 4 && at(3000) && <div className="st-pop st-glass-dark absolute right-0 top-[4%] rounded-xl px-3.5 py-2.5 text-[12.5px] text-white"><div className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-[#6FC3FF]" />Estimate ± uncertainty</div><div className="mt-1 flex items-center gap-2 text-white/60"><i className="h-2.5 w-2.5 rounded-sm ring-1 ring-white/50" />Measured yield: from crop-cutting data</div><div className="mt-2 text-[#FFD08A]">Planned · illustrative bars, not production</div></div>}
      {i === 5 && at(2400) && <div className="absolute right-0 top-[4%] grid grid-cols-2 gap-2">{[['Crops', 'by parcel'], ['Verification', 'flags for review'], ['Health', 'vigour signals'], ['Weather', 'context']].map(([a, b], k) => <div key={a} className="st-pop st-glass-dark rounded-xl px-3 py-2 text-[12px] text-white" style={{ animationDelay: `${k * 200}ms` }}><div className="font-semibold">{a}</div><div className="text-white/55">{b}</div></div>)}</div>}
      {i === 5 && <LuDrone className="st-drone absolute left-[34%] top-[8%] h-9 w-9 text-[#BFEFFF] drop-shadow-[0_0_12px_rgba(191,239,255,.7)]" />}
    </div>
  );
}

// ================================================================================================ 8 · welcome
function WelcomeScene({ farm, at, onEnter }: { farm: Farm; at: (ms: number) => boolean; onEnter: () => void }) {
  return (
    <>
      <Land farm={farm} cam={{ rx: 76, rz: -6, s: 1.1 }} sky="dawn" ms={10} top={112} />
      <div className="st-sun absolute left-1/2 top-[24%] h-[34vh] w-[70vw] -translate-x-1/2" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(70% 55% at 50% 46%, rgba(4,16,24,.6), rgba(4,16,24,.1) 75%)' }} />
      <div className="absolute inset-0 grid place-items-center px-8 text-center">
        <div>
          <Rise show={at(200)}><p className="text-[clamp(17px,1.8vw,24px)] font-medium text-[#A8F0D2]">From satellite observations to<br />evidence-backed agricultural decisions.</p></Rise>
          <Rise show={at(1400)} className="mt-5"><h1 className="text-[clamp(40px,5.4vw,80px)] text-white">Welcome to<br />FASALVERIFY <span className="text-[#5FD3A6]">AI</span></h1></Rise>
          <Rise show={at(2400)} className="mt-9"><button onClick={onEnter} className="st-btn h-14 rounded-full bg-[#5FD3A6] px-8 text-[16px] font-semibold text-[#06231A] shadow-[0_0_40px_rgba(95,211,166,.45)] hover:bg-[#7FE3C3]">Explore Agricultural Intelligence<LuArrowRight className="h-5 w-5" /></button></Rise>
          <Rise show={at(3000)} className="mt-5"><p className="text-[12.5px] text-white/55">Opens the 3D globe workspace. Replay this any time from the Advanced menu.</p></Rise>
        </div>
      </div>
    </>
  );
}
